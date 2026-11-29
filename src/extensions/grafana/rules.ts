export type GrafanaRule = {
  uid: string;
  name?: string;
  health?: string;
  state?: string;
  lastError?: string;
  lastEvaluation?: string;
  query?: string;
  duration?: number;
  keepFiringFor?: number;
  folderUid?: string;
  group?: string;
  isPaused?: boolean;
  labels?: Record<string, unknown>;
  annotations?: Record<string, unknown>;
  queriedDatasourceUIDs?: string[];
};

export const MAX_GRAFANA_RULES = 1000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function parseGrafanaRules(body: unknown): { rules: GrafanaRule[]; truncated: boolean } | undefined {
  if (!isRecord(body) || body.status !== 'success' || !isRecord(body.data) || !Array.isArray(body.data.groups)) {
    return undefined;
  }
  const rules: GrafanaRule[] = [];
  let truncated = false;
  outer: for (const group of body.data.groups) {
    if (!isRecord(group) || !Array.isArray(group.rules)) return undefined;
    for (const raw of group.rules) {
      if (!isRecord(raw) || typeof raw.uid !== 'string' || !raw.uid || typeof raw.health !== 'string' || !raw.health) {
        return undefined;
      }
      if (rules.length >= MAX_GRAFANA_RULES) {
        truncated = true;
        break outer;
      }
      rules.push({
        uid: raw.uid,
        name: typeof raw.name === 'string' ? raw.name : undefined,
        health: typeof raw.health === 'string' ? raw.health : undefined,
        state: typeof raw.state === 'string' ? raw.state : undefined,
        lastError: typeof raw.lastError === 'string' ? raw.lastError : undefined,
        lastEvaluation: typeof raw.lastEvaluation === 'string' ? raw.lastEvaluation : undefined,
        query: typeof raw.query === 'string' ? raw.query : undefined,
        duration: typeof raw.duration === 'number' ? raw.duration : undefined,
        keepFiringFor: typeof raw.keepFiringFor === 'number' ? raw.keepFiringFor : undefined,
        folderUid: typeof raw.folderUid === 'string' ? raw.folderUid : undefined,
        group: typeof group.name === 'string' ? group.name : undefined,
        isPaused: raw.isPaused === true,
        labels: isRecord(raw.labels) ? raw.labels : undefined,
        annotations: isRecord(raw.annotations) ? raw.annotations : undefined,
        queriedDatasourceUIDs: Array.isArray(raw.queriedDatasourceUIDs)
          ? raw.queriedDatasourceUIDs.filter((value): value is string => typeof value === 'string')
          : undefined,
      });
    }
  }
  return { rules, truncated };
}

export function failingGrafanaRules(rules: GrafanaRule[]): GrafanaRule[] {
  return rules.filter((rule) => rule.health === 'error' && rule.isPaused !== true);
}

export function grafanaFailureId(rules: GrafanaRule[]): string {
  return failingGrafanaRules(rules)
    .map((rule) => rule.uid)
    .sort()
    .join(',');
}

export function grafanaRuleTitle(rule: GrafanaRule): string {
  return rule.name || rule.uid;
}
