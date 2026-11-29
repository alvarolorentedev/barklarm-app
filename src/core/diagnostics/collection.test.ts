import { describe, expect, it, vi } from 'vitest';
import {
  collectBoundedPages,
  contentLine,
  contentLines,
  discardResponse,
  isOkResponse,
  isRetryableStatus,
  readBoundedBody,
  requestWithDeadline,
  safeHttpUrl,
  safeRedirectUrl,
  statusOf,
} from './collection';

function streamed(chunks: Uint8Array[], cancel = vi.fn(async () => undefined)) {
  let index = 0;
  return {
    cancel,
    body: {
      cancel,
      getReader: () => ({
        read: async () => {
          if (index >= chunks.length) return { done: true };
          return { done: false, value: chunks[index++] };
        },
        cancel,
      }),
    },
  };
}

describe('collection helpers', () => {
  it('reads a bounded streamed body and cancels after the limit', async () => {
    const cancel = vi.fn(async () => undefined);
    const bytes = new TextEncoder().encode('0123456789');
    const result = await readBoundedBody(streamed([bytes.slice(0, 4), bytes.slice(4)], cancel), 6);
    expect(result).toEqual({ text: '012345', tooLarge: false, truncated: true });
    expect(cancel).toHaveBeenCalled();
  });

  it('rejects a declared body over the limit without reading it', async () => {
    const cancel = vi.fn(async () => undefined);
    const result = await readBoundedBody({ headers: { get: () => '100' }, body: { cancel } }, 10);
    expect(result).toEqual({ text: '', tooLarge: true, truncated: false });
    expect(cancel).toHaveBeenCalled();
  });

  it('bounds a text fallback body', async () => {
    const result = await readBoundedBody({ text: async () => 'abcdefghij' }, 4);
    expect(result).toEqual({ text: 'abcd', tooLarge: false, truncated: true });
  });

  it('reads a complete body without truncation', async () => {
    const bytes = new TextEncoder().encode('complete');
    const result = await readBoundedBody(streamed([bytes]), 100);
    expect(result).toEqual({ text: 'complete', tooLarge: false, truncated: false });
  });

  it('normalizes status defaults and retry classification', () => {
    expect(statusOf({ status: 204 })).toBe(204);
    expect(statusOf({})).toBe(0);
    expect(isOkResponse({ ok: false, status: 500 }, 500)).toBe(false);
    expect(isOkResponse({ status: 201 }, 201)).toBe(true);
    expect(isOkResponse(undefined, 0)).toBe(false);
    expect(isRetryableStatus(408)).toBe(true);
    expect(isRetryableStatus(429)).toBe(true);
    expect(isRetryableStatus(503)).toBe(true);
    expect(isRetryableStatus(401)).toBe(false);
    expect(isRetryableStatus(404)).toBe(false);
  });

  it('accepts only credential-free HTTP(S) URLs', () => {
    expect(safeHttpUrl('https://example.test/path')).toBe('https://example.test/path');
    expect(safeHttpUrl('ftp://example.test/path')).toBeUndefined();
    expect(safeHttpUrl('https://user:pass@example.test/path')).toBeUndefined();
    expect(safeHttpUrl('https://example.test/path?token=synthetic')).toBeUndefined();
    expect(safeHttpUrl('https://example.test/path?page=1')).toBe('https://example.test/path?page=1');
    expect(safeHttpUrl('https://example.test/' + 'x'.repeat(3000))).toBeUndefined();
    expect(safeHttpUrl(42)).toBeUndefined();
  });

  it('validates redirect targets against the provider host allowlist', () => {
    const allow = (host: string) => host === 'logs.example.test' || host.endsWith('.example.test');
    expect(safeRedirectUrl('https://logs.example.test/a', allow)?.href).toBe('https://logs.example.test/a');
    expect(safeRedirectUrl('http://logs.example.test/a', allow)).toBeUndefined();
    expect(safeRedirectUrl('https://user:pass@logs.example.test/a', allow)).toBeUndefined();
    expect(safeRedirectUrl('https://logs.example.test:8443/a', allow)).toBeUndefined();
    expect(safeRedirectUrl('https://evil.test/a', allow)).toBeUndefined();
    expect(safeRedirectUrl('not-a-url', allow)).toBeUndefined();
    expect(safeRedirectUrl(null, allow)).toBeUndefined();
  });

  it('composes bounded content lines', () => {
    expect(contentLine('Job', 'build')).toBe('Job: build');
    expect(contentLine('Empty', '')).toBeUndefined();
    expect(contentLines(['a', undefined, 'b'])).toBe('a\nb');
  });

  it('collects bounded page-number results and reports truncation', async () => {
    const full = await collectBoundedPages<number>({
      maxPages: 3,
      pageSize: 2,
      fetchPage: async (page) =>
        page === 1 ? { kind: 'page', items: [1, 2], total: 4 } : { kind: 'page', items: [3, 4], total: 4 },
    });
    expect(full).toEqual({ items: [1, 2, 3, 4], total: 4, truncated: false, unavailable: false });

    const limited = await collectBoundedPages<number>({
      maxPages: 1,
      pageSize: 2,
      fetchPage: async () => ({ kind: 'page', items: [1, 2], total: 4 }),
    });
    expect(limited).toEqual({ items: [1, 2], total: 4, truncated: true, unavailable: false });

    const failed = await collectBoundedPages<number>({
      maxPages: 3,
      pageSize: 2,
      fetchPage: async (page) => (page === 1 ? { kind: 'page', items: [1, 2], total: 4 } : { kind: 'error' }),
    });
    expect(failed).toEqual({ items: [1, 2], total: 4, truncated: true, unavailable: true });

    const short = await collectBoundedPages<number>({
      maxPages: 3,
      pageSize: 2,
      fetchPage: async () => ({ kind: 'page', items: [1] }),
    });
    expect(short).toEqual({ items: [1], total: 1, truncated: false, unavailable: false });
  });

  it('cancels discarded bodies and ignores cancellation failures', async () => {
    const cancel = vi.fn(async () => {
      throw new Error('already closed');
    });
    discardResponse({ body: { cancel } });
    expect(cancel).toHaveBeenCalled();
    discardResponse(undefined);
  });

  it('propagates caller cancellation and per-request deadlines', async () => {
    const aborted = new AbortController();
    aborted.abort();
    const seen: AbortSignal[] = [];
    await expect(
      requestWithDeadline(
        async (_url, options) => {
          seen.push(options.signal);
          return {};
        },
        'https://example.test',
        {},
        aborted.signal,
        1000
      )
    ).resolves.toEqual({});
    expect(seen[0].aborted).toBe(true);

    await expect(
      requestWithDeadline(
        async (_url, options) =>
          new Promise((_resolve, reject) => {
            options.signal.addEventListener('abort', () => reject(new Error('aborted')));
          }),
        'https://example.test',
        {},
        new AbortController().signal,
        5
      )
    ).rejects.toThrow('aborted');
  });
});
