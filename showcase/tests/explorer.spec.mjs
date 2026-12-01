import { test, expect } from '@playwright/test';

test('clicking a node shows what it does', async ({ page }) => {
  await page.goto('/#architecture');
  await page.locator('#explorer [role=tab]', { hasText: 'Ticket graph' }).click();
  await page.locator('#explorer g.node[data-node="find_precedents"]').click();
  await expect(page.locator('#node-detail')).toContainText('find_precedents');
  await expect(page.locator('#node-detail')).toContainText('0.70');
});

test('shared nodes are marked', async ({ page }) => {
  await page.goto('/#architecture');
  await page.locator('#explorer g.node[data-node="input_guard"]').first().click();
  await expect(page.locator('#node-detail')).toContainText(/shared/i);
});

test('explorer works from the keyboard', async ({ page }) => {
  await page.goto('/#architecture');
  const node = page.locator('#explorer g.node[data-node="analyze_query"]');
  await node.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#node-detail')).toContainText('analyze_query');
  await page.locator('#explorer g.node[data-node="generate"]').focus();
  await page.keyboard.press(' ');
  await expect(page.locator('#node-detail')).toContainText('generate');
});

test('switching tabs shows the other graph only', async ({ page }) => {
  await page.goto('/#architecture');
  await expect(page.locator('#explorer g.node[data-node="lookup_generate"]')).toBeVisible();
  await page.locator('#explorer [role=tab]', { hasText: 'Ticket graph' }).click();
  await expect(page.locator('#explorer g.node[data-node="lookup_generate"]')).toBeHidden();
  await expect(page.locator('#explorer g.node[data-node="draft_reply"]')).toBeVisible();
  await expect(page.locator('#explorer [role=tab][aria-selected="true"]')).toContainText('Ticket graph');
});
