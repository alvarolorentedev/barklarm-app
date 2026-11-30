<h1 align="center">Barklarm — The radiator for the AI age</h1>

<p align="center">
  <strong>Know what broke. Understand why. Know what to do next.</strong><br />
  Barklarm is a free, open-source desktop app that turns builds and operational systems into one glanceable
  Radiator — then uses optional local AI to explain supported failures and prepare a coding-agent handoff.
</p>

<p align="center">
  <img
    src="docs/media/intelligence-complete.png"
    alt="Barklarm AI analysis of a failed build with cited findings, a supported likely cause, recommended next steps and evidence sufficiency"
    width="654"
  />
</p>

<p align="center"><sub>Barklarm diagnosis with synthetic demo data.</sub></p>

<p align="center">
  <a href="https://github.com/alvarolorentedev/barklarm-app/releases/latest"><img alt="Download Barklarm" src="https://img.shields.io/badge/Download-latest%20release-0a84ff?style=for-the-badge" /></a>
  <a href="https://www.barklarm.com/"><img alt="Website" src="https://img.shields.io/badge/Website-barklarm.com-19b8c9?style=for-the-badge" /></a>
  <a href="https://www.barklarm.com/docs/intro"><img alt="Documentation" src="https://img.shields.io/badge/Docs-read%20the%20guide-6e7681?style=for-the-badge" /></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue?style=for-the-badge" /></a>
</p>

---

## Install

Download the latest release for your platform, or use Homebrew on macOS:

```sh
brew tap alvarolorentedev/tap
brew trust --tap alvarolorentedev/tap   # Homebrew 7+
brew install --cask alvarolorentedev/tap/barklarm
```

| Platform    | Available installers                            |
| ----------- | ----------------------------------------------- |
| **macOS**   | Homebrew, or `.dmg` for Apple Silicon and Intel |
| **Windows** | `.exe` installer or `.msi`                      |
| **Linux**   | `.deb`, `.rpm` or `.AppImage` for x64 and arm64 |

Barklarm starts in the system tray. On macOS and Windows, click the tray or menu-bar icon to open the compact Radiator;
Linux uses a native tray menu. Closing a window hides it while Barklarm keeps monitoring.

Windows and Linux packages are currently unsigned. There is no in-app updater, so install the new release over the
previous version. [Barklarm 4 release notes](docs/product/RELEASE_NOTES.md) cover upgrades and known limitations.

## What it does

- **See the whole board.** Healthy, failed, checking and unavailable sources collapse into one calm Radiator and one
  tray icon.
- **Open the failure, not ten tabs.** For GitHub Actions, opt in to collect the failed run attempt, jobs, steps and
  bounded log excerpts.
- **Understand the likely cause.** Ask Barklarm's built-in local AI, or a compatible provider, for findings, hypotheses,
  recommendations and explicit uncertainty — each tied to the collected evidence.
- **Move the investigation forward.** Preview and copy a deterministic coding-agent prompt built from the failure,
  evidence and validated analysis.

<p align="center">
  <img
    src="docs/media/phase3/radiator-light-860.png"
    alt="Barklarm 4 Radiator showing health counts and observers across CI and monitoring sources"
    width="860"
  />
</p>

## How it works

1. **Connect your sources.** Add builds, pipelines, monitors and alerts, then give each one a human-readable alias.
2. **Watch the Radiator.** Barklarm checks each source on your refresh interval and keeps the tray, notifications and
   failure list in sync.
3. **Investigate a supported failure.** Enable diagnostic evidence to see what failed and which log excerpts matter.
   Enable local AI when you want an evidence-grounded explanation.
4. **Hand off the next step.** Review the cited analysis, copy the prepared prompt and continue in the coding agent you
   already use.

## Built-in local AI, or a provider you choose

Intelligence is optional and disabled by default. Diagnostic collection is a separate opt-in, so enabling AI never
silently starts collecting evidence.

- **Built-in local AI** runs through a Barklarm-managed llama.cpp runtime. Barklarm downloads the pinned model only
  after you ask, verifies it before activation and keeps inference on a local loopback service. The model is roughly 1.1
  GB and needs at least 8 GB RAM; 16 GB is recommended.
- **Custom provider** connects one OpenAI-compatible endpoint at a time, local or remote. llama.cpp is tested; LM Studio
  and similar servers are expected to work but are not universally qualified. Private and remote destinations require
  explicit consent, and API keys use the OS credential store.

Barklarm validates the response schema, citations, secrets and unsafe output before displaying an analysis. The model
can still be incomplete or wrong: citations show what evidence was supplied, not that the conclusion is true.

Technical details: [intelligence engineering](docs/engineering/INTELLIGENCE.md) and the
[runtime/platform matrix](docs/evaluations/0002-runtime-platform-matrix.md).

## Hand it to your coding agent

For a supported GitHub Actions failure, Barklarm composes a local, model-free prompt from the failure, sanitized
evidence and current validated analysis. It separates trusted instructions from untrusted evidence, excludes
configuration and credentials, and shows the exact text before copying.

Nothing is sent automatically, no agent is launched and the clipboard is write-only. Handoff also works with evidence
alone when AI is disabled or unavailable.

<p align="center">
  <img
    src="docs/media/phase3/tray-handoff-dark-380.png"
    alt="Barklarm coding-agent handoff preview showing trusted instructions, untrusted failure evidence and an explicit Copy prompt action"
    width="380"
  />
</p>

<p align="center"><sub>Handoff preview with synthetic demo data.</sub></p>

## Supported integrations

Barklarm monitors ten sources. Detailed diagnostic evidence is currently available for **GitHub Actions only**; other
integrations still report operational status and their source failure message.

| Source                  | What Barklarm watches       | Detailed diagnosis                  |
| ----------------------- | --------------------------- | ----------------------------------- |
| **GitHub Actions**      | Workflow runs               | **Yes** — jobs, steps, bounded logs |
| **Azure DevOps**        | Pipeline runs               | —                                   |
| **Bitbucket Pipelines** | Pipeline runs               | —                                   |
| **CCTray**              | Compatible `cc.xml` feeds   | —                                   |
| **Datadog**             | Monitors                    | —                                   |
| **Sentry**              | Project issues              | —                                   |
| **New Relic**           | Alert violations            | —                                   |
| **Opsgenie**            | Alerts by identifier        | —                                   |
| **Grafana (alpha)**     | Alert-rule execution errors | —                                   |
| **Graylog**             | Alerts                      | —                                   |

CCTray can monitor every project in a feed (empty or whitespace-only project filter), or match several with a wildcard such
as `application / Test*`; the observer shows the worst matched status. A failed build stays failed while it rebuilds, until
a successful result replaces it. Grafana support remains alpha and is narrower than general firing-alert monitoring. See
the [configuration guide](https://www.barklarm.com/docs/configuration).

## Privacy and security

- Barklarm has no account, hosted backend, telemetry, analytics or required cloud service. Monitoring contacts the
  integrations you configure.
- Configuration stays on your machine. Integration tokens are stored in the local config — mode `0600` on Unix — and are
  not encrypted at rest. Explicit configuration exports include those tokens.
- Diagnostic evidence is opt-in, bounded and memory-only. It is never added to operational state, notifications or the
  issue webhook. Pattern-based redaction is a safety net, not a guarantee that every secret or personal detail is
  removed.
- Built-in inference is local to the Barklarm-managed runtime. A custom provider receives evidence only after you enable
  and authorize that destination. Barklarm cannot guarantee an external provider's privacy; even a localhost provider
  can forward data.
- Agent handoff writes to the clipboard only after an explicit action. No clipboard read permission is granted.

Read the [security policy](SECURITY.md) and [engineering security boundaries](docs/engineering/SECURITY.md) for the full
model.

## Part of the Iterchange ecosystem

Barklarm is part of the Iterchange ecosystem: separate tools with complementary jobs.

- **Barklarm** observes systems, explains supported failures and prepares the investigation.
- **[FlowGraph](https://github.com/alvarolorentedev/opencode-flowgraph)** orchestrates agent workflows.
- **[Iterchange](https://github.com/alvarolorentedev/opencode-cloud-link-releases)** turns client feedback into
  reviewable changes.

They do not currently exchange operational information automatically, and neither FlowGraph nor Iterchange is required
to use Barklarm.

## Development, contributing and license

Barklarm uses a Tauri/Rust shell, a React presentation layer and a platform-neutral TypeScript core. Browser
development, unit tests and end-to-end tests need no credentials or external services.

Requires [Bun](https://bun.sh) 1.4.5. Native development also needs [Rust](https://rustup.rs) 1.90+ and the platform
Tauri dependencies.

```sh
bun install --frozen-lockfile
bun run dev:mock   # real UI in a browser with deterministic data
bun run check      # format, lint, types, tests, coverage and renderer build
bun run test:e2e   # Playwright acceptance tests
```

Read [CONTRIBUTING.md](CONTRIBUTING.md) for the contribution flow, [AGENTS.md](AGENTS.md) for the repository guide and
[docs/engineering/DEVELOPMENT.md](docs/engineering/DEVELOPMENT.md) for all commands.

Barklarm is [MIT licensed](LICENSE). If it saves you a bad morning, you can
[sponsor the project](https://github.com/sponsors/alvarolorentedev) or leave a star.

<details>
  <summary><strong>Contributors</strong></summary>
  <br />

<!-- ALL-CONTRIBUTORS-LIST:START - Do not remove or modify this section -->
<!-- prettier-ignore-start -->
<!-- markdownlint-disable -->
<table>
  <tbody>
    <tr>
      <td align="center" valign="top" width="14.28%"><a href="https://github.com/pehota"><img src="https://avatars.githubusercontent.com/u/10498221?v=4?s=100" width="100px;" alt="Dimitar Apostolov"/><br /><sub><b>Dimitar Apostolov</b></sub></a><br /><a href="https://github.com/alvarolorentedev/barklarm-app/commits?author=pehota" title="Code">💻</a></td>
      <td align="center" valign="top" width="14.28%"><a href="https://github.com/ezinneanne"><img src="https://avatars.githubusercontent.com/u/79814820?v=4?s=100" width="100px;" alt="Ezinne Anne Emilia"/><br /><sub><b>Ezinne Anne Emilia</b></sub></a><br /><a href="https://github.com/alvarolorentedev/barklarm-app/commits?author=ezinneanne" title="Documentation">📖</a></td>
      <td align="center" valign="top" width="14.28%"><a href="https://github.com/sergitorrres"><img src="https://avatars.githubusercontent.com/u/40758760?v=4?s=100" width="100px;" alt="Sergi Torres"/><br /><sub><b>Sergi Torres</b></sub></a><br /><a href="https://github.com/alvarolorentedev/barklarm-app/commits?author=sergitorrres" title="Code">💻</a></td>
      <td align="center" valign="top" width="14.28%"><a href="https://github.com/skreis"><img src="https://avatars.githubusercontent.com/u/1195199?v=4?s=100" width="100px;" alt="Steve Kreis"/><br /><sub><b>Steve Kreis</b></sub></a><br /><a href="https://github.com/alvarolorentedev/barklarm-app/commits?author=skreis" title="Documentation">📖</a></td>
    </tr>
  </tbody>
</table>

<!-- markdownlint-restore -->
<!-- prettier-ignore-end -->

<!-- ALL-CONTRIBUTORS-LIST:END -->

</details>
