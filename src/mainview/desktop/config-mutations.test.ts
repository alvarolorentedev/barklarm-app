import { describe, expect, it, vi } from 'vitest';
import { BarklarmConfig } from '../../core/config';
import { createConfigMutations } from './config-mutations';

function setup(options: {
  config: BarklarmConfig;
  persist?: (config: BarklarmConfig) => Promise<void>;
  syncObservers?: (observables: any[]) => Promise<void>;
}) {
  let config = options.config;
  const persist = vi.fn(options.persist ?? (async () => undefined));
  const syncObservers = vi.fn(options.syncObservers ?? (async () => undefined));
  const mutations = createConfigMutations({
    getConfig: () => config,
    setConfig: (next) => {
      config = next;
    },
    persist,
    syncObservers,
  });
  return { mutations, config: () => config, persist, syncObservers };
}

const initial = {
  observables: [
    { id: 'a', type: 'githubAction', alias: 'A', muted: false, authToken: 'secret-a' },
    { id: 'b', type: 'sentry', alias: 'B' },
  ],
} as BarklarmConfig;

describe('desktop config mutations', () => {
  it('changes only the matching observer mute and keeps credentials and ordering', async () => {
    const { mutations, config, syncObservers } = setup({ config: initial });

    const result = await mutations.setObserverMuted('a', true);

    expect(result).toEqual({ status: 'updated', muted: true, synchronized: true });
    expect(config().observables).toEqual([
      { id: 'a', type: 'githubAction', alias: 'A', muted: true, authToken: 'secret-a' },
      { id: 'b', type: 'sentry', alias: 'B' },
    ]);
    expect(syncObservers).toHaveBeenCalledWith(config().observables);
  });

  it('never recreates an observer that is no longer configured', async () => {
    const { mutations, config, persist } = setup({ config: initial });

    const result = await mutations.setObserverMuted('deleted', true);

    expect(result).toEqual({ status: 'not_found' });
    expect(config().observables?.map((observer) => observer.id)).toEqual(['a', 'b']);
    expect(persist).not.toHaveBeenCalled();
  });

  it('does not mutate in-memory configuration when persistence fails', async () => {
    const { mutations, config, syncObservers } = setup({
      config: initial,
      persist: async () => {
        throw new Error('disk full');
      },
    });

    const result = await mutations.setObserverMuted('a', true);

    expect(result).toEqual({ status: 'failed', muted: false });
    expect(config().observables?.[0].muted).toBe(false);
    expect(syncObservers).not.toHaveBeenCalled();
  });

  it('reports a successful save when only the observer refresh fails', async () => {
    const { mutations, config } = setup({
      config: initial,
      syncObservers: async () => {
        throw new Error('refresh failed');
      },
    });

    const result = await mutations.setObserverMuted('a', true);

    expect(result).toEqual({ status: 'updated', muted: true, synchronized: false });
    expect(config().observables?.[0].muted).toBe(true);
  });

  it('serializes concurrent mutations without losing either change', async () => {
    const { mutations, config, persist } = setup({ config: initial });

    await Promise.all([mutations.setObserverMuted('a', true), mutations.setObserverMuted('b', true)]);

    expect(config().observables?.map((observer) => observer.muted)).toEqual([true, true]);
    expect(persist).toHaveBeenCalledTimes(2);
  });

  it('treats a repeated value as idempotent without a second write', async () => {
    const { mutations, persist, syncObservers } = setup({ config: initial });

    const result = await mutations.setObserverMuted('a', false);

    expect(result).toEqual({ status: 'updated', muted: false, synchronized: true });
    expect(persist).not.toHaveBeenCalled();
    expect(syncObservers).toHaveBeenCalledTimes(1);
  });
});
