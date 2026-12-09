import Phaser from 'phaser';
import { CONFIG } from '../config';
import { AudioManager } from '../core/audio/AudioManager';
import { getInput } from '../core/input';
import { Save } from '../core/save/Save';
import { TOTAL_GEODUCKS } from '../data/gallery';
import { countedStops } from '../levels/progress';
import { WORLDS } from '../levels/worlds';
import { COLORS, smallSize, uiText } from '../ui/text';
import { fmtRun } from './HUDScene';

interface StatsData {
  /** shown straight after the ending credits */
  ending?: boolean;
}

/** "Jimothy's Seattle": the whole save on one card. After the ending, and from the title screen. */
export class StatsScene extends Phaser.Scene {
  private input_ = getInput().state;
  private shownMs = 0;

  constructor() {
    super({ key: 'Stats' });
  }

  preload(): void {
    if (!this.textures.exists('bg:credits')) this.load.image('bg:credits', 'assets/backgrounds/credits.jpg');
  }

  create(data?: StatsData): void {
    const W = CONFIG.WIDTH;
    const H = CONFIG.HEIGHT;
    this.shownMs = 0;
    this.cameras.main.setBackgroundColor(COLORS.cedar);
    if (this.textures.exists('bg:credits')) this.add.image(W / 2, H / 2, 'bg:credits').setAlpha(0.6);
    this.add.rectangle(W / 2, H / 2, 900, 600, 0x0d1a17, 0.82).setStrokeStyle(5, 0x8a6a40);
    uiText(this, W / 2, 104, "JIMOTHY'S SEATTLE", { fontSize: 42, color: COLORS.amber }).setOrigin(0.5);

    const save = Save.get();
    // the secret stop (and its world's stamp) only shows up once it is open
    const stops = countedStops(save.unlocked);
    const cleared = stops.filter((l) => save.cleared.includes(l.id));
    const locals = stops.filter((l) => save.bestTimes[l.id] !== undefined && save.bestTimes[l.id] <= l.par * 1000);
    const bestSum = cleared.reduce((n, l) => n + (save.bestTimes[l.id] ?? 0), 0);
    const rows: [string, string][] = [
      ['Stops cleared', `${cleared.length} / ${stops.length}`],
      ['Geoducks', `${Save.totalGeoducks()} / ${TOTAL_GEODUCKS}`],
      ['Lattes', `${save.lattesTotal}`],
      ['Local (at or under par)', `${locals.length} / ${stops.length}`],
      ['Best times, added up', bestSum > 0 ? fmtRun(bestSum) : '—'],
    ];
    if (save.options.speedrun) rows.push(['Speedrun clock', fmtRun(save.speedrun.totalMs)]);
    rows.forEach(([k, v], i) => {
      const y = 176 + i * 46;
      uiText(this, W / 2 - 380, y, k, { fontSize: 24, display: false }).setOrigin(0, 0.5);
      uiText(this, W / 2 + 380, y, v, { fontSize: 26, color: COLORS.amber }).setOrigin(1, 0.5);
    });

    // one stamp per world: green when every stop there is cleared with all its geoducks
    const worlds = [...new Set(stops.map((l) => l.world))];
    const y = 176 + rows.length * 46 + 70;
    const gap = Math.min(150, 820 / worlds.length);
    worlds.forEach((w, i) => {
      const x = W / 2 - ((worlds.length - 1) * gap) / 2 + i * gap;
      const here = stops.filter((l) => l.world === w);
      const ducks = here.reduce((n, l) => n + (save.geoducks[l.id] ?? []).filter(Boolean).length, 0);
      const full = here.every((l) => save.cleared.includes(l.id)) && ducks === here.length * 3;
      this.add.circle(x, y, 40, full ? 0x5e8c5a : 0x1c2426, full ? 1 : 0.6).setStrokeStyle(4, full ? 0xf2b35b : 0x3a3633);
      uiText(this, x, y, `${ducks}/${here.length * 3}`, { fontSize: 18, color: full ? COLORS.paper : COLORS.mist, display: false }).setOrigin(0.5);
      // phones: bigger, and two-word names wrap so they stay under their own stamp
      const label = uiText(this, x, y + 46, WORLDS[w]?.name ?? `World ${w}`, { fontSize: smallSize(18, 22), color: COLORS.mist, display: false, align: 'center', wordWrapWidth: gap - 8 }).setOrigin(0.5, 0);
      const split = save.speedrun.splits[`W${w}`];
      if (save.options.speedrun && split !== undefined) uiText(this, x, label.y + label.height + 2, fmtRun(split), { fontSize: smallSize(18, 22), color: COLORS.amber, display: false }).setOrigin(0.5, 0);
    });

    uiText(this, W / 2, H - 28, data?.ending ? 'any button: back to the title' : 'any button to go back', { fontSize: smallSize(16), color: COLORS.mist, display: false }).setOrigin(0.5);
    this.input_.reset();
  }

  override update(_t: number, dtMs: number): void {
    this.input_.update();
    this.shownMs += dtMs;
    const pressed = this.input_.justPressed('a') || this.input_.justPressed('b') || this.input_.justPressed('start');
    if (pressed && this.shownMs > 400) {
      AudioManager.sfx('menu_back');
      this.scene.start('Title', { menu: true });
    }
  }
}
