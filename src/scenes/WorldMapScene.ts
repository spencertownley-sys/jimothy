import Phaser from 'phaser';
import { CONFIG } from '../config';
import { AudioManager } from '../core/audio/AudioManager';
import { getInput } from '../core/input';
import { newRun, RUN_KEY, type RunState } from '../core/run';
import { Save } from '../core/save/Save';
import { FIRST_LEVEL } from '../core/save/SaveV1';
import { TOTAL_GEODUCKS } from '../data/gallery';
import { STORIES } from '../data/stories';
import { levelById, mapLevels, type LevelDef } from '../levels/LevelDef';
import { levelMissing, NEEDS_CONNECTION } from '../levels/LevelLoader';
import { continueStop, neighbourStop, SECRET_GEODUCKS, SECRET_LEVEL } from '../levels/progress';
import { queueWorld, WORLDS, worldOf } from '../levels/worlds';
import { COLORS, smallSize, uiText } from '../ui/text';
import { wantsTouchControls } from '../ui/TouchControls';
import { loadingBar } from '../ui/loadingBar';

interface MapData {
  toast?: string;
  focus?: string;
  /** level just cleared: the 44 bus drives from here to `focus` */
  from?: string;
}

export class WorldMapScene extends Phaser.Scene {
  private levels: LevelDef[] = [];
  private index = 0;
  private cursor!: Phaser.GameObjects.Image;
  private card!: { name: Phaser.GameObjects.Text; info: Phaser.GameObjects.Text; ducks: Phaser.GameObjects.Image[] };
  private toastText?: Phaser.GameObjects.Text;
  private input_ = getInput().state;
  private busy = false;
  private world = 1;

  constructor() {
    super({ key: 'WorldMap' });
  }

  /**
   * The map shows one neighbourhood at a time: the world of the level in focus. With no focus given
   * (Continue) that is the furthest open stop, never the secret one, so opening the secret stop
   * between preload and create can't change which world's art is needed.
   */
  private focusOf(data?: MapData): string {
    return data?.focus ?? continueStop(Save.get().unlocked);
  }

  preload(): void {
    queueWorld(this, worldOf(this.focusOf(this.sys.settings.data as MapData | undefined)).id);
    loadingBar(this);
  }

  create(data: MapData): void {
    const W = CONFIG.WIDTH;
    const H = CONFIG.HEIGHT;
    this.busy = false;
    this.input_.reset();
    // Phaser keeps the last start data when a scene is started with none (Title > Continue), so a
    // stale focus, bus ride or toast would come back: forget it once this map closes
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => { this.sys.settings.data = {}; });
    const save = Save.get();
    let toast = data?.toast;
    // 30 geoducks: Capitol Hill After Dark opens up, one stop past the ferry
    if (!save.unlocked.includes(SECRET_LEVEL) && levelById(SECRET_LEVEL) && Save.totalGeoducks() >= SECRET_GEODUCKS) {
      save.unlocked.push(SECRET_LEVEL);
      Save.commit();
      toast = `${SECRET_GEODUCKS} geoducks! A secret stop has opened past the ferry →`;
    }
    const focus = this.focusOf(data);
    // every last geoduck: a postcard, once, then back to this same map
    if (Save.totalGeoducks() >= TOTAL_GEODUCKS && Save.markSeen('postcard-all')) {
      this.busy = true;
      this.time.delayedCall(0, () => this.scene.start('Intro', { story: 'postcard-all', then: { scene: 'WorldMap', data: { focus, toast } } }));
      return;
    }
    this.world = worldOf(focus).id;
    this.levels = mapLevels().filter((l) => l.world === this.world);
    this.index = Math.max(0, this.levels.findIndex((l) => l.id === focus));
    if (!save.unlocked.includes(this.levels[this.index].id)) this.index = 0;

    // Each world's map shows only its own neighbourhood (Ballard; Pike Place and the waterfront…).
    const wdef = WORLDS[this.world];
    if (this.textures.exists(wdef.mapBg)) this.add.image(W / 2, H / 2, wdef.mapBg);
    else if (this.textures.exists('bg:worldmap')) this.add.image(W / 2, H / 2, 'bg:worldmap');
    else this.cameras.main.setBackgroundColor(COLORS.cedar);
    const banner = this.levels.some((l) => l.id === SECRET_LEVEL) ? `SECRET  ·  ${wdef.name}` : `WORLD ${this.world}  ·  ${wdef.name}`;
    uiText(this, W / 2, 46, banner, { fontSize: 40, color: COLORS.amber }).setOrigin(0.5).setStroke(COLORS.ink, 8);
    const built = this.levels.filter((l) => l.file);
    const worldDucks = built.reduce((n, l) => n + (save.geoducks[l.id] ?? []).filter(Boolean).length, 0);
    uiText(this, W / 2, 84, `${worldDucks} / ${built.length * 3} geoducks here  ·  ${Save.totalGeoducks()} / ${TOTAL_GEODUCKS} in all`, { fontSize: 18, display: false })
      .setOrigin(0.5).setStroke(COLORS.ink, 5);
    if (built.length && built.every((l) => save.cleared.includes(l.id) && (save.geoducks[l.id] ?? []).filter(Boolean).length === 3)) this.stamp(wdef.name);

    // the 44's route between stops: cream dashes on a dark outline so they read over the houses
    const g = this.add.graphics();
    for (const [width, color, alpha] of [[9, 0x1c2426, 0.55], [5, 0xf4efe6, 0.95]] as const) {
      g.lineStyle(width, color, alpha);
      for (let i = 0; i < this.levels.length - 1; i++) {
        const a = this.levels[i].map!;
        const b = this.levels[i + 1].map!;
        const steps = Math.max(8, Math.round(Phaser.Math.Distance.Between(a.x, a.y, b.x, b.y) / 22));
        for (let s = 1; s < steps - 1; s += 2) {
          const p0 = s / steps;
          const p1 = (s + 1) / steps;
          g.lineBetween(a.x + (b.x - a.x) * p0, a.y + (b.y - a.y) * p0, a.x + (b.x - a.x) * p1, a.y + (b.y - a.y) * p1);
        }
      }
    }
    for (const lvl of this.levels) {
      const unlocked = save.unlocked.includes(lvl.id);
      const cleared = save.cleared.includes(lvl.id);
      const color = cleared ? 0x5e8c5a : unlocked ? 0xf2b35b : 0x8e8a86;
      const node = this.add.circle(lvl.map!.x, lvl.map!.y, 26, color).setStrokeStyle(5, 0x1c2426);
      // offline, a stop whose map or art never loaded is faded until there's a connection
      if (lvl.file && unlocked && !this.ready(lvl)) node.setAlpha(0.45);
      node.setInteractive({ useHandCursor: unlocked });
      node.on('pointerdown', () => {
        const i = this.levels.indexOf(lvl);
        if (!save.unlocked.includes(lvl.id)) return;
        if (i === this.index) this.enter();
        else this.moveTo(i);
      });
      uiText(this, lvl.map!.x, lvl.map!.y + 44, `${lvl.id}  ${lvl.name}`, { fontSize: 20 }).setOrigin(0.5).setStroke(COLORS.ink, 5);
      if (lvl.file && unlocked) {
        // three pips under the name: the geoducks found here
        const found = save.geoducks[lvl.id] ?? [];
        for (let i = 0; i < 3; i++) {
          this.add.circle(lvl.map!.x - 16 + i * 16, lvl.map!.y + 66, 6, found[i] ? 0xf2b35b : 0x1c2426, found[i] ? 1 : 0.7).setStrokeStyle(2, 0x1c2426);
        }
      }
      if (!lvl.file) uiText(this, lvl.map!.x, lvl.map!.y + 68, 'coming soon', { fontSize: 15, color: COLORS.paper, display: false }).setOrigin(0.5).setStroke(COLORS.ink, 4);
    }
    this.cursor = this.add.image(0, 0, 'jimothy', 'small_idle').setOrigin(0.5, 1).setDepth(5);
    this.tweens.add({ targets: this.cursor, y: '-=6', duration: 500, yoyo: true, repeat: -1, ease: 'Sine.inOut' });

    // the stop card sits high enough that the hint line fits underneath it
    const cardY = H - 100;
    const cardBg = this.add.rectangle(W / 2, cardY, 700, 120, 0x233b31, 0.92).setStrokeStyle(4, 0x8a6a40);
    void cardBg;
    const name = uiText(this, W / 2 - 320, cardY - 32, '', { fontSize: 30, color: COLORS.amber }).setOrigin(0, 0.5);
    const info = uiText(this, W / 2 - 320, cardY + 14, '', { fontSize: 20, color: COLORS.paper, display: false }).setOrigin(0, 0.5);
    const ducks = [0, 1, 2].map((i) => this.add.image(W / 2 + 200 + i * 56, cardY, 'items', 'geoduck').setScale(0.9));
    this.card = { name, info, ducks };
    const hint = wantsTouchControls() ? '◀ ▶ or tap a stop   ·   A enter   ·   B back' : '◀ ▶ choose   ·   A / START enter   ·   B back';
    uiText(this, W / 2, H - 3, hint, { fontSize: smallSize(16), color: COLORS.mist, display: false }).setOrigin(0.5, 1);
    this.placeCursor();
    const from = data?.from ? this.levels.find((l) => l.id === data.from) : undefined;
    if (from?.map && from !== this.levels[this.index]) this.rideBus(from.map, this.levels[this.index].map!);
    else if (data?.from && levelById(data.from)?.world !== this.world) {
      // arriving from the previous world: the bus drives in from the edge of the map
      const to = this.levels[this.index].map!;
      this.rideBus({ x: -60, y: to.y }, to);
    }
    AudioManager.music('title');
    if (toast) this.toast(toast);
    if (this.scene.isActive('HUD')) this.scene.stop('HUD');
  }

  private placeCursor(): void {
    const lvl = this.levels[this.index];
    this.cursor.setPosition(lvl.map!.x, lvl.map!.y - 20);
    const save = Save.get();
    this.card.name.setText(`${lvl.id}  ${lvl.name}`);
    const best = save.bestTimes[lvl.id];
    const fmt = (ms: number): string => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}`;
    // Local: cleared at or under par (the same verdict as the level-clear card); Tourist: cleared slower
    const badge = best === undefined ? '' : best <= lvl.par * 1000 ? '  ·  Local' : '  ·  Tourist';
    this.card.info.setText(lvl.file && !this.ready(lvl) ? NEEDS_CONNECTION : lvl.file ? (best !== undefined ? `Best ${fmt(best)}  ·  par ${fmt(lvl.par * 1000)}${badge}` : `par ${fmt(lvl.par * 1000)}`) : 'Coming soon — more of Seattle is on the way.');
    const found = save.geoducks[lvl.id] ?? [false, false, false];
    this.card.ducks.forEach((d, i) => d.setAlpha(found[i] ? 1 : 0.25));
  }

  /** The stop's map and art loaded, so it can be played (offline, it may not have). */
  private ready(lvl: LevelDef): boolean {
    return levelMissing(this, lvl).length === 0;
  }

  /** A rubber stamp in the corner: every stop in this world cleared with all its geoducks. */
  private stamp(name: string): void {
    const x = CONFIG.WIDTH - 130;
    const y = 120;
    // a paper disc behind the ink, so the stamp reads over busy night art
    const disc = this.add.circle(x, y, 74, 0xf4efe6, 0.85);
    const ring = this.add.circle(x, y, 74).setStrokeStyle(6, 0xff6f61, 0.9);
    const inner = this.add.circle(x, y, 62).setStrokeStyle(2, 0xff6f61, 0.9);
    const t1 = uiText(this, x, y - 16, name, { fontSize: 19, color: COLORS.coral, stroke: false }).setOrigin(0.5);
    // the name shrinks until it fits inside the inner ring (124 px across, a little less off-centre)
    for (let size = 18; t1.width > 104 && size >= 11; size--) t1.setFontSize(size);
    const t2 = uiText(this, x, y + 12, 'ALL GEODUCKS', { fontSize: 14, color: COLORS.coral, stroke: false, display: false }).setOrigin(0.5);
    const stamp = this.add.container(0, 0, [disc, ring, inner, t1, t2]);
    for (const o of [disc, ring, inner, t1, t2]) o.setPosition(o.x - x, o.y - y);
    stamp.setPosition(x, y).setAngle(-12).setDepth(4);
  }

  /** The 44 bus carries Jimothy along the route to the next stop after a level clear. */
  private rideBus(a: { x: number; y: number }, b: { x: number; y: number }): void {
    this.busy = true;
    this.cursor.setVisible(false);
    const bus = this.add.image(a.x, a.y, 'blocks', 'bus').setOrigin(0.5, 1).setScale(0.36).setDepth(6);
    bus.setFlipX(b.x < a.x);
    this.tweens.add({
      targets: bus,
      x: b.x,
      y: b.y - 6,
      delay: 500,
      duration: 1900,
      ease: 'Sine.inOut',
      onUpdate: () => bus.setAngle(Math.sin(this.time.now / 70) * 2),
      onComplete: () => {
        AudioManager.sfx('menu_select');
        this.tweens.add({ targets: bus, alpha: 0, duration: 300, onComplete: () => bus.destroy() });
        this.cursor.setVisible(true);
        this.busy = false;
      },
    });
  }

  private moveTo(i: number): void {
    if (i < 0 || i >= this.levels.length) {
      // step off the end of this map onto the nearest open stop in an earlier / later world
      const target = neighbourStop(this.world, i < 0 ? -1 : 1, Save.get().unlocked);
      if (target) {
        AudioManager.sfx('menu_move');
        this.scene.restart({ focus: target });
      } else if (i > 0 && mapLevels().find((l) => l.world === this.world + 1)?.id === SECRET_LEVEL) {
        this.toast(`Something is going on past the ferry. (${Save.totalGeoducks()}/${SECRET_GEODUCKS} geoducks)`);
      }
      return;
    }
    if (!Save.get().unlocked.includes(this.levels[i].id)) {
      // past the furthest open stop: the only way on is the secret stop, once it is open
      const secret = i > this.index ? neighbourStop(this.world, 1, Save.get().unlocked) : undefined;
      if (secret) this.scene.restart({ focus: secret });
      AudioManager.sfx(secret ? 'menu_move' : 'menu_back');
      return;
    }
    AudioManager.sfx('menu_move');
    this.index = i;
    this.placeCursor();
  }

  private toast(msg: string): void {
    this.toastText?.destroy();
    this.toastText = uiText(this, CONFIG.WIDTH / 2, 110, msg, { fontSize: 24, color: COLORS.paper }).setOrigin(0.5);
    this.tweens.add({ targets: this.toastText, alpha: 0, delay: 2200, duration: 500 });
  }

  private enter(): void {
    const lvl = this.levels[this.index];
    if (!lvl.file) {
      this.toast('Coming soon — Jimothy is still packing.');
      AudioManager.sfx('menu_back');
      return;
    }
    if (!this.ready(lvl)) {
      this.toast(NEEDS_CONNECTION);
      AudioManager.sfx('menu_back');
      return;
    }
    this.busy = true;
    AudioManager.sfx('menu_select');
    const prev = this.registry.get(RUN_KEY) as RunState | undefined;
    const run = newRun(lvl.id);
    if (prev) {
      run.lives = prev.lives;
      run.lattes = prev.lattes;
      run.power = prev.power;
    }
    const found = Save.get().geoducks[lvl.id] ?? [false, false, false];
    run.geoducksFound = [...found];
    this.registry.set(RUN_KEY, run);
    this.cameras.main.fadeOut(300, 0, 0, 0);
    // A level's cutscene plays on the way in until the level has been cleared once.
    const story = STORIES[lvl.id] && !Save.get().cleared.includes(lvl.id) ? lvl.id : undefined;
    this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
      if (story) this.scene.start('Intro', { story, then: { scene: 'Game', data: { levelId: lvl.id } } });
      else this.scene.start('Game', { levelId: lvl.id });
    });
  }

  override update(): void {
    this.input_.update();
    if (this.busy) return;
    if (this.input_.justPressed('right')) this.moveTo(this.index + 1);
    else if (this.input_.justPressed('left')) this.moveTo(this.index - 1);
    else if (this.input_.justPressed('a') || this.input_.justPressed('start')) this.enter();
    else if (this.input_.justPressed('b')) this.scene.start('Title', { menu: true });
    void FIRST_LEVEL;
  }
}
