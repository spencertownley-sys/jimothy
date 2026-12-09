export interface SaveOptions {
  musicVol: number;
  sfxVol: number;
  keymap: Record<string, string>;
  gamepadPreset: 'classic' | 'modern';
  touchLayout: 'classic' | 'jumpButton';
  showTimer: boolean;
  drizzle: boolean;
  reduceMotion: boolean;
  haptics: boolean;
  /** gamepad button index per remappable action (jump, a, b, start); empty = the preset's */
  padmap: Record<string, number>;
  /** on-screen controls: size multiplier, d-pad on the right, and where the d-pad and Jump sit (0 top .. 1 bottom) */
  touchUi: TouchUi;
  assist: Assist;
  /** the 1-1 first-play hints have been shown (or turned off) */
  hintsDone: boolean;
  /** whole-game timer with per-world splits (Options → Speedrun timer) */
  speedrun: boolean;
}

/** Speedrun timer: game time across every level (deaths included), and the time at each world's end. */
export interface SpeedrunState {
  totalMs: number;
  splits: Record<string, number>;
}

export interface TouchUi {
  size: number;
  swap: boolean;
  dpadY: number;
  jumpY: number;
}

/** Assist options: extra hits before losing a power-up, no game over, a slower game. */
export interface Assist {
  shield: number;
  infiniteLives: boolean;
  speed: number;
}

export const DEFAULT_TOUCH_UI: TouchUi = { size: 1, swap: false, dpadY: 1, jumpY: 0.6 };
export const DEFAULT_ASSIST: Assist = { shield: 0, infiniteLives: false, speed: 1 };
export const ASSIST_SPEEDS = [1, 0.85, 0.7] as const;

export interface SaveV1 {
  v: 1;
  unlocked: string[];
  cleared: string[];
  geoducks: Record<string, boolean[]>;
  lattesTotal: number;
  bestTimes: Record<string, number>;
  options: SaveOptions;
  speedrun: SpeedrunState;
  /** one-off moments already shown, e.g. 'postcard-all' for finding every geoduck */
  seen: string[];
}

export const FIRST_LEVEL = '1-1';

export function freshSave(): SaveV1 {
  return {
    v: 1,
    unlocked: [FIRST_LEVEL],
    cleared: [],
    geoducks: {},
    lattesTotal: 0,
    bestTimes: {},
    options: {
      musicVol: 0.7,
      sfxVol: 0.9,
      keymap: {},
      gamepadPreset: 'classic',
      touchLayout: 'jumpButton',
      showTimer: false,
      drizzle: true,
      reduceMotion: false,
      haptics: true,
      padmap: {},
      touchUi: { ...DEFAULT_TOUCH_UI },
      assist: { ...DEFAULT_ASSIST },
      hintsDone: false,
      speedrun: false,
    },
    speedrun: { totalMs: 0, splits: {} },
    seen: [],
  };
}

/**
 * Takes anything parsed from storage and returns a valid SaveV1. Unknown or corrupt input yields
 * a fresh save; older versions get their migration step here as the schema grows.
 */
export function migrate(raw: unknown): SaveV1 {
  if (!raw || typeof raw !== 'object') return freshSave();
  const r = raw as Record<string, unknown>;
  const fresh = freshSave();
  if (r.v !== 1) return fresh; // no older versions exist yet; v2 migration goes here
  const strArr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  const opts = (r.options && typeof r.options === 'object' ? (r.options as Partial<SaveOptions>) : {}) as Partial<SaveOptions>;
  const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const geoducks: Record<string, boolean[]> = {};
  if (r.geoducks && typeof r.geoducks === 'object') {
    for (const [k, v] of Object.entries(r.geoducks as Record<string, unknown>)) {
      if (Array.isArray(v)) geoducks[k] = [0, 1, 2].map((i) => v[i] === true);
    }
  }
  const bestTimes: Record<string, number> = {};
  if (r.bestTimes && typeof r.bestTimes === 'object') {
    for (const [k, v] of Object.entries(r.bestTimes as Record<string, unknown>)) if (typeof v === 'number') bestTimes[k] = v;
  }
  const unlocked = strArr(r.unlocked);
  if (!unlocked.includes(FIRST_LEVEL)) unlocked.unshift(FIRST_LEVEL);
  return {
    v: 1,
    unlocked,
    cleared: strArr(r.cleared),
    geoducks,
    lattesTotal: num(r.lattesTotal, 0),
    bestTimes,
    options: {
      musicVol: Math.min(1, Math.max(0, num(opts.musicVol, fresh.options.musicVol))),
      sfxVol: Math.min(1, Math.max(0, num(opts.sfxVol, fresh.options.sfxVol))),
      keymap: opts.keymap && typeof opts.keymap === 'object' ? { ...opts.keymap } : {},
      gamepadPreset: opts.gamepadPreset === 'modern' ? 'modern' : 'classic',
      touchLayout: opts.touchLayout === 'classic' ? 'classic' : 'jumpButton',
      showTimer: opts.showTimer === true,
      drizzle: opts.drizzle !== false,
      reduceMotion: opts.reduceMotion === true,
      haptics: opts.haptics !== false,
      padmap: cleanPadmap(opts.padmap),
      touchUi: cleanTouchUi(opts.touchUi),
      assist: cleanAssist(opts.assist),
      hintsDone: opts.hintsDone === true,
      speedrun: opts.speedrun === true,
    },
    speedrun: cleanSpeedrun(r.speedrun),
    seen: strArr(r.seen),
  };
}

function cleanSpeedrun(v: unknown): SpeedrunState {
  const r = (v && typeof v === 'object' ? v : {}) as Partial<SpeedrunState>;
  const totalMs = typeof r.totalMs === 'number' && Number.isFinite(r.totalMs) && r.totalMs >= 0 ? r.totalMs : 0;
  const splits: Record<string, number> = {};
  if (r.splits && typeof r.splits === 'object') {
    for (const [k, n] of Object.entries(r.splits)) if (typeof n === 'number' && Number.isFinite(n)) splits[k] = n;
  }
  return { totalMs, splits };
}

const clamp01 = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : d);

function cleanPadmap(v: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!v || typeof v !== 'object') return out;
  for (const [k, n] of Object.entries(v as Record<string, unknown>)) {
    if (['jump', 'a', 'b', 'start'].includes(k) && typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < 32) out[k] = n;
  }
  return out;
}

function cleanTouchUi(v: unknown): TouchUi {
  const t = (v && typeof v === 'object' ? v : {}) as Partial<TouchUi>;
  const size = typeof t.size === 'number' && Number.isFinite(t.size) ? Math.min(1.3, Math.max(0.75, t.size)) : DEFAULT_TOUCH_UI.size;
  return { size, swap: t.swap === true, dpadY: clamp01(t.dpadY, DEFAULT_TOUCH_UI.dpadY), jumpY: clamp01(t.jumpY, DEFAULT_TOUCH_UI.jumpY) };
}

function cleanAssist(v: unknown): Assist {
  const a = (v && typeof v === 'object' ? v : {}) as Partial<Assist>;
  const shield = typeof a.shield === 'number' && [0, 1, 2].includes(a.shield) ? a.shield : 0;
  const speed = typeof a.speed === 'number' && (ASSIST_SPEEDS as readonly number[]).includes(a.speed) ? a.speed : 1;
  return { shield, infiniteLives: a.infiniteLives === true, speed };
}
