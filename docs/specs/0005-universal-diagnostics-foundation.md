# 0005 — Universal diagnostic foundation

## Status

Implemented on `main` for Phase 4.1.0. Phase 4.1.1, 4.1.2 and 4.1.3 adapters are implemented for Azure DevOps,
Bitbucket Pipelines, CCTray, Sentry, Graylog 4.x legacy alerts, Datadog, Grafana and Opsgenie. New Relic remains blocked by
NR-G1..NR-G5 and Graylog 5.x event mode is deferred. Native interactive qualification and live provider API validation
remain out of scope; see [the support matrix](diagnostic-adapters/support-matrix.md).

## Problem

Barklarm 4.0 reports operational status for ten integrations, but only GitHub Actions can collect detailed diagnostic
evidence, produce a validated diagnosis and build a coding-agent handoff. The existing contracts are CI-shaped:

- `EvidenceCategory` has five categories: execution, job, step, error, log.
- `evidence-policy` recognizes only non-empty `error` and `log` items.
- Context metadata is allowlisted for GitHub fields; metric and threshold metadata would be dropped.
- The handoff task assumes a software failure in a repository.
- The evaluation harness is hardwired to the GitHub provider.
- The evidence manager treats every failure as an immutable completed execution.

Adding nine adapters without generalizing these contracts would force a second architecture, duplicate evidence schemas and
provider-specific intelligence pipelines. Phase 4.1.0 removes that risk and leaves the adapters independently implementable.

## Goals

- One evidence contract for CI/CD executions, application exceptions and operational alerts.
- Stable provenance, citation and failure-occurrence semantics.
- Content- and provenance-aware evidence sufficiency, rechecked on the final assembled context.
- A bounded refresh policy for evolving incidents without losing occurrence or notification identity.
- Metadata-aware deduplication and runtime validation of structured observations.
- A general diagnostic prompt and a handoff that does not assume a repository or a code fix.
- Reusable bounded collection helpers without a generic HTTP framework.
- Observability-specific privacy rules and representative regression fixtures.
- Nine implementation-ready adapter specifications and three independent work packages.
- GitHub Actions behavior and deterministic evaluations preserved.

## Non-goals

- Nine production diagnostic adapters.
- New monitoring integrations, cross-source correlation, incident history or autonomous remediation.
- A new inference model, runtime, provider boundary or per-provider intelligence pipeline.
- A generic HTTP client, retry framework or plugin registry.
- Persistent raw API responses, hosted services, accounts or telemetry.
- A UI redesign, marketing changes, release publication or repository settings changes.
- FlowGraph monitoring or a FlowGraph improvement project.

## Evidence contract

Schema version 2 widens the category union. The envelope shape is unchanged. Nothing is persisted, so there is no migration:
in-memory v1 envelopes disappear on restart and are re-collected under the new version. Analysis caches are ephemeral and keyed
by the fingerprint, which includes the schema version.

| Category | Use |
| --- | --- |
| `execution` | Pipeline run, deployment or workflow execution |
| `job` | Build job, stage or pipeline job |
| `step` | Task or execution step |
| `error` | Source-reported error text |
| `exception` | Exception type and message |
| `stack` | Relevant application stack frames |
| `log` | Bounded log excerpt |
| `alert` | Triggered monitoring alert |
| `condition` | Threshold or evaluation condition |
| `metric` | Observed value, unit and threshold |
| `event` | Relevant occurrence or state transition |
| `resource` | Affected service, component or entity |

Every item has a stable id, category, title, sanitized content, optional credential-free source URL/label, optional source
timestamp and optional flat metadata. Derived values set `metadata.derived: true`; interpretation belongs to
`DiagnosticAnalysis`, never to an evidence item.

### Provenance and revision

- `DiagnosticEvidence.observerId` is the persistent configuration id.
- `sourceType` is the integration.
- `failureId` is the occurrence identity, not the message or poll time.
- `collectedAt` is Barklarm's clock; item `timestamp` is the source's time.
- The evidence fingerprint is a deterministic hash of the envelope content, excluding source links and collection time. It is the
  analysis cache and handoff identity.
- Recollection under the same failure id still invalidates stale analysis through the fingerprint.

### Partial, unavailable, redacted and truncated

- `complete` means collection coverage for the requested occurrence, not certainty about a cause.
- `partial` covers inaccessible components, truncation, redaction or a malformed structured observation.
- `unavailable` means no usable envelope; items must be empty.
- Truncation records original and returned lengths and a machine-readable reason.
- Redaction adds `content_redacted`; configured credential values are removed exactly, and recognizable patterns are removed
  as a safety net.
- The normalizer rejects unknown categories and invalid ids rather than passing them through.

## Metadata conventions

Flat metadata is kept for compatibility and bounded size. The core validates the structured convention at runtime:

| Key | Rule |
| --- | --- |
| `metric` | Non-empty string, at most 64 characters |
| `value` | Finite JSON number |
| `threshold` | Finite JSON number |
| `comparison` | `gt`, `gte`, `lt`, `lte`, `eq`, `neq`, `>`, `>=`, `<`, `<=`, `==`, `!=` |
| `unit`, `aggregation`, `window` | Bounded non-empty strings |
| `resource` | Bounded non-empty string |
| `observed`, `derived` | Boolean |
| `provider`, `provenance` | Bounded provenance strings |
| `eventId`, `issueId`, `alertId`, `ruleId`, `release`, `severity`, `priority`, `status` | Bounded context |

Numeric strings are not coerced. A structured item with an invalid value, threshold, operator or missing counterpart is marked
`invalid_diagnostic_metadata`, downgrades the envelope to `partial`, and cannot count as a diagnostic signal. The fields remain
visible for inspection. Valid metadata survives normalization, the context metadata allowlist and the handoff observation line.
Structured condition metadata is metric-centric: include `metric`, `value`, `threshold` and `comparison`, or keep the
threshold comparison in content-only form.

`observed: false` marks contextual information. It cannot independently authorize inference or be counted as an observed
diagnostic signal, but it remains available to the model as context when another item authorizes analysis. `derived: true`
marks a calculation from actual observations and remains eligible even when `observed: false`; a derivation is not the same
as an unobserved claim. An absent `observed` flag preserves compatibility with GitHub evidence. The same rule runs before
and after context assembly.

## Capability model

No registry or marketplace is introduced. The six capability dimensions are derived:

1. Operational monitoring: every observer implements `getState`.
2. Registered diagnostic provider: `getDiagnosticProvider()` returns a provider.
3. Potential depth: the provider specification's declared evidence categories and the source's permissions.
4. Available depth: the current `DiagnosticSnapshot` status and completeness.
5. Intelligence eligibility: the assembled-context policy is not `none` and completeness is not `unavailable`.
6. Handoff eligibility: `buildAgentHandoff` returns a bounded prompt with current evidence identity.

A rich provider can return partial or unavailable evidence for one occurrence; depth is never a guaranteed permanent capability.
Production integrations without a provider continue to report `unsupported`.

Presentation uses a static capability marker, `DiagnosticCapability = 'none' | 'identity' | 'detailed'`. `detailed` is the
only level that displays the "Detailed diagnosis" badge. 4.1.0 shipped GitHub Actions as the only detailed entry; 4.1.1
and 4.1.2 add Azure DevOps, Bitbucket, Sentry and Graylog, CCTray is identity-only, and the 4.1.3 markers remain off until
their live-validation gates close.

| Source | Monitoring | Registered provider (4.1.0) | Potential depth | Intelligence | Handoff |
| --- | --- | --- | --- | --- | --- |
| GitHub Actions | Yes | Yes, detailed | Execution, job, step, error, log | Eligible when a collected signal survives assembly | Yes |
| Azure DevOps | Yes | Yes, detailed | Execution, job, step, error, log | Eligible with a task issue or error excerpt | Yes |
| Bitbucket Pipelines | Yes | Yes, detailed | Execution, step, error, log | Eligible with a state error or error log excerpt | Yes |
| CCTray | Yes | Yes, identity-only | Execution identity only | No: no diagnostic signal | Evidence-only |
| Datadog | Yes | Yes, detailed (marker off pending live validation) | Alert, condition, event, resource; evaluated value unavailable | Eligible from a condition or event context | Yes |
| Sentry | Yes | Yes, detailed | Exception, stack, event, resource | Eligible with an exception or stack | Yes |
| Graylog | Yes | Yes, detailed for 4.x legacy alerts | Alert, condition, bounded log | Eligible with a condition or log excerpt | Yes |
| New Relic | Yes | No, blocked | Alert/issue, entity/activity; condition context unresolved | No | No |
| Opsgenie | Yes | Yes, limited (marker off pending live validation) | Alert, event/activity, resource | Eligible as limited alert context | Yes |
| Grafana | Yes | Yes, detailed (marker off pending live validation) | Alert, condition, error, resource within execution-error scope | Eligible with a runtime `lastError` | Yes |

"Potential depth" is an adapter target, not a promise: permissions, retention and source data can reduce it to partial or
unavailable for a particular occurrence.

## Evidence sufficiency

The policy does not count categories or items. It evaluates each item's content, provenance, structured metadata and relevance:

- Content must contain a real token, not whitespace, punctuation or redaction markers.
- The item must have provenance: a source URL, a provider value or an explicit provenance value.
- An alert with unresolved `{{...}}` template placeholders is not an observed event, even when the record has a
  timestamp; a metric, event or rendered message must carry the observation.
- A metric or condition with malformed structured metadata is not a signal.
- An item explicitly marked `observed: false` is context only and does not count as a signal; a `derived: true`
  calculation from actual observations remains eligible.
- A failed execution, job or step is context, not a cause.
- An alert or metric is a symptom, not a proven cause.
- An exception with a stack trace identifies a location, not necessarily the cause.

Tiers are deterministic:

- `none`: no valid signal; inference is skipped.
- `limited`: a valid signal without a concrete observation marker.
- `rich`: at least one concrete observation marker, such as an exception, a stack frame, a compiler/HTTP/exit code, or a metric
  with a valid threshold and comparison.

The full envelope is a cheap pre-check. The final gate runs on the assembled payload after sanitization, metadata filtering,
deduplication and truncation. If budgeting removes the only meaningful signal, `AnalysisManager` reports
`insufficient_evidence` and does not call the model.

## Failure lifecycle

The evidence manager keeps one current failure per observer. Its key is still `observerId + scope + failureId`.

- New failure id: abort pending work, clear cache, collect the new occurrence.
- Repeated polling, same failure id, immutable provider: no collection.
- Repeated polling, same failure id, evolving provider: collect at most every `evolvingRefreshMs` (default 120 seconds, minimum
  30 seconds). Keep the previous evidence visible while refreshing. Back off after a failure.
- Success: clear evidence and analysis.
- NA/CHECKING: retain the last failure until a real resolution or a new occurrence.
- Stale asynchronous result: rejected by the existing key, generation and failure-id checks.
- Scope change, observer removal, disable and shutdown: abort or discard pending work.
- Recollection: explicit user action; clears evidence and analysis first.
- Fingerprint change: new analysis key; old analysis is not shown or handed off.

The full per-provider audit is in
[failure-identity-matrix.md](diagnostic-adapters/failure-identity-matrix.md). API-dependent occurrence improvements belong to the
matching adapter package.

## Context assembly and prompting

Context priority is exception, stack, error, condition, metric, alert, log, step, job, execution, event, resource. Logs still
come before generic execution metadata. The existing budgets, tokenizer verification, deterministic ordering, citation ids,
sanitization, truncation reporting and output limits are unchanged.

Deduplication uses category, normalized content, structured metadata, timestamp, provenance and truncation reason. Identical text
with a different category, value, resource, timestamp or source is distinct evidence. Identical evidence items still collapse.

Prompt version `diagnostic-analysis-v2` requires the model to distinguish observed facts, symptoms, triggering conditions,
correlations, supported causes, hypotheses, investigation, potential fixes and verification. It states that correlation is not
causation and that alerts or metrics describe symptoms. It preserves the JSON schema, citation validation, non-execution rules,
secret protection and prompt-injection rules. No model or provider default changed.

## Collection utilities

`src/core/diagnostics/collection.ts` provides:

- bounded response reading and response-size enforcement;
- per-request deadline and caller cancellation;
- retryable-status classification (408, 429, 5xx);
- credential-free HTTP(S) URL validation and safe redirect validation;
- bounded page-number pagination (cursor pagination stays provider-local);
- evidence line/content composition.

`src/core/diagnostics/excerpt.ts` provides the deterministic bounded log/error extractor previously owned by GitHub. Provider
endpoints, authentication, status mapping, parsing, cursor pagination and source-specific retry decisions stay in the extension.
There is no generic HTTP framework.

## Security and privacy

Application and infrastructure telemetry can contain more than CI logs. The shared policy is allowlist-first:

- Never serialize a complete API response.
- Exclude request bodies, authorization headers, cookies, session tokens, local variables, user identifiers, emails, IP
  addresses, customer records and arbitrary details maps.
- Retrieve only bounded, relevant excerpts.
- Keep known-secret redaction; do not claim it proves removal.
- Treat all source text as untrusted. Reserved handoff markers are neutralized.
- Keep evidence and analysis memory-only; keep the issue webhook and clipboard boundaries unchanged.
- Keep inference opt-in, remote consent explicit and inference TLS independent from observer compatibility.
- Do not log sensitive evidence.

The adapter checklist is in [security-checklist.md](diagnostic-adapters/security-checklist.md).

## Agent handoff

Handoff now describes a software or operational failure. It instructs the receiving agent to establish the affected component,
service and repository before proposing code changes, and states that not every failure needs a code fix. It includes source
type, failure id, completeness, signal strength, affected resources and structured metric observations.

The analysis block is included only when the observer id, failure id and evidence fingerprint all match the current evidence.
An unchanged failure id with revised evidence excludes stale analysis while keeping the evidence-only handoff. Composition stays
deterministic, bounded, previewed and copied only on explicit user action. No agent is launched.

## Presentation

Evidence categories have source-neutral labels in English and Spanish. Shared limitation wording no longer says GitHub where
the condition applies to any source. The Radiator and tray reuse the existing projection; analysis is rejected when the evidence
fingerprint changed.

Two deterministic mock scenarios exercise heterogeneous evidence through the same components:

- `diagnostics-application-exception`: Sentry-style exception, stack, event and resource, with no jobs or logs.
- `diagnostics-metric-alert`: Datadog-style alert, condition, metric, resource and event, with no jobs or steps.

GitHub Actions, Azure DevOps, Bitbucket Pipelines, Sentry and Graylog are advertised as detailed; CCTray is identity-only.
Datadog, Grafana and Opsgenie remain implemented but unadvertised until their live-validation gates close.

## Evaluation

The GitHub Actions suite remains the regression baseline. The harness also accepts shared, pre-normalized drafts and exercises
the production normalizer plus `AnalysisManager` with the deterministic stub. Ten shared cases cover:

1. Application exception with a stack trace.
2. Metric threshold breach without a proven cause.
3. Monitoring-rule execution error.
4. Multiple affected resources.
5. Generic alert with insufficient evidence.
6. Contradictory operational evidence.
7. Revised incident with changed evidence.
8. Sensitive request context.
9. Prompt injection in telemetry.
10. Evidence-only handoff.

Citations are still validated against supplied evidence. The deterministic run checks evidence shape, policy eligibility, schema
and citation validation, model-safety output scanning and handoff inclusion. It does not prove semantic correctness. The real
model run remains opt-in, and `semanticReview` remains `not_performed` unless a human records it.

### Recorded baselines

| Run | Cases | Result |
| --- | --- | --- |
| Pre-change deterministic mock | 18 | 18/18 pass; report `evals/results/2026-11-29T16-11-09-293Z-mock` |
| Post-change deterministic mock | 28 | 28/28 pass; report `evals/results/2026-11-29T17-44-47-640Z-mock` |
| Post-change real model, local | 28 | 28/28 pass; report `evals/results/2026-11-29T17-38-23-043Z-local`; 24 `ok`, 4 `insufficient_policy`; 0 repairs; 107 citations; semantic review not performed |

Final command results are recorded in the checklist and pull request. Provider documentation research is not live API
validation.

## Adapter readiness

- [Adapter workstream index](diagnostic-adapters/README.md)
- [Adapter support matrix](diagnostic-adapters/support-matrix.md)
- [Adapter specification template](diagnostic-adapters/TEMPLATE.md)
- [Failure identity matrix](diagnostic-adapters/failure-identity-matrix.md)
- [Security and privacy checklist](diagnostic-adapters/security-checklist.md)
- [4.1.1 Azure DevOps, Bitbucket Pipelines and CCTray](diagnostic-adapters/work-package-4.1.1.md)
- [4.1.2 Sentry and Graylog](diagnostic-adapters/work-package-4.1.2.md)
- [4.1.3 Datadog, Grafana, New Relic and Opsgenie](diagnostic-adapters/work-package-4.1.3.md)

The shared contracts are frozen for the adapter packages. A gap found during adapter work needs an ADR or a foundation
follow-up, not a provider-local fork. Each package owns one extension directory and edits only its line in the shared
registration maps.

## Rollout and rollback

The change is additive and local. There is no configuration migration, no new dependency and no release. The schema version bump
only affects in-memory envelopes and tests. Rolling back the branch restores schema version 1 and the previous prompt; no user
data is lost because nothing is persisted.

## Open questions

- Opsgenie and New Relic lifecycle decisions remain adapter-package gates, not foundation assumptions.
- Grafana runtime health and datasource context remain an adapter-package decision within the existing execution-error scope.
- Real-model semantic quality is not established by the deterministic suite.
