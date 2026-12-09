import { expect, test, type Page } from '@playwright/test';

const route = ['1-1', '1-2', '1-3', '2-1', '2-2', '2-3', '3-1', '3-2', '3-3', '4-1', '4-2'];

async function bootWith(page: Page, save: object): Promise<void> {
  await page.goto('/?nosw');
  await page.evaluate((s) => localStorage.setItem('jimothy.save', s), JSON.stringify(save));
  await page.goto('/?nosw');
  await page.waitForFunction(() => window.__jimothy?.activeScenes().includes('Title'), null, { timeout: 30_000 });
}

const mapAt = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const m = window.__jimothy!.game.scene.getScene('WorldMap') as unknown as { levels: { id: string }[]; index: number };
    return m.levels[m.index].id;
  });

/** 30 geoducks open the secret stop; Continue still goes to the real next stop, and the map can get back from S. */
test('the secret stop never traps Continue', async ({ page }) => {
  const geoducks: Record<string, boolean[]> = {};
  for (const id of route.slice(0, 10)) geoducks[id] = [true, true, true];
  await bootWith(page, { v: 1, unlocked: route, cleared: route.slice(0, 10), geoducks, lattesTotal: 0, bestTimes: {}, options: {} });
  await page.evaluate(() => window.__jimothy!.start('WorldMap'));
  await page.waitForFunction(() => window.__jimothy?.activeScenes().includes('WorldMap'));
  await page.waitForTimeout(300);
  expect(await mapAt(page)).toBe('4-2');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('jimothy.save')!).unlocked)).toContain('S');
  // → past the furthest open stop reaches the secret stop; ← comes back to 4-2
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(() => (window.__jimothy!.game.scene.getScene('WorldMap') as unknown as { world: number }).world === 6, null, { timeout: 15_000 });
  await page.waitForTimeout(300);
  expect(await mapAt(page)).toBe('S');
  await page.keyboard.press('ArrowLeft');
  await page.waitForFunction(() => (window.__jimothy!.game.scene.getScene('WorldMap') as unknown as { world: number }).world === 4, null, { timeout: 15_000 });
  await page.waitForTimeout(300);
  expect(await mapAt(page)).toBe('4-2');
  // wander back to world 3, then Title > Continue: the map must not reopen where it was last left
  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(200);
  await page.keyboard.press('ArrowLeft');
  await page.waitForFunction(() => (window.__jimothy!.game.scene.getScene('WorldMap') as unknown as { world: number }).world === 3, null, { timeout: 15_000 });
  await page.evaluate(() => window.__jimothy!.start('Title'));
  await page.waitForFunction(() => window.__jimothy?.activeScenes().includes('Title'));
  await page.evaluate(() => window.__jimothy!.game.scene.getScene('Title').scene.start('WorldMap'));
  await page.waitForFunction(() => (window.__jimothy!.game.scene.getScene('WorldMap') as unknown as { world: number }).world === 4, null, { timeout: 15_000 });
  await page.waitForTimeout(300);
  expect(await mapAt(page)).toBe('4-2');
});

/** Pause > Options > Speedrun timer on: the rest of the level counts as soon as play resumes. */
test('speedrun timer switched on mid-level starts counting on resume', async ({ page }) => {
  await bootWith(page, { v: 1, unlocked: ['1-1'], cleared: [], geoducks: {}, lattesTotal: 0, bestTimes: {}, options: { speedrun: false } });
  await page.evaluate(() => window.__jimothy!.start('Game', { levelId: '1-1' }));
  await page.waitForFunction(() => window.__jimothy?.levelId() === '1-1', null, { timeout: 30_000 });
  await page.waitForTimeout(500);
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.__jimothy?.activeScenes().includes('Pause'));
  await page.evaluate(() => window.__jimothy!.game.scene.getScene('Pause').scene.start('Options', { back: 'Pause', levelId: '1-1', resumeGame: true }));
  await page.waitForFunction(() => window.__jimothy?.activeScenes().includes('Options'));
  await page.waitForTimeout(200);
  // the menu reads presses per frame, so wait for each move to land (CI runs slower than wall-clock)
  const menuIndex = (): Promise<number> => page.evaluate(() => (window.__jimothy!.game.scene.getScene('Options') as unknown as { menu: { index: number } }).menu.index);
  for (let i = 1; i <= 3; i++) {
    await page.keyboard.press('ArrowDown');
    await page.waitForFunction((n) => (window.__jimothy!.game.scene.getScene('Options') as unknown as { menu: { index: number } }).menu.index === n, i, { timeout: 5_000 });
  }
  expect(await menuIndex()).toBe(3);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('jimothy.save')!).options.speedrun === true, null, { timeout: 5_000 });
  await page.evaluate(() => (window.__jimothy!.game.scene.getScene('Options') as unknown as { back: () => void }).back());
  await page.waitForFunction(() => window.__jimothy?.activeScenes().includes('Pause'));
  await page.waitForTimeout(200);
  await page.keyboard.press('Space'); // resume
  await page.waitForFunction(
    () => /^RUN 0:0[1-9]/.test((window.__jimothy!.game.scene.getScene('HUD') as unknown as { runTimer: { text: string } }).runTimer.text),
    null,
    { timeout: 10_000 },
  );
});
