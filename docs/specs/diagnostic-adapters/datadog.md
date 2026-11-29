# Datadog diagnostic adapter

Status: implemented on `main` for Phase 4.1.3; the static capability marker remains off pending live-instance validation.
The US1-FED UI value was corrected from `dddog-gov.com` to `ddog-gov.com`; the legacy typo is accepted only as an alias for
that one supported site. Owns `src/extensions/datadog/**`, this spec and `fixtures/ai-eval/datadog/**`. Refresh policy:
`evolving`. The adapter never changes operational status, notifications, the issue webhook or `State`.

## 1. Current observer behavior

`src/extensions/datadog/observer/index.ts` calls
`GET https://api.{site}/api/v1/monitor/{monitorId}?group_states=alert,warn` with `DD-API-KEY` and `DD-APPLICATION-KEY`,
maps `data.overall_state`, and returns
`error.id = "dd:" + monitorId + ":" + hashString(canonicalJson(sortedFailingGroupKeys))` with `description = data.message`.
`OK` is `SUCCESS`; `Alert`/`Warn` are `FAILURE`; `Ignored`, `No Data`, `Skipped` and `Unknown` are `NA`. A missing or empty
`state.groups` uses the monitor-level `*` key. A rejected combined `group_states` value retries once with `all`. The link
uses the site-specific UI host map (`app.us3...`, `app.us5...`, `app.ap1...`, `app.ddog-gov...`), not `app.<site>`. The
observer exposes a diagnostic provider and scope `datadog:<site>:<monitorId>`.

## 2. Supported API versions

- Monitors API v1 (`/api/v1/monitor/{monitor_id}`) and Events API v2 (`POST /api/v2/events/search`).
- Logs Search API v2 is researched but not requested in 4.1.3; see section 17.
- Sites: `datadoghq.com`, `us3.datadoghq.com`, `us5.datadoghq.com`, `datadoghq.eu`, `ap1.datadoghq.com`,
  `ap2.datadoghq.com`, `uk1.datadoghq.com`, `ddog-gov.com`, `us2.ddog-gov.com`. API and application hosts come only from
  this explicit map. An unknown, malformed or URL-like site is `unsupported_site`; the observer makes no request and
  produces no link, and the provider makes no request. `dddog-gov.com` is a compatibility alias for `ddog-gov.com` only.
  Datadog publishes no version beyond v1/v2, so the adapter validates the response shape and identity. A missing `data.id`
  is `invalid_response`; a missing or empty `state.groups` uses the monitor-level `*` fallback and is partial, never
  success.

## 3. Official documentation references and verification date

- [Get a monitor's details](https://docs.datadoghq.com/api/latest/monitors/get-a-monitors-details/) — verified 2026-11-29.
- [Search events](https://docs.datadoghq.com/api/latest/events/search-events/) — verified 2026-11-29.
- [Search logs (POST)](https://docs.datadoghq.com/api/latest/logs/search-logs-post/) — verified 2026-11-29; not used.
- [Rate Limits](https://docs.datadoghq.com/api/latest/rate-limits/) and [Monitors](https://docs.datadoghq.com/api/latest/monitors/) — verified 2026-11-29.
- Live API validation: not performed. Documentation research is not live validation.

## 4. Authentication requirements

Both headers are required on every request: `DD-API-KEY: <api key>` and `DD-APPLICATION-KEY: <application key>`.
Credentials come from the existing observer configuration, are never logged, written to evidence, fixtures or the
clipboard, and are not forwarded on redirects. The adapter uses `fetchWrapper` and adds no OAuth or second store.

## 5. Minimum required permissions

`monitors_read` covers monitor details and group states; `events_read` covers event search. `logs_read_data` is not
requested in 4.1.3. The application key needs the same read scopes; no write, mute, downtime or incident permission is
needed. Event search can read events beyond the monitor, so the query is narrow (`@monitor.id`) and unrelated events are
discarded by the identity check.

## 6. Exact failure identity strategy

Monitor identity is `data.id`. Alert occurrence identity is the sorted set of failing group keys; the set is the event,
not the trigger timestamp. One monitor can have many independently triggering groups.

1. Canonicalize each key in `data.state.groups`: split on `,`, trim, drop empties, sort, join with `,`. Empty becomes `*`.
2. `failureId = "dd:" + monitorId + ":" + hashString(canonicalJson(sorted canonical keys))` (16 hex), reusing
   `hashString`/`canonicalJson` from `src/core/intelligence/fingerprint.ts`. It is a bounded identity, not a security
   primitive; section 17 records the collision limit.
3. `groupHash = hashString(canonicalKey).slice(0, 8)`; it is used only in the `dd.group.<hash>` evidence id, never in
   the failure id.
4. `last_triggered_ts` is source evidence and the group item timestamp; it is not part of `State.error.id` or
   `FailureReference.failureId`.

`State.error.id` and `FailureReference.failureId` use the same value. Repeated alerts and renotifications keep the same
failing group set, so the id is stable and notification deduplication works. A recovery removes the group; when all
groups recover, the observer returns `SUCCESS` and the manager clears evidence. A re-trigger of the same group set reuses
the id, but the preceding `SUCCESS` has already cleared the old evidence, so the new collection starts clean. A group
joining or leaving the failing set changes the id and invalidates old evidence. A monitor edit that does not change the
set keeps the id. Poll timestamps are never used. If `state.groups` is absent, the adapter uses the single key `*` and
adds `occurrence_group_missing`; repeated alerts then collapse to a monitor-level identity and completeness is at most
`partial`.

## 7. Diagnostic endpoints and retrieval sequence

1. `GET https://api.{site}/api/v1/monitor/{monitorId}?group_states=alert,warn`
   - Uses `id`, `name`, `type`, `query`, `overall_state`, `priority`, `options.thresholds`, `state.groups`, `tags`,
     `created`, `modified`.
   - Identity check: `data.id === monitorId` and `overall_state` is `Alert` or `Warn`. Recompute `failureId` from the
     failing groups and require equality with `failure.failureId`; otherwise stop with `failure_identity_mismatch`.
   - If the API rejects the combined `group_states` value, retry once with `group_states=all` and filter client-side.
2. `POST https://api.{site}/api/v2/events/search` with
   `{"filter":{"query":"@monitor.id:<id>","from":"<earliestTrigger-300s>","to":"now"},"sort":"timestamp","page":{"limit":10}}`.
   Accept only events whose `attributes.monitor_id` (or `attributes.attributes.monitor.id`) equals `monitorId`; require
   `timestamp >= earliestTrigger - 300s`; keep at most five events, newest first. Event IDs are evidence IDs only, never
   the failure identity.
3. Stop. No log search, no full event payload, no monitor message.

A 403/404 on step 1 is `unavailable`; a failure on step 2 keeps step 1 evidence and is `partial`.

## 8. Relevant fields and evidence mappings

| Source field | Category | Stable id | Title / content | Metadata | Timestamp | Source URL |
| --- | --- | --- | --- | --- | --- | --- |
| `id`, `name`, `overall_state`, `priority` | `alert` | `dd.monitor` | Monitor name; state, priority, type, id | `provider`, `ruleId`, `status`, `priority` | `modified` | Monitor link |
| `type`, `query`, `options.thresholds` | `condition` | `dd.condition` | Type and query; critical/warning/OK thresholds | `provider`, `ruleId` | None | Monitor link |
| Group key, `status`, `last_triggered_ts` | `alert` | `dd.group.<hash>` | Group key; status and trigger time | `provider`, `ruleId`, `status`, `resource` | trigger time | Monitor link |
| `last_notified_ts`, `last_resolved_ts` | `event` | `dd.group.<hash>.activity` | Notification and recovery times | `provider`, `ruleId`, `resource` | source time | Monitor link |
| Allowlisted `tags` | `resource` | `dd.tags` | One line per allowed tag | `provider`, `service`, `environment` | None | Monitor link |
| Event `data.id`, `status`, `timestamp`, `monitor_groups` | `event` | `dd.event.<hash>` | Status and groups; no message or title | `provider`, `eventId`, `status` | event time | Monitor link |

Allowed tags are `env`, `service`, `team`, `version`, `region`, `cluster`, `namespace` and `pod`. Every item has a
credential-free monitor URL. Timestamps are converted from Datadog epochs to ISO 8601; `collectedAt` is set by the core,
not copied into an item. No metric observation is emitted because the documented response does not expose the evaluated
value; section 17 records this.

## 9. Fields excluded for privacy or security

Excluded at source: `message` (mentions and free-form runbook text), `creator.email`, `creator.handle`, `creator.name`,
full `options`, `options.variables`, `scheduling_options`, `restricted_roles`, `assets` URLs, event `message`, `title`,
`hostname`, `device_name`, event `attributes.attributes` beyond the allowlist, request headers, cookies, raw response
bodies and every log record. Logs are not requested. Group keys and tags are bounded and sanitized but may contain
infrastructure names; pattern redaction is a safety net, not a guarantee of anonymity. The adapter never serializes a
complete API response.

## 10. Pagination and rate-limit handling

Monitor details has no pagination. Event search uses a cursor (`meta.page.after`), but the adapter follows no cursor:
it reads one page of at most ten events and keeps five. `429` plus `X-RateLimit-Remaining: 0`, `X-RateLimit-Reset` or
`Retry-After` means back off; `408`, `429` and `5xx` are retryable, while `401`, `403` and `404` are decisions. The
adapter performs no internal retry loop; the manager owns the single retry. Responses use `readBoundedBody`.

## 11. Request and evidence budgets

| Budget | Value | Behaviour at the limit |
| --- | --- | --- |
| Requests / pages | 2 / 1 per endpoint | Stop; no cursor following. |
| Response bytes | `DiagnosticLimits.maxResponseBytes` (2 MiB) | `response_too_large`; that step is unavailable. |
| Items / groups / events / tags | `maxItems` 40 / 10 / 5 / 10 | `groups_truncated`, `events_truncated`, `tags_truncated`; identity still covers every group. |
| Item / evidence characters | `maxItemChars` 4000 / `maxEvidenceChars` 20000 | Core truncation; `content_truncated`, `evidence_truncated`. |
| Timeouts / retries | 15 s / 30 s / `retryCount` 1 | Abort or retry once via the manager; keep usable primary evidence. |

No source-specific byte or time constant is added; the group, event and tag caps are source-specific item caps.

## 12. Partial and unavailable evidence behavior

- `unavailable`: unsupported site, missing/invalid monitor id, `401`/`403`/`404`, malformed body, monitor id mismatch,
  no failing group while `Alert`/`Warn`, or a recomputed failure id that does not match the request.
- `partial`: event search fails (`events_unavailable`), events/groups/tags are capped, a timestamp is missing, content is
  redacted or truncated, or the `group_states=all` fallback was required. `complete` means both requests succeeded,
  identity matched and nothing was truncated or redacted; an empty event page is a valid complete result.
- Reused codes: `auth_failed`, `forbidden`, `not_found`, `rate_limited`, `invalid_response`, `response_too_large`,
  `request_failed`, `content_truncated`, `evidence_truncated`, `items_truncated`, `content_redacted`. New codes:
  `unsupported_site`, `failure_identity_mismatch`, `occurrence_group_missing`, `group_states_unavailable`,
  `events_unavailable`, `events_truncated`, `groups_truncated`, `tags_truncated`.

## 13. Recovery and repeated-failure semantics

`OK` produces `SUCCESS` and clears evidence. `Ignored`, `No Data`, `Skipped` and `Unknown` produce `NA` and retain the
last failure evidence because they are unknown or temporary. `Warn` remains a failure for compatibility. The failure id
changes only when the failing group set changes; renotifications, `last_triggered_ts`/`last_notified_ts` updates and
monitor edits under the same set do not. A re-trigger of the same set after an observed `SUCCESS` reuses the id but starts
with cleared evidence; without an observed `SUCCESS` (for example an `NA` gap), old evidence can be retained for the same
id, which is accepted to preserve notification deduplication and is recorded in section 17. A changed set invalidates
previous evidence and analysis; a resolution clears both. Notifications deduplicate on the failure id; inference
deduplicates on the evidence fingerprint. The adapter never notifies. As an evolving provider it may refresh at most every
`DiagnosticLimits.evolvingRefreshMs` (two minutes) while the id is stable; a failed refresh backs off and keeps the last
evidence visible. There is no incident history and no retention beyond the shared 25-entry, 30-minute cache.

## 14. Deterministic test fixtures

| Fixture | Contents | Expected result |
| --- | --- | --- |
| `monitor-triggered.json` | One `Alert` group, critical 90, query, allowed tags | `dd.monitor`, `dd.condition`, `dd.group.*`, `dd.tags`; stable across two reads |
| `monitor-multi-group.json` | One `Alert` and one `Warn`, two events | Two group items; set id differs from single-group |
| `monitor-renotified.json` | Same group, newer `last_notified_ts` | Same id; new event item only |
| `monitor-retriggered.json` | Same group, new `last_triggered_ts` | Same id; timestamp updated, evidence cleared by prior `SUCCESS` |
| `monitor-group-change.json` | One group replaced by another | New id; old id invalid |
| `monitor-recovered.json` | `OK`, no failing groups | `unavailable`/`no_failing_group`; observer `SUCCESS` |
| `monitor-ungrouped.json` | `Alert` without `state.groups` | `occurrence_group_missing`, monitor-only id, `partial` |
| `monitor-identity-mismatch.json` | Requested 1001, response 1002 | `unavailable`, `failure_identity_mismatch` |
| `events-partial.json` | Events 403, or an event with a different `monitor_id` | `partial`; monitor + condition kept; unrelated event discarded |
| `monitor-redacted.json` | `message`, `creator.email`, host tag | Forbidden strings absent; redaction flagged if a retained field redacts |

All fixtures are synthetic, with no real organization, host, customer or credential data and no full API payload.

## 15. Regression tests

- Unit: site allowlist and UI host mapping, canonical group keys, hashString test vectors, status mapping, group identity,
  renotify vs re-trigger, event monitor-id filter, tag allowlist, timestamp conversion, budgets and truncation,
  partial/unavailable classification, retryable statuses and scope.
- Provider fixture tests: parse every fixture in section 14 and assert exact ids, categories, metadata, timestamps and
  limitation codes; assert `message`, `creator` and host tags never appear. Contract tests cover schema 2, metadata
  validation, `refreshPolicy: 'evolving'`, the evidence key and no `State` mutation.
- Evaluation fixture: a deterministic `bun run test:evals:mock` case in the Datadog group using the triggered fixture;
  it must pass `normalizeEvidence`, `validateDiagnosticMetadata` and `assessEvidence` without a model. An event-only case
  must be `limited`, not silently `rich`.
- Mock scenario and browser journey: `diagnostics-datadog-group` in `mock.ts`, added to the required-scenario list;
  Playwright expands the observer, asserts monitor/condition/group/event items, the source link and evolving-refresh copy.

## 16. Real API validation prerequisites

Use a Datadog trial or sandbox organization, a synthetic monitor tagged `service:barklarm-validation`, and read-only
API/application keys with `monitors_read` and `events_read`. Do not use production monitors or real customer data.
Create the monitor with a deliberately breached test metric, wait for `Alert`, configure a temporary Barklarm observer,
enable diagnostics, expand the evidence and compare monitor, group and event evidence with the Datadog UI. Trigger a
recovery and a re-trigger; verify the id changes only on the re-trigger. Repeat on one non-default site to validate the
UI host map. Cleanup: delete the monitor, revoke both keys and remove the temporary config. Live validation cannot cover
every site, event retention, rate-limit behaviour or monitor type. Live API validation: not performed.

## 17. Known limitations

- The documented monitor response does not expose the current evaluated metric value. The adapter records the query,
  thresholds and group trigger time, not an observed value; it must not invent one.
- `state.groups` can be absent; identity degrades to monitor-level `*` and repeated alerts collapse. A same-set
  re-trigger after an `NA` gap can retain evidence under the same id; an observed `SUCCESS` clears it. `Warn` is a
  product-level failure choice, not a severity claim.
- Event search is eventually consistent and may not contain the trigger event immediately; facets (`monitor_id` nested
  vs flat, `monitor_groups`) are verified from the response model but not live, and mismatches are rejected. The combined
  `group_states=alert,warn` separator is not shown in the docs, so `all` is the tested fallback.
- Logs are intentionally not collected; log-based context needs a source-scoped query, `logs_read_data` and a new PII
  review. Monitor `message` and creator data are excluded, so runbook and ownership context is unavailable.
- The site list can lag new sites; unknown sites are rejected. hashString identity is bounded and non-cryptographic; a
  collision would merge occurrences. Moving from the current raw monitor id to the group-set identity can produce a
  one-time failure notification after upgrade.

## 18. Definition of done
- Evidence is bounded, sanitized, memory-only and separate from `State`; no message, creator, host tag or full payload
  is serialized. Failure identity distinguishes monitor identity from the failing-group occurrence and never uses a poll
  timestamp.
- The observer returns the same id as the provider and exposes `getDiagnosticProvider()` plus a stable
  `getDiagnosticScope()` of `datadog:<site>:<monitorId>`. The provider declares `refreshPolicy: 'evolving'` and never
  schedules, retries internally or writes notifications, webhook data, clipboard or files.
- Unit, provider fixture, evaluation, mock and Playwright tests pass; the capability marker is enabled only after live
  validation. Documentation, limitation codes, translations and the scenario list are accurate.
- `bun run check`, `bun run test:e2e`, `bun run test:evals:mock` and `bun run audit` pass.
