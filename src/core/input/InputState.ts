// The only thing gameplay ever reads. Keyboard, gamepad and touch each produce a snapshot;
// InputState ORs them together once per fixed step and does edge detection.
export type InputKey = 'left' | 'right' | 'down' | 'jump' | 'a' | 'b' | 'start';
export const INPUT_KEYS: readonly InputKey[] = ['left', 'right', 'down', 'jump', 'a', 'b', 'start'];

export type InputSnapshot = Record<InputKey, boolean>;

export interface InputSource {
  read(): InputSnapshot;
  /**
   * What the last read() means to a menu. Menus use fixed keys and buttons (arrows, Enter, Esc,
   * pad A/B) so a remap never changes how they work. Sources without it use read()'s snapshot.
   */
  menu?(): InputSnapshot;
}

export function emptySnapshot(): InputSnapshot {
  return { left: false, right: false, down: false, jump: false, a: false, b: false, start: false };
}

export class InputState {
  private cur: InputSnapshot = emptySnapshot();
  private prev: InputSnapshot = emptySnapshot();
  private sources: InputSource[] = [];
  private swallowHeld = false;
  private curMenu: InputSnapshot = emptySnapshot();
  private prevMenu: InputSnapshot = emptySnapshot();
  private lastBySource = new Map<InputSource, InputSnapshot>();
  /** The source that most recently had a key go down (keyboard, pad or touch). */
  lastSource: InputSource | undefined;
  /** Menu view: fixed keys (see InputSource.menu), with the same edge detection and reset. */
  readonly menu = { justPressed: (key: InputKey): boolean => this.curMenu[key] && !this.prevMenu[key] };

  constructor(sources: InputSource[] = []) {
    this.sources = [...sources];
  }

  addSource(source: InputSource): void {
    this.sources.push(source);
  }

  removeSource(source: InputSource): void {
    this.sources = this.sources.filter((s) => s !== source);
  }

  /** Snapshot all sources. Call exactly once per fixed step. */
  update(): void {
    this.prev = this.cur;
    this.prevMenu = this.curMenu;
    const next = emptySnapshot();
    const nextMenu = emptySnapshot();
    for (const src of this.sources) {
      const s = src.read();
      const m = src.menu ? src.menu() : s;
      const before = this.lastBySource.get(src);
      for (const k of INPUT_KEYS) {
        if (s[k]) next[k] = true;
        if (m[k]) nextMenu[k] = true;
        if ((s[k] || m[k]) && before && !before[k]) this.lastSource = src;
      }
      const seen = emptySnapshot();
      for (const k of INPUT_KEYS) seen[k] = s[k] || m[k];
      this.lastBySource.set(src, seen);
    }
    // After reset(), anything still held from the previous screen is treated as already
    // pressed, so one tap never fires twice across a scene change.
    if (this.swallowHeld) {
      this.prev = { ...next };
      this.prevMenu = { ...nextMenu };
      this.swallowHeld = false;
    }
    this.cur = next;
    this.curMenu = nextMenu;
  }

  get(key: InputKey): boolean {
    return this.cur[key];
  }

  justPressed(key: InputKey): boolean {
    return this.cur[key] && !this.prev[key];
  }

  justReleased(key: InputKey): boolean {
    return !this.cur[key] && this.prev[key];
  }

  /** Horizontal axis: -1, 0 or 1. Opposite directions cancel like a d-pad. */
  axisX(): -1 | 0 | 1 {
    if (this.cur.left === this.cur.right) return 0;
    return this.cur.left ? -1 : 1;
  }

  snapshot(): InputSnapshot {
    return { ...this.cur };
  }

  /** Scene change / pause: forget edges; keys still held must be released before they fire again. */
  reset(): void {
    this.cur = emptySnapshot();
    this.prev = emptySnapshot();
    this.curMenu = emptySnapshot();
    this.prevMenu = emptySnapshot();
    this.swallowHeld = true;
  }
}
