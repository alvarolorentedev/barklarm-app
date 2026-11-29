export type ProviderRequest = {
  method?: string;
  path: string;
  query?: Record<string, string>;
  body?: unknown;
};

export type ProviderResponse = {
  request: ProviderRequest;
  status?: number;
  headers?: Record<string, string>;
  body: unknown;
};

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    const output: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      output[key] = canonical((value as Record<string, unknown>)[key]);
    }
    return output;
  }
  return value;
}

function sameJson(left: unknown, right: unknown): boolean {
  return JSON.stringify(canonical(left)) === JSON.stringify(canonical(right));
}

export function fixtureResponse(status: number, body: unknown, headers: Record<string, string> = {}) {
  const map: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) map[key.toLowerCase()] = value;
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string) => map[name.toLowerCase()] ?? null },
    body: null,
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  };
}

/**
 * Replays provider fixtures in order and verifies the method, decoded path,
 * every expected query parameter and the JSON request body. It never records or
 * returns credentials; the caller supplies the fixture headers.
 */
export function createProviderFetch(responses: ProviderResponse[]) {
  let index = 0;
  return async (url: string, init: any = {}) => {
    const expected = responses[index];
    if (!expected) throw new Error(`unexpected additional request ${url}`);
    const actual = new URL(url);
    const method = String(init.method || 'GET').toUpperCase();
    const expectedMethod = String(expected.request.method || 'GET').toUpperCase();
    if (method !== expectedMethod) {
      throw new Error(`unexpected method ${method} for ${actual.pathname}`);
    }
    if (decodeURIComponent(actual.pathname) !== expected.request.path) {
      throw new Error(`unexpected path ${actual.pathname}`);
    }
    for (const [key, value] of Object.entries(expected.request.query || {})) {
      if (actual.searchParams.get(key) !== value) {
        throw new Error(`unexpected query ${key} for ${actual.pathname}`);
      }
    }
    if (expected.request.body !== undefined) {
      let body: unknown;
      try {
        body = typeof init.body === 'string' ? JSON.parse(init.body) : init.body;
      } catch {
        throw new Error(`invalid request body for ${actual.pathname}`);
      }
      if (!sameJson(body, expected.request.body)) {
        throw new Error(`unexpected request body for ${actual.pathname}`);
      }
    }
    index += 1;
    return fixtureResponse(Number(expected.status ?? 200), expected.body, expected.headers || {});
  };
}
