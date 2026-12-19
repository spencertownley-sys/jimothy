// App Store screenshots: 2868 × 1320 landscape (the 6.9" iPhone size Apple requires), with the
// phone's on-screen controller. Needs a built game being served, e.g. `npx vite preview`:
//   node scripts/dev/appstore-shots.mjs [http://127.0.0.1:4173/]
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.argv[2] ?? 'http://127.0.0.1:4173/';
const OUT = 'art/appstore';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: 1434, height: 660 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
});
const page = await ctx.newPage();
await page.goto(`${BASE}?nosw`);
await page.waitForFunction(() => window.__jimothy?.activeScenes().includes('Title'), null, { timeout: 60_000 });
const wait = (ms) => page.waitForTimeout(ms);
const shot = async (n, name) => {
  await page.screenshot({ path: `${OUT}/${n}_${name}.jpg`, type: 'jpeg', quality: 90 });
  console.log(`${OUT}/${n}_${name}.jpg`);
};

await wait(2500);
await shot('01', 'title');

/** Start a level and run right for a while so the scene is mid-action. */
async function level(id, runMs, jumpsEvery = 700) {
  await page.evaluate((levelId) => window.__jimothy.start('Game', { levelId }), id);
  await page.waitForFunction(() => window.__jimothy?.activeScenes().includes('Game'), null, { timeout: 30_000 });
  await wait(1200);
  await page.keyboard.down('ArrowRight');
  const until = Date.now() + runMs;
  while (Date.now() < until) {
    await wait(jumpsEvery);
    await page.keyboard.down('ArrowUp');
    await wait(260);
    await page.keyboard.up('ArrowUp');
  }
  await page.keyboard.up('ArrowRight');
  await wait(150);
}

await level('1-1', 2600);
await shot('02', 'ballard');
await level('2-1', 2600);
await shot('03', 'pike_place');
await level('3-2', 2400);
await shot('04', 'monorail');
await level('4-1', 2400);
await shot('05', 'fremont');
await level('5-1', 2400);
await shot('06', 'ferry');

await page.evaluate(() => window.__jimothy.start('WorldMap', {}));
await wait(2500);
await shot('07', 'world_map');
await browser.close();
