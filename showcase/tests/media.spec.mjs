import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const SITE = path.resolve(import.meta.dirname, '../site');
const MB = 2 ** 20;

const size = (f) => fs.statSync(f).size;
const listDir = (dir, ext) =>
  fs.readdirSync(dir).filter((f) => f.endsWith(ext)).map((f) => path.join(dir, f));
const walk = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    return d.isDirectory() ? walk(p) : [p];
  });

test('every referenced asset loads', async ({ page, request }) => {
  await page.goto('/');
  const urls = await page.$$eval(
    'img[src],source[src],video[poster],link[rel=icon]',
    (els) => els.map((e) => e.src || e.poster || e.href),
  );
  expect(urls.length).toBeGreaterThan(0);
  // HEAD: the status is the check, without pulling 13 MB of video through the file server.
  for (const u of urls) expect((await request.head(u)).status(), u).toBe(200);
});

test('the demo video is an MP4 with a poster and a download link', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#demo-video source[type="video/mp4"]')).toHaveAttribute('src', 'assets/demo.mp4');
  await expect(page.locator('#demo-video')).toHaveAttribute('poster', 'assets/demo-poster.jpg');
  await expect(page.locator('#demo a[href="assets/demo.mp4"]')).toBeVisible();
});

test('media sizes stay within budget', () => {
  expect(size(`${SITE}/assets/demo.mp4`)).toBeLessThanOrEqual(25 * MB);
  const clips = listDir(`${SITE}/assets/clips`, '.mp4');
  expect(clips).toHaveLength(5);
  for (const f of clips) expect(size(f), f).toBeLessThanOrEqual(3 * MB);
  const rest = walk(SITE).filter((f) => !f.endsWith('.mp4')).reduce((s, f) => s + size(f), 0);
  expect(rest).toBeLessThanOrEqual(1.5 * MB);
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });
  test('clips stay paused with reduced motion', async ({ page }) => {
    await page.goto('/#workflows');
    await page.locator('#wf-intake').scrollIntoViewIfNeeded();
    await page.waitForTimeout(1500);
    const playing = await page.$$eval('figure.clip video', (v) => v.filter((x) => !x.paused).length);
    expect(playing).toBe(0);
    await expect(page.locator('figure.clip video').first()).toHaveAttribute('controls', '');
  });
});

test('a clip plays once it is on screen', async ({ page }) => {
  await page.goto('/');
  await page.locator('#wf-intake video').scrollIntoViewIfNeeded();
  await expect.poll(() => page.locator('#wf-intake video').evaluate((v) => !v.paused), { timeout: 5000 }).toBe(true);
});

test('no horizontal overflow at 375px', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});
