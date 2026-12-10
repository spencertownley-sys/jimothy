import Phaser from 'phaser';
import { CONFIG } from '../config';
import { bus, EV, type BossState, type HudState } from '../core/events';
import { Save } from '../core/save/Save';
import { COLORS, smallSize, uiText } from '../ui/text';

/** Runs in parallel over GameScene. Paw hearts, latte count, geoduck silhouettes, optional timer. */
export class HUDScene extends Phaser.Scene {
  private hearts: Phaser.GameObjects.Image[] = [];
  private shields: Phaser.GameObjects.Image[] = [];
  private latteText!: Phaser.GameObjects.Text;
  private livesText!: Phaser.GameObjects.Text;
  private ducks: Phaser.GameObjects.Image[] = [];
  private timer!: Phaser.GameObjects.Text;
  private runTimer!: Phaser.GameObjects.Text;
  private toastText!: Phaser.GameObjects.Text;
  private powerIcon!: Phaser.GameObjects.Image;
  private onUpdate = (s: HudState): void => this.apply(s);
  private onToast = (t: string): void => this.toast(t);
  private onHint = (t: string): void => this.hint(t);
  private hintBox?: Phaser.GameObjects.Container;
  private onPower = (kind: string): void => this.flashPower(kind);
  private onBoss = (b: BossState | null): void => this.showBoss(b);
  private boss?: Phaser.GameObjects.Container;
  /** the how-to-win line under the banner, kept so an hp update doesn't fade it back in */
  private bossTip = '';

  constructor() {
    super({ key: 'HUD' });
  }

  create(): void {
    // the scene object is reused from level to level: a new level's first update isn't news
    this.lastLattes = -1;
    this.lastDucks = [];
    this.add.rectangle(24, 24, 300, 120, 0x1c2426, 0.35).setOrigin(0);
    this.hearts = [0, 1, 2].map((i) => this.add.image(48 + i * 40, 50, 'ui', 'heart_full'));
    // Assist "extra hearts": smaller blue hearts after the three
    this.shields = [0, 1].map((i) => this.add.image(166 + i * 30, 50, 'ui', 'heart_full').setScale(0.72).setTint(0x7fc0de).setVisible(false));
    this.add.image(48, 100, 'items', 'latte').setScale(0.8);
    this.latteText = uiText(this, 72, 100, '×00', { fontSize: 26, color: COLORS.paper }).setOrigin(0, 0.5);
    this.ducks = [0, 1, 2].map((i) => this.add.image(170 + i * 50, 100, 'ui', 'geoduck_silhouette').setScale(0.75));
    this.livesText = uiText(this, 300, 50, '', { fontSize: 20, color: COLORS.mist, display: false }).setOrigin(1, 0.5);
    this.powerIcon = this.add.image(290, 100, 'items', 'teriyaki').setScale(0.7).setAlpha(0);
    this.timer = uiText(this, CONFIG.WIDTH - 24, 36, '', { fontSize: 26, color: COLORS.paper }).setOrigin(1, 0.5);
    this.runTimer = uiText(this, CONFIG.WIDTH - 24, 68, '', { fontSize: 20, color: COLORS.amber }).setOrigin(1, 0.5);
    this.toastText = uiText(this, CONFIG.WIDTH / 2, 60, '', { fontSize: 36, color: COLORS.amber }).setOrigin(0.5).setAlpha(0);
    bus.on(EV.HUD_UPDATE, this.onUpdate);
    bus.on(EV.HUD_TOAST, this.onToast);
    bus.on(EV.HUD_HINT, this.onHint);
    bus.on(EV.HUD_POWER, this.onPower);
    bus.on(EV.HUD_BOSS, this.onBoss);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      bus.off(EV.HUD_UPDATE, this.onUpdate);
      bus.off(EV.HUD_TOAST, this.onToast);
      bus.off(EV.HUD_HINT, this.onHint);
      bus.off(EV.HUD_POWER, this.onPower);
      bus.off(EV.HUD_BOSS, this.onBoss);
    });
  }

  /** A tutorial line on a chalkboard strip under the HUD; stays ~4.5 s or until the next one. */
  private hint(text: string): void {
    this.hintBox?.destroy();
    this.hintBox = undefined;
    if (!text) return;
    const t = uiText(this, 0, 0, text, { fontSize: 24, color: COLORS.paper, display: false, align: 'center' }).setOrigin(0.5);
    const bg = this.add.rectangle(0, 0, t.width + 48, t.height + 22, 0x1c2a24, 0.88).setStrokeStyle(3, 0x8a6a40);
    const box = this.add.container(CONFIG.WIDTH / 2, 178, [bg, t]).setAlpha(0);
    this.hintBox = box;
    this.tweens.add({ targets: box, alpha: 1, duration: 200 });
    this.time.delayedCall(4500, () => {
      if (this.hintBox !== box) return;
      this.tweens.add({ targets: box, alpha: 0, duration: 300, onComplete: () => box.destroy() });
    });
  }

  private lastLattes = -1;
  private lastDucks: boolean[] = [];

  /** A quick scale pop when a number goes up (skipped with reduce motion). */
  private pop(target: Phaser.GameObjects.Components.Transform & Phaser.GameObjects.GameObject, base = 1): void {
    if (Save.get().options.reduceMotion) return;
    this.tweens.killTweensOf(target);
    target.setScale(base * 1.35);
    this.tweens.add({ targets: target, scale: base, duration: 220, ease: 'Back.out' });
  }

  private apply(s: HudState): void {
    this.hearts.forEach((h, i) => h.setFrame(i < s.hearts ? 'heart_full' : 'heart_empty'));
    this.latteText.setText(`×${String(s.lattes).padStart(2, '0')}`);
    if (this.lastLattes >= 0 && s.lattes > this.lastLattes) this.pop(this.latteText);
    this.lastLattes = s.lattes;
    s.geoducks.forEach((g, i) => {
      if (g && this.lastDucks.length && !this.lastDucks[i] && this.ducks[i]) this.pop(this.ducks[i], this.ducks[i].scale);
    });
    this.lastDucks = [...s.geoducks];
    this.livesText.setText(s.infiniteLives ? '🦝 ×∞' : `🦝 ×${s.lives}`);
    this.shields.forEach((h, i) => h.setVisible(i < (s.shield ?? 0)));
    this.ducks.forEach((d, i) => {
      if (s.geoducks[i]) d.setTexture('items', 'geoduck').setAlpha(1);
      else d.setTexture('ui', 'geoduck_silhouette').setAlpha(0.8);
    });
    if (Save.get().options.showTimer) {
      const ms = s.timeMs;
      this.timer.setText(`${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}.${Math.floor((ms % 1000) / 100)}`);
    } else this.timer.setText('');
    this.runTimer.setText(s.runMs !== undefined ? `RUN ${fmtRun(s.runMs)}` : '');
  }

  /**
   * Top-centre boss card: the name and one goose feather (pip) per stomp left, and under it one
   * line on how to win this phase. It stays up all fight, above the action, and only fades in when
   * the line is new (a fade, not a flash, so it's fine with Reduce motion).
   */
  private showBoss(b: BossState | null): void {
    this.boss?.destroy();
    this.boss = undefined;
    if (!b) {
      this.bossTip = '';
      return;
    }
    const W = CONFIG.WIDTH;
    const c = this.add.container(W / 2, 120);
    c.add(this.add.rectangle(0, 0, 360, 64, 0x1c2426, 0.55).setStrokeStyle(3, 0x8a6a40));
    c.add(uiText(this, 0, -14, b.name, { fontSize: 20, color: COLORS.amber }).setOrigin(0.5));
    for (let i = 0; i < b.max; i++) {
      const pip = this.add.circle((i - (b.max - 1) / 2) * 34, 14, 10, i < b.hp ? 0xf4efe6 : 0x445049).setStrokeStyle(2, 0x1c2426);
      c.add(pip);
    }
    const tip = b.tip ?? '';
    if (tip) {
      const t = uiText(this, 0, 0, tip, { fontSize: smallSize(22, 30), color: COLORS.paper, display: false, align: 'center', wordWrapWidth: W - 120 }).setOrigin(0.5, 0);
      const bg = this.add.rectangle(0, -8, t.width + 36, t.height + 16, 0x1c2a24, 0.82).setOrigin(0.5, 0).setStrokeStyle(2, 0x8a6a40);
      const line = this.add.container(0, 46, [bg, t]).setName('bossTip');
      c.add(line);
      if (tip !== this.bossTip) {
        line.setAlpha(0);
        this.tweens.add({ targets: line, alpha: 1, duration: 300 });
      }
    }
    this.bossTip = tip;
    this.boss = c;
  }

  private toast(text: string): void {
    this.toastText.setText(text).setAlpha(1).setScale(0.8);
    this.tweens.killTweensOf(this.toastText);
    this.tweens.add({ targets: this.toastText, scale: 1, duration: 200, ease: 'Back.out' });
    this.tweens.add({ targets: this.toastText, alpha: 0, delay: 1000, duration: 300 });
  }

  private flashPower(kind: string): void {
    const frame = this.textures.get('items').has(kind) ? kind : 'latte';
    this.powerIcon.setFrame(frame).setAlpha(1).setScale(0.4);
    this.tweens.killTweensOf(this.powerIcon);
    this.tweens.add({ targets: this.powerIcon, scale: 0.8, duration: 200, ease: 'Back.out' });
    this.tweens.add({ targets: this.powerIcon, alpha: 0, delay: 400, duration: 300 });
  }
}

/** h:mm:ss.t for the whole-run clock (hours only once it gets there). */
export function fmtRun(ms: number): string {
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const sec = Math.floor((ms % 60000) / 1000);
  const t = Math.floor((ms % 1000) / 100);
  return `${h > 0 ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(sec).padStart(2, '0')}.${t}`;
}
