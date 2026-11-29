import { describe, expect, it } from 'vitest';
import { failingGrafanaRules, grafanaFailureId, grafanaRuleTitle, MAX_GRAFANA_RULES, parseGrafanaRules } from './rules';

const rule = (overrides: Record<string, unknown> = {}) => ({
  uid: 'rule-1',
  name: 'Rule',
  health: 'ok',
  state: 'inactive',
  query: 'up',
  ...overrides,
});

const body = (rules: unknown[], status = 'success') => ({ status, data: { groups: [{ name: 'g', rules }] } });

describe('Grafana rules helpers', () => {
  it('rejects wrong envelopes and missing uids', () => {
    expect(parseGrafanaRules(undefined)).toBeUndefined();
    expect(parseGrafanaRules({ status: 'error', data: { groups: [] } })).toBeUndefined();
    expect(parseGrafanaRules({ status: 'success', data: { groups: {} } })).toBeUndefined();
    expect(parseGrafanaRules(body([{ name: 'no uid' }]))).toBeUndefined();
    expect(parseGrafanaRules({ status: 'success', data: { groups: [{ name: 'g', rules: {} }] } })).toBeUndefined();
  });

  it('parses optional fields and truncates at the cap', () => {
    const parsed = parseGrafanaRules(
      body([
        rule({
          health: 'error',
          lastError: 'boom',
          lastEvaluation: '2026-01-15T10:00:00Z',
          duration: 300,
          keepFiringFor: 60,
          folderUid: 'f',
          isPaused: true,
          labels: { severity: 'critical' },
          annotations: { summary: 's' },
          queriedDatasourceUIDs: ['ds', 1],
        }),
      ])
    );
    expect(parsed?.rules[0]).toMatchObject({
      uid: 'rule-1',
      health: 'error',
      lastError: 'boom',
      folderUid: 'f',
      isPaused: true,
      queriedDatasourceUIDs: ['ds'],
    });
    const tooMany = Array.from({ length: MAX_GRAFANA_RULES + 1 }, (_, index) => rule({ uid: `r${index}` }));
    expect(parseGrafanaRules(body(tooMany))?.truncated).toBe(true);
  });

  it('selects only runtime error rules and ignores paused rules', () => {
    expect(
      failingGrafanaRules([rule({ health: 'error' }), rule({ uid: 'paused', health: 'error', isPaused: true })])
    ).toHaveLength(1);
    expect(grafanaFailureId([rule({ uid: 'z', health: 'error' }), rule({ uid: 'a', health: 'error' })])).toBe('a,z');
    expect(grafanaRuleTitle(rule({ name: '' }))).toBe('rule-1');
    expect(grafanaRuleTitle(rule({ name: 'Named' }))).toBe('Named');
  });
});
