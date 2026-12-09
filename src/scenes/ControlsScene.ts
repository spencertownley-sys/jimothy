import Phaser from 'phaser';
import { CONFIG } from '../config';
import { AudioManager } from '../core/audio/AudioManager';
import { getInput } from '../core/input';
import { newlyPressedButton, pressedButtons } from '../core/input/GamepadSource';
import type { InputKey } from '../core/input/InputState';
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

type PadKey = 'jump' | 'a' | 'b' | 'start';
const PAD_ROWS: { key: PadKey; label: string }[] = [
  { key: 'jump', label: 'Pad: jump' },
  { key: 'b', label: 'Pad: sprint' },
  { key: 'a', label: 'Pad: throw' },
  { key: 'start', label: 'Pad: pause' },
];

/** Standard-mapping button names, so "button 0" reads as something on the pad. */
const PAD_NAMES = ['A / Cross', 'B / Circle', 'X / Square', 'Y / Triangle', 'LB', 'RB', 'LT', 'RT', 'Select', 'Start', 'L3', 'R3', 'D-pad up', 'D-pad down', 'D-pad left', 'D-pad right', 'Home'];
const padName = (i: number): string => PAD_NAMES[i] ?? `Button ${i}`;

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
  private capture: { kind: 'key'; key: InputKey } | { kind: 'pad'; key: PadKey; held: Set<number> } | null = null;
  private quietSteps = 0;
  private editingTouch = false;

  constructor() {
    super({ key: 'Controls' });
  }

  create(data: OptionsData): void {
    this.data_ = data;
    this.capture = null;
    this.editingTouch = false;
    const W = CONFIG.WIDTH;
    const H = CONFIG.HEIGHT;
    panel(this, 'CONTROLS');
    const o = Save.get().options;
    const commit = (): void => {
      Save.commit();
      getInput().refreshFromSave();
    };
    const items: MenuItem[] = [
      ...KEY_ROWS.map((r) => ({ label: r.label, value: () => keyFor(resolveKeymap(o.keymap), r.key), onSelect: () => this.startCapture({ kind: 'key', key: r.key }) })),
      {
        label: 'Gamepad layout',
        value: () => (o.gamepadPreset === 'modern' ? 'Modern (A jumps)' : 'Classic (up jumps)'),
        onLeft: () => { o.gamepadPreset = o.gamepadPreset === 'classic' ? 'modern' : 'classic'; commit(); },
        onRight: () => { o.gamepadPreset = o.gamepadPreset === 'classic' ? 'modern' : 'classic'; commit(); },
      },
      ...PAD_ROWS.map((r) => ({
        label: r.label,
        value: () => (o.padmap[r.key] !== undefined ? padName(o.padmap[r.key]) : 'Layout default'),
        onSelect: () => this.startCapture({ kind: 'pad', key: r.key, held: pressedButtons() }),
      })),
    ];
    if (wantsTouchControls()) items.push({ label: 'Arrange touch controls', onSelect: () => this.arrangeTouch() });
    items.push(
      { label: 'Reset controls', onSelect: () => { o.keymap = {}; o.padmap = {}; o.gamepadPreset = 'classic'; commit(); this.menu.refresh(); this.say('Controls reset to the defaults.'); } },
      { label: 'Back', onSelect: () => this.back() },
    );
    const gap = items.length > 14 ? 33 : 36;
    this.menu = new Menu(this, W / 2 - 370, 128, items, { gap, fontSize: 22, width: 740 });
    this.menu.onCancel = () => this.back();
    // bottom-anchored inside the panel's frame, so the bigger phone size doesn't cross it
    this.prompt = uiText(this, W / 2, H - 45, 'Choose an action, then press the key or button you want for it.', { fontSize: smallSize(18), color: COLORS.mist, display: false }).setOrigin(0.5, 1);
    window.addEventListener('keydown', this.onKey, { capture: true });
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => window.removeEventListener('keydown', this.onKey, { capture: true }));
    this.input_.reset();
  }

  override update(): void {
    this.input_.update();
    if (this.editingTouch) return;
    if (this.capture?.kind === 'pad') {
      const btn = newlyPressedButton(this.capture.held);
      if (btn !== null) this.finishPad(this.capture.key, btn);
      return;
    }
    if (this.capture) return;
    if (this.quietSteps > 0) {
      this.quietSteps--;
      return;
    }
    this.menu.update(this.input_);
  }

  private say(text: string): void {
    this.prompt.setText(text).setColor(COLORS.mist);
  }

  private startCapture(c: NonNullable<ControlsScene['capture']>): void {
    this.capture = c;
    const what = c.kind === 'key' ? KEY_ROWS.find((r) => r.key === c.key)?.label : PAD_ROWS.find((r) => r.key === c.key)?.label;
    this.prompt.setText(c.kind === 'key' ? `Press a key for ${what}  (Esc cancels)` : `Press a gamepad button for ${what}  (Esc cancels)`).setColor(COLORS.amber);
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    if (!this.capture) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.code === 'Escape') return this.endCapture('Cancelled.');
    if (this.capture.kind !== 'key') return;
    if (RESERVED_CODES.has(e.code)) return this.say(`${keyLabel(e.code)} is kept for the browser. Try another key.`);
    const o = Save.get().options;
    const key = this.capture.key;
    const map = resolveKeymap(o.keymap);
    const old = map[key][0];
    // a key already used elsewhere swaps places, so no action is ever left without a key
    for (const r of KEY_ROWS) if (r.key !== key && map[r.key].includes(e.code)) o.keymap[r.key] = old;
    o.keymap[key] = e.code;
    Save.commit();
    getInput().refreshFromSave();
    AudioManager.sfx('menu_select');
    this.endCapture(`${KEY_ROWS.find((r) => r.key === key)?.label} is now ${keyLabel(e.code)}.`);
  };

  private finishPad(key: PadKey, btn: number): void {
    const o = Save.get().options;
    const old = o.padmap[key];
    for (const r of PAD_ROWS) if (r.key !== key && o.padmap[r.key] === btn) {
      if (old === undefined) delete o.padmap[r.key];
      else o.padmap[r.key] = old;
    }
    o.padmap[key] = btn;
    Save.commit();
    getInput().refreshFromSave();
    AudioManager.sfx('menu_select');
    this.endCapture(`${PAD_ROWS.find((r) => r.key === key)?.label} is now ${padName(btn)}.`);
  }

  private endCapture(message: string): void {
    this.capture = null;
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
