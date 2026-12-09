// Dev probe: exercises the secret level (Capitol Hill After Dark) in the built game.
// usage: npm run build && node scripts/dev/secret.mjs [scenario] [shotDir]
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
const only = process.argv[2] && process.argv[2] !== 'all' ? process.argv[2] : undefined;
const shots = process.argv[3];
const server = spawn('npx', ['vite', 'preview', '--port', '4186', '--host', '127.0.0.1'], { cwd: process.cwd(), stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2500));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/opt/pw-browsers/chromium', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.log('[pageerror]', e.stack));
await page.goto('http://127.0.0.1:4186/');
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
const shot = async (name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
const results = [];
const check = (name, ok, info = '') => { results.push([name, ok]); console.log(ok ? 'PASS' : 'FAIL', name, info); };
const run = (n) => !only || only === n;

if (run('unlock')) {
  // 29 geoducks: still locked; 30: the map opens the secret stop
  const save = (n) => {
    const ids = ['1-1', '1-2', '1-3', '2-1', '2-2', '2-3', '3-1', '3-2', '3-3', '4-1', '4-2'];
    const g = {};
    let left = n;
    for (const id of ids) { const k = Math.min(3, left); g[id] = [k > 0, k > 1, k > 2]; left -= k; }
    return JSON.stringify({ v: 1, unlocked: ['1-1', '1-2', '1-3', '2-1', '2-2', '2-3', '3-1', '3-2', '3-3', '4-1', '4-2', '4-B', '5-1', '5-2'], cleared: ['5-2'], geoducks: g, lattesTotal: 0, bestTimes: {}, options: {} });
  };
  for (const n of [29, 30]) {
    await page.evaluate((s) => localStorage.setItem('jimothy.save', s), save(n));
    await page.goto('http://127.0.0.1:4186/');
    await page.waitForFunction(() => window.__jimothy?.activeScenes().includes('Title'), null, { timeout: 30000 });
    await page.evaluate(() => window.__jimothy.start('WorldMap', { focus: '5-2' }));
    await wait(1500);
    const unlocked = await page.evaluate(() => JSON.parse(localStorage.getItem('jimothy.save')).unlocked.includes('S'));
    check(`${n} geoducks ${n >= 30 ? 'opens' : 'keeps closed'} the secret stop`, unlocked === n >= 30, String(unlocked));
    if (n >= 30) await shot('secret-unlock');
  }
  await page.keyboard.press('ArrowRight');
  await wait(2500);
  const scenes = await page.evaluate(() => window.__jimothy.activeScenes());
  await shot('secret-map');
  check('stepping right off the ferry map reaches Capitol Hill', scenes.includes('WorldMap'), scenes.join(','));
  await page.evaluate(() => localStorage.removeItem('jimothy.save'));
}

if (run('rainbow')) {
  await level('S');
  await tp(102, 560);
  await wait(400);
  const f = await scene('return gs.player.flannelMs;');
  check('the rainbow crosswalk makes Jimothy invincible', f > 0, `flannel ${f.toFixed(0)} ms`);
  for (let i = 0; i < 14; i++) { await page.keyboard.down('ArrowRight'); await wait(120); }
  await page.keyboard.up('ArrowRight');
  const p = await player();
  const hits = await scene('return gs.player.hitsTaken;');
  check('…and ploughs through the crowd on it', p.fsm !== 'Dead' && hits === 0, `x ${(p.x / T).toFixed(1)}, hits ${hits}`);
  await shot('secret-rainbow');
  await tp(140, 560);
  await wait(1500);
  const f2 = await scene('return gs.player.flannelMs;');
  check('stepping off, the invincibility fades', f2 === 0, `flannel ${f2.toFixed(0)} ms`);
}

if (run('tea')) {
  await level('S');
  await tp(70, 300);
  await page.keyboard.down('ArrowUp');
  let top = Infinity;
  for (let i = 0; i < 40; i++) { top = Math.min(top, (await player()).y); await wait(50); }
  await page.keyboard.up('ArrowUp');
  check('a giant bubble tea bounces high', top < 5 * T, `apex row ${(top / T).toFixed(1)}`);
}

if (run('dj')) {
  await level('S');
  await scene('gs.player.god = true; return 0;');
  await tp(262, 560);
  await wait(800);
  const boss = () => scene('const g = gs.arena?.boss; return g && g.alive ? { x: g.x, y: g.y, top: g.body.top, mode: g.mode, hp: g.hp, waves: g.waveCount } : null;');
  let b = await boss();
  check('the Crow DJ wakes when the arena closes', b && b.mode !== 'sleep', JSON.stringify(b));
  let sawWave = false;
  let dazed = false;
  for (let i = 0; i < 120 && !dazed; i++) { b = await boss(); if (b.waves > 0) sawWave = true; if (b.mode === 'dazed') dazed = true; await wait(80); }
  check('he drops a volley of sound waves, then gets dizzy', sawWave && dazed, JSON.stringify(b));
  await shot('secret-dj');
  for (let k = 0; k < 3; k++) {
    for (let i = 0; i < 160; i++) { b = await boss(); if (!b || b.mode === 'dazed') break; await wait(80); }
    if (!b) break;
    await tpx(b.x, b.top - 40);
    await wait(700);
  }
  b = await boss();
  check('three stomps and the DJ hands over the stage', !b, JSON.stringify(b));
  await scene('gs.player.god = false; return 0;');
}

if (run('wave')) {
  await level('S');
  await tp(262, 560);
  await wait(600);
  const hits0 = await scene('return gs.player.hitsTaken;');
  for (let i = 0; i < 100; i++) { const w = await scene('const g = gs.arena?.boss; return g ? g.waveCount : 0;'); if (w > 0) break; await wait(80); }
  await wait(4000);
  const hits1 = await scene('return gs.player.hitsTaken;');
  check('a low sound wave hurts Jimothy on the floor', hits1 > hits0, `${hits0} → ${hits1}`);
}

console.log(`\n${results.filter((r) => r[1]).length}/${results.length} passed`);
await browser.close();
server.kill();
process.exit(results.every((r) => r[1]) ? 0 : 1);
