import type Phaser from 'phaser';
import { img } from '../core/assets';
import { STORIES } from '../data/stories';
import { LEVELS, levelById } from './LevelDef';

export interface WorldDef {
  id: number;
  /** banner on the world map */
  name: string;
  /** painted map of just this neighbourhood */
  mapBg: string;
  /** textures this world needs beyond the boot pack: key → path under assets/ */
  images: Record<string, string>;
  /** sprite atlases (assets/atlases/<name>.png + .json) that only this world uses */
  atlases?: string[];
}

// The boot pack holds only what the title, the opening and 1-1 need; everything else loads on
// first use (QA checklist: initial load ≤ 6 MB).
export const WORLDS: Record<number, WorldDef> = {
  1: {
    id: 1,
    name: 'BALLARD',
    mapBg: 'bg:map_ballard',
    // 1-1 ships in the boot pack; the Locks and the beach load when you first go there
    images: {
      'tiles:locks': 'tilesets/locks.png',
      'tiles:beach': 'tilesets/beach.png',
      'bg:locks_far': 'backgrounds/bg_locks_far.jpg',
      'bg:locks_mid': 'backgrounds/bg_locks_mid.png',
      'bg:beach_far': 'backgrounds/bg_beach_far.jpg',
      'bg:beach_mid': 'backgrounds/bg_beach_mid.png',
      'bg:water': 'backgrounds/water.png',
      'bg:water_dusk': 'backgrounds/water_dusk.png',
    },
  },
  2: {
    id: 2,
    name: 'PIKE PLACE',
    mapBg: 'bg:map_pike',
    images: {
      'tiles:market': 'tilesets/market.png',
      'tiles:alley': 'tilesets/alley.png',
      'tiles:pier': 'tilesets/pier.png',
      'bg:pike_far': 'backgrounds/bg_pike_far.jpg',
      'bg:pike_mid': 'backgrounds/bg_pike_mid.png',
      'bg:pike_near': 'backgrounds/bg_pike_near.png',
      'bg:alley_mid': 'backgrounds/bg_alley_mid.png',
      'bg:waterfront_mid': 'backgrounds/bg_waterfront_mid.png',
      'bg:map_pike': 'backgrounds/map_pike.jpg',
      'bg:water': 'backgrounds/water.png',
    },
  },
  3: {
    id: 3,
    name: 'SEATTLE CENTER',
    mapBg: 'bg:map_center',
    images: {
      'tiles:plaza': 'tilesets/plaza.png',
      // 3-3's rainy street reuses the Post Alley cobbles
      'tiles:alley': 'tilesets/alley.png',
      'bg:center_far': 'backgrounds/bg_center_far.jpg',
      'bg:center_mid': 'backgrounds/bg_center_mid.png',
      'bg:center_near': 'backgrounds/bg_center_near.png',
      'bg:downtown_far': 'backgrounds/bg_downtown_far.jpg',
      'bg:rooftops_mid': 'backgrounds/bg_rooftops_mid.png',
      'bg:restaurant_mid': 'backgrounds/bg_restaurant_mid.png',
      'bg:rain': 'backgrounds/rain.jpg',
      'bg:map_center': 'backgrounds/map_center.jpg',
    },
  },
  4: {
    id: 4,
    name: 'FREMONT',
    mapBg: 'bg:map_fremont',
    atlases: ['fremont'],
    images: {
      'tiles:fremont': 'tilesets/fremont.png',
      'tiles:bridge': 'tilesets/bridge.png',
      'bg:fremont_far': 'backgrounds/bg_fremont_far.jpg',
      'bg:fremont_mid': 'backgrounds/bg_fremont_mid.png',
      'bg:fremont_near': 'backgrounds/bg_fremont_near.png',
      'bg:bridge_far': 'backgrounds/bg_bridge_far.jpg',
      'bg:pillars_mid': 'backgrounds/bg_pillars_mid.png',
      'bg:map_fremont': 'backgrounds/map_fremont.jpg',
    },
  },
  5: {
    id: 5,
    name: 'THE FERRY',
    mapBg: 'bg:map_ferry',
    atlases: ['ferry'],
    images: {
      'tiles:deck': 'tilesets/deck.png',
      'tiles:forest': 'tilesets/forest.png',
      'bg:sound_far': 'backgrounds/bg_sound_far.jpg',
      'bg:cabin_mid': 'backgrounds/bg_cabin_mid.png',
      'bg:rail_near': 'backgrounds/bg_rail_near.png',
      'bg:island_far': 'backgrounds/bg_island_far.jpg',
      'bg:cedars_mid': 'backgrounds/bg_cedars_mid.png',
      'bg:map_ferry': 'backgrounds/map_ferry.jpg',
      // the Sound under the orcas (the same water as the Locks, in case you skipped ahead)
      'bg:water': 'backgrounds/water.png',
    },
  },
  // the secret stop: opens on the map once you've found 30 geoducks
  6: {
    id: 6,
    name: 'CAPITOL HILL',
    mapBg: 'bg:map_capitol',
    atlases: ['capitol'],
    images: {
      'tiles:capitol': 'tilesets/capitol.png',
      'bg:capitol_far': 'backgrounds/bg_capitol_far.jpg',
      'bg:capitol_mid': 'backgrounds/bg_capitol_mid.png',
      'bg:capitol_near': 'backgrounds/bg_capitol_near.png',
      'bg:map_capitol': 'backgrounds/map_capitol.jpg',
    },
  },
};

export function worldOf(levelId: string | undefined): WorldDef {
  const def = levelId ? levelById(levelId) : undefined;
  return WORLDS[def?.world ?? 1] ?? WORLDS[1];
}

/** Queue everything a world needs that isn't loaded yet. Returns true if anything was queued. */
export function queueWorld(scene: Phaser.Scene, world: number): boolean {
  let queued = false;
  for (const [key, path] of Object.entries(WORLDS[world]?.images ?? {})) {
    if (scene.textures.exists(key)) continue;
    scene.load.image(key, img(`assets/${path}`));
    queued = true;
  }
  for (const a of WORLDS[world]?.atlases ?? []) {
    if (scene.textures.exists(a)) continue;
    scene.load.atlas(a, img(`assets/atlases/${a}.png`), `assets/atlases/${a}.json`);
    queued = true;
  }
  for (const lvl of LEVELS) {
    if (lvl.world !== world || !lvl.file || scene.cache.tilemap.exists(`map:${lvl.id}`)) continue;
    scene.load.tilemapTiledJSON(`map:${lvl.id}`, `assets/maps/${lvl.file}`);
    queued = true;
  }
  return queued;
}

/** Queue a cutscene's painted panels. */
export function queueStory(scene: Phaser.Scene, story: string): void {
  for (const beat of STORIES[story]?.beats ?? []) {
    if (scene.textures.exists(beat.image) || !beat.image.startsWith('story:')) continue;
    scene.load.image(beat.image, `assets/story/${beat.image.slice(6)}.jpg`);
  }
}
