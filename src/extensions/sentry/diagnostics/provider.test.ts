import { describe, expect, it, vi } from 'vitest';
import { DIAGNOSTIC_LIMITS } from '../../../core/diagnostics/limits';
import { normalizeEvidence } from '../../../core/diagnostics/normalize';
import { EvidenceCollectionOptions } from '../../../types/Diagnostics';
import { SentryDiagnosticProvider } from './provider';

const ISSUE = '123';
const EVENT = 'abcdef123456';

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

function failure(failureId = ISSUE) {
  return {
    observerId: 'sentry-1',
    sourceType: 'sentry',
    failureId,
    link: 'https://sentry.io/organizations/acme/issues/123/',
  };
}

function provider(fetchMock: ReturnType<typeof vi.fn>) {
  return new SentryDiagnosticProvider({
    organization: 'acme',
    project: 'api',
    authToken: 'synthetic-sentry-token',
    fetch: fetchMock as any,
  });
}

const issue = (overrides: Record<string, unknown> = {}) => ({
  id: ISSUE,
  status: 'unresolved',
  title: 'TypeError: checkout total is undefined',
  shortId: 'API-123',
  level: 'error',
  count: 14,
  firstSeen: '2026-01-15T09:00:00Z',
  lastSeen: '2026-01-15T10:00:00Z',
  priority: 'high',
  permalink: 'https://sentry.io/organizations/acme/issues/123/',
  ...overrides,
});

const event = (overrides: Record<string, unknown> = {}) => ({
  eventID: EVENT,
  groupID: ISSUE,
  dateCreated: '2026-01-15T10:00:00Z',
  platform: 'javascript',
  type: 'error',
  title: 'TypeError: checkout total is undefined',
  message: 'checkout total is undefined',
  release: { version: 'api@2.14.0' },
  transaction: '/checkout',
  logger: 'checkout',
  culprit: 'CheckoutController.submit',
  tags: [
    { key: 'environment', value: 'production' },
    { key: 'service', value: 'checkout-api' },
    { key: 'user.email', value: 'user@example.test' },
  ],
  entries: [
    {
      type: 'exception',
      data: {
        values: [
          {
            type: 'TypeError',
            value: 'checkout total is undefined',
            module: 'checkout',
            mechanism: { type: 'onerror', handled: false },
            stacktrace: {
              frames: [
                { filename: 'src/checkout.ts', function: 'calculate', lineno: 40, colno: 7, in_app: true },
                { filename: 'src/checkout.ts', function: 'submit', lineno: 88, colno: 3, in_app: true },
              ],
            },
          },
        ],
      },
    },
  ],
  user: { id: 'user-1', email: 'user@example.test', ip_address: '203.0.113.1' },
  request: { headers: { Authorization: 'Bearer synthetic-user-token' }, data: { card: '4111' } },
  breadcrumbs: [{ message: 'sensitive breadcrumb' }],
  extra: { secret: 'SYNTHETIC_EXTRA_VALUE' },
  ...overrides,
});

function completeFetch(overrides: { issue?: any; event?: any; latestStatus?: number; oldest?: any } = {}) {
  return vi.fn(async (url: string) => {
    if (url.endsWith('/events/latest/')) {
      if (overrides.latestStatus) return response(overrides.latestStatus, {});
      return response(200, overrides.event ?? event());
    }
    if (url.endsWith('/events/oldest/')) return response(200, overrides.oldest ?? event({ eventID: 'oldest123' }));
    if (url.endsWith(`/issues/${ISSUE}/`)) return response(200, overrides.issue ?? issue());
    throw new Error(`unexpected url ${url}`);
  });
}

describe('SentryDiagnosticProvider', () => {
  it('collects issue, event, exception, in-app stack and release context', async () => {
    const fetchMock = completeFetch();
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('complete');
    expect(draft.items.map((item) => item.id)).toEqual(
      expect.arrayContaining([
        `issue:${ISSUE}`,
        `event:${EVENT}`,
        `exception:${EVENT}:0`,
        `stack:${EVENT}`,
        `resource:${EVENT}`,
      ])
    );
    expect(draft.items.find((item) => item.id === `stack:${EVENT}`)?.content).toContain('src/checkout.ts:40:7');
    expect(JSON.stringify(draft)).not.toContain('user@example.test');
    expect(JSON.stringify(draft)).not.toContain('4111');
    expect(JSON.stringify(draft)).not.toContain('sensitive breadcrumb');
    expect(JSON.stringify(draft)).not.toContain('SYNTHETIC_EXTRA_VALUE');
    expect(JSON.stringify(draft)).not.toContain('synthetic-user-token');

    const evidence = normalizeEvidence(draft, {
      observerId: 'sentry-1',
      failureId: ISSUE,
      sourceType: 'sentry',
      now: () => new Date('2026-01-15T17:00:00Z'),
      limits: DIAGNOSTIC_LIMITS,
      knownSecrets: ['synthetic-sentry-token'],
    });
    expect(evidence.schemaVersion).toBe(2);
    expect(evidence.completeness).toBe('complete');
  });

  it('falls back to the oldest event once and records the limitation', async () => {
    const fetchMock = completeFetch({ latestStatus: 404 });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('partial');
    expect(draft.limitations).toContain('latest_event_unavailable');
    expect(draft.items.map((item) => item.id)).toContain('event:oldest123');
  });

  it('rejects a mismatched issue id', async () => {
    const fetchMock = completeFetch({ issue: issue({ id: '999' }) });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('unavailable');
    expect(draft.limitations).toContain('issue_identity_mismatch');
  });

  it('rejects a resolved issue', async () => {
    const fetchMock = completeFetch({ issue: issue({ status: 'resolved' }) });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('unavailable');
    expect(draft.limitations).toContain('issue_not_unresolved');
  });

  it('rejects a mismatched event while retaining the issue item', async () => {
    const fetchMock = completeFetch({ event: event({ groupID: '999' }) });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('partial');
    expect(draft.items.map((item) => item.id)).toEqual([`issue:${ISSUE}`]);
    expect(draft.limitations).toContain('event_identity_mismatch');
  });

  it('retains the issue when the event is forbidden', async () => {
    const fetchMock = completeFetch({ latestStatus: 403 });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('partial');
    expect(draft.items.map((item) => item.id)).toEqual([`issue:${ISSUE}`]);
    expect(draft.limitations).toContain('event_forbidden');
  });

  it('uses a message event when no exception interface is present', async () => {
    const fetchMock = completeFetch({ event: event({ entries: [] }) });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('partial');
    expect(draft.items.map((item) => item.id)).toContain(`error:${EVENT}`);
    expect(draft.limitations).toContain('no_exception_interface');
  });

  it.each([
    [401, 'auth_failed'],
    [403, 'forbidden'],
    [404, 'issue_not_found'],
    [429, 'rate_limited'],
  ])('maps an issue HTTP %s to %s', async (status, limitation) => {
    const fetchMock = vi.fn().mockResolvedValue(response(status, {}));
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('unavailable');
    expect(draft.limitations).toContain(limitation);
  });

  it('retries an issue 5xx through the manager', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response(500, {}));
    await expect(provider(fetchMock).collectEvidence(failure(), options())).rejects.toThrow();
  });

  it('rejects a malformed or oversized issue response', async () => {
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

  it('reports event rate limits and malformed event bodies while retaining the issue', async () => {
    const limited = await provider(completeFetch({ latestStatus: 429 })).collectEvidence(failure(), options());
    expect(limited.completeness).toBe('partial');
    expect(limited.limitations).toContain('rate_limited');
    const malformed = await provider(
      vi.fn(async (url: string) => {
        if (url.endsWith('/events/latest/')) return response(200, 'not-json');
        if (url.endsWith('/events/oldest/')) return response(404, {});
        return response(200, issue());
      })
    ).collectEvidence(failure(), options());
    expect(malformed.completeness).toBe('partial');
    expect(malformed.limitations).toContain('invalid_response');
  });

  it('limits chained exceptions and reports missing in-app frames', async () => {
    const values = Array.from({ length: 7 }, (_, index) => ({
      type: 'Error',
      value: `error ${index}`,
      stacktrace: { frames: [{ filename: 'src/app.ts', function: 'run', lineno: 1, in_app: false }] },
    }));
    const fetchMock = completeFetch({ event: event({ entries: [{ type: 'exception', data: { values } }] }) });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.items.filter((item) => item.category === 'exception')).toHaveLength(5);
    expect(draft.limitations).toContain('no_inapp_frames');
  });

  it('rejects an event without id or with a different group', async () => {
    const missing = await provider(completeFetch({ event: event({ eventID: '' }) })).collectEvidence(
      failure(),
      options()
    );
    expect(missing.limitations).toContain('event_identity_mismatch');
    const different = await provider(completeFetch({ event: event({ groupID: '999' }) })).collectEvidence(
      failure(),
      options()
    );
    expect(different.limitations).toContain('event_identity_mismatch');
  });

  it('handles a minimal issue and event without optional fields', async () => {
    const fetchMock = completeFetch({
      issue: { id: ISSUE, status: 'unresolved' },
      event: { eventID: EVENT, groupID: ISSUE },
    });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('partial');
    expect(draft.items.map((item) => item.id)).toEqual([`issue:${ISSUE}`, `event:${EVENT}`]);
    expect(draft.limitations).toContain('no_error_signal');
    expect(draft.items[0].source?.url).toContain(`/issues/${ISSUE}/`);
  });

  it('rejects a malformed event and an event response that is too large', async () => {
    const malformed = await provider(
      vi.fn(async (url: string) => {
        if (url.endsWith('/events/latest/')) return response(200, []);
        return response(200, issue());
      })
    ).collectEvidence(failure(), options());
    expect(malformed.limitations).toContain('invalid_response');
    const oversized = await provider(
      vi.fn(async (url: string) => {
        if (url.endsWith('/events/latest/')) return response(200, '{}', { 'content-length': '9999999' });
        return response(200, issue());
      })
    ).collectEvidence(failure(), options());
    expect(oversized.limitations).toContain('response_too_large');
  });

  it('uses tag fallbacks for release and environment and omits an empty resource item', async () => {
    const tagged = event({
      release: undefined,
      tags: [
        { key: 'release', value: 'api@3.0.0' },
        { key: 'environment', value: 'staging' },
        { key: 'service', value: 'api' },
      ],
    });
    const withTags = await provider(completeFetch({ event: tagged })).collectEvidence(failure(), options());
    expect(withTags.items.find((item) => item.id === `resource:${EVENT}`)?.content).toContain('api@3.0.0');

    const empty = await provider(
      completeFetch({
        event: event({
          release: undefined,
          transaction: undefined,
          logger: undefined,
          platform: undefined,
          culprit: undefined,
          tags: [],
          entries: [{ type: 'exception', data: { values: [{ type: 'Error', value: 'x' }] } }],
        }),
      })
    ).collectEvidence(failure(), options());
    expect(empty.items.map((item) => item.id)).not.toContain(`resource:${EVENT}`);
  });

  it('reports an empty exception list as a message event or a missing signal', async () => {
    const emptyException = await provider(
      completeFetch({
        event: event({ entries: [{ type: 'exception', data: { values: [] } }], message: undefined, title: undefined }),
      })
    ).collectEvidence(failure(), options());
    expect(emptyException.limitations).toContain('no_error_signal');
  });

  it('keeps the issue when the event returns a 5xx', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith('/events/latest/')) return response(500, {});
      return response(200, issue());
    });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('partial');
    expect(draft.items.map((item) => item.id)).toEqual([`issue:${ISSUE}`]);
    expect(draft.limitations).toContain('request_failed');
  });

  it('reports a missing stack trace without inventing frames', async () => {
    const fetchMock = completeFetch({
      event: event({
        entries: [{ type: 'exception', data: { values: [{ type: 'TypeError', value: 'missing stack' }] } }],
      }),
    });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('partial');
    expect(draft.limitations).toContain('no_stacktrace');
    expect(draft.items.map((item) => item.id)).not.toContain(`stack:${EVENT}`);
  });
});
