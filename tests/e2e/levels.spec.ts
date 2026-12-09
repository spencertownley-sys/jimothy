import { expect, test } from '@playwright/test';

/**
 * Respawning at a checkpoint must not drop Jimothy into an ambush: a parked Rogue E-Scooter he
 * has already passed never fires (Capitol Hill cp1 sits 24 tiles past one), the one ahead of
 * 2-2's cp1 waits until he walks on, and the 4-1 checkpoint is out of the runaway cart's charge
 * range. He stands still for 3 s and lives.
 */
for (const [levelId, x, y] of [['S', 4248, 576], ['4-1', 8040, 576], ['2-2', 3480, 1248]] as const) {
  test(`${levelId}: standing still after a checkpoint respawn is safe`, async ({ page }) => {
    await page.goto('/?nosw');
    await page.waitForFunction(() => window.__jimothy?.activeScenes().includes('Title'), null, { timeout: 30_000 });
    await page.evaluate((id) => window.__jimothy!.start('Game', { levelId: id }), levelId);
    await page.waitForFunction(() => window.__jimothy?.player(), null, { timeout: 20_000 });
    await page.evaluate(([id, cx, cy]) => {
      const run = window.__jimothy!.game.registry.get('run') as { checkpoint: unknown };
      run.checkpoint = { levelId: id, x: cx, y: cy };
      window.__jimothy!.start('Game', { levelId: id });
    }, [levelId, x, y] as const);
    await page.waitForTimeout(300);
    await page.waitForFunction(() => window.__jimothy?.player(), null, { timeout: 20_000 });
    const start = await page.evaluate(() => window.__jimothy!.player()!);
    expect(Math.abs(start.x - x)).toBeLessThan(2);
    for (let i = 0; i < 30; i++) {
      await page.waitForTimeout(100);
      const p = await page.evaluate(() => window.__jimothy!.player());
      expect(p?.fsm).not.toBe('Dead');
    }
    // the scooter he respawned past is gone, not waiting to fire later
    const behind = await page.evaluate((px) => window.__jimothy!.enemies().filter((e) => e.alive && e.id === 'scooter' && e.x < px).length, x);
    expect(behind).toBe(0);
  });
}
