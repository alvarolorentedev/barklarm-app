# Development

## Prerequisites

| Tool                   | Version                            | Needed for              |
| ---------------------- | ---------------------------------- | ----------------------- |
| [Bun](https://bun.sh/) | 1.4.5 (see `bun.lock`)             | Everything              |
| Rust                   | 1.90+ (see `src-tauri/Cargo.toml`) | Native app, Rust checks |
| Platform Tauri deps    | see below                          | Native build/run        |

Linux native packages:
`libgtk-3-dev libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev patchelf libssl-dev`. macOS needs Xcode
command line tools. Windows needs the Rust MSVC toolchain and WebView2.

Browser development, unit tests, the mock runtime and Playwright require **none** of the native dependencies,
credentials or external services.

## Install and run

```sh
bun install --frozen-lockfile
bun run dev        # native Tauri app
bun run dev:mock   # browser app with deterministic data
```

`bun run dev` starts Vite on `127.0.0.1:1420` and then the Tauri shell. The window starts hidden; click the Barklarm
menu-bar icon to open the tray overlay.

For managed inference, stage the pinned runtime once per target:

```sh
bun run sidecar:fetch
```

The script downloads the pinned llama.cpp build, verifies its SHA-256 and places the binary, shared libraries and
licenses under `src-tauri/binaries/` (gitignored). Standard TypeScript, browser and deterministic evaluation work does
not need it.

```sh
bun run sidecar:smoke          # binary availability only
bun run sidecar:smoke:runtime  # opt-in: model hash, loopback, auth, structured inference, validation, cleanup
bun run test:evals:mock        # deterministic production-pipeline evaluation
bun run test:evals:local       # explicit real-model evaluation; never standard CI
```

`sidecar:smoke:runtime` requires the pinned model in the app data directory or `BARKLARM_MODEL_PATH`. It is not part of
`bun run check`.

### Plain renderer debugging

`bun run dev:renderer` serves the renderer without Tauri. The runtime facade will try the desktop runtime and fail
initialization; that is expected. Use `bun run dev:mock` for a usable browser app.

## Mock runtime

`bun run dev:mock` runs Vite in `mock` mode. The facade in `src/mainview/rpc-client.ts` selects
`src/mainview/runtime/mock.ts` only when `import.meta.env.DEV` is true and `MODE === 'mock'`.

Select a scenario with a query parameter:

| Scenario            | Purpose                                             |
| ------------------- | --------------------------------------------------- |
| `empty`             | No observers, empty-state and add-observer flows    |
| `healthy`           | Three successful observers                          |
| `failed-builds`     | One failed build beside a healthy one               |
| `running-builds`    | Observers in `CHECKING`                             |
| `unavailable`       | Reached/misconfigured integrations (`NA`)           |
| `multiple-failures` | Three simultaneous failures with distinct event IDs |
| `persistence`       | Healthy config suited to edit/reload checks         |
| `browser-duplicates` | Two Chromium installations with the same name and distinct paths |
| `diagnostics-complete`    | Failed GitHub workflow with complete evidence                    |
| `diagnostics-partial`     | Partial evidence with an inaccessible log and truncation         |
| `diagnostics-unavailable` | Deleted/inaccessible workflow run with no usable evidence        |
| `diagnostics-multiple`    | Two failed workflows with independent evidence                   |
| `diagnostics-unsupported` | Failed Sentry observer, diagnostics enabled but unsupported      |
| `diagnostics-disabled`    | Failed workflow while diagnostics are off; enabling reveals them |
| `diagnostics-collecting`  | Collection in progress, then available                           |
| `diagnostics-secrets`     | Synthetic credential-like content already shown as redacted      |
| `diagnostics-application-exception` | Sentry-style exception and stack evidence                |
| `diagnostics-metric-alert` | Datadog-style metric alert evidence                             |
| `diagnostics-azure-devops` | Azure build, task error and partial timeline                   |
| `diagnostics-bitbucket`   | Bitbucket failed step and bounded log                            |
| `diagnostics-cctray`      | Identity-only failed CCTray projects                             |
| `diagnostics-sentry-exception` | Sentry issue, exception, stack and release                  |
| `diagnostics-graylog-alert` | Graylog alert, condition and bounded messages                  |
| `diagnostics-datadog-group` | Datadog monitor, group and event context                       |
| `diagnostics-grafana-rule-error` | Grafana runtime rule execution error                      |
| `diagnostics-opsgenie-alert` | Opsgenie alert, priority, source and activity                 |
| `intelligence-disabled`   | Failed build with intelligence disabled                          |
| `intelligence-model-missing` | Built-in mode selected without an installed model             |
| `intelligence-downloading` | Model download progress                                         |
| `intelligence-download-failed` | Failed model download                                       |
| `intelligence-ready`      | Verified model and ready runtime                                |
| `intelligence-runtime-starting` | Runtime starting                                           |
| `intelligence-analyzing`  | Queued/analyzing analysis, then available                       |
| `intelligence-complete`   | Validated diagnosis with citations and recommendations          |
| `intelligence-insufficient` | No usable evidence for a diagnosis                            |
| `intelligence-invalid-response` | Model output rejected by validation                        |
| `intelligence-provider-unavailable` | Custom provider unreachable                            |
| `intelligence-remote-consent` | Remote destination awaiting consent                         |
| `intelligence-unsupported-hardware` | Managed runtime unsupported on this profile          |
| `radiator-mixed`          | Healthy, failed, muted, checking and unavailable sources for the radiator |
| `tray-long-names`         | Long CCTray names and URL-like strings for tray overflow regression checks  |
| `radiator-resolving`      | A failure resolves during inspection; stale diagnosis must disappear        |
| `handoff-injection`       | Evidence with synthetic malicious instructions                              |
| `handoff-clipboard-failure` | Clipboard write denied; preview remains selectable                        |
| `intelligence-recovery`   | Failed analysis recovers after an explicit retry                            |

Examples:

```text
http://127.0.0.1:1420/?scenario=failed-builds
http://127.0.0.1:1420/?scenario=diagnostics-complete&reset=1
http://127.0.0.1:1420/?scenario=persistence&reset=1
```

Diagnostic scenarios enable the opt-in setting in their seeded config, except `diagnostics-disabled`. Expand the failed
observer row to inspect the evidence panel. None of these scenarios make network requests.

### Routes and tray mock

The full window opens on `/radiator` and also exposes `/radiator/observer/:id`, `/observers` and `/settings`.
`/general` redirects to `/settings`. The dedicated tray window renders `/tray`, `/tray/observer/:id` and
`/tray/handoff/:id`.

In the browser mock the tray window is reachable directly with `window=tray`; native window sizing, the RPC bridge
and tray clicks are not simulated:

```text
http://127.0.0.1:1420/?window=tray&scenario=radiator-mixed&reset=1#/tray
http://127.0.0.1:1420/?window=tray&scenario=radiator-mixed&reset=1#/tray/observer/mock-mixed-ci
http://127.0.0.1:1420/?window=tray&scenario=radiator-mixed&reset=1#/tray/handoff/mock-mixed-ci
```

In the native app, clicking the menu-bar icon toggles the dedicated `tray` window. The `main` window stays separate
and decorated; it owns polling, evidence, analysis, notifications and the tray icon. The tray reads that state through
an allowlisted local RPC bridge and never creates a second manager. Tray activation is handled in Rust rather than the
renderer, so a hung or suspended main renderer cannot swallow clicks; right-click restores `main`, and a left
double-click does so on Windows. There is no second right-click menu design on macOS/Windows. Linux keeps a minimal
native menu fallback because Tauri cannot emit tray click events there.

On macOS, `alwaysOnTop` only raises the window level. The tray window is converted to an `NSPanel` at startup with
`tauri-nspanel`, because AppKit only allows a panel above another app's full-screen Space. The panel is non-activating,
joins all Spaces with `FullScreenAuxiliary`, and uses the status window level; `alwaysOnTop` still covers Windows/Linux.

Keep `dragDropEnabled: false` on both Tauri windows. The Observers page adds a source by dropping a link and uses HTML5
drag and drop; Tauri's native handler consumes the drop and no native listener is registered.

The tray icon uses the fixed `barklarm-tray` id so a dev page reload replaces it instead of leaving duplicate menu-bar
icons. External links opened from the tray are proxied to the main client, so the configured browser selection and its
fallback behavior remain authoritative.

### Visual capture

`bun run dev:mock` must already be running. Capture synthetic screenshots with:

```sh
bun run capture:phase3
```

The script uses the default window sizes and writes under `docs/media/phase3/`. It never uses real data.

- `reset=1` clears only that scenario's key and reseeds it.
- Without `reset`, edits survive reloads.
- Storage key: `barklarm.mock.v1.<scenario>` in browser `localStorage`.
- Import/export return `false`; native dialogs are not simulated.
- Mock states are derived from the stored observers, so adding, removing or renaming an observer is reflected
  deterministically.
- Scenarios live in `src/mainview/runtime/mock.ts`; add one there and extend `src/mainview/runtime/mock.test.ts`.
- Diagnostic evidence and intelligence are collected/served by the desktop runtime only; the mock serves deterministic
  envelopes and analysis snapshots and never imports Tauri, downloads models, spawns processes or performs inference.

### Production isolation

Mock code is behind a compile-time guard and loaded by dynamic import. `bun run build:renderer` must not contain its
marker. `bun run check` runs `scripts/check-mock-isolation.mjs` after the build and fails if the marker leaked.

## Browser automation

Playwright is configured in `playwright.config.ts` and starts `bun run dev:mock` itself when no server is running.

```sh
bun run test:e2e                 # headless, chromium
bun run test:e2e -- --headed     # watch it
bun run test:e2e -- e2e/status.spec.ts
```

Failures keep a screenshot, trace and error context under `test-results/`. Open a trace with
`bunx playwright show-trace test-results/<test>/trace.zip`. The HTML report is in `playwright-report/`. Both are
gitignored.

For an agent-driven inspection session, start `bun run dev:mock` in the background and open the scenario URL in the
available browser automation tool. Prefer visible text, roles and labels over CSS classes, except for the stable
`.status-pill.*`, `.observer-name-text` and `.status-row` hooks used by existing tests.

Tests are deterministic: no live integrations, fixed `en-US` locale, no arbitrary sleeps. Use `expect.poll` for storage
and `expect(locator)` auto-waiting for UI.

## Quality commands

```sh
bun run check          # format + lint + tsc + coverage + renderer build + mock isolation
bun run test           # unit/component
bun run test:cov       # coverage gates
bun run format:check
bun run lint:check
bun run tsc:check
```

Individual commands exist so a failure can be debugged without the full gate. Never weaken the gate to get a green run.

## Native checks

```sh
bun run rust:fmt
bun run rust:clippy
bun run rust:test
```

These need a Rust toolchain. Clippy is a separate rustup component:

```sh
rustup component add clippy
```

`cargo test` currently covers the config store; clippy compiles the Tauri crate. Linux needs the native packages listed
above. If the environment cannot run a check, state the limitation and the exact command to run elsewhere.

## Dependency audit

```sh
bun run audit   # production dependencies, high/critical
```

CI runs `bun audit --production --audit-level=high`. Dev-only advisories are reviewed but do not block releases; see
[SECURITY.md](SECURITY.md) for the current accepted set.

## Production logs

Release builds write local diagnostics only; nothing is uploaded. Logging is limited to explicit `barklarm.*` targets,
so third-party dependencies cannot write into the retained files. Records contain fixed event names, operation
categories and timings, never observer names, URLs, credentials, tooltips, provider responses or raw exception messages.

The log directory uses the Tauri application log directory. On Windows it is:

```text
%LOCALAPPDATA%\dev.barklarm.app\logs
```

The active file is `barklarm.log`; rotated files use the same name with a suffix. The active file plus two archived
files (about 1 MB each) are retained. Users can paste the path into File Explorer and attach the `barklarm*.log` files
when reporting an issue. Log files may still reveal timing and application activity, so review them before sharing
publicly.

## Known debt

These are tracked, not silently ignored:

- TypeScript is pinned to 4.5 with `strict` disabled; raising it needs a dedicated change.
- The renderer has two i18n helpers (`src/core/i18n.ts` initialized by the desktop runtime and
  `src/mainview/i18n.ts` reading `navigator.language`). They share the same translation files; unify
  them in a dedicated task.
- The CSP is set but not interactively validated on every release target; the HTTP capability still allows any HTTP(S)
  host for user-configured integrations. Both are documented in [SECURITY.md](SECURITY.md).
- Managed runtime execution is verified locally on macOS arm64 only; other targets require native CI/human smoke tests.
- Native notification click routing is unchanged. The tray overlay (macOS/Windows) and native menu fallback (Linux) are
  the supported paths to a failure detail; richer notification actions remain Phase 4 work.
- Native macOS tray toggle, tray detail and tray-to-main navigation have been inspected, but clipboard write,
  focus/blur, full-screen panel behaviour and other platforms remain unqualified. They are implemented and covered by
  Rust placement tests and browser tests; do not cite the mock as proof of native behaviour.
- The native build warns that the bundle identifier ends in `.app`; changing it would break update
  identity and needs a migration decision.
- `.codeclimate.yml` still references an old renderer path and ESLint 6 and is not used by CI.
- macOS release builds are signed and notarized in CI; Windows and Linux release builds remain unsigned. Windows builds
  are also not notarized.

## Troubleshooting

| Symptom                                                      | Cause / action                                    |
| ------------------------------------------------------------ | ------------------------------------------------- |
| Port 1420 already in use                                     | Vite uses `strictPort`; stop the other dev server |
| Renderer renders but observers never load in a plain browser | Expected without mock mode; use `dev:mock`        |
| `cargo-clippy` not installed                                 | `rustup component add clippy`                     |
| Playwright browser missing                                   | `bunx playwright install --with-deps chromium`    |
| Native build fails on Linux                                  | Install the Tauri packages above                  |
| Mock changes do not appear                                   | Check the `?scenario=` name and use `reset=1`     |
