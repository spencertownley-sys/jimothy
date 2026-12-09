import { GamepadSource } from './GamepadSource';
import { InputState } from './InputState';
import { KeyboardSource } from './KeyboardSource';
import { resolveKeymap } from './keymap';
import { TouchSource } from './TouchSource';
import { Save } from '../save/Save';

/** One shared InputState for the whole game; scenes call `input.update()` per fixed step. */
export class InputManager {
  readonly state: InputState;
  readonly keyboard: KeyboardSource;
  readonly gamepad: GamepadSource;
  readonly touch: TouchSource;

  constructor() {
    const options = Save.get().options;
    this.keyboard = new KeyboardSource(resolveKeymap(options.keymap));
    this.gamepad = new GamepadSource();
    this.gamepad.preset = options.gamepadPreset;
    this.gamepad.padmap = { ...options.padmap };
    this.touch = new TouchSource();
    this.state = new InputState([this.keyboard, this.gamepad, this.touch]);
  }

  /** Which kind of control was pressed most recently (for help text that names buttons). */
  lastDevice(): 'keyboard' | 'pad' | 'touch' | undefined {
    const s = this.state.lastSource;
    return s === this.keyboard ? 'keyboard' : s === this.gamepad ? 'pad' : s === this.touch ? 'touch' : undefined;
  }

  refreshFromSave(): void {
    const options = Save.get().options;
    this.keyboard.setKeymap(resolveKeymap(options.keymap));
    this.gamepad.preset = options.gamepadPreset;
    this.gamepad.padmap = { ...options.padmap };
  }
}

let shared: InputManager | undefined;
export function getInput(): InputManager {
  if (!shared) shared = new InputManager();
  return shared;
}

export { InputState } from './InputState';
export type { InputKey, InputSnapshot, InputSource } from './InputState';
