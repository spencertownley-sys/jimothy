import { describe, expect, it } from 'vitest';
import { mirrorLines, mirrorShift } from '../../src/levels/mirrorShift';

// far layers are 3394 px (A + mirror(A)) at scroll factor 0.1 on a 1280 px view
const W = 3394;
const F = 0.1;
const VIEW = 1280;

describe('far sky mirror lines', () => {
  it('a plain far layer can have a mirror line in the middle of the view', () => {
    // the 1-3 goose arena: the camera rests around x 10272..11296
    const onScreen = [10272, 10700, 11296].some((x) => mirrorLines(x, F, 0, W, VIEW).length > 0);
    expect(onScreen).toBe(true);
  });

  it('framed for the arena, no mirror line is on screen anywhere the camera goes in the fight', () => {
    const rest = 10272 + 1920 / 2 - VIEW / 2;
    const shift = mirrorShift(rest, F, W, VIEW);
    for (let x = 10272 - VIEW / 2; x <= 11296; x += 8) {
      for (const line of mirrorLines(x, F, shift, W, VIEW)) expect(line < 40 || line > VIEW - 40).toBe(true);
    }
  });

  it('puts the camera at rest halfway between two lines', () => {
    for (const rest of [0, 872, 10592, 55555]) {
      const shift = mirrorShift(rest, F, W, VIEW);
      expect(shift).toBeGreaterThanOrEqual(0);
      expect(shift).toBeLessThan(W / 2);
      expect(mirrorLines(rest, F, shift, W, VIEW)).toEqual([]);
    }
  });
});
