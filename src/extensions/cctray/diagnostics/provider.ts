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
import {
  cctrayFailureKey,
  cctraySlug,
  cctrayStatus,
  matchCctrayProjects,
  parseCctrayFeed,
  sortedCctrayFailureId,
  sortedFailedProjects,
} from '../feed';
import { Status } from '../../../types/Status';

export type CctrayDiagnosticOptions = {
  url: string;
  name?: string;
  fetch?: FetchLike;
};

function urlProblem(value: string): 'invalid_url' | 'unsafe_url' | undefined {
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return 'invalid_url';
    if (url.username || url.password) return 'unsafe_url';
    return undefined;
  } catch {
    return 'invalid_url';
  }
}

/**
 * CCTray has no logs or error detail. This provider emits execution identity
 * only and always reports the identity-only limitation so the analysis policy
 * cannot mistake it for a diagnostic signal.
 */
export class CctrayDiagnosticProvider implements DiagnosticProvider {
  readonly sourceType = 'ccTray';
  readonly refreshPolicy = 'immutable' as const;
  private readonly fetchImpl: FetchLike;

  constructor(private readonly options: CctrayDiagnosticOptions) {
    this.fetchImpl = options.fetch ?? fetchWrapper;
  }

  async collectEvidence(failure: FailureReference, options: EvidenceCollectionOptions): Promise<EvidenceDraft> {
    const problem = urlProblem(this.options.url);
    if (problem) return unavailable(problem);

    const response = await this.getFeed(options);
    if (response.limitation) return unavailable(response.limitation);
    if (response.text === undefined) return unavailable('invalid_response');

    const parsed = parseCctrayFeed(response.text);
    if (parsed.kind === 'error') return unavailable(parsed.limitation);
    const matched = matchCctrayProjects(parsed.projects, this.options.name);
    if (matched.length === 0) return unavailable('no_matching_project');

    const computedId = sortedCctrayFailureId(matched);
    if (computedId !== failure.failureId) return unavailable('failure_mismatch');
    const failed = sortedFailedProjects(matched);
    if (failed.length === 0) return unavailable('failure_mismatch');

    const limitations = new Set<string>(['identity_only', 'no_source_logs']);
    if (parsed.truncated) limitations.add('projects_truncated');
    if (parsed.invalid > 0) limitations.add('invalid_project');
    if (matched.some((project) => cctrayStatus(project) === Status.NA)) limitations.add('unknown_status');
    if (failed.length > options.limits.maxFailedJobs) limitations.add('failed_projects_truncated');
    const selected = failed.slice(0, options.limits.maxFailedJobs);

    const feedUrl = safeHttpUrl(this.options.url);
    const seen = new Set<string>();
    const items: EvidenceItem[] = selected.map((project, index) => {
      if (!project.lastBuildTime) limitations.add('missing_build_time');
      if (!project.lastBuildTime && !project.lastBuildLabel) limitations.add('unstable_failure_identity');
      const base = cctraySlug(project.name);
      let slug = base;
      if (seen.has(slug)) slug = `${base}:${index}`;
      while (seen.has(slug)) slug = `${slug}_`;
      seen.add(slug);
      const webUrl = safeHttpUrl(project.webUrl);
      if (!webUrl) limitations.add('invalid_source_url');
      const sourceUrl = webUrl || feedUrl;
      return {
        id: `execution:${slug}`,
        category: 'execution',
        title: `CCTray project: ${project.name}`,
        content: contentLines([
          contentLine('Project', project.name),
          contentLine('Status', project.lastBuildStatus),
          contentLine('Activity', project.activity),
          contentLine('Build label', project.lastBuildLabel),
          contentLine('Build time', project.lastBuildTime),
          contentLine('Identity', cctrayFailureKey(project)),
        ]),
        ...(sourceUrl ? { source: { url: sourceUrl, label: project.name } } : {}),
        ...(project.lastBuildTime ? { timestamp: project.lastBuildTime } : {}),
        metadata: {
          provider: 'cctray',
          project: project.name,
          activity: project.activity || 'unknown',
          lastBuildStatus: project.lastBuildStatus || 'Unknown',
          ...(project.lastBuildLabel ? { lastBuildLabel: project.lastBuildLabel } : {}),
          derived: false,
        },
      };
    });

    const latest = selected
      .map((project) => project.lastBuildTime)
      .filter((value): value is string => !!value)
      .sort()
      .pop();
    return {
      completeness: 'partial',
      summary: `${failed.length} of ${matched.length} matching CCTray project(s) failed. The protocol provides no logs or failure detail.${
        latest ? ` Latest failed build time: ${latest}.` : ''
      }`,
      items,
      limitations: Array.from(limitations),
    };
  }

  private async getFeed(options: EvidenceCollectionOptions): Promise<{ text?: string; limitation?: string }> {
    let url = this.options.url;
    let response = await requestWithDeadline(
      this.fetchImpl,
      url,
      { method: 'GET', headers: { Accept: 'application/xml, text/xml;q=0.9' }, redirect: 'manual', maxRedirections: 0 },
      options.signal,
      options.limits.requestTimeoutMs
    ).catch(() => undefined);
    if (!response) return { limitation: 'request_failed' };
    for (let redirects = 0; redirects < 2; redirects += 1) {
      const status = statusOf(response);
      if (status < 300 || status >= 400) break;
      const location = response.headers?.get('location');
      discardResponse(response);
      let target: URL;
      try {
        target = new URL(location || '', url);
      } catch {
        return { limitation: 'redirect_rejected' };
      }
      const source = new URL(url);
      if (
        target.protocol !== 'https:' ||
        target.hostname !== source.hostname ||
        target.username ||
        target.password ||
        (!!target.port && target.port !== '443')
      ) {
        return { limitation: 'redirect_rejected' };
      }
      url = target.href;
      response = await requestWithDeadline(
        this.fetchImpl,
        url,
        {
          method: 'GET',
          headers: { Accept: 'application/xml, text/xml;q=0.9' },
          redirect: 'manual',
          maxRedirections: 0,
        },
        options.signal,
        options.limits.requestTimeoutMs
      ).catch(() => undefined);
      if (!response) return { limitation: 'request_failed' };
    }
    if (!response) return { limitation: 'request_failed' };
    const status = statusOf(response);
    if (status === 401) {
      discardResponse(response);
      return { limitation: 'auth_required' };
    }
    if (status === 403) {
      discardResponse(response);
      return { limitation: 'forbidden' };
    }
    if (status === 404 || status === 410) {
      discardResponse(response);
      return { limitation: 'not_found' };
    }
    if (status === 429) {
      discardResponse(response);
      return { limitation: 'rate_limited' };
    }
    if (status >= 300 && status < 400) {
      discardResponse(response);
      return { limitation: 'redirect_rejected' };
    }
    if (status >= 500) {
      discardResponse(response);
      return { limitation: 'request_failed' };
    }
    if (!isOkResponse(response, status) || status < 200 || status >= 300) {
      discardResponse(response);
      return { limitation: 'request_failed' };
    }
    const body = await readBoundedBody(response, options.limits.maxResponseBytes);
    if (body.tooLarge || body.truncated) return { limitation: 'response_too_large' };
    if (!body.text.trim()) return { limitation: 'invalid_response' };
    return { text: body.text };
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

const UNAVAILABLE_MESSAGES: Record<string, string> = {
  invalid_url: 'the configured CCTray URL is not HTTP(S)',
  unsafe_url: 'the configured CCTray URL contains embedded credentials',
  auth_required: 'the CCTray feed requires authentication',
  forbidden: 'the configured credentials cannot read this feed',
  not_found: 'the CCTray feed was not found',
  rate_limited: 'the CCTray server rate limited the request',
  request_failed: 'the CCTray request failed',
  response_too_large: 'the CCTray response exceeded the diagnostic limit',
  invalid_response: 'the CCTray response was not a valid Projects document',
  unsafe_document: 'the CCTray document contains a DTD or entity declaration',
  no_matching_project: 'the configured name pattern matched no project',
  failure_mismatch: 'the CCTray failed-project set changed before collection',
};
