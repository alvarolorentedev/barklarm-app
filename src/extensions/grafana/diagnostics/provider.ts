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
import { failingGrafanaRules, grafanaFailureId, grafanaRuleTitle, parseGrafanaRules } from '../rules';

const ALLOWED_LABELS = ['severity', 'team', 'service', 'env', 'summary'];
const MAX_EVIDENCE_RULES = 10;

function labelLines(labels: Record<string, unknown> | undefined): string[] {
  if (!labels) return [];
  return ALLOWED_LABELS.filter((key) => labels[key] !== undefined)
    .slice(0, 5)
    .map((key) => `${key}: ${String(labels[key]).slice(0, 200)}`);
}

export type GrafanaDiagnosticOptions = {
  url: string;
  authToken?: string;
  fetch?: FetchLike;
};

export class GrafanaDiagnosticProvider implements DiagnosticProvider {
  readonly sourceType = 'grafana';
  readonly refreshPolicy = 'evolving' as const;
  private readonly fetchImpl: FetchLike;
  private readonly baseUrl: string;

  constructor(private readonly options: GrafanaDiagnosticOptions) {
    this.fetchImpl = options.fetch ?? fetchWrapper;
    this.baseUrl = options.url.replace(/\/+$/, '');
  }

  async collectEvidence(failure: FailureReference, options: EvidenceCollectionOptions): Promise<EvidenceDraft> {
    const response = await requestWithDeadline(
      this.fetchImpl,
      `${this.baseUrl}/api/prometheus/grafana/api/v1/rules`,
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
      return unavailable('auth_failed');
    }
    if (status === 403) {
      discardResponse(response);
      return unavailable('forbidden');
    }
    if (status === 404 || status === 405) {
      discardResponse(response);
      return unavailable('rules_api_unavailable');
    }
    if (status === 429 || status >= 500) {
      discardResponse(response);
      throw new Error(`grafana ${status}`);
    }
    if (!isOkResponse(response, status) || status < 200 || status >= 300) {
      discardResponse(response);
      return unavailable('rules_api_unavailable');
    }
    const body = await readBoundedBody(response, options.limits.maxResponseBytes);
    if (body.tooLarge || body.truncated) return unavailable('rules_response_too_large');
    let data: unknown;
    try {
      data = JSON.parse(body.text);
    } catch {
      return unavailable('rules_api_unavailable');
    }
    const parsed = parseGrafanaRules(data);
    if (!parsed) return unavailable('rules_api_unavailable');
    if (parsed.truncated) return unavailable('rules_truncated');
    const failing = failingGrafanaRules(parsed.rules);
    if (failing.length === 0) return unavailable('no_execution_errors');
    const expected = grafanaFailureId(parsed.rules);
    if (expected !== failure.failureId) return unavailable('failure_identity_mismatch');

    const sourceUrl = safeHttpUrl(`${this.baseUrl}/alerting`);
    const limitations = new Set<string>();
    if (failing.length > MAX_EVIDENCE_RULES) limitations.add('items_truncated');
    const items: EvidenceItem[] = [];
    for (const rule of failing.slice(0, MAX_EVIDENCE_RULES)) {
      const source = sourceUrl ? { url: sourceUrl, label: grafanaRuleTitle(rule) } : undefined;
      const timestamp = rule.lastEvaluation;
      items.push({
        id: `grafana.rule.${rule.uid}`,
        category: 'alert',
        title: `Grafana rule: ${grafanaRuleTitle(rule)}`,
        content: contentLines([
          contentLine('Rule', rule.uid),
          contentLine('Name', rule.name),
          contentLine('Health', rule.health),
          contentLine('State', rule.state),
          contentLine('Folder', rule.folderUid),
          contentLine('Group', rule.group),
        ]),
        ...(source ? { source } : {}),
        ...(timestamp ? { timestamp } : {}),
        metadata: {
          provider: 'grafana',
          ruleId: rule.uid,
          status: 'error',
          ...(rule.folderUid ? { resource: rule.folderUid.slice(0, 200) } : {}),
        },
      });
      items.push({
        id: `grafana.condition.${rule.uid}`,
        category: 'condition',
        title: `Grafana rule condition: ${grafanaRuleTitle(rule)}`,
        content: contentLines([
          contentLine('Query', rule.query),
          contentLine('Duration', rule.duration),
          contentLine('Keep firing for', rule.keepFiringFor),
        ]),
        ...(source ? { source } : {}),
        ...(timestamp ? { timestamp } : {}),
        metadata: { provider: 'grafana', ruleId: rule.uid },
      });
      if (!rule.lastError || !rule.lastError.trim()) {
        limitations.add('rule_error_empty');
      } else {
        items.push({
          id: `grafana.error.${rule.uid}`,
          category: 'error',
          title: `Grafana rule execution error: ${grafanaRuleTitle(rule)}`,
          content: rule.lastError.slice(0, 1500),
          ...(source ? { source } : {}),
          ...(timestamp ? { timestamp } : {}),
          metadata: { provider: 'grafana', ruleId: rule.uid, status: 'error' },
        });
      }
      const datasources = rule.queriedDatasourceUIDs?.slice(0, 10) || [];
      if (rule.folderUid || rule.group || datasources.length > 0) {
        items.push({
          id: `grafana.resource.${rule.uid}`,
          category: 'resource',
          title: `Grafana rule resources: ${grafanaRuleTitle(rule)}`,
          content: contentLines([
            contentLine('Folder', rule.folderUid),
            contentLine('Group', rule.group),
            contentLine('Datasources', datasources.join(', ')),
          ]),
          ...(source ? { source } : {}),
          metadata: { provider: 'grafana', ruleId: rule.uid },
        });
      }
      const labels = labelLines(rule.labels);
      const annotations = labelLines(rule.annotations);
      if (labels.length > 0 || annotations.length > 0) {
        items.push({
          id: `grafana.labels.${rule.uid}`,
          category: 'resource',
          title: `Grafana rule labels: ${grafanaRuleTitle(rule)}`,
          content: contentLines([...labels, ...annotations]),
          ...(source ? { source } : {}),
          metadata: {
            provider: 'grafana',
            ruleId: rule.uid,
            ...(typeof rule.labels?.service === 'string' ? { service: rule.labels.service.slice(0, 200) } : {}),
            ...(typeof rule.labels?.env === 'string' ? { environment: rule.labels.env.slice(0, 200) } : {}),
            ...(typeof rule.labels?.severity === 'string' ? { severity: rule.labels.severity.slice(0, 200) } : {}),
          },
        });
      }
    }

    if (limitations.size > 0) {
      return partial(`Grafana has ${failing.length} rule execution error(s); evidence is partial.`, items, limitations);
    }
    return {
      completeness: 'complete',
      summary: `Grafana has ${failing.length} rule execution error(s).`,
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
  auth_failed: 'Grafana rejected the configured credentials',
  forbidden: 'the configured credentials cannot read alert rules',
  rules_api_unavailable: 'the Grafana runtime rules API is unavailable',
  rules_response_too_large: 'the Grafana rules response exceeded the diagnostic limit',
  rules_truncated: 'the Grafana rules response exceeded the parse limit',
  no_execution_errors: 'no Grafana rule has a runtime execution error',
  failure_identity_mismatch: 'the Grafana failing-rule set changed before collection',
};
