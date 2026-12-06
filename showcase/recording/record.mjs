// Records the end-to-end demo as JPEG frames plus a timeline of markers, for postprocess.mjs.
//
//   DEMO_ADMIN_EMAIL=… DEMO_ADMIN_PASSWORD=… npm run record [-- --only 5,6]
//
// Frames come from a CDP screencast: Playwright's recordVideo encodes at a low bitrate that
// blurs small UI text. Headless Chromium paints no pointer, so overlay.js draws one, along
// with the caption bar and a ripple on every click. `--only` replays some scenes, to rehearse.
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { useShowcaseLook } from './look.mjs';
import { prepare, scenes } from './storyline.mjs';

const HERE = import.meta.dirname;
const OUT = path.join(HERE, 'out');
const FRAMES = path.join(OUT, 'frames');
const SPEED = 4;
const SPEED_NOTE = ' (model running, shown at 4× speed)';

const env = {
  app: process.env.DEMO_APP_URL ?? 'http://localhost:5173',
  mailpit: 'http://localhost:8025',
  prometheus: 'http://localhost:9090',
  airflow: 'http://localhost:8080',
  email: process.env.DEMO_ADMIN_EMAIL,
  password: process.env.DEMO_ADMIN_PASSWORD,
};
if (!env.email || !env.password) {
  console.error('Set DEMO_ADMIN_EMAIL and DEMO_ADMIN_PASSWORD in the environment.');
  process.exit(2);
}
const onlyArg = process.argv.indexOf('--only');
const only = onlyArg > 0 ? new Set(process.argv[onlyArg + 1].split(',').map(Number)) : null;

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(FRAMES, { recursive: true });

// The screencast sends frames at CSS-pixel size whatever the emulated scale factor; forcing the
// browser's own scale factor makes them 1920×1200 for a 1280×800 viewport.
const browser = await chromium.launch({ headless: true, args: ['--force-device-scale-factor=1.5'] });
const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1.5 });
await context.addInitScript({ path: path.join(HERE, 'overlay.js') });
await useShowcaseLook(context, env.app);
await prepare(context, env); // off camera, in a page of its own
const page = await context.newPage();
page.setDefaultTimeout(30_000);

// Every time is in seconds since the recording started (t0, epoch seconds).
const t0 = Date.now() / 1000;
const now = () => Date.now() / 1000 - t0;
const frames = [];
const markers = [];
const cdp = await context.newCDPSession(page);
cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
  const file = `${String(frames.length + 1).padStart(6, '0')}.jpg`;
  fs.writeFileSync(path.join(FRAMES, file), Buffer.from(data, 'base64'));
  frames.push({ file, t: (metadata.timestamp ?? Date.now() / 1000) - t0 });
  cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
});
await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: 1920, maxHeight: 1200, everyNthFrame: 1 });

// The caption lives in this process; a new document (a navigation, or Mailpit and friends)
// gets the overlay from the init script, and this puts the current text back on it.
let caption = '';
let speedNote = '';
const paint = () => page.evaluate((t) => window.__showcase?.caption(t), caption + speedNote)
  .catch(() => {}); // the page may be mid-navigation; the next load event repaints
page.on('domcontentloaded', () => void paint());
page.on('load', () => void paint());

async function glideTo(locator) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  if (box) await page.mouse.move(box.x + box.width / 2, box.y + Math.min(box.height / 2, 18), { steps: 24 });
}

const ctx = {
  page,
  env,
  state: {},
  mark(type, extra = {}) {
    markers.push({ t: now(), type, ...extra });
  },
  async caption(text, holdMs = 2200) {
    caption = text;
    await paint();
    await page.waitForTimeout(holdMs);
  },
  /** Runs a wait at SPEED× in the video, with the caption saying what is being waited on. */
  async speed(work, note = SPEED_NOTE) {
    ctx.mark('speed-start', { factor: SPEED });
    speedNote = note;
    await paint();
    try {
      return await work();
    } finally {
      speedNote = '';
      ctx.mark('speed-end');
      await paint();
    }
  },
  hold: (ms) => page.waitForTimeout(ms),
  /** Moves the pointer onto something and lingers there, without clicking. */
  async point(locator, holdMs = 1800) {
    await glideTo(locator);
    await page.waitForTimeout(holdMs);
  },
  async click(locator) {
    await glideTo(locator);
    await page.waitForTimeout(250);
    await locator.click();
  },
  async type(locator, text, delay = 28) {
    await ctx.click(locator);
    await locator.pressSequentially(text, { delay });
  },
};

let failed = null;
try {
  for (const [i, scene] of scenes.entries()) {
    if (only && !only.has(i + 1)) continue;
    console.log(`Scene ${i + 1}: ${scene.caption}`);
    ctx.mark('scene', { n: i + 1 });
    await ctx.caption(scene.caption);
    await scene.run(ctx);
  }
  await page.waitForTimeout(1500);
} catch (err) {
  failed = err;
  await page.screenshot({ path: path.join(OUT, 'failure.png') }).catch(() => {});
} finally {
  await cdp.send('Page.stopScreencast').catch(() => {});
  const timeline = { start: new Date(t0 * 1000).toISOString(), end: now(), frames, markers };
  fs.writeFileSync(path.join(OUT, 'timeline.json'), JSON.stringify(timeline, null, 1));
  await browser.close();
}
if (failed) {
  console.error(`Recording stopped: ${failed.message}\nSee recording/out/failure.png`);
  process.exit(1);
}
console.log(`Recorded ${frames.length} frames over ${Math.round(now())} s, ${markers.length} markers.`);
