import { expect, test, type Page } from '@playwright/test';

/** A save with a few stops cleared: enough for Continue and a "Start over?" question. */
const SAVE = { v: 1, unlocked: ['1-1', '1-2', '1-3', '2-1'], cleared: ['1-1', '1-2', '1-3'], geoducks: {}, lattesTotal: 5, bestTimes: {}, options: {} };

interface MenuView { index: number; label: string; color: string; textWidth: number; underlineWidth: number; y: number }

/** The open menu of a scene: where its cursor is and how that row is drawn. */
const menuOf = (page: Page, key: string): Promise<MenuView | null> =>
  page.evaluate((k) => {
    type T = { text: string; width: number; y: number; style: { color: string } };
    type M = { index: number; texts: T[]; underline: { width: number }; container: { y: number } };
    const game = (window.__jimothy as unknown as { game: { scene: { getScene: (s: string) => { menu?: M } } } }).game;
    const m = game.scene.getScene(k).menu;
    if (!m) return null;
    const t = m.texts[m.index];
    return { index: m.index, label: t.text, color: t.style.color, textWidth: Math.round(t.width), underlineWidth: Math.round(m.underline.width), y: t.y + m.container.y };
  }, key);

const waitScene = (page: Page, key: string) => page.waitForFunction((k) => window.__jimothy?.activeScenes().includes(k), key, { timeout: 30_000 });
const cleared = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem('jimothy.save') ?? '{}') as { cleared?: string[] }).cleared?.length ?? 0);

test.beforeEach(async ({ page }) => {
  await page.addInitScript((s) => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem('jimothy.save', s);
      sessionStorage.setItem('seeded', '1');
    }
  }, JSON.stringify(SAVE));
  await page.goto('/?nosw');
  await waitScene(page, 'Title');
});

test('with a save the title menu starts on Continue and New Game asks before erasing', async ({ page }) => {
  await page.keyboard.press('Enter'); // PRESS START
  await page.waitForTimeout(300);
  const menu = (await menuOf(page, 'Title'))!;
  expect(menu.label).toBe('Continue');
  // the selected row is drawn selected from the start: amber, underlined all the way
  expect(menu.color).toBe('#F2B35B');
  expect(menu.underlineWidth).toBe(menu.textWidth);

  await page.keyboard.press('ArrowUp'); // New Game
  await page.waitForTimeout(150);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.__jimothy!.activeScenes())).toEqual(['Title']);
  expect((await menuOf(page, 'Title'))!.label).toBe('No, keep playing');
  await page.keyboard.press('Enter'); // No
  await page.waitForTimeout(300);
  expect((await menuOf(page, 'Title'))!.label).toBe('New Game');
  expect(await cleared(page)).toBe(3);

  await page.keyboard.press('Enter'); // New Game again
  await page.waitForTimeout(300);
  await page.keyboard.press('ArrowDown'); // Yes, start over
  await page.waitForTimeout(150);
  await page.keyboard.press('Enter');
  await waitScene(page, 'Intro');
  expect(await cleared(page)).toBe(0);
});

test('backing out of Options lands on the title menu with Options still selected', async ({ page }) => {
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  await page.keyboard.press('ArrowDown'); // Continue → Options
  await page.waitForTimeout(150);
  await page.keyboard.press('Enter');
  await waitScene(page, 'Options');
  await page.waitForTimeout(300);
  const first = (await menuOf(page, 'Options'))!;
  expect(first.color).toBe('#F2B35B');
  await page.keyboard.press('KeyS'); // B: back
  await waitScene(page, 'Title');
  await page.waitForTimeout(300);
  expect((await menuOf(page, 'Title'))?.label).toBe('Options');
});

test('the route review list scrolls so the selected row stays inside its panel', async ({ page }) => {
  await page.evaluate(() => window.__jimothy!.start('ReviewMenu', { focus: '5-2' }));
  await waitScene(page, 'ReviewMenu');
  await page.waitForTimeout(300);
  const focused = (await menuOf(page, 'ReviewMenu'))!;
  expect(focused.label).toContain('5-2');
  for (let i = 0; i < 6; i++) {
    const m = (await menuOf(page, 'ReviewMenu'))!;
    // the panel spans y 160..680
    expect(m.y).toBeGreaterThan(170);
    expect(m.y).toBeLessThan(660);
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(100);
  }
});
