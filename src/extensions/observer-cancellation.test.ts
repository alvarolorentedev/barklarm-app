import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Status } from '../types/Status';
import type { Observer } from '../types/Observer';
import { AzureDevOps } from './azureDevOps/observer';
import { Bitbucket } from './bitbucket/observer';
import { CCTray } from './cctray/observer';
import { DatadogMonitor } from './datadog/observer';
import { GithubAction } from './github/observer';
import { Grafana } from './grafana/observer';
import { Graylog } from './graylog/observer';
import { NewRelic } from './newRelic/observer';
import { Opsgenie } from './opsgenie/observer';
import { Sentry } from './sentry/observer';

const fetchMock = vi.fn();

vi.mock('./fetch-adapter', () => ({
  fetchWrapper: (...args: any[]) => fetchMock(...args),
}));

const observers: Array<[string, () => Observer]> = [
  [
    'Azure DevOps',
    () =>
      new AzureDevOps({
        type: 'azureDevOps',
        authToken: 'token',
        orgUrl: 'https://dev.azure.com/example',
        project: 'project',
        pipelineId: 1,
      }),
  ],
  [
    'Bitbucket',
    () =>
      new Bitbucket({
        type: 'bitbucket',
        workspace: 'workspace',
        repo: 'repo',
        branch: 'main',
        authToken: 'token',
      }),
  ],
  ['CCTray', () => new CCTray({ type: 'ccTray', url: 'https://ci.example.test', name: 'project' })],
  [
    'Datadog',
    () =>
      new DatadogMonitor({
        type: 'datadogMonitor',
        site: 'datadoghq.com',
        apiKey: 'api-key',
        appKey: 'app-key',
        monitorId: 1,
      }),
  ],
  [
    'GitHub',
    () =>
      new GithubAction({
        type: 'githubAction',
        authToken: 'token',
        owner: 'owner',
        repo: 'repo',
        workflowId: 'workflow.yml',
      }),
  ],
  [
    'Grafana',
    () =>
      new Grafana({
        type: 'grafana',
        url: 'https://grafana.example.test',
        authToken: 'token',
      }),
  ],
  [
    'Graylog',
    () =>
      new Graylog({
        type: 'graylog',
        url: 'https://graylog.example.test',
        username: 'user',
        password: 'password',
        streamId: '5f0f0f0f0f0f0f0f0f0f0f0f',
      }),
  ],
  ['New Relic', () => new NewRelic({ type: 'newRelic', site: 'newrelic.com', apiKey: 'api-key' })],
  [
    'Opsgenie',
    () => new Opsgenie({ type: 'opsgenie', host: 'opsgenie.com', identifier: 'alert-id', apiKey: 'api-key' }),
  ],
  [
    'Sentry',
    () =>
      new Sentry({
        type: 'sentry',
        organization: 'organization',
        project: 'project',
        authToken: 'token',
      }),
  ],
];

describe('observer request cancellation', () => {
  beforeEach(() => {
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(observers)('%s forwards the abort signal and cancels its request', async (_name, create) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let aborted = false;
    fetchMock.mockImplementation((_url: string, options?: { signal?: AbortSignal }) => {
      const signal = options?.signal;
      if (!signal) return Promise.reject(new Error('missing abort signal'));
      return new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => {
          aborted = true;
          reject(new Error('aborted'));
        });
      });
    });
    const controller = new AbortController();
    const pending = create().getState(controller.signal);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ signal: controller.signal });

    controller.abort();
    await expect(pending).resolves.toMatchObject({ status: Status.NA });
    expect(aborted).toBe(true);
  });
});
