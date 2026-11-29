import { DatadogMonitor } from '.';
import { faker } from '@faker-js/faker';
import { Status } from '../../../types/Status';
import { DetadogMonitorConfiguration } from '../type';
import { expect, describe, it, vi, beforeEach } from 'vitest';
import { datadogFailureId } from '../identity';

const fetchMock = vi.fn();

vi.mock('../../fetch-adapter', () => ({
  fetchWrapper: (...args: any[]) => fetchMock(...args),
}));

const reply = (data: any, ok = true, status = ok ? 200 : 500) => ({
  ok,
  status,
  json: () => Promise.resolve(data),
});

describe('Datadog', () => {
  let config: DetadogMonitorConfiguration;
  let observer: DatadogMonitor;
  let expectLink: string;

  beforeEach(() => {
    fetchMock.mockClear();
    config = {
      type: 'datadogMonitor',
      site: 'datadoghq.com',
      apiKey: faker.lorem.word(),
      appKey: faker.lorem.word(),
      monitorId: faker.number.int(),
      alias: faker.lorem.word(),
    };
    expectLink = `https://app.datadoghq.com/monitors/${config.monitorId}`;
    observer = new DatadogMonitor(config);
  });

  it('requests the monitor endpoint with both keys and group states', async () => {
    fetchMock.mockResolvedValue(reply({ id: config.monitorId, overall_state: 'OK' }));
    await observer.getState();
    expect(fetchMock).toHaveBeenCalledWith(
      `https://api.datadoghq.com/api/v1/monitor/${config.monitorId}?group_states=alert,warn`,
      {
        method: 'GET',
        headers: {
          'DD-API-KEY': config.apiKey,
          'DD-APPLICATION-KEY': config.appKey,
        },
      }
    );
  });

  it('returns NA when the request fails', async () => {
    fetchMock.mockRejectedValue('kaboom');
    const result = await observer.getState();
    expect(result).toEqual({ name: config.alias, status: Status.NA, link: expectLink });
  });

  it.each([
    ['Unknown', Status.NA],
    ['No Data', Status.NA],
    ['Skipped', Status.NA],
    ['OK', Status.SUCCESS],
  ])('maps overall_state %s to %s', async (overall_state, expected) => {
    fetchMock.mockResolvedValue(reply({ id: config.monitorId, overall_state }));
    const result = await observer.getState();
    expect(result).toEqual({ name: config.alias, status: expected, link: expectLink });
  });

  it.each(['Alert', 'Warn'])('maps %s to FAILURE with group identity', async (overall_state) => {
    const expectedMessage = faker.lorem.sentence();
    const groups = [{ group: 'env:prod,service:api', status: overall_state, last_triggered_ts: 1 }];
    fetchMock.mockResolvedValue(
      reply({ id: config.monitorId, message: expectedMessage, overall_state, state: { groups } })
    );
    const result = await observer.getState();
    expect(result).toEqual({
      name: config.alias,
      status: Status.FAILURE,
      link: expectLink,
      muted: undefined,
      issueEndpoint: undefined,
      error: {
        description: expectedMessage,
        id: datadogFailureId(config.monitorId, ['env:prod,service:api']),
      },
    });
  });

  it('falls back to group_states=all when the combined value is rejected', async () => {
    fetchMock.mockResolvedValueOnce(reply({}, false, 400)).mockResolvedValueOnce(
      reply({
        id: config.monitorId,
        overall_state: 'Alert',
        state: { groups: [{ group: 'service:api', status: 'Alert' }] },
      })
    );
    const result = await observer.getState();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.error?.id).toBe(datadogFailureId(config.monitorId, ['service:api']));
  });

  it('returns NA when the response identifies a different monitor', async () => {
    fetchMock.mockResolvedValue(reply({ id: Number(config.monitorId) + 1, overall_state: 'OK' }));
    const result = await observer.getState();
    expect(result.status).toBe(Status.NA);
  });

  it.each([
    ['datadoghq.com', 'api.datadoghq.com', 'app.datadoghq.com'],
    ['us3.datadoghq.com', 'api.us3.datadoghq.com', 'app.us3.datadoghq.com'],
    ['us5.datadoghq.com', 'api.us5.datadoghq.com', 'app.us5.datadoghq.com'],
    ['datadoghq.eu', 'api.datadoghq.eu', 'app.datadoghq.eu'],
    ['ap1.datadoghq.com', 'api.ap1.datadoghq.com', 'app.ap1.datadoghq.com'],
    ['ap2.datadoghq.com', 'api.ap2.datadoghq.com', 'app.ap2.datadoghq.com'],
    ['uk1.datadoghq.com', 'api.uk1.datadoghq.com', 'app.uk1.datadoghq.com'],
    ['ddog-gov.com', 'api.ddog-gov.com', 'app.ddog-gov.com'],
    ['us2.ddog-gov.com', 'api.us2.ddog-gov.com', 'app.us2.ddog-gov.com'],
  ])('uses exact API and application hosts for %s', async (site, apiHost, appHost) => {
    config = { ...config, site };
    observer = new DatadogMonitor(config);
    fetchMock.mockResolvedValue(reply({ id: config.monitorId, overall_state: 'OK' }));
    const result = await observer.getState();
    expect(fetchMock).toHaveBeenCalledWith(
      `https://${apiHost}/api/v1/monitor/${config.monitorId}?group_states=alert,warn`,
      expect.objectContaining({ method: 'GET' })
    );
    expect(result.link).toBe(`https://${appHost}/monitors/${config.monitorId}`);
  });

  it('resolves the legacy US1-FED typo without sending credentials to that hostname', async () => {
    config = { ...config, site: 'dddog-gov.com' };
    observer = new DatadogMonitor(config);
    fetchMock.mockResolvedValue(reply({ id: config.monitorId, overall_state: 'OK' }));
    await observer.getState();
    expect(fetchMock.mock.calls[0][0]).toContain('https://api.ddog-gov.com/');
    expect(fetchMock.mock.calls[0][0]).not.toContain('dddog-gov.com');
  });

  it('rejects unknown and malformed sites before any request', async () => {
    for (const site of ['unknown.example.test', '', 'https://datadoghq.com', 'datadoghq.com.evil.test']) {
      fetchMock.mockClear();
      observer = new DatadogMonitor({ ...config, site });
      const result = await observer.getState();
      expect(result.status).toBe(Status.NA);
      expect(result.link).toBe('');
      expect(fetchMock).not.toHaveBeenCalled();
    }
  });

  it('exposes a diagnostic provider and stable scope', () => {
    expect(observer.getDiagnosticProvider().sourceType).toBe('datadogMonitor');
    expect(observer.getDiagnosticScope()).toBe(`datadog:datadoghq.com:${config.monitorId}`);
  });
});
