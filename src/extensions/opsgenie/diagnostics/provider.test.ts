import { describe, expect, it, vi } from 'vitest';
import { DIAGNOSTIC_LIMITS } from '../../../core/diagnostics/limits';
import { normalizeEvidence } from '../../../core/diagnostics/normalize';
import { EvidenceCollectionOptions } from '../../../types/Diagnostics';
import { OpsgenieDiagnosticProvider } from './provider';

const HOST = 'opsgenie.com';
const ID = '70413a06-38d6-4c85-92b8-5ebc900d42e2';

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

function failure(failureId = ID) {
  return {
    observerId: 'og-1',
    sourceType: 'opsgenie',
    failureId,
    link: `https://app.opsgenie.com/alert/detail/${ID}/details`,
  };
}

function provider(fetchMock: ReturnType<typeof vi.fn>, host = HOST) {
  return new OpsgenieDiagnosticProvider({
    host,
    apiKey: 'synthetic-opsgenie-key',
    identifier: ID,
    fetch: fetchMock as any,
  });
}

const alert = (overrides: Record<string, unknown> = {}) => ({
  id: ID,
  tinyId: '1791',
  alias: 'checkout-latency',
  message: 'Checkout latency is above threshold',
  status: 'open',
  acknowledged: false,
  priority: 'P2',
  source: 'Datadog',
  entity: 'checkout-api',
  count: 5,
  createdAt: '2026-01-15T09:00:00Z',
  updatedAt: '2026-01-15T10:00:00Z',
  lastOccurredAt: '2026-01-15T10:00:00Z',
  snoozed: false,
  snoozedUntil: '2026-01-15T11:00:00Z',
  integration: { name: 'Datadog', type: 'API' },
  actions: ['Restart'],
  tags: ['env:prod', 'service:checkout', 'unlisted:value'],
  report: { ackTime: 120, closeTime: 0, acknowledgedBy: 'user@example.test', closedBy: 'user@example.test' },
  description: 'Free-form customer description',
  details: { secret: 'SYNTHETIC_DETAIL' },
  responders: [{ name: 'user@example.test' }],
  owner: 'user@example.test',
  ...overrides,
});

describe('OpsgenieDiagnosticProvider', () => {
  it('collects minimal alert, resource and activity evidence without excluded fields', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response(200, { data: alert() }));
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('complete');
    expect(draft.items.map((item) => item.id)).toEqual(['og.alert', 'og.resource', 'og.activity', 'og.timings']);
    expect(JSON.stringify(draft)).not.toContain('Free-form customer description');
    expect(JSON.stringify(draft)).not.toContain('SYNTHETIC_DETAIL');
    expect(JSON.stringify(draft)).not.toContain('user@example.test');
    expect(JSON.stringify(draft)).not.toContain('synthetic-opsgenie-key');

    const evidence = normalizeEvidence(draft, {
      observerId: 'og-1',
      failureId: ID,
      sourceType: 'opsgenie',
      now: () => new Date('2026-01-15T17:00:00Z'),
      limits: DIAGNOSTIC_LIMITS,
      knownSecrets: ['synthetic-opsgenie-key'],
    });
    expect(evidence.schemaVersion).toBe(2);
  });

  it('treats an acknowledged open alert as unresolved', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response(200, { data: alert({ status: 'open', acknowledged: true }) }));
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('complete');
    expect(draft.items[0].content).toContain('Status: open');
  });

  it('does not treat an undocumented acked value as a verified failure', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(response(200, { data: alert({ status: 'acked', acknowledged: true }) }));
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('unavailable');
    expect(draft.items).toEqual([]);
    expect(draft.limitations).toContain('status_unverified');
  });

  it('does not turn a closed or unknown alert into a failure', async () => {
    const closed = await provider(
      vi.fn().mockResolvedValue(response(200, { data: alert({ status: 'closed' }) }))
    ).collectEvidence(failure(), options());
    expect(closed.completeness).toBe('unavailable');
    expect(closed.limitations).toContain('alert_not_open');

    const unknown = await provider(
      vi.fn().mockResolvedValue(response(200, { data: alert({ status: 'weird' }) }))
    ).collectEvidence(failure(), options());
    expect(unknown.completeness).toBe('unavailable');
    expect(unknown.limitations).toContain('status_unverified');
  });

  it('rejects a mismatched alert id', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response(200, { data: alert({ id: 'different' }) }));
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('unavailable');
    expect(draft.limitations).toContain('alert_identity_mismatch');
  });

  it('reports product unavailability on 410 without a client-side date gate', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response(410, {}));
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('unavailable');
    expect(draft.limitations).toContain('product_unavailable');
  });

  it.each([
    [401, 'permission_denied'],
    [403, 'permission_denied'],
    [404, 'alert_not_found'],
    [410, 'product_unavailable'],
  ])('maps an alert HTTP %s to %s', async (status, limitation) => {
    const fetchMock = vi.fn().mockResolvedValue(response(status, {}));
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('unavailable');
    expect(draft.limitations).toContain(limitation);
  });

  it.each([429, 500])('retries an alert HTTP %s through the manager', async (status) => {
    const fetchMock = vi.fn().mockResolvedValue(response(status, {}));
    await expect(provider(fetchMock).collectEvidence(failure(), options())).rejects.toThrow();
  });

  it('rejects empty, malformed, oversized and non-open responses', async () => {
    const malformed = await provider(vi.fn().mockResolvedValue(response(200, 'not-json'))).collectEvidence(
      failure(),
      options()
    );
    expect(malformed.limitations).toContain('invalid_response');
    const oversized = await provider(
      vi.fn().mockResolvedValue(response(200, '{}', { 'content-length': '9999999' }))
    ).collectEvidence(failure(), options());
    expect(oversized.limitations).toContain('response_too_large');
    const missingStatus = await provider(
      vi.fn().mockResolvedValue(response(200, { data: { id: ID } }))
    ).collectEvidence(failure(), options());
    expect(missingStatus.limitations).toContain('invalid_response');
  });

  it('reports missing activity and timings as partial without inventing fields', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      response(200, {
        data: {
          id: ID,
          message: '',
          status: 'open',
          tags: ['unlisted:value'],
          actions: [],
        },
      })
    );
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('partial');
    expect(draft.limitations).toContain('activity_unavailable');
    expect(draft.items.map((item) => item.id)).toEqual(['og.alert']);
  });

  it('keeps a long message bounded and rejects an unapproved tag', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        response(200, { data: alert({ message: 'x'.repeat(400), tags: ['env:prod', 'secret:value'] }) })
      );
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('partial');
    expect(draft.limitations).toContain('content_truncated');
    expect(JSON.stringify(draft)).not.toContain('secret:value');
  });

  it('rejects a body without a data object or alert id', async () => {
    const noData = await provider(vi.fn().mockResolvedValue(response(200, {}))).collectEvidence(failure(), options());
    expect(noData.limitations).toContain('invalid_response');
    const noId = await provider(vi.fn().mockResolvedValue(response(200, { data: { status: 'open' } }))).collectEvidence(
      failure(),
      options()
    );
    expect(noId.limitations).toContain('alert_identity_mismatch');
  });

  it('rejects an unsupported host before any request', async () => {
    const fetchMock = vi.fn();
    const draft = await provider(fetchMock, 'example.test').collectEvidence(failure(), options());
    expect(draft.completeness).toBe('unavailable');
    expect(draft.limitations).toContain('unsupported_host');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
