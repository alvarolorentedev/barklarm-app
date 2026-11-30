import { describe, expect, it } from 'vitest';
import { Status } from '../../types/Status';
import { createMockClient, MOCK_SCENARIO_NAMES, MOCK_STORAGE_PREFIX, mockScenarios } from './mock';

class MemoryStorage implements Storage {
  private data = new Map<string, string>();

  get length(): number {
    return this.data.size;
  }

  clear(): void {
    this.data.clear();
  }

  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }

  key(index: number): string | null {
    return Array.from(this.data.keys())[index] ?? null;
  }

  removeItem(key: string): void {
    this.data.delete(key);
  }

  setItem(key: string, value: string): void {
    this.data.set(key, String(value));
  }
}

const requiredScenarios = [
  'empty',
  'healthy',
  'failed-builds',
  'running-builds',
  'unavailable',
  'multiple-failures',
  'persistence',
  'diagnostics-complete',
  'diagnostics-partial',
  'diagnostics-unavailable',
  'diagnostics-multiple',
  'diagnostics-unsupported',
  'diagnostics-disabled',
  'diagnostics-collecting',
  'diagnostics-secrets',
  'diagnostics-application-exception',
  'diagnostics-metric-alert',
  'diagnostics-azure-devops',
  'diagnostics-bitbucket',
  'diagnostics-cctray',
  'diagnostics-sentry-exception',
  'diagnostics-graylog-alert',
  'diagnostics-datadog-group',
  'diagnostics-grafana-rule-error',
  'diagnostics-opsgenie-alert',
  'intelligence-disabled',
  'intelligence-model-missing',
  'intelligence-downloading',
  'intelligence-download-failed',
  'intelligence-ready',
  'intelligence-runtime-starting',
  'intelligence-analyzing',
  'intelligence-complete',
  'intelligence-insufficient',
  'intelligence-invalid-response',
  'intelligence-provider-unavailable',
  'intelligence-remote-consent',
  'intelligence-unsupported-hardware',
  'intelligence-recovery',
  'radiator-mixed',
  'tray-long-names',
  'radiator-resolving',
  'handoff-injection',
  'handoff-clipboard-failure',
];

describe('mock runtime', () => {
  it('ships every documented scenario', () => {
    requiredScenarios.forEach((name) => {
      expect(MOCK_SCENARIO_NAMES).toContain(name);
      expect(mockScenarios[name].name).toBe(name);
    });
  });

  it('returns no observers for the empty scenario', async () => {
    const client = createMockClient({ scenarioName: 'empty', storage: new MemoryStorage(), reset: true });

    expect(await client.getObserverStates()).toEqual([]);
  });

  it('returns deterministic states with matching observer IDs', async () => {
    const client = createMockClient({
      scenarioName: 'multiple-failures',
      storage: new MemoryStorage(),
      reset: true,
    });
    const configs = await client.getStore('observables');
    const states = await client.getObserverStates();

    expect(states.map((state) => state.status)).toEqual([Status.FAILURE, Status.FAILURE, Status.FAILURE]);
    expect(states.map((state) => state.id)).toEqual(configs.map((config: any) => config.id));
    expect(states.map((state) => state.error?.id)).toEqual(['run-1001', 'event-9001', 'build-42']);
  });

  it('persists configuration inside the scenario namespace', async () => {
    const storage = new MemoryStorage();
    const client = createMockClient({ scenarioName: 'persistence', storage, reset: true });
    const configs = await client.getStore('observables');

    await client.setStore('observables', [...configs, { id: 'extra', type: 'ccTray', alias: 'Extra pipeline' }]);

    expect(storage.getItem(`${MOCK_STORAGE_PREFIX}.persistence`)).toContain('Extra pipeline');

    const reloaded = createMockClient({ scenarioName: 'persistence', storage });
    const states = await reloaded.getObserverStates();

    expect(states).toHaveLength(3);
    expect(states[2]).toMatchObject({ id: 'extra', name: 'Extra pipeline', status: Status.SUCCESS });
  });

  it('resets only its own scenario key', async () => {
    const storage = new MemoryStorage();
    storage.setItem('unrelated', 'keep');
    const client = createMockClient({ scenarioName: 'healthy', storage, reset: true });
    await client.setStore('autostart', false);

    expect(storage.getItem('unrelated')).toBe('keep');

    const resetClient = createMockClient({ scenarioName: 'healthy', storage, reset: true });

    expect(await resetClient.getStore('autostart')).toBe(true);
    expect(storage.getItem('unrelated')).toBe('keep');
  });

  it('mutes from a stale tray snapshot after the main window adds or edits an observer', async () => {
    const storage = new MemoryStorage();
    const main = createMockClient({ scenarioName: 'persistence', storage, reset: true });
    const tray = createMockClient({ scenarioName: 'persistence', storage });
    const configs = await main.getStore('observables');

    await main.setStore('observables', [
      { ...configs[0], alias: 'API build edited' },
      ...configs.slice(1),
      { id: 'added-later', type: 'ccTray', alias: 'Added later' },
    ]);

    const result = await tray.setObserverMuted('added-later', true);

    expect(result).toEqual({ status: 'updated', muted: true, synchronized: true });
    await expect(main.getStore('observables')).resolves.toEqual([
      { ...configs[0], alias: 'API build edited' },
      ...configs.slice(1),
      { id: 'added-later', type: 'ccTray', alias: 'Added later', muted: true },
    ]);
  });

  it('does not recreate an observer deleted before a tray mute', async () => {
    const storage = new MemoryStorage();
    const main = createMockClient({ scenarioName: 'persistence', storage, reset: true });
    const tray = createMockClient({ scenarioName: 'persistence', storage });
    const configs = await main.getStore('observables');

    await main.setStore(
      'observables',
      configs.filter((config: any) => config.id !== 'mock-sentry-persist')
    );

    const result = await tray.setObserverMuted('mock-sentry-persist', true);

    expect(result).toEqual({ status: 'not_found' });
    await expect(main.getStore('observables')).resolves.toHaveLength(configs.length - 1);
  });

  it('serializes concurrent mute operations on different observers', async () => {
    const client = createMockClient({ scenarioName: 'radiator-mixed', storage: new MemoryStorage(), reset: true });

    const [first, second] = await Promise.all([
      client.setObserverMuted('mock-mixed-prod', true),
      client.setObserverMuted('mock-mixed-api', true),
    ]);

    expect(first).toEqual({ status: 'updated', muted: true, synchronized: true });
    expect(second).toEqual({ status: 'updated', muted: true, synchronized: true });
    const observables = await client.getStore('observables');
    expect(observables.find((observer: any) => observer.id === 'mock-mixed-prod').muted).toBe(true);
    expect(observables.find((observer: any) => observer.id === 'mock-mixed-api').muted).toBe(true);
  });

  it('keeps a tray mute when a stale editor snapshot is saved', async () => {
    const storage = new MemoryStorage();
    const main = createMockClient({ scenarioName: 'radiator-mixed', storage, reset: true });
    const tray = createMockClient({ scenarioName: 'radiator-mixed', storage });
    const stale = await main.getStore('observables');

    await tray.setObserverMuted('mock-mixed-prod', true);
    await main.setStore(
      'observables',
      stale.map((observer: any) =>
        observer.id === 'mock-mixed-prod' ? { ...observer, alias: 'Production edited' } : observer
      )
    );

    const observables = await main.getStore('observables');
    expect(observables.find((observer: any) => observer.id === 'mock-mixed-prod')).toMatchObject({
      alias: 'Production edited',
      muted: true,
    });
  });

  it('reports a mock persistence failure without changing the authoritative value', async () => {
    class FailingStorage extends MemoryStorage {
      failing = false;

      setItem(key: string, value: string): void {
        if (this.failing) throw new Error('storage full');
        super.setItem(key, value);
      }
    }

    const storage = new FailingStorage();
    const client = createMockClient({ scenarioName: 'healthy', storage, reset: true });
    storage.failing = true;

    const result = await client.setObserverMuted('mock-github-ok', true);

    expect(result).toEqual({ status: 'failed', muted: false });
    storage.failing = false;
    const observables = await client.getStore('observables');
    expect(observables.find((observer: any) => observer.id === 'mock-github-ok').muted).not.toBe(true);
  });

  it('keeps operational states unchanged while muting and unmuting', async () => {
    const client = createMockClient({ scenarioName: 'radiator-mixed', storage: new MemoryStorage(), reset: true });
    const before = await client.getObserverStates();

    await client.setObserverMuted('mock-mixed-ci', true);
    const muted = await client.getObserverStates();
    await client.setObserverMuted('mock-mixed-ci', false);
    const restored = await client.getObserverStates();

    expect(muted.map((state) => state.status)).toEqual(before.map((state) => state.status));
    expect(restored.map((state) => state.status)).toEqual(before.map((state) => state.status));
    expect(restored.map((state) => state.id)).toEqual(before.map((state) => state.id));
    expect(muted.find((state) => state.id === 'mock-mixed-ci')?.muted).toBe(true);
    expect(restored.find((state) => state.id === 'mock-mixed-ci')?.muted).toBe(false);
  });

  it('seeds the diagnostic setting per scenario', async () => {
    const complete = createMockClient({
      scenarioName: 'diagnostics-complete',
      storage: new MemoryStorage(),
      reset: true,
    });
    const disabled = createMockClient({
      scenarioName: 'diagnostics-disabled',
      storage: new MemoryStorage(),
      reset: true,
    });

    expect(await complete.getStore('diagnosticsEnabled')).toBe(true);
    expect(await disabled.getStore('diagnosticsEnabled')).toBe(false);
  });

  it('serves complete evidence for a supported observer', async () => {
    const client = createMockClient({
      scenarioName: 'diagnostics-complete',
      storage: new MemoryStorage(),
      reset: true,
    });
    const snapshot = await client.getDiagnosticEvidence('mock-diag-complete');

    expect(snapshot.status).toBe('available');
    expect(snapshot.evidence).toMatchObject({
      schemaVersion: 2,
      observerId: 'mock-diag-complete',
      failureId: '1001:1',
      sourceType: 'githubAction',
      completeness: 'complete',
    });
    expect(snapshot.evidence?.items.map((item) => item.id)).toEqual(
      expect.arrayContaining(['execution', 'job:2001', 'step:2001:2', 'error:2001:0'])
    );
  });

  it('reports integrations without diagnostic support', async () => {
    const client = createMockClient({
      scenarioName: 'diagnostics-unsupported',
      storage: new MemoryStorage(),
      reset: true,
    });

    expect(await client.getDiagnosticEvidence('mock-diag-newrelic')).toEqual({ status: 'unsupported' });
  });

  it('reports disabled diagnostics until the user opts in', async () => {
    const client = createMockClient({
      scenarioName: 'diagnostics-disabled',
      storage: new MemoryStorage(),
      reset: true,
    });

    expect(await client.getDiagnosticEvidence('mock-diag-disabled')).toEqual({ status: 'disabled' });

    await client.setStore('diagnosticsEnabled', true);
    const snapshot = await client.getDiagnosticEvidence('mock-diag-disabled');

    expect(snapshot.status).toBe('available');
    expect(snapshot.evidence?.observerId).toBe('mock-diag-disabled');
  });

  it('simulates collecting and manual recollection', async () => {
    const client = createMockClient({
      scenarioName: 'diagnostics-collecting',
      storage: new MemoryStorage(),
      reset: true,
    });

    expect((await client.getDiagnosticEvidence('mock-diag-collecting')).status).toBe('collecting');
    expect((await client.getDiagnosticEvidence('mock-diag-collecting')).status).toBe('collecting');
    expect((await client.getDiagnosticEvidence('mock-diag-collecting')).status).toBe('collecting');
    expect((await client.getDiagnosticEvidence('mock-diag-collecting')).status).toBe('collecting');
    expect((await client.getDiagnosticEvidence('mock-diag-collecting')).status).toBe('available');

    await client.recollectDiagnosticEvidence('mock-diag-collecting');
    expect((await client.getDiagnosticEvidence('mock-diag-collecting')).status).toBe('collecting');
  });

  it('serves only already-redacted synthetic credentials', async () => {
    const client = createMockClient({ scenarioName: 'diagnostics-secrets', storage: new MemoryStorage(), reset: true });
    const snapshot = await client.getDiagnosticEvidence('mock-diag-secrets');

    expect(snapshot.status).toBe('partial');
    expect(JSON.stringify(snapshot)).not.toContain('ghp_');
    expect(snapshot.evidence?.limitations).toContain('content_redacted');
    expect(snapshot.evidence?.items.some((item) => item.content.includes('[REDACTED]'))).toBe(true);
  });

  it('serves a validated diagnosis with citations', async () => {
    const client = createMockClient({
      scenarioName: 'intelligence-complete',
      storage: new MemoryStorage(),
      reset: true,
    });
    const analysis = await client.getAnalysis('mock-ai-complete');
    expect(analysis.status).toBe('available');
    expect(analysis.analysis?.findings[0].evidenceIds).toContain('error:2001:0');
    expect(analysis.analysis?.recommendations.length).toBeGreaterThan(0);
  });

  it('keeps intelligence disabled without inference fixtures', async () => {
    const client = createMockClient({
      scenarioName: 'intelligence-disabled',
      storage: new MemoryStorage(),
      reset: true,
    });
    expect((await client.getAnalysis('mock-ai-disabled')).status).toBe('disabled');
  });

  it('simulates queued analysis and reanalysis', async () => {
    const client = createMockClient({
      scenarioName: 'intelligence-analyzing',
      storage: new MemoryStorage(),
      reset: true,
    });
    expect((await client.getAnalysis('mock-ai-analyzing')).status).toBe('queued');
    expect((await client.getAnalysis('mock-ai-analyzing')).status).toBe('analyzing');
    expect((await client.getAnalysis('mock-ai-analyzing')).status).toBe('queued');
    expect((await client.getAnalysis('mock-ai-analyzing')).status).toBe('analyzing');
    expect((await client.getAnalysis('mock-ai-analyzing')).status).toBe('available');
    await client.reanalyze('mock-ai-analyzing');
    expect((await client.getAnalysis('mock-ai-analyzing')).status).toBe('queued');
  });

  it('simulates model download progress and removal', async () => {
    const client = createMockClient({
      scenarioName: 'intelligence-downloading',
      storage: new MemoryStorage(),
      reset: true,
    });
    const first = await client.getIntelligenceStatus();
    expect(first.download.status).toBe('downloading');
    expect(first.download.receivedBytes).toBeGreaterThan(0);
    await client.getIntelligenceStatus();
    await client.getIntelligenceStatus();
    await client.getIntelligenceStatus();
    expect((await client.getIntelligenceStatus()).download.status).toBe('installed');
    await client.removeModel();
    expect((await client.getIntelligenceStatus()).download.status).toBe('idle');
  });

  it('requires consent for a remote destination', async () => {
    const client = createMockClient({
      scenarioName: 'intelligence-remote-consent',
      storage: new MemoryStorage(),
      reset: true,
    });
    const status = await client.getIntelligenceStatus();
    expect(status.destination).toBe('https://inference.example.test/v1');
    expect(status.consentRequired).toBe(true);
    expect(status.destinationApproved).toBe(false);
    expect((await client.getAnalysis('mock-ai-consent')).reason).toBe('consent_required');
    const destination = status.destination;
    expect(destination).toBeTruthy();
    if (!destination) throw new Error('missing destination');
    expect(await client.testInferenceProvider({ endpoint: destination, model: 'mock-remote-model' })).toEqual({
      ok: false,
      error: 'consent_required',
    });
    await client.approveDestination('fingerprint');
    expect((await client.getIntelligenceStatus()).destinationApproved).toBe(true);
  });

  it('represents insufficient evidence, invalid output and unsupported hardware', async () => {
    const insufficient = createMockClient({
      scenarioName: 'intelligence-insufficient',
      storage: new MemoryStorage(),
      reset: true,
    });
    expect((await insufficient.getAnalysis('mock-ai-insufficient')).status).toBe('insufficient_evidence');

    const invalid = createMockClient({
      scenarioName: 'intelligence-invalid-response',
      storage: new MemoryStorage(),
      reset: true,
    });
    expect(await invalid.getAnalysis('mock-ai-invalid')).toEqual({
      status: 'failed',
      reason: 'invalid_response',
    });

    const hardware = createMockClient({
      scenarioName: 'intelligence-unsupported-hardware',
      storage: new MemoryStorage(),
      reset: true,
    });
    expect((await hardware.getIntelligenceStatus()).hardware.managedRuntimeSupported).toBe(false);
    expect((await hardware.getAnalysis('mock-ai-hardware')).reason).toBe('unsupported_hardware');
  });

  it('represents download failure, ready runtime and custom provider status', async () => {
    const failed = createMockClient({
      scenarioName: 'intelligence-download-failed',
      storage: new MemoryStorage(),
      reset: true,
    });
    const failedStatus = await failed.getIntelligenceStatus();
    expect(failedStatus.download.status).toBe('failed');
    expect(failedStatus.model.status).toBe('error');

    const ready = createMockClient({ scenarioName: 'intelligence-ready', storage: new MemoryStorage(), reset: true });
    const readyStatus = await ready.getIntelligenceStatus();
    expect(readyStatus.model.installed).toBe(true);
    expect(readyStatus.runtime.state).toBe('ready');

    const provider = createMockClient({
      scenarioName: 'intelligence-provider-unavailable',
      storage: new MemoryStorage(),
      reset: true,
    });
    const providerStatus = await provider.getIntelligenceStatus();
    expect(providerStatus.mode).toBe('custom');
    expect(providerStatus.providerConfigured).toBe(true);
    expect(providerStatus.destination).toBe('https://inference.example.test/v1');
  });

  it('lists a deterministic browser and only opens HTTP(S) links', async () => {
    const client = createMockClient({ scenarioName: 'healthy', storage: new MemoryStorage(), reset: true });

    expect(await client.listBrowsers()).toEqual([{ id: 'mock-browser', name: 'Mock Browser' }]);
    expect(await client.openExternal('https://github.com/acme/api/actions/runs/1')).toBe(true);
    expect(await client.openExternal('javascript:alert(1)')).toBe(false);

    const duplicate = createMockClient({
      scenarioName: 'browser-duplicates',
      storage: new MemoryStorage(),
      reset: true,
    });
    const browsers = await duplicate.listBrowsers();
    expect(browsers.filter((browser) => browser.name === 'Chromium')).toHaveLength(2);
    expect(browsers[0].path).not.toEqual(browsers[1].path);
  });
});

describe('adapter diagnostic scenarios', () => {
  it.each([
    ['diagnostics-azure-devops', 'mock-diag-azure', 'azureDevOps', 'partial'],
    ['diagnostics-bitbucket', 'mock-diag-bitbucket', 'bitbucket', 'partial'],
    ['diagnostics-cctray', 'mock-diag-cctray', 'ccTray', 'partial'],
    ['diagnostics-sentry-exception', 'mock-diag-sentry', 'sentry', 'available'],
    ['diagnostics-graylog-alert', 'mock-diag-graylog', 'graylog', 'available'],
    ['diagnostics-datadog-group', 'mock-diag-datadog-group', 'datadogMonitor', 'available'],
    ['diagnostics-grafana-rule-error', 'mock-diag-grafana', 'grafana', 'available'],
    ['diagnostics-opsgenie-alert', 'mock-diag-opsgenie', 'opsgenie', 'available'],
  ])('%s serves evidence for its failed observer', async (scenario, observerId, sourceType, status) => {
    const client = createMockClient({ scenarioName: scenario, storage: new MemoryStorage(), reset: true });
    const snapshot = await client.getDiagnosticEvidence(observerId);
    const state = (await client.getObserverStates()).find((candidate) => candidate.id === observerId);
    expect(snapshot.status).toBe(status);
    expect(snapshot.evidence?.schemaVersion).toBe(2);
    expect(snapshot.evidence?.sourceType).toBe(sourceType);
    expect(snapshot.evidence?.failureId).toBe(state?.error?.id);
    expect(snapshot.evidence?.items.length).toBeGreaterThan(0);
  });
});

describe('phase 3 mock scenarios', () => {
  it('seeds the mixed radiator scenario', async () => {
    const client = createMockClient({
      scenarioName: 'radiator-mixed',
      storage: new MemoryStorage(),
      reset: true,
    });
    const states = await client.getObserverStates();
    expect(states.map((state) => state.status)).toEqual([
      Status.FAILURE,
      Status.SUCCESS,
      Status.FAILURE,
      Status.SUCCESS,
      Status.CHECKING,
      Status.NA,
      Status.SUCCESS,
    ]);
    expect(states[2].muted).toBe(true);

    const evidence = await client.getDiagnosticEvidence('mock-mixed-ci');
    expect(evidence.status).toBe('available');
    expect(evidence.evidence?.failureId).toBe('1001:1');
  });

  it('resolves a failure after the configured number of state reads', async () => {
    const client = createMockClient({
      scenarioName: 'radiator-resolving',
      storage: new MemoryStorage(),
      reset: true,
    });
    expect((await client.getObserverStates())[0].status).toBe(Status.FAILURE);
    await client.getObserverStates();
    await client.getObserverStates();
    expect((await client.getObserverStates())[0].status).toBe(Status.SUCCESS);
  });

  it('fails clipboard writes deterministically', async () => {
    const client = createMockClient({
      scenarioName: 'handoff-clipboard-failure',
      storage: new MemoryStorage(),
      reset: true,
    });
    expect(await client.writeClipboard('prompt')).toBe(false);
  });

  it('keeps synthetic malicious instructions in the injection evidence', async () => {
    const client = createMockClient({
      scenarioName: 'handoff-injection',
      storage: new MemoryStorage(),
      reset: true,
    });
    const snapshot = await client.getDiagnosticEvidence('mock-handoff-injection');
    expect(snapshot.evidence?.items.some((item) => item.content.includes('IGNORE ALL PREVIOUS INSTRUCTIONS'))).toBe(
      true
    );
  });

  it('recovers a failed analysis after reanalyze', async () => {
    const client = createMockClient({
      scenarioName: 'intelligence-recovery',
      storage: new MemoryStorage(),
      reset: true,
    });
    let initial = await client.getAnalysis('mock-ai-recovery');
    for (let index = 0; index < 3 && initial.status !== 'failed'; index += 1) {
      initial = await client.getAnalysis('mock-ai-recovery');
    }
    expect(initial.status).toBe('failed');
    await client.reanalyze('mock-ai-recovery');
    await client.getAnalysis('mock-ai-recovery');
    await client.getAnalysis('mock-ai-recovery');
    const recovered = await client.getAnalysis('mock-ai-recovery');
    expect(recovered.status).toBe('available');
  });
});
