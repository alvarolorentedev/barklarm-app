import { State } from '../../../types/State';
import { Observer } from '../../../types/Observer';
import { Status } from '../../../types/Status';
import { GrafanaConfiguration } from '../type';
import { fetchWrapper } from '../../fetch-adapter';
import { DiagnosticProvider } from '../../../types/Diagnostics';
import { GrafanaDiagnosticProvider } from '../diagnostics/provider';
import { failingGrafanaRules, grafanaFailureId, grafanaRuleTitle, parseGrafanaRules, GrafanaRule } from '../rules';

const fetch = fetchWrapper;

export class Grafana extends Observer {
  private readonly url: string;
  private readonly site: string;
  private readonly authToken: string;
  private diagnosticProvider?: DiagnosticProvider;

  constructor({ url, alias, authToken, issueEndpoint, muted }: GrafanaConfiguration) {
    super(alias || `Grafana: ${url}`, issueEndpoint, muted);
    this.url = url.replace(/\/+$/, '');
    this.site = `${this.url}/alerting`;
    this.authToken = authToken;
  }

  public async getState(signal?: AbortSignal): Promise<State> {
    try {
      const runtime = await this.runtimeRules(signal);
      if (runtime) return this.runtimeState(runtime);
      return await this.legacyState(signal);
    } catch (_) {
      return this.na();
    }
  }

  /**
   * Runtime health is preferred. The provisioning endpoint is only a monitoring
   * fallback when the runtime route is absent; authentication failures and
   * malformed runtime responses fail closed instead of being reported as success.
   */
  private async runtimeRules(signal?: AbortSignal): Promise<GrafanaRule[] | undefined> {
    const response = await fetch(`${this.url}/api/prometheus/grafana/api/v1/rules`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${this.authToken}` },
      ...(signal ? { signal } : {}),
    });
    const status = Number(response.status);
    if (status === 404 || status === 405) return undefined;
    if (!response.ok) throw new Error('response is invalid');
    const parsed = parseGrafanaRules(await response.json());
    if (!parsed || parsed.truncated) throw new Error('response is invalid');
    return parsed.rules;
  }

  private runtimeState(rules: GrafanaRule[]): State {
    const failing = failingGrafanaRules(rules);
    const status = failing.length > 0 ? Status.FAILURE : Status.SUCCESS;
    return {
      name: this.alias,
      status,
      link: this.site,
      muted: this.muted,
      issueEndpoint: this.issueEndpoint,
      error:
        status === Status.FAILURE
          ? {
              id: grafanaFailureId(rules),
              description: [
                failing
                  .slice(0, 5)
                  .map((rule) => grafanaRuleTitle(rule))
                  .join(', '),
                failing.length > 5 ? `+${failing.length - 5} more` : '',
              ]
                .filter(Boolean)
                .join(', '),
            }
          : undefined,
    };
  }

  private async legacyState(signal?: AbortSignal): Promise<State> {
    const response = await fetch(`${this.url}/api/v1/provisioning/alert-rules`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${this.authToken}` },
      ...(signal ? { signal } : {}),
    });
    if (!response.ok) throw new Error('response is invalid');
    const alertRules = await response.json();
    if (!Array.isArray(alertRules)) throw new Error('response is invalid');
    const failing = alertRules
      .filter((rule) => !!rule && typeof rule === 'object' && (rule as any).execErrState === 'Error')
      .sort((left: any, right: any) => String(left.uid || '').localeCompare(String(right.uid || '')));
    if (failing.some((rule: any) => typeof rule.uid !== 'string' || !rule.uid)) {
      throw new Error('response is invalid');
    }
    const status = failing.length > 0 ? Status.FAILURE : Status.SUCCESS;
    return {
      name: this.alias,
      status,
      link: this.site,
      muted: this.muted,
      issueEndpoint: this.issueEndpoint,
      error:
        status === Status.FAILURE
          ? {
              id: failing.map((rule: any) => String(rule.uid)).join(','),
              description: [
                failing
                  .slice(0, 5)
                  .map((rule: any) => String(rule.title || rule.uid))
                  .join(', '),
                failing.length > 5 ? `+${failing.length - 5} more` : '',
              ]
                .filter(Boolean)
                .join(', '),
            }
          : undefined,
    };
  }

  private na(): State {
    return {
      name: this.alias,
      status: Status.NA,
      link: this.site,
      muted: this.muted,
      issueEndpoint: this.issueEndpoint,
    };
  }

  getDiagnosticProvider(): DiagnosticProvider {
    if (!this.diagnosticProvider) {
      this.diagnosticProvider = new GrafanaDiagnosticProvider({ url: this.url, authToken: this.authToken });
    }
    return this.diagnosticProvider;
  }

  getDiagnosticScope(): string {
    return `grafana:${this.url}`;
  }
}
