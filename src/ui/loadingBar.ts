import Phaser from 'phaser';
import { CONFIG } from '../config';
import { COLORS, uiText } from './text';

/**
 * Call at the end of a scene's preload(): if anything was queued (a new world's art, a cutscene's
 * panels), show a bar with how far along it is until the loader finishes. Nothing queued, nothing shown.
 */
export function loadingBar(scene: Phaser.Scene, label = 'Catching the 44…'): void {
  if (scene.load.list.size === 0) return;
  const W = CONFIG.WIDTH;
  const H = CONFIG.HEIGHT;
  const bg = scene.add.rectangle(W / 2, H / 2, W, H, COLORS.cedar, 1);
  const frame = scene.add.rectangle(W / 2, H / 2 + 20, 404, 18).setStrokeStyle(2, COLORS.paperHex);
  const bar = scene.add.rectangle(W / 2 - 200, H / 2 + 20, 1, 14, COLORS.amberHex).setOrigin(0, 0.5);
  const text = uiText(scene, W / 2, H / 2 - 24, label, { fontSize: 22 }).setOrigin(0.5);
  const parts = [bg, frame, bar, text];
  for (const p of parts) p.setDepth(1000);
  const onProgress = (p: number): void => {
    bar.width = Math.max(1, 400 * p);
  };
  scene.load.on(Phaser.Loader.Events.PROGRESS, onProgress);
  scene.load.once(Phaser.Loader.Events.COMPLETE, () => {
    scene.load.off(Phaser.Loader.Events.PROGRESS, onProgress);
    for (const p of parts) p.destroy();
  });
}
