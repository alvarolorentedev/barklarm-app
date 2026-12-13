import { CCTray, CCTRAY_REQUEST_TIMEOUT_MS } from './';
import { faker } from '@faker-js/faker';
import { Status } from '../../../types/Status';
import { CCTrayConfiguration } from '../type';
import { expect, describe, it, vi, beforeEach } from 'vitest';

const fetchtMock = vi.fn();
vi.mock('../../fetch-adapter', () => {
  return {
    __esModule: true,
    fetchWrapper: (...all: any) => fetchtMock(...all),
  };
});

const projectXml = (
  name: string,
  lastBuildStatus: string,
  {
    activity = 'Sleeping',
    webUrl = 'https://ci.example.test/build',
    lastBuildTime = '2005-09-28T10:30:34.6362160+01:00',
  }: { activity?: string | null; webUrl?: string; lastBuildTime?: string } = {}
) =>
  `<Project name="${name}"${activity === null ? '' : ` activity="${activity}"`} lastBuildStatus="${lastBuildStatus}" lastBuildLabel="8" lastBuildTime="${lastBuildTime}" nextBuildTime="2005-10-04T14:31:52.4509248+01:00" webUrl="${webUrl}"/>`;

const projectsXml = (...projects: string[]) => `<Projects>${projects.join('')}</Projects>`;

describe('CCTray', () => {
  describe('getState', () => {
    let config: CCTrayConfiguration;
    let observer: CCTray;

    beforeEach(() => {
      fetchtMock.mockClear();
      config = {
        type: 'ccTray',
        url: faker.internet.url(),
        alias: faker.lorem.word(),
        name: 'selected-test',
      };
      observer = new CCTray(config);
    });

    const stateFor = async (name: string | undefined, ...projects: string[]) => {
      fetchtMock.mockResolvedValue({ ok: true, text: () => Promise.resolve(projectsXml(...projects)) });
      return new CCTray({ ...config, name }).getState();
    };

    it('shoulds return NA status if request return diferent value than 200', async () => {
      fetchtMock.mockResolvedValue({
        text: () => Promise.resolve('kaboom'),
        ok: false,
      });
      const result = await observer.getState();
      expect(fetchtMock).toBeCalledWith(config.url, {
        method: 'GET',
        signal: expect.any(AbortSignal),
      });
      expect(result).toEqual({
        name: config.alias,
        status: Status.NA,
        link: config.url,
      });
    });

    it('shoulds return NA status if request return xml with last build status unkown and activity equal to Sleeping', async () => {
      const expectUrl = faker.internet.url();
      const expectedResponseText = ` <Projects>
            <Project
                name="selected-test"
                activity="Sleeping"
                lastBuildStatus="Unknown"
                lastBuildLabel="8"
                lastBuildTime="2005-09-28T10:30:34.6362160+01:00"
                nextBuildTime="2005-10-04T14:31:52.4509248+01:00"
                webUrl="${expectUrl}"/>
        </Projects>`;
      fetchtMock.mockResolvedValue({
        text: () => Promise.resolve(expectedResponseText),
        ok: true,
      });
      const result = await observer.getState();
      expect(fetchtMock).toBeCalledWith(config.url, {
        method: 'GET',
        signal: expect.any(AbortSignal),
      });
      expect(result).toEqual({
        name: config.alias,
        status: Status.NA,
        link: expectUrl,
      });
    });

    it('shoulds return NA status if request return xml with no matching name', async () => {
      const expectUrl = faker.internet.url();
      const expectedResponseText = ` <Projects>
            <Project
                name="non-selected-test"
                activity="Sleeping"
                lastBuildStatus="Success"
                lastBuildLabel="8"
                lastBuildTime="2005-09-28T10:30:34.6362160+01:00"
                nextBuildTime="2005-10-04T14:31:52.4509248+01:00"
                webUrl="${expectUrl}"/>
        </Projects>`;
      fetchtMock.mockResolvedValue({
        text: () => Promise.resolve(expectedResponseText),
        ok: true,
      });
      const result = await observer.getState();
      expect(fetchtMock).toBeCalledWith(config.url, {
        method: 'GET',
        signal: expect.any(AbortSignal),
      });
      expect(result).toEqual({
        name: config.alias,
        status: Status.NA,
        link: config.url,
      });
    });

    it('shoulds return CHECKING status if request return xml with activity equal to Building', async () => {
      const expectUrl = faker.internet.url();
      const expectedResponseText = ` <Projects>
            <Project
                name="selected-test"
                activity="Building"
                lastBuildStatus="Unknown"
                lastBuildLabel="8"
                lastBuildTime="2005-09-28T10:30:34.6362160+01:00"
                nextBuildTime="2005-10-04T14:31:52.4509248+01:00"
                webUrl="${expectUrl}"/>
        </Projects>`;
      fetchtMock.mockResolvedValue({
        text: () => Promise.resolve(expectedResponseText),
        ok: true,
      });
      const result = await observer.getState();
      expect(fetchtMock).toBeCalledWith(config.url, {
        method: 'GET',
        signal: expect.any(AbortSignal),
      });
      expect(result).toEqual({
        name: config.alias,
        status: Status.CHECKING,
        link: expectUrl,
      });
    });

    it('does not treat CheckingModifications as an executing build', async () => {
      const expectUrl = faker.internet.url();
      const expectedResponseText = ` <Projects>
            <Project
                name="selected-test"
                activity="CheckingModifications"
                lastBuildStatus="Unknown"
                lastBuildLabel="8"
                lastBuildTime="2005-09-28T10:30:34.6362160+01:00"
                nextBuildTime="2005-10-04T14:31:52.4509248+01:00"
                webUrl="${expectUrl}"/>
        </Projects>`;
      fetchtMock.mockResolvedValue({
        text: () => Promise.resolve(expectedResponseText),
        ok: true,
      });
      const result = await observer.getState();
      expect(fetchtMock).toBeCalledWith(config.url, {
        method: 'GET',
        signal: expect.any(AbortSignal),
      });
      expect(result).toEqual({
        name: config.alias,
        status: Status.NA,
        link: expectUrl,
      });
    });

    it('shoulds return SUCCESS status if request return xml with last build status Success and activity equal to Sleeping', async () => {
      const expectUrl = faker.internet.url();
      const expectedResponseText = ` <Projects>
            <Project
                name="selected-test"
                activity="Sleeping"
                lastBuildStatus="Success"
                lastBuildLabel="8"
                lastBuildTime="2005-09-28T10:30:34.6362160+01:00"
                nextBuildTime="2005-10-04T14:31:52.4509248+01:00"
                webUrl="${expectUrl}"/>
        </Projects>`;
      fetchtMock.mockResolvedValue({
        text: () => Promise.resolve(expectedResponseText),
        ok: true,
      });
      const result = await observer.getState();
      expect(fetchtMock).toBeCalledWith(config.url, {
        method: 'GET',
        signal: expect.any(AbortSignal),
      });
      expect(result).toEqual({
        name: config.alias,
        status: Status.SUCCESS,
        link: expectUrl,
      });
    });
    it('shoulds return Failure status if request return xml with last build status Failure and activity equal to Sleeping', async () => {
      const expectUrl = faker.internet.url();
      const expectedResponseText = ` <Projects>
            <Project
                name="selected-test"
                activity="Sleeping"
                lastBuildStatus="Failure"
                lastBuildLabel="8"
                lastBuildTime="2005-09-28T10:30:34.6362160+01:00"
                nextBuildTime="2005-10-04T14:31:52.4509248+01:00"
                webUrl="${expectUrl}"/>
        </Projects>`;
      fetchtMock.mockResolvedValue({
        text: () => Promise.resolve(expectedResponseText),
        ok: true,
      });
      const result = await observer.getState();
      expect(fetchtMock).toBeCalledWith(config.url, {
        method: 'GET',
        signal: expect.any(AbortSignal),
      });
      expect(result).toEqual({
        name: config.alias,
        status: Status.FAILURE,
        link: expectUrl,
        error: {
          description: 'selected-test Build Failed',
          id: 'selected-test_2005-09-28T10:30:34.6362160+01:00',
        },
      });
    });
    it('shoulds return Failure status if request return xml with last build status Exception and activity equal to Sleeping', async () => {
      const expectUrl = faker.internet.url();
      const expectedResponseText = ` <Projects>
            <Project
                name="selected-test"
                activity="Sleeping"
                lastBuildStatus="Exception"
                lastBuildLabel="8"
                lastBuildTime="2005-09-28T10:30:34.6362160+01:00"
                nextBuildTime="2005-10-04T14:31:52.4509248+01:00"
                webUrl="${expectUrl}"/>
        </Projects>`;
      fetchtMock.mockResolvedValue({
        text: () => Promise.resolve(expectedResponseText),
        ok: true,
      });
      const result = await observer.getState();
      expect(fetchtMock).toBeCalledWith(config.url, {
        method: 'GET',
        signal: expect.any(AbortSignal),
      });
      expect(result).toEqual({
        name: config.alias,
        status: Status.FAILURE,
        link: expectUrl,
        error: {
          description: 'selected-test Build Failed',
          id: 'selected-test_2005-09-28T10:30:34.6362160+01:00',
        },
      });
    });

    it('shoulds return SUCCESS status if request return xml with matching name last build status Success and activity equal to Sleeping', async () => {
      const expectUrl = faker.internet.url();
      const expectedResponseText = ` <Projects>
            <Project
                name="unselected-test-1"
                activity="Sleeping"
                lastBuildStatus="Failure"
                lastBuildLabel="8"
                lastBuildTime="2005-09-28T10:30:34.6362160+01:00"
                nextBuildTime="2005-10-04T14:31:52.4509248+01:00"
                webUrl="http://randomurl.com"/>
            <Project
                name="selected-test"
                activity="Sleeping"
                lastBuildStatus="Success"
                lastBuildLabel="8"
                lastBuildTime="2005-09-28T10:30:34.6362160+01:00"
                nextBuildTime="2005-10-04T14:31:52.4509248+01:00"
                webUrl="${expectUrl}"/>
            <Project
            name="unselected-test-2"
            activity="Sleeping"
            lastBuildStatus="Failure"
            lastBuildLabel="8"
            lastBuildTime="2005-09-28T10:30:34.6362160+01:00"
            nextBuildTime="2005-10-04T14:31:52.4509248+01:00"
            webUrl=""/>
        </Projects>`;
      fetchtMock.mockResolvedValue({
        text: () => Promise.resolve(expectedResponseText),
        ok: true,
      });
      const result = await observer.getState();
      expect(fetchtMock).toBeCalledWith(config.url, {
        method: 'GET',
        signal: expect.any(AbortSignal),
      });
      expect(result).toEqual({
        name: config.alias,
        status: Status.SUCCESS,
        link: expectUrl,
      });
    });

    it('should aggregate every project when no project is specified', async () => {
      const failingUrl = faker.internet.url();
      const failingBuildTime = '2026-11-26T09:00:00.0000000+01:00';
      fetchtMock.mockResolvedValue({
        text: () =>
          Promise.resolve(
            projectsXml(
              projectXml('application / Build', 'Success'),
              projectXml('application / Test', 'Failure', {
                webUrl: failingUrl,
                lastBuildTime: failingBuildTime,
              })
            )
          ),
        ok: true,
      });
      const result = await new CCTray({ ...config, name: undefined }).getState();
      expect(result).toEqual({
        name: config.alias,
        status: Status.FAILURE,
        link: failingUrl,
        error: {
          id: `application / Test_${failingBuildTime}`,
          description: 'application / Test Build Failed',
        },
      });
    });

    it('should match multiple projects with a wildcard and ignore the rest', async () => {
      const failingUrl = faker.internet.url();
      fetchtMock.mockResolvedValue({
        text: () =>
          Promise.resolve(
            projectsXml(
              projectXml('application / Build', 'Failure'),
              projectXml('application / Test-unit', 'Success'),
              projectXml('application / Test-e2e', 'Failure', { webUrl: failingUrl })
            )
          ),
        ok: true,
      });
      const result = await new CCTray({ ...config, name: 'application / Test*' }).getState();
      expect(result).toEqual({
        name: config.alias,
        status: Status.FAILURE,
        link: failingUrl,
        error: {
          id: 'application / Test-e2e_2005-09-28T10:30:34.6362160+01:00',
          description: 'application / Test-e2e Build Failed',
        },
      });
    });

    it('should match a wildcard in the middle of the project pattern', async () => {
      fetchtMock.mockResolvedValue({
        text: () =>
          Promise.resolve(
            projectsXml(projectXml('application / Build', 'Success'), projectXml('application / WebTests', 'Failure'))
          ),
        ok: true,
      });
      const result = await new CCTray({ ...config, name: 'application / *Test*' }).getState();
      expect(result.status).toBe(Status.FAILURE);
    });

    it('should rank an unknown build above a building one', async () => {
      const unknownUrl = faker.internet.url();
      fetchtMock.mockResolvedValue({
        text: () =>
          Promise.resolve(
            projectsXml(
              projectXml('application / Build', 'Success', { activity: 'Building' }),
              projectXml('application / Test', 'Unknown', { webUrl: unknownUrl })
            )
          ),
        ok: true,
      });
      const result = await new CCTray({ ...config, name: 'application / *' }).getState();
      expect(result).toEqual({
        name: config.alias,
        status: Status.NA,
        link: unknownUrl,
      });
    });

    it('should report every failed build when several match', async () => {
      const firstTime = '2026-11-26T09:00:00.0000000+01:00';
      const secondTime = '2026-11-26T10:00:00.0000000+01:00';
      const firstUrl = faker.internet.url();
      fetchtMock.mockResolvedValue({
        text: () =>
          Promise.resolve(
            projectsXml(
              projectXml('application / Test-unit', 'Failure', { webUrl: firstUrl, lastBuildTime: firstTime }),
              projectXml('application / Test-e2e', 'Failure', { lastBuildTime: secondTime })
            )
          ),
        ok: true,
      });
      const result = await new CCTray({ ...config, name: 'application / Test*' }).getState();
      expect(result).toMatchObject({
        name: config.alias,
        status: Status.FAILURE,
        link: firstUrl,
        error: {
          id: `application / Test-e2e_${secondTime}, application / Test-unit_${firstTime}`,
          description: 'application / Test-e2e, application / Test-unit Build Failed',
        },
      });
    });

    it('reports SUCCESS for two successful idle Build* projects', async () => {
      const result = await stateFor(
        'application / Build*',
        projectXml('application / Build-Debug-x64', 'Success', { lastBuildTime: '2026-11-30T10:00:00.000+00:00' }),
        projectXml('application / Build-Release-x86', 'Success', { lastBuildTime: '2026-11-30T10:01:00.000+00:00' })
      );
      expect(result.status).toBe(Status.SUCCESS);
      expect(result.error).toBeUndefined();
    });

    it('reports SUCCESS for successful builds checking modifications', async () => {
      const result = await stateFor(
        'application / Build*',
        projectXml('application / Build-Debug-x64', 'Success', { activity: 'CheckingModifications' }),
        projectXml('application / Build-Release-x86', 'Success', { activity: 'CheckingModifications' })
      );
      expect(result.status).toBe(Status.SUCCESS);
      expect(result.error).toBeUndefined();
    });

    it('reports CHECKING when one matched Test* build is executing', async () => {
      const result = await stateFor(
        'application / Test*',
        projectXml('application / Test-Debug-x64', 'Success'),
        projectXml('application / Test-Release-x86', 'Success', { activity: 'Building' })
      );
      expect(result.status).toBe(Status.CHECKING);
      expect(result.error).toBeUndefined();
    });

    it('keeps a failed build failed when another execution starts', async () => {
      const failureTime = '2026-11-30T09:00:00.000+00:00';
      const failureUrl = faker.internet.url();
      const result = await stateFor(
        'application / Build*',
        projectXml('application / Build-Debug-x64', 'Failure', {
          activity: 'Building',
          webUrl: failureUrl,
          lastBuildTime: failureTime,
        })
      );
      expect(result).toEqual({
        name: config.alias,
        status: Status.FAILURE,
        link: failureUrl,
        error: {
          id: `application / Build-Debug-x64_${failureTime}`,
          description: 'application / Build-Debug-x64 Build Failed',
        },
      });
    });

    it('recovers a failed build when it completes successfully', async () => {
      const failureTime = '2026-11-30T09:00:00.000+00:00';
      const successUrl = faker.internet.url();
      const recovery = new CCTray({ ...config, name: 'application / Build*' });
      fetchtMock.mockResolvedValueOnce({
        ok: true,
        text: () =>
          Promise.resolve(
            projectsXml(
              projectXml('application / Build-Debug-x64', 'Failure', {
                activity: 'Building',
                lastBuildTime: failureTime,
              })
            )
          ),
      });
      expect((await recovery.getState()).status).toBe(Status.FAILURE);

      fetchtMock.mockResolvedValueOnce({
        ok: true,
        text: () =>
          Promise.resolve(
            projectsXml(
              projectXml('application / Build-Debug-x64', 'Success', {
                webUrl: successUrl,
                lastBuildTime: '2026-11-30T10:00:00.000+00:00',
              })
            )
          ),
      });
      const recovered = await recovery.getState();
      expect(recovered).toEqual({ name: config.alias, status: Status.SUCCESS, link: successUrl });
    });

    it('times out a hung poll and recovers on the next one', async () => {
      vi.useFakeTimers();
      fetchtMock.mockImplementationOnce(
        (_url: string, options: any) =>
          new Promise((_resolve, reject) => {
            options.signal.addEventListener('abort', () => reject(new Error('aborted')));
          })
      );

      const hung = observer.getState();
      await vi.advanceTimersByTimeAsync(CCTRAY_REQUEST_TIMEOUT_MS);

      await expect(hung).resolves.toEqual({ name: config.alias, status: Status.NA, link: config.url });

      fetchtMock.mockResolvedValueOnce({
        ok: true,
        text: () => Promise.resolve(projectsXml(projectXml('selected-test', 'Failure'))),
      });
      expect((await observer.getState()).status).toBe(Status.FAILURE);

      vi.useRealTimers();
    });

    it('keeps the remaining failure after another failure recovers', async () => {
      const firstTime = '2026-11-30T09:00:00.000+00:00';
      const secondTime = '2026-11-30T09:30:00.000+00:00';
      const observer = new CCTray({ ...config, name: 'application / Test*' });
      fetchtMock.mockResolvedValueOnce({
        ok: true,
        text: () =>
          Promise.resolve(
            projectsXml(
              projectXml('application / Test-Debug-x64', 'Failure', { lastBuildTime: firstTime }),
              projectXml('application / Test-Release-x86', 'Failure', { lastBuildTime: secondTime })
            )
          ),
      });
      const both = await observer.getState();
      expect(both.status).toBe(Status.FAILURE);
      expect(both.error?.description).toBe('application / Test-Debug-x64, application / Test-Release-x86 Build Failed');

      fetchtMock.mockResolvedValueOnce({
        ok: true,
        text: () =>
          Promise.resolve(
            projectsXml(
              projectXml('application / Test-Debug-x64', 'Success', {
                lastBuildTime: '2026-11-30T10:00:00.000+00:00',
              }),
              projectXml('application / Test-Release-x86', 'Failure', { lastBuildTime: secondTime })
            )
          ),
      });
      const remaining = await observer.getState();
      expect(remaining).toMatchObject({
        status: Status.FAILURE,
        error: {
          id: `application / Test-Release-x86_${secondTime}`,
          description: 'application / Test-Release-x86 Build Failed',
        },
      });
    });

    it('reports NA for missing or unsupported activity, but not over a known failure', async () => {
      const missingActivity = await stateFor(
        'application / Test*',
        projectXml('application / Test-Debug-x64', 'Success', { activity: null })
      );
      expect(missingActivity.status).toBe(Status.NA);
      expect(missingActivity.error).toBeUndefined();

      const unsupportedActivity = await stateFor(
        'application / Test*',
        projectXml('application / Test-Debug-x64', 'Success', { activity: 'Paused' })
      );
      expect(unsupportedActivity.status).toBe(Status.NA);
      expect(unsupportedActivity.error).toBeUndefined();

      const unsupportedFailure = await stateFor(
        'application / Test*',
        projectXml('application / Test-Debug-x64', 'Failure', { activity: 'Paused' })
      );
      expect(unsupportedFailure.status).toBe(Status.FAILURE);
    });

    it.each([
      ['omitted', undefined],
      ['empty', ''],
      ['whitespace-only', '   '],
      ['wildcard-all', '*'],
    ])('treats the %s Project filter as all projects', async (_label: string, name: string | undefined) => {
      const failureTime = '2026-11-30T09:00:00.000+00:00';
      const result = await stateFor(
        name,
        projectXml('application / Build-Debug-x64', 'Success'),
        projectXml('application / WebTest-Release-x86', 'Failure', { lastBuildTime: failureTime })
      );
      expect(result).toMatchObject({
        status: Status.FAILURE,
        error: {
          id: `application / WebTest-Release-x86_${failureTime}`,
          description: 'application / WebTest-Release-x86 Build Failed',
        },
      });
    });

    it('includes failures excluded by a narrower wildcard when no filter is set', async () => {
      const build = projectXml('application / Build-Debug-x64', 'Success');
      const webTest = projectXml('application / WebTest-Release-x86', 'Failure');
      const all = await stateFor(undefined, build, webTest);
      const filtered = await stateFor('application / Build*', build, webTest);
      expect(all.status).toBe(Status.FAILURE);
      expect(all.error?.description).toBe('application / WebTest-Release-x86 Build Failed');
      expect(filtered.status).toBe(Status.SUCCESS);
      expect(filtered.error).toBeUndefined();
    });

    it('reports NA when no project matches a wildcard', async () => {
      const result = await stateFor('application / Missing*', projectXml('application / Build-Debug-x64', 'Success'));
      expect(result).toEqual({ name: config.alias, status: Status.NA, link: config.url });
    });

    it('keeps failure identity stable when XML order changes', async () => {
      const firstTime = '2026-11-30T09:00:00.000+00:00';
      const secondTime = '2026-11-30T09:30:00.000+00:00';
      const first = projectXml('application / Test-Debug-x64', 'Failure', { lastBuildTime: firstTime });
      const second = projectXml('application / Test-Release-x86', 'Failure', { lastBuildTime: secondTime });
      const forward = await stateFor('application / Test*', first, second);
      const reverse = await stateFor('application / Test*', second, first);
      expect(forward.error).toEqual(reverse.error);
      expect(forward.error?.id).toBe(
        `application / Test-Debug-x64_${firstTime}, application / Test-Release-x86_${secondTime}`
      );
    });

    it('does not hide a failure beyond the diagnostic evidence cap', async () => {
      const lastTime = '2026-11-26T10:00:00.0000000+01:00';
      const projects = Array.from({ length: 501 }, (_, index) =>
        projectXml(`project-${index}`, index === 500 ? 'Failure' : 'Success', {
          lastBuildTime: lastTime,
        })
      );
      fetchtMock.mockResolvedValue({ text: () => Promise.resolve(projectsXml(...projects)), ok: true });
      const result = await new CCTray({ ...config, name: undefined }).getState();
      expect(result.status).toBe(Status.FAILURE);
      expect(result.error?.id).toBe(`project-500_${lastTime}`);
    });

    it('monitors a large feed within the explicit resource limit', async () => {
      const projects = Array.from({ length: 600 }, (_, index) =>
        projectXml(`project-${index}`, 'Success', { lastBuildTime: '2026-11-26T10:00:00.0000000+01:00' })
      );
      fetchtMock.mockResolvedValue({ text: () => Promise.resolve(projectsXml(...projects)), ok: true });
      const result = await new CCTray({ ...config, name: undefined }).getState();
      expect(result.status).toBe(Status.SUCCESS);
    });

    it('fails closed on an oversized response before parsing', async () => {
      fetchtMock.mockResolvedValue({
        ok: true,
        headers: { get: (name: string) => (name === 'content-length' ? '2000001' : null) },
        text: () => Promise.resolve(projectsXml(projectXml('huge', 'Success'))),
      });
      const result = await new CCTray({ ...config, name: undefined }).getState();
      expect(result.status).toBe(Status.NA);
    });

    it('stops and cancels a streaming response that exceeds the byte limit without Content-Length', async () => {
      let reads = 0;
      let cancelled = false;
      const chunk = new Uint8Array(600_000);
      fetchtMock.mockResolvedValue({
        ok: true,
        status: 200,
        headers: { get: (): string | null => null },
        body: {
          getReader: () => ({
            read: async (): Promise<{ done: boolean; value?: Uint8Array }> => {
              reads += 1;
              return reads <= 4 ? { done: false, value: chunk } : { done: true };
            },
            cancel: async () => {
              cancelled = true;
            },
          }),
        },
      });
      const result = await new CCTray({ ...config, name: undefined }).getState();
      expect(result.status).toBe(Status.NA);
      expect(reads).toBe(4);
      expect(cancelled).toBe(true);
    });

    it('fails closed on DOCTYPE, ENTITY and malformed XML', async () => {
      for (const text of [
        '<!DOCTYPE x><Projects/>',
        '<!ENTITY xxe SYSTEM "file:///etc/passwd"><Projects/>',
        '<not-xml',
      ]) {
        fetchtMock.mockResolvedValue({ text: () => Promise.resolve(text), ok: true });
        const result = await new CCTray({ ...config, name: undefined }).getState();
        expect(result.status).toBe(Status.NA);
      }
    });

    it('fails closed rather than silently truncating beyond the monitoring project cap', async () => {
      const projects = Array.from({ length: 5001 }, (_, index) =>
        projectXml(`project-${index}`, 'Success', { lastBuildTime: '2026-11-26T10:00:00.0000000+01:00' })
      );
      fetchtMock.mockResolvedValue({ text: () => Promise.resolve(projectsXml(...projects)), ok: true });
      const result = await new CCTray({ ...config, name: undefined }).getState();
      expect(result.status).toBe(Status.NA);
    });

    it('should treat regex characters in the project pattern literally', async () => {
      const successUrl = faker.internet.url();
      fetchtMock.mockResolvedValue({
        text: () =>
          Promise.resolve(
            projectsXml(
              projectXml('application (v2) / [main] build', 'Success', { webUrl: successUrl }),
              projectXml('application v2 / main build', 'Failure')
            )
          ),
        ok: true,
      });
      const result = await new CCTray({ ...config, name: 'application (v2) / [main] *' }).getState();
      expect(result).toEqual({
        name: config.alias,
        status: Status.SUCCESS,
        link: successUrl,
      });
    });
  });
});
