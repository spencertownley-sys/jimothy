import { describe, expect, it } from 'vitest';
import { continueStop, countedStops, neighbourStop, SECRET_LEVEL } from '../../src/levels/progress';

const upTo42 = ['1-1', '1-2', '1-3', '2-1', '2-2', '2-3', '3-1', '3-2', '3-3', '4-1', '4-2'];

describe('map progress', () => {
  it('Continue picks the furthest open stop, never the secret one', () => {
    expect(continueStop(['1-1'])).toBe('1-1');
    expect(continueStop(upTo42)).toBe('4-2');
    // the secret stop is pushed last when 30 geoducks open it; Continue must not get stuck there
    expect(continueStop([...upTo42, SECRET_LEVEL])).toBe('4-2');
    // order in the save doesn't matter, the route does
    expect(continueStop([SECRET_LEVEL, '2-1', '1-1', '1-3'])).toBe('2-1');
    expect(continueStop([])).toBe('1-1');
  });

  it('stepping off a map finds the nearest open stop in another world', () => {
    const open = [...upTo42, SECRET_LEVEL];
    // left from the secret stop goes back to the real next stop
    expect(neighbourStop(6, -1, open)).toBe('4-2');
    // right past the furthest open stop reaches the secret stop once it is open
    expect(neighbourStop(4, 1, open)).toBe(SECRET_LEVEL);
    expect(neighbourStop(4, 1, upTo42)).toBeUndefined();
    expect(neighbourStop(2, -1, open)).toBe('1-3');
    expect(neighbourStop(1, 1, open)).toBe('2-1');
    expect(neighbourStop(1, -1, open)).toBeUndefined();
  });

  it('progress cards leave the secret stop out until it is open', () => {
    const locked = countedStops(upTo42);
    expect(locked.some((l) => l.id === SECRET_LEVEL)).toBe(false);
    expect(locked.some((l) => l.world === 6)).toBe(false);
    const opened = countedStops([...upTo42, SECRET_LEVEL]);
    expect(opened.length).toBe(locked.length + 1);
    expect(opened.some((l) => l.id === SECRET_LEVEL)).toBe(true);
  });
});
