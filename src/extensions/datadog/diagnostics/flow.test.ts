import { describe, expect, it, vi } from 'vitest';
import { DIAGNOSTIC_LIMITS } from '../../../core/diagnostics/limits';
import { normalizeEvidence } from '../../../core/diagnostics/normalize';
import { assessEvidence } from '../../../core/intelligence/evidence-policy';
import { buildAgentHandoff } from '../../../core/handoff';
import { Status } from '../../../types/Status';
import { DatadogMonitor } from '../observer';
import { datadogFailureId } from '../identity';

const fetchMock = vi.fn();
vi.mock('../../fetch-adapter', () => ({
  fetchWrapper: (...args: any[]) => fetchMock(...args),
}));

const monitorId = 1001;
const groups = [{ group: 'env:prod,service:checkout', status: 'Alert', last_triggered_ts: 1768471200 }];
const failureId = datadogFailureId(monitorId, ['env:prod,service:checkout']);

describe('Datadog observer-to-provider-to-handoff flow', () => {
  it('collects, assesses and hands off evidence while the live-validation marker is off', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes('/api/v1/monitor/')) {
        const body = {
          id: monitorId,
          name: 'Checkout latency',
          overall_state: 'Alert',
          type: 'metric alert',
          query: 'avg(last_5m):avg:http.request.duration{service:checkout} > 1000',
          state: { groups },
          tags: ['env:prod', 'service:checkout'],
        };
        return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) };
      }
      const body = {
        data: [
          {
            id: 'event-1',
            attributes: { monitor_id: monitorId, status: 'Alert', timestamp: '2026-01-15T10:00:00Z' },
          },
        ],
      };
      return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) };
    });

    const observer = new DatadogMonitor({
      type: 'datadogMonitor',
      alias: 'Checkout latency',
      site: 'datadoghq.com',
      apiKey: 'key',
      appKey: 'app',
      monitorId,
    });
    const state = await observer.getState();
    expect(state.error?.id).toBe(failureId);
    const provider = observer.getDiagnosticProvider();
    expect(provider.sourceType).toBe('datadogMonitor');

    const draft = await provider.collectEvidence(
      { observerId: 'dd-flow', sourceType: 'datadogMonitor', failureId, link: '' },
      { signal: new AbortController().signal, limits: DIAGNOSTIC_LIMITS }
    );
    const evidence = normalizeEvidence(draft, {
      observerId: 'dd-flow',
      failureId,
      sourceType: 'datadogMonitor',
      now: () => new Date('2026-01-15T17:00:00Z'),
      limits: DIAGNOSTIC_LIMITS,
      knownSecrets: ['key', 'app'],
    });

    expect(assessEvidence(evidence).strength).not.toBe('none');
    const handoff = buildAgentHandoff({
      state: {
        id: 'dd-flow',
        name: 'Checkout latency',
        status: Status.FAILURE,
        link: 'https://app.datadoghq.com/monitors/1001',
        error: { id: failureId, description: 'Checkout latency' },
      },
      sourceLabel: 'Datadog',
      evidence: { status: 'available', evidence },
      analysis: { status: 'disabled' },
    });
    expect(handoff?.text).toContain('Datadog');
    expect(handoff?.text).toContain('env:prod,service:checkout');
  });
});
