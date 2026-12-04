import { test, expect } from '@playwright/test';
import { useShowcaseLook } from '../recording/look.mjs';

const stored = (page) => page.evaluate(() => [localStorage.getItem('cms.palette'), localStorage.getItem('cms.theme')]);

// The app reads cms.palette and cms.theme before its first paint; its default palette is violet.
test('the showcase look stores the emerald palette and the light theme for the app', async ({ browser }) => {
  const context = await browser.newContext();
  await useShowcaseLook(context, 'http://localhost:4173');
  const page = await context.newPage();
  await page.goto('http://localhost:4173/');
  expect(await stored(page)).toEqual(['emerald', 'light']);
  await context.close();
});

test('the showcase look leaves other sites alone', async ({ browser }) => {
  const context = await browser.newContext();
  await useShowcaseLook(context, 'http://localhost:4173');
  const page = await context.newPage();
  await page.goto('http://127.0.0.1:4173/'); // another origin, same server
  expect(await stored(page)).toEqual([null, null]);
  await context.close();
});
