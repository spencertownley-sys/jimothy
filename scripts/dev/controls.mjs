// Dev probe: remapped keys and pad buttons, assist options, 1-1 hints and the touch arrange mode,
// in the built game. usage: npm run build && node scripts/dev/controls.mjs
/* global document, getComputedStyle */
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
const server = spawn('npx', ['vite', 'preview', '--port', '4182', '--host', '127.0.0.1'], { cwd: process.cwd(), stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2500));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/opt/pw-browsers/chromium', headless: true });
const results = [];
const check = (name, ok, info = '') => { results.push([name, ok]); console.log(ok ? 'PASS' : 'FAIL', name, info); };

/** Fresh page with this save in localStorage (options merged over the defaults by the game). */
async function open(options = {}, query = '') {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => console.log('[pageerror]', e.stack));
  const save = { v: 1, unlocked: ['1-1'], cleared: [], geoducks: {}, lattesTotal: 0, bestTimes: {}, options };
  await page.addInitScript((s) => localStorage.setItem('jimothy.save', s), JSON.stringify(save));
  await page.goto(`http://127.0.0.1:4182/${query}`);
  await page.waitForFunction(() => window.__jimothy?.activeScenes().includes('Title'), null, { timeout: 30000 });
  return page;
}
async function level(page, id) {
  await page.evaluate((l) => { window.__jimothy.game.registry.remove('run'); window.__jimothy.start('Game', { levelId: l }); }, id);
  await page.waitForFunction((l) => window.__jimothy?.levelId() === l, id, { timeout: 20000 });
  await page.waitForTimeout(900);
}
const gs = (page, src) => page.evaluate((s) => new Function('gs', s)(window.__jimothy.game.scene.getScene('Game')), src);

// 1. a remapped jump key jumps; the old one doesn't
{
  const page = await open({ keymap: { jump: 'KeyZ' } });
  await level(page, '1-1');
  await page.keyboard.down('ArrowUp');
  await page.waitForTimeout(250);
  const vyOld = await gs(page, 'return gs.player.body.velocity.y;');
  await page.keyboard.up('ArrowUp');
  await page.waitForTimeout(600);
  await page.keyboard.down('KeyZ');
  await page.waitForTimeout(120);
  const vyNew = await gs(page, 'return gs.player.body.velocity.y;');
  await page.keyboard.up('KeyZ');
  check('remapped jump key (Z) jumps', vyNew < -200, `vy ${vyNew.toFixed(0)}`);
  check('the old jump key (↑) no longer jumps', Math.abs(vyOld) < 5, `vy ${vyOld.toFixed(0)}`);
  await page.close();
}

// 2. the Controls screen captures a key and swaps a clash
{
  const page = await open();
  await page.evaluate(() => window.__jimothy.start('Controls', { back: 'Title' }));
  await page.waitForFunction(() => window.__jimothy.activeScenes().includes('Controls'));
  await page.evaluate(() => window.__jimothy.game.scene.getScene('Controls').startCapture({ kind: 'key', key: 'jump' }));
  await page.keyboard.press('KeyX');
  await page.evaluate(() => window.__jimothy.game.scene.getScene('Controls').startCapture({ kind: 'key', key: 'a' }));
  await page.keyboard.press('KeyX'); // already Jump: Jump takes A's old key
  const km = await page.evaluate(() => JSON.parse(localStorage.getItem('jimothy.save')).options.keymap);
  check('Controls saves a captured key', km.a === 'KeyX', JSON.stringify(km));
  check('a clashing key swaps instead of leaving Jump unbound', km.jump === 'KeyA', JSON.stringify(km));
  await page.close();
}

// 3. assist: an extra heart soaks a hit, lives never drop, a slower world
{
  const page = await open({ assist: { shield: 1, infiniteLives: true, speed: 0.7 } });
  await level(page, '1-1');
  const before = await gs(page, 'return [gs.player.power, gs.player.shield];');
  await gs(page, "gs.player.power = 'big'; gs.player.hurt(); return 0;");
  const after = await gs(page, 'return [gs.player.power, gs.player.shield];');
  check('an extra heart takes the hit instead of the power-up', after[0] === 'big' && after[1] === 0, `${JSON.stringify(before)} → ${JSON.stringify(after)}`);
  const lives0 = await gs(page, 'return gs.run.lives;');
  await gs(page, 'gs.onPlayerDied(); return 0;');
  await page.waitForTimeout(1200);
  const lives1 = await gs(page, 'return gs.run.lives;');
  check('infinite lives: dying keeps the count', lives1 === lives0, `${lives0} → ${lives1}`);
  const ts = await gs(page, 'return [gs.physics.world.timeScale, gs.time.timeScale];');
  check('game speed 70% slows physics and timers', Math.abs(ts[0] - 1 / 0.7) < 0.01 && Math.abs(ts[1] - 0.7) < 0.01, JSON.stringify(ts));
  await page.close();
}

// 4. hints: shown in a fresh 1-1, not once they're done
{
  const page = await open();
  await level(page, '1-1');
  await page.waitForTimeout(600);
  const shown = await page.evaluate(() => Boolean(window.__jimothy.game.scene.getScene('HUD').hintBox));
  check('first-play hint appears in 1-1', shown);
  await page.close();
  const page2 = await open({ hintsDone: true });
  await level(page2, '1-1');
  await page2.waitForTimeout(600);
  const shown2 = await page2.evaluate(() => Boolean(window.__jimothy.game.scene.getScene('HUD').hintBox));
  check('no hints once they are done', !shown2);
  await page2.close();
}

// 5. touch: arrange mode resizes and moves the controls and saves it
{
  const page = await open({}, '?touch=1');
  const size0 = await page.evaluate(() => getComputedStyle(document.querySelector('.jt-shell')).getPropertyValue('--jt-size'));
  await page.evaluate(() => window.__jimothy.start('Controls', { back: 'Title' }));
  await page.waitForFunction(() => window.__jimothy.activeScenes().includes('Controls'));
  await page.evaluate(() => window.__jimothy.game.scene.getScene('Controls').arrangeTouch());
  await page.click('.jt-edit button[data-act=bigger]');
  await page.click('.jt-edit button[data-act=swap]');
  const grp = await page.locator('.jt-left .jt-group').boundingBox();
  await page.mouse.move(grp.x + grp.width / 2, grp.y + grp.height / 2);
  await page.mouse.down();
  await page.mouse.move(grp.x + grp.width / 2, 200, { steps: 6 });
  await page.mouse.up();
  await page.click('.jt-edit button[data-act=done]');
  const t = await page.evaluate(() => JSON.parse(localStorage.getItem('jimothy.save')).options.touchUi);
  const swapped = await page.evaluate(() => document.querySelector('.jt-shell').classList.contains('is-swapped'));
  check('arrange mode saves a bigger size', t.size > 1, `${size0 || '1'} → ${t.size}`);
  check('arrange mode swaps sides', t.swap && swapped);
  check('dragging the d-pad moves it up', t.dpadY < 0.6, `dpadY ${t.dpadY.toFixed(2)}`);
  check('the edit panel closes on Done', (await page.locator('.jt-edit').count()) === 0);
  await page.close();
}

const failed = results.filter(([, ok]) => !ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
await browser.close();
server.kill();
process.exit(failed ? 1 : 0);
