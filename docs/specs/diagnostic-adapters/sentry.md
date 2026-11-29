# Sentry diagnostic adapter

Status: implementation-ready specification for work package 4.1.2. The adapter is not implemented by this document.
Live API validation: not performed. Documentation research is not live validation.

## 1. Current observer behavior

`src/extensions/sentry/observer/index.ts` calls
`GET https://sentry.io/api/0/projects/{organization}/{project}/issues/` with `Authorization: Bearer <token>`. It treats an
empty array as `SUCCESS` and a non-empty array as `FAILURE`, using the first issue only:

- failure id: `body[0].id` (the issue id, not an event id);
- description: `body[0].title`;
- link: `https://sentry.io/organizations/{organization}/projects/{project}`;
- transport or HTTP failure: `NA`, with no error id.

The request does not set `limit`, so the response can contain up to the documented maximum. The observer does not call
the issue detail or event endpoints and does not expose a diagnostic provider today.

## 2. Supported API versions

Sentry web API v0 under `https://sentry.io/api/0/`. The documented API is generally stable, with beta endpoints subject
to change. This package targets the SaaS issue, event and exception interfaces; it does not add a base URL for
self-hosted Sentry or region domains (`us.sentry.io`, `de.sentry.io`). Missing identity fields are rejected, not guessed.

## 3. Official documentation references and verification date

- [API reference](https://docs.sentry.io/api/), [authentication](https://docs.sentry.io/api/auth/),
  [permissions](https://docs.sentry.io/api/permissions/) — verified 2026-11-29.
- [Pagination](https://docs.sentry.io/api/pagination/), [rate limits](https://docs.sentry.io/api/ratelimits/) —
  verified 2026-11-29.
- [List a project's issues](https://docs.sentry.io/api/events/list-a-projects-issues/) (deprecated),
  [list an organization's issues](https://docs.sentry.io/api/events/list-an-organizations-issues/),
  [retrieve an issue](https://docs.sentry.io/api/events/retrieve-an-issue/) — verified 2026-11-29.
- [List an issue's events](https://docs.sentry.io/api/events/list-an-issues-events/),
  [retrieve an issue event](https://docs.sentry.io/api/events/retrieve-an-issue-event/) — verified 2026-11-29.
- [Exception interface](https://develop.sentry.dev/sdk/telemetry/errors/),
  [stack trace](https://develop.sentry.dev/sdk/foundations/envelopes/event-payloads/stacktrace/),
  [event payload](https://develop.sentry.dev/sdk/foundations/envelopes/event-payloads/) — verified 2026-11-29.
- Live API validation: not performed.

## 4. Authentication requirements

An internal integration or personal token sent as `Authorization: Bearer <token>`. Never put a token in a URL, query,
log, fixture or diagnostic item; the provider receives it only through the observer's configuration. Requests use
`Accept: application/json`, `redirect: 'manual'` and no cookies.

## 5. Minimum required permissions

The documented scopes for all three retrieval endpoints are `event:read` (or `event:write`/`event:admin`).
`project:read` is not required by the issue, issue-event or event-detail endpoints. A read-only token with `event:read`
is sufficient; `403` is reported as `forbidden`, never retried with broader credentials.

## 6. Exact failure identity strategy

| Identity | Value | Use | Changes when |
| --- | --- | --- | --- |
| Issue | `issue.id` | `State.error.id`, `FailureReference.failureId` | A different issue is returned |
| Issue episode | `issue.id` while unresolved | Operational failure and notification dedupe | Resolution returns `SUCCESS`; reopening returns `FAILURE` |
| Event occurrence | `event.eventID` | `metadata.eventId` on every item; item id namespace | Selection changes when a newer event exists; the event itself is immutable |
| Collection time | `DiagnosticEvidence.collectedAt` | Audit only | Never used as identity |

The failure id remains the issue id because `DiagnosticEvidence.failureId`, `FailureReference.failureId` and
`State.error.id` must match in the frozen handoff and manager contracts, and because notification deduplication must not
churn on every event. The issue is an evolving incident: each collection selects the **latest event**
(`events/latest/`). A new event under the same unresolved issue keeps the failure id but changes the event id and the
evidence fingerprint; the bounded refresh replaces the envelope and stale analysis is invalidated.

Repeated events do not change the failure id; they change the evidence revision. A resolution clears evidence; a reopen
collects the latest event under the same issue id after the clear. Retries reuse the issue id and fetch the latest event
again. If latest is unavailable, `events/oldest/` is used once and `latest_event_unavailable` is recorded. No poll
timestamp is used as identity.

## 7. Diagnostic endpoints and retrieval sequence

1. `GET /api/0/organizations/{organization}/issues/{issue_id}/` — issue detail. Use `id`, `status`, `substatus`,
   `title`, `shortId`, `level`, `count`, `firstSeen`, `lastSeen`, `priority`, `permalink`, `project.slug`.
   Stop with `unavailable` if `id` differs from the failure id or `status` is not `unresolved`.
2. `GET /api/0/organizations/{organization}/issues/{issue_id}/events/latest/` — full event body. Require `eventID`
   and `groupID`; require `groupID === issue_id`. Stop with `partial` if the issue item is usable but this request fails.
3. On 404 for step 2, `GET /api/0/organizations/{organization}/issues/{issue_id}/events/oldest/` once. Apply the same
   identity check and add `latest_event_unavailable`.
4. If the event has no exception interface, use `event.message` or `event.title` as an `error` item. If the event has
   no usable title, message or exception, return `partial` with the issue item and `no_error_signal`.

Identity checks are exact string comparisons; a numeric-looking issue id is compared as a string. The adapter never lists
events to "find" an occurrence and never collects an event whose `groupID` differs.

## 8. Relevant fields and evidence mappings

| Source field | Category | Stable id | Title/content | Metadata | Timestamp | Source URL |
| --- | --- | --- | --- | --- | --- | --- |
| `issue.id`, `title`, `status`, `count`, `firstSeen`, `lastSeen`, `priority` | `alert` | `issue:<issue_id>` | `Sentry issue: <title>`; status, count, first/last seen, priority | `issueId`, `status`, `level`, `count`, `priority`, `provider` | `lastSeen` | `issue.permalink` |
| `event.eventID`, `dateCreated`, `platform`, `type`, `title` | `event` | `event:<event_id>` | `Sentry event: <title>`; id, timestamp, platform, type | `eventId`, `issueId`, `platform`, `eventType`, `provider` | `dateCreated` | `issue.permalink` |
| `entries[].data.values[]` (`type`, `value`, `module`, `mechanism`) | `exception` | `exception:<event_id>:<index>` | `<Type>: <value>`; module, mechanism, handled | `eventId`, `exceptionType`, `handled`, `mechanism`, `provider` | `dateCreated` | `issue.permalink` |
| `values[last].stacktrace.frames[]` where `in_app === true` | `stack` | `stack:<event_id>` | `Stack trace (in-app frames)`; `function (filename:line:col)` | `eventId`, `frameCount`, `inAppFrames`, `exceptionIndex`, `provider` | `dateCreated` | `issue.permalink` |
| `release.version`, `tags.environment`, `transaction`, `logger`, `platform`, `culprit` | `resource` | `resource:<event_id>` | Release, environment, transaction, logger, platform, culprit | `release`, `environment`, `component`, `provider` | `dateCreated` | `issue.permalink` |
| `event.message` when no exception exists | `error` | `error:<event_id>` | `Event message`; bounded message or title | `eventId`, `provider` | `dateCreated` | `issue.permalink` |

Every item carries `metadata.provider = "sentry"`; issue/event items also carry `issueId`/`eventId`. Item ids use only
`[A-Za-z0-9_.:-]`, stay within 120 characters, and are never emitted for empty content.

## 9. Fields excluded for privacy or security

Excluded at source, before normalization: `user` (id, email, username, IP, data), `request` headers/body/cookies/query,
`breadcrumbs`, `contexts` other than explicitly mapped tags, `extra`, `packages`, `modules`, `debug_meta`, `sdk`
internals (name/version may be summarized as text only), `server_name`, `frame.vars`, `frame.context_line`,
`frame.pre_context`, `frame.post_context`, `frame.abs_path`, `rawStacktrace`, `userReport`, attachments and replay data.
Tags are allowlisted to `environment`, `release`, `level`, `handled`, `mechanism`, `service`, `transaction` and
`runtime`; `user.*`, `ip`, `email`, `session`, `device`, `os`, `browser` and arbitrary tags are dropped. File paths use
`filename` only. Exception values and messages are untrusted text; exclusion at source is primary, the core sanitizer is a safety net, not a guarantee.

## 10. Pagination and rate-limit handling

The adapter performs no list pagination: one issue detail and one event detail, with at most one oldest-event fallback.
The observer should add `limit=1` and follow at most one `Link rel="next"` page only if the first page is empty and
`results="true"`; it must not loop. Sentry pagination uses `rel`, `results` and opaque `cursor` values. Rate-limit
headers are `X-Sentry-Rate-Limit-Limit/Remaining/Reset/ConcurrentLimit/ConcurrentRemaining`. A `429` or `5xx` on the
issue detail is retryable: throw so the manager's bounded retry applies. A `429` on the event detail returns `partial`
with `rate_limited`, preserving the issue item. The adapter never sleeps or loops internally; webhooks are out of scope.

## 11. Request and evidence budgets

| Budget | Value | Source |
| --- | --- | --- |
| Requests / pages | 2; 3 with oldest-event fallback; no list pagination | fixed sequence |
| Response bytes | `DiagnosticLimits.maxResponseBytes` (2 MiB) per response | `src/core/diagnostics/limits.ts` |
| Evidence items | 10 maximum: issue 1, event 1, exceptions 5, stack 1, resource 1, error 1 | `DiagnosticLimits.maxItems` is 40 |
| Exceptions / stack | 5 exception values; 12 in-app frames | source-specific constants |
| Characters | `maxItemChars` 4000; `maxEvidenceChars` 20000 | `src/core/diagnostics/limits.ts` |
| Request timeout | `DiagnosticLimits.requestTimeoutMs` (15 s) | `src/core/diagnostics/limits.ts` |
| Collection timeout | `DiagnosticLimits.collectionTimeoutMs` (30 s) | `src/core/diagnostics/limits.ts` |
| Retries | `DiagnosticLimits.retryCount` (1), manager-owned | `src/core/diagnostics/limits.ts` |

No new evidence-shape constant is needed; the exception and frame caps are provider-specific and enforced pre-normalization.

## 12. Partial and unavailable evidence behavior

`unavailable`: issue request fails with `auth_failed`, `forbidden`, `issue_not_found`, `issue_not_unresolved`,
`response_too_large` or `invalid_response`, or no item can be produced. `partial`: issue is usable but the event is
missing (`event_not_found`), forbidden (`event_forbidden`), rate-limited (`rate_limited`), mismatched
(`event_identity_mismatch`), oversized (`response_too_large`), has no exception (`no_exception_interface`) or no message
(`no_error_signal`), or truncation/redaction occurred. `latest_event_unavailable` marks the oldest-event fallback;
`no_inapp_frames` means frames existed but none were in-app; `no_stacktrace` means no frames were reported. A failed
event endpoint never discards the issue item; a failed issue endpoint is unavailable rather than partial.

## 13. Recovery and repeated-failure semantics

`refreshPolicy` is `evolving`. The failure id is stable while the issue is unresolved, but each collection selects the
latest event; a new event changes `eventId`, the fingerprint and the evidence. The manager refreshes at most every
`DiagnosticLimits.evolvingRefreshMs`, keeps the last evidence visible, replaces it on success and invalidates stale
analysis. `SUCCESS` clears evidence and cancels pending collection; `NA`/`CHECKING` retain the last failure evidence.
Resolution then reopening clears and re-collects the latest event under the same issue id, so notifications see
`SUCCESS` then `FAILURE` while inference deduplicates on the fingerprint. Retries reuse the issue id and refetch latest;
no poll timestamp is identity.

## 14. Deterministic test fixtures

Synthetic fixtures live under `fixtures/ai-eval/sentry/`. Each case has `input.json` (observer, failure, synthetic API
responses) and `expected.json` (completeness, required evidence ids, required categories, limitations, forbidden strings,
required strings). No real customer data.

| Case | Expected |
| --- | --- |
| `unhandled-typeerror` | `complete`; `issue:123`, `event:abc`, `exception:abc:0`, `stack:abc`, `resource:abc`; forbidden user/request/vars strings |
| `chained-exceptions` | `complete`; `exception:abc:0`, `exception:abc:1`; stack from the last exception |
| `message-event` | `partial` with `no_exception_interface`; `error:abc` |
| `latest-event-changed` | same failure id `123`; event `abc` then `def`; different fingerprints; stale analysis excluded |
| `first-event-missing` (latest unavailable) | `partial` with `latest_event_unavailable`; event id from oldest fallback |
| `event-identity-mismatch` | `partial` with `event_identity_mismatch`; issue item retained, no exception item |
| `event-forbidden` | `partial` with `event_forbidden`; issue item retained |
| `oversized-event` | `partial` with `response_too_large`; issue item retained |
| `resolved-issue` | `unavailable` with `issue_not_unresolved` |

`latest-event-changed` runs two collections (event `abc`, then `def`) and asserts the same failure id, a new fingerprint
and rejected stale analysis. Every fixture includes an identity-mismatch and a partial-response case; fetch functions
throw on an unexpected URL.

## 15. Regression tests

- Unit and provider fixtures: failure-id parsing, latest/oldest event selection, fingerprint change and stale-analysis
  rejection on a new event, status rejection, headers, no redirects, exception ordering, in-app frames, caps, allowlist,
  forbidden fields, budgets, truncation, retries and partial/unavailable codes; normalize each fixture with a fixed `now`.
- Observer and mock: failure id is the issue id, `getDiagnosticProvider().sourceType === 'sentry'`, diagnostic scope
  includes organization/project, `limit=1`, `NA` on transport failure; add `diagnostics-sentry-exception` to
  `src/mainview/runtime/mock.ts` and `mock.test.ts`.
- Playwright and evaluation: expand the Sentry observer in `e2e/diagnostics.spec.ts` and assert `Exception`,
  `Stack trace`, `Release: api@2.14.0`, a safe source action and the absence of user/email/token strings; add the
  `sentry` group to `scripts/evals/run.ts` for deterministic mock evaluations only.

## 16. Real API validation prerequisites

A Sentry SaaS organization and project with one unresolved issue with at least two events, one exception event with
in-app frames, one message-only event, one resolved issue, and one event containing synthetic
user/request/breadcrumb/local-variable data. Use a dedicated token with `event:read` only. Run the provider against the
test project with a temporary harness or `bun run dev`, record request URLs, response sizes, the latest `eventId` before
and after a new event, normalized evidence and limitations, then delete the test issues and token. No automated
live-validation command exists. Cannot validate rate limits under load, region domains, self-hosted Sentry, retention,
roles or webhooks.

## 17. Known limitations

- The latest event can change while the issue is open; that is intentional and bounded by `evolvingRefreshMs`. Each refresh
  replaces the envelope, changes the fingerprint and invalidates stale analysis while the issue id keeps notifications stable.
- The oldest fallback can be from an older release than current activity; `count` and `lastSeen` show the issue is
  ongoing. Retention deletion of the latest event changes the selected occurrence and adds a limitation.
- Release metadata is the event's `release.version` only; commit/deploy details are not fetched.
- Documentation unverified: `events/latest/` and `events/oldest/` retention behavior, `Retry-After`, the expanded
  `latestEvent` shape and region-domain redirect behavior.
- No self-hosted/region base URL, attachments, breadcrumbs, request/user data, local variables or source context.
- Exception values, messages, file names and allowlisted tags can still contain personal or secret data; sanitization is
  a safety net, not a proof.

## 18. Definition of done

- Evidence is bounded, sanitized, memory-only and separate from `State`; each envelope uses one occurrence and the failure id stays stable.
- Intelligence eligibility and handoff work with the shared contracts; unit, fixture, evaluation and browser tests pass.
- Documentation, capability marker and limitations are accurate; `event:read` is the documented minimum scope and live
  API validation is recorded as not performed or as a dated manual result.
- `bun run check`, `bun run test:e2e`, `bun run test:evals:mock` and `bun run audit` pass.
