# New Relic diagnostic adapter

Status: blocked in Phase 4.1.3 by NR-G1 through NR-G5. The legacy observer and monitoring are retained; diagnostics remain
`unsupported` and no REST v2 fallback is implemented. Owns `src/extensions/newRelic/**`, this spec and
`fixtures/ai-eval/new-relic/**`. Refresh policy: `evolving` when the gates close. Do not ship until the gates in sections 2,
6 and 17 close.

## 1. Current observer behavior

`src/extensions/newRelic/observer/index.ts` calls `GET https://api.{site}/v2/alerts_violations.json` with `X-Api-Key`,
maps no violations to `SUCCESS` and any violation to `FAILURE`, and returns `error.id = body.violations[0].id` with
`violations[0].condition_name` as description. `violations[0]` is array position, not an occurrence. There is no account
ID, issue/condition identity, entity or state distinction beyond "some violation exists". REST v2 is legacy; the adapter
moves the observer to NerdGraph issue identity in the same release, or evidence cannot match `State.error.id`.

## 2. Supported API versions and ship gates

**Implementation decision (Phase 4.1.3):** deferred. NR-G1 has no backward-compatible account ID source; NR-G2 depends on
an experimental schema; NR-G3 would migrate the observer and notification identity; NR-G4's filtered-query window is not
documented; NR-G5 has no authorized sandbox account. The existing REST observer remains untouched and diagnostics stay
`unsupported`. No REST v2 diagnostic fallback was added.

- REST v2 Alerts (`/v2/alerts_violations.json`) is legacy. New Relic's API Explorer tags it "Deprecation Notice - Alerts
  Violations" and says it will be deprecated after 2024/01; it is still present on 2026-11-29. REST API keys stopped
  working on 2025-03-01, so REST v2 needs a user key beginning `NRAK-`. NerdGraph also uses a user key, but in `API-Key`.
- NerdGraph endpoints: `https://api.newrelic.com/graphql` (US), `https://api.eu.newrelic.com/graphql` (EU),
  `https://api.jp.newrelic.com/graphql` (JP). The region must match the account. Issues use
  `actor.account(id: <accountId>) { aiIssues { ... } }`; the schema is experimental and needs
  `nerd-graph-unsafe-experimental-opt-in: AiIssues`, otherwise `ACCESS_DENIED`.
- Gates: **NR-G1** add `accountId` to `NewRelicConfiguration` and migrate configs; **NR-G2** accept the experimental
  schema; **NR-G3** migrate the observer to issue identity in the same release; **NR-G4** verify the filtered-query time
  window; **NR-G5** complete live validation. A failed gate means no adapter, no REST v2 fallback and no marker.

## 3. Official documentation references and verification date

- [REST API calls for alerts](https://docs.newrelic.com/docs/alerts/scale-automate/rest-api/rest-api-calls-alerts/) and [REST API key EOL](https://docs.newrelic.com/eol/2025/01/deprecation-notice-rest-api-keys.md) — verified 2026-11-29.
- [NerdGraph introduction](https://docs.newrelic.com/docs/apis/nerdgraph/get-started/introduction-new-relic-nerdgraph/), [usage limits](https://docs.newrelic.com/docs/apis/nerdgraph/nerdgraph-usage-limits/) and [issue/event queries](https://docs.newrelic.com/docs/apis/nerdgraph/examples/nerdgraph-issues-api-via-github.md) — verified 2026-11-29.
- [New Relic API keys](https://docs.newrelic.com/docs/apis/get-started/intro-apis/types-new-relic-api-keys/) — verified 2026-11-29.
- [New Relic API Explorer](https://api.newrelic.com/docs/) — `/alerts_violations.json` is tagged as a deprecation notice, verified 2026-11-29.
- Live API validation: not performed. Documentation research is not live validation.

## 4. Authentication requirements

Use a user key (`NRAK-...`) in `API-Key: <user key>` for NerdGraph. The current observer's `X-Api-Key` is REST-only and
is not reused. Do not use license, browser, mobile or REST API keys. The key is tied to a user; removing that user stops
monitoring. The key comes from configuration, is never logged, written to evidence, fixtures or the clipboard, and is not
forwarded on redirects. The adapter sends two queries and no mutations.

## 5. Minimum required permissions

NerdGraph access follows the user's account roles; the public docs do not publish a single `alerts:read` scope for
`aiIssues`. The minimum practical setup is a dedicated validation user with read-only access to the target account and
its Alerts data, plus the experimental opt-in header. Exact role names are documentation unverified and must be
recorded in live validation. Do not use an Owner or Admin key. `ACCESS_DENIED` maps to `permission_denied`, not a retry.

## 6. Exact failure identity strategy

The occurrence is one open New Relic issue, selected deterministically. Issue IDs are stable across incidents and events;
incident IDs and event timestamps are not the occurrence.

1. Query open issues with `states: [CREATED, ACTIVATED]`.
2. Sort candidates by priority (`CRITICAL`, `HIGH`, `MEDIUM`, `LOW`), then `activatedAt` ascending, then `issueId`
   ascending; select the first.
3. `failureId = "nr:" + issueId`. `State.error.id` and `FailureReference.failureId` use the same value.
4. Repeated polls keep the id; new incidents under the issue do not change it. A new primary, a new issue after closure,
   or a different selected issue changes the id. `CLOSED` is recovery; `DEACTIVATED` is `NA` (not active but not proven
   closed) and retains evidence. Reopening is documentation unverified; the same ID keeps identity, a new ID is new.
5. `incidentId` is event-level and never `State.error.id`. Poll timestamps are never used.

If several issues are open, only the deterministic primary is collected; `other_open_issues` records the count and forces
`partial`. A sorted set of all issue IDs was rejected because it churns identity whenever any issue opens or closes.

## 7. Diagnostic endpoints and retrieval sequence

1. `POST https://api.{region}.newrelic.com/graphql` with the experimental header and query
   `actor { account(id: <accountId>) { aiIssues { issues(filter: {states: [CREATED, ACTIVATED]}) { issues {
   issueId priority state title entityGuids entityNames entityTypes totalIncidents createdAt activatedAt updatedAt
   isIdle } nextCursor } } } }`. Require an issues array and no fatal `errors`; inspect GraphQL `errors` even on HTTP 200.
   - Select the primary as in section 6; verify a UUID-like `issueId` and state `CREATED`/`ACTIVATED`, otherwise
     `issue_not_open`. The first response carries the selected fields, so no second issue query is needed.
   - If paginated and the primary is not on page one, add `issues_truncated` and use page one only.
2. `POST .../graphql` with `aiIssues { issuesEvents(filter: {ids: ["<issueId>"]}) { issues { issueId eventType state
   priority title updatedAt timestamp entityGuids } nextCursor } }`. Accept only events whose `issueId` matches; keep at
   most five, newest first. A failed events query keeps step 1 evidence and returns `partial`.
3. Stop. No incident expansion, no `incidentIds`, no policy/condition lookup, no NRQL telemetry.

The `aiIssues` schema is experimental. `ACCESS_DENIED`, unknown fields and missing schema are decisions, not retries.

## 8. Relevant fields and evidence mappings

| Source field | Category | Stable id | Title / content | Metadata | Timestamp | Source URL |
| --- | --- | --- | --- | --- | --- | --- |
| `issueId`, `priority`, `state`, `totalIncidents` | `alert` | `nr.issue` | Issue ID; priority, state and incident count | `provider`, `issueId`, `priority`, `status` | `activatedAt` | `https://one.{region}/nrai` |
| `title[]` (max 5) | `condition` | `nr.condition.<n>` | One incident/condition title per item | `provider`, `issueId`, `priority` | `updatedAt` | `https://one.{region}/nrai` |
| `entityNames[]`, `entityTypes[]`, `entityGuids[]` | `resource` | `nr.entity.<n>` | Entity name, type and GUID | `provider`, `issueId`, `resource` | None | `https://one.{region}/nrai` |
| `issuesEvents[].eventType`, `state`, `title`, `updatedAt` | `event` | `nr.event.<n>` | Event type, state and bounded title | `provider`, `issueId`, `status` | event time | `https://one.{region}/nrai` |

`region` is `newrelic.com`, `eu.newrelic.com` or `jp.newrelic.com`. Epoch milliseconds convert to ISO 8601. A per-issue
deep link is documentation unverified, so the account `nrai` page is used. Condition metadata is text only: titles are not
parsed into `metric`/`value`/`threshold`, and no `metric` item is emitted. Unresolved: condition ID, policy ID, threshold
and observed value need incident/condition expansion (section 17).

## 9. Fields excluded for privacy or security

Excluded at source: `description` (policy/condition free text), `incidentIds` (can be thousands), `acknowledgedBy`,
`closedBy`, `policyIds`, `conditionFamilyId`, `environmentId`, `isCorrelated`, `origins`, `sources`, request headers,
cookies, raw GraphQL responses and any NRQL/telemetry query. Entity GUIDs are opaque identifiers and are included for
correlation; entity names may contain hostnames and are bounded. Titles may contain condition queries and entity names;
they are untrusted, bounded and sanitized, not guaranteed anonymous. Pattern redaction is a safety net.

## 10. Pagination and rate-limit handling

Both queries use `nextCursor`; the adapter follows no cursor, reads one page, keeps the primary issue and at most five
events, and records truncation. NerdGraph limits concurrency to 25 requests per user; the adapter is sequential and uses
two requests. `429` and `5xx` are retryable by the manager; `401`/`403`, `ACCESS_DENIED`, unknown fields and schema
errors are decisions. GraphQL errors inside HTTP 200 are classified before `data` is used. No internal retry loop.

## 11. Request and evidence budgets

| Budget | Value | Behaviour at the limit |
| --- | --- | --- |
| Requests / pages | 2 / 1 per query | No cursor following. |
| Response bytes | `maxResponseBytes` (2 MiB) per response | `response_too_large`; that query is unavailable. |
| Items | `maxItems` (40) | `items_truncated`; `partial`. |
| Titles / entities / events | 5 / 10 / 5 | `titles_truncated`, `entities_truncated`, `events_truncated`. |
| Title / event chars | 300 / 1500 | `content_truncated`; truncation metadata. |
| Item / evidence chars | `maxItemChars` 4000 / `maxEvidenceChars` 20000 | Core truncation; `evidence_truncated`. |
| Timeouts / retries / concurrency | 15 s / 30 s / 1 / 1 | Abort or one manager retry; sequential. |

No source-specific byte or time constant is added; the title, entity and event caps are source-specific item caps.

## 12. Partial and unavailable evidence behavior

- `unavailable`: missing account ID, unsupported region, 401/403, `ACCESS_DENIED`, experimental schema missing, no open
  issue, issue not open, malformed UUID, or a selected issue that does not match the request.
- `partial`: events query fails, titles/entities/events are capped, content is redacted/truncated, the issue query was
  paginated, or `other_open_issues > 0`. `complete` means both queries succeeded, the primary matched, nothing was
  truncated/redacted and no other issue is open.
- Reused codes: `auth_failed`, `forbidden`, `not_found`, `rate_limited`, `invalid_response`, `response_too_large`,
  `request_failed`, `content_truncated`, `evidence_truncated`, `items_truncated`, `content_redacted`. New:
  `account_id_missing`, `experimental_schema_unavailable`, `experimental_opt_in_required`, `issue_not_found`,
  `issue_not_open`, `issue_identity_mismatch`, `events_unavailable`, `other_open_issues`, `condition_id_unavailable`.
- A failed events query never discards issue or entity evidence. A failed issue query has no usable primary evidence and
  is `unavailable`.

## 13. Recovery and repeated-failure semantics

`CLOSED` produces `SUCCESS`; the manager clears evidence. `DEACTIVATED` produces `NA` and retains the last failure
evidence because it is not a proven closure. `CREATED` and `ACTIVATED` produce `FAILURE`. The id stays stable while the
same issue remains primary; new incidents, events, priority changes and entity changes refresh the evidence under the same
id. A new primary or a new issue after closure changes the id and invalidates old evidence. Notifications deduplicate on
the id; inference deduplicates on the fingerprint. The adapter never notifies. Refresh is bounded by
`DiagnosticLimits.evolvingRefreshMs` (two minutes) while the id is stable; a failed refresh backs off and keeps the last
evidence. No incident history is kept.

## 14. Deterministic test fixtures

| Fixture | Contents | Expected result |
| --- | --- | --- |
| `issues-open.json` | One `ACTIVATED` critical issue with entities and titles | `nr.issue`, conditions, entities; stable id |
| `issues-multiple.json` | Critical, high and low open issues | Critical selected; `other_open_issues`; `partial` |
| `issues-priority-tie.json` | Same priority, different `activatedAt`/`issueId` | Oldest then lexicographic selection |
| `issues-closed.json` | `CLOSED` or `DEACTIVATED` primary | `CLOSED` is `SUCCESS`; `DEACTIVATED` is `NA` and retains evidence |
| `issues-events.json` | Three events for the issue, one for another issue | Issue events accepted; foreign event discarded |
| `issues-events-forbidden.json` | Issue 200, events 403 | `partial`; issue and entity evidence kept |
| `issues-identity-mismatch.json` | Requested ID differs from response | `unavailable`, `issue_identity_mismatch` |
| `issues-graphql-errors.json` | HTTP 200 with `errors` and partial `data` | Classified error; no silent success |
| `issues-experimental-missing.json` | `ACCESS_DENIED` for missing opt-in header | `experimental_opt_in_required`; `unavailable` |
| `issues-redacted.json` | `description`, `acknowledgedBy`, `incidentIds`, host entity | Forbidden fields absent; entity bounded |

All fixtures are synthetic and contain no real account ID, user key, customer issue, entity or condition title.

## 15. Regression tests

- Unit: region/host mapping, account ID gate, primary selection ordering, issue vs incident identity, state mapping
  (CREATED/ACTIVATED/DEACTIVATED/CLOSED), GraphQL `errors`, event issue-id filter, caps, redaction, partial/unavailable
  and scope.
- Provider fixture tests: every fixture in section 14; exact ids, categories, metadata, timestamps, limitation codes, and
  no `description`, `acknowledgedBy`, `closedBy`, `incidentIds` or `policyIds`. Contract tests cover schema 2, metadata
  validation, `refreshPolicy: 'evolving'`, the evidence key and no `State` mutation; the experimental header is sent only
  to NerdGraph and never appears in evidence.
- Evaluation fixture: a deterministic `test:evals:mock` case in the New Relic group using `issues-open.json`; it must
  pass `normalizeEvidence`, metadata validation and `assessEvidence` without a model. The title-only case must be
  `limited`, not `rich`, because no structured metric is invented.
- Mock scenario and browser journey: `diagnostics-newrelic-issue` only after NR-G1..G4 close; Playwright expands the
  observer and asserts issue/condition/entity/event items and the `nrai` link. Before the gates the scenario is absent or
  explicitly marked gated.

## 16. Real API validation prerequisites

Use a New Relic sandbox account with Alerts, a dedicated read-only user key, the account ID and the experimental header.
Create a synthetic NRQL condition that opens an issue and a second condition that stays healthy; verify primary
selection, issue state, entities, titles and events. Acknowledge and close the issue; verify `CLOSED` clears evidence and
`DEACTIVATED` does not. Test EU or JP if the account lives there. Cleanup: delete the conditions, remove the validation
user and revoke the key. Record the exact role names, filtered-query time window and issue URL; none are documented well
enough today. Live API validation: not performed.

## 17. Known limitations and unresolved gates

- NR-G1: no `accountId` in the current config. Adding it is a config/UI migration; existing configs must keep working
  until the user supplies it.
- NR-G2: `aiIssues` is experimental; a schema change can break the adapter and there is no stable REST v2 fallback.
- NR-G3: the observer still returns a violation ID; evidence without the observer migration is incorrect. Migrating to
  issue identity can produce a one-time failure notification for an existing violation.
- NR-G4: the 24-hour default window with `states` filtering is documentation unverified; old open issues may be invisible.
  Multiple open issues: only the deterministic primary is collected; others are counted but not diagnosed.
- Condition and policy IDs, thresholds and observed values are unresolved without expanding incidents/conditions;
  `condition_id_unavailable` is expected. Titles are text, not parsed metrics.
- A per-issue deep link and exact issue URL are documentation unverified; the `nrai` landing page is used. Entity names
  can contain hostnames; they are bounded but not guaranteed anonymous.
- The user key is user-scoped; key rotation and user deprovisioning are operational risks. NerdGraph concurrency is 25
  per user; the adapter is sequential and uses two requests.

## 18. Definition of done

- All gates NR-G1..G5 are closed and recorded in the pull request; otherwise the capability marker stays off and the
  legacy observer remains.
- Evidence is bounded, sanitized, memory-only and separate from `State`; no description, incident list, policy ID, user
  identity or raw GraphQL response is serialized.
- Failure identity is `nr:<issueId>` for the deterministic primary issue, never an incident ID or poll timestamp.
- The observer uses the same issue identity, exposes `getDiagnosticProvider()` and a stable
  `getDiagnosticScope()` of `newrelic:<region>:<accountId>`.
- The provider declares `refreshPolicy: 'evolving'`, uses `collection.ts`, and never schedules, retries internally or
  writes notifications, webhook data, clipboard or files.
- Unit, fixture, evaluation, mock and Playwright tests pass; limitation labels, translations and the scenario list are
  updated. `bun run check`, `bun run test:e2e`, `bun run test:evals:mock` and `bun run audit` pass.
