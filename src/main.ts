import Phaser from 'phaser';
import { CONFIG } from './config';
import { AudioManager } from './core/audio/AudioManager';
import { BootScene } from './scenes/BootScene';
import { AssistScene, ControlsScene } from './scenes/ControlsScene';
import { CreditsScene } from './scenes/CreditsScene';
import { GalleryScene } from './scenes/GalleryScene';
import { StatsScene } from './scenes/StatsScene';
import { GameOverScene } from './scenes/GameOverScene';
import { GameScene } from './scenes/GameScene';
import { HUDScene } from './scenes/HUDScene';
import { IntroScene } from './scenes/IntroScene';
import { LevelClearScene } from './scenes/LevelClearScene';
import { OptionsScene } from './scenes/OptionsScene';
import { PauseScene } from './scenes/PauseScene';
import { ReviewMenuScene } from './scenes/ReviewMenuScene';
import { ReviewScene } from './scenes/ReviewScene';
import { TitleScene } from './scenes/TitleScene';
import { WorldMapScene } from './scenes/WorldMapScene';
import { mountTouchPanels, wantsTouchControls } from './ui/TouchControls';
import { Save } from './core/save/Save';
import { App as CapApp } from '@capacitor/app';
import { isNativeApp, NativeSaveAdapter } from './native/app';

// Phones get a wooden controller on both sides of the game instead of buttons drawn over it.
const gameEl = document.getElementById('game');
// the iPhone app also keeps a copy of the save outside the web view (see native/app)
if (isNativeApp()) Save.useAdapter(new NativeSaveAdapter());
if (gameEl && wantsTouchControls()) mountTouchPanels(gameEl);

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  width: CONFIG.WIDTH,
  height: CONFIG.HEIGHT,
  backgroundColor: '#1F3A33',
  // all sound goes through AudioManager; Phaser's own sound system would open a second
  // AudioContext that phones then have to suspend and wake alongside ours
  audio: { noAudio: true },
  pixelArt: false,
  roundPixels: true,
  antialias: true,
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
    width: CONFIG.WIDTH,
    height: CONFIG.HEIGHT,
  },
  // panicMax 0: never clamp delta after a hitch, so Arcade's fixed-step catch-up keeps the sim
  // real-time (and deterministic) even when the browser drops frames.
  fps: { target: CONFIG.FIXED_FPS, panicMax: 0 },
  physics: {
    default: 'arcade',
    arcade: {
      gravity: { x: 0, y: CONFIG.GRAVITY },
      fps: CONFIG.FIXED_FPS,
      fixedStep: true,
      tileBias: CONFIG.TILE_BIAS,
      debug: new URLSearchParams(window.location.search).get('debug') === '1',
    },
  },
  input: { keyboard: true, gamepad: false, touch: true, activePointers: 4 },
  scene: [
    BootScene, TitleScene, IntroScene, WorldMapScene, GameScene, HUDScene, PauseScene,
    OptionsScene, ControlsScene, AssistScene, CreditsScene, GalleryScene, StatsScene, LevelClearScene, GameOverScene, ReviewMenuScene, ReviewScene,
  ],
});

// Start fetching music and sound effects right away; they decode on the first input.
AudioManager.preload('assets/audio/');

// Web Audio needs a user gesture: route every input through unlock(). Phones only count a finger
// *lifting* (touchend / pointerup / click) as a gesture, so those are the ones that matter there;
// a finger landing (pointerdown / touchstart) is too early and the audio stays locked.
for (const ev of ['keydown', 'pointerdown', 'touchstart', 'pointerup', 'touchend', 'click'] as const) {
  window.addEventListener(ev, () => AudioManager.unlock(), { capture: true, passive: true });
}
/** Leaving the game (another tab, another app, the lock screen) pauses a level in progress. */
function pauseForAway(): void {
  const gs = game.scene.getScene('Game') as GameScene | null;
  // the route review steps the level itself and simply stops while the tab is hidden
  if (gs && game.scene.isActive('Game') && !game.scene.isActive('Pause') && !gs.review) {
    AudioManager.setPaused(true);
    game.scene.pause('Game');
    game.scene.start('Pause', { levelId: (gs.registry.get('run') as { levelId?: string } | undefined)?.levelId ?? '1-1' });
  }
}
window.addEventListener('visibilitychange', () => {
  if (document.hidden) pauseForAway();
});
// the iPhone app also hears it from iOS directly, in case the web view doesn't report it in time
if (isNativeApp()) void CapApp.addListener('pause', pauseForAway).catch(() => undefined);

// test hooks (Playwright reads these)
declare global {
  interface Window {
    __jimothy?: { game: Phaser.Game; player: () => { x: number; y: number; fsm: string } | undefined; debug: () => string; levelId: () => string; teleport: (x: number, y: number) => void; power: (kind: 'teriyaki' | 'jacket' | 'flannel' | 'star' | 'doubleshot') => void; items: () => { kind: string; x: number; y: number }[]; enemies: () => { x: number; y: number; alive: boolean; id: string }[]; audio: () => { files: Record<string, string>; playing: string | null; context: string; rebuilds: number; closeForTest: () => Promise<void> }; activeScenes: () => string[]; start: (scene: string, data?: object) => void; geoducks: () => boolean[]; review: () => ReturnType<ReviewScene['status']> | undefined };
  }
}
window.__jimothy = {
  game,
  player: () => {
    const s = game.scene.getScene('Game') as GameScene | null;
    const p = s && game.scene.isActive('Game') ? s.player : undefined;
    return p ? { x: p.x, y: p.y, fsm: p.fsm } : undefined;
  },
  debug: () => {
    const s = game.scene.getScene('Game') as GameScene | null;
    return s && game.scene.isActive('Game') && s.player ? `${s.player.debugInfo()} fps=${game.loop.actualFps.toFixed(0)}` : 'no game scene';
  },
  levelId: () => {
    const s = game.scene.getScene('Game') as GameScene | null;
    return s && game.scene.isActive('Game') ? s.levelId : '';
  },
  teleport: (x: number, y: number) => {
    const s = game.scene.getScene('Game') as GameScene | null;
    if (s && game.scene.isActive('Game')) s.teleport(x, y);
  },
  power: (kind) => {
    const s = game.scene.getScene('Game') as GameScene | null;
    if (s && game.scene.isActive('Game')) s.devPower(kind);
  },
  items: () => {
    const s = game.scene.getScene('Game') as GameScene | null;
    return s && game.scene.isActive('Game') ? s.itemSnapshot() : [];
  },
  enemies: () => {
    const s = game.scene.getScene('Game') as GameScene | null;
    return s && game.scene.isActive('Game') ? s.enemySnapshot() : [];
  },
  audio: () => ({ files: AudioManager.status(), playing: AudioManager.playing, context: AudioManager.contextState, rebuilds: AudioManager.rebuilds, closeForTest: () => AudioManager.closeForTest() }),
  activeScenes: () => game.scene.getScenes(true).map((s) => s.scene.key),
  /** jump straight to a scene, e.g. start('Game', { levelId: '1-2' }) or start('Intro', { story: '1-3' }) */
  start: (scene, data) => {
    for (const s of game.scene.getScenes(true)) game.scene.stop(s.scene.key);
    game.scene.start(scene, data);
  },
  review: () => (game.scene.isActive('Review') ? (game.scene.getScene('Review') as ReviewScene).status() : undefined),
  geoducks: () => {
    const run = game.registry.get('run') as { geoducksFound?: boolean[] } | undefined;
    return run?.geoducksFound ?? [];
  },
};

// Offline play: the service worker (public/sw.js, filled in at build time) keeps the game playable
// without a connection. Only in the built game, never in a route review or with ?nosw. Installed as
// an app, it also fetches the rest of the art in the background so every world works offline.
// The iPhone app already carries every file, so it skips the service worker.
if (import.meta.env.PROD && 'serviceWorker' in navigator && !isNativeApp()) {
  const q = new URLSearchParams(window.location.search);
  if (!q.has('review') && !q.has('nosw')) {
    // main.ts is loaded by entry.ts after the save check, often after 'load' has already fired
    const register = (): void => {
      navigator.serviceWorker
        .register('sw.js')
        .then(async () => {
          const ready = await navigator.serviceWorker.ready;
          const app = window.matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches;
          if (!app && !q.has('cacheall')) return;
          ready.active?.postMessage({ type: 'cache-all' });
          // a new release took over while the game is open: its worker fills its own cache too
          navigator.serviceWorker.addEventListener('controllerchange', () => navigator.serviceWorker.controller?.postMessage({ type: 'cache-all' }));
        })
        .catch(() => {
          /* offline play is a bonus; the game runs without it */
        });
    };
    if (document.readyState === 'complete') register();
    else window.addEventListener('load', register, { once: true });
  }
}
