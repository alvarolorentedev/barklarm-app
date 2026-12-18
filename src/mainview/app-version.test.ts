import { describe, expect, it } from 'vitest';
import { version } from '../../package.json';
import { APP_VERSION } from './app-version';

describe('APP_VERSION', () => {
  it('matches the package version', () => {
    expect(APP_VERSION).toBe(version);
  });
});
