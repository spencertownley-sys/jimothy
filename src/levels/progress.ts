import { FIRST_LEVEL } from '../core/save/SaveV1';
import { mapLevels, type LevelDef } from './LevelDef';

/** The secret stop past the ferry, and what it takes to open it. */
export const SECRET_LEVEL = 'S';
export const SECRET_GEODUCKS = 30;

/**
 * Where Continue picks up: the furthest stop along the 44's route that is open. The secret stop is
 * never the default (it is a side trip, reached by stepping past the ferry on the map), so opening
 * it can't pull the player away from their real next stop.
 */
export function continueStop(unlocked: readonly string[]): string {
  const open = mapLevels().filter((l) => l.id !== SECRET_LEVEL && unlocked.includes(l.id));
  return open[open.length - 1]?.id ?? FIRST_LEVEL;
}

/** The built stops a progress card counts: the secret one only once it is open, so it isn't spoiled. */
export function countedStops(unlocked: readonly string[]): LevelDef[] {
  return mapLevels().filter((l) => l.file && (l.id !== SECRET_LEVEL || unlocked.includes(SECRET_LEVEL)));
}

/**
 * The open stop the map moves to when stepping off the edge of world `world` in direction `dir`:
 * the nearest open stop in an earlier world (going left) or a later world (going right), skipping
 * worlds with nothing open yet.
 */
export function neighbourStop(world: number, dir: -1 | 1, unlocked: readonly string[]): string | undefined {
  const open = mapLevels().filter((l) => unlocked.includes(l.id) && (dir < 0 ? l.world < world : l.world > world));
  return (dir < 0 ? open[open.length - 1] : open[0])?.id;
}
