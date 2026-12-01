# Diagnostic adapter support matrix

Status: Phase 4.1.1, 4.1.2 and 4.1.3 adapter work shipped in v4.1.0. Live API validation was not performed. The
capability marker is a static potential-depth marker; it does not promise evidence for every occurrence.

| Provider | Monitoring | Diagnostic provider | Depth | Refresh | Unit + synthetic fixtures | Evaluation | Browser journey | Live API validation | UI marker |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| GitHub Actions | Existing | Implemented | Detailed | immutable | Existing | Existing | Existing | Not performed | detailed |
| Azure DevOps | Existing | Implemented | Detailed | immutable | Yes | Yes | Yes | Not performed | detailed |
| Bitbucket Pipelines | Existing | Implemented | Detailed | immutable | Yes | Yes | Yes | Not performed | detailed |
| CCTray | Existing | Implemented | Identity-only | immutable | Yes | Yes | Yes | Synthetic protocol fixtures only | identity |
| Sentry | Existing | Implemented | Detailed | evolving | Yes | Yes | Yes | Not performed | detailed |
| Graylog 4.x legacy alerts | Existing | Implemented | Detailed | evolving | Yes | Yes | Yes | Not performed | detailed |
| Graylog 5.x+ events | Existing observer unchanged | Not wired | Deferred | n/a | Deferred | Deferred | n/a | Not performed | n/a |
| Datadog | Existing; group-set identity | Implemented | Detailed | evolving | Yes | Yes | Yes | Not performed | none pending live validation |
| Grafana | Existing; runtime-health probe with route-absent fallback | Implemented | Detailed | evolving | Yes | Yes | Yes | Not performed | none pending live validation |
| Opsgenie | Existing; documented open/closed only | Implemented | Limited | evolving | Yes | Yes | Yes | Not performed | none pending live validation |
| New Relic | Existing legacy observer retained | Blocked | None | n/a | n/a | n/a | n/a | Not performed | none |

## Legend

- **Detailed**: exception, error, condition, log, stack or equivalent evidence can produce a diagnostic signal.
- **Limited**: alert/activity context exists but no condition threshold or observed metric is available.
- **Identity-only**: the protocol exposes only execution identity and status; analysis is not expected.
- **Implemented-but-unqualified**: the provider exists and passes synthetic tests, but a documented live-validation gate
  keeps the static marker off. The diagnostics panel, recollection, eligible analysis and handoff still work when
  diagnostics are enabled.
- **Blocked**: a documented gate prevents safe implementation or activation.

## Validation record

- `bun run check`: passed, including 36 deterministic evaluation cases, renderer build, mock isolation and coverage gates.
- `bun run test:e2e`: 48 Playwright tests passed.
- `bun run audit`: no high or critical production dependency advisories.
- `bun run test:evals:local`: 36/36 passed with the pinned Qwen3-1.7B Q4_K_M model and llama.cpp build 12732; 29 `ok`,
  5 `insufficient_policy`, 2 repairs; report `evals/results/2026-11-29T22-55-15-052Z-local`.
- Live provider API validation: not performed for Azure DevOps, Bitbucket, Sentry, Graylog, Datadog, Grafana or Opsgenie.
  CCTray was exercised through synthetic protocol fixtures only. No successful live-validation result is claimed.

## Gates and residual limits

- Datadog, Grafana and Opsgenie markers remain off until their documented live-instance validation is recorded.
- Grafana attempts the runtime rules endpoint first. A 404/405 falls back to the existing provisioning monitoring path;
  401/403 and malformed 200 responses fail closed. The provider only uses runtime health and returns unavailable when the
  runtime route is absent.
- CCTray monitoring accepts at most 2,000,000 response bytes and 5,000 projects, rejects DOCTYPE/ENTITY and malformed XML,
  and fails closed above those limits. The provider applies the 500-project evidence cap; a failure beyond it yields
  `failure_mismatch`/unavailable rather than partial evidence, so it fails closed without hiding the status.
- Graylog monitoring supports the verified global `/api/streams/alerts/paginated` route when no stream ID is configured.
  Detailed diagnostics require a valid 24-character stream ID; malformed IDs fail closed. Graylog rejects unsafe URLs,
  permits HTTP only on loopback, quotes condition values as literal phrases, skips malformed/unsupported/oversized
  conditions with `query_invalid`, and permits wildcard search only for explicit message-count conditions. Event mode is
  deferred.
- Opsgenie uses only the documented `open` and `closed` status examples. `acked` remains unverified and produces `NA` /
  `status_unverified`, never a claimed failure or success. The product end-of-support date is 2027-04-05.
- Datadog API/application hosts come only from the explicit site map; unknown/malformed sites make no request and produce
  no link. `dddog-gov.com` is accepted only as a compatibility alias for `ddog-gov.com`.
- New Relic NR-G1 through NR-G5 remain unresolved: account ID migration, experimental `aiIssues` schema, observer issue
  identity, filtered-query window and live validation.
