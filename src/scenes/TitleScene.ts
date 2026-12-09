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
import { COLORS, smallSize, uiText } from '../ui/text';
import { wantsTouchControls } from '../ui/TouchControls';

/** `menu`: coming back from a page the title menu opened, so skip PRESS START and show the menu again. */
export interface TitleData {
  menu?: boolean;
}

/** registry key: the title menu item last chosen, so coming back puts the cursor on it */
const MENU_INDEX_KEY = 'title.menuIndex';

export class TitleScene extends Phaser.Scene {
  private menu?: Menu;
  private press!: Phaser.GameObjects.Text;
  /** the "Start over?" question in front of New Game when there is a save */
  private confirmText?: Phaser.GameObjects.Text;
  private tapped = false;
  private input_ = getInput().state;

  constructor() {
    super({ key: 'Title' });
  }

  create(data?: TitleData): void {
    const W = CONFIG.WIDTH;
    const H = CONFIG.HEIGHT;
    this.input_.reset();
    this.tapped = false;
    this.menu = undefined;
    this.confirmText = undefined;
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
    // on a phone the line is drawn bigger, so it goes on two lines
    const sep = wantsTouchControls() ? '\n' : '  ·  ';
    uiText(this, W / 2, H - 6, `Jimothy is a real, wild raccoon. Please admire from a distance.${sep}Unofficial fan game, not affiliated with anyone.`, {
      fontSize: smallSize(15, 24), color: COLORS.mist, display: false, align: 'center',
    }).setOrigin(0.5, 1);
    this.input.on('pointerdown', () => (this.tapped = true));
    if (data?.menu) {
      AudioManager.music('title');
      this.showMenu();
    }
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
    // on a phone the disclaimer is two bigger lines, so the card sits higher to stay clear of it
    const y = wantsTouchControls() ? 580 : 608;
    this.add.rectangle(x - 190, y, 400, 120, 0x233b31, 0.92).setStrokeStyle(4, 0x8a6a40).setDepth(4);
    uiText(this, x - 370, y - 36, 'CONTINUE FROM', { fontSize: smallSize(15, 20), color: COLORS.mist, display: false }).setOrigin(0, 0.5).setDepth(5);
    uiText(this, x - 370, y - 4, at ? `${at.id}  ${at.name}` : '', { fontSize: 24, color: COLORS.amber }).setOrigin(0, 0.5).setDepth(5);
    uiText(this, x - 370, y + 32, `${done} of ${stops.length} stops  ·  ${Save.totalGeoducks()} of ${TOTAL_GEODUCKS} geoducks`, { fontSize: smallSize(17, 21), display: false })
      .setOrigin(0, 0.5).setDepth(5);
  }

  private showMenu(): void {
    this.press.destroy();
    // the menu sits to the left so the raccoon in the key art stays in view
    this.add.rectangle(60 + 200, 463, 400, 340, 0x233b31, 0.92).setStrokeStyle(4, 0x8a6a40).setDepth(4);
    this.progressCard();
    // back from a page this menu opened: the cursor goes back to that item; otherwise, with a save, it starts on Continue
    const back = this.registry.get(MENU_INDEX_KEY) as number | undefined;
    this.mainMenu(back ?? (Save.hasProgress() ? 1 : 0));
  }

  private mainMenu(index: number): void {
    this.menu?.destroy();
    this.confirmText?.destroy();
    this.confirmText = undefined;
    const go = (i: number, scene: string, data?: object) => (): void => {
      this.registry.set(MENU_INDEX_KEY, i);
      this.scene.start(scene, data);
    };
    const items = [
      { label: 'New Game', onSelect: () => this.newGame() },
      { label: 'Continue', disabled: !Save.hasProgress(), onSelect: go(1, 'WorldMap') },
      { label: 'Options', onSelect: go(2, 'Options', { back: 'Title' }) },
      { label: 'Route Review', onSelect: go(3, 'ReviewMenu') },
      { label: 'Gallery', onSelect: go(4, 'Gallery') },
      { label: "Jimothy's Seattle", disabled: !Save.hasProgress(), onSelect: go(5, 'Stats') },
      { label: 'Credits', onSelect: go(6, 'Credits') },
      // the launch page lives next to the game (…/jimothy/launch/); same tab, so no popup blocker
      { label: 'Launch Page', onSelect: () => window.location.assign(new URL('launch/', window.location.href).href) },
    ];
    this.menu = new Menu(this, 96, 330, items, { gap: 38, fontSize: 28, width: 320 });
    if (index > 0 && index < items.length && !items[index].disabled) this.menu.setIndex(index, true);
  }

  /** With a save, New Game asks first (cursor on No), so two quick presses can't wipe it. */
  private newGame(): void {
    if (!Save.hasProgress()) {
      this.startNewGame();
      return;
    }
    this.menu?.destroy();
    this.confirmText = uiText(this, 96, 392, 'Start over?\nYour progress will be erased.', { fontSize: 24, color: COLORS.paper, wordWrapWidth: 330 })
      .setOrigin(0, 0.5).setDepth(5);
    this.menu = new Menu(this, 96, 482, [
      { label: 'No, keep playing', onSelect: () => this.mainMenu(0) },
      { label: 'Yes, start over', onSelect: () => this.startNewGame() },
    ], { gap: 46, fontSize: 28, width: 320 });
    this.menu.onCancel = () => this.mainMenu(0);
  }

  private startNewGame(): void {
    this.registry.remove(MENU_INDEX_KEY);
    Save.reset();
    this.registry.set(RUN_KEY, newRun(FIRST_LEVEL));
    this.scene.start('Intro');
  }
}
