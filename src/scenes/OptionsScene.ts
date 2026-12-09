import Phaser from 'phaser';
import { CONFIG } from '../config';
import { AudioManager } from '../core/audio/AudioManager';
import { Haptics } from '../core/haptics';
import { getInput } from '../core/input';
import { Save } from '../core/save/Save';
import { Menu } from '../ui/Menu';
import { COLORS, uiText } from '../ui/text';

import type { OptionsData } from './ControlsScene';

export class OptionsScene extends Phaser.Scene {
  private menu!: Menu;
  private input_ = getInput().state;
  private data_!: OptionsData;

  constructor() {
    super({ key: 'Options' });
  }

  create(data: OptionsData): void {
    this.data_ = data;
    const W = CONFIG.WIDTH;
    const H = CONFIG.HEIGHT;
    this.cameras.main.setBackgroundColor(COLORS.cedar);
    this.add.rectangle(W / 2, H / 2, 820, 560, 0x233b31, 0.95).setStrokeStyle(6, 0x8a6a40);
    uiText(this, W / 2, 110, 'OPTIONS', { fontSize: 44, color: COLORS.amber }).setOrigin(0.5);
    const o = Save.get().options;
    const step = (v: number, d: number): number => Math.round(Phaser.Math.Clamp(v + d, 0, 1) * 10) / 10;
    const pct = (v: number): string => `${'▮'.repeat(Math.round(v * 10))}${'▯'.repeat(10 - Math.round(v * 10))}`;
    const onOff = (v: boolean): string => (v ? 'On' : 'Off');
    const commit = (): void => {
      Save.commit();
      AudioManager.applyVolumes();
      getInput().refreshFromSave();
    };
    const toggleRun = (): void => {
      o.speedrun = !o.speedrun;
      if (o.speedrun) Save.resetSpeedrun();
      commit();
    };
    this.menu = new Menu(this, W / 2 - 340, 164, [
      { label: 'Music', value: () => pct(o.musicVol), onLeft: () => { o.musicVol = step(o.musicVol, -0.1); commit(); }, onRight: () => { o.musicVol = step(o.musicVol, 0.1); commit(); } },
      { label: 'Sound', value: () => pct(o.sfxVol), onLeft: () => { o.sfxVol = step(o.sfxVol, -0.1); commit(); }, onRight: () => { o.sfxVol = step(o.sfxVol, 0.1); commit(); } },
      { label: 'Timer', value: () => onOff(o.showTimer), onLeft: () => { o.showTimer = !o.showTimer; commit(); }, onRight: () => { o.showTimer = !o.showTimer; commit(); } },
      // turning it on starts the run clock from zero; New Game zeroes it too
      { label: 'Speedrun timer', value: () => onOff(o.speedrun), onLeft: () => toggleRun(), onRight: () => toggleRun(), onSelect: () => toggleRun() },
      { label: 'Drizzle', value: () => onOff(o.drizzle), onLeft: () => { o.drizzle = !o.drizzle; commit(); }, onRight: () => { o.drizzle = !o.drizzle; commit(); } },
      { label: 'Reduce motion', value: () => onOff(o.reduceMotion), onLeft: () => { o.reduceMotion = !o.reduceMotion; commit(); }, onRight: () => { o.reduceMotion = !o.reduceMotion; commit(); } },
      { label: 'Vibration', value: () => onOff(o.haptics), onLeft: () => { o.haptics = !o.haptics; commit(); if (o.haptics) Haptics.pulse('bump'); }, onRight: () => { o.haptics = !o.haptics; commit(); if (o.haptics) Haptics.pulse('bump'); } },
      { label: 'Controls', value: () => '›', onSelect: () => this.scene.start('Controls', this.data_) },
      { label: 'Assist', value: () => (o.assist.shield || o.assist.infiniteLives || o.assist.speed < 1 ? 'On ›' : '›'), onSelect: () => this.scene.start('Assist', this.data_) },
      { label: 'Back', onSelect: () => this.back() },
    ], { gap: 40, fontSize: 26, width: 680 });
    this.menu.onCancel = () => this.back();
    this.input_.reset();
  }

  override update(): void {
    this.input_.update();
    this.menu.update(this.input_);
  }

  private back(): void {
    if (this.data_.resumeGame) {
      this.scene.stop();
      this.scene.launch('Pause', { levelId: this.data_.levelId });
      return;
    }
    // back to the title menu itself, not its PRESS START screen
    this.scene.start(this.data_.back, { menu: true });
  }
}
