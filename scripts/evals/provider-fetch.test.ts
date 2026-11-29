import { describe, expect, it } from 'vitest';
import { createProviderFetch } from './provider-fetch';

const responses = [
  {
    request: {
      method: 'POST',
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
    await expect(
      fetch('https://api.datadoghq.com/api/v2/events/search?source=monitor', { method: 'POST' })
    ).rejects.toThrow('additional request');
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
