import { canonicalJson, hashString } from '../../core/intelligence/fingerprint';

export type DatadogSite = { apiHost: string; appHost: string };

export const DATADOG_SITES: Record<string, DatadogSite> = {
  'datadoghq.com': { apiHost: 'api.datadoghq.com', appHost: 'app.datadoghq.com' },
  'us3.datadoghq.com': { apiHost: 'api.us3.datadoghq.com', appHost: 'app.us3.datadoghq.com' },
  'us5.datadoghq.com': { apiHost: 'api.us5.datadoghq.com', appHost: 'app.us5.datadoghq.com' },
  'datadoghq.eu': { apiHost: 'api.datadoghq.eu', appHost: 'app.datadoghq.eu' },
  'ap1.datadoghq.com': { apiHost: 'api.ap1.datadoghq.com', appHost: 'app.ap1.datadoghq.com' },
  'ap2.datadoghq.com': { apiHost: 'api.ap2.datadoghq.com', appHost: 'app.ap2.datadoghq.com' },
  'uk1.datadoghq.com': { apiHost: 'api.uk1.datadoghq.com', appHost: 'app.uk1.datadoghq.com' },
  'ddog-gov.com': { apiHost: 'api.ddog-gov.com', appHost: 'app.ddog-gov.com' },
  'us2.ddog-gov.com': { apiHost: 'api.us2.ddog-gov.com', appHost: 'app.us2.ddog-gov.com' },
};

/** Legacy UI typo stored by older configuration forms; treated as US1-FED, never as a hostname. */
const LEGACY_SITE_ALIASES: Record<string, string> = {
  'dddog-gov.com': 'ddog-gov.com',
};

export function datadogSite(site: string): DatadogSite | undefined {
  const key = String(site || '')
    .trim()
    .toLowerCase();
  return DATADOG_SITES[LEGACY_SITE_ALIASES[key] || key];
}

export function canonicalGroupKey(value: unknown): string {
  const parts = String(value ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .sort();
  return parts.length > 0 ? parts.join(',') : '*';
}

function groupStatus(group: Record<string, unknown>): string {
  return String(group.status ?? group.state ?? '').toLowerCase();
}

/** Failing groups only, with a monitor-level `*` fallback when the source omits grouping. */
export function failingGroupKeys(monitor: Record<string, unknown>): {
  keys: string[];
  missing: boolean;
  allGroups: Record<string, unknown>[];
} {
  const state =
    monitor.state && typeof monitor.state === 'object' ? (monitor.state as Record<string, unknown>) : undefined;
  const raw =
    state && Array.isArray(state.groups) ? state.groups.filter((group) => !!group && typeof group === 'object') : [];
  const allGroups = raw as Record<string, unknown>[];
  const failing = allGroups.filter((group) => {
    const status = groupStatus(group);
    return !status || status === 'alert' || status === 'warn';
  });
  const keys = Array.from(
    new Set(failing.map((group) => canonicalGroupKey(group.group ?? group.name ?? group.group_key)))
  );
  return { keys: raw.length === 0 ? ['*'] : keys, missing: raw.length === 0, allGroups };
}

export function datadogFailureId(monitorId: number | string, keys: string[]): string {
  return `dd:${monitorId}:${hashString(canonicalJson([...keys].sort()))}`;
}

export function datadogGroupHash(key: string): string {
  return hashString(key).slice(0, 8);
}

export function datadogTimestamp(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim()) return value;
  const number = typeof value === 'number' ? value : NaN;
  if (!Number.isFinite(number) || number <= 0) return undefined;
  return new Date(number < 1_000_000_000_000 ? number * 1000 : number).toISOString();
}

export function datadogMonitorLink(site: string, monitorId: number | string): string | undefined {
  const config = datadogSite(site);
  return config ? `https://${config.appHost}/monitors/${monitorId}` : undefined;
}
