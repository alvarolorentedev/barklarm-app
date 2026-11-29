import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const source = path.resolve(root, '../docs/media/marketing/source');
const final = path.resolve(root, '../docs/media/marketing/final');
const errors = [];

function require(condition, message) {
  if (!condition) errors.push(message);
}

function probe(file) {
  return JSON.parse(
    execFileSync(
      'ffprobe',
      ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height', '-of', 'json', file],
      { encoding: 'utf8' }
    )
  );
}

const sourceFiles = readdirSync(path.join(root, 'src'))
  .filter((file) => file.endsWith('.tsx'))
  .map((file) => path.join(root, 'src', file));
const assets = new Set();
for (const file of sourceFiles) {
  const text = readFileSync(file, 'utf8');
  for (const match of text.matchAll(/staticFile\('([^']+)'\)/g)) assets.add(match[1]);
}
for (const asset of assets) {
  require(existsSync(path.join(source, asset)), `Missing promo source asset: ${asset}`);
}
const dynamicAssets = [
  'captures/healthy.png',
  'captures/radiator.png',
  'captures/diagnosis.png',
  'captures/handoff-full.png',
  'captures/next-steps.png',
  'recordings/healthy.mp4',
  'recordings/failure-overview.mp4',
  'recordings/failure-detail.mp4',
  'recordings/diagnosis.mp4',
  'recordings/handoff.mp4',
];
for (const asset of dynamicAssets) {
  assets.add(asset);
  require(existsSync(path.join(source, asset)), `Missing promo source asset: ${asset}`);
}

const required = [
  'hero/barklarm-hero-1600x900.png',
  'hero/barklarm-hero-1600x900.webp',
  'social/barklarm-og-1200x630.png',
  'social/barklarm-linkedin-1200x630.png',
  'social/barklarm-announcement-1080x1080.png',
  'video/barklarm-4-landscape-1080p.mp4',
  'video/barklarm-4-portrait-1080x1920.mp4',
  'video/barklarm-4-social-preview-1080x1920.mp4',
  'video/barklarm-poster-1280x720.jpg',
  'video/barklarm-poster-1280x720.webp',
  'video/barklarm-4-captions.vtt',
  'video/barklarm-4-captions.srt',
  'motion/barklarm-loop-800x450.gif',
  'screenshots/radiator.webp',
  'screenshots/tray.webp',
  'screenshots/diagnosis.webp',
  'screenshots/handoff.webp',
];
for (const asset of required) {
  const file = path.join(final, asset);
  require(existsSync(file), `Missing final asset: ${asset}`);
  if (existsSync(file)) require(statSync(file).size > 0, `Empty final asset: ${asset}`);
}

const videos = [
  ['video/barklarm-4-landscape-1080p.mp4', 1920, 1080, 36],
  ['video/barklarm-4-portrait-1080x1920.mp4', 1080, 1920, 36],
  ['video/barklarm-4-social-preview-1080x1920.mp4', 1080, 1920, 15],
  ['motion/barklarm-loop-800x450.gif', 800, 450, 12],
];
for (const [asset, width, height, duration] of videos) {
  const file = path.join(final, asset);
  if (!existsSync(file)) continue;
  const data = probe(file);
  const stream = data.streams?.[0];
  require(stream?.width === width && stream?.height === height, `Unexpected dimensions: ${asset}`);
  require(Math.abs(Number(data.format?.duration) - duration) < 0.1, `Unexpected duration: ${asset}`);
  require(!data.streams?.some((entry) => entry.codec_type === 'audio'), `Expected silent video: ${asset}`);
}

const gif = path.join(final, 'motion/barklarm-loop-800x450.gif');
if (existsSync(gif)) {
  const bytes = statSync(gif).size;
  require(bytes <= 2 * 1024 * 1024, `GIF exceeds 2 MB target: ${bytes} bytes`);
}

if (errors.length > 0) {
  console.error(errors.join('\n'));
  process.exit(1);
}

console.log(`marketing assets ok (${assets.size} source inputs, ${required.length} required outputs)`);
