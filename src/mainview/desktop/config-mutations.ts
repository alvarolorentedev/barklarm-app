import { BarklarmConfig, withObserverMuted } from '../../core/config';
import { ObserverConfiguration } from '../../types/ObserverConfiguration';
import type { ObserverMuteResult } from '../runtime/types';

type ConfigMutationOptions = {
  getConfig: () => BarklarmConfig;
  setConfig: (config: BarklarmConfig) => void;
  persist: (config: BarklarmConfig) => Promise<void>;
  syncObservers: (observables: ObserverConfiguration[]) => Promise<void>;
};

export function createConfigMutations({ getConfig, setConfig, persist, syncObservers }: ConfigMutationOptions) {
  let queue: Promise<unknown> = Promise.resolve();

  const serialize = <T>(task: () => Promise<T>): Promise<T> => {
    const next = queue.then(
      () => task(),
      () => task()
    );
    queue = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  };

  const synchronize = async (muted: boolean, observables: ObserverConfiguration[]): Promise<ObserverMuteResult> => {
    try {
      await syncObservers(observables);
      return { status: 'updated', muted, synchronized: true };
    } catch {
      return { status: 'updated', muted, synchronized: false };
    }
  };

  return {
    serialize,

    setObserverMuted(observerId: string, muted: boolean): Promise<ObserverMuteResult> {
      return serialize(async () => {
        const current = getConfig();
        const observables = current.observables || [];
        const observer = observables.find((candidate) => candidate.id === observerId);
        if (!observer) return { status: 'not_found' as const };

        const currentMuted = Boolean(observer.muted);
        if (currentMuted === muted) return synchronize(muted, observables);

        const nextObservables = withObserverMuted(observables, observerId, muted);
        if (!nextObservables) return { status: 'not_found' as const };
        const next = { ...current, observables: nextObservables };
        try {
          await persist(next);
        } catch {
          // In-memory config and the renderer's snapshot stay at the last saved value.
          return { status: 'failed' as const, muted: currentMuted };
        }
        setConfig(next);
        return synchronize(muted, nextObservables);
      });
    },
  };
}
