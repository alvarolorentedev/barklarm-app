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
  statusOf,
} from '../../../core/diagnostics/collection';
import {
  datadogFailureId,
  datadogGroupHash,
  datadogMonitorLink,
  datadogSite,
  datadogTimestamp,
  failingGroupKeys,
} from '../identity';
import { hashString } from '../../../core/intelligence/fingerprint';

const ALLOWED_TAGS = new Set(['env', 'service', 'team', 'version', 'region', 'cluster', 'namespace', 'pod']);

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

function thresholdLines(value: unknown): string[] {
  if (!isRecord(value)) return [];
  const lines: string[] = [];
  for (const key of ['critical', 'warning', 'ok', 'critical_recovery', 'warning_recovery', 'critical_recovery']) {
    const number = asNumber(value[key]);
    if (number !== undefined) lines.push(`${key}: ${number}`);
  }
  return lines;
}

function allowedTags(value: unknown): Array<{ key: string; value: string }> {
  if (!Array.isArray(value)) return [];
  const tags: Array<{ key: string; value: string }> = [];
  for (const raw of value) {
    if (typeof raw !== 'string') continue;
    const [key, ...rest] = raw.split(':');
    if (!ALLOWED_TAGS.has(key) || rest.length === 0) continue;
    tags.push({ key, value: rest.join(':').slice(0, 120) });
    if (tags.length >= 10) break;
  }
  return tags;
}

export type DatadogDiagnosticOptions = {
  site: string;
  apiKey: string;
  appKey: string;
  monitorId: number | string;
  fetch?: FetchLike;
  now?: () => Date;
};

export class DatadogDiagnosticProvider implements DiagnosticProvider {
  readonly sourceType = 'datadogMonitor';
  readonly refreshPolicy = 'evolving' as const;
  private readonly fetchImpl: FetchLike;

  constructor(private readonly options: DatadogDiagnosticOptions) {
    this.fetchImpl = options.fetch ?? fetchWrapper;
  }

  async collectEvidence(failure: FailureReference, options: EvidenceCollectionOptions): Promise<EvidenceDraft> {
    const site = datadogSite(this.options.site);
    if (!site) return unavailable('unsupported_site');
    const monitorId = String(this.options.monitorId);
    let monitor = await this.getJson(this.monitorUrl(site.apiHost, 'alert,warn'), options, 'monitor');
    let requestedFallback = false;
    if (monitor.kind === 'error' && monitor.status === 400) {
      monitor = await this.getJson(this.monitorUrl(site.apiHost, 'all'), options, 'monitor');
      requestedFallback = true;
    }
    if (monitor.kind === 'error') return unavailable(monitor.limitation);
    const rawData = monitor.data;
    if (!isRecord(rawData)) return unavailable('invalid_response');
    let data: Record<string, unknown> = rawData;
    const limitations = new Set<string>();
    if (String(data.id ?? '') !== monitorId) return unavailable('failure_identity_mismatch');
    const overall = asString(data.overall_state);
    if (overall !== 'Alert' && overall !== 'Warn') return unavailable('non_failure_state');

    let fallback = requestedFallback;
    let groupState = failingGroupKeys(data);
    if (groupState.allGroups.length === 0) {
      const all = await this.getJson(this.monitorUrl(site.apiHost, 'all'), options, 'monitor');
      if (all.kind === 'ok' && isRecord(all.data) && String(all.data.id ?? '') === monitorId) {
        data = all.data;
        groupState = failingGroupKeys(data);
        fallback = true;
      }
    }
    if (fallback) limitations.add('group_states_unavailable');
    if (groupState.keys.length === 0) return unavailable('no_failing_group');
    const expectedId = datadogFailureId(monitorId, groupState.keys);
    if (expectedId !== failure.failureId) return unavailable('failure_identity_mismatch');
    if (groupState.missing) limitations.add('occurrence_group_missing');

    const sourceUrl = datadogMonitorLink(this.options.site, monitorId);
    if (!sourceUrl) return unavailable('unsupported_site');
    const monitorItem = this.monitorItem(data, monitorId, sourceUrl);
    const condition = this.conditionItem(data, monitorId, sourceUrl);
    const tags = allowedTags(data.tags);
    if (Array.isArray(data.tags) && data.tags.length > 10) limitations.add('tags_truncated');

    const groups = groupState.allGroups
      .filter((group) => {
        const status = String(group.status ?? group.state ?? '').toLowerCase();
        return !status || status === 'alert' || status === 'warn';
      })
      .slice(0, 10);
    if (groupState.keys.length > 10) limitations.add('groups_truncated');
    const groupItems: EvidenceItem[] = [];
    const activityItems: EvidenceItem[] = [];
    for (const group of groups) {
      const key = String(group.group ?? group.name ?? group.group_key ?? '*');
      const hash = datadogGroupHash(key);
      const triggered = datadogTimestamp(group.last_triggered_ts);
      const status = asString(group.status) || asString(group.state);
      groupItems.push({
        id: `dd.group.${hash}`,
        category: 'alert',
        title: `Datadog group: ${key}`,
        content: contentLines([
          contentLine('Group', key),
          contentLine('Status', status),
          contentLine('Triggered', triggered),
          contentLine('Notified', datadogTimestamp(group.last_notified_ts)),
          contentLine('Resolved', datadogTimestamp(group.last_resolved_ts)),
        ]),
        source: { url: sourceUrl, label: key },
        ...(triggered ? { timestamp: triggered } : {}),
        metadata: {
          provider: 'datadog',
          ruleId: monitorId,
          ...(status ? { status } : {}),
          resource: key.slice(0, 200),
        },
      });
      const notified = datadogTimestamp(group.last_notified_ts);
      const resolved = datadogTimestamp(group.last_resolved_ts);
      if (notified || resolved) {
        activityItems.push({
          id: `dd.group.${hash}.activity`,
          category: 'event',
          title: `Datadog group activity: ${key}`,
          content: contentLines([
            contentLine('Group', key),
            contentLine('Notified', notified),
            contentLine('Resolved', resolved),
          ]),
          source: { url: sourceUrl, label: key },
          ...(notified || resolved ? { timestamp: notified || resolved } : {}),
          metadata: { provider: 'datadog', ruleId: monitorId, resource: key.slice(0, 200) },
        });
      }
    }

    const tagItems: EvidenceItem[] = [];
    if (tags.length > 0) {
      const service = tags.find((tag) => tag.key === 'service')?.value;
      const environment = tags.find((tag) => tag.key === 'env')?.value;
      tagItems.push({
        id: 'dd.tags',
        category: 'resource',
        title: 'Datadog tags',
        content: tags.map((tag) => `${tag.key}: ${tag.value}`).join('\n'),
        source: { url: sourceUrl, label: monitorId },
        metadata: {
          provider: 'datadog',
          ...(service ? { service } : {}),
          ...(environment ? { environment } : {}),
        },
      });
    }

    const events = await this.collectEvents(site.apiHost, monitorId, groups, options, sourceUrl);
    events.limitations.forEach((limitation) => limitations.add(limitation));
    if (events.items.length > 5) limitations.add('events_truncated');

    const items = [monitorItem, condition, ...groupItems, ...activityItems, ...tagItems, ...events.items.slice(0, 5)];
    if (limitations.size > 0) {
      return partial(`Datadog monitor ${monitorId} is ${overall}; evidence is partial.`, items, limitations);
    }
    return {
      completeness: 'complete',
      summary: `Datadog monitor ${monitorId} is ${overall} for ${groupState.keys.length} failing group(s).`,
      items,
      limitations: [],
    };
  }

  private monitorUrl(apiHost: string, groupStates: string): string {
    return `https://${apiHost}/api/v1/monitor/${this.options.monitorId}?group_states=${groupStates}`;
  }

  private monitorItem(data: Record<string, unknown>, monitorId: string, sourceUrl: string): EvidenceItem {
    const modified = datadogTimestamp(data.modified);
    return {
      id: 'dd.monitor',
      category: 'alert',
      title: `Datadog monitor: ${asString(data.name) || monitorId}`,
      content: contentLines([
        contentLine('Monitor', monitorId),
        contentLine('Name', asString(data.name)),
        contentLine('State', asString(data.overall_state)),
        contentLine('Type', asString(data.type)),
        contentLine('Priority', asString(data.priority)),
      ]),
      source: { url: sourceUrl, label: asString(data.name) || monitorId },
      ...(modified ? { timestamp: modified } : {}),
      metadata: {
        provider: 'datadog',
        ruleId: monitorId,
        status: asString(data.overall_state) || 'Alert',
        ...(asString(data.priority) ? { priority: asString(data.priority) as string } : {}),
      },
    };
  }

  private conditionItem(data: Record<string, unknown>, monitorId: string, sourceUrl: string): EvidenceItem {
    const options = isRecord(data.options) ? data.options : undefined;
    const thresholds = options?.thresholds;
    return {
      id: 'dd.condition',
      category: 'condition',
      title: 'Datadog monitor condition',
      content: contentLines([
        contentLine('Type', asString(data.type)),
        contentLine('Query', asString(data.query)),
        ...thresholdLines(thresholds),
      ]),
      source: { url: sourceUrl, label: monitorId },
      metadata: { provider: 'datadog', ruleId: monitorId },
    };
  }

  private async collectEvents(
    apiHost: string,
    monitorId: string,
    groups: Record<string, unknown>[],
    options: EvidenceCollectionOptions,
    sourceUrl: string
  ): Promise<{ items: EvidenceItem[]; limitations: string[] }> {
    const limitations: string[] = [];
    const now = (this.options.now ?? (() => new Date()))();
    const triggerTimes = groups
      .map((group) => datadogTimestamp(group.last_triggered_ts))
      .filter((value): value is string => !!value)
      .map((value) => new Date(value).getTime())
      .filter((value) => Number.isFinite(value));
    const earliest = triggerTimes.length > 0 ? Math.min(...triggerTimes) : now.getTime() - 300_000;
    const body = {
      filter: {
        query: `@monitor.id:${monitorId}`,
        from: new Date(earliest - 300_000).toISOString(),
        to: now.toISOString(),
      },
      sort: 'timestamp',
      page: { limit: 10 },
    };
    const result = await this.postJson(`https://${apiHost}/api/v2/events/search`, body, options, 'events');
    if (result.kind === 'error') return { items: [], limitations: [result.limitation] };
    if (!isRecord(result.data) || !Array.isArray(result.data.data)) {
      return { items: [], limitations: ['invalid_response'] };
    }
    const items: EvidenceItem[] = [];
    for (const raw of result.data.data) {
      if (!isRecord(raw)) continue;
      const attributes = isRecord(raw.attributes) ? raw.attributes : {};
      const nested = isRecord(attributes.attributes) ? attributes.attributes : {};
      const nestedMonitor = isRecord(nested.monitor) ? nested.monitor : {};
      const eventMonitor = String(attributes.monitor_id ?? nestedMonitor.id ?? '');
      if (eventMonitor !== monitorId) continue;
      const timestamp = datadogTimestamp(attributes.timestamp ?? raw.timestamp);
      if (timestamp && new Date(timestamp).getTime() < earliest - 300_000) continue;
      const id = asString(raw.id) || timestamp || String(items.length);
      const hash = hashString(id).slice(0, 8);
      items.push({
        id: `dd.event.${hash}`,
        category: 'event',
        title: 'Datadog monitor event',
        content: contentLines([
          contentLine('Event', id),
          contentLine('Status', asString(attributes.status)),
          contentLine('Timestamp', timestamp),
          contentLine(
            'Groups',
            Array.isArray(attributes.monitor_groups) ? attributes.monitor_groups.join(', ') : undefined
          ),
        ]),
        source: { url: sourceUrl, label: 'Monitor event' },
        ...(timestamp ? { timestamp } : {}),
        metadata: {
          provider: 'datadog',
          eventId: id,
          ...(asString(attributes.status) ? { status: asString(attributes.status) as string } : {}),
        },
      });
    }
    items.sort((left, right) => String(right.timestamp || '').localeCompare(String(left.timestamp || '')));
    return { items, limitations };
  }

  private async getJson(
    url: string,
    options: EvidenceCollectionOptions,
    scope: 'monitor'
  ): Promise<{ kind: 'ok'; data: unknown } | { kind: 'error'; limitation: string; status?: number }> {
    const response = await requestWithDeadline(
      this.fetchImpl,
      url,
      { method: 'GET', headers: this.headers(), redirect: 'manual', maxRedirections: 0 },
      options.signal,
      options.limits.requestTimeoutMs
    );
    return this.parse(response, options, scope);
  }

  private async postJson(
    url: string,
    body: unknown,
    options: EvidenceCollectionOptions,
    scope: 'events'
  ): Promise<{ kind: 'ok'; data: unknown } | { kind: 'error'; limitation: string; status?: number }> {
    const response = await requestWithDeadline(
      this.fetchImpl,
      url,
      {
        method: 'POST',
        headers: { ...this.headers(), 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        redirect: 'manual',
        maxRedirections: 0,
      },
      options.signal,
      options.limits.requestTimeoutMs
    );
    return this.parse(response, options, scope);
  }

  private async parse(
    response: any,
    options: EvidenceCollectionOptions,
    scope: 'monitor' | 'events'
  ): Promise<{ kind: 'ok'; data: unknown } | { kind: 'error'; limitation: string; status?: number }> {
    const status = statusOf(response);
    if (status === 401) {
      discardResponse(response);
      return { kind: 'error', status, limitation: 'auth_failed' };
    }
    if (status === 403) {
      discardResponse(response);
      return { kind: 'error', status, limitation: scope === 'events' ? 'events_unavailable' : 'forbidden' };
    }
    if (status === 404) {
      discardResponse(response);
      return { kind: 'error', status, limitation: scope === 'events' ? 'events_unavailable' : 'not_found' };
    }
    if (status === 429) {
      discardResponse(response);
      return { kind: 'error', status, limitation: 'rate_limited' };
    }
    if (status >= 500) {
      discardResponse(response);
      if (scope === 'events') return { kind: 'error', status, limitation: 'events_unavailable' };
      throw new Error(`datadog ${status}`);
    }
    if (!isOkResponse(response, status) || status < 200 || status >= 300) {
      discardResponse(response);
      return { kind: 'error', status, limitation: 'request_failed' };
    }
    const body = await readBoundedBody(response, options.limits.maxResponseBytes);
    if (body.tooLarge || body.truncated) return { kind: 'error', limitation: 'response_too_large' };
    try {
      return { kind: 'ok', data: JSON.parse(body.text) };
    } catch {
      return { kind: 'error', limitation: 'invalid_response' };
    }
  }

  private headers(): Record<string, string> {
    return {
      Accept: 'application/json',
      'DD-API-KEY': this.options.apiKey,
      'DD-APPLICATION-KEY': this.options.appKey,
    };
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
  unsupported_site: 'the configured Datadog site is not supported',
  auth_failed: 'Datadog rejected the configured credentials',
  forbidden: 'the configured credentials cannot read this monitor',
  not_found: 'Datadog did not return the requested monitor',
  non_failure_state: 'the monitor is not in Alert or Warn state',
  no_failing_group: 'the monitor has no failing group',
  failure_identity_mismatch: 'the failing group set changed before collection',
  response_too_large: 'the Datadog response exceeded the diagnostic limit',
  invalid_response: 'Datadog returned an unexpected response shape',
  request_failed: 'the Datadog request failed',
};
