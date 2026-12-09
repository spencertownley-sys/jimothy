import type { InputKey } from './InputState';

export type Keymap = Record<InputKey, string[]>;

// KeyboardEvent.code values. GDD §7: ← → ↓ ↑=jump, A=a (throw), S=b (sprint), Space=start.
export const DEFAULT_KEYMAP: Keymap = {
  left: ['ArrowLeft'],
  right: ['ArrowRight'],
  down: ['ArrowDown'],
  jump: ['ArrowUp'],
  a: ['KeyA'],
  b: ['KeyS'],
  start: ['Space', 'Enter'],
};

/** Merges a (possibly partial / stale) saved map over the defaults. */
export function resolveKeymap(saved: Partial<Record<string, string>> | undefined): Keymap {
  const map: Keymap = { ...DEFAULT_KEYMAP };
  if (!saved) return map;
  for (const key of Object.keys(map) as InputKey[]) {
    const code = saved[key];
    if (typeof code === 'string' && code.length > 0) map[key] = [code];
  }
  return map;
}

const NAMES: Record<string, string> = {
  ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Space: 'Space', Enter: 'Enter',
  ShiftLeft: 'Shift', ShiftRight: 'Shift', ControlLeft: 'Ctrl', ControlRight: 'Ctrl', AltLeft: 'Alt', AltRight: 'Alt',
  Backspace: 'Backspace', Tab: 'Tab', Escape: 'Esc', Slash: '/', Period: '.', Comma: ',', Semicolon: ';', Quote: "'",
  BracketLeft: '[', BracketRight: ']', Backslash: '\\', Minus: '-', Equal: '=', Backquote: '`',
};

/** A short, readable name for a KeyboardEvent.code ("KeyZ" → "Z", "ArrowUp" → "↑"). */
export function keyLabel(code: string | undefined): string {
  if (!code) return '?';
  if (NAMES[code]) return NAMES[code];
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^Numpad/.test(code)) return `Num ${code.slice(6)}`;
  return code;
}

/** The label of the first key bound to an action, e.g. keyFor(map, 'jump') → "↑". */
export function keyFor(map: Keymap, key: InputKey): string {
  return keyLabel(map[key][0]);
}

/** Codes the remapper refuses: the browser or the game needs them for something else. */
export const RESERVED_CODES = new Set(['Escape', 'Tab', 'F5', 'F11', 'F12', 'MetaLeft', 'MetaRight']);
