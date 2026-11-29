import { describe, expect, it } from 'vitest';
import {
  canonicalGroupKey,
  datadogFailureId,
  datadogGroupHash,
  datadogMonitorLink,
  datadogSite,
  datadogTimestamp,
  failingGroupKeys,
} from './identity';

describe('Datadog identity helpers', () => {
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
  ])('maps supported site %s to its exact API and application hosts', (site, apiHost, appHost) => {
    expect(datadogSite(site)).toEqual({ apiHost, appHost });
    expect(datadogMonitorLink(site, 1)).toBe(`https://${appHost}/monitors/1`);
  });

  it('maps the legacy US1-FED UI typo only to the supported site and rejects unknown or malformed sites', () => {
    expect(datadogSite('dddog-gov.com')).toEqual({
      apiHost: 'api.ddog-gov.com',
      appHost: 'app.ddog-gov.com',
    });
    expect(datadogSite(' DDOG-GOV.COM ')).toEqual({
      apiHost: 'api.ddog-gov.com',
      appHost: 'app.ddog-gov.com',
    });
    for (const site of ['unknown.example.test', '', 'https://datadoghq.com', 'datadoghq.com.evil.test']) {
      expect(datadogSite(site)).toBeUndefined();
      expect(datadogMonitorLink(site, 1)).toBeUndefined();
    }
  });

  it('canonicalizes group keys independent of order and whitespace', () => {
    expect(canonicalGroupKey(' service:api, env:prod ')).toBe('env:prod,service:api');
    expect(canonicalGroupKey('')).toBe('*');
    expect(canonicalGroupKey(undefined)).toBe('*');
  });

  it('separates missing groups from a present but healthy group set', () => {
    expect(failingGroupKeys({}).keys).toEqual(['*']);
    expect(failingGroupKeys({}).missing).toBe(true);
    expect(failingGroupKeys({ state: { groups: [] } }).keys).toEqual(['*']);
    expect(failingGroupKeys({ state: { groups: [{ group: 'service:api', status: 'OK' }] } })).toEqual({
      keys: [],
      missing: false,
      allGroups: [{ group: 'service:api', status: 'OK' }],
    });
    expect(
      failingGroupKeys({ state: { groups: [{ group: 'service:api' }, { group: 'env:prod', status: 'Alert' }] } }).keys
    ).toEqual(['service:api', 'env:prod']);
  });

  it('builds stable monitor and group hashes', () => {
    expect(datadogFailureId(1, ['b', 'a'])).toBe(datadogFailureId(1, ['a', 'b']));
    expect(datadogFailureId(1, ['a'])).not.toBe(datadogFailureId(1, ['b']));
    expect(datadogGroupHash('service:api')).toHaveLength(8);
  });

  it('converts epoch seconds, milliseconds and ISO strings', () => {
    expect(datadogTimestamp(1768471200)).toBe(new Date(1768471200 * 1000).toISOString());
    expect(datadogTimestamp(1768471200000)).toBe(new Date(1768471200000).toISOString());
    expect(datadogTimestamp('2026-01-15T10:00:00Z')).toBe('2026-01-15T10:00:00Z');
    expect(datadogTimestamp(0)).toBeUndefined();
    expect(datadogTimestamp('')).toBeUndefined();
  });
});
