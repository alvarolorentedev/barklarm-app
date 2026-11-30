import { describe, expect, it } from 'vitest';
import { Status } from '../../types/Status';
import {
  cctrayFailureKey,
  cctraySlug,
  cctrayStatus,
  isUnsafeCctrayDocument,
  matchCctrayProjects,
  parseCctrayFeed,
  sortedCctrayFailureId,
  sortedFailedProjects,
} from './feed';

describe('CCTray feed helpers', () => {
  it('parses arrays, rejects unsafe documents and malformed XML', () => {
    const parsed = parseCctrayFeed(
      '<Projects><Project name="A" activity="Sleeping" lastBuildStatus="Failure"/><Project name="B" activity="Sleeping" lastBuildStatus="Success"/></Projects>'
    );
    expect(parsed.kind).toBe('ok');
    if (parsed.kind === 'ok') {
      expect(parsed.projects).toHaveLength(2);
      expect(parsed.invalid).toBe(0);
    }
    expect(parseCctrayFeed('<!DOCTYPE x><Projects/>')).toEqual({ kind: 'error', limitation: 'unsafe_document' });
    expect(parseCctrayFeed('<not-xml')).toEqual({ kind: 'error', limitation: 'invalid_response' });
    expect(parseCctrayFeed('<html/>')).toEqual({ kind: 'error', limitation: 'invalid_response' });
  });

  it('skips projects without a name and reports invalid entries', () => {
    const parsed = parseCctrayFeed(
      '<Projects><Project activity="Sleeping"/><Project name="Valid" activity="Sleeping" lastBuildStatus="Failure"/></Projects>'
    );
    expect(parsed).toMatchObject({ kind: 'ok', invalid: 1 });
  });

  it('caps parsed projects at the safe limit and can parse the full monitoring feed', () => {
    const xml = `<Projects>${Array.from(
      { length: 501 },
      (_, index) =>
        `<Project name="p${index}" activity="Sleeping" lastBuildStatus="${index === 500 ? 'Failure' : 'Success'}"/>`
    ).join('')}</Projects>`;
    expect(parseCctrayFeed(xml)).toMatchObject({ kind: 'ok', truncated: true });
    const full = parseCctrayFeed(xml, { maxProjects: 10_000 });
    expect(full.kind).toBe('ok');
    if (full.kind === 'ok') {
      expect(full.truncated).toBe(false);
      expect(full.projects[500].lastBuildStatus).toBe('Failure');
    }
  });

  it('matches empty, whitespace-only, wildcard-all, literal and wildcard patterns', () => {
    const projects = [
      { name: 'api / build', activity: 'Sleeping', lastBuildStatus: 'Failure' },
      { name: 'web (v2) / build', activity: 'Sleeping', lastBuildStatus: 'Success' },
    ];
    expect(matchCctrayProjects(projects)).toHaveLength(2);
    expect(matchCctrayProjects(projects, '')).toHaveLength(2);
    expect(matchCctrayProjects(projects, '   ')).toHaveLength(2);
    expect(matchCctrayProjects(projects, null)).toHaveLength(2);
    expect(matchCctrayProjects(projects, '*')).toHaveLength(2);
    expect(matchCctrayProjects(projects, ' api / * ')).toHaveLength(1);
    expect(matchCctrayProjects(projects, 'api / *')).toHaveLength(1);
    expect(matchCctrayProjects(projects, 'web (v2) / build')).toHaveLength(1);
    expect(matchCctrayProjects(projects, 'web (v2) / *')).toHaveLength(1);
    expect(matchCctrayProjects(projects, 'missing')).toHaveLength(0);
  });

  it('treats the last build result independently from the current activity', () => {
    expect(cctrayStatus({ name: 'a', activity: 'Building', lastBuildStatus: 'Failure' })).toBe(Status.FAILURE);
    expect(cctrayStatus({ name: 'a', activity: 'Building', lastBuildStatus: 'Exception' })).toBe(Status.FAILURE);
    expect(cctrayStatus({ name: 'a', activity: 'Building', lastBuildStatus: 'Success' })).toBe(Status.CHECKING);
    expect(cctrayStatus({ name: 'a', activity: 'Building', lastBuildStatus: 'Unknown' })).toBe(Status.CHECKING);
    expect(cctrayStatus({ name: 'a', activity: 'Building' })).toBe(Status.CHECKING);
    expect(cctrayStatus({ name: 'a', activity: 'Sleeping', lastBuildStatus: 'Success' })).toBe(Status.SUCCESS);
    expect(cctrayStatus({ name: 'a', activity: 'Sleeping', lastBuildStatus: 'Unknown' })).toBe(Status.NA);
    expect(cctrayStatus({ name: 'a', activity: 'Sleeping', lastBuildStatus: 'Exception' })).toBe(Status.FAILURE);
    expect(cctrayStatus({ name: 'a', activity: 'Sleeping' })).toBe(Status.NA);
    expect(cctrayStatus({ name: 'a', activity: 'CheckingModifications', lastBuildStatus: 'Success' })).toBe(
      Status.SUCCESS
    );
    expect(cctrayStatus({ name: 'a', activity: 'CheckingModifications', lastBuildStatus: 'Unknown' })).toBe(Status.NA);
    expect(cctrayStatus({ name: 'a', activity: 'CheckingModifications', lastBuildStatus: 'Failure' })).toBe(
      Status.FAILURE
    );
    expect(cctrayStatus({ name: 'a', activity: 'Paused', lastBuildStatus: 'Success' })).toBe(Status.NA);
    expect(cctrayStatus({ name: 'a', lastBuildStatus: 'Success' })).toBe(Status.NA);
    expect(cctrayStatus({ name: 'a', lastBuildStatus: 'Failure' })).toBe(Status.FAILURE);
  });

  it('keeps a failed project in the failure identity while it rebuilds', () => {
    const projects = [
      { name: 'application / Build', activity: 'Building', lastBuildStatus: 'Failure', lastBuildTime: '2' },
      { name: 'application / Test', activity: 'Sleeping', lastBuildStatus: 'Success', lastBuildTime: '1' },
    ];
    expect(sortedFailedProjects(projects).map((project) => project.name)).toEqual(['application / Build']);
    expect(sortedCctrayFailureId(projects)).toBe('application / Build_2');
  });

  it('uses label fallback and stable code-unit ordering', () => {
    const projects = [
      { name: 'b', activity: 'Sleeping', lastBuildStatus: 'Failure', lastBuildTime: '2' },
      { name: 'a', activity: 'Sleeping', lastBuildStatus: 'Failure', lastBuildLabel: '1' },
      { name: 'a', activity: 'Sleeping', lastBuildStatus: 'Failure', lastBuildTime: '3' },
      { name: 'ok', activity: 'Sleeping', lastBuildStatus: 'Success' },
    ];
    expect(cctrayFailureKey(projects[1])).toBe('a_1');
    expect(sortedFailedProjects(projects).map((project) => project.name)).toEqual(['a', 'a', 'b']);
    expect(sortedCctrayFailureId(projects)).toBe('a_1, a_3, b_2');
    expect(cctraySlug('application / Test')).toBe('application___Test');
    expect(cctraySlug('')).toBe('project');
    expect(isUnsafeCctrayDocument('<!ENTITY x>')).toBe(true);
    expect(isUnsafeCctrayDocument('<Projects/>')).toBe(false);
  });
});
