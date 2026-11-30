import { CCTray } from './';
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
  }: { activity?: string; webUrl?: string; lastBuildTime?: string } = {}
) =>
  `<Project name="${name}" activity="${activity}" lastBuildStatus="${lastBuildStatus}" lastBuildLabel="8" lastBuildTime="${lastBuildTime}" nextBuildTime="2005-10-04T14:31:52.4509248+01:00" webUrl="${webUrl}"/>`;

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

    it('shoulds return NA status if request return diferent value than 200', async () => {
      fetchtMock.mockResolvedValue({
        text: () => Promise.resolve('kaboom'),
        ok: false,
      });
      const result = await observer.getState();
      expect(fetchtMock).toBeCalledWith(config.url, {
        method: 'GET',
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
      });
      expect(result).toEqual({
        name: config.alias,
        status: Status.CHECKING,
        link: expectUrl,
      });
    });

    it('shoulds return CHECKING status if request return xml with activity equal to CheckingModifications', async () => {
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
      });
      expect(result).toEqual({
        name: config.alias,
        status: Status.CHECKING,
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
      });
      expect(result).toEqual({
        name: config.alias,
        status: Status.SUCCESS,
        link: expectUrl,
      });
    });

    it.each([
      ['omitted', undefined],
      ['empty', ''],
      ['whitespace-only', '   '],
      ['null', null],
    ])('aggregates every project when Project is %s', async (_label, name) => {
      const failingUrl = faker.internet.url();
      const firstBuildTime = '2026-11-26T09:00:00.0000000+01:00';
      const secondBuildTime = '2026-11-26T10:00:00.0000000+01:00';
      fetchtMock.mockResolvedValue({
        text: () =>
          Promise.resolve(
            projectsXml(
              projectXml('application / Build', 'Success'),
              projectXml('application / Test', 'Failure', {
                webUrl: failingUrl,
                lastBuildTime: firstBuildTime,
              }),
              projectXml('other / Deploy', 'Failure', { lastBuildTime: secondBuildTime }),
              projectXml('other / Unknown', 'Unknown'),
              projectXml('other / Building', 'Failure', { activity: 'Building' })
            )
          ),
        ok: true,
      });
      const result = await new CCTray({ ...config, name } as CCTrayConfiguration).getState();
      expect(result).toEqual({
        name: config.alias,
        status: Status.FAILURE,
        link: failingUrl,
        error: {
          id: `application / Test_${firstBuildTime}, other / Deploy_${secondBuildTime}`,
          description: 'application / Test, other / Deploy Build Failed',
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
