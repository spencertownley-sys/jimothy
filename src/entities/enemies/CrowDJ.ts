import Phaser from 'phaser';
import { CONFIG } from '../../config';
import { AudioManager } from '../../core/audio/AudioManager';
import { Haptics } from '../../core/haptics';
import { getProp, type TiledObjectLike } from '../../core/tiled';
import { bossTip } from '../../data/bossTips';
import { ENEMIES } from '../../data/entities';
import type { Player } from '../Player';
import { Enemy, type EnemyContext } from './Enemy';

type DJState = 'sleep' | 'idle' | 'scratch' | 'dazed' | 'friend';

const BODY = { w: 70, h: 120 };
const DAZED_BODY = { w: 90, h: 100 };

interface Wave {
  img: Phaser.GameObjects.Image;
  high: boolean;
}

/**
 * Secret level "Capitol Hill After Dark": the Crow DJ (an original design: headphones, tiny
 * neon shades, a gold chain). He spins on the karaoke bar's stage and drops the beat: sound
 * waves roll across the dance floor, low ones (jump them) and high ones (stay down, don't jump).
 * After each volley he leans out over the decks, dizzy: bounce up onto the stage and stomp him.
 * Three stomps; from the last one on, the volleys are longer and faster. Beaten, he keeps the
 * party going and lets Jimothy have the stage.
 */
export class CrowDJ extends Enemy {
  override readonly isBoss = true;
  override readonly bossName = 'THE CROW DJ';
  override readonly bossMusic = 'crowdj';
  override readonly bossToast = 'Mic drop.';
  mode: DJState = 'sleep';
  private stateMs = 0;
  private waveMs = 0;
  private sent = 0;
  private volley: boolean[] = [];
  private waves: Wave[] = [];
  private stars?: Phaser.GameObjects.Image;
  private bob?: Phaser.Tweens.Tween;
  /** the dance floor (the waves roll along it) and its left edge (where they fade out) */
  private readonly floorY: number;
  private readonly leftX: number;
  /** where the waves start: the front edge of the stage */
  private readonly emitX: number;
  /** after a counted stomp he's harmless for a moment, so the bounce can't land you on him */
  private graceMs = 0;
  /** the stage's top (where the waves can't reach), and a breather between speaker blasts */
  private readonly stageY: number;
  private blastMs = 0;

  constructor(scene: Phaser.Scene, x: number, y: number, obj?: TiledObjectLike) {
    super(scene, x, y, ENEMIES.crowdj, obj);
    this.setTexture('capitol', 'crowdj_idle');
    this.setPose('crowdj_idle', BODY.w, BODY.h);
    this.floorY = getProp(obj, 'floor', 12) * CONFIG.TILE;
    this.leftX = getProp(obj, 'left', 0) * CONFIG.TILE;
    const emit = getProp(obj, 'emit', 0);
    this.emitX = emit ? emit * CONFIG.TILE - 24 : x - 50;
    this.stageY = y;
    this.dir = -1;
    this.applyFacing();
    this.body.pushable = false;
    this.setDepth(8);
  }

  get phase2(): boolean {
    return this.hp <= this.def.params.phase2Hp;
  }

  override bossTip(canThrow: boolean): string {
    return bossTip('crowdj', { phase2: this.phase2, canThrow });
  }

  /** Review routes and probes: sound waves on the floor right now. */
  get waveCount(): number {
    return this.waves.length;
  }

  override wake(): void {
    if (this.mode !== 'sleep') return;
    this.enter('idle');
  }

  protected override setPose(frame: string, w: number, h: number): void {
    if (this.frame.name !== frame) this.setFrame(frame);
    this.body.setSize(w, h, false);
    this.body.setOffset((this.frame.realWidth - w) / 2, this.frame.realHeight - h);
  }

  /** The art faces left (toward the dance floor). */
  protected override applyFacing(): void {
    this.setFlipX(this.dir > 0);
  }

  private enter(state: DJState): void {
    this.mode = state;
    this.stateMs = 0;
    this.stars?.setVisible(state === 'dazed');
    this.bob?.stop();
    this.bob = undefined;
    this.setAngle(0);
    switch (state) {
      case 'idle':
      case 'friend':
        this.setPose('crowdj_idle', BODY.w, BODY.h);
        // bobbing to the beat
        this.bob = this.scene.tweens.add({ targets: this, angle: { from: -4, to: 4 }, duration: 260, yoyo: true, repeat: -1, ease: 'Sine.inOut' });
        break;
      case 'scratch': {
        this.setPose('crowdj_scratch', BODY.w, BODY.h);
        const p = this.def.params;
        // low = jump it, high = stay on the floor. Phase 2 mixes them up and adds two more.
        this.volley = this.phase2 ? [false, false, true, false, true] : [false, true, false];
        this.sent = 0;
        this.waveMs = (this.phase2 ? p.gapMs2 : p.gapMs) - 200;
        AudioManager.sfx('scratch');
        break;
      }
      case 'dazed':
        this.setPose('crowdj_dazed', DAZED_BODY.w, DAZED_BODY.h);
        if (!this.stars) {
          this.stars = this.scene.add.image(this.x, this.y - 130, 'blocks', 'sparkle').setScale(0.5).setDepth(9).setBlendMode(Phaser.BlendModes.ADD);
          this.scene.tweens.add({ targets: this.stars, angle: 360, duration: 1100, repeat: -1 });
        }
        this.stars.setVisible(true);
        break;
      default:
        break;
    }
  }

  protected override behave(ctx: EnemyContext): void {
    const p = this.def.params;
    this.stateMs += ctx.dtMs;
    this.graceMs = Math.max(0, this.graceMs - ctx.dtMs);
    this.body.setVelocityX(0);
    this.stars?.setPosition(this.x - 10, this.y - 120);
    this.updateWaves(ctx);
    this.blastOffStage(ctx);
    switch (this.mode) {
      case 'idle':
        if (this.stateMs >= (this.phase2 ? p.idleMs2 : p.idleMs)) this.enter('scratch');
        return;
      case 'scratch': {
        const gap = this.phase2 ? p.gapMs2 : p.gapMs;
        this.waveMs += ctx.dtMs;
        if (this.sent < this.volley.length && this.waveMs >= gap) {
          this.waveMs = 0;
          this.sendWave(this.volley[this.sent]);
          this.sent += 1;
        }
        if (this.sent >= this.volley.length && this.waveMs >= p.afterMs) this.enter('dazed');
        return;
      }
      case 'dazed':
        if (this.stateMs >= (this.phase2 ? p.dazedMs2 : p.dazedMs)) this.enter('idle');
        return;
      default:
        return;
    }
  }

  /**
   * The stage is his: unless he's dazed (the moment to bounce up and stomp him), standing on it
   * gets you blown back down to the dance floor by the speakers, so it's no hiding place from
   * the waves.
   */
  private blastOffStage(ctx: EnemyContext): void {
    this.blastMs = Math.max(0, this.blastMs - ctx.dtMs);
    if ((this.mode !== 'idle' && this.mode !== 'scratch') || this.graceMs > 0 || this.blastMs > 0) return;
    const pl = ctx.player;
    const pb = pl.body;
    const onStage = pl.grounded && pl.fsm !== 'Dead' && Math.abs(pb.bottom - this.stageY) < 6 && pb.right > this.emitX + 24;
    if (!onStage) return;
    this.blastMs = 600;
    pl.launch(-560, false);
    pb.setVelocityX(-420);
    pl.carryVx = 0;
    AudioManager.sfx('wub');
    ctx.puff(pl.x, pb.bottom - 10);
    this.scene.tweens.add({ targets: this, scaleY: 1.06, duration: 90, yoyo: true });
  }

  private sendWave(high: boolean): void {
    const x = this.emitX;
    const bottom = high ? this.floorY - this.def.params.highLift : this.floorY;
    const img = this.scene.add.image(x, bottom, 'capitol', 'soundwave').setOrigin(0.5, 1).setDepth(9).setFlipX(true).setBlendMode(Phaser.BlendModes.ADD);
    img.setTint(high ? 0xff6fd8 : 0x6ff6ff);
    this.waves.push({ img, high });
    AudioManager.sfx('wub');
    this.scene.tweens.add({ targets: this, scaleY: 1.06, duration: 90, yoyo: true });
  }

  private updateWaves(ctx: EnemyContext): void {
    const p = this.def.params;
    const pl = ctx.player;
    const speed = this.phase2 ? p.waveSpeed2 : p.waveSpeed;
    for (const w of this.waves) {
      w.img.x -= (speed * ctx.dtMs) / 1000;
      w.img.setScale(1 + Math.sin(w.img.x / 30) * 0.08);
      // the wave's hit box: the middle of the art, so a clean jump or a clean duck gets through
      const left = w.img.x - 22;
      const right = w.img.x + 22;
      const top = w.img.y - w.img.displayHeight * 0.85;
      const bottom = w.img.y - 6;
      const pb = pl.body;
      if (pb.right > left && pb.left < right && pb.bottom > top && pb.top < bottom) {
        if (pl.hurt('other')) pl.knockback(-1, 300, 'other');
      }
      if (w.img.x < this.leftX + 30) {
        ctx.puff(w.img.x, w.img.y - 30);
        w.img.destroy();
      }
    }
    this.waves = this.waves.filter((w) => w.img.active);
  }

  override onStomp(ctx: EnemyContext): boolean {
    if (!this.alive || this.mode === 'sleep' || this.mode === 'friend') return false;
    // either way he shrugs Jimothy off, back toward the dance floor
    ctx.player.body.setVelocityX(-380);
    if (this.mode !== 'dazed') {
      AudioManager.sfx('bump');
      return true;
    }
    this.hp -= 1;
    AudioManager.sfx('scratch');
    Haptics.pulse('stomp');
    ctx.shake(200, 0.01);
    this.setTintFill(0xffffff);
    this.scene.time.delayedCall(90, () => this.clearTint());
    this.graceMs = 900;
    if (this.hp <= 0) {
      this.befriend(ctx);
      return true;
    }
    this.enter('idle');
    return true;
  }

  private befriend(ctx: EnemyContext): void {
    this.alive = false;
    for (const w of this.waves) w.img.destroy();
    this.waves = [];
    this.stars?.destroy();
    this.stars = undefined;
    this.enter('friend');
    this.body.checkCollision.none = true;
    this.body.setAllowGravity(false);
    this.body.setVelocity(0, 0);
    ctx.bossDefeated(this);
  }

  override onHitPlayer(player: Player): void {
    if (this.mode === 'dazed' || this.mode === 'sleep' || this.mode === 'friend' || !this.alive || this.graceMs > 0) return;
    if (player.hurt('other')) player.knockback(player.x < this.x ? -1 : 1, 340, 'other');
  }

  /** Rain Drops: he's wearing headphones. Nothing. */
  override defeat(): void {
    if (!this.alive) return;
    AudioManager.sfx('bump');
  }

  override destroy(fromScene?: boolean): void {
    this.stars?.destroy();
    for (const w of this.waves) w.img.destroy();
    super.destroy(fromScene);
  }
}
