import { expect, test, type Page } from '@playwright/test';

async function openObservers(page: Page) {
  await page.getByRole('button', { name: 'Observers', exact: true }).click();
}

async function expandFirstObserver(page: Page) {
  await openObservers(page);
  await page.locator('.observer-row-main').first().click();
}

test('presents Azure DevOps execution, task error and partial timeline', async ({ page }) => {
  await page.goto('/?scenario=diagnostics-azure-devops&reset=1');
  await expandFirstObserver(page);
  const panel = page.getByRole('region', { name: 'Diagnostic evidence' });
  await expect(panel.locator('.diagnostics-status')).toHaveText('Partial');
  await expect(panel.getByRole('heading', { name: 'Job: Build' })).toBeVisible();
  await expect(panel.getByRole('heading', { name: 'Task: TypeScript' })).toBeVisible();
  await expect(panel.getByRole('heading', { name: 'Task error: TypeScript' })).toBeVisible();
  await expect(panel.getByText('The build timeline could not be retrieved.')).toBeVisible();
});

test('presents Bitbucket failed step, log excerpt and partial step list', async ({ page }) => {
  await page.goto('/?scenario=diagnostics-bitbucket&reset=1');
  await expandFirstObserver(page);
  const panel = page.getByRole('region', { name: 'Diagnostic evidence' });
  await expect(panel.locator('.diagnostics-status')).toHaveText('Partial');
  await expect(panel.getByRole('heading', { name: 'Step 1: FAILED' })).toBeVisible();
  await expect(panel.getByRole('heading', { name: 'Error excerpt from step 1' })).toBeVisible();
  await expect(panel.getByText('Only part of the Bitbucket step list was collected.')).toBeVisible();
});

test('presents CCTray identity-only evidence without claiming an analysis signal', async ({ page }) => {
  await page.goto('/?scenario=diagnostics-cctray&reset=1');
  await expandFirstObserver(page);
  const panel = page.getByRole('region', { name: 'Diagnostic evidence' });
  await expect(panel.locator('.diagnostics-status')).toHaveText('Partial');
  await expect(panel.getByRole('heading', { name: 'CCTray project: Alpha' })).toBeVisible();
  await expect(panel.getByRole('heading', { name: 'CCTray project: Beta' })).toBeVisible();
  await expect(panel.getByText('This source provides identity evidence only.')).toBeVisible();
  await expect(panel.getByText('This source provides no logs or failure detail.')).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'AI analysis' }).getByRole('button', { name: 'Analyze again' })
  ).toHaveCount(0);
});

test('recollects adapter evidence without changing its identity', async ({ page }) => {
  await page.goto('/?scenario=diagnostics-azure-devops&reset=1');
  await expandFirstObserver(page);
  const panel = page.getByRole('region', { name: 'Diagnostic evidence' });
  await expect(panel.locator('.diagnostics-status')).toHaveText('Partial');
  await panel.getByRole('button', { name: /Collect again/ }).click();
  await expect(panel.locator('.diagnostics-status')).toHaveText('Partial', { timeout: 15_000 });
  await expect(panel.getByRole('heading', { name: 'Task: TypeScript' })).toBeVisible();
});
