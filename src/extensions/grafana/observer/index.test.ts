import { faker } from '@faker-js/faker';
import { Status } from '../../../types/Status';
import { expect, describe, it, vi, beforeEach } from 'vitest';
import { GrafanaConfiguration } from '../type';
import { Grafana } from './';

const fetchMock = vi.fn();
vi.mock('../../fetch-adapter', () => ({
  __esModule: true,
  fetchWrapper: (...all: any) => fetchMock(...all),
}));

const runtime = (rules: any[], status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: () => Promise.resolve({ status: 'success', data: { groups: [{ name: 'g', rules }] } }),
});

const legacy = (rules: any[]) => ({ ok: true, status: 200, json: () => Promise.resolve(rules) });

describe('Grafana', () => {
  let config: GrafanaConfiguration;
  let observer: Grafana;
  let expectedSite: string;

  beforeEach(() => {
    fetchMock.mockClear();
    config = {
      type: 'grafana',
      url: faker.internet.url().replace(/\/$/, ''),
      authToken: faker.lorem.word(),
      alias: faker.lorem.word(),
    };
    expectedSite = `${config.url.replace(/\/+$/, '')}/alerting`;
    observer = new Grafana(config);
  });

  it('uses runtime health and ignores execErrState', async () => {
    fetchMock.mockResolvedValue(
      runtime([
        { uid: 'healthy-configured-error', name: 'Healthy but configured Error', health: 'ok', execErrState: 'Error' },
        { uid: 'broken', name: 'Broken rule', health: 'error', lastError: 'datasource down' },
      ])
    );
    const result = await observer.getState();
    expect(result).toMatchObject({
      status: Status.FAILURE,
      link: expectedSite,
      error: { id: 'broken', description: 'Broken rule' },
    });
    expect(fetchMock).toHaveBeenCalledWith(`${config.url}/api/prometheus/grafana/api/v1/rules`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${config.authToken}` },
    });
  });

  it('returns SUCCESS when runtime health has no execution errors', async () => {
    fetchMock.mockResolvedValue(runtime([{ uid: 'healthy', name: 'Healthy', health: 'ok', execErrState: 'Error' }]));
    const result = await observer.getState();
    expect(result).toMatchObject({ status: Status.SUCCESS, link: expectedSite });
  });

  it('sorts the failure identity by runtime rule uid', async () => {
    fetchMock.mockResolvedValue(
      runtime([
        { uid: 'z-rule', name: 'Z', health: 'error', lastError: 'z' },
        { uid: 'healthy', name: 'H', health: 'ok' },
        { uid: 'a-rule', name: 'A', health: 'error', lastError: 'a' },
      ])
    );
    const result = await observer.getState();
    expect(result.error?.id).toBe('a-rule,z-rule');
  });

  it('falls back to legacy monitoring only when the runtime route is absent', async () => {
    fetchMock
      .mockResolvedValueOnce({ ok: false, status: 404, json: () => Promise.resolve({}) })
      .mockResolvedValueOnce(legacy([{ uid: 'legacy-rule', title: 'Legacy', execErrState: 'Error' }]));
    const result = await observer.getState();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toBe(`${config.url}/api/v1/provisioning/alert-rules`);
    expect(result.error?.id).toBe('legacy-rule');
  });

  it('fails closed on runtime authentication failures instead of falling back', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 403, json: () => Promise.resolve({}) });
    const result = await observer.getState();
    expect(result.status).toBe(Status.NA);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('fails closed on a malformed runtime response', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ status: 'success', data: {} }),
    });
    const result = await observer.getState();
    expect(result.status).toBe(Status.NA);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('fails closed when the runtime rule cap is exceeded', async () => {
    const rules = Array.from({ length: 1001 }, (_, index) => ({
      uid: `rule-${index}`,
      name: `Rule ${index}`,
      health: 'ok',
    }));
    fetchMock.mockResolvedValue(runtime(rules));
    const result = await observer.getState();
    expect(result.status).toBe(Status.NA);
  });

  it('returns NA when both runtime and legacy requests fail', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 500, json: () => Promise.resolve({}) });
    const result = await observer.getState();
    expect(result.status).toBe(Status.NA);
  });

  it('exposes the runtime diagnostic provider and stable scope', () => {
    expect(observer.getDiagnosticProvider().sourceType).toBe('grafana');
    expect(observer.getDiagnosticScope()).toBe(`grafana:${config.url}`);
  });
});
