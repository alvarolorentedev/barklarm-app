import { expect, test, type Page } from '@playwright/test';

async function expandFirstObserver(page: Page) {
  await page.getByRole('button', { name: 'Observers', exact: true }).click();
  await page.locator('.observer-row-main').first().click();
}

test('presents Datadog monitor, group and event evidence without inventing a metric', async ({ page }) => {
  await page.goto('/?scenario=diagnostics-datadog-group&reset=1');
  await expandFirstObserver(page);
  const panel = page.getByRole('region', { name: 'Diagnostic evidence' });
  await expect(panel.locator('.diagnostics-status')).toHaveText('Complete');
  await expect(panel.getByRole('heading', { name: 'Datadog monitor: Checkout latency' })).toBeVisible();
  await expect(panel.getByRole('heading', { name: 'Datadog monitor condition' })).toBeVisible();
  await expect(panel.getByRole('heading', { name: 'Datadog group: env:prod,service:checkout' })).toBeVisible();
  await expect(panel.getByRole('heading', { name: 'Datadog tags' })).toBeVisible();
  await expect(panel.getByRole('heading', { name: 'Datadog monitor event' })).toBeVisible();
  await expect(panel.getByText('Metric', { exact: true })).toHaveCount(0);
});

test('presents Grafana runtime rule execution errors and excludes alert instances', async ({ page }) => {
  await page.goto('/?scenario=diagnostics-grafana-rule-error&reset=1');
  await expandFirstObserver(page);
  const panel = page.getByRole('region', { name: 'Diagnostic evidence' });
  await expect(panel.locator('.diagnostics-status')).toHaveText('Complete');
  await expect(panel.getByRole('heading', { name: 'Grafana rule: Broken rule' })).toBeVisible();
  await expect(panel.getByRole('heading', { name: 'Grafana rule condition: Broken rule' })).toBeVisible();
  await expect(panel.getByRole('heading', { name: 'Grafana rule execution error: Broken rule' })).toBeVisible();
  await expect(panel.getByText(/connection refused/)).toBeVisible();
  await expect(panel).not.toContainText('not-for-evidence');
});

test('presents Opsgenie alert, source and activity without responder identities', async ({ page }) => {
  await page.goto('/?scenario=diagnostics-opsgenie-alert&reset=1');
  await expandFirstObserver(page);
  const panel = page.getByRole('region', { name: 'Diagnostic evidence' });
  await expect(panel.locator('.diagnostics-status')).toHaveText('Complete');
  await expect(panel.getByRole('heading', { name: /Opsgenie alert: Checkout latency/ })).toBeVisible();
  await expect(panel.getByRole('heading', { name: 'Opsgenie alert context' })).toBeVisible();
  await expect(panel.getByRole('heading', { name: 'Opsgenie alert activity' })).toBeVisible();
  await expect(panel.getByText(/Priority: P2/)).toBeVisible();
  await expect(panel).not.toContainText('user@example.test');
});
