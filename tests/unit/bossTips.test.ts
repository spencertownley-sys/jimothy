import { describe, expect, it } from 'vitest';
import { BOSS_IDS, bossTip } from '../../src/data/bossTips';
import { ENEMIES } from '../../src/data/entities';

// Every boss fight says how to win under the HUD banner, phase by phase (src/data/bossTips.ts).
const files = import.meta.glob('../../public/assets/maps/*.tmj', { eager: true, query: '?raw', import: 'default' }) as Record<string, string>;

interface Obj { type: string; x: number; y: number; width: number; height: number }
interface TiledMap { layers: { name: string; objects?: Obj[] }[] }

describe('boss tips', () => {
  it('every boss in an arena has a how-to-win line', () => {
    let arenas = 0;
    for (const [path, raw] of Object.entries(files)) {
      const objs = (JSON.parse(raw) as TiledMap).layers.find((l) => l.name === 'objects')?.objects ?? [];
      for (const a of objs.filter((o) => o.type === 'arena')) {
        arenas++;
        const inside = objs.filter((o) => o.type.startsWith('enemy:') && o.x >= a.x && o.x <= a.x + a.width && o.y <= a.y + a.height);
        const bosses = inside.map((o) => o.type.slice(6)).filter((id) => (BOSS_IDS as readonly string[]).includes(id));
        expect(bosses, `${path}: a boss in its arena`).toHaveLength(1);
      }
    }
    expect(arenas).toBeGreaterThanOrEqual(4);
    // anything with a second phase is a boss that needs lines for it
    for (const def of Object.values(ENEMIES)) {
      if (def.params.phase2Hp !== undefined) expect(BOSS_IDS).toContain(def.id);
    }
  });

  it('lines are short, plain, and change with the phase', () => {
    for (const id of BOSS_IDS) {
      const lines = [false, true].flatMap((phase2) => [false, true].map((canThrow) => bossTip(id, { phase2, canThrow })));
      for (const line of lines) {
        expect(line.length, line).toBeGreaterThan(20);
        // one line under the banner, even at the phone size
        expect(line.length, line).toBeLessThanOrEqual(74);
        expect(line, line).not.toMatch(/[–—]/);
      }
      expect(bossTip(id, { phase2: true, canThrow: false })).not.toBe(bossTip(id, { phase2: false, canThrow: false }));
    }
    // the troll's eye only matters with the Rain Jacket on
    expect(bossTip('troll', { phase2: true, canThrow: true })).toMatch(/Rain Drops/);
    expect(bossTip('troll', { phase2: true, canThrow: false })).not.toMatch(/Rain Drops/);
  });
});
