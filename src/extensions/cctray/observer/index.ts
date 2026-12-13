import { State } from '../../../types/State';
import { Observer } from '../../../types/Observer';
import { CCTrayConfiguration } from '../type';
import { Status } from '../../../types/Status';
import { fetchWrapper } from '../../fetch-adapter';
import { readBoundedBody, safeHttpUrl } from '../../../core/diagnostics/collection';
import { DiagnosticProvider } from '../../../types/Diagnostics';
import { CctrayDiagnosticProvider } from '../diagnostics/provider';
import {
  cctrayStatus,
  matchCctrayProjects,
  parseCctrayFeed,
  sortedCctrayFailureId,
  sortedFailedProjects,
} from '../feed';

const fetch = fetchWrapper;
const WORST_FIRST = [Status.FAILURE, Status.NA, Status.CHECKING, Status.SUCCESS];
const CCTRAY_MAX_RESPONSE_BYTES = 2_000_000;
const CCTRAY_MONITORING_MAX_PROJECTS = 5_000;

/** A flapped connection can leave the request open forever; 15s matches the diagnostics deadline. */
export const CCTRAY_REQUEST_TIMEOUT_MS = 15_000;

export class CCTray extends Observer {
  private readonly url: string;
  private readonly projectName: string;
  private diagnosticProvider?: DiagnosticProvider;

  constructor({ url, alias, name, issueEndpoint, muted }: CCTrayConfiguration) {
    super(alias || `CCTray: ${name || url}`, issueEndpoint, muted);
    this.url = url;
    this.projectName = name;
  }

  public async getState(): Promise<State> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), CCTRAY_REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(this.url, {
        method: 'GET',
        signal: controller.signal,
      });
      if (!response.ok) throw new Error('response is invalid');
      const body = await readBoundedBody(response, CCTRAY_MAX_RESPONSE_BYTES);
      if (body.tooLarge || body.truncated) throw new Error('response is invalid');
      const parsed = parseCctrayFeed(body.text, { maxProjects: CCTRAY_MONITORING_MAX_PROJECTS });
      if (parsed.kind === 'error' || parsed.truncated) throw new Error('response is invalid');
      const matched = matchCctrayProjects(parsed.projects, this.projectName);
      const ranked = matched
        .map((project) => ({ project, status: cctrayStatus(project) }))
        .sort((a, b) => WORST_FIRST.indexOf(a.status) - WORST_FIRST.indexOf(b.status));
      if (ranked.length === 0) throw new Error('no matching project');
      const failedProjects = sortedFailedProjects(matched);
      const { project, status } = ranked[0];
      const link = project.webUrl && safeHttpUrl(project.webUrl) ? project.webUrl : this.url;
      return {
        name: this.alias,
        status,
        link,
        muted: this.muted,
        issueEndpoint: this.issueEndpoint,
        error:
          status === Status.FAILURE
            ? {
                // The sorted failed set is the event, independent of XML order.
                id: sortedCctrayFailureId(matched),
                description: `${failedProjects.map(({ name }) => name).join(', ')} Build Failed`,
              }
            : undefined,
      };
    } catch (_) {
      return {
        name: this.alias,
        status: Status.NA,
        link: this.url,
        muted: this.muted,
        issueEndpoint: this.issueEndpoint,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  getDiagnosticProvider(): DiagnosticProvider {
    if (!this.diagnosticProvider) {
      this.diagnosticProvider = new CctrayDiagnosticProvider({ url: this.url, name: this.projectName });
    }
    return this.diagnosticProvider;
  }

  getDiagnosticScope(): string {
    return `cctray:${this.url}${this.projectName ? `#${this.projectName}` : ''}`;
  }
}
