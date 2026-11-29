# Diagnostic adapter: Bitbucket Pipelines

Status: implemented on `main` for Phase 4.1.1. Live API validation: not performed; synthetic fixtures and browser journeys only.
Foundation contract: [TEMPLATE.md](TEMPLATE.md) and [0005-universal-diagnostics-foundation.md](../0005-universal-diagnostics-foundation.md).

## 1. Current observer behavior

`src/extensions/bitbucket/observer/index.ts` calls
`https://api.bitbucket.org/2.0/repositories/{workspace}/{repo}/pipelines?target.ref_name={branch}&sort=-created_on` with
`Authorization: Bearer <authToken>` and reads `values[0]`. It uses `state.name`, `state.result.name`, `build_number` and
`uuid`. The exact failure id is `lastPipeline.uuid`, including the braces Bitbucket returns. Status mapping:
`state !== 'COMPLETED'` is `CHECKING`; `SUCCESSFUL` is `SUCCESS`; `FAILED` and `ERROR` are `FAILURE`; every other
completed result is `NA`. The observer ignores `target`, `commit`, `created_on`, `completed_on`, `trigger`, `creator`,
`variables` and `build_seconds_used`. It exposes a diagnostic provider and scope
`bitbucket:<workspace>/<repo>/<branch>`; the provider validates the pipeline UUID before reading steps or logs.

## 2. Supported API versions

Bitbucket Cloud REST API `2.0`, under `https://api.bitbucket.org/2.0`. The adapter uses the documented pipeline, step and
step-log routes and never falls back to `/1.0` or to an undocumented internal route. Pipeline states are `PENDING`,
`IN_PROGRESS` and `COMPLETED`; completed results are `SUCCESSFUL`, `FAILED`, `ERROR`, `STOPPED` and `EXPIRED`. Step states
add `READY`; step results add `NOT_RUN`. Evidence is collected only for `COMPLETED` pipelines with `FAILED` or `ERROR`.
`STOPPED` and `EXPIRED` are `NA`, not failures. Bitbucket Server and Data Center are out of scope.

## 3. Official documentation references and verification date

- [Bitbucket Cloud Pipelines API group](https://developer.atlassian.com/cloud/bitbucket/rest/api-group-pipelines/) — verified 2026-11-29.
- [List pipelines](https://developer.atlassian.com/cloud/bitbucket/rest/api-group-pipelines/#api-repositories-workspace-repo-slug-pipelines-get) and [Get a pipeline](https://developer.atlassian.com/cloud/bitbucket/rest/api-group-pipelines/#api-repositories-workspace-repo-slug-pipelines-pipeline-uuid-get) — verified 2026-11-29.
- [List steps](https://developer.atlassian.com/cloud/bitbucket/rest/api-group-pipelines/#api-repositories-workspace-repo-slug-pipelines-pipeline-uuid-steps-get) and [Get a step](https://developer.atlassian.com/cloud/bitbucket/rest/api-group-pipelines/#api-repositories-workspace-repo-slug-pipelines-pipeline-uuid-steps-step-uuid-get) — verified 2026-11-29.
- [Get log file for a step](https://developer.atlassian.com/cloud/bitbucket/rest/api-group-pipelines/#api-repositories-workspace-repo-slug-pipelines-pipeline-uuid-steps-step-uuid-log-get) — verified 2026-11-29.
- [Authentication methods](https://developer.atlassian.com/cloud/bitbucket/rest/intro/#authentication) and [OAuth 2.0 / API token scopes](https://developer.atlassian.com/cloud/bitbucket/scopes-for-oauth-2-3LO-and-forge-apps/) — verified 2026-11-29.
- [Pagination](https://developer.atlassian.com/cloud/bitbucket/rest/intro/#pagination) — verified 2026-11-29.
- [API request limits](https://support.atlassian.com/bitbucket-cloud/docs/api-request-limits/) — verified 2026-11-29.
- [View your pipeline, rerun semantics](https://support.atlassian.com/bitbucket-cloud/docs/view-your-pipeline/) — verified 2026-11-29.

Live API validation: not performed. The references above are documentation research only.

## 4. Authentication requirements

The current observer sends `Authorization: Bearer <authToken>`. That shape matches the documented OAuth 2.0 access-token
examples. Bitbucket API tokens use HTTP Basic with the Atlassian email as username and the token as password, and app
passwords are deprecated; the current configuration has no email field and cannot represent that pair. Repository,
project and workspace access tokens are documented as tokens, but whether this endpoint accepts them as Bearer is
documentation unverified. The adapter keeps the existing Bearer credential and does not add a Basic fallback. Read-only
access is possible with the `pipeline` OAuth scope or the `read:pipeline:bitbucket` API-token scope. Never serialize, log
or include the header in evidence. No cookie or query-string credential is accepted.

## 5. Minimum required permissions

`pipeline` for OAuth 2.0 and Connect apps, or `read:pipeline:bitbucket` for Forge apps and API tokens. The documented
scope covers pipelines, steps and logs, which is the whole retrieval sequence. Do not request `pipeline:write`,
`pipeline:variable`, `repository:write` or any admin scope. The token's identity must still be able to see the
repository; a private repository without access returns `404`, which is classified as `not_found`, not as a scope error.

## 6. Exact failure identity strategy

`failureId = pipeline.uuid` exactly as returned by the API, braces and case preserved. The diagnostic scope is
`bitbucket:<workspace>/<repo>/<branch>`. A new push or a full pipeline rerun creates a new pipeline and a new UUID, so it
is a new event. A "rerun failed steps" operation updates the existing pipeline and its step log, so the UUID stays the
same and the immutable snapshot is not refreshed automatically. That is the one evolving-looking case in this provider,
and it is handled by keeping the occurrence id stable and requiring explicit recollection. `build_number` is a display
sequence, not identity. Timestamps, branch head, commit hash and array position are never identity. Polling the same
pipeline returns the same id and must not create a second occurrence.

## 7. Diagnostic endpoints and retrieval sequence

| Step | Request | Fields used | Stop condition |
| --- | --- | --- | --- |
| 0 | Validate `failure.failureId` as a UUID with optional braces | none | `invalid_failure_reference` |
| 1 | `GET /2.0/repositories/{workspace}/{repo}/pipelines/{uuid}?fields=uuid,build_number,state,target.ref_name,target.commit.hash,created_on,completed_on` | `uuid`, `build_number`, `state.name`, `state.result.name`, `state.result.error`, `target.ref_name`, `target.commit.hash`, `created_on`, `completed_on` | Not completed or not failed/error |
| 2 | `GET /2.0/repositories/{workspace}/{repo}/pipelines/{uuid}/steps?pagelen=100&fields=values.uuid,values.state,values.started_on,values.completed_on,values.image.name,values.script_commands.name` | step `uuid`, state, result, error, times, image name | No `next` or `maxJobPages` |
| 3 | `GET /2.0/repositories/{workspace}/{repo}/pipelines/{uuid}/steps/{stepUuid}/log` | raw text with `Accept: text/plain`; reject a non-text content type | `maxLogRequests` or total log bytes reached |

Identity checks: step 1 requires the returned `uuid` to equal the requested value exactly; a different value is
`pipeline_mismatch`. `state.result.name` must be `FAILED` or `ERROR`; `SUCCESSFUL`, `STOPPED` and `EXPIRED` are
`non_failure_result`. Step 3 is called only for a step whose validated state result is `FAILED` or `ERROR`, and only with
the step UUID returned by step 2. Do not call the list-pipelines endpoint during collection and do not use
`target.ref_name` to re-identify the pipeline. Path-encode each segment and send the UUID exactly as returned.

## 8. Relevant fields and evidence mappings

| Source field | Category | Stable id | Title / content | Metadata | Timestamp | Source URL |
| --- | --- | --- | --- | --- | --- | --- |
| Pipeline `uuid`, `build_number`, `state.result`, `target`, times | `execution` | `execution` | `Bitbucket pipeline: <build_number>`; result, ref, commit, times | `provider`, `pipelineUuid`, `buildNumber`, `result`, `refName`, `commit` | `created_on` | `https://bitbucket.org/{workspace}/{repo}/pipelines/results/{build_number}` |
| `state.result.error` on an `ERROR` pipeline | `error` | `error:pipeline:0` | `Pipeline error`; error key and message | `provider`, `pipelineUuid`, `errorKey` | `completed_on` | pipeline source URL |
| Step `uuid`, state result, times, image name | `step` | `step:<stepUuid>` | `Step <n>: <result>`; result, start, complete, image | `provider`, `pipelineUuid`, `stepUuid`, `stepIndex`, `result` | `started_on` | pipeline source URL, label `Step <n>` |
| `state.result.error` on an `ERROR` step | `error` | `error:<stepUuid>:state` | `Step error`; error key and message | `provider`, `stepUuid`, `errorKey` | `started_on` | pipeline source URL |
| Log excerpt classified as an error | `error` | `error:<stepUuid>:log:<n>` | `Error excerpt from step <n>`; bounded lines | `provider`, `stepUuid`, `signal`, `startLine`, `endLine` | excerpt time, else `started_on` | pipeline source URL |
| Log excerpt classified as context | `log` | `log:<stepUuid>:<n>` | `Log excerpt from step <n>`; bounded lines | `provider`, `stepUuid`, `signal`, `startLine`, `endLine` | excerpt time, else `started_on` | pipeline source URL |

The public `pipeline_step` schema does not document a `name` or a web link. Use the 1-based position in the API step list
for the title, and the pipeline results URL as the source for every step. Read `image.name` only; do not copy the image
object or command text into evidence. `script_commands[].name` is used only to label a step when it is a short readable
name; command bodies are excluded. In evidence ids, `<stepUuid>` is the UUID without its surrounding braces; the exact
value stays in `metadata.stepUuid`.

## 9. Fields excluded for privacy or security

Never request or serialize: the `Authorization` header, token, cookies, request bodies, `creator`, workspace members,
`variables` including secured variables, `configuration_sources`, `trigger`, repository objects, image credentials,
environment variables, full `setup_commands` and `script_commands` bodies, and any `links` object. Partial responses
(`fields`) are used so those fields are not transferred. Log text may contain incidental secrets, paths, hostnames or
personal data. Exclusion happens at source because the sanitizer is a safety net, not a guarantee. No write request is
ever made.

## 10. Pagination and rate-limit handling

Steps use Bitbucket's paginated envelope. Follow only the opaque `next` link, never construct a page number. `next` must
be HTTPS, host `api.bitbucket.org`, and under the same repository and pipeline steps path; otherwise stop with
`pagination_rejected`. `pagelen=100` is the documented maximum. At most `maxJobPages` pages are read. Logs are read one
at a time, with an optional `Range: bytes=0-1999999` header to bound the transfer. The endpoint documents Range support
and a `200` response, so accept a successful `2xx` ranged response or a normal `200`. Follow at most one `307` redirect
to HTTPS when the target host is in `BITBUCKET_LOG_REDIRECT_HOSTS`, initially only `api.bitbucket.org`. A redirect to any
other host is `redirect_rejected` until live validation records the exact storage host and a test pins it. Never forward
the `Authorization` header on a redirect. `416`, `204` and an empty body produce `log_empty`. `429`, `408` and `5xx` are
retryable; `401`, `403`, `404` and `410` are not. The documented hourly limits are 1,000 requests for the baseline and up
to 10,000 with scaled limits; `Retry-After` is honored when present. The adapter performs one attempt per request and does
not sleep or loop; the manager owns `retryCount`.

## 11. Request and evidence budgets

| Bound | Value | Source |
| --- | --- | --- |
| Response bytes | 2,000,000 per response | `DiagnosticLimits.maxResponseBytes` |
| Requests | 8 maximum: 1 pipeline, 2 step pages, 5 logs | `maxJobPages` + `maxLogRequests` + 1 |
| Step pages / page size | 2 / 100 | `maxJobPages` / `jobsPerPage` |
| Failed steps | 20 | `maxFailedJobs` |
| Evidence items | 40 | `maxItems` |
| Item characters | 4,000 | `maxItemChars` |
| Evidence characters | 20,000 | `maxEvidenceChars` |
| Timeouts | 15 seconds per request, 30 seconds per collection | `requestTimeoutMs` / `collectionTimeoutMs` |
| Total log bytes | 2,000,000 across all log reads | source constant `BITBUCKET_MAX_TOTAL_LOG_BYTES` |

When more than 20 steps failed, emit the first 20 in API order and add `failed_steps_truncated`. When the total log
budget is exhausted, stop logs and add `log_budget_exhausted`.

## 12. Partial and unavailable evidence behavior

| Code | Completeness | Trigger |
| --- | --- | --- |
| `invalid_failure_reference` | unavailable | Failure id is not a UUID |
| `auth_failed` / `forbidden` / `not_found` | unavailable | 401, 403, 404 or 410 on the pipeline read |
| `pipeline_mismatch` | unavailable | Returned UUID differs from the requested UUID |
| `pipeline_incomplete` / `non_failure_result` | unavailable | State is not `COMPLETED`, or result is `SUCCESSFUL`, `STOPPED` or `EXPIRED` |
| `rate_limited` / `unsupported_api_version` / `response_too_large` / `invalid_response` / `request_failed` | unavailable or partial | 429 after retries, rejected route, bounded read or schema failure; step/log-only failures are partial |
| `steps_unavailable` / `steps_truncated` / `pagination_rejected` | partial | Step list failed, page cap reached, or unsafe `next` link |
| `no_failed_steps` / `failed_steps_truncated` | partial | Failed pipeline but no failed step, or more than `maxFailedJobs` failed steps |
| `logs_unavailable` / `log_empty` / `log_too_large` / `log_truncated` / `log_budget_exhausted` / `log_requests_truncated` | partial | Some logs missing, empty, oversized, cut or capped |
| `no_error_signal` | partial | No state error or log excerpt classified as an error |
| `redirect_rejected` | partial | Log redirect was not HTTPS, cross-host or exceeded one hop |

A failed step list or log request must never discard the execution item or already collected step/error items.
`unavailable` is returned with zero items only when the pipeline itself cannot be validated. Completeness `complete`
requires a failed pipeline, at least one failed/errored step, no limitations and at least one error item.

## 13. Recovery and repeated-failure semantics

`refreshPolicy: 'immutable'` for a completed pipeline. `SUCCESS` clears evidence. `NA` and `CHECKING` retain the last
failure. `STOPPED` and `EXPIRED` map to `NA` per the foundation correction, so they do not start collection. A new
pipeline UUID replaces the previous failure. A rerun of failed steps keeps the UUID and updates the source log; the
adapter keeps the first immutable snapshot until an explicit recollection. The manager deduplicates by
`observerId + scope + uuid` and rejects stale results. Notifications continue to compare `State.error.id`; this adapter
does not change notification behavior. Inference deduplication stays in the manager.

## 14. Deterministic test fixtures

Fixtures live under `fixtures/ai-eval/bitbucket/<case>/` as `input.json` and `expected.json`, following the GitHub
layout. UUIDs are synthetic, for example `{aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa}`.

| Case | Synthetic response | Expected evidence |
| --- | --- | --- |
| `step-failure-complete` | Pipeline `FAILED`; 3 steps; step 2 `FAILED`; log with compiler error | `execution`, `step:<uuid>`, `error:<uuid>:log:0`, `log:<uuid>:1`; `complete` |
| `error-result` | Pipeline `ERROR` with `state.result.error`; step `ERROR` | `execution`, `error:pipeline:0`, `step:<uuid>`, `error:<uuid>:state` |
| `stopped-result` | Pipeline `COMPLETED` with `STOPPED` | No provider call; observer `NA`, no evidence |
| `steps-unavailable` | Pipeline fails; steps return 500 | `execution` only; `partial`; `steps_unavailable` |
| `identity-mismatch` | Requested UUID A; response UUID B | Zero items; `unavailable`; `pipeline_mismatch` |
| `no-failed-steps` | Pipeline `FAILED`; all steps `NOT_RUN` | `execution`; `partial`; `no_failed_steps` |
| `log-too-large` | Step `FAILED`; log exceeds the per-response byte cap | `execution`, `step`; `partial`; `log_too_large` |
| `secret-in-log` | Log contains `SYNTHETIC_BITBUCKET_TOKEN` | Redacted; `content_redacted`; forbidden string absent |

## 15. Regression tests

- Unit: UUID validation and preservation, scope, result mapping including `STOPPED`/`EXPIRED`, step pagination and
  unsafe `next` rejection, step classification, stable ids, log Range header, redirect handling with header stripping,
  byte budgets, metadata numeric types, limitation codes, sanitization.
- Provider fixture test and evaluation fixture: replay each fixture through a fake `FetchLike`, normalize through
  `normalizeEvidence`, assert exact completeness, ids, categories, metadata and forbidden strings, and keep one
  `fixtures/ai-eval/bitbucket/step-failure-complete` case with `futureRubric`. `bun run test:evals:mock` must pass
  without a model.
- Mock scenario and browser journey: `diagnostics-bitbucket` with one failed pipeline and a partial step-list variant;
  open the failed observer, assert execution/step/error items and the partial limitation, recollect, and assert the
  panel remains stable.

## 16. Real API validation prerequisites

Use a dedicated Bitbucket Cloud workspace and a private test repository with a `bitbucket-pipelines.yml` whose failing
step can be triggered on demand. Use an OAuth access token with `pipeline`; a repository, project or workspace access
token is an alternative only if the run confirms the Bearer shape. Configure the observer, push a failing commit, then
run `bun run dev`. Verify: `State.error.id` equals the pipeline UUID; evidence contains execution, failed steps, state
errors and bounded logs; a second poll does not re-collect; a successful push clears evidence; `STOPPED` does not
collect. Revoke the token and delete the repository afterwards. Cannot be validated locally: real step pagination, `307`
log redirect hosts, actual log sizes, hourly rate-limit behavior and in-place rerun log updates.

## 17. Known limitations

- The current Bearer-only credential cannot represent a Bitbucket API token's Basic email/token pair. That is a
  configuration gap, not a provider capability. The `pipeline_step` schema does not document a step name or web URL;
  titles use position and the pipeline results URL, and an in-place failed-step rerun is not refreshed automatically.
  Logs may be truncated at the byte cap, and retention is workspace-controlled; Bitbucket Server, Data Center and
  cross-host log redirects remain unsupported.

## 18. Definition of done

- Evidence is bounded, sanitized, memory-only and separate from `State`.
- `failureId` is the validated pipeline UUID and never a poll timestamp.
- A mismatched UUID yields no evidence from another pipeline; partial collection keeps the pipeline and step evidence.
  `refreshPolicy` is `immutable`; the adapter never schedules, retries in a loop or mutates operational status.
- Unit, fixture, evaluation and browser tests pass, including identity mismatch, `STOPPED` and partial cases; the
  capability marker, translations and limitations are accurate.
- `bun run check`, `bun run test:e2e`, `bun run test:evals:mock` and `bun run audit` pass.
