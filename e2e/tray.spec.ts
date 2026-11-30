import { expect, test } from '@playwright/test';

test('presents the compact tray radiator', async ({ page }) => {
  await page.setViewportSize({ width: 380, height: 520 });
  await page.goto('/?window=tray&scenario=radiator-mixed&reset=1#/tray');

  await expect(page.locator('.tray-shell')).toBeVisible();
  await expect(page.locator('.tray-head')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Close' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Settings' })).toBeVisible();
  const summary = page.locator('.radiator-summary.is-compact');
  await expect(summary).toContainText('3');
  await expect(summary).toContainText('Healthy');
  await expect(summary).toContainText('2');
  await expect(summary).toContainText('Failed');
  await expect(page.locator('.radiator-failure')).toHaveCount(0);
  await expect(page.locator('.radiator-observer-row')).toHaveCount(7);
  await expect(page.getByRole('button', { name: /^Failed CloudLink · CI/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open Barklarm' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Quit' })).toBeVisible();

  const overflow = await page.evaluate(() => {
    const scroll = document.querySelector('.tray-scroll');
    return (
      document.documentElement.scrollWidth > window.innerWidth ||
      Boolean(scroll && scroll.scrollWidth > scroll.clientWidth)
    );
  });
  expect(overflow).toBe(false);

  await page.getByRole('button', { name: /^Failed CloudLink · CI/ }).click();
  await expect(page.getByRole('heading', { name: 'CloudLink · CI' })).toBeVisible();
});

test('mutes and unmutes from the compact tray without navigating', async ({ page }) => {
  await page.setViewportSize({ width: 380, height: 520 });
  await page.goto('/?window=tray&scenario=radiator-mixed&reset=1#/tray');

  const row = page.locator('.radiator-observer-row').first();
  await page.getByRole('button', { name: 'Mute CloudLink · CI' }).click();
  await expect(page.getByRole('button', { name: 'Unmute CloudLink · CI' })).toHaveAttribute('aria-pressed', 'true');
  await expect(row).toContainText('Muted');
  await expect(page).toHaveURL(/#\/tray$/);

  await page.goto('/?window=tray&scenario=radiator-mixed#/tray');
  await expect(page.getByRole('button', { name: 'Unmute CloudLink · CI' })).toBeVisible();
  await page.getByRole('button', { name: 'Unmute CloudLink · CI' }).click();
  await expect(page.getByRole('button', { name: 'Mute CloudLink · CI' })).toHaveAttribute('aria-pressed', 'false');
  await expect(row).not.toContainText('Muted');
});

test('keeps the main radiator and tray mute state in sync', async ({ context }) => {
  const main = await context.newPage();
  await main.goto('/?scenario=radiator-mixed&reset=1#/radiator');
  const tray = await context.newPage();
  await tray.setViewportSize({ width: 380, height: 520 });
  await tray.goto('/?window=tray&scenario=radiator-mixed#/tray');

  await tray.getByRole('button', { name: 'Mute CloudLink · Production' }).click();
  await expect(tray.getByRole('button', { name: 'Unmute CloudLink · Production' })).toBeVisible();
  await expect(main.getByRole('button', { name: 'Unmute CloudLink · Production' })).toBeVisible({
    timeout: 10_000,
  });

  await main.getByRole('button', { name: 'Unmute CloudLink · Production' }).click();
  await expect(tray.getByRole('button', { name: 'Mute CloudLink · Production' })).toBeVisible({
    timeout: 10_000,
  });
});

test('keeps failure detail and handoff inside the overlay', async ({ page }) => {
  await page.setViewportSize({ width: 380, height: 440 });
  await page.goto('/?window=tray&scenario=radiator-mixed&reset=1#/tray/observer/mock-mixed-ci');

  await expect(page.getByRole('heading', { name: 'CloudLink · CI' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'What happened' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Why it happened' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open full details' })).toBeVisible();

  await page.getByRole('button', { name: 'Preview prompt' }).click();
  await expect(page).toHaveURL(/#\/tray\/handoff\/mock-mixed-ci/);
  await expect(page.getByText('Hand off to a coding agent')).toBeVisible();
  await expect(page.locator('#handoff-preview')).toBeVisible();
  await expect(page.getByText('Includes AI interpretation')).toBeVisible();
});

test('keeps healthy and empty tray states compact and useful', async ({ page }) => {
  await page.setViewportSize({ width: 380, height: 240 });
  await page.goto('/?window=tray&scenario=healthy&reset=1#/tray');

  const summary = page.locator('.radiator-summary.is-compact');
  await expect(summary).toContainText('3');
  await expect(summary).toContainText('Healthy');
  await expect(page.getByText('All monitored systems are healthy.')).toHaveCount(0);
  await expect(page.locator('.radiator-observer-row')).toHaveCount(3);

  await page.setViewportSize({ width: 380, height: 200 });
  await page.goto('/?window=tray&scenario=empty&reset=1#/tray');
  await expect(page.getByText('No observers yet')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add observer' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Quit' })).toBeVisible();
});
