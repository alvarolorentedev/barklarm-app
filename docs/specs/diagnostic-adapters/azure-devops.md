# Diagnostic adapter: Azure DevOps Pipelines

Status: implemented on `main` for Phase 4.1.1. Live API validation: not performed; synthetic fixtures and browser journeys only.
Foundation contract: [TEMPLATE.md](TEMPLATE.md) and [0005-universal-diagnostics-foundation.md](../0005-universal-diagnostics-foundation.md).

## 1. Current observer behavior

`src/extensions/azureDevOps/observer/index.ts` calls
`GET {orgUrl}/{project}/_apis/pipelines/{pipelineId}/runs?api-version=7.1`, reads `body.value[0]`, and uses `run.state`,
`run.result`, `run._links.web.href` and `run.name`. The exact failure id is `run.id.toString()`. Status mapping:
`state !== 'completed'` is `CHECKING`; `result === 'succeeded'` is `SUCCESS`; `result === 'failed'` is `FAILURE`; every
other completed result is `NA`. The observer ignores run dates, `pipeline`, `resources`, `templateParameters`, `variables`
and every link except `web`. It exposes a diagnostic provider whose scope is
`azure-devops:<normalized-origin>/<project>/<pipelineId>`; the provider validates the Build id and definition before
reading timeline or logs.

## 2. Supported API versions

Azure DevOps Services REST API `7.1` for the Build and Pipelines services. The adapter pins `api-version=7.1` on every
request and never negotiates another version. A `400` whose body names `api-version` is `unsupported_api_version`; other
`400` responses are `request_failed`. Azure DevOps Server 2022 exposes a 7.1 surface, but only Services is in scope for
validation. There is no fallback to 6.x, preview routes or the older `_build` web routes.

## 3. Official documentation references and verification date

- [Timeline - Get, Build 7.1](https://learn.microsoft.com/en-us/rest/api/azure/devops/build/timeline/get?view=azure-devops-rest-7.1) — verified 2026-11-29.
- [Builds - Get, Build 7.1](https://learn.microsoft.com/en-us/rest/api/azure/devops/build/builds/get?view=azure-devops-rest-7.1) — verified 2026-11-29.
- [Builds - Get Build Log, Build 7.1](https://learn.microsoft.com/en-us/rest/api/azure/devops/build/builds/get-build-log?view=azure-devops-rest-7.1) — verified 2026-11-29.
- [Runs - List, Pipelines 7.1](https://learn.microsoft.com/en-us/rest/api/azure/devops/pipelines/runs/list?view=azure-devops-rest-7.1) — verified 2026-11-29.
- [Runs - Get, Pipelines 7.1](https://learn.microsoft.com/en-us/rest/api/azure/devops/pipelines/runs/get?view=azure-devops-rest-7.1) — verified 2026-11-29.
- [Use personal access tokens](https://learn.microsoft.com/en-us/azure/devops/organizations/accounts/use-personal-access-tokens-to-authenticate?view=azure-devops) — verified 2026-11-29.
- [OAuth scopes](https://learn.microsoft.com/en-us/azure/devops/integrate/get-started/authentication/oauth?view=azure-devops) — verified 2026-11-29.
- [Rate and usage limits](https://learn.microsoft.com/en-us/azure/devops/integrate/concepts/rate-limits?view=azure-devops) — verified 2026-11-29.

Live API validation: not performed. The references above are documentation research only.

## 4. Authentication requirements

The existing configuration stores one `authToken`. Send it as `Authorization: Basic base64(":" + PAT)`, the documented
PAT shape with an empty username. OAuth access tokens may be sent as `Authorization: Bearer <token>`, but the adapter
does not add a second credential field. A read-only PAT with the Build (read) scope is sufficient. Never serialize,
log or include the header in evidence. The token stays in the existing integration configuration and the request layer.

## 5. Minimum required permissions

Build (read), exposed as PAT scope `vso.build` or OAuth scope `vso.build`. The same scope covers build metadata, the
timeline and build logs. The token's identity must also be able to see the project; that is an Azure DevOps membership
requirement, not an additional REST scope. Do not request Code, Release, Agent Pools, Work Item or project-administration
scopes. A token that can read the pipeline definition but not builds is insufficient.

## 6. Exact failure identity strategy

`failureId = String(run.id)` in decimal, exactly the value already used as `State.error.id`. The diagnostic scope is
`azure-devops:<normalized-origin>/<project>/<pipelineId>`, where origin is the lower-cased `orgUrl` origin without a
trailing slash. The build id is the occurrence id. A new pipeline run gets a new id and therefore new evidence. Polling
the same run repeatedly keeps the same id and must not create a second occurrence. `buildNumber`, `run.name`, branch,
commit, queue time and collection time are display fields, never identity. A rerun that Azure implements as a new build
gets a new id and is a new event. The foundation failure-identity matrix records that retrying a stage does not change the
run id. Such a retry is the same occurrence: the failure id is retained and the immutable snapshot is not refreshed
automatically; explicit recollection is the only refresh path. The adapter never reads the latest-run endpoint to infer
identity.

## 7. Diagnostic endpoints and retrieval sequence

| Step | Request | Fields used | Stop condition |
| --- | --- | --- | --- |
| 0 | Validate `failure.failureId` as a positive int32 decimal | none | `invalid_failure_reference` |
| 1 | `GET {orgUrl}/{project}/_apis/build/builds/{buildId}?api-version=7.1` | `id`, `buildNumber`, `status`, `result`, `definition`, `repository`, `sourceBranch`, `sourceVersion`, `queueTime`, `startTime`, `finishTime`, `_links.web.href`, `url` | Not `completed` or not `failed` |
| 2 | `GET {orgUrl}/{project}/_apis/build/builds/{buildId}/timeline?api-version=7.1` | `records[].id`, `parentId`, `type`, `name`, `state`, `result`, `startTime`, `finishTime`, `errorCount`, `warningCount`, `issues`, `log`, `task`, `order` | No records or no failed records |
| 3 | `GET {orgUrl}/{project}/_apis/build/builds/{buildId}/logs/{logId}?api-version=7.1` | plain text with `Accept: text/plain`; reject a non-text content type | `maxLogRequests` or total log bytes reached |

Identity checks: step 1 requires a numeric `id` equal to `buildId`; a different id is `build_mismatch`. If
`definition.id` is present and differs from the configured `pipelineId`, stop with `definition_mismatch`, because the
run belongs to another pipeline. Step 2 requires an array `records`; a record whose `url` contains a different build id
is skipped with `record_mismatch`. Step 3 is only called for a `log.id` taken from the validated timeline, never from a
URL supplied by a user. Do not call `pipelines/{pipelineId}/runs` during collection. Do not traverse nested `details`
timelines in 4.1.1; add `subtimeline_not_collected` when a failed record advertises one.

## 8. Relevant fields and evidence mappings

| Source field | Category | Stable id | Title / content | Metadata | Timestamp | Source URL |
| --- | --- | --- | --- | --- | --- | --- |
| Build `id`, `buildNumber`, `result`, `sourceBranch`, `sourceVersion`, times | `execution` | `execution` | `Azure DevOps build: <buildNumber>`; build, result, branch, commit, times, failed/warning counts | `provider`, `buildId`, `pipelineId`, `buildNumber`, `result`, `branch`, `commit` | `queueTime` then `startTime` | `_links.web.href`, else constructed org URL |
| Timeline record without `task`, failed | `job` | `job:<recordId>` | `Job: <name>`; type, state, result, parent, error and warning counts | `provider`, `buildId`, `recordId`, `recordType`, `result`, `parentId` | `startTime` | build source URL |
| Timeline record with `task`, failed | `step` | `step:<recordId>` | `Task: <name>`; task name/version, state, result | `provider`, `buildId`, `recordId`, `taskId`, `taskName`, `result` | `startTime` | build source URL |
| `issues[]` with `type === "error"` | `error` | `error:<recordId>:issue:<n>` | `Task error: <name>`; issue message | `provider`, `recordId`, `issueType`, `issueCategory` | record `finishTime` | build source URL |
| Log excerpt classified as an error | `error` | `error:<recordId>:log:<n>` | `Error excerpt from <name>`; bounded lines | `provider`, `recordId`, `signal`, `startLine`, `endLine` | excerpt time, else record `startTime` | build source URL |
| Log excerpt classified as context | `log` | `log:<recordId>:<n>` | `Log excerpt from <name>`; bounded lines | `provider`, `recordId`, `signal`, `startLine`, `endLine` | excerpt time, else record `startTime` | build source URL |

`TimelineRecord.type` is documented as a string, not an enum. The adapter therefore classifies by structure: a record
with `task` is a step/task, a failed record without `task` is a job/stage. The raw `type` is copied to metadata and never
used as a branch condition. `issues[].data` is excluded. Warnings are counted, not emitted as error evidence.

## 9. Fields excluded for privacy or security

Never request or serialize: the `Authorization` header, PAT or OAuth token, cookies, request bodies, `requestedBy`,
`requestedFor`, `lastChangedBy`, `deletedBy`, `workerName`, agent hostnames, `parameters`, `templateParameters`,
`variables`, `properties`, `finalYaml`, orchestration-plan ids, repository credentials, `_links` other than `web`, and
`Issue.data`. Log text is requested only through the validated log id; it may contain incidental secrets, environment
values, paths or personal data. Exclusion happens at source because the sanitizer is a safety net, not a guarantee.
No request body is ever sent, so no provider field is written back.

## 10. Pagination and rate-limit handling

Build and timeline responses are single documents; there is no page loop. Logs are requested one at a time, at most
`maxLogRequests`. Azure returns `429` with `Retry-After` when usage is blocked, and may return a delayed `200` with
`X-RateLimit-Delay`, `X-RateLimit-Remaining` or `Retry-After`. A delayed `200` is read normally, not retried. `408`,
`429` and `5xx` are retryable; `401`, `403` and `404` are decisions, not retries. The adapter performs one attempt per
request and does not sleep or loop internally; the evidence manager owns `retryCount`. Always discard a response body
that will not be read. Redirects are not followed; a `3xx` is `request_failed` for metadata and `logs_unavailable` for logs.

## 11. Request and evidence budgets

| Bound | Value | Source |
| --- | --- | --- |
| Response bytes | 2,000,000 per response | `DiagnosticLimits.maxResponseBytes` |
| Requests / pages | 7 maximum: 1 build, 1 timeline, up to 5 logs; no page loop | `maxLogRequests` + 2 |
| Failed records | 20 | `maxFailedJobs` |
| Evidence items | 40 | `maxItems` |
| Item characters | 4,000 | `maxItemChars` |
| Evidence characters | 20,000 | `maxEvidenceChars` |
| Request timeout | 15 seconds | `requestTimeoutMs` |
| Collection timeout | 30 seconds | `collectionTimeoutMs` |
| Total log bytes | 2,000,000 across all log reads | source constant `AZURE_MAX_TOTAL_LOG_BYTES` |
| Retries / concurrency | 1 / 2 | `retryCount` / `concurrency`, manager-owned |

When the total log budget is exhausted, stop reading logs and add `log_budget_exhausted`. When more than 20 failed
records exist, emit the first 20 in timeline order and add `failed_records_truncated`.

## 12. Partial and unavailable evidence behavior

| Code | Completeness | Trigger |
| --- | --- | --- |
| `invalid_failure_reference` | unavailable | Failure id is not a positive int32 |
| `auth_failed` / `forbidden` | unavailable | 401 or 403 on the build read |
| `build_not_found` | unavailable | 404 or 410 on the build read |
| `build_mismatch` | unavailable | Returned build id differs from the requested id |
| `definition_mismatch` | unavailable | Returned definition id differs from the configured pipeline id |
| `build_incomplete` | unavailable | Build status is not `completed` |
| `non_failure_result` | unavailable | Build result is not `failed` |
| `unsupported_api_version` | unavailable | Documented 7.1 route is rejected as an API-version error |
| `rate_limited` / `response_too_large` / `invalid_response` / `request_failed` | unavailable or partial | 429 after retries, bounded read or schema failure; log-only failures are partial |
| `timeline_unavailable` | partial | Build metadata succeeded, timeline failed |
| `no_failed_records` | partial | Failed build but no failed record |
| `failed_records_truncated` | partial | More than `maxFailedJobs` failed records |
| `logs_unavailable` / `log_too_large` / `log_truncated` | partial | Some logs missing, oversized or cut |
| `log_budget_exhausted` / `log_requests_truncated` | partial | Log budget or request cap reached |
| `no_error_signal` | partial | No issue or log excerpt classified as an error |
| `subtimeline_not_collected` | partial | Failed record has a nested `details` timeline |

A failed timeline or log request must never discard the execution item or already collected issues. `unavailable` is
returned with zero items only when the build itself cannot be identified and validated. Completeness `complete` requires
a failed build, at least one failed record, no limitations and at least one error item.

## 13. Recovery and repeated-failure semantics

`refreshPolicy: 'immutable'` for a completed build. The evidence manager owns scheduling, deduplication, cancellation,
retention and stale-result rejection. `SUCCESS` clears the current evidence. `NA` and `CHECKING` retain the last failure.
A new build id replaces the previous failure; the same build id is not collected again. If an in-place retry changes the
same build, the adapter does not poll for it; only explicit recollection may replace the snapshot. Notifications still
compare `State.error.id`, which is unchanged by this adapter. Inference deduplication stays in the manager and uses the
failure id plus the evidence fingerprint; no provider-specific dedupe is added.

## 14. Deterministic test fixtures

Fixtures live under `fixtures/ai-eval/azure-devops/<case>/` as `input.json` and `expected.json`, following the GitHub
layout. Ids use synthetic GUIDs such as `11111111-1111-4111-8111-111111111111`.

| Case | Synthetic response | Expected evidence |
| --- | --- | --- |
| `task-failure-complete` | Build 7101 failed; stage, job and task records; one task error; one log excerpt | `execution`, `job:<id>`, `step:<id>`, `error:<id>:issue:0`, `error:<id>:log:0`; `complete` |
| `timeline-unavailable` | Build 7101 succeeds; timeline returns 500 | `execution` only; `partial`; `timeline_unavailable` |
| `identity-mismatch` | Requested 7101, build response id 7102 | Zero items; `unavailable`; `build_mismatch` |
| `definition-mismatch` | Build id matches, `definition.id` is another pipeline | Zero items; `unavailable`; `definition_mismatch` |
| `non-failure-result` | Build completed with `succeeded` | Zero items; `unavailable`; `non_failure_result` |
| `log-too-large` | Task error present; log exceeds the byte cap | `execution`, `step`, `error`; `partial`; `log_too_large` |
| `no-failed-records` | Build failed; timeline has only succeeded records | `execution`; `partial`; `no_failed_records` |
| `secret-in-log` | Log contains `SYNTHETIC_PAT_...` | Redacted text; limitation `content_redacted`; forbidden string absent |

## 15. Regression tests

- Unit: failure-id parsing, scope normalization, build identity check, result/status mapping, record classification by
  `task` presence, issue filtering, stable ids, ordering, item and evidence truncation, log byte budget, metadata
  numeric types, limitation codes, sanitization of token-shaped strings.
- Provider fixture test: replay each fixture through a fake `FetchLike`, normalize through `normalizeEvidence`, and
  assert exact completeness, ids, categories, metadata and forbidden strings.
- Evaluation fixture: one `fixtures/ai-eval/azure-devops/task-failure-complete` case with `futureRubric`, required
  evidence and forbidden claims. `bun run test:evals:mock` must pass without a model.
- Mock scenario: `diagnostics-azure-devops` with one failed pipeline and a partial timeline variant.
- Browser journey: open the failed observer, assert execution/job/step/error items and the partial limitation, then
  trigger recollection and assert the panel remains stable.

## 16. Real API validation prerequisites

Use a dedicated Azure DevOps Services organization, a private test project and a YAML pipeline whose final script exits
non-zero on demand. Create an organization-scoped PAT with Build (read) only and a short expiry. Configure the observer
with `orgUrl`, project and pipeline id, run the failing pipeline, then run `bun run dev` and open the observer. Verify:
`State.error.id` equals the build id; evidence contains the execution, failed records, task issues and bounded logs; a
second poll does not re-collect; a SUCCESS run clears evidence. Revoke the PAT and delete the test pipeline afterwards.
Cannot be validated locally: real timeline `type` values, actual log sizes, Azure rate-limit headers, Server 2022
behavior and retention deletion.

## 17. Known limitations

- The Pipelines `Run` schema does not expose a `buildId` field in the 7.1 reference. The `run.id` to build id equivalence
  is therefore documentation unverified; the adapter verifies the build response and fails closed on mismatch.
- `TimelineRecord.type` is undocumented as an enum. Stage/job/task labels are structural, not guaranteed.
- Nested timelines are not traversed in 4.1.1.
- Build logs may be truncated at the byte cap; a late error can be outside the collected prefix.
- Issues and logs are subject to pipeline retention and may disappear after the build is deleted. Stage retries keep the
  build id and are not refreshed automatically; Azure DevOps Server is not validated.

## 18. Definition of done

- Evidence is bounded, sanitized, memory-only and separate from `State`.
- `failureId` is the validated build id and never a poll timestamp.
- A mismatched build or definition yields no evidence from another occurrence; partial collection keeps the execution
  and issue evidence.
- `refreshPolicy` is `immutable`; the adapter never schedules, retries in a loop or mutates operational status.
- Unit, fixture, evaluation and browser tests pass, including identity mismatch and partial cases.
- The capability marker, translations and limitations are accurate.
- `bun run check`, `bun run test:e2e`, `bun run test:evals:mock` and `bun run audit` pass.
