import { observersList } from '../../../extensions/observersList';

/**
 * Potential diagnostic depth is a static capability marker, not a promise for
 * a particular occurrence. "identity" means evidence exists but has no
 * analyzable signal; "detailed" means a provider can return diagnostic items.
 */
export type DiagnosticCapability = 'none' | 'identity' | 'detailed';

const CAPABILITIES: Record<string, DiagnosticCapability> = {
  githubAction: 'detailed',
  azureDevOps: 'detailed',
  bitbucket: 'detailed',
  ccTray: 'identity',
  sentry: 'detailed',
  graylog: 'detailed',
};

export function integrationLabel(type?: string): string {
  if (!type) return '';
  return observersList.find((item: { value: string }) => item.value === type)?.label || type;
}

export function diagnosticCapability(type?: string): DiagnosticCapability {
  return (type && CAPABILITIES[type]) || 'none';
}

export function supportsDiagnostics(type?: string): boolean {
  return diagnosticCapability(type) !== 'none';
}

export function supportsDetailedDiagnostics(type?: string): boolean {
  return diagnosticCapability(type) === 'detailed';
}
