import { describe, expect, it, vi } from 'vitest';
import { DIAGNOSTIC_LIMITS } from '../../../core/diagnostics/limits';
import { normalizeEvidence } from '../../../core/diagnostics/normalize';
import { EvidenceCollectionOptions } from '../../../types/Diagnostics';
import { GraylogDiagnosticProvider } from './provider';

const BASE = 'https://graylog.example.test';
const STREAM = '5f0f0f0f0f0f0f0f0f0f0f0f';
const ALERT = 'alert-1';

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

function failure(failureId = ALERT) {
  return { observerId: 'graylog-1', sourceType: 'graylog', failureId, link: `${BASE}/alerts/${STREAM}` };
}

function provider(
  fetchMock: ReturnType<typeof vi.fn>,
  overrides: { streamId?: string; now?: Date; url?: string } = {}
) {
  return new GraylogDiagnosticProvider({
    url: overrides.url ?? BASE,
    username: 'synthetic-token',
    password: 'token',
    streamId: overrides.streamId ?? STREAM,
    fetch: fetchMock as any,
    now: () => overrides.now ?? new Date('2026-01-15T17:00:00Z'),
  });
}

const alert = (overrides: Record<string, unknown> = {}) => ({
  id: ALERT,
  description: 'HTTP 5xx rate above threshold',
  stream_id: STREAM,
  condition_id: 'condition-1',
  triggered_at: '2026-01-15T10:00:00Z',
  resolved_at: null as null,
  is_interval: false,
  condition_parameters: {
    type: 'field_value',
    field: 'status',
    value: '500',
    threshold: 10,
    threshold_type: 'more than',
    time: 300,
    backlog: 0,
  },
  ...overrides,
});

function completeFetch(overrides: { alert?: any; searchStatus?: number; messages?: any[] } = {}) {
  return vi.fn(async (url: string) => {
    if (url.includes('/alerts/paginated')) {
      return response(200, { total: 1, alerts: [overrides.alert ?? alert()] });
    }
    if (url.includes('/api/search/universal/absolute')) {
      if (overrides.searchStatus) return response(overrides.searchStatus, {});
      return response(200, {
        messages: overrides.messages ?? [
          {
            message: {
              _id: 'message-1',
              timestamp: '2026-01-15T09:59:00Z',
              source: 'checkout-api',
              message: 'HTTP 500 from checkout',
            },
          },
          {
            message: {
              _id: 'message-2',
              timestamp: '2026-01-15T09:59:30Z',
              source: '203.0.113.9',
              message: 'request failed for user@example.test',
            },
          },
        ],
      });
    }
    throw new Error(`unexpected url ${url}`);
  });
}

describe('GraylogDiagnosticProvider', () => {
  it('collects the exact unresolved legacy alert, condition and bounded logs', async () => {
    const fetchMock = completeFetch();
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('complete');
    expect(draft.items.map((item) => item.id)).toEqual(
      expect.arrayContaining([`alert:${ALERT}`, `condition:${ALERT}`, 'log:message-1', 'log:message-2'])
    );
    expect(JSON.stringify(draft)).not.toContain('203.0.113.9');
    expect(JSON.stringify(draft)).not.toContain('synthetic-token');
    const searchUrl = fetchMock.mock.calls.map((call) => String(call[0])).find((url) => url.includes('/search/'));
    expect(searchUrl).toContain('filter=streams%3A5f0f0f0f0f0f0f0f0f0f0f0f');
    expect(searchUrl).toContain('limit=10');
    expect(searchUrl).toContain('decorate=false');

    const evidence = normalizeEvidence(draft, {
      observerId: 'graylog-1',
      failureId: ALERT,
      sourceType: 'graylog',
      now: () => new Date('2026-01-15T17:00:00Z'),
      limits: DIAGNOSTIC_LIMITS,
      knownSecrets: ['synthetic-token'],
    });
    expect(evidence.schemaVersion).toBe(2);
  });

  it('rejects a resolved alert', async () => {
    const fetchMock = completeFetch({ alert: alert({ resolved_at: '2026-01-15T10:05:00Z' }) });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('unavailable');
    expect(draft.limitations).toContain('alert_not_unresolved');
  });

  it('retains alert and condition when log search is forbidden', async () => {
    const fetchMock = completeFetch({ searchStatus: 403 });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('partial');
    expect(draft.items.map((item) => item.id)).toEqual([`alert:${ALERT}`, `condition:${ALERT}`]);
    expect(draft.limitations).toContain('search_forbidden');
  });

  it('reports a removed legacy alert API without falling back', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response(404, {}));
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('unavailable');
    expect(draft.limitations).toContain('legacy_alerts_removed');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('requires a stream id for legacy mode', async () => {
    const fetchMock = vi.fn();
    const draft = await provider(fetchMock, { streamId: '' }).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('unavailable');
    expect(draft.limitations).toContain('stream_required');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(['stream-1', '../stream', 0, false, '5f0f0f0f0f0f0f0f0f0f0', '5f0f0f0f0f0f0f0f0f0f0f0f0'])(
    'rejects invalid stream id %s before any request',
    async (streamId) => {
      const fetchMock = vi.fn();
      const draft = await provider(fetchMock, { streamId: streamId as any }).collectEvidence(failure(), options());
      expect(draft.completeness).toBe('unavailable');
      expect(draft.limitations).toContain('invalid_stream_id');
      expect(fetchMock).not.toHaveBeenCalled();
    }
  );

  it('rejects remote HTTP endpoints before transmitting Basic credentials', async () => {
    const fetchMock = vi.fn();
    const draft = await provider(fetchMock, { url: 'http://graylog.example.test' }).collectEvidence(
      failure(),
      options()
    );
    expect(draft.completeness).toBe('unavailable');
    expect(draft.limitations).toContain('insecure_transport');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('accepts HTTPS and loopback HTTP endpoints and preserves a base path', async () => {
    for (const url of ['https://graylog.example.test', 'http://127.0.0.1:9000', 'http://localhost/graylog']) {
      const fetchMock = completeFetch();
      const draft = await provider(fetchMock, { url }).collectEvidence(failure(), options());
      expect(draft.completeness).toBe('complete');
      expect(fetchMock.mock.calls.map((call) => String(call[0])).every((request) => request.startsWith(url))).toBe(
        true
      );
    }
    const basePath = completeFetch();
    await provider(basePath, { url: 'https://graylog.example.test/base' }).collectEvidence(failure(), options());
    expect(basePath.mock.calls[0][0]).toContain('/base/api/streams/');
  });

  it.each([
    'not-a-url',
    'ftp://graylog.example.test',
    'https://user:pass@graylog.example.test',
    'https://graylog.example.test?token=x',
    'https://graylog.example.test#fragment',
  ])('rejects malformed or credential-bearing endpoint %s before any request', async (url) => {
    const fetchMock = vi.fn();
    const draft = await provider(fetchMock, { url }).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('unavailable');
    expect(draft.limitations).toContain('invalid_url');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('escapes the condition query and clamps an oversized window', async () => {
    const fetchMock = completeFetch({
      alert: alert({
        condition_parameters: {
          type: 'field_value',
          field: 'status',
          value: '500 OR *',
          time: 3600,
        },
      }),
    });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.limitations).toContain('log_window_clamped');
    const searchUrl = fetchMock.mock.calls.map((call) => String(call[0])).find((url) => url.includes('/search/'));
    const query = new URL(searchUrl || '').searchParams.get('query');
    expect(query).toBe('status:"500 OR *"');
  });

  it.each([
    ['OR', 'foo OR bar', 'status:"foo OR bar"'],
    ['AND', 'foo AND bar', 'status:"foo AND bar"'],
    ['NOT', 'foo NOT bar', 'status:"foo NOT bar"'],
    ['parentheses', '(foo)', 'status:"(foo)"'],
    ['brackets', '[foo]', 'status:"[foo]"'],
    ['wildcard', 'foo*', 'status:"foo*"'],
    ['quotes', 'foo"bar', 'status:"foo\\"bar"'],
    ['backslash', 'foo\\bar', 'status:"foo\\\\bar"'],
    ['whitespace', ' foo  bar ', 'status:" foo  bar "'],
    ['reserved', '+ - && || ! { } ^ ~ ? : /', 'status:"+ - && || ! { } ^ ~ ? : /"'],
  ])('quotes %s in a condition value without broadening the query', async (_name, value, expected) => {
    const fetchMock = completeFetch({
      alert: alert({ condition_parameters: { type: 'field_value', field: 'status', value } }),
    });
    await provider(fetchMock).collectEvidence(failure(), options());
    const searchUrl = fetchMock.mock.calls.map((call) => String(call[0])).find((url) => url.includes('/search/'));
    expect(new URL(searchUrl || '').searchParams.get('query')).toBe(expected);
  });

  it('does not search when the condition field is not a safe literal field name', async () => {
    const fetchMock = completeFetch({
      alert: alert({ condition_parameters: { type: 'field_value', field: 'status:500 OR *', value: 'x' } }),
    });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.limitations).toContain('query_invalid');
    expect(fetchMock.mock.calls.map((call) => String(call[0])).some((url) => url.includes('/search/'))).toBe(false);
  });

  it('skips log retrieval for an excessively long literal value', async () => {
    const fetchMock = completeFetch({
      alert: alert({ condition_parameters: { type: 'field_value', field: 'status', value: 'x'.repeat(600) } }),
    });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.limitations).toContain('query_invalid');
    expect(fetchMock.mock.calls.map((call) => String(call[0])).some((url) => url.includes('/search/'))).toBe(false);
  });

  it.each([
    ['missing field', { type: 'field_value', value: 'x' }],
    ['missing value', { type: 'field_value', field: 'status' }],
    ['numeric value', { type: 'field_value', field: 'status', value: 500 }],
    ['unsupported type', { type: 'unknown', field: 'status', value: 'x' }],
    ['invalid field', { type: 'field_content', field: 'status:500 OR *', value: 'x' }],
    ['prohibited field', { type: 'field_value', field: '-status', value: 'x' }],
    ['AND field', { type: 'field_value', field: 'AND', value: 'x' }],
    ['OR field', { type: 'field_value', field: 'OR', value: 'x' }],
    ['NOT field', { type: 'field_value', field: 'NOT', value: 'x' }],
  ])('skips log retrieval for a malformed condition: %s', async (_name, parameters) => {
    const fetchMock = completeFetch({ alert: alert({ condition_parameters: parameters }) });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.limitations).toContain('query_invalid');
    expect(fetchMock.mock.calls.map((call) => String(call[0])).some((url) => url.includes('/search/'))).toBe(false);
  });

  it('reports an alert identity mismatch as not found', async () => {
    const fetchMock = completeFetch({ alert: alert({ id: 'different-alert' }) });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('unavailable');
    expect(draft.limitations).toContain('alert_not_found');
  });

  it.each([
    [401, 'auth_failed'],
    [403, 'forbidden'],
    [429, 'rate_limited'],
    [500, null],
  ])('maps or retries an alerts HTTP %s', async (status, limitation) => {
    const fetchMock = vi.fn().mockResolvedValue(response(status, {}));
    if (limitation) {
      const draft = await provider(fetchMock).collectEvidence(failure(), options());
      expect(draft.completeness).toBe('unavailable');
      expect(draft.limitations).toContain(limitation);
    } else {
      await expect(provider(fetchMock).collectEvidence(failure(), options())).rejects.toThrow();
    }
  });

  it('rejects an empty, malformed or oversized alert response', async () => {
    const malformed = await provider(vi.fn().mockResolvedValue(response(200, 'not-json'))).collectEvidence(
      failure(),
      options()
    );
    expect(malformed.limitations).toContain('invalid_response');
    const missing = await provider(vi.fn().mockResolvedValue(response(200, { alerts: 'no' }))).collectEvidence(
      failure(),
      options()
    );
    expect(missing.limitations).toContain('invalid_response');
    const oversized = await provider(
      vi.fn().mockResolvedValue(response(200, '{}', { 'content-length': '9999999' }))
    ).collectEvidence(failure(), options());
    expect(oversized.limitations).toContain('response_too_large');
  });

  it.each([401, 403, 404, 429, 500])('keeps the alert when log search returns HTTP %s', async (status) => {
    const fetchMock = completeFetch({ searchStatus: status });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('partial');
    expect(draft.items.map((item) => item.id)).toEqual([`alert:${ALERT}`, `condition:${ALERT}`]);
    expect(draft.limitations.length).toBeGreaterThan(0);
  });

  it('handles message-count conditions, empty logs and unmatched alert ids', async () => {
    const messageCount = completeFetch({
      alert: alert({ condition_parameters: { type: 'message_count', threshold: 10, time: 120 } }),
    });
    const draft = await provider(messageCount).collectEvidence(failure(), options());
    expect(draft.items.find((item) => item.id === `condition:${ALERT}`)?.content).toContain('threshold: 10');
    const empty = completeFetch({ messages: [] });
    const emptyDraft = await provider(empty).collectEvidence(failure(), options());
    expect(emptyDraft.completeness).toBe('complete');
    const different = completeFetch({ alert: alert({ id: 'other' }) });
    const mismatch = await provider(different).collectEvidence(failure(), options());
    expect(mismatch.limitations).toContain('alert_not_found');
  });

  it('rejects an invalid triggered timestamp', async () => {
    const fetchMock = completeFetch({ alert: alert({ triggered_at: 'not-a-date' }) });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.limitations).toContain('invalid_response');
  });

  it('does not broaden a search when condition parameters are missing', async () => {
    const fetchMock = completeFetch({
      alert: { id: ALERT, triggered_at: '2026-01-15T10:00:00Z', resolved_at: null, condition_parameters: null },
      messages: [],
    });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('partial');
    expect(draft.limitations).toContain('query_invalid');
    expect(draft.items.map((item) => item.id)).toEqual([`alert:${ALERT}`]);
    expect(fetchMock.mock.calls.map((call) => String(call[0])).some((url) => url.includes('/search/'))).toBe(false);
  });

  it('handles missing message ids, sources and timestamps', async () => {
    const fetchMock = completeFetch({
      messages: [
        { message: { message: 'first' } },
        { message: { _id: 'm2', timestamp: '2026-01-15T09:59:00Z', source: 'host', message: 'second' } },
        { message: { _id: 'm3', timestamp: '2026-01-15T09:59:30Z', source: '203.0.113.9', message: 'third' } },
      ],
    });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.items.map((item) => item.id)).toEqual(expect.arrayContaining([`log:message-0`, 'log:m2', 'log:m3']));
    expect(JSON.stringify(draft)).not.toContain('203.0.113.9');
  });

  it('keeps the legacy path explicit when the endpoint is absent', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response(404, {}));
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.summary).toContain('legacy alerts API');
  });
});
