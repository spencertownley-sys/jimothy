import { expect, test, type Page } from '@playwright/test';

/** Pause and Options > Controls: Enter chooses, and a phone never gets stuck waiting for a key. */

const scenes = (page: Page) => page.evaluate(() => window.__jimothy?.activeScenes() ?? []);
const waitScene = (page: Page, name: string, timeout = 30_000) =>
  page.waitForFunction((n) => window.__jimothy?.activeScenes().includes(n), name, { timeout });

type Controls = { capture: unknown; menu: { items: { label: string }[] } };
const controls = (page: Page) =>
  page.evaluate(() => {
    const j = window.__jimothy as unknown as { game: { scene: { getScene: (k: string) => Controls } } };
    const c = j.game.scene.getScene('Controls');
    return { capture: c.capture !== null, rows: c.menu.items.map((i) => i.label) };
  });

/** Taps a point given in game coordinates (1280 x 720). */
async function tapGame(page: Page, x: number, y: number) {
  const box = (await page.locator('#game canvas').boundingBox())!;
  await page.touchscreen.tap(box.x + (x * box.width) / 1280, box.y + (y * box.height) / 720);
  await page.waitForTimeout(300);
}

test('Enter on a Pause item chooses it instead of resuming', async ({ page }) => {
  await page.goto('/?nosw');
  await waitScene(page, 'Title');
  await page.evaluate(() => window.__jimothy!.start('Game', { levelId: '1-1' }));
  await waitScene(page, 'Game');
  await page.waitForTimeout(1000);
  await page.keyboard.press('Space');
  await waitScene(page, 'Pause');
  const pauseIndex = (n: number) =>
    page.waitForFunction(
      (i) => (window.__jimothy!.game.scene.getScene('Pause') as unknown as { menu: { index: number } }).menu.index === i,
      n,
      { timeout: 5_000 },
    );
  await pauseIndex(0);
  for (let i = 1; i <= 4; i++) {
    await page.keyboard.press('ArrowDown'); // to World Map
    await pauseIndex(i); // CI runs slower than wall-clock: wait for each step to land
  }
  await page.keyboard.press('Enter');
  await waitScene(page, 'WorldMap', 10_000);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true });

  test('Controls has no key or pad rows to get stuck on, and a tap cancels a key capture', async ({ page }) => {
    await page.goto('/?nosw');
    await waitScene(page, 'Title');
    await page.evaluate(() => window.__jimothy!.start('Controls', { back: 'Title' }));
    await waitScene(page, 'Controls');
    expect((await controls(page)).rows).toEqual(['Arrange touch controls', 'Reset controls', 'Back']);

    // once a keyboard is used the key rows come back, and a tap anywhere cancels waiting for a key
    await page.keyboard.press('ShiftLeft');
    await page.evaluate(() => window.__jimothy!.start('Controls', { back: 'Title' }));
    await page.waitForTimeout(400);
    expect((await controls(page)).rows[0]).toBe('Left');
    await tapGame(page, 290, 128); // the Left row
    expect((await controls(page)).capture).toBe(true);
    await tapGame(page, 640, 560); // empty space
    expect((await controls(page)).capture).toBe(false);
    expect(await scenes(page)).toContain('Controls');
  });
});
