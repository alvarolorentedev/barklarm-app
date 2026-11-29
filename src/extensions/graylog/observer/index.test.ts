import { Status } from '../../../types/Status';
import { expect, describe, it, vi, beforeEach } from 'vitest';
import { GraylogConfiguration } from '../type';
import { Graylog } from '.';
import { toBase64 } from '../../base64';

const fetchMock = vi.fn();
vi.mock('../../fetch-adapter', () => ({
  __esModule: true,
  fetchWrapper: (...all: any[]) => fetchMock(...all),
}));

const STREAM = '5f0f0f0f0f0f0f0f0f0f0f0f';
const URL = 'https://graylog.example.test';
const SITE = `${URL}/alerts/${STREAM}`;

function config(overrides: Partial<GraylogConfiguration> = {}): GraylogConfiguration {
  return {
    type: 'graylog',
    url: URL,
    username: 'synthetic-token',
    password: 'token',
    alias: 'Graylog',
    streamId: STREAM,
    ...overrides,
  };
}

const reply = (body: unknown, ok = true, status = ok ? 200 : 500) => ({
  ok,
  status,
  json: () => Promise.resolve(body),
});

describe('Graylog', () => {
  beforeEach(() => {
    fetchMock.mockClear();
  });

  it('uses the global legacy endpoint for monitoring when no stream id is configured', async () => {
    fetchMock.mockResolvedValue(reply({ total: 0, alerts: [] }));
    const observer = new Graylog(config({ streamId: undefined }));
    const result = await observer.getState();
    expect(result.status).toBe(Status.SUCCESS);
    expect(fetchMock).toHaveBeenCalledWith(
      `${URL}/api/streams/alerts/paginated?skip=0&limit=5&state=unresolved`,
      expect.objectContaining({ method: 'GET', redirect: 'manual' })
    );
  });

  it('reports a global failed alert', async () => {
    fetchMock.mockResolvedValue(reply({ total: 1, alerts: [{ id: 'global-alert', description: 'HTTP 500 rate' }] }));
    const result = await new Graylog(config({ streamId: undefined })).getState();
    expect(result.status).toBe(Status.FAILURE);
    expect(result.error?.id).toBe('global-alert');
  });

  it('reports global monitoring unavailable responses as NA', async () => {
    fetchMock.mockResolvedValue(reply({}, false));
    const result = await new Graylog(config({ streamId: undefined })).getState();
    expect(result.status).toBe(Status.NA);
  });

  it.each(['stream-1', 0, false])('rejects malformed stream id %s before making a request', async (streamId) => {
    const observer = new Graylog(config({ streamId: streamId as any }));
    const result = await observer.getState();
    expect(result.status).toBe(Status.NA);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ['remote HTTP', 'http://graylog.example.test'],
    ['URL credentials', 'https://user:pass@graylog.example.test'],
    ['query string', 'https://graylog.example.test?token=x'],
    ['fragment', 'https://graylog.example.test#fragment'],
    ['malformed', 'not-a-url'],
  ])('rejects %s before transmitting credentials', async (_name, url) => {
    const observer = new Graylog(config({ url }));
    const result = await observer.getState();
    expect(result.status).toBe(Status.NA);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('accepts a loopback HTTP endpoint', async () => {
    fetchMock.mockResolvedValue(reply({ total: 0, alerts: [] }));
    const observer = new Graylog(config({ url: 'http://127.0.0.1:9000/graylog' }));
    const result = await observer.getState();
    expect(result.status).toBe(Status.SUCCESS);
    expect(fetchMock.mock.calls[0][0]).toBe(
      `http://127.0.0.1:9000/graylog/api/streams/${STREAM}/alerts/paginated?skip=0&limit=5&state=unresolved`
    );
  });

  it('requests the exact stream and rejects redirects', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 302, json: () => Promise.resolve({}) });
    const observer = new Graylog(config());
    const result = await observer.getState();
    expect(result.status).toBe(Status.NA);
    expect(fetchMock).toHaveBeenCalledWith(
      `${URL}/api/streams/${STREAM}/alerts/paginated?skip=0&limit=5&state=unresolved`,
      expect.objectContaining({
        method: 'GET',
        redirect: 'manual',
        maxRedirections: 0,
        headers: { Authorization: `Basic ${toBase64('synthetic-token:token')}` },
      })
    );
  });

  it('maps empty, failed and unavailable responses', async () => {
    fetchMock.mockResolvedValueOnce(reply({ total: 0, alerts: [] }));
    expect((await new Graylog(config()).getState()).status).toBe(Status.SUCCESS);

    fetchMock.mockResolvedValueOnce(reply({ total: 1, alerts: [{ id: 'alert-1', description: 'HTTP 500 rate' }] }));
    const failed = await new Graylog(config()).getState();
    expect(failed.status).toBe(Status.FAILURE);
    expect(failed.error?.id).toBe('alert-1');
    expect(failed.link).toBe(SITE);

    fetchMock.mockResolvedValueOnce(reply({}, false));
    const unavailable = await new Graylog(config()).getState();
    expect(unavailable.status).toBe(Status.NA);
  });

  it('exposes the diagnostic provider and stable scope for a valid configuration', () => {
    const observer = new Graylog(config());
    expect(observer.getDiagnosticProvider().sourceType).toBe('graylog');
    expect(observer.getDiagnosticScope()).toBe(`graylog:${URL}/${STREAM}`);
  });
});
