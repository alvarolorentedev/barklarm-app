import { describe, expect, it, vi } from 'vitest';
import { DIAGNOSTIC_LIMITS } from '../../../core/diagnostics/limits';
import { normalizeEvidence } from '../../../core/diagnostics/normalize';
import { EvidenceCollectionOptions } from '../../../types/Diagnostics';
import { AzureDevOpsDiagnosticProvider } from './provider';

const BASE = 'https://dev.azure.com/acme';
const BUILD_ID = 7101;
const PIPELINE_ID = 42;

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

function options(overrides: Partial<EvidenceCollectionOptions['limits']> = {}): EvidenceCollectionOptions {
  return { signal: new AbortController().signal, limits: { ...DIAGNOSTIC_LIMITS, ...overrides } };
}

function failure(failureId = String(BUILD_ID)) {
  return {
    observerId: 'azure-1',
    sourceType: 'azureDevOps',
    failureId,
    link: `${BASE}/acme/_build/results?buildId=${BUILD_ID}`,
  };
}

function provider(fetchMock: ReturnType<typeof vi.fn>) {
  return new AzureDevOpsDiagnosticProvider({
    orgUrl: BASE,
    project: 'acme',
    pipelineId: PIPELINE_ID,
    authToken: 'synthetic-pat-value',
    fetch: fetchMock as any,
  });
}

const build = (overrides: Record<string, unknown> = {}) => ({
  id: BUILD_ID,
  buildNumber: '20260115.1',
  status: 'completed',
  result: 'failed',
  definition: { id: PIPELINE_ID },
  sourceBranch: 'refs/heads/main',
  sourceVersion: 'abc123',
  queueTime: '2026-01-15T10:00:00Z',
  startTime: '2026-01-15T10:00:05Z',
  finishTime: '2026-01-15T10:04:00Z',
  _links: { web: { href: `${BASE}/acme/_build/results?buildId=${BUILD_ID}` } },
  ...overrides,
});

const timeline = (overrides: Record<string, unknown> = {}) => ({
  records: [
    {
      id: 'stage-1',
      type: 'Stage',
      name: 'Build',
      state: 'completed',
      result: 'failed',
      startTime: '2026-01-15T10:00:10Z',
      issues: [] as unknown[],
    },
    {
      id: 'job-1',
      parentId: 'stage-1',
      type: 'Job',
      name: 'Compile',
      state: 'completed',
      result: 'failed',
      startTime: '2026-01-15T10:00:20Z',
      issues: [] as unknown[],
      log: { id: 9 },
    },
    {
      id: 'task-1',
      parentId: 'job-1',
      type: 'Task',
      name: 'tsc',
      state: 'completed',
      result: 'failed',
      startTime: '2026-01-15T10:00:30Z',
      task: { id: 'task-guid', name: 'TypeScript' },
      issues: [
        {
          type: 'error',
          category: 'build',
          message: "src/api.ts(14,3): error TS2322: Type 'string' is not assignable to type 'number'.",
          data: { secret: 'SYNTHETIC_ISSUE_DATA' },
        },
      ],
      log: { id: 10 },
    },
  ],
  ...overrides,
});

const logText =
  '2026-01-15T10:00:30.0000000Z tsc --noEmit\n' +
  "2026-01-15T10:00:31.0000000Z src/api.ts(14,3): error TS2322: Type 'string' is not assignable to type 'number'.\n" +
  '2026-01-15T10:00:32.0000000Z Process completed with exit code 2.';

function completeFetch(overrides: { build?: any; timeline?: any; log?: any; logStatus?: number } = {}) {
  return vi.fn(async (url: string, init: any) => {
    expect(init.headers.Authorization).toMatch(/^Basic /);
    if (url.includes(`/builds/${BUILD_ID}?api-version=7.1`) && !url.includes('/timeline') && !url.includes('/logs/')) {
      return response(200, overrides.build ?? build());
    }
    if (url.includes(`/builds/${BUILD_ID}/timeline`)) return response(200, overrides.timeline ?? timeline());
    if (url.includes(`/builds/${BUILD_ID}/logs/`)) {
      if (overrides.logStatus) return response(overrides.logStatus, '');
      return response(200, overrides.log ?? logText, { 'content-type': 'text/plain' });
    }
    throw new Error(`unexpected url ${url}`);
  });
}

describe('AzureDevOpsDiagnosticProvider', () => {
  it('collects execution, failed records, task issues and bounded log excerpts', async () => {
    const fetchMock = completeFetch();
    const draft = await provider(fetchMock).collectEvidence(failure(), options());

    expect(draft.completeness).toBe('complete');
    expect(draft.items.map((item) => item.id)).toEqual(
      expect.arrayContaining(['execution', 'job:stage-1', 'step:task-1', 'error:task-1:issue:0', 'error:task-1:log:0'])
    );
    expect(JSON.stringify(draft)).not.toContain('SYNTHETIC_ISSUE_DATA');
    expect(JSON.stringify(draft)).not.toContain('synthetic-pat-value');
    expect(draft.items.find((item) => item.id === 'error:task-1:issue:0')?.content).toContain('TS2322');

    const evidence = normalizeEvidence(draft, {
      observerId: 'azure-1',
      failureId: String(BUILD_ID),
      sourceType: 'azureDevOps',
      now: () => new Date('2026-01-15T17:00:00Z'),
      limits: DIAGNOSTIC_LIMITS,
      knownSecrets: ['synthetic-pat-value'],
    });
    expect(evidence.schemaVersion).toBe(2);
    expect(evidence.completeness).toBe('complete');
  });

  it('returns partial execution evidence when the timeline is unavailable', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/timeline')) return response(500, {});
      if (url.includes('/logs/')) throw new Error('log should not be requested');
      return response(200, build());
    });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('partial');
    expect(draft.items.map((item) => item.id)).toEqual(['execution']);
    expect(draft.limitations).toContain('timeline_unavailable');
  });

  it('rejects a mismatched build id without reading timeline or logs', async () => {
    const fetchMock = completeFetch({ build: build({ id: 7102 }) });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('unavailable');
    expect(draft.items).toEqual([]);
    expect(draft.limitations).toContain('build_mismatch');
    expect(fetchMock.mock.calls.map((call) => String(call[0])).some((url) => url.includes('/timeline'))).toBe(false);
  });

  it('rejects a build from another pipeline definition', async () => {
    const fetchMock = completeFetch({ build: build({ definition: { id: 99 } }) });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('unavailable');
    expect(draft.limitations).toContain('definition_mismatch');
  });

  it('rejects a non-failure or incomplete build', async () => {
    const succeeded = await provider(completeFetch({ build: build({ result: 'succeeded' }) })).collectEvidence(
      failure(),
      options()
    );
    expect(succeeded.completeness).toBe('unavailable');
    expect(succeeded.limitations).toContain('non_failure_result');

    const incomplete = await provider(completeFetch({ build: build({ status: 'inProgress' }) })).collectEvidence(
      failure(),
      options()
    );
    expect(incomplete.completeness).toBe('unavailable');
    expect(incomplete.limitations).toContain('build_incomplete');
  });

  it('preserves the execution and task error when a log is oversized', async () => {
    const longLog = `${logText}\n${'context line\n'.repeat(500)}`;
    const fetchMock = completeFetch({ log: longLog });
    const draft = await provider(fetchMock).collectEvidence(failure(), options({ maxResponseBytes: 4000 }));
    expect(draft.completeness).toBe('partial');
    expect(draft.items.map((item) => item.id)).toContain('execution');
    expect(draft.items.map((item) => item.id)).toContain('error:task-1:issue:0');
    expect(draft.limitations).toContain('log_truncated');
  });

  it('reports a failed build without failed records as partial', async () => {
    const fetchMock = completeFetch({ timeline: { records: [] } });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('partial');
    expect(draft.items.map((item) => item.id)).toEqual(['execution']);
    expect(draft.limitations).toContain('no_failed_records');
  });

  it('redacts a configured secret in a log through the core normalizer', async () => {
    const fetchMock = completeFetch({
      log: 'starting\nSYNTHETIC_PAT_VALUE failed\nProcess completed with exit code 2.',
    });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    const evidence = normalizeEvidence(draft, {
      observerId: 'azure-1',
      failureId: String(BUILD_ID),
      sourceType: 'azureDevOps',
      now: () => new Date('2026-01-15T17:00:00Z'),
      limits: DIAGNOSTIC_LIMITS,
      knownSecrets: ['SYNTHETIC_PAT_VALUE'],
    });
    expect(JSON.stringify(evidence)).not.toContain('SYNTHETIC_PAT_VALUE');
    expect(evidence.limitations).toContain('content_redacted');
  });

  it.each([
    [401, 'auth_failed'],
    [403, 'forbidden'],
    [404, 'build_not_found'],
    [410, 'build_not_found'],
    [400, 'request_failed'],
  ])('maps a primary build HTTP %s to %s', async (status, limitation) => {
    const fetchMock = vi.fn().mockResolvedValue(response(status, {}));
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('unavailable');
    expect(draft.limitations).toContain(limitation);
  });

  it.each([429, 500])('retries a primary build HTTP %s through the manager', async (status) => {
    const fetchMock = vi.fn().mockResolvedValue(response(status, {}));
    await expect(provider(fetchMock).collectEvidence(failure(), options())).rejects.toThrow();
  });

  it('rejects a malformed or oversized primary build response', async () => {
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

  it.each([
    [401, 'timeline_unavailable'],
    [403, 'timeline_unavailable'],
    [404, 'timeline_unavailable'],
    [429, 'timeline_unavailable'],
    [500, 'timeline_unavailable'],
  ])('keeps execution evidence when the timeline returns HTTP %s', async (status, limitation) => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/timeline')) return response(status, {});
      return response(200, build());
    });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('partial');
    expect(draft.items.map((item) => item.id)).toEqual(['execution']);
    expect(draft.limitations).toContain(limitation);
  });

  it('adds no_error_signal when a failed record has no task issue or error log', async () => {
    const fetchMock = completeFetch({
      timeline: {
        records: [
          {
            id: 'job-1',
            type: 'Job',
            name: 'Compile',
            state: 'completed',
            result: 'failed',
            issues: [],
          },
        ],
      },
    });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('partial');
    expect(draft.limitations).toContain('no_error_signal');
  });

  it('truncates failed records and marks a nested timeline', async () => {
    const fetchMock = completeFetch({
      timeline: {
        records: [
          { id: 'a', type: 'Job', name: 'A', result: 'failed', details: { id: 'sub' }, issues: [] },
          { id: 'b', type: 'Job', name: 'B', result: 'failed', issues: [] },
        ],
      },
    });
    const draft = await provider(fetchMock).collectEvidence(failure(), options({ maxFailedJobs: 1 }));
    expect(draft.limitations).toEqual(
      expect.arrayContaining(['failed_records_truncated', 'subtimeline_not_collected'])
    );
  });

  it('handles log authentication, forbidden, rate limit, missing and empty responses', async () => {
    for (const [status, limitation] of [
      [401, 'auth_failed'],
      [403, 'logs_unavailable'],
      [429, 'rate_limited'],
      [404, 'logs_unavailable'],
      [500, 'logs_unavailable'],
    ] as Array<[number, string]>) {
      const fetchMock = vi.fn(async (url: string) => {
        if (url.includes('/logs/')) return response(status, '');
        if (url.includes('/timeline')) return response(200, timeline());
        return response(200, build());
      });
      const draft = await provider(fetchMock).collectEvidence(failure(), options());
      expect(draft.limitations).toContain(limitation);
    }
    const empty = await provider(
      vi.fn(async (url: string) => {
        if (url.includes('/logs/')) return response(200, '   ');
        if (url.includes('/timeline')) return response(200, timeline());
        return response(200, build());
      })
    ).collectEvidence(failure(), options());
    expect(empty.limitations).toContain('log_empty');
  });

  it('rejects a non-text log response without serializing it', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/logs/')) return response(200, '<html>login</html>', { 'content-type': 'text/html' });
      if (url.includes('/timeline')) return response(200, timeline());
      return response(200, build());
    });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.limitations).toContain('logs_unavailable');
  });

  it('caps log requests and reports the cap', async () => {
    const records = Array.from({ length: 3 }, (_, index) => ({
      id: `task-${index}`,
      type: 'Task',
      name: `Task ${index}`,
      result: 'failed',
      task: { id: `task-${index}`, name: `Task ${index}` },
      issues: [{ type: 'error', message: `error ${index}` }],
      log: { id: index },
    }));
    const fetchMock = completeFetch({ timeline: { records } });
    const draft = await provider(fetchMock).collectEvidence(failure(), options({ maxLogRequests: 1 }));
    expect(draft.limitations).toContain('log_requests_truncated');
  });

  it('handles a minimal build and record without optional fields', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/timeline')) {
        return response(200, { records: [{ id: 'job-min', result: 'failed' }] });
      }
      return response(200, { id: BUILD_ID, status: 'completed', result: 'failed' });
    });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('partial');
    expect(draft.items.map((item) => item.id)).toEqual(['execution', 'job:job-min']);
    expect(draft.items[0].source?.url).toContain('_build/results?buildId=7101');
  });

  it('rejects a malformed log content type and a record without an id', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/timeline')) {
        return response(200, {
          records: [
            { result: 'failed', issues: [] },
            {
              id: 'task-1',
              name: 'Task',
              result: 'failed',
              task: { name: 'Task' },
              log: { id: 1 },
              issues: [],
            },
          ],
        });
      }
      if (url.includes('/logs/')) return response(200, '<html>', { 'content-type': 'text/html' });
      return response(200, build());
    });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.limitations).toEqual(expect.arrayContaining(['record_mismatch', 'logs_unavailable']));
  });

  it('reports an oversized log excerpt and the total log budget', async () => {
    const longError = `error TS2322 ${'x'.repeat(2000)}`;
    const hugeLog = `${longError}\n${'context\n'.repeat(260_000)}`;
    const fetchMock = completeFetch({ log: hugeLog });
    const draft = await provider(fetchMock).collectEvidence(failure(), options({ maxResponseBytes: 2_100_000 }));
    expect(draft.limitations).toEqual(expect.arrayContaining(['log_truncated', 'log_budget_exhausted']));
  });

  it('honors caller cancellation before collecting', async () => {
    const controller = new AbortController();
    controller.abort();
    const fetchMock = vi.fn().mockRejectedValue(new Error('aborted'));
    await expect(
      provider(fetchMock).collectEvidence(failure(), { signal: controller.signal, limits: DIAGNOSTIC_LIMITS })
    ).rejects.toThrow();
  });

  it('rejects a non-numeric failure reference before any request', async () => {
    const fetchMock = vi.fn();
    const draft = await provider(fetchMock).collectEvidence(failure('not-a-build'), options());
    expect(draft.completeness).toBe('unavailable');
    expect(draft.limitations).toContain('invalid_failure_reference');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
