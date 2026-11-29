import { execFileSync } from 'node:child_process';
import { readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../docs/media/marketing');
const final = path.join(root, 'final');
const output = path.join(root, 'INVENTORY.md');

function walk(directory) {
  return readdirSync(directory, { withFileTypes: true })
    .flatMap((entry) => {
      const full = path.join(directory, entry.name);
      return entry.isDirectory() ? walk(full) : [full];
    })
    .sort();
}

function probe(file) {
  if (!/\.(mp4|gif|png|webp|jpg|jpeg)$/i.test(file)) return { dimensions: '—', duration: '' };
  const data = JSON.parse(
    execFileSync(
      'ffprobe',
      ['-v', 'error', '-show_entries', 'format=duration:stream=width,height', '-of', 'json', file],
      { encoding: 'utf8' }
    )
  );
  const stream = data.streams?.[0] ?? {};
  const dimensions = stream.width && stream.height ? `${stream.width}×${stream.height}` : '—';
  const seconds = Number(data.format?.duration);
  const duration =
    /\.(mp4|gif)$/i.test(file) && Number.isFinite(seconds) && seconds > 0 ? ` · ${seconds.toFixed(1)}s` : '';
  return { dimensions: dimensions + duration };
}

function bytes(value) {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KiB`;
  return `${(value / (1024 * 1024)).toFixed(2)} MiB`;
}

function placement(relative) {
  const name = path.basename(relative);
  if (relative.startsWith('hero/')) return name.endsWith('.webp') ? 'Website hero' : 'GitHub README and website hero';
  if (relative.startsWith('motion/')) return 'GitHub README and developer communities';
  if (relative.startsWith('social/')) {
    if (name.includes('-og-')) return 'Open Graph and Twitter card';
    if (name.includes('-linkedin-')) return 'LinkedIn launch';
    return 'Square product announcement';
  }
  if (relative.startsWith('video/')) {
    if (name.includes('landscape')) return 'Website, GitHub and YouTube demo';
    if (name.includes('portrait')) return 'Portrait social demo';
    if (name.includes('social-preview')) return 'Short social preview';
    if (name.includes('poster')) return 'Video poster';
    return 'Closed captions';
  }
  if (relative.startsWith('screenshots/')) {
    const light = name.includes('-light.');
    const base = name.replace('-light.', '.');
    const primary = {
      'radiator.webp': 'Public screenshot 1: Radiator',
      'tray.webp': 'Public screenshot 2: tray',
      'diagnosis.webp': 'Public screenshot 3: diagnosis',
      'handoff.webp': 'Public screenshot 4: agent handoff',
    };
    return `${primary[base] ?? 'Supporting application screenshot'}${light ? ' (light)' : ''}`;
  }
  return 'Marketing asset';
}

const files = walk(final);
const rows = files.map((file) => {
  const relative = path.relative(final, file).split(path.sep).join('/');
  const size = statSync(file).size;
  const media = probe(file);
  return `| \`${relative}\` | ${placement(relative)} | ${media.dimensions} | ${bytes(size)} (${size.toLocaleString('en-US')} B) |`;
});
const total = files.reduce((sum, file) => sum + statSync(file).size, 0);

writeFileSync(
  output,
  `# Barklarm 4 marketing asset inventory\n\nGenerated from the rendered files by \`bun run marketing:inventory\`.\n\n- Final assets: ${files.length}\n- Total final size: ${bytes(total)} (${total.toLocaleString('en-US')} B)\n- Demo data: synthetic browser-mock captures only\n- Video: silent and caption-led; no measured inference-performance claims\n\n| Asset | Intended placement | Dimensions / duration | File size |\n| --- | --- | --- | --- |\n${rows.join('\n')}\n`
);

console.log(`wrote ${path.relative(process.cwd(), output)} (${files.length} assets, ${bytes(total)})`);
