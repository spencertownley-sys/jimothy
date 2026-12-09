// Dev probe: exercises the World 4 (Fremont) mechanisms in the built game and prints results.
// usage: npm run build && node scripts/dev/world4.mjs [scenario] [shotDir]
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
const only = process.argv[2] && process.argv[2] !== 'all' ? process.argv[2] : undefined;
const shots = process.argv[3];
const server = spawn('npx', ['vite', 'preview', '--port', '4180', '--host', '127.0.0.1'], { cwd: process.cwd(), stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2500));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/opt/pw-browsers/chromium', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('console', (m) => { if (m.type() === 'error' || m.text().includes('[level]')) console.log('[console]', m.text()); });
page.on('pageerror', (e) => console.log('[pageerror]', e.stack));
await page.goto('http://127.0.0.1:4180/');
await page.waitForFunction(() => window.__jimothy?.activeScenes().includes('Title'), null, { timeout: 30000 });
const T = 48;
const wait = (ms) => page.waitForTimeout(ms);
const scene = (fn, arg) => page.evaluate(([src, a]) => { const gs = window.__jimothy.game.scene.getScene('Game'); return new Function('gs', 'a', src)(gs, a); }, [fn, arg]);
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
async function apex(ms) {
  let top = Infinity;
  for (let t = 0; t < ms; t += 50) { const p = await player(); top = Math.min(top, p.y); await wait(50); }
  return top;
}

if (run('look')) {
  await level('4-1');
  for (const [n, x, y] of [['4-1a', 14, 560], ['4-1b', 40, 560], ['4-1c', 124, 560], ['4-1d', 145, 560], ['4-1e', 230, 560]]) { await tp(x, y); await wait(700); await shot(n); }
  await level('4-2');
  for (const [n, x, y] of [['4-2a', 6, 2900], ['4-2b', 10, 1760], ['4-2c', 33, 1450], ['4-2d', 38, 200]]) { await tp(x, y); await wait(900); await shot(n); }
  await level('4-B');
  await tp(6, 560); await wait(700); await shot('4-Ba');
  await tp(22, 400); await wait(1500); await shot('4-Bb');
}

if (run('canopy')) {
  await level('4-1');
  // drop onto the first canopy (x 18) from above, holding jump: the big bounce
  await tp(18, 200);
  await page.keyboard.down('ArrowUp');
  const top = await apex(2200);
  await page.keyboard.up('ArrowUp');
  const rise = (9 * T - top) / T;
  check('canopy bounces high (>5 tiles over its top)', rise > 5, `${rise.toFixed(2)} tiles`);
}

if (run('rocket')) {
  await level('4-1');
  await tp(236, 3 * T - 4);
  await wait(800);
  const p = await player();
  check('the rocket nose holds Jimothy', Math.abs(p.y - 3 * T) < 6, `feet y ${p.y.toFixed(0)}`);
  check('rocket-nose Geoduck #3', (await ducks())[2] === true, JSON.stringify(await ducks()));
}

if (run('cyclist')) {
  await level('4-1');
  // wait for the yellow cyclist to roll in, then put Jimothy on their shoulders
  const bike = () => scene("const m = gs.reviewMover(80); return m ? { x: m.x, y: m.top, visible: m.visible } : null;");
  let b = await bike();
  for (let i = 0; i < 60 && !(b && b.visible && b.x > 76 * T && b.x < 80 * T); i++) { await wait(100); b = await bike(); }
  await tpx(b.x, b.y - 4);
  await wait(300);
  const x0 = (await player()).x;
  await wait(1500);
  const x1 = (await player()).x;
  check('riding a cyclist carries Jimothy along', x1 - x0 > 200, `moved ${(x1 - x0).toFixed(0)} px`);
  check('the cyclist delivers Geoduck #1', (await ducks())[0] === true, JSON.stringify(await ducks()));
}

if (run('troll')) {
  await level('4-B');
  await tp(20.5, 9 * T - 4);
  await wait(600);
  const boss = () => scene('const g = gs.arena?.boss; return g && g.alive ? { x: g.x, y: g.y, top: g.body.top, mode: g.mode, hp: g.hp } : undefined;');
  let b = await boss();
  check('the troll wakes when the arena closes', b && b.mode !== 'sleep', JSON.stringify(b));
  // stand on the right-hand pillar (x 34-35, top row 9) and wait for the slam → daze
  await tp(34.5, 9 * T - 4);
  // a slam lasts a few frames: note it from inside the game rather than by polling over the wire
  await scene("window.__sawSlam = false; gs.events.on('postupdate', () => { if (gs.arena?.boss?.mode === 'slam') window.__sawSlam = true; }); return 0;");
  let sawSlam = false, dazed = false;
  for (let i = 0; i < 120 && !dazed; i++) {
    b = await boss();
    if (b?.mode === 'slam' || (await page.evaluate(() => window.__sawSlam))) sawSlam = true;
    if (b?.mode === 'dazed') dazed = true;
    await wait(80);
    const p = await player();
    if (p.y > 9 * T + 4) await tp(34.5, 9 * T - 4);
  }
  check('the troll slams and is dazed after', sawSlam && dazed, JSON.stringify(b));
  const hp0 = b?.hp;
  // drop on his head
  await tpx(b.x, b.top - 40);
  await wait(900);
  b = await boss();
  check('stomping his head while dazed counts', b && b.hp === hp0 - 1, `${hp0} → ${b?.hp}`);
  await shot('4-Bfight');
  // jump to phase 2 and see the wind push
  await scene('const t = gs.arena.boss; t.hp = 3; t.mode = "idle"; return 0;');
  await scene('gs.player.god = true; return 0;');
  await wait(1200); // let him notice he's in phase 2 and the wind pick up
  await tp(32, 560);
  await wait(250);
  // the wind comes in gusts: watch for up to 3 s rather than one fixed window
  const pa = (await player()).x;
  let pb = pa;
  for (let i = 0; i < 15 && pb >= pa - 30; i++) {
    await wait(200);
    pb = Math.min(pb, (await player()).x);
  }
  check('phase 2 wind pushes Jimothy left', pb < pa - 30, `${pa.toFixed(0)} → ${pb.toFixed(0)}`);
  await shot('4-Bwind');
  // finish him: three stomps in phase 2 (any stomp from above counts)
  for (let i = 0; i < 3; i++) {
    b = await boss();
    if (!b) break;
    await scene('gs.player.god = true; return 0;');
    await tpx(b.x, b.top - 40);
    await wait(700);
  }
  const gone = await boss();
  check('three phase-2 stomps befriend the troll', !gone, JSON.stringify(gone));
  const cp = await scene('return gs.run.checkpoint ? gs.run.checkpoint.bossHp ?? null : null;');
  check('the second half of the fight sets a checkpoint', typeof cp === 'number', JSON.stringify(cp));
  await wait(1500);
  await shot('4-Bfriend');
}

console.log(`\n${results.filter((r) => r[1]).length}/${results.length} passed`);
await browser.close();
server.kill();
process.exit(results.every((r) => r[1]) ? 0 : 1);
