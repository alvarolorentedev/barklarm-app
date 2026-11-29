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
  safeHttpUrl,
  statusOf,
} from '../../../core/diagnostics/collection';
import { extractLogExcerpts } from '../../../core/diagnostics/excerpt';
import { toBase64 } from '../../base64';

type JsonResult = { kind: 'ok'; data: unknown } | { kind: 'error'; limitation: string };

type TimelineRecord = Record<string, unknown>;

const AZURE_MAX_TOTAL_LOG_BYTES = 2_000_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

function asNumber(value: unknown): number | undefined {
  const number = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  return Number.isFinite(number) ? number : undefined;
}

function parseBuildId(value: string): number | undefined {
  const match = /^(\d+)$/.exec(String(value ?? '').trim());
  if (!match) return undefined;
  const id = Number(match[1]);
  return Number.isSafeInteger(id) && id > 0 && id <= 2_147_483_647 ? id : undefined;
}

function iso(value: unknown): string | undefined {
  return asString(value);
}

export type AzureDevOpsDiagnosticOptions = {
  orgUrl: string;
  project: string;
  pipelineId: number;
  authToken?: string;
  fetch?: FetchLike;
};

/**
 * Evidence for one validated Azure DevOps build. The Pipelines run id is used as
 * the failure id; the Build response must confirm the same id before any
 * timeline or log request is made.
 */
export class AzureDevOpsDiagnosticProvider implements DiagnosticProvider {
  readonly sourceType = 'azureDevOps';
  readonly refreshPolicy = 'immutable' as const;
  private readonly fetchImpl: FetchLike;
  private readonly baseUrl: string;

  constructor(private readonly options: AzureDevOpsDiagnosticOptions) {
    this.fetchImpl = options.fetch ?? fetchWrapper;
    this.baseUrl = options.orgUrl.replace(/\/+$/, '');
  }

  async collectEvidence(failure: FailureReference, options: EvidenceCollectionOptions): Promise<EvidenceDraft> {
    const buildId = parseBuildId(failure.failureId);
    if (!buildId) return unavailable('invalid_failure_reference');

    const build = await this.getJson(this.buildUrl(buildId), options, 'build');
    if (build.kind === 'error') return unavailable(build.limitation);
    if (!isRecord(build.data) || asNumber(build.data.id) !== buildId) {
      return unavailable('build_mismatch');
    }
    const definition = isRecord(build.data.definition) ? build.data.definition : undefined;
    const definitionId = definition ? asNumber(definition.id) : undefined;
    if (definitionId !== undefined && definitionId !== this.options.pipelineId) {
      return unavailable('definition_mismatch');
    }
    const status = asString(build.data.status);
    if (status && status !== 'completed') return unavailable('build_incomplete');
    const result = asString(build.data.result);
    if (result !== 'failed') return unavailable('non_failure_result');

    const limitations = new Set<string>();
    const sourceUrl = this.buildLink(build.data, buildId);
    const execution = this.executionItem(build.data, buildId, sourceUrl);

    const timeline = await this.getJson(this.timelineUrl(buildId), options, 'timeline');
    if (timeline.kind === 'error' || !isRecord(timeline.data) || !Array.isArray(timeline.data.records)) {
      limitations.add('timeline_unavailable');
      return partial(
        `Azure DevOps build ${buildId} failed but its timeline was unavailable.`,
        [execution],
        limitations
      );
    }

    const failed = (timeline.data.records as TimelineRecord[])
      .filter((record) => isRecord(record) && asString(record.result) === 'failed')
      .slice(0, options.limits.maxFailedJobs);
    const allFailed = (timeline.data.records as TimelineRecord[]).filter(
      (record) => isRecord(record) && asString(record.result) === 'failed'
    );
    if (failed.length < allFailed.length) limitations.add('failed_records_truncated');
    if (failed.length === 0) {
      limitations.add('no_failed_records');
      return partial(
        `Azure DevOps build ${buildId} failed but no failed record was returned.`,
        [execution],
        limitations
      );
    }

    const records: EvidenceItem[] = [];
    const issues: EvidenceItem[] = [];
    const logExcerpts: EvidenceItem[] = [];
    let logRequests = 0;
    let logBytes = 0;
    let subtimeline = false;

    for (const record of failed) {
      const recordId = asString(record.id);
      if (!recordId) {
        limitations.add('record_mismatch');
        continue;
      }
      if (isRecord(record.details) && (record.details as Record<string, unknown>).id) subtimeline = true;
      const name = asString(record.name) || 'Unnamed record';
      const task = isRecord(record.task) ? record.task : undefined;
      const recordType = asString(record.type) || 'record';
      const recordResult = asString(record.result) || 'failed';
      const recordSource = { url: sourceUrl, label: name };
      const timestamp = iso(record.startTime) || iso(record.finishTime);
      const parentId = asString(record.parentId);

      records.push({
        id: task ? `step:${recordId}` : `job:${recordId}`,
        category: task ? 'step' : 'job',
        title: task ? `Task: ${name}` : `Job: ${name}`,
        content: contentLines([
          contentLine('Record', name),
          contentLine('Type', recordType),
          contentLine('State', asString(record.state)),
          contentLine('Result', recordResult),
          contentLine('Parent', parentId),
          contentLine('Errors', asNumber(record.errorCount)),
          contentLine('Warnings', asNumber(record.warningCount)),
          contentLine('Task', task ? asString(task.name) : undefined),
          contentLine('Task ID', task ? asString(task.id) : undefined),
        ]),
        source: recordSource,
        ...(timestamp ? { timestamp } : {}),
        metadata: {
          provider: 'azure-devops',
          buildId,
          recordId,
          recordType,
          result: recordResult,
          ...(parentId ? { parentId } : {}),
          ...(task && asString(task.name) ? { taskName: asString(task.name) as string } : {}),
          ...(task && asString(task.id) ? { taskId: asString(task.id) as string } : {}),
        },
      });

      const rawIssues = Array.isArray(record.issues) ? record.issues : [];
      rawIssues.forEach((issue, index) => {
        if (!isRecord(issue) || asString(issue.type) !== 'error') return;
        const message = asString(issue.message);
        if (!message) return;
        issues.push({
          id: `error:${recordId}:issue:${index}`,
          category: 'error',
          title: `Task error: ${name}`,
          content: message,
          source: recordSource,
          ...(iso(record.finishTime) ? { timestamp: iso(record.finishTime) } : {}),
          metadata: {
            provider: 'azure-devops',
            recordId,
            issueType: asString(issue.type) || 'error',
            ...(asString(issue.category) ? { issueCategory: asString(issue.category) as string } : {}),
          },
        });
      });

      const log = isRecord(record.log) ? asNumber(record.log.id) : asNumber(record.log);
      if (log === undefined) continue;
      if (logRequests >= options.limits.maxLogRequests) {
        limitations.add('log_requests_truncated');
        continue;
      }
      if (logBytes >= AZURE_MAX_TOTAL_LOG_BYTES) {
        limitations.add('log_budget_exhausted');
        continue;
      }
      logRequests += 1;
      const logResult = await this.getLog(
        buildId,
        log,
        options,
        Math.min(options.limits.maxResponseBytes, AZURE_MAX_TOTAL_LOG_BYTES - logBytes)
      );
      if (logResult.limitation) limitations.add(logResult.limitation);
      if (logResult.text === undefined) continue;
      logBytes += new TextEncoder().encode(logResult.text).byteLength;
      if (logBytes > AZURE_MAX_TOTAL_LOG_BYTES) {
        limitations.add('log_budget_exhausted');
        logBytes = AZURE_MAX_TOTAL_LOG_BYTES;
      }
      const extraction = extractLogExcerpts(logResult.text);
      extraction.limitations.forEach((limitation) => limitations.add(limitation));
      extraction.excerpts.forEach((excerpt, index) => {
        logExcerpts.push({
          id: `${excerpt.category === 'error' ? 'error' : 'log'}:${recordId}:log:${index}`,
          category: excerpt.category,
          title: `${excerpt.category === 'error' ? 'Error excerpt' : 'Log excerpt'} from ${name}`,
          content: excerpt.lines.join('\n'),
          source: recordSource,
          ...(excerpt.timestamp || timestamp ? { timestamp: excerpt.timestamp || timestamp } : {}),
          metadata: {
            provider: 'azure-devops',
            recordId,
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

    if (subtimeline) limitations.add('subtimeline_not_collected');
    const hasError = issues.length > 0 || logExcerpts.some((item) => item.category === 'error');
    if (!hasError) limitations.add('no_error_signal');
    if (limitations.size > 0) {
      return partial(
        `Azure DevOps build ${buildId} failed: ${failed.length} failed record(s); evidence is partial.`,
        [execution, ...records, ...issues, ...logExcerpts],
        limitations
      );
    }
    return {
      completeness: 'complete',
      summary: `Azure DevOps build ${buildId} failed: ${failed.length} failed record(s) with task errors or logs.`,
      items: [execution, ...records, ...issues, ...logExcerpts],
      limitations: [],
    };
  }

  private buildUrl(buildId: number): string {
    return `${this.baseUrl}/${encodeURIComponent(this.options.project)}/_apis/build/builds/${buildId}?api-version=7.1`;
  }

  private timelineUrl(buildId: number): string {
    return `${this.baseUrl}/${encodeURIComponent(this.options.project)}/_apis/build/builds/${buildId}/timeline?api-version=7.1`;
  }

  private logUrl(buildId: number, logId: number): string {
    return `${this.baseUrl}/${encodeURIComponent(this.options.project)}/_apis/build/builds/${buildId}/logs/${logId}?api-version=7.1`;
  }

  private buildLink(build: Record<string, unknown>, buildId: number): string {
    const links = isRecord(build._links) ? build._links : undefined;
    const web = links && isRecord(links.web) ? links.web : undefined;
    return (
      safeHttpUrl(web?.href) ||
      `${this.baseUrl}/${encodeURIComponent(this.options.project)}/_build/results?buildId=${buildId}`
    );
  }

  private executionItem(build: Record<string, unknown>, buildId: number, sourceUrl: string): EvidenceItem {
    const buildNumber = asString(build.buildNumber);
    const branch = asString(build.sourceBranch);
    const commit = asString(build.sourceVersion);
    const timestamp = iso(build.queueTime) || iso(build.startTime);
    return {
      id: 'execution',
      category: 'execution',
      title: `Azure DevOps build: ${buildNumber || buildId}`,
      content: contentLines([
        contentLine('Build', buildId),
        contentLine('Build number', buildNumber),
        contentLine('Result', asString(build.result)),
        contentLine('Status', asString(build.status)),
        contentLine('Pipeline', this.options.pipelineId),
        contentLine('Branch', branch),
        contentLine('Commit', commit),
        contentLine('Queued', iso(build.queueTime)),
        contentLine('Started', iso(build.startTime)),
        contentLine('Finished', iso(build.finishTime)),
      ]),
      source: { url: sourceUrl, label: buildNumber || String(buildId) },
      ...(timestamp ? { timestamp } : {}),
      metadata: {
        provider: 'azure-devops',
        buildId,
        pipelineId: this.options.pipelineId,
        ...(buildNumber ? { buildNumber } : {}),
        result: asString(build.result) || 'failed',
        ...(branch ? { branch } : {}),
        ...(commit ? { commit } : {}),
      },
    };
  }

  private async getLog(
    buildId: number,
    logId: number,
    options: EvidenceCollectionOptions,
    maxBytes: number
  ): Promise<{ text?: string; limitation?: string }> {
    const response = await requestWithDeadline(
      this.fetchImpl,
      this.logUrl(buildId, logId),
      { method: 'GET', headers: { ...this.headers(), Accept: 'text/plain' }, redirect: 'manual', maxRedirections: 0 },
      options.signal,
      options.limits.requestTimeoutMs
    ).catch(() => undefined);
    if (!response) return { limitation: 'logs_unavailable' };
    const status = statusOf(response);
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
    if (status >= 400) {
      discardResponse(response);
      return { limitation: 'logs_unavailable' };
    }
    if (!isOkResponse(response, status) || status < 200 || status >= 300) {
      discardResponse(response);
      return { limitation: 'logs_unavailable' };
    }
    const contentType = response.headers?.get('content-type') || '';
    if (contentType && !/^text\/plain|^application\/octet-stream/i.test(contentType)) {
      discardResponse(response);
      return { limitation: 'logs_unavailable' };
    }
    const body = await readBoundedBody(response, maxBytes);
    if (body.tooLarge) return { limitation: 'log_too_large' };
    return { text: body.text, ...(body.truncated ? { limitation: 'log_truncated' } : {}) };
  }

  private async getJson(
    url: string,
    options: EvidenceCollectionOptions,
    scope: 'build' | 'timeline'
  ): Promise<JsonResult> {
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
      return { kind: 'error', limitation: scope === 'build' ? 'build_not_found' : 'timeline_unavailable' };
    }
    if (status === 429 || status >= 500) {
      discardResponse(response);
      if (scope === 'timeline') return { kind: 'error', limitation: 'timeline_unavailable' };
      throw new Error(`azure devops ${status}`);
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
      Authorization: `Basic ${toBase64(`:${this.options.authToken || ''}`)}`,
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
  invalid_failure_reference: 'the failure reference is not an Azure DevOps build id',
  auth_failed: 'Azure DevOps rejected the configured credentials',
  forbidden: 'the configured credentials cannot read this build',
  build_not_found: 'Azure DevOps did not return the requested build',
  build_mismatch: 'Azure DevOps returned a different build',
  definition_mismatch: 'the build belongs to another pipeline definition',
  build_incomplete: 'the build has not completed',
  non_failure_result: 'the build is not a diagnostic failure',
  response_too_large: 'the Azure DevOps response exceeded the diagnostic limit',
  invalid_response: 'Azure DevOps returned an unexpected response shape',
  request_failed: 'the Azure DevOps request failed',
  timeline_unavailable: 'the build timeline could not be retrieved',
};
