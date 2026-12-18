import { Observer } from '../../../types/Observer';
import { State } from '../../../types/State';
import { Status } from '../../../types/Status';
import { AzureDevOpsConfiguration } from '../type';
import { fetchWrapper } from '../../fetch-adapter';
import { toBase64 } from '../../base64';
import { DiagnosticProvider } from '../../../types/Diagnostics';
import { AzureDevOpsDiagnosticProvider } from '../diagnostics/provider';

export class AzureDevOps extends Observer {
  private project: string;
  private pipelineId: number;
  private orgUrl: string;
  private authToken: string;
  private diagnosticProvider?: DiagnosticProvider;

  constructor({ authToken, orgUrl, project, pipelineId, alias, issueEndpoint, muted }: AzureDevOpsConfiguration) {
    super(alias || `Azure DevOps: ${orgUrl}/${project}`, issueEndpoint, muted);
    this.authToken = authToken;
    this.orgUrl = orgUrl;
    this.project = project;
    this.pipelineId = pipelineId;
  }

  public async getState(signal?: AbortSignal): Promise<State> {
    try {
      const baseUrl = this.orgUrl.replace(/\/+$/, '');
      const project = encodeURIComponent(this.project);
      const response = await fetchWrapper(
        `${baseUrl}/${project}/_apis/pipelines/${this.pipelineId}/runs?api-version=7.1`,
        {
          method: 'GET',
          headers: {
            Authorization: `Basic ${toBase64(`:${this.authToken}`)}`,
          },
          ...(signal ? { signal } : {}),
        }
      );
      if (!response.ok) throw new Error('response is invalid');
      const body = await response.json();
      const run = body.value?.[0];
      if (!run) throw new Error('response is invalid');

      const status = this.getStatus(run.state, run.result);
      return {
        name: this.alias,
        status,
        link: run._links.web.href,
        muted: this.muted,
        issueEndpoint: this.issueEndpoint,
        error:
          status === Status.FAILURE
            ? {
                id: run.id.toString(),
                description: `${run.name} Workflow Failed`,
              }
            : undefined,
      };
    } catch (error) {
      console.error(error);
      return {
        name: this.alias,
        status: Status.NA,
        link: this.orgUrl,
        muted: this.muted,
        issueEndpoint: this.issueEndpoint,
      };
    }
  }

  getDiagnosticProvider(): DiagnosticProvider {
    if (!this.diagnosticProvider) {
      this.diagnosticProvider = new AzureDevOpsDiagnosticProvider({
        orgUrl: this.orgUrl,
        project: this.project,
        pipelineId: this.pipelineId,
        authToken: this.authToken,
      });
    }
    return this.diagnosticProvider;
  }

  getDiagnosticScope(): string {
    let origin = this.orgUrl.replace(/\/+$/, '').toLowerCase();
    try {
      origin = new URL(this.orgUrl).origin.toLowerCase();
    } catch {
      // Keep the normalized configured value when the URL cannot be parsed.
    }
    return `azure-devops:${origin}/${this.project}/${this.pipelineId}`;
  }

  private getStatus(state: string, result?: string): Status {
    if (state !== 'completed') return Status.CHECKING;
    if (result === 'succeeded') return Status.SUCCESS;
    if (result === 'failed') return Status.FAILURE;
    return Status.NA;
  }
}
