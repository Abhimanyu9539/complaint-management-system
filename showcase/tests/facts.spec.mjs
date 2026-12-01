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

// Every .py file under dir, concatenated: the node names on the page must exist in the graph code.
function readTree(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).map((d) => {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) return readTree(p);
    return d.name.endsWith('.py') ? fs.readFileSync(p, 'utf8') : '';
  }).join('\n');
}

test('node tables match the code', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#nodes-chat tbody tr[data-node]')).toHaveCount(20);
  await expect(page.locator('#nodes-ticket tbody tr[data-node]')).toHaveCount(10);
  const shared = await page.$$eval('#nodes-ticket tr[data-shared="true"]', (r) => r.map((x) => x.dataset.node).sort());
  expect(shared).toEqual(['input_guard', 'join_retrieval', 'retrieve_cases', 'retrieve_policies']);
  const names = await page.$$eval('tr[data-node]', (r) => r.map((x) => x.dataset.node));
  const code = readTree(path.join(REPO, 'backend/src/cms/rag'));
  for (const n of names) expect(code, `${n} not in backend/src/cms/rag`).toMatch(new RegExp(String.raw`\b${n}\b`));
});
