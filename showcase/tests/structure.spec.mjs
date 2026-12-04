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

// WCAG AA needs 4.5:1 for text under 18.66 px bold or 24 px regular.
test('filled buttons meet AA contrast', async ({ page }) => {
  await page.goto('/');
  const ratios = await page.$$eval('.btn--primary', (els) => els.map((el) => {
    const rgb = (c) => c.match(/[\d.]+/g).slice(0, 3).map(Number);
    const lum = (c) => {
      const [r, g, b] = rgb(c).map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const style = getComputedStyle(el);
    const [hi, lo] = [lum(style.color), lum(style.backgroundColor)].sort((a, b) => b - a);
    return (hi + 0.05) / (lo + 0.05);
  }));
  expect(ratios.length).toBeGreaterThan(0);
  for (const r of ratios) expect(r).toBeGreaterThanOrEqual(4.5);
});

test('no placeholder text is left on the page', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('[data-placeholder]')).toHaveCount(0);
  expect(await page.locator('main').innerText()).not.toMatch(/to be supplied|lorem ipsum|TODO/i);
});

test('relative asset paths only', async ({ page }) => {
  await page.goto('/');
  const abs = await page.$$eval('[src],[href],[poster]', (els) =>
    els
      .map((e) => e.getAttribute('src') ?? e.getAttribute('href') ?? e.getAttribute('poster'))
      .filter((v) => v.startsWith('/') && !v.startsWith('//')));
  expect(abs).toEqual([]);
});
