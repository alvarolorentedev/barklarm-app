import { describe, expect, it } from 'vitest';
import {
  diagnosticCapability,
  integrationLabel,
  supportsDetailedDiagnostics,
  supportsDiagnostics,
} from './integration';

describe('integration capability markers', () => {
  it('marks implemented adapters at their validated depth', () => {
    expect(diagnosticCapability('githubAction')).toBe('detailed');
    expect(diagnosticCapability('azureDevOps')).toBe('detailed');
    expect(diagnosticCapability('bitbucket')).toBe('detailed');
    expect(diagnosticCapability('sentry')).toBe('detailed');
    expect(diagnosticCapability('graylog')).toBe('detailed');
    expect(diagnosticCapability('ccTray')).toBe('identity');
    expect(supportsDiagnostics('ccTray')).toBe(true);
    expect(supportsDetailedDiagnostics('ccTray')).toBe(false);
    expect(diagnosticCapability('datadogMonitor')).toBe('none');
    expect(diagnosticCapability('grafana')).toBe('none');
    expect(diagnosticCapability('opsgenie')).toBe('none');
    expect(diagnosticCapability('newRelic')).toBe('none');
    expect(diagnosticCapability(undefined)).toBe('none');
  });

  it('labels known integrations and falls back to the type', () => {
    expect(integrationLabel('githubAction')).toBe('GitHub Actions');
    expect(integrationLabel('unknown')).toBe('unknown');
    expect(integrationLabel(undefined)).toBe('');
  });
});
