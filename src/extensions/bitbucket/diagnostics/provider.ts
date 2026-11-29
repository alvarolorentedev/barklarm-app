import { FetchLike, fetchWrapper } from '../../fetch-adapter';
import {
  DiagnosticProvider,
  EvidenceCollectionOptions,
  EvidenceDraft,
  EvidenceItem,
  FailureReference,
} from '../../../types/Diagnostics';
import {
  contentLine,
  contentLines,
  discardResponse,
  isOkResponse,
  readBoundedBody,
  requestWithDeadline,
  ResponseLike,
  safeRedirectUrl,
  statusOf,
} from '../../../core/diagnostics/collection';
import { extractLogExcerpts } from '../../../core/diagnostics/excerpt';

type Step = Record<string, unknown>;

const BITBUCKET_MAX_TOTAL_LOG_BYTES = 2_000_000;
const UUID = /^\{?[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\}?$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

function withoutBraces(value: string): string {
  return value.replace(/^\{|\}$/g, '');
}

function safeStepName(step: Step): string | undefined {
  const commands = Array.isArray(step.script_commands) ? step.script_commands : [];
  for (const command of commands) {
    if (!isRecord(command)) continue;
    const name = asString(command.name);
    if (name && name.length <= 80 && !/[\r\n]/.test(name)) return name;
  }
  return undefined;
}

function resultOf(step: Step): string | undefined {
  const state = isRecord(step.state) ? step.state : undefined;
  const result = state && isRecord(state.result) ? state.result : undefined;
  return result ? asString(result.name) : undefined;
}

export type BitbucketDiagnosticOptions = {
  workspace: string;
  repo: string;
  branch: string;
  authToken?: string;
  fetch?: FetchLike;
};

/**
 * Evidence for one exact Bitbucket pipeline UUID. Steps and logs are only read
 * after the pipeline response confirms the same UUID and a FAILED/ERROR result.
 */
export class BitbucketDiagnosticProvider implements DiagnosticProvider {
  readonly sourceType = 'bitbucket';
  readonly refreshPolicy = 'immutable' as const;
  private readonly fetchImpl: FetchLike;
  private readonly apiBase: string;

  constructor(private readonly options: BitbucketDiagnosticOptions) {
    this.fetchImpl = options.fetch ?? fetchWrapper;
    this.apiBase = `https://api.bitbucket.org/2.0/repositories/${encodeURIComponent(
      options.workspace
    )}/${encodeURIComponent(options.repo)}/pipelines`;
  }

  async collectEvidence(failure: FailureReference, options: EvidenceCollectionOptions): Promise<EvidenceDraft> {
    const requestedUuid = String(failure.failureId ?? '').trim();
    if (!UUID.test(requestedUuid)) return unavailable('invalid_failure_reference');

    const pipelineResult = await this.getJson(this.pipelineUrl(requestedUuid), options, 'pipeline');
    if (pipelineResult.kind === 'error') return unavailable(pipelineResult.limitation);
    const pipeline = pipelineResult.data;
    if (!isRecord(pipeline) || asString(pipeline.uuid) !== requestedUuid) {
      return unavailable('pipeline_mismatch');
    }
    const state = isRecord(pipeline.state) ? pipeline.state : undefined;
    const result = state && isRecord(state.result) ? state.result : undefined;
    if (!state || asString(state.name) !== 'COMPLETED') return unavailable('pipeline_incomplete');
    const resultName = result ? asString(result.name) : undefined;
    if (resultName !== 'FAILED' && resultName !== 'ERROR') return unavailable('non_failure_result');

    const limitations = new Set<string>();
    const sourceUrl = this.pipelineLink(asString(pipeline.build_number));
    const execution = this.executionItem(pipeline, requestedUuid, sourceUrl);
    const items: EvidenceItem[] = [execution];

    if (resultName === 'ERROR' && result && isRecord(result.error)) {
      const message = asString(result.error.message);
      if (message) {
        items.push({
          id: 'error:pipeline:0',
          category: 'error',
          title: 'Pipeline error',
          content: contentLines([contentLine('Key', asString(result.error.key)), contentLine('Message', message)]),
          source: { url: sourceUrl, label: 'Pipeline' },
          ...(asString(pipeline.completed_on) ? { timestamp: asString(pipeline.completed_on) } : {}),
          metadata: {
            provider: 'bitbucket',
            pipelineUuid: requestedUuid,
            ...(asString(result.error.key) ? { errorKey: asString(result.error.key) as string } : {}),
          },
        });
      }
    }

    const stepsResult = await this.collectSteps(requestedUuid, options, limitations);
    if (stepsResult.unavailable) {
      limitations.add('steps_unavailable');
      return partial(`Bitbucket pipeline ${requestedUuid} failed but its steps were unavailable.`, items, limitations);
    }
    if (stepsResult.truncated) limitations.add('steps_truncated');

    const failed = stepsResult.steps.filter((step) => ['FAILED', 'ERROR'].includes(resultOf(step) || ''));
    if (failed.length > options.limits.maxFailedJobs) limitations.add('failed_steps_truncated');
    const selected = failed.slice(0, options.limits.maxFailedJobs);
    if (selected.length === 0) {
      limitations.add('no_failed_steps');
      return partial(`Bitbucket pipeline ${requestedUuid} failed but no failed step was returned.`, items, limitations);
    }

    let logRequests = 0;
    let logBytes = 0;
    for (let index = 0; index < selected.length; index += 1) {
      const step = selected[index];
      const stepUuid = asString(step.uuid);
      if (!stepUuid) {
        limitations.add('invalid_response');
        continue;
      }
      const stepResult = resultOf(step) || 'FAILED';
      const stepName = safeStepName(step) || `Step ${index + 1}`;
      const stepStarted = asString(step.started_on);
      const stepSource = { url: sourceUrl, label: `Step ${index + 1}` };
      items.push({
        id: `step:${withoutBraces(stepUuid)}`,
        category: 'step',
        title: `Step ${index + 1}: ${stepResult}`,
        content: contentLines([
          contentLine('Step', index + 1),
          contentLine('Name', stepName),
          contentLine('Result', stepResult),
          contentLine('Started', stepStarted),
          contentLine('Completed', asString(step.completed_on)),
          contentLine('Image', isRecord(step.image) ? asString(step.image.name) : undefined),
        ]),
        source: stepSource,
        ...(stepStarted ? { timestamp: stepStarted } : {}),
        metadata: {
          provider: 'bitbucket',
          pipelineUuid: requestedUuid,
          stepUuid,
          stepIndex: index + 1,
          result: stepResult,
        },
      });

      const stepState = isRecord(step.state) ? step.state : undefined;
      const stepStateResult = stepState && isRecord(stepState.result) ? stepState.result : undefined;
      if (stepResult === 'ERROR' && stepStateResult && isRecord(stepStateResult.error)) {
        const message = asString(stepStateResult.error.message);
        if (message) {
          items.push({
            id: `error:${withoutBraces(stepUuid)}:state`,
            category: 'error',
            title: 'Step error',
            content: contentLines([
              contentLine('Key', asString(stepStateResult.error.key)),
              contentLine('Message', message),
            ]),
            source: stepSource,
            ...(stepStarted ? { timestamp: stepStarted } : {}),
            metadata: {
              provider: 'bitbucket',
              stepUuid,
              ...(asString(stepStateResult.error.key)
                ? { errorKey: asString(stepStateResult.error.key) as string }
                : {}),
            },
          });
        }
      }

      if (logRequests >= options.limits.maxLogRequests) {
        limitations.add('log_requests_truncated');
        continue;
      }
      if (logBytes >= BITBUCKET_MAX_TOTAL_LOG_BYTES) {
        limitations.add('log_budget_exhausted');
        continue;
      }
      logRequests += 1;
      const log = await this.getLog(
        requestedUuid,
        stepUuid,
        options,
        Math.min(options.limits.maxResponseBytes, BITBUCKET_MAX_TOTAL_LOG_BYTES - logBytes)
      );
      if (log.limitation) limitations.add(log.limitation);
      if (log.text === undefined) continue;
      logBytes += new TextEncoder().encode(log.text).byteLength;
      const extraction = extractLogExcerpts(log.text);
      extraction.limitations.forEach((limitation) => limitations.add(limitation));
      extraction.excerpts.forEach((excerpt, excerptIndex) => {
        items.push({
          id: `${excerpt.category === 'error' ? 'error' : 'log'}:${withoutBraces(stepUuid)}:log:${excerptIndex}`,
          category: excerpt.category,
          title: `${excerpt.category === 'error' ? 'Error excerpt' : 'Log excerpt'} from step ${index + 1}`,
          content: excerpt.lines.join('\n'),
          source: stepSource,
          ...(excerpt.timestamp || stepStarted ? { timestamp: excerpt.timestamp || stepStarted } : {}),
          metadata: {
            provider: 'bitbucket',
            stepUuid,
            signal: excerpt.signal,
            startLine: excerpt.startLine,
            endLine: excerpt.endLine,
          },
          ...(excerpt.truncated
            ? {
                truncation: {
                  truncated: true as const,
                  originalLength: excerpt.originalLength,
                  returnedLength: excerpt.returnedLength,
                  reason: 'log_excerpt_limit',
                },
              }
            : {}),
        });
      });
    }

    const hasError = items.some((item) => item.category === 'error');
    if (!hasError) limitations.add('no_error_signal');
    if (limitations.size > 0) {
      return partial(
        `Bitbucket pipeline ${requestedUuid} failed: ${selected.length} failed step(s).`,
        items,
        limitations
      );
    }
    return {
      completeness: 'complete',
      summary: `Bitbucket pipeline ${requestedUuid} failed: ${selected.length} failed step(s) with state errors or logs.`,
      items,
      limitations: [],
    };
  }

  private pipelineUrl(uuid: string): string {
    return `${this.apiBase}/${encodeURIComponent(uuid)}?fields=uuid,build_number,state,target.ref_name,target.commit.hash,created_on,completed_on`;
  }

  private stepsUrl(uuid: string): string {
    return `${this.apiBase}/${encodeURIComponent(
      uuid
    )}/steps?pagelen=100&fields=values.uuid,values.state,values.started_on,values.completed_on,values.image.name,values.script_commands.name`;
  }

  private logUrl(uuid: string, stepUuid: string): string {
    return `${this.apiBase}/${encodeURIComponent(uuid)}/steps/${encodeURIComponent(stepUuid)}/log`;
  }

  private pipelineLink(buildNumber: string | undefined): string {
    return `https://bitbucket.org/${this.options.workspace}/${this.options.repo}/pipelines/results/${
      buildNumber || ''
    }`;
  }

  private executionItem(pipeline: Record<string, unknown>, uuid: string, sourceUrl: string): EvidenceItem {
    const state = isRecord(pipeline.state) ? pipeline.state : {};
    const result = isRecord(state.result) ? state.result : {};
    const target = isRecord(pipeline.target) ? pipeline.target : {};
    const commit = isRecord(target.commit) ? target.commit : {};
    const buildNumber = asString(pipeline.build_number);
    return {
      id: 'execution',
      category: 'execution',
      title: `Bitbucket pipeline: ${buildNumber || uuid}`,
      content: contentLines([
        contentLine('Pipeline', uuid),
        contentLine('Build number', buildNumber),
        contentLine('State', asString(state.name)),
        contentLine('Result', asString(result.name)),
        contentLine('Ref', asString(target.ref_name)),
        contentLine('Commit', asString(commit.hash)),
        contentLine('Created', asString(pipeline.created_on)),
        contentLine('Completed', asString(pipeline.completed_on)),
      ]),
      source: { url: sourceUrl, label: buildNumber || uuid },
      ...(asString(pipeline.created_on) ? { timestamp: asString(pipeline.created_on) } : {}),
      metadata: {
        provider: 'bitbucket',
        pipelineUuid: uuid,
        ...(buildNumber ? { buildNumber } : {}),
        result: asString(result.name) || 'FAILED',
        ...(asString(target.ref_name) ? { refName: asString(target.ref_name) as string } : {}),
        ...(asString(commit.hash) ? { commit: asString(commit.hash) as string } : {}),
      },
    };
  }

  private async collectSteps(
    uuid: string,
    options: EvidenceCollectionOptions,
    limitations: Set<string>
  ): Promise<{ steps: Step[]; truncated: boolean; unavailable: boolean }> {
    const steps: Step[] = [];
    let next: string | undefined = this.stepsUrl(uuid);
    let page = 0;
    while (next && page < options.limits.maxJobPages) {
      const result = await this.getJson(next, options, 'steps');
      if (result.kind === 'error') {
        limitations.add(result.limitation);
        return { steps, truncated: false, unavailable: true };
      }
      if (!isRecord(result.data) || !Array.isArray(result.data.values)) {
        limitations.add('invalid_response');
        return { steps, truncated: false, unavailable: true };
      }
      result.data.values.forEach((step) => {
        if (isRecord(step)) steps.push(step);
        else limitations.add('invalid_response');
      });
      page += 1;
      const candidate = asString(result.data.next);
      if (!candidate) break;
      if (!this.safeNext(candidate, uuid)) {
        limitations.add('pagination_rejected');
        return { steps, truncated: true, unavailable: false };
      }
      next = candidate;
      if (page >= options.limits.maxJobPages) limitations.add('steps_truncated');
    }
    if (next && page >= options.limits.maxJobPages) {
      limitations.add('steps_truncated');
      return { steps, truncated: true, unavailable: false };
    }
    return { steps, truncated: false, unavailable: false };
  }

  private safeNext(value: string, uuid: string): boolean {
    try {
      const url = new URL(value);
      const expectedPrefix = `/2.0/repositories/${this.options.workspace}/${this.options.repo}/pipelines/${uuid}/steps`;
      const pathname = decodeURIComponent(url.pathname);
      return (
        url.protocol === 'https:' &&
        url.hostname === 'api.bitbucket.org' &&
        pathname.startsWith(expectedPrefix) &&
        !url.username &&
        !url.password
      );
    } catch {
      return false;
    }
  }

  private async getLog(
    uuid: string,
    stepUuid: string,
    options: EvidenceCollectionOptions,
    maxBytes: number
  ): Promise<{ text?: string; limitation?: string }> {
    const request = (url: string, headers: Record<string, string>) =>
      requestWithDeadline(
        this.fetchImpl,
        url,
        { method: 'GET', headers, redirect: 'manual', maxRedirections: 0 },
        options.signal,
        options.limits.requestTimeoutMs
      );
    let response: ResponseLike;
    try {
      response = await request(this.logUrl(uuid, stepUuid), {
        ...this.headers(),
        Accept: 'text/plain',
        Range: 'bytes=0-1999999',
      });
    } catch {
      return { limitation: 'logs_unavailable' };
    }
    let status = statusOf(response);
    if (status >= 300 && status < 400 && status !== 304) {
      const location = response.headers?.get('location');
      discardResponse(response);
      const target = safeRedirectUrl(location, (host) => host === 'api.bitbucket.org');
      if (!target) return { limitation: 'redirect_rejected' };
      try {
        response = await request(target.href, { Accept: 'text/plain', Range: 'bytes=0-1999999' });
      } catch {
        return { limitation: 'logs_unavailable' };
      }
      status = statusOf(response);
      if (status >= 300 && status < 400) {
        discardResponse(response);
        return { limitation: 'redirect_rejected' };
      }
    }
    if (status === 401) {
      discardResponse(response);
      return { limitation: 'auth_failed' };
    }
    if (status === 403) {
      discardResponse(response);
      return { limitation: 'logs_unavailable' };
    }
    if (status === 429) {
      discardResponse(response);
      return { limitation: 'rate_limited' };
    }
    if (status === 204 || status === 416) {
      discardResponse(response);
      return { limitation: 'log_empty' };
    }
    if (status >= 400) {
      discardResponse(response);
      return { limitation: 'logs_unavailable' };
    }
    if (!isOkResponse(response, status) || status < 200 || status >= 300) {
      discardResponse(response);
      return { limitation: 'logs_unavailable' };
    }
    const body = await readBoundedBody(response, maxBytes);
    if (!body.text.trim()) return { limitation: 'log_empty' };
    if (body.tooLarge) return { limitation: 'log_too_large' };
    return { text: body.text, ...(body.truncated ? { limitation: 'log_truncated' } : {}) };
  }

  private async getJson(
    url: string,
    options: EvidenceCollectionOptions,
    scope: 'pipeline' | 'steps'
  ): Promise<{ kind: 'ok'; data: unknown } | { kind: 'error'; limitation: string }> {
    const response = await requestWithDeadline(
      this.fetchImpl,
      url,
      { method: 'GET', headers: this.headers(), redirect: 'manual', maxRedirections: 0 },
      options.signal,
      options.limits.requestTimeoutMs
    );
    const status = statusOf(response);
    if (status === 401) {
      discardResponse(response);
      return { kind: 'error', limitation: 'auth_failed' };
    }
    if (status === 403) {
      discardResponse(response);
      return { kind: 'error', limitation: 'forbidden' };
    }
    if (status === 404 || status === 410) {
      discardResponse(response);
      return { kind: 'error', limitation: scope === 'pipeline' ? 'not_found' : 'steps_unavailable' };
    }
    if (status === 429 || status >= 500) {
      discardResponse(response);
      if (scope === 'steps') return { kind: 'error', limitation: 'steps_unavailable' };
      throw new Error(`bitbucket ${status}`);
    }
    if (!isOkResponse(response, status) || status < 200 || status >= 300) {
      discardResponse(response);
      return { kind: 'error', limitation: 'request_failed' };
    }
    const body = await readBoundedBody(response, options.limits.maxResponseBytes);
    if (body.tooLarge || body.truncated) return { kind: 'error', limitation: 'response_too_large' };
    try {
      return { kind: 'ok', data: JSON.parse(body.text) };
    } catch {
      return { kind: 'error', limitation: 'invalid_response' };
    }
  }

  private headers(): Record<string, string> {
    return {
      Accept: 'application/json',
      ...(this.options.authToken ? { Authorization: `Bearer ${this.options.authToken}` } : {}),
    };
  }
}

function unavailable(limitation: string): EvidenceDraft {
  return {
    completeness: 'unavailable',
    summary: `Evidence unavailable: ${UNAVAILABLE_MESSAGES[limitation] || limitation}.`,
    items: [],
    limitations: [limitation],
  };
}

function partial(summary: string, items: EvidenceItem[], limitations: Set<string>): EvidenceDraft {
  return {
    completeness: 'partial',
    summary: `${summary} See limitations.`,
    items,
    limitations: Array.from(limitations),
  };
}

const UNAVAILABLE_MESSAGES: Record<string, string> = {
  invalid_failure_reference: 'the failure reference is not a Bitbucket pipeline UUID',
  auth_failed: 'Bitbucket rejected the configured credentials',
  forbidden: 'the configured credentials cannot read this pipeline',
  not_found: 'Bitbucket did not return the requested pipeline',
  pipeline_mismatch: 'Bitbucket returned a different pipeline',
  pipeline_incomplete: 'the pipeline has not completed',
  non_failure_result: 'the pipeline is not a diagnostic failure',
  response_too_large: 'the Bitbucket response exceeded the diagnostic limit',
  invalid_response: 'Bitbucket returned an unexpected response shape',
  request_failed: 'the Bitbucket request failed',
};
