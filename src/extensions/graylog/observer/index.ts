import { State } from '../../../types/State';
import { Observer } from '../../../types/Observer';
import { Status } from '../../../types/Status';
import { GraylogConfiguration } from '../type';
import { fetchWrapper } from '../../fetch-adapter';
import { toBase64 } from '../../base64';
import { DiagnosticProvider } from '../../../types/Diagnostics';
import { GraylogDiagnosticProvider } from '../diagnostics/provider';
import { graylogBaseUrl, hasConfiguredGraylogStreamId, normalizeGraylogStreamId } from '../url';
const fetch = fetchWrapper;

export class Graylog extends Observer {
  private readonly url: string;
  private readonly site: string;
  private readonly username: string;
  private readonly password: string;
  private readonly baseUrl: string;
  private readonly streamId?: string;
  private readonly rawStreamId?: string;
  private readonly configError?: 'invalid_url' | 'insecure_transport' | 'invalid_stream_id';
  private diagnosticProvider?: DiagnosticProvider;

  constructor({ url, alias, username, password, streamId, issueEndpoint, muted }: GraylogConfiguration) {
    super(alias || `Graylog: ${url}`, issueEndpoint, muted);
    const resolved = graylogBaseUrl(url);
    const hasStream = hasConfiguredGraylogStreamId(streamId);
    const normalized = normalizeGraylogStreamId(streamId);
    this.baseUrl = resolved.baseUrl || '';
    this.streamId = normalized;
    this.rawStreamId = hasStream ? String(streamId) : undefined;
    this.configError = resolved.error || (hasStream && !normalized ? 'invalid_stream_id' : undefined);
    // Global legacy monitoring is a documented Graylog 4.3 route. A missing
    // stream id uses it; a malformed nonempty id never falls back to global.
    const monitoringPath = normalized
      ? `/api/streams/${encodeURIComponent(normalized)}/alerts/paginated`
      : '/api/streams/alerts/paginated';
    this.url =
      this.baseUrl && (!hasStream || normalized)
        ? `${this.baseUrl}${monitoringPath}?skip=0&limit=5&state=unresolved`
        : '';
    this.site = this.baseUrl
      ? `${this.baseUrl}/alerts${normalized ? `/${encodeURIComponent(normalized)}` : ''}`
      : String(url ?? '');
    this.username = username;
    this.password = password;
  }
  public async getState(signal?: AbortSignal): Promise<State> {
    if (this.configError || !this.url) {
      return {
        name: this.alias,
        status: Status.NA,
        link: this.site,
        muted: this.muted,
        issueEndpoint: this.issueEndpoint,
      };
    }
    try {
      const response = await fetch(this.url, {
        method: 'GET',
        headers: {
          Authorization: `Basic ${toBase64(this.username + ':' + this.password)}`,
        },
        redirect: 'manual',
        maxRedirections: 0,
        ...(signal ? { signal } : {}),
      });
      if (response.status >= 300 && response.status < 400) throw new Error('redirect rejected');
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
        ...(this.rawStreamId ? { streamId: this.rawStreamId } : {}),
      });
    }
    return this.diagnosticProvider;
  }

  getDiagnosticScope(): string {
    return `graylog:${this.baseUrl}${this.streamId ? `/${this.streamId}` : ''}`;
  }
}
