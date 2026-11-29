import { State } from '../../../types/State';
import { Observer } from '../../../types/Observer';
import { Status } from '../../../types/Status';
import { GraylogConfiguration } from '../type';
import { fetchWrapper } from '../../fetch-adapter';
import { toBase64 } from '../../base64';
import { DiagnosticProvider } from '../../../types/Diagnostics';
import { GraylogDiagnosticProvider } from '../diagnostics/provider';
const fetch = fetchWrapper;

export class Graylog extends Observer {
  private readonly url: string;
  private readonly site: string;
  private readonly username: string;
  private readonly password: string;
  private readonly baseUrl: string;
  private readonly streamId?: string;
  private diagnosticProvider?: DiagnosticProvider;

  constructor({ url, alias, username, password, streamId, issueEndpoint, muted }: GraylogConfiguration) {
    super(alias || `Graylog: ${url}`, issueEndpoint, muted);
    this.url = `${url}/api/streams${streamId ? `/${streamId}` : ''}/alerts/paginated?skip=0&limit=5&state=unresolved`;
    this.site = `${url}/alerts${streamId ? `/${streamId}` : ''}`;
    this.username = username;
    this.password = password;
    this.baseUrl = url.replace(/\/+$/, '');
    this.streamId = streamId;
  }
  public async getState(): Promise<State> {
    try {
      const response = await fetch(this.url, {
        method: 'GET',
        headers: {
          Authorization: `Basic ${toBase64(this.username + ':' + this.password)}`,
        },
      });
      if (!response.ok) throw new Error('response is invalid');
      const alertRules = await response.json();
      const status = alertRules.total > 0 ? Status.FAILURE : Status.SUCCESS;
      return {
        name: this.alias,
        status,
        link: this.site,
        muted: this.muted,
        issueEndpoint: this.issueEndpoint,
        error:
          status === Status.FAILURE
            ? {
                description: alertRules.alerts[0].description,
                id: alertRules.alerts[0].id,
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

  getDiagnosticProvider(): DiagnosticProvider {
    if (!this.diagnosticProvider) {
      this.diagnosticProvider = new GraylogDiagnosticProvider({
        url: this.baseUrl,
        username: this.username,
        password: this.password,
        ...(this.streamId ? { streamId: this.streamId } : {}),
      });
    }
    return this.diagnosticProvider;
  }

  getDiagnosticScope(): string {
    return `graylog:${this.baseUrl}${this.streamId ? `/${this.streamId}` : ''}`;
  }
}
