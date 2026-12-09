import Phaser from 'phaser';
import { CONFIG } from '../config';
import { AudioManager } from '../core/audio/AudioManager';
import { getInput } from '../core/input';
import { Save } from '../core/save/Save';
import { COLORS, uiText } from '../ui/text';

const CREDITS = [
  'JIMOTHY: A Seattle Story',
  '',
  'Design, art direction & words — Spencer Townley',
  'Concept art — Higgsfield (nano_banana_pro)',
  'Engine — Phaser 3 · Built with Claude Code',
  '',
  'MUSIC (Epidemic Sound)',
  '"Pearl City Beach" · "Staycation" — Paper Twins',
  '"Feel So Right" — Dag Anderson',
  '"Wild in Seattle" — Rockin\' For Decades',
  '"Gotta Catch That Unicorn" — Josef Bel Habib',
  '"Back in a Jiffy" — Nocturnal Spirits',
  '"Tomorrow I\'ll Be Gone" — Franz Gordon',
  '"Late for an Appointment" — Stationary Sign',
  '"Break the Fast" — Vision Heat',
  '"Arcadewave" — Lupus Nocte',
  '"Dubious Intentions" — Ludvig Moulin',
  '"Loopty Loops" — Pandaraps, Surfer Dave',
  '"Changing the Plot" — Moss Harman',
  '"Bless You" — Radio Night',
  '"Let It Go" — Pastis',
  '"Pirates And Princesses" — Johannes Bornlöf',
  '"Brother John\'s Farewell" — Brightarm Orchestra',
  '"Catch Up" — Falcon Dives',
  '"When You Move" — Stonekeepers',
  'Sound effects — Epidemic Sound',
  '',
  'Jimothy is a real, wild raccoon. Please admire from a distance.',
  'Wildlife tip: if you see him, leave him be — WDFW says so too.',
  '',
  'Unofficial fan game. Not affiliated with any person, business,',
  'or the City of Seattle. No real brands depicted.',
];

interface CreditsData {
  /** rolled after the ending (5-2): its own music, and it ends on the title screen */
  ending?: boolean;
}

/** End credits: a slow roll over the rainy skyline, ending on "Praise Jimothy." */
export class CreditsScene extends Phaser.Scene {
  private input_ = getInput().state;
  private roll?: Phaser.GameObjects.Text;
  private finale?: Phaser.GameObjects.Text;
  private done = false;
  private shownMs = 0;

  constructor() {
    super({ key: 'Credits' });
  }

  preload(): void {
    if (!this.textures.exists('bg:credits')) this.load.image('bg:credits', 'assets/backgrounds/credits.jpg');
  }

  create(data?: CreditsData): void {
    const W = CONFIG.WIDTH;
    const H = CONFIG.HEIGHT;
    this.done = false;
    this.shownMs = 0;
    this.cameras.main.setBackgroundColor(COLORS.cedar);
    if (this.textures.exists('bg:credits')) this.add.image(W / 2, H / 2, 'bg:credits').setAlpha(0.85);
    this.add.rectangle(W / 2, H / 2, W, H, 0x0d1a17, 0.4);
    if (data?.ending) AudioManager.music('credits');
    this.roll = uiText(this, W / 2, H + 20, CREDITS.join('\n'), { fontSize: 24, align: 'center', display: false }).setOrigin(0.5, 0).setLineSpacing(10);
    this.finale = uiText(this, W / 2, H / 2, 'Praise Jimothy.', { fontSize: 56, color: COLORS.amber }).setOrigin(0.5).setAlpha(0);
    uiText(this, W / 2, H - 28, 'any button to skip', { fontSize: 16, color: COLORS.mist, display: false }).setOrigin(0.5).setAlpha(0.8);
    this.input_.reset();
  }

  override update(_t: number, dtMs: number): void {
    this.input_.update();
    this.shownMs += dtMs;
    const roll = this.roll;
    if (roll && !this.done) {
      roll.y -= (dtMs / 1000) * 48;
      if (roll.y + roll.height < 0) this.finish();
    }
    const pressed = this.input_.justPressed('a') || this.input_.justPressed('b') || this.input_.justPressed('start');
    if (pressed && this.shownMs > 400) {
      if (!this.done) this.finish();
      else this.scene.start('Title');
    }
  }

  private finish(): void {
    this.done = true;
    if (this.roll) this.roll.setVisible(false);
    if (this.finale) this.tweens.add({ targets: this.finale, alpha: 1, duration: 1200 });
    this.time.delayedCall(6000, () => {
      if (this.scene.isActive()) this.scene.start('Title');
    });
  }
}

export class GalleryScene extends Phaser.Scene {
  private input_ = getInput().state;

  constructor() {
    super({ key: 'Gallery' });
  }

  create(): void {
    const W = CONFIG.WIDTH;
    this.cameras.main.setBackgroundColor(COLORS.cedar);
    uiText(this, W / 2, 70, 'GALLERY', { fontSize: 44, color: COLORS.amber }).setOrigin(0.5);
    const n = Save.totalGeoducks();
    uiText(this, W / 2, 140, `Geoducks found: ${n}`, { fontSize: 28 }).setOrigin(0.5);
    const cards = [
      ['The Stump', 1, 'Where it all started. A cedar, a raccoon, a development notice.'],
      ['Built Different', 2, 'Short spine, long legs, zero neck, infinite dignity.'],
      ['Welcome to Ballard', 3, 'The 44 bus has seen things.'],
    ] as const;
    cards.forEach(([title, need, blurb], i) => {
      const y = 230 + i * 120;
      const unlocked = n >= need;
      this.add.rectangle(W / 2, y, 760, 100, unlocked ? 0x233b31 : 0x1c2426, 0.9).setStrokeStyle(3, unlocked ? 0x8a6a40 : 0x3a3633);
      uiText(this, W / 2 - 360, y - 22, unlocked ? title : '???', { fontSize: 26, color: unlocked ? COLORS.amber : COLORS.mist }).setOrigin(0, 0.5);
      uiText(this, W / 2 - 360, y + 18, unlocked ? blurb : `Find ${need} geoduck${need > 1 ? 's' : ''} to unlock`, { fontSize: 18, display: false }).setOrigin(0, 0.5);
    });
    uiText(this, W / 2, CONFIG.HEIGHT - 40, 'any button to go back', { fontSize: 16, color: COLORS.mist, display: false }).setOrigin(0.5);
    this.input_.reset();
  }

  override update(): void {
    this.input_.update();
    if (this.input_.justPressed('a') || this.input_.justPressed('b') || this.input_.justPressed('start')) this.scene.start('Title');
  }
}
