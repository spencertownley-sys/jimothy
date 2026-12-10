import { Haptics } from '../core/haptics';
import { getInput } from '../core/input';
import type { InputKey } from '../core/input/InputState';
import { AudioManager } from '../core/audio/AudioManager';
import { Save } from '../core/save/Save';
import { DEFAULT_TOUCH_UI } from '../core/save/SaveV1';
import { dpadKeys } from './dpad';

/** True on phones/tablets, or when forced via ?touch=1 for desktop testing. */
export function wantsTouchControls(): boolean {
  if (typeof window === 'undefined') return false;
  touchAnswer ??= new URLSearchParams(window.location.search).get('touch') === '1' || (window.matchMedia?.('(pointer: coarse)').matches ?? false);
  return touchAnswer;
}
let touchAnswer: boolean | undefined;

const CSS = `
.jt-shell { display: flex; width: 100%; height: 100%; align-items: stretch; background: #10201c; }
.jt-shell > #game { flex: 1 1 auto; min-width: 0; height: 100%; }
.jt-shell.is-swapped { flex-direction: row-reverse; }
.jt-shell.is-swapped .jt-left { border-right: 0; border-left: 3px solid #2a1a0e; }
.jt-shell.is-swapped .jt-right { border-left: 0; border-right: 3px solid #2a1a0e; }
.jt-panel {
  flex: 0 0 calc(clamp(128px, 18vw, 210px) * var(--jt-size, 1)); position: relative; display: flex; flex-direction: column;
  align-items: center; justify-content: space-between; box-sizing: border-box;
  background: #14271f url("assets/ui/panel.jpg") center / cover;
  box-shadow: inset 0 0 24px rgba(0,0,0,.55);
  touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
  padding-top: max(10px, env(safe-area-inset-top)); padding-bottom: max(14px, env(safe-area-inset-bottom));
}
.jt-left { padding-left: max(6px, env(safe-area-inset-left)); padding-right: 6px; border-right: 3px solid #2a1a0e; }
.jt-right { padding-right: max(6px, env(safe-area-inset-right)); padding-left: 6px; border-left: 3px solid #2a1a0e; }
.jt-btn {
  display: block; aspect-ratio: 1; background: center / contain no-repeat; border: 0; padding: 0;
  filter: drop-shadow(0 4px 6px rgba(0,0,0,.55)); transition: transform 60ms ease-out, filter 60ms;
  -webkit-tap-highlight-color: transparent; touch-action: none;
}
.jt-btn.is-down { transform: scale(.9) translateY(2px); filter: brightness(1.25) drop-shadow(0 1px 2px rgba(0,0,0,.6)); }
.jt-pause { width: 46%; max-width: calc(64px * var(--jt-size, 1)); background-image: url("assets/ui/btn_pause.png"); }
.jt-dpad { width: 96%; max-width: calc(200px * var(--jt-size, 1)); background-image: url("assets/ui/dpad.png"); margin-bottom: 6%; }
.jt-dpad.d-left { transform: perspective(300px) rotateY(-14deg); }
.jt-dpad.d-right { transform: perspective(300px) rotateY(14deg); }
.jt-dpad.d-down { transform: perspective(300px) rotateX(-14deg); }
.jt-dpad.d-up { transform: perspective(300px) rotateX(14deg); }
.jt-jump { width: 82%; max-width: calc(168px * var(--jt-size, 1)); background-image: url("assets/ui/btn_jump.png"); }
.jt-row { display: flex; width: 100%; justify-content: space-between; align-items: flex-end; margin-bottom: 4%; }
.jt-a { width: 50%; max-width: calc(104px * var(--jt-size, 1)); background-image: url("assets/ui/btn_a.png"); margin-top: -8%; }
.jt-b { width: 46%; max-width: calc(96px * var(--jt-size, 1)); background-image: url("assets/ui/btn_b.png"); margin-top: 18%; }
.jt-spacer { flex: 1 1 0; min-height: 0; }
.jt-group { display: flex; flex-direction: column; align-items: center; width: 100%; }
.jt-btn { position: relative; }
/* a bigger target than the painted button: thumbs land a little off-centre */
.jt-btn::after { content: ""; position: absolute; inset: -14px; }
.jt-shell.is-editing .jt-group { outline: 3px dashed #f4b860; outline-offset: 4px; border-radius: 12px; cursor: grab; }
.jt-edit {
  position: fixed; left: 50%; top: 50%; transform: translate(-50%, -50%); z-index: 20;
  background: rgba(16, 32, 28, .94); color: #f3ead8; border: 3px solid #8a6a40; border-radius: 14px;
  padding: 16px 18px; font: 600 16px/1.4 system-ui, sans-serif; display: grid; gap: 10px; width: min(360px, 60vw);
}
.jt-edit p { margin: 0; }
.jt-edit .row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.jt-edit button { font: 700 16px system-ui, sans-serif; min-height: 44px; min-width: 44px; padding: 0 14px; border-radius: 10px; border: 2px solid #8a6a40; background: #233b31; color: #f3ead8; }
.jt-edit button.done { background: #f4a53c; color: #1a1208; border-color: #f4a53c; }
/* iPhone haptics: a real iOS switch, invisible, under the thumb (see nativeTick) */
.jt-tick { position: absolute; inset: 0; opacity: 0.01; overflow: hidden; -webkit-tap-highlight-color: transparent; }
.jt-tick input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; }
`;

const DIRS: readonly InputKey[] = ['left', 'right', 'down', 'jump'];

interface Layout {
  shell: HTMLElement;
  left: HTMLElement;
  right: HTMLElement;
  dpadAbove: HTMLElement;
  dpadBelow: HTMLElement;
  jumpAbove: HTMLElement;
  jumpBelow: HTMLElement;
  dpadGroup: HTMLElement;
  jumpGroup: HTMLElement;
}
let layout: Layout | null = null;
let editing = false;

/** Applies the saved size, side and thumb positions (Options → Controls → Arrange touch controls). */
export function applyTouchLayout(): void {
  if (!layout) return;
  const t = Save.get().options.touchUi;
  layout.shell.style.setProperty('--jt-size', String(t.size));
  layout.shell.classList.toggle('is-swapped', t.swap);
  layout.dpadAbove.style.flexGrow = String(t.dpadY);
  layout.dpadBelow.style.flexGrow = String(1 - t.dpadY);
  layout.jumpAbove.style.flexGrow = String(t.jumpY);
  layout.jumpBelow.style.flexGrow = String(1 - t.jumpY);
}

/**
 * Arrange mode: the buttons stop sending input, the d-pad and Jump groups can be dragged up and
 * down their panels, and a small panel over the game offers size, side swap, reset and Done.
 */
export function editTouchLayout(onDone: () => void): void {
  const l = layout;
  if (!l) {
    onDone();
    return;
  }
  editing = true;
  getInput().touch.clear();
  const opts = Save.get().options;
  const t = opts.touchUi;
  l.shell.classList.add('is-editing');
  const box = document.createElement('div');
  box.className = 'jt-edit';
  box.innerHTML = `<p>Drag the d-pad and the Jump button up or down to where your thumbs rest.</p>
    <div class="row"><span>Size</span><button data-act="smaller" aria-label="Smaller">−</button><button data-act="bigger" aria-label="Bigger">+</button></div>
    <div class="row"><button data-act="swap">Swap sides</button><button data-act="reset">Reset</button><button data-act="done" class="done">Done</button></div>`;
  document.body.appendChild(box);
  const clickHandler = (e: Event): void => {
    const act = (e.target as HTMLElement).closest('button')?.dataset.act;
    if (!act) return;
    if (act === 'smaller') t.size = Math.max(0.75, Math.round((t.size - 0.1) * 100) / 100);
    if (act === 'bigger') t.size = Math.min(1.3, Math.round((t.size + 0.1) * 100) / 100);
    if (act === 'swap') t.swap = !t.swap;
    if (act === 'reset') Object.assign(t, DEFAULT_TOUCH_UI);
    applyTouchLayout();
    if (act === 'done') finish();
  };
  box.addEventListener('click', clickHandler);
  const drags: [HTMLElement, HTMLElement, 'dpadY' | 'jumpY'][] = [
    [l.dpadGroup, l.left, 'dpadY'],
    [l.jumpGroup, l.right, 'jumpY'],
  ];
  const cleanups: (() => void)[] = [];
  for (const [grp, pnl, field] of drags) {
    let id: number | null = null;
    const down = (e: PointerEvent): void => {
      if (!editing) return;
      id = e.pointerId;
      grp.setPointerCapture?.(e.pointerId);
      e.preventDefault();
    };
    const move = (e: PointerEvent): void => {
      if (e.pointerId !== id) return;
      const r = pnl.getBoundingClientRect();
      const g = grp.getBoundingClientRect();
      const free = Math.max(1, r.height - g.height - 40);
      t[field] = Math.min(1, Math.max(0, (e.clientY - r.top - g.height / 2 - 20) / free));
      applyTouchLayout();
    };
    const up = (e: PointerEvent): void => {
      if (e.pointerId === id) id = null;
    };
    grp.addEventListener('pointerdown', down, { capture: true });
    grp.addEventListener('pointermove', move);
    grp.addEventListener('pointerup', up);
    grp.addEventListener('pointercancel', up);
    cleanups.push(() => {
      grp.removeEventListener('pointerdown', down, { capture: true });
      grp.removeEventListener('pointermove', move);
      grp.removeEventListener('pointerup', up);
      grp.removeEventListener('pointercancel', up);
    });
  }
  function finish(): void {
    editing = false;
    l!.shell.classList.remove('is-editing');
    box.remove();
    for (const c of cleanups) c();
    Save.commit();
    getInput().touch.clear();
    onDone();
  }
}

/**
 * Builds the off-screen controller: two wooden side panels with Higgsfield-painted buttons,
 * placed beside the game canvas (never over it). Left: pause + d-pad (up on the d-pad also
 * jumps). Right: a big jump button with A (throw) and B (sprint) below. Multi-touch; a thumb can
 * slide across the d-pad without lifting. Writes only into TouchSource.
 */
export function mountTouchPanels(gameEl: HTMLElement): void {
  if (document.querySelector('.jt-shell')) return;
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  const shell = document.createElement('div');
  shell.className = 'jt-shell';
  gameEl.parentElement?.insertBefore(shell, gameEl);
  const left = panel('jt-panel jt-left');
  const right = panel('jt-panel jt-right');
  shell.append(left, gameEl, right);

  const touch = getInput().touch;

  // left: pause on top, d-pad at thumb height (where is up to the player: Options → Controls)
  const pause = button('jt-btn jt-pause', 'Pause');
  const dpad = button('jt-btn jt-dpad', 'Direction pad');
  const dpadGroup = group(dpad);
  const dpadAbove = spacer();
  const dpadBelow = spacer();
  left.append(pause, dpadAbove, dpadGroup, dpadBelow);
  holdButton(pause, 'start', 'pause');
  dpadControl(dpad);

  // right: jump on top, B and A below
  const jump = button('jt-btn jt-jump', 'Jump');
  const row = document.createElement('div');
  row.className = 'jt-row';
  const b = button('jt-btn jt-b', 'B: sprint');
  const a = button('jt-btn jt-a', 'A: throw');
  row.append(b, a);
  const jumpGroup = group(jump, row);
  const jumpAbove = spacer();
  const jumpBelow = spacer();
  right.append(jumpAbove, jumpGroup, jumpBelow);
  layout = { shell, dpadAbove, dpadBelow, jumpAbove, jumpBelow, dpadGroup, jumpGroup, left, right };
  applyTouchLayout();
  for (const el of [pause, dpad, jump, a, b]) nativeTick(el);
  holdButton(jump, 'jump', 'jumpButton');
  holdButton(a, 'a', 'aButton');
  holdButton(b, 'b', 'bButton');

  // never let a stuck finger keep Jimothy running
  window.addEventListener('blur', () => touch.clear());
  document.addEventListener('visibilitychange', () => document.hidden && touch.clear());

  function panel(cls: string): HTMLDivElement {
    const el = document.createElement('div');
    el.className = cls;
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    return el;
  }

  function group(...children: HTMLElement[]): HTMLDivElement {
    const el = document.createElement('div');
    el.className = 'jt-group';
    el.append(...children);
    return el;
  }

  function spacer(): HTMLDivElement {
    const el = document.createElement('div');
    el.className = 'jt-spacer';
    return el;
  }

  function button(cls: string, label: string): HTMLDivElement {
    const el = document.createElement('div');
    el.className = cls;
    el.setAttribute('role', 'button');
    el.setAttribute('aria-label', label);
    return el;
  }

  /**
   * iPhone Safari has no Vibration API, and it ignores a switch toggled from code outside a
   * gesture. But a real <input type=checkbox switch> toggled by a real finger always plays the
   * system tick (iOS 18+). So every button carries one, invisible, under the thumb: lifting the
   * finger toggles it and iOS buzzes. Touch pointers are implicitly captured to what they first
   * touched, so the tap lands on the switch and still bubbles to the button's handlers.
   */
  function nativeTick(el: HTMLElement): void {
    if (!Haptics.iosNative) return;
    const label = document.createElement('label');
    label.className = 'jt-tick';
    label.setAttribute('aria-hidden', 'true');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('switch', '');
    input.tabIndex = -1;
    label.appendChild(input);
    // Vibration off in Options: stop the toggle, and with it the tick
    label.addEventListener('click', (e) => {
      if (!Haptics.enabled()) e.preventDefault();
    });
    el.appendChild(label);
  }

  function firstTouch(): void {
    AudioManager.unlock();
  }

  // Each control holds its keys under its own name (see TouchSource): the d-pad letting go of
  // `jump` must never release the Jump button a second thumb is still pressing.
  function holdButton(el: HTMLElement, key: InputKey, owner: string): void {
    const pointers = new Set<number>();
    const update = (): void => {
      el.classList.toggle('is-down', pointers.size > 0);
    };
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (editing) return;
      firstTouch();
      // a touch is already captured to what it landed on (the tick switch); capturing it to the
      // button instead would send the click there and the switch would never toggle
      if (e.pointerType !== 'touch') el.setPointerCapture?.(e.pointerId);
      if (pointers.size === 0) Haptics.pulse('tap');
      // press every time (it's idempotent): if a lost pointerup left `pointers` stale, the button
      // must still work on the next touch
      touch.press(key, owner);
      pointers.add(e.pointerId);
      update();
    });
    const up = (e: PointerEvent): void => {
      pointers.delete(e.pointerId);
      if (pointers.size === 0) touch.release(key, owner);
      update();
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('lostpointercapture', up);
    // touch.clear() on blur drops the key; forget the fingers too so the next touch starts clean
    window.addEventListener('blur', () => {
      pointers.clear();
      update();
    });
  }

  function dpadControl(el: HTMLElement): void {
    const OWNER = 'dpad';
    let pointer: number | null = null;
    let keys: InputKey[] = [];
    const show = (): void => {
      el.classList.toggle('d-left', keys.includes('left'));
      el.classList.toggle('d-right', keys.includes('right'));
      el.classList.toggle('d-down', keys.includes('down'));
      el.classList.toggle('d-up', keys.includes('jump'));
    };
    const apply = (e: PointerEvent): void => {
      const r = el.getBoundingClientRect();
      // -1..1 from the d-pad centre
      const dx = ((e.clientX - r.left) / r.width) * 2 - 1;
      const dy = ((e.clientY - r.top) / r.height) * 2 - 1;
      const next = dpadKeys(dx, dy, keys);
      // a buzz each time the thumb rolls onto a new direction, like the click of a real d-pad
      if (next.some((k) => !keys.includes(k))) Haptics.pulse('tap');
      keys = next;
      touch.setHeld(keys, DIRS, OWNER);
      show();
    };
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (editing) return;
      firstTouch();
      pointer = e.pointerId;
      keys = [];
      if (e.pointerType !== 'touch') el.setPointerCapture?.(e.pointerId);
      apply(e);
    });
    el.addEventListener('pointermove', (e) => {
      if (e.pointerId === pointer) apply(e);
    });
    const end = (e: PointerEvent): void => {
      if (e.pointerId !== pointer) return;
      pointer = null;
      keys = [];
      touch.setHeld([], DIRS, OWNER);
      show();
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('lostpointercapture', end);
  }
}
