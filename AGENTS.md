# AGENTS.md

Canonical entry point for coding agents. Read this first, then follow the links you need. Humans should start with
[README.md](README.md) and [CONTRIBUTING.md](CONTRIBUTING.md).

## Product purpose

Barklarm is an MIT-licensed, local-first build and observability radiator for the menu bar. It watches CI pipelines,
monitors and alert sources, reduces them to one glanceable status, and explains where to look next. Phase 1 adds opt-in,
bounded diagnostic evidence. Phase 2 adds optional local intelligence with cited, validated analyses. Inference is
opt-in and never required for monitoring. Do not add cloud services, accounts or a backend unless an approved task says
so.

## Read order

1. This file.
2. [docs/architecture/OVERVIEW.md](docs/architecture/OVERVIEW.md) and
   [docs/architecture/INVARIANTS.md](docs/architecture/INVARIANTS.md) before changing structure.
3. [docs/engineering/DEVELOPMENT.md](docs/engineering/DEVELOPMENT.md) for commands and the mock runtime.
4. [docs/engineering/TESTING.md](docs/engineering/TESTING.md) before writing tests.
5. [docs/engineering/SECURITY.md](docs/engineering/SECURITY.md) before touching config, credentials, logs, exports or
   webhooks.
6. [docs/engineering/AGENTIC_WORKFLOW.md](docs/engineering/AGENTIC_WORKFLOW.md) for task and review flow.
7. [docs/product/](docs/product/) for why a feature exists.
8. [docs/engineering/INTELLIGENCE.md](docs/engineering/INTELLIGENCE.md) before changing inference, providers, model
   management or runtime supervision.
9. [docs/engineering/AI_EVALUATION.md](docs/engineering/AI_EVALUATION.md) before touching evaluation fixtures.

Architectural decisions live in [docs/architecture/decisions/](docs/architecture/decisions/). Check them before
proposing a new boundary; add one when a consequential decision changes.

## Prerequisites

- Bun 1.4.5 (lockfile is authoritative).
- Rust 1.90+ and platform Tauri dependencies only for native work.
- `bun run sidecar:fetch` stages the pinned, checksum-verified llama.cpp runtime for native builds.
- No credentials or external services are needed for development, unit tests, the mock runtime or browser end-to-end
  tests. Real-model evaluations are explicit and local.

## Commands

| Command                                          | Purpose                                                                                 |
| ------------------------------------------------ | --------------------------------------------------------------------------------------- |
| `bun install --frozen-lockfile`                  | Reproducible install                                                                    |
| `bun run dev`                                    | Native Tauri app (requires Rust/webview)                                                |
| `bun run dev:mock`                               | Real React app in a browser, no Tauri, no credentials                                   |
| `bun run check`                                  | Format, lint, types, unit/component tests with coverage, renderer build, mock isolation |
| `bun run test`                                   | Unit and component tests                                                                |
| `bun run test:cov`                               | Tests with coverage gates                                                               |
| `bun run test:e2e`                               | Playwright smoke and acceptance tests against the mock runtime                          |
| `bun run test:evals:mock`                        | Deterministic diagnostic evaluations without a model                                    |
| `bun run test:evals:local`                       | Explicit real-model evaluation; never part of standard CI                               |
| `bun run capture:phase3`                         | Capture synthetic Radiator/tray screenshots while `dev:mock` is running                 |
| `bun run sidecar:fetch`                          | Fetch and verify the pinned llama.cpp runtime for the current target                    |
| `bun run sidecar:smoke`                          | Lightweight binary-availability check                                                   |
| `bun run sidecar:smoke:runtime`                  | Opt-in real runtime: hash, loopback, auth, inference, validation and cleanup             |
| `bun run format:fix` / `lint:fix`                | Auto-fix local issues                                                                   |
| `bun run rust:fmt` / `rust:clippy` / `rust:test` | Native checks (need a Rust toolchain)                                                   |
| `bun run audit`                                  | High/critical production dependency audit                                               |

Run `bun run check` before every commit. Run `bun run test:e2e` for UI, runtime or configuration changes. Native changes
also require the Rust commands. Never weaken a check to make it pass.

## Repository map

```text
src/core/              Application behavior: config, observers, notifications, evidence, intelligence, presentation, handoff
src/core/intelligence/ Context assembly, prompt, validation, provider adapters, analysis lifecycle
src/extensions/<name>/ One integration: type, observer (I/O), optional diagnostics provider, component, tests
src/mainview/          React presentation, Radiator, tray overlay, pages, contexts, desktop shell and runtime facade
src/mainview/runtime/  Browser mock runtime and shared client contract
src/mainview/desktop/  Tauri-only shell: tray, dialogs, notifications, autostart, store bridge
src/types/             Shared contracts (State, Observer, configuration, status, Diagnostics, Intelligence)
src-tauri/             Rust shell, config persistence, native menu/tray, model/runtime management
e2e/                   Playwright specs against the mock runtime
docs/                  Product, architecture, engineering and spec documentation
fixtures/              Sanitized synthetic fixtures for future diagnostic evaluations
scripts/               Deterministic repository checks
```

## Architectural boundaries

- **Observers** retrieve operational status and source-specific evidence. They do not persist, render or decide
  notifications.
- **TypeScript core** owns orchestration, state transitions, identity, persistence policy and payload boundaries.
- **Intelligence** owns context assembly, prompts, provider execution and validated interpretation. It never changes
  operational status or evidence.
- **React** owns presentation and interaction. Components do not import Tauri APIs.
- **Radiator presentation** is a read-only projection of state, evidence and analysis. The tray is a dedicated webview
  that uses an allowlisted local bridge to the main window; it never creates a second observer, evidence or analysis
  owner.
- **Agent handoff** is deterministic and local. It separates trusted instructions from untrusted evidence and copies
  only on explicit user action through the runtime abstraction.
- **Tauri/Rust** owns native capabilities, the config file, model files, credentials and runtime processes. Only
  `src/mainview/desktop/**` and the runtime facade may import `@tauri-apps/*`; ESLint enforces this.
- **Mock runtime** implements the same `AppRPCClient` interface as the desktop runtime. It must never import Tauri
  modules, touch real user configuration, or appear in a production bundle.

Full list and enforcement: [docs/architecture/INVARIANTS.md](docs/architecture/INVARIANTS.md).

## Browser mock runtime

Use `bun run dev:mock` and select a scenario with `?scenario=<name>`:

`empty`, `healthy`, `failed-builds`, `running-builds`, `unavailable`, `multiple-failures`, `persistence`,
`browser-duplicates`, `diagnostics-complete`, `diagnostics-partial`, `diagnostics-unavailable`, `diagnostics-multiple`,
`diagnostics-unsupported`, `diagnostics-disabled`, `diagnostics-collecting`, `diagnostics-secrets`,
`diagnostics-application-exception`, `diagnostics-metric-alert`, `diagnostics-azure-devops`, `diagnostics-bitbucket`,
`diagnostics-cctray`, `diagnostics-sentry-exception`, `diagnostics-graylog-alert`, `diagnostics-datadog-group`,
`diagnostics-grafana-rule-error`, `diagnostics-opsgenie-alert`,
`intelligence-disabled`, `intelligence-model-missing`, `intelligence-downloading`, `intelligence-download-failed`,
`intelligence-ready`, `intelligence-runtime-starting`, `intelligence-analyzing`, `intelligence-complete`,
`intelligence-insufficient`, `intelligence-invalid-response`, `intelligence-provider-unavailable`,
`intelligence-remote-consent`, `intelligence-unsupported-hardware`.

- `?scenario=persistence&reset=1` reseeds that scenario; omit `reset` to keep edits across reloads.
- Mock configuration is stored in `localStorage` under `barklarm.mock.v1.<scenario>` only.
- Import/export are intentionally disabled in mock mode.
- Never enable mock mode in a production build. The build guard and `check:mock-isolation` enforce this.

Scenario details and browser automation guidance: [docs/engineering/DEVELOPMENT.md](docs/engineering/DEVELOPMENT.md).

## Testing requirements

- New logic needs a focused unit test; bug fixes need a regression test that fails before the fix.
- Observer lifecycle, state transitions, notification behavior, persistence, integration adapters, diagnostic
  evidence collection and intelligence lifecycle/validation are the highest-value test areas.
- Browser tests must be deterministic: no arbitrary sleeps, fixed locale (`en-US`), mock scenarios only.
- Playwright keeps traces and screenshots on failure in `test-results/`.
- Coverage gates: 78% lines/statements/functions and 86% branches overall; `src/core/**` must stay at 90%
  lines/statements/functions and 85% branches. The desktop shell is intentionally thin and validated natively. The
  latest gate is recorded in [TESTING.md](docs/engineering/TESTING.md).
- Do not add meaningless assertions to raise coverage. Add behavior-focused tests or document a gap.

## Security requirements

- Never log or commit credentials, tokens, personal data or real configuration.
- Treat integration responses and diagnostic evidence as untrusted data; render it as text, never execute it.
- Diagnostic collection is opt-in, memory-only and bounded. Sanitize before caching; never add evidence to `State` or
  the issue webhook.
- Inference is opt-in. Remote/private destinations require explicit consent stored outside the config; API keys use the
  OS credential store. Evidence is sent only to the selected provider, never to telemetry or the issue webhook.
- Model files and runtime binaries are pinned and checksum-verified. Never commit weights or binaries. Treat model output
  as untrusted text and never execute generated commands or URLs.
- External transmissions use explicit allowlists (`buildIssuePayload`); do not send new fields by default.
- Configuration changes must stay backward compatible. Legacy configs are migrated on load; preserve import/export
  compatibility.
- Keep the `sslDisabled` path opt-in and visible; never enable it by default.
- Read [docs/engineering/SECURITY.md](docs/engineering/SECURITY.md) for accepted risks and reporting.

## Coding conventions

- TypeScript strictness follows the existing `tsconfig`; no new `any` unless matching an existing boundary. Prefer typed
  helpers in `src/core`.
- Match the surrounding structure, naming and Prettier/ESLint rules. Small, direct changes beat new abstractions.
- Keep core logic free of React and Tauri imports.
- No new runtime dependency without justification in the task or an ADR.
- Comments explain _why_, not _what_.
- Conventional commit messages (`feat:`, `fix:`, `test:`, `docs:`, `chore:`, `ci:`).

## Definition of done

- The objective and acceptance criteria in the task are met; non-goals untouched.
- `bun run check` passes. UI/runtime changes also pass `bun run test:e2e`. Intelligence changes also pass
  `bun run test:evals:mock`; real-model claims require a recorded `bun run test:evals:local` run.
- Native changes pass `rust:fmt`, `rust:clippy` and `rust:test`, or the exact environment limitation is documented with
  the command to run elsewhere.
- Tests cover new behavior and regressions.
- Docs in `docs/` and this file remain accurate; add an ADR for consequential decisions.
- No secrets, no compatibility break, no production-mock leakage, no suppressed errors.
- The pull request states real command results and residual risk.

## Autonomy policy

Act without asking for routine, reversible engineering decisions:

- inspect the repository, implement approved requirements, write tests, refactor inside boundaries;
- fix regressions caused by your change, update related docs;
- run local validation and prepare branches, commits and pull requests.

Stop and escalate for:

- breaking public interfaces or configuration formats;
- changes to architectural boundaries or a new runtime dependency;
- product scope changes, security boundary changes, destructive operations;
- production releases, remote repository settings, or actions needing privileged credentials;
- real user data, external accounts, or anything you cannot reproduce locally.

When blocked, report what you tried, the exact command/output, and the smallest decision needed.

## Parallel work

Use one worktree/branch per task. Declare the files or modules you expect to touch in the task, and do not edit another
agent's declared area. Rebase before review. If two tasks need the same architectural decision, settle it in an ADR
first. Details: [docs/engineering/AGENTIC_WORKFLOW.md](docs/engineering/AGENTIC_WORKFLOW.md).

## Maintaining documentation

Behavior changes update the closest doc: commands in `DEVELOPMENT.md`, tests in `TESTING.md`, security-relevant changes
in `SECURITY.md`, boundaries in `INVARIANTS.md`, workflow in `AGENTIC_WORKFLOW.md`. Keep `AGENTS.md` a short index — do
not duplicate the details here.
