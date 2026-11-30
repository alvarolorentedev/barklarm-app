import { useCallback, useEffect, useState } from 'react';
import { client } from '../../rpc-client';
import { ObserverConfiguration } from '../../../types/ObserverConfiguration';
import { useObserverMute } from '../../use-observer-mute';

export function useObservables() {
  const [observables, setObservables] = useState<ObserverConfiguration[]>([]);

  const applyMuted = useCallback((observerId: string, muted: boolean) => {
    setObservables((current) =>
      current.map((observer) => (observer.id === observerId ? { ...observer, muted } : observer))
    );
  }, []);
  const { setMuted, pendingMuteIds, muteFailure } = useObserverMute(applyMuted);

  useEffect(() => {
    let active = true;
    client
      .getStore('observables')
      .then((value) => {
        if (active) setObservables(Array.isArray(value) ? value : []);
      })
      .catch(() => {
        if (active) setObservables([]);
      });
    return () => {
      active = false;
    };
  }, []);

  return { observables, setMuted, pendingMuteIds, muteFailure };
}
