import Phaser from 'phaser';

export interface HudState {
  hearts: number;
  maxHearts: number;
  lattes: number;
  lives: number;
  geoducks: boolean[];
  timeMs: number;
  power: string;
  /** Assist: extra hearts left this life */
  shield?: number;
  /** Assist: lives never run out */
  infiniteLives?: boolean;
  /** Speedrun timer: the whole run's clock, when it's on */
  runMs?: number;
}

export interface BossState {
  name: string;
  hp: number;
  max: number;
}

/** Tiny game-wide bus so HUD / Game / Pause never hold references to each other. */
export const bus = new Phaser.Events.EventEmitter();

export const EV = {
  HUD_UPDATE: 'hud:update',
  HUD_TOAST: 'hud:toast',
  /** a first-play tutorial line (string), or '' to clear it */
  HUD_HINT: 'hud:hint',
  HUD_POWER: 'hud:power',
  HUD_SHOW: 'hud:show',
  /** mini-boss health: `{ name, hp, max }`, or null to hide */
  HUD_BOSS: 'hud:boss',
} as const;
