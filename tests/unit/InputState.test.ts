import { describe, expect, it } from 'vitest';
import { emptySnapshot, InputState, type InputSnapshot, type InputSource } from '../../src/core/input/InputState';
import { KeyboardSource } from '../../src/core/input/KeyboardSource';
import { defaultPadButton, GamepadSource, padButtonFor } from '../../src/core/input/GamepadSource';
import { resolveKeymap } from '../../src/core/input/keymap';
import { TouchSource } from '../../src/core/input/TouchSource';

class FakeSource implements InputSource {
  snap: InputSnapshot = emptySnapshot();
  read(): InputSnapshot {
    return { ...this.snap };
  }
}

describe('InputState', () => {
  it('edge-detects justPressed / justReleased across fixed steps', () => {
    const src = new FakeSource();
    const input = new InputState([src]);
    input.update();
    expect(input.justPressed('jump')).toBe(false);
    src.snap.jump = true;
    input.update();
    expect(input.get('jump')).toBe(true);
    expect(input.justPressed('jump')).toBe(true);
    input.update();
    expect(input.get('jump')).toBe(true);
    expect(input.justPressed('jump')).toBe(false);
    src.snap.jump = false;
    input.update();
    expect(input.justReleased('jump')).toBe(true);
    expect(input.justPressed('jump')).toBe(false);
  });

  it('ORs simultaneous sources together', () => {
    const kb = new KeyboardSource(undefined, undefined);
    const pad = new GamepadSource(() => [
      { connected: true, buttons: [{ pressed: true }, { pressed: false }], axes: [0, 0] } as unknown as Gamepad,
    ]);
    const touch = new TouchSource();
    const input = new InputState([kb, pad, touch]);
    kb.setCode('ArrowRight', true);
    touch.set({ down: true });
    input.update();
    expect(input.get('right')).toBe(true); // keyboard
    expect(input.get('a')).toBe(true); // gamepad button 0 (classic preset)
    expect(input.get('down')).toBe(true); // touch
    expect(input.get('left')).toBe(false);
    expect(input.axisX()).toBe(1);
    kb.setCode('ArrowLeft', true);
    input.update();
    expect(input.axisX()).toBe(0); // opposite directions cancel
  });

  it('gamepad "modern" preset moves jump to button 0', () => {
    const pad = new GamepadSource(() => [
      { connected: true, buttons: [{ pressed: true }], axes: [0, 0] } as unknown as Gamepad,
    ]);
    pad.preset = 'modern';
    expect(pad.read().jump).toBe(true);
    expect(pad.read().a).toBe(false);
  });

  it('reset swallows a key still held from the previous scene', () => {
    const src = new FakeSource();
    const input = new InputState([src]);
    src.snap.start = true;
    input.update();
    input.reset();
    expect(input.get('start')).toBe(false);
    input.update();
    expect(input.justPressed('start')).toBe(false); // the same press must not fire again
    src.snap.start = false;
    input.update();
    src.snap.start = true;
    input.update();
    expect(input.justPressed('start')).toBe(true); // a new press works
  });
});

describe('KeyboardSource latching', () => {
  it('a tap shorter than one frame still registers once', () => {
    const kb = new KeyboardSource(undefined, undefined);
    const input = new InputState([kb]);
    kb.setCode('Space', true);
    kb.setCode('Space', false);
    input.update();
    expect(input.justPressed('start')).toBe(true);
    input.update();
    expect(input.get('start')).toBe(false);
  });
});

describe('menus use fixed keys, whatever the remap', () => {
  it('arrows move, Enter chooses and Esc goes back after Jump moved to Space', () => {
    const kb = new KeyboardSource(resolveKeymap({ jump: 'Space', start: 'Enter' }), undefined);
    const input = new InputState([kb]);
    input.update();
    kb.setCode('ArrowUp', true);
    input.update();
    expect(input.menu.justPressed('jump')).toBe(true); // up in a menu
    expect(input.get('jump')).toBe(false); // not a jump in the level
    expect(input.menu.justPressed('start')).toBe(false); // and never "choose"
    kb.setCode('ArrowUp', false);
    kb.setCode('Enter', true);
    input.update();
    expect(input.menu.justPressed('a')).toBe(true);
    expect(input.justPressed('start')).toBe(true); // Enter still pauses in the level
    kb.setCode('Enter', false);
    kb.setCode('Escape', true);
    input.update();
    expect(input.menu.justPressed('b')).toBe(true);
  });

  it('pad A chooses in menus even when the layout or a remap makes it jump', () => {
    const pad = new GamepadSource(() => [
      { connected: true, buttons: [{ pressed: true }], axes: [0, 0] } as unknown as Gamepad,
    ]);
    pad.preset = 'modern';
    const input = new InputState([pad]);
    input.update();
    expect(input.get('jump')).toBe(true);
    expect(input.menu.justPressed('a')).toBe(true);
    expect(input.menu.justPressed('jump')).toBe(false);
  });

  it('remembers which source was pressed last', () => {
    const kb = new KeyboardSource(undefined, undefined);
    let pressed = false;
    const pad = new GamepadSource(() => [
      { connected: true, buttons: [{ pressed }, { pressed: false }], axes: [0, 0] } as unknown as Gamepad,
    ]);
    const input = new InputState([kb, pad]);
    input.update();
    kb.setCode('ArrowRight', true);
    input.update();
    expect(input.lastSource).toBe(kb);
    pressed = true;
    input.update();
    expect(input.lastSource).toBe(pad);
  });
});

describe('gamepad buttons per layout', () => {
  it('names the button each action really uses', () => {
    expect(defaultPadButton('jump', 'classic')).toBeUndefined(); // up on the d-pad
    expect(defaultPadButton('a', 'classic')).toBe(0);
    expect(defaultPadButton('jump', 'modern')).toBe(0);
    expect(defaultPadButton('a', 'modern')).toBe(2);
    expect(padButtonFor('start', 'classic', {})).toBe(9);
    expect(padButtonFor('b', 'classic', { b: 4 })).toBe(4);
  });
});
