import { describe, expect, it } from 'vitest';
import { DiagnosticEvidence, EvidenceItem } from '../../types/Diagnostics';
import { assessAssembledContext, assessEvidence, canAnalyzeEvidence, hasDiagnosticSignal } from './evidence-policy';

const source = { url: 'https://source.example.test/record/1' };

function item(overrides: Partial<EvidenceItem> & Pick<EvidenceItem, 'id' | 'category' | 'content'>): EvidenceItem {
  return { title: overrides.id, source, ...overrides };
}

function evidence(overrides: Partial<DiagnosticEvidence> = {}): DiagnosticEvidence {
  return {
    schemaVersion: 2,
    observerId: 'observer',
    failureId: 'run:1',
    sourceType: 'githubAction',
    collectedAt: '2026-01-15T12:00:00.000Z',
    completeness: 'complete',
    summary: 'failed',
    items: [],
    limitations: [],
    ...overrides,
  };
}

describe('evidence policy', () => {
  it('requires meaningful content and provenance, not only a category', () => {
    expect(hasDiagnosticSignal(evidence())).toBe(false);
    expect(hasDiagnosticSignal(evidence({ items: [item({ id: 'error:1', category: 'error', content: '  ' })] }))).toBe(
      false
    );
    expect(
      hasDiagnosticSignal(
        evidence({
          items: [{ id: 'error:1', category: 'error', title: '', content: 'error TS2322: bad type' }],
        })
      )
    ).toBe(false);
    expect(
      hasDiagnosticSignal(evidence({ items: [item({ id: 'log:1', category: 'log', content: 'boom failure' })] }))
    ).toBe(true);
    expect(
      hasDiagnosticSignal(evidence({ items: [item({ id: 'job:1', category: 'job', content: 'failed job' })] }))
    ).toBe(false);
    expect(
      hasDiagnosticSignal(evidence({ items: [item({ id: 'metric:1', category: 'metric', content: '[REDACTED]' })] }))
    ).toBe(false);
  });

  it('rejects empty evidence and unavailable evidence without items', () => {
    expect(canAnalyzeEvidence(evidence())).toBe(false);
    expect(canAnalyzeEvidence(evidence({ completeness: 'unavailable' }))).toBe(false);
  });

  it('does not analyze unavailable evidence even when an item exists', () => {
    const signal = item({ id: 'error:1', category: 'error', content: 'error TS2322: bad type' });
    expect(canAnalyzeEvidence(evidence({ completeness: 'unavailable', items: [signal] }))).toBe(false);
    expect(canAnalyzeEvidence(evidence({ completeness: 'partial', items: [signal] }))).toBe(true);
  });

  it('treats a generic alert as limited, not a specific observation', () => {
    const assessment = assessEvidence(
      evidence({
        items: [
          item({
            id: 'alert:1',
            category: 'alert',
            content: 'Latency is above the configured threshold.',
          }),
        ],
      })
    );
    expect(assessment.strength).toBe('limited');
  });

  it('rejects an uninterpolated alert template even when it has a timestamp', () => {
    const assessment = assessEvidence(
      evidence({
        items: [
          item({
            id: 'alert:template',
            category: 'alert',
            content: '{{value}} exceeded {{threshold}} for {{service.name}}',
            timestamp: '2026-01-15T11:58:00.000Z',
          }),
        ],
      })
    );
    expect(assessment.strength).toBe('none');
    expect(assessment.reasons).toContain('unobserved_alert_template');
  });

  it('accepts meaningful non-Latin diagnostic text', () => {
    const assessment = assessEvidence(
      evidence({
        items: [
          item({
            id: 'log:1',
            category: 'log',
            content: 'データベース接続に失敗しました',
          }),
        ],
      })
    );
    expect(assessment.strength).toBe('limited');
    expect(assessment.signalItemIds).toEqual(['log:1']);
  });

  it('respects observed=false while preserving absent-flag compatibility', () => {
    const unobserved = item({
      id: 'error:unobserved',
      category: 'error',
      content: 'error TS2322: a concrete failure',
      metadata: { observed: false },
    });
    const observed = item({
      id: 'error:observed',
      category: 'error',
      content: 'authentication failed',
      metadata: { observed: true },
    });
    const absent = item({
      id: 'error:absent',
      category: 'error',
      content: 'authentication failed',
    });

    const unobservedResult = assessEvidence(evidence({ items: [unobserved] }));
    expect(unobservedResult.strength).toBe('none');
    expect(unobservedResult.reasons).toContain('unobserved');

    expect(assessEvidence(evidence({ items: [observed] })).strength).toBe('limited');
    expect(assessEvidence(evidence({ items: [absent] })).strength).toBe('limited');

    const mixed = assessEvidence(evidence({ items: [unobserved, observed] }));
    expect(mixed.strength).toBe('limited');
    expect(mixed.signalItemIds).toEqual(['error:observed']);

    const assembled = assessAssembledContext(
      [
        {
          id: 'error:unobserved',
          category: 'error',
          content: 'error TS2322: a concrete failure',
          metadata: { observed: false },
        },
        { id: 'error:observed', category: 'error', content: 'authentication failed', metadata: { observed: true } },
      ],
      evidence({ items: [unobserved, observed] })
    );
    expect(assembled.strength).toBe('limited');
    expect(assembled.signalItemIds).toEqual(['error:observed']);
  });

  it('rejects an invalid observation flag instead of treating it as absent', () => {
    const invalid = item({
      id: 'error:invalid-observed',
      category: 'error',
      content: 'error TS2322: a concrete failure',
      metadata: { observed: 'false' as never },
    });
    const assessment = assessEvidence(evidence({ items: [invalid] }));
    expect(assessment.strength).toBe('none');
    expect(assessment.reasons).toContain('invalid_metadata');
  });

  it('does not let observed=false bypass malformed structured metadata', () => {
    const malformed = item({
      id: 'metric:unobserved-malformed',
      category: 'metric',
      content: 'p95 latency 1840 ms',
      metadata: {
        metric: 'http.server.duration',
        value: '1840' as never,
        threshold: 1000,
        comparison: 'gt',
        observed: false,
      },
    });
    const assessment = assessEvidence(evidence({ items: [malformed] }));
    expect(assessment.strength).toBe('none');
    expect(assessment.reasons).toContain('invalid_structured_metadata');
  });

  it('allows a derived observation even when explicitly not directly observed', () => {
    const derived = item({
      id: 'metric:derived',
      category: 'metric',
      content: 'p95 latency 1840 ms; threshold 1000 ms',
      metadata: {
        metric: 'http.server.duration',
        value: 1840,
        unit: 'ms',
        threshold: 1000,
        comparison: 'gt',
        observed: false,
        derived: true,
      },
    });
    const assessment = assessEvidence(evidence({ items: [derived] }));
    expect(assessment.strength).toBe('rich');
    expect(assessment.signalItemIds).toEqual(['metric:derived']);
  });

  it('promotes a concrete failure marker to rich, not a healthy status', () => {
    const healthy = item({
      id: 'log:healthy',
      category: 'log',
      content: 'GET /health HTTP 200\nProcess completed with exit code 0',
    });
    expect(assessEvidence(evidence({ items: [healthy] })).strength).toBe('limited');

    const unhealthy = item({
      id: 'log:unhealthy',
      category: 'log',
      content: 'GET /health HTTP 503\nProcess completed with exit code 1',
    });
    expect(assessEvidence(evidence({ items: [unhealthy] })).strength).toBe('rich');
  });

  it('promotes an exception with a stack trace to rich evidence', () => {
    const assessment = assessEvidence(
      evidence({
        items: [
          item({ id: 'exception:1', category: 'exception', content: 'TypeError: cannot read property id' }),
          item({
            id: 'stack:1',
            category: 'stack',
            content: 'at checkout (src/cart.ts:42:11)\nat handler (src/api.ts:18:3)',
          }),
        ],
      })
    );
    expect(assessment.strength).toBe('rich');
    expect(assessment.signalItemIds).toEqual(['exception:1', 'stack:1']);
  });

  it('requires a valid structured metric observation for a metric signal', () => {
    const valid = item({
      id: 'metric:1',
      category: 'metric',
      content: 'p95 latency 1840 ms; threshold 1000 ms',
      metadata: {
        metric: 'http.server.duration',
        value: 1840,
        unit: 'ms',
        threshold: 1000,
        comparison: 'gt',
        resource: 'checkout-api',
      },
    });
    expect(assessEvidence(evidence({ items: [valid] })).strength).toBe('rich');

    const withoutThreshold = item({
      id: 'metric:2',
      category: 'metric',
      content: 'p95 latency 1840 ms',
      metadata: { metric: 'http.server.duration', value: 1840, unit: 'ms' },
    });
    expect(assessEvidence(evidence({ items: [withoutThreshold] })).strength).toBe('limited');

    const invalidValue = item({
      id: 'metric:3',
      category: 'metric',
      content: 'p95 latency high',
      metadata: { metric: 'http.server.duration', value: '1840', threshold: 1000, comparison: 'gt' },
    });
    expect(assessEvidence(evidence({ items: [invalidValue] })).strength).toBe('none');
  });

  it('rejects malformed comparison metadata as a diagnostic signal', () => {
    const malformed = item({
      id: 'metric:1',
      category: 'metric',
      content: 'CPU 94%',
      metadata: { metric: 'system.cpu', value: 94, threshold: 80, comparison: 'greater' },
    });
    const assessment = assessEvidence(evidence({ items: [malformed] }));
    expect(assessment.strength).toBe('none');
    expect(assessment.reasons).toContain('invalid_structured_metadata');
  });

  it('re-assesses the final assembled items, not the full envelope', () => {
    const full = evidence({
      items: [
        item({ id: 'error:1', category: 'error', content: 'error TS2322: bad type' }),
        item({ id: 'job:1', category: 'job', content: 'build failed' }),
      ],
    });
    expect(assessEvidence(full).strength).toBe('rich');
    const assembled = [
      {
        id: 'job:1',
        category: 'job' as const,
        content: 'build failed',
      },
    ];
    expect(assessAssembledContext(assembled, full).strength).toBe('none');
  });

  it('does not count an item that is absent from the current envelope', () => {
    const full = evidence({ items: [item({ id: 'job:1', category: 'job', content: 'build failed' })] });
    expect(
      assessAssembledContext([{ id: 'error:elsewhere', category: 'error', content: 'error TS2322: bad type' }], full)
        .strength
    ).toBe('none');
  });
});
