import { emptySnapshot, type InputSnapshot, type InputSource } from './InputState';

export type GamepadPreset = 'classic' | 'modern';

const DEAD = 0.5;

/**
 * Standard-mapping gamepad. "classic" keeps parity with the keyboard: d-pad up (or stick up)
 * jumps, button 0 = A, button 1 = B. "modern" puts jump on button 0 and A on button 2.
 */
export class GamepadSource implements InputSource {
  preset: GamepadPreset = 'classic';
  /** Remapped buttons (Options → Controls) win over the preset for jump, a, b and start. */
  padmap: Partial<Record<'jump' | 'a' | 'b' | 'start', number>> = {};
  private getPads: () => (Gamepad | null)[];

  constructor(getPads?: () => (Gamepad | null)[]) {
    this.getPads =
      getPads ??
      (() => (typeof navigator !== 'undefined' && navigator.getGamepads ? Array.from(navigator.getGamepads()) : []));
  }

  read(): InputSnapshot {
    const s = emptySnapshot();
    for (const pad of this.getPads()) {
      if (!pad || !pad.connected) continue;
      const b = (i: number): boolean => Boolean(pad.buttons[i]?.pressed);
      const ax = pad.axes[0] ?? 0;
      const ay = pad.axes[1] ?? 0;
      s.left ||= b(14) || ax < -DEAD;
      s.right ||= b(15) || ax > DEAD;
      s.down ||= b(13) || ay > DEAD;
      const m = this.padmap;
      const modern = this.preset === 'modern';
      s.start ||= b(m.start ?? 9);
      // up on the d-pad or stick always jumps too
      s.jump ||= b(12) || ay < -DEAD || (m.jump !== undefined ? b(m.jump) : modern && b(0));
      s.a ||= b(m.a ?? (modern ? 2 : 0));
      s.b ||= b(m.b ?? 1);
    }
    return s;
  }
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
