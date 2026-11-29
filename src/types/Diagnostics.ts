/**
 * Diagnostic evidence is deliberately separate from State. It describes what a
 * source reported about a failure; it is not operational status and not analysis.
 *
 * Every item is either reported by the source or deterministically derived from
 * it. Derived observations set `metadata.derived` and stay evidence, never a
 * cause. Interpretation belongs to DiagnosticAnalysis.
 */
export type DiagnosticCompleteness = 'complete' | 'partial' | 'unavailable';

/**
 * One envelope covers CI executions, application exceptions and operational
 * alerts. Categories describe the evidence, not the source product.
 */
export type EvidenceCategory =
  | 'execution'
  | 'job'
  | 'step'
  | 'error'
  | 'exception'
  | 'stack'
  | 'log'
  | 'alert'
  | 'condition'
  | 'metric'
  | 'event'
  | 'resource';

export type EvidenceSource = {
  url: string;
  label?: string;
};

export type EvidenceTruncation = {
  truncated: true;
  originalLength: number;
  returnedLength: number;
  reason: string;
};

export type EvidenceMetadataValue = string | number | boolean;

export type EvidenceItem = {
  /** Stable within one envelope so future analysis can cite it. */
  id: string;
  category: EvidenceCategory;
  title: string;
  content: string;
  source?: EvidenceSource;
  /** Source-reported time for this observation, not Barklarm's collection time. */
  timestamp?: string;
  /**
   * Flat, allowlisted observation fields. Metric conventions are validated by
   * core/diagnostics/metadata.ts; unknown keys are context, not a signal.
   */
  metadata?: Record<string, EvidenceMetadataValue>;
  truncation?: EvidenceTruncation;
};

export type DiagnosticEvidence = {
  schemaVersion: number;
  observerId: string;
  /**
   * Source event identity. It must change when the underlying occurrence
   * changes, not merely when a message changes. See the failure identity matrix.
   */
  failureId: string;
  sourceType: string;
  collectedAt: string;
  completeness: DiagnosticCompleteness;
  summary: string;
  items: EvidenceItem[];
  limitations: string[];
};

export type EvidenceDraft = {
  completeness: DiagnosticCompleteness;
  summary: string;
  items: EvidenceItem[];
  limitations: string[];
};

export type FailureReference = {
  observerId: string;
  sourceType: string;
  failureId: string;
  link: string;
};

export type DiagnosticLimits = {
  maxResponseBytes: number;
  maxJobPages: number;
  jobsPerPage: number;
  maxFailedJobs: number;
  maxLogRequests: number;
  maxItemChars: number;
  maxEvidenceChars: number;
  maxItems: number;
  requestTimeoutMs: number;
  collectionTimeoutMs: number;
  retryCount: number;
  concurrency: number;
  cacheMaxEntries: number;
  cacheTtlMs: number;
  /**
   * Bounded refresh cadence for evolving incidents (alerts, ongoing issues).
   * Completed executions stay immutable and ignore this value.
   */
  evolvingRefreshMs: number;
};

export type EvidenceCollectionOptions = {
  signal: AbortSignal;
  limits: DiagnosticLimits;
};

/**
 * Completed CI executions are immutable for one failure id. Alerts and ongoing
 * issues evolve under a stable occurrence id and opt into bounded refresh.
 */
export type DiagnosticRefreshPolicy = 'immutable' | 'evolving';

export interface DiagnosticProvider {
  readonly sourceType: string;
  /** Defaults to immutable so completed executions are never re-fetched. */
  readonly refreshPolicy?: DiagnosticRefreshPolicy;
  collectEvidence(failure: FailureReference, options: EvidenceCollectionOptions): Promise<EvidenceDraft>;
}

export type DiagnosticStatus =
  | 'unsupported'
  | 'disabled'
  | 'not_collected'
  | 'queued'
  | 'collecting'
  | 'available'
  | 'partial'
  | 'unavailable'
  | 'failed';

export type DiagnosticSnapshot = {
  status: DiagnosticStatus;
  evidence?: DiagnosticEvidence;
};
