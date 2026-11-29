# Opsgenie diagnostic adapter

Status: implemented on `main` for Phase 4.1.3; the static capability marker remains off pending live validation. Owns
`src/extensions/opsgenie/**`, this spec and `fixtures/ai-eval/opsgenie/**`. Refresh policy: `evolving`. The adapter is
deliberately minimal: one read-only alert request, no write actions, no new product surface, and a removal plan for the
Opsgenie shutdown.

## 1. Current observer behavior

`src/extensions/opsgenie/observer/index.ts` calls
`GET https://api.{host}/v2/alerts/{identifier}?identifierType=id` with `Authorization: GenieKey <apiKey>`, maps the
documented `open` example to `FAILURE` and `closed` to `SUCCESS`. Any other status, including an undocumented `acked`, is
`NA` because its semantics are unverified. It returns `error.id = alert.id` with `alert.message` as description. The
`acknowledged` boolean never changes an open alert to success and does not create a status. The link is `https://app.{host}/alert/detail/{identifier}/details`. The observer rejects a response whose id does
not match the configured identifier and exposes a diagnostic provider and scope `opsgenie:<host>:<identifier>`; it still
ignores `description`, `details`, responders, owner and unapproved tags.

## 2. Supported API versions and product lifecycle gate

- Opsgenie Alert API v2: `GET /v2/alerts/{identifier}` with `identifierType=id|tiny|alias`; the adapter uses `id` only.
  US host `api.opsgenie.com`, EU host `api.eu.opsgenie.com`. The v1 API is deprecated and not used.
- The current Alert API page documents no activity-log endpoint; only alert fields are activity signals (section 7).
  `GET /v2/alerts/{identifier}/logs` is documentation unverified and must not be called.
- Product lifecycle gate: Atlassian announced end of sale on 2025-06-04 and end of support on 2027-04-05; access is shut
  off and unmigrated data deleted on that date. Today is 2026-11-29, so this is maintenance-only. The provider has no
  client-side date gate: the API's own availability and a `410` response produce `product_unavailable`. No Jira Service
  Management migration here.

## 3. Official documentation references and verification date

- [Alert API](https://docs.opsgenie.com/docs/alert-api) — Get Alert, fields, identifier types, verified 2026-11-29.
- [API overview and end-of-support notice](https://docs.opsgenie.com/docs/api-overview) — verified 2026-11-29.
- [Rate limiting](https://docs.opsgenie.com/docs/api-rate-limiting) — verified 2026-11-29.
- [API key management](https://support.atlassian.com/opsgenie/docs/api-key-management/) — read access rights, verified 2026-11-29.
- [Alert de-duplication](https://support.atlassian.com/opsgenie/docs/what-is-alert-de-duplication/) — verified 2026-11-29.
- [Atlassian: The Evolution of IT Operations and Opsgenie](https://www.atlassian.com/blog/announcements/evolution-of-it-operations) — dates, verified 2026-11-29.
- Live API validation: not performed. Documentation research is not live validation.

## 4. Authentication requirements

Use `Authorization: GenieKey <apiKey>` on the single request. The key comes from the existing configuration and is never
logged, written to evidence, fixtures or the clipboard, and is not forwarded on redirects. Use the existing
`fetchWrapper`; no OAuth, basic auth or second transport. The adapter sends no create, acknowledge, close, note, tag,
snooze, escalate or delete request.

## 5. Minimum required permissions

Create a global read-only API key in Settings → API Key Management with **Read** selected and **Configuration Access**
cleared. The API key management doc states that such keys can use Get Alert and List Alerts, while Create Alert,
Acknowledge, Close and Add Note are blocked. No `Create/Update`, `Delete` or configuration right is needed. A team
integration key only sees that team's alerts; use a global read key for an account-level observer. Account Owner/Admin
is not required and should not be used for the diagnostic key.

## 6. Exact failure identity strategy

`alert.id` (UUID) is the occurrence identity. `State.error.id` and `FailureReference.failureId` remain `alert.id`.
The configured `identifier` is an alert ID and is checked against `data.id`; `tinyId` and `alias` are display or
deduplication keys, never failure identity.

- The official Alert API examples document `open` and `closed`. `open` produces `FAILURE` and `closed` produces
  `SUCCESS`; the `acknowledged` boolean never changes an open alert to success. `acked` is not a documented status value
  and is not assumed: the observer returns `NA`, and the provider returns unavailable with `status_unverified`. Live
  validation must confirm any additional status values before they are mapped.
- De-duplication by `alias` increments `count` and updates `lastOccurredAt` on the same alert ID. Repeated polls keep the
  id; notification deduplication works.
- Closing the alert produces `SUCCESS` and clears evidence. A new alert with the same alias after closure gets a new
  `id` because alias uniqueness applies only to open alerts; that is a new occurrence. Reopening a closed alert is
  documentation unverified: the same ID keeps identity, a new ID is a new occurrence.
- `updatedAt`, `lastOccurredAt`, `count`, `tinyId` and poll timestamps never change the failure id.

## 7. Diagnostic endpoints and retrieval sequence

1. `GET https://api.{host}/v2/alerts/{identifier}?identifierType=id`
   - Require HTTP 2xx, a `data` object, a UUID-like `data.id` and an accepted `data.status`; `data.id !== identifier` is
     `alert_identity_mismatch`.
   - Read `id`, `tinyId`, `alias`, `message`, `status`, `acknowledged`, `priority`, `source`, `count`, `createdAt`,
     `updatedAt`, `lastOccurredAt`, `snoozed`, `snoozedUntil`, `entity`, `integration.name/type`, `actions`, aggregate
     `report.ackTime`/`report.closeTime` and allowlisted `tags`.
   - Activity step: the same response. The documented signals are `count`, `lastOccurredAt`, `updatedAt`,
     `report.ackTime`, `report.closeTime` and `acknowledged`; no undocumented log request is made.
2. Stop. No list-alerts, notes, responders, attachment or log endpoint.

A 401/403 is `permission_denied`; 404 is `alert_not_found`; 429/5xx are retryable. A 410 or the documented shutdown date
is `product_unavailable`.

## 8. Relevant fields and evidence mappings

| Source field | Category | Stable id | Title / content | Metadata | Timestamp | Source URL |
| --- | --- | --- | --- | --- | --- | --- |
| `id`, `tinyId`, `message`, `status`, `priority` | `alert` | `og.alert` | Alert ID; bounded message, status, priority, tiny ID | `provider`, `alertId`, `priority`, `status` | `createdAt` | Alert link |
| `source`, `entity`, `integration.name/type`, `actions`, allowlisted `tags` | `resource` | `og.resource` | Source and entity when non-empty; integration, action and tag context | `provider`, `alertId`, `resource` | None | Alert link |
| `count`, `createdAt`, `lastOccurredAt`, `updatedAt`, `acknowledged` | `event` | `og.activity` | Occurrence count, creation, last occurrence and update times | `provider`, `alertId`, `status` | `lastOccurredAt` | Alert link |
| `report.ackTime`, `report.closeTime`, `snoozedUntil` | `event` | `og.timings` | Aggregate acknowledgement/close durations; snooze expiry | `provider`, `alertId` | `updatedAt` | Alert link |

Tags are included only when they match `^(env|service|team|severity|region|version|cluster|namespace):[A-Za-z0-9_.-]{1,80}$`,
at most 10. `createdAt`, `updatedAt`, `lastOccurredAt` and `snoozedUntil` are source ISO timestamps. `ackTime`/`closeTime`
are durations; direct acknowledged and closed timestamps are not exposed, so `updatedAt` is the closest source time. The alert link is
`https://app.{host}/alert/detail/{id}/details`, matching the current observer; a per-alert permalink beyond that pattern is
documentation unverified. No condition or metric item is emitted: Opsgenie alerts do not expose a query/threshold or
observed value.

## 9. Fields excluded for privacy or security

Excluded at source: `description` (up to 15,000 free-form characters), `details` (arbitrary key/value map), `responders`,
`owner`, `report.acknowledgedBy`, `report.closedBy`, unallowlisted `tags`, `visibleTo`, request headers, cookies, raw
response bodies and any note/attachment/activity-log content. `message` is included because it is the alert's primary
text, but it is bounded to 300 characters and sanitized; it may contain personal or infrastructure data, so pattern
redaction is a safety net, not a guarantee of anonymity. Responder identities are deliberately absent.

## 10. Pagination and rate-limit handling

Get Alert has no pagination. Opsgenie rate-limits per domain using minute and second buckets; a throttled request returns
`429` with `X-RateLimit-State`, `X-RateLimit-Reason` and `X-RateLimit-Period-In-Sec`. The adapter classifies `429` and
`5xx` as retryable, `408` as retryable, and `401`/`403`/`404`/`410` as decisions. It performs no internal retry loop and
does not sleep; the evidence manager retries the whole collection once. A `429` body is not parsed into evidence.

## 11. Request and evidence budgets

| Budget | Value | Behaviour at the limit |
| --- | --- | --- |
| Requests / pages | 1 / 1 | No list or activity-log request. |
| Response bytes | `maxResponseBytes` (2 MiB) | `response_too_large`; `unavailable`. |
| Items | `maxItems` (40) | `items_truncated`; `partial`. |
| Message / activity chars | 300 / 1500 | `content_truncated`; truncation metadata. |
| Item / evidence chars | `maxItemChars` 4000 / `maxEvidenceChars` 20000 | Core truncation; `evidence_truncated`. |
| Timeouts / retries / concurrency | 15 s / 30 s / 1 / 1 | Abort or one manager retry; sequential. |

No source-specific byte or time constant is added; the message and activity caps are source-specific item caps.

## 12. Partial and unavailable evidence behavior

- `unavailable`: 401/403/404/410, malformed body, non-UUID `id`, `id` mismatch, missing `status`, or an unrecognized
  status such as unverified `acked` (`status_unverified`).
- `partial`: message/activity is truncated or redacted, `priority`/`source`/`entity` is missing, or `report` timings are
  absent.
- `complete`: the request succeeded, identity matched, status is recognized and nothing was truncated or redacted.
- Reused codes: `auth_failed`, `forbidden`, `not_found`, `rate_limited`, `invalid_response`, `response_too_large`,
  `request_failed`, `content_truncated`, `evidence_truncated`, `items_truncated`, `content_redacted`. New codes:
  `alert_not_found`, `alert_identity_mismatch`, `status_unverified`, `product_unavailable`, `activity_unavailable`.
- `activity_unavailable` is used only when the documented activity fields are absent; the adapter does not call an
  undocumented endpoint to fill the gap.

## 13. Recovery and repeated-failure semantics

`closed` produces `SUCCESS`; the manager clears evidence. `open` produces `FAILURE` and refreshes the evidence under the
same alert ID. `NA` (unknown status, including `acked`, or request failure) retains the last evidence; no failure or
success is invented. A deduplicated
alert updates `count`/`lastOccurredAt` under the same ID; a new alert after closure, including one reusing the alias, has
a new ID and invalidates old evidence. Notifications deduplicate on the ID; inference deduplicates on the fingerprint.
The adapter never notifies. Refresh is bounded by `DiagnosticLimits.evolvingRefreshMs` (two minutes) while the ID is
stable; a failed refresh backs off and keeps the last evidence. There is no incident history and no retention beyond the
shared 25-entry, 30-minute cache. After the product shutdown, requests fail and evidence is unavailable; the integration
should be removed from the UI in the release plan, not silently left broken.

## 14. Deterministic test fixtures

| Fixture | Contents | Expected result |
| --- | --- | --- |
| `alert-open.json` | Open P2 alert with message, entity, integration | `og.alert`, `og.resource`, `og.activity` |
| `alert-acknowledged.json` | `status=acked`, `acknowledged=true` | Observer `NA`; provider `unavailable` + `status_unverified`; no claimed status |
| `alert-closed.json` | `status=closed` | `SUCCESS`/`alert_not_open`; no failure |
| `alert-dedup.json` | Same ID, `count=5`, newer `lastOccurredAt` | Same failure id; updated activity |
| `alert-after-close.json` | Same alias, new ID | New failure id; old id invalid |
| `alert-identity-mismatch.json` | Configured ID differs from `data.id` | `unavailable`, `alert_identity_mismatch` |
| `alert-unknown-status.json` | Unrecognized status | Observer `NA`; provider `unavailable`, `status_unverified` |
| `alert-redacted.json` | Description/details/responders/owner present | Forbidden fields absent; message bounded |
| `alert-product-unavailable.json` | 410 or shutdown response | `unavailable`, `product_unavailable` |

All fixtures are synthetic and contain no real alert, user, team, email, host or API key.

## 15. Regression tests

- Unit: status mapping (`open`, `acked`, `closed`, unknown), `alert.id` identity, alias/dedup vs new alert,
  timestamp/duration parsing, host allowlist, message/activity caps, exclusion of description/details/responders/owner,
  partial/unavailable classification, retryable statuses and scope.
- Provider fixture tests: every fixture in section 14; exact ids, categories, metadata, timestamps and limitation codes;
  assert `description`, `details`, `responders`, `owner`, `acknowledgedBy` and `closedBy` never appear. Contract tests
  cover schema 2, metadata validation, `refreshPolicy: 'evolving'`, the evidence key and no `State` mutation.
- Evaluation fixture: a deterministic `test:evals:mock` case in the Opsgenie group using `alert-open.json`; it must pass
  `normalizeEvidence`, metadata validation and `assessEvidence` without a model. The alert-only case is `limited`, not
  `rich`, because no structured condition/metric is invented.
- Mock scenario and browser journey: `diagnostics-opsgenie-alert` in `mock.ts`, added to the required-scenario list;
  Playwright expands the observer and asserts alert/message/activity/integration items and the alert link.

## 16. Real API validation prerequisites

Use an Opsgenie trial/sandbox with a global read-only API key (Read only, Configuration Access off). Create a test alert
with a known alias, entity, source and priority; verify the open evidence, then acknowledge it and verify it remains
`FAILURE`, then close it and verify `SUCCESS` and evidence clearing. Create a second alert with the same alias after
closure and verify the new ID. Repeat on the EU host if the account is EU. Cleanup: delete the test alerts, revoke the key
and remove the temporary config. This must be completed before 2027-04-05; after the shutdown the product cannot be
validated. Live API validation cannot confirm undocumented status values or the absent activity-log endpoint. Live API
validation: not performed.

## 17. Known limitations

- Opsgenie end of support is 2027-04-05; the adapter is maintenance-only and should be removed or replaced before then.
  The Alert API documents `open` and `closed` examples only. `acked` is not assumed to be a status enum and is treated as
  unverified (`NA` in monitoring, `status_unverified` in the provider) until live validation confirms it. No status
  migration is performed from an assumed `acked` mapping.
- No alert activity-log endpoint is documented; the adapter uses only the alert object's activity fields. A full
  timeline/notes view is unavailable, and `GET /v2/alerts/{identifier}/logs` must not be used until documented.
- `description`, `details`, `tags`, responders and owner are excluded, so customer context, runbook content and
  responder/team identity are absent.
- Team integration keys only see that team's alerts; a global read key may be broader than a team-scoped deployment.
- Reopening a closed alert is documentation unverified; identity follows the returned `id`.
- A per-alert deep link beyond `app.{host}/alert/detail/{id}/details` is not documented; that pattern is used.
- Opsgenie rate limits are account-wide per domain; `429` is expected under load.
- The product is being migrated to Jira Service Management; this adapter does not follow that migration.

## 18. Definition of done

- Evidence is bounded, sanitized, memory-only and separate from `State`; no description, details, responders, owner,
  tags, report identities or raw response is serialized.
- Failure identity is `alert.id` and never an alias, tiny ID, `updatedAt` or poll timestamp.
- The observer maps `open` to `FAILURE`, `closed` to `SUCCESS`, and every other status, including unverified `acked`, to
  `NA`; it exposes `getDiagnosticProvider()` and a stable `getDiagnosticScope()` of
  `opsgenie:<host>:<identifier>`.
- The provider declares `refreshPolicy: 'evolving'`, uses `collection.ts`, and never schedules, retries internally or
  writes notifications, webhook data, clipboard or files.
- The provider makes one read-only request; no create, acknowledge, close, note, tag or delete call exists.
- The release notes record the 2027-04-05 shutdown and removal plan; the capability marker is enabled only after live
  validation. Unit, fixture, evaluation, mock and Playwright tests pass; limitation labels, translations and the
  scenario list are updated. `bun run check`, `bun run test:e2e`, `bun run test:evals:mock` and `bun run audit` pass.
