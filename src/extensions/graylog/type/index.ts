import { ObserverConfiguration } from '@/src/types/ObserverConfiguration';

export type GraylogConfiguration = ObserverConfiguration & {
  url: string;
  username: string;
  password: string;
  /** Required for Graylog 4.x legacy alert diagnostics; optional only for legacy imported configurations. */
  streamId?: string;
};
