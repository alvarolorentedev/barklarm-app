import { XMLParser } from 'fast-xml-parser';
import { Status } from '../../types/Status';

export type CctrayProject = {
  name: string;
  activity?: string;
  lastBuildStatus?: string;
  lastBuildTime?: string;
  lastBuildLabel?: string;
  webUrl?: string;
};

export type CctrayParseResult =
  | { kind: 'ok'; projects: CctrayProject[]; truncated: boolean; invalid: number }
  | { kind: 'error'; limitation: 'unsafe_document' | 'invalid_response' };

export const CCTRAY_MAX_PROJECTS = 500;

export type CctrayParseOptions = {
  /** Monitoring must see the whole bounded feed; the provider applies the evidence cap. */
  maxProjects?: number;
  rejectUnsafe?: boolean;
};

const STATUS: Record<string, Status> = {
  Success: Status.SUCCESS,
  Failure: Status.FAILURE,
  Exception: Status.FAILURE,
  Unknown: Status.NA,
};

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

/**
 * CCTray v1 is a single XML snapshot. Reject DTD/entity declarations before
 * parsing; the six allowlisted attributes are the only fields retained.
 */
export function parseCctrayFeed(xml: string, options: CctrayParseOptions = {}): CctrayParseResult {
  const text = String(xml ?? '');
  if (options.rejectUnsafe !== false && /<!DOCTYPE|<!ENTITY/i.test(text)) {
    return { kind: 'error', limitation: 'unsafe_document' };
  }
  let parsed: any;
  try {
    parsed = new XMLParser({
      ignoreAttributes: false,
      attributeNamePrefix: '',
      allowBooleanAttributes: true,
      parseTagValue: false,
      parseAttributeValue: false,
    }).parse(text);
  } catch {
    return { kind: 'error', limitation: 'invalid_response' };
  }
  const projects = parsed?.Projects?.Project;
  if (projects === undefined) return { kind: 'error', limitation: 'invalid_response' };
  const list = (Array.isArray(projects) ? projects : [projects]).filter(
    (project: unknown) => !!project && typeof project === 'object'
  );
  const maxProjects = options.maxProjects ?? CCTRAY_MAX_PROJECTS;
  const truncated = list.length > maxProjects;
  let invalid = 0;
  const output: CctrayProject[] = [];
  for (const project of list.slice(0, maxProjects)) {
    const value = project as Record<string, unknown>;
    const name = asString(value.name);
    if (!name) {
      invalid += 1;
      continue;
    }
    output.push({
      name,
      activity: asString(value.activity),
      lastBuildStatus: asString(value.lastBuildStatus),
      lastBuildTime: asString(value.lastBuildTime),
      lastBuildLabel: asString(value.lastBuildLabel),
      webUrl: asString(value.webUrl),
    });
  }
  return { kind: 'ok', projects: output, truncated, invalid };
}

export function matchCctrayProjects(projects: CctrayProject[], pattern?: string | null): CctrayProject[] {
  const normalized = pattern?.trim();
  if (!normalized) return projects;
  const escaped = normalized.replace(/[.+^${}()|[\]\\?]/g, '\\$&').replace(/\*+/g, '.*');
  const regex = new RegExp(`^${escaped}$`);
  return projects.filter((project) => regex.test(project.name));
}

/**
 * The last build result is independent of the current activity. A failure is
 * terminal until a successful result replaces it; Building is only a temporary
 * state on top of a non-failed result, and CheckingModifications is not a build.
 */
export function cctrayStatus(project: CctrayProject): Status {
  const result = STATUS[project.lastBuildStatus || ''] ?? Status.NA;
  if (result === Status.FAILURE) return Status.FAILURE;
  if (project.activity === 'Building') return Status.CHECKING;
  if (project.activity === 'Sleeping' || project.activity === 'CheckingModifications') return result;
  return Status.NA;
}

export function cctrayFailureKey(project: CctrayProject): string {
  return `${project.name}_${project.lastBuildTime || project.lastBuildLabel || 'unknown'}`;
}

function compareProjects(left: CctrayProject, right: CctrayProject): number {
  if (left.name !== right.name) return left.name < right.name ? -1 : 1;
  const leftKey = left.lastBuildTime || left.lastBuildLabel || 'unknown';
  const rightKey = right.lastBuildTime || right.lastBuildLabel || 'unknown';
  if (leftKey !== rightKey) return leftKey < rightKey ? -1 : 1;
  return 0;
}

export function sortedFailedProjects(projects: CctrayProject[]): CctrayProject[] {
  return projects.filter((project) => cctrayStatus(project) === Status.FAILURE).sort(compareProjects);
}

export function sortedCctrayFailureId(projects: CctrayProject[]): string {
  return sortedFailedProjects(projects).map(cctrayFailureKey).join(', ');
}

export function cctraySlug(name: string): string {
  return name.replace(/[^A-Za-z0-9_.:-]/g, '_').slice(0, 80) || 'project';
}

export function isUnsafeCctrayDocument(xml: string): boolean {
  return /<!DOCTYPE|<!ENTITY/i.test(String(xml ?? ''));
}
