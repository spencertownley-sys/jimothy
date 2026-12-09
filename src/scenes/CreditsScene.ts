import Phaser from 'phaser';
import { CONFIG } from '../config';
import { AudioManager } from '../core/audio/AudioManager';
import { getInput } from '../core/input';
import { COLORS, smallSize, uiText } from '../ui/text';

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
  private ending = false;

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
    this.ending = data?.ending === true;
    this.cameras.main.setBackgroundColor(COLORS.cedar);
    if (this.textures.exists('bg:credits')) this.add.image(W / 2, H / 2, 'bg:credits').setAlpha(0.85);
    this.add.rectangle(W / 2, H / 2, W, H, 0x0d1a17, 0.4);
    if (data?.ending) AudioManager.music('credits');
    this.roll = uiText(this, W / 2, H + 20, CREDITS.join('\n'), { fontSize: 24, align: 'center', display: false }).setOrigin(0.5, 0).setLineSpacing(10);
    this.finale = uiText(this, W / 2, H / 2, 'Praise Jimothy.', { fontSize: 56, color: COLORS.amber }).setOrigin(0.5).setAlpha(0);
    // the roll is clipped above this strip, so it never runs through the hint
    const clip = this.make.graphics({}, false).fillStyle(0xffffff).fillRect(0, 0, W, H - 56);
    this.roll.setMask(clip.createGeometryMask());
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => clip.destroy());
    this.add.rectangle(W / 2, H - 28, W, 56, 0x0d1a17, 0.6);
    uiText(this, W / 2, H - 28, 'any button to skip', { fontSize: smallSize(16), color: COLORS.mist, display: false }).setOrigin(0.5).setAlpha(0.8);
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
      else this.next();
    }
  }

  private finish(): void {
    this.done = true;
    if (this.roll) this.roll.setVisible(false);
    if (this.finale) this.tweens.add({ targets: this.finale, alpha: 1, duration: 1200 });
    this.time.delayedCall(6000, () => {
      if (this.scene.isActive()) this.next();
    });
  }

  /** After the ending the save's whole story is told on the stats card; from the menu, back to the title. */
  private next(): void {
    if (this.ending) this.scene.start('Stats', { ending: true });
    else this.scene.start('Title', { menu: true });
  }
}
