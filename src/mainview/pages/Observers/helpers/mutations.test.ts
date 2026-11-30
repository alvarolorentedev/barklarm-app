import { faker } from '@faker-js/faker';
import { mutations } from './mutations';
import { expect, describe, it, vi, beforeEach } from 'vitest';

describe('mutations', () => {
  const initialObservables = [
    { some: faker.string.uuid() },
    { some: faker.string.uuid() },
    { some: faker.string.uuid() },
  ];
  const setObservablesMock = vi.fn();
  let mutationFunctions: any;

  beforeEach(() => {
    setObservablesMock.mockReset();
    mutationFunctions = mutations(initialObservables, setObservablesMock);
  });
  describe('addObserver', () => {
    it('should add the new value to the existing collection with a stable ID', () => {
      const newObservable = { some: faker.string.uuid() };
      mutationFunctions.addObserver(newObservable);
      expect(setObservablesMock).toBeCalledWith([
        ...initialObservables,
        expect.objectContaining({ ...newObservable, id: expect.any(String) }),
      ]);
    });
  });
  describe('duplicateObserver', () => {
    const source = {
      id: 'original-observer-id',
      type: 'graylog',
      alias: 'Production alerts',
      issueEndpoint: 'https://issues.example.test',
      muted: true,
      url: 'https://graylog.example.test',
      username: 'synthetic-user',
      password: 'synthetic-password',
      streamId: '5f0f0f0f0f0f0f0f0f0f0f0f',
      headers: { authorization: ['Bearer synthetic-token'] },
    };

    it('appends a detached configuration copy with a new ID and a copy alias', () => {
      const observables = [source];
      const setObservables = vi.fn();

      mutations(observables, setObservables).duplicateObserver(0);

      const next = setObservables.mock.calls[0][0];
      const [original, copy] = next;

      expect(next).toHaveLength(2);
      expect(copy).toEqual({ ...source, id: expect.any(String), alias: 'Production alerts (copy)' });
      expect(copy.id).not.toBe(source.id);
      expect(copy.password).toBe('synthetic-password');
      expect(copy.muted).toBe(true);
      expect(original).toEqual(source);
      expect(observables).toEqual([source]);
    });

    it('detaches nested configuration values so editing the copy cannot change the original', () => {
      const observables = [source];
      const setObservables = vi.fn();

      mutations(observables, setObservables).duplicateObserver(0);

      const copy = setObservables.mock.calls[0][0][1];
      expect(copy).not.toBe(source);
      expect(copy.headers).not.toBe(source.headers);
      expect(copy.headers.authorization).not.toBe(source.headers.authorization);

      copy.headers.authorization.push('Bearer changed');
      expect(source.headers.authorization).toEqual(['Bearer synthetic-token']);
    });

    it('keeps an empty alias empty', () => {
      const observables = [{ id: 'cctray-id', type: 'ccTray', alias: '' }];
      const setObservables = vi.fn();

      mutations(observables, setObservables).duplicateObserver(0);

      const copy = setObservables.mock.calls[0][0][1];
      expect(copy.alias).toBe('');
      expect(copy.id).not.toBe('cctray-id');
    });

    it('does nothing when the source observer does not exist', () => {
      mutations([], setObservablesMock).duplicateObserver(0);

      expect(setObservablesMock).not.toBeCalled();
    });
  });
  describe('removeObserver', () => {
    it('should remove the value at the index', () => {
      mutationFunctions.removeObserver(1);
      expect(setObservablesMock).toBeCalledWith([initialObservables[0], initialObservables[2]]);
    });
  });
  describe('updateObserver', () => {
    it('should update the value of the field at the index', () => {
      const expectNewValue = faker.string.uuid();
      mutationFunctions.updateObserver(`some`, 1, expectNewValue);
      expect(setObservablesMock).toBeCalledWith([
        initialObservables[0],
        { some: expectNewValue },
        initialObservables[2],
      ]);
    });
  });
  describe('parseDataransfer', () => {
    it('should not call set observable if no text data type', () => {
      const dataTransfer = {
        types: [faker.string.uuid()],
      };
      mutationFunctions.parseDataransfer(dataTransfer);
      expect(setObservablesMock).not.toBeCalled();
    });
    it('should not call set observable if text data type but not recognizable url', () => {
      const dataTransfer = {
        types: ['text'],
        getData: () => faker.internet.url(),
      };
      mutationFunctions.parseDataransfer(dataTransfer);
      expect(setObservablesMock).not.toBeCalled();
    });
    it('should call set observable if text data type and recognizable url', () => {
      const dataTransfer = {
        types: ['text'],
        getData: () => 'https://app.datadoghq.eu/monitors/4005341',
      };
      mutationFunctions.parseDataransfer(dataTransfer);
      expect(setObservablesMock).toBeCalledWith([
        ...initialObservables,
        expect.objectContaining({
          monitorId: '4005341',
          site: 'datadoghq.eu',
          type: 'datadogMonitor',
          id: expect.any(String),
        }),
      ]);
    });

    it('reads a standard uri-list and adds the workflow observer', () => {
      const url = 'https://github.com/alvarolorentedev/opencode-mobile/actions/workflows/release.yml';
      const dataTransfer = {
        types: ['text/uri-list'],
        getData: (format: string) => (format === 'text/uri-list' ? `  ${url}  ` : ''),
      };
      mutationFunctions.parseDataransfer(dataTransfer);
      expect(setObservablesMock).toBeCalledWith([
        ...initialObservables,
        expect.objectContaining({
          type: 'githubAction',
          owner: 'alvarolorentedev',
          repo: 'opencode-mobile',
          workflowId: 'release.yml',
          id: expect.any(String),
        }),
      ]);
    });

    it('adds only one observer when more than one parser matches', () => {
      const dataTransfer = {
        types: ['text/plain'],
        getData: () => 'https://sentry.io/organizations/acme/projects/web/',
      };
      mutationFunctions.parseDataransfer(dataTransfer);
      expect(setObservablesMock).toHaveBeenCalledTimes(1);
      expect(setObservablesMock.mock.calls[0][0]).toHaveLength(initialObservables.length + 1);
    });
  });
});
