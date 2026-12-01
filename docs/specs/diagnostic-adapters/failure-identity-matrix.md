# Failure identity matrix

Status: Phase 4.1.0 audit of all ten observers. This records current behavior, not a promise that every provider will keep it.
Source-specific identity work that depends on an API change belongs to the matching adapter package.

## Shared semantics

- `State.error.id` and `FailureReference.failureId` are the same occurrence identity.
- The evidence key is `observerId + diagnosticScope + failureId`. Alias, mute and credential changes do not change the scope;
  repository, project, workflow or monitor changes do.
- A changed failure id invalidates the previous evidence and analysis. A successful resolution clears both.
- `NA` and `CHECKING` retain the last failure evidence because they are unknown or temporary, not a proven resolution.
- The evidence fingerprint identifies the evidence revision. Recollection or an evolving refresh under the same failure id
  produces a new fingerprint; the analysis cache and handoff reject the old revision.
- Notifications deduplicate on the failure id. Inference deduplicates on the evidence fingerprint.
- A poll timestamp is never an occurrence identity.

## Matrix

| Integration | Configured resource identity | Current failure id | Occurrence semantics | Retry / revision | Recovery | Repeated failure | Evidence invalidation | Known limitation / adapter target |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| GitHub Actions | `owner/repo/workflowId` | `<run_id>:<run_attempt>` | One workflow attempt; a rerun attempt is a new occurrence | Rerun increments `run_attempt` | `success` clears | Same run, new attempt is a new event | Scope, failure id, fingerprint | Cancelled/skipped map to FAILURE for monitoring compatibility but the provider returns `non_failure_conclusion`, so no diagnosis. Adapter: keep execution identity. |
| Azure DevOps | `orgUrl/project/pipelineId` | `run.id` | One pipeline run | A new run gets a new id; retrying a stage does not change the run id | `succeeded` clears | A new run id | Scope, failure id, fingerprint | `partiallySucceeded` and `canceled` map to NA today. Adapter: use build id plus timeline identity for stages/jobs/tasks. |
| Bitbucket Pipelines | `workspace/repo/branch` | pipeline `uuid` | One pipeline execution | A rerun creates a new pipeline UUID; step retries keep the UUID | `SUCCESSFUL` clears | A new UUID | Scope, failure id, fingerprint | Foundation corrected `STOPPED` to NA. `FAILED` and `ERROR` remain FAILURE. Adapter: step and log identity inside the UUID. |
| CCTray | feed URL plus optional `name` wildcard | `name_lastBuildTime` set of failed projects sorted by name and build time (falling back to build label, then `unknown`), including a project rebuilding its failed last result | One aggregate failure set at a feed snapshot | No revision field | All matched projects successful | The failed set changes | Scope, failure id, fingerprint | No logs or underlying CI API. `lastBuildTime` granularity may repeat. The adapter is identity-only and provides no logs. |
| Datadog | `site/monitorId` | Monitor `id` | **Static monitor identity today, not an alert occurrence** | `last_triggered_ts` and event times update the evidence revision; no occurrence revision field | `OK` clears | Re-triggering the same monitor reuses the id today | Scope, failure id, fingerprint | Stale evidence across repeated alerts. Adapter target: stable monitor id plus sorted failing-group set; trigger timestamps and changing telemetry are evidence revisions, not occurrence identity. |
| Sentry | `organization/project` | First issue `id` | **Issue aggregate today, not an event occurrence** | Issue `lastSeen`/count changes, id does not | Issue resolved or absent from the first page | New events under the same issue collapse today | Scope, failure id, fingerprint | Stale evidence when the latest event changes. Adapter target: stable issue id; the latest event changes the evidence fingerprint/revision, and resolution clears the current diagnostic context. |
| Graylog | `url/streamId` | First unresolved alert `id` | One unresolved alert from the legacy alerts API | No revision field | No unresolved alerts | A new alert id | Scope, failure id, fingerprint | Legacy alert API; version-dependent. Adapter: event definition/event identity where supported. |
| New Relic | `site` | First violation `id` | One violation occurrence | No revision field | No open violations | A new violation id | Scope, failure id, fingerprint | REST v2 Alerts is legacy; NerdGraph issue identity is the target. Condition/policy context remains unresolved. |
| Opsgenie | `host/identifier` | Alert `id` | One alert | Alert activity updates, id does not | Alert closed | A new alert id; aliases may deduplicate | Scope, failure id, fingerprint | Atlassian product lifecycle risk. Adapter: minimal read-only alert details and activity. |
| Grafana | `url` | Current failing rule UID set (sorted) | One alert-rule execution-error set | Rule set changes | No rule in `Error` | The failing set changes | Scope, failure id, fingerprint | Foundation fixed the first-rule bug. `execErrState` is configuration, not runtime health. Adapter: runtime rule health within the existing execution-error scope. |

## Immutable executions and evolving incidents

Completed CI executions are immutable for one failure id: re-fetching the same run attempt cannot produce new evidence. They keep
`refreshPolicy: 'immutable'` and are collected once per cached failure.

Operational alerts and ongoing issues can change while the occurrence id stays stable. They opt into `refreshPolicy: 'evolving'`.
The manager refreshes at most once per `DiagnosticLimits.evolvingRefreshMs` (default two minutes, minimum 30 seconds), keeps the
last evidence visible while the refresh runs, and backs off after a failed refresh. The failure id does not change. A changed
evidence fingerprint invalidates the cached analysis and stale handoff analysis; an unchanged fingerprint reuses the cached
analysis without another inference.

This is a bounded refresh, not incident history: the manager keeps one current envelope per observer and still evicts at the
30-minute TTL or the 25-entry cache limit.

## Conservative policies for weak identities

When a provider cannot expose a reliable occurrence id:

- Prefer an explicit event, violation, alert or build id from the response.
- Otherwise use a deterministic composite of the provider's own immutable fields (for example CCTray `name_lastBuildTime`).
- Do not include the poll time, response position, message text or first-array-element position in the identity.
- Mark the limitation in the adapter spec and add a fixture where the underlying occurrence changes but the message does not.
- Keep the failure id stable until the provider reports a real resolution or a different occurrence.
