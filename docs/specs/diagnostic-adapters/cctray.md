# Diagnostic adapter: CCTray

Status: implemented on `main` for Phase 4.1.1. Live API validation: not performed; synthetic protocol fixtures only, no real feed was validated.
Foundation contract: [TEMPLATE.md](TEMPLATE.md) and [0005-universal-diagnostics-foundation.md](../0005-universal-diagnostics-foundation.md).

## 1. Current observer behavior

`src/extensions/cctray/observer/index.ts` calls the configured URL with `GET`, parses `Projects/Project` XML through the
shared bounded parser, and reads `name`, `activity`, `lastBuildStatus`, `lastBuildTime`, `lastBuildLabel` and `webUrl`. An
omitted, empty, whitespace-only or `*` `name` pattern matches every project; other patterns treat `*` as any run of
characters. `lastBuildStatus` and `activity` are independent: `Failure` and `Exception` are always `FAILURE`, even while
another execution is running; `Building` is `CHECKING` when the last result is not a failure; `Sleeping` and
`CheckingModifications` expose the last result (`Success` → `SUCCESS`, `Unknown` or unrecognized → `NA`); missing or
unsupported activity is `NA` unless a known failure takes precedence. Failed projects are ranked
`FAILURE`, `NA`, `CHECKING`, `SUCCESS`, and the first project supplies the link. The exact failure id is the sorted failed
set `${name}_${lastBuildTime || lastBuildLabel || 'unknown'}` joined with `, `, independent of XML order. Monitoring reads at
most 2,000,000 response bytes and 5,000 project nodes, rejects DOCTYPE/ENTITY declarations, and fails closed (`NA`) if the
response is oversized, unsafe, malformed or over the monitoring cap. It never silently truncates a feed that could hide a
failure. The provider applies the 500-project evidence cap. The observer exposes a diagnostic provider and scope
`cctray:<url>#<name>` when a name pattern is configured.

## 2. Supported API versions

CCTray v1, the XML `Projects` document with `Project` attributes defined by the published specification (created
2005-10-07, updated 2019-03-06). There is no version attribute or negotiation. The adapter requires a `Projects` root and
tolerates zero or more `Project` elements. Optional attributes may be absent; clients must degrade gracefully. An
`Unknown` last result or an unrecognized result value maps to `NA` unless the project is currently `Building`; a known
`Failure` or `Exception` always maps to `FAILURE`. A non-XML body, an HTML login page or a missing `Projects`
root is rejected. CCTray v2 does not exist in the published specification. There is no query, cursor or pagination
protocol. The XSD marks `lastBuildLabel` required while the attribute table marks it optional; the adapter tolerates a
missing value; this is an unresolved discrepancy in the specification.

## 3. Official documentation references and verification date

- [CCTray v1 specification](https://cctray.org/v1/) — verified 2026-11-29.
- [CCTray XML schema](https://cctray.org/schema/cctray-1.xsd) and [project site](https://cctray.org/) — verified 2026-11-29.

Live API validation: not performed. The references above are documentation research only. No real feed was fetched for
this specification.

## 4. Authentication requirements

The CCTray v1 specification defines no standard authentication. Its notes tell servers to answer `401` with a
`WWW-Authenticate` header, not require cookies and not redirect to HTML forms. The current configuration has only `url`
and `name`, with no credential or header field, so the adapter supports anonymous feeds only. A `401` is
`auth_required`; a `403` is `forbidden`. The adapter sends no cookie, no session header and no Authorization header. A URL
with embedded userinfo is rejected for diagnostics as `unsafe_url`; the observer's monitoring behavior is unchanged.
Supporting authenticated feeds would require a configuration change and is out of scope.

## 5. Minimum required permissions

No token scope exists. The adapter needs network access to the feed URL and whatever anonymous read access the CCTray
server grants. If the server restricts by IP, session, cookie or a private network, collection fails closed. Do not add a
credential field, a custom header or a proxy to make a feed work. A feed that returns project names the user is not
entitled to see is a server-side exposure, not a Barklarm permission.

## 6. Exact failure identity strategy

`failureId` is the sorted failed-project set: for every project whose computed status is `FAILURE`, build
`<name>_<lastBuildTime>`, sort those strings by `name` and then by `lastBuildTime` using code-unit order, then join with
`, `. This is the value used as `State.error.id` and `FailureReference.failureId`. Sorting makes the id independent of
XML order, which the current observer does not guarantee. A new failed build changes `lastBuildTime` and therefore the
id. A project joining or leaving the failed set changes the id. A project that is rebuilding after a failure remains in
the failed set until it reports a successful result, so its last failed build time keeps the id stable during the rebuild.
The same failed set across polls keeps the id. If `lastBuildTime` is missing, use `lastBuildLabel`; if both are missing, use
`unknown` for that project and add
`unstable_failure_identity`. Never use collection time, poll time, array position, `nextBuildTime` or the aggregate
status as identity. The value is source-reported and is preserved exactly as returned, including timezone spelling.

## 7. Diagnostic endpoints and retrieval sequence

| Step | Request | Fields used | Stop condition |
| --- | --- | --- | --- |
| 0 | Validate the configured URL as HTTP(S) without userinfo | none | `invalid_url` or `unsafe_url` |
| 1 | `GET <url>` with `Accept: application/xml, text/xml;q=0.9` | raw XML | Network error, 401, 403, 404, 429 or 5xx |
| 2 | Reject a document containing `<!DOCTYPE` or `<!ENTITY` | none | `unsafe_document` |
| 3 | Parse `Projects/Project`; cap project nodes | `name`, `activity`, `lastBuildStatus`, `lastBuildTime`, `lastBuildLabel`, `webUrl` | No `Projects` root |
| 4 | Apply the configured `name` wildcard; compute status per project; collect failed projects | computed status | No matching project or no failed project |
| 5 | Recompute the sorted failure id and compare it with the requested id | none | `failure_mismatch` |

Identity check: because the feed is a snapshot, the failed set can change between the poll that produced
`State.error.id` and collection. If the recomputed id differs from `failure.failureId`, return `unavailable` with
`failure_mismatch` and zero items. Never collect another snapshot's projects under the requested id. The adapter makes
one request and never follows a project `webUrl` or a per-project API.

## 8. Relevant fields and evidence mappings

| Source field | Category | Stable id | Title / content | Metadata | Timestamp | Source URL |
| --- | --- | --- | --- | --- | --- | --- |
| `Project.name`, `webUrl` | `execution` | `execution:<slug>` | `CCTray project: <name>`; name, status, activity, label, time | `provider`, `project`, `activity`, `lastBuildStatus` | `lastBuildTime` | safe `webUrl`, else safe feed URL, else omitted |
| `lastBuildLabel`, `lastBuildTime` | `execution` | same item | label and build time lines | `lastBuildLabel`, `derived: false` | `lastBuildTime` | same item |
| Aggregate matched/failed counts | summary only | none | `<n> of <m> matching project(s) failed` | none | latest failed `lastBuildTime` | feed URL in summary |

`<slug>` is deterministic: keep `[A-Za-z0-9_.:-]`, replace every other character with `_`, truncate to 80 characters,
and append `:<index>` when two projects produce the same slug. The exact project name stays in `metadata.project` and in
the content. Emit at most one `execution` item per failed project. Do not emit an `error`, `exception`, `log` or `alert`
item: the protocol supplies no message, log or failure detail, and inventing one would create a false diagnostic signal.
`lastBuildStatus` values are `Success`, `Failure`, `Exception` and `Unknown`; `Exception` is a failure with no exception
text. `activity` is `Sleeping`, `Building` or `CheckingModifications`. A failed or exception last result is terminal
regardless of activity. `Building` maps to `CHECKING` only when the last result is not a failure. `Sleeping` and
`CheckingModifications` expose the last terminal result; `CheckingModifications` is a repository check, not an executing
build. Missing or unsupported activity is `NA` unless a known failure takes precedence.

## 9. Fields excluded for privacy or security

Never request or serialize: request headers, cookies, Authorization values, server banners, HTML, JavaScript, the
contents of `webUrl`, `nextBuildTime`, unknown XML elements or attributes, project owners, committers, email addresses,
IP addresses and any free-form server text. Only the six allowlisted attributes are read. A `webUrl` is used as a source
link only when it is HTTP(S), has no userinfo, is at most 2,048 characters, and has no query parameter whose name looks
like a credential (`token`, `key`, `secret`, `password`, `signature`, `auth`); otherwise the feed URL is used if it
passes the same check, or the item has no source URL. Exclusion happens at source because the sanitizer is a safety net,
not a guarantee. The feed is untrusted text and is rendered as text, never HTML.

## 10. Pagination and rate-limit handling

There is no pagination. One GET returns the whole document, bounded at 2,000,000 bytes. Follow at most two redirects
only when the target host matches the feed host; an HTTPS feed may not redirect to HTTP. A cross-host redirect is
`redirect_rejected`; an HTML login page is `invalid_response`. No credential header is sent because none exists. `408`,
`429` and `5xx` are retryable; `401`, `403`, `404` and `410` are not. If `Retry-After` is present, the manager decides
whether to retry; the adapter does not sleep or loop internally. A `429` is `rate_limited`; a generic `5xx` is
`request_failed`. The feed server may itself aggregate many CI servers; the adapter does not fan out to them.

## 11. Request and evidence budgets

| Bound | Value | Source |
| --- | --- | --- |
| Response bytes | 2,000,000 | `DiagnosticLimits.maxResponseBytes` |
| Requests / pages | 1; no pagination | single-document protocol |
| Parsed project nodes | 500 | source constant `CCTRAY_MAX_PROJECTS` |
| Failed projects / evidence items | 20 / 40 | `maxFailedJobs` / `maxItems` |
| Item characters | 4,000 | `maxItemChars` |
| Evidence characters | 20,000 | `maxEvidenceChars` |
| Timeouts | 15 seconds per request, 30 seconds per collection | `requestTimeoutMs` / `collectionTimeoutMs` |
| Retries / concurrency | 1 / 2 | `retryCount` / `concurrency`, manager-owned |

When more than 500 project nodes are present, stop parsing additional nodes and add `projects_truncated`. When more than
20 projects failed, emit the first 20 in sorted order and add `failed_projects_truncated`. The 20-item failed cap is
lower than `maxItems` so the identity set fits the evidence envelope; the summary still reports the full failed count.

## 12. Partial and unavailable evidence behavior

| Code | Completeness | Trigger |
| --- | --- | --- |
| `invalid_url` / `unsafe_url` / `auth_required` / `forbidden` / `not_found` | unavailable | Bad URL, 401, 403, 404 or 410 |
| `rate_limited` / `response_too_large` / `invalid_response` / `request_failed` / `redirect_rejected` | unavailable | 429 after retries, bounded read, non-XML, cross-host redirect or transport failure |
| `unsafe_document` | unavailable | `DOCTYPE` or `ENTITY` declaration |
| `no_matching_project` | unavailable | Wildcard matches no project |
| `failure_mismatch` | unavailable | Recomputed sorted failure id differs from the requested id |
| `identity_only` / `no_source_logs` | partial | Always present: the protocol has no logs or failure detail |
| `invalid_project` / `projects_truncated` / `failed_projects_truncated` | partial | Malformed project, parse cap or failed-project cap |
| `unknown_status` / `missing_build_time` / `unstable_failure_identity` | partial | Unknown result or activity, missing time or label fallback |
| `invalid_source_url` | partial | `webUrl` omitted or unsafe; safe feed URL or no source |
| `content_redacted` | partial | Core sanitizer redacted text |

A failed project item is usable primary evidence even when a later project is malformed. A malformed project is skipped
with `invalid_project`, not allowed to discard the valid items. Because `identity_only` and `no_source_logs` are always
present, completeness is always `partial`; it is never `complete` and never claims diagnostic sufficiency. If no failed
project remains after a successful parse, return `unavailable` with `failure_mismatch` rather than an empty `partial`
envelope.

## 13. Recovery and repeated-failure semantics

`refreshPolicy: 'immutable'` for one failed-project set. `SUCCESS` clears evidence. `NA` and `CHECKING` retain the last
failure. A rebuilding project whose last result failed stays `FAILURE`, so it remains in the failure set and its evidence is
retained until a successful result is reported. A successful last result with `Building` or `CheckingModifications` is
`CHECKING` or `SUCCESS` respectively and does not create a failure. A new failed build, a new project in the set or a
project leaving the set changes the failure id and is a new occurrence. The same set is not collected again. Notifications
compare `State.error.id`; changing the id ordering to sorted can produce
one re-notification after upgrade if the old XML order differed. This is acceptable and self-corrects. `assessEvidence`
sees only `execution` items, which are context-only, so `canAnalyzeEvidence` is false and no inference runs. Do not add a
fake `error` item to make CCTray analyzable. Evidence-only handoff still works and lists the failed projects.

## 14. Deterministic test fixtures

Fixtures live under `fixtures/ai-eval/cctray/<case>/` as `input.json` and `expected.json`. They are synthetic and contain
no real server names.

| Case | Synthetic feed | Expected evidence |
| --- | --- | --- |
| `two-projects` | `Beta_2026-01-15T10:00:00Z` and `Alpha_2026-01-15T09:00:00Z`, XML order Beta then Alpha | Id `Alpha_... , Beta_...`; two `execution` items; `partial`; `identity_only`, `no_source_logs` |
| `building-failure` | `application / Build-Debug-x64` failed, now `activity="Building"` | Same failed id while rebuilding; one `execution` item; `partial`; `identity_only`, `no_source_logs` |
| `xml-order` | Same projects, XML order Alpha then Beta | Same id and item order as `two-projects` |
| `one-recovers` | Alpha succeeds, Beta still fails | New id `Beta_...`; one item |
| `new-build-time` | Alpha fails again with a later time | New id; previous evidence not reused |
| `identity-mismatch` | Requested id names Alpha and Beta; feed has only Beta | Zero items; `unavailable`; `failure_mismatch` |
| `missing-optional` | No `lastBuildTime`; label `42`; no `webUrl` | Id uses `_42`; `missing_build_time`, `invalid_source_url`; feed URL |
| `unknown-status` | `lastBuildStatus="Unknown"` | Project not failed; `unknown_status` if it was requested as failed |
| `unsafe-document` | XML with a `DOCTYPE` entity | Zero items; `unavailable`; `unsafe_document` |
| `html-login` | HTML login page with status 200 | Zero items; `unavailable`; `invalid_response` |
| `duplicate-names` | Two failed projects with the same name and different times | Distinct slugs with `:0` and `:1`; both items |

## 15. Regression tests

- Unit: wildcard escaping and matching, omitted/empty/whitespace-only/`*` filters, status precedence for failure while
  building, successful and failed `CheckingModifications`, missing and unsupported activity, `Exception` and `Unknown`,
  sorted identity, code-unit ordering, label fallback, slug collisions, XML safety, parse cap, failed cap, metadata and
  timestamp preservation, limitation codes.
- Provider fixture test and evaluation fixture: parse each fixture, normalize through `normalizeEvidence`, assert exact
  completeness, ids, item order, metadata and forbidden strings. The `two-projects` evaluation case asserts
  `assessEvidence` strength is `none` and no analysis is requested; `building-failure` asserts that a failed project that
  started another execution is still collected as failed evidence.
- Observer: TeamCity-style wildcard aggregation for successful idle builds, checking modifications, one executing build,
  failure during a rebuild, recovery, multiple failures with one recovery, missing/unsupported activity, all-project
  filters including failures excluded by narrower patterns, no match, XML-order-independent identity, normal large feeds,
  oversized and streaming responses without Content-Length, stream cancellation, DOCTYPE, ENTITY, malformed XML, over-cap
  feeds and a failure beyond the diagnostic evidence cap.
- Mock scenario: `diagnostics-cctray` with two failed projects and the identity-only limitation.
- Browser journey: open the failed observer, assert the partial identity-only panel, assert no analysis action is
  offered, and recollect without changing the sorted id.

## 16. Real API validation prerequisites

Use a local synthetic CCTray server first, so the XML, status codes and failure sets are deterministic. For a real
check, use a public CCTray feed from a CI server you control, or a private feed whose anonymous read access is granted
for the test window. Configure the observer with the feed URL and a wildcard, wait for a failed build, then run
`bun run dev`. Verify: the sorted id is stable across polls; a new failed build changes the id; the panel is `partial`
with `identity_only`; no log request is made; an authenticated feed returns `auth_required`. Remove the test feed
afterwards. Cannot be validated locally: server-specific XML quirks, real timestamp precision, authentication behavior
and feeds with thousands of projects.

## 17. Known limitations

- CCTray exposes no logs, exception text, task detail or underlying CI API. The evidence is identity and status only.
- Authentication is not supported by the current configuration; private feeds fail with `auth_required`.
- `Exception` is mapped to failure but the protocol supplies no exception message or stack. Two failed builds with the
  same `lastBuildTime` are indistinguishable; sub-second timestamps reduce but do not remove this risk.
- Project names may be duplicated across aggregated servers, and a name may contain `_` or `, `, so composites can
  collide; slugs disambiguate items, but the failure id uses the raw name.
- A failed project remains failed while it rebuilds; the panel therefore stays red until a successful result replaces the
  last failure. A feed that reports missing or unsupported activity cannot be distinguished from an active execution, so
  it is `NA` unless the last result is a known failure. The feed may aggregate arbitrary CI servers; Barklarm cannot
  identify the origin server or correlate projects.
- The wildcard supports only `*`, not full glob syntax.
- Monitoring accepts up to 2,000,000 response bytes and 5,000 projects, rejects unsafe XML and fails closed above those
  limits. The provider caps evidence at 500 projects; a failure beyond that evidence cap fails closed as
  `failure_mismatch`/unavailable rather than returning partial evidence or a false success.

## 18. Definition of done

- Evidence is bounded, sanitized, memory-only and separate from `State`.
- The sorted failure id is stable across XML order and never uses a poll timestamp.
- A changed snapshot yields `failure_mismatch` and no evidence from another occurrence; the adapter emits only
  `execution` items and never fabricates an error or log signal. `refreshPolicy` is `immutable`; the adapter never
  schedules, retries in a loop or mutates operational status.
- Unit, fixture, evaluation and browser tests pass, including order independence, identity mismatch and unsafe XML; the
  capability marker, translations and limitations are accurate, including the identity-only behavior.
- `bun run check`, `bun run test:e2e`, `bun run test:evals:mock` and `bun run audit` pass.
