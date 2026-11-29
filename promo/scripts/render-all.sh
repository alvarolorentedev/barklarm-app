#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
mkdir -p ../docs/media/marketing/final/hero ../docs/media/marketing/final/social ../docs/media/marketing/final/video ../docs/media/marketing/final/motion out

bun run render:stills
bun run render:landscape
bun run render:portrait
bun run render:social
bun run render:loop
bun run optimize
