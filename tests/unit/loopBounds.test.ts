import { describe, expect, it } from 'vitest';
import { loopBounds } from '../../src/core/audio/AudioManager';

/** A fake decoded buffer: `pad` silent samples, then music, then `padEnd` silent samples. */
function buffer(pad: number, music: number, padEnd: number, channels = 2, rate = 1000) {
  const length = pad + music + padEnd;
  const data = Array.from({ length: channels }, () => {
    const d = new Float32Array(length);
    for (let i = pad; i < pad + music; i++) d[i] = 0.3 * Math.sin(i);
    return d;
  });
  return { length, sampleRate: rate, numberOfChannels: channels, getChannelData: (c: number) => data[c] };
}

describe('loopBounds', () => {
  it('skips the encoder padding at both ends', () => {
    const b = loopBounds(buffer(50, 900, 30));
    expect(b.start).toBeCloseTo(0.05, 2);
    expect(b.end).toBeCloseTo(0.95, 2);
  });
  it('keeps the whole buffer when there is no padding', () => {
    const b = loopBounds(buffer(0, 1000, 0));
    expect(b.start).toBeLessThan(0.002);
    expect(b.end).toBeCloseTo(1, 2);
  });
  it('falls back to the whole buffer when it is silent', () => {
    expect(loopBounds(buffer(500, 0, 500))).toEqual({ start: 0, end: 1 });
  });
});
