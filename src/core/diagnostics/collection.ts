/** Minimal fetch shape shared by core collection helpers and provider adapters. */
export type FetchLike = (url: string, options?: any) => Promise<any>;

/**
 * Shared bounded HTTP and evidence-shaping helpers. Provider endpoints,
 * authentication, status mapping and response parsing stay in their extension.
 * This module deliberately carries no retry loop or pagination framework:
 * provider retry and cursor semantics differ, and a false generic abstraction
 * is worse than a small provider-local loop.
 */

type BodyReader = {
  read(): Promise<{ done: boolean; value?: Uint8Array }>;
  cancel?: () => Promise<void>;
};

export type ResponseLike = {
  ok?: boolean;
  status?: number;
  headers?: { get(name: string): string | null };
  body?: { getReader?: () => BodyReader; cancel?: () => Promise<void> } | null;
  text?: () => Promise<string>;
};

const MAX_SOURCE_URL = 2048;

export function discardResponse(response: ResponseLike | undefined): void {
  const cancel = response?.body?.cancel;
  if (!cancel) return;
  try {
    const result = cancel.call(response?.body);
    if (result && typeof (result as Promise<void>).catch === 'function') {
      void (result as Promise<void>).catch(() => undefined);
    }
  } catch {
    // Cancelling a discarded body is best effort.
  }
}

export async function readBoundedBody(
  response: ResponseLike | undefined,
  maxBytes: number
): Promise<{ text: string; tooLarge: boolean; truncated: boolean }> {
  const declared = Number(response?.headers?.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    discardResponse(response);
    return { text: '', tooLarge: true, truncated: false };
  }

  const reader = response?.body?.getReader?.();
  if (reader) {
    const chunks: Uint8Array[] = [];
    let total = 0;
    let truncated = false;
    let done = false;
    while (!done) {
      const chunk = await reader.read();
      done = chunk.done;
      const value = chunk.value;
      if (done) break;
      if (!value) continue;
      const remaining = maxBytes - total;
      if (value.byteLength > remaining) {
        chunks.push(value.slice(0, Math.max(0, remaining)));
        total += Math.max(0, remaining);
        truncated = true;
        try {
          await reader.cancel?.();
        } catch {
          // The body is already bounded; cancellation is best effort.
        }
        break;
      }
      chunks.push(value);
      total += value.byteLength;
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return { text: new TextDecoder().decode(merged), tooLarge: false, truncated };
  }

  const text = typeof response?.text === 'function' ? await response.text() : '';
  const bytes = new TextEncoder().encode(text);
  if (bytes.byteLength > maxBytes) {
    return { text: new TextDecoder().decode(bytes.slice(0, maxBytes)), tooLarge: false, truncated: true };
  }
  return { text, tooLarge: false, truncated: false };
}

export function statusOf(response: ResponseLike | undefined): number {
  return typeof response?.status === 'number' ? response.status : 0;
}

export function isOkResponse(response: ResponseLike | undefined, status: number): boolean {
  return typeof response?.ok === 'boolean' ? response.ok : status >= 200 && status < 300;
}

/** 408, 429 and 5xx are transient; 401/403/404 are decisions, not retries. */
export function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || (status >= 500 && status <= 599);
}

const CREDENTIAL_QUERY =
  /^(?:token|access[_-]?token|api[_-]?key|apikey|key|secret|password|passwd|auth|authorization|credential|credentials|signature|sig|x-amz-signature|x-amz-credential|x-amz-security-token)$/i;

function hasCredentialQuery(url: URL): boolean {
  for (const name of url.searchParams.keys()) {
    if (CREDENTIAL_QUERY.test(name)) return true;
  }
  return false;
}

/** Accepts only credential-free HTTP(S) URLs within the provider's size limit. */
export function safeHttpUrl(value: unknown, maxLength = MAX_SOURCE_URL): string | undefined {
  if (typeof value !== 'string') return undefined;
  try {
    const url = new URL(value);
    if (url.username || url.password || url.href.length > maxLength || hasCredentialQuery(url)) return undefined;
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Validates a redirect target before following it. Callers supply the host
 * allowlist because it is source-specific.
 */
export function safeRedirectUrl(
  value: string | null | undefined,
  allowedHost: (hostname: string) => boolean
): URL | undefined {
  if (!value) return undefined;
  let target: URL;
  try {
    target = new URL(value);
  } catch {
    return undefined;
  }
  if (
    target.protocol !== 'https:' ||
    !!target.username ||
    !!target.password ||
    (!!target.port && target.port !== '443') ||
    target.href.length > MAX_SOURCE_URL ||
    !allowedHost(target.hostname)
  ) {
    return undefined;
  }
  return target;
}

export function contentLine(label: string, value: unknown): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  return `${label}: ${String(value)}`;
}

export function contentLines(lines: Array<string | undefined>): string {
  return lines.filter((value): value is string => !!value).join('\n');
}

export type BoundedPage<T> = { kind: 'page'; items: T[]; total?: number } | { kind: 'error' };

export type BoundedPagesResult<T> = {
  items: T[];
  total: number;
  truncated: boolean;
  unavailable: boolean;
};

/**
 * Page-number pagination helper for APIs that expose page/per_page and a total
 * count. Cursor-based APIs keep their provider-local loop because the cursor
 * semantics are not interchangeable.
 */
export async function collectBoundedPages<T>(options: {
  maxPages: number;
  pageSize: number;
  fetchPage(page: number): Promise<BoundedPage<T>>;
}): Promise<BoundedPagesResult<T>> {
  const items: T[] = [];
  let total = 0;
  let truncated = false;
  for (let page = 1; page <= options.maxPages; page += 1) {
    const result = await options.fetchPage(page);
    if (result.kind === 'error') {
      return { items, total, truncated: true, unavailable: true };
    }
    total =
      result.total !== undefined && result.total > 0
        ? result.total
        : Math.max(total, (page - 1) * options.pageSize + result.items.length);
    items.push(...result.items);
    if (result.items.length < options.pageSize) break;
    if (page * options.pageSize >= total) break;
    if (page === options.maxPages) {
      truncated = true;
      break;
    }
  }
  if (items.length < total) truncated = true;
  return { items, total, truncated, unavailable: false };
}

/**
 * One request with the caller's cancellation signal and a per-request deadline.
 * The provider still owns status classification and error text.
 */
export async function requestWithDeadline(
  fetchImpl: FetchLike,
  url: string,
  init: Record<string, unknown>,
  signal: AbortSignal,
  timeoutMs: number
): Promise<ResponseLike> {
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  if (signal.aborted) controller.abort();
  else signal.addEventListener('abort', onAbort);
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return (await fetchImpl(url, { ...init, signal: controller.signal })) as ResponseLike;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', onAbort);
  }
}
