import Phaser from 'phaser';
import { CONFIG } from '../config';
import { AudioManager } from '../core/audio/AudioManager';
import { getInput } from '../core/input';
import { newRun, RUN_KEY } from '../core/run';
import { Save } from '../core/save/Save';
import { FIRST_LEVEL } from '../core/save/SaveV1';
import { TOTAL_GEODUCKS } from '../data/gallery';
import { levelById } from '../levels/LevelDef';
import { continueStop, countedStops } from '../levels/progress';
import { Menu } from '../ui/Menu';
import { COLORS, uiText } from '../ui/text';
import { wantsTouchControls } from '../ui/TouchControls';

export class TitleScene extends Phaser.Scene {
  private menu?: Menu;
  private press!: Phaser.GameObjects.Text;
  private tapped = false;
  private input_ = getInput().state;

  constructor() {
    super({ key: 'Title' });
  }

  create(): void {
    const W = CONFIG.WIDTH;
    const H = CONFIG.HEIGHT;
    this.input_.reset();
    this.tapped = false;
    this.menu = undefined;
    if (this.textures.exists('bg:title')) this.add.image(W / 2, H / 2, 'bg:title');
    else this.cameras.main.setBackgroundColor(COLORS.cedar);
    this.playLoop();
    this.add.rectangle(W / 2, H / 2, W, H, 0x1f3a33, 0.25);
    this.add.rectangle(W / 2, H - 70, W, 140, 0x1c2426, 0.35);

    const logo = uiText(this, W / 2, 120, 'JIMOTHY', { fontSize: 112, color: COLORS.amber });
    logo.setOrigin(0.5).setStroke(COLORS.ink, 14).setShadow(0, 6, '#1c2426', 12, true, true);
    const sub = uiText(this, W / 2, 205, 'A  S E A T T L E  S T O R Y', { fontSize: 30, color: COLORS.paper });
    sub.setOrigin(0.5);
    // puddle ripple on the logo every 4 s
    this.time.addEvent({ delay: 4000, loop: true, callback: () => this.tweens.add({ targets: logo, scaleX: 1.03, scaleY: 0.97, duration: 180, yoyo: true }) });

    if (Save.get().options.drizzle) {
      this.add.particles(0, 0, 'fx:drop', {
        x: { min: 0, max: W }, y: -12, lifespan: 1100, speedY: { min: 620, max: 820 }, speedX: -50,
        quantity: 2, frequency: 40, alpha: { start: 0.5, end: 0.05 }, scaleY: { min: 0.6, max: 1.4 },
      }).setDepth(2);
    }

    this.press = uiText(this, W / 2, H - 110, wantsTouchControls() ? 'TAP TO START' : 'PRESS START', { fontSize: 34, color: COLORS.paper }).setOrigin(0.5);
    this.tweens.add({ targets: this.press, alpha: 0.25, duration: 600, yoyo: true, repeat: -1, ease: 'Sine.inOut' });
    uiText(this, W / 2, H - 28, 'Jimothy is a real, wild raccoon. Please admire from a distance.  ·  Unofficial fan game, not affiliated with anyone.', {
      fontSize: 15, color: COLORS.mist, display: false,
    }).setOrigin(0.5);
    this.input.on('pointerdown', () => (this.tapped = true));
  }

  override update(): void {
    this.input_.update();
    if (!this.menu) {
      if (this.input_.justPressed('start') || this.input_.justPressed('a') || this.tapped) {
        this.tapped = false;
        AudioManager.unlock();
        AudioManager.music('title');
        AudioManager.sfx('menu_select');
        this.showMenu();
      }
      return;
    }
    this.menu.update(this.input_);
  }

  /**
   * The key art comes alive: a short painted loop (rain, puddles, Jimothy blinking) streams in after
   * the still is up and fades over it. Skipped with Reduce motion; the still stays if it can't load.
   */
  private playLoop(): void {
    if (Save.get().options.reduceMotion) return;
    const start = (): void => {
      // a video "loads" at once (it streams when played), so this can run while the scene is still
      // being created: only bail out if the player has already left the title
      if (this.sys.settings.status >= Phaser.Scenes.SHUTDOWN || !this.cache.video.exists('title:loop')) return;
      const v = this.add.video(CONFIG.WIDTH / 2, CONFIG.HEIGHT / 2, 'title:loop').setDepth(0).setAlpha(0);
      v.setMute(true);
      this.children.moveTo(v, 1); // just above the still, under everything else
      // fade in once the first frame is decoded, so a slow connection keeps showing the still
      // (the clip is 1280×720, the game's own size, so it is drawn 1:1)
      v.once(Phaser.GameObjects.Events.VIDEO_TEXTURE, () => this.tweens.add({ targets: v, alpha: 1, duration: 900 }));
      v.play(true);
    };
    if (this.cache.video.exists('title:loop')) {
      start();
      return;
    }
    // VP9 WebM first (small, open codec); H.264 MP4 for browsers without it
    this.load.video('title:loop', ['assets/backgrounds/title_loop.webm', 'assets/backgrounds/title_loop.mp4'], true);
    this.load.once(Phaser.Loader.Events.COMPLETE, start);
    this.load.start();
  }

  /** Where Continue picks up: the newest stop, and how much of Seattle is done. */
  private progressCard(): void {
    if (!Save.hasProgress()) return;
    const save = Save.get();
    const W = CONFIG.WIDTH;
    const at = levelById(continueStop(save.unlocked));
    const stops = countedStops(save.unlocked);
    const done = stops.filter((l) => save.cleared.includes(l.id)).length;
    const x = W - 60;
    this.add.rectangle(x - 190, 608, 400, 120, 0x233b31, 0.92).setStrokeStyle(4, 0x8a6a40).setDepth(4);
    uiText(this, x - 370, 572, 'CONTINUE FROM', { fontSize: 15, color: COLORS.mist, display: false }).setOrigin(0, 0.5).setDepth(5);
    uiText(this, x - 370, 604, at ? `${at.id}  ${at.name}` : '', { fontSize: 24, color: COLORS.amber }).setOrigin(0, 0.5).setDepth(5);
    uiText(this, x - 370, 640, `${done} of ${stops.length} stops  ·  ${Save.totalGeoducks()} of ${TOTAL_GEODUCKS} geoducks`, { fontSize: 17, display: false })
      .setOrigin(0, 0.5).setDepth(5);
  }

  private showMenu(): void {
    this.press.destroy();
    // the menu sits to the left so the raccoon in the key art stays in view
    this.add.rectangle(60 + 200, 463, 400, 340, 0x233b31, 0.92).setStrokeStyle(4, 0x8a6a40).setDepth(4);
    this.progressCard();
    this.menu = new Menu(this, 96, 330, [
      { label: 'New Game', onSelect: () => this.newGame() },
      { label: 'Continue', disabled: !Save.hasProgress(), onSelect: () => this.scene.start('WorldMap') },
      { label: 'Options', onSelect: () => this.scene.start('Options', { back: 'Title' }) },
      { label: 'Route Review', onSelect: () => this.scene.start('ReviewMenu') },
      { label: 'Gallery', onSelect: () => this.scene.start('Gallery') },
      { label: "Jimothy's Seattle", disabled: !Save.hasProgress(), onSelect: () => this.scene.start('Stats') },
      { label: 'Credits', onSelect: () => this.scene.start('Credits') },
      // the launch page lives next to the game (…/jimothy/launch/); same tab, so no popup blocker
      { label: 'Launch Page', onSelect: () => window.location.assign(new URL('launch/', window.location.href).href) },
    ], { gap: 38, fontSize: 28, width: 320 });
  }

  private newGame(): void {
    Save.reset();
    this.registry.set(RUN_KEY, newRun(FIRST_LEVEL));
    this.scene.start('Intro');
  }
}
