# Release notes

## Barklarm 4.1.2 — macOS built-in AI startup

- Fixed a packaging error that prevented built-in AI from starting in signed macOS builds. After upgrading, Barklarm
  can reuse the verified model you already downloaded.

## Barklarm 4.1.1

- Corrected CCTray status precedence for failed, exceptional, active and healthy projects, including wildcard and
  global project aggregates.
- Settings distinguish duplicate browser installations and show a compact path hint with a full-path tooltip.

## Barklarm 4.1.0 — From a failure to an investigation

**December 1, 2026** ·
[Download 4.1.0](https://github.com/alvarolorentedev/barklarm-app/releases/tag/v4.1.0) ·
[Compare with 4.0.3](https://github.com/alvarolorentedev/barklarm-app/compare/v4.0.3...v4.1.0)

Barklarm 4.1 brings CI failures, application exceptions and infrastructure signals into the same investigation workflow.
Open a failed source to see what happened, inspect the evidence available for that occurrence, read an optional cited
explanation when the evidence is sufficient, or copy context for the coding agent you already use.

### Evidence across CI, applications and infrastructure

- **CI.** GitHub Actions, Azure DevOps and Bitbucket Pipelines can provide detailed execution evidence such as failed
  steps, timeline records and bounded logs. CCTray supplies build identity and status for handoff.
- **Applications and infrastructure.** Sentry can surface exceptions and stack frames. Graylog 4.x legacy alerts can
  supply alert, condition and log context with a valid stream ID. Datadog monitor and Grafana runtime-rule diagnostics
  are implemented pending live qualification, as is limited Opsgenie alert evidence. New Relic remains monitoring only.
  Graylog 5.x+ event diagnostics remain deferred.
- **Evolving failures.** A completed run is tied to its exact occurrence. For supported issues, alerts and rule errors
  that evolve while open, Barklarm can refresh evidence for the same occurrence. You can also choose **Collect again**.
  A changed evidence revision invalidates stale analysis. With intelligence enabled, Barklarm queues eligible updated
  evidence for analysis. Evidence and analysis are bounded and held in memory.
- **Agent handoff.** Preview and copy a prompt from any supported failure with usable evidence, including CCTray.
  Validated analysis can be included when available. Choose where to paste the prompt after reviewing it.

Diagnostic depth depends on source data, permissions and supported versions. Collection and AI are separate opt-ins. The
built-in model runs on your computer after an explicit download. A custom OpenAI-compatible provider is also available.
See the
[support matrix for the published tag](https://github.com/alvarolorentedev/barklarm-app/blob/v4.1.0/docs/specs/diagnostic-adapters/support-matrix.md)
and [diagnostics guide](https://www.barklarm.com/docs/diagnostics).

### Upgrade and validation

Install the new build over your existing version, or upgrade the Homebrew cask on macOS. Installers are published for
Apple Silicon and Intel macOS, Windows x64, and Linux x64 and arm64. macOS packages are signed and notarized. Windows
and Linux packages are unsigned. The tagged
[release workflow](https://github.com/alvarolorentedev/barklarm-app/actions/runs/46600236674) completed.

The adapter record covers synthetic fixtures, deterministic evaluations and browser journeys. Live provider API
validation remains outstanding. The recorded native managed-inference qualification covers macOS arm64. See the
[runtime/platform matrix](../evaluations/0002-runtime-platform-matrix.md) for what has been exercised.

## Barklarm 4.0.3 — The radiator for the AI age

**Published: 4.0.3** · [Download](https://github.com/alvarolorentedev/barklarm-app/releases/tag/v4.0.3) ·
[Compare with 3.0.0](https://github.com/alvarolorentedev/barklarm-app/compare/v3.0.0...v4.0.3)

Barklarm 4 turns the tray into an intelligent radiator. It still tells you what is broken at a glance, but now it can
also show the evidence behind a supported failure, explain the likely cause with citations, recommend what to check next
and prepare a prompt for your coding agent.

Everything remains local-first and optional: traditional monitoring works without diagnostics, a model or inference.

### A radiator that tells you where to look

The full app now opens on the Radiator: healthy, failed, checking and unavailable counts plus one row per source. The
dedicated tray window uses the same operational state, so the compact view and the main window agree without opening ten
tabs.

- A failed source opens a focused investigation instead of another dashboard.
- Observed facts, AI hypotheses and recommendations stay visually distinct.
- AI never changes operational status, tray colours, notifications or the issue webhook.
- Resolved failures clear stale evidence and analysis instead of leaving an old diagnosis behind.

### Evidence for supported failures

GitHub Actions is the first source with detailed diagnostic evidence — disabled by default and opt-in per user.

Barklarm can retrieve the exact failed run attempt, failed jobs, failed steps and bounded error/log excerpts. Missing
logs, truncation, rejected redirects and other limitations are shown as part of the evidence rather than hidden.

Evidence is memory-only and never becomes part of operational state, notifications, configuration exports or the issue
webhook. Pattern-based redaction reduces risk, but it cannot guarantee that every secret or incidental personal detail
is removed.

Detailed diagnosis is currently GitHub Actions-only. Other integrations still provide traditional status monitoring and
their source failure message.

### Built-in local AI and verified model downloads

Built-in local AI is the recommended intelligence mode:

- Barklarm runs a managed llama.cpp runtime on a local loopback service.
- The small default Qwen3 model is not bundled. Barklarm downloads it only after an explicit action and verifies its
  size, checksum and GGUF header before activation.
- Inference stays local to the managed runtime and does not require an API key or account.
- The model is roughly 1.1 GB and requires at least 8 GB RAM; 16 GB is recommended.

Intelligence is disabled by default, and enabling it does not silently enable diagnostic collection. Both are separate
opt-ins.

### Cited explanations, recommendations and uncertainty

Analyses are built from bounded diagnostic evidence and validated before display:

- Findings, likely causes and recommendations must cite evidence that was actually supplied to the model.
- The interface separates supported causes from hypotheses and labels the recommended next action.
- Barklarm says when evidence is insufficient instead of asking the model to guess.
- Malformed schemas, unknown citations, credential-like output and recognised destructive commands are rejected.
- Model output is text only. Barklarm never executes generated commands or opens generated URLs.

A valid citation shows that the evidence was supplied; it does not prove that the conclusion is correct. Review the
analysis before acting.

### Coding-agent prompt handoff

When a supported failure has usable evidence, Barklarm can prepare a deterministic prompt for the coding agent you
already use.

The preview separates trusted instructions from untrusted evidence and can include the current validated analysis. It
excludes configuration, credentials, provider keys, runtime tokens and unrelated sources. Copying is an explicit action
through a write-only clipboard permission; Barklarm does not launch an agent or transmit the prompt itself.

Handoff still works with evidence alone when AI is disabled or unavailable.

### A better tray experience

- A dedicated, compact tray window replaces the old resized main window.
- The tray shows health counts and observer rows; failure detail adds diagnosis, next action, source/issue actions and
  agent handoff.
- macOS 4.0.3 adds an NSPanel-based tray window intended to stay above other windows and join full-screen Spaces.
- Linux keeps a native tray menu because Tauri does not provide tray-click events there.
- Browser selection and live tray status tooltips make the everyday loop more predictable.

### Custom inference providers

Choose a custom OpenAI-compatible endpoint when you do not want the managed model:

- One endpoint and model run at a time, local or remote.
- Loopback endpoints may use HTTP; private and remote endpoints require HTTPS.
- Private and remote destinations require explicit consent. Changing the destination or model invalidates approval.
- Optional API keys use the OS credential store, not the imported configuration.
- Connectivity tests never include diagnostic evidence.

llama.cpp is the tested custom server. LM Studio and similar OpenAI-compatible servers are expected targets, not a
universal compatibility guarantee. There is no streaming, tool calling or universal tokenizer endpoint.

Barklarm cannot guarantee an external provider's privacy. A localhost provider is externally managed and may forward
data elsewhere.

### Better everyday monitoring

- CCTray can now monitor every project in a feed or use wildcards; the observer reports the worst matched status.
- Stable observer identities keep state, notifications and evidence attached to the right source when aliases or order
  change.
- A new source-specific failure can notify while an observer is already failed.
- Browser selection, English/Spanish presentation and light/dark layouts are available throughout the app.
- Development and production launches start hidden in the tray; closing a window hides it instead of quitting.
- v4.0.2 added Developer ID signing and notarization for both macOS architectures.

### Platform availability

All five targets are built and published. “Native qualification recorded” means the packaged app and runtime have
actually been exercised on that target; compilation alone is not treated as qualification.

| Target          | Published installers                  | Native qualification recorded              |
| --------------- | ------------------------------------- | ------------------------------------------ |
| **macOS arm64** | `.dmg`; signed and notarized          | Yes, including managed local inference     |
| **macOS x64**   | `.dmg`; signed and notarized          | No packaged runtime qualification recorded |
| **Windows x64** | `.exe`, `.msi`; unsigned              | No packaged runtime qualification recorded |
| **Linux x64**   | `.deb`, `.rpm`, `.AppImage`; unsigned | No packaged runtime qualification recorded |
| **Linux arm64** | `.deb`, `.rpm`, `.AppImage`; unsigned | No packaged runtime qualification recorded |

Native macOS tray toggle, tray detail and tray-to-main navigation have been inspected, but clipboard, focus/blur,
full-screen panel behaviour and other platforms remain unqualified. Linux does not provide the click-to-open tray
overlay.

### Upgrade to 4.0.3

1. **Keep your existing configuration.** Barklarm uses the same application identity and migrates legacy configuration
   and observer IDs automatically. Back up with the configuration export if you want a rollback, but treat the export as
   a secret because it includes integration tokens.
2. **Install 4.0.3 over the previous version.** There is no in-app updater. Use the installer for your platform, or
   Homebrew on macOS:

   ```sh
   brew update
   brew upgrade --cask alvarolorentedev/tap/barklarm
   ```

3. **Review CCTray observers with a blank project field.** They now aggregate every project in the feed and report the
   worst status instead of selecting the first project.
4. **Enable the new capabilities explicitly.** Diagnostic evidence lives in Settings; intelligence is disabled until you
   enable it. The built-in model downloads only after an explicit action.
5. **If you tested a pre-release v4 build,** re-approve remote/private provider destinations and re-enter provider API
   keys. The final consent and credential identity is stricter than the earlier build.

### Known limitations

- Detailed diagnostics in 4.0.3 cover GitHub Actions. A cancelled or skipped workflow can still show a failed status
  without usable evidence.
- Built-in local AI is implemented for the published desktop targets but has recorded native inference qualification
  only on macOS arm64.
- The Bitbucket observer now reports `STOPPED` pipelines as unavailable. `FAILED` and `ERROR` remain failures. A stopped
  pipeline that previously produced a failure notification will no longer do so.
- Grafana remains alpha and monitors alert-rule execution errors, not every Grafana alert state.
- The model and diagnostic pipeline use a small synthetic evaluation set. They are useful engineering evidence, not a
  general accuracy or safety guarantee.
- Redaction, prompt-injection handling and output scanning are safety measures, not proofs. Custom providers and
  external runtimes remain part of your trust boundary.
- There is no autonomous remediation, incident history, streaming, tool calling or automatic agent execution.
- Windows and Linux packages are unsigned.
- There is no diagnostic history: evidence and analysis are memory-only and expire after a short retention window.

See the [security boundaries](https://github.com/alvarolorentedev/barklarm-app/blob/main/docs/engineering/SECURITY.md)
and
[intelligence documentation](https://github.com/alvarolorentedev/barklarm-app/blob/main/docs/engineering/INTELLIGENCE.md)
for the full risk model.

### Validation

The published v4.0.3 CI run recorded:

- **583** unit and component tests passed;
- **37** Playwright browser tests passed;
- **32** Rust tests passed, with 1 ignored;
- **18/18** deterministic diagnostic evaluations passed;
- no high or critical production dependency advisories.

Real-model evaluation and managed-runtime execution were recorded on macOS arm64 only. The evaluation set is small,
synthetic and single-platform. Read the
[testing guide](https://github.com/alvarolorentedev/barklarm-app/blob/main/docs/engineering/TESTING.md) and
[runtime/platform matrix](https://github.com/alvarolorentedev/barklarm-app/blob/main/docs/evaluations/0002-runtime-platform-matrix.md)
for the detailed evidence.

### Patch highlights

- **4.0.1** — dedicated tray window, streamlined Radiator, browser selection, CCTray aggregation and platform packaging
  fixes.
- **4.0.2** — macOS Developer ID signing and notarization for Apple Silicon and Intel.
- **4.0.3** — macOS tray panel now sits above full-screen Spaces.

### License

Barklarm is [MIT licensed](https://github.com/alvarolorentedev/barklarm-app/blob/main/LICENSE). The managed runtime and
default model are separate artifacts with their own licenses.
