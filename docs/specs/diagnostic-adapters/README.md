# Diagnostic adapter workstreams

This directory contains the implementation specifications and support matrix for the integrations that gain diagnostic
evidence after Phase 4.1.0. The foundation is specified in
[0005-universal-diagnostics-foundation.md](../0005-universal-diagnostics-foundation.md); the failure identity matrix is in
[failure-identity-matrix.md](failure-identity-matrix.md); the adapter security checklist is in
[security-checklist.md](security-checklist.md).

These specifications are documentation research, not live API validation. Each records its verification date, unresolved
points and the prerequisites for a future live run.

## Implementation status

See [support-matrix.md](support-matrix.md) for implemented, tested, live-validated and gated capabilities.

## Packages

| Package | Sources | Work package |
| --- | --- | --- |
| 4.1.1 | Azure DevOps, Bitbucket Pipelines, CCTray | [work-package-4.1.1.md](work-package-4.1.1.md) |
| 4.1.2 | Sentry, Graylog | [work-package-4.1.2.md](work-package-4.1.2.md) |
| 4.1.3 | Datadog, Grafana, New Relic, Opsgenie | [work-package-4.1.3.md](work-package-4.1.3.md) |

## Ownership boundaries

The foundation owns the shared contracts. Adapter packages must not change them without a new ADR:

| Area | Files | Rule |
| --- | --- | --- |
| Evidence contract | `src/types/Diagnostics.ts`, `src/core/diagnostics/{normalize,metadata,collection,excerpt}.ts` | Foundation-owned. Extend only with an ADR. |
| Eligibility and context | `src/core/intelligence/{evidence-policy,context-assembler,prompt,fingerprint}.ts` | Foundation-owned. No per-provider prompt or pipeline. |
| Lifecycle | `src/core/diagnostics/evidence-manager.ts` | Foundation-owned. Adapters declare `refreshPolicy`; they do not schedule. |
| Handoff and presentation | `src/core/handoff.ts`, `src/core/presentation/radiator.ts`, `src/mainview/components/Diagnostics/**` | Foundation-owned. Adapters add labels only when a new category is approved. |
| Source extension | `src/extensions/<source>/**` | Owned by exactly one adapter package. |
| Registration maps | `src/extensions/observerBuiderMap.ts`, `observersComponentBuilderMap.tsx`, `observersTitleBuilderMap.ts`, `observersfromLinkParser.ts` | One entry per adapter. Rebase before review; do not reformat the file. |
| Capability marker | `src/mainview/components/radiator/integration.ts` | Add one `CAPABILITIES` entry (`identity` or `detailed`). `detailed` is required for the "Detailed diagnosis" badge; 4.1.3 providers stay off until live validation. |
| Mock runtime | `src/mainview/runtime/mock.ts`, `mock.test.ts`, `e2e/**` | Add scenarios; do not reorder existing scenarios. |
| Translations | `src/assets/translations/en.json`, `es.json` | Add keys to both files in the same commit. |
| Evaluation fixtures | `fixtures/ai-eval/**`, `scripts/evals/run.ts` | Provider-specific fixtures in a new group; shared contract fixtures stay shared. |
| Documentation | `docs/specs/diagnostic-adapters/<source>.md` | Owned by the adapter package. |

## Shared files that will conflict

The following files are edited by every adapter and must be changed surgically:

- observer builder map;
- observer component/title/link-parser maps;
- capability marker;
- mock scenario registry and mock test scenario list;
- English and Spanish translation JSON;
- `AGENTS.md` mock-scenario list;
- `docs/product/RELEASE_NOTES.md` known limitations (foundation owner only).

Use one worktree per package. Rebase on the foundation merge before opening the pull request. Never edit another package's
source directory.

## Adapter checklist

1. Read the provider specification and the security checklist.
2. Reuse `collection.ts` for bounded reads, deadlines and safe URLs; keep endpoints and parsing local.
3. Implement a provider with an explicit `refreshPolicy`.
4. Return stable occurrence identity in `State.error.id` and `FailureReference.failureId`.
5. Map only allowlisted fields; never serialize a complete API response.
6. Normalize through the core; do not pre-truncate raw responses into unbounded strings.
7. Add unit tests, provider fixtures, an evaluation fixture and a mock scenario.
8. Update the capability marker only after the adapter passes validation.
9. Run `bun run check`, `bun run test:e2e`, `bun run test:evals:mock` and `bun run audit`.
10. Record live-validation prerequisites and residual risk.
