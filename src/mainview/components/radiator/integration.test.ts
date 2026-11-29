import { describe, expect, it } from 'vitest';
import {
  diagnosticCapability,
  integrationLabel,
  supportsDetailedDiagnostics,
  supportsDiagnostics,
} from './integration';

describe('integration capability markers', () => {
  it('marks GitHub Actions as the only detailed adapter', () => {
    expect(diagnosticCapability('githubAction')).toBe('detailed');
    expect(supportsDetailedDiagnostics('githubAction')).toBe(true);
    expect(supportsDiagnostics('githubAction')).toBe(true);
    expect(diagnosticCapability('sentry')).toBe('none');
    expect(supportsDetailedDiagnostics('sentry')).toBe(false);
    expect(supportsDiagnostics('sentry')).toBe(false);
    expect(diagnosticCapability(undefined)).toBe('none');
  });

  it('labels known integrations and falls back to the type', () => {
    expect(integrationLabel('githubAction')).toBe('GitHub Actions');
    expect(integrationLabel('unknown')).toBe('unknown');
    expect(integrationLabel(undefined)).toBe('');
  });
});
