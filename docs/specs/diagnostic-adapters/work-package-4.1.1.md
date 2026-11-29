# Work package 4.1.1: Azure DevOps, Bitbucket Pipelines and CCTray

Status: implemented on `main`. Azure DevOps, Bitbucket Pipelines and CCTray have unit, synthetic fixture, evaluation and
browser coverage. Live API validation: not performed for any provider; CCTray was exercised only through synthetic protocol
responses.

## 1. Scope

This package adds opt-in diagnostic evidence to three existing CI observers. It does not add monitoring integrations,
change polling, change status mapping beyond the documented failure-identity correction, or add inference. Each adapter
implements `DiagnosticProvider`, returns a bounded draft, and leaves scheduling, deduplication, retention, sanitization
and presentation to the foundation.

| Source | Extension | Provider kind | Expected strength |
| --- | --- | --- | --- |
| Azure DevOps Pipelines | `src/extensions/azureDevOps/**` | Build timeline, task issues, bounded build logs | rich when a task issue or error log exists |
| Bitbucket Pipelines | `src/extensions/bitbucket/**` | Pipeline, steps, state errors, step logs | rich when a step error or error log exists |
| CCTray | `src/extensions/cctray/**` | Feed identity only, no logs | none; context for display and handoff only |

## 2. Dependencies on the merged foundation

The package starts only after Phase 4.1.0 is merged:

- `DiagnosticEvidence` schema version 2 and `EvidenceDraft` in `src/types/Diagnostics.ts`.
- `DiagnosticProvider`, `DiagnosticRefreshPolicy`, `EvidenceCollectionOptions` and `DiagnosticLimits`.
- The evidence manager lifecycle, including `observerId + diagnosticScope + failureId`, stale-result rejection and
  cancellation.
- `src/core/diagnostics/collection.ts`, `normalize.ts`, `metadata.ts`, `excerpt.ts` and `sanitize.ts`.
- `src/core/intelligence/evidence-policy.ts`, `context-assembler.ts` and `handoff.ts`.
- The diagnostics panel and the mock runtime diagnostics contract.
- The capability marker, opt-in setting and translations already present for GitHub.
- The [failure-identity matrix](failure-identity-matrix.md) and [security checklist](security-checklist.md), both required
  reading before implementation.

[0005-universal-diagnostics-foundation.md](../0005-universal-diagnostics-foundation.md) records the foundation as implemented
on `feat/universal-diagnostic-foundation`. This package stays draft until that branch is merged and rebased. The typed
contracts can be used for provider work, but the shared wiring and pull request depend on the merge.

## 3. Owned files

| Area | Files | Owner |
| --- | --- | --- |
| Azure adapter | `src/extensions/azureDevOps/observer/**`, `src/extensions/azureDevOps/diagnostics/**`, `docs/specs/diagnostic-adapters/azure-devops.md`, `fixtures/ai-eval/azure-devops/**` | 4.1.1 |
| Bitbucket adapter | `src/extensions/bitbucket/observer/**`, `src/extensions/bitbucket/diagnostics/**`, `docs/specs/diagnostic-adapters/bitbucket-pipelines.md`, `fixtures/ai-eval/bitbucket/**` | 4.1.1 |
| CCTray adapter | `src/extensions/cctray/observer/**`, `src/extensions/cctray/diagnostics/**`, `docs/specs/diagnostic-adapters/cctray.md`, `fixtures/ai-eval/cctray/**` | 4.1.1 |
| Package test | `e2e/diagnostics-4.1.1.spec.ts` | 4.1.1 |

Each observer gains `getDiagnosticProvider()` and `getDiagnosticScope()`. The provider class stays inside that
extension. No provider is constructed in the observer builder map.

## 4. Shared files and exact entries

Every adapter edits the same shared files. Edit them once, in the final wiring commit, and do not reformat the file.

| File | Exact entry per adapter | Rule |
| --- | --- | --- |
| `src/extensions/observerBuiderMap.ts` | No new entry. Verify `azureDevOps`, `bitbucket`, `ccTray` builders already exist. | Provider is created inside the observer; do not add a second builder. |
| `src/extensions/observersComponentBuilderMap.tsx` | No new entry. Verify the three existing component entries. | Diagnostics UI is generic; no per-source component. |
| `src/extensions/observersTitleBuilderMap.ts` | No new entry. Verify the three existing title entries. | Titles do not change. |
| `src/extensions/observersfromLinkParser.ts` | No new entry. Verify the CCTray and Azure link strategies. Bitbucket has no parser and gets none in 4.1.1. | A new parser is a product change, not a diagnostics dependency. |
| `src/mainview/components/radiator/integration.ts` | Add `azureDevOps: 'detailed'`, `bitbucket: 'detailed'` and `ccTray: 'identity'` to `CAPABILITIES`. | `detailed` enables the "Detailed diagnosis" badge; `identity` means evidence without an analyzable signal. Add only after the provider passes validation. |
| `src/mainview/runtime/mock.ts` | Add `diagnostics-azure-devops`, `diagnostics-bitbucket` and `diagnostics-cctray` scenarios with one fixture each. | Append only; never reorder existing scenarios. |
| `src/mainview/runtime/mock.test.ts` | Add the three names to the documented scenario list and one behavior test each. | Keep the existing list order; append. |
| `src/assets/translations/en.json` and `es.json` | Add the new limitation labels used by the three adapters, same keys in both files. | One commit for both locales; no source-specific panel copy. |
| `src/mainview/components/Diagnostics/EvidenceView.tsx` | Add the new limitation codes to `LIMITATION_LABEL`. | Foundation-owned; label-only change, no layout or behavior. |
| `AGENTS.md` | Add the three scenario names to the diagnostics line in the mock-runtime list. | Surgical one-line edit. |
| `docs/product/RELEASE_NOTES.md` | No change. | Foundation owner only. |

Limitation labels to add, after deduplication against existing keys:

- Azure: `invalid_failure_reference`, `build_not_found`, `build_mismatch`, `definition_mismatch`, `build_incomplete`,
  `non_failure_result`, `unsupported_api_version`, `timeline_unavailable`, `no_failed_records`,
  `failed_records_truncated`, `log_budget_exhausted`, `subtimeline_not_collected`, `record_mismatch`.
- Bitbucket: `pipeline_mismatch`, `pipeline_incomplete`, `steps_unavailable`, `no_failed_steps`,
  `failed_steps_truncated`, `steps_truncated`, `pagination_rejected`, `log_empty`, `redirect_rejected`.
- CCTray: `invalid_url`, `unsafe_url`, `auth_required`, `redirect_rejected`, `unsafe_document`, `no_matching_project`,
  `failure_mismatch`, `identity_only`, `no_source_logs`, `projects_truncated`, `failed_projects_truncated`,
  `unknown_status`, `missing_build_time`, `unstable_failure_identity`, `invalid_project`.

## 5. Frozen contracts

These are foundation-owned. The package consumes them and does not edit them. A change needs an ADR.

| Contract | Frozen behavior |
| --- | --- |
| Evidence schema | `schemaVersion: 2`; categories and item fields exactly as `src/types/Diagnostics.ts` |
| Categories | `execution`, `job`, `step`, `error`, `exception`, `stack`, `log`, `alert`, `condition`, `metric`, `event`, `resource` |
| Metadata | Flat string/number/boolean; `metric`, `value`, `threshold`, `comparison`, `aggregation`, `window` validated by core; finite numbers only; `observed: false` is contextual and `derived: true` calculations remain eligible |
| Refresh policy | `immutable` for completed executions; `evolving` only for an ongoing incident with a stable id |
| Evidence policy | `execution`, `job` and `step` are context; a failed job without an error or log excerpt is not analyzable |
| Context and handoff | Shared assembler and handoff; no per-provider prompt or format |
| Collection helpers | Bounded body reads, safe URLs, deadlines, status classification; no provider-local pagination framework |
| Lifecycle | Manager owns scheduling, dedupe, cancellation, retention, stale results and retries |
| Limits | `DIAGNOSTIC_LIMITS` values in `src/core/diagnostics/limits.ts`; source constants only where documented |

CCTray is deliberately not analyzable: all its items are `execution`, so `assessEvidence` returns `none` and
`canAnalyzeEvidence` is false. Do not add a synthetic `error` or `alert` item to change that.

## 6. Test and fixture checklist

| Source | Unit | Provider and evaluation fixtures | Mock scenario | Playwright journey | Live validation |
| --- | --- | --- | --- | --- | --- |
| Azure DevOps | Identity, result mapping, record classification, issues, logs, budgets, partial, sanitization | `fixtures/ai-eval/azure-devops/{task-failure-complete,timeline-unavailable,identity-mismatch,definition-mismatch,non-failure-result,log-too-large,no-failed-records,secret-in-log}` | `diagnostics-azure-devops` with one partial variant | `e2e/diagnostics-4.1.1.spec.ts`: execution, job, step, error, partial limitation, recollection | Services org, YAML pipeline, Build (read) PAT |
| Bitbucket | UUID, result mapping, pagination, logs, redirects, budgets, partial, sanitization | `fixtures/ai-eval/bitbucket/{step-failure-complete,error-result,stopped-result,steps-unavailable,identity-mismatch,no-failed-steps,log-too-large,secret-in-log}` | `diagnostics-bitbucket` with one partial variant | Same spec: execution, step, error, partial limitation, recollection | Cloud workspace, private repo, `pipeline` read token |
| CCTray | Wildcard, status map, sorted identity, XML safety, caps, fallback | `fixtures/ai-eval/cctray/{two-projects,xml-order,one-recovers,new-build-time,identity-mismatch,missing-optional,unknown-status,unsafe-document,html-login,duplicate-names}` | `diagnostics-cctray` with identity-only limitation | Same spec: partial identity-only panel, no analysis action, stable recollection | Local synthetic server, then a controlled feed |

Provider fixtures double as API fixtures: each `input.json` or `input.xml` contains the synthetic response and each
`expected.json` contains completeness, required ids, categories, limitations, forbidden strings and `futureRubric`.
Follow the existing `fixtures/ai-eval/github-actions` shape. Do not add a separate fixture format.

## 7. Acceptance criteria

- Each provider returns the same failure id as its observer's `State.error.id`, except CCTray's documented sorted-set
  correction, which is called out in its spec.
- A returned identity that does not match the requested failure yields `unavailable` with zero items, never another
  occurrence's evidence.
- Every request is bounded by `maxResponseBytes`, `requestTimeoutMs` and the source request cap.
- A failed auxiliary endpoint keeps the primary execution or pipeline evidence and produces `partial`.
- No raw API response is serialized into evidence. Only allowlisted fields are mapped.
- Azure never emits a task issue's `data`, variables or agent identity. Bitbucket never emits variables, creator or
  command bodies. CCTray reads only the six allowlisted attributes.
- `refreshPolicy` is `immutable` for all three. No adapter schedules, polls or retries in a loop.
- CCTray never emits an `error`, `exception`, `stack` or `log` item.
- No adapter writes `State`, notifications, the issue webhook, the clipboard or a file.
- Capability marker, translations, limitation labels, mock scenarios and `AGENTS.md` are updated.
- The three specs remain 120–220 lines and keep all 18 template sections.

## 8. Definition of done

- The package PR links the three specs, the fixtures and the validation record.
- `bun run check` passes, including format, lint, types, coverage, renderer build and mock isolation.
- `bun run test:e2e` passes with the new package journey.
- `bun run test:evals:mock` passes for all provider fixtures.
- `bun run audit` reports no high or critical production dependency issues.
- Rust checks are not required because no `src-tauri/**` file changes.
- No secret, token, real feed, customer log or real configuration is committed.
- The PR states real command results and residual risk. "Documentation verified" is not described as live validation.

## 9. Sequencing and merge order

1. Wait for the Phase 4.1.0 foundation merge. Rebase the package worktree on it.
2. Implement Azure DevOps: build identity, timeline, issues, logs, fixtures and unit tests.
3. Implement Bitbucket: pipeline identity, steps, state errors, logs, fixtures and unit tests.
4. Implement CCTray: sorted identity, XML safety, identity-only evidence, fixtures and unit tests.
5. Add the shared wiring once: capability marker, mock scenarios and tests, translations, limitation labels, `AGENTS.md`.
6. Add `e2e/diagnostics-4.1.1.spec.ts` and run the full command set.
7. Open one PR for the package. Do not split the three adapters into PRs that edit the same shared files.

Within the branch, one commit per adapter and one wiring commit is enough. Rebase before review. The merge order for
review is Azure, Bitbucket, CCTray, then wiring, because the first two exercise pagination and logs while CCTray
exercises the no-log path.

## 10. Do not touch

- `src/core/**`, `src/types/Diagnostics.ts`, `src/core/intelligence/**` and `src/core/handoff.ts`.
- `src/mainview/components/Diagnostics/**` except the limitation-label map.
- `src-tauri/**`, `package.json`, the lockfile or any dependency.
- Other `src/extensions/<source>/**` directories.
- Existing scenarios in `src/mainview/runtime/mock.ts`; append only.
- Existing e2e specs; add the package spec only.
- `fixtures/ai-eval/github-actions/**`, `fixtures/ai-eval/shared/**`, `fixtures/ai-eval/held-out/**` and
  `fixtures/ai-eval/regressions/**`.
- `docs/specs/0005-universal-diagnostics-foundation.md`, ADRs and `docs/product/RELEASE_NOTES.md`.
- FlowGraph configuration, prompts or runtime files.

## 11. Non-goals

- No new monitoring integrations or observer types.
- No cross-source correlation, grouping or shared incident view.
- No incident history, durable evidence store, analytics or database.
- No autonomous remediation, rerun, retry or write action against a provider.
- No FlowGraph changes.
- No new runtime dependency, prompt, model or inference path.
- No change to the issue webhook schema, `State` schema or notification rules.
- No classic Azure Pipelines, Bitbucket Server/Data Center or authenticated CCTray support.
- No log persistence and no raw response storage.

## 12. Risks and unresolved questions

- The foundation spec and the failure-identity matrix are present and authoritative. Re-read both after the foundation
  branch merges in case lifecycle or identity wording changes.
- Azure `run.id` to build id equivalence is not stated explicitly in the 7.1 reference. The adapter verifies the build
  response and fails closed.
- Azure `TimelineRecord.type` is not an enum. Stage/job/task labels are structural.
- Bitbucket failed-step reruns mutate the existing log under the same UUID. Immutable snapshots require explicit
  recollection to see the rerun.
- The Bitbucket Bearer-only credential does not cover API tokens that require Basic email/token auth.
- CCTray failure identity can collide when two builds share `lastBuildTime`; sub-second timestamps reduce the risk.
- Sorting the CCTray failure set can cause one re-notification after upgrade when XML order differed.
- The capability marker for CCTray means "identity evidence exists", not "analysis is available". The UI copy and the
  limitation labels must make that clear.
