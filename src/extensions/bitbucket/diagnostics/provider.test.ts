import { describe, expect, it, vi } from 'vitest';
import { DIAGNOSTIC_LIMITS } from '../../../core/diagnostics/limits';
import { normalizeEvidence } from '../../../core/diagnostics/normalize';
import { EvidenceCollectionOptions } from '../../../types/Diagnostics';
import { BitbucketDiagnosticProvider } from './provider';

const UUID = '{aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa}';
const STEP_A = '{bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb}';
const STEP_B = '{cccccccc-cccc-4ccc-8ccc-cccccccccccc}';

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

function failure(uuid = UUID) {
  return {
    observerId: 'bitbucket-1',
    sourceType: 'bitbucket',
    failureId: uuid,
    link: 'https://bitbucket.org/acme/api/pipelines/results/8',
  };
}

function provider(fetchMock: ReturnType<typeof vi.fn>) {
  return new BitbucketDiagnosticProvider({
    workspace: 'acme',
    repo: 'api',
    branch: 'main',
    authToken: 'synthetic-bitbucket-token',
    fetch: fetchMock as any,
  });
}

const pipeline = (overrides: Record<string, unknown> = {}) => ({
  uuid: UUID,
  build_number: 8,
  state: { name: 'COMPLETED', result: { name: 'FAILED' } },
  target: { ref_name: 'main', commit: { hash: 'abc123' } },
  created_on: '2026-01-15T10:00:00Z',
  completed_on: '2026-01-15T10:03:00Z',
  ...overrides,
});

const steps = (values: unknown[], next?: string) => ({ values, ...(next ? { next } : {}) });

const failedStep = {
  uuid: STEP_A,
  state: { name: 'COMPLETED', result: { name: 'FAILED' } },
  started_on: '2026-01-15T10:00:10Z',
  completed_on: '2026-01-15T10:02:00Z',
  image: { name: 'atlassian/default-image:4' },
  script_commands: [{ name: 'Run tests' }],
};

const successfulStep = {
  uuid: STEP_B,
  state: { name: 'COMPLETED', result: { name: 'SUCCESSFUL' } },
  started_on: '2026-01-15T10:00:10Z',
  completed_on: '2026-01-15T10:02:00Z',
};

const logText =
  '2026-01-15T10:01:00Z npm test\n' +
  '2026-01-15T10:01:10Z FAIL src/api.test.ts\n' +
  '2026-01-15T10:01:11Z AssertionError: expected 200 received 500\n' +
  '2026-01-15T10:01:12Z Process completed with exit code 1.';

function completeFetch(overrides: { pipeline?: any; steps?: any; log?: any; logStatus?: number } = {}) {
  return vi.fn(async (url: string, init: any) => {
    expect(init.headers.Authorization).toBe('Bearer synthetic-bitbucket-token');
    if (url.includes('/steps?') || url.includes('/steps?'))
      return response(200, overrides.steps ?? steps([failedStep, successfulStep]));
    if (url.includes('/steps/') && url.endsWith('/log')) {
      if (overrides.logStatus) return response(overrides.logStatus, '');
      return response(200, overrides.log ?? logText, { 'content-type': 'text/plain' });
    }
    if (url.includes('/pipelines/')) return response(200, overrides.pipeline ?? pipeline());
    throw new Error(`unexpected url ${url}`);
  });
}

describe('BitbucketDiagnosticProvider', () => {
  it('collects execution, failed step and bounded log evidence', async () => {
    const fetchMock = completeFetch();
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('complete');
    expect(draft.items.map((item) => item.id)).toEqual(
      expect.arrayContaining(['execution', `step:${STEP_A.slice(1, -1)}`, `error:${STEP_A.slice(1, -1)}:log:0`])
    );
    expect(draft.items.map((item) => item.id)).not.toContain(`step:${STEP_B.slice(1, -1)}`);
    expect(JSON.stringify(draft)).not.toContain('synthetic-bitbucket-token');
    expect(draft.items.find((item) => item.category === 'error')?.content).toContain('AssertionError');

    const evidence = normalizeEvidence(draft, {
      observerId: 'bitbucket-1',
      failureId: UUID,
      sourceType: 'bitbucket',
      now: () => new Date('2026-01-15T17:00:00Z'),
      limits: DIAGNOSTIC_LIMITS,
      knownSecrets: ['synthetic-bitbucket-token'],
    });
    expect(evidence.schemaVersion).toBe(2);
    expect(evidence.completeness).toBe('complete');
  });

  it('collects pipeline and step state errors for ERROR results', async () => {
    const fetchMock = completeFetch({
      pipeline: pipeline({
        state: {
          name: 'COMPLETED',
          result: { name: 'ERROR', error: { key: 'PIPELINE_ERROR', message: 'Pipeline configuration is invalid' } },
        },
      }),
      steps: steps([
        {
          ...failedStep,
          state: {
            name: 'COMPLETED',
            result: { name: 'ERROR', error: { key: 'STEP_ERROR', message: 'Step image is unavailable' } },
          },
        },
      ]),
      log: 'fatal: image unavailable',
    });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.items.map((item) => item.id)).toEqual(
      expect.arrayContaining(['error:pipeline:0', `error:${STEP_A.slice(1, -1)}:state`])
    );
    expect(draft.completeness).toBe('complete');
  });

  it('rejects a mismatched pipeline uuid before reading steps', async () => {
    const fetchMock = completeFetch({ pipeline: pipeline({ uuid: STEP_B }) });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('unavailable');
    expect(draft.items).toEqual([]);
    expect(draft.limitations).toContain('pipeline_mismatch');
    expect(fetchMock.mock.calls.map((call) => String(call[0])).some((url) => url.includes('/steps'))).toBe(false);
  });

  it('rejects STOPPED and incomplete pipelines', async () => {
    const stopped = await provider(
      completeFetch({ pipeline: pipeline({ state: { name: 'COMPLETED', result: { name: 'STOPPED' } } }) })
    ).collectEvidence(failure(), options());
    expect(stopped.completeness).toBe('unavailable');
    expect(stopped.limitations).toContain('non_failure_result');

    const incomplete = await provider(
      completeFetch({ pipeline: pipeline({ state: { name: 'IN_PROGRESS', result: {} } }) })
    ).collectEvidence(failure(), options());
    expect(incomplete.completeness).toBe('unavailable');
    expect(incomplete.limitations).toContain('pipeline_incomplete');
  });

  it('keeps execution evidence when steps are unavailable', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/steps')) return response(500, {});
      return response(200, pipeline());
    });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('partial');
    expect(draft.items.map((item) => item.id)).toEqual(['execution']);
    expect(draft.limitations).toContain('steps_unavailable');
  });

  it('reports a failed pipeline without failed steps as partial', async () => {
    const fetchMock = completeFetch({ steps: steps([successfulStep]) });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('partial');
    expect(draft.items.map((item) => item.id)).toEqual(['execution']);
    expect(draft.limitations).toContain('no_failed_steps');
  });

  it('rejects an unsafe pagination link', async () => {
    const fetchMock = completeFetch({
      steps: steps([successfulStep], 'https://evil.example.test/2.0/repositories/acme/api/pipelines/steps?page=2'),
    });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('partial');
    expect(draft.limitations).toContain('pagination_rejected');
  });

  it('rejects a log redirect to an unlisted host without forwarding the token', async () => {
    const fetchMock = vi.fn(async (url: string, init: any) => {
      if (url.endsWith('/log')) {
        expect(init.headers.Authorization).toBe('Bearer synthetic-bitbucket-token');
        return response(307, '', { location: 'https://storage.example.test/log' });
      }
      if (url.includes('/steps?')) return response(200, steps([failedStep]));
      return response(200, pipeline());
    });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('partial');
    expect(draft.limitations).toContain('redirect_rejected');
    expect(fetchMock.mock.calls.some((call) => String(call[0]) === 'https://storage.example.test/log')).toBe(false);
  });

  it.each([
    [401, 'auth_failed'],
    [403, 'forbidden'],
    [404, 'not_found'],
    [410, 'not_found'],
    [400, 'request_failed'],
  ])('maps a primary pipeline HTTP %s to %s', async (status, limitation) => {
    const fetchMock = vi.fn().mockResolvedValue(response(status, {}));
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('unavailable');
    expect(draft.limitations).toContain(limitation);
  });

  it.each([429, 500])('retries a primary pipeline HTTP %s through the manager', async (status) => {
    const fetchMock = vi.fn().mockResolvedValue(response(status, {}));
    await expect(provider(fetchMock).collectEvidence(failure(), options())).rejects.toThrow();
  });

  it('rejects a malformed or oversized pipeline response', async () => {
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
    [401, 'auth_failed'],
    [403, 'forbidden'],
    [404, 'steps_unavailable'],
    [429, 'steps_unavailable'],
    [500, 'steps_unavailable'],
  ])('keeps execution evidence when steps return HTTP %s', async (status, limitation) => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/steps?')) return response(status, {});
      return response(200, pipeline());
    });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('partial');
    expect(draft.items.map((item) => item.id)).toEqual(['execution']);
    expect(draft.limitations).toContain(limitation);
  });

  it('accepts one safe same-host log redirect without the authorization header', async () => {
    const fetchMock = vi.fn(async (url: string, init: any) => {
      if (url.endsWith('/log')) {
        return response(307, '', { location: 'https://api.bitbucket.org/logs/step-1' });
      }
      if (url === 'https://api.bitbucket.org/logs/step-1') {
        expect(init.headers.Authorization).toBeUndefined();
        return response(200, logText, { 'content-type': 'text/plain' });
      }
      if (url.includes('/steps?')) return response(200, steps([failedStep]));
      return response(200, pipeline());
    });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('complete');
    expect(draft.items.map((item) => item.id)).toContain(`error:${STEP_A.slice(1, -1)}:log:0`);
  });

  it.each([
    [401, 'auth_failed'],
    [403, 'logs_unavailable'],
    [429, 'rate_limited'],
    [404, 'logs_unavailable'],
    [500, 'logs_unavailable'],
    [204, 'log_empty'],
    [416, 'log_empty'],
  ])('keeps step evidence when a log returns HTTP %s', async (status, limitation) => {
    const fetchMock = completeFetch({ logStatus: status });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('partial');
    expect(draft.limitations).toContain(limitation);
  });

  it('reports an empty log and a step pagination cap', async () => {
    const empty = await provider(completeFetch({ log: '   ' })).collectEvidence(failure(), options());
    expect(empty.limitations).toContain('log_empty');
    const fetchMock = completeFetch({
      steps: steps([successfulStep], 'https://api.bitbucket.org/2.0/repositories/acme/api/pipelines/x/steps?page=2'),
    });
    const capped = await provider(fetchMock).collectEvidence(failure(), options({ maxJobPages: 1 }));
    expect(capped.limitations).toContain('steps_truncated');
  });

  it('truncates failed steps and logs when caps are reached', async () => {
    const many = Array.from({ length: 3 }, (_, index) => ({
      ...failedStep,
      uuid: `{dddddddd-dddd-4ddd-8ddd-ddddddddddd${index}}`,
    }));
    const fetchMock = completeFetch({ steps: steps(many) });
    const draft = await provider(fetchMock).collectEvidence(
      failure(),
      options({ maxFailedJobs: 1, maxLogRequests: 0 })
    );
    expect(draft.limitations).toEqual(expect.arrayContaining(['failed_steps_truncated', 'log_requests_truncated']));
  });

  it('rejects a malformed step page', async () => {
    const fetchMock = completeFetch({ steps: { values: 'no' } });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('partial');
    expect(draft.limitations).toContain('invalid_response');
  });

  it('handles a minimal pipeline and step without optional fields', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/steps?')) {
        return response(200, steps([{ uuid: STEP_A, state: { result: { name: 'FAILED' } } }]));
      }
      if (url.endsWith('/log')) return response(204, '');
      return response(200, { uuid: UUID, state: { name: 'COMPLETED', result: { name: 'FAILED' } } });
    });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('partial');
    expect(draft.items.map((item) => item.id)).toEqual(['execution', `step:${STEP_A.slice(1, -1)}`]);
    expect(draft.items[0].source?.url).toContain('pipelines/results/');
    expect(draft.limitations).toContain('log_empty');
  });

  it('rejects a step without a uuid and an invalid safe-next URL', async () => {
    const fetchMock = completeFetch({
      steps: steps([{ state: { result: { name: 'FAILED' } } }], 'not-a-url'),
    });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.limitations).toEqual(expect.arrayContaining(['invalid_response', 'pagination_rejected']));
  });

  it('rejects a pagination URL with credentials and reports step invalid entries', async () => {
    const fetchMock = completeFetch({
      steps: steps(
        [{ state: { result: { name: 'FAILED' } } }, failedStep],
        'https://user:pass@api.bitbucket.org/2.0/repositories/acme/api/pipelines/x/steps?page=2'
      ),
    });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.limitations).toEqual(expect.arrayContaining(['pagination_rejected', 'invalid_response']));
  });

  it('retries a thrown log request as a partial failure', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith('/log')) throw new Error('network');
      if (url.includes('/steps?')) return response(200, steps([failedStep]));
      return response(200, pipeline());
    });
    const draft = await provider(fetchMock).collectEvidence(failure(), options());
    expect(draft.completeness).toBe('partial');
    expect(draft.limitations).toContain('logs_unavailable');
  });

  it('keeps step evidence when the log redirect target throws or redirects again', async () => {
    for (const second of ['throw', 'redirect'] as const) {
      const fetchMock = vi.fn(async (url: string) => {
        if (url.endsWith('/log')) return response(307, '', { location: 'https://api.bitbucket.org/logs/1' });
        if (url === 'https://api.bitbucket.org/logs/1') {
          if (second === 'throw') throw new Error('network');
          return response(307, '', { location: 'https://api.bitbucket.org/logs/2' });
        }
        if (url.includes('/steps?')) return response(200, steps([failedStep]));
        return response(200, pipeline());
      });
      const draft = await provider(fetchMock).collectEvidence(failure(), options());
      expect(draft.limitations).toContain(second === 'throw' ? 'logs_unavailable' : 'redirect_rejected');
    }
  });

  it('rejects an oversized log body and a step state error without a message', async () => {
    const oversized = await provider(completeFetch({ log: 'x'.repeat(5000) })).collectEvidence(
      failure(),
      options({ maxResponseBytes: 1000 })
    );
    expect(oversized.limitations).toContain('log_truncated');
    const noMessage = await provider(
      completeFetch({
        steps: steps([
          {
            ...failedStep,
            state: { name: 'COMPLETED', result: { name: 'ERROR', error: { key: 'K' } } },
          },
        ]),
      })
    ).collectEvidence(failure(), options());
    expect(noMessage.completeness).toBe('complete');
  });

  it('rejects an invalid uuid before any request', async () => {
    const fetchMock = vi.fn();
    const draft = await provider(fetchMock).collectEvidence(failure('not-a-uuid'), options());
    expect(draft.completeness).toBe('unavailable');
    expect(draft.limitations).toContain('invalid_failure_reference');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
