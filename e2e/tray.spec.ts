import { expect, test } from '@playwright/test';

const longTray = '/?window=tray&scenario=tray-long-names&reset=1#/tray';

type Box = { x: number; y: number; width: number; height: number };

const expectInside = (inner: Box | null, outer: Box | null, tolerance = 1) => {
  expect(inner).not.toBeNull();
  expect(outer).not.toBeNull();
  if (!inner || !outer) return;
  expect(inner.x).toBeGreaterThanOrEqual(outer.x - tolerance);
  expect(inner.y).toBeGreaterThanOrEqual(outer.y - tolerance);
  expect(inner.x + inner.width).toBeLessThanOrEqual(outer.x + outer.width + tolerance);
  expect(inner.y + inner.height).toBeLessThanOrEqual(outer.y + outer.height + tolerance);
};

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

test('keeps long observer names and all controls inside the overlay', async ({ page }) => {
  await page.setViewportSize({ width: 380, height: 520 });
  await page.goto(longTray);

  const tray = page.locator('.tray-shell');
  await expect(tray).toBeVisible();
  const trayBox = await tray.boundingBox();
  expect(trayBox?.width).toBeGreaterThanOrEqual(379);
  expect(trayBox?.width).toBeLessThanOrEqual(381);
  expectInside(await page.locator('.tray-page').boundingBox(), trayBox);

  const summary = page.locator('.radiator-summary.is-compact');
  for (const label of ['Healthy', 'Failed', 'Checking', 'Unavailable']) {
    await expect(summary).toContainText(label);
  }
  const cells = summary.locator('.radiator-summary-cell');
  await expect(cells).toHaveCount(4);
  for (const cell of await cells.all()) {
    await expect(cell).toBeVisible();
    expectInside(await cell.boundingBox(), trayBox);
  }

  const rows = page.locator('.radiator-observer-row');
  await expect(rows).toHaveCount(5);
  for (const row of await rows.all()) {
    const rowBox = await row.boundingBox();
    expectInside(rowBox, trayBox);
    const rowWidths = await row.evaluate((element) => ({
      scroll: element.scrollWidth,
      client: element.clientWidth,
    }));
    expect(rowWidths.scroll).toBeLessThanOrEqual(rowWidths.client + 1);

    const open = row.locator('.radiator-observer-open');
    if (await open.count()) expectInside(await open.boundingBox(), rowBox);

    const pill = row.locator('.status-pill');
    await expect(pill).toBeVisible();
    expectInside(await pill.boundingBox(), rowBox);
    expect(await pill.evaluate((element) => getComputedStyle(element).whiteSpace)).toBe('nowrap');

    const mute = row.locator('.radiator-icon-action').first();
    await expect(mute).toBeVisible();
    expectInside(await mute.boundingBox(), rowBox);

    const chevron = row.locator('.radiator-observer-chevron');
    if (await chevron.count()) expectInside(await chevron.boundingBox(), rowBox);
  }

  await expect(page.locator('.radiator-observer-chevron')).toHaveCount(3);

  const muted = page.locator('.radiator-muted-chip');
  await expect(muted).toHaveCount(2);
  for (const chip of await muted.all()) {
    await expect(chip).toBeVisible();
    expectInside(await chip.boundingBox(), trayBox);
    expect(await chip.evaluate((element) => getComputedStyle(element).whiteSpace)).toBe('nowrap');
  }

  const names = page.locator('.radiator-observer-name');
  await expect(names).toHaveCount(5);
  for (const name of await names.all()) {
    const text = (await name.textContent())?.trim() ?? '';
    expect(text.length).toBeGreaterThan(60);
    await expect(name).toHaveAttribute('title', text);
    const style = await name.evaluate((element) => ({
      overflow: getComputedStyle(element).textOverflow,
      whiteSpace: getComputedStyle(element).whiteSpace,
      scroll: element.scrollWidth,
      client: element.clientWidth,
    }));
    expect(style.overflow).toBe('ellipsis');
    expect(style.whiteSpace).toBe('nowrap');
    expect(style.scroll).toBeGreaterThan(style.client);
  }

  for (const label of ['Close', 'Settings', 'Open Barklarm', 'Quit']) {
    const control = page.getByRole('button', { name: label, exact: true });
    await expect(control).toBeVisible();
    await expect(control).toBeEnabled();
    expectInside(await control.boundingBox(), trayBox);
  }

  const overflow = await page.evaluate(() => {
    const shell = document.querySelector<HTMLElement>('.tray-shell');
    const pageElement = document.querySelector<HTMLElement>('.tray-page');
    const scroll = document.querySelector<HTMLElement>('.tray-scroll');
    return {
      document: document.documentElement.scrollWidth > window.innerWidth,
      shell: Boolean(shell && shell.scrollWidth > shell.clientWidth),
      page: Boolean(pageElement && pageElement.scrollWidth > pageElement.clientWidth),
      scroll: Boolean(scroll && scroll.scrollWidth > scroll.clientWidth),
    };
  });
  expect(overflow).toEqual({ document: false, shell: false, page: false, scroll: false });
});

test('wraps long failure details and keeps a short tray scrollable and navigable', async ({ page }) => {
  await page.setViewportSize({ width: 380, height: 200 });
  await page.goto(longTray);

  const trayBox = await page.locator('.tray-shell').boundingBox();
  const scroll = page.locator('.tray-scroll');
  await expect.poll(() => scroll.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);

  for (const label of ['Close', 'Settings', 'Open Barklarm', 'Quit']) {
    const control = page.getByRole('button', { name: label, exact: true });
    await expect(control).toBeVisible();
    expectInside(await control.boundingBox(), trayBox);
  }

  const failureRow = page.locator('.radiator-observer-row.is-failed').filter({ hasText: 'UnbrokenFailureToken' });
  const openFailure = failureRow.locator('.radiator-observer-open');
  await expect(openFailure).toBeVisible();
  await openFailure.focus();
  await expect(openFailure).toBeFocused();
  await expect.poll(() => scroll.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);

  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/tray\/observer\/mock-tray-long-unbroken$/);

  const detail = page.locator('.tray-detail-name');
  await expect(detail).toContainText('UnbrokenFailureToken');
  expectInside(await detail.boundingBox(), trayBox);
  const detailMetrics = await detail.evaluate((element) => ({
    height: element.getBoundingClientRect().height,
    scroll: element.scrollWidth,
    client: element.clientWidth,
  }));
  expect(detailMetrics.height).toBeGreaterThan(20);
  expect(detailMetrics.scroll).toBeLessThanOrEqual(detailMetrics.client + 1);

  const description = page.locator('.tray-section > p').first();
  await expect(description).toContainText('Dependency resolution failed for');
  const descriptionMetrics = await description.evaluate((element) => ({
    height: element.getBoundingClientRect().height,
    scroll: element.scrollWidth,
    client: element.clientWidth,
  }));
  expect(descriptionMetrics.height).toBeGreaterThan(20);
  expect(descriptionMetrics.scroll).toBeLessThanOrEqual(descriptionMetrics.client + 1);
  expect(await page.locator('.tray-scroll').evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(
    false
  );

  for (const label of ['Open full details', 'Quit']) {
    const control = page.getByRole('button', { name: label, exact: true });
    await expect(control).toBeVisible();
    expectInside(await control.boundingBox(), trayBox);
  }

  await page.goto('/?window=tray&scenario=tray-long-names&reset=1#/tray/handoff/mock-tray-long-unbroken');
  const back = page.locator('.tray-back');
  await expect(back).toContainText('UnbrokenFailureToken');
  expectInside(await back.boundingBox(), trayBox);
  const backOverflow = await back.evaluate((element) => element.scrollWidth > element.clientWidth);
  expect(backOverflow).toBe(false);
  expect(await page.locator('.tray-scroll').evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(
    false
  );
});
