import { expect, test, type Page } from '@playwright/test';

/** Boot to the title, then straight into a level (no saved run carried over). */
async function play(page: Page, levelId: string): Promise<void> {
  await page.goto('/');
  await page.waitForFunction(() => window.__jimothy?.activeScenes().includes('Title'), null, { timeout: 30_000 });
  await page.evaluate((id) => window.__jimothy?.start('Game', { levelId: id }), levelId);
  await page.waitForFunction(() => window.__jimothy?.activeScenes().includes('Game'), null, { timeout: 15_000 });
  await page.waitForTimeout(600);
}

/** Runs `src` in the page with `gs` bound to the live GameScene (its private fields included). */
function inGame<T>(page: Page, src: string): Promise<T> {
  return page.evaluate((body) => {
    const game = (window as unknown as { __jimothy: { game: { scene: { getScene: (k: string) => unknown } } } }).__jimothy.game;
    return new Function('gs', body)(game.scene.getScene('Game')) as T;
  }, src);
}

async function respawn(page: Page): Promise<void> {
  await inGame(page, 'gs.player.iframesMs = 0; gs.player.die();');
  await page.waitForFunction(() => window.__jimothy?.player()?.fsm === 'Dead');
  await page.waitForFunction(() => {
    const p = window.__jimothy?.player();
    return !!p && p.fsm !== 'Dead';
  }, null, { timeout: 15_000 });
  await page.waitForTimeout(300);
}

test('holding Left at the start of 1-1 stops at the edge of the map instead of falling off it', async ({ page }) => {
  await play(page, '1-1');
  const lives = await inGame<number>(page, 'return gs.run.lives');
  await page.keyboard.down('ArrowLeft');
  await page.waitForTimeout(1800);
  await page.keyboard.up('ArrowLeft');
  const p = await page.evaluate(() => window.__jimothy?.player());
  expect(p!.fsm).not.toBe('Dead');
  expect(p!.x).toBeGreaterThanOrEqual(0);
  expect(await inGame<number>(page, 'return gs.run.lives')).toBe(lives);
});

test('1-3 goose: a fight resumed after a loss is not clean, and once beaten it stays beaten', async ({ page }) => {
  await play(page, '1-3');
  const arenaX = await inGame<number>(page, 'return gs.arena.rect.x');
  await page.evaluate((x) => window.__jimothy?.teleport(x, 300), arenaX + 6 * 48);
  await page.waitForFunction(() => window.__jimothy?.activeScenes().includes('Game'));
  await expect.poll(() => inGame<boolean>(page, 'return gs.arena.engaged'), { timeout: 15_000 }).toBe(true);

  // into the second half (the mid-fight checkpoint), then lose
  await inGame(page, 'const b = gs.arena.boss; b.hp = b.def.params.phase2Hp; gs.bossCheckpoint(b);');
  await respawn(page);
  expect(await inGame<boolean>(page, 'return gs.arena.resumed')).toBe(true);

  // win from the checkpoint without a scratch: no "Not a scratch!" geoduck for this fight
  await inGame(page, 'const b = gs.arena.boss; b.mode = "stun"; b.onStomp(gs.enemyContext(0));');
  await page.waitForTimeout(300);
  expect(await inGame<number[]>(page, 'return gs.geoducks.getChildren().map((d) => d.index)')).not.toContain(2);
  expect(await inGame<boolean | undefined>(page, 'return gs.run.checkpoint.bossBeaten')).toBe(true);

  // walking back to the checkpoint he skipped doesn't undo the win
  await page.evaluate(() => window.__jimothy?.teleport(119.5 * 48, 10 * 48));
  // the flag trips on the next physics overlap: wait for it rather than a fixed delay (CI runs slow)
  await expect.poll(() => inGame<boolean>(page, 'return gs.checkpoints.getChildren().some((c) => c.activated)'), { timeout: 15_000 }).toBe(true);
  expect(await inGame<boolean | undefined>(page, 'return gs.run.checkpoint.bossBeaten')).toBe(true);

  // a loss after the win: back past the fight, the arena open and the goose gone
  await respawn(page);
  const after = await inGame<{ done: boolean; engaged: boolean; boss: boolean; x: number; right: number }>(
    page,
    'return { done: gs.arena.done, engaged: gs.arena.engaged, boss: !!gs.arena.boss, x: gs.player.x, right: gs.arena.rect.right }',
  );
  expect(after).toMatchObject({ done: true, engaged: false, boss: false });
  expect(after.x).toBeGreaterThan(after.right - 3 * 48);
});

test('boss fights say how to win under the banner, and the line changes with the phase', async ({ page }) => {
  await play(page, '1-3');
  const arenaX = await inGame<number>(page, 'return gs.arena.rect.x');
  await page.evaluate((x) => window.__jimothy?.teleport(x, 300), arenaX + 6 * 48);
  await inGame(page, 'gs.player.god = true;');
  const hudTip = (): Promise<string> =>
    page.evaluate(() => {
      const hud = (window as unknown as { __jimothy: { game: { scene: { getScene: (k: string) => { boss?: { getByName: (n: string) => { list: { text?: string }[] } | null } } } } } }).__jimothy.game.scene.getScene('HUD');
      return hud.boss?.getByName('bossTip')?.list[1]?.text ?? '';
    });
  // the boss card says it big first, then it moves under the banner for the rest of the fight
  await page.waitForFunction(() => window.__jimothy?.activeScenes().includes('Game'));
  await expect.poll(() => inGame<string>(page, "return gs.children.list.filter((o) => o.type === 'Text' && o.depth === 61).map((o) => o.text).join('|')")).toContain('stomp');
  // the card hands over after 3.2 s of game time, which runs slower than wall-clock on CI: wait on the game clock
  await expect
    .poll(() => inGame<boolean>(page, 'return gs.arena.tipFromMs > 0 && gs.timeMs >= gs.arena.tipFromMs'), { timeout: 30_000 })
    .toBe(true);
  await expect.poll(hudTip).toMatch(/charge.*stomp/i);
  const first = await hudTip();
  await inGame(page, 'const b = gs.arena.boss; b.mode = "stun"; b.onStomp(gs.enemyContext(0)); b.mode = "stun"; b.onStomp(gs.enemyContext(0));');
  await expect.poll(hudTip).not.toBe(first);
  expect(await hudTip()).toMatch(/there and back/);
});
