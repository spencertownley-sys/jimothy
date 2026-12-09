import { expect, test, type Page } from '@playwright/test';

/**
 * Phones, a gamepad and offline play, emulated in Chromium. Real hardware still needs a hand-check
 * (docs/QA_CHECKLIST.md), but these catch a broken touch layout, a pad that can't start the game,
 * or a service worker that doesn't bring the game back without a connection.
 */

const scenes = (page: Page) => page.evaluate(() => window.__jimothy?.activeScenes() ?? []);
const waitScene = (page: Page, name: string, timeout = 30_000) =>
  page.waitForFunction((n) => window.__jimothy?.activeScenes().includes(n), name, { timeout });

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('GL Driver')) errors.push(m.text());
  });
  return errors;
}

/** Waits (up to 10 s) until Jimothy is past x: distance, not a fixed time, so a slow machine still passes. */
const movedPast = (page: Page, x: number) =>
  page.waitForFunction((x1) => (window.__jimothy?.player()?.x ?? 0) > x1, x, { timeout: 10_000 });

/** Presses one of the on-screen buttons the way a finger does: down, a short hold, up. */
async function press(page: Page, sel: string, ms = 120, fx = 0.5, fy = 0.5) {
  const box = await page.locator(sel).boundingBox();
  expect(box, `${sel} is on screen`).toBeTruthy();
  await page.mouse.move(box!.x + box!.width * fx, box!.y + box!.height * fy);
  await page.mouse.down();
  await page.waitForTimeout(ms);
  await page.mouse.up();
}

const phones = [
  { name: 'iPhone 13', viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' },
  { name: 'Pixel 7', viewport: { width: 863, height: 360 }, deviceScaleFactor: 2.625, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36' },
];

for (const phone of phones) {
  test.describe(`${phone.name}, held sideways`, () => {
    test.use({ viewport: phone.viewport, deviceScaleFactor: phone.deviceScaleFactor, userAgent: phone.userAgent, isMobile: true, hasTouch: true });

    test('shows the touch controls and plays 1-1 by tapping', async ({ page }) => {
      const errors = watchErrors(page);
      await page.goto('/?nosw');
      await waitScene(page, 'Title');
      await expect(page.locator('.jt-a')).toBeVisible();
      await expect(page.locator('.jt-jump')).toBeVisible();
      await expect(page.locator('.jt-dpad')).toBeVisible();
      // the canvas and the controls both fit the screen, with nothing off the edge
      const width = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(width).toBeLessThanOrEqual(phone.viewport.width);

      await press(page, '.jt-a'); // Press Start → menu
      await page.waitForTimeout(300);
      await press(page, '.jt-a'); // New Game
      await waitScene(page, 'Intro');
      await press(page, '.jt-pause'); // skip the opening
      await waitScene(page, 'WorldMap');
      await page.waitForTimeout(300);
      await press(page, '.jt-a'); // into 1-1
      await waitScene(page, 'Game');
      await page.waitForTimeout(600);
      const start = await page.evaluate(() => window.__jimothy!.player()!);
      // hold right on the d-pad until he's run 150 px (waiting on distance, not time, for slow CI machines)
      const pad = (await page.locator('.jt-dpad').boundingBox())!;
      await page.mouse.move(pad.x + pad.width * 0.88, pad.y + pad.height * 0.5);
      await page.mouse.down();
      await movedPast(page, start.x + 150);
      await page.mouse.up();
      const end = await page.evaluate(() => window.__jimothy!.player()!);
      expect(end.x).toBeGreaterThan(start.x + 150);
      expect(errors).toEqual([]);
    });
  });
}

test('a gamepad starts a game and runs Jimothy', async ({ page }) => {
  const errors = watchErrors(page);
  // a standard-mapping pad the test holds buttons on: window.__pad = set of pressed button indexes
  await page.addInitScript(() => {
    const w = window as unknown as { __pad: Set<number> };
    w.__pad = new Set<number>();
    const pad = () => ({
      id: 'Test pad (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', timestamp: performance.now(), axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: w.__pad.has(i), touched: w.__pad.has(i), value: w.__pad.has(i) ? 1 : 0 })),
      vibrationActuator: null,
    });
    Object.defineProperty(navigator, 'getGamepads', { value: () => [pad(), null, null, null], configurable: true });
  });
  const hold = async (button: number, ms = 150) => {
    await page.evaluate((b) => (window as unknown as { __pad: Set<number> }).__pad.add(b), button);
    await page.waitForTimeout(ms);
    await page.evaluate((b) => (window as unknown as { __pad: Set<number> }).__pad.delete(b), button);
    await page.waitForTimeout(150);
  };
  await page.goto('/?nosw');
  await waitScene(page, 'Title');
  await hold(9); // Start → menu
  await page.waitForTimeout(200);
  await hold(0); // A: New Game
  await waitScene(page, 'Intro');
  await hold(9); // Start skips the opening
  await waitScene(page, 'WorldMap');
  await page.waitForTimeout(300);
  await hold(0); // into 1-1
  await waitScene(page, 'Game');
  await page.waitForTimeout(600);
  const start = await page.evaluate(() => window.__jimothy!.player()!);
  await page.evaluate(() => (window as unknown as { __pad: Set<number> }).__pad.add(15)); // hold d-pad right
  await movedPast(page, start.x + 150);
  await page.evaluate(() => (window as unknown as { __pad: Set<number> }).__pad.delete(15));
  const end = await page.evaluate(() => window.__jimothy!.player()!);
  expect(end.x).toBeGreaterThan(start.x + 150);
  // a desktop with a pad shows no on-screen buttons
  expect(await page.locator('.jt-a').count()).toBe(0);
  expect(await scenes(page)).toContain('Game');
  expect(errors).toEqual([]);
});

test('once visited, the game starts and plays all of World 1 offline', async ({ page, context }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await waitScene(page, 'Title');
  // the service worker has installed (its boot pack cached) and controls the page
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) await new Promise((r) => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }));
  });
  const cached = await page.evaluate(async () => {
    const keys = await caches.keys();
    const c = await caches.open(keys.find((k) => k.startsWith('jimothy-'))!);
    return (await c.keys()).length;
  });
  expect(cached).toBeGreaterThan(50);

  await context.setOffline(true);
  const errors = watchErrors(page);
  await page.reload();
  await waitScene(page, 'Title');
  await page.keyboard.press('Space');
  await page.waitForTimeout(300);
  await page.keyboard.press('Space'); // New Game
  await waitScene(page, 'Intro');
  await page.waitForTimeout(800); // the opening's first painting comes from the cache
  const missing = await page.evaluate(() => {
    const tx = window.__jimothy!.game.textures;
    return ['story:den', 'story:porch'].filter((k) => !tx.exists(k));
  });
  expect(missing).toEqual([]);
  await page.keyboard.press('Space');
  await waitScene(page, 'WorldMap');
  await page.waitForTimeout(300);
  await page.keyboard.press('Space');
  await waitScene(page, 'Game');
  await page.waitForTimeout(600);
  expect(await page.evaluate(() => window.__jimothy!.levelId())).toBe('1-1');
  // the rest of World 1 came with that first visit too: the Locks' and the beach's tiles, not just their maps
  for (const id of ['1-2', '1-3']) {
    await page.evaluate((levelId) => window.__jimothy!.start('Game', { levelId }), id);
    await page.waitForFunction((l) => window.__jimothy?.levelId() === l, id, { timeout: 15_000 });
    const tiles = await page.evaluate(() => ['tiles:locks', 'tiles:beach'].filter((k) => !window.__jimothy!.game.textures.exists(k)));
    expect(tiles, `World 1 tiles missing offline in ${id}`).toEqual([]);
  }
  // a stop never played online goes back to the map with a note, not a blank screen
  await page.evaluate(() => window.__jimothy!.start('Game', { levelId: '2-1' }));
  await waitScene(page, 'WorldMap', 15_000);
  expect(await scenes(page)).not.toContain('Game');
  // a page in the game's folder that isn't the game says it's offline instead of coming up blank
  const other = await context.newPage();
  await other.goto('/launch/?utm=x');
  await expect(other.locator('body')).toContainText("You're offline");
  await other.close();
  // music falls back to its synthesized version offline, so only real errors count here
  expect(errors.filter((e) => !/Failed to load resource|ERR_INTERNET_DISCONNECTED|net::/.test(e))).toEqual([]);
});

test('installed as an app, it fetches the other worlds for offline play too', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto('/?cacheall'); // stands in for display-mode: standalone, which a test can't emulate
  await waitScene(page, 'Title');
  await page.waitForFunction(async () => {
    const keys = await caches.keys();
    const name = keys.find((k) => k.startsWith('jimothy-'));
    if (!name) return false;
    const c = await caches.open(name);
    return Boolean((await c.match('assets/maps/5-2.tmj')) && (await c.match('assets/story/cedar.jpg')));
  }, null, { timeout: 150_000, polling: 1000 });
});
