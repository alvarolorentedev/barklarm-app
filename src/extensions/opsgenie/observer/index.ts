import { Observer } from '../../../types/Observer';
import { State } from '../../../types/State';
import { Status } from '../../../types/Status';
import { OpsgenieConfiguration } from '../type';
import { fetchWrapper } from '../../fetch-adapter';
import { DiagnosticProvider } from '../../../types/Diagnostics';
import { OpsgenieDiagnosticProvider } from '../diagnostics/provider';

export class Opsgenie extends Observer {
  private host: string;
  private identifier: string;
  private apiKey: string;
  private diagnosticProvider?: DiagnosticProvider;

  constructor({ apiKey, host, identifier, alias, issueEndpoint, muted }: OpsgenieConfiguration) {
    super(alias || `Opsgenie: ${host}/${identifier}`, issueEndpoint, muted);
    this.host = host;
    this.identifier = identifier;
    this.apiKey = apiKey;
  }

  public async getState(signal?: AbortSignal): Promise<State> {
    const link = `https://app.${this.host}/alert/detail/${this.identifier}/details`;
    try {
      const response = await fetchWrapper(
        `https://api.${this.host}/v2/alerts/${encodeURIComponent(this.identifier)}?identifierType=id`,
        {
          method: 'GET',
          headers: {
            Authorization: `GenieKey ${this.apiKey}`,
          },
          ...(signal ? { signal } : {}),
        }
      );
      if (!response.ok) throw new Error('response is invalid');
      const body = await response.json();
      const alert = body.data;
      if (!alert || String(alert.id) !== String(this.identifier)) throw new Error('response is invalid');
      const status = this.statusFor(alert.status);
      return {
        name: this.alias,
        status,
        link,
        muted: this.muted,
        issueEndpoint: this.issueEndpoint,
        error:
          status === Status.FAILURE
            ? {
                id: alert.id,
                description: alert.message,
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

  private statusFor(status: unknown): Status {
    // The public Alert API documents `open` and `closed` examples. Do not infer
    // an undocumented third status; unknown values remain unverified.
    if (status === 'open') return Status.FAILURE;
    if (status === 'closed') return Status.SUCCESS;
    return Status.NA;
  }

  getDiagnosticProvider(): DiagnosticProvider {
    if (!this.diagnosticProvider) {
      this.diagnosticProvider = new OpsgenieDiagnosticProvider({
        host: this.host,
        apiKey: this.apiKey,
        identifier: this.identifier,
      });
    }
    return this.diagnosticProvider;
  }

  getDiagnosticScope(): string {
    return `opsgenie:${this.host}:${this.identifier}`;
  }
}
