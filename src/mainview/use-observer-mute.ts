import { useCallback, useRef, useState } from 'react';
import { translate } from './i18n';
import { client } from './rpc-client';
import { useStatus } from './status-context';

export type ObserverMuteFailure = {
  observerId: string;
  reason: 'not_found' | 'failed' | 'unconfirmed' | 'refresh';
};

export function observerMuteFailureMessage(failure: ObserverMuteFailure, name?: string): string {
  const label = name || failure.observerId;
  if (failure.reason === 'not_found') {
    return translate('This observer no longer exists. Its mute setting was not changed.');
  }
  if (failure.reason === 'unconfirmed') {
    return `${translate('Could not confirm the mute setting for')} ${label}.`;
  }
  if (failure.reason === 'refresh') {
    return translate('The mute setting was saved, but the view could not be refreshed.');
  }
  return `${translate('Could not update the mute setting for')} ${label}.`;
}

export function useObserverMute(onAuthoritativeMuted?: (observerId: string, muted: boolean) => void) {
  const { refresh } = useStatus();
  const [pendingMuteIds, setPendingMuteIds] = useState<string[]>([]);
  const [muteFailure, setMuteFailure] = useState<ObserverMuteFailure | null>(null);
  const inFlight = useRef<Set<string>>(new Set());

  const authoritativeMuted = useCallback(async (observerId: string): Promise<boolean | undefined> => {
    const observables = await client.getStore('observables');
    if (!Array.isArray(observables)) return undefined;
    const observer = observables.find((candidate: any) => candidate?.id === observerId);
    return observer ? Boolean(observer.muted) : undefined;
  }, []);

  const setMuted = useCallback(
    async (observerId: string, muted: boolean) => {
      if (!observerId || inFlight.current.has(observerId)) return;
      inFlight.current.add(observerId);
      setPendingMuteIds((ids) => [...ids, observerId]);
      setMuteFailure(null);

      let failure: ObserverMuteFailure['reason'] | null = null;
      let finalMuted: boolean | undefined;
      try {
        const result = await client.setObserverMuted(observerId, muted);
        if (result.status === 'not_found') {
          failure = 'not_found';
        } else if (result.status === 'failed') {
          failure = 'failed';
          finalMuted = result.muted;
        } else {
          finalMuted = result.muted;
          if (!result.synchronized) {
            try {
              finalMuted = (await authoritativeMuted(observerId)) ?? finalMuted;
            } catch {
              // Keep the value reported by the runtime.
            }
            failure = 'refresh';
          }
        }
      } catch {
        // A tray RPC timeout may hide a successful save, so reconcile before reporting.
        try {
          const current = await authoritativeMuted(observerId);
          if (current === undefined) failure = 'not_found';
          else {
            finalMuted = current;
            failure = current === muted ? null : 'failed';
          }
        } catch {
          failure = 'unconfirmed';
        }
      }

      try {
        if (finalMuted !== undefined) onAuthoritativeMuted?.(observerId, finalMuted);
        if (!(await refresh()) && !failure) failure = 'refresh';
        if (failure) setMuteFailure({ observerId, reason: failure });
      } finally {
        setPendingMuteIds((ids) => ids.filter((id) => id !== observerId));
        inFlight.current.delete(observerId);
      }
    },
    [authoritativeMuted, onAuthoritativeMuted, refresh]
  );

  return { setMuted, pendingMuteIds, muteFailure };
}
