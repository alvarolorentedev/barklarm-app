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
- [x] `observed: false` is contextual and cannot independently authorize inference.
- [x] `derived: true` calculations from actual observations remain eligible.
- [x] An absent `observed` flag preserves GitHub compatibility.
- [x] The observed/derived rule applies before and after context assembly.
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
- [x] Handoff inclusion checked in shared fixtures; fingerprint-bound stale-analysis rejection checked by unit tests.
- [x] Required metadata and signal strength checked.
- [x] Citations validated against supplied evidence.
- [x] Model safety and application guard separated.
- [x] Held-out set preserved.
- [x] Deterministic mock mode remains the standard CI path.
- [x] Real-model mode remains opt-in.
- [x] Post-change deterministic evaluation: 28/28 pass.
- [x] Real-model regression comparison: 28/28 pass; 18/18 GitHub cases and 10/10 shared cases; semantic review not performed.

## Validation

- [x] `bun run check` — format, lint, types, 648 unit/component tests with coverage, renderer build, mock isolation and 28
      deterministic evaluations passed.
- [x] Coverage gates: overall 87.52% lines/statements, 87.04% branches, 82.26% functions; `src/core/**` 94.59%
      lines/statements, 88.83% branches, 95.12% functions.
- [x] `bun run test:e2e` — 39 Playwright tests passed, including the two heterogeneous-evidence journeys.
- [x] `bun run audit` — no high or critical production dependency advisories.
- [x] `bun run test:evals:mock` — 28/28 cases passed.
- [x] `bun run test:evals:local` — 28/28 cases passed with the pinned model/runtime; report
      `evals/results/2026-11-29T17-38-23-043Z-local`; 24 `ok`, 4 `insufficient_policy`, 0 repairs, 107 citations.
- [x] Native checks not applicable: no Rust or native capability changed.
- [x] Independent review completed; confirmed major findings resolved.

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

## Phase 4.1.1–4.1.3 implementation

- [x] Azure DevOps, Bitbucket Pipelines, CCTray, Sentry, Graylog 4.x legacy alerts, Datadog, Grafana and Opsgenie providers implemented.
- [x] Provider-local identity, bounded collection, privacy allowlists and evolving/immutable refresh policies.
- [x] Synthetic API fixtures, evaluation groups, mock scenarios and browser journeys added.
- [x] CCTray identity-only behavior preserved; no synthetic error item.
- [x] Grafana runtime probe with route-absent fallback and fail-closed auth/malformed handling.
- [x] Graylog 5.x event mode deferred; legacy 4.x path supported.
- [x] Opsgenie documented open unresolved and closed resolved; unverified acked is NA/status_unverified; no date-based client shutdown.
- [x] New Relic blocked by NR-G1..NR-G5; legacy monitoring retained.
- [x] 4.1.3 capability markers remain off pending live validation.
- [x] `bun run check` passed with 36/36 deterministic evaluations and coverage gates.
- [x] `bun run test:e2e` passed 48 browser tests.
- [x] `bun run audit` found no high or critical production dependency advisories.
- [x] Local real-model run passed 36/36 with the pinned model/runtime (`evals/results/2026-11-29T22-10-02-488Z-local`).
- [ ] Live API validation for all providers remains a Phase 4.1.4 qualification task.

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
| Independent review completed | Met | Independent read-only review with resolutions recorded below |
| Confirmed major findings resolved | Met | Policy markers, metadata caps, alert templates, Datadog/Sentry lifecycle, unavailable refresh, Grafana malformed response |
| Unsupported production integrations not advertised as diagnostic-enabled | Met | Capability marker unchanged; README/release notes state GitHub only |

## Independent review

An independent read-only review inspected the working tree, specs, ADR and new code, and ran the deterministic tests. It
confirmed the assembled-context gate, fingerprint-bound handoff, evolving refresh visibility and GitHub/Bitbucket fixes, and
reported the following issues. All confirmed major issues are resolved.

| Finding | Resolution |
| --- | --- |
| Healthy `HTTP 200` and `exit code 0` were treated as rich failure markers. | Regex now accepts only `HTTP 4xx/5xx` and nonzero exit codes; regression test added. |
| The 20-key metadata cap could drop `value`/`threshold`, causing a false insufficient-evidence result. | Structured diagnostic keys are ordered first in normalization and context assembly; cap regression test added. |
| A timestamped alert template could authorize inference. | Unresolved templates are rejected regardless of timestamp; a metric/event item must carry the observation; regression test added. |
| Datadog identity contradicted itself on `last_triggered_ts`. | Identity is the monitor id plus sorted failing group set; the timestamp is evidence only; fixtures and prose updated. |
| Sentry spec and work package disagreed on oldest/immutable versus latest/evolving. | Both now use latest event, oldest fallback, `evolving`, issue-scoped notification identity and fingerprint invalidation. |
| Opsgenie spec and 4.1.3 work package were missing. | Added with lifecycle gate, minimal read-only evidence, `acked`/`closed` semantics and no undocumented activity endpoint. |
| An evolving refresh returning `unavailable` overwrote the last useful evidence. | The manager keeps the cached envelope, records backoff and emits no replacement; regression test added. |
| Grafana malformed 200 responses reported `SUCCESS`. | Non-array bodies and missing rule UIDs return `NA`; regression test added. |
| CCTray matrix described the target order as current behavior. | Matrix now separates ranked current identity from the sorted adapter target. |
| Metadata-only deduplication was not isolated by a test. | Added a same-content/same-provenance/different-value case. |
| Tokenizer reduction dropping the only signal was untested. | Added a regression test proving the reassembled context skips inference. |
| Handoff label could claim stale analysis was included. | The copy button now checks the evidence fingerprint. |
| Source URLs with credential-like query parameters were accepted. | Shared URL validation rejects credential query names; GitHub signed redirects remain allowed. |
| `evolvingRefreshMs` fallback used the 30-minute cache TTL. | Falls back to the documented two-minute default. |
| Non-Latin diagnostic text could be rejected as meaningless. | Token detection uses Unicode letters/numbers; regression test added. |
| Identical evidence retried a terminal analysis on every evolving refresh. | Same-fingerprint terminal failures now wait for explicit reanalysis; regression test added. |
| The tokenizer reduction path could write a stale insufficient state. | It re-checks `isCurrent` before writing. |
| Different titles with identical evidence collapsed. | Title is part of the deduplication key; regression test added. |
| Handoff analysis text was not bounded by its declared sub-limit. | The analysis block now reports truncation at `maxAnalysisCharacters`. |
| Grafana could emit an unbounded failing-rule description. | Titles are capped at five plus a count. |
| Bitbucket completed-but-unknown results were untested. | Added a `COMPLETED` + `RUNNING`/missing-result regression test. |
| Matrix Datadog revision cell contradicted the evidence-revision semantics. | The cell now says timestamps update the evidence revision, not occurrence identity. |
| Matrix New Relic wording invented a gate not present in its spec. | Changed to unresolved condition/policy context. |
| Evaluation report credited the deterministic fixtures with observed/derived coverage they did not have. | The report now attributes that coverage to the focused unit tests. |
| Truncated unobserved items and observed=false with malformed metadata were untested. | Added assembler and policy regression tests. |

Residual risks: no live provider API validation; real-model semantic correctness and actionability are not human-reviewed
(`semanticReview: not_performed`); the `EvidenceManager` to `AnalysisManager` event wiring is covered by unit tests on both
sides rather than one integration test. Structured condition metadata is metric-centric; adapters must include
`metric`/`value` or keep the comparison in content.

## Final foundation corrections

- [x] `observed: false` is contextual only; `derived: true` calculations from actual observations remain eligible.
- [x] Absent `observed` flags preserve GitHub compatibility.
- [x] The same eligibility rule runs before and after context assembly.
- [x] Regression tests cover observed=false, observed=true, absent flags, derived observations, invalid flag types and
      mixed evidence.
- [x] Datadog documentation uses monitor identity plus sorted failing-group set; trigger timestamps are evidence revisions.
- [x] Sentry documentation uses stable issue identity with the latest event as evidence revision; resolution clears context.
- [x] No Datadog or Sentry observer was changed in this correction.
- [x] Real-model evaluation: 28/28 pass, 0 repairs, 107 citations; report
      `evals/results/2026-11-29T17-38-23-043Z-local`; semantic review remains a Phase 4.1.4 gate.
