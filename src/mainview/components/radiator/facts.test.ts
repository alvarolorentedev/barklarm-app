import { describe, expect, it } from 'vitest';
import { RadiatorFailure } from '../../../core/presentation/radiator';
import { DiagnosticEvidence } from '../../../types/Diagnostics';
import { Status } from '../../../types/Status';
import { failureFacts } from './facts';

const evidence: DiagnosticEvidence = {
  schemaVersion: 2,
  observerId: 'observer-1',
  failureId: 'event-1',
  sourceType: 'sentry',
  collectedAt: '2026-01-15T12:00:00.000Z',
  completeness: 'complete',
  summary: 'Application exception.',
  items: [
    {
      id: 'exception:1',
      category: 'exception',
      title: 'TypeError: missing id',
      content: 'TypeError: missing id',
    },
    {
      id: 'resource:1',
      category: 'resource',
      title: 'Affected service: checkout-api',
      content: 'Service: checkout-api',
    },
    { id: 'event:1', category: 'event', title: 'Occurrence', content: 'Event 1', timestamp: '2026-01-15T11:58:00Z' },
  ],
  limitations: [],
};

function failure(withEvidence = true): RadiatorFailure {
  return {
    observerId: 'observer-1',
    failureId: 'event-1',
    failureKey: 'observer-1:event-1',
    name: 'API errors',
    link: 'https://sentry.example.test/events/1',
    muted: false,
    state: {
      id: 'observer-1',
      name: 'API errors',
      status: Status.FAILURE,
      link: 'https://sentry.example.test/events/1',
      error: { id: 'event-1', description: 'Application exception' },
    },
    evidenceStatus: 'available',
    validEvidence: withEvidence ? evidence : undefined,
    evidenceCollectedAt: evidence.collectedAt,
  };
}

describe('failure facts', () => {
  it('uses source-neutral facts for an application exception', () => {
    expect(failureFacts(failure())).toEqual([
      { label: 'Exception', value: 'TypeError: missing id' },
      { label: 'Affected resource', value: 'checkout-api' },
      { label: 'Observed', value: '2026-01-15T11:58:00Z' },
      { label: 'Evidence collected', value: evidence.collectedAt },
    ]);
  });

  it('returns no facts without current evidence', () => {
    expect(failureFacts(failure(false))).toEqual([]);
  });
});
