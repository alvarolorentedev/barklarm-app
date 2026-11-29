import { describe, expect, it, vi } from 'vitest';
import { DIAGNOSTIC_LIMITS } from '../../../core/diagnostics/limits';
import { normalizeEvidence } from '../../../core/diagnostics/normalize';
import { EvidenceCollectionOptions } from '../../../types/Diagnostics';
import { GrafanaDiagnosticProvider } from './provider';
import { grafanaFailureId, GrafanaRule } from '../rules';

const URL = 'https://grafana.example.test';

function response(status: number, body: unknown, headers: Record<string, string> = {}) {
  const map: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) map[key.toLowerCase()] = value;
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string): string | null => map[name.toLowerCase()] ?? null },
    body: null as null,
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  };
}

function options(): EvidenceCollectionOptions {
  return { signal: new AbortController().signal, limits: DIAGNOSTIC_LIMITS };
}

function failure(failureId: string) {
  return { observerId: 'grafana-1', sourceType: 'grafana', failureId, link: `${URL}/alerting` };
}

function provider(fetchMock: ReturnType<typeof vi.fn>) {
  return new GrafanaDiagnosticProvider({ url: URL, authToken: 'synthetic-grafana-token', fetch: fetchMock as any });
}

const broken: GrafanaRule = {
  uid: 'broken-rule',
  name: 'Broken rule',
  health: 'error',
  state: 'alerting',
  lastError: 'failed to query datasource: connection refused',
  lastEvaluation: '2026-01-15T10:00:00Z',
  query: 'sum(rate(http_requests_total[5m])) > 10',
  duration: 300,
  keepFiringFor: 60,
  folderUid: 'folder-1',
  group: 'checkout',
  labels: { severity: 'critical', team: 'payments', service: 'checkout', env: 'prod' },
  annotations: { summary: 'Checkout errors are high' },
  queriedDatasourceUIDs: ['prometheus-1'],
};

const healthy: GrafanaRule = {
  uid: 'healthy-rule',
  name: 'Healthy but execErrState Error',
  health: 'ok',
  execErrState: 'Error',
} as GrafanaRule;

function body(rules: GrafanaRule[], status = 'success') {
  return { status, data: { groups: [{ name: 'checkout', rules }] } };
}

function completeFetch(rules: GrafanaRule[] = [broken, healthy]) {
  return vi.fn(async () => response(200, body(rules)));
}

describe('GrafanaDiagnosticProvider', () => {
  it('collects runtime rule error, condition, error and resource evidence', async () => {
    const fetchMock = completeFetch();
    const draft = await provider(fetchMock).collectEvidence(failure(grafanaFailureId([broken, healthy])), options());
    expect(draft.completeness).toBe('complete');
    expect(draft.items.map((item) => item.id)).toEqual(
      expect.arrayContaining([
        'grafana.rule.broken-rule',
        'grafana.condition.broken-rule',
        'grafana.error.broken-rule',
        'grafana.resource.broken-rule',
        'grafana.labels.broken-rule',
      ])
    );
    expect(draft.items.map((item) => item.id)).not.toContain('grafana.rule.healthy-rule');
    expect(JSON.stringify(draft)).not.toContain('synthetic-grafana-token');
    expect(JSON.stringify(draft)).not.toContain('alerts');

    const evidence = normalizeEvidence(draft, {
      observerId: 'grafana-1',
      failureId: grafanaFailureId([broken, healthy]),
      sourceType: 'grafana',
      now: () => new Date('2026-01-15T17:00:00Z'),
      limits: DIAGNOSTIC_LIMITS,
      knownSecrets: ['synthetic-grafana-token'],
    });
    expect(evidence.schemaVersion).toBe(2);
  });

  it('does not treat execErrState as runtime health', async () => {
    const fetchMock = completeFetch([healthy]);
    const draft = await provider(fetchMock).collectEvidence(failure(''), options());
    expect(draft.completeness).toBe('unavailable');
    expect(draft.limitations).toContain('no_execution_errors');
  });

  it('rejects a mismatched failing rule set', async () => {
    const fetchMock = completeFetch([broken]);
    const draft = await provider(fetchMock).collectEvidence(failure('other-rule'), options());
    expect(draft.completeness).toBe('unavailable');
    expect(draft.limitations).toContain('failure_identity_mismatch');
  });

  it('reports an empty lastError as partial', async () => {
    const fetchMock = completeFetch([{ ...broken, lastError: '' }]);
    const draft = await provider(fetchMock).collectEvidence(failure('broken-rule'), options());
    expect(draft.completeness).toBe('partial');
    expect(draft.limitations).toContain('rule_error_empty');
    expect(draft.items.map((item) => item.id)).toContain('grafana.rule.broken-rule');
  });

  it('fails closed when the runtime route is unavailable', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response(404, {}));
    const draft = await provider(fetchMock).collectEvidence(failure('broken-rule'), options());
    expect(draft.completeness).toBe('unavailable');
    expect(draft.limitations).toContain('rules_api_unavailable');
  });

  it('fails closed on a malformed rules body', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response(200, { status: 'success', data: {} }));
    const draft = await provider(fetchMock).collectEvidence(failure('broken-rule'), options());
    expect(draft.completeness).toBe('unavailable');
    expect(draft.limitations).toContain('rules_api_unavailable');
  });

  it.each([
    [401, 'auth_failed'],
    [403, 'forbidden'],
    [429, null],
    [500, null],
  ])('maps or retries a rules HTTP %s', async (status, limitation) => {
    const fetchMock = vi.fn().mockResolvedValue(response(status, {}));
    if (limitation) {
      const draft = await provider(fetchMock).collectEvidence(failure('broken-rule'), options());
      expect(draft.completeness).toBe('unavailable');
      expect(draft.limitations).toContain(limitation);
    } else {
      await expect(provider(fetchMock).collectEvidence(failure('broken-rule'), options())).rejects.toThrow();
    }
  });

  it('rejects a non-2xx, malformed or oversized rules response', async () => {
    const nonOk = await provider(vi.fn().mockResolvedValue(response(400, {}))).collectEvidence(
      failure('broken-rule'),
      options()
    );
    expect(nonOk.limitations).toContain('rules_api_unavailable');
    const malformed = await provider(vi.fn().mockResolvedValue(response(200, 'not-json'))).collectEvidence(
      failure('broken-rule'),
      options()
    );
    expect(malformed.limitations).toContain('rules_api_unavailable');
    const oversized = await provider(
      vi.fn().mockResolvedValue(response(200, '{}', { 'content-length': '9999999' }))
    ).collectEvidence(failure('broken-rule'), options());
    expect(oversized.limitations).toContain('rules_response_too_large');
  });

  it('caps the evidence rule list and emits label and datasource context', async () => {
    const rules = Array.from({ length: 11 }, (_, index) => ({
      uid: `rule-${index}`,
      name: `Rule ${index}`,
      health: 'error',
      lastError: `error ${index}`,
      labels: { severity: 'critical', team: 'payments', service: 'api', env: 'prod', summary: 's' },
      annotations: { summary: 'annotation' },
      queriedDatasourceUIDs: ['ds'],
    }));
    const fetchMock = vi.fn().mockResolvedValue(response(200, body(rules)));
    const draft = await provider(fetchMock).collectEvidence(
      failure(grafanaFailureId(rules as GrafanaRule[])),
      options()
    );
    expect(draft.completeness).toBe('partial');
    expect(draft.limitations).toContain('items_truncated');
    expect(draft.items.some((item) => item.id === 'grafana.labels.rule-0')).toBe(true);
    expect(draft.items.some((item) => item.id === 'grafana.resource.rule-0')).toBe(true);
  });

  it('handles a minimal failing rule without optional fields', async () => {
    const fetchMock = completeFetch([{ uid: 'minimal', health: 'error' } as GrafanaRule]);
    const draft = await provider(fetchMock).collectEvidence(failure('minimal'), options());
    expect(draft.completeness).toBe('partial');
    expect(draft.limitations).toContain('rule_error_empty');
    expect(draft.items.map((item) => item.id)).toEqual([
      'grafana.rule.minimal',
      'grafana.condition.minimal',
      'grafana.resource.minimal',
    ]);
  });

  it('fails closed when the parse cap is exceeded', async () => {
    const rules = Array.from({ length: 1001 }, (_, index) => ({
      uid: `rule-${index}`,
      name: `Rule ${index}`,
      health: 'ok',
    }));
    const fetchMock = vi.fn().mockResolvedValue(response(200, body(rules)));
    const draft = await provider(fetchMock).collectEvidence(failure(''), options());
    expect(draft.completeness).toBe('unavailable');
    expect(draft.limitations).toContain('rules_truncated');
  });
});
