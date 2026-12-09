import Phaser from 'phaser';
import { AudioManager } from '../core/audio/AudioManager';
import type { InputState } from '../core/input/InputState';
import { COLORS, uiText } from './text';

export interface MenuItem {
  label: string;
  /** Optional value shown right-aligned (options rows). */
  value?: () => string;
  onLeft?: () => void;
  onRight?: () => void;
  onSelect?: () => void;
  disabled?: boolean;
}

/** Chalkboard-style vertical menu driven only by InputState (keyboard, pad, touch alike). */
export class Menu {
  index = 0;
  private texts: Phaser.GameObjects.Text[] = [];
  private values: Phaser.GameObjects.Text[] = [];
  private underline: Phaser.GameObjects.Rectangle;
  private items: MenuItem[];
  private scene: Phaser.Scene;
  private gap: number;
  private container: Phaser.GameObjects.Container;
  onCancel?: () => void;
  private pointerIndex = -1;
  /** rows shown at once (a long list scrolls to keep the cursor in view); 0 shows them all */
  private rows: number;
  private top = 0;
  private arrows: Phaser.GameObjects.Text[] = [];

  constructor(scene: Phaser.Scene, x: number, y: number, items: MenuItem[], opts: { gap?: number; fontSize?: number; width?: number; rows?: number } = {}) {
    this.scene = scene;
    this.items = items;
    this.gap = opts.gap ?? 48;
    this.rows = opts.rows && opts.rows < items.length ? opts.rows : 0;
    const fontSize = opts.fontSize ?? 30;
    const width = opts.width ?? 420;
    this.container = scene.add.container(0, 0);
    items.forEach((item, i) => {
      const t = uiText(scene, x, y + i * this.gap, item.label, { fontSize, color: item.disabled ? '#8e8a86' : COLORS.paper });
      t.setOrigin(0, 0.5);
      t.setInteractive({ useHandCursor: !item.disabled });
      t.on('pointerover', () => this.setIndex(i));
      t.on('pointerdown', () => {
        this.setIndex(i);
        this.pointerIndex = i;
      });
      this.texts.push(t);
      const v = uiText(scene, x + width, y + i * this.gap, item.value ? item.value() : '', { fontSize, color: COLORS.amber });
      v.setOrigin(1, 0.5);
      this.values.push(v);
      this.container.add([t, v]);
    });
    this.underline = scene.add.rectangle(x, y + 18, 60, 4, COLORS.amberHex).setOrigin(0, 0.5);
    this.container.add(this.underline);
    this.container.setDepth(5);
    if (this.rows) {
      // ▲ / ▼ at the right edge when there is more of the list above or below
      const ax = x + width + 24;
      this.arrows = [y, y + (this.rows - 1) * this.gap].map((ay, k) =>
        uiText(scene, ax, ay, k ? '▼' : '▲', { fontSize: 20, color: COLORS.amber }).setOrigin(0.5).setDepth(5));
    }
    // index starts "nowhere" so the first item gets its colour and full-width underline right away
    this.index = -1;
    this.setIndex(0, true);
  }

  setDepth(d: number): void {
    this.container.setDepth(d);
    this.arrows.forEach((a) => a.setDepth(d));
  }

  /** Move the cursor to item i; `instant` places the underline without the slide. */
  setIndex(i: number, instant = false): void {
    if (i === this.index) return;
    this.index = i;
    const t = this.texts[i];
    this.scroll();
    this.scene.tweens.killTweensOf(this.underline);
    if (instant) this.underline.setPosition(t.x, t.y + 18).width = t.width;
    else this.scene.tweens.add({ targets: this.underline, x: t.x, y: t.y + 18, width: t.width, duration: 120, ease: 'Back.out' });
    this.texts.forEach((txt, j) => txt.setColor(j === i ? COLORS.amber : this.items[j].disabled ? '#8e8a86' : COLORS.paper));
  }

  /** For a list longer than `rows`: shift it so the cursor row is in view and hide the rest. */
  private scroll(): void {
    if (!this.rows) return;
    const n = this.items.length;
    this.top = Phaser.Math.Clamp(this.top, this.index - this.rows + 1, this.index);
    this.top = Phaser.Math.Clamp(this.top, 0, n - this.rows);
    this.container.y = -this.top * this.gap;
    this.texts.forEach((t, j) => {
      const shown = j >= this.top && j < this.top + this.rows;
      t.setVisible(shown);
      this.values[j].setVisible(shown);
    });
    this.arrows[0].setVisible(this.top > 0);
    this.arrows[1].setVisible(this.top + this.rows < n);
  }

  refresh(): void {
    this.items.forEach((item, i) => this.values[i].setText(item.value ? item.value() : ''));
  }

  update(state: InputState): void {
    // fixed menu keys (arrows, Enter, Esc, pad A/B): a remap never changes how menus work
    const input = state.menu;
    const n = this.items.length;
    if (input.justPressed('down')) {
      AudioManager.sfx('menu_move');
      this.setIndex((this.index + 1) % n);
    } else if (input.justPressed('jump')) {
      AudioManager.sfx('menu_move');
      this.setIndex((this.index - 1 + n) % n);
    }
    const item = this.items[this.index];
    if (input.justPressed('left') && item.onLeft) {
      item.onLeft();
      AudioManager.sfx('menu_move');
      this.refresh();
    } else if (input.justPressed('right') && item.onRight) {
      item.onRight();
      AudioManager.sfx('menu_move');
      this.refresh();
    }
    const selectNow = input.justPressed('a') || input.justPressed('start') || this.pointerIndex === this.index;
    this.pointerIndex = -1;
    if (selectNow) {
      if (item.disabled) {
        AudioManager.sfx('menu_back');
      } else if (item.onSelect) {
        AudioManager.sfx('menu_select');
        item.onSelect();
      } else if (item.onRight) {
        item.onRight();
        this.refresh();
      }
      return;
    }
    if (input.justPressed('b') && this.onCancel) {
      AudioManager.sfx('menu_back');
      this.onCancel();
    }
  }

  destroy(): void {
    this.arrows.forEach((a) => a.destroy());
    this.container.destroy(true);
  }
}
