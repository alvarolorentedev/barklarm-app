import { describe, expect, it, vi } from 'vitest';
import { DIAGNOSTIC_LIMITS } from '../../../core/diagnostics/limits';
import { normalizeEvidence } from '../../../core/diagnostics/normalize';
import { assessEvidence } from '../../../core/intelligence/evidence-policy';
import { buildAgentHandoff } from '../../../core/handoff';
import { Status } from '../../../types/Status';
import { Opsgenie } from '../observer';

const fetchMock = vi.fn();
vi.mock('../../fetch-adapter', () => ({
  fetchWrapper: (...args: any[]) => fetchMock(...args),
}));

const id = '70413a06-38d6-4c85-92b8-5ebc900d42e2';

describe('Opsgenie observer-to-provider-to-handoff flow', () => {
  it('keeps the alert id stable and hands off limited evidence', async () => {
    const body = {
      data: {
        id,
        message: 'Checkout latency is above threshold',
        status: 'open',
        acknowledged: true,
        priority: 'P2',
        entity: 'checkout-api',
        count: 5,
        createdAt: '2026-01-15T09:00:00Z',
        updatedAt: '2026-01-15T10:00:00Z',
        lastOccurredAt: '2026-01-15T10:00:00Z',
        tags: ['env:prod'],
        report: { ackTime: 120, closeTime: 0 },
      },
    };
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => body,
      text: async () => JSON.stringify(body),
    });

    const observer = new Opsgenie({
      type: 'opsgenie',
      alias: 'On-call alert',
      apiKey: 'key',
      host: 'opsgenie.com',
      identifier: id,
    });
    const state = await observer.getState();
    expect(state.status).toBe(Status.FAILURE);
    expect(state.error?.id).toBe(id);

    const draft = await observer
      .getDiagnosticProvider()
      .collectEvidence(
        { observerId: 'og-flow', sourceType: 'opsgenie', failureId: id, link: '' },
        { signal: new AbortController().signal, limits: DIAGNOSTIC_LIMITS }
      );
    const evidence = normalizeEvidence(draft, {
      observerId: 'og-flow',
      failureId: id,
      sourceType: 'opsgenie',
      now: () => new Date('2026-01-15T17:00:00Z'),
      limits: DIAGNOSTIC_LIMITS,
      knownSecrets: ['key'],
    });
    expect(assessEvidence(evidence).strength).toBe('limited');
    const handoff = buildAgentHandoff({
      state: {
        id: 'og-flow',
        name: 'On-call alert',
        status: Status.FAILURE,
        link: `https://app.opsgenie.com/alert/detail/${id}/details`,
        error: { id, description: 'Checkout latency is above threshold' },
      },
      sourceLabel: 'Opsgenie',
      evidence: { status: 'available', evidence },
      analysis: { status: 'disabled' },
    });
    expect(handoff?.text).toContain('Opsgenie');
    expect(handoff?.text).toContain('Checkout latency is above threshold');
  });
});
