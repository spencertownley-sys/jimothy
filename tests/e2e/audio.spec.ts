import { expect, test } from '@playwright/test';

/** Pretend the player switched away from the game and came back. */
async function leaveAndReturn(page: import('@playwright/test').Page): Promise<void> {
  await page.evaluate(() => {
    let hidden = true;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    document.dispatchEvent(new Event('visibilitychange'));
    hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

/**
 * A phone can kill the game's audio while you're in another app. The next tap after you come
 * back must bring the sound back, music included, instead of leaving the game silent.
 */
test('sound comes back after leaving the game', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto('/');
  await page.waitForFunction(() => window.__jimothy?.activeScenes().includes('Title'), null, { timeout: 30_000 });
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.__jimothy?.audio().context === 'running' && window.__jimothy?.audio().playing === 'title', null, { timeout: 15_000 });

  // the context dies while away (what iPhone does after the lock screen or a call)
  await page.evaluate(() => window.__jimothy!.audio().closeForTest());
  expect(await page.evaluate(() => window.__jimothy!.audio().context)).toBe('closed');
  await leaveAndReturn(page);
  await page.keyboard.press('ArrowDown');
  await page.waitForFunction(() => window.__jimothy?.audio().context === 'running', null, { timeout: 5_000 });
  const after = await page.evaluate(() => window.__jimothy!.audio());
  expect(after.rebuilds).toBe(1);
  expect(after.playing).toBe('title');

  // an ordinary trip away and back on a computer keeps the same context and the music
  await leaveAndReturn(page);
  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(700);
  const again = await page.evaluate(() => window.__jimothy!.audio());
  expect(again.context).toBe('running');
  expect(again.rebuilds).toBe(1);
  expect(again.playing).toBe('title');
  expect(errors).toEqual([]);
});

test.describe('on an iPhone', () => {
  test.use({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' });

  /** iPhone can hand back a context that claims to run but stays silent: a real trip away gets a fresh one. */
  test('coming back after a while starts a fresh audio context on the next tap', async ({ page }) => {
    await page.goto('/');
    await page.waitForFunction(() => window.__jimothy?.activeScenes().includes('Title'), null, { timeout: 30_000 });
    await page.keyboard.press('Space');
    await page.waitForFunction(() => window.__jimothy?.audio().context === 'running' && window.__jimothy?.audio().playing === 'title', null, { timeout: 15_000 });
    await page.evaluate(async () => {
      let hidden = true;
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
      document.dispatchEvent(new Event('visibilitychange'));
      await new Promise((r) => setTimeout(r, 1300));
      hidden = false;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.keyboard.press('ArrowDown');
    await page.waitForFunction(() => window.__jimothy?.audio().context === 'running', null, { timeout: 5_000 });
    const a = await page.evaluate(() => window.__jimothy!.audio());
    expect(a.rebuilds).toBe(1);
    expect(a.playing).toBe('title');
  });
});
