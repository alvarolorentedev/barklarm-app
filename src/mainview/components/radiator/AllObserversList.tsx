import React from 'react';
import { Bell, BellOff, ChevronRight, ExternalLink } from 'lucide-react';
import { RadiatorObserver } from '../../../core/presentation/radiator';
import { Status } from '../../../types/Status';
import { translate } from '../../i18n';
import { client } from '../../rpc-client';
import type { ObserverMuteFailure } from '../../use-observer-mute';
import { observerMuteFailureMessage } from '../../use-observer-mute';
import { STATUS_CLASS, STATUS_LABEL } from '../status';
import { integrationLabel } from './integration';
import { safeExternalUrl } from './links';

type AllObserversListProps = {
  observers: RadiatorObserver[];
  onOpenFailure: (observerId: string) => void;
  onToggleMute: (observerId: string, muted: boolean) => void;
  pendingMuteIds?: string[];
  muteFailure?: ObserverMuteFailure | null;
  compact?: boolean;
};

export const AllObserversList = ({
  observers,
  onOpenFailure,
  onToggleMute,
  pendingMuteIds = [],
  muteFailure = null,
  compact = false,
}: AllObserversListProps) => {
  const failedName = muteFailure
    ? observers.find((observer) => observer.observerId === muteFailure.observerId)?.name
    : undefined;

  return (
    <>
      <div className={`radiator-observers${compact ? ' is-compact' : ''}`}>
        {observers.map((observer, index) => {
          const failed = observer.status === Status.FAILURE;
          const observerId = observer.observerId;
          const pending = Boolean(observerId && pendingMuteIds.includes(observerId));
          const typeLabel = integrationLabel(observer.type) || observer.type || '';
          const content = (
            <>
              <span className={`status-pill ${STATUS_CLASS[observer.status]}`}>
                <span className="status-pill-dot" aria-hidden="true" />
                {translate(STATUS_LABEL[observer.status])}
              </span>
              <span className="radiator-observer-name" title={observer.name}>
                {observer.name}
              </span>
              {typeLabel && !compact ? <span className="radiator-observer-type">{typeLabel}</span> : null}
              {observer.muted ? <span className="radiator-muted-chip">{translate('Muted')}</span> : null}
              {failed ? <ChevronRight size={12} aria-hidden="true" className="radiator-observer-chevron" /> : null}
            </>
          );

          return (
            <div
              className={`radiator-observer-row${failed ? ' is-failed' : ''}`}
              key={observerId || `observer-${index}`}
            >
              {failed && observerId ? (
                <button type="button" className="radiator-observer-open" onClick={() => onOpenFailure(observerId)}>
                  {content}
                </button>
              ) : (
                <div className="radiator-observer-open">{content}</div>
              )}
              {observerId ? (
                <button
                  type="button"
                  className="radiator-icon-action"
                  aria-label={`${translate(observer.muted ? 'Unmute' : 'Mute')} ${observer.name}`}
                  aria-pressed={observer.muted}
                  aria-busy={pending}
                  disabled={pending}
                  title={translate(observer.muted ? 'Unmute' : 'Mute')}
                  onClick={() => onToggleMute(observerId, !observer.muted)}
                >
                  {observer.muted ? <Bell size={11} aria-hidden="true" /> : <BellOff size={11} aria-hidden="true" />}
                </button>
              ) : null}
              {!compact && !failed && safeExternalUrl(observer.state.link) ? (
                <button
                  type="button"
                  className="radiator-icon-action"
                  aria-label={`${translate('Open latest result')}: ${observer.name}`}
                  title={translate('Open latest result')}
                  onClick={() => void client.openExternal(observer.state.link).catch(() => undefined)}
                >
                  <ExternalLink size={11} aria-hidden="true" />
                </button>
              ) : null}
            </div>
          );
        })}
      </div>
      {muteFailure ? (
        <p className="radiator-mute-error" role="alert">
          {observerMuteFailureMessage(muteFailure, failedName)}
        </p>
      ) : null}
    </>
  );
};
