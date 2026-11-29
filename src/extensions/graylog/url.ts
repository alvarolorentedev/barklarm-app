export type GraylogUrlResult = {
  baseUrl?: string;
  error?: 'invalid_url' | 'insecure_transport';
};

const STREAM_ID = /^[0-9a-f]{24}$/i;

export function hasConfiguredGraylogStreamId(value: unknown): boolean {
  return value !== undefined && value !== null && value !== '';
}

export function normalizeGraylogStreamId(value: unknown): string | undefined {
  const stream = typeof value === 'string' ? value.trim() : '';
  return STREAM_ID.test(stream) ? stream : undefined;
}

function loopback(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1' || hostname === '[::1]';
}

/**
 * Graylog Basic credentials are only sent over HTTPS, except to an explicit
 * loopback deployment. Credentials, query strings and fragments are rejected;
 * a configured base path is preserved.
 */
export function graylogBaseUrl(value: string): GraylogUrlResult {
  let url: URL;
  try {
    url = new URL(String(value ?? '').trim());
  } catch {
    return { error: 'invalid_url' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { error: 'invalid_url' };
  if (url.username || url.password || url.search || url.hash) return { error: 'invalid_url' };
  if (url.protocol === 'http:' && !loopback(url.hostname)) return { error: 'insecure_transport' };
  const path = url.pathname.replace(/\/+$/, '');
  return { baseUrl: `${url.origin}${path}` };
}
