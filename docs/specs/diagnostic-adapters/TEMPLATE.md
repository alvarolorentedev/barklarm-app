# Diagnostic adapter specification template

Use this template for every source-specific adapter. Replace every placeholder. Do not invent endpoints, fields, permissions or
limits: cite the official documentation and record the verification date. Documentation research is not live API validation;
say so explicitly.

## Foundation contract (do not re-litigate)

- Evidence envelope: `DiagnosticEvidence` schema version 2 in `src/types/Diagnostics.ts`.
- Categories: `execution`, `job`, `step`, `error`, `exception`, `stack`, `log`, `alert`, `condition`, `metric`, `event`,
  `resource`.
- Every item carries a stable id, category, title, sanitized content, optional source URL/label, optional source timestamp and
  optional flat metadata. Every diagnostic signal must have provenance (source URL or provider metadata).
- Metric/condition metadata keys: `metric`, `value` (number), `unit`, `threshold` (number), `comparison`
  (`gt|gte|lt|lte|eq|neq|>|>=|<|<=|==|!=`), `aggregation`, `window`, `resource`, `observed`, `derived`. `value` and
  `threshold` must be finite JSON numbers, never numeric strings.
- `observed: false` means the item is contextual and cannot independently authorize inference or be promoted to an
  observed signal. `derived: true` marks a calculation from actual observations and remains eligible. An absent
  `observed` flag preserves compatibility with sources such as GitHub.
- `refreshPolicy: 'immutable'` for completed executions. `refreshPolicy: 'evolving'` only for an ongoing incident whose
  evidence materially changes under a stable occurrence id. Evolving providers refresh at most every
  `DiagnosticLimits.evolvingRefreshMs` (default two minutes) while the failure id stays stable.
- The evidence manager, not the adapter, owns scheduling, deduplication, cancellation, retention and stale-result rejection.
- The adapter never writes `State`, notifications, the issue webhook, the clipboard or a file. It never mutates operational
  status.
- All collection is opt-in, bounded, in-memory and sanitized by the core normalizer before caching.
- Inference is never required for evidence-only handoff.

## 1. Current observer behavior

What the observer calls today, what identity it returns, which statuses it maps and which fields it ignores. Include the file
path and the exact failure id expression.

## 2. Supported API versions

Exact product versions, REST API versions or protocol revisions. State the oldest supported version and how the adapter detects
or rejects an unsupported one.

## 3. Official documentation references and verification date

- [Title](https://example.invalid) — verified YYYY-MM-DD.
- Live API validation: not performed / performed (describe environment, account and date).

## 4. Authentication requirements

Credential type, header shape, token scopes and whether read-only access is possible. Never include a real token.

## 5. Minimum required permissions

The smallest read permissions that cover the retrieval sequence. Explain anything that requires broader access.

## 6. Exact failure identity strategy

Define the occurrence id used as `State.error.id` and `FailureReference.failureId`. Explain retries, reruns, resolved incidents,
reopened incidents and repeated polling. If the provider has no reliable occurrence id, specify a conservative deterministic
composite and its limits. Do not use a poll timestamp.

## 7. Diagnostic endpoints and retrieval sequence

Ordered requests. For each: method, path, query, response fields used, and stop conditions. Include the exact identity check that
prevents collecting another occurrence's evidence.

## 8. Relevant fields and evidence mappings

A table: source field → evidence category → stable id → title/content → metadata → timestamp → source URL.

## 9. Fields excluded for privacy or security

Explicitly list request headers, bodies, cookies, user identifiers, emails, IP addresses, local variables, customer records,
free-form details and infrastructure secrets that must not be requested or serialized. State that exclusion is at source; the
sanitizer is a safety net, not a guarantee.

## 10. Pagination and rate-limit handling

Cursor/page semantics, maximum pages/items, and the response headers or status codes that trigger backoff. The core manager
retries the whole collection; the adapter classifies retryable statuses and must not loop internally without a bound.

## 11. Request and evidence budgets

Maximum response bytes, requests, pages, items, item characters, evidence characters and time. Reuse `DiagnosticLimits`; add a
source-specific constant only when the source requires it.

## 12. Partial and unavailable evidence behavior

What produces `partial`, `unavailable`, truncation, redaction and limitation codes. A failed auxiliary endpoint must not discard
usable primary evidence.

## 13. Recovery and repeated-failure semantics

What clears evidence (`SUCCESS`), what retains it (`NA`/`CHECKING`), what changes the failure id, and whether an evolving
incident refreshes. Explain notification and inference deduplication.

## 14. Deterministic test fixtures

List the synthetic API responses, failure cases and expected evidence ids. No real customer data. Include an identity-mismatch
case and a partial-response case.

## 15. Regression tests

Unit tests for parsing, identity, budgets, sanitization and partial evidence; provider fixture tests; evaluation fixtures; mock
scenario and browser journey.

## 16. Real API validation prerequisites

Account/project type, read-only credential, test resource, cleanup and the exact command or manual procedure. Record what cannot
be validated locally.

## 17. Known limitations

Provider gaps, permissions, retention, API deprecations, unsupported versions and unresolved questions. Avoid absolute claims.

## 18. Definition of done

- Evidence is bounded, sanitized, memory-only and separate from `State`.
- Failure identity is stable and does not reuse another occurrence's evidence.
- Intelligence eligibility and handoff work with the shared contracts.
- Unit, fixture, evaluation and browser tests pass.
- Documentation, capability marker and limitations are accurate.
- `bun run check`, `bun run test:e2e`, `bun run test:evals:mock` and `bun run audit` pass.
