import { describe, expect, it, vi } from 'vitest';
import { DIAGNOSTIC_LIMITS } from '../../../core/diagnostics/limits';
import { normalizeEvidence } from '../../../core/diagnostics/normalize';
import { assessEvidence } from '../../../core/intelligence/evidence-policy';
import { buildAgentHandoff } from '../../../core/handoff';
import { Status } from '../../../types/Status';
import { Grafana } from '../observer';

const fetchMock = vi.fn();
vi.mock('../../fetch-adapter', () => ({
  fetchWrapper: (...args: any[]) => fetchMock(...args),
}));

describe('Grafana observer-to-provider-to-handoff flow', () => {
  it('uses the same runtime health identity in the observer and provider', async () => {
    const body = {
      status: 'success',
      data: {
        groups: [
          {
            name: 'checkout',
            rules: [
              {
                uid: 'broken-rule',
                name: 'Broken rule',
                health: 'error',
                lastError: 'failed to query datasource: connection refused',
              },
            ],
          },
        ],
      },
    };
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => body,
      text: async () => JSON.stringify(body),
    });

    const observer = new Grafana({
      type: 'grafana',
      alias: 'Grafana alerts',
      url: 'https://grafana.example.test',
      authToken: 'token',
    });
    const state = await observer.getState();
    expect(state.error?.id).toBe('broken-rule');

    const draft = await observer
      .getDiagnosticProvider()
      .collectEvidence(
        { observerId: 'grafana-flow', sourceType: 'grafana', failureId: 'broken-rule', link: '' },
        { signal: new AbortController().signal, limits: DIAGNOSTIC_LIMITS }
      );
    const evidence = normalizeEvidence(draft, {
      observerId: 'grafana-flow',
      failureId: 'broken-rule',
      sourceType: 'grafana',
      now: () => new Date('2026-01-15T17:00:00Z'),
      limits: DIAGNOSTIC_LIMITS,
      knownSecrets: ['token'],
    });
    expect(assessEvidence(evidence).strength).not.toBe('none');
    const handoff = buildAgentHandoff({
      state: {
        id: 'grafana-flow',
        name: 'Grafana alerts',
        status: Status.FAILURE,
        link: 'https://grafana.example.test/alerting',
        error: { id: 'broken-rule', description: 'Broken rule' },
      },
      sourceLabel: 'Grafana',
      evidence: { status: 'available', evidence },
      analysis: { status: 'disabled' },
    });
    expect(handoff?.text).toContain('Grafana');
    expect(handoff?.text).toContain('connection refused');
  });
});
