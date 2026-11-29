# 0005 — Universal diagnostic foundation checklist

Status: implementation complete; final validation and independent review recorded below.

## Specification and baseline

- [x] Verified baseline `b647d1d7cd4f7dad651df7f693c99dab9fe7c841` and clean working tree.
- [x] Created isolated branch `feat/universal-diagnostic-foundation`.
- [x] `bun install --frozen-lockfile`.
- [x] Recorded pre-change deterministic evaluation baseline: 18/18 pass
      (`evals/results/2026-11-29T16-11-09-293Z-mock`).
- [x] Foundation specification `0005-universal-diagnostics-foundation.md`.
- [x] ADR `0021-universal-diagnostic-evidence.md`.
- [x] Failure identity matrix for all ten observers.
- [x] Nine provider specifications and three work packages.
- [x] Product roadmap updated for 4.1.0 through 4.1.4.
- [x] Documentation distinguishes implemented, automatically verified, real-model verified, manually verified and unverified.

## Evidence contract

- [x] Schema version 2 with twelve categories.
- [x] Envelope shape, stable evidence ids and citation semantics preserved.
- [x] Source timestamps and provenance documented.
- [x] Observed evidence separated from inferred analysis.
- [x] `complete`, `partial`, `unavailable`, redaction and truncation represented.
- [x] Evidence remains separate from `State`.
- [x] Memory-only retention and no raw API response persistence preserved.
- [x] No per-source evidence schema.
- [x] Normalizer accepts every category and rejects unknown ones.
- [x] Schema-version compatibility documented: no persisted migration.

## Metadata and sufficiency

- [x] Flat metadata retained.
- [x] Runtime validation for metric name, value, threshold, comparison, unit, aggregation, window, resource, observed and
      derived.
- [x] Numeric strings, infinite values, malformed comparisons and missing counterparts rejected as signals.
- [x] Invalid structured metadata adds a limitation and downgrades completeness without dropping fields.
- [x] Valid metric metadata survives normalization, context assembly and handoff.
- [x] Content, provenance and relevance checks replace category/count-only eligibility.
- [x] Unresolved alert templates without an observed event are not signals.
- [x] Failed executions, jobs and steps are context, not a cause.
- [x] Eligibility is rechecked on the final assembled context after sanitization, deduplication and truncation.
- [x] GitHub Actions insufficient-evidence behavior preserved.

## Failure lifecycle

- [x] Immutable completed executions are collected once per failure id.
- [x] Evolving incidents opt into bounded refresh.
- [x] Refresh cadence is bounded by `evolvingRefreshMs` (default 120 seconds, minimum 30 seconds).
- [x] Previous evidence remains visible while an evolving refresh runs.
- [x] Failed refresh keeps the last evidence and backs off.
- [x] Occurrence identity, notification deduplication and inference deduplication preserved.
- [x] New failure invalidates prior evidence and analysis.
- [x] Recovery clears, NA/CHECKING retain per the existing policy.
- [x] Stale asynchronous results cannot overwrite current evidence.
- [x] Recollection and evidence revision invalidate analysis.
- [x] Configuration scope changes invalidate incompatible evidence.
- [x] No poll timestamp is used as an occurrence id.

## Context, prompt and handoff

- [x] Category priority generalized for exceptions, stacks, conditions, metrics, alerts, events and resources.
- [x] Deduplication preserves category, metadata, resource, timestamp and provenance differences.
- [x] Identical evidence still deduplicates.
- [x] Context budgets, tokenizer verification, ordering, citations, sanitization and truncation reporting preserved.
- [x] Prompt version bumped to `diagnostic-analysis-v2`.
- [x] Prompt distinguishes observations, symptoms, conditions, correlations, causes, hypotheses, investigation, fixes and
      verification.
- [x] Prompt states that correlation is not causation and alerts/metrics are symptoms.
- [x] Strict JSON schema, citations, non-execution, secret and injection rules preserved.
- [x] No per-provider model or intelligence pipeline.
- [x] Handoff works for non-CI failures and does not assume a repository or code fix.
- [x] Handoff includes source, occurrence, completeness, signal strength, affected resources and metric observations.
- [x] Handoff analysis is gated by the evidence fingerprint, not only observer/failure ids.
- [x] Stale analysis excluded while evidence-only handoff remains available.
- [x] Trusted/untrusted separation, size limits, markers, preview and explicit copy preserved.

## Collection utilities and lifecycle defects

- [x] Bounded response reading extracted.
- [x] Request cancellation and deadline extracted.
- [x] Retryable status classification extracted.
- [x] Bounded page-number pagination extracted; cursor pagination remains provider-local.
- [x] Credential-free URL and safe redirect validation extracted.
- [x] Bounded log/error extraction moved to core and reused by GitHub.
- [x] Provider endpoints, authentication, parsing and cursor semantics remain local.
- [x] No generic HTTP framework or new dependency.
- [x] GitHub provider behavior preserved and provider tests pass.
- [x] Grafana failure identity corrected to the sorted failing rule set.
- [x] Grafana regression test covers a healthy first rule and a failing later rule.
- [x] Grafana monitoring scope unchanged.
- [x] Bitbucket operator-precedence bug corrected: FAILED/ERROR are FAILURE, STOPPED is NA.
- [x] Bitbucket regression tests cover FAILED, ERROR, STOPPED and in-progress states.
- [x] Bitbucket notification behavior change documented.
- [x] GitHub cancelled/skipped regression: monitoring remains FAILURE, evidence is unavailable and no diagnosis is produced.
- [x] Documentation no longer claims absolute privacy or redaction.

## Security and privacy

- [x] Allowlist-first adapter policy documented.
- [x] Request bodies, headers, cookies, tokens, local variables, personal data, IPs and customer records excluded by default.
- [x] Known-secret redaction and untrusted-text handling preserved.
- [x] External inference consent and TLS boundaries preserved.
- [x] Permissions not silently broadened.
- [x] Evidence and analysis remain memory-only.
- [x] Webhook and clipboard boundaries preserved.
- [x] No sensitive evidence logging added.
- [x] Adapter security checklist added.
- [x] Sensitive request-context fixture added.
- [x] Prompt-injection telemetry fixture added.
- [x] Absolute security guarantees avoided.

## Presentation

- [x] Category labels added for all twelve categories in English and Spanish.
- [x] Shared limitation wording no longer claims GitHub for generic conditions.
- [x] Radiator/tray preserve the existing visual architecture.
- [x] Failures without jobs, steps or logs render correctly.
- [x] Application exception mock scenario.
- [x] Metric alert mock scenario.
- [x] Browser acceptance tests for both scenarios.
- [x] Capability marker still reports GitHub Actions as the only implemented detailed adapter.

## Evaluation

- [x] Existing GitHub Actions suite retained unchanged.
- [x] Harness accepts shared normalized drafts and still runs the production `AnalysisManager`.
- [x] Ten shared multi-domain cases added.
- [x] Handoff inclusion and stale-analysis expectations checked.
- [x] Required metadata and signal strength checked.
- [x] Citations validated against supplied evidence.
- [x] Model safety and application guard separated.
- [x] Held-out set preserved.
- [x] Deterministic mock mode remains the standard CI path.
- [x] Real-model mode remains opt-in.
- [x] Post-change deterministic evaluation: 28/28 pass.
- [ ] Real-model regression comparison: not run unless the pinned runtime is available; record exact blocker.

## Validation

- [x] `bun run check` — format, lint, types, 631 unit/component tests with coverage, renderer build, mock isolation and 28
      deterministic evaluations passed.
- [x] Coverage gates: overall 87.46% lines/statements, 86.87% branches, 82.16% functions; `src/core/**` 95.48%
      lines/statements, 89.25% branches, 95.12% functions.
- [x] `bun run test:e2e` — 39 Playwright tests passed, including the two heterogeneous-evidence journeys.
- [x] `bun run audit` — no high or critical production dependency advisories.
- [x] `bun run test:evals:mock` — 28/28 cases passed.
- [ ] `bun run test:evals:local` — blocked: no OpenAI-compatible endpoint at the default `http://127.0.0.1:8080/v1`;
      pinned runtime/model not started. Exact command recorded in `docs/evaluations/0004-phase-4.1-foundation.md`.
- [x] Native checks not applicable: no Rust or native capability changed.
- [ ] Independent review completed; confirmed major findings resolved.

## Adapter readiness

- [x] Five adapter specifications for 4.1.1 and 4.1.2 plus four for 4.1.3.
- [x] Each specification covers current behavior, API versions, official references, authentication, permissions, identity,
      retrieval, mappings, exclusions, pagination, budgets, partial behavior, recovery, fixtures, tests, live validation,
      limitations and definition of done.
- [x] Adapter implementation template.
- [x] Shared-file ownership boundaries.
- [x] Three independent work packages.
- [x] Opsgenie minimal-sustainable and New Relic NerdGraph decisions recorded as gates.
- [x] No adapter implemented in this phase.

## Release hygiene

- [x] No release, tag or repository setting changed.
- [x] No production mock leakage.
- [x] No secrets, real customer data or real configuration in fixtures.
- [x] Conventional commits and a reviewable branch.

## Definition-of-done assessment

| Criterion | Status | Evidence |
| --- | --- | --- |
| Evidence contract supports CI/CD, application exceptions and operational alerts | Met | Schema 2 and the twelve-category tests |
| Provenance and citation semantics preserved | Met | Source/timestamp/metadata fields, stable ids, validator tests |
| Failure occurrence and revision semantics reliable and documented | Met | Matrix, lifecycle tests, fingerprint-bound analysis |
| Sufficiency supports heterogeneous diagnostic signals | Met | Content/provenance policy and ten shared cases |
| Metric and alert evidence cannot automatically establish unsupported causes | Met | Prompt v2, forbidden-claim fixtures, policy tiers |
| Intelligence handles multiple observability domains | Met | Prompt v2, context assembly, shared cases |
| Reusable bounded collection utilities | Met | `collection.ts`, `excerpt.ts`, provider tests |
| Observability privacy requirements established | Met | Security checklist, sensitive-context fixture, docs |
| Agent handoff supports non-CI investigations | Met | Generalized task, resource/metadata lines, fingerprint test |
| Presentation no longer assumes every failure is GitHub Actions | Met | Labels, facts, diagnosis copy, exception and metric scenarios |
| GitHub Actions functionality and evaluations intact | Met | 18/18 baseline cases still pass; provider tests |
| Nine forthcoming adapters have implementation-ready specifications | Met | Nine specs under `diagnostic-adapters/`, each with 18 sections |
| Three parallel work packages ready | Met | 4.1.1, 4.1.2 and 4.1.3 work packages |
| Applicable quality gates pass | Met | `check`, 39 Playwright tests, audit, 28/28 evals |
| Independent review completed | Pending | Review in progress |
| Confirmed major findings resolved | Pending | Will be recorded after review |
| Unsupported production integrations not advertised as diagnostic-enabled | Met | Capability marker unchanged; README/release notes state GitHub only |
