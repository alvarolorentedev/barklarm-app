# Barklarm 4 marketing assets

This directory contains the committed, optimized Barklarm 4 marketing library. It uses deterministic browser-mock captures of the real React application. No production application behavior, integration, model runtime, or fixture was changed.

## Priority delivery

| Asset | Canonical path | Recommended placement |
| --- | --- | --- |
| GitHub / website hero | `final/hero/barklarm-hero-1600x900.png` | README hero; use the `.webp` derivative on the website |
| Public screenshot 1 | `final/screenshots/radiator.webp` | Glanceable multi-system Radiator |
| Public screenshot 2 | `final/screenshots/tray.webp` | Dedicated tray experience |
| Public screenshot 3 | `final/screenshots/diagnosis.webp` | Local AI diagnosis with citations |
| Public screenshot 4 | `final/screenshots/handoff.webp` | Agent handoff preview |
| Landscape demo | `final/video/barklarm-4-landscape-1080p.mp4` | Website, GitHub, YouTube |
| Portrait demo | `final/video/barklarm-4-portrait-1080x1920.mp4` | Vertical social |
| Short social preview | `final/video/barklarm-4-social-preview-1080x1920.mp4` | Muted-first social preview |
| Open Graph | `final/social/barklarm-og-1200x630.png` | Website social metadata |
| Loop | `final/motion/barklarm-loop-800x450.gif` | README and developer communities |

See [INVENTORY.md](INVENTORY.md) for actual dimensions, durations, byte sizes, and all secondary assets.

## Reproduce

Prerequisites: Bun 1.4.5, Node.js 24+, `ffmpeg`, and `cwebp`. Playwright Chromium and Remotion's headless browser are installed by their existing tooling.

```sh
bun install --frozen-lockfile
bun run dev:mock

# In another terminal
bun run capture:marketing

cd promo
bun install --frozen-lockfile
bun run browser:ensure
bun run render:all

cd ..
bun run marketing:inventory
bun run marketing:check
```

`capture:marketing` accepts `--stills-only` or `--recordings-only`. Set `BARKLARM_MOCK_URL` to use a different local mock server and `BARKLARM_BROWSER` to override Playwright's Chromium executable.

Large PNG captures, intermediate recordings, and manifests are regenerable and gitignored under `source/`. The committed `source/brand/icon.png` is the essential brand input used by the compositions.

## Demonstration contract

- One synthetic failure is used throughout: `CloudLink · CI`, GitHub Actions run `1001` attempt `1`, npm `ERESOLVE` for `react@18`.
- Evidence, diagnosis, recommendations, and handoff all come from that same mock scenario.
- The demo is silent and fully understandable through large on-screen captions. VTT and SRT files are included.
- “Synthetic demo data · browser mock capture” remains visible. The diagnosis scene also states that analysis timing is condensed.
- Browser captures demonstrate the real renderer, not native menu-bar/window chrome or measured inference performance.
- Barklarm remains the primary brand. “Part of the Iterchange ecosystem” is a text identifier only; no unimplemented integration is illustrated.

## Website placement map

Copy final assets into the website repository without changing their filenames:

```text
final/hero/barklarm-hero-1600x900.webp          -> public/img/product/
final/screenshots/*.webp                       -> public/img/product/
final/social/barklarm-og-1200x630.png           -> public/img/product/
final/social/barklarm-linkedin-1200x630.png     -> public/img/product/
final/social/barklarm-announcement-1080x1080.png -> public/img/product/
final/video/barklarm-4-landscape-1080p.mp4     -> public/video/
final/video/barklarm-4-portrait-1080x1920.mp4  -> public/video/
final/video/barklarm-4-social-preview-1080x1920.mp4 -> public/video/
final/video/barklarm-poster-1280x720.webp       -> public/video/
final/video/barklarm-4-captions.vtt             -> public/video/
final/motion/barklarm-loop-800x450.gif          -> public/img/product/
```

Legacy media URLs remain untouched. New content should reference only this directory or its website copies.
