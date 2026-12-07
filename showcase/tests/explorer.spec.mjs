import { test, expect } from '@playwright/test';

test('clicking a node shows what it does', async ({ page }) => {
  await page.goto('/#architecture');
  await page.locator('#explorer [role=tab]', { hasText: 'Ticket graph' }).click();
  await page.locator('#explorer g.node[data-node="precedent-check"]').click();
  await expect(page.locator('#node-detail')).toContainText('Precedent check');
  await expect(page.locator('#node-detail')).toContainText('0.70');
});

test('shared nodes are marked', async ({ page }) => {
  await page.goto('/#architecture');
  await page.locator('#explorer g.node[data-node="input-check"]').first().click();
  await expect(page.locator('#node-detail')).toContainText(/shared/i);
});

test('explorer works from the keyboard', async ({ page }) => {
  await page.goto('/#architecture');
  const node = page.locator('#explorer g.node[data-node="question-analysis"]');
  await node.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#node-detail')).toContainText('Question analysis');
  await page.locator('#explorer g.node[data-node="agent-draft"]').focus();
  await page.keyboard.press(' ');
  await expect(page.locator('#node-detail')).toContainText('Agent draft');
});

test('switching tabs shows the other graph only', async ({ page }) => {
  await page.goto('/#architecture');
  await expect(page.locator('#explorer g.node[data-node="lookup-answer"]')).toBeVisible();
  await page.locator('#explorer [role=tab]', { hasText: 'Ticket graph' }).click();
  await expect(page.locator('#explorer g.node[data-node="lookup-answer"]')).toBeHidden();
  await expect(page.locator('#explorer g.node[data-node="customer-reply"]')).toBeVisible();
  await expect(page.locator('#explorer [role=tab][aria-selected="true"]')).toContainText('Ticket graph');
});
