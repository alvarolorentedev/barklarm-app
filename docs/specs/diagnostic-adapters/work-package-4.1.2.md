# Work package 4.1.2 — Sentry and Graylog diagnostic adapters

Status: implemented on `main` for Sentry and Graylog 4.x legacy alerts. Graylog 5.x event mode is deferred because the
observer cannot supply a compatible event identity without changing monitoring semantics. Live API validation: not performed;
the provider specs record documentation research and synthetic validation only.

## Scope

Add opt-in, bounded diagnostic evidence for the existing Sentry and Graylog observers without changing operational
status, notifications, the issue webhook, the evidence schema, the intelligence pipeline or the handoff format. Each
adapter owns one source extension, one provider spec and its synthetic fixtures. The foundation owns scheduling,
normalization, retention, presentation and inference.

## Providers

| Source | Status API | Evidence occurrence | `refreshPolicy` | Spec |
| --- | --- | --- | --- | --- |
| Sentry | `GET /api/0/projects/{org}/{project}/issues/` | Latest event of the unresolved issue; oldest fallback | `evolving` | [sentry.md](sentry.md) |
| Graylog 4.x | `GET /api/streams/{streamId}/alerts/paginated` | Legacy `alert.id` | `evolving` | [graylog.md](graylog.md) |
| Graylog 5.x+ | `POST /api/events/search` | `event.id` (evidence only) | `evolving` | [graylog.md](graylog.md) |

Sentry keeps the issue id as `State.error.id` because the frozen contracts require `State.error.id`,
`FailureReference.failureId` and `DiagnosticEvidence.failureId` to match, and to avoid notification churn. The issue is
an evolving incident: each collection selects the latest event, with oldest as fallback; the event id, not a composite
failure id, is carried in metadata and item ids, and a new event changes the fingerprint so stale analysis is invalidated.
Graylog 5.x+ has no documented unresolved/resolved field in the OSS `EventDto`, so this package does not claim event mode
provides status.

## Dependencies on the merged foundation

- [0005-universal-diagnostics-foundation.md](../0005-universal-diagnostics-foundation.md) and ADRs 0005–0008 and
  [0021](../../architecture/decisions/0021-universal-diagnostic-evidence.md).
- [0001-diagnostic-evidence-engine.md](../0001-diagnostic-evidence-engine.md) for the implemented GitHub reference.
- [TEMPLATE.md](TEMPLATE.md), [README.md](README.md), [failure-identity-matrix.md](failure-identity-matrix.md) and
  [security-checklist.md](security-checklist.md) are present and authoritative for this package.
- `DiagnosticLimits` defaults in `src/core/diagnostics/limits.ts`; no package-specific limit may raise them.
- The evidence manager's `DiagnosticObserverSource` wiring, dedupe key, retry, TTL and evolving refresh.

Do not start a provider branch before the foundation's schema 2, manager and collection utilities are merged; rebasing a
provider across a schema change is more expensive than waiting.

## Frozen contract dependencies

| Area | File | Rule |
| --- | --- | --- |
| Evidence envelope | `src/types/Diagnostics.ts` | Schema 2, categories, `FailureReference`, `refreshPolicy`; no field additions |
| Metadata validation | `src/core/diagnostics/metadata.ts` | Metric `value`/`threshold` are finite numbers; comparison enum only; `observed: false` is contextual and `derived: true` calculations remain eligible |
| Normalization | `src/core/diagnostics/normalize.ts` | Adapter returns `EvidenceDraft`; core sanitizes, dedupes and truncates |
| Collection utilities | `src/core/diagnostics/collection.ts` | Bounded reads, deadlines, safe URLs, retryable status classification |
| Lifecycle | `src/core/diagnostics/evidence-manager.ts` | Manager schedules, retries, cancels, evicts and rejects stale results |
| Eligibility | `src/core/intelligence/evidence-policy.ts` | Adapter supplies provenance; policy decides signal strength |
| Context assembly | `src/core/intelligence/context-assembler.ts` | Adapter does not build prompts or per-provider context |
| Handoff | `src/core/handoff.ts` | Failure id equality and trusted/untrusted separation are mandatory |
| Presentation | `src/mainview/components/Diagnostics/**` | Foundation-owned; adapters add no rendering path |

No provider may write `State`, notifications, the issue webhook, the clipboard or a file. No provider may add a category,
a metadata convention or a prompt. A consequential change needs a new ADR before code.

## Owned files

| Path | Contents |
| --- | --- |
| `src/extensions/sentry/**` | Observer changes, `diagnostics/provider.ts`, types, component, tests |
| `src/extensions/graylog/**` | Observer changes, `diagnostics/provider.ts`, types, component, tests |
| `docs/specs/diagnostic-adapters/sentry.md` | This package's Sentry spec |
| `docs/specs/diagnostic-adapters/graylog.md` | This package's Graylog spec |
| `fixtures/ai-eval/sentry/**` | Synthetic Sentry inputs and expected evidence |
| `fixtures/ai-eval/graylog/**` | Synthetic Graylog inputs and expected evidence |

One worktree and branch per provider. Do not edit another package's extension directory, fixtures or spec.

## Shared files

Each row is one surgical change. Do not reformat a map or reorder existing entries.

| File | Sentry change | Graylog change | Rule |
| --- | --- | --- | --- |
| `src/extensions/observerBuiderMap.ts` | Keep the existing `sentry` entry; update only if the constructor gains a field | Keep the existing `graylog` entry; update only if the constructor gains a field | One line per adapter; no reformat |
| `src/extensions/observersComponentBuilderMap.tsx` | Keep the existing `sentry` entry | Keep the existing `graylog` entry | No new component unless the form changes |
| `src/extensions/observersTitleBuilderMap.ts` | Keep the existing `sentry` title | Keep the existing `graylog` title | No duplicate title logic |
| `src/extensions/observersfromLinkParser.ts` | No change | Parse the optional stream id from `/alerts/{streamId}` | One parser edit; keep the existing URL match |
| `src/mainview/components/radiator/integration.ts` | Add `sentry: 'detailed'` to `CAPABILITIES` after validation | Add `graylog: 'detailed'` after validation | One entry per adapter; GitHub stays first |
| `src/mainview/runtime/mock.ts` | Add `diagnostics-sentry-exception` | Add `diagnostics-graylog-alert` | Append; do not reorder existing scenarios |
| `src/mainview/runtime/mock.test.ts` | Add the Sentry scenario name | Add the Graylog scenario name | Keep the documented list in sync |
| `e2e/diagnostics.spec.ts` | Add one Sentry journey | Add one Graylog journey | Append tests; no new spec file |
| `src/assets/translations/en.json`, `es.json` | Add only new Sentry labels | Add only new Graylog labels | Both files in the same commit; no orphan keys |
| `AGENTS.md` | Add `diagnostics-sentry-exception` | Add `diagnostics-graylog-alert` | Mock-scenario list only; no other edits |
| `scripts/evals/run.ts` | Add the `sentry` group and provider import | Add the `graylog` group and provider import | Extend the `source` union; keep GitHub fixtures unchanged |
| `docs/product/RELEASE_NOTES.md` | Foundation owner only | Foundation owner only | Do not edit in this package |

The presentation components are foundation-owned. If a new limitation code needs human-readable copy, request a
foundation-owned label change rather than editing `src/mainview/components/Diagnostics/**` in a provider branch.

## Sequencing and merge order

1. Foundation merge: schema 2, normalizer, metadata validation, collection utilities, manager, handoff and policy.
2. Sentry branch: observer/provider/tests/fixtures; run `bun run check` and the Sentry fixture tests before touching shared
   files.
3. Graylog branch: observer/provider/tests/fixtures; confirm the 4.x legacy path and the 5.x+ unsupported path before
   touching shared files.
4. Shared-file commit A (Sentry): registration maps, capability marker, mock scenario, mock test list, translation keys,
   e2e test, `AGENTS.md` entry, eval group. Rebase on the foundation mainline first.
5. Shared-file commit B (Graylog): the same files, one line per change. Rebase after A merges; resolve conflicts by keeping
   both adapters' entries, never by dropping one.
6. Full gates and docs review. Add the `CAPABILITIES` entry only for an adapter that has passed its fixtures and browser
   journey. A green unit suite is not enough for the capability marker.

If both providers need the same architectural decision, stop and write an ADR before either shared commit. Do not let
two branches edit the same map line in parallel.

## Test and fixture checklist

| Check | Sentry | Graylog |
| --- | --- | --- |
| Unit | Failure id, latest/oldest event selection, fingerprint change, status rejection, caps, exclusions, budgets, retries, partial/unavailable | Mode selection, probes, legacy lookup, event search body, query escaping, window clamp, allowlist, budgets, retries |
| Provider API fixtures | `fixtures/ai-eval/sentry/*` with synthetic issue/event responses, `latest-event-changed` and forbidden user/request/vars strings | `fixtures/ai-eval/graylog/*` with synthetic alerts/events/messages and forbidden token/email/IP strings |
| Evaluation fixture | `sentry` group in `scripts/evals/run.ts`; deterministic, no model in CI | `graylog` group in `scripts/evals/run.ts`; deterministic, no model in CI |
| Mock scenario | `diagnostics-sentry-exception` with `available` evidence | `diagnostics-graylog-alert` with `available` evidence |
| Playwright journey | Expand the observer; assert `Exception`, `Stack trace`, release, safe source, no PII | Expand the observer; assert `Alert`, `Condition`, bounded log, safe source, no PII |
| Live validation | SaaS issue with two events (latest changes between collections), read-only `event:read` token, cleanup | 4.3 legacy alert and 7.2 event, tokens with the minimum scopes, cleanup |

Fixtures must be synthetic, deterministic and free of real host names, tokens or customer data. A fixture that cannot
fail is not a regression test; include an identity mismatch and a partial response per provider.

## Acceptance criteria

Sentry:

- The observer still returns the issue id and exposes a provider whose `sourceType` is `sentry`.
- Each collection selects the latest event (oldest fallback), carries `eventId` in metadata and item ids, and uses
  `evolving`; a new event changes the fingerprint and invalidates stale analysis without changing the failure id.
- Only `event:read` is required; `user`, `request`, `breadcrumbs`, `vars`, source context, attachments and replay data
  are excluded at source.
- Two requests normally, three with oldest fallback; all budgets come from `DiagnosticLimits`; a failed event endpoint
  preserves the issue item and marks partial.

Graylog:

- Legacy mode requires `streamId`, uses `streams:read`, re-reads the unresolved page and rejects a resolved alert.
- Event mode accepts only an exact `event.id`, fetches the definition as auxiliary and never claims unresolved status.
- Basic auth uses the token as username and `token` as password over HTTPS; `X-Requested-By` is sent on POST.
- Log search uses `searches:absolute` with a fixed 10-minute window, 10 messages, a 500-character escaped query and an
  allowlisted field set; raw messages are never serialized.
- `refreshPolicy` is `evolving` and refreshes no faster than `DiagnosticLimits.evolvingRefreshMs`.

Package:

- Both specs are accurate, cite official URLs and the 2026-11-29 verification date, and state "Live API validation: not
  performed."
- Capability marker, mock scenarios, mock test list, translations, `AGENTS.md` list and eval groups are updated once per
  adapter.
- No foundation file, shared contract, dependency, lockfile, native shell or another provider is modified.
- `bun run check`, `bun run test:e2e`, `bun run test:evals:mock` and `bun run audit` pass.

## Definition of done

- The objective and acceptance criteria are met; non-goals are untouched.
- Unit, fixture, evaluation and browser tests pass, with the provider's identity-mismatch and partial cases included.
- Documentation, capability marker and limitation codes are accurate; residual risk is stated in the pull request.
- Live API validation is either recorded as not performed or as a dated manual result with environment and cleanup.
- No secrets, no production-mock leakage, no suppressed errors and no compatibility break.
- `bun run check`, `bun run test:e2e`, `bun run test:evals:mock` and `bun run audit` pass; native checks are not required
  because this package changes no Rust code.

## Do not touch

- `src/types/Diagnostics.ts`, `src/core/diagnostics/**`, `src/core/intelligence/**`, `src/core/handoff.ts` and
  `src/mainview/components/Diagnostics/**`.
- `src-tauri/**`, `src/mainview/desktop/**`, `src/mainview/runtime/desktop*`, `package.json` and the lockfile.
- `fixtures/ai-eval/shared/**`, `fixtures/ai-eval/github-actions/**`, `fixtures/ai-eval/regressions/**` and
  `fixtures/ai-eval/held-out/**`.
- `src/extensions/azureDevOps/**`, `bitbucket/**`, `cctray/**`, `datadog/**`, `grafana/**`, `newRelic/**`, `opsgenie/**`
  and `github/**`.
- `docs/specs/diagnostic-adapters/work-package-4.1.1.md`, `work-package-4.1.3.md` and `docs/product/RELEASE_NOTES.md`.
- Existing mock scenarios, existing e2e tests, existing translation keys and existing map entries; append, do not
  rewrite.

## Non-goals

- No new monitoring integrations beyond Sentry and Graylog.
- No cross-source correlation, incident timeline, durable evidence history or analytics database.
- No autonomous remediation, commands, agent tools, FlowGraph changes or automatic issue updates.
- No new inference provider, prompt, model, category or evidence schema version.
- No cloud backend, accounts, telemetry, webhook ingestion or outbound transmission of evidence.
- No self-hosted/region Sentry base URL in this package.
- No Graylog 5.x+ incident status semantics until a documented unresolved/resolved source exists and a product decision
  is recorded.

## Risks and open questions

- Sentry's issue-scoped failure id is deliberate: the latest event can change while the issue is open, so evidence is
  evolving and analysis is keyed to the fingerprint; per-event identity would churn notifications.
- The oldest fallback can be older than current activity; `count`/`lastSeen` are the only aggregate context. The latest
  event is intentionally re-read on the bounded refresh.
- Graylog 5.x+ status support is unresolved; legacy alerts are source-verified as removed in 5.0 but no rendered
  deprecation note was found.
- Sentry `events/latest/` and `events/oldest/` retention behavior, `Retry-After`, expanded `latestEvent` shape and
  region redirects are documentation-unverified.
- Graylog `/api/cluster` version behavior, event-search request fields, permissions and rate-limit headers are
  source-verified but not live-validated.
- Message and exception text can contain personal or secret data despite source exclusions; sanitization is a safety net,
  not a proof.
