import { describe, expect, it } from 'vitest';
import { createProviderFetch } from './provider-fetch';

const responses = [
  {
    request: {
      method: 'POST',
      origin: 'https://api.datadoghq.com',
      path: '/api/v2/events/search',
      query: { source: 'monitor' },
      body: { filter: { query: '@monitor.id:1001' }, page: { limit: 10 } },
    },
    body: { data: [] },
  },
];

describe('provider evaluation request verification', () => {
  it('accepts the exact method, path, query and body and replays in sequence', async () => {
    const fetch = createProviderFetch(responses);
    const response = await fetch('https://api.datadoghq.com/api/v2/events/search?source=monitor', {
      method: 'POST',
      body: JSON.stringify({ page: { limit: 10 }, filter: { query: '@monitor.id:1001' } }),
    });
    expect(response.status).toBe(200);
    expect(() => fetch.assertConsumed()).not.toThrow();
    await expect(
      fetch('https://api.datadoghq.com/api/v2/events/search?source=monitor', { method: 'POST' })
    ).rejects.toThrow('additional request');
  });

  it.each([
    ['scheme', 'http://api.datadoghq.com'],
    ['host', 'https://evil.example.test'],
    ['port', 'https://api.datadoghq.com:8443'],
  ])('rejects an incorrect %s', async (_name, origin) => {
    const fetch = createProviderFetch(responses);
    await expect(
      fetch(`${origin}/api/v2/events/search?source=monitor`, {
        method: 'POST',
        body: JSON.stringify({ filter: { query: '@monitor.id:1001' }, page: { limit: 10 } }),
      })
    ).rejects.toThrow('unexpected origin');
  });

  it('rejects credential-bearing URLs and extra query parameters', async () => {
    const fetch = createProviderFetch(responses);
    await expect(
      fetch('https://user:pass@api.datadoghq.com/api/v2/events/search?source=monitor', {
        method: 'POST',
        body: JSON.stringify({ filter: { query: '@monitor.id:1001' }, page: { limit: 10 } }),
      })
    ).rejects.toThrow('credential-bearing');
    await expect(
      fetch('https://api.datadoghq.com/api/v2/events/search?source=monitor&api_key=synthetic', {
        method: 'POST',
        body: JSON.stringify({ filter: { query: '@monitor.id:1001' }, page: { limit: 10 } }),
      })
    ).rejects.toThrow('unexpected query set');
  });

  it('rejects a body when the expected request has none', async () => {
    const fetch = createProviderFetch([
      { request: { origin: 'https://example.test', path: '/health' }, body: { ok: true } },
    ]);
    await expect(fetch('https://example.test/health', { method: 'GET', body: '{}' })).rejects.toThrow(
      'unexpected request body'
    );
  });

  it('reports unconsumed fixtures after an incomplete replay', () => {
    const fetch = createProviderFetch(responses);
    expect(() => fetch.assertConsumed()).toThrow('unconsumed provider fixtures');
  });

  it.each([
    [
      'method',
      'GET',
      '/api/v2/events/search?source=monitor',
      { filter: { query: '@monitor.id:1001' }, page: { limit: 10 } },
    ],
    [
      'path',
      'POST',
      '/api/v2/events/other?source=monitor',
      { filter: { query: '@monitor.id:1001' }, page: { limit: 10 } },
    ],
    [
      'query',
      'POST',
      '/api/v2/events/search?source=other',
      { filter: { query: '@monitor.id:1001' }, page: { limit: 10 } },
    ],
    [
      'body',
      'POST',
      '/api/v2/events/search?source=monitor',
      { filter: { query: '@monitor.id:9999' }, page: { limit: 10 } },
    ],
  ])('rejects an incorrect %s', async (_name, method, path, body) => {
    const fetch = createProviderFetch(responses);
    await expect(fetch(`https://api.datadoghq.com${path}`, { method, body: JSON.stringify(body) })).rejects.toThrow();
  });
});
