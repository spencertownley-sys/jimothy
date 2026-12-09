import Phaser from 'phaser';
import { CONFIG } from '../config';
import { AudioManager } from '../core/audio/AudioManager';
import { getInput } from '../core/input';
import { Save } from '../core/save/Save';
import { GALLERY, TOTAL_GEODUCKS } from '../data/gallery';
import { COLORS, smallSize, uiText } from '../ui/text';
import { wantsTouchControls } from '../ui/TouchControls';

const COLS = 4;
const CW = 216;
const CH = 122;
const GAP = 14;

/**
 * Concept art and lore, unlocked by geoducks. A 4×4 wall of cards; pick one to see it large with
 * its lore, ◀ ▶ to flip through the unlocked ones. Images load on entry, unlocked ones only.
 */
export class GalleryScene extends Phaser.Scene {
  private input_ = getInput().state;
  private index = 0;
  private frames: Phaser.GameObjects.Rectangle[] = [];
  private viewer?: Phaser.GameObjects.Container;
  private gridHint?: Phaser.GameObjects.Text;
  private viewing = -1;

  constructor() {
    super({ key: 'Gallery' });
  }

  preload(): void {
    const n = Save.totalGeoducks();
    for (const c of GALLERY) {
      const key = `story:${c.image}`;
      if (n >= c.need && !this.textures.exists(key)) this.load.image(key, `assets/story/${c.image}.jpg`);
    }
    const W = CONFIG.WIDTH;
    const loading = uiText(this, W / 2, CONFIG.HEIGHT / 2, 'Opening the gallery…', { fontSize: 24, color: COLORS.mist, display: false }).setOrigin(0.5);
    this.load.once(Phaser.Loader.Events.COMPLETE, () => loading.destroy());
  }

  create(): void {
    const W = CONFIG.WIDTH;
    const H = CONFIG.HEIGHT;
    this.frames = [];
    this.viewer = undefined;
    this.viewing = -1;
    this.cameras.main.setBackgroundColor(COLORS.cedar);
    const n = Save.totalGeoducks();
    uiText(this, W / 2, 44, 'GALLERY', { fontSize: 40, color: COLORS.amber }).setOrigin(0.5);
    const open = GALLERY.filter((c) => n >= c.need).length;
    uiText(this, W / 2, 84, `${n} of ${TOTAL_GEODUCKS} geoducks found  ·  ${open} of ${GALLERY.length} cards`, { fontSize: 20, display: false }).setOrigin(0.5);
    const x0 = W / 2 - (COLS * CW + (COLS - 1) * GAP) / 2 + CW / 2;
    const y0 = 116 + CH / 2;
    GALLERY.forEach((c, i) => {
      const x = x0 + (i % COLS) * (CW + GAP);
      const y = y0 + Math.floor(i / COLS) * (CH + GAP);
      const unlocked = n >= c.need;
      const key = `story:${c.image}`;
      if (unlocked && this.textures.exists(key)) {
        const img = this.add.image(x, y, key);
        img.setScale(Math.max(CW / img.width, CH / img.height));
        img.setCrop((img.width - CW / img.scale) / 2, (img.height - CH / img.scale) / 2, CW / img.scale, CH / img.scale);
        uiText(this, x - CW / 2 + 10, y + CH / 2 - 16, c.title, { fontSize: smallSize(16, 20) }).setOrigin(0, 0.5);
      } else {
        this.add.rectangle(x, y, CW, CH, 0x1c2426, 0.92);
        uiText(this, x, y - 10, '?', { fontSize: 44, color: '#5b5753' }).setOrigin(0.5);
        uiText(this, x, y + 34, `${c.need} geoduck${c.need > 1 ? 's' : ''}`, { fontSize: smallSize(18, 24), color: COLORS.mist, display: false }).setOrigin(0.5);
      }
      const frame = this.add.rectangle(x, y, CW, CH).setStrokeStyle(4, unlocked ? 0x8a6a40 : 0x3a3633).setInteractive({ useHandCursor: unlocked });
      frame.on('pointerdown', () => {
        if (this.viewing >= 0) return;
        this.select(i);
        this.open(i);
      });
      this.frames.push(frame);
    });
    const hint = wantsTouchControls() ? 'tap a card or use the d-pad   ·   A look   ·   B back' : '◀ ▶ ▲ ▼ choose   ·   A / START look   ·   B back';
    this.gridHint = uiText(this, W / 2, H - 3, hint, { fontSize: smallSize(16), color: COLORS.mist, display: false }).setOrigin(0.5, 1);
    this.select(0);
    this.input_.reset();
  }

  private unlocked(i: number): boolean {
    return Save.totalGeoducks() >= GALLERY[i].need;
  }

  private select(i: number): void {
    this.index = i;
    this.frames.forEach((f, j) => f.setStrokeStyle(j === i ? 6 : 4, j === i ? COLORS.amberHex : this.unlocked(j) ? 0x8a6a40 : 0x3a3633));
  }

  private open(i: number): void {
    if (!this.unlocked(i) || !this.textures.exists(`story:${GALLERY[i].image}`)) {
      AudioManager.sfx('menu_back');
      return;
    }
    AudioManager.sfx('menu_select');
    this.viewer?.destroy();
    const W = CONFIG.WIDTH;
    const H = CONFIG.HEIGHT;
    const c = GALLERY[i];
    // opaque, so the grid's title and hint don't show through behind the painting
    const shade = this.add.rectangle(W / 2, H / 2, W, H, 0x0d1a17, 1).setInteractive();
    shade.on('pointerdown', () => this.close());
    const img = this.add.image(W / 2, 300, `story:${c.image}`);
    img.setScale(Math.min(940 / img.width, 520 / img.height));
    const title = uiText(this, W / 2, 594, c.title, { fontSize: 30, color: COLORS.amber }).setOrigin(0.5);
    const lore = uiText(this, W / 2, 646, c.lore, { fontSize: 19, display: false, align: 'center', wordWrapWidth: 900 }).setOrigin(0.5);
    // readable on a phone; there, a tap anywhere closes the viewer
    const hint = uiText(this, W / 2, H - 3, wantsTouchControls() ? 'tap to close   ·   ◀ ▶ flip' : '◀ ▶ flip   ·   B close', { fontSize: smallSize(18), color: COLORS.mist, display: false }).setOrigin(0.5, 1);
    this.viewer = this.add.container(0, 0, [shade, img, title, lore, hint]).setDepth(10).setAlpha(0);
    this.tweens.add({ targets: this.viewer, alpha: 1, duration: 160 });
    this.viewing = i;
    // the wall's own hint sits right under the viewer's: hide it so the two don't show through each other
    this.gridHint?.setVisible(false);
  }

  private close(): void {
    this.viewer?.destroy();
    this.viewer = undefined;
    this.viewing = -1;
    this.gridHint?.setVisible(true);
  }

  /** Next unlocked card in a direction, wrapping. */
  private flip(d: number): void {
    for (let k = 1; k <= GALLERY.length; k++) {
      const j = (this.viewing + d * k + GALLERY.length * 4) % GALLERY.length;
      if (this.unlocked(j)) {
        this.select(j);
        this.open(j);
        return;
      }
    }
  }

  override update(): void {
    this.input_.update();
    const inp = this.input_;
    if (this.viewing >= 0) {
      if (inp.justPressed('left')) this.flip(-1);
      else if (inp.justPressed('right')) this.flip(1);
      else if (inp.justPressed('b') || inp.justPressed('a') || inp.justPressed('start')) this.close();
      return;
    }
    let i = this.index;
    if (inp.justPressed('left')) i = (i + GALLERY.length - 1) % GALLERY.length;
    else if (inp.justPressed('right')) i = (i + 1) % GALLERY.length;
    else if (inp.justPressed('down')) i = (i + COLS) % GALLERY.length;
    else if (inp.justPressed('jump')) i = (i - COLS + GALLERY.length) % GALLERY.length;
    if (i !== this.index) {
      AudioManager.sfx('menu_move');
      this.select(i);
    }
    if (inp.justPressed('a') || inp.justPressed('start')) this.open(this.index);
    else if (inp.justPressed('b')) this.scene.start('Title', { menu: true });
  }
}
