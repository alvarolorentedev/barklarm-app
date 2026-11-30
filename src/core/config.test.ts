import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CONFIG,
  normalizeConfig,
  normalizeObservables,
  normalizeRefreshInterval,
  preserveObserverMuteState,
  withObserverMuted,
} from './config';

describe('config', () => {
  it('never allows a refresh interval below one minute', () => {
    expect(normalizeRefreshInterval(0)).toBe(60000);
    expect(normalizeRefreshInterval('nope')).toBe(60000);
    expect(normalizeRefreshInterval(120000)).toBe(120000);
  });

  it('starts with no observers and a desktop-safe refresh interval', () => {
    expect(DEFAULT_CONFIG.observables).toEqual([]);
    expect(DEFAULT_CONFIG.refreshInterval).toBe(60000);
    expect(DEFAULT_CONFIG.browser).toBe('');
  });

  it('normalizes the selected browser to a trimmed string', () => {
    expect(normalizeConfig({ browser: '  firefox.desktop  ' }).browser).toBe('firefox.desktop');
    expect(normalizeConfig({ browser: 42 }).browser).toBe('');
    expect(normalizeConfig({}).browser).toBe('');
  });

  it('assigns unique IDs to legacy observers', () => {
    const observables = normalizeObservables([{ type: 'githubAction' }, { type: 'sentry' }]);

    expect(observables).toHaveLength(2);
    expect(observables[0].id).toBeTruthy();
    expect(observables[1].id).toBeTruthy();
    expect(observables[0].id).not.toBe(observables[1].id);
  });

  it('preserves existing IDs and replaces duplicates', () => {
    const observables = normalizeObservables([
      { id: 'keep-me', type: 'githubAction' },
      { id: 'keep-me', type: 'sentry' },
    ]);

    expect(observables[0].id).toBe('keep-me');
    expect(observables[1].id).toBeTruthy();
    expect(observables[1].id).not.toBe('keep-me');
  });

  it('keeps observer order and ignores malformed entries', () => {
    const observables = normalizeObservables([{ id: 'second', type: 'b' }, null, 'nope', { id: 'first', type: 'a' }]);

    expect(observables.map((observer) => observer.id)).toEqual(['second', 'first']);
  });

  it('normalizes a stored configuration without dropping unknown fields', () => {
    const config = normalizeConfig({
      observables: [{ type: 'ccTray', url: 'https://ci.example.test/cc.xml' }],
      refreshInterval: 30000,
      futureField: true,
    });

    expect(config.observables?.[0].id).toBeTruthy();
    expect(config.refreshInterval).toBe(30000);
    expect(config.sslDisabled).toBe(false);
    expect((config as any).futureField).toBe(true);
  });

  it('preserves omitted, empty and whitespace-only CCTray project filters', () => {
    const config = normalizeConfig({
      observables: [
        { type: 'ccTray', url: 'https://ci.example.test/cc.xml' },
        { type: 'ccTray', url: 'https://ci.example.test/cc.xml', name: '' },
        { type: 'ccTray', url: 'https://ci.example.test/cc.xml', name: '   ' },
      ],
    });

    expect(config.observables?.map((observer) => (observer as any).name)).toEqual([undefined, '', '   ']);
  });

  it('returns safe defaults for invalid configuration values', () => {
    expect(normalizeConfig(null).observables).toEqual([]);
    expect(normalizeConfig({ observables: 'nope' }).observables).toEqual([]);
  });

  it('keeps diagnostic collection opt-in for existing configurations', () => {
    expect(DEFAULT_CONFIG.diagnosticsEnabled).toBe(false);
    expect(normalizeConfig({}).diagnosticsEnabled).toBe(false);
    expect(normalizeConfig({ diagnosticsEnabled: true }).diagnosticsEnabled).toBe(true);
  });

  it('changes mute only for the matching stable observer ID', () => {
    const observables = [
      { id: 'a', type: 'githubAction', muted: false, authToken: 'secret-a' },
      { id: 'b', type: 'sentry', muted: true },
    ];

    const updated = withObserverMuted(observables, 'a', true);

    expect(updated).toEqual([
      { id: 'a', type: 'githubAction', muted: true, authToken: 'secret-a' },
      { id: 'b', type: 'sentry', muted: true },
    ]);
    expect(withObserverMuted(observables, 'missing', true)).toBeUndefined();
    expect(withObserverMuted(observables, '', true)).toBeUndefined();
  });

  it('preserves runtime mute values when a stale observer snapshot is saved', () => {
    const current = [
      { id: 'a', type: 'githubAction', alias: 'Current', muted: true },
      { id: 'b', type: 'sentry', alias: 'Other', muted: false },
    ];
    const stale = [
      { id: 'a', type: 'githubAction', alias: 'Edited', muted: false },
      { id: 'b', type: 'sentry', alias: 'Other', muted: false },
      { id: 'c', type: 'ccTray', alias: 'Added', muted: true },
    ];

    const merged = preserveObserverMuteState(stale, current);

    expect(merged).toEqual([
      { id: 'a', type: 'githubAction', alias: 'Edited', muted: true },
      { id: 'b', type: 'sentry', alias: 'Other', muted: false },
      { id: 'c', type: 'ccTray', alias: 'Added', muted: true },
    ]);
  });
});
