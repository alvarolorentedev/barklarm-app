import { describe, expect, it } from 'vitest';
import { isUnobserved, structuredObservation, validateDiagnosticMetadata } from './metadata';

describe('diagnostic metadata validation', () => {
  it('distinguishes unobserved context from derived evidence', () => {
    expect(isUnobserved({ observed: false })).toBe(true);
    expect(isUnobserved({ observed: false, derived: false })).toBe(true);
    expect(isUnobserved({ observed: false, derived: true })).toBe(false);
    expect(isUnobserved({ observed: true })).toBe(false);
    expect(isUnobserved(undefined)).toBe(false);
  });

  it('validates observation flags even without structured keys', () => {
    expect(validateDiagnosticMetadata({ observed: 'false' as never }).issues).toContain('observed_invalid');
    expect(validateDiagnosticMetadata({ derived: 'yes' as never }).issues).toContain('derived_invalid');
    expect(validateDiagnosticMetadata({ observed: false }).valid).toBe(true);
  });

  it('accepts a complete metric observation', () => {
    const metadata = {
      metric: 'http.server.duration',
      value: 1840,
      unit: 'ms',
      threshold: 1000,
      comparison: 'gt',
      aggregation: 'p95',
      window: '5m',
      resource: 'checkout-api',
      observed: true,
    };
    expect(validateDiagnosticMetadata(metadata)).toEqual({ valid: true, structured: true, issues: [] });
    expect(structuredObservation(metadata)).toMatchObject({
      metric: 'http.server.duration',
      value: 1840,
      threshold: 1000,
      comparison: 'gt',
      resource: 'checkout-api',
    });
  });

  it('treats ordinary context keys as non-structured', () => {
    expect(validateDiagnosticMetadata({ jobId: 12, conclusion: 'failure' })).toEqual({
      valid: true,
      structured: false,
      issues: [],
    });
  });

  it('rejects numeric strings, malformed thresholds and unknown operators', () => {
    expect(
      validateDiagnosticMetadata({ metric: 'cpu', value: '94', threshold: 80, comparison: 'gt' }).issues
    ).toContain('metric_value_invalid');
    expect(
      validateDiagnosticMetadata({ metric: 'cpu', value: 94, threshold: '80', comparison: 'gt' }).issues
    ).toContain('threshold_invalid');
    expect(
      validateDiagnosticMetadata({ metric: 'cpu', value: 94, threshold: 80, comparison: 'greater' }).issues
    ).toContain('comparison_invalid');
  });

  it('requires a threshold and comparison together', () => {
    expect(validateDiagnosticMetadata({ metric: 'cpu', value: 94, comparison: 'gt' }).issues).toContain(
      'comparison_without_threshold'
    );
    expect(validateDiagnosticMetadata({ metric: 'cpu', value: 94, threshold: 80 }).issues).toContain(
      'threshold_without_comparison'
    );
  });

  it('rejects missing names and infinite values', () => {
    expect(validateDiagnosticMetadata({ metric: '', value: 1 }).issues).toContain('metric_name_invalid');
    expect(validateDiagnosticMetadata({ metric: 'cpu', value: Number.POSITIVE_INFINITY }).issues).toContain(
      'metric_value_invalid'
    );
  });

  it('does not produce a structured observation from invalid input', () => {
    expect(structuredObservation({ metric: 'cpu', value: '94' })).toBeUndefined();
    expect(structuredObservation({ jobId: 1 })).toBeUndefined();
  });
});
