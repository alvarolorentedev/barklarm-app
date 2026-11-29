import { FetchLike, fetchWrapper } from '../../fetch-adapter';
import {
  DiagnosticProvider,
  EvidenceCollectionOptions,
  EvidenceDraft,
  EvidenceItem,
  FailureReference,
} from '../../../types/Diagnostics';
import {
  contentLine,
  contentLines,
  discardResponse,
  isOkResponse,
  readBoundedBody,
  requestWithDeadline,
  safeHttpUrl,
  statusOf,
} from '../../../core/diagnostics/collection';
import { toBase64 } from '../../base64';
import { graylogBaseUrl, hasConfiguredGraylogStreamId, normalizeGraylogStreamId } from '../url';

const MAX_LOGS = 10;
const MAX_QUERY = 500;
const MAX_WINDOW_SECONDS = 600;
const DEFAULT_WINDOW_SECONDS = 300;

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

function asNumber(value: unknown): number | undefined {
  const number = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  return Number.isFinite(number) ? number : undefined;
}

const FIELD = /^[A-Za-z0-9_.@][A-Za-z0-9_.@-]{0,99}$/;
const RESERVED_FIELDS = new Set(['and', 'or', 'not', 'to']);

function validField(value: string): boolean {
  return FIELD.test(value) && !RESERVED_FIELDS.has(value.toLowerCase());
}

function lucenePhrase(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/**
 * Field values are literal phrases. Boolean operators, parentheses, brackets,
 * wildcards, quotes and backslashes inside the value cannot change the query.
 */
function queryFor(parameters: Record<string, unknown> | undefined): { query: string; valid: boolean } {
  if (!parameters) return { query: '*', valid: false };
  const type = asString(parameters.type);
  if (type === 'message_count') return { query: '*', valid: true };
  if (type !== 'field_value' && type !== 'field_content') return { query: '*', valid: false };
  const field = asString(parameters.field);
  const value = typeof parameters.value === 'string' ? parameters.value : undefined;
  if (!field || !validField(field) || value === undefined || !value.trim()) {
    return { query: '*', valid: false };
  }
  const query = `${field}:${lucenePhrase(value)}`;
  return query.length <= MAX_QUERY ? { query, valid: true } : { query: '*', valid: false };
}

function isIp(value: string): boolean {
  return /^(?:\d{1,3}\.){3}\d{1,3}$/.test(value) || (/^[0-9a-f:]+$/i.test(value) && value.includes(':'));
}

/**
 * Legacy Graylog 4.x alert evidence. Event mode is intentionally not wired:
 * the observer cannot supply a compatible event identity without changing
 * monitoring semantics. See the adapter specification for the 5.x gap.
 */
export class GraylogDiagnosticProvider implements DiagnosticProvider {
  readonly sourceType = 'graylog';
  readonly refreshPolicy = 'evolving' as const;
  private readonly fetchImpl: FetchLike;
  private readonly baseUrl: string;
  private readonly configError?: 'invalid_url' | 'insecure_transport';

  constructor(
    private readonly options: {
      url: string;
      username: string;
      password: string;
      streamId?: string;
      fetch?: FetchLike;
      now?: () => Date;
    }
  ) {
    this.fetchImpl = options.fetch ?? fetchWrapper;
    const resolved = graylogBaseUrl(options.url);
    this.baseUrl = resolved.baseUrl || '';
    this.configError = resolved.error;
  }

  async collectEvidence(failure: FailureReference, options: EvidenceCollectionOptions): Promise<EvidenceDraft> {
    if (this.configError) return unavailable(this.configError);
    if (!hasConfiguredGraylogStreamId(this.options.streamId)) return unavailable('stream_required');
    const streamId = normalizeGraylogStreamId(this.options.streamId);
    if (!streamId) return unavailable('invalid_stream_id');
    const alertId = String(failure.failureId ?? '').trim();
    if (!alertId) return unavailable('invalid_failure_reference');
    const url = `${this.baseUrl}/api/streams/${encodeURIComponent(
      streamId
    )}/alerts/paginated?skip=0&limit=5&state=unresolved`;
    const alerts = await this.getJson(url, options, 'alerts');
    if (alerts.kind === 'error') return unavailable(alerts.limitation);
    if (!isRecord(alerts.data) || !Array.isArray(alerts.data.alerts)) {
      return unavailable('invalid_response');
    }
    const alert = alerts.data.alerts.find((candidate) => isRecord(candidate) && String(candidate.id) === alertId);
    if (!isRecord(alert)) return unavailable('alert_not_found');
    if (alert.resolved_at !== null && alert.resolved_at !== undefined) return unavailable('alert_not_unresolved');
    const triggeredAt = asString(alert.triggered_at);
    if (!triggeredAt) return unavailable('invalid_response');

    const sourceUrl = safeHttpUrl(`${this.baseUrl}/alerts/${encodeURIComponent(streamId)}`);
    const source = sourceUrl ? { url: sourceUrl, label: 'Graylog alert' } : undefined;
    const parameters = isRecord(alert.condition_parameters) ? alert.condition_parameters : undefined;
    const items: EvidenceItem[] = [
      {
        id: `alert:${alertId}`,
        category: 'alert',
        title: 'Graylog alert',
        content: contentLines([
          contentLine('Alert', alertId),
          contentLine('Description', asString(alert.description)),
          contentLine('Stream', asString(alert.stream_id)),
          contentLine('Condition', asString(alert.condition_id)),
          contentLine('Triggered', triggeredAt),
          contentLine('Resolved', asString(alert.resolved_at)),
          contentLine('Interval', alert.is_interval),
        ]),
        ...(source ? { source } : {}),
        timestamp: triggeredAt,
        metadata: {
          provider: 'graylog',
          alertId,
          ...(asString(alert.stream_id) ? { streamId: asString(alert.stream_id) as string } : {}),
          ...(asString(alert.condition_id) ? { conditionId: asString(alert.condition_id) as string } : {}),
          ...(typeof alert.is_interval === 'boolean' ? { isInterval: alert.is_interval } : {}),
        },
      },
    ];

    const limitations = new Set<string>();
    if (parameters) {
      const condition = this.conditionItem(alertId, parameters, triggeredAt, source);
      items.push(condition.item);
      condition.limitations.forEach((limitation) => limitations.add(limitation));
    }

    const query = queryFor(parameters);
    if (!query.valid) limitations.add('query_invalid');
    const requestedWindow = Math.max(1, asNumber(parameters?.time) || DEFAULT_WINDOW_SECONDS);
    const configuredWindow = Math.min(requestedWindow, MAX_WINDOW_SECONDS);
    if (requestedWindow > MAX_WINDOW_SECONDS) limitations.add('log_window_clamped');
    const triggered = new Date(triggeredAt);
    if (Number.isNaN(triggered.getTime())) return unavailable('invalid_response');
    const from = new Date(triggered.getTime() - configuredWindow * 1000);
    const now = (this.options.now ?? (() => new Date()))();
    const to = new Date(Math.min(now.getTime(), triggered.getTime() + MAX_WINDOW_SECONDS * 1000));

    const search = query.valid
      ? await this.getLogs(query.query, from, to, streamId, options)
      : { items: [] as EvidenceItem[], limitation: undefined };
    if (search.limitation) limitations.add(search.limitation);
    search.items.forEach((item) => items.push(item));

    if (limitations.size > 0) {
      return partial(`Graylog alert ${alertId} was collected with partial log context.`, items, limitations);
    }
    return {
      completeness: 'complete',
      summary: `Graylog alert ${alertId} is unresolved with ${search.items.length} bounded log message(s).`,
      items,
      limitations: [],
    };
  }

  private conditionItem(
    alertId: string,
    parameters: Record<string, unknown>,
    triggeredAt: string,
    source?: { url: string; label: string }
  ): { item: EvidenceItem; limitations: string[] } {
    const limitations: string[] = [];
    const allowlist = ['type', 'field', 'value', 'threshold', 'threshold_type', 'time', 'backlog'];
    const lines: string[] = [];
    for (const key of allowlist) {
      const value = parameters[key];
      if (value === undefined || value === null) continue;
      lines.push(`${key}: ${String(value).slice(0, 300)}`);
    }
    const query = queryFor(parameters);
    if (query.valid && query.query !== '*') lines.push(`query: ${query.query}`);
    const threshold = asNumber(parameters.threshold);
    const time = asNumber(parameters.time);
    return {
      item: {
        id: `condition:${alertId}`,
        category: 'condition',
        title: 'Graylog alert condition',
        content: lines.join('\n'),
        ...(source ? { source } : {}),
        timestamp: triggeredAt,
        metadata: {
          provider: 'graylog',
          ...(asString(parameters.type) ? { conditionType: asString(parameters.type) as string } : {}),
          ...(asString(parameters.threshold_type)
            ? { thresholdType: asString(parameters.threshold_type) as string }
            : {}),
          ...(threshold !== undefined ? { thresholdValue: threshold } : {}),
          ...(time !== undefined ? { windowSeconds: time } : {}),
        },
      },
      limitations,
    };
  }

  private async getLogs(
    query: string,
    from: Date,
    to: Date,
    streamId: string,
    options: EvidenceCollectionOptions
  ): Promise<{ items: EvidenceItem[]; limitation?: string }> {
    const params = new URLSearchParams({
      query: query || '*',
      from: from.toISOString(),
      to: to.toISOString(),
      limit: String(MAX_LOGS),
      offset: '0',
      fields: 'timestamp,source,message,streams',
      filter: `streams:${streamId}`,
      sort: 'timestamp:asc',
      decorate: 'false',
    });
    const queryText = params.get('query') || '*';
    if (queryText.length > MAX_QUERY) params.set('query', queryText.slice(0, MAX_QUERY));
    const result = await this.getJson(
      `${this.baseUrl}/api/search/universal/absolute?${params.toString()}`,
      options,
      'search'
    );
    if (result.kind === 'error') return { items: [], limitation: result.limitation };
    if (!isRecord(result.data) || !Array.isArray(result.data.messages)) {
      return { items: [], limitation: 'invalid_response' };
    }
    const items: EvidenceItem[] = [];
    result.data.messages.slice(0, MAX_LOGS).forEach((entry, index) => {
      if (!isRecord(entry)) return;
      const message = isRecord(entry.message) ? entry.message : entry;
      const text = asString(message.message);
      if (!text) return;
      const id = asString(message._id) || `message-${index}`;
      const timestamp = asString(message.timestamp);
      const source =
        asString(message.source) && !isIp(asString(message.source) as string) ? asString(message.source) : undefined;
      items.push({
        id: `log:${id}`,
        category: 'log',
        title: `Graylog message ${index + 1}`,
        content: `${timestamp ? `${timestamp} ` : ''}${source ? `${source}: ` : ''}${text.slice(0, 1500)}`,
        ...(safeHttpUrl(`${this.baseUrl}/alerts/${encodeURIComponent(streamId)}`)
          ? {
              source: {
                url: `${this.baseUrl}/alerts/${encodeURIComponent(streamId)}`,
                label: 'Graylog alert',
              },
            }
          : {}),
        ...(timestamp ? { timestamp } : {}),
        metadata: {
          provider: 'graylog',
          messageId: id,
          index,
          streamId,
        },
      });
    });
    return { items };
  }

  private async getJson(
    url: string,
    options: EvidenceCollectionOptions,
    scope: 'alerts' | 'search'
  ): Promise<{ kind: 'ok'; data: unknown } | { kind: 'error'; limitation: string }> {
    const response = await requestWithDeadline(
      this.fetchImpl,
      url,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Basic ${toBase64(`${this.options.username}:${this.options.password}`)}`,
        },
        redirect: 'manual',
        maxRedirections: 0,
      },
      options.signal,
      options.limits.requestTimeoutMs
    );
    const status = statusOf(response);
    if (status === 401) {
      discardResponse(response);
      return { kind: 'error', limitation: 'auth_failed' };
    }
    if (status === 403) {
      discardResponse(response);
      return { kind: 'error', limitation: scope === 'search' ? 'search_forbidden' : 'forbidden' };
    }
    if (status === 404) {
      discardResponse(response);
      return { kind: 'error', limitation: scope === 'alerts' ? 'legacy_alerts_removed' : 'logs_unavailable' };
    }
    if (status === 429) {
      discardResponse(response);
      return { kind: 'error', limitation: 'rate_limited' };
    }
    if (status >= 500) {
      discardResponse(response);
      if (scope === 'search') return { kind: 'error', limitation: 'logs_unavailable' };
      throw new Error(`graylog ${status}`);
    }
    if (!isOkResponse(response, status) || status < 200 || status >= 300) {
      discardResponse(response);
      return { kind: 'error', limitation: scope === 'search' ? 'logs_unavailable' : 'request_failed' };
    }
    const body = await readBoundedBody(response, options.limits.maxResponseBytes);
    if (body.tooLarge || body.truncated) return { kind: 'error', limitation: 'response_too_large' };
    try {
      return { kind: 'ok', data: JSON.parse(body.text) };
    } catch {
      return { kind: 'error', limitation: 'invalid_response' };
    }
  }
}

function unavailable(limitation: string): EvidenceDraft {
  return {
    completeness: 'unavailable',
    summary: `Evidence unavailable: ${UNAVAILABLE_MESSAGES[limitation] || limitation}.`,
    items: [],
    limitations: [limitation],
  };
}

function partial(summary: string, items: EvidenceItem[], limitations: Set<string>): EvidenceDraft {
  return {
    completeness: 'partial',
    summary: `${summary} See limitations.`,
    items,
    limitations: Array.from(limitations),
  };
}

const UNAVAILABLE_MESSAGES: Record<string, string> = {
  stream_required: 'the Graylog legacy alert API requires a stream id',
  invalid_stream_id: 'the configured Graylog stream id is not a valid 24-character stream identifier',
  invalid_url: 'the configured Graylog URL is malformed or contains credentials, a query or a fragment',
  insecure_transport: 'remote Graylog URLs must use HTTPS when sending Basic credentials',
  query_invalid: 'the Graylog condition field could not be converted to a safe bounded query',
  invalid_failure_reference: 'the failure reference is not a Graylog alert id',
  alert_not_found: 'Graylog did not return the requested unresolved alert',
  alert_not_unresolved: 'the Graylog alert is already resolved',
  legacy_alerts_removed: 'the Graylog legacy alerts API is not available on this server',
  auth_failed: 'Graylog rejected the configured credentials',
  forbidden: 'the configured credentials cannot read this stream',
  rate_limited: 'Graylog rate limited the diagnostic request',
  response_too_large: 'the Graylog response exceeded the diagnostic limit',
  invalid_response: 'Graylog returned an unexpected response shape',
  request_failed: 'the Graylog request failed',
};
