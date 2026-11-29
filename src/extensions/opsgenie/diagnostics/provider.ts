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

const HOSTS = new Set(['opsgenie.com', 'eu.opsgenie.com']);
const TAG = /^(env|service|team|severity|region|version|cluster|namespace):[A-Za-z0-9_.-]{1,80}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

function asNumber(value: unknown): number | undefined {
  const number = typeof value === 'number' ? value : NaN;
  return Number.isFinite(number) ? number : undefined;
}

function tags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((tag): tag is string => typeof tag === 'string' && TAG.test(tag)).slice(0, 10);
}

export type OpsgenieDiagnosticOptions = {
  host: string;
  apiKey: string;
  identifier: string;
  fetch?: FetchLike;
};

/**
 * Minimal read-only Opsgenie evidence. The Alert API documents `open` and
 * `closed` examples; `acked` is treated as unresolved if a deployment returns
 * it, but the acknowledged boolean never turns an open alert into success.
 */
export class OpsgenieDiagnosticProvider implements DiagnosticProvider {
  readonly sourceType = 'opsgenie';
  readonly refreshPolicy = 'evolving' as const;
  private readonly fetchImpl: FetchLike;

  constructor(private readonly options: OpsgenieDiagnosticOptions) {
    this.fetchImpl = options.fetch ?? fetchWrapper;
  }

  async collectEvidence(failure: FailureReference, options: EvidenceCollectionOptions): Promise<EvidenceDraft> {
    if (!HOSTS.has(this.options.host)) return unavailable('unsupported_host');
    const requested = String(failure.failureId ?? '').trim();
    if (!requested) return unavailable('invalid_failure_reference');
    const response = await requestWithDeadline(
      this.fetchImpl,
      `https://api.${this.options.host}/v2/alerts/${encodeURIComponent(this.options.identifier)}?identifierType=id`,
      {
        method: 'GET',
        headers: { Accept: 'application/json', Authorization: `GenieKey ${this.options.apiKey}` },
        redirect: 'manual',
        maxRedirections: 0,
      },
      options.signal,
      options.limits.requestTimeoutMs
    );
    const status = statusOf(response);
    if (status === 401 || status === 403) {
      discardResponse(response);
      return unavailable('permission_denied');
    }
    if (status === 404) {
      discardResponse(response);
      return unavailable('alert_not_found');
    }
    if (status === 410) {
      discardResponse(response);
      return unavailable('product_unavailable');
    }
    if (status === 429 || status >= 500) {
      discardResponse(response);
      throw new Error(`opsgenie ${status}`);
    }
    if (!isOkResponse(response, status) || status < 200 || status >= 300) {
      discardResponse(response);
      return unavailable('request_failed');
    }
    const body = await readBoundedBody(response, options.limits.maxResponseBytes);
    if (body.tooLarge || body.truncated) return unavailable('response_too_large');
    let parsed: unknown;
    try {
      parsed = JSON.parse(body.text);
    } catch {
      return unavailable('invalid_response');
    }
    if (!isRecord(parsed) || !isRecord(parsed.data)) return unavailable('invalid_response');
    const alert = parsed.data;
    const alertId = asString(alert.id);
    if (!alertId || alertId !== requested) return unavailable('alert_identity_mismatch');
    const alertStatus = asString(alert.status);
    if (!alertStatus) return unavailable('invalid_response');
    if (alertStatus === 'closed') return unavailable('alert_not_open');
    if (alertStatus !== 'open' && alertStatus !== 'acked') return unavailable('status_unverified');

    const sourceUrl = safeHttpUrl(
      `https://app.${this.options.host}/alert/detail/${encodeURIComponent(alertId)}/details`
    );
    const source = sourceUrl ? { url: sourceUrl, label: alertId } : undefined;
    const limitations = new Set<string>();
    const items: EvidenceItem[] = [];
    const message = asString(alert.message) || '';
    if (message.length > 300) limitations.add('content_truncated');
    items.push({
      id: 'og.alert',
      category: 'alert',
      title: `Opsgenie alert: ${message.slice(0, 120) || alertId}`,
      content: contentLines([
        contentLine('Alert', alertId),
        contentLine('Tiny ID', asString(alert.tinyId)),
        contentLine('Message', message.slice(0, 300)),
        contentLine('Status', alertStatus),
        contentLine('Priority', asString(alert.priority)),
        contentLine('Created', asString(alert.createdAt)),
      ]),
      ...(source ? { source } : {}),
      ...(asString(alert.createdAt) ? { timestamp: asString(alert.createdAt) } : {}),
      metadata: {
        provider: 'opsgenie',
        alertId,
        status: alertStatus,
        ...(asString(alert.priority) ? { priority: asString(alert.priority) as string } : {}),
      },
    });

    const integration = isRecord(alert.integration) ? alert.integration : undefined;
    const actions = Array.isArray(alert.actions)
      ? alert.actions.filter((action): action is string => typeof action === 'string')
      : [];
    const alertTags = tags(alert.tags);
    const resource = contentLines([
      contentLine('Source', asString(alert.source)),
      contentLine('Entity', asString(alert.entity)),
      contentLine('Integration', integration ? asString(integration.name) : undefined),
      contentLine('Integration type', integration ? asString(integration.type) : undefined),
      contentLine('Actions', actions.slice(0, 10).join(', ')),
      contentLine('Tags', alertTags.join(', ')),
    ]);
    if (resource) {
      items.push({
        id: 'og.resource',
        category: 'resource',
        title: 'Opsgenie alert context',
        content: resource,
        ...(source ? { source } : {}),
        metadata: {
          provider: 'opsgenie',
          alertId,
          ...(asString(alert.entity) ? { resource: asString(alert.entity) as string } : {}),
        },
      });
    }

    const activity = contentLines([
      contentLine('Count', asNumber(alert.count)),
      contentLine('Created', asString(alert.createdAt)),
      contentLine('Last occurred', asString(alert.lastOccurredAt)),
      contentLine('Updated', asString(alert.updatedAt)),
      contentLine('Acknowledged', typeof alert.acknowledged === 'boolean' ? alert.acknowledged : undefined),
    ]);
    const activityTimestamp = asString(alert.lastOccurredAt) || asString(alert.updatedAt) || asString(alert.createdAt);
    if (activity) {
      items.push({
        id: 'og.activity',
        category: 'event',
        title: 'Opsgenie alert activity',
        content: activity,
        ...(source ? { source } : {}),
        ...(activityTimestamp ? { timestamp: activityTimestamp } : {}),
        metadata: {
          provider: 'opsgenie',
          alertId,
          status: alertStatus,
          ...(asNumber(alert.count) !== undefined ? { count: asNumber(alert.count) as number } : {}),
        },
      });
    } else {
      limitations.add('activity_unavailable');
    }

    const report = isRecord(alert.report) ? alert.report : undefined;
    const timings = contentLines([
      contentLine('Ack time', report ? asNumber(report.ackTime) : undefined),
      contentLine('Close time', report ? asNumber(report.closeTime) : undefined),
      contentLine('Snoozed until', asString(alert.snoozedUntil)),
    ]);
    if (timings) {
      items.push({
        id: 'og.timings',
        category: 'event',
        title: 'Opsgenie alert timings',
        content: timings,
        ...(source ? { source } : {}),
        ...(asString(alert.updatedAt) ? { timestamp: asString(alert.updatedAt) } : {}),
        metadata: { provider: 'opsgenie', alertId, status: alertStatus },
      });
    } else {
      limitations.add('activity_unavailable');
    }

    if (alertStatus === 'acked' && alert.acknowledged === false) limitations.add('status_unverified');
    if (limitations.size > 0) {
      return partial(`Opsgenie alert ${alertId} is unresolved; evidence is partial.`, items, limitations);
    }
    return {
      completeness: 'complete',
      summary: `Opsgenie alert ${alertId} is ${alertStatus} with bounded activity context.`,
      items,
      limitations: [],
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
  unsupported_host: 'the configured Opsgenie host is not supported',
  invalid_failure_reference: 'the failure reference is not an Opsgenie alert id',
  permission_denied: 'Opsgenie rejected the configured read-only key',
  alert_not_found: 'Opsgenie did not return the requested alert',
  alert_not_open: 'the Opsgenie alert is closed',
  alert_identity_mismatch: 'Opsgenie returned a different alert',
  status_unverified: 'the Opsgenie alert has an unrecognized status',
  product_unavailable: 'the Opsgenie API is no longer available',
  response_too_large: 'the Opsgenie response exceeded the diagnostic limit',
  invalid_response: 'Opsgenie returned an unexpected response shape',
  request_failed: 'the Opsgenie request failed',
};
