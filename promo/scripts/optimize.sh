#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
mkdir -p ../docs/media/marketing/final/hero ../docs/media/marketing/final/social ../docs/media/marketing/final/video ../docs/media/marketing/final/motion out

cwebp -quiet ../docs/media/marketing/final/hero/barklarm-hero-1600x900.png -o ../docs/media/marketing/final/hero/barklarm-hero-1600x900.webp -q 88 -m 6
cwebp -quiet ../docs/media/marketing/final/social/barklarm-og-1200x630.png -o ../docs/media/marketing/final/social/barklarm-og-1200x630.webp -q 88 -m 6
cwebp -quiet ../docs/media/marketing/final/social/barklarm-linkedin-1200x630.png -o ../docs/media/marketing/final/social/barklarm-linkedin-1200x630.webp -q 88 -m 6
cwebp -quiet ../docs/media/marketing/final/social/barklarm-announcement-1080x1080.png -o ../docs/media/marketing/final/social/barklarm-announcement-1080x1080.webp -q 88 -m 6
cwebp -quiet ../docs/media/marketing/final/video/barklarm-poster-1280x720.png -o ../docs/media/marketing/final/video/barklarm-poster-1280x720.webp -q 88 -m 6
ffmpeg -loglevel error -y -i ../docs/media/marketing/final/video/barklarm-poster-1280x720.png -frames:v 1 -update 1 -q:v 2 ../docs/media/marketing/final/video/barklarm-poster-1280x720.jpg

cp captions/barklarm-4.vtt ../docs/media/marketing/final/video/barklarm-4-captions.vtt
cp captions/barklarm-4.srt ../docs/media/marketing/final/video/barklarm-4-captions.srt

ffmpeg -loglevel error -y -i out/barklarm-loop.mp4 -vf "fps=6,scale=800:450:flags=lanczos,palettegen=max_colors=48" -frames:v 1 -update 1 out/palette.png
ffmpeg -loglevel error -y -i out/barklarm-loop.mp4 -i out/palette.png -filter_complex "[0:v]fps=6,scale=800:450:flags=lanczos[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=4" -loop 0 ../docs/media/marketing/final/motion/barklarm-loop-800x450.gif

gif=../docs/media/marketing/final/motion/barklarm-loop-800x450.gif
bytes=$(wc -c < "$gif" | tr -d ' ')
if [ "$bytes" -gt 2097152 ]; then
  ffmpeg -loglevel error -y -i out/barklarm-loop.mp4 -vf "fps=5,scale=800:450:flags=lanczos,palettegen=max_colors=32" -frames:v 1 -update 1 out/palette.png
  ffmpeg -loglevel error -y -i out/barklarm-loop.mp4 -i out/palette.png -filter_complex "[0:v]fps=5,scale=800:450:flags=lanczos[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=4" -loop 0 "$gif"
  bytes=$(wc -c < "$gif" | tr -d ' ')
fi
if [ "$bytes" -gt 3145728 ]; then
  echo "GIF exceeds 3 MB upper limit: $bytes bytes" >&2
  exit 1
fi
printf 'GIF size: %s bytes\n' "$bytes"
