// Screenshots for the LLMOps section: the Activity page and Prometheus's alert rules,
// each saved as a JPEG under 300 KB.
//
//   DEMO_ADMIN_EMAIL=… DEMO_ADMIN_PASSWORD=… npm run shots
import { chromium } from '@playwright/test';
import ffmpegPath from 'ffmpeg-static';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { useShowcaseLook } from './look.mjs';

const HERE = import.meta.dirname;
const SHOTS = path.resolve(HERE, '../site/assets/shots');
const MAX_BYTES = 300 * 1024;
const app = process.env.DEMO_APP_URL ?? 'http://localhost:5173';
const email = process.env.DEMO_ADMIN_EMAIL;
const password = process.env.DEMO_ADMIN_PASSWORD;
if (!email || !password) {
  console.error('Set DEMO_ADMIN_EMAIL and DEMO_ADMIN_PASSWORD in the environment.');
  process.exit(2);
}

/** Saves a 1600-wide JPEG, raising compression until it fits the budget. */
function saveJpeg(png, name) {
  const out = path.join(SHOTS, `${name}.jpg`);
  for (const q of [3, 4, 5, 6, 8]) {
    execFileSync(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y', '-i', png,
      '-vf', 'scale=1600:-2', '-q:v', String(q), out]);
    if (fs.statSync(out).size <= MAX_BYTES) break;
  }
  fs.rmSync(png);
  console.log(`${name}.jpg ${Math.round(fs.statSync(out).size / 1024)} KB`);
}

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
await useShowcaseLook(context, app);
const page = await context.newPage();
try {
  await page.goto(`${app}/login`);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel(/^Password/).fill(password); // "Password*"; the eye button is "Show password"
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL(`${app}/`);

  await page.goto(`${app}/admin/activity`);
  await page.getByText('Execution history').waitFor();
  await page.waitForLoadState('networkidle');
  await page.screenshot({ path: path.join(SHOTS, 'activity.png') });
  saveJpeg(path.join(SHOTS, 'activity.png'), 'activity');

  // A smaller viewport at the same 16:10, so four short rules don't sit in a mostly empty frame.
  await page.setViewportSize({ width: 960, height: 600 });
  await page.goto('http://localhost:9090/alerts');
  // Prometheus's UI keeps polling and never goes network-idle: wait for a rule instead.
  const budget = page.getByText('LlmDailyBudgetExceeded', { exact: true });
  await budget.waitFor();
  await budget.click(); // opens the rule's expression and summary
  await page.getByText('above the $5 budget', { exact: false }).first().waitFor();
  // The panel slides open; capture it finished, not mid-slide.
  await page.screenshot({ path: path.join(SHOTS, 'prometheus-alerts.png'), animations: 'disabled' });
  saveJpeg(path.join(SHOTS, 'prometheus-alerts.png'), 'prometheus-alerts');
} finally {
  await browser.close();
}
