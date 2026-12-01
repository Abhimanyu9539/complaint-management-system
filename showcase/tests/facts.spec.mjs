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
