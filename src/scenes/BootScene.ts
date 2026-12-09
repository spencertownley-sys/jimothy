import Phaser from 'phaser';
import { CONFIG } from '../config';
import { img } from '../core/assets';
import { ensurePlaceholders } from '../core/placeholders';
import { LEVELS } from '../levels/LevelDef';
import { COLORS, uiText } from '../ui/text';

const ATLASES = ['jimothy', 'enemies', 'items', 'blocks', 'ui', 'props'];

/** The display and body faces (SIL OFL, public/assets/fonts), bold like all of the game's text. */
const FONTS: [family: string, file: string][] = [
  ['Fredoka', 'fredoka-700.woff2'],
  ['Nunito', 'nunito-700.woff2'],
];

/**
 * Phaser draws each text to a canvas once, with whatever font is ready at that moment, so the
 * faces have to be loaded before the title draws any. Waits at most 2 s, then carries on with
 * the fallback fonts.
 */
function loadFonts(): Promise<unknown> {
  if (typeof FontFace === 'undefined' || !document.fonts) return Promise.resolve();
  const loads = FONTS.map(([family, file]) => {
    const face = new FontFace(family, `url("${new URL(`assets/fonts/${file}`, document.baseURI).href}") format("woff2")`, { weight: '700' });
    document.fonts.add(face);
    return face.load().catch(() => console.warn(`[assets] failed to load font ${file}`));
  });
  return Promise.race([Promise.all(loads), new Promise((r) => setTimeout(r, 2000))]);
}

/** Loads the boot pack: atlases, 1-1's tileset and backgrounds, World 1 maps. Everything else lazy-loads (levels/worlds.ts, IntroScene). */
export class BootScene extends Phaser.Scene {
  private fonts: Promise<unknown> = Promise.resolve();

  constructor() {
    super({ key: 'Boot' });
  }

  preload(): void {
    this.fonts = loadFonts();
    const W = CONFIG.WIDTH;
    const H = CONFIG.HEIGHT;
    const bar = this.add.rectangle(W / 2, H / 2, 10, 14, COLORS.amberHex).setOrigin(0, 0.5).setX(W / 2 - 200);
    this.add.rectangle(W / 2, H / 2, 404, 18).setStrokeStyle(2, COLORS.paperHex);
    uiText(this, W / 2, H / 2 - 40, 'brewing…', { fontSize: 22 }).setOrigin(0.5);
    this.load.on(Phaser.Loader.Events.PROGRESS, (p: number) => bar.setSize(400 * p, 14));
    this.load.on(Phaser.Loader.Events.FILE_LOAD_ERROR, (file: Phaser.Loader.File) => {
      console.warn(`[assets] failed to load ${file.key} (${file.url})`);
    });

    this.load.setPath('assets');
    for (const a of ATLASES) this.load.atlas(a, img(`atlases/${a}.png`), `atlases/${a}.json`);
    this.load.image('tiles:ballard', 'tilesets/ballard.png');
    this.load.image('bg:ballard_far', 'backgrounds/bg_ballard_far.jpg');
    this.load.image('bg:ballard_mid', img('backgrounds/bg_ballard_mid.png'));
    this.load.image('bg:ballard_near', img('backgrounds/bg_ballard_near.png'));
    this.load.image('bg:title', 'backgrounds/title_keyart.jpg');
    this.load.image('bg:worldmap', 'backgrounds/worldmap.jpg');
    this.load.image('bg:map_ballard', 'backgrounds/map_ballard.jpg');
    // cutscene panels load when their cutscene starts (IntroScene), not here
    // World 1 only; later worlds load when you get there (see levels/worlds.ts)
    for (const lvl of LEVELS) if (lvl.file && lvl.world === 1) this.load.tilemapTiledJSON(`map:${lvl.id}`, `maps/${lvl.file}`);
  }

  create(): void {
    ensurePlaceholders(this);
    // tiny generated textures for VFX
    const g = this.add.graphics();
    g.fillStyle(0xb8d4de, 0.8);
    g.fillRect(0, 0, 2, 12);
    g.generateTexture('fx:drop', 2, 12);
    g.clear();
    g.fillStyle(0xffffff, 1);
    g.fillCircle(4, 4, 4);
    g.generateTexture('fx:spark', 8, 8);
    g.destroy();
    void this.fonts.then(() => {
      // ?review=1-2 opens straight into that level's route review (handy for level design)
      const review = new URLSearchParams(window.location.search).get('review');
      if (review && LEVELS.some((l) => l.id === review && l.file)) this.scene.start('Review', { levelId: review });
      else this.scene.start('Title');
    });
  }
}
