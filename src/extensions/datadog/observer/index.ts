import { State } from '../../../types/State';
import { Observer } from '../../../types/Observer';
import { DetadogMonitorConfiguration } from '../type';
import { Status } from '../../../types/Status';
import { fetchWrapper } from '../../fetch-adapter';
import { DiagnosticProvider } from '../../../types/Diagnostics';
import { DatadogDiagnosticProvider } from '../diagnostics/provider';
import { datadogFailureId, datadogMonitorLink, datadogSite, failingGroupKeys } from '../identity';

const OVERALL_STATE_MAP: Record<string, Status> = {
  OK: Status.SUCCESS,
  Alert: Status.FAILURE,
  Warn: Status.FAILURE,
  Ignored: Status.NA,
  'No Data': Status.NA,
  Skipped: Status.NA,
  Unknown: Status.NA,
};

export class DatadogMonitor extends Observer {
  private readonly site: string;
  private readonly monitorId: number;
  private readonly apiKey: string;
  private readonly appKey: string;
  private diagnosticProvider?: DiagnosticProvider;

  constructor({ alias, site, apiKey, appKey, monitorId, issueEndpoint, muted }: DetadogMonitorConfiguration) {
    super(alias || `Datadog: ${monitorId}`, issueEndpoint, muted);
    this.site = site;
    this.monitorId = monitorId;
    this.apiKey = apiKey;
    this.appKey = appKey;
  }

  public async getState(signal?: AbortSignal): Promise<State> {
    const config = datadogSite(this.site);
    const link = datadogMonitorLink(this.site, this.monitorId) || '';
    if (!config) {
      return {
        name: this.alias,
        status: Status.NA,
        link,
        muted: this.muted,
        issueEndpoint: this.issueEndpoint,
      };
    }
    try {
      const data = await this.monitorData(config.apiHost, 'alert,warn', signal);
      const state = String(data.overall_state);
      const status = OVERALL_STATE_MAP[state] ?? OVERALL_STATE_MAP[state.toUpperCase()] ?? Status.NA;
      return {
        name: this.alias,
        status,
        link,
        muted: this.muted,
        issueEndpoint: this.issueEndpoint,
        error:
          status === Status.FAILURE
            ? {
                id: datadogFailureId(this.monitorId, failingGroupKeys(data).keys),
                description: String(data.message ?? ''),
              }
            : undefined,
      };
    } catch (error) {
      console.error(error);
      return {
        name: this.alias,
        status: Status.NA,
        link,
        muted: this.muted,
        issueEndpoint: this.issueEndpoint,
      };
    }
  }

  private async monitorData(apiHost: string, groupStates: string, signal?: AbortSignal): Promise<Record<string, any>> {
    const response = await fetchWrapper(
      `https://${apiHost}/api/v1/monitor/${this.monitorId}?group_states=${groupStates}`,
      {
        method: 'GET',
        headers: {
          'DD-API-KEY': this.apiKey,
          'DD-APPLICATION-KEY': this.appKey,
        },
        ...(signal ? { signal } : {}),
      }
    );
    if (!response.ok) {
      const status = Number(response.status);
      if (status === 400 && groupStates !== 'all') return this.monitorData(apiHost, 'all', signal);
      throw new Error('response is invalid');
    }
    const data = await response.json();
    if (!data || typeof data !== 'object' || String(data.id) !== String(this.monitorId)) {
      throw new Error('response is invalid');
    }
    return data;
  }

  getDiagnosticProvider(): DiagnosticProvider {
    if (!this.diagnosticProvider) {
      this.diagnosticProvider = new DatadogDiagnosticProvider({
        site: this.site,
        apiKey: this.apiKey,
        appKey: this.appKey,
        monitorId: this.monitorId,
      });
    }
    return this.diagnosticProvider;
  }

  getDiagnosticScope(): string {
    return `datadog:${this.site}:${this.monitorId}`;
  }
}
