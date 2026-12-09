import Phaser from 'phaser';
import { CONFIG } from '../config';
import { AudioManager } from '../core/audio/AudioManager';
import { getInput } from '../core/input';
import { defaultPadButton, newlyPressedButton, padButtonFor, padConnected, padName, pressedButtons, type PadKey } from '../core/input/GamepadSource';
import { INPUT_KEYS, type InputKey } from '../core/input/InputState';
import { keyFor, keyLabel, RESERVED_CODES, resolveKeymap } from '../core/input/keymap';
import { Save } from '../core/save/Save';
import { ASSIST_SPEEDS } from '../core/save/SaveV1';
import { Menu, type MenuItem } from '../ui/Menu';
import { COLORS, smallSize, uiText } from '../ui/text';
import { editTouchLayout, wantsTouchControls } from '../ui/TouchControls';

/** What Options was opened with, passed through so Back lands where the player came from. */
export interface OptionsData {
  back: string;
  levelId?: string;
  resumeGame?: boolean;
}

const KEY_ROWS: { key: InputKey; label: string }[] = [
  { key: 'left', label: 'Left' },
  { key: 'right', label: 'Right' },
  { key: 'down', label: 'Down / crouch' },
  { key: 'jump', label: 'Jump' },
  { key: 'b', label: 'Sprint (B)' },
  { key: 'a', label: 'Throw (A)' },
  { key: 'start', label: 'Pause' },
];

const PAD_ROWS: { key: PadKey; label: string }[] = [
  { key: 'jump', label: 'Pad: jump' },
  { key: 'b', label: 'Pad: sprint' },
  { key: 'a', label: 'Pad: throw' },
  { key: 'start', label: 'Pad: pause' },
];

/** A capture nobody answers gives up on its own, so a phone without a keyboard is never stuck. */
const CAPTURE_MS = 6000;

function panel(scene: Phaser.Scene, title: string): void {
  const W = CONFIG.WIDTH;
  const H = CONFIG.HEIGHT;
  scene.cameras.main.setBackgroundColor(COLORS.cedar);
  scene.add.rectangle(W / 2, H / 2, 860, 650, 0x233b31, 0.95).setStrokeStyle(6, 0x8a6a40);
  uiText(scene, W / 2, 72, title, { fontSize: 38, color: COLORS.amber }).setOrigin(0.5);
}

/** Options → Controls: remap keys and gamepad buttons, pick the pad preset, arrange touch controls. */
export class ControlsScene extends Phaser.Scene {
  private menu!: Menu;
  private input_ = getInput().state;
  private data_!: OptionsData;
  private prompt!: Phaser.GameObjects.Text;
  /** `held`: pad buttons already down when the capture began (they don't count as the answer). */
  private capture: { kind: 'key' | 'pad'; key: InputKey; held: Set<number> } | null = null;
  private captureTimer?: Phaser.Time.TimerEvent;
  private quietSteps = 0;
  private editingTouch = false;
  private resetArmedAt = -Infinity;

  constructor() {
    super({ key: 'Controls' });
  }

  create(data: OptionsData): void {
    this.data_ = data;
    this.capture = null;
    this.captureTimer = undefined;
    this.editingTouch = false;
    this.resetArmedAt = -Infinity;
    const W = CONFIG.WIDTH;
    const H = CONFIG.HEIGHT;
    panel(this, 'CONTROLS');
    const o = Save.get().options;
    const commit = (): void => {
      Save.commit();
      getInput().refreshFromSave();
    };
    // On a phone, key rows only once a keyboard has been used and pad rows only with a pad connected:
    // a row that can't be answered is just a trap.
    const touch = wantsTouchControls();
    const showKeys = !touch || getInput().keyboard.used;
    const showPad = !touch || padConnected();
    const items: MenuItem[] = [
      ...(showKeys ? KEY_ROWS : []).map((r) => ({ label: r.label, value: () => keyFor(resolveKeymap(o.keymap), r.key), onSelect: () => this.startCapture('key', r.key) })),
      ...(showPad ? [{
        label: 'Gamepad layout',
        value: () => (o.gamepadPreset === 'modern' ? 'Modern (A jumps)' : 'Classic (up jumps)'),
        onLeft: () => { o.gamepadPreset = o.gamepadPreset === 'classic' ? 'modern' : 'classic'; commit(); },
        onRight: () => { o.gamepadPreset = o.gamepadPreset === 'classic' ? 'modern' : 'classic'; commit(); },
      }] : []),
      ...(showPad ? PAD_ROWS : []).map((r) => ({
        label: r.label,
        value: () => (o.padmap[r.key] !== undefined ? padName(o.padmap[r.key]) : 'Layout default'),
        onSelect: () => this.startCapture('pad', r.key),
      })),
    ];
    if (touch) items.push({ label: 'Arrange touch controls', onSelect: () => this.arrangeTouch() });
    items.push(
      { label: 'Reset controls', onSelect: () => this.resetControls() },
      { label: 'Back', onSelect: () => this.back() },
    );
    const gap = items.length > 14 ? 33 : 36;
    this.menu = new Menu(this, W / 2 - 370, 128, items, { gap, fontSize: 22, width: 740 });
    this.menu.onCancel = () => this.back();
    const intro = showKeys || showPad ? 'Choose an action, then press the key or button you want for it.' : 'Connect a keyboard or gamepad to change its keys and buttons.';
    // bottom-anchored inside the panel's frame; bigger on a phone, where the canvas is scaled down to about 40%
    this.prompt = uiText(this, W / 2, H - 45, intro, { fontSize: touch ? 26 : 20, color: COLORS.mist, display: false, align: 'center', wordWrapWidth: 820 }).setOrigin(0.5, 1);
    window.addEventListener('keydown', this.onKey, { capture: true });
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => window.removeEventListener('keydown', this.onKey, { capture: true }));
    this.input_.reset();
  }

  override update(): void {
    this.input_.update();
    if (this.editingTouch) return;
    if (this.capture) {
      // keyboard keys are answered (or Esc cancels) in onKey, before this runs
      const btn = newlyPressedButton(this.capture.held);
      if (btn !== null) {
        if (this.capture.kind === 'pad') this.finishPad(this.capture.key as PadKey, btn);
        else this.endCapture('Cancelled.');
        return;
      }
      // anything else (a touch button, the stick) can't be the answer, so it cancels
      if (INPUT_KEYS.some((k) => this.input_.justPressed(k))) this.endCapture('Cancelled.');
      return;
    }
    if (this.quietSteps > 0) {
      this.quietSteps--;
      return;
    }
    this.menu.update(this.input_);
  }

  private say(text: string): void {
    this.prompt.setText(text).setColor(COLORS.mist);
  }

  private startCapture(kind: 'key' | 'pad', key: InputKey): void {
    this.capture = { kind, key, held: pressedButtons() };
    const what = kind === 'key' ? KEY_ROWS.find((r) => r.key === key)?.label : PAD_ROWS.find((r) => r.key === key)?.label;
    const cancel = wantsTouchControls() ? 'tap to cancel' : 'Esc cancels';
    this.prompt.setText(kind === 'key' ? `Press a key for ${what}  (${cancel})` : `Press a gamepad button for ${what}  (${cancel})`).setColor(COLORS.amber);
    // the tap that chose the row has already been handled; the next one cancels
    this.input.once(Phaser.Input.Events.POINTER_DOWN, this.onTapCancel);
    this.captureTimer = this.time.delayedCall(CAPTURE_MS, () => this.endCapture('Cancelled.'));
  }

  private readonly onTapCancel = (): void => {
    if (this.capture) this.endCapture('Cancelled.');
  };

  private readonly onKey = (e: KeyboardEvent): void => {
    if (!this.capture) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.repeat) return; // the key that chose the row, still held
    if (e.code === 'Escape') return this.endCapture('Cancelled.');
    if (this.capture.kind !== 'key') return;
    if (RESERVED_CODES.has(e.code)) return this.say(`${keyLabel(e.code)} is kept for the browser. Try another key.`);
    const o = Save.get().options;
    const key = this.capture.key;
    const map = resolveKeymap(o.keymap);
    const old = map[key][0];
    // a key already used elsewhere swaps places, so no action is ever left without a key; an
    // action with a second key (Pause: Space and Enter) just keeps the other one
    for (const r of KEY_ROWS) if (r.key !== key && map[r.key].includes(e.code)) {
      const rest = map[r.key].filter((c) => c !== e.code);
      o.keymap[r.key] = rest[0] ?? old;
    }
    o.keymap[key] = e.code;
    Save.commit();
    getInput().refreshFromSave();
    AudioManager.sfx('menu_select');
    this.endCapture(`${KEY_ROWS.find((r) => r.key === key)?.label} is now ${keyLabel(e.code)}.`);
  };

  private finishPad(key: PadKey, btn: number): void {
    if (btn >= 12 && btn <= 15) return this.say('D-pad buttons are kept for moving. Try another button.');
    if (btn === 16) return this.say('That button is kept for the system. Try another button.');
    const o = Save.get().options;
    const preset = o.gamepadPreset;
    const effective = (k: PadKey): number | undefined => padButtonFor(k, preset, o.padmap);
    const set = (k: PadKey, b: number): void => {
      if (b === defaultPadButton(k, preset)) delete o.padmap[k];
      else o.padmap[k] = b;
    };
    // The layout's own buttons count too (classic: A throws, B sprints, Start pauses), so one
    // button never does two things. The action that had it takes this one's old button, or the
    // first free face button when this one had none (classic jump is up on the d-pad).
    let old = effective(key);
    const label = (k: PadKey): string | undefined => PAD_ROWS.find((r) => r.key === k)?.label;
    let moved = '';
    for (const r of PAD_ROWS) if (r.key !== key && effective(r.key) === btn) {
      if (old === undefined) old = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].find((b) => b !== btn && PAD_ROWS.every((p) => effective(p.key) !== b));
      if (old !== undefined) {
        set(r.key, old);
        moved = ` ${label(r.key)} moved to ${padName(old)}.`;
      }
    }
    set(key, btn);
    Save.commit();
    getInput().refreshFromSave();
    AudioManager.sfx('menu_select');
    this.endCapture(`${label(key)} is now ${padName(btn)}.${moved}`);
  }

  private resetControls(): void {
    // a wiped remap is a lot to lose to one stray press: ask for a second one
    if (this.time.now - this.resetArmedAt > 4000) {
      this.resetArmedAt = this.time.now;
      this.prompt.setText('Choose Reset controls again to go back to the defaults.').setColor(COLORS.amber);
      return;
    }
    this.resetArmedAt = -Infinity;
    const o = Save.get().options;
    o.keymap = {};
    o.padmap = {};
    o.gamepadPreset = 'classic';
    Save.commit();
    getInput().refreshFromSave();
    this.menu.refresh();
    this.say('Controls reset to the defaults.');
  }

  private endCapture(message: string): void {
    this.capture = null;
    this.captureTimer?.remove();
    this.captureTimer = undefined;
    this.input.off(Phaser.Input.Events.POINTER_DOWN, this.onTapCancel);
    this.menu.refresh();
    this.say(message);
    this.input_.reset();
    this.quietSteps = 6;
  }

  private arrangeTouch(): void {
    this.editingTouch = true;
    this.say('Drag the d-pad and Jump button where your thumbs rest. Tap Done when finished.');
    editTouchLayout(() => {
      this.editingTouch = false;
      this.input_.reset();
      this.quietSteps = 6;
      this.say('Touch layout saved.');
    });
  }

  private back(): void {
    this.scene.start('Options', this.data_);
  }
}

/** Options → Assist: for younger players, or anyone who wants a gentler game. */
export class AssistScene extends Phaser.Scene {
  private menu!: Menu;
  private input_ = getInput().state;
  private data_!: OptionsData;

  constructor() {
    super({ key: 'Assist' });
  }

  create(data: OptionsData): void {
    this.data_ = data;
    const W = CONFIG.WIDTH;
    const H = CONFIG.HEIGHT;
    panel(this, 'ASSIST');
    const a = Save.get().options.assist;
    const o = Save.get().options;
    const commit = (): void => Save.commit();
    const cycle = <T>(list: readonly T[], v: T, d: number): T => list[(list.indexOf(v) + d + list.length) % list.length];
    const shields = [0, 1, 2] as const;
    this.menu = new Menu(this, W / 2 - 340, 170, [
      {
        label: 'Extra hearts',
        value: () => (a.shield === 0 ? 'Off' : `+${a.shield}`),
        onLeft: () => { a.shield = cycle(shields, a.shield as 0 | 1 | 2, -1); commit(); },
        onRight: () => { a.shield = cycle(shields, a.shield as 0 | 1 | 2, 1); commit(); },
      },
      {
        label: 'Infinite lives',
        value: () => (a.infiniteLives ? 'On' : 'Off'),
        onLeft: () => { a.infiniteLives = !a.infiniteLives; commit(); },
        onRight: () => { a.infiniteLives = !a.infiniteLives; commit(); },
      },
      {
        label: 'Game speed',
        value: () => `${Math.round(a.speed * 100)}%`,
        onLeft: () => { a.speed = cycle(ASSIST_SPEEDS, a.speed as (typeof ASSIST_SPEEDS)[number], 1); commit(); },
        onRight: () => { a.speed = cycle(ASSIST_SPEEDS, a.speed as (typeof ASSIST_SPEEDS)[number], -1); commit(); },
      },
      {
        label: 'Tutorial hints in 1-1',
        value: () => (o.hintsDone ? 'Off' : 'On'),
        onLeft: () => { o.hintsDone = !o.hintsDone; commit(); },
        onRight: () => { o.hintsDone = !o.hintsDone; commit(); },
      },
      { label: 'Back', onSelect: () => this.scene.start('Options', this.data_) },
    ], { gap: 52, fontSize: 26, width: 680 });
    this.menu.onCancel = () => this.scene.start('Options', this.data_);
    uiText(this, W / 2, H - 120, 'Extra hearts take a hit before Jimothy loses a power-up.\nThey come back with every life.', { fontSize: 18, color: COLORS.mist, display: false, align: 'center' }).setOrigin(0.5);
    this.input_.reset();
  }

  override update(): void {
    this.input_.update();
    this.menu.update(this.input_);
  }
}
