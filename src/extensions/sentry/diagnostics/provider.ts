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

const MAX_EXCEPTIONS = 5;
const MAX_IN_APP_FRAMES = 12;
const ALLOWED_TAGS = new Set([
  'environment',
  'release',
  'level',
  'handled',
  'mechanism',
  'service',
  'transaction',
  'runtime',
]);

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

function safeEventId(value: unknown): string | undefined {
  const id = asString(value);
  return id && /^[A-Za-z0-9_.:-]{1,80}$/.test(id) ? id : undefined;
}

function tagValue(event: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const direct = asString(event[key]);
    if (direct) return direct;
  }
  const tags = Array.isArray(event.tags) ? event.tags : [];
  for (const tag of tags) {
    if (!isRecord(tag)) continue;
    const key = asString(tag.key);
    if (key && keys.includes(key) && ALLOWED_TAGS.has(key)) {
      const value = asString(tag.value);
      if (value) return value;
    }
  }
  return undefined;
}

type JsonResult = { kind: 'ok'; data: unknown } | { kind: 'error'; status?: number; limitation: string };

/**
 * Evidence for one unresolved Sentry issue. The issue id stays the occurrence
 * identity; the latest event is the evidence revision and the oldest event is a
 * single bounded fallback.
 */
export class SentryDiagnosticProvider implements DiagnosticProvider {
  readonly sourceType = 'sentry';
  readonly refreshPolicy = 'evolving' as const;
  private readonly fetchImpl: FetchLike;
  private readonly issueBase: string;

  constructor(
    private readonly options: { organization: string; project: string; authToken?: string; fetch?: FetchLike }
  ) {
    this.fetchImpl = options.fetch ?? fetchWrapper;
    this.issueBase = `https://sentry.io/api/0/organizations/${encodeURIComponent(options.organization)}/issues`;
  }

  async collectEvidence(failure: FailureReference, options: EvidenceCollectionOptions): Promise<EvidenceDraft> {
    const issueId = String(failure.failureId ?? '').trim();
    if (!issueId) return unavailable('invalid_failure_reference');

    const issueResult = await this.getJson(`${this.issueBase}/${encodeURIComponent(issueId)}/`, options, 'issue');
    if (issueResult.kind === 'error') return unavailable(issueResult.limitation);
    const issue = issueResult.data;
    if (!isRecord(issue) || String(issue.id) !== issueId) return unavailable('issue_identity_mismatch');
    if (asString(issue.status) !== 'unresolved') return unavailable('issue_not_unresolved');

    const sourceUrl =
      safeHttpUrl(issue.permalink) ||
      `https://sentry.io/organizations/${encodeURIComponent(this.options.organization)}/issues/${encodeURIComponent(
        issueId
      )}/`;
    const issueItem = this.issueItem(issue, issueId, sourceUrl);
    const limitations = new Set<string>();

    let eventResult = await this.getJson(
      `${this.issueBase}/${encodeURIComponent(issueId)}/events/latest/`,
      options,
      'event'
    );
    if (eventResult.kind === 'error' && eventResult.status === 404) {
      eventResult = await this.getJson(
        `${this.issueBase}/${encodeURIComponent(issueId)}/events/oldest/`,
        options,
        'event'
      );
      if (eventResult.kind === 'ok') limitations.add('latest_event_unavailable');
    }
    if (eventResult.kind === 'error') {
      limitations.add(eventResult.limitation);
      return partial(
        `Sentry issue ${issueId} is unresolved but its event could not be collected.`,
        [issueItem],
        limitations
      );
    }
    const event = eventResult.data;
    if (!isRecord(event)) {
      limitations.add('invalid_response');
      return partial(`Sentry issue ${issueId} is unresolved but its event was malformed.`, [issueItem], limitations);
    }
    const eventId = safeEventId(event.eventID);
    if (!eventId || String(event.groupID ?? '') !== issueId) {
      limitations.add('event_identity_mismatch');
      return partial(`Sentry issue ${issueId} is unresolved but the event did not match it.`, [issueItem], limitations);
    }

    const items: EvidenceItem[] = [issueItem, this.eventItem(event, eventId, sourceUrl)];
    const exception = this.exceptionItems(event, eventId, sourceUrl);
    items.push(...exception.items);
    exception.limitations.forEach((limitation) => limitations.add(limitation));
    if (exception.items.length === 0) {
      const message = asString(event.message) || asString(event.title);
      if (message) {
        limitations.add('no_exception_interface');
        items.push({
          id: `error:${eventId}`,
          category: 'error',
          title: 'Event message',
          content: message,
          source: { url: sourceUrl, label: issueId },
          ...(asString(event.dateCreated) ? { timestamp: asString(event.dateCreated) } : {}),
          metadata: { provider: 'sentry', eventId, issueId },
        });
      } else {
        limitations.add('no_error_signal');
      }
    }
    const resource = this.resourceItem(event, eventId, sourceUrl);
    if (resource) items.push(resource);
    if (limitations.size > 0) {
      return partial(`Sentry issue ${issueId} has event ${eventId}; evidence is partial.`, items, limitations);
    }
    return {
      completeness: 'complete',
      summary: `Sentry issue ${issueId} is unresolved; event ${eventId} provides exception and stack evidence.`,
      items,
      limitations: [],
    };
  }

  private issueItem(issue: Record<string, unknown>, issueId: string, sourceUrl: string): EvidenceItem {
    const count = asNumber(issue.count);
    const lastSeen = asString(issue.lastSeen);
    return {
      id: `issue:${issueId}`,
      category: 'alert',
      title: `Sentry issue: ${asString(issue.title) || issueId}`,
      content: contentLines([
        contentLine('Issue', issueId),
        contentLine('Title', asString(issue.title)),
        contentLine('Status', asString(issue.status)),
        contentLine('Level', asString(issue.level)),
        contentLine('Count', count),
        contentLine('First seen', asString(issue.firstSeen)),
        contentLine('Last seen', lastSeen),
        contentLine('Priority', asString(issue.priority)),
      ]),
      source: { url: sourceUrl, label: asString(issue.shortId) || issueId },
      ...(lastSeen ? { timestamp: lastSeen } : {}),
      metadata: {
        provider: 'sentry',
        issueId,
        status: asString(issue.status) || 'unresolved',
        ...(asString(issue.level) ? { level: asString(issue.level) as string } : {}),
        ...(count !== undefined ? { count } : {}),
        ...(asString(issue.priority) ? { priority: asString(issue.priority) as string } : {}),
      },
    };
  }

  private eventItem(event: Record<string, unknown>, eventId: string, sourceUrl: string): EvidenceItem {
    const timestamp = asString(event.dateCreated);
    return {
      id: `event:${eventId}`,
      category: 'event',
      title: `Sentry event: ${asString(event.title) || eventId}`,
      content: contentLines([
        contentLine('Event', eventId),
        contentLine('Timestamp', timestamp),
        contentLine('Platform', asString(event.platform)),
        contentLine('Type', asString(event.type)),
        contentLine('Logger', asString(event.logger)),
        contentLine('Transaction', asString(event.transaction)),
      ]),
      source: { url: sourceUrl, label: eventId },
      ...(timestamp ? { timestamp } : {}),
      metadata: {
        provider: 'sentry',
        eventId,
        issueId: String(event.groupID ?? ''),
        ...(asString(event.platform) ? { platform: asString(event.platform) as string } : {}),
        ...(asString(event.type) ? { eventType: asString(event.type) as string } : {}),
      },
    };
  }

  private exceptionItems(
    event: Record<string, unknown>,
    eventId: string,
    sourceUrl: string
  ): { items: EvidenceItem[]; limitations: string[] } {
    const limitations = new Set<string>();
    const entries = Array.isArray(event.entries) ? event.entries : [];
    const exceptionEntry = entries.find((entry) => isRecord(entry) && asString(entry.type) === 'exception');
    const data =
      exceptionEntry && isRecord(exceptionEntry) && isRecord(exceptionEntry.data) ? exceptionEntry.data : undefined;
    const values = data && Array.isArray(data.values) ? data.values.filter(isRecord).slice(0, MAX_EXCEPTIONS) : [];
    const items: EvidenceItem[] = [];
    const timestamp = asString(event.dateCreated);
    values.forEach((value, index) => {
      const type = asString(value.type) || 'Exception';
      const message = asString(value.value) || '';
      const mechanism = isRecord(value.mechanism) ? value.mechanism : undefined;
      items.push({
        id: `exception:${eventId}:${index}`,
        category: 'exception',
        title: `${type}: ${message || 'no message'}`,
        content: contentLines([
          contentLine('Type', type),
          contentLine('Message', message),
          contentLine('Module', asString(value.module)),
          contentLine('Mechanism', mechanism ? asString(mechanism.type) : undefined),
          contentLine('Handled', mechanism && typeof mechanism.handled === 'boolean' ? mechanism.handled : undefined),
        ]),
        source: { url: sourceUrl, label: eventId },
        ...(timestamp ? { timestamp } : {}),
        metadata: {
          provider: 'sentry',
          eventId,
          exceptionType: type,
          ...(mechanism && typeof mechanism.handled === 'boolean' ? { handled: mechanism.handled } : {}),
          ...(mechanism && asString(mechanism.type) ? { mechanism: asString(mechanism.type) as string } : {}),
        },
      });
    });

    const lastValue = values[values.length - 1];
    const stacktrace = lastValue && isRecord(lastValue.stacktrace) ? lastValue.stacktrace : undefined;
    const frames = stacktrace && Array.isArray(stacktrace.frames) ? stacktrace.frames.filter(isRecord) : [];
    const inApp = frames.filter((frame) => frame.in_app === true).slice(-MAX_IN_APP_FRAMES);
    if (values.length > 0) {
      if (frames.length === 0) limitations.add('no_stacktrace');
      else if (inApp.length === 0) limitations.add('no_inapp_frames');
    }
    if (inApp.length > 0) {
      items.push({
        id: `stack:${eventId}`,
        category: 'stack',
        title: 'Stack trace (in-app frames)',
        content: inApp
          .map((frame) => {
            const fn = asString(frame.function) || '<anonymous>';
            const file = asString(frame.filename) || 'unknown';
            const line = asNumber(frame.lineno);
            const column = asNumber(frame.colno);
            return `${fn} (${file}${line !== undefined ? `:${line}` : ''}${column !== undefined ? `:${column}` : ''})`;
          })
          .join('\n'),
        source: { url: sourceUrl, label: eventId },
        ...(timestamp ? { timestamp } : {}),
        metadata: {
          provider: 'sentry',
          eventId,
          frameCount: frames.length,
          inAppFrames: inApp.length,
          exceptionIndex: Math.max(0, values.length - 1),
        },
      });
    }
    return { items, limitations: Array.from(limitations) };
  }

  private resourceItem(event: Record<string, unknown>, eventId: string, sourceUrl: string): EvidenceItem | undefined {
    const release = isRecord(event.release)
      ? asString(event.release.version)
      : tagValue(event, ['release']) || asString(event.release);
    const environment = tagValue(event, ['environment']);
    const service = tagValue(event, ['service']);
    const transaction = asString(event.transaction);
    const logger = asString(event.logger);
    const platform = asString(event.platform);
    const culprit = asString(event.culprit);
    if (!release && !environment && !service && !transaction && !logger && !platform && !culprit) return undefined;
    const timestamp = asString(event.dateCreated);
    return {
      id: `resource:${eventId}`,
      category: 'resource',
      title: 'Affected application context',
      content: contentLines([
        contentLine('Release', release),
        contentLine('Environment', environment),
        contentLine('Service', service),
        contentLine('Transaction', transaction),
        contentLine('Logger', logger),
        contentLine('Platform', platform),
        contentLine('Culprit', culprit),
      ]),
      source: { url: sourceUrl, label: eventId },
      ...(timestamp ? { timestamp } : {}),
      metadata: {
        provider: 'sentry',
        eventId,
        ...(release ? { release } : {}),
        ...(environment ? { environment } : {}),
        ...(service ? { service } : {}),
      },
    };
  }

  private async getJson(
    url: string,
    options: EvidenceCollectionOptions,
    scope: 'issue' | 'event'
  ): Promise<JsonResult> {
    const response = await requestWithDeadline(
      this.fetchImpl,
      url,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          ...(this.options.authToken ? { Authorization: `Bearer ${this.options.authToken}` } : {}),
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
      return { kind: 'error', status, limitation: 'auth_failed' };
    }
    if (status === 403) {
      discardResponse(response);
      return { kind: 'error', status, limitation: scope === 'event' ? 'event_forbidden' : 'forbidden' };
    }
    if (status === 404 || status === 410) {
      discardResponse(response);
      return { kind: 'error', status, limitation: scope === 'event' ? 'event_not_found' : 'issue_not_found' };
    }
    if (status === 429) {
      discardResponse(response);
      return { kind: 'error', status, limitation: 'rate_limited' };
    }
    if (status >= 500) {
      discardResponse(response);
      if (scope === 'event') return { kind: 'error', status, limitation: 'request_failed' };
      throw new Error(`sentry ${status}`);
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
  invalid_failure_reference: 'the failure reference is not a Sentry issue id',
  auth_failed: 'Sentry rejected the configured credentials',
  forbidden: 'the configured credentials cannot read this issue',
  issue_not_found: 'Sentry did not return the requested issue',
  issue_identity_mismatch: 'Sentry returned a different issue',
  issue_not_unresolved: 'the Sentry issue is not unresolved',
  response_too_large: 'the Sentry response exceeded the diagnostic limit',
  invalid_response: 'Sentry returned an unexpected response shape',
  request_failed: 'the Sentry request failed',
  rate_limited: 'Sentry rate limited the diagnostic request',
};
