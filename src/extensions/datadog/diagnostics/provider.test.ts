import { describe, expect, it, vi } from 'vitest';
import { DIAGNOSTIC_LIMITS } from '../../../core/diagnostics/limits';
import { normalizeEvidence } from '../../../core/diagnostics/normalize';
import { EvidenceCollectionOptions } from '../../../types/Diagnostics';
import { DatadogDiagnosticProvider } from './provider';
import { datadogFailureId } from '../identity';

const MONITOR = 1001;
const GROUP = 'env:prod,service:checkout';

function response(status: number, body: unknown, headers: Record<string, string> = {}) {
  const map: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) map[key.toLowerCase()] = value;
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string) => map[name.toLowerCase()] ?? null },
    body: null as null,
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  };
}

function options(): EvidenceCollectionOptions {
  return { signal: new AbortController().signal, limits: DIAGNOSTIC_LIMITS };
}

function failure(failureId = datadogFailureId(MONITOR, [GROUP])) {
  return {
    observerId: 'dd-1',
    sourceType: 'datadogMonitor',
    failureId,
    link: `https://app.datadoghq.com/monitors/${MONITOR}`,
  };
}

function provider(fetchMock: ReturnType<typeof vi.fn>, site = 'datadoghq.com') {
  return new DatadogDiagnosticProvider({
    site,
    apiKey: 'synthetic-dd-api',
    appKey: 'synthetic-dd-app',
    monitorId: MONITOR,
    fetch: fetchMock as any,
    now: () => new Date('2026-01-15T17:00:00Z'),
  });
}

const monitor = (overrides: Record<string, unknown> = {}) => ({
  id: MONITOR,
  name: 'Checkout latency',
  overall_state: 'Alert',
  type: 'metric alert',
  query: 'avg(last_5m):avg:http.request.duration{service:checkout} > 1000',
  priority: 2,
  modified: '2026-01-15T10:00:00Z',
  options: { thresholds: { critical: 1000, warning: 800, ok: 500 } },
  state: {
    groups: [
      {
        group: GROUP,
        status: 'Alert',
        last_triggered_ts: 1768471200,
        last_notified_ts: 1768471260,
      },
    ],
  },
  tags: ['env:prod', 'service:checkout', 'team:payments', 'host:secret-host', 'user.email:user@example.test'],
  message: 'Synthetic free-form message with @here and user@example.test',
  creator: { email: 'user@example.test', handle: 'user' },
  ...overrides,
});

function completeFetch(overrides: { monitor?: any; eventsStatus?: number; events?: any[] } = {}) {
  return vi.fn(async (url: string) => {
    if (url.includes('/api/v1/monitor/')) {
      return response(200, overrides.monitor ?? monitor());
    }
    if (url.includes('/api/v2/events/search')) {
      if (overrides.eventsStatus) return response(overrides.eventsStatus, {});
      return response(200, {
        data: overrides.events ?? [
          {
            id: 'event-1',
            attributes: {
              monitor_id: MONITOR,
              status: 'Alert',
              timestamp: '2026-01-15T10:00:00Z',
              monitor_groups: [GROUP],
              message: 'Synthetic event message',
              title: 'Synthetic event title',
            },
          },
        ],
      });
    }
    throw new Error(`unexpected url ${url}`);
  });
}

describe('DatadogDiagnosticProvider', () => {
  it('collects monitor, condition, group, activity, tags and bounded events without inventing metrics', async () => {
    const fetchMock = completeFetch();
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('complete');
    expect(draft.items.map((item) => item.id)).toEqual(
      expect.arrayContaining(['dd.monitor', 'dd.condition', 'dd.tags'])
    );
    expect(draft.items.some((item) => item.id.startsWith('dd.group.'))).toBe(true);
    expect(draft.items.some((item) => item.id.startsWith('dd.event.'))).toBe(true);
    expect(draft.items.some((item) => item.category === 'metric')).toBe(false);
    expect(JSON.stringify(draft)).not.toContain('user@example.test');
    expect(JSON.stringify(draft)).not.toContain('secret-host');
    expect(JSON.stringify(draft)).not.toContain('Synthetic free-form message');
    expect(JSON.stringify(draft)).not.toContain('Synthetic event message');

    const evidence = normalizeEvidence(draft, {
      observerId: 'dd-1',
      failureId: datadogFailureId(MONITOR, [GROUP]),
      sourceType: 'datadogMonitor',
      now: () => new Date('2026-01-15T17:00:00Z'),
      limits: DIAGNOSTIC_LIMITS,
      knownSecrets: ['synthetic-dd-api', 'synthetic-dd-app'],
    });
    expect(evidence.schemaVersion).toBe(2);
    expect(evidence.completeness).toBe('complete');
  });

  it('uses the sorted failing-group set as the occurrence identity', async () => {
    const groups = [
      { group: 'service:z', status: 'Alert', last_triggered_ts: 1 },
      { group: 'service:a', status: 'Warn', last_triggered_ts: 2 },
    ];
    const id = datadogFailureId(MONITOR, ['service:a', 'service:z']);
    const fetchMock = completeFetch({ monitor: monitor({ state: { groups } }) });
    const draft = await provider(fetchMock).collectEvidence(failure(id), options());
    expect(draft.completeness).toBe('complete');
    expect(draft.items.filter((item) => item.category === 'alert').length).toBeGreaterThanOrEqual(3);
  });

  it('rejects a monitor whose failing-group set changed', async () => {
    const fetchMock = completeFetch();
    const draft = await provider(fetchMock).collectEvidence(failure('dd:1001:deadbeef'), options());
    expect(draft.completeness).toBe('unavailable');
    expect(draft.items).toEqual([]);
    expect(draft.limitations).toContain('failure_identity_mismatch');
  });

  it('rejects unknown and malformed sites before any request or credential use', async () => {
    for (const site of ['unknown.example.test', '', 'https://datadoghq.com', 'datadoghq.com.evil.test']) {
      const fetchMock = vi.fn();
      const draft = await provider(fetchMock, site).collectEvidence(failure(), options());
      expect(draft.completeness).toBe('unavailable');
      expect(draft.limitations).toContain('unsupported_site');
      expect(fetchMock).not.toHaveBeenCalled();
    }
  });

  it('keeps monitor and condition when event search is forbidden', async () => {
    const fetchMock = completeFetch({ eventsStatus: 403 });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('partial');
    expect(draft.items.map((item) => item.id)).toEqual(expect.arrayContaining(['dd.monitor', 'dd.condition']));
    expect(draft.items.some((item) => item.id.startsWith('dd.group.'))).toBe(true);
    expect(draft.limitations).toContain('events_unavailable');
  });

  it('uses a monitor-level identity and partial evidence when groups are missing', async () => {
    const fetchMock = completeFetch({ monitor: monitor({ state: {} }) });
    const draft = await provider(fetchMock).collectEvidence(failure(datadogFailureId(MONITOR, ['*'])), options());
    expect(draft.completeness).toBe('partial');
    expect(draft.limitations).toContain('occurrence_group_missing');
  });

  it('discards an event for another monitor', async () => {
    const fetchMock = completeFetch({
      events: [
        {
          id: 'foreign',
          attributes: { monitor_id: 9999, status: 'Alert', timestamp: '2026-01-15T10:00:00Z' },
        },
      ],
    });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.items.some((item) => item.id.startsWith('dd.event.'))).toBe(false);
  });

  it.each([
    [401, 'auth_failed'],
    [403, 'forbidden'],
    [404, 'not_found'],
    [429, 'rate_limited'],
    [400, 'request_failed'],
  ])('maps a primary monitor HTTP %s to %s', async (status, limitation) => {
    const fetchMock = vi.fn().mockResolvedValue(response(status, {}));
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('unavailable');
    expect(draft.limitations).toContain(limitation);
  });

  it('retries the primary monitor on a 5xx through the manager', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response(500, {}));
    await expect(provider(fetchMock).collectEvidence(failure(), options())).rejects.toThrow();
  });

  it('falls back to group_states=all when the combined value is rejected', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(response(400, {}))
      .mockResolvedValueOnce(response(200, monitor()))
      .mockResolvedValueOnce(response(200, { data: [] }));
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('partial');
    expect(draft.limitations).toContain('group_states_unavailable');
  });

  it('rejects a non-failure monitor and a present but healthy group set', async () => {
    const ok = await provider(completeFetch({ monitor: monitor({ overall_state: 'OK' }) })).collectEvidence(
      failure(),
      options()
    );
    expect(ok.limitations).toContain('non_failure_state');
    const healthy = await provider(
      completeFetch({ monitor: monitor({ state: { groups: [{ group: GROUP, status: 'OK' }] } }) })
    ).collectEvidence(failure('dd:1001:deadbeef'), options());
    expect(healthy.limitations).toContain('no_failing_group');
  });

  it('handles malformed, oversized and invalid JSON monitor responses', async () => {
    const malformed = await provider(vi.fn().mockResolvedValue(response(200, 'not-json'))).collectEvidence(
      failure(),
      options()
    );
    expect(malformed.limitations).toContain('invalid_response');
    const oversized = await provider(
      vi.fn().mockResolvedValue(response(200, '{}', { 'content-length': '9999999' }))
    ).collectEvidence(failure(), options());
    expect(oversized.limitations).toContain('response_too_large');
  });

  it('caps groups, tags and events', async () => {
    const groups = Array.from({ length: 12 }, (_, index) => ({
      group: `service:${index}`,
      status: 'Alert',
      last_triggered_ts: 1768471200,
    }));
    const tags = Array.from({ length: 12 }, (_, index) => `team:${index}`);
    const id = datadogFailureId(
      MONITOR,
      groups.map((group) => group.group)
    );
    const events = Array.from({ length: 6 }, (_, index) => ({
      id: `event-${index}`,
      attributes: { monitor_id: MONITOR, status: 'Alert', timestamp: '2026-01-15T10:00:00Z' },
    }));
    const fetchMock = completeFetch({ monitor: monitor({ state: { groups }, tags }), events });
    const draft = await provider(fetchMock).collectEvidence(failure(id), options());
    expect(draft.limitations).toEqual(
      expect.arrayContaining(['groups_truncated', 'tags_truncated', 'events_truncated'])
    );
  });

  it('handles a minimal monitor without tags, thresholds or activity timestamps', async () => {
    const fetchMock = completeFetch({
      monitor: {
        id: MONITOR,
        overall_state: 'Alert',
        state: { groups: [{ group: GROUP, status: 'Alert' }] },
      },
      events: [],
    });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('complete');
    expect(draft.items.map((item) => item.id)).toEqual(expect.arrayContaining(['dd.monitor', 'dd.condition']));
    expect(draft.items.some((item) => item.id === 'dd.tags')).toBe(false);
    expect(draft.items.some((item) => item.id.endsWith('.activity'))).toBe(false);
  });

  it('discards malformed events and handles an event response without a data array', async () => {
    const malformed = completeFetch({ events: [null, { id: 'event-x', attributes: null }] });
    const malformedDraft = await provider(malformed).collectEvidence(failure(), options());
    expect(malformedDraft.completeness).toBe('complete');
    const missing = vi.fn(async (url: string) => {
      if (url.includes('/api/v1/monitor/')) return response(200, monitor());
      return response(200, { data: {} });
    });
    const draft = await provider(missing).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('partial');
    expect(draft.limitations).toContain('invalid_response');
  });

  it('uses exact API and application hosts for US1-FED and its legacy alias', async () => {
    for (const site of ['ddog-gov.com', 'dddog-gov.com']) {
      const fetchMock = completeFetch();
      const draft = await provider(fetchMock, site).collectEvidence(failure(), options());
      expect(fetchMock.mock.calls[0][0]).toContain('https://api.ddog-gov.com/');
      expect(draft.items[0].source?.url).toContain('https://app.ddog-gov.com/monitors/1001');
    }
  });
});
