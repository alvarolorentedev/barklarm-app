import { FetchLike, fetchWrapper } from '../../fetch-adapter';
import {
  DiagnosticProvider,
  EvidenceCollectionOptions,
  EvidenceDraft,
  EvidenceItem,
  FailureReference,
} from '../../../types/Diagnostics';
import {
  collectBoundedPages,
  contentLine,
  contentLines,
  discardResponse,
  isOkResponse,
  readBoundedBody,
  requestWithDeadline,
  ResponseLike,
  safeHttpUrl,
  safeRedirectUrl,
  statusOf,
} from '../../../core/diagnostics/collection';
import { extractLogExcerpts } from '../../../core/diagnostics/excerpt';

type JsonResult = { kind: 'ok'; data: unknown } | { kind: 'error'; limitation: string };

type Job = Record<string, unknown>;

type LogResult = {
  text?: string;
  limitation?: string;
};

export type GithubDiagnosticOptions = {
  owner: string;
  repo: string;
  authToken?: string;
  fetch?: FetchLike;
};

const FAILURE_CONCLUSIONS = ['failure', 'timed_out', 'startup_failure'];
const FAILED_JOB_CONCLUSIONS = ['failure', 'timed_out'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function asNumber(value: unknown): number | undefined {
  const number = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  return Number.isFinite(number) ? number : undefined;
}

function rateLimited(response: ResponseLike | undefined): boolean {
  const remaining = response?.headers?.get('x-ratelimit-remaining');
  return remaining === '0' || !!response?.headers?.get('retry-after');
}

function parseFailureId(value: string): { runId: number; attempt?: number } | undefined {
  const match = /^(\d+)(?::(\d+))?$/.exec(String(value ?? '').trim());
  if (!match) return undefined;
  const runId = Number(match[1]);
  const attempt = match[2] ? Number(match[2]) : undefined;
  if (!Number.isSafeInteger(runId) || runId <= 0) return undefined;
  if (attempt !== undefined && (!Number.isSafeInteger(attempt) || attempt <= 0)) return undefined;
  return { runId, attempt };
}

function allowedLogHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === 'github.com' || host.endsWith('.githubusercontent.com') || host.endsWith('.blob.core.windows.net');
}

/**
 * GitHub Actions evidence for one exact run attempt. It never calls the
 * latest-run endpoint, never downloads the workflow archive, and never follows a
 * redirect with credentials.
 */
export class GithubDiagnosticProvider implements DiagnosticProvider {
  readonly sourceType = 'githubAction';
  private readonly fetchImpl: FetchLike;

  constructor(private readonly options: GithubDiagnosticOptions) {
    this.fetchImpl = options.fetch ?? fetchWrapper;
  }

  async collectEvidence(failure: FailureReference, options: EvidenceCollectionOptions): Promise<EvidenceDraft> {
    const parsed = parseFailureId(failure.failureId);
    if (!parsed) {
      return this.unavailable(
        'invalid_failure_reference',
        'The failure reference is not a GitHub Actions run and attempt.'
      );
    }

    let attempt = parsed.attempt;
    if (!attempt) {
      const latest = await this.getJson(
        `/repos/${this.options.owner}/${this.options.repo}/actions/runs/${parsed.runId}`,
        options,
        'run'
      );
      if (latest.kind === 'error') return this.unavailable(latest.limitation);
      if (!isRecord(latest.data) || asNumber(latest.data.id) !== parsed.runId) {
        return this.unavailable('run_mismatch', 'GitHub returned a different workflow run.');
      }
      attempt = asNumber(latest.data.run_attempt) || 1;
    }

    const result = await this.getJson(
      `/repos/${this.options.owner}/${this.options.repo}/actions/runs/${parsed.runId}/attempts/${attempt}`,
      options,
      'run'
    );
    if (result.kind === 'error') return this.unavailable(result.limitation);
    const run = result.data;
    if (!isRecord(run) || asNumber(run.id) !== parsed.runId) {
      return this.unavailable('run_mismatch', 'GitHub returned a different workflow run.');
    }
    const returnedAttempt = asNumber(run.run_attempt);
    if (returnedAttempt !== undefined && returnedAttempt !== attempt) {
      return this.unavailable('run_mismatch', 'GitHub returned a different workflow run attempt.');
    }

    const status = asString(run.status);
    if (status && status !== 'completed') {
      return this.unavailable('run_incomplete', 'The workflow attempt has not completed.');
    }
    const conclusion = asString(run.conclusion);
    if (!conclusion) return this.unavailable('invalid_response', 'GitHub did not return a run conclusion.');
    if (!FAILURE_CONCLUSIONS.includes(conclusion)) {
      return this.unavailable(
        'non_failure_conclusion',
        `The workflow attempt concluded as "${conclusion}", which is not a diagnostic failure.`
      );
    }

    const limitations = new Set<string>();
    const jobsResult = await this.collectJobs(parsed.runId, attempt, options, limitations);
    if (jobsResult.unavailable && jobsResult.jobs.length === 0) {
      const item = this.executionItem(
        run,
        parsed.runId,
        attempt,
        { total: 0, failed: 0, cancelled: 0, succeeded: 0 },
        jobsResult.total
      );
      return this.partial(
        `Workflow run ${parsed.runId} attempt ${attempt} could not be fully diagnosed.`,
        [item],
        limitations
      );
    }

    const counts = this.jobCounts(jobsResult.jobs);
    const failedJobs = jobsResult.jobs
      .filter((job) => FAILED_JOB_CONCLUSIONS.includes(asString(job.conclusion) || ''))
      .slice(0, options.limits.maxFailedJobs);
    if (failedJobs.length < counts.failed) {
      limitations.add('failed_jobs_truncated');
    }
    if (jobsResult.truncated) limitations.add('jobs_truncated');

    const execution = this.executionItem(run, parsed.runId, attempt, counts, jobsResult.total);
    if (failedJobs.length === 0) {
      limitations.add('no_failed_jobs');
      return this.partial(
        `Workflow run ${parsed.runId} attempt ${attempt} failed but no failed job was returned.`,
        [execution],
        limitations
      );
    }

    const excerpts: EvidenceItem[] = [];
    const jobs: EvidenceItem[] = [];
    const steps: EvidenceItem[] = [];
    const logRequests = Math.min(failedJobs.length, options.limits.maxLogRequests);
    if (failedJobs.length > options.limits.maxLogRequests) limitations.add('log_requests_truncated');
    // A rate-limited or unauthenticated source will reject log requests too.
    const skipLogs = limitations.has('rate_limited') || limitations.has('auth_failed');

    for (let index = 0; index < failedJobs.length; index += 1) {
      const job = failedJobs[index];
      const jobId = asNumber(job.id);
      const jobName = asString(job.name) || 'Unnamed job';
      if (!jobId) {
        limitations.add('invalid_job');
        continue;
      }
      const jobUrl = safeHttpUrl(job.html_url) || this.runJobUrl(parsed.runId, jobId);
      const jobStarted = asString(job.started_at) || asString(job.created_at);
      const jobCompleted = asString(job.completed_at);
      const jobConclusion = asString(job.conclusion) || 'unknown';

      jobs.push({
        id: `job:${jobId}`,
        category: 'job',
        title: `Job: ${jobName}`,
        content: contentLines([
          contentLine('Job', jobName),
          contentLine('Conclusion', jobConclusion),
          contentLine('Job ID', jobId),
          contentLine('Started', jobStarted),
          contentLine('Completed', jobCompleted),
          contentLine('URL', jobUrl),
        ]),
        source: { url: jobUrl, label: jobName },
        ...(jobStarted ? { timestamp: jobStarted } : {}),
        metadata: { jobId, conclusion: jobConclusion },
      });

      let failedSteps = 0;
      const rawSteps = Array.isArray(job.steps) ? job.steps : [];
      for (const rawStep of rawSteps) {
        if (!isRecord(rawStep)) {
          limitations.add('invalid_step');
          continue;
        }
        if (asString(rawStep.conclusion) !== 'failure') continue;
        const stepNumber = asNumber(rawStep.number);
        const stepName = asString(rawStep.name) || 'Unnamed step';
        if (stepNumber === undefined) {
          limitations.add('invalid_step');
          continue;
        }
        failedSteps += 1;
        const stepStarted = asString(rawStep.started_at);
        steps.push({
          id: `step:${jobId}:${stepNumber}`,
          category: 'step',
          title: `Step: ${stepName}`,
          content: contentLines([
            contentLine('Step', `${stepNumber}: ${stepName}`),
            contentLine('Conclusion', 'failure'),
            contentLine('Started', stepStarted),
            contentLine('Completed', asString(rawStep.completed_at)),
          ]),
          source: { url: jobUrl, label: jobName },
          ...(stepStarted ? { timestamp: stepStarted } : {}),
          metadata: { jobId, stepNumber, conclusion: 'failure' },
        });
      }
      if (failedSteps === 0 && rawSteps.length === 0) limitations.add('job_steps_unavailable');

      if (!skipLogs && index < logRequests) {
        const log = await this.getJobLog(jobId, options);
        if (log.limitation) limitations.add(log.limitation);
        if (log.text !== undefined) {
          const extraction = extractLog(jobName, jobId, log.text, jobUrl, jobStarted);
          extraction.items.forEach((item) => excerpts.push(item));
          extraction.limitations.forEach((limitation) => limitations.add(limitation));
        }
      }
    }

    const hasError = excerpts.some((item) => item.category === 'error');
    if (!hasError) limitations.add('no_error_signal');
    const partial = limitations.size > 0;
    const summary = `Workflow run ${parsed.runId} attempt ${attempt} failed: ${counts.failed} failed job(s), ${excerpts.length} excerpt(s) collected.${
      partial ? ' Evidence is partial; see limitations.' : ''
    }`;

    return {
      completeness: partial ? 'partial' : 'complete',
      summary,
      items: [execution, ...excerpts, ...jobs, ...steps],
      limitations: Array.from(limitations),
    };
  }

  private async collectJobs(
    runId: number,
    attempt: number,
    options: EvidenceCollectionOptions,
    limitations: Set<string>
  ): Promise<{ jobs: Job[]; total: number; truncated: boolean; unavailable: boolean }> {
    const pages = await collectBoundedPages<Job>({
      maxPages: options.limits.maxJobPages,
      pageSize: options.limits.jobsPerPage,
      fetchPage: async (page) => {
        const result = await this.getJson(
          `/repos/${this.options.owner}/${this.options.repo}/actions/runs/${runId}/attempts/${attempt}/jobs?per_page=${options.limits.jobsPerPage}&page=${page}`,
          options,
          'jobs'
        );
        if (result.kind === 'error') {
          limitations.add(result.limitation);
          return { kind: 'error' };
        }
        if (!isRecord(result.data) || !Array.isArray(result.data.jobs)) {
          limitations.add('invalid_response');
          return { kind: 'error' };
        }
        return {
          kind: 'page',
          items: result.data.jobs as Job[],
          total: asNumber(result.data.total_count),
        };
      },
    });
    if (pages.truncated && !pages.unavailable) limitations.add('jobs_truncated');

    const jobs: Job[] = [];
    const seen = new Set<number>();
    for (const job of pages.items) {
      if (!isRecord(job)) {
        limitations.add('invalid_job');
        continue;
      }
      const id = asNumber(job.id);
      if (!id || seen.has(id)) {
        limitations.add('invalid_job');
        continue;
      }
      seen.add(id);
      jobs.push(job);
    }
    return { jobs, total: pages.total, truncated: pages.truncated, unavailable: pages.unavailable };
  }

  private jobCounts(jobs: Job[]): { total: number; failed: number; cancelled: number; succeeded: number } {
    let failed = 0;
    let cancelled = 0;
    let succeeded = 0;
    for (const job of jobs) {
      const conclusion = asString(job.conclusion);
      if (conclusion === 'failure' || conclusion === 'timed_out') failed += 1;
      else if (conclusion === 'cancelled') cancelled += 1;
      else if (conclusion === 'success') succeeded += 1;
    }
    return { total: jobs.length, failed, cancelled, succeeded };
  }

  private executionItem(
    run: Record<string, unknown>,
    runId: number,
    attempt: number,
    counts: { total: number; failed: number; cancelled: number; succeeded: number },
    apiTotal: number
  ): EvidenceItem {
    const repository = isRecord(run.repository) ? asString(run.repository.full_name) : undefined;
    const url =
      safeHttpUrl(run.html_url) ||
      `https://github.com/${this.options.owner}/${this.options.repo}/actions/runs/${runId}`;
    const name = asString(run.name) || asString(run.display_title) || 'Workflow';
    const conclusion = asString(run.conclusion) || 'unknown';
    const branch = asString(run.head_branch);
    const sha = asString(run.head_sha);
    const event = asString(run.event);
    const createdAt = asString(run.created_at);
    const startedAt = asString(run.run_started_at);
    const updatedAt = asString(run.updated_at);
    return {
      id: 'execution',
      category: 'execution',
      title: `Workflow execution: ${name}`,
      content: contentLines([
        contentLine('Repository', repository || `${this.options.owner}/${this.options.repo}`),
        contentLine('Workflow', name),
        contentLine('Run', `${runId} (attempt ${attempt})`),
        contentLine('Conclusion', conclusion),
        contentLine('Branch', branch),
        contentLine('Commit', sha),
        contentLine('Event', event),
        contentLine('Created', createdAt),
        contentLine('Started', startedAt),
        contentLine('Updated', updatedAt),
        contentLine(
          'Jobs',
          `${Math.max(counts.total, apiTotal)} total; ${counts.failed} failed; ${counts.cancelled} cancelled; ${counts.succeeded} succeeded`
        ),
      ]),
      source: { url, label: name },
      ...(createdAt || startedAt ? { timestamp: createdAt || startedAt } : {}),
      metadata: {
        runId,
        runAttempt: attempt,
        conclusion,
        ...(branch ? { branch } : {}),
        ...(sha ? { commit: sha } : {}),
        ...(event ? { event } : {}),
      },
    };
  }

  private async getJobLog(jobId: number, options: EvidenceCollectionOptions): Promise<LogResult> {
    const response = await requestWithDeadline(
      this.fetchImpl,
      `https://api.github.com/repos/${this.options.owner}/${this.options.repo}/actions/jobs/${jobId}/logs`,
      {
        method: 'GET',
        headers: this.headers(),
        redirect: 'manual',
        maxRedirections: 0,
      },
      options.signal,
      options.limits.requestTimeoutMs
    );
    const status = statusOf(response);
    if (status === 401) {
      discardResponse(response);
      return { limitation: 'auth_failed' };
    }
    if (status === 429 || (status === 403 && rateLimited(response))) {
      discardResponse(response);
      return { limitation: 'rate_limited' };
    }
    if (status === 403) {
      discardResponse(response);
      return { limitation: 'logs_unavailable' };
    }
    if (status === 404 || status === 410 || status === 451) {
      discardResponse(response);
      return { limitation: 'logs_unavailable' };
    }
    if (status >= 500) {
      discardResponse(response);
      throw new Error(`github logs ${status}`);
    }
    if (isOkResponse(response, status) && status >= 200 && status < 300) {
      const body = await readBoundedBody(response, options.limits.maxResponseBytes);
      if (body.tooLarge) return { limitation: 'log_too_large' };
      return { text: body.text, ...(body.truncated ? { limitation: 'log_truncated' } : {}) };
    }
    if (status < 300 || status >= 400) {
      discardResponse(response);
      return { limitation: 'logs_unavailable' };
    }

    const location = response?.headers?.get('location');
    discardResponse(response);
    const target = safeRedirectUrl(location, allowedLogHost);
    if (!target) return { limitation: 'redirect_rejected' };

    const download = await requestWithDeadline(
      this.fetchImpl,
      target.href,
      { method: 'GET', headers: { Accept: 'text/plain' }, redirect: 'manual', maxRedirections: 0 },
      options.signal,
      options.limits.requestTimeoutMs
    );
    const downloadStatus = statusOf(download);
    if (downloadStatus >= 500) {
      discardResponse(download);
      throw new Error(`github log download ${downloadStatus}`);
    }
    if (!isOkResponse(download, downloadStatus) || downloadStatus < 200 || downloadStatus >= 300) {
      discardResponse(download);
      if (downloadStatus === 429) return { limitation: 'rate_limited' };
      if (downloadStatus >= 300 && downloadStatus < 400) return { limitation: 'redirect_rejected' };
      return { limitation: 'logs_unavailable' };
    }
    const body = await readBoundedBody(download, options.limits.maxResponseBytes);
    if (body.tooLarge) return { limitation: 'log_too_large' };
    return { text: body.text, ...(body.truncated ? { limitation: 'log_truncated' } : {}) };
  }

  private async getJson(path: string, options: EvidenceCollectionOptions, scope: 'run' | 'jobs'): Promise<JsonResult> {
    const response = await requestWithDeadline(
      this.fetchImpl,
      `https://api.github.com${path}`,
      {
        method: 'GET',
        headers: this.headers(),
        redirect: 'manual',
        maxRedirections: 0,
      },
      options.signal,
      options.limits.requestTimeoutMs
    );
    const status = statusOf(response);
    if (status === 401) {
      discardResponse(response);
      return { kind: 'error', limitation: 'auth_failed' };
    }
    if (status === 429 || (status === 403 && rateLimited(response))) {
      discardResponse(response);
      return { kind: 'error', limitation: 'rate_limited' };
    }
    if (status === 403) {
      discardResponse(response);
      return { kind: 'error', limitation: 'forbidden' };
    }
    if (status === 404 || status === 410 || status === 451) {
      discardResponse(response);
      return { kind: 'error', limitation: scope === 'run' ? 'run_not_found' : 'jobs_unavailable' };
    }
    if (status >= 500) {
      discardResponse(response);
      throw new Error(`github ${status}`);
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
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    };
    if (this.options.authToken) headers.Authorization = `Bearer ${this.options.authToken}`;
    return headers;
  }

  private runJobUrl(runId: number, jobId: number): string {
    return `https://github.com/${this.options.owner}/${this.options.repo}/actions/runs/${runId}/job/${jobId}`;
  }

  private unavailable(limitation: string, summary?: string): EvidenceDraft {
    return {
      completeness: 'unavailable',
      summary: `Evidence unavailable: ${summary || UNAVAILABLE_MESSAGES[limitation] || limitation}.`,
      items: [],
      limitations: [limitation],
    };
  }

  private partial(summary: string, items: EvidenceItem[], limitations: Set<string>): EvidenceDraft {
    return {
      completeness: 'partial',
      summary: `${summary} Evidence is partial; see limitations.`,
      items,
      limitations: Array.from(limitations),
    };
  }
}

const UNAVAILABLE_MESSAGES: Record<string, string> = {
  invalid_failure_reference: 'the failure reference is not a GitHub Actions run and attempt',
  auth_failed: 'GitHub rejected the configured credentials',
  forbidden: 'the configured credentials cannot read this workflow',
  rate_limited: 'GitHub rate-limited the diagnostic request',
  run_not_found: 'GitHub did not return the requested workflow run attempt',
  run_mismatch: 'GitHub returned a different workflow run or attempt',
  run_incomplete: 'the workflow attempt has not completed',
  non_failure_conclusion: 'the workflow attempt is not a diagnostic failure',
  response_too_large: 'the GitHub response exceeded the diagnostic limit',
  invalid_response: 'GitHub returned an unexpected response shape',
  request_failed: 'the GitHub request failed',
  jobs_unavailable: 'GitHub job metadata could not be retrieved',
  logs_unavailable: 'GitHub job logs could not be retrieved',
};

function extractLog(
  jobName: string,
  jobId: number,
  text: string,
  jobUrl: string,
  jobStarted: string | undefined
): { items: EvidenceItem[]; limitations: string[] } {
  const result = extractLogExcerpts(text);
  const items = result.excerpts.map((excerpt, index) => {
    const id = `${excerpt.category === 'error' ? 'error' : 'log'}:${jobId}:${index}`;
    return {
      id,
      category: excerpt.category,
      title: `${excerpt.category === 'error' ? 'Error' : 'Log'} excerpt from ${jobName}`,
      content: excerpt.lines.join('\n'),
      source: { url: jobUrl, label: jobName },
      ...(excerpt.timestamp || jobStarted ? { timestamp: excerpt.timestamp || jobStarted } : {}),
      metadata: {
        jobId,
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
    } as EvidenceItem;
  });
  return { items, limitations: result.limitations };
}
