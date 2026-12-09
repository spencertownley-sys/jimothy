// Dev probe: the built game on a slow phone (CPU 4× slower, a 4G connection): how long until the
// title screen, how long to load a new world, and the game's own update work per frame running through 1-1.
// usage: npm run build && node scripts/dev/slow-device.mjs
/* global performance */
import { chromium } from '@playwright/test';
import { serve } from './serve.mjs';
const server = await serve(4192);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/opt/pw-browsers/chromium', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
const cdp = await page.context().newCDPSession(page);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
// a so-so 4G link: 9 Mbit/s down, 1.5 up, 80 ms
await cdp.send('Network.enable');
await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 80, downloadThroughput: (9e6 / 8), uploadThroughput: (1.5e6 / 8) });
const results = [];
const check = (name, ok, info = '') => { results.push([name, ok]); console.log(ok ? 'PASS' : 'FAIL', name, info); };

let t0 = Date.now();
await page.goto(server.url);
await page.waitForFunction(() => window.__jimothy?.activeScenes().includes('Title'), null, { timeout: 120000 });
const toTitle = (Date.now() - t0) / 1000;
check('title screen within 8 s', toTitle < 8, `${toTitle.toFixed(1)} s`);

// World 3's map: a world the boot pack doesn't carry
t0 = Date.now();
await page.evaluate(() => window.__jimothy.start('WorldMap', { focus: '3-1' }));
await page.waitForFunction(() => window.__jimothy.activeScenes().includes('WorldMap'), null, { timeout: 120000 });
const toWorld = (Date.now() - t0) / 1000;
check('a new world loads within 10 s', toWorld < 10, `${toWorld.toFixed(1)} s`);

await page.evaluate(() => { window.__jimothy.game.registry.remove('run'); window.__jimothy.start('Game', { levelId: '1-1' }); });
await page.waitForFunction(() => window.__jimothy?.levelId() === '1-1', null, { timeout: 60000 });
await page.waitForTimeout(1500);
// This container draws WebGL in software (most of each frame goes there), so neither its frame
// rate nor its draw time says anything about a phone's GPU. What carries over is the game's own
// update work per 60 Hz step: at 4× slower it should take well under half a frame (8 ms).
await page.evaluate(() => {
  const g = window.__jimothy.game;
  window.__work = [];
  let a = 0;
  g.events.on('prestep', () => { a = performance.now(); });
  // at a low frame rate one drawn frame runs several fixed 60 Hz steps to catch up: count per step
  g.events.on('prerender', () => { window.__work.push((performance.now() - a) / Math.max(1, g.loop.delta / (1000 / 60))); });
});
await page.keyboard.down('ArrowRight');
for (let i = 0; i < 8; i++) {
  await page.waitForTimeout(500);
  if (i % 3 === 1) await page.keyboard.press('ArrowUp');
}
await page.keyboard.up('ArrowRight');
const work = await page.evaluate(() => window.__work.slice().sort((x, y) => x - y));
const median = work[work.length >> 1];
const p90 = work[Math.floor(work.length * 0.9)];
check('1-1 on a 4× slower CPU: the game\'s update work per step stays under 8 ms', median < 8, `median ${median.toFixed(1)} ms, 90th percentile ${p90.toFixed(1)} ms over ${work.length} frames`);

await browser.close();
server.kill();
const failed = results.filter(([, ok]) => !ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
