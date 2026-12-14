import { expect, test } from '@playwright/test';

const PERSISTENCE_KEY = 'barklarm.mock.v1.persistence';

test('persists an edited observer across a reload', async ({ page }) => {
  await page.goto('/?scenario=persistence');
  await page.getByRole('button', { name: 'Observers', exact: true }).click();
  await expect(page.locator('.observer-item')).toHaveCount(2);

  await page.locator('.observer-row-main').first().click();
  await page.getByLabel('Alias').fill('Renamed build');
  await expect(page.locator('.observer-name-text').first()).toHaveText('GitHub: Renamed build');

  await expect
    .poll(() => page.evaluate((key) => localStorage.getItem(key), PERSISTENCE_KEY))
    .toContain('Renamed build');

  await page.reload();
  await page.getByRole('button', { name: 'Observers', exact: true }).click();
  await expect(page.locator('.observer-name-text').first()).toHaveText('GitHub: Renamed build');
  await expect(page.locator('.observer-item')).toHaveCount(2);
});

test('keeps the viewport stable when muting the last expanded observer', async ({ page }) => {
  await page.setViewportSize({ width: 860, height: 500 });
  await page.goto('/?scenario=persistence#/observers');
  const items = page.locator('.observer-item');
  await expect(items).toHaveCount(2);
  await items.last().locator('.observer-row-main').click();

  const content = page.locator('.content');
  await expect.poll(() => content.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
  await content.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });

  const readLayout = () =>
    page.evaluate(() => {
      const content = document.querySelector<HTMLElement>('.content');
      const shell = document.querySelector<HTMLElement>('.app-shell');
      if (!content || !shell) throw new Error('App shell not found');
      const shellRect = shell.getBoundingClientRect();
      return {
        contentScrollTop: content.scrollTop,
        contentScrollHeight: content.scrollHeight,
        contentClientHeight: content.clientHeight,
        rootScrollTop: document.documentElement.scrollTop,
        rootScrollHeight: document.documentElement.scrollHeight,
        rootClientHeight: document.documentElement.clientHeight,
        viewportPageTop: visualViewport.pageTop,
        shellTop: shellRect.top,
        shellBottom: shellRect.bottom,
        viewportHeight: innerHeight,
      };
    });
  const storedMuted = () =>
    page.evaluate((key) => JSON.parse(localStorage.getItem(key) || '{}').observables?.[1]?.muted, PERSISTENCE_KEY);

  const before = await readLayout();
  expect(before.contentScrollTop).toBe(before.contentScrollHeight - before.contentClientHeight);
  expect(before.rootScrollTop).toBe(0);

  const muted = page.getByRole('switch', { name: 'Muted' });
  await muted.locator('..').click();
  await expect(muted).toBeChecked();
  await expect(muted).toBeFocused();
  await expect.poll(storedMuted).toBe(true);

  const afterMouse = await readLayout();
  expect(afterMouse).toEqual(before);
  expect(afterMouse.rootScrollHeight).toBe(afterMouse.rootClientHeight);
  expect(afterMouse.shellBottom).toBe(afterMouse.viewportHeight);

  await page.reload();
  await expect(items).toHaveCount(2);
  await items.last().locator('.observer-row-main').click();
  await expect(muted).toBeChecked();
  await content.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });

  const beforeKeyboard = await readLayout();
  await muted.focus();
  await page.keyboard.press('Space');
  await expect(muted).not.toBeChecked();
  await expect(muted).toBeFocused();
  await expect.poll(storedMuted).toBe(false);
  expect(await readLayout()).toEqual(beforeKeyboard);
});

test('keeps an open observer editor in sync with tray mute changes', async ({ context }) => {
  const main = await context.newPage();
  await main.setViewportSize({ width: 860, height: 600 });
  await main.goto('/?scenario=persistence&reset=1#/observers');

  const observer = main.locator('.observer-item').last();
  await observer.locator('.observer-row-main').click();
  const alias = observer.getByLabel('Alias');
  const muted = observer.getByRole('switch', { name: 'Muted' });
  await alias.fill('API errors edited');
  await expect(muted).not.toBeChecked();
  await expect
    .poll(() =>
      main.evaluate((key) => JSON.parse(localStorage.getItem(key) || '{}').observables?.[1]?.alias, PERSISTENCE_KEY)
    )
    .toBe('API errors edited');

  const tray = await context.newPage();
  await tray.setViewportSize({ width: 380, height: 520 });
  await tray.goto('/?window=tray&scenario=persistence#/tray');

  await tray.getByRole('button', { name: 'Mute API errors edited' }).click();
  await expect(muted).toBeChecked({ timeout: 10_000 });
  await expect(alias).toHaveValue('API errors edited');

  await tray.getByRole('button', { name: 'Unmute API errors edited' }).click();
  await expect(muted).not.toBeChecked({ timeout: 10_000 });
  await expect(alias).toHaveValue('API errors edited');
  await expect
    .poll(() =>
      main.evaluate((key) => {
        const stored = JSON.parse(localStorage.getItem(key) || '{}').observables?.[1];
        return { alias: stored?.alias, muted: stored?.muted };
      }, PERSISTENCE_KEY)
    )
    .toEqual({ alias: 'API errors edited', muted: false });
});

test('duplicates an observer, expands the copy and persists it after reload', async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 480 });
  await page.goto('/?scenario=persistence#/observers');
  await expect(page.locator('.observer-item')).toHaveCount(2);

  await page.locator('.observer-row-main').first().click();
  const original = page.locator('.observer-item').first();
  const originalFooter = original.locator('.observer-editor-footer');
  await expect(originalFooter.getByRole('switch', { name: 'Muted' })).toBeVisible();
  await expect(originalFooter.getByRole('button', { name: 'Duplicate' })).toBeVisible();

  const footerLayout = await originalFooter.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return {
      left: rect.left,
      right: rect.right,
      viewportWidth: innerWidth,
      documentWidth: document.documentElement.scrollWidth,
    };
  });
  expect(footerLayout.left).toBeGreaterThanOrEqual(0);
  expect(footerLayout.right).toBeLessThanOrEqual(footerLayout.viewportWidth);
  expect(footerLayout.documentWidth).toBeLessThanOrEqual(footerLayout.viewportWidth);

  await originalFooter.getByRole('button', { name: 'Duplicate' }).click();

  await expect(page.locator('.observer-item')).toHaveCount(3);
  const copy = page.locator('.observer-item').nth(2);
  await expect(copy.locator('.observer-row-main')).toHaveAttribute('aria-expanded', 'true');
  await expect(copy.locator('.observer-editor')).toBeInViewport();
  await expect(copy.locator('.observer-editor-footer')).toBeInViewport();
  await expect(copy.getByLabel('Alias')).toHaveValue('API build (copy)');
  await expect(copy.getByLabel('Owner')).toHaveValue('acme');
  await expect(copy.getByLabel('Repository')).toHaveValue('api');
  await expect(copy.getByLabel('Workflow ID')).toHaveValue('ci.yml');
  await expect(copy.getByRole('switch', { name: 'Muted' })).toBeChecked();

  const credential = copy.getByLabel('Authorization Token');
  await expect(credential).toHaveValue('synthetic-github-token');
  await expect(credential).toHaveAttribute('type', 'password');
  await expect(page.locator('body')).not.toContainText('synthetic-github-token');

  const storedObservers = () =>
    page.evaluate((key) => JSON.parse(localStorage.getItem(key) || '{}').observables, PERSISTENCE_KEY);
  await expect.poll(async () => (await storedObservers()).length).toBe(3);
  const [storedOriginal, , storedCopy] = await storedObservers();
  expect(storedOriginal.id).toBe('mock-github-persist');
  expect(storedCopy.id).not.toBe(storedOriginal.id);
  expect(storedOriginal).toMatchObject({
    alias: 'API build',
    owner: 'acme',
    repo: 'api',
    workflowId: 'ci.yml',
    authToken: 'synthetic-github-token',
    muted: true,
  });
  expect(storedCopy).toMatchObject({
    alias: 'API build (copy)',
    owner: 'acme',
    repo: 'api',
    workflowId: 'ci.yml',
    authToken: 'synthetic-github-token',
    muted: true,
  });

  await copy.getByLabel('Alias').fill('API build copy edited');
  await expect(copy.locator('.observer-name-text')).toHaveText('GitHub: API build copy edited');
  await expect(original.locator('.observer-name-text')).toHaveText('GitHub: API build');
  await expect.poll(async () => (await storedObservers())[2]?.alias).toBe('API build copy edited');

  await page.reload();
  await expect(page.locator('.observer-item')).toHaveCount(3);
  await expect(page.locator('.observer-name-text')).toHaveText([
    'GitHub: API build',
    'Sentry: API errors',
    'GitHub: API build copy edited',
  ]);
  const [reloadedOriginal, , reloadedCopy] = await storedObservers();
  expect(reloadedCopy.id).toBe(storedCopy.id);
  expect(reloadedCopy.id).not.toBe(reloadedOriginal.id);
});

test('keeps the duplicated observer expanded inside the current search filter', async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 480 });
  await page.goto('/?scenario=persistence#/observers');
  const search = page.getByLabel('Search observers');
  await search.fill('API build');
  await expect(page.locator('.observer-item')).toHaveCount(1);

  await page.locator('.observer-row-main').click();
  await page.getByRole('button', { name: 'Duplicate' }).click();

  await expect(page.locator('.observer-item')).toHaveCount(2);
  await expect(search).toHaveValue('API build');
  const copy = page.locator('.observer-item').last();
  await expect(copy.locator('.observer-row-main')).toHaveAttribute('aria-expanded', 'true');
  await expect(copy.locator('.observer-editor')).toBeInViewport();
  await expect(copy.getByLabel('Alias')).toHaveValue('API build (copy)');
});

test('keeps a Radiator mute when the observer editor duplicates a stale snapshot', async ({ page }) => {
  await page.goto('/?scenario=persistence&reset=1#/observers');
  await expect(page.locator('.observer-item')).toHaveCount(2);
  await page.locator('.observer-row-main').first().click();
  await expect(page.getByRole('switch', { name: 'Muted' })).toBeChecked();

  const radiator = await page.context().newPage();
  await radiator.goto('/?scenario=persistence#/radiator');
  await radiator.getByRole('button', { name: 'Unmute API build' }).click();

  const storedObservers = () =>
    page.evaluate((key) => JSON.parse(localStorage.getItem(key) || '{}').observables, PERSISTENCE_KEY);
  await expect.poll(async () => (await storedObservers())[0]?.muted).toBe(false);

  await page.getByRole('button', { name: 'Duplicate' }).click();

  await expect(page.locator('.observer-item')).toHaveCount(3);
  await expect.poll(async () => (await storedObservers()).length).toBe(3);
  const [original, , copy] = await storedObservers();
  expect(original.muted).toBe(false);
  expect(copy.muted).toBe(true);
  await radiator.close();
});

test('persists general settings across a reload', async ({ page }) => {
  await page.goto('/?scenario=persistence');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();

  const sslSwitch = page.getByRole('switch', { name: 'Disable SSL verification' });
  await expect(sslSwitch).not.toBeChecked();
  await sslSwitch.locator('..').click();
  await expect(sslSwitch).toBeChecked();
  await expect
    .poll(() => page.evaluate((key) => localStorage.getItem(key), PERSISTENCE_KEY))
    .toContain('"sslDisabled":true');

  const browser = page.getByLabel('Browser');
  await expect(browser).toHaveValue('');
  await browser.selectOption('mock-browser');
  await expect
    .poll(() => page.evaluate((key) => localStorage.getItem(key), PERSISTENCE_KEY))
    .toContain('"browser":"mock-browser"');

  await page.reload();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('switch', { name: 'Disable SSL verification' })).toBeChecked();
  await expect(page.getByLabel('Browser')).toHaveValue('mock-browser');
});

test('distinguishes duplicate browser installations and persists the chosen executable', async ({ page }) => {
  const key = 'barklarm.mock.v1.browser-duplicates';
  await page.setViewportSize({ width: 760, height: 480 });
  await page.goto('/?scenario=browser-duplicates&reset=1');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();

  const browser = page.getByLabel('Browser');
  await expect(browser).toHaveValue('');
  const duplicates = browser.locator('option', { hasText: 'Chromium' });
  await expect(duplicates).toHaveCount(2);
  const options = await duplicates.evaluateAll((nodes) =>
    nodes.map((node) => ({ text: node.textContent ?? '', value: (node as HTMLOptionElement).value }))
  );
  const [first, second] = options;
  expect(first.text).toBe('Chromium — Program Files');
  expect(second.text).toBe('Chromium — chromium-2026');
  await expect(browser.locator('option', { hasText: 'Firefox' })).toHaveText('Firefox');

  await browser.selectOption(second.value);
  await expect(browser).toHaveValue(second.value);
  const paths = page.getByRole('button', { name: 'Show executable paths' });
  await paths.focus();
  await expect(page.getByRole('tooltip')).toContainText(first.value);
  await expect(page.getByRole('tooltip')).toContainText(second.value);
  const layout = await page.evaluate(() => {
    const field = document.querySelector<HTMLElement>('.browser-field');
    const row = field?.closest<HTMLElement>('.settings-row');
    if (!field || !row) throw new Error('Browser field not found');
    return {
      fieldRight: field.getBoundingClientRect().right,
      rowRight: row.getBoundingClientRect().right,
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: document.documentElement.clientWidth,
    };
  });
  expect(layout.fieldRight).toBeLessThanOrEqual(layout.rowRight);
  expect(layout.documentWidth).toBeLessThanOrEqual(layout.viewportWidth);
  await expect
    .poll(() => page.evaluate((storageKey) => JSON.parse(localStorage.getItem(storageKey) || '{}').browser, key))
    .toBe(second.value);

  await page.goto('/?scenario=browser-duplicates');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.getByLabel('Browser')).toHaveValue(second.value);
  await page.getByRole('button', { name: 'Show executable paths' }).focus();
  await expect(page.getByRole('tooltip')).toContainText(second.value);
});

test('adds an observer by dropping a workflow link', async ({ page }) => {
  const url = 'https://github.com/alvarolorentedev/opencode-mobile/actions/workflows/release.yml';
  await page.goto('/?scenario=empty&reset=1');
  await page.getByRole('button', { name: 'Observers', exact: true }).click();
  await expect(page.getByTestId('box')).toBeVisible();

  await page.evaluate((droppedUrl) => {
    const box = document.querySelector('[data-testid="box"]');
    if (!box) throw new Error('Observers page not found');
    const dataTransfer = new DataTransfer();
    dataTransfer.setData('text/uri-list', droppedUrl);
    box.dispatchEvent(new DragEvent('dragenter', { bubbles: true, cancelable: true, dataTransfer }));
  }, url);

  await expect(page.locator('.dropzone')).toBeVisible();
  await page.evaluate((droppedUrl) => {
    const dropzone = document.querySelector('.dropzone');
    if (!dropzone) throw new Error('Drop zone not found');
    const dataTransfer = new DataTransfer();
    dataTransfer.setData('text/uri-list', droppedUrl);
    dropzone.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
  }, url);

  await expect(page.locator('.observer-name-text')).toHaveText([
    'GitHub: alvarolorentedev/opencode-mobile/release.yml',
  ]);
});

test('adds a configured observer and restores it after reload', async ({ page }) => {
  await page.goto('/?scenario=empty');
  await page.getByRole('button', { name: 'Observers', exact: true }).click();
  await page.getByRole('button', { name: 'New observer' }).click();

  await page.getByLabel('Type').selectOption('githubAction');
  await page.getByLabel('Alias').fill('Added build');
  await expect(page.locator('.observer-name-text')).toHaveText(['GitHub: Added build']);

  await expect.poll(() => page.evaluate(() => localStorage.getItem('barklarm.mock.v1.empty'))).toContain('Added build');

  await page.reload();
  await page.getByRole('button', { name: 'Observers', exact: true }).click();
  await expect(page.locator('.observer-name-text')).toHaveText(['GitHub: Added build']);
  await expect(page.locator('.status-pill.success')).toHaveCount(1);
});
