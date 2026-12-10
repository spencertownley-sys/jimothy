import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import atlas from '../../public/assets/atlases/jimothy.json';

// Jimothy's frames are cut from sheets where the poses sit close together, so a crop box can
// catch a neighbour's tail or paw. scripts/gen-art.sh erases those; this keeps it that way.
// Every frame must be one shape: no detached piece of 30 px or more (alpha > 40).
const ATLAS_PNG = 'public/assets/atlases/jimothy.png';

interface Frame { frame: { x: number; y: number; w: number; h: number } }

function islands(alpha: Uint8Array, stride: number, f: Frame['frame']): number[] {
  const { x: fx, y: fy, w, h } = f;
  const seen = new Uint8Array(w * h);
  const sizes: number[] = [];
  const solid = (x: number, y: number) => alpha[(fy + y) * stride + fx + x] > 40;
  for (let y0 = 0; y0 < h; y0++) {
    for (let x0 = 0; x0 < w; x0++) {
      if (seen[y0 * w + x0] || !solid(x0, y0)) continue;
      let size = 0;
      const stack = [y0 * w + x0];
      seen[y0 * w + x0] = 1;
      while (stack.length) {
        const i = stack.pop()!;
        size++;
        const x = i % w;
        const y = (i - x) / w;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= w || ny >= h || seen[ny * w + nx] || !solid(nx, ny)) continue;
            seen[ny * w + nx] = 1;
            stack.push(ny * w + nx);
          }
        }
      }
      sizes.push(size);
    }
  }
  return sizes.sort((a, b) => b - a);
}

describe('Jimothy atlas', () => {
  it('has no stray pieces of neighbouring sprites in any frame', async () => {
    const frames = (atlas as unknown as { frames: Record<string, Frame> }).frames;
    const { data, info } = await sharp(ATLAS_PNG).ensureAlpha().extractChannel(3).raw().toBuffer({ resolveWithObject: true });
    const stray: string[] = [];
    for (const [name, fr] of Object.entries(frames)) {
      const extra = islands(data, info.width, fr.frame).slice(1).filter((s) => s >= 30);
      if (extra.length) stray.push(`${name}: ${extra.join(', ')} px`);
    }
    expect(stray).toEqual([]);
  });
});
