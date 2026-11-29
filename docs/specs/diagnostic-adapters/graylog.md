# Graylog diagnostic adapter

Status: legacy 4.x alert adapter implemented on `main` for Phase 4.1.2, corrected for literal Lucene values, 24-character
stream IDs and HTTPS/loopback transport. Event mode is deferred because the observer cannot supply a compatible event
identity without changing monitoring semantics. Live API validation: not performed.

## 1. Current observer behavior

`src/extensions/graylog/observer/index.ts` calls the verified Graylog 4.3 global route
`GET {url}/api/streams/alerts/paginated?skip=0&limit=5&state=unresolved` when no stream ID is configured, and
`GET {url}/api/streams/{streamId}/alerts/paginated?skip=0&limit=5&state=unresolved` for a valid 24-character stream ID.
A malformed nonempty stream ID fails closed and never falls back to global monitoring. It treats `total > 0` as `FAILURE`
and uses the first unresolved alert: failure id `alerts[0].id` (legacy alert id, not an event id), description
`alerts[0].description`, link `{url}/alerts[/{streamId}]`, and `NA` on transport or HTTP failure. Basic monitoring does
not require a stream ID. Detailed diagnostics require a valid stream ID and otherwise return `stream_required` before any
log retrieval. The observer exposes a diagnostic provider and scope `graylog:<url>[/{streamId}]`; event search and event
definitions remain deferred.

## 2. Supported API versions

**4.1.2 implementation:** only the legacy 4.x alert path is wired. Event mode remains a documented target but is deferred:
the observer cannot supply a compatible event id without changing monitoring semantics. No version probe or mode migration
is performed.

Two modes were researched: legacy 4.x (`GET /api/streams/{streamId}/alerts/paginated`) and events 5.x+
(`POST /api/events/search`, `GET /api/events/definitions/{id}`). The legacy path is absent from 5.0+ source trees
(source-tree observation, not a rendered deprecation notice; `documentation unverified`). Graylog 4.3 monitoring supports
the verified global and stream-scoped legacy routes; detailed diagnostics remain stream-scoped. Graylog 5.x+ events are
individual occurrences; OSS `EventDto` has no unresolved/resolved field, so event mode is evidence-only and 4.1.2 does not
change status semantics.

Version detection uses `GET /api/cluster` (documented example returns `version`), then capability probes for
`/api/events/definitions/paginated` and `/api/streams/{streamId}/alerts/paginated`. If the version probe is forbidden
or absent, the probes decide; a mode whose probe fails is rejected, never guessed.

## 3. Official documentation references and verification date

- Graylog 7.2 docs: [home](https://go2docs.graylog.org/current/home.htm), [tokens](https://go2docs.graylog.org/current/setting_up_graylog/rest_api_access_tokens.htm),
  [API browser](https://go2docs.graylog.org/current/setting_up_graylog/api_browser.html), [REST use cases](https://go2docs.graylog.org/current/setting_up_graylog/rest_api_use_cases.htm),
  [alerts](https://go2docs.graylog.org/current/interacting_with_your_log_data/alerts.html), [event definitions](https://go2docs.graylog.org/current/interacting_with_your_log_data/event_definitions.html),
  [permissions](https://go2docs.graylog.org/current/setting_up_graylog/permission_management.html) — verified 2026-11-29.
- Source: [StreamAlertResource 4.3](https://github.com/Graylog2/graylog2-server/blob/4.3/graylog2-server/src/main/java/org/graylog2/rest/resources/streams/alerts/StreamAlertResource.java),
  [EventsResource](https://github.com/Graylog2/graylog2-server/blob/master/graylog2-server/src/main/java/org/graylog/events/rest/EventsResource.java),
  [EventDefinitionsResource](https://github.com/Graylog2/graylog2-server/blob/master/graylog2-server/src/main/java/org/graylog/events/rest/EventDefinitionsResource.java),
  [AbsoluteSearchResource](https://github.com/Graylog2/graylog2-server/blob/master/graylog2-server/src/main/java/org/graylog2/rest/resources/search/AbsoluteSearchResource.java)
  — verified 2026-11-29.
- Live API validation: not performed.

## 4. Authentication requirements

HTTP Basic auth over HTTPS. An API token is the username and the literal `token` is the password
(`Authorization: Basic base64("<token>:token")`). The existing username/password fields can hold `token`/`token`; this
package adds no credential field. Username/password is accepted for legacy deployments but not recommended. Remote
endpoints must use HTTPS; plain HTTP is accepted only for explicit loopback deployments (`localhost`, `127.0.0.1`, `::1`).
URLs with embedded credentials, query strings or fragments are rejected. Redirects are not followed and credentials are
never forwarded. Legitimate base paths are preserved. Credentials never appear in a URL, query, fixture, log or item.
Non-GET requests send `X-Requested-By: barklarm`, required by Graylog for CSRF protection.

## 5. Minimum required permissions

| Operation | Minimum permission |
| --- | --- |
| Read a stream and its legacy alerts | `streams:read` on the configured stream. The stream ID is required for the legacy diagnostic path and must be a 24-character hexadecimal Graylog stream identifier. |
| Read event definitions | `eventdefinitions:read` on the definition |
| Search events | `streams:read` on the event's source streams; the service filters unauthorized events |
| Search messages | `searches:absolute` and `streams:read` on the searched streams |

A `Reader` role plus entity sharing is normally sufficient. Permissions are inferred from resource annotations and
permission checks in the official server source, not a rendered permission table (`documentation unverified`). `403` is
reported as `forbidden`; the adapter never retries with broader access.

## 6. Exact failure identity strategy

| Mode | `State.error.id` / `FailureReference.failureId` | Occurrence boundary | Repeats and resolution |
| --- | --- | --- | --- |
| Legacy | `alert.id` | One alert from `triggered_at` to `resolved_at` | Re-evaluation while unresolved keeps the id; a new trigger after resolution gets a new id |
| Events | `event.id` | One stored event occurrence | Each trigger creates a new id; no documented resolved state |

The provider is constructed with the mode and `streamId` selected by the observer; it never infers the mode from the id.
Legacy mode re-reads the unresolved page, requires the same `alert.id` and a null `resolved_at`; event mode searches by
`filter.id`, requires one match and `event.id === failureId`. Retries, polls and notifications do not change either id;
poll timestamps are never identity and ids are opaque strings. A resolution between poll and collection yields
`alert_not_unresolved`; the next poll returns `SUCCESS` and clears evidence.

## 7. Diagnostic endpoints and retrieval sequence

Legacy mode, stream required:
1. `GET {url}/api/streams/{streamId}/alerts/paginated?skip=0&limit=5&state=unresolved` — find the alert whose `id`
   equals the failure id; require `triggered_at`, reject a non-null `resolved_at`.
2. Build the condition query as `<validated-field>:"<literal value>"`; the value is a quoted literal, so Boolean operators,
   brackets, wildcards, quotes and backslashes cannot broaden the search. Only a bounded
   `[A-Za-z0-9_.@][A-Za-z0-9_.@-]*` field name and a nonempty string value are accepted; leading `-` and reserved boolean
   fields (`AND`, `OR`, `NOT`, `TO`) are rejected. Missing fields/values, invalid types, unsupported condition types and queries over
   500 characters produce `query_invalid` and no search; values are never silently truncated. Wildcard `*` is allowed only
   for explicit `message_count` conditions. Then `GET {url}/api/search/universal/absolute` with `query`, `from`, `to`,
   `limit=10`, `offset=0`,
   `fields=timestamp,source,message,streams`, `filter=streams:{validated stream id}`, `sort=timestamp:asc`, `decorate=false`.
   `from = triggered_at - min(condition.time ?? 5m, 10m)`, `to = min(now, triggered_at + 10m)`; add `log_window_clamped`.

Event mode, event id required:
1. `POST {url}/api/events/search` with
   `{"query":"","timerange":{"type":"relative","range":2592000},"filter":{"alerts":"only","id":["<event_id>"]},"page":1,"per_page":1,"sort_by":"timestamp","sort_direction":"desc"}`;
   require exactly one `events[0].event.id` equal to the failure id.
2. `GET {url}/api/events/definitions/{event_definition_id}` for `title`, `description`, `priority`, `config.query`,
   `config.streams`, `config.search_within_ms`; failure is auxiliary. Then run the absolute search using
   `timerange_start`/`timerange_end` or `timestamp ±5m`, clamped to 10 minutes; first 5 streams; add
   `streams_truncated` if more were configured.

Both modes validate the returned id before use and never substitute "the latest alert" for a missing occurrence.

## 8. Relevant fields and evidence mappings

| Source field | Category | Stable id | Title/content | Metadata | Timestamp | Source URL |
| --- | --- | --- | --- | --- | --- | --- |
| `alert.id`, `description`, `stream_id`, `condition_id`, `triggered_at`, `resolved_at`, `is_interval` | `alert` | `alert:<alert_id>` | `Graylog alert`; description, stream, condition, trigger/resolve, interval | `alertId`, `streamId`, `conditionId`, `isInterval`, `provider` | `triggered_at` | `{url}/alerts/{streamId}` |
| `condition_parameters` allowlist: `type`, `field`, `value`, `threshold`, `threshold_type`, `time`, `backlog` | `condition` | `condition:<alert_id>` | Condition type, field, value, threshold/comparison, window; safe query excerpt | `conditionType`, `thresholdType`, `thresholdValue`, `windowSeconds`, `provider` | `triggered_at` | `{url}/alerts/{streamId}` |
| `search.messages[].message._id`, `timestamp`, `source`, `message`, `streams` | `log` | `log:<message_id>` | `timestamp source: <bounded message>` | `messageId`, `index`, `streamId`, `provider` | message `timestamp` | `{url}/alerts/{streamId}` |
| `event.id`, `message`, `priority`, `alert`, `key`, `timestamp`, `streams` | `alert` or `event` | `event:<event_id>` | Event definition title, message, priority, key, source streams | `eventId`, `eventDefinitionId`, `priority`, `alert`, `key`, `provider` | `timestamp` | `{url}/alerts` |
| `event.aggregation_conditions.<key>` numeric values | `metric` | `metric:<event_id>:<key>` | `<key>: <value>`; window as `<seconds>s` | `metric`, `value`, `window`, `observed`, `provider` | `timestamp` | `{url}/alerts` |
| `event_definition.title`, `description`, `priority`, `config.query`, `config.search_within_ms` | `condition` | `condition:<event_id>` | Definition title/description, query excerpt, search window | `eventDefinitionId`, `priority`, `searchWithinMs`, `provider` | `timestamp` | `{url}/alerts` |

`alert` items include the reported description; a `{{...}}` template without `triggered_at` is not an observed signal.
`log` content is one bounded excerpt per message, never a concatenated raw response. `metric` metadata is emitted only
for finite JSON numbers; numeric strings are not promoted. Metric ids sanitize `<key>` to `[A-Za-z0-9_.:-]`, truncate it
to 60 characters, and add an index on collision. Unknown condition keys are not serialized.

## 9. Fields excluded for privacy or security

Excluded at source: full messages beyond the bounded excerpt, `full_message`, request bodies, HTTP headers, cookies,
authorization values, `remote_address`, `source` when it is an IP, user names, email addresses, session ids, arbitrary
custom message fields, event `extra_filters`, notification payloads, backlog messages, event procedures and attachments.
`message` excerpts can still contain personal data, stack traces or secrets; they are bounded, sanitized and untrusted.
Condition queries are configuration text and may contain identifiers; they are capped at 500 characters and sanitized.
Exclusion at source is primary; the core sanitizer is a safety net, not a guarantee.

## 10. Pagination and rate-limit handling

Legacy alerts use `skip`/`limit` with `total`; the adapter reads one page and follows no cursor. Event search uses
`page`/`per_page`; one page of one item. Message search uses `limit`/`offset`; one page of at most 10 messages. The
observer keeps `limit=5`. Graylog does not document rate-limit headers for these endpoints (`documentation unverified`);
`429` and `5xx` are retryable, `401`/`403` are decisions and `404` is a missing record. The manager owns the single retry;
the adapter never sleeps, loops or retries internally. `decorate=false` avoids decorator-added fields.

## 11. Request and evidence budgets

| Budget | Value |
| --- | --- |
| Requests / pages | 2 legacy, 3 event; one page per endpoint |
| Response bytes | `DiagnosticLimits.maxResponseBytes` (2 MiB) per response |
| Evidence items | 18: record 1, condition 1, metrics 5, logs 10 (`maxItems` 40) |
| Logs / window / query / streams | 10 / 10 minutes / 500 chars / 5 |
| Characters | `maxItemChars` 4000; `maxEvidenceChars` 20000 |
| Timeouts / retry | 15 s / 30 s / `retryCount` 1; `evolvingRefreshMs` 2 min |

The window, query and item caps are provider-specific; no shared limit is raised.

## 12. Partial and unavailable evidence behavior

`unavailable`: legacy endpoint missing (`legacy_alerts_removed`), no `streamId` (`stream_required`), invalid stream ID
(`invalid_stream_id`), malformed/credential-bearing URL (`invalid_url`), remote HTTP (`insecure_transport`), alert not found
(`alert_not_found`), alert resolved (`alert_not_unresolved`), event not found (`event_not_found`), event id mismatch
(`event_identity_mismatch`), auth failure (`auth_failed`, `forbidden`), oversized/invalid primary response
(`response_too_large`, `invalid_response`), or no usable item. `partial`: primary record is usable but the definition
(`event_definition_unavailable`), logs (`logs_unavailable`, `search_forbidden`) or a metric is unavailable; a condition
cannot be converted to a safe query (`query_invalid`); or truncation/redaction/window clamping occurred
(`content_truncated`, `items_truncated`, `log_window_clamped`, `streams_truncated`, `query_truncated`). A failed log search
never discards the alert/event; a failed primary endpoint is unavailable.

## 13. Recovery and repeated-failure semantics

`refreshPolicy` is `evolving`. A legacy alert's `resolved_at` can change and its bounded window can receive late-indexed
messages while active; an event's fixed window can also receive late-indexed messages. The manager refreshes at most every
`DiagnosticLimits.evolvingRefreshMs` while the failure id is stable. `SUCCESS` clears evidence and cancels pending
collection; `NA`/`CHECKING` retain the last failure evidence. Legacy resolution then a new trigger creates a new alert
id; event re-triggering creates a new event id, so notifications see a genuinely new occurrence. Inference deduplication
uses the evidence fingerprint; a refreshed envelope replaces the prior analysis rather than appending to it.

## 14. Deterministic test fixtures

Synthetic fixtures live under `fixtures/ai-eval/graylog/`; each case has `input.json` and `expected.json`, hosts are `*.example.test`, tokens are synthetic, and no customer data is used.

| Case | Expected |
| --- | --- |
| `legacy-message-count-alert` | `complete`; `alert:...`, `condition:...`, 3 `log:...`; threshold in content |
| `legacy-field-value-alert` | `complete`; safe `field:value` query; condition item |
| `legacy-alert-resolved` | `unavailable` with `alert_not_unresolved` |
| `legacy-logs-forbidden` | `partial` with `search_forbidden`; alert and condition retained |
| `event-aggregation-alert` | `complete`; `event:...`, `condition:...`, numeric `metric:...`, logs |
| `event-definition-forbidden` | `partial` with `event_definition_unavailable`; event retained |
| `event-identity-mismatch` | `unavailable` with `event_identity_mismatch`; no event item |
| `log-window-clamped` | `partial` with `log_window_clamped`; bounded logs |
| `legacy-alerts-removed` | `unavailable` with `legacy_alerts_removed`; no fallback |
| `privacy-fields` | token/email/IP/authorization strings absent; bounded excerpts only |

Every fixture includes an identity-mismatch or missing-primary case and a partial-response case; fetch functions throw on an unexpected URL.

## 15. Regression tests

- Unit and fixtures: global and stream-scoped legacy monitoring, malformed stream IDs, literal query quoting, reserved
  fields, malformed/unsupported/oversized conditions, message-count wildcard search, window clamping, budgets, retries and
  partial/unavailable codes; normalize with a fixed `now`.
- Observer, mock and Playwright: global monitoring without `streamId`, detailed diagnostics returning `stream_required`,
  valid stream URL, failure id equality, `getDiagnosticProvider().sourceType === 'graylog'`, HTTPS/loopback guidance and
  `NA` on transport failure; add `diagnostics-graylog-alert` to `src/mainview/runtime/mock.ts`/`mock.test.ts` and assert
  `Alert`, `Condition`, bounded `Log excerpt`, safe source action and no token/email/IP strings in `e2e/diagnostics.spec.ts`.
- Evaluation: add the `graylog` group to `scripts/evals/run.ts`; deterministic mock evaluations only.

## 16. Real API validation prerequisites

Graylog 4.3 with a stream, a message-count or field-value alert condition, an unresolved alert and retained messages;
token with `streams:read` and `searches:absolute`. Graylog 7.2 with an event definition that has a notification, at
least one stored event and retained messages; token with `eventdefinitions:read`, `streams:read` and `searches:absolute`.
Verify the version probe, the legacy 404 on 7.2, the event search body, the definition fetch, the absolute log search,
the selected ids and the normalized evidence. Delete the test stream, event definition, events and token afterward; no
automated live-validation command exists. Cannot be validated locally: every distribution/plugin combination, LDAP/SSO
role mappings, read-only token behavior, rate limits, retention deletion and large message volumes.

## 17. Known limitations

- Legacy alerts were removed in 5.0 (source-tree observation, no rendered deprecation notice); the observer supports 4.x.
  Monitoring works globally without a stream ID through the verified `/api/streams/alerts/paginated` route. Detailed
  diagnostics require a valid 24-character stream ID and otherwise return `stream_required`; malformed nonempty IDs fail
  with `invalid_stream_id` and never fall back to global monitoring.
- Remote Graylog over plain HTTP is rejected with `insecure_transport`; loopback HTTP remains available for local
  deployments. A base path is preserved, but URL credentials, query strings and fragments are rejected.
- Graylog 5.x+ `EventDto` has no unresolved/resolved field; event mode is evidence-only and needs a future observer and
  product decision.
- The `/api/cluster` version example is documented but not live-validated; capability probes are authoritative.
- Permissions and event/legacy request/response fields are source-verified, not rendered-API-verified.
- Message fields and query syntax vary; stream permissions, retention and query mismatch can hide logs.
- Raw messages can contain personal data, stack traces and secrets; bounded excerpts are not anonymity. Backlog,
  attachments, notification payloads and event procedures are excluded.
- No documented rate-limit headers and no webhook ingestion.

## 18. Definition of done

- Evidence is bounded, sanitized, memory-only, separate from `State`; both modes validate ids and never reuse a record.
- Intelligence eligibility and handoff work with the shared contracts; unit, fixture, evaluation and browser tests pass.
- Documentation, capability marker and limitation codes are accurate, including the 4.x limit and 5.x status gap; live
  API validation is recorded as not performed or as a dated manual result.
- `bun run check`, `bun run test:e2e`, `bun run test:evals:mock` and `bun run audit` pass.
