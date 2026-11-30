<h1 align="center">Barklarm — The information radiator for the AI age</h1>

<p align="center">
  <strong>Know what broke. Understand why. Know what to do next.</strong><br />
  Barklarm is a free, open-source desktop app that turns builds and operational systems into one glanceable
  Radiator. It collects available evidence for supported failures, offers optional local AI diagnosis and prepares context for your coding agent.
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
previous version. [Barklarm 4.1 release notes](docs/product/RELEASE_NOTES.md) cover upgrades and known limitations.

## From alert to investigation

1. **Monitor.** See failed builds, application issues and infrastructure alerts in one desktop Radiator and tray.
   Barklarm checks each source on your refresh interval and can notify you when status changes.
2. **Collect evidence.** Enable **Settings → Diagnostics → Diagnostic evidence** to bring available logs, exceptions,
   rule errors or alert context into the failure view. You can inspect the evidence before opening the source dashboard.
3. **Diagnose.** Enable optional AI to get cited findings, likely causes and suggested checks when the evidence is
   sufficient.
4. **Hand off.** Preview and copy the investigation prompt to the coding agent you already use. Evidence-only handoff
   works with AI disabled.

<p align="center">
  <img
    src="docs/media/marketing/final/screenshots/radiator-light.webp"
    alt="Barklarm Radiator showing healthy, failed, checking and unavailable observers across builds and services"
    width="860"
  />
</p>

<p align="center"><sub>Radiator with synthetic demo data.</sub></p>

[Watch the GitHub Actions walkthrough](https://www.barklarm.com/video/barklarm-4-landscape-1080p.mp4) ·
[Get started](https://www.barklarm.com/docs/quick-start)

## Built-in local AI, or a provider you choose

Intelligence is optional and disabled by default. Diagnostic collection is a separate opt-in, so enabling AI never
silently starts collecting evidence.

- **Built-in local AI** runs through a Barklarm-managed llama.cpp runtime. Barklarm downloads the pinned model only
  after you ask, verifies it before activation and keeps inference on a local loopback service. The model is roughly 1.1
  GB and needs at least 8 GB RAM; 16 GB is recommended.
- **Custom provider** connects one OpenAI-compatible endpoint at a time, local or remote. llama.cpp is tested; LM Studio
  and similar servers are expected to work but are not universally qualified. Private and remote destinations require
  explicit consent, and API keys use the OS credential store.

Barklarm checks response format, citations and unsafe output before showing analysis. Follow the citations to verify a
suggested cause against the source evidence.

Technical details: [intelligence engineering](docs/engineering/INTELLIGENCE.md) and the
[runtime/platform matrix](docs/evaluations/0002-runtime-platform-matrix.md).

## Hand it to your coding agent

For a supported failure with usable evidence, Barklarm composes a local prompt from the failure, sanitized evidence and
any current validated analysis. It separates trusted instructions from untrusted evidence, excludes configuration and
credentials, and shows the exact text before copying.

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

All ten integrations provide desktop monitoring. Diagnostic depth depends on the source, permissions, supported versions
and the evidence available for each failure.

| Source                  | Diagnostic evidence in 4.1                                       |
| ----------------------- | ---------------------------------------------------------------- |
| **GitHub Actions**      | Detailed execution diagnostics with jobs, steps and log excerpts |
| **Azure DevOps**        | Detailed pipeline diagnostics with timeline records and logs     |
| **Bitbucket Pipelines** | Detailed pipeline diagnostics with steps and bounded logs        |
| **CCTray**              | Identity-only build evidence and handoff                         |
| **Sentry**              | Detailed application exception diagnostics                       |
| **Graylog**             | Detailed legacy 4.x alert diagnostics with a valid stream ID     |
| **Datadog**             | Operational diagnostics implemented, pending live qualification  |
| **Grafana (alpha)**     | Runtime rule diagnostics implemented, pending live qualification |
| **Opsgenie**            | Limited alert evidence implemented, pending live qualification   |
| **New Relic**           | Monitoring only                                                  |

CCTray can monitor every project in a feed (empty or whitespace-only project filter), or match several with a wildcard such
as `application / Test*`; the observer shows the worst matched status. A failed build stays failed while it rebuilds, until
a successful result replaces it. The release includes synthetic and browser validation. See the
[diagnostic support matrix](docs/specs/diagnostic-adapters/support-matrix.md) for provider-specific limits and
validation status, and the [configuration guides](https://www.barklarm.com/docs/configuration) for setup. Grafana
support remains alpha and is narrower than general firing-alert monitoring.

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

Barklarm runs independently of the other products.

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
