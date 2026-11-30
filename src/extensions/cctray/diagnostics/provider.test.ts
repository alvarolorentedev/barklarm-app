import { describe, expect, it, vi } from 'vitest';
import { DIAGNOSTIC_LIMITS } from '../../../core/diagnostics/limits';
import { normalizeEvidence } from '../../../core/diagnostics/normalize';
import { EvidenceCollectionOptions } from '../../../types/Diagnostics';
import { CctrayDiagnosticProvider } from './provider';

const FEED = 'https://ci.example.test/cc.xml';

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

function project(name: string, status: string, time = '2026-01-15T10:00:00Z', extra: Record<string, string> = {}) {
  return `<Project name="${name}" activity="Sleeping" lastBuildStatus="${status}" lastBuildLabel="42" lastBuildTime="${time}" nextBuildTime="2026-01-16T10:00:00Z" webUrl="https://ci.example.test/${name}" ${Object.entries(
    extra
  )
    .map(([key, value]) => `${key}="${value}"`)
    .join(' ')}/>`;
}

function feed(...projects: string[]) {
  return `<Projects>${projects.join('')}</Projects>`;
}

function failure(failureId: string) {
  return { observerId: 'cc-1', sourceType: 'ccTray', failureId, link: FEED };
}

function provider(fetchMock: ReturnType<typeof vi.fn>, name?: string) {
  return new CctrayDiagnosticProvider({ url: FEED, name, fetch: fetchMock as any });
}

describe('CctrayDiagnosticProvider', () => {
  it('sorts the failed-project identity independently of XML order', async () => {
    const beta = project('Beta', 'Failure', '2026-01-15T10:00:00Z');
    const alpha = project('Alpha', 'Exception', '2026-01-15T09:00:00Z');
    const id = 'Alpha_2026-01-15T09:00:00Z, Beta_2026-01-15T10:00:00Z';
    const fetchMock = vi.fn().mockResolvedValue(response(200, feed(beta, alpha)));
    const draft = await provider(fetchMock).collectEvidence(failure(id), options());
    expect(draft.completeness).toBe('partial');
    expect(draft.items.map((item) => item.id)).toEqual(['execution:Alpha', 'execution:Beta']);
    expect(draft.limitations).toEqual(expect.arrayContaining(['identity_only', 'no_source_logs']));
    expect(JSON.stringify(draft)).not.toContain('error');
  });

  it('collects a failed project that is building again', async () => {
    const xml =
      '<Projects><Project name="application / Build-Debug-x64" activity="Building" lastBuildStatus="Failure" lastBuildLabel="42" lastBuildTime="2026-01-15T10:00:00Z" webUrl="https://ci.example.test/build"/></Projects>';
    const fetchMock = vi.fn().mockResolvedValue(response(200, xml));
    const draft = await provider(fetchMock, 'application / Build*').collectEvidence(
      failure('application / Build-Debug-x64_2026-01-15T10:00:00Z'),
      options()
    );
    expect(draft.completeness).toBe('partial');
    expect(draft.items[0]).toMatchObject({
      id: 'execution:application___Build-Debug-x64',
      metadata: { activity: 'Building', lastBuildStatus: 'Failure' },
    });
    expect(draft.items[0].content).toContain('Status: Failure');
    expect(draft.items[0].content).toContain('Activity: Building');
  });

  it('rejects a changed snapshot rather than reusing another failure set', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response(200, feed(project('Beta', 'Failure'))));
    const draft = await provider(fetchMock).collectEvidence(failure('Alpha_2026-01-15T09:00:00Z'), options());
    expect(draft.completeness).toBe('unavailable');
    expect(draft.items).toEqual([]);
    expect(draft.limitations).toContain('failure_mismatch');
  });

  it('rejects a DTD or entity declaration', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(response(200, '<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><Projects/>'));
    const draft = await provider(fetchMock).collectEvidence(failure('x'), options());
    expect(draft.completeness).toBe('unavailable');
    expect(draft.limitations).toContain('unsafe_document');
  });

  it('rejects an HTML login page', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response(200, '<html><body>Sign in</body></html>'));
    const draft = await provider(fetchMock).collectEvidence(failure('x'), options());
    expect(draft.completeness).toBe('unavailable');
    expect(draft.limitations).toContain('invalid_response');
  });

  it('uses the build label when the time is absent and reports the fallback', async () => {
    const xml = `<Projects><Project name="Alpha" activity="Sleeping" lastBuildStatus="Failure" lastBuildLabel="42" webUrl="https://ci.example.test/alpha"/></Projects>`;
    const fetchMock = vi.fn().mockResolvedValue(response(200, xml));
    const draft = await provider(fetchMock).collectEvidence(failure('Alpha_42'), options());
    expect(draft.completeness).toBe('partial');
    expect(draft.items[0].id).toBe('execution:Alpha');
    expect(draft.limitations).toEqual(expect.arrayContaining(['missing_build_time', 'identity_only']));
  });

  it('disambiguates duplicate project names with independent slugs', async () => {
    const xml = feed(
      project('Alpha', 'Failure', '2026-01-15T10:00:00Z'),
      project('Alpha', 'Failure', '2026-01-15T11:00:00Z')
    );
    const fetchMock = vi.fn().mockResolvedValue(response(200, xml));
    const draft = await provider(fetchMock).collectEvidence(
      failure('Alpha_2026-01-15T10:00:00Z, Alpha_2026-01-15T11:00:00Z'),
      options()
    );
    expect(draft.items.map((item) => item.id)).toEqual(['execution:Alpha', 'execution:Alpha:1']);
  });

  it('reports unknown project status without inventing a failure', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response(200, feed(project('Alpha', 'Unknown'))));
    const draft = await provider(fetchMock).collectEvidence(failure('Alpha_2026-01-15T10:00:00Z'), options());
    expect(draft.completeness).toBe('unavailable');
    expect(draft.limitations).toContain('failure_mismatch');
  });

  it('reports an authentication requirement', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response(401, ''));
    const draft = await provider(fetchMock).collectEvidence(failure('x'), options());
    expect(draft.completeness).toBe('unavailable');
    expect(draft.limitations).toContain('auth_required');
  });

  it.each([
    [401, 'auth_required'],
    [403, 'forbidden'],
    [404, 'not_found'],
    [410, 'not_found'],
    [429, 'rate_limited'],
    [500, 'request_failed'],
  ])('maps a feed HTTP %s to %s', async (status, limitation) => {
    const fetchMock = vi.fn().mockResolvedValue(response(status, ''));
    const draft = await provider(fetchMock).collectEvidence(failure('x'), options());
    expect(draft.completeness).toBe('unavailable');
    expect(draft.limitations).toContain(limitation);
  });

  it('rejects invalid and unsafe URLs before any request', async () => {
    const invalid = await new CctrayDiagnosticProvider({ url: 'not-a-url', fetch: vi.fn() as any }).collectEvidence(
      failure('x'),
      options()
    );
    expect(invalid.limitations).toContain('invalid_url');
    const unsafe = await new CctrayDiagnosticProvider({
      url: 'https://user:pass@ci.example.test/cc.xml',
      fetch: vi.fn() as any,
    }).collectEvidence(failure('x'), options());
    expect(unsafe.limitations).toContain('unsafe_url');
  });

  it('follows one safe same-host redirect and rejects a cross-host or HTTP redirect', async () => {
    const safe = vi.fn(async (url: string) => {
      if (url === FEED) return response(302, '', { location: 'https://ci.example.test/next.xml' });
      return response(200, feed(project('Alpha', 'Failure')));
    });
    const draft = await provider(safe).collectEvidence(failure('Alpha_2026-01-15T10:00:00Z'), options());
    expect(draft.completeness).toBe('partial');

    const unsafe = vi.fn().mockResolvedValue(response(302, '', { location: 'https://evil.example.test/cc.xml' }));
    const rejected = await provider(unsafe).collectEvidence(failure('x'), options());
    expect(rejected.limitations).toContain('redirect_rejected');
  });

  it('reports project truncation, invalid projects and unsafe source links', async () => {
    const xml = `<Projects>${Array.from(
      { length: 499 },
      (_, index) =>
        `<Project name="p${index}" activity="Sleeping" lastBuildStatus="${index === 0 ? 'Failure' : 'Success'}" lastBuildTime="2026-01-15T10:00:00Z" webUrl="https://user:pass@ci.example.test/${index}"/>`
    ).join(
      ''
    )}<Project activity="Sleeping"/><Project name="p499" activity="Sleeping" lastBuildStatus="Success"/><Project name="p500" activity="Sleeping" lastBuildStatus="Success"/></Projects>`;
    const fetchMock = vi.fn().mockResolvedValue(response(200, xml));
    const draft = await provider(fetchMock).collectEvidence(failure('p0_2026-01-15T10:00:00Z'), options());
    expect(draft.limitations).toEqual(
      expect.arrayContaining(['projects_truncated', 'invalid_project', 'invalid_source_url'])
    );
  });

  it('honors the wildcard and reports a no-match feed', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response(200, feed(project('Other', 'Failure'))));
    const draft = await provider(fetchMock, 'Alpha*').collectEvidence(failure('x'), options());
    expect(draft.completeness).toBe('unavailable');
    expect(draft.limitations).toContain('no_matching_project');
  });

  it('rejects an empty or oversized feed body', async () => {
    const empty = await provider(vi.fn().mockResolvedValue(response(200, '   '))).collectEvidence(
      failure('x'),
      options()
    );
    expect(empty.limitations).toContain('invalid_response');
    const oversized = await provider(
      vi.fn().mockResolvedValue(response(200, '<Projects/>', { 'content-length': '9999999' }))
    ).collectEvidence(failure('x'), options());
    expect(oversized.limitations).toContain('response_too_large');
  });

  it('normalizes only execution evidence and remains non-analyzable', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response(200, feed(project('Alpha', 'Failure'))));
    const draft = await provider(fetchMock).collectEvidence(failure('Alpha_2026-01-15T10:00:00Z'), options());
    const evidence = normalizeEvidence(draft, {
      observerId: 'cc-1',
      failureId: 'Alpha_2026-01-15T10:00:00Z',
      sourceType: 'ccTray',
      now: () => new Date('2026-01-15T17:00:00Z'),
      limits: DIAGNOSTIC_LIMITS,
      knownSecrets: [],
    });
    expect(evidence.items.every((item) => item.category === 'execution')).toBe(true);
    expect(evidence.items.some((item) => ['error', 'exception', 'stack', 'log'].includes(item.category))).toBe(false);
  });
});
