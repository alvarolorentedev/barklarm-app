import { State } from '../../../types/State';
import { Observer } from '../../../types/Observer';
import { Status } from '../../../types/Status';
import { GrafanaConfiguration } from '../type';
import { fetchWrapper } from '../../fetch-adapter';
const fetch = fetchWrapper;

export class Grafana extends Observer {
  private readonly url: string;
  private readonly site: string;
  private readonly authToken: string;

  constructor({ url, alias, authToken, issueEndpoint, muted }: GrafanaConfiguration) {
    super(alias || `Grafana: ${url}`, issueEndpoint, muted);
    this.url = `${url}/api/v1/provisioning/alert-rules`;
    this.site = `${url}/alerting`;
    this.authToken = authToken;
  }
  public async getState(): Promise<State> {
    try {
      const response = await fetch(this.url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${this.authToken}`,
        },
      });
      if (!response.ok) throw new Error('response is invalid');
      const alertRules = await response.json();
      if (!Array.isArray(alertRules)) throw new Error('response is invalid');
      const failing = this.failingRules(alertRules);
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
                // The failing rule set is the event, not the first rule in the
                // response. Sorting keeps the identity stable across polls.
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
    } catch (_) {
      return {
        name: this.alias,
        status: Status.NA,
        link: this.site,
        muted: this.muted,
        issueEndpoint: this.issueEndpoint,
      };
    }
  }

  private failingRules(alertRules: unknown[]): any[] {
    return alertRules
      .filter((rule) => !!rule && typeof rule === 'object' && (rule as any).execErrState === 'Error')
      .sort((left: any, right: any) => String(left.uid || '').localeCompare(String(right.uid || '')));
  }
}
