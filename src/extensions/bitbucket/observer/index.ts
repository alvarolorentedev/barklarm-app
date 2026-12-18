import { State } from '../../../types/State';
import { Observer } from '../../../types/Observer';
import { Status } from '../../../types/Status';
import { fetchWrapper } from '../../fetch-adapter';
const fetch = fetchWrapper;
import { BitbucketConfiguration } from '../type';
import { DiagnosticProvider } from '../../../types/Diagnostics';
import { BitbucketDiagnosticProvider } from '../diagnostics/provider';

export class Bitbucket extends Observer {
  private readonly apiUrl: string;
  private readonly pipelinesUrl: string;
  private readonly branch: string;
  private readonly authToken: string;
  private readonly workspace: string;
  private readonly repo: string;
  private diagnosticProvider?: DiagnosticProvider;

  constructor({ workspace, repo, branch, authToken, alias, issueEndpoint, muted }: BitbucketConfiguration) {
    super(alias || `Bitbucket: ${repo}/${branch}`, issueEndpoint, muted);
    this.apiUrl = `https://api.bitbucket.org/2.0/repositories/${workspace}/${repo}/pipelines?target.ref_name=${branch}&sort=-created_on`;
    this.pipelinesUrl = `https://bitbucket.org/${workspace}/${repo}/pipelines/results`;
    this.authToken = authToken;
    this.branch = branch;
    this.workspace = workspace;
    this.repo = repo;
  }
  public async getState(signal?: AbortSignal): Promise<State> {
    try {
      const response = await fetch(this.apiUrl, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${this.authToken}`,
        },
        ...(signal ? { signal } : {}),
      });
      if (!response.ok) throw new Error('response is invalid');
      const pipelines = await response.json();
      const lastPipeline = pipelines.values[0];
      const status = this.getStatusFromPipelineResult(lastPipeline.state.name, lastPipeline.state.result?.name);
      return {
        name: this.alias,
        status,
        link: `${this.pipelinesUrl}/${lastPipeline.build_number}`,
        muted: this.muted,
        issueEndpoint: this.issueEndpoint,
        error:
          status === Status.FAILURE
            ? {
                id: lastPipeline.uuid,
                description: `Pipeline Failed`,
              }
            : undefined,
      };
    } catch (_) {
      return {
        name: this.alias,
        status: Status.NA,
        link: `${this.pipelinesUrl}/branch/${this.branch}/page/1`,
        muted: this.muted,
        issueEndpoint: this.issueEndpoint,
      };
    }
  }

  getDiagnosticProvider(): DiagnosticProvider {
    if (!this.diagnosticProvider) {
      this.diagnosticProvider = new BitbucketDiagnosticProvider({
        workspace: this.workspace,
        repo: this.repo,
        branch: this.branch,
        authToken: this.authToken,
      });
    }
    return this.diagnosticProvider;
  }

  getDiagnosticScope(): string {
    return `bitbucket:${this.workspace}/${this.repo}/${this.branch}`;
  }

  private getStatusFromPipelineResult(state: string, result?: string): Status {
    return state !== BitbucketState.COMPLETED
      ? Status.CHECKING
      : result === BitbucketResult.SUCCESSFUL
        ? Status.SUCCESS
        : result === BitbucketResult.FAILED || result === BitbucketResult.ERROR
          ? Status.FAILURE
          : Status.NA;
  }
}

enum BitbucketState {
  COMPLETED = 'COMPLETED',
  IN_PROGRESS = 'IN_PROGRESS',
}

enum BitbucketResult {
  FAILED = 'FAILED',
  SUCCESSFUL = 'SUCCESSFUL',
  RUNNING = 'RUNNING',
  ERROR = 'ERROR',
}
