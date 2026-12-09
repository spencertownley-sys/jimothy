// Dev probe: gallery unlocks and viewer, map pips/badges/stamps, the every-geoduck postcard, the
// stats card after the ending, and the speedrun clock, in the built game.
// usage: npm run build && node scripts/dev/replay.mjs
/* global sessionStorage */
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
const server = spawn('npx', ['vite', 'preview', '--port', '4183', '--host', '127.0.0.1'], { cwd: process.cwd(), stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2500));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/opt/pw-browsers/chromium', headless: true });
const results = [];
const check = (name, ok, info = '') => { results.push([name, ok]); console.log(ok ? 'PASS' : 'FAIL', name, info); };
const LEVELS = JSON.parse(readFileSync('src/levels/levels.json', 'utf8'));
const STOPS = (Array.isArray(LEVELS) ? LEVELS : LEVELS.levels).filter((l) => !l.parent && l.file);

/** n geoducks spread over the stops in order, every stop up to there cleared. */
function saveWith(n, extra = {}) {
  const geoducks = {};
  const cleared = [];
  const unlocked = [];
  let left = n;
  for (const l of STOPS) {
    if (left <= 0) break;
    const k = Math.min(3, left);
    geoducks[l.id] = [0, 1, 2].map((i) => i < k);
    cleared.push(l.id);
    unlocked.push(l.id);
    left -= k;
  }
  if (!unlocked.length) unlocked.push('1-1');
  return { v: 1, unlocked, cleared, geoducks, lattesTotal: 12, bestTimes: {}, options: {}, ...extra };
}
async function open(save) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => console.log('[pageerror]', e.stack));
  await page.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('jimothy.save', s); sessionStorage.setItem('seeded', '1'); } }, JSON.stringify(save));
  await page.goto('http://127.0.0.1:4183/');
  await page.waitForFunction(() => window.__jimothy?.activeScenes().includes('Title'), null, { timeout: 30000 });
  return page;
}
const go = async (page, scene, data) => {
  await page.evaluate(([s, d]) => window.__jimothy.start(s, d), [scene, data]);
  await page.waitForFunction((s) => window.__jimothy.activeScenes().includes(s), scene, { timeout: 20000 });
  await page.waitForTimeout(400);
};
const sc = (page, key, src) => page.evaluate(([k, s]) => new Function('sc', s)(window.__jimothy.game.scene.getScene(k)), [key, src]);
const texts = (page, key) => sc(page, key, 'return sc.children.list.flatMap((o) => (o.type === "Container" ? o.list : [o])).filter((o) => o.type === "Text").map((o) => o.text);');
const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('jimothy.save')));

// 1-2. gallery: only unlocked cards load and open; the viewer flips through unlocked ones only
{
  const page = await open(saveWith(10));
  await go(page, 'Gallery');
  const loaded = await page.evaluate(() => ['den', 'porch', 'truck', 'locks_truck', 'goose_gang'].map((k) => window.__jimothy.game.textures.exists(`story:${k}`)));
  check('gallery loads the 4 cards 10 geoducks open, not the 5th', JSON.stringify(loaded) === '[true,true,true,true,false]', JSON.stringify(loaded));
  await sc(page, 'Gallery', 'sc.open(0); return 0;');
  const v0 = await sc(page, 'Gallery', 'return sc.viewing;');
  await sc(page, 'Gallery', 'sc.flip(-1); return 0;');
  const vBack = await sc(page, 'Gallery', 'return sc.viewing;');
  await sc(page, 'Gallery', 'sc.close(); sc.open(8); return 0;');
  const vLocked = await sc(page, 'Gallery', 'return sc.viewing;');
  check('viewer opens a card and ◀ wraps to the last unlocked one', v0 === 0 && vBack === 3, `${v0} → ${vBack}`);
  check('a locked card does not open', vLocked === -1, `${vLocked}`);
  await page.close();
}

// 3-4. map: pips under each stop, Local/Tourist on the card, a stamp for a finished world
{
  const s = saveWith(9, { bestTimes: { '1-1': 80000, '1-2': 200000, '1-3': 90000 } });
  const page = await open(s);
  await go(page, 'WorldMap', { focus: '1-1' });
  const t = await texts(page, 'WorldMap');
  const info1 = await sc(page, 'WorldMap', 'return sc.card.info.text;');
  await sc(page, 'WorldMap', 'sc.moveTo(1); return 0;');
  const info2 = await sc(page, 'WorldMap', 'return sc.card.info.text;');
  check('map card: under par is Local, over par is Tourist', info1.includes('Local') && info2.includes('Tourist'), `${info1} | ${info2}`);
  check('a world with every stop and geoduck gets its stamp', t.includes('ALL GEODUCKS') && t.some((x) => x.startsWith('9 / 9 geoducks here')), t.filter((x) => x.includes('geoduck')).join(' | '));
  await go(page, 'WorldMap', { focus: '2-1' });
  const t2 = await texts(page, 'WorldMap');
  check('an unfinished world has no stamp', !t2.includes('ALL GEODUCKS'), '');
  await page.close();
}

// 5. every geoduck: the postcard once, then the map
{
  const page = await open(saveWith(45));
  await page.evaluate(() => window.__jimothy.start('WorldMap', { focus: '1-1' }));
  await page.waitForFunction(() => window.__jimothy.activeScenes().includes('Intro'), null, { timeout: 20000 });
  const story = await sc(page, 'Intro', 'return sc.beats[0].image;');
  const seen = (await stored(page)).seen;
  await go(page, 'WorldMap', { focus: '1-1' });
  const again = await page.evaluate(() => window.__jimothy.activeScenes());
  check('45 geoducks: the postcard plays once', story === 'story:postcard_all' && seen.includes('postcard-all') && again.includes('WorldMap') && !again.includes('Intro'), `${story} ${JSON.stringify(seen)} ${again}`);
  await page.close();
}

// 6. the ending credits hand over to the stats card
{
  const page = await open(saveWith(20));
  await go(page, 'Credits', { ending: true });
  await sc(page, 'Credits', 'sc.finish(); sc.next(); return 0;');
  await page.waitForFunction(() => window.__jimothy.activeScenes().includes('Stats'), null, { timeout: 10000 });
  const t = await texts(page, 'Stats');
  check("after the ending: Jimothy's Seattle with the save's numbers", t.includes('20 / 45') && t.includes('12'), t.join(' | ').slice(0, 200));
  await page.close();
}

// 7-10. speedrun: the clock runs in levels, shows on the HUD, splits at a world's end; Options zeroes it
{
  const page = await open(saveWith(0, { options: { speedrun: true }, speedrun: { totalMs: 61000, splits: {} } }));
  await page.evaluate(() => { window.__jimothy.game.registry.remove('run'); window.__jimothy.start('Game', { levelId: '1-1' }); });
  await page.waitForFunction(() => window.__jimothy?.levelId() === '1-1', null, { timeout: 20000 });
  await page.waitForTimeout(2500);
  const clock = await sc(page, 'Game', 'return sc.speedrun ? 1 : 0;');
  const hud = await sc(page, 'HUD', 'return sc.runTimer.text;');
  check('speedrun on: the HUD shows the run clock, carried over from the save', clock === 1 && /^RUN 1:0[2-9]\.\d$/.test(hud), hud);
  await sc(page, 'Game', 'sc.def = Object.assign({}, sc.def, { id: "1-3", world: 1 }); sc.finishLevel(5000); return 0;');
  await page.waitForTimeout(300);
  const sp = (await stored(page)).speedrun;
  check("clearing a world's last stop records its split", sp.splits.W1 >= 62000, JSON.stringify(sp));
  await go(page, 'Options', { back: 'Title' });
  await sc(page, 'Options', 'const i = sc.menu.items.findIndex((x) => x.label === "Speedrun timer"); sc.menu.items[i].onSelect(); sc.menu.items[i].onSelect(); return 0;');
  const sp2 = (await stored(page)).speedrun;
  check('turning the speedrun timer back on zeroes the clock', sp2.totalMs === 0 && Object.keys(sp2.splits).length === 0, JSON.stringify(sp2));
  await page.evaluate(() => window.__jimothy.start('Title'));
  await page.waitForTimeout(300);
  await sc(page, 'Title', 'sc.newGame(); return 0;');
  await page.waitForTimeout(300);
  const after = await stored(page);
  check('New Game keeps options (the speedrun timer stays on)', after.options.speedrun === true && after.cleared.length === 0, JSON.stringify(after.options.speedrun));
  await page.close();
}
{
  const page = await open(saveWith(0));
  await page.evaluate(() => { window.__jimothy.game.registry.remove('run'); window.__jimothy.start('Game', { levelId: '1-1' }); });
  await page.waitForFunction(() => window.__jimothy?.levelId() === '1-1', null, { timeout: 20000 });
  await page.waitForTimeout(800);
  const hud = await sc(page, 'HUD', 'return sc.runTimer.text;');
  check('speedrun off: no run clock on the HUD', hud === '', JSON.stringify(hud));
  await page.close();
}

await browser.close();
server.kill();
const failed = results.filter(([, ok]) => !ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
