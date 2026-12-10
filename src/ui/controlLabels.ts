import { getInput } from '../core/input';
import { padButtonFor, padShortName } from '../core/input/GamepadSource';
import type { InputKey } from '../core/input/InputState';
import { keyFor, resolveKeymap } from '../core/input/keymap';
import { Save } from '../core/save/Save';
import { wantsTouchControls } from './TouchControls';

export type ControlDevice = 'keyboard' | 'pad' | 'touch';

/** Which controls help text should name: a pad if one was used last, touch on phones, else keys. */
export function helpDevice(): ControlDevice {
  if (getInput().lastDevice() === 'pad') return 'pad';
  return wantsTouchControls() ? 'touch' : 'keyboard';
}

/** The player's own key or pad button for an action, after any remap ("↑", "Space", "B"). */
export function controlName(key: InputKey, device: Exclude<ControlDevice, 'touch'>): string {
  const o = Save.get().options;
  if (device === 'keyboard') return keyFor(resolveKeymap(o.keymap), key);
  if (key === 'left' || key === 'right') return 'the d-pad';
  if (key === 'down') return 'down';
  const i = padButtonFor(key, o.gamepadPreset, o.padmap);
  return i === undefined ? 'up' : padShortName(i);
}

/** One line of controls help for the Pause card. */
export function controlsLine(device: ControlDevice = helpDevice()): string {
  if (device === 'touch') return 'd-pad move · ↓ crouch · paw button jump · A throw · B sprint';
  if (device === 'pad') {
    const n = (k: InputKey): string => controlName(k, 'pad');
    return `d-pad move · ↓ crouch · ${n('jump') === 'up' ? '↑' : n('jump')} jump · ${n('a')} throw · ${n('b')} sprint · ${n('start')} pause`;
  }
  const n = (k: InputKey): string => controlName(k, 'keyboard');
  return `${n('left')} ${n('right')} move · ${n('down')} crouch · ${n('jump')} jump · ${n('a')} throw · ${n('b')} sprint · ${n('start')} pause`;
}
