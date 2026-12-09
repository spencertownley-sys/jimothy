/**
 * Most far skies are painted as A + mirror(A) so they wrap, which puts a mirror line every half
 * width. Where the camera rests for a while (a boss arena) a mirror line on screen reads as a
 * butterfly-symmetric sky. This is the extra scroll, in pixels, that puts the camera at `restX`
 * halfway between two mirror lines, i.e. as far from both as the view allows.
 */
export function mirrorShift(restX: number, factor: number, layerWidth: number, viewWidth: number): number {
  const half = layerWidth / 2;
  const want = (half + viewWidth) / 2; // a line this far right of the view's left edge is off screen both ways
  return (((want + restX * factor) % half) + half) % half;
}

/** Screen x of every mirror line of a far layer drawn with that shift, for the view [0, viewWidth). */
export function mirrorLines(scrollX: number, factor: number, shift: number, layerWidth: number, viewWidth: number): number[] {
  const half = layerWidth / 2;
  const first = ((((-scrollX * factor + shift) % half) + half) % half);
  const lines: number[] = [];
  for (let x = first; x < viewWidth; x += half) lines.push(x);
  return lines;
}
