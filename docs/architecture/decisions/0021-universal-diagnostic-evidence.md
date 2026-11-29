# 0021 — Universal diagnostic evidence and lifecycle

Status: accepted (Phase 4.1.0)

## Context

The Phase 1 evidence contract was built for GitHub Actions. It has five CI categories, a GitHub-only metadata allowlist, a
content-only deduplicator and an eligibility policy that recognizes only non-empty error or log items. The evidence manager also
assumes every failure is an immutable completed execution.

Phase 4.1 extends detailed diagnostics to application exceptions and operational alerts. Without a shared contract, each adapter
would invent its own evidence shape, identity rule and eligibility heuristic. Without a bounded refresh policy, an ongoing
incident would stay permanently stale because the failure id did not change.

## Decision

1. Widen `EvidenceCategory` to execution, job, step, error, exception, stack, log, alert, condition, metric, event and resource.
   Bump `schemaVersion` to 2. Keep one envelope shape; do not create per-source schemas.
2. Keep flat metadata and validate the structured metric/condition convention at runtime. Reject malformed observations as
   signals without discarding the fields.
3. Replace category/count-only eligibility with content, provenance and relevance checks. Recheck the final assembled context
   because sanitization, deduplication and truncation can remove the only signal.
4. Keep `failureId` as the occurrence identity. Add `DiagnosticProvider.refreshPolicy` with `immutable` default and `evolving`
   opt-in. The manager owns a bounded refresh cadence, keeps the last evidence visible, backs off after failure and preserves
   notification/inference deduplication by failure id and evidence fingerprint.
5. Deduplicate evidence by category, content, metadata, timestamp, provenance and truncation reason. Identical text is not
   automatically identical evidence.
6. Bind handoff analysis to the current evidence fingerprint in addition to observer and failure ids.
7. Keep the existing lifecycle architecture, retention, sanitization, cancellation, budgets and boundaries. No new registry,
   HTTP framework, dependency, model or provider pipeline.

## Consequences

- GitHub Actions keeps its failure ids, evidence ids, coverage and deterministic evaluation behavior.
- A completed execution is still fetched once per failure id. An evolving incident refreshes at most every two minutes by
  default, within the existing cache TTL and concurrency limits.
- Schema version 2 only affects in-memory envelopes. There is no persisted data migration; old in-memory envelopes disappear on
  restart and are re-collected.
- A malformed metric lowers completeness and cannot trigger inference on its own. Valid metric metadata survives normalization,
  context assembly and handoff.
- `observed: false` is contextual and cannot independently authorize inference; `derived: true` calculations from actual
  observations remain eligible. The same rule runs before and after assembly.
- A revised evidence fingerprint hides stale analysis but does not block evidence-only handoff.
- Adapters must declare their refresh policy and occurrence identity; they cannot rely on poll timestamps or array position.
- The sanitizer remains a safety net, not a proof. Absolute privacy claims are not supported.

## Alternatives considered

- Per-domain evidence types: rejected because it fragments citations, presentation and the evaluation harness.
- A typed `Metric` object: rejected for this phase because flat metadata plus runtime validation covers the adapters without
  touching five contracts and the mock runtime.
- Generic pagination/HTTP framework: rejected because cursor semantics, authentication and status mapping differ per provider.
- Refresh every evolving incident on every poll: rejected as a collection and inference storm.
- Fingerprint-only analysis identity: rejected because observer and failure ids are still required for isolation and recovery.
