import { test, expect } from '@playwright/test';

const SECTIONS = ['hero', 'demo', 'what', 'architecture', 'workflows', 'engineering', 'llmops', 'decisions', 'about'];

test.describe('with JavaScript off', () => {
  test.use({ javaScriptEnabled: false });

  test('every section is present with a visible heading', async ({ page }) => {
    await page.goto('/');
    for (const id of SECTIONS) {
      const heading = page.locator(`#${id} :is(h1,h2)`).first();
      await expect(heading, `#${id} heading`).toBeVisible();
    }
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page).toHaveTitle(/Resolvr/);
  });

  test('no section content is hidden waiting for JS', async ({ page }) => {
    await page.goto('/');
    const hidden = await page.$$eval('main section *', (els) =>
      els
        .filter((e) => getComputedStyle(e).opacity === '0' || getComputedStyle(e).visibility === 'hidden')
        .map((e) => e.tagName + (e.id ? '#' + e.id : '') + (e.className ? '.' + e.className : '')));
    expect(hidden).toEqual([]);
  });
});

test('relative asset paths only', async ({ page }) => {
  await page.goto('/');
  const abs = await page.$$eval('[src],[href],[poster]', (els) =>
    els
      .map((e) => e.getAttribute('src') ?? e.getAttribute('href') ?? e.getAttribute('poster'))
      .filter((v) => v.startsWith('/') && !v.startsWith('//')));
  expect(abs).toEqual([]);
});
