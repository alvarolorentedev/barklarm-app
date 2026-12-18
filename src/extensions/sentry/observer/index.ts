import { State } from '../../../types/State';
import { Observer } from '../../../types/Observer';
import { SentryConfiguration } from '../type';
import { Status } from '../../../types/Status';
import { fetchWrapper } from '../../fetch-adapter';
const fetch = fetchWrapper;
import { DiagnosticProvider } from '../../../types/Diagnostics';
import { SentryDiagnosticProvider } from '../diagnostics/provider';

export class Sentry extends Observer {
  private readonly url: string;
  private readonly site: string;
  private readonly authToken: string;
  private readonly organization: string;
  private readonly project: string;
  private diagnosticProvider?: DiagnosticProvider;

  constructor({ organization, project, authToken, alias, issueEndpoint, muted }: SentryConfiguration) {
    super(alias || `Sentry: ${organization}/${project}`, issueEndpoint, muted);
    this.url = `https://sentry.io/api/0/projects/${organization}/${project}/issues/?limit=1`;
    this.site = `https://sentry.io/organizations/${organization}/projects/${project}`;
    this.authToken = authToken;
    this.organization = organization;
    this.project = project;
  }

  public async getState(signal?: AbortSignal): Promise<State> {
    try {
      const response = await fetch(this.url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${this.authToken}`,
        },
        ...(signal ? { signal } : {}),
      });
      if (!response.ok) throw new Error('response is invalid');
      const body = await response.json();
      const status = body.length === 0 ? Status.SUCCESS : Status.FAILURE;
      return {
        name: this.alias,
        status,
        link: this.site,
        muted: this.muted,
        issueEndpoint: this.issueEndpoint,
        error:
          status === Status.FAILURE
            ? {
                id: body[0].id,
                description: body[0].title,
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
      this.diagnosticProvider = new SentryDiagnosticProvider({
        organization: this.organization,
        project: this.project,
        authToken: this.authToken,
      });
    }
    return this.diagnosticProvider;
  }

  getDiagnosticScope(): string {
    return `sentry:${this.organization}/${this.project}`;
  }
}
