/**
 * Boss fights: one plain line on how to win, shown under the HUD's boss banner for the whole
 * fight and swapped when the boss changes phase. Keep each short enough to read mid-jump on a
 * phone, and control-neutral ("jump", "stomp") so it's right for keys, pads and touch alike.
 * The stars over a stunned boss are the cue the lines point at.
 */
export const BOSS_IDS = ['goose', 'troll', 'crowdj'] as const;
export type BossId = (typeof BOSS_IDS)[number];

export interface BossTipState {
  /** past the boss's `phase2Hp` */
  phase2: boolean;
  /** Jimothy has the Rain Jacket, so Rain Drops are an option (the troll's eye) */
  canThrow: boolean;
}

export function bossTip(id: BossId, s: BossTipState): string {
  switch (id) {
    case 'goose':
      // honk → charge (jump it) → flap-hop → lands stunned; phase 2 charges there and back
      return s.phase2 ? 'Now he charges there and back. Jump both, then stomp him!' : 'Jump over his charge. When he sees stars, stomp him!';
    case 'troll':
      // phase 1: slam shockwaves, then dazed; phase 2: no daze after a slam, but any stomp counts
      if (!s.phase2) return 'Jump his shockwaves. When he sees stars, stomp his head from a pillar.';
      return s.canThrow ? 'Stomp his head from a thrown car, or hit his eye with 3 Rain Drops.' : 'Any stomp counts now! Hop on a thrown car and stomp his head.';
    case 'crowdj':
      // low waves roll along the floor, high ones pass over a grounded Jimothy
      return s.phase2 ? 'Faster now! Jump low waves, stay down for high ones, then stomp him.' : 'Jump low waves, stay down for high ones. When he sees stars, stomp him!';
  }
}
