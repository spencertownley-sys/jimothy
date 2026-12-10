import Phaser from 'phaser';
import { AudioManager } from '../../core/audio/AudioManager';
import { Haptics } from '../../core/haptics';
import type { TiledObjectLike } from '../../core/tiled';
import { bossTip } from '../../data/bossTips';
import { ENEMIES } from '../../data/entities';
import type { Player } from '../Player';
import { Enemy, type EnemyContext } from './Enemy';

type TrollState = 'sleep' | 'idle' | 'raise' | 'slam' | 'throw' | 'dazed' | 'friend';

/** Frame-pixel body sizes per pose (the sprite is drawn at SCALE). */
const SCALE = 0.8;
const BODY = { w: 112, h: 236 };
const DAZED_BODY = { w: 150, h: 170 };

interface Shock {
  img: Phaser.GameObjects.Image;
  dir: 1 | -1;
  groundY: number;
  startX: number;
}

interface Husk {
  img: Phaser.Physics.Arcade.Image;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  t: number;
  flightMs: number;
  landed: boolean;
  lifeMs: number;
}

/**
 * 4-BOSS "The Bridge Troll" (docs/03_LEVEL_SPECS.md). An original design: a mossy stone troll
 * with one hubcap eye and an oversized flannel. He's tall, so his head is only reachable from a
 * pillar or a car husk.
 *
 * Phase 1 (hits 1-3): raise fists (0.8 s telegraph) → slam: a shockwave runs along the floor
 * both ways (jump it) → he's dazed for 2.2 s: stomp his head. Between slams he lobs a rusty car
 * husk that lands and sits as a platform for 4 s.
 * Phase 2 (hits 4-6): a dandelion-seed wind pushes Jimothy left; each slam smashes a pillar and
 * cars come two at a time. He's only dazed by three Rain Drops to the hubcap eye, but any stomp
 * from a car husk counts. Defeated, he yawns, sits down and becomes a friend.
 */
export class BridgeTroll extends Enemy {
  override readonly isBoss = true;
  override readonly bossName = 'THE BRIDGE TROLL';
  override readonly bossMusic = 'troll';
  override readonly bossToast = 'A very large friend.';
  mode: TrollState = 'sleep';
  private stateMs = 0;
  /** After a counted stomp his body is harmless for a moment, so the bounce can't land you on a fist. */
  private graceMs = 0;
  private cycle = 0;
  private eyeHits = 0;
  private stars?: Phaser.GameObjects.Image;
  private shocks: Shock[] = [];
  private husks: Husk[] = [];
  private homeX: number;

  constructor(scene: Phaser.Scene, x: number, y: number, obj?: TiledObjectLike) {
    super(scene, x, y, ENEMIES.troll, obj);
    this.setTexture('fremont', 'troll_idle');
    this.setScale(SCALE);
    this.setPose('troll_idle', BODY.w, BODY.h);
    this.homeX = x;
    this.dir = -1;
    this.applyFacing();
    this.body.pushable = false;
  }

  get phase2(): boolean {
    return this.hp <= this.def.params.phase2Hp;
  }

  override bossTip(canThrow: boolean): string {
    return bossTip('troll', { phase2: this.phase2, canThrow });
  }

  /** The arena has closed behind Jimothy. */
  override wake(): void {
    if (this.mode !== 'sleep') return;
    this.enter('idle');
  }

  protected override setPose(frame: string, w: number, h: number): void {
    if (this.frame.name !== frame) this.setFrame(frame);
    this.body.setSize(w, h, false);
    this.body.setOffset((this.frame.realWidth - w) / 2, this.frame.realHeight - h);
  }

  /** The troll art faces left. */
  protected override applyFacing(): void {
    this.setFlipX(this.dir > 0);
  }

  private enter(state: TrollState): void {
    this.mode = state;
    this.stateMs = 0;
    this.stars?.setVisible(state === 'dazed');
    switch (state) {
      case 'idle':
      case 'slam':
        this.setPose('troll_idle', BODY.w, BODY.h);
        break;
      case 'raise':
        this.setPose('troll_raise', BODY.w, BODY.h);
        AudioManager.sfx('bump');
        // a little shudder before the slam: the only warning you need
        this.scene.tweens.add({ targets: this, angle: { from: -2, to: 2 }, duration: 90, yoyo: true, repeat: 3, onComplete: () => this.setAngle(0) });
        break;
      case 'throw':
        this.setPose('troll_throw', BODY.w, BODY.h);
        break;
      case 'dazed':
      case 'friend':
        this.setPose('troll_dazed', DAZED_BODY.w, DAZED_BODY.h);
        if (state === 'dazed') {
          if (!this.stars) {
            this.stars = this.scene.add.image(this.x, this.y - 170, 'blocks', 'sparkle').setScale(0.6).setDepth(9).setBlendMode(Phaser.BlendModes.ADD);
            this.scene.tweens.add({ targets: this.stars, angle: 360, duration: 1200, repeat: -1 });
          }
          this.stars.setVisible(true);
        }
        break;
      default:
        break;
    }
  }

  protected override behave(ctx: EnemyContext): void {
    const p = this.def.params;
    this.stateMs += ctx.dtMs;
    this.graceMs = Math.max(0, this.graceMs - ctx.dtMs);
    this.stars?.setPosition(this.x, this.y - 160);
    this.updateShocks(ctx);
    this.updateHusks(ctx);
    if (this.mode !== 'friend' && this.mode !== 'sleep') ctx.setWind(this.phase2 ? -p.windVx : 0);
    const towardPlayer: 1 | -1 = ctx.player.x < this.x ? -1 : 1;
    switch (this.mode) {
      case 'sleep':
      case 'friend':
        this.body.setVelocityX(0);
        return;
      case 'idle': {
        // shuffle back toward the middle of his side of the arena, facing Jimothy
        const dx = this.homeX - this.x;
        this.body.setVelocityX(Math.abs(dx) > 8 ? Math.sign(dx) * this.def.speed : 0);
        this.dir = towardPlayer;
        this.applyFacing();
        if (this.stateMs >= (this.phase2 ? p.idleMs * 0.7 : p.idleMs)) {
          this.cycle += 1;
          this.enter(this.cycle % 2 === 1 ? 'raise' : 'throw');
        }
        return;
      }
      case 'raise':
        this.body.setVelocityX(0);
        if (this.stateMs >= p.raiseMs) this.slam(ctx);
        return;
      case 'slam':
        this.body.setVelocityX(0);
        if (this.stateMs >= (this.phase2 ? p.recoverMs : 120)) this.enter(this.phase2 ? 'idle' : 'dazed');
        return;
      case 'throw':
        this.body.setVelocityX(0);
        this.dir = towardPlayer;
        this.applyFacing();
        if (this.stateMs >= p.throwMs) {
          this.throwHusk(ctx, ctx.player.x);
          if (this.phase2) this.throwHusk(ctx, ctx.player.x + towardPlayer * -150);
          this.enter('idle');
        }
        return;
      case 'dazed':
        this.body.setVelocityX(0);
        if (this.stateMs >= p.dazedMs) {
          this.eyeHits = 0;
          this.enter('idle');
        }
        return;
      default:
        this.body.setVelocityX(0);
    }
  }

  private slam(ctx: EnemyContext): void {
    this.enter('slam');
    AudioManager.sfx('slam');
    Haptics.pulse('stomp');
    ctx.shake(260, 0.012);
    const groundY = this.y;
    for (const dir of [-1, 1] as const) {
      const img = this.scene.add.image(this.x + dir * 50, groundY, 'blocks', 'puff').setOrigin(0.5, 1).setDepth(9).setScale(1.3, 0.8).setTint(0xd7c9a8);
      this.shocks.push({ img, dir, groundY, startX: img.x });
    }
    ctx.puff(this.x, groundY - 10);
    if (this.phase2) ctx.breakPillar(this.x);
  }

  private updateShocks(ctx: EnemyContext): void {
    const p = this.def.params;
    const pl = ctx.player;
    for (const s of this.shocks) {
      s.img.x += (s.dir * p.shockSpeed * ctx.dtMs) / 1000;
      s.img.setScale(1.3 + Math.sin(s.img.x / 40) * 0.15, 0.8);
      // it only hurts on the arena floor: up on a pillar or a husk, or in the air, it rolls past
      const onFloor = pl.lastGrounded && Math.abs(pl.body.bottom - s.groundY) < 8;
      if (onFloor && Math.abs(pl.x - s.img.x) < 30 && pl.hurt('other')) pl.knockback(s.dir, 300, 'other');
      const clear = !ctx.solidAt(s.img.x + s.dir * 30, s.groundY - 24) && ctx.solidAt(s.img.x, s.groundY + 4);
      if (clear && Math.abs(s.img.x - s.startX) < p.shockRange) continue;
      s.img.destroy();
    }
    this.shocks = this.shocks.filter((s) => s.img.active);
  }

  private throwHusk(ctx: EnemyContext, targetX: number): void {
    const p = this.def.params;
    const toX = Phaser.Math.Clamp(targetX, this.homeX - p.throwRange, this.homeX + p.throwRange);
    const img = this.scene.physics.add.image(this.x, this.y - 250, 'fremont', 'carhusk');
    img.setOrigin(0.5, 1).setDepth(7);
    ctx.addSolid(img);
    const body = img.body as Phaser.Physics.Arcade.Body;
    body.setAllowGravity(false);
    body.setImmovable(true);
    body.pushable = false;
    body.setSize(img.width * 0.86, img.height * 0.55, false).setOffset(img.width * 0.07, img.height * 0.45);
    // it lands on whatever is there: the floor, or the top of a pillar
    let toY = this.y;
    for (let y = this.y - 6 * 48; y < this.y; y += 8) {
      if (ctx.solidAt(toX, y + 4)) {
        toY = y;
        break;
      }
    }
    this.husks.push({ img, fromX: img.x, fromY: img.y, toX, toY, t: 0, flightMs: p.flightMs, landed: false, lifeMs: p.huskMs });
    AudioManager.sfx('whoosh');
  }

  private updateHusks(ctx: EnemyContext): void {
    const pl = ctx.player;
    for (const h of this.husks) {
      const body = h.img.body as Phaser.Physics.Arcade.Body;
      if (!h.landed) {
        h.t += ctx.dtMs;
        const u = Math.min(1, h.t / h.flightMs);
        // a lob: straight line plus a parabola that peaks ~3 tiles above the start
        const x = h.fromX + (h.toX - h.fromX) * u;
        const y = h.fromY + (h.toY - h.fromY) * u - 150 * Math.sin(Math.PI * u);
        // aim from the body, not the image: the image only catches up once per rendered frame,
        // so on a slow frame with several steps it would be stale and every step would overshoot
        // (the husk's body is centred on the image's x and its bottom is the image's y)
        body.setVelocity(((x - body.center.x) * 1000) / ctx.dtMs, ((y - body.bottom) * 1000) / ctx.dtMs);
        h.img.setAngle(u < 1 ? (h.toX < h.fromX ? -1 : 1) * 200 * u : 0);
        // landing on Jimothy hurts; under it is the only bad place to be
        const pb = pl.body;
        if (u > 0.5 && body.right > pb.left && body.left < pb.right && body.bottom > pb.top && body.top < pb.bottom) {
          if (pl.hurt('other')) pl.knockback(pl.x < h.img.x ? -1 : 1, 320, 'other');
        }
        if (u >= 1) {
          // this step's velocity carries it the last bit onto (toX, toY); it stops on the next
          h.landed = true;
          h.img.setAngle(0);
          AudioManager.sfx('crunch');
          ctx.shake(140, 0.006);
          ctx.puff(h.toX, h.toY - 10);
        }
        continue;
      }
      body.setVelocity(0, 0);
      h.lifeMs -= ctx.dtMs;
      // blinks for its last second so you know to hop off
      if (h.lifeMs < 1000) h.img.setAlpha(Math.floor(h.lifeMs / 120) % 2 === 0 ? 0.4 : 1);
      if (h.lifeMs <= 0) {
        ctx.puff(h.img.x, h.img.y - 20);
        h.img.destroy();
      }
    }
    this.husks = this.husks.filter((h) => h.img.active);
  }

  override onStomp(ctx: EnemyContext): boolean {
    if (!this.alive || this.mode === 'sleep' || this.mode === 'friend') return false;
    // phase 1: only while he's dazed; phase 2: any stomp from up on a husk
    // either way he shrugs Jimothy off his head, back toward the middle of the arena
    ctx.player.body.setVelocityX((ctx.player.x > this.x + 60 ? 1 : -1) * 460);
    if (!this.phase2 && this.mode !== 'dazed') {
      AudioManager.sfx('bump');
      return true;
    }
    this.hp -= 1;
    AudioManager.sfx('stomp');
    Haptics.pulse('stomp');
    ctx.shake(220, 0.01);
    this.setTintFill(0xffffff);
    this.scene.time.delayedCall(90, () => this.clearTint());
    if (this.hp <= 0) {
      this.befriend(ctx);
      return true;
    }
    this.eyeHits = 0;
    this.graceMs = 900;
    this.enter('idle');
    return true;
  }

  private befriend(ctx: EnemyContext): void {
    this.alive = false;
    this.enter('friend');
    this.stars?.destroy();
    this.stars = undefined;
    ctx.setWind(0);
    for (const s of this.shocks) s.img.destroy();
    this.shocks = [];
    // the fight's over: the husks crumble (they no longer tick once he stops updating)
    for (const h of this.husks) {
      const img = h.img;
      this.scene.time.delayedCall(1200, () => {
        if (!img.active) return;
        ctx.puff(img.x, img.y - 20);
        img.destroy();
      });
    }
    this.husks = [];
    // he sits where he is: no more collisions, and no gravity to fall through the floor with
    this.body.checkCollision.none = true;
    this.body.setAllowGravity(false);
    this.body.setVelocity(0, 0);
    AudioManager.sfx('slam');
    // a big yawn, then he sits down for good
    this.scene.tweens.add({ targets: this, scaleY: SCALE * 1.06, duration: 500, yoyo: true, ease: 'Sine.inOut' });
    ctx.bossDefeated(this);
  }

  override onHitPlayer(player: Player): void {
    if (this.mode === 'dazed' || this.mode === 'sleep' || this.mode === 'friend' || !this.alive || this.graceMs > 0) return;
    if (player.hurt('other')) player.knockback(player.x < this.x ? -1 : 1, 380, 'other');
  }

  /** Rain Drops: in phase 2, three to the hubcap eye daze him. Before that they just plink off. */
  override defeat(): void {
    if (!this.alive || this.mode === 'dazed' || this.mode === 'sleep') return;
    if (!this.phase2) {
      AudioManager.sfx('bump');
      return;
    }
    this.eyeHits += 1;
    this.setTintFill(0x9fd8ff);
    this.scene.time.delayedCall(80, () => this.clearTint());
    if (this.eyeHits >= this.def.params.eyeHits) this.enter('dazed');
  }

  override destroy(fromScene?: boolean): void {
    this.stars?.destroy();
    for (const s of this.shocks) s.img.destroy();
    for (const h of this.husks) h.img.destroy();
    super.destroy(fromScene);
  }
}
