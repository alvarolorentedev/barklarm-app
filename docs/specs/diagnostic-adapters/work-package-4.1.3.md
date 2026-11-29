# Work package 4.1.3: Datadog, Grafana, New Relic and Opsgenie

Status: Datadog, Grafana and Opsgenie implemented on `main` with unit, synthetic fixture, evaluation and browser coverage;
their static capability markers remain off pending live validation. Grafana probes the runtime rules endpoint first and
falls back to the existing provisioning monitoring path only on 404/405; authentication failures and malformed responses
fail closed. Permanent migration to runtime health remains a Phase 4.1.4 live-validation decision. New Relic is blocked by
NR-G1..NR-G5 and its legacy observer is retained. Live API validation: not performed for any provider.

## 1. Scope

This package adds opt-in diagnostic evidence to four existing operational-alert observers. It does not add monitoring
integrations, change polling, expand status mapping beyond the documented identity and health corrections, or add
inference. Each adapter implements `DiagnosticProvider`, returns a bounded draft, and leaves scheduling, deduplication,
retention, sanitization and presentation to the foundation.

| Source | Extension | Target evidence | Expected strength | Gate |
| --- | --- | --- | --- | --- |
| Datadog | `src/extensions/datadog/**` | Monitor condition, failing groups, bounded monitor events | rich when a group and event exist | none beyond foundation |
| Grafana | `src/extensions/grafana/**` | Runtime rule execution errors, query and bounded `lastError` | rich when `lastError` has a concrete signal | runtime endpoint version |
| New Relic | `src/extensions/newRelic/**` | Open issue, condition titles, affected entities, bounded issue events | limited/rich depending on titles | NR-G1..G5 |
| Opsgenie | `src/extensions/opsgenie/**` | Alert details, priority, source, bounded activity fields | limited; no metric/condition | product lifecycle |

Datadog identity changes from the static monitor ID to monitor plus sorted failing group set. Grafana identity changes
from configured `execErrState` to runtime `health=error`; no general alert-state monitoring is added. New Relic remains
on the legacy observer until the gates close. Opsgenie is maintenance-only until its 2027-04-05 shutdown.

## 2. Dependencies on the merged foundation

The package starts only after Phase 4.1.0 is merged and rebased:

- `DiagnosticEvidence` schema version 2, `EvidenceDraft`, `DiagnosticProvider`, `DiagnosticRefreshPolicy` and
  `DiagnosticLimits` in `src/types/Diagnostics.ts`.
- The evidence manager lifecycle: `observerId + diagnosticScope + failureId`, stale-result rejection, cancellation,
  retention and bounded evolving refresh.
- `src/core/diagnostics/collection.ts`, `normalize.ts`, `metadata.ts`, `excerpt.ts` and `sanitize.ts`.
- `src/core/intelligence/evidence-policy.ts`, `context-assembler.ts`, `prompt.ts` and `handoff.ts`.
- The diagnostics panel and mock runtime diagnostics contract.
- The capability marker, opt-in setting and translations already present for GitHub.
- [0005-universal-diagnostics-foundation.md](../0005-universal-diagnostics-foundation.md),
  [failure-identity-matrix.md](failure-identity-matrix.md) and [security-checklist.md](security-checklist.md). Re-read
  them after the foundation merge; they are authoritative over this package.

## 3. Owned files

| Area | Files | Owner |
| --- | --- | --- |
| Datadog adapter | `src/extensions/datadog/observer/**`, `src/extensions/datadog/diagnostics/**`, `docs/specs/diagnostic-adapters/datadog.md`, `fixtures/ai-eval/datadog/**` | 4.1.3 |
| Grafana adapter | `src/extensions/grafana/observer/**`, `src/extensions/grafana/diagnostics/**`, `docs/specs/diagnostic-adapters/grafana.md`, `fixtures/ai-eval/grafana/**` | 4.1.3 |
| New Relic adapter | `src/extensions/newRelic/observer/**`, `src/extensions/newRelic/diagnostics/**`, `docs/specs/diagnostic-adapters/new-relic.md`, `fixtures/ai-eval/new-relic/**` | 4.1.3, gated |
| Opsgenie adapter | `src/extensions/opsgenie/observer/**`, `src/extensions/opsgenie/diagnostics/**`, `docs/specs/diagnostic-adapters/opsgenie.md`, `fixtures/ai-eval/opsgenie/**` | 4.1.3 |
| Package test | `e2e/diagnostics-4.1.3.spec.ts` | 4.1.3 |

Each observer gains `getDiagnosticProvider()` and `getDiagnosticScope()`. The provider class stays inside that extension;
no provider is constructed in the observer builder map.

## 4. Shared files and exact entries

Edit these once, in the wiring commit, and do not reformat the file. One entry per adapter where an entry is needed.

| File | Exact entry per adapter | Rule |
| --- | --- | --- |
| `src/extensions/observerBuiderMap.ts` | No new entry. Verify `datadogMonitor`, `grafana`, `newRelic` and `opsgenie` builders already exist. | Provider is created inside the observer; do not add a second builder. |
| `src/extensions/observersComponentBuilderMap.tsx` | No new entry. Verify the four existing component entries. | The diagnostics UI is generic; no per-source component. |
| `src/extensions/observersTitleBuilderMap.ts` | No new entry. Verify the four existing titles. | Titles do not change. |
| `src/extensions/observersfromLinkParser.ts` | Datadog and Opsgenie parsers already exist. Grafana and New Relic add no parser; do not add a broad `/alerting` or host-only matcher. | A new parser is a product change, not a diagnostics dependency. |
| `src/mainview/components/radiator/integration.ts` | Add `datadogMonitor: 'detailed'`, `grafana: 'detailed'` and `opsgenie: 'identity'` to `CAPABILITIES`; add `newRelic` only after NR-G1..G5. | `detailed` enables the badge; `identity` means evidence without an analyzable signal. Add after validation. |
| `src/mainview/runtime/mock.ts` | Add `diagnostics-datadog-group`, `diagnostics-grafana-rule-error`, `diagnostics-opsgenie-alert` and, gated, `diagnostics-newrelic-issue`, one fixture each. | Append only; never reorder existing scenarios. |
| `src/mainview/runtime/mock.test.ts` | Append the same names to the documented scenario list and add one behavior test each. | Keep existing order; append. |
| `src/assets/translations/en.json` and `es.json` | Add new limitation labels and scenario copy with the same keys in both files. | One commit for both locales; no source-specific panel copy. |
| `src/mainview/components/Diagnostics/EvidenceView.tsx` | Add only new limitation codes to `LIMITATION_LABEL`. | Foundation-owned; label-only change, no layout or behavior. |
| `AGENTS.md` | Append the four scenario names to the diagnostics line in the mock-runtime list. | Surgical one-line edit. |
| `docs/product/RELEASE_NOTES.md` | No change. Provide Opsgenie shutdown and New Relic gate text to the foundation owner. | Foundation owner only. |

Limitation labels to add after deduplication: Datadog `unsupported_site`, `failure_identity_mismatch`,
`occurrence_group_missing`, `group_states_unavailable`, `events_unavailable`, `events_truncated`, `groups_truncated`,
`tags_truncated`; Grafana `rules_api_unavailable`, `rules_response_too_large`, `rules_truncated`, `rule_error_empty`,
`failure_identity_mismatch`, `no_execution_errors`; New Relic `account_id_missing`, `experimental_schema_unavailable`,
`experimental_opt_in_required`, `issue_not_found`, `issue_not_open`, `issue_identity_mismatch`, `events_unavailable`,
`other_open_issues`, `condition_id_unavailable`; Opsgenie `alert_not_found`, `alert_identity_mismatch`,
`status_unverified`, `product_unavailable`, `activity_unavailable`.

## 5. Frozen contracts

These are foundation-owned. The package consumes them and does not edit them. A change needs an ADR.

| Contract | Frozen behavior |
| --- | --- |
| Evidence schema | `schemaVersion: 2`; item fields exactly as `src/types/Diagnostics.ts` |
| Categories | `execution`, `job`, `step`, `error`, `exception`, `stack`, `log`, `alert`, `condition`, `metric`, `event`, `resource` |
| Metadata | Flat string/number/boolean; metric/condition keys validated by core; finite numbers only; no numeric strings; `observed: false` is contextual and `derived: true` calculations remain eligible |
| Refresh policy | `immutable` for completed executions; `evolving` only for an ongoing incident with a stable id |
| Evidence policy | `alert` alone is not a specific observation; conditions/metrics need valid structured metadata or recognizable comparison text |
| Context and handoff | Shared assembler and handoff; no per-provider prompt, pipeline or citation format |
| Collection helpers | Bounded body reads, safe URLs, deadlines, status classification; no provider-local pagination framework |
| Lifecycle | Manager owns scheduling, dedupe, cancellation, retention, stale results and retries |
| Limits | `DIAGNOSTIC_LIMITS` values in `src/core/diagnostics/limits.ts`; source constants only where documented |
| Failure identity | `State.error.id` equals `FailureReference.failureId`; never a poll timestamp or response position |

## 6. Test and fixture checklist

| Source | Unit | Provider and evaluation fixtures | Mock scenario | Playwright journey | Live validation |
| --- | --- | --- | --- | --- | --- |
| Datadog | Site map, group-key canonicalization, set identity, hashString vector, status map, event filter, tag allowlist, budgets, partial | `fixtures/ai-eval/datadog/{monitor-triggered,monitor-multi-group,monitor-renotified,monitor-retriggered,monitor-group-change,monitor-identity-mismatch,events-partial,monitor-redacted}` | `diagnostics-datadog-group` | `e2e/diagnostics-4.1.3.spec.ts`: monitor, condition, group, event, partial, evolution | Trial/sandbox monitor, read-only API/app keys |
| Grafana | Health values, paused exclusion, sorted UID set, `execErrState` ignored, caps, redaction | `fixtures/ai-eval/grafana/{rules-exec-error,rules-multi-error,rules-focused-healthy,rules-nodata,rules-error-empty,rules-identity-mismatch,rules-redacted,rules-too-large}` | `diagnostics-grafana-rule-error` | Same spec: rule, condition, error, healthy `execErrState` case | OSS/Cloud stack, Viewer token, broken + healthy rule |
| New Relic | Region, account gate, primary order, issue vs incident, state map, GraphQL errors, caps | `fixtures/ai-eval/new-relic/{issues-open,issues-multiple,issues-priority-tie,issues-events,issues-identity-mismatch,issues-graphql-errors,issues-experimental-missing,issues-redacted}` | `diagnostics-newrelic-issue` (gated) | Same spec after gates: issue, condition, entity, event | Sandbox account, user key, account ID, experimental header |
| Opsgenie | Status map, `alert.id`, dedup vs new alert, timestamps, tag allowlist, exclusions, budgets | `fixtures/ai-eval/opsgenie/{alert-open,alert-acknowledged,alert-closed,alert-dedup,alert-after-close,alert-identity-mismatch,alert-redacted,alert-product-unavailable}` | `diagnostics-opsgenie-alert` | Same spec: alert, message, activity, integration, documented status only | Trial/sandbox alert, read-only key, before 2027-04-05 |

Provider fixtures double as API fixtures: each `input.json` contains the synthetic response and each `expected.json`
contains completeness, required ids, categories, limitations, forbidden strings and `futureRubric`. Follow the existing
`fixtures/ai-eval/github-actions` shape; do not add a separate format.

## 7. Acceptance criteria

- Each provider returns the same `failureId` as its observer's `State.error.id` and rejects a mismatched response with
  `unavailable` and zero items.
- Datadog identity is the monitor ID plus the sorted failing group key set. `last_triggered_ts` is evidence metadata and a
  group timestamp, never part of `State.error.id`. A same-set re-trigger relies on an observed `SUCCESS` to clear old
  evidence; the residual `NA`-gap risk is recorded in the spec.
- Grafana uses runtime `health === "error"`, not `execErrState`; `firing`, `pending`, `nodata` and paused rules are not
  failures. A healthy rule configured `execErrState=Error` must not report `FAILURE`.
- New Relic is not enabled until NR-G1 (account ID migration), NR-G2 (experimental schema), NR-G3 (observer issue
  identity), NR-G4 (time window) and NR-G5 (live validation) close. There is no REST v2 fallback.
- Opsgenie maps the documented `open` example to `FAILURE`, `closed` to `SUCCESS`, and unverified values including
  `acked` to `NA`; the provider reports `status_unverified` rather than inventing a mapping. It makes one read-only request
  and never calls an undocumented activity-log endpoint. The 2027-04-05 shutdown is recorded.
- Every request is bounded by `maxResponseBytes`, `requestTimeoutMs`, the source request cap and `collectionTimeoutMs`.
- A failed auxiliary endpoint keeps primary evidence and produces `partial`; no adapter serializes a raw response.
- Only allowlisted fields are mapped. Datadog excludes `message`/creator; Grafana excludes `alerts[]`/notification
  settings; New Relic excludes description/incident IDs/policy IDs/user fields; Opsgenie excludes description/details/
  responders/owner and unallowlisted tags.
- All four providers declare `refreshPolicy: 'evolving'`; none schedules, polls or retries in a loop.
- No adapter writes `State`, notifications, the issue webhook, the clipboard or a file.
- Capability marker, translations, limitation labels, mock scenarios and `AGENTS.md` are updated; the four specs remain
  120–220 lines with all 18 template sections.

## 8. Definition of done

- The package PR links the four specs, fixtures and validation records. New Relic has a separate gated PR.
- `bun run check` passes, including format, lint, types, coverage, renderer build and mock isolation.
- `bun run test:e2e` passes with the new package journey.
- `bun run test:evals:mock` passes for all provider fixtures.
- `bun run audit` reports no high or critical production dependency issues.
- Rust checks are not required because no `src-tauri/**` file changes.
- No secret, token, real monitor, real alert, customer issue or real configuration is committed.
- The PR states real command results and residual risk; documentation research is not described as live validation.

## 9. Sequencing and merge order

1. Wait for the Phase 4.1.0 foundation merge; rebase the package worktree on it.
2. Implement Datadog, then Grafana, then Opsgenie on one package branch. These three share the same registration maps and
   one wiring commit avoids conflicts.
3. Add the shared wiring once: capability conditions for the three validated adapters, mock scenarios/tests, translations,
   limitation labels and `AGENTS.md`.
4. Add `e2e/diagnostics-4.1.3.spec.ts` and run the full command set. Open one PR for Datadog/Grafana/Opsgenie.
5. Start New Relic only after NR-G1..G4 close; implement it on a separate branch rebased on the merged package. It touches
   only the New Relic extension, its fixtures/spec and the same shared files with one entry.
6. Enable the capability marker only after each adapter's live validation. If live validation is not performed, merge with
   the marker off and open a follow-up one-line change.

Review order inside the package PR: Datadog, Grafana, Opsgenie, wiring. Datadog exercises group identity and events;
Grafana exercises runtime health; Opsgenie is the minimal single-request path. New Relic is last because its config,
schema and observer changes are the largest risk.

## 10. Do not touch

- `src/core/**`, `src/types/Diagnostics.ts`, `src/core/intelligence/**` and `src/core/handoff.ts`.
- `src/mainview/components/Diagnostics/**` except the limitation-label map.
- `src-tauri/**`, `package.json`, the lockfile or any dependency.
- Other `src/extensions/<source>/**` directories.
- Existing scenarios in `src/mainview/runtime/mock.ts`; append only.
- Existing e2e specs; add the package spec only.
- `fixtures/ai-eval/github-actions/**`, `fixtures/ai-eval/shared/**`, `fixtures/ai-eval/held-out/**`,
  `fixtures/ai-eval/regressions/**` and other packages' provider fixtures.
- `docs/specs/0005-universal-diagnostics-foundation.md`, ADRs and `docs/product/RELEASE_NOTES.md`.
- `docs/specs/diagnostic-adapters/{TEMPLATE,README,failure-identity-matrix,security-checklist}.md`.
- FlowGraph configuration, prompts or runtime files.

## 11. Non-goals

- No new monitoring integrations or observer types.
- No cross-source correlation, grouping or shared incident view.
- No incident history, durable evidence store, analytics or database.
- No autonomous remediation, acknowledge, close, mute, rerun or write action.
- No FlowGraph changes.
- No new runtime dependency, prompt, model or inference path.
- No change to the issue webhook schema, `State` schema or notification rules.
- No Datadog log search in 4.1.3.
- No general Grafana alert-state monitoring; execution errors only.
- No New Relic REST v2 adapter or violation-history backfill.
- No Opsgenie activity-log endpoint, notes, responders or Jira Service Management migration.
- No config schema change other than the gated New Relic `accountId` migration.

## 12. Risks and unresolved questions

- **New Relic gate:** `accountId` is absent from the current config; adding it is a migration and UI change. The
  `aiIssues` schema is experimental and has no stable REST v2 fallback. The 24-hour filtered-query window and per-issue
  URL are documentation unverified. Do not ship on assumptions.
- **Opsgenie lifecycle:** end of support is 2027-04-05; the adapter is maintenance-only. The exact `acked` JSON value and
  any other status value are documentation unverified. There is no documented activity-log endpoint; a full timeline is
  not available.
- **Grafana version:** the oldest version exposing `/api/prometheus/grafana/api/v1/rules` is undocumented. The adapter
  fails closed (`NA`/`unavailable`) when the route is absent and never falls back to `execErrState`.
- **Datadog observed value:** the monitor API does not expose the current evaluated metric value. The adapter records the
  query, thresholds and group trigger time, not an observed value.
- **Datadog identity gap:** a same-set re-trigger after an `NA` polling gap can retain evidence under the same id; an
  observed `SUCCESS` clears it. This is accepted to preserve notification deduplication.
- **Foundation drift:** re-read `0005`, the failure-identity matrix and the security checklist after the foundation merge;
  their wording wins over this package.
