import assert from 'node:assert/strict';
import { copyFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { chromium, expect, type Page } from '@playwright/test';

const base = process.env.BARKLARM_MOCK_URL ?? 'http://127.0.0.1:1420';
const executablePath = process.env.BARKLARM_BROWSER;
const source = new URL('../docs/media/marketing/source/', import.meta.url);
const captures = new URL('captures/', source);
const recordings = new URL('recordings/', source);
const brand = new URL('brand/', source);
const finalScreenshots = new URL('../docs/media/marketing/final/screenshots/', import.meta.url);
const stillsOnly = process.argv.includes('--stills-only');
const recordingsOnly = process.argv.includes('--recordings-only');

type Shot = {
  name: string;
  path: string;
  width: number;
  height: number;
  theme: 'dark' | 'light';
  ready: string;
  element?: string;
  tray?: boolean;
  prepare?: (page: Page) => Promise<void>;
};

const darkShots: Shot[] = [
  {
    name: 'radiator',
    path: '/?scenario=radiator-mixed&reset=1#/radiator',
    width: 860,
    height: 600,
    theme: 'dark',
    ready: '.radiator-summary',
  },
  {
    name: 'tray',
    path: '/?window=tray&scenario=radiator-mixed&reset=1#/tray',
    width: 380,
    height: 520,
    theme: 'dark',
    ready: '.radiator-summary.is-compact',
    tray: true,
  },
  {
    name: 'github-failure',
    path: '/?scenario=radiator-mixed&reset=1#/radiator/observer/mock-mixed-ci',
    width: 860,
    height: 900,
    theme: 'dark',
    ready: '.diagnostics',
    element: '.diagnostics',
  },
  {
    name: 'diagnosis',
    path: '/?scenario=radiator-mixed&reset=1#/radiator/observer/mock-mixed-ci',
    width: 860,
    height: 900,
    theme: 'dark',
    ready: '.analysis',
    element: '.analysis',
  },
  {
    name: 'next-steps',
    path: '/?scenario=radiator-mixed&reset=1#/radiator/observer/mock-mixed-ci',
    width: 860,
    height: 900,
    theme: 'dark',
    ready: '#what-next',
    element: 'section[aria-labelledby="what-next"]',
    prepare: async (page) => {
      await page.locator('.radiator-more-steps summary').click();
      await expect(page.locator('.radiator-more-steps')).toHaveAttribute('open', '');
    },
  },
  {
    name: 'handoff',
    path: '/?window=tray&scenario=radiator-mixed&reset=1#/tray/handoff/mock-mixed-ci',
    width: 380,
    height: 520,
    theme: 'dark',
    ready: '#handoff-preview',
    tray: true,
  },
  {
    name: 'handoff-full',
    path: '/?scenario=radiator-mixed&reset=1#/radiator/observer/mock-mixed-ci',
    width: 860,
    height: 900,
    theme: 'dark',
    ready: '.radiator-handoff',
    element: '.radiator-handoff',
  },
  {
    name: 'model-setup',
    path: '/?scenario=intelligence-model-missing&reset=1#/settings#intelligence',
    width: 860,
    height: 900,
    theme: 'dark',
    ready: '.intelligence-settings',
    element: '.intelligence-settings',
  },
  {
    name: 'healthy',
    path: '/?scenario=healthy&reset=1#/radiator',
    width: 860,
    height: 600,
    theme: 'dark',
    ready: '.radiator-summary',
  },
  {
    name: 'tray-healthy',
    path: '/?window=tray&scenario=healthy&reset=1#/tray',
    width: 380,
    height: 240,
    theme: 'dark',
    ready: '.radiator-summary.is-compact',
    tray: true,
  },
];

const shots: Shot[] = darkShots.flatMap((shot) => [
  shot,
  { ...shot, name: `${shot.name}-light`, theme: 'light' as const },
]);

assert.equal(new Set(shots.map((shot) => shot.name)).size, shots.length, 'capture names must be unique');

console.log('preparing marketing capture directories');
await Promise.all([
  mkdir(captures, { recursive: true }),
  mkdir(recordings, { recursive: true }),
  mkdir(brand, { recursive: true }),
  mkdir(finalScreenshots, { recursive: true }),
]);
await copyFile(new URL('../src-tauri/icons/icon.png', import.meta.url), new URL('icon.png', brand));

console.log('launching Chromium');
const browser = await chromium.launch({ executablePath });
console.log('Chromium ready');

async function openPage(shot: Shot, recordVideo = false) {
  const context = await browser.newContext({
    viewport: { width: shot.width, height: shot.height },
    deviceScaleFactor: recordVideo ? 1 : 2,
    locale: 'en-US',
    colorScheme: shot.theme,
    reducedMotion: 'reduce',
    permissions: ['clipboard-read', 'clipboard-write'],
    ...(recordVideo
      ? {
          recordVideo: {
            dir: recordings.pathname,
            size: { width: shot.width, height: shot.height },
          },
        }
      : {}),
  });
  const page = await context.newPage();
  await page.goto(`${base}${shot.path}`, { waitUntil: 'networkidle' });
  await page.waitForSelector(shot.ready, { timeout: 15_000 });
  await page.evaluate(() => document.fonts.ready);
  return { context, page };
}

async function sizeTray(page: Page, width: number) {
  const measured = await page.evaluate(() => {
    const content = document.querySelector<HTMLElement>('.tray-content');
    return Math.min(520, Math.max(200, 86 + (content?.scrollHeight || 0)));
  });
  await page.setViewportSize({ width, height: measured });
  await page.evaluate(() => document.fonts.ready);
}

async function captureStill(shot: Shot) {
  const { context, page } = await openPage(shot);
  try {
    if (shot.prepare) await shot.prepare(page);
    if (shot.tray) await sizeTray(page, shot.width);
    const png = new URL(`${shot.name}.png`, captures);
    const webp = new URL(`${shot.name}.webp`, finalScreenshots);
    if (shot.element) {
      await page.locator(shot.element).screenshot({ path: png.pathname });
    } else {
      await page.screenshot({ path: png.pathname, fullPage: shot.tray });
    }
    execFileSync('cwebp', [png.pathname, '-o', webp.pathname, '-q', '88', '-m', '6'], { stdio: 'ignore' });
    console.log(`captured ${shot.name}`);
  } finally {
    await context.close();
  }
}

type Recording = {
  name: string;
  path: string;
  width: number;
  height: number;
  ready: string;
  action: (page: Page) => Promise<void>;
};

const recordingShots: Recording[] = [
  {
    name: 'healthy',
    path: '/?scenario=healthy&reset=1#/radiator',
    width: 860,
    height: 600,
    ready: '.radiator-summary',
    action: async () => {
      await new Promise((resolve) => setTimeout(resolve, 5_000));
    },
  },
  {
    name: 'failure-overview',
    path: '/?scenario=radiator-mixed&reset=1#/radiator',
    width: 860,
    height: 600,
    ready: '.radiator-summary',
    action: async (page) => {
      await page.waitForTimeout(1_200);
      await page.getByRole('button', { name: /CloudLink · CI/ }).click();
      await expect(page.getByRole('heading', { name: 'CloudLink · CI' })).toBeVisible();
      await page.waitForTimeout(2_500);
    },
  },
  {
    name: 'failure-detail',
    path: '/?scenario=radiator-mixed&reset=1#/radiator/observer/mock-mixed-ci',
    width: 860,
    height: 900,
    ready: '.diagnostics',
    action: async (page) => {
      await page.locator('.diagnostics').scrollIntoViewIfNeeded();
      await page.waitForTimeout(4_500);
    },
  },
  {
    name: 'diagnosis',
    path: '/?scenario=radiator-mixed&reset=1#/radiator/observer/mock-mixed-ci',
    width: 860,
    height: 900,
    ready: '.analysis',
    action: async (page) => {
      await page.locator('.analysis').scrollIntoViewIfNeeded();
      await expect(page.locator('.analysis-status')).toHaveText('Analysis available');
      await page.getByRole('button', { name: 'Analyze again' }).click();
      await expect(page.locator('.analysis-status')).toHaveText('Analyzing evidence…');
      await expect(page.locator('.analysis-status')).toHaveText('Analysis available', { timeout: 15_000 });
      await page.waitForTimeout(2_000);
    },
  },
  {
    name: 'handoff',
    path: '/?scenario=radiator-mixed&reset=1#/radiator/observer/mock-mixed-ci',
    width: 860,
    height: 900,
    ready: '.radiator-handoff',
    action: async (page) => {
      await page.locator('.radiator-handoff').scrollIntoViewIfNeeded();
      await page.getByRole('button', { name: 'Preview prompt' }).click();
      await expect(page.locator('#handoff-preview')).toBeVisible();
      await page.waitForTimeout(1_500);
      await page.getByRole('button', { name: 'Copy prompt' }).click();
      await expect(page.getByText('Prompt copied to clipboard.')).toBeVisible();
      await page.waitForTimeout(1_500);
    },
  },
  {
    name: 'tray',
    path: '/?window=tray&scenario=radiator-mixed&reset=1#/tray',
    width: 380,
    height: 520,
    ready: '.radiator-summary.is-compact',
    action: async (page) => {
      await sizeTray(page, 380);
      await page.waitForTimeout(2_000);
      await page.getByRole('button', { name: /CloudLink · CI/ }).click();
      await expect(page.getByRole('heading', { name: 'CloudLink · CI' })).toBeVisible();
      await page.waitForTimeout(2_500);
    },
  },
];

async function record(shot: Recording) {
  const context = await browser.newContext({
    viewport: { width: shot.width, height: shot.height },
    locale: 'en-US',
    colorScheme: 'dark',
    reducedMotion: 'reduce',
    permissions: ['clipboard-read', 'clipboard-write'],
    recordVideo: { dir: recordings.pathname, size: { width: shot.width, height: shot.height } },
  });
  const page = await context.newPage();
  const video = page.video();
  await page.goto(`${base}${shot.path}`, { waitUntil: 'networkidle' });
  await page.waitForSelector(shot.ready, { timeout: 15_000 });
  await page.evaluate(() => document.fonts.ready);
  await shot.action(page);
  await context.close();
  const raw = await video?.path();
  assert(raw, `missing recording for ${shot.name}`);
  const output = new URL(`${shot.name}.mp4`, recordings).pathname;
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-i',
      raw,
      '-an',
      '-c:v',
      'libx264',
      '-preset',
      'fast',
      '-crf',
      '20',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      output,
    ],
    { stdio: 'ignore' }
  );
  await rm(raw, { force: true });
  console.log(`recorded ${shot.name}`);
}

try {
  if (!recordingsOnly) {
    for (const shot of shots) await captureStill(shot);
  }
  if (!stillsOnly) {
    for (const shot of recordingShots) await record(shot);
  }
  const manifest = shots.map(({ name, path, width, height, theme, element, tray }) => ({
    name,
    path,
    width,
    height,
    theme,
    element,
    tray,
  }));
  await writeFile(new URL('capture-manifest.json', source), `${JSON.stringify(manifest, null, 2)}\n`);
} finally {
  await browser.close();
}
