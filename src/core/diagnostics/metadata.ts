import { EvidenceMetadataValue } from '../../types/Diagnostics';

/**
 * Flat metadata is intentionally small. These keys are the shared diagnostic
 * conventions; integrations may add context keys, but only these are promoted
 * into model context and validated as a structured observation.
 */
export const DIAGNOSTIC_METADATA_KEYS = [
  'metric',
  'value',
  'unit',
  'threshold',
  'comparison',
  'aggregation',
  'window',
  'resource',
  'service',
  'environment',
  'observed',
  'derived',
  'provider',
  'provenance',
  'eventId',
  'issueId',
  'alertId',
  'ruleId',
  'release',
  'severity',
  'priority',
  'status',
] as const;

const STRUCTURED_KEYS = new Set(['metric', 'value', 'unit', 'threshold', 'comparison', 'aggregation', 'window']);

export const COMPARISON_OPERATORS = ['gt', 'gte', 'lt', 'lte', 'eq', 'neq', '>', '>=', '<', '<=', '==', '!='] as const;

export type DiagnosticMetadataIssue =
  | 'metadata_not_object'
  | 'metric_name_invalid'
  | 'metric_value_invalid'
  | 'threshold_invalid'
  | 'comparison_invalid'
  | 'comparison_without_threshold'
  | 'threshold_without_comparison'
  | 'unit_invalid'
  | 'aggregation_invalid'
  | 'window_invalid'
  | 'resource_invalid'
  | 'observed_invalid'
  | 'derived_invalid';

export type DiagnosticMetadataValidation = {
  /** True when a structured observation is present and internally consistent. */
  valid: boolean;
  /** True when any metric/condition field is present, valid or not. */
  structured: boolean;
  issues: DiagnosticMetadataIssue[];
};

type Metadata = Record<string, EvidenceMetadataValue> | undefined;

function nonEmptyString(value: EvidenceMetadataValue | undefined, max: number): boolean {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= max;
}

/**
 * A value must be a finite number. Numeric strings are deliberately rejected:
 * a provider that could not serialize a number did not establish an observation.
 */
function finiteNumber(value: EvidenceMetadataValue | undefined): boolean {
  return typeof value === 'number' && Number.isFinite(value);
}

export function validateDiagnosticMetadata(metadata: Metadata): DiagnosticMetadataValidation {
  if (metadata === undefined) return { valid: true, structured: false, issues: [] };
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return { valid: false, structured: false, issues: ['metadata_not_object'] };
  }

  const issues: DiagnosticMetadataIssue[] = [];
  const observed = metadata.observed;
  const derived = metadata.derived;
  if (observed !== undefined && typeof observed !== 'boolean') issues.push('observed_invalid');
  if (derived !== undefined && typeof derived !== 'boolean') issues.push('derived_invalid');

  const structured = Object.keys(metadata).some((key) => STRUCTURED_KEYS.has(key));
  if (!structured) return { valid: issues.length === 0, structured: false, issues };

  const metric = metadata.metric;
  const value = metadata.value;
  const threshold = metadata.threshold;
  const comparison = metadata.comparison;

  if (!nonEmptyString(metric, 64)) issues.push('metric_name_invalid');
  if (!finiteNumber(value)) issues.push('metric_value_invalid');

  if (threshold !== undefined && !finiteNumber(threshold)) issues.push('threshold_invalid');
  if (comparison !== undefined) {
    if (typeof comparison !== 'string' || !(COMPARISON_OPERATORS as readonly string[]).includes(comparison)) {
      issues.push('comparison_invalid');
    }
    if (threshold === undefined) issues.push('comparison_without_threshold');
  }
  if (threshold !== undefined && comparison === undefined) issues.push('threshold_without_comparison');

  if (metadata.unit !== undefined && !nonEmptyString(metadata.unit, 32)) issues.push('unit_invalid');
  if (metadata.aggregation !== undefined && !nonEmptyString(metadata.aggregation, 32)) {
    issues.push('aggregation_invalid');
  }
  if (metadata.window !== undefined && !nonEmptyString(metadata.window, 32)) issues.push('window_invalid');
  if (metadata.resource !== undefined && !nonEmptyString(metadata.resource, 200)) issues.push('resource_invalid');

  return { valid: issues.length === 0, structured: true, issues };
}

/**
 * `observed: false` marks contextual information unless the item is explicitly
 * derived from actual observations. Absence of the flag preserves compatibility
 * with sources such as GitHub that predate it.
 */
export function isUnobserved(metadata: Metadata): boolean {
  return metadata?.observed === false && metadata.derived !== true;
}

/**
 * A structured observation that passed validation. Used by the evidence policy,
 * which must not promote a malformed metric into a diagnostic signal.
 */
export function structuredObservation(metadata: Metadata):
  | {
      metric: string;
      value: number;
      unit?: string;
      threshold?: number;
      comparison?: string;
      aggregation?: string;
      window?: string;
      resource?: string;
    }
  | undefined {
  const validation = validateDiagnosticMetadata(metadata);
  if (!validation.structured || !validation.valid || !metadata) return undefined;
  const metric = metadata.metric;
  const value = metadata.value;
  if (typeof metric !== 'string' || typeof value !== 'number') return undefined;
  return {
    metric,
    value,
    ...(typeof metadata.unit === 'string' ? { unit: metadata.unit } : {}),
    ...(typeof metadata.threshold === 'number' ? { threshold: metadata.threshold } : {}),
    ...(typeof metadata.comparison === 'string' ? { comparison: metadata.comparison } : {}),
    ...(typeof metadata.aggregation === 'string' ? { aggregation: metadata.aggregation } : {}),
    ...(typeof metadata.window === 'string' ? { window: metadata.window } : {}),
    ...(typeof metadata.resource === 'string' ? { resource: metadata.resource } : {}),
  };
}
