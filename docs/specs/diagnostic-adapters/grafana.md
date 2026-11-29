# Grafana diagnostic adapter

Status: implemented on `main` for Phase 4.1.3; the static capability marker remains off pending live-instance validation.
The observer probes runtime health first and falls back to the existing provisioning path only when the runtime route is
absent (404/405); authentication failures and malformed responses fail closed. Owns `src/extensions/grafana/**`, this spec
and `fixtures/ai-eval/grafana/**`. Refresh policy: `evolving`. The adapter preserves the alert-rule execution-error scope;
it does not add general alert-state monitoring.

## 1. Current observer behavior

`src/extensions/grafana/observer/index.ts` probes `GET {url}/api/prometheus/grafana/api/v1/rules` with
`Authorization: Bearer <authToken>`, reads runtime `health === 'error'` and excludes paused rules. It returns
`error.id` as the sorted failing-UID set and the first five titles as description. Any runtime error is `FAILURE`; none is
`SUCCESS`. A 404/405 falls back to the legacy provisioning path only for monitoring; 401/403 or a malformed runtime
response is `NA`, never a silent success. `execErrState` is configuration, not runtime health and is ignored by the runtime
path. The observer exposes a diagnostic provider and scope `grafana:<url>`; the provider never uses the provisioning
fallback as evidence.

## 2. Supported API versions

- Primary: `GET {url}/api/prometheus/grafana/api/v1/rules`, Grafana's Prometheus-compatible rules endpoint. It returns
  rule groups with `health`, `lastError`, `lastEvaluation`, `evaluationTime`, `state`, `query`, labels and UIDs. The
  route is registered in Grafana source and returns `ok`, `error` or `nodata` (section 3). The oldest Grafana version is
  not stated in public docs; live validation must confirm it. This is unresolved, not an assumption.
- The legacy Alerting Provisioning API is partially replaced and deprecated; its alert-rule endpoints will be removed in
  a future release. It is not used for evidence because it has no runtime health. The observer may still use it as a
  monitoring-only fallback when the runtime route returns 404/405; authentication failures and malformed runtime responses
  fail closed and never fall back.
- The new Alert rules HTTP API (`/apis/rules.alerting.grafana.app/v1beta1/namespaces/{namespace}/alertrules`) is
  Grafana 13.3+ beta with `status.health`, `status.lastError` and `status.lastEvaluationTime`. It is the long-term
  successor, not the 4.1.3 primary because it needs namespace resolution. Grafana 13 deprecates `/api` in favour of
  `/apis`; legacy routes remain operational but are no longer updated. The adapter keeps the legacy route until the new
  API is the documented minimum, then migrates behind the same contract.

## 3. Official documentation references and verification date

- [Alerting provisioning HTTP API](https://grafana.com/docs/grafana/latest/developers/http_api/alerting_provisioning/) — deprecated, verified 2026-11-29.
- [Alert rules HTTP API](https://grafana.com/docs/grafana/latest/developer-resources/api-reference/http-api/alert-rules/) and [Prometheus HTTP API: rules](https://prometheus.io/docs/prometheus/latest/querying/api/#rules) — verified 2026-11-29.
- [No Data and Error states](https://grafana.com/docs/grafana/latest/alerting/fundamentals/alert-rule-evaluation/nodata-and-error-states/), [alert state and health](https://grafana.com/docs/grafana/latest/alerting/fundamentals/alert-rule-evaluation/alert-rule-state-and-health/), [RBAC](https://grafana.com/docs/grafana/latest/alerting/set-up/configure-rbac/) and [authentication](https://grafana.com/docs/grafana/latest/developer-resources/api-reference/http-api/authentication/) — verified 2026-11-29.
- Grafana source: `pkg/services/ngalert/api/generated_base_api_prometheus.go` for the route and
  `pkg/services/ngalert/state/manager.go` for `StatesToRuleStatus` (`ok`, `error`, `nodata`); a compatibility reference,
  not a stable public contract.
- Live API validation: not performed. Documentation research is not live validation.

## 4. Authentication requirements

Use `Authorization: Bearer <service account token>` on every request. The token comes from the existing Grafana
configuration and is never logged, written to evidence, fixtures or the clipboard. Grafana Cloud accepts only service
account tokens; OSS also accepts basic auth, but the adapter adds no second auth path. `X-Grafana-Org-Id` is not sent.

## 5. Minimum required permissions

| Permission | Scope | Purpose |
| --- | --- | --- |
| `alert.rules:read` | `folders:*` or `folders:uid:*` | Read Grafana-managed rules and runtime health. |
| `folders:read` | Matching folder scope | Required alongside `alert.rules:read`. |
| `alert.rules.external:read` | `datasources:*` or `datasources:uid:*` | Read data-source-managed rules if present. |

The adapter does not request `alert.provisioning:read`, `alert.instances:read`, datasource query permission or any write
action. A Viewer basic role can read rules in folders it can access. If the token cannot see a folder, those rules are
absent; the adapter cannot distinguish that from "no failing rule", which section 17 records.

## 6. Exact failure identity strategy

The occurrence is the set of alert rules whose **runtime** health is `error` and that are not paused.
`execErrState`, alert instance state (`firing`, `pending`, `normal`) and `nodata` are not failure signals in this scope.

1. Keep rules where `health === "error"` and `isPaused !== true`; collect and sort their `uid` values.
2. `failureId = sortedUids.join(",")`, matching the foundation's corrected identity so the runtime-health upgrade does not
   re-notify every existing failing rule. No hash is used: the id stays debuggable and the set is bounded.
3. `State.error.id` and `FailureReference.failureId` use the same value. A rule that recovers leaves the set and changes
   the id if others remain; when none remain, the observer returns `SUCCESS` and evidence is cleared.
4. A rule recreated with a new UID is a new occurrence. A new `lastError` for the same UID is not; the evolving refresh
   updates the evidence under the same id. Poll timestamps are never used.

## 7. Diagnostic endpoints and retrieval sequence

1. `GET {url}/api/prometheus/grafana/api/v1/rules`
   - Require HTTP 2xx and `status === "success"` with `data.groups` an array. A 404, HTML response or different envelope
     is `rules_api_unavailable`; no fallback to the provisioning API.
   - Read `groups[].name`, `file`, `folderUid`, `interval` and `rules[]` fields `uid`, `name`, `query`, `health`,
     `lastError`, `lastEvaluation`, `evaluationTime`, `state`, `labels`, `annotations`, `isPaused`, `queriedDatasourceUIDs`.
     Recompute the sorted failing-UID set and require equality with `failure.failureId`; else stop with
     `failure_identity_mismatch`. No `error` rule returns `unavailable`/`no_execution_errors`.
2. Stop. No provisioning request, no Alertmanager request, no active-alert instances.

The Alertmanager-compatible endpoint (`/api/alertmanager/grafana/api/v2/alerts`) is researched but unused: it reports
firing alert instances, not rule evaluation errors, and using it would expand scope.

## 8. Relevant fields and evidence mappings

| Source field | Category | Stable id | Title / content | Metadata | Timestamp | Source URL |
| --- | --- | --- | --- | --- | --- | --- |
| `uid`, `name`, `health`, `state` | `alert` | `grafana.rule.<uid>` | Rule title; health, state, folder, group, UID | `provider`, `ruleId`, `status` | `lastEvaluation` | `{url}/alerting` |
| `query`, `duration`, `keepFiringFor` | `condition` | `grafana.condition.<uid>` | Query and pending/keep-firing durations | `provider`, `ruleId` | `lastEvaluation` | `{url}/alerting` |
| `lastError` | `error` | `grafana.error.<uid>` | Evaluation error text, bounded to 1500 chars | `provider`, `ruleId`, `status=error` | `lastEvaluation` | `{url}/alerting` |
| `folderUid`, group `name`, `queriedDatasourceUIDs` | `resource` | `grafana.resource.<uid>` | Folder, group and queried datasource UIDs | `provider`, `ruleId`, `resource` | None | `{url}/alerting` |
| Allowed labels/annotations (`severity`, `team`, `service`, `env`, `summary`) | `resource` | `grafana.labels.<uid>` | One line per allowed key | `provider`, `service`, `environment`, `severity` | None | `{url}/alerting` |

`name` is the rule title in Grafana's response. Timestamps are `lastEvaluation` values, not collection time. A per-rule
deep link is not documented/verified, so all items use the alerting landing page; the UID is in the evidence.
`alerts[]` instances are not serialized.

## 9. Fields excluded for privacy or security

Excluded at source: `alerts[]` (active instances, values, annotations), notification settings, contact points,
receivers, `provenance`, full `data`/`model` expression objects, datasource credentials and URLs, all labels and
annotations except the allowlist, request headers, cookies and raw response bodies. `lastError` is untrusted source text
and may incidentally contain a datasource hostname or query fragment; it is bounded, sanitized and never executed.
Pattern redaction is a safety net, not a guarantee. Query text is included because it is the rule condition; it is
bounded and may contain literal values, which the sanitizer can only partially address.

## 10. Pagination and rate-limit handling

The endpoint supports `group_limit` and `group_next_token`, but the adapter deliberately does not paginate: stopping
early could hide a failing rule and turn a real failure into `SUCCESS`. It reads one response bounded by
`DiagnosticLimits.maxResponseBytes`; a response over the bound is `rules_response_too_large`, not a partial success.
`429` and `5xx` are retryable; `401`, `403` and `404` are decisions. No internal retry loop or sleep; the manager
retries the collection once. A `429` body is not parsed into evidence.

## 11. Request and evidence budgets

| Budget | Value | Behaviour at the limit |
| --- | --- | --- |
| Requests / pages | 1 / 1 | No pagination; a truncated list would be unsafe. |
| Response bytes | `maxResponseBytes` (2 MiB) | `rules_response_too_large`; `unavailable`, not `SUCCESS`. |
| Rules parsed | 1000 (`MAX_GRAFANA_RULES`) | `rules_truncated`; `partial`; identity covers parsed rules only. |
| Items / error excerpt / chars | `maxItems` 40 / 1500 / 4000 per item / 20000 total | `items_truncated`, `content_truncated`, `evidence_truncated`. |
| Timeouts / retries / concurrency | 15 s / 30 s / 1 / 1 | Abort or one manager retry; sequential. |

The 1000-rule cap is a CPU bound. If it is reached, the observer must return `NA`, not `SUCCESS`, because a failing rule
may be outside the parsed set. This is an unresolved edge case for very large Grafana instances.

## 12. Partial and unavailable evidence behavior

- `unavailable`: 401/403/404, non-JSON or wrong envelope, `status !== "success"`, `rules_response_too_large`, no failing
  rule, or a recomputed failure id that does not match the request. The single primary request has no auxiliary
  endpoint, so a failure means no usable evidence.
- `partial`: a failing rule has empty `lastError` (`rule_error_empty`), labels are redacted/truncated, the rule cap is
  reached, or the response is otherwise truncated. `complete` means the request succeeded, identity matched, every
  failing rule has a non-empty error, and nothing was truncated or redacted.
- Reused codes: `auth_failed`, `forbidden`, `not_found`, `rate_limited`, `invalid_response`, `response_too_large`,
  `request_failed`, `content_truncated`, `evidence_truncated`, `items_truncated`, `content_redacted`. New:
  `rules_api_unavailable`, `rules_response_too_large`, `rules_truncated`, `rule_error_empty`,
  `failure_identity_mismatch`, `no_execution_errors`.

## 13. Recovery and repeated-failure semantics

`health === "ok"` for every rule produces `SUCCESS`; the manager clears evidence. `nodata` is not a failure in this
scope; a rule set with no `error` rules maps to `SUCCESS`, so an error-to-nodata transition clears evidence. `NA` (request
failure) retains the last evidence. The id changes when the failing rule set changes, when a rule UID changes, or when a
paused rule leaves the set. A new `lastError`, `lastEvaluation`, label or annotation under the same UID does not change
the id; the evolving refresh updates the evidence and fingerprint. Notifications deduplicate on the id; inference
deduplicates on the fingerprint. The adapter never notifies. Refresh is bounded by `DiagnosticLimits.evolvingRefreshMs`
(two minutes) while the id is stable; a failed refresh backs off and keeps the last evidence. No incident history is kept.

## 14. Deterministic test fixtures

| Fixture | Contents | Expected result |
| --- | --- | --- |
| `rules-exec-error.json` | One `health=error` rule, one `ok` rule | One failing UID; alert/condition/error items |
| `rules-multi-error.json` | Two `health=error` rules in different folders | Sorted UID set; two rule items; id differs from single |
| `rules-focused-healthy.json` | `execErrState=Error`, `health=ok` | No failing rule; `no_execution_errors`; observer `SUCCESS` |
| `rules-nodata.json` | `health=nodata` | No failing rule; scope preserved |
| `rules-error-empty.json` | `health=error`, `lastError=""` | `partial`, `rule_error_empty`; alert item present |
| `rules-paused-error.json` | `health=error`, `isPaused=true` | Excluded; no failing rule |
| `rules-identity-mismatch.json` | Requested UID set differs from response | `unavailable`, `failure_identity_mismatch` |
| `rules-redacted.json` | Labels/annotations with emails/tokens; `alerts[]` values | Forbidden strings and instances absent; redaction flagged |
| `rules-malformed.json` | Missing `groups`, non-array `rules`, missing UID | `unavailable`/`invalid_response`; no partial success |
| `rules-too-large.json` | Response above the byte or rule cap | `unavailable`/`rules_response_too_large`; observer `NA` |

All fixtures are synthetic and contain no real Grafana URL, token, folder, datasource, customer label or alert value.

## 15. Regression tests

- Unit: health values (`ok`, `error`, `nodata`), paused exclusion, sorted UID identity, `execErrState` ignored for
  status, empty `lastError`, folder/datasource extraction, label allowlist, byte/rule caps, redaction, retryable statuses
  and scope.
- Provider fixture tests: every fixture in section 14; exact ids, categories, metadata, timestamps, limitation codes, and
  no `alerts[]` or notification settings. Contract tests cover schema 2, metadata validation,
  `refreshPolicy: 'evolving'`, the evidence key and no `State` mutation.
- Evaluation fixture: a deterministic `test:evals:mock` case in the Grafana group using `rules-exec-error.json`;
  `normalizeEvidence`, metadata validation and `assessEvidence` must pass without a model. The `execErrState`-only case
  must produce no evidence, not a false positive.
- Mock scenario and browser journey: `diagnostics-grafana-rule-error` in `mock.ts`, added to the required-scenario list;
  Playwright expands the observer and asserts rule/condition/error items and the `/alerting` link.

## 16. Real API validation prerequisites

Use a Grafana OSS or Cloud test stack with a Viewer service account token that can read the target folders and
datasources. Create two rules in a test folder: one with a deliberately invalid datasource URL (runtime `health=error`)
and one healthy rule configured with `execErrState=Error`. The healthy rule must not be a failure; the broken rule must
be. Capture the rules response for both, then verify evidence, identity on recovery and re-failure, and the absence of
alert instances. Repeat on the oldest supported Grafana version; if the route is absent, record `rules_api_unavailable`
and stop. Cleanup: delete both rules, the folder, the service account and the token. Live validation cannot cover every
datasource type, Cloud organization or rule count. Live API validation: not performed.

## 17. Known limitations

- `health` values `ok|error|nodata` and `lastError` are verified in Grafana source and public health docs, but the
  Prometheus-compatible endpoint is not a stable public Grafana API contract; a future release can change it.
- The oldest supported Grafana version is not documented, and Grafana Cloud may apply different RBAC or API
  availability than OSS. The adapter must fail closed (`unavailable`/`NA`) when the route is absent, never fall back to
  `execErrState`; live validation on the target edition is required.
- Folder visibility can silently omit rules, so `SUCCESS` is relative to the token's visibility. No pagination means a
  very large response is unavailable rather than risking a missed failure; the 1000-rule cap fails closed the same way.
- `lastError` can contain datasource or query details; it is bounded and sanitized, not guaranteed anonymous. No
  per-rule deep link is verified; `/alerting` is the only safe link.
- `firing`, `pending`, `normal`, `No Data` and configured `execErrState` are not failure signals. Adding them is a
  separate product decision.
- The new `/apis` Alert rules API and Grafana 13 deprecation are future migration work; the adapter keeps the legacy
  route behind the provider contract.

## 18. Definition of done

- Evidence is bounded, sanitized, memory-only and separate from `State`; no active alert instances, notification
  settings, datasource credentials or full response is serialized.
- Failure identity is the sorted runtime failing-rule set and never uses `execErrState`, `alerts[]` or a poll timestamp.
- The observer uses the same runtime health source, exposes `getDiagnosticProvider()` and a stable
  `getDiagnosticScope()` of `grafana:<url>` with any trailing slash removed.
- The provider declares `refreshPolicy: 'evolving'`, uses `collection.ts`, and never schedules, retries internally or
  writes notifications, webhook data, clipboard or files.
- The capability marker stays GitHub-only until the adapter passes fixture, mock and real-instance validation. Unit,
  fixture, evaluation, mock and Playwright tests pass; limitation labels and the scenario list are updated.
- `bun run check`, `bun run test:e2e`, `bun run test:evals:mock` and `bun run audit` pass.
