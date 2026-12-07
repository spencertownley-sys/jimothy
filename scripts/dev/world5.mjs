// Dev probe: exercises the World 5 (the ferry, home) mechanisms in the built game and prints results.
// usage: npm run build && node scripts/dev/world5.mjs [scenario] [shotDir]
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
const only = process.argv[2] && process.argv[2] !== 'all' ? process.argv[2] : undefined;
const shots = process.argv[3];
const server = spawn('npx', ['vite', 'preview', '--port', '4183', '--host', '127.0.0.1'], { cwd: process.cwd(), stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2500));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/opt/pw-browsers/chromium', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('console', (m) => { if (m.type() === 'error' || m.text().includes('[level]')) console.log('[console]', m.text()); });
page.on('pageerror', (e) => console.log('[pageerror]', e.stack));
await page.goto('http://127.0.0.1:4183/');
await page.waitForFunction(() => window.__jimothy?.activeScenes().includes('Title'), null, { timeout: 30000 });
const T = 48;
const wait = (ms) => page.waitForTimeout(ms);
const scene = (src, arg) => page.evaluate(([s, a]) => { const gs = window.__jimothy.game.scene.getScene('Game'); return new Function('gs', 'a', s)(gs, a); }, [src, arg]);
async function level(id) {
  await page.evaluate((l) => { window.__jimothy.game.registry.remove('run'); window.__jimothy.start('Game', { levelId: l }); }, id);
  await page.waitForFunction((l) => window.__jimothy?.levelId() === l, id, { timeout: 20000 });
  await wait(900);
}
const tpx = (x, y) => page.evaluate(([a, b]) => window.__jimothy.teleport(a, b), [x, y]);
const tp = (tx, y) => tpx(tx * T + 24, y);
const player = () => page.evaluate(() => window.__jimothy.player());
const ducks = () => page.evaluate(() => window.__jimothy.geoducks());
const shot = async (name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
const results = [];
const check = (name, ok, info = '') => { results.push([name, ok]); console.log(ok ? 'PASS' : 'FAIL', name, info); };
const run = (n) => !only || only === n;
const god = () => scene('gs.player.god = true; return 0;');

if (run('deck')) {
  await level('5-1');
  let maxRot = 0;
  for (let i = 0; i < 20; i++) { maxRot = Math.max(maxRot, Math.abs(await scene('return gs.cameras.main.rotation;'))); await wait(150); }
  check('the deck rolls (camera tilt)', maxRot > 0.01, `max ${maxRot.toFixed(3)} rad`);
  await god();
  // gusts: watch the wind over a full cycle
  const seen = new Set();
  for (let i = 0; i < 80; i++) { seen.add(Math.sign(await scene('return gs.wind;'))); await wait(100); }
  check('gusts blow both ways (and drop to calm)', seen.has(-1) && seen.has(1) && seen.has(0), [...seen].join(','));
  await shot('5-1-deck');
}

if (run('crate')) {
  await level('5-1');
  await god();
  const crate = () => scene('const m = gs.reviewMover(139); return m ? { x: m.x, top: m.top } : null;');
  const c0 = await crate();
  await tpx(c0.x, c0.top - 4);
  await wait(300);
  const p0 = (await player()).x;
  let lo = Infinity, hi = -Infinity, plo = Infinity, phi = -Infinity;
  for (let i = 0; i < 30; i++) {
    const c = await crate(); lo = Math.min(lo, c.x); hi = Math.max(hi, c.x);
    const q = await player(); plo = Math.min(plo, q.x); phi = Math.max(phi, q.x);
    await wait(100);
  }
  const p1 = await player();
  check('the cargo crate slides with the swell', hi - lo > 40, `${lo.toFixed(0)}..${hi.toFixed(0)}`);
  check('Jimothy rides the sliding crate', p1.y < 10.5 * T && phi - plo > 40, `x ${plo.toFixed(0)}..${phi.toFixed(0)} (from ${p0.toFixed(0)}), y ${p1.y.toFixed(0)}`);
  await shot('5-1-crate');
}

if (run('orca')) {
  await level('5-1');
  await god();
  // ride the first orca (gap 177-185) from its surfacing point to the far deck
  const orca = () => scene('const m = gs.reviewMover(177); return m ? { x: m.x, top: m.top, visible: m.visible } : null;');
  let o = await orca();
  for (let i = 0; i < 80 && !(o && o.visible && o.x < 178 * T); i++) { await wait(50); o = await orca(); }
  await tpx(o.x, o.top - 4);
  await wait(200);
  const x0 = (await player()).x;
  await wait(1400);
  const p = await player();
  check('an orca carries Jimothy across the water', p.x - x0 > 150 && p.y < 13 * T, `moved ${(p.x - x0).toFixed(0)} px, y ${p.y.toFixed(0)}`);
  await shot('5-1-orca');
  // the long orca carries Geoduck #2
  const long = () => scene('const ms = gs.movers.filter((m) => m.frame && m.frame.name === "orca_back"); const d = gs.reviewGeoduck(1); return d ? { x: d.x, y: d.y } : null;');
  let d = await long();
  for (let i = 0; i < 160 && !(d && d.x > 196 * T); i++) { await wait(50); d = await long(); }
  if (d) { await tpx(d.x, d.y - 20); await wait(400); }
  check('Geoduck #2 rides the long orca', (await ducks())[1] === true, JSON.stringify(await ducks()));
}

if (run('snack')) {
  await level('5-1');
  await god();
  await tp(118, 560);
  await wait(400);
  await page.keyboard.down('ArrowUp'); await wait(250); await page.keyboard.up('ArrowUp');
  await wait(900);
  const d = await scene('return gs.reviewGeoduck(0) ?? null;');
  if (d) { await tpx(d.x, d.y); await wait(400); }
  check('the pretzel sign hides Geoduck #1', (await ducks())[0] === true, JSON.stringify(d));
}

if (run('goose')) {
  await level('5-1');
  await god();
  await tp(246, 560);
  await wait(700);
  const b = await scene('const g = gs.arena?.boss; return g ? { hp: g.hp, max: g.maxHp, mode: g.mode } : null;');
  check('the goose rematch has 2 hp', b && b.hp === 2 && b.max === 2, JSON.stringify(b));
}

if (run('home')) {
  await level('5-2');
  await god();
  await tp(18, 560);
  await wait(2600);
  const n = await scene('return gs.lattes.getChildren().filter((l) => l.x > 22 * 48 && l.x < 26 * 48 && l.active).length;');
  check('a friendly crow drops three lattes', n >= 3, `${n} lattes near x 24`);
  await shot('5-2-crow');
  await tp(108, 560);
  await wait(300);
  await page.keyboard.down('ArrowUp'); await wait(250); await page.keyboard.up('ArrowUp');
  await wait(800);
  const items = await page.evaluate(() => window.__jimothy.items());
  check('the last ? block is empty', items.filter((i) => Math.abs(i.x - 108 * 48 - 24) < 60).length === 0, '');
  await tp(124, 560);
  await wait(1500);
  const scenes = await page.evaluate(() => window.__jimothy.activeScenes());
  check('the cedar hollow ends the level', scenes.includes('LevelClear') || (await player()).fsm === 'Victory', scenes.join(','));
  await shot('5-2-end');
}

console.log(`\n${results.filter((r) => r[1]).length}/${results.length} passed`);
await browser.close();
server.kill();
process.exit(results.every((r) => r[1]) ? 0 : 1);
