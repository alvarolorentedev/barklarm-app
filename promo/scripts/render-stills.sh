#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
mkdir -p ../docs/media/marketing/final/hero ../docs/media/marketing/final/social ../docs/media/marketing/final/video

bunx remotion still src/index.ts BarklarmHero ../docs/media/marketing/final/hero/barklarm-hero-1600x900.png --frame=0
bunx remotion still src/index.ts BarklarmOpenGraph ../docs/media/marketing/final/social/barklarm-og-1200x630.png --frame=0
bunx remotion still src/index.ts BarklarmLinkedIn ../docs/media/marketing/final/social/barklarm-linkedin-1200x630.png --frame=0
bunx remotion still src/index.ts BarklarmSquare ../docs/media/marketing/final/social/barklarm-announcement-1080x1080.png --frame=0
bunx remotion still src/index.ts BarklarmPoster ../docs/media/marketing/final/video/barklarm-poster-1280x720.png --frame=0
