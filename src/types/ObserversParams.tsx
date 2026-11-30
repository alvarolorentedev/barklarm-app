export type ObserversParams = {
  observables: any[];
  add: (value: any) => void;
  remove: (index: number) => void;
  update: (fieldName: string, index: number, value: any) => void;
  duplicate: (index: number) => void;
  save: (values: any[]) => void;
  translate: (values: string) => string;
};
