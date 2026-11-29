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
  it('maps supported sites and rejects unknown sites', () => {
    expect(datadogSite('us3.datadoghq.com')).toEqual({
      apiHost: 'api.us3.datadoghq.com',
      appHost: 'app.us3.datadoghq.com',
    });
    expect(datadogSite('unknown.example.test')).toBeUndefined();
    expect(datadogMonitorLink('datadoghq.com', 1)).toBe('https://app.datadoghq.com/monitors/1');
    expect(datadogMonitorLink('unknown.example.test', 1)).toBe('https://app.unknown.example.test/monitors/1');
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
