// Dev probe: the title screen's painted loop, Reduce motion, and the Continue progress card.
// usage: npm run build && node scripts/dev/title.mjs
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
const server = spawn('npx', ['vite', 'preview', '--port', '4187', '--host', '127.0.0.1'], { cwd: process.cwd(), stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2500));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/opt/pw-browsers/chromium', headless: true });
const results = [];
const check = (name, ok, info = '') => { results.push([name, ok]); console.log(ok ? 'PASS' : 'FAIL', name, info); };

async function open(save) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => console.log('[pageerror]', e.stack));
  if (save) await page.addInitScript((s) => localStorage.setItem('jimothy.save', s), JSON.stringify(save));
  await page.goto('http://127.0.0.1:4187/');
  await page.waitForFunction(() => window.__jimothy?.activeScenes().includes('Title'), null, { timeout: 30000 });
  await page.waitForTimeout(2500);
  return page;
}
const video = (page) => page.evaluate(() => {
  const t = window.__jimothy.game.scene.getScene('Title');
  const v = t.children.list.find((o) => o.type === 'Video');
  return v ? { alpha: v.alpha, playing: v.isPlaying(), w: v.displayWidth, h: v.displayHeight } : null;
});
const texts = (page) => page.evaluate(() => window.__jimothy.game.scene.getScene('Title').children.list.filter((o) => o.type === 'Text').map((o) => o.text));

{
  const page = await open();
  const v = await video(page);
  check('the title loop plays, drawn 1:1 and faded in', v && v.playing && v.alpha === 1 && v.w === 1280 && v.h === 720, JSON.stringify(v));
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  const t = await texts(page);
  check('no saved game: no Continue card', !t.includes('CONTINUE FROM'), '');
  await page.close();
}
{
  const page = await open({ v: 1, unlocked: ['1-1'], cleared: [], geoducks: {}, lattesTotal: 0, bestTimes: {}, options: { reduceMotion: true } });
  check('Reduce motion keeps the still', (await video(page)) === null, '');
  await page.close();
}
{
  const page = await open({ v: 1, unlocked: ['1-1', '1-2', '1-3', '2-1'], cleared: ['1-1', '1-2', '1-3'], geoducks: { '1-1': [true, true, false] }, lattesTotal: 9, bestTimes: {}, options: {} });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  const t = await texts(page);
  check('the Continue card names the newest stop and the progress', t.includes('CONTINUE FROM') && t.some((x) => x.startsWith('2-1')) && t.some((x) => x.startsWith('3 of 15 stops') && x.includes('2 of 45 geoducks')), t.slice(-4).join(' | '));
  await page.close();
}

await browser.close();
server.kill();
const failed = results.filter(([, ok]) => !ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
