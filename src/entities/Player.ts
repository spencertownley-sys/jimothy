import Phaser from 'phaser';
import { CONFIG, type PowerState } from '../config';
import { AudioManager } from '../core/audio/AudioManager';
import { Haptics } from '../core/haptics';
import type { InputState } from '../core/input/InputState';
import { jumpGravityScale, startJump, type JumpState } from '../core/physics/jump';
import { powerAfterHit, type PowerUpKind } from '../data/powerups';

/** What hit him; birds get their own peck-peck-thump buzz. */
export type HurtCause = 'bird' | 'other';

export type PlayerFsm =
  | 'Idle' | 'Run' | 'Jump' | 'Fall' | 'Crouch' | 'CrouchWalk' | 'Skid'
  | 'Hurt' | 'Dead' | 'Grow' | 'Shrink' | 'Throw' | 'Victory';

/** What the Player needs from the scene, kept narrow so it stays testable and portable. */
export interface PlayerHost {
  /** True when no solid tile or block occupies the world rect (used before standing up / growing). */
  isSpaceFree(x: number, y: number, w: number, h: number): boolean;
  onPlayerDied(): void;
  onPowerChanged(power: PowerState): void;
  onFlannel(active: boolean): void;
  onExtraLife(): void;
  /** Assist: an extra heart soaked up a hit */
  onShieldUsed?(): void;
  onThrow(x: number, y: number, dir: 1 | -1): void;
  /** god mode (route review): called instead of dying */
  rescue?(): void;
}

const approach = (v: number, target: number, step: number): number =>
  v < target ? Math.min(v + step, target) : Math.max(v - step, target);

export class Player extends Phaser.Physics.Arcade.Sprite {
  declare body: Phaser.Physics.Arcade.Body;
  fsm: PlayerFsm = 'Idle';
  power: PowerState = 'small';
  facing: 1 | -1 = 1;
  crouching = false;
  onSlime = false;
  onSand = false;
  /** the wet Fountain Plaza: a slight slide */
  onWet = false;
  /** pressing into the sticky gum wall: slide down it slowly */
  wallSlide = false;
  /** route review: nothing hurts, shoves or kills him (a would-be death calls host.rescue) */
  god = false;
  /** hits taken this life (the goose fight's no-damage geoduck reads it) */
  hitsTaken = 0;
  /** Assist "extra hearts": hits soaked up before the power-up is lost */
  shield = 0;
  /** sideways speed borrowed from the platform he's riding this step (the scene adds and removes it) */
  carryVx = 0;
  /** the run speed he set himself this step, before any ride or wind was added */
  ownVx = 0;
  /** vertical speed at the end of the last step, before the next collision zeroes it */
  lastVy = 0;
  /** set on the step he lands: how fast he was falling (the scene turns it into dust) */
  landImpact = 0;
  /** a hard landing holds the squash pose this long */
  landMs = 0;
  private launchMs = 0;
  inPothole = false;

  coyoteMs = 0;
  bufferMs = 0;
  iframesMs = 0;
  freezeMs = 0;
  flannelMs = 0;
  doubleShotMs = 0;
  private deadMs = 0;
  private idleMs = 0;
  private animMs = 0;
  private wasGrounded = false;
  /** grounded as seen by the last fixed step (collision flags are reset after each step) */
  lastGrounded = false;
  private lastFrame = '';
  private lastBox = '';
  private jump: JumpState = { vy: 0, holdMs: 0, jumping: false, cut: false };
  private host: PlayerHost;

  constructor(scene: Phaser.Scene, x: number, y: number, host: PlayerHost, power: PowerState = 'small') {
    super(scene, x, y, 'jimothy', 'small_idle');
    this.host = host;
    this.power = power;
    scene.add.existing(this);
    scene.physics.add.existing(this);
    this.setOrigin(0.5, 1); // x,y = feet, so hitbox swaps keep him planted
    this.setDepth(10);
    this.body.setCollideWorldBounds(true); // the scene walls off the map's left and right edges
    // Arcade's max velocity caps both directions; launches (see-saw, scooter pad) go faster than
    // the fall cap, so the body limit is the rise cap and the fall is clamped in fixedUpdate.
    this.body.setMaxVelocityY(CONFIG.MAX_RISE_SPEED);
    this.applyPose(true);
  }

  get grounded(): boolean {
    // just launched off something we're still touching: we're airborne, not standing
    if (this.launchMs > 0 && this.body.velocity.y < 0) return false;
    return this.body.blocked.down || this.body.touching.down;
  }

  get invulnerable(): boolean {
    return this.iframesMs > 0 || this.flannelMs > 0 || this.god;
  }

  /** Called once per physics step from the scene. Never reads delta for logic; dtMs is the fixed step. */
  fixedUpdate(input: InputState, dtMs: number): void {
    const dt = dtMs / 1000;
    this.tickTimers(dtMs);

    if (this.fsm === 'Dead') {
      this.deadMs += dtMs;
      if (this.deadMs >= CONFIG.DEATH_WAIT_MS) {
        this.deadMs = -Infinity;
        this.host.onPlayerDied();
      }
      return;
    }
    if (this.fsm === 'Victory') {
      this.body.setVelocityX(0);
      this.updateVisuals(dtMs);
      return;
    }
    if (this.freezeMs > 0) {
      // Grow/Shrink freeze frame (0.4 s), like Mario: the world keeps moving, Jimothy doesn't.
      this.body.setVelocity(0, 0);
      this.body.setAllowGravity(false);
      this.animMs += dtMs;
      this.applyPose();
      this.updateVisuals(dtMs);
      return;
    }
    this.body.setAllowGravity(true);

    const grounded = this.grounded;
    this.lastGrounded = grounded;
    if (grounded) {
      this.coyoteMs = CONFIG.COYOTE_MS;
      if (!this.wasGrounded) {
        AudioManager.sfx('land');
        this.landImpact = Math.max(1, this.lastVy);
        if (this.lastVy > 560) this.landMs = 110;
      }
      // only a real landing ends the jump; a rising platform can still flag "touching" the step
      // after takeoff, and dropping the hold bookkeeping there turned a full jump into a short one
      if (this.body.velocity.y >= 0) this.jump.jumping = false;
    } else {
      this.coyoteMs -= dtMs;
    }
    this.wasGrounded = grounded;
    if (input.justPressed('jump')) this.bufferMs = CONFIG.JUMP_BUFFER_MS;
    else this.bufferMs -= dtMs;

    // Crouch: flat fuzzy pancake. Stay crouched under a ceiling instead of clipping into it.
    const wantCrouch = input.get('down') && (grounded || this.crouching);
    if (wantCrouch) this.crouching = true;
    else if (this.crouching && this.canStandUp()) this.crouching = false;

    // Horizontal: acceleration + friction, never instant (GDD §3.1).
    const dir = input.axisX();
    const sprint = input.get('b') || this.doubleShotMs > 0;
    let max = this.crouching && grounded ? CONFIG.CROUCH_WALK_MAX : sprint ? CONFIG.RUN_MAX : CONFIG.WALK_MAX;
    if (this.inPothole && this.power !== 'jacket') max *= CONFIG.POTHOLE_SLOW;
    const accel = grounded ? CONFIG.ACCEL_GROUND : CONFIG.ACCEL_AIR;
    const friction = grounded ? (this.onSlime ? CONFIG.SLIME_FRICTION : this.onSand ? CONFIG.SAND_FRICTION : this.onWet ? CONFIG.WET_FRICTION : CONFIG.FRICTION) : CONFIG.AIR_DRAG;
    let vx = this.body.velocity.x;
    let skidding = false;
    if (dir !== 0) {
      this.facing = dir;
      if (grounded && Math.sign(vx) === -dir && Math.abs(vx) > CONFIG.SKID_MIN_SPEED) skidding = true;
      if (Math.abs(vx) > max && Math.sign(vx) === dir) {
        vx = approach(vx, dir * max, friction * dt); // sprint released: ease back down
      } else {
        const a = skidding ? accel + friction * 0.5 : accel;
        vx = Phaser.Math.Clamp(vx + dir * a * dt, -max, max);
      }
    } else {
      vx = approach(vx, 0, friction * dt);
    }
    this.body.setVelocityX(vx);
    this.ownVx = vx;

    // Jump: buffered + coyote.
    if (this.bufferMs > 0 && this.coyoteMs > 0) {
      this.jump = startJump(vx);
      this.body.setVelocityY(this.jump.vy);
      this.bufferMs = 0;
      this.coyoteMs = 0;
      this.launchMs = CONFIG.JUMP_TAKEOFF_MS;
      AudioManager.sfx('jump');
    }
    this.jump.vy = this.body.velocity.y;
    const gScale = jumpGravityScale(this.jump, input.get('jump'), dtMs);
    if (this.jump.vy !== this.body.velocity.y) this.body.setVelocityY(this.jump.vy); // jump cut
    this.body.setGravityY(CONFIG.GRAVITY * (gScale - 1)); // body gravity is added to the world's

    if (this.power === 'jacket' && input.justPressed('a') && !this.crouching) {
      this.host.onThrow(this.x + this.facing * 20, this.y - 30, this.facing);
      this.fsm = 'Throw';
      this.animMs = 0;
      AudioManager.sfx('throw');
    }

    // State resolution
    if (this.fsm === 'Throw' && this.animMs < 150) {
      /* hold the paw flick briefly */
    } else if (!grounded) this.fsm = this.body.velocity.y < 0 ? 'Jump' : 'Fall';
    else if (this.crouching) this.fsm = dir !== 0 ? 'CrouchWalk' : 'Crouch';
    else if (skidding) this.fsm = 'Skid';
    else if (Math.abs(vx) > 10) this.fsm = 'Run';
    else this.fsm = 'Idle';

    if (this.body.velocity.y > CONFIG.MAX_FALL_SPEED) this.body.setVelocityY(CONFIG.MAX_FALL_SPEED);
    this.idleMs = this.fsm === 'Idle' ? this.idleMs + dtMs : 0;
    this.animMs += dtMs;
    this.applyPose();
    this.updateVisuals(dtMs);
  }

  private tickTimers(dtMs: number): void {
    if (this.landMs > 0) this.landMs = Math.max(0, this.landMs - dtMs);
    if (this.iframesMs > 0) this.iframesMs -= dtMs;
    if (this.launchMs > 0) this.launchMs -= dtMs;
    if (this.freezeMs > 0) {
      this.freezeMs -= dtMs;
      if (this.freezeMs <= 0) this.freezeMs = 0;
    }
    if (this.flannelMs > 0) {
      this.flannelMs -= dtMs;
      if (this.flannelMs <= 0) {
        this.flannelMs = 0;
        this.clearTint();
        this.host.onFlannel(false);
      }
    }
    if (this.doubleShotMs > 0) this.doubleShotMs = Math.max(0, this.doubleShotMs - dtMs);
  }

  private canStandUp(): boolean {
    const box = this.power === 'small' ? CONFIG.HITBOX.small : CONFIG.HITBOX.big;
    return this.host.isSpaceFree(this.x - box.w / 2, this.y - box.h, box.w, box.h - 1);
  }

  /** First frame name the atlas has, so older atlases without the animation frames still work. */
  private pick(...names: string[]): string {
    for (const n of names) if (this.texture.has(n)) return n;
    return names[names.length - 1];
  }

  private poseFrame(): string {
    const p = this.power === 'small' ? 'small' : 'big';
    const jacket = this.power === 'jacket';
    const vy = this.body.velocity.y;
    switch (this.fsm) {
      case 'Idle':
        if (this.landMs > 0) return jacket ? this.pick('jacket_crouch', 'jacket_idle') : this.pick(`${p}_land`, `${p}_crouch`);
        if (jacket) return 'jacket_idle';
        return this.idleMs > CONFIG.IDLE_LOOK_MS ? `${p}_look` : `${p}_idle`;
      case 'Run': {
        if (this.landMs > 0 && !jacket) return this.pick(`${p}_land`, `${p}_lope`);
        const sprint = Math.abs(this.body.velocity.x) > CONFIG.WALK_MAX + 20;
        const period = sprint ? 62 : 88;
        const n = jacket ? 8 : 7;
        const i = (Math.floor(this.animMs / period) % n) + 1;
        if (jacket) return this.pick(`jacket_run${i}`, 'jacket_idle');
        return this.pick(`${p}_run${i}`, Math.floor(this.animMs / (sprint ? 90 : 140)) % 2 === 0 ? `${p}_lope` : `${p}_idle`);
      }
      case 'Skid':
        return jacket ? this.pick('jacket_run2', 'jacket_idle') : this.pick(`${p}_skid`, `${p}_lope`);
      case 'Jump':
      case 'Fall':
        if (jacket) return vy < 0 ? this.pick('jacket_rise', 'jacket_idle') : this.pick('jacket_fall', 'jacket_idle');
        if (vy < -160) return this.pick(`${p}_rise`, `${p}_hop`);
        if (vy < 160) return this.pick(`${p}_apex`, `${p}_hop`);
        return this.pick(`${p}_fall`, `${p}_hop`);
      case 'Crouch':
      case 'CrouchWalk':
        return jacket ? this.pick('jacket_crouch', 'big_crouch') : `${p}_crouch`;
      case 'Hurt':
      case 'Shrink':
      case 'Dead':
        return jacket ? this.pick('jacket_hurt', 'big_hurt') : `${p}_hurt`;
      case 'Grow':
        return Math.floor(this.animMs / 100) % 2 === 0 ? 'small_idle' : 'big_idle';
      case 'Victory':
        return jacket ? this.pick('jacket_victory', 'big_victory') : `${p}_victory`;
      case 'Throw':
        return this.pick('jacket_throw', 'jacket_idle');
    }
  }

  private applyPose(force = false): void {
    const frame = this.poseFrame();
    if (force || frame !== this.lastFrame) {
      this.lastFrame = frame;
      // updateOrigin=true: the display origin must follow the new frame height or the body and the
      // drawn sprite drift apart (feet-anchored origin stays 0.5/1).
      if (this.texture.has(frame)) this.setFrame(frame, true, true);
      this.lastBox = '';
    }
    this.setFlipX(this.facing < 0);
    this.applyHitbox();
  }

  private applyHitbox(): void {
    const key = `${this.power}:${this.crouching}:${this.frame.name}`;
    if (key === this.lastBox) return;
    this.lastBox = key;
    const box =
      this.power === 'small'
        ? this.crouching ? CONFIG.HITBOX.crouchSmall : CONFIG.HITBOX.small
        : this.crouching ? CONFIG.HITBOX.crouchBig : CONFIG.HITBOX.big;
    const fw = this.frame.realWidth;
    const fh = this.frame.realHeight;
    const b = this.body;
    // Keep feet anchored: origin is (0.5, 1) so only the top of the box moves.
    const feet = b.bottom;
    const cx = b.center.x;
    b.setSize(box.w, box.h, false);
    b.setOffset((fw - box.w) / 2, fh - box.h);
    // Re-anchor now, from the body's own feet. Physics catch-up sub-steps skip preUpdate, so a
    // body that grew while keeping its old top-left would start the next sub-step sunk into the
    // floor. (Rebuilding it from the sprite instead is wrong mid-frame: the sprite only catches up
    // with the body after the last sub-step, so the box would jump back to where he was at the
    // start of the frame — enough to slip through a moving platform.) Shift the previous-position
    // records by the same amount, or Body.postUpdate would read the re-anchor as motion.
    const dx = cx - b.width / 2 - b.position.x;
    const dy = feet - b.height - b.position.y;
    b.position.x += dx;
    b.position.y += dy;
    b.prev.x += dx;
    b.prev.y += dy;
    b.prevFrame.x += dx;
    b.prevFrame.y += dy;
    b.updateCenter();
  }

  private updateVisuals(dtMs: number): void {
    if (this.iframesMs > 0) this.setAlpha(Math.floor(this.iframesMs / 70) % 2 === 0 ? 1 : 0.35);
    else if (this.alpha !== 1) this.setAlpha(1);
    if (this.flannelMs > 0) {
      // slow plaid glow: < 3 Hz so it never reads as flashing
      const h = ((CONFIG.FLANNEL_MS - this.flannelMs) / 1200) % 1;
      const c = Phaser.Display.Color.HSVToRGB(h, 0.45, 1) as Phaser.Types.Display.ColorObject;
      this.setTint(Phaser.Display.Color.GetColor(c.r, c.g, c.b));
    }
    void dtMs;
  }

  // --- interactions ------------------------------------------------------------------

  /** Stomp bounce. Hold jump during the bounce for a higher one. */
  bounce(held: boolean): void {
    this.launch(held ? CONFIG.STOMP_BOUNCE_HELD : CONFIG.STOMP_BOUNCE, held);
  }

  /** Thrown upward by something else (stomp, see-saw). Holding jump keeps the floaty rise. */
  launch(vy: number, held: boolean): void {
    this.body.setVelocityY(vy);
    this.launchMs = CONFIG.JUMP_TAKEOFF_MS;
    this.jump = { vy, holdMs: CONFIG.JUMP_HOLD_MS, jumping: true, cut: !held };
    this.coyoteMs = 0;
  }

  /** Returns true if the hit landed (false while invulnerable / frozen / dead). */
  hurt(cause: HurtCause = 'other'): boolean {
    if (this.god) return false;
    if (this.invulnerable || this.fsm === 'Dead' || this.fsm === 'Victory' || this.freezeMs > 0) return false;
    if (this.shield > 0) {
      this.shield -= 1;
      this.hitsTaken += 1;
      AudioManager.sfx('hurt');
      Haptics.pulse(cause === 'bird' ? 'peck' : 'hurt');
      this.iframesMs = CONFIG.HURT_IFRAMES_MS;
      this.host.onShieldUsed?.();
      return true;
    }
    const next = powerAfterHit(this.power);
    this.hitsTaken += 1;
    if (next === 'dead') {
      this.die();
      return true;
    }
    AudioManager.sfx('hurt');
    Haptics.pulse(cause === 'bird' ? 'peck' : 'hurt');
    this.power = next;
    this.iframesMs = CONFIG.HURT_IFRAMES_MS;
    this.freezeMs = CONFIG.GROW_FREEZE_MS;
    this.fsm = 'Shrink';
    this.animMs = 0;
    this.host.onPowerChanged(this.power);
    this.applyPose(true);
    return true;
  }

  /** Freeze-pulse style shove: no damage, short i-frames so pulses can't chain-stun. */
  knockback(dirX: 1 | -1, speed: number, cause: HurtCause = 'other'): void {
    if (this.fsm === 'Dead' || this.fsm === 'Victory' || this.god) return;
    this.body.setVelocity(dirX * speed, -260);
    this.carryVx = 0; // the shove replaces whatever he was riding
    Haptics.pulse(cause === 'bird' ? 'peck' : 'stomp');
    if (this.iframesMs < CONFIG.KNOCKBACK_IFRAMES_MS) this.iframesMs = CONFIG.KNOCKBACK_IFRAMES_MS;
  }

  die(): void {
    if (this.fsm === 'Dead') return;
    if (this.god) {
      this.host.rescue?.();
      return;
    }
    this.fsm = 'Dead';
    this.carryVx = 0;
    this.crouching = false;
    this.flannelMs = 0;
    this.clearTint();
    this.setAlpha(1);
    this.body.checkCollision.none = true;
    this.body.setAllowGravity(true);
    this.body.setGravityY(0);
    this.body.setVelocity(0, CONFIG.DEATH_HOP_VELOCITY);
    this.deadMs = 0;
    this.setDepth(60);
    AudioManager.sfx('die');
    Haptics.pulse('die');
    this.applyPose(true);
  }

  /** Level-clear pose; the scene drives movement from here. */
  victory(): void {
    this.fsm = 'Victory';
    this.crouching = false;
    this.body.setVelocity(0, 0);
    this.body.setCollideWorldBounds(false); // the exit walk can carry him off the end of the map
    this.applyPose(true);
  }

  applyPowerUp(kind: PowerUpKind): void {
    if (kind !== 'star') Haptics.pulse('powerup');
    switch (kind) {
      case 'teriyaki':
        if (this.power === 'small') this.setPower('big', 'Grow');
        else AudioManager.sfx('latte');
        break;
      case 'jacket':
        if (this.power !== 'jacket') this.setPower('jacket', 'Grow');
        else AudioManager.sfx('latte');
        break;
      case 'flannel':
        this.flannelMs = CONFIG.FLANNEL_MS;
        AudioManager.sfx('flannel');
        this.host.onFlannel(true);
        break;
      case 'star':
        this.host.onExtraLife();
        break;
      case 'doubleshot':
        this.doubleShotMs = CONFIG.DOUBLE_SHOT_MS;
        AudioManager.sfx('latte');
        break;
    }
  }

  private setPower(power: PowerState, anim: 'Grow' | 'Shrink'): void {
    this.power = power;
    this.fsm = anim;
    this.freezeMs = CONFIG.GROW_FREEZE_MS;
    this.animMs = 0;
    AudioManager.sfx('grow');
    this.host.onPowerChanged(power);
    this.applyPose(true);
    // Growing under a low ceiling would clip him into it — stay crouched instead.
    if (!this.crouching && !this.canStandUp()) {
      this.crouching = true;
      this.applyPose(true);
    }
  }

  /** The seagull flock steals his power-up: back to small, no damage, short i-frames. */
  stripPower(cause: HurtCause = 'other'): boolean {
    if (this.power === 'small' || this.fsm === 'Dead' || this.invulnerable || this.god) return false;
    this.setPower('small', 'Shrink');
    this.iframesMs = CONFIG.HURT_IFRAMES_MS;
    AudioManager.sfx('hurt');
    Haptics.pulse(cause === 'bird' ? 'peck' : 'hurt');
    return true;
  }

  /** Restore carried state when re-entering a level (drains, checkpoints). */
  restorePower(power: PowerState): void {
    this.power = power;
    this.applyPose(true);
  }

  debugInfo(): string {
    const v = this.body.velocity;
    const b = this.body;
    return `${this.fsm} ${this.power} vx=${v.x.toFixed(0)} vy=${v.y.toFixed(0)} grounded=${this.lastGrounded} coyote=${Math.max(0, this.coyoteMs).toFixed(0)} buffer=${Math.max(0, this.bufferMs).toFixed(0)} crouch=${this.crouching} slime=${this.onSlime} sand=${this.onSand} wet=${this.onWet} pothole=${this.inPothole} frame=${this.frame.name} body=${b.x.toFixed(0)},${b.y.toFixed(0)} ${b.width}x${b.height} off=${b.offset.x},${b.offset.y}`;
  }
}
