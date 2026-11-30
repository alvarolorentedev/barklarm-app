import { createObserverId } from '../../../../core/config';
import { observersfromLinkParser } from '../../../../extensions/observersfromLinkParser';

function copyObserverConfiguration(observer: any): any {
  // Configurations are JSON, so a round-trip is a detached deep copy.
  const copy = JSON.parse(JSON.stringify(observer));
  delete copy.id;
  if (typeof copy.alias === 'string' && copy.alias.trim()) copy.alias = `${copy.alias} (copy)`;
  return copy;
}

export const mutations = (observables: any[], setObservables: any) => {
  const addObserver = (observer: any): void => {
    setObservables([...observables, { ...observer, id: observer.id || createObserverId() }]);
  };

  return {
    addObserver,
    removeObserver: (index: number): void => {
      setObservables(observables.filter((_: any, currentIndex: number) => currentIndex != index));
    },
    updateObserver: (fieldName: string, index: number, value: any): void => {
      setObservables(
        observables.map((observable: any, currentIndex: number) =>
          currentIndex != index ? observable : { ...observable, [fieldName]: value }
        )
      );
    },
    duplicateObserver: (index: number): void => {
      const source = observables[index];
      if (!source) return;
      addObserver(copyObserverConfiguration(source));
    },
    parseDataransfer: (dataTrasfer: DataTransfer) => {
      if (!dataTrasfer.types.some((type: string) => type.toLowerCase().includes('text'))) return;
      const text = ['text/uri-list', 'text/plain', 'Text']
        .map((format) => dataTrasfer.getData(format).trim())
        .find(Boolean);
      if (!text) return;

      const parser = observersfromLinkParser.find((candidate) => candidate.canApply(text));
      if (!parser) return;
      setObservables([...observables, { ...parser.apply(text), id: createObserverId() }]);
    },
  };
};
