import { describe, expect, it } from 'vitest';
import { ENEMIES } from '../../src/data/entities';

// Map-data checks over every shipped .tmj (scripts/gen-level.mjs writes them).
const T = 48;
const files = import.meta.glob('../../public/assets/maps/*.tmj', { eager: true, query: '?raw', import: 'default' }) as Record<string, string>;

interface Obj { type: string; name: string; x: number; y: number; width: number; height: number }
interface Layer { name: string; data?: number[]; objects?: Obj[] }
interface TiledMap { width: number; height: number; layers: Layer[] }

const maps = Object.entries(files).map(([path, raw]) => ({ id: path.split('/').pop()!.replace('.tmj', ''), map: JSON.parse(raw) as TiledMap }));

const layer = (m: TiledMap, name: string): Layer => m.layers.find((l) => l.name === name)!;
const objects = (m: TiledMap): Obj[] => layer(m, 'objects').objects ?? [];
const standable = (m: TiledMap, tx: number, ty: number): boolean => {
  if (tx < 0 || ty < 0 || tx >= m.width || ty >= m.height) return false;
  const i = ty * m.width + tx;
  return (layer(m, 'ground').data?.[i] ?? 0) > 0 || (layer(m, 'oneway').data?.[i] ?? 0) > 0;
};

describe('level maps', () => {
  it('found the maps', () => {
    expect(maps.length).toBeGreaterThan(10);
  });

  // 3-2's floor is the moving monorail roof: its signs hang over the line on purpose.
  for (const { id, map } of maps.filter((m) => m.id !== '3-2')) {
    it(`${id}: every sign's posts stand on something`, () => {
      for (const s of objects(map).filter((o) => o.type === 'sign')) {
        const row = (s.y + s.height) / T;
        // the signboard's posts sit about a fifth of the way in from each side
        const posts = [s.x + s.width * 0.2, s.x + s.width * 0.8].map((px) => Math.floor(px / T));
        const where = `sign at ${s.x / T},${s.y / T}`;
        expect(Math.abs(row - Math.round(row)), where).toBeLessThan(0.05);
        for (const tx of posts) expect(standable(map, tx, Math.round(row)), where).toBe(true);
      }
    });
  }

  for (const { id, map } of maps) {
    it(`${id}: no one-way board runs across a sign's face`, () => {
      const oneway = layer(map, 'oneway').data ?? [];
      for (const s of objects(map).filter((o) => o.type === 'sign')) {
        // the chalk face is the top ~63% of the signboard (Sign.ts FACE)
        const rows = [Math.floor(s.y / T), Math.ceil((s.y + s.height * 0.63) / T) - 1];
        const cols = [Math.floor(s.x / T), Math.ceil((s.x + s.width) / T) - 1];
        for (let ty = rows[0]; ty <= rows[1]; ty++) {
          for (let tx = cols[0]; tx <= cols[1]; tx++) {
            expect(oneway[ty * map.width + tx] ?? 0, `sign at ${s.x / T},${s.y / T} vs board at ${tx},${ty}`).toBe(0);
          }
        }
      }
    });

    it(`${id}: no respawn point inside a runaway cart's charge range`, () => {
      const { losRange, losHeight } = ENEMIES.cart.params;
      const carts = objects(map).filter((o) => o.type === 'enemy:cart');
      const spawns = objects(map).filter((o) => o.type === 'checkpoint' || (o.type === 'player_spawn' && o.name !== 'start'));
      for (const sp of spawns) {
        for (const c of carts) {
          const dx = Math.abs(sp.x + sp.width / 2 - (c.x + c.width / 2));
          const dy = Math.abs(sp.y + sp.height - (c.y + c.height));
          if (dy < losHeight) expect(dx, `${sp.name} vs cart at ${c.x / T}`).toBeGreaterThan(losRange + T);
        }
      }
    });
  }
});
