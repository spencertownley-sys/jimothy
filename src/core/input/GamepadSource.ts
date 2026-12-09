import { emptySnapshot, type InputSnapshot, type InputSource } from './InputState';

export type GamepadPreset = 'classic' | 'modern';

const DEAD = 0.5;

export type PadKey = 'jump' | 'a' | 'b' | 'start';
export type Padmap = Partial<Record<PadKey, number>>;

/** The button a layout gives an action before any remap (classic jump has none: up jumps). */
export function defaultPadButton(key: PadKey, preset: GamepadPreset): number | undefined {
  const modern = preset === 'modern';
  return { start: 9, b: 1, a: modern ? 2 : 0, jump: modern ? 0 : undefined }[key];
}

/** The button that does an action now: the remap if there is one, else the layout's default. */
export function padButtonFor(key: PadKey, preset: GamepadPreset, padmap: Padmap): number | undefined {
  return padmap[key] ?? defaultPadButton(key, preset);
}

/** Standard-mapping button names, so "button 0" reads as something on the pad. */
const PAD_NAMES = ['A / Cross', 'B / Circle', 'X / Square', 'Y / Triangle', 'LB', 'RB', 'LT', 'RT', 'Select', 'Start', 'L3', 'R3', 'D-pad up', 'D-pad down', 'D-pad left', 'D-pad right', 'Home'];
export const padName = (i: number): string => PAD_NAMES[i] ?? `Button ${i}`;
/** Short names for one-line help ("Hold B to sprint"). */
export const padShortName = (i: number): string => padName(i).split(' / ')[0];

/**
 * Standard-mapping gamepad. "classic" keeps parity with the keyboard: d-pad up (or stick up)
 * jumps, button 0 = A, button 1 = B. "modern" puts jump on button 0 and A on button 2.
 */
export class GamepadSource implements InputSource {
  preset: GamepadPreset = 'classic';
  /** Remapped buttons (Options → Controls) win over the preset for jump, a, b and start. */
  padmap: Padmap = {};
  private menuSnap: InputSnapshot = emptySnapshot();
  private getPads: () => (Gamepad | null)[];

  constructor(getPads?: () => (Gamepad | null)[]) {
    this.getPads =
      getPads ??
      (() => (typeof navigator !== 'undefined' && navigator.getGamepads ? Array.from(navigator.getGamepads()) : []));
  }

  read(): InputSnapshot {
    const s = emptySnapshot();
    const menu = emptySnapshot();
    for (const pad of this.getPads()) {
      if (!pad || !pad.connected) continue;
      const b = (i: number): boolean => Boolean(pad.buttons[i]?.pressed);
      const ax = pad.axes[0] ?? 0;
      const ay = pad.axes[1] ?? 0;
      s.left ||= b(14) || ax < -DEAD;
      s.right ||= b(15) || ax > DEAD;
      s.down ||= b(13) || ay > DEAD;
      const btn = (key: PadKey): boolean => {
        const i = padButtonFor(key, this.preset, this.padmap);
        return i !== undefined && b(i);
      };
      s.start ||= btn('start');
      // up on the d-pad or stick always jumps too
      s.jump ||= b(12) || ay < -DEAD || btn('jump');
      s.a ||= btn('a');
      s.b ||= btn('b');
      // menus: d-pad or stick to move, A to choose, B to go back, whatever the layout or remaps
      menu.left ||= s.left;
      menu.right ||= s.right;
      menu.down ||= s.down;
      menu.jump ||= b(12) || ay < -DEAD;
      menu.a ||= b(0);
      menu.b ||= b(1);
      menu.start ||= b(9);
    }
    this.menuSnap = menu;
    return s;
  }

  /** The fixed menu buttons as of the last read(). */
  menu(): InputSnapshot {
    return this.menuSnap;
  }
}

/** True when the browser reports a connected gamepad (it may only after a button press). */
export function padConnected(): boolean {
  const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? Array.from(navigator.getGamepads()) : [];
  return pads.some((p) => p?.connected);
}

/** Every button index held right now on any connected pad. */
export function pressedButtons(): Set<number> {
  const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? Array.from(navigator.getGamepads()) : [];
  const now = new Set<number>();
  for (const pad of pads) pad?.buttons.forEach((btn, i) => btn.pressed && now.add(i));
  return now;
}

/**
 * For remapping: the first button down now that wasn't down at the start (`held`). Buttons let go
 * of drop out of `held`, so pressing the same button again counts.
 */
export function newlyPressedButton(held: Set<number>): number | null {
  const now = pressedButtons();
  for (const i of now) if (!held.has(i)) return i;
  for (const i of [...held]) if (!now.has(i)) held.delete(i);
  return null;
}
