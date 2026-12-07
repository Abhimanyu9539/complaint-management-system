import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const REPO = path.resolve(import.meta.dirname, '../..');

// A number on the page is a claim: each [data-fact] names the repo file that backs it, and the
// evidence (its own text unless data-evidence says otherwise) must appear in that file verbatim.
test('every data-fact is backed by its source file', async ({ page }) => {
  await page.goto('/');
  const facts = await page.$$eval('[data-fact]', (els) =>
    els.map((e) => ({
      fact: e.dataset.fact,
      source: e.dataset.source,
      evidence: e.dataset.evidence ?? e.textContent.trim(),
    })));
  expect(facts.length).toBeGreaterThanOrEqual(3);
  for (const f of facts) {
    expect(f.source, `${f.fact} has no data-source`).toBeTruthy();
    const text = fs.readFileSync(path.join(REPO, f.source), 'utf8');
    expect(text, `${f.fact}: "${f.evidence}" not found in ${f.source}`).toContain(f.evidence);
  }
});

test('node tables list both graphs', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#nodes-chat tbody tr[data-node]')).toHaveCount(20);
  await expect(page.locator('#nodes-ticket tbody tr[data-node]')).toHaveCount(10);
  const shared = await page.$$eval('#nodes-ticket tr[data-shared="true"]', (r) => r.map((x) => x.dataset.node).sort());
  expect(shared).toEqual(['case-search', 'combine-results', 'input-check', 'policy-search']);
});

// The page is for readers, not for the code: steps are named in plain words, never by the
// snake_case function and node names used in the backend.
test('no page shows code names', async ({ page }) => {
  const pages = fs.readdirSync(path.join(import.meta.dirname, '../site')).filter((f) => f.endsWith('.html'));
  for (const file of pages) {
    await page.goto(`/${file}`);
    const text = await page.evaluate(() => {
      const body = document.body.cloneNode(true);
      for (const el of body.querySelectorAll('script, style')) el.remove();
      return body.textContent;
    });
    const names = text.match(/\b[a-z]+(?:_[a-z0-9]+)+\b/g) ?? [];
    expect(names, `${file} shows code names`).toEqual([]);
  }
});

test('sections carry their required content', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#workflows article.workflow')).toHaveCount(6);
  const decisions = await page.locator('#decisions .card').count();
  expect(decisions).toBeGreaterThanOrEqual(6);
  expect(decisions).toBeLessThanOrEqual(8);
  await expect(page.locator('#llmops [data-fact]')).not.toHaveCount(0);
  await expect(page.locator('#llmops .tag')).not.toHaveCount(0); // version/model/date labels
  await expect(page.locator('#about a[href="https://www.linkedin.com/in/abhimanyu-dasarwar/"]')).toHaveCount(1);
  await expect(page.locator('a[href="https://github.com/Abhimanyu9539/complaint-management-system"]').first()).toBeVisible();
  await expect(page.locator('#about img')).toHaveCount(0); // no photo
});

test('no real email addresses on the page', async ({ page }) => {
  await page.goto('/');
  const html = await page.evaluate(() => document.documentElement.outerHTML);
  // A domain needs letter-only labels at the end, so font URLs such as "wght@9..144" don't count.
  for (const m of html.matchAll(/[\w.+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}\b/gi)) expect(m[0]).toMatch(/@example\.com$/);
});
