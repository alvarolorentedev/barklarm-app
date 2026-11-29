import { DiagnosticEvidence, EvidenceCategory, EvidenceItem, EvidenceMetadataValue } from '../../types/Diagnostics';
import { isUnobserved, structuredObservation, validateDiagnosticMetadata } from '../diagnostics/metadata';

export type EvidenceStrength = 'none' | 'limited' | 'rich';

export type EvidenceAssessment = {
  strength: EvidenceStrength;
  signalItemIds: string[];
  reasons: string[];
};

type PolicyItem = {
  id: string;
  category: EvidenceCategory;
  content: string;
  metadata?: Record<string, EvidenceMetadataValue>;
  timestamp?: string;
};

export type AssembledPolicyItem = PolicyItem;

const SIGNAL_CATEGORIES = new Set<EvidenceCategory>([
  'error',
  'exception',
  'stack',
  'log',
  'alert',
  'condition',
  'metric',
]);

/** Strong markers that identify a concrete failure observation, not a template. */
const SPECIFIC_ERROR_MARKERS = [
  /(?:^|\n)\s*at\s+[\w.$<>]+\([^)]*:\d+\)/,
  /\b[A-Z][A-Za-z0-9_.]*(?:Exception|Error)\b/,
  /\bexit(?:ed)?\s+(?:code|status)\s+-?[1-9]\d*\b/i,
  /\bHTTP\s+[45]\d{2}\b/i,
  /\b(?:TS|CS|E|GO|C)\d{3,}\b/,
  /\b(?:OOMKilled|OutOfMemoryError|SegmentationFault|panic:)\b/i,
];

const PLACEHOLDER =
  /\[(?:redacted|redacted private key|untrusted command redacted|truncated|reserved marker removed)\]/gi;
const PLACEHOLDER_ONLY =
  /^\[(?:redacted|redacted private key|untrusted command redacted|truncated|reserved marker removed)\]$/i;

function meaningfulContent(content: string): boolean {
  const text = String(content ?? '').trim();
  if (text.length < 4) return false;
  if (PLACEHOLDER_ONLY.test(text)) return false;
  const stripped = text.replace(PLACEHOLDER, '').trim();
  if (!stripped) return false;
  // Require at least one real token. Punctuation, whitespace and redaction
  // markers alone are not an observation.
  return /[\p{L}\p{N}][\p{L}\p{N}_.:/#@-]{2,}/u.test(stripped);
}

function conditionHasComparison(content: string): boolean {
  return /(?:>=|<=|==|!=|>|<|\b(?:above|below|greater than|less than)\b).{0,80}\d/i.test(content);
}

function specificObservation(item: PolicyItem): boolean {
  if (item.category === 'exception' || item.category === 'stack') return true;
  if (item.category === 'metric') {
    const observation = structuredObservation(item.metadata);
    return Boolean(observation && observation.threshold !== undefined && observation.comparison !== undefined);
  }
  if (item.category === 'condition') {
    const observation = structuredObservation(item.metadata);
    if (observation && observation.threshold !== undefined && observation.comparison !== undefined) return true;
    return conditionHasComparison(item.content);
  }
  // A generic alert description may be a static template. It is a signal but
  // cannot, by itself, qualify as a specific observation.
  if (item.category === 'alert') return false;
  if (item.category === 'error' || item.category === 'log') {
    return SPECIFIC_ERROR_MARKERS.some((pattern) => pattern.test(item.content));
  }
  return false;
}

type ItemEvaluation = {
  signal: boolean;
  specific: boolean;
  reason: string;
};

function evaluateItem(item: PolicyItem, provenance: boolean): ItemEvaluation {
  if (!SIGNAL_CATEGORIES.has(item.category)) {
    return { signal: false, specific: false, reason: 'context_only' };
  }
  if (!meaningfulContent(item.content)) {
    return { signal: false, specific: false, reason: 'content_not_meaningful' };
  }
  if (item.category === 'alert' && /\{\{[^}]+\}\}/.test(item.content)) {
    // An unresolved template is not an observed event even when the source
    // also returned a record timestamp. A metric/event item must carry the
    // observation.
    return { signal: false, specific: false, reason: 'unobserved_alert_template' };
  }
  const metadataValidation = validateDiagnosticMetadata(item.metadata);
  if (!metadataValidation.valid) {
    return {
      signal: false,
      specific: false,
      reason: metadataValidation.structured ? 'invalid_structured_metadata' : 'invalid_metadata',
    };
  }
  if (isUnobserved(item.metadata)) {
    // Contextual only. A derived calculation can still be evidence, which is
    // why the helper exempts `derived: true`.
    return { signal: false, specific: false, reason: 'unobserved' };
  }
  if (!provenance) {
    return { signal: false, specific: false, reason: 'missing_provenance' };
  }
  return { signal: true, specific: specificObservation(item), reason: 'observed_signal' };
}

function assess(items: PolicyItem[], provenanceFor: (item: PolicyItem) => boolean): EvidenceAssessment {
  const signalItemIds: string[] = [];
  const reasons = new Set<string>();
  let specific = false;
  for (const item of items) {
    const evaluation = evaluateItem(item, provenanceFor(item));
    if (evaluation.signal) {
      signalItemIds.push(item.id);
      if (evaluation.specific) specific = true;
    } else {
      reasons.add(evaluation.reason);
    }
  }
  const strength: EvidenceStrength = specific ? 'rich' : signalItemIds.length > 0 ? 'limited' : 'none';
  if (signalItemIds.length === 0 && reasons.size === 0) reasons.add('no_diagnostic_items');
  return { strength, signalItemIds, reasons: Array.from(reasons).slice(0, 12) };
}

function itemProvenance(item: EvidenceItem): boolean {
  const provenance = item.metadata?.provenance;
  return Boolean(
    item.source?.url || item.metadata?.provider || (typeof provenance === 'string' && provenance.length > 0)
  );
}

/**
 * Assesses the full envelope before assembly. This is a cheap gate; the final
 * gate must use assessAssembledContext because sanitization, deduplication and
 * truncation can remove the only meaningful signal.
 */
export function assessEvidence(evidence: DiagnosticEvidence): EvidenceAssessment {
  return assess(evidence.items || [], itemProvenance);
}

/**
 * Re-assesses the exact items that will reach the model. Provenance is taken
 * from the original envelope by id so source URLs are not added to the prompt.
 */
export function assessAssembledContext(items: AssembledPolicyItem[], evidence: DiagnosticEvidence): EvidenceAssessment {
  const original = new Map((evidence.items || []).map((item) => [item.id, item]));
  return assess(
    items.filter((item) => original.has(item.id)),
    (item) => {
      const source = original.get(item.id);
      return Boolean(source && itemProvenance(source));
    }
  );
}

/**
 * A failed execution, job or generic alert without meaningful, sourced
 * diagnostic content cannot support a diagnosis. Avoiding inference here is
 * both cheaper and more honest than asking a model to guess.
 */
export function hasDiagnosticSignal(evidence: DiagnosticEvidence): boolean {
  return assessEvidence(evidence).strength !== 'none';
}

export function canAnalyzeEvidence(evidence: DiagnosticEvidence): boolean {
  return evidence.completeness !== 'unavailable' && hasDiagnosticSignal(evidence);
}
