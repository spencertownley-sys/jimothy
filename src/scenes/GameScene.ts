import Phaser from 'phaser';
import { CONFIG, type PowerState } from '../config';
import { AudioManager } from '../core/audio/AudioManager';
import { bus, EV, type BossState, type HudState } from '../core/events';
import { Haptics } from '../core/haptics';
import { getInput } from '../core/input';
import { InputState, type InputSource } from '../core/input/InputState';
import { newRun, RUN_KEY, type RunState } from '../core/run';
import { Save } from '../core/save/Save';
import { controlName, helpDevice } from '../ui/controlLabels';
import type { InputKey } from '../core/input/InputState';
import { getProp, objectRect, objectType, type TiledObjectLike } from '../core/tiled';
import { heartsFor, resolveBlockItem, type PowerUpKind } from '../data/powerups';
import { Brick } from '../entities/blocks/Brick';
import { Checkpoint } from '../entities/blocks/Checkpoint';
import { Geyser } from '../entities/blocks/Geyser';
import { Mover, type MoverLeg } from '../entities/blocks/Mover';
import { PathMover, throwPath, wheelPath } from '../entities/blocks/PathMover';
import { QuestionBlock, type BlockHost } from '../entities/blocks/QuestionBlock';
import { spawnProp } from '../entities/blocks/Prop';
import { SeeSaw } from '../entities/blocks/SeeSaw';
import { Sign } from '../entities/blocks/Sign';
import { Enemy, Freeze, spawnEnemy, type EnemyContext } from '../entities/enemies';
import { Geoduck } from '../entities/items/Geoduck';
import { Latte } from '../entities/items/Latte';
import { PowerUp } from '../entities/items/PowerUp';
import { RainDrop } from '../entities/items/RainDrop';
import { Flock, type FlockHost } from '../entities/Flock';
import { Seagull } from '../entities/enemies/Seagull';
import { Player, type PlayerHost } from '../entities/Player';
import { levelById, mapLevels, nextLevelId, type LevelDef } from '../levels/LevelDef';
import { levelMissing, loadLevel, NEEDS_CONNECTION, type LoadedLevel } from '../levels/LevelLoader';
import { Parallax } from '../levels/Parallax';
import { queueWorld } from '../levels/worlds';
import { COLORS, smallSize, uiText } from '../ui/text';
import { loadingBar } from '../ui/loadingBar';

/** 1-1 first-play hints: the tile column each one shows at (text in tickHints). */
const HINT_AT = [0, 12, 29, 36, 66, 88, 108, 190];
export interface GameSceneData {
  levelId: string;
  spawn?: string;
  /** route review: the ReviewScene drives the steps and an autopilot the inputs; can't die */
  review?: boolean;
}

/** A moment worth stopping on in the route review (see ReviewScene). */
export interface ReviewBeat {
  kind: 'checkpoint' | 'geoduck' | 'powerup' | 'block' | 'stomp' | 'door' | 'boss' | 'clear' | 'rescue' | 'note';
  text: string;
}

/** Scene events the route review listens for. */
export const REVIEW_EVENTS = { BEAT: 'review-beat', END: 'review-end' } as const;

interface Zone {
  kind: 'drain' | 'exit' | 'door' | 'pier';
  rect: Phaser.Geom.Rectangle;
  obj: TiledObjectLike;
}

/**
 * Exit vehicles: how deep the hull sits, where the deck is, which way it leaves. `in` = he steps
 * through a door (monorail station, restaurant back door). `behind` draws it behind Jimothy.
 */
const VEHICLES: Record<string, { sink: number; deck: number; leave: 'right' | 'down' | 'in'; behind?: boolean }> = {
  boat: { sink: 34, deck: 0.42, leave: 'right' },
  kayak: { sink: 18, deck: 0.3, leave: 'right' },
  watertaxi: { sink: 40, deck: 0.5, leave: 'right' },
  handtruck: { sink: 0, deck: 0.62, leave: 'right' },
  elevator: { sink: 0, deck: 0.04, leave: 'down', behind: true },
  // the station's deck is ~28% up the sprite, over its pillar; the pillar sinks behind the paving
  station: { sink: 60, deck: 0.27, leave: 'in', behind: true },
  backdoor: { sink: 0, deck: 0.02, leave: 'in', behind: true },
  // 4-2: the giant hubcap set in the bridge footing is the boss door
  hubcap: { sink: 0, deck: 0.04, leave: 'in', behind: true },
  // 5-1: down the car ramp onto the island; 5-2: into the glowing hollow of the new cedar
  ramp: { sink: 0, deck: 0.5, leave: 'in' },
  cedar: { sink: 0, deck: 0.06, leave: 'in', behind: true },
};

/** Worlds 4 and 5 keep their sprites in their own atlases, loaded when you get there. */
function atlasWith(scene: Phaser.Scene, frame: string): string | undefined {
  return ['blocks', 'fremont', 'ferry', 'capitol'].find((a) => scene.textures.exists(a) && scene.textures.get(a).has(frame));
}

interface Pad {
  img: Phaser.Physics.Arcade.Image;
  big: number;
  soft: number;
}

interface Water {
  rect: Phaser.Geom.Rectangle;
}

interface Slime {
  img: Phaser.GameObjects.Image;
  x: number;
  y: number;
  bornMs: number;
}

/** A boss arena (1-3 goose, 4-BOSS troll): walls close behind you, open when the boss is beaten. */
interface Arena {
  rect: Phaser.Geom.Rectangle;
  engaged: boolean;
  done: boolean;
  hitsAtStart: number;
  /** picked up from the mid-fight checkpoint after a loss, so it can't count as a clean fight */
  resumed: boolean;
  walls: Phaser.GameObjects.GameObject[];
  boss?: Enemy & { mode: string };
  /** the how-to-win line the HUD is showing, so a phase change (or losing the Jacket) swaps it */
  tip?: string;
  /** while the boss card is saying it, the banner holds the line back (scene ms) */
  tipFromMs?: number;
}

/** Levels whose boss card has already carried the how-to-win line this session (retries get just the name). */
const bossCardTipShown = new Set<string>();
/** How long the boss card stays up when it carries the how-to-win line (it fades out over 400 ms more). */
const BOSS_CARD_TIP_MS = 3200;

const POWERUP_NAMES: Record<PowerUpKind, string> = {
  teriyaki: 'Teriyaki: big Jimothy',
  jacket: 'Rain Jacket: throw rain drops',
  flannel: 'Flannel: invincible',
  star: 'Loyalty Star: 1-up',
  doubleshot: 'Double Shot: sprint',
};

const ENEMY_NAMES: Record<string, string> = {
  seagull: 'seagull', crow: 'crow', freeze: 'the Freeze', scooter: 'rogue scooter', cone: 'hopping cone',
  slug: 'banana slug', cart: 'runaway cart', goose: 'Canada Goose',
};

const easeOut = (t: number): number => 1 - (1 - t) * (1 - t);
const easeIn = (t: number): number => t * t;
const easeInOut = (t: number): number => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

type Ride = Mover | PathMover;

/** A tourist's umbrella in The Line: a one-way platform that only opens while it rains. */
interface Umbrella {
  img: Phaser.Physics.Arcade.Image;
}

/** 3-3's weather: rain every few seconds, umbrellas up while it lasts. */
interface RainCycle {
  t: number;
  wet: boolean;
  layers: Phaser.GameObjects.Image[];
}

export class GameScene extends Phaser.Scene implements PlayerHost, BlockHost, FlockHost {
  private def!: LevelDef;
  private level!: LoadedLevel;
  private run!: RunState;
  player!: Player;
  get levelId(): string {
    return this.def.id;
  }

  /** dev/test hook: give Jimothy a power-up without fetching it */
  devPower(kind: PowerUpKind): void {
    this.player.applyPowerUp(kind);
  }

  /** dev/test hook: drop Jimothy somewhere else in the level */
  teleport(x: number, y: number): void {
    this.player.setPosition(x, y);
    this.player.body.reset(x, y);
    this.player.body.setVelocity(0, 0);
  }

  /** test hook */
  itemSnapshot(): { kind: string; x: number; y: number }[] {
    return (this.powerups.getChildren() as PowerUp[]).map((p) => ({ kind: p.kind, x: p.x, y: p.y }));
  }

  /** test hook */
  enemySnapshot(): { x: number; y: number; alive: boolean; id: string }[] {
    return (this.enemies.getChildren() as Enemy[]).map((e) => ({ x: e.x, y: e.y, alive: e.alive, id: e.def.id }));
  }
  private parallax!: Parallax;
  private enemies!: Phaser.GameObjects.Group;
  private lattes!: Phaser.Physics.Arcade.Group;
  private geoducks!: Phaser.Physics.Arcade.Group;
  private powerups!: Phaser.Physics.Arcade.Group;
  private raindrops!: Phaser.GameObjects.Group;
  private bits!: Phaser.Physics.Arcade.Group;
  private blocks!: Phaser.Physics.Arcade.StaticGroup;
  private checkpoints!: Phaser.Physics.Arcade.StaticGroup;
  private zones: Zone[] = [];
  private movers: Ride[] = [];
  private gates: Mover[] = [];
  private moverGroup!: Phaser.Physics.Arcade.Group;
  /** Solids only Jimothy stands on (the troll's car husks: the troll and his friends walk through them). */
  private playerSolids!: Phaser.Physics.Arcade.Group;
  private seesaws: SeeSaw[] = [];
  /** 4-BOSS stone pillars (tile rects the troll smashes in phase 2) */
  private pillars: Phaser.Geom.Rectangle[] = [];
  /** px/s pushing Jimothy sideways (the troll's dandelion storm) */
  private wind = 0;
  private windSeeds?: Phaser.GameObjects.Particles.ParticleEmitter;
  /** 5-1: sea spray streaking past in a gust, one emitter per direction */
  private spray: Partial<Record<'1' | '-1', Phaser.GameObjects.Particles.ParticleEmitter>> = {};
  /** 5-1: wind gusts across the deck (telegraphed by spray and a whoosh), alternating direction */
  private gusts?: { periodMs: number; warnMs: number; pushMs: number; vx: number; t: number; warned: number };
  /** 5-1: the deck rolls gently (camera tilt); 0 = off */
  private tiltDeg = 0;
  private tiltMs = 0;
  /** Capitol Hill: the rainbow crosswalk. Standing anywhere on it, Jimothy is invincible. */
  private rainbows: { rect: Phaser.Geom.Rectangle; inside: boolean }[] = [];
  /** 5-2: friendly crows that fly over and drop lattes once Jimothy gets near */
  private latteCrows: { x: number; y: number; ground: number; done: boolean }[] = [];
  private bonfires!: Phaser.Physics.Arcade.StaticGroup;
  private walls!: Phaser.Physics.Arcade.StaticGroup;
  private waters: Water[] = [];
  private slimes: Slime[] = [];
  private arena?: Arena;
  private flashZones: { rect: Phaser.Geom.Rectangle; cooldownMs: number }[] = [];
  private exitVehicle?: Phaser.GameObjects.Image;
  private pads: Pad[] = [];
  private padGroup!: Phaser.Physics.Arcade.StaticGroup;
  private statics!: Phaser.Physics.Arcade.StaticGroup;
  private pig?: { img: Phaser.Physics.Arcade.Image; standMs: number; done: boolean };
  private flock?: Flock;
  private riders: { img: Phaser.GameObjects.GameObject & { x: number; y: number }; ride: PathMover; dx: number; dy: number }[] = [];
  private geysers: Geyser[] = [];
  private umbrellas: Umbrella[] = [];
  private umbrellaGroup!: Phaser.Physics.Arcade.StaticGroup;
  private rain?: RainCycle;
  /** auto-scroller camera (3-2): scroll x, speed, where it stops */
  private scroll?: { x: number; speed: number; max: number };
  private input_: InputState = getInput().state;
  /** route review: no lives, no saves, the camera steps with the sim */
  review = false;
  /** what the review autopilot holds this step (read by input_ in review mode) */
  reviewPad: InputSource & { snap: Record<string, boolean> } = {
    snap: {},
    read() {
      const s = this.snap;
      return { left: !!s.left, right: !!s.right, down: !!s.down, jump: !!s.jump, a: !!s.a, b: !!s.b, start: false };
    },
  };
  /** last spot he stood safely (review mode puts him back here instead of losing a life) */
  private lastSafe = { x: 0, y: 0 };
  private timeMs = 0;
  private ending = false;
  /** the level couldn't load (offline): on the way back to the map, nothing to update */
  private blocked = false;
  private debugText?: Phaser.GameObjects.Text;
  private debugOn = false;
  private hudTick = 0;
  /** Speedrun timer on (never in the review); game time not yet written to storage */
  private speedrun = false;
  private runFlushMs = 0;
  private onDebugKey = (e: KeyboardEvent): void => {
    if (e.code === CONFIG.DEBUG_KEY) this.debugOn = !this.debugOn;
  };
  private stepHandler = (delta: number): void => this.fixedStep(delta * 1000);

  constructor() {
    super({ key: 'Game' });
  }

  /** Later worlds' tiles, backgrounds and maps load on first visit. */
  preload(): void {
    const data = this.sys.settings.data as GameSceneData | undefined;
    const def = data ? levelById(data.levelId) : undefined;
    if (def) queueWorld(this, def.world);
    loadingBar(this);
  }

  create(data: GameSceneData): void {
    const def = levelById(data.levelId);
    if (!def || !def.file) throw new Error(`unknown or unbuilt level "${data.levelId}"`);
    // Offline, a stop never played online can lack its map or tiles: back to the map with a note
    // instead of a level with no ground, or a blank screen.
    const missing = data.review === true ? [] : levelMissing(this, def);
    this.blocked = missing.length > 0;
    if (this.blocked) {
      console.warn(`[level] ${def.id} can't start without ${missing.join(', ')}`);
      this.scene.start('WorldMap', { focus: def.id, toast: NEEDS_CONNECTION });
      return;
    }
    this.def = def;
    this.review = data.review === true;
    this.speedrun = !this.review && Save.get().options.speedrun;
    this.runFlushMs = 0;
    this.input_ = this.review ? new InputState([this.reviewPad]) : getInput().state;
    // Phaser's tween clock reads Date.now(), not the step's delta. The review steps the scene by
    // hand (hundreds of steps a frame when seeking), so there each tween tick is exactly one step.
    const tweens = this.tweens as unknown as { getDelta?: (tick: boolean) => number };
    if (this.review) tweens.getDelta = () => 1000 / CONFIG.FIXED_FPS;
    else delete tweens.getDelta;
    this.ending = false;
    this.timeMs = 0;
    // the scene object is reused on restart: start the 1-1 hints over (turned back On in Assist)
    this.hintsShown = 0;
    this.zones = [];
    this.movers = [];
    this.gates = [];
    this.seesaws = [];
    this.pillars = [];
    this.wind = 0;
    this.windSeeds = undefined;
    this.spray = {};
    this.gusts = undefined;
    this.tiltDeg = 0;
    this.tiltMs = 0;
    this.latteCrows = [];
    this.rainbows = [];
    this.cameras.main.setRotation(0).setZoom(1);
    this.waters = [];
    this.slimes = [];
    this.arena = undefined;
    this.flashZones = [];
    this.exitVehicle = undefined;
    this.pads = [];
    this.pig = undefined;
    this.flock = undefined;
    this.riders = [];
    this.geysers = [];
    this.umbrellas = [];
    this.rain = undefined;
    this.scroll = undefined;
    this.input_.reset();
    if (this.review) {
      // a fresh run every time, kept off the registry so the real game's run is untouched
      this.run = newRun(def.id);
    } else {
      this.run = (this.registry.get(RUN_KEY) as RunState | undefined) ?? newRun(def.id);
      this.run.levelId = def.id;
      this.registry.set(RUN_KEY, this.run);
    }

    this.level = loadLevel(this, def);
    this.physics.world.setBounds(0, 0, this.level.widthPx, this.level.heightPx + 600);
    // the map's left and right edges are walls; the top and bottom stay open (pits still kill)
    this.physics.world.setBoundsCollision(true, true, false, false);
    this.physics.world.TILE_BIAS = CONFIG.TILE_BIAS;
    this.parallax = new Parallax(this, this.level.parallaxSet);

    // Plain groups, not Arcade groups: adding to an Arcade group re-applies its default body
    // settings (zero velocity, gravity on, bounce 0), which undid Rain Drop throws and flyers.
    this.enemies = this.add.group();
    this.lattes = this.physics.add.group({ allowGravity: false });
    this.geoducks = this.physics.add.group({ allowGravity: false });
    this.powerups = this.physics.add.group();
    this.raindrops = this.add.group();
    this.bits = this.physics.add.group();
    this.blocks = this.physics.add.staticGroup();
    this.checkpoints = this.physics.add.staticGroup();
    this.moverGroup = this.physics.add.group({ allowGravity: false, immovable: true });
    this.playerSolids = this.physics.add.group({ allowGravity: false, immovable: true });
    this.bonfires = this.physics.add.staticGroup();
    this.walls = this.physics.add.staticGroup();
    this.padGroup = this.physics.add.staticGroup();
    this.statics = this.physics.add.staticGroup();
    this.umbrellaGroup = this.physics.add.staticGroup();
    AudioManager.prefetchMusic(def.music, 'flannel');

    // spawn point: explicit (drains) → checkpoint for this level → start
    let spawnName = data.spawn ?? 'start';
    let spawn = this.level.spawns.get(spawnName) ?? this.level.spawns.get('start')!;
    if (!data.spawn && this.run.checkpoint && this.run.checkpoint.levelId === def.id) {
      spawn = { x: this.run.checkpoint.x, y: this.run.checkpoint.y };
      spawnName = 'checkpoint';
    }
    this.player = new Player(this, spawn.x, spawn.y, this, this.run.power);
    this.player.god = this.review;
    this.assistShield = 0;
    this.applyAssist();
    // Assist can change from Pause > Options; it takes effect as soon as the game resumes
    this.events.on(Phaser.Scenes.Events.RESUME, this.applyAssist, this);
    this.lastSafe = { x: spawn.x, y: spawn.y };
    this.spawnObjects();
    this.time.addEvent({ delay: 420, loop: true, callback: () => { for (const l of this.lattes.getChildren() as Latte[]) l.spin(); } });

    const g = this.level.ground;
    const ow = this.level.oneway;
    const solids: (Phaser.Tilemaps.TilemapLayer | Phaser.Physics.Arcade.StaticGroup | Phaser.Physics.Arcade.Group)[] = [g, this.blocks, this.walls, this.moverGroup, this.statics];
    if (ow) solids.push(ow);
    this.physics.add.collider(this.player, g);
    if (ow) this.physics.add.collider(this.player, ow);
    this.physics.add.collider(this.player, this.moverGroup);
    this.physics.add.collider(this.player, this.playerSolids);
    this.physics.add.collider(this.player, this.walls);
    this.physics.add.collider(this.player, this.statics);
    this.physics.add.collider(this.player, this.umbrellaGroup);
    this.physics.add.collider(this.player, this.padGroup, (_p, pad) => this.landOnPad(pad as Phaser.Physics.Arcade.Image));
    for (const ss of this.seesaws) {
      this.physics.add.collider(this.player, ss, () => ss.land(this.player, this.input_.get('jump')));
    }
    this.physics.add.overlap(this.player, this.bonfires, (_p, f) => this.touchBonfire(f as Phaser.Physics.Arcade.Image));
    this.physics.add.collider(this.player, this.blocks, (_p, b) => this.onBlockTouch(b as QuestionBlock | Brick));
    for (const s of solids) {
      this.physics.add.collider(this.enemies, s);
      this.physics.add.collider(this.powerups, s);
      this.physics.add.collider(this.raindrops, s);
    }
    this.physics.add.overlap(this.player, this.lattes, (_p, l) => this.collectLatte(l as Latte));
    this.physics.add.overlap(this.player, this.geoducks, (_p, d) => this.collectGeoduck(d as Geoduck));
    this.physics.add.overlap(this.player, this.powerups, (_p, u) => this.collectPowerUp(u as PowerUp));
    this.physics.add.overlap(this.player, this.enemies, (_p, e) => this.onPlayerEnemy(e as Enemy));
    this.physics.add.overlap(this.player, this.checkpoints, (_p, c) => this.touchCheckpoint(c as Checkpoint));
    this.physics.add.overlap(this.raindrops, this.enemies, (d, e) => this.onDropEnemy(d as RainDrop, e as Enemy));

    const cam = this.cameras.main;
    cam.setBounds(0, 0, this.level.widthPx, this.level.heightPx);
    cam.startFollow(this.player, false, CONFIG.CAMERA.LERP, CONFIG.CAMERA.LERP);
    cam.setDeadzone(CONFIG.CAMERA.DEADZONE_W, CONFIG.CAMERA.DEADZONE_H);
    cam.setFollowOffset(-CONFIG.CAMERA.LOOKAHEAD, 40);
    cam.fadeIn(300, 0, 0, 0);
    if (def.autoScroll > 0) {
      // 3-2: the camera rides the monorail at a fixed speed instead of following Jimothy
      cam.stopFollow();
      cam.setScroll(0, 0);
      this.scroll = { x: 0, speed: def.autoScroll, max: Math.max(0, this.level.widthPx - CONFIG.WIDTH) };
    } else if (this.review) {
      // Review steps the sim by hand, many steps per frame when seeking. Phaser's follow lerps
      // once per *rendered* frame, so the camera (and the enemies that wake near it) would come
      // out different on every replay; the review camera moves in the fixed step instead.
      cam.stopFollow();
      this.reviewCamera(true);
    }

    if (Save.get().options.drizzle && this.level.parallaxSet !== 'drain') {
      this.add.particles(0, 0, 'fx:drop', {
        x: { min: 0, max: CONFIG.WIDTH }, y: -12, lifespan: 1000, speedY: { min: 650, max: 850 }, speedX: -40,
        quantity: 1, frequency: 45, alpha: { start: 0.45, end: 0.05 }, scaleY: { min: 0.6, max: 1.3 },
      }).setScrollFactor(0).setDepth(40);
    }
    this.debugText = uiText(this, 12, CONFIG.HEIGHT - 30, '', { fontSize: 14, color: COLORS.paper, display: false }).setScrollFactor(0).setDepth(100).setVisible(false);
    window.addEventListener('keydown', this.onDebugKey);

    if (!this.scene.isActive('HUD')) this.scene.launch('HUD');
    // the HUD outlives a restart after a loss: no boss banner until the arena closes again
    else bus.emit(EV.HUD_BOSS, null);
    // just above the level, and below Pause and the Options screens opened from it
    this.scene.moveAbove('Game', 'HUD');
    this.time.delayedCall(0, () => this.pushHud());
    AudioManager.music(this.player.flannelMs > 0 ? 'flannel' : this.level.music);

    // Keep the world reference: by the time SHUTDOWN fires `this.physics.world` may already be
    // gone, and a listener left behind would run every fixed step twice after a restart.
    const world = this.physics.world;
    world.on(Phaser.Physics.Arcade.Events.WORLD_STEP, this.stepHandler);
    const onPoof = (x: number, y: number): void => {
      this.puff(x, y);
      this.sparkle(x, y);
    };
    this.events.on('enemy-poof', onPoof);
    // the speedrun timer can be switched on or off from Pause > Options: pick that up on resume
    const onResume = (): void => {
      this.speedrun = !this.review && Save.get().options.speedrun;
      this.runFlushMs = 0;
      this.pushHud();
    };
    this.events.on(Phaser.Scenes.Events.RESUME, onResume);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.events.off(Phaser.Scenes.Events.RESUME, this.applyAssist, this);
      world.off(Phaser.Physics.Arcade.Events.WORLD_STEP, this.stepHandler);
      this.events.off('enemy-poof', onPoof);
      this.events.off(Phaser.Scenes.Events.RESUME, onResume);
      window.removeEventListener('keydown', this.onDebugKey);
      this.parallax.destroy();
      this.flock?.destroy();
    });
    if (spawnName === 'checkpoint') this.toast('☕');
  }

  // --- spawning ---------------------------------------------------------------------

  private spawnObjects(): void {
    for (const obj of this.level.objects) {
      const type = objectType(obj);
      const r = objectRect(obj);
      if (type.startsWith('enemy:')) {
        const e = spawnEnemy(this, type.slice(6), r.centerX, r.bottom, obj);
        if (e) this.enemies.add(e);
        continue;
      }
      switch (type) {
        case 'latte':
          this.lattes.add(new Latte(this, r.centerX, r.centerY));
          break;
        case 'geoduck': {
          const index = getProp(obj, 'index', 0);
          if (!this.run.geoducksFound[index]) this.geoducks.add(new Geoduck(this, r.centerX, r.centerY, index));
          break;
        }
        case 'qblock':
          this.blocks.add(new QuestionBlock(this, r.centerX, r.centerY, getProp(obj, 'item', 'latte'), getProp(obj, 'hidden', false), getProp(obj, 'style', '')));
          break;
        case 'water':
          this.spawnWater(r.x, r.y, r.width, r.height, getProp(obj, 'style', 'canal'));
          break;
        case 'salmon':
          this.spawnSalmon(r.centerX, r.y, r.bottom, getProp(obj, 'phase', 0), getProp(obj, 'dir', 1));
          break;
        case 'lockgate':
          this.spawnLockGate(r.centerX, r.y, r.width, r.height, getProp(obj, 'travel', 7), getProp(obj, 'phase', 0));
          break;
        case 'seesaw':
          this.seesaws.push(new SeeSaw(this, r.centerX, r.bottom, r.width, getProp(obj, 'tilt', -1) < 0 ? -1 : 1));
          break;
        case 'bonfire': {
          const f = this.bonfires.create(r.centerX, r.bottom, 'blocks', 'bonfire') as Phaser.Physics.Arcade.Image;
          f.setOrigin(0.5, 1).setDepth(6).refreshBody();
          (f.body as Phaser.Physics.Arcade.StaticBody).setSize(56, 40, false).setOffset((f.width - 56) / 2, f.height - 40);
          this.tweens.add({ targets: f, scaleY: 1.06, scaleX: 0.97, duration: 260, yoyo: true, repeat: -1, ease: 'Sine.inOut' });
          break;
        }
        case 'arena':
          this.arena = { rect: new Phaser.Geom.Rectangle(r.x, r.y, r.width, r.height), engaged: false, done: false, hitsAtStart: 0, resumed: false, walls: [] };
          break;
        case 'bouncepad':
          this.spawnPad(r.centerX, r.bottom, getProp(obj, 'style', 'dahlia'));
          break;
        case 'pig':
          this.spawnPig(r.centerX, r.bottom);
          break;
        case 'cyclist':
          this.spawnCyclist(r.x, r.x + r.width, r.bottom, getProp(obj, 'phase', 0), getProp(obj, 'speed', 260), getProp(obj, 'style', 'yellow'), getProp(obj, 'carryGeoduck', -1));
          break;
        case 'pillar':
          this.pillars.push(new Phaser.Geom.Rectangle(r.x, r.y, r.width, r.height));
          break;
        case 'orca':
          this.spawnOrca(r.x, r.x + r.width, r.bottom, getProp(obj, 'phase', 0), getProp(obj, 'swim', 2400), getProp(obj, 'wait', 1600), getProp(obj, 'carryGeoduck', -1));
          break;
        case 'crate':
          this.spawnCrate(r.centerX, r.y, getProp(obj, 'slide', 1), getProp(obj, 'period', 5000), getProp(obj, 'phase', 0));
          break;
        case 'gusts':
          this.gusts = { periodMs: getProp(obj, 'period', 7000), warnMs: getProp(obj, 'warn', 1000), pushMs: getProp(obj, 'push', 1500), vx: getProp(obj, 'vx', 120), t: getProp(obj, 'phase', 0), warned: -1 };
          break;
        case 'tilt':
          if (!Save.get().options.reduceMotion && !this.review) this.tiltDeg = getProp(obj, 'deg', 2);
          break;
        case 'rainbow':
          this.rainbows.push({ rect: new Phaser.Geom.Rectangle(r.x, r.y, r.width, r.height), inside: false });
          break;
        case 'lattecrow':
          this.latteCrows.push({ x: r.centerX, y: r.y, ground: r.bottom, done: false });
          break;
        case 'salmonthrow':
          this.spawnSalmonThrow(r.x, r.x + r.width, r.bottom, getProp(obj, 'apex', 4) * CONFIG.TILE, getProp(obj, 'phase', 0));
          break;
        case 'wheel':
          this.spawnWheel(r.centerX, r.centerY, getProp(obj, 'radius', 4) * CONFIG.TILE, getProp(obj, 'gondolas', 6), getProp(obj, 'carryGeoduck', -1));
          break;
        case 'door':
          this.zones.push({ kind: 'door', rect: new Phaser.Geom.Rectangle(r.x, r.y, r.width, r.height), obj });
          break;
        case 'pier':
          this.zones.push({ kind: 'pier', rect: new Phaser.Geom.Rectangle(r.x, r.y, r.width, r.height), obj });
          break;
        case 'flock':
          this.flock = new Flock(this, r.x, getProp(obj, 'speed', CONFIG.FLOCK.SPEED), getProp(obj, 'swoopers', CONFIG.FLOCK.SWOOPERS), this);
          break;
        case 'geyser':
          this.geysers.push(new Geyser(this, r.centerX, r.bottom, getProp(obj, 'height', CONFIG.GEYSER.HEIGHT_TILES), getProp(obj, 'phase', 0), Math.max(1, Math.round(r.width / CONFIG.TILE))));
          break;
        case 'umbrella':
          this.spawnUmbrella(r.centerX, r.y);
          break;
        case 'monorail':
          this.spawnMonorail(r.x, r.y, getProp(obj, 'stopAt', 0) * CONFIG.TILE, getProp(obj, 'revealAt', -1) * CONFIG.TILE, getProp(obj, 'carryGeoduck', -1));
          break;
        case 'gantry':
          this.spawnGantry(new Phaser.Geom.Rectangle(r.x, r.y, r.width, r.height));
          break;
        case 'flashzone':
          this.flashZones.push({ rect: new Phaser.Geom.Rectangle(r.x, r.y, r.width, r.height), cooldownMs: 0 });
          break;
        case 'brick':
          this.blocks.add(new Brick(this, r.centerX, r.centerY, getProp(obj, 'style', 'brick')));
          break;
        case 'checkpoint':
          this.checkpoints.add(new Checkpoint(this, r.centerX, r.bottom, obj.name || 'cp'));
          break;
        case 'sign':
          new Sign(this, r.x, r.y, r.width, r.height, getProp(obj, 'text', ''));
          break;
        case 'drain':
          this.zones.push({ kind: 'drain', rect: new Phaser.Geom.Rectangle(r.x, r.y - 6, r.width, r.height + 6), obj });
          break;
        case 'exit': {
          this.zones.push({ kind: 'exit', rect: new Phaser.Geom.Rectangle(r.x, r.y, r.width, r.height), obj });
          const vehicle = getProp<string>(obj, 'vehicle', 'bus');
          const vdef = VEHICLES[vehicle];
          const vAtlas = atlasWith(this, vehicle);
          if (vdef && vAtlas) {
            // the boat / kayak / water taxi waits at the water's edge, its hull a little under the
            // surface; the hand truck and the elevator just stand there
            const v = this.add.image(r.centerX, r.bottom + vdef.sink, vAtlas, vehicle).setOrigin(0.5, 1).setDepth(vdef.behind ? 3 : 11);
            if (vdef.sink > 0) this.tweens.add({ targets: v, y: v.y + 5, angle: 1.2, duration: 1300, yoyo: true, repeat: -1, ease: 'Sine.inOut' });
            this.exitVehicle = v;
          }
          break;
        }
        case 'prop':
          spawnProp(this, obj);
          break;
        case 'player_spawn':
          break;
        default:
          console.warn(`[level] unsupported object type "${type}" at ${r.x},${r.y}`);
      }
    }
    if (this.umbrellas.length > 0) this.startRain();
    // the goose waits in its arena
    if (this.arena) {
      for (const e of this.enemies.getChildren() as Enemy[]) {
        if (e.isBoss && Phaser.Geom.Rectangle.Contains(this.arena.rect, e.x, e.y - 10)) this.arena.boss = e as Enemy & { mode: string };
      }
      const cp = this.run.checkpoint?.levelId === this.def.id ? this.run.checkpoint : undefined;
      if (cp?.bossBeaten && this.arena.boss) {
        // already beaten this visit: the arena stays open and the boss stays gone
        this.arena.done = true;
        this.arena.boss.destroy();
        this.arena.boss = undefined;
      } else if (cp?.bossHp !== undefined && this.arena.boss) {
        // back from a mid-fight checkpoint: the boss picks up where the fight was
        this.arena.boss.hp = cp.bossHp;
        this.arena.resumed = true;
      }
      // the camera rests here for the whole fight: keep the far sky's mirror line out of view
      this.parallax.frameFarAt(Phaser.Math.Clamp(this.arena.rect.centerX - CONFIG.WIDTH / 2, 0, this.level.widthPx - CONFIG.WIDTH));
    }
    // the checkpoint he already touched stays lit
    if (this.run.checkpoint?.levelId === this.def.id) {
      for (const c of this.checkpoints.getChildren() as Checkpoint[]) {
        if (Math.abs(c.x - this.run.checkpoint.x) < 2) {
          c.activated = true;
          c.setFrame('checkpoint_on');
        }
      }
    }
  }

  // --- fixed step -----------------------------------------------------------------------

  private fixedStep(dtMs: number): void {
    this.input_.update();
    if (this.ending) return;
    if (!this.review && this.input_.justPressed('start') && this.player.fsm !== 'Dead') {
      this.pauseGame();
      return;
    }
    this.timeMs += dtMs;
    if (this.speedrun) {
      Save.addRunTime(dtMs);
      this.runFlushMs += dtMs;
      if (this.runFlushMs >= 5000) {
        this.runFlushMs = 0;
        Save.commit();
      }
    }
    this.tickHints();
    this.hudTick += dtMs;
    if (this.hudTick >= 250) {
      this.hudTick = 0;
      this.pushHud();
    }

    // hazards under the feet
    const hz = this.level.hazards;
    if (hz && this.player.grounded) {
      const t = hz.getTileAtWorldXY(this.player.x, this.player.body.bottom - 2);
      this.player.inPothole = t?.properties?.hazard === 'pothole';
    } else this.player.inPothole = false;

    this.updateSurfaces();
    const padUnder = this.padUnderFeet();
    // last step's ride along a moving platform (or the wind) isn't his own momentum. If a wall
    // stopped him, it soaked up the ride too: taking the ride off again would leave a push away
    // from the wall he never made (running on the spot while the wind pins him), so he keeps his
    // own speed, minus whatever of it went into the wall.
    const carry = this.player.carryVx;
    const pbv = this.player.body;
    const walled = carry !== 0 && pbv.velocity.x * carry <= 0 && (carry < 0 ? pbv.blocked.left : pbv.blocked.right);
    if (walled) pbv.velocity.x = carry < 0 ? Math.max(0, this.player.ownVx) : Math.min(0, this.player.ownVx);
    else pbv.velocity.x -= carry;
    this.player.carryVx = 0;
    this.player.fixedUpdate(this.input_, dtMs);
    // jumping off a bounce pad you're standing on is the big launch (sprint-jump off the scooter)
    if (padUnder && this.input_.justPressed('jump') && this.player.body.velocity.y < 0) {
      this.player.launch(padUnder.big, true);
      AudioManager.sfx('boing');
    }
    if (this.player.fsm !== 'Dead' && this.player.body.top > this.level.heightPx + 40) this.player.die();

    const ctx = this.enemyContext(dtMs);
    for (const e of this.enemies.getChildren() as Enemy[]) e.fixedUpdate(ctx);
    this.updateMovers(dtMs);
    this.updateGusts(dtMs);
    this.updateWind();
    this.updateTilt(dtMs);
    this.updateLatteCrows();
    this.updateRainbows();
    this.updatePig(dtMs);
    for (const g of this.geysers) g.fixedUpdate(dtMs, this.player);
    this.updateRain(dtMs);
    this.updateScroll(dtMs);
    for (const rd of this.riders) {
      if (!rd.img.active) continue;
      rd.img.x = rd.ride.body.center.x + rd.dx;
      rd.img.y = rd.ride.body.top + rd.dy;
      const body = (rd.img as unknown as { body?: Phaser.Physics.Arcade.Body }).body;
      body?.reset(rd.img.x, rd.img.y);
    }
    this.flock?.fixedUpdate(this.player, dtMs, this.ending);
    // gum wall: pressing into it while falling turns the fall into a slow slide
    if (this.player.wallSlide && this.player.body.velocity.y > CONFIG.GUM_SLIDE_SPEED) this.player.body.setVelocityY(CONFIG.GUM_SLIDE_SPEED);
    for (const ss of this.seesaws) ss.fixedUpdate(dtMs);
    this.updateWater();
    this.updateArena();
    this.updateFlashes(dtMs);
    for (const u of this.powerups.getChildren() as PowerUp[]) u.fixedUpdate();
    for (const d of this.raindrops.getChildren() as RainDrop[]) d.fixedUpdate(dtMs);

    if (this.player.fsm !== 'Dead') this.checkZones();
    this.updateDust(dtMs);
    this.player.lastVy = this.player.body.velocity.y;
    if (this.player.lastGrounded && this.player.body.enable && !this.waterAt(this.player.x)) this.lastSafe = { x: this.player.x, y: this.player.y };
    if (this.review && !this.scroll) this.reviewCamera(false);

    // Phaser only resets blocked/touching in the first sub-step of a frame. Without this, catch-up
    // sub-steps on a slow frame skip tile separation and bodies sink through floors.
    for (const body of this.physics.world.bodies.entries) body.resetFlags();
  }

  private checkZones(): void {
    const pb = this.player.body;
    const prect = new Phaser.Geom.Rectangle(pb.x, pb.y, pb.width, pb.height);
    for (const z of this.zones) {
      if (!Phaser.Geom.Intersects.RectangleToRectangle(prect, z.rect)) continue;
      if (z.kind === 'exit') {
        this.levelClear(getProp(z.obj, 'vehicle', 'bus'), z.rect.bottom);
        return;
      }
      if (z.kind === 'door' && this.input_.justPressed('down') && this.player.grounded) {
        this.enterDoor(getProp(z.obj, 'target', 'start'));
        return;
      }
      if (z.kind === 'drain' && this.input_.get('down') && this.player.grounded) {
        this.enterDrain(getProp(z.obj, 'targetLevel', this.def.parent ?? this.def.id), getProp(z.obj, 'targetSpawn', 'start'));
        return;
      }
    }
  }

  override update(): void {
    if (this.blocked) return;
    const cam = this.cameras.main;
    this.parallax.update(cam);
    // look-ahead in the facing direction that opens up with speed (more screen ahead at a sprint);
    // lerped so flipping never jitters the camera. A long fall eases the view down a little.
    const pv = this.player.body.velocity;
    const speed = Math.min(1, Math.abs(pv.x) / CONFIG.RUN_MAX);
    const target = -CONFIG.CAMERA.LOOKAHEAD * (0.6 + 0.9 * speed) * this.player.facing;
    cam.followOffset.x = Phaser.Math.Linear(cam.followOffset.x, target, CONFIG.CAMERA.LOOKAHEAD_LERP);
    const fallTarget = pv.y > 700 ? 40 - Math.min(70, (pv.y - 700) * 0.2) : 40;
    cam.followOffset.y = Phaser.Math.Linear(cam.followOffset.y, fallTarget, 0.04);
    if (this.debugText) {
      this.debugText.setVisible(this.debugOn);
      if (this.debugOn) this.debugText.setText(`${this.player.debugInfo()} | ${this.def.id} t=${(this.timeMs / 1000).toFixed(1)}s bodies=${this.physics.world.bodies.size}`);
    }
  }


  // --- 1-2 / 1-3 mechanisms ------------------------------------------------------------------

  private enemyContext(dtMs: number): EnemyContext {
    return {
      player: this.player,
      // scroll + half a screen, not midPoint: midPoint only updates when a frame renders
      cameraCenterX: this.cameras.main.scrollX + CONFIG.WIDTH / 2,
      worldHeight: this.level.heightPx,
      dtMs,
      solidAt: (x, y) => this.solidAt(x, y),
      puff: (x, y) => this.puff(x, y),
      others: () => this.enemies.getChildren() as Enemy[],
      slime: (x, y) => this.dropSlime(x, y),
      dropGeoduck: (index, x, y) => {
        if (!this.run.geoducksFound[index]) this.geoducks.add(new Geoduck(this, x, y, index));
      },
      bossDefeated: (boss) => this.bossDefeated(boss),
      addSolid: (obj) => {
        this.playerSolids.add(obj);
        const b = obj.body as Phaser.Physics.Arcade.Body;
        b.setAllowGravity(false);
        b.setImmovable(true);
      },
      setWind: (vx) => {
        this.wind = vx;
      },
      breakPillar: (x) => this.breakPillar(x),
      stealLattes: (l, t, r, b) => {
        for (const lt of this.lattes.getChildren() as Latte[]) {
          if (lt.x > l && lt.x < r && lt.y > t && lt.y < b) {
            this.puff(lt.x, lt.y);
            lt.destroy();
            if (Math.abs(lt.x - this.cameras.main.midPoint.x) < CONFIG.WIDTH / 2) AudioManager.sfx('caw');
          }
        }
      },
      shake: (ms, intensity) => {
        // capped so stacked slams never smear the screen
        if (!Save.get().options.reduceMotion) this.cameras.main.shake(Math.min(ms, 400), Math.min(intensity, 0.01));
      },
    };
  }

  /** Canal / Sound water: drawn in front of Jimothy, deadly below the foam line. */
  private spawnWater(x: number, y: number, w: number, h: number, style: string): void {
    const key = style === 'dusk' ? 'bg:water_dusk' : 'bg:water';
    if (this.textures.exists(key)) {
      const ts = this.add.tileSprite(x, y, w, Math.max(h, 64), key).setOrigin(0, 0).setDepth(12).setAlpha(0.94);
      ts.tilePositionX = x * 0.5;
      this.tweens.add({ targets: ts, y: y + 4, duration: 1600, yoyo: true, repeat: -1, ease: 'Sine.inOut' });
    }
    this.waters.push({ rect: new Phaser.Geom.Rectangle(x, y, w, h) });
  }

  private waterAt(x: number): Water | undefined {
    return this.waters.find((wt) => x >= wt.rect.left && x <= wt.rect.right);
  }

  private splash(x: number, y: number): void {
    AudioManager.sfx('splash');
    for (const dx of [-18, 0, 18]) {
      const d = this.add.image(x + dx, y, 'blocks', 'raindrop').setDepth(13).setScale(1.4);
      this.tweens.add({ targets: d, y: y - 50 - Math.abs(dx), x: x + dx * 2.5, alpha: 0, duration: 420, ease: 'Quad.out', onComplete: () => d.destroy() });
    }
  }

  /** Leaping salmon: hides under the water, leaps, holds 1.2 s as a platform, drops back. */
  private spawnSalmon(x: number, top: number, rest: number, phaseMs: number, dir: number): void {
    const S = CONFIG.SALMON;
    const legs: MoverLeg[] = [
      { to: 0, ms: S.UNDER_MS },
      { to: 1, ms: S.RISE_MS, ease: easeOut },
      { to: 1, ms: S.HOLD_MS },
      { to: 0, ms: S.FALL_MS, ease: easeIn },
    ];
    const fish = new Mover(this, x, top - 14, rest, 'salmon', legs, phaseMs);
    fish.setDepth(7).setFlipX(dir < 0);
    this.moverGroup.add(fish);
    fish.body.setImmovable(true);
    fish.body.setAllowGravity(false);
    fish.body.setSize(108, 20, false).setOffset((fish.width - 108) / 2, 14);
    fish.body.checkCollision.down = false;
    fish.body.checkCollision.left = false;
    fish.body.checkCollision.right = false;
    fish.onLeg = (_leg, i) => {
      const surface = this.waterAt(x)?.rect.y ?? rest;
      const near = Math.abs(x - this.cameras.main.midPoint.x) < CONFIG.WIDTH;
      if (i === 1 && near) this.splash(x, surface);
      if (i === 0 && near) this.puff(x, surface);
    };
    this.movers.push(fish);
  }

  /** Ballard Locks gate: rises out of its slot to block the quay, sinks to let you pass. */
  private spawnLockGate(x: number, top: number, w: number, h: number, travelTiles: number, phaseMs: number): void {
    const G = CONFIG.LOCKGATE;
    const legs: MoverLeg[] = [
      { to: 1, ms: G.UP_MS },
      { to: 0, ms: G.MOVE_MS, ease: easeInOut },
      { to: 0, ms: G.DOWN_MS },
      { to: 1, ms: G.MOVE_MS, ease: easeInOut },
    ];
    const gate = new Mover(this, x, top, top + travelTiles * CONFIG.TILE, 'lockgate', legs, phaseMs);
    gate.setDisplaySize(w, h).setDepth(3);
    this.moverGroup.add(gate);
    gate.body.setImmovable(true);
    gate.body.setAllowGravity(false);
    gate.onLeg = (_leg, i) => {
      if ((i === 1 || i === 3) && Math.abs(x - this.cameras.main.midPoint.x) < CONFIG.WIDTH) AudioManager.sfx('brick');
    };
    this.movers.push(gate);
    this.gates.push(gate);
  }

  private updateMovers(dtMs: number): void {
    const pb = this.player.body;
    const alive = this.player.fsm !== 'Dead' && pb.enable;
    for (const m of this.movers) {
      m.fixedUpdate(dtMs);
      const mb = m.body;
      const across = pb.right > mb.left + 4 && pb.left < mb.right - 4;
      // Rising: carry whoever stands on top. A fast salmon or gate can otherwise outrun Arcade's
      // separation and slide straight through Jimothy (or fling him on the way).
      if (!mb.enable) continue;
      if (alive && across && mb.velocity.y < 0 && pb.velocity.y >= mb.velocity.y - 40 && pb.bottom >= mb.top - 10 && pb.top < mb.top + Math.max(28, mb.height / 2)) {
        pb.y = mb.top - pb.height;
        pb.velocity.y = mb.velocity.y;
      }
      // Standing on something that moves sideways (thrown salmon, gondolas, the monorail): ride
      // along. Added as velocity, not position, so Arcade sees him moving and the gantries and
      // the museum wall on 3-2 really do shove him; it comes off again before his next step.
      if (alive && across && mb.velocity.x !== 0 && Math.abs(pb.bottom - mb.top) <= 6 && pb.velocity.y >= mb.velocity.y - 40 && this.player.carryVx === 0) {
        this.player.carryVx = mb.velocity.x;
        pb.velocity.x += mb.velocity.x;
      }
      if (!(m instanceof Mover) || !this.gates.includes(m) || mb.velocity.y <= 0) continue;
      // a sinking gate never squashes Jimothy: it waits while he's underneath it
      const gb = m.body;
      const under = pb.right > gb.left + 4 && pb.left < gb.right - 4 && pb.top >= gb.bottom - 8 && pb.top < gb.bottom + 40;
      if (under) {
        m.holdMs = 120;
        gb.setVelocityY(0);
      }
    }
  }

  // --- World 2 mechanisms ---------------------------------------------------------------------

  /** Dahlia bucket or tipped e-scooter: land on it to bounce; hold jump for the big one. */
  private spawnPad(x: number, bottom: number, style: string): void {
    const frame = atlasWith(this, style) ? style : 'dahlia';
    const img = this.padGroup.create(x, bottom, atlasWith(this, frame) ?? 'blocks', frame) as Phaser.Physics.Arcade.Image;
    img.setOrigin(0.5, 1).setDepth(5).refreshBody();
    const b = img.body as Phaser.Physics.Arcade.StaticBody;
    const h = 20;
    // the bouncy surface: the dahlia heads, the scooter deck, the top of a market canopy
    const surface = style === 'dahlia' ? 0.18 : style.startsWith('canopy') || style.startsWith('bubbletea') ? 0.06 : 0.35;
    // a bubble tea's whole lid is bouncy (it's narrow and up high: no need to land dead centre)
    const wide = style.startsWith('bubbletea') ? 1.1 : 0.8;
    b.setSize(img.width * wide, h, false).setOffset(img.width * (1 - wide) / 2, img.height * surface);
    b.checkCollision.down = false;
    b.checkCollision.left = false;
    b.checkCollision.right = false;
    const scooter = frame === 'scooter_pad';
    // a giant bubble tea bounces like a market canopy
    const canopy = frame.startsWith('canopy') || frame.startsWith('bubbletea');
    this.pads.push({
      img,
      big: scooter ? CONFIG.BOUNCE.SCOOTER : canopy ? CONFIG.BOUNCE.CANOPY : CONFIG.BOUNCE.DAHLIA,
      soft: scooter ? CONFIG.BOUNCE.SCOOTER_SOFT : canopy ? CONFIG.BOUNCE.CANOPY_SOFT : CONFIG.BOUNCE.DAHLIA_SOFT,
    });
  }

  private padUnderFeet(): Pad | undefined {
    const pb = this.player.body;
    if (!this.player.lastGrounded) return undefined;
    return this.pads.find((q) => {
      const b = q.img.body as Phaser.Physics.Arcade.StaticBody;
      return pb.right > b.left && pb.left < b.right && pb.bottom >= b.top - 4 && pb.bottom <= q.img.y + 2;
    });
  }

  private landOnPad(img: Phaser.Physics.Arcade.Image): void {
    const p = this.player;
    if (!p.body.touching.down || p.lastVy < CONFIG.BOUNCE.MIN_LAND_VY) return;
    const pad = this.pads.find((q) => q.img === img);
    if (!pad) return;
    const held = this.input_.get('jump');
    p.launch(held ? pad.big : pad.soft, held);
    AudioManager.sfx('boing');
    Haptics.pulse('stomp');
    this.tweens.add({ targets: img, scaleY: 0.82, scaleX: 1.08, duration: 90, yoyo: true, ease: 'Quad.out' });
  }

  // --- World 4 mechanisms ---------------------------------------------------------------------

  /**
   * A Solstice cyclist: pedals from x0 to x1 along the street, then loops back off-screen. You
   * can ride on their shoulders for the whole run (Geoduck #1 in 4-1 rides with one of them).
   */
  private spawnCyclist(x0: number, x1: number, bottom: number, phaseMs: number, speed: number, style: string, carryGeoduck: number): void {
    const frame = `cyclist_${style}`;
    if (!atlasWith(this, frame)) return;
    const f = this.textures.getFrame('fremont', frame);
    const rideMs = ((x1 - x0) / speed) * 1000;
    const pauseMs = 1400;
    const top = bottom - f.realHeight;
    const path = (t: number) => {
      const u = ((t % (rideMs + pauseMs)) + rideMs + pauseMs) % (rideMs + pauseMs);
      if (u > rideMs) return { x: x0, y: top, visible: false };
      return { x: x0 + (u / rideMs) * (x1 - x0), y: top, visible: true, dir: 1 };
    };
    const bike = new PathMover(this, frame, path, phaseMs, f.realWidth * 0.42, 18, 6, 'fremont');
    bike.setDepth(7);
    this.moverGroup.add(bike);
    bike.body.setAllowGravity(false);
    bike.body.setImmovable(true);
    this.movers.push(bike);
    if (carryGeoduck >= 0 && !this.run.geoducksFound[carryGeoduck]) {
      const d = new Geoduck(this, x0, top - 30, carryGeoduck);
      this.geoducks.add(d);
      this.riders.push({ img: d, ride: bike, dx: 0, dy: -30 });
    }
  }

  /** The troll's slam brings down the stone pillar nearest him (4-BOSS phase 2). */
  private breakPillar(x: number): void {
    if (this.pillars.length === 0) return;
    let best = this.pillars[0];
    for (const p of this.pillars) if (Math.abs(p.centerX - x) < Math.abs(best.centerX - x)) best = p;
    this.pillars = this.pillars.filter((p) => p !== best);
    const T = CONFIG.TILE;
    for (let ty = Math.floor(best.top / T); ty < Math.ceil(best.bottom / T); ty++) {
      for (let tx = Math.floor(best.left / T); tx < Math.ceil(best.right / T); tx++) {
        this.level.ground.removeTileAt(tx, ty);
        this.level.oneway?.removeTileAt(tx, ty);
        this.puff(tx * T + T / 2, ty * T + T / 2);
      }
    }
    AudioManager.sfx('brick');
  }

  /** Wind pushes like a moving platform: added as velocity and taken off again next step. */
  private updateWind(): void {
    const pb = this.player.body;
    if (this.wind !== 0 && this.player.fsm !== 'Dead' && pb.enable && this.player.carryVx === 0) {
      this.player.carryVx = this.wind;
      pb.velocity.x += this.wind;
    }
    if (this.gusts) {
      // sea spray instead of dandelion seeds, streaking the way the wind blows
      const sign = this.wind > 0 ? '1' : '-1';
      if (this.wind !== 0 && !this.spray[sign]) {
        const dir = this.wind > 0 ? 1 : -1;
        this.spray[sign] = this.add.particles(0, 0, 'fx:drop', {
          x: dir > 0 ? -40 : CONFIG.WIDTH + 40, y: { min: 0, max: CONFIG.HEIGHT }, lifespan: 1800,
          speedX: { min: 700 * dir, max: 1000 * dir }, speedY: { min: -40, max: 40 }, angle: 0, rotate: 90,
          scaleY: { min: 2, max: 4 }, alpha: { start: 0.7, end: 0 }, frequency: 30,
        }).setScrollFactor(0).setDepth(39);
      }
      for (const k of ['1', '-1'] as const) if (this.spray[k]) this.spray[k]!.emitting = this.wind !== 0 && k === sign;
      return;
    }
    if (this.wind !== 0 && !this.windSeeds && this.textures.exists('fremont')) {
      this.windSeeds = this.add.particles(0, 0, 'fremont', {
        frame: 'dandelions', x: CONFIG.WIDTH + 40, y: { min: 0, max: CONFIG.HEIGHT }, lifespan: 2600,
        speedX: { min: -520, max: -380 }, speedY: { min: -30, max: 30 }, scale: { min: 0.08, max: 0.16 },
        rotate: { min: 0, max: 360 }, alpha: 0.8, frequency: 70,
      }).setScrollFactor(0).setDepth(39);
    }
    this.windSeeds?.setVisible(this.wind !== 0);
    if (this.windSeeds) this.windSeeds.emitting = this.wind !== 0;
  }

  /**
   * 5-1 wind gusts: every period a gust is telegraphed (spray at the screen edge, a whoosh) for
   * warnMs, then pushes for pushMs. They alternate: headwind, tailwind, headwind…
   */
  private updateGusts(dtMs: number): void {
    const g = this.gusts;
    if (!g) return;
    g.t += dtMs;
    const n = Math.floor(g.t / g.periodMs);
    const u = g.t - n * g.periodMs;
    const dir = n % 2 === 0 ? -1 : 1;
    const pushFrom = g.periodMs - g.pushMs;
    if (u >= pushFrom - g.warnMs && g.warned !== n) {
      g.warned = n;
      AudioManager.sfx('gust');
      // the telegraph: a few puffs of spray where it's coming from
      const cam = this.cameras.main;
      const edge = dir < 0 ? cam.scrollX + CONFIG.WIDTH - 60 : cam.scrollX + 60;
      for (let i = 0; i < 4; i++) this.time.delayedCall(i * 180, () => this.splash(edge - dir * i * 40, cam.scrollY + CONFIG.HEIGHT - 120 - i * 30));
    }
    this.wind = u >= pushFrom ? dir * g.vx : 0;
  }

  /** 5-1: the deck rolls ±tiltDeg on a 5 s swell (camera only; reduce-motion turns it off). */
  private updateTilt(dtMs: number): void {
    if (!this.tiltDeg) return;
    this.tiltMs += dtMs;
    const a = Math.sin((this.tiltMs / 5000) * Math.PI * 2) * Phaser.Math.DegToRad(this.tiltDeg);
    // zoom in just enough that the rotated view never shows past the level's edges
    this.cameras.main.setRotation(a).setZoom(1 + Math.abs(Math.sin(Phaser.Math.DegToRad(this.tiltDeg))) * 1.9);
  }

  /**
   * The rainbow crosswalk: a Flannel strip. While Jimothy is on it the Flannel never runs out
   * (plough through everything); step off and it fades a moment later.
   */
  private updateRainbows(): void {
    const p = this.player;
    for (const rb of this.rainbows) {
      const inside = p.fsm !== 'Dead' && Phaser.Geom.Rectangle.Contains(rb.rect, p.x, p.body.bottom - 4);
      if (inside) {
        if (!rb.inside && p.flannelMs <= 0) {
          AudioManager.sfx('flannel');
          this.onFlannel(true);
          this.toast('Rainbow crosswalk!');
        }
        p.flannelMs = Math.max(p.flannelMs, 700);
      }
      rb.inside = inside;
    }
  }

  /** 5-2: a friendly crow flaps over when Jimothy gets close and drops three lattes ahead of him. */
  private updateLatteCrows(): void {
    for (const c of this.latteCrows) {
      if (c.done || this.player.x < c.x - 7 * CONFIG.TILE) continue;
      c.done = true;
      const cam = this.cameras.main;
      const crow = this.add.image(cam.scrollX + CONFIG.WIDTH + 60, c.y, 'enemies', 'crow_fly').setDepth(12).setFlipX(true);
      AudioManager.sfx('caw');
      this.tweens.add({ targets: crow, y: c.y - 14, duration: 180, yoyo: true, repeat: -1, ease: 'Sine.inOut' });
      this.tweens.add({ targets: crow, x: cam.scrollX - 80, duration: 3200, ease: 'Linear', onComplete: () => crow.destroy() });
      for (let i = 0; i < 3; i++) {
        const tx = c.x + (i - 1) * CONFIG.TILE;
        this.time.delayedCall(260 + i * 180, () => {
          // falls from wherever the crow is, lands as a real latte just above the path
          const drop = this.add.image(crow.x, crow.y + 20, 'items', 'latte').setDepth(3);
          this.tweens.add({
            targets: drop, x: tx, y: c.ground - 30, duration: 520, ease: 'Bounce.out',
            onComplete: () => {
              drop.destroy();
              this.lattes.add(new Latte(this, tx, c.ground - 30));
            },
          });
        });
      }
    }
  }

  /**
   * 5-1: an orca surfaces at x0 with a splash, swims to x1 with its back just above the water
   * (stand on it), then dives. Geoduck #2 rides the long one.
   */
  private spawnOrca(x0: number, x1: number, surface: number, phaseMs: number, swimMs: number, waitMs: number, carryGeoduck: number): void {
    if (!atlasWith(this, 'orca_back')) return;
    const f = this.textures.getFrame('ferry', 'orca_back');
    const backTop = Math.round(f.realHeight * 0.4);
    const topY = surface - backTop - 6;
    const cycle = waitMs + swimMs;
    const path = (t: number) => {
      const u = ((t % cycle) + cycle) % cycle;
      if (u < waitMs) return { x: x0, y: topY + 60, visible: false };
      const s = (u - waitMs) / swimMs;
      const rise = s < 0.08 ? (1 - s / 0.08) * 40 : s > 0.94 ? ((s - 0.94) / 0.06) * 40 : 0;
      return { x: x0 + (x1 - x0) * s, y: topY + rise + Math.sin(s * Math.PI * 6) * 3, visible: true, dir: 1 };
    };
    const orca = new PathMover(this, 'orca_back', path, phaseMs, f.realWidth * 0.62, 18, backTop, 'ferry');
    orca.setDepth(11);
    this.moverGroup.add(orca);
    orca.body.setAllowGravity(false);
    orca.body.setImmovable(true);
    orca.onShow = (visible, p) => {
      if (Math.abs(p.x - this.cameras.main.midPoint.x) > CONFIG.WIDTH) return;
      this.splash(p.x, surface);
      if (visible) AudioManager.sfx('splash');
    };
    this.movers.push(orca);
    if (carryGeoduck >= 0 && !this.run.geoducksFound[carryGeoduck]) {
      const d = new Geoduck(this, x0, topY - 30, carryGeoduck);
      this.geoducks.add(d);
      this.riders.push({ img: d, ride: orca, dx: 0, dy: -30 });
    }
  }

  /** 5-1: a cargo crate (one-way top) that slides a tile or so each way as the deck rolls. */
  private spawnCrate(x: number, top: number, slideTiles: number, periodMs: number, phaseMs: number): void {
    if (!atlasWith(this, 'crate')) return;
    const f = this.textures.getFrame('ferry', 'crate');
    const path = (t: number) => ({ x: x + Math.sin((t / periodMs) * Math.PI * 2) * slideTiles * CONFIG.TILE, y: top, visible: true });
    const crate = new PathMover(this, 'crate', path, phaseMs, f.realWidth - 6, 18, 2, 'ferry');
    crate.setDepth(6);
    this.moverGroup.add(crate);
    crate.body.setAllowGravity(false);
    crate.body.setImmovable(true);
    this.movers.push(crate);
  }

  /** The brass pig: stand on it for 3 s and it oinks out 10 lattes. */
  private spawnPig(x: number, bottom: number): void {
    const img = this.statics.create(x, bottom, 'blocks', 'pig') as Phaser.Physics.Arcade.Image;
    img.setOrigin(0.5, 1).setDepth(5).refreshBody();
    const b = img.body as Phaser.Physics.Arcade.StaticBody;
    b.setSize(img.width * 0.78, img.height * 0.62, false).setOffset(img.width * 0.1, img.height * 0.38);
    this.pig = { img, standMs: 0, done: false };
  }

  private updatePig(dtMs: number): void {
    const pig = this.pig;
    if (!pig || pig.done) return;
    const pb = this.player.body;
    const top = (pig.img.body as Phaser.Physics.Arcade.StaticBody).top;
    const on = this.player.lastGrounded && Math.abs(pb.bottom - top) < 6 && pb.right > pig.img.x - pig.img.width / 2 && pb.left < pig.img.x + pig.img.width / 2;
    pig.standMs = on ? pig.standMs + dtMs : 0;
    if (pig.standMs < CONFIG.PIG.STAND_MS) return;
    pig.done = true;
    AudioManager.sfx('oink');
    this.tweens.add({ targets: pig.img, scaleX: 1.06, scaleY: 0.94, duration: 110, yoyo: true, repeat: 2 });
    // ten lattes arc out of its mouth and land in a row to the right
    const mouthX = pig.img.x + pig.img.width * 0.42;
    const mouthY = top + 20;
    for (let i = 0; i < CONFIG.PIG.LATTES; i++) {
      const tx = mouthX + 60 + i * 44;
      const ty = top + pig.img.height * 0.62 - 40;
      const l = new Latte(this, mouthX, mouthY);
      this.lattes.add(l);
      this.tweens.addCounter({
        from: 0, to: 1, duration: 500 + i * 60,
        onUpdate: (tw) => {
          if (!l.active) return;
          const u = tw.getValue() ?? 1;
          l.setPosition(mouthX + (tx - mouthX) * u, mouthY + (ty - mouthY) * u - 140 * 4 * u * (1 - u));
          (l.body as Phaser.Physics.Arcade.Body | null)?.reset(l.x, l.y);
        },
      });
    }
  }

  /** Two fishmongers lob a salmon back and forth; ride it across. */
  private spawnSalmonThrow(ax: number, bx: number, bottom: number, apexPx: number, phaseMs: number): void {
    const S = CONFIG.SALMON_THROW;
    const handY = bottom - 150 + 30;
    const left = this.add.image(ax, bottom, 'blocks', 'fishmonger_throw').setOrigin(0.5, 1).setDepth(3);
    const right = this.add.image(bx, bottom, 'blocks', 'fishmonger_catch').setOrigin(0.5, 1).setDepth(3).setFlipX(true);
    const fish = new PathMover(this, 'salmon', throwPath(ax + 40, bx - 40, handY, apexPx, S.FLY_MS, S.HOLD_MS), phaseMs, 108, 20, 14);
    fish.setDepth(7);
    fish.onShow = (visible, p) => {
      // whoever is about to throw takes the throwing pose
      const thrower = p.x < (ax + bx) / 2 ? left : right;
      const catcher = thrower === left ? right : left;
      if (visible) {
        thrower.setFrame('fishmonger_throw');
        catcher.setFrame('fishmonger_catch');
        if (Math.abs(p.x - this.cameras.main.midPoint.x) < CONFIG.WIDTH) AudioManager.sfx('whoosh');
      }
    };
    this.moverGroup.add(fish);
    fish.body.setAllowGravity(false);
    fish.body.setImmovable(true);
    this.movers.push(fish);
  }

  /** The Great Wheel: gondola roofs are platforms going round. */
  private spawnWheel(cx: number, cy: number, r: number, count: number, carryGeoduck: number): void {
    if (this.textures.get('props').has('wheel')) {
      const w = this.add.image(cx, cy, 'props', 'wheel').setDepth(1);
      // the art's hub sits ~41% down its height
      const scale = (r * 2.3) / w.width;
      w.setScale(scale).setOrigin(0.5, 0.41).setPosition(cx, cy);
    }
    for (let i = 0; i < count; i++) {
      const g = new PathMover(this, 'gondola', wheelPath(cx, cy, r, CONFIG.WHEEL_PERIOD_MS, (i / count) * Math.PI * 2), 0, 84, 16, 2);
      g.setDepth(4);
      this.moverGroup.add(g);
      g.body.setAllowGravity(false);
      g.body.setImmovable(true);
      this.movers.push(g);
      if (i === 0 && carryGeoduck >= 0 && !this.run.geoducksFound[carryGeoduck]) {
        const d = new Geoduck(this, g.x, g.y - 30, carryGeoduck);
        this.geoducks.add(d);
        this.riders.push({ img: d, ride: g, dx: 0, dy: -30 });
      }
    }
  }

  /** FlockHost: a gull peels off the flock and swoops ahead, faster than you run. */
  spawnSwooper(x: number, y: number): void {
    const gull = new Seagull(this, x, y, { properties: { swoop: true, dir: 1, speedMul: CONFIG.FLOCK.SWOOP_SPEED_MUL } });
    this.enemies.add(gull);
  }

  /** FlockHost: caught — the flock takes the power-up (or a latte tax when he has none). */
  flockCaught(): void {
    AudioManager.sfx('squawk');
    if (this.player.stripPower('bird')) {
      this.toast('SQUAWK!');
      return;
    }
    const lost = Math.min(this.run.lattes, CONFIG.FLOCK.LATTE_TAX);
    this.run.lattes -= lost;
    this.player.knockback(1, 380, 'bird');
    this.toast(lost > 0 ? `-${lost} ☕` : 'SQUAWK!');
    this.pushHud();
  }

  /** FlockHost: piers are safe — the flock hovers while you're out on one. */
  onPier(x: number): boolean {
    const y = this.player.y;
    return this.zones.some((z) => z.kind === 'pier' && x >= z.rect.left && x <= z.rect.right && y >= z.rect.top && y <= z.rect.bottom + 4);
  }

  private enterDoor(target: string): void {
    const spot = this.level.spawns.get(target);
    if (!spot || this.ending) return;
    this.ending = true;
    this.beat('door', 'Through the door');
    AudioManager.sfx('drain');
    this.player.body.setVelocity(0, 0);
    this.cameras.main.fadeOut(300, 0, 0, 0);
    this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
      this.teleport(spot.x, spot.y);
      if (this.review) this.reviewCamera(true);
      this.cameras.main.fadeIn(300, 0, 0, 0);
      this.ending = false;
    });
  }

  private touchBonfire(f: Phaser.Physics.Arcade.Image): void {
    const p = this.player;
    if (p.fsm === 'Dead' || p.invulnerable) return;
    if (p.hurt()) p.knockback(p.x < f.x ? -1 : 1, CONFIG.BONFIRE_KNOCKBACK);
  }

  private dropSlime(x: number, feetY: number): void {
    if (!this.textures.get('blocks').has('slime')) return;
    const img = this.add.image(x, feetY + 2, 'blocks', 'slime').setOrigin(0.5, 1).setDepth(6).setAlpha(0.85).setScale(0.8, 0.7);
    this.slimes.push({ img, x, y: feetY, bornMs: this.timeMs });
    if (this.slimes.length > CONFIG.SLIME.MAX) this.slimes.shift()?.img.destroy();
  }

  /** Slime, sand and potholes under Jimothy's feet set his friction for this step. */
  private updateSurfaces(): void {
    const p = this.player;
    // slime dries up
    while (this.slimes.length && this.timeMs - this.slimes[0].bornMs > CONFIG.SLIME.LIFE_MS) {
      const old = this.slimes.shift()!;
      const img = old.img;
      this.tweens.add({ targets: img, alpha: 0, duration: 400, onComplete: () => img.destroy() });
    }
    // the gum wall: falling while pushing into a sticky tile
    p.wallSlide = false;
    if (!p.lastGrounded && p.body.velocity.y > 0) {
      const dir = this.input_.axisX();
      const midY = p.body.center.y;
      const sideX = dir < 0 ? p.body.left - 3 : dir > 0 ? p.body.right + 3 : NaN;
      if (!Number.isNaN(sideX)) p.wallSlide = Boolean(this.level.ground.getTileAtWorldXY(sideX, midY)?.properties?.sticky);
    }
    if (!p.lastGrounded) {
      p.onSlime = false;
      p.onSand = false;
      p.onWet = false;
      return;
    }
    const feet = p.body.bottom;
    const hz = this.level.hazards?.getTileAtWorldXY(p.x, feet - 2);
    p.onSlime = hz?.properties?.hazard === 'gum' || this.slimes.some((sl) => Math.abs(sl.x - p.x) < 44 && Math.abs(sl.y - feet) < 12);
    const t = this.level.ground.getTileAtWorldXY(p.x, feet + 4);
    p.onSand = t?.properties?.surface === 'sand';
    p.onWet = t?.properties?.surface === 'wet';
  }

  private updateWater(): void {
    if (this.waters.length === 0) return;
    const p = this.player;
    if (p.fsm !== 'Dead') {
      const w = this.waterAt(p.x);
      if (w && p.body.bottom > w.rect.y + CONFIG.WATER_SINK_PX && p.body.top < w.rect.bottom) {
        this.splash(p.x, w.rect.y + 6);
        p.die();
      }
    }
    for (const e of this.enemies.getChildren() as Enemy[]) {
      if (!e.alive || !e.body?.enable) continue;
      const w = this.waterAt(e.x);
      if (w && e.body.bottom > w.rect.y + CONFIG.WATER_SINK_PX + 10 && e.body.allowGravity) {
        this.splash(e.x, w.rect.y + 6);
        e.destroy();
      }
    }
  }

  private updateArena(): void {
    const a = this.arena;
    if (!a || a.done || !a.boss?.alive) return;
    if (a.engaged) {
      // the line under the banner follows the fight: a new phase, or the Jacket won or lost
      if (this.bossTipNow(a.boss) !== a.tip) this.emitBoss(a.boss);
      return;
    }
    if (this.player.x > a.rect.x + CONFIG.TILE * 3 && this.player.fsm !== 'Dead') this.engageArena(a);
  }

  /** The HUD banner: the boss's name, a pip per stomp left, and how to win this phase. */
  private emitBoss(boss: Enemy): void {
    const tip = this.bossTipNow(boss);
    if (this.arena) this.arena.tip = tip;
    const state: BossState = { name: boss.bossName || 'BOSS', hp: boss.hp, max: boss.maxHp, tip };
    bus.emit(EV.HUD_BOSS, state);
  }

  /** The line for the banner right now: none while the boss card is showing it big. */
  private bossTipNow(boss: Enemy): string {
    if (this.timeMs < (this.arena?.tipFromMs ?? 0)) return '';
    return boss.bossTip(this.player.power === 'jacket');
  }

  private engageArena(a: Arena): void {
    a.engaged = true;
    const boss = a.boss;
    if (boss?.bossName) {
      // the first time this session the card also says how to win; after that the banner says it all fight
      const first = !bossCardTipShown.has(this.def.id);
      bossCardTipShown.add(this.def.id);
      this.bossCard(boss.bossName, first ? boss.bossTip(this.player.power === 'jacket') : '');
      // then it moves up under the banner as the card fades
      if (first) a.tipFromMs = this.timeMs + BOSS_CARD_TIP_MS;
    }
    this.beat('boss', `Boss: ${boss?.bossName.toLowerCase() ?? 'boss'}`);
    a.hitsAtStart = this.player.hitsTaken;
    const T = CONFIG.TILE;
    for (const wx of [a.rect.left, a.rect.right - T]) {
      const zone = this.add.zone(wx + T / 2, this.level.heightPx / 2, T, this.level.heightPx);
      this.walls.add(zone);
      a.walls.push(zone);
      // a driftwood barricade drops in where the wall is
      for (let i = 0; i < 3; i++) {
        const pile = this.add.image(wx + T / 2, this.groundYAt(wx + T / 2) - i * 80, 'blocks', 'logpile').setOrigin(0.5, 1).setDepth(6).setScale(0.82);
        pile.y -= 600;
        this.tweens.add({ targets: pile, y: pile.y + 600, duration: 380, delay: i * 90, ease: 'Bounce.out' });
        a.walls.push(pile);
      }
    }
    if (!Save.get().options.reduceMotion) this.cameras.main.shake(250, 0.006);
    AudioManager.music(boss?.bossMusic || 'goose');
    boss?.wake();
    if (boss) this.emitBoss(boss);
  }

  private groundYAt(x: number): number {
    for (let y = 0; y < this.level.heightPx; y += CONFIG.TILE) {
      const t = this.level.ground.getTileAtWorldXY(x, y + 1);
      if (t && t.collides) return y;
    }
    return this.level.heightPx;
  }

  private bossDefeated(boss: Enemy): void {
    const a = this.arena;
    bus.emit(EV.HUD_BOSS, null);
    this.beat('boss', `${boss.bossName.toLowerCase()} defeated`);
    this.toast(boss.bossToast || 'Boss down!');
    this.wind = 0;
    AudioManager.music(this.level.music);
    if (!a) return;
    a.done = true;
    for (const w of a.walls) {
      if (w instanceof Phaser.GameObjects.Zone) {
        this.walls.remove(w, true, true);
        continue;
      }
      this.tweens.add({ targets: w, alpha: 0, y: '+=40', duration: 500, onComplete: () => w.destroy() });
    }
    a.walls = [];
    // Loyalty Star drops where the goose stood
    this.powerups.add(new PowerUp(this, boss.x, boss.y - 60, 'star', false));
    // the third geoduck for a clean fight (the hidden arena block is the fallback)
    if (!a.resumed && this.player.hitsTaken === a.hitsAtStart && !this.run.geoducksFound[2]) {
      this.geoducks.add(new Geoduck(this, a.rect.centerX, a.rect.y + CONFIG.TILE * 6, 2));
      this.toast('Not a scratch!');
    }
    // a loss after this picks up on the far side of the fight, with the boss still beaten
    const x = a.rect.right - 2 * CONFIG.TILE;
    this.run.checkpoint = { levelId: this.def.id, x, y: this.groundYAt(x), bossBeaten: true };
  }

  /** Herschel's fans: camera flashes popping around the joke screen. */
  private updateFlashes(dtMs: number): void {
    for (const z of this.flashZones) {
      if (!Phaser.Geom.Rectangle.Contains(z.rect, this.player.x, this.player.y - 10)) continue;
      z.cooldownMs -= dtMs;
      if (z.cooldownMs > 0) continue;
      z.cooldownMs = CONFIG.CAMERA_FLASH_MS * Phaser.Math.FloatBetween(0.6, 1.4);
      const fx = Phaser.Math.Between(z.rect.left, z.rect.right);
      const fy = Phaser.Math.Between(z.rect.top, z.rect.bottom);
      const flash = this.add.image(fx, fy, 'blocks', 'sparkle').setDepth(13).setScale(0.3).setBlendMode(Phaser.BlendModes.ADD);
      this.tweens.add({ targets: flash, scale: 0.9, alpha: 0, duration: 260, onComplete: () => flash.destroy() });
    }
  }

  // --- World 3 mechanisms ---------------------------------------------------------------------

  /** A tourist's black umbrella: open (and solid from above) only while it rains. */
  private spawnUmbrella(x: number, top: number): void {
    const img = this.umbrellaGroup.create(x, top, 'blocks', 'umbrella') as Phaser.Physics.Arcade.Image;
    img.setOrigin(0.5, 0).setDepth(7).refreshBody();
    const b = img.body as Phaser.Physics.Arcade.StaticBody;
    b.setSize(img.width * 0.86, 18, false).setOffset(img.width * 0.07, 6);
    b.checkCollision.down = false;
    b.checkCollision.left = false;
    b.checkCollision.right = false;
    this.umbrellas.push({ img });
  }

  private startRain(): void {
    const layers: Phaser.GameObjects.Image[] = [];
    if (this.textures.exists('bg:rain')) {
      // two stacked copies scroll down; ADD blending drops the black out of the streaks
      for (let i = 0; i < 2; i++) {
        layers.push(this.add.image(0, -i * CONFIG.HEIGHT, 'bg:rain').setOrigin(0, 0).setScrollFactor(0).setDepth(39).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0));
      }
    }
    // start dry, so the first thing you see is the street, then the first shower
    this.rain = { t: CONFIG.RAIN.WET_MS, wet: true, layers };
    this.setWet(false, true);
  }

  private setWet(wet: boolean, instant = false): void {
    const r = this.rain;
    if (!r || r.wet === wet) return;
    r.wet = wet;
    const R = CONFIG.RAIN;
    this.tweens.add({ targets: r.layers, alpha: wet ? 0.55 : 0, duration: instant ? 0 : R.FADE_MS });
    for (const u of this.umbrellas) {
      const body = u.img.body as Phaser.Physics.Arcade.StaticBody;
      this.tweens.killTweensOf(u.img);
      u.img.setAngle(0);
      if (wet) {
        // locals don't use umbrellas: every one that pops open is a tourist's
        body.enable = true;
        u.img.setVisible(true).setScale(0.15, 1);
        this.tweens.add({ targets: u.img, scaleX: 1, duration: instant ? 0 : 220, ease: 'Back.out' });
      } else {
        body.enable = false;
        this.tweens.add({ targets: u.img, scaleX: 0.12, duration: instant ? 0 : 180, ease: 'Quad.in', onComplete: () => u.img.setVisible(false) });
      }
    }
  }

  private updateRain(dtMs: number): void {
    const r = this.rain;
    if (!r) return;
    const R = CONFIG.RAIN;
    r.t = (r.t + dtMs) % R.PERIOD_MS;
    const wet = r.t < R.WET_MS;
    if (wet !== r.wet) this.setWet(wet);
    // the umbrellas wobble just before they fold, so you know to get off
    if (wet && r.t > R.WET_MS - R.WARN_MS) {
      for (const u of this.umbrellas) u.img.setAngle(Math.sin(this.timeMs / 40) * 4);
    }
    for (const l of r.layers) {
      l.y += 26;
      if (l.y >= CONFIG.HEIGHT) l.y -= CONFIG.HEIGHT * 2;
    }
  }

  /**
   * The 3-2 monorail: a long train you ride on the roof. It keeps pace with the auto-scrolling
   * camera with its rear off-screen; from `revealAt` (camera x) it pulls ahead a little so the
   * rear window — and the geoduck riding there — comes into view; it eases to a stop at `stopAt`
   * (where its nose ends up).
   */
  private spawnMonorail(left: number, roofTop: number, stopAtPx: number, revealAtPx: number, carryGeoduck: number): void {
    const M = CONFIG.MONORAIL;
    const speed = this.def.autoScroll;
    const w = this.textures.getFrame('blocks', 'monorail').realWidth;
    const startNose = left + w;
    const revealMs = revealAtPx >= 0 ? (revealAtPx / speed) * 1000 : Infinity;
    const roofOffset = 14;
    const path = (t: number) => {
      const u = Phaser.Math.Clamp((t - revealMs) / M.CATCH_UP_MS, 0, 1);
      let nose = startNose + (speed * t) / 1000 + M.REVEAL_PX * easeInOut(u);
      // ease into the station instead of stopping dead
      const soft = stopAtPx - M.STOP_EASE_PX;
      if (stopAtPx > 0 && nose > soft) nose = soft + M.STOP_EASE_PX * (1 - Math.exp(-(nose - soft) / M.STOP_EASE_PX));
      return { x: nose - w / 2, y: roofTop - roofOffset, visible: true };
    };
    const car = new PathMover(this, 'monorail', path, 0, w - 24, 20, roofOffset);
    car.setDepth(7);
    this.moverGroup.add(car);
    car.body.setAllowGravity(false);
    car.body.setImmovable(true);
    this.movers.push(car);
    if (carryGeoduck >= 0 && !this.run.geoducksFound[carryGeoduck]) {
      const d = new Geoduck(this, left + 60, roofTop - 30, carryGeoduck);
      this.geoducks.add(d);
      this.riders.push({ img: d, ride: car, dx: -w / 2 + 60, dy: -30 });
    }
  }

  /** A signal gantry over the monorail track: duck under it (or jump over it). */
  private spawnGantry(r: Phaser.Geom.Rectangle): void {
    const zone = this.add.zone(r.centerX, r.centerY, r.width, r.height);
    this.walls.add(zone);
    if (this.textures.get('blocks').has('gantry')) {
      // the truss is the top ~60% of the art; the leg hangs down behind the train
      const img = this.add.image(r.centerX, r.y - 8, 'blocks', 'gantry').setOrigin(0.5, 0.08).setDepth(3);
      img.setScale((r.width * 1.25) / img.width);
    }
  }

  /** Auto-scroll: advance the camera, keep Jimothy on screen, and the left edge is a wall of death. */
  private updateScroll(dtMs: number): void {
    const sc = this.scroll;
    if (!sc || this.player.fsm === 'Dead') return;
    const A = CONFIG.AUTOSCROLL;
    sc.x = Math.min(sc.x + (sc.speed * dtMs) / 1000, sc.max);
    this.cameras.main.setScroll(sc.x, 0);
    const pb = this.player.body;
    if (this.player.x < sc.x - A.KILL_MARGIN) {
      if (this.review) {
        // can't be left behind in a review: the left edge just pushes
        pb.x = sc.x - A.KILL_MARGIN - pb.width / 2 + 1;
        if (pb.velocity.x < 0) pb.velocity.x = 0;
      } else {
        this.player.die();
        return;
      }
    }
    const maxX = sc.x + CONFIG.WIDTH - A.RIGHT_MARGIN;
    if (pb.right > maxX) {
      pb.x = maxX - pb.width;
      if (pb.velocity.x > 0) pb.velocity.x = 0;
    }
  }

  // --- world queries ----------------------------------------------------------------------

  private solidAt(x: number, y: number): boolean {
    const g = this.level.ground.getTileAtWorldXY(x, y);
    if (g && g.collides) return true;
    const o = this.level.oneway?.getTileAtWorldXY(x, y);
    return Boolean(o && o.index > 0);
  }

  isSpaceFree(x: number, y: number, w: number, h: number): boolean {
    const tiles = this.level.ground.getTilesWithinWorldXY(x, y, w, h, { isColliding: true });
    if (tiles.length > 0) return false;
    const rect = new Phaser.Geom.Rectangle(x, y, w, h);
    for (const b of this.blocks.getChildren() as Phaser.Physics.Arcade.Sprite[]) {
      if (!b.body) continue;
      const bb = b.body as Phaser.Physics.Arcade.StaticBody;
      if (Phaser.Geom.Intersects.RectangleToRectangle(rect, new Phaser.Geom.Rectangle(bb.x, bb.y, bb.width, bb.height))) return false;
    }
    return true;
  }

  // --- interactions -------------------------------------------------------------------------

  private onBlockTouch(block: QuestionBlock | Brick): void {
    const pb = this.player.body;
    if (!(pb.touching.up && block.body.touching.down)) return;
    if (block instanceof QuestionBlock) {
      if (!block.used) this.beat('block', '? block');
      block.bump(this);
    } else block.bump(this.player, this);
  }

  private onPlayerEnemy(enemy: Enemy): void {
    if (!enemy.alive || this.player.fsm === 'Dead' || this.player.fsm === 'Victory') return;
    const pb = this.player.body;
    const eb = enemy.body;
    const prevBottom = pb.bottom - Math.max(pb.deltaY(), 0);
    const fromAbove = prevBottom <= eb.top + CONFIG.STOMP_TOLERANCE && pb.velocity.y >= 0;
    if (enemy.def.stompable && fromAbove) {
      const hpBefore = enemy.hp;
      if (enemy.onStomp(this.enemyContext(0))) {
        this.player.bounce(this.input_.get('jump'));
        // a tiny freeze-frame sells the stomp (longer on a boss hit)
        this.hitStop(enemy.isBoss && enemy.hp !== hpBefore ? 110 : 55);
        if (!enemy.isBoss) this.beat('stomp', `Stomp: ${ENEMY_NAMES[enemy.def.id] ?? enemy.def.id}`);
        else if (enemy.hp !== hpBefore && enemy.alive) this.beat('boss', `Boss hit! ${enemy.hp} to go`);
      }
      if (enemy.isBoss && enemy.hp !== hpBefore && enemy.alive) {
        this.emitBoss(enemy);
        this.bossCheckpoint(enemy);
      }
      return;
    }
    enemy.onHitPlayer(this.player);
  }

  private onDropEnemy(drop: RainDrop, enemy: Enemy): void {
    if (!enemy.alive) return;
    enemy.defeat(drop.body.velocity.x < 0 ? -1 : 1);
    AudioManager.sfx('splash');
    drop.destroy();
    const gift = enemy instanceof Freeze ? enemy.takeGift() : -1;
    if (gift >= 0 && !this.run.geoducksFound[gift]) this.geoducks.add(new Geoduck(this, enemy.x, enemy.y - enemy.def.h - 30, gift));
  }

  private collectLatte(latte: Latte): void {
    this.sparkle(latte.x, latte.y);
    latte.destroy();
    this.addLattes(1);
  }

  private addLattes(n: number): void {
    AudioManager.sfx('latte');
    this.run.lattes += n;
    this.run.lattesThisLevel += n;
    if (this.run.lattes >= CONFIG.LATTES_PER_LIFE) {
      this.run.lattes -= CONFIG.LATTES_PER_LIFE;
      this.onExtraLife();
    }
    this.pushHud();
  }

  private collectGeoduck(duck: Geoduck): void {
    const index = duck.index;
    duck.destroy();
    this.run.geoducksFound[index] = true;
    if (!this.review) Save.recordGeoduck(this.def.parent ?? this.def.id, index);
    this.beat('geoduck', `Geoduck #${index + 1}`);
    AudioManager.sfx('geoduck');
    Haptics.pulse('geoduck');
    this.burst(this.player.x, this.player.y - 40, 0xff6f61);
    this.pushHud();
  }

  private collectPowerUp(p: PowerUp): void {
    if (!p.collectable) return;
    const kind = p.kind;
    p.destroy();
    this.player.applyPowerUp(kind);
    this.beat('powerup', POWERUP_NAMES[kind]);
    bus.emit(EV.HUD_POWER, kind);
    this.pushHud();
  }

  private touchCheckpoint(c: Checkpoint): void {
    if (c.activated) return;
    c.activate();
    // walking back to one he skipped can't undo a beaten boss (that checkpoint is further on anyway)
    if (!this.run.checkpoint?.bossBeaten) this.run.checkpoint = { levelId: this.def.id, x: c.x, y: c.y };
    this.beat('checkpoint', 'Checkpoint');
    this.toast('☕');
  }

  spawnFromBlock(item: string, x: number, y: number): void {
    if (item === 'nothing') {
      // 5-2: the very last block is empty. Jimothy looks at the camera.
      this.beat('note', 'Nothing. Jimothy looks at the camera.');
      this.toast('…');
      return;
    }
    const resolved = resolveBlockItem(item, this.player.power);
    if (resolved === 'latte') {
      const l = this.add.image(x, y - 24, 'items', 'latte').setDepth(3);
      this.tweens.add({ targets: l, y: y - 90, duration: 350, ease: 'Quad.out', yoyo: true, onComplete: () => l.destroy() });
      this.addLattes(CONFIG.LATTE_BLOCK_BURST);
      return;
    }
    if (resolved === 'geoduck') {
      const index = item.startsWith('geoduck:') ? Number(item.slice(8)) || 0 : 2;
      if (this.run.geoducksFound[index]) {
        // already have that one: a burst of lattes instead
        this.addLattes(CONFIG.LATTE_BLOCK_BURST * 5);
        return;
      }
      this.geoducks.add(new Geoduck(this, x, y - CONFIG.TILE, index));
      return;
    }
    AudioManager.sfx('powerup_appear');
    this.powerups.add(new PowerUp(this, x, y, resolved as PowerUpKind));
  }

  spawnBrickBits(x: number, y: number): void {
    for (const [vx, vy] of [[-140, -520], [140, -520], [-90, -360], [90, -360]]) {
      const bit = this.physics.add.sprite(x, y, 'blocks', 'brick_bit').setDepth(9);
      bit.body.checkCollision.none = true;
      bit.setVelocity(vx, vy);
      bit.setAngularVelocity(vx * 3);
      this.bits.add(bit);
      this.time.delayedCall(1200, () => bit.destroy());
    }
    this.puff(x, y);
  }

  onThrow(x: number, y: number, dir: 1 | -1): void {
    if (this.raindrops.countActive(true) >= CONFIG.RAINDROP_MAX) return;
    this.raindrops.add(new RainDrop(this, x, y, dir));
  }

  onPowerChanged(power: PowerState): void {
    this.run.power = power;
    this.pushHud();
  }

  onFlannel(active: boolean): void {
    AudioManager.music(active ? 'flannel' : this.level.music);
  }

  onExtraLife(): void {
    this.run.lives += 1;
    AudioManager.sfx('oneup');
    Haptics.pulse('oneup');
    this.toast('Jimothy!');
    this.pushHud();
  }

  onShieldUsed(): void {
    this.pushHud();
  }

  onPlayerDied(): void {
    if (this.speedrun) Save.commit();
    if (!Save.get().options.assist.infiniteLives) this.run.lives -= 1;
    this.run.power = 'small';
    this.registry.set(RUN_KEY, this.run);
    if (this.run.lives > 0) {
      const target = this.def.parent ?? this.def.id;
      this.cameras.main.fadeOut(400, 0, 0, 0);
      this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => this.scene.restart({ levelId: target }));
    } else {
      this.scene.stop('HUD');
      this.scene.start('GameOver');
    }
  }

  private enterDrain(targetLevel: string, targetSpawn: string): void {
    // the review stays on one map: a main level skips its drains, and a bonus room's review
    // ends when he climbs back out
    if (this.ending) return;
    if (this.review) {
      if (this.def.parent) {
        this.ending = true;
        this.beat('clear', `Back up the drain to ${this.def.parent}`);
        this.time.delayedCall(600, () => this.events.emit(REVIEW_EVENTS.END));
      }
      return;
    }
    this.ending = true;
    AudioManager.sfx('drain');
    this.run.power = this.player.power;
    this.run.elapsedMs += this.timeMs;
    this.player.body.setVelocity(0, 0);
    this.player.body.enable = false;
    this.tweens.add({ targets: this.player, y: this.player.y + 60, alpha: 0.2, duration: 500, ease: 'Sine.in' });
    this.cameras.main.fadeOut(500, 0, 0, 0);
    this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => this.scene.restart({ levelId: targetLevel, spawn: targetSpawn }));
  }

  /** `groundY`: the bottom of the exit zone, so a bus called mid-jump still pulls up on the road. */
  private levelClear(vehicle: string, groundY: number): void {
    if (this.ending) return;
    this.ending = true;
    this.beat('clear', 'Level clear!');
    this.run.power = this.player.power;
    const totalMs = this.run.elapsedMs + this.timeMs;
    this.player.victory();
    AudioManager.stopMusic();
    AudioManager.sfx('clear');
    Haptics.pulse('clear');
    const cam = this.cameras.main;
    const v = this.exitVehicle;
    if (v) {
      // hop aboard, then drift off to the right
      this.tweens.killTweensOf(v);
      this.player.body.enable = false;
      const vdef = VEHICLES[vehicle] ?? VEHICLES.boat;
      const deckY = v.y - v.height * vdef.deck;
      this.tweens.add({
        targets: this.player, x: v.x - 10, y: deckY, duration: 450, ease: 'Quad.out',
        onComplete: () => {
          AudioManager.sfx(vehicle === 'elevator' || vdef.leave === 'in' ? 'ding' : 'ticket');
          if (vdef.leave === 'in') {
            // through the station doors / the restaurant's back door
            this.tweens.add({ targets: this.player, alpha: 0, scale: 0.85, duration: 700, ease: 'Sine.in' });
            this.cameras.main.fadeOut(1000, 0, 0, 0);
            this.time.delayedCall(1100, () => this.finishLevel(totalMs));
            return;
          }
          if (vdef.leave === 'down') {
            // the elevator takes him down to the waterfront
            this.tweens.add({ targets: this.player, y: deckY + 80, alpha: 0, duration: 900, ease: 'Sine.in' });
            this.cameras.main.fadeOut(1200, 0, 0, 0);
            this.time.delayedCall(1300, () => this.finishLevel(totalMs));
            return;
          }
          this.tweens.add({ targets: [v, this.player], x: `+=${CONFIG.WIDTH}`, duration: CONFIG.EXIT_BOAT_MS, ease: 'Sine.in', onComplete: () => this.finishLevel(totalMs) });
        },
      });
      return;
    }
    const busSprite = this.add.image(cam.scrollX + CONFIG.WIDTH + 160, groundY, 'blocks', vehicle === 'bus' ? 'bus' : 'bus').setOrigin(0.5, 1).setDepth(9);
    this.tweens.add({
      targets: busSprite, x: this.player.x + 150, duration: CONFIG.EXIT_BUS_MS, ease: 'Quad.out',
      onComplete: () => {
        AudioManager.sfx('ticket');
        this.tweens.add({
          targets: this.player, x: busSprite.x, y: groundY - 20, alpha: 0, duration: 500, ease: 'Quad.in',
          onComplete: () => {
            this.tweens.add({
              targets: busSprite, x: cam.scrollX + CONFIG.WIDTH + 300, duration: 900, ease: 'Quad.in',
              onComplete: () => this.finishLevel(totalMs),
            });
          },
        });
      },
    });
  }

  private finishLevel(totalMs: number): void {
    if (this.review) {
      // nothing is saved and nothing moves on: the review holds on the last frame
      this.events.emit(REVIEW_EVENTS.END);
      return;
    }
    const next = nextLevelId(this.def.id);
    const lattesThisLevel = this.run.lattesThisLevel;
    Save.recordClear(this.def.id, totalMs, this.run.geoducksFound, lattesThisLevel, next);
    // speedrun split: the run clock the first time each world's last stop is cleared
    const stops = mapLevels().filter((l) => l.world === this.def.world);
    if (this.speedrun && stops[stops.length - 1]?.id === this.def.id) Save.recordSplit(`W${this.def.world}`);
    this.run.checkpoint = null;
    this.run.elapsedMs = 0;
    this.run.lattesThisLevel = 0;
    this.registry.set(RUN_KEY, this.run);
    this.scene.stop('HUD');
    this.scene.start('LevelClear', {
      levelId: this.def.id, name: this.level.name, timeMs: totalMs, par: this.level.par,
      lattes: lattesThisLevel, geoducks: [...this.run.geoducksFound], lives: this.run.lives, next,
    });
  }

  /** Extra hearts already handed out by assist this life (so a change from Pause adds only the difference). */
  private assistShield = 0;

  /**
   * Assist options. The route review must replay exactly, so it always runs at normal speed with
   * no extra hearts; the scene clock keeps its timeScale across restarts, so set it every time.
   */
  private applyAssist(): void {
    const assist = Save.get().options.assist;
    const speed = this.review ? 1 : assist.speed;
    // a slower world: fixed steps come less often (Arcade timeScale > 1 slows it), and scene
    // timers and tweens run at the same pace
    this.physics.world.timeScale = 1 / speed;
    this.time.timeScale = speed;
    this.tweens.timeScale = speed;
    if (this.review) return;
    const shield = assist.shield;
    if (shield > this.assistShield) this.player.shield += shield - this.assistShield;
    else this.player.shield = Math.min(this.player.shield, shield);
    this.assistShield = shield;
  }

  private pauseGame(): void {
    if (this.speedrun) Save.commit();
    AudioManager.sfx('pause');
    AudioManager.setPaused(true);
    this.scene.launch('Pause', { levelId: this.def.parent ?? this.def.id });
    this.scene.pause();
  }

  // --- route review --------------------------------------------------------------------------

  private beat(kind: ReviewBeat['kind'], text: string): void {
    if (this.review) this.events.emit(REVIEW_EVENTS.BEAT, { kind, text } satisfies ReviewBeat);
  }

  /** Review autopilot notes ("wait for the gate…") land on the timeline like any other beat. */
  reviewNote(text: string): void {
    this.beat('note', text);
  }

  /** PlayerHost: in a review he can't die; he's put back where he last stood safely. */
  rescue(): void {
    const s = this.lastSafe;
    this.beat('rescue', 'Oops: that would cost a life');
    this.teleport(s.x, s.y - 2);
    this.player.iframesMs = CONFIG.HURT_IFRAMES_MS;
  }

  /**
   * The review camera: the same deadzone-and-lerp feel as the follow camera, stepped with the
   * sim so replays match exactly. `snap` centres it at once (level start, doors).
   */
  private reviewCamera(snap: boolean): void {
    const cam = this.cameras.main;
    const C = CONFIG.CAMERA;
    const p = this.player;
    const tx = p.x - CONFIG.WIDTH / 2 + C.LOOKAHEAD * p.facing;
    const ty = p.y - 40 - CONFIG.HEIGHT / 2;
    const clampX = (x: number): number => Phaser.Math.Clamp(x, 0, Math.max(0, this.level.widthPx - CONFIG.WIDTH));
    const clampY = (y: number): number => Phaser.Math.Clamp(y, 0, Math.max(0, this.level.heightPx - CONFIG.HEIGHT));
    if (snap) {
      cam.setScroll(clampX(tx), clampY(ty));
      return;
    }
    // only chase once he's outside the deadzone, like the play camera
    const dx = tx - cam.scrollX;
    const dy = ty - cam.scrollY;
    const ex = Math.abs(dx) > C.DEADZONE_W / 2 ? dx - Math.sign(dx) * (C.DEADZONE_W / 2) : 0;
    const ey = Math.abs(dy) > C.DEADZONE_H / 2 ? dy - Math.sign(dy) * (C.DEADZONE_H / 2) : 0;
    cam.setScroll(clampX(cam.scrollX + ex * C.LERP), clampY(cam.scrollY + ey * C.LERP));
  }

  /**
   * Review autopilot's view of the world: does anything he can stand on occupy this point?
   * Tiles (solid and one-way), blocks, props, bounce pads, umbrellas and moving platforms.
   * With `wall`, only things that block from the side or below count (no one-way fences).
   */
  reviewSolidAt(x: number, y: number, wall = false): boolean {
    const g = this.level.ground.getTileAtWorldXY(x, y);
    if (g && g.collides) return true;
    if (!wall) {
      const o = this.level.oneway?.getTileAtWorldXY(x, y);
      if (o && o.index > 0) return true;
    }
    const bodies = this.physics.overlapRect(x - 1, y - 1, 2, 2, true, true) as (Phaser.Physics.Arcade.Body | Phaser.Physics.Arcade.StaticBody)[];
    const groups = [this.blocks, this.statics, this.walls, this.padGroup, this.umbrellaGroup, this.moverGroup, this.playerSolids];
    return bodies.some((b) => b.enable && b.gameObject && b !== this.player.body && (!wall || b.checkCollision.left || b.checkCollision.down) && groups.some((gr) => gr.contains(b.gameObject)));
  }

  /**
   * Review routes: the moving platform (gate, salmon, gondola, train) nearest this column, with
   * where it is in its cycle. `leg` is the Mover leg index (gates: 0 up, 1 lowering, 2 down,
   * 3 rising; salmon: 0 under, 1 leaping, 2 holding at the top, 3 falling).
   */
  reviewMover(col: number): { x: number; top: number; vx: number; vy: number; leg: number; progress: number; visible: boolean; msToShow: number } | undefined {
    const x = col * CONFIG.TILE + CONFIG.TILE / 2;
    let best: Ride | undefined;
    for (const m of this.movers) if (!best || Math.abs(m.x - x) < Math.abs(best.x - x)) best = m;
    if (!best) return undefined;
    return {
      x: best.body.center.x,
      top: best.body.top,
      vx: best.body.velocity.x,
      vy: best.body.velocity.y,
      leg: best instanceof Mover ? best.legIndex : 0,
      progress: best instanceof Mover ? best.progress : 0,
      visible: best.visible,
      msToShow: best instanceof PathMover ? best.msUntilShown(1000 / CONFIG.FIXED_FPS) : 0,
    };
  }

  /** Review routes: the geysers' cycle (ms into its 2 s loop) for the one nearest this column. */
  reviewGeyser(col: number): Geyser | undefined {
    const x = col * CONFIG.TILE + CONFIG.TILE / 2;
    let best: Geyser | undefined;
    for (const g of this.geysers) if (!best || Math.abs(g.x - x) < Math.abs(best.x - x)) best = g;
    return best;
  }

  /** Review routes: the boss (1-3's goose), if the level has one and it's still about. */
  reviewBoss(): { x: number; y: number; mode: string; hp: number } | undefined {
    const g = this.arena?.boss;
    return g && g.alive ? { x: g.x, y: g.y, mode: g.mode, hp: g.hp } : undefined;
  }

  /** Review routes: where a geoduck still waiting to be found is (some ride platforms). */
  reviewGeoduck(index: number): { x: number; y: number } | undefined {
    const d = (this.geoducks.getChildren() as Geoduck[]).find((g) => g.index === index && g.active);
    return d ? { x: d.x, y: d.y } : undefined;
  }

  /** Review routes: the wind right now (5-1 gusts: < 0 headwind, > 0 tailwind; the troll's phase 2). */
  get reviewWind(): number {
    return this.wind;
  }

  /** Review routes: is it raining (3-3 umbrellas open)? */
  get reviewWet(): boolean {
    return this.rain?.wet ?? false;
  }

  /** Review routes: the auto-scroll camera's x (3-2). */
  get reviewScrollX(): number {
    return this.scroll?.x ?? this.cameras.main.scrollX;
  }

  get levelWidthPx(): number {
    return this.level.widthPx;
  }

  get levelHeightPx(): number {
    return this.level.heightPx;
  }

  // --- vfx / hud ---------------------------------------------------------------------------

  private dustMs = 0;

  /** Dust at his feet: a little trail while he runs fast, a burst when he lands hard. */
  private updateDust(dtMs: number): void {
    const p = this.player;
    const feetY = p.body.bottom;
    if (p.landImpact > 0) {
      const hard = p.landImpact > 600;
      if (p.landImpact > 300) {
        for (const dir of [-1, 1]) this.dust(p.x + dir * 14, feetY, dir, hard ? 0.75 : 0.5);
      }
      p.landImpact = 0;
    }
    this.dustMs -= dtMs;
    if (p.lastGrounded && p.fsm === 'Run' && Math.abs(p.body.velocity.x) > CONFIG.WALK_MAX && this.dustMs <= 0) {
      this.dustMs = 140;
      this.dust(p.x - p.facing * 16, feetY, -p.facing, 0.35);
    }
    if (p.fsm === 'Skid' && this.dustMs <= 0) {
      this.dustMs = 70;
      this.dust(p.x + p.facing * 18, feetY, p.facing, 0.45);
    }
  }

  private dust(x: number, y: number, dir: number, size: number): void {
    const d = this.add.image(x, y - 6, 'blocks', 'puff').setDepth(9).setAlpha(0.55).setScale(size * 0.6).setTint(0xe8dccb);
    this.tweens.add({ targets: d, x: x + dir * 22, y: y - 16, scale: size * 1.4, alpha: 0, duration: 320, ease: 'Quad.out', onComplete: () => d.destroy() });
  }

  /** Latte pickup: a small golden sparkle. */
  private sparkle(x: number, y: number): void {
    const e = this.add.particles(x, y, 'fx:spark', {
      speed: { min: 50, max: 140 }, lifespan: 320, quantity: 6, scale: { start: 0.7, end: 0 }, tint: 0xffd27a, emitting: false,
    }).setDepth(12);
    e.explode(6);
    this.time.delayedCall(420, () => e.destroy());
  }

  /** Freeze the physics for a moment (not in the route review, which must stay frame-exact). */
  private hitStop(ms: number): void {
    if (this.review || Save.get().options.reduceMotion) return;
    const world = this.physics.world;
    if (world.isPaused) return;
    world.pause();
    this.time.delayedCall(ms, () => world.resume());
  }

  /**
   * Into a boss's second phase: a checkpoint at the arena's entrance, so a loss there doesn't
   * mean the whole fight again (QA checklist §4).
   */
  private bossCheckpoint(boss: Enemy): void {
    const p2 = boss.def.params.phase2Hp;
    const a = this.arena;
    if (!a || p2 === undefined || boss.hp > p2 || this.run.checkpoint?.bossHp !== undefined) return;
    const x = a.rect.x + 4 * CONFIG.TILE;
    this.run.checkpoint = { levelId: this.def.id, x, y: this.groundYAt(x), bossHp: boss.hp };
    this.beat('checkpoint', 'Checkpoint (second half of the fight)');
    this.toast('☕ Checkpoint');
  }

  /** A boss fight opens with its name across the screen, and the first time, how to win under it. */
  private bossCard(name: string, tip: string): void {
    const W = CONFIG.WIDTH;
    const H = CONFIG.HEIGHT;
    // with a line under the name it sits a little lower, clear of the HUD's boss banner
    const y = tip ? H * 0.41 : H * 0.38;
    const band = this.add.rectangle(W / 2, y, W, tip ? 172 : 120, 0x0d1a17, 0.7).setScrollFactor(0).setDepth(60).setScale(1, 0);
    const title = uiText(this, W / 2, tip ? y - 26 : y, name, { fontSize: 56, color: COLORS.amber }).setOrigin(0.5).setScrollFactor(0).setDepth(61).setAlpha(0);
    const parts: Phaser.GameObjects.GameObject[] = [band, title];
    this.tweens.add({ targets: band, scaleY: 1, duration: 220, ease: 'Quad.out' });
    this.tweens.add({ targets: title, alpha: 1, x: { from: W / 2 - 60, to: W / 2 }, duration: 320, delay: 120, ease: 'Back.out' });
    if (tip) {
      const line = uiText(this, W / 2, y + 42, tip, { fontSize: smallSize(28, 34), color: COLORS.paper, display: false, align: 'center', wordWrapWidth: W - 80 })
        .setOrigin(0.5).setScrollFactor(0).setDepth(61).setAlpha(0);
      this.tweens.add({ targets: line, alpha: 1, duration: 300, delay: 300 });
      parts.push(line);
    }
    // with a line to read, the card stays up a little longer
    this.tweens.add({ targets: parts, alpha: 0, delay: tip ? BOSS_CARD_TIP_MS : 1700, duration: 400, onComplete: () => parts.forEach((p) => p.destroy()) });
  }

  private puff(x: number, y: number): void {
    const p = this.add.image(x, y, 'blocks', 'puff').setDepth(12).setAlpha(0.9);
    this.tweens.add({ targets: p, scale: 2.2, alpha: 0, duration: 260, onComplete: () => p.destroy() });
  }

  private burst(x: number, y: number, tint: number): void {
    const e = this.add.particles(x, y, 'fx:spark', {
      speed: { min: 120, max: 260 }, lifespan: 500, quantity: 16, scale: { start: 1, end: 0 }, tint, emitting: false,
    }).setDepth(12);
    e.explode(16);
    this.time.delayedCall(700, () => e.destroy());
  }

  private hintsShown = 0;

  /** First-play hints in 1-1: one line each as Jimothy reaches the thing it explains. */
  private tickHints(): void {
    if (this.review || this.def.id !== '1-1') return;
    const o = Save.get().options;
    if (o.hintsDone) return;
    // cheap check every step; the hint text is only built when one is due
    const tx = this.player.x / CONFIG.TILE;
    const due = HINT_AT[this.hintsShown];
    if (due === undefined || this.timeMs <= 700 || tx < due) return;
    // name what the player is holding: their remapped keys, their pad's buttons, or the touch controls
    const device = helpDevice();
    const key = (a: InputKey, touchName: string): string => (device === 'touch' ? touchName : controlName(a, device));
    const jump = device === 'pad' && key('jump', '') === 'up' ? 'up on the d-pad' : key('jump', 'Jump');
    const text = [
      `Move with ${key('left', 'the d-pad')}${device === 'keyboard' ? ` and ${key('right', '')}` : ''}`,
      `Press ${jump} to jump. Hold it to jump higher.`,
      'Jump up into ? blocks to see what is inside',
      'Land on a seagull to stomp it',
      `Hold ${key('down', 'down')} to crouch under the porch`,
      `Hold ${key('b', 'B')} to sprint`,
      'Touch a checkpoint to save your place',
      `Some storm drains lead somewhere. Press ${key('down', 'down')} on one.`,
    ];
    const hints = HINT_AT.map((at, i): [number, string] => [at, text[i]]);
    // starting from a checkpoint: skip straight to the hint for where he is
    while (this.hintsShown + 1 < hints.length && hints[this.hintsShown + 1][0] <= tx) this.hintsShown++;
    if (this.hintsShown < hints.length && tx >= hints[this.hintsShown][0]) {
      bus.emit(EV.HUD_HINT, hints[this.hintsShown][1]);
      this.hintsShown++;
      if (this.hintsShown === hints.length) {
        o.hintsDone = true;
        Save.commit();
      }
    }
  }

  private toast(text: string): void {
    bus.emit(EV.HUD_TOAST, text);
  }

  private pushHud(): void {
    const state: HudState = {
      hearts: heartsFor(this.player.power),
      maxHearts: 3,
      lattes: this.run.lattes,
      lives: this.run.lives,
      geoducks: [...this.run.geoducksFound],
      timeMs: this.run.elapsedMs + this.timeMs,
      power: this.player.power,
      shield: this.player.shield,
      infiniteLives: Save.get().options.assist.infiniteLives,
      runMs: this.speedrun ? Save.get().speedrun.totalMs : undefined,
    };
    bus.emit(EV.HUD_UPDATE, state);
  }
}
