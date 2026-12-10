// Generates the Tiled .tmj maps for World 1 — 1-1 ("Welcome to Ballard") and its storm-drain
// bonus room, 1-2 "The Locks" and 1-3 "Golden Gardens at Dusk" — following
// docs/03_LEVEL_SPECS.md screen by screen. Tiled can open and edit the output; this script is
// just faster than hand-placing hundreds of columns.
//
// Art: every tile and prop is cut from Higgsfield generations by scripts/gen-art.sh. Tiles
// carry collision; trees, bins, signs and other decor are `prop` objects drawn as sprites.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const OUT = join(ROOT, 'public', 'assets', 'maps');
mkdirSync(OUT, { recursive: true });

const T = 48;
// Tile ids in tilesets/ballard.png (gid = index; 0 = empty). Ranges hold wrap-around variants.
const TILE = {
  SIDEWALK: 1, // 1-4
  SIDEWALK_SOIL: 5, // 5-8
  GRASS: 9, // 9-12
  GRASS_SOIL: 13, // 13-16
  COBBLE: 17, // 17-20 (2x2 mirrored patch)
  FENCE_TOP: 21, // 21-22, one-way
  FENCE_BODY: 23, // 23-24, solid
  ROOF: 25, // 25-26 shingles
  EAVE: 27, // 27-28 roof underside
  DRAIN_L: 29,
  DRAIN_R: 30,
  POTHOLE: 31,
};
const ONEWAY_IDS = [TILE.FENCE_TOP, TILE.FENCE_TOP + 1];

const tileset = {
  firstgid: 1,
  name: 'ballard',
  tilewidth: T,
  tileheight: T,
  margin: 2,
  spacing: 4,
  columns: 8,
  tilecount: 32,
  image: '../tilesets/ballard.png',
  imagewidth: 416,
  imageheight: 208,
  tiles: [
    ...ONEWAY_IDS.map((id) => ({ id: id - 1, properties: [{ name: 'oneway', type: 'bool', value: true }] })),
    { id: TILE.POTHOLE - 1, properties: [{ name: 'hazard', type: 'string', value: 'pothole' }] },
  ],
};

// World 1 lock-wall and beach tilesets (scripts/gen-art.sh `tileset`): 16 tiles each.
//   1-4 surface · 5-8 body · 9-10 one-way plank · 11-14 deep body · 15 invisible one-way · 16 blank
const W1 = { TOP: 1, BODY: 5, PLANK: 9, DEEP: 11, GHOST: 15, BLANK: 16, WALL: 17, GUM: 21 };
const smallTileset = (name, extra = [], rows = 2) => ({
  firstgid: 1,
  name,
  tilewidth: T,
  tileheight: T,
  margin: 2,
  spacing: 4,
  columns: 8,
  tilecount: 8 * rows,
  image: `../tilesets/${name}.png`,
  imagewidth: 416,
  imageheight: 52 * rows,
  tiles: [
    ...[W1.PLANK, W1.PLANK + 1, W1.GHOST].map((id) => ({ id: id - 1, properties: [{ name: 'oneway', type: 'bool', value: true }] })),
    ...extra,
  ],
});
const locksTileset = smallTileset('locks');
// sand is a touch slidier underfoot
const beachTileset = smallTileset('beach', [0, 1, 2, 3].map((i) => ({ id: W1.TOP - 1 + i, properties: [{ name: 'surface', type: 'string', value: 'sand' }] })));
// World 2: market floor (2-1), the alley with the sticky gum wall + gum blobs (2-2), pier boardwalk (2-3)
const marketTileset = smallTileset('market');
const alleyTileset = smallTileset('alley', [
  ...[0, 1, 2, 3].map((i) => ({ id: W1.WALL - 1 + i, properties: [{ name: 'sticky', type: 'bool', value: true }] })),
  { id: W1.GUM - 1, properties: [{ name: 'hazard', type: 'string', value: 'gum' }] },
], 3);
const pierTileset = smallTileset('pier');
// World 3: the wet plaza paving is a little slippery (3-1, the 3-2 stations); 3-3 reuses the alley cobbles
// World 4: red-brick street + market-table planks (4-1); mossy concrete + scaffold boards (4-2, boss)
const fremontTileset = smallTileset('fremont');
const bridgeTileset = smallTileset('bridge');
const deckTileset = smallTileset('deck');
const forestTileset = smallTileset('forest');
const capitolTileset = smallTileset('capitol');
const plazaTileset = smallTileset('plaza', [0, 1, 2, 3].map((i) => ({ id: W1.TOP - 1 + i, properties: [{ name: 'surface', type: 'string', value: 'wet' }] })));

const propList = (props) =>
  Object.entries(props).map(([k, v]) => ({
    name: k,
    type: typeof v === 'number' ? (Number.isInteger(v) ? 'int' : 'float') : typeof v === 'boolean' ? 'bool' : 'string',
    value: v,
  }));

class MapBuilder {
  constructor(width, height, props, ts = tileset) {
    this.tileset = ts;
    this.width = width;
    this.height = height;
    this.props = props;
    this.layers = {};
    for (const name of ['ground', 'oneway', 'decor', 'hazards']) this.layers[name] = new Array(width * height).fill(0);
    this.objects = [];
    this.nextId = 1;
  }
  set(layer, x, y, id) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) throw new Error(`tile out of bounds ${x},${y}`);
    this.layers[layer][y * this.width + x] = id;
  }
  /** Sidewalk or grass ground: top row 13, soil row 14, wrap-around variants by column. */
  ground(x0, x1, kind = 'sidewalk') {
    const top = kind === 'grass' ? TILE.GRASS : TILE.SIDEWALK;
    const soil = kind === 'grass' ? TILE.GRASS_SOIL : TILE.SIDEWALK_SOIL;
    for (let x = x0; x <= x1; x++) {
      this.set('ground', x, 13, top + (x % 4));
      this.set('ground', x, 14, soil + (x % 4));
    }
  }
  cobble(x0, x1, y0, y1, layer = 'ground') {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) this.set(layer, x, y, TILE.COBBLE + (x % 2) + 2 * (y % 2));
  }
  /** Floating wooden-fence platform, one-way from above. */
  fence(x0, x1, y) {
    for (let x = x0; x <= x1; x++) this.set('oneway', x, y, TILE.FENCE_TOP + (x % 2));
  }
  /** Fence step standing on the ground: walkable top, solid fence body underneath. */
  fenceStep(x0, x1, height) {
    for (let x = x0; x <= x1; x++) {
      this.set('oneway', x, 13 - height, TILE.FENCE_TOP + (x % 2));
      for (let y = 14 - height; y <= 12; y++) this.set('ground', x, y, TILE.FENCE_BODY + (x % 2));
    }
  }
  /** Low decorative fence along the ground (no collision). */
  fenceDecor(x0, x1) {
    for (let x = x0; x <= x1; x++) this.set('decor', x, 12, TILE.FENCE_TOP + (x % 2));
  }
  /** Porch roof two tiles thick (rows y, y+1), solid, with columns at both ends. */
  porch(x0, x1, y) {
    for (let x = x0; x <= x1; x++) {
      this.set('ground', x, y, TILE.ROOF + (x % 2));
      this.set('ground', x, y + 1, TILE.EAVE + (x % 2));
    }
    const gap = 12 - (y + 1);
    for (const x of [x0, x1]) this.prop('column', x, 12, { h: gap, stretch: true, w: 0.3 });
  }
  drain(x) {
    this.set('ground', x, 12, TILE.DRAIN_L);
    this.set('ground', x + 1, 12, TILE.DRAIN_R);
  }
  pothole(x) {
    this.set('hazards', x, 12, TILE.POTHOLE);
  }
  // objects use Tiled rectangle convention: x,y = top-left in px
  obj(type, tx, ty, { w = 1, h = 1, name = '', props = {} } = {}) {
    this.objects.push({
      id: this.nextId++, name, type, visible: true, rotation: 0,
      x: tx * T, y: ty * T, width: w * T, height: h * T,
      properties: propList(props),
    });
  }
  /**
   * Decor sprite from the `props` atlas. (tx, bottomRow) is the tile the sprite stands on top of
   * the bottom of; `h` is its height in tiles (width follows the image unless `stretch`).
   */
  prop(sprite, tx, bottomRow, { h = 1, w = 1, front = false, stretch = false, align = 'bottom', dx = 0, atlas = 'props', flip = false, alpha = 1 } = {}) {
    const bottom = (bottomRow + 1) * T;
    this.objects.push({
      id: this.nextId++, name: sprite, type: 'prop', visible: true, rotation: 0,
      x: tx * T + (T - w * T) / 2 + dx * T, y: bottom - h * T, width: w * T, height: h * T,
      properties: propList({ sprite, front, stretch, align, ...(atlas !== 'props' ? { atlas } : {}), ...(flip ? { flip } : {}), ...(alpha !== 1 ? { alpha } : {}) }),
    });
  }
  cedar(x, h = 9) {
    this.prop('cedar', x, 12, { h, w: 1 });
  }
  // --- lock-wall / beach tilesets ---------------------------------------------------
  /** Solid ground whose walkable surface is row `top`, filled down to the bottom of the map. */
  solid(x0, x1, top) {
    for (let x = x0; x <= x1; x++) {
      this.set('ground', x, top, W1.TOP + (x % 4));
      if (top + 1 < this.height) this.set('ground', x, top + 1, W1.BODY + (x % 4));
      for (let y = top + 2; y < this.height; y++) this.set('ground', x, y, W1.DEEP + (x % 2) + 2 * (y % 2));
    }
  }
  /** Solid filler (deep body tiles) for a rectangle: alley ceilings, walls, building blocks. */
  block(x0, x1, y0, y1) {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) this.set('ground', x, y, W1.DEEP + (x % 2) + 2 * (y % 2));
  }
  /** Sticky gum wall (solid): slide down it slowly while pushing into it. */
  gumWall(x0, x1, y0, y1) {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) this.set('ground', x, y, W1.WALL + (x % 2) + 2 * (y % 2));
  }
  /** Gum wall art with no collision (backdrop for the joke screen). */
  gumDecor(x0, x1, y0, y1) {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) this.set('decor', x, y, W1.WALL + (x % 2) + 2 * (y % 2));
  }
  /** Gum blobs on the floor of row `row` (slippery, like slug slime). */
  gum(x0, x1, row) {
    for (let x = x0; x <= x1; x++) this.set('hazards', x, row, W1.GUM);
  }
  /** Invisible solid (the inside of a prop that should collide: the museum the monorail runs through). */
  wall(x0, x1, y0, y1) {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) this.set('ground', x, y, W1.BLANK);
  }
  clear(x0, x1, y0, y1) {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) this.set('ground', x, y, 0);
  }
  /** One-way dock plank / driftwood log. */
  plank(x0, x1, y) {
    for (let x = x0; x <= x1; x++) this.set('oneway', x, y, W1.PLANK + (x % 2));
  }
  /** Invisible one-way ledge (the top of a prop, like the bathhouse roof). */
  ghost(x0, x1, y) {
    for (let x = x0; x <= x1; x++) this.set('oneway', x, y, W1.GHOST);
  }
  /** Deadly water from column x0 to x1; the foam line sits 20 px under row `surfaceRow`'s top. */
  water(x0, x1, surfaceRow, style = 'canal') {
    const y = surfaceRow * T + 20;
    this.objects.push({
      id: this.nextId++, name: '', type: 'water', visible: true, rotation: 0,
      x: x0 * T, y, width: (x1 - x0 + 1) * T, height: this.height * T - y + 40,
      properties: propList({ style }),
    });
  }
  /** Leaping salmon: the top of its back reaches row `topRow`; it rests below the map. */
  salmon(tx, topRow, phase, dir = 1) {
    this.objects.push({
      id: this.nextId++, name: '', type: 'salmon', visible: true, rotation: 0,
      x: tx * T - T, y: topRow * T, width: 3 * T, height: this.height * T - topRow * T + 40,
      properties: propList({ phase, dir }),
    });
  }
  latte(tx, ty) { this.obj('latte', tx, ty); }
  lattes(txs, ty) { for (const tx of txs) this.latte(tx, ty); }
  toJSON() {
    const tileLayer = (name, i) => ({
      id: i + 1, name, type: 'tilelayer', visible: true, opacity: 1, x: 0, y: 0,
      width: this.width, height: this.height, data: this.layers[name],
    });
    return {
      type: 'map', version: '1.10', tiledversion: '1.10.2', orientation: 'orthogonal', renderorder: 'right-down',
      infinite: false, width: this.width, height: this.height, tilewidth: T, tileheight: T, nextlayerid: 6,
      nextobjectid: this.nextId, compressionlevel: -1,
      properties: Object.entries(this.props).map(([k, v]) => ({
        name: k, type: typeof v === 'number' ? (Number.isInteger(v) ? 'int' : 'float') : typeof v === 'boolean' ? 'bool' : 'string', value: v,
      })),
      layers: [
        tileLayer('ground', 0), tileLayer('oneway', 1), tileLayer('decor', 2), tileLayer('hazards', 3),
        { id: 5, name: 'objects', type: 'objectgroup', visible: true, opacity: 1, x: 0, y: 0, draworder: 'topdown', objects: this.objects },
      ],
      tilesets: [this.tileset],
    };
  }
}

// ------------------------------------------------------------------------------------
// 1-1 "Welcome to Ballard" — 9 screens × ~26.7 tiles = 240 tiles wide, 15 tall
// ------------------------------------------------------------------------------------
const m = new MapBuilder(240, 15, { music: 'ballard', parallaxSet: 'ballard', timeLimit: 0, wind: 0, autoScroll: 0, par: 90, name: 'Welcome to Ballard' });

// Screen 1: Jimothy's stump + the LUXE MICRO-LOFTS sign. Flat. 5 lattes in an arc teach jump height.
m.ground(0, 140);
m.prop('stump', 3, 12, { h: 1.3 });
m.obj('player_spawn', 2, 12, { name: 'start' });
m.obj('sign', 6, 9, { w: 3.4, h: 4, props: { text: 'COMING SOON\nLUXE MICRO-LOFTS\nSTUDIOS FROM $2,950' } });
m.prop('fern', 10, 12, { h: 1.2 });
m.cedar(20, 9);
m.prop('fern', 22, 12, { h: 1 });
m.latte(12, 11); m.latte(13, 10); m.latte(14, 9); m.latte(15, 10); m.latte(16, 11);
m.prop('puddle', 25, 12, { h: 0.35 });

// Screen 2: first Seagull walking toward you on flat ground. Chalkboard ? block → Teriyaki Bowl.
m.lattes([29, 30, 31], 11);
m.obj('qblock', 34, 9, { props: { item: 'teriyaki' } });
m.obj('enemy:seagull', 40, 12, { props: { dir: -1 } });
m.fenceDecor(44, 47);
m.lattes([48, 49, 50], 11);
m.cedar(53, 8.5);

// Screen 3: rising wooden-fence steps beside the recycling bins, latte row on top. Geoduck #1
// hides behind the compost bin under a low porch you must crouch-walk through.
m.fenceStep(57, 58, 1); m.lattes([57, 58], 11);
m.prop('bin_blue', 59, 12, { h: 1.5 });
m.fenceStep(61, 62, 2); m.lattes([61, 62], 10);
m.prop('bin_green', 63, 12, { h: 1.5 });
m.fenceStep(65, 66, 3); m.lattes([65, 66], 9);
m.prop('bin_black', 67, 12, { h: 1.5 });
m.porch(73, 80, 10); // roof rows 10-11, 1-tile gap underneath → crouch
m.prop('lantern', 76, 12, { h: 0.8, align: 'top' });
m.latte(75, 12); m.latte(77, 12);
m.obj('geoduck', 79, 12, { props: { index: 0 } });
m.prop('compost', 79, 12, { h: 1.15, front: true, dx: 0.25 }); // drawn in front so the geoduck peeks out
m.prop('fern', 82, 12, { h: 1 });

// Screen 4: porch overhang requires crouch (gap 1 tile). Joke: a "FREE" box of CRT monitors on the curb.
m.fenceDecor(86, 88);
m.cobble(92, 97, 8, 9);
m.porch(92, 97, 10);
m.latte(94, 12); m.latte(96, 12);
m.prop('freebox', 100.5, 12, { h: 2 });
m.obj('sign', 102.5, 9.6, { w: 2.8, h: 3.4, props: { text: 'FREE\n(works, probably)' } });
m.pothole(106);
m.latte(107, 10); m.latte(108, 10);

// Screen 5: checkpoint coffee stand, then two seagulls in a row — stomp combo.
m.obj('checkpoint', 113, 11, { w: 1, h: 2, name: 'cp1' });
m.lattes([118, 119, 120], 11);
m.obj('enemy:seagull', 123, 12, { props: { dir: -1 } });
m.obj('enemy:seagull', 127, 12, { props: { dir: -1 } });
m.cedar(132, 9);
m.prop('puddle', 136, 12, { h: 0.35 });

// Screen 6: small pit (3 tiles) — first required jump. Fence platforms.
m.ground(144, 149);
m.latte(141, 11); m.latte(142, 10); m.latte(143, 11);
m.fence(146, 148, 10); m.lattes([146, 147, 148], 9);
m.fence(150, 152, 11); m.lattes([150, 151, 152], 10);
m.ground(153, 239, 'grass');
m.prop('fern', 155, 12, { h: 1.1 });

// Screen 7: Hopping Cone intro, flat area. Mossy brick row overhead (breakable when Big).
m.obj('enemy:cone', 170, 12);
for (const x of [174, 175, 177, 178, 179]) m.obj('brick', x, 9);
m.obj('qblock', 176, 9, { props: { item: 'latte' } });
m.lattes([174, 175, 176, 177, 178, 179], 8);
m.obj('enemy:cone', 183, 12);
m.fenceDecor(187, 189);

// Screen 8: Geoduck #2 inside a storm drain (Down to enter) → bonus room with 20 lattes.
m.drain(196);
m.obj('drain', 196, 12, { w: 2, h: 1, props: { targetLevel: '1-1-bonus', targetSpawn: 'bonus_in' } });
m.obj('player_spawn', 199, 12, { name: 'drain_out' });
m.lattes([203, 204, 205], 11);
m.obj('enemy:seagull', 209, 12, { props: { dir: -1 } });
m.pothole(213);
m.cedar(216, 8.5);

// Screen 9: Geoduck #3 on top of the last cedar — bounce off the final Seagull with jump held.
// Exit: Ferry Ticket at a bus stop; the 44 bus pulls up and Jimothy boards.
m.cedar(226, 9.5);
m.fence(221, 223, 10);
m.obj('enemy:seagull', 222, 9, { props: { dir: -1, turnAtEdges: true } });
m.fence(225, 227, 7);
m.obj('geoduck', 226, 6, { props: { index: 2 } });
m.latte(222, 8); m.latte(224, 6);
m.prop('busstop', 233, 12, { h: 3.1 });
// full height: a running jump over the bus stop still boards (the map ends 4 tiles later)
m.obj('exit', 234, 0, { w: 2, h: 13, props: { vehicle: 'bus' } });
m.prop('fern', 237, 12, { h: 1 });

writeFileSync(join(OUT, '1-1.tmj'), JSON.stringify(m.toJSON()));

// ------------------------------------------------------------------------------------
// 1-1 bonus room: a mossy storm-drain chamber with 20 lattes and Geoduck #2
// ------------------------------------------------------------------------------------
const b = new MapBuilder(27, 15, { music: 'ballard', parallaxSet: 'drain', timeLimit: 0, wind: 0, autoScroll: 0, par: 0, name: 'Storm Drain' });
b.cobble(0, 26, 13, 14);
b.cobble(0, 26, 0, 0);
b.cobble(0, 0, 1, 12);
b.cobble(26, 26, 1, 12);
b.obj('player_spawn', 2, 11, { name: 'bonus_in' });
b.fence(5, 14, 9);
b.lattes([5, 6, 7, 8, 9, 10, 11, 12, 13, 14], 11);
b.lattes([5, 6, 7, 8, 9, 10, 11, 12, 13, 14], 8);
b.fence(18, 21, 6);
b.obj('geoduck', 19, 5, { props: { index: 1 } });
b.prop('puddle', 3, 12, { h: 0.35 });
b.prop('puddle', 16, 12, { h: 0.35 });
b.drain(23);
b.obj('drain', 23, 12, { w: 2, h: 1, props: { targetLevel: '1-1', targetSpawn: 'drain_out' } });
b.obj('sign', 20.4, 10, { w: 2.4, h: 3, props: { text: 'EXIT ↓' } });
writeFileSync(join(OUT, '1-1-bonus.tmj'), JSON.stringify(b.toJSON()));


// ------------------------------------------------------------------------------------
// 1-2 "The Locks" — 11 screens (290 tiles). Lock gates, a salmon ladder, crows that turn
// into shells, banana slugs, Herschel. Exit: hop on a lock boat.
// ------------------------------------------------------------------------------------
{
  const k = new MapBuilder(290, 15, { music: 'ballard', parallaxSet: 'locks', timeLimit: 0, wind: 0, autoScroll: 0, par: 120, name: 'The Locks' }, locksTileset);
  // Screen 1: the quay. Bollards, a life ring, a seagull.
  k.solid(0, 49, 13);
  k.obj('player_spawn', 2, 12, { name: 'start' });
  k.prop('bollard', 6, 12, { h: 1.1 });
  k.prop('lifering', 9, 12, { h: 1.6 });
  k.latte(12, 11); k.latte(13, 10); k.latte(14, 9); k.latte(15, 10); k.latte(16, 11);
  k.obj('enemy:seagull', 21, 12, { props: { dir: -1 } });
  k.prop('rope', 24, 12, { h: 0.7 });
  // Screen 2: crow intro. Stomp it, kick the shell, watch it bowl the two gulls into the canal.
  k.obj('enemy:crow', 33, 12, { props: { dir: -1 } });
  k.lattes([29, 30], 11);
  k.obj('enemy:seagull', 39, 12, { props: { dir: 1, turnAtEdges: true } });
  k.obj('enemy:seagull', 43, 12, { props: { dir: 1, turnAtEdges: true } });
  k.prop('bollard', 47, 12, { h: 1.1 });
  k.water(50, 52, 13);
  k.lattes([50, 51, 52], 10);
  // Screen 3: up onto the lock wall. Lock gate #1 rises out of its slot and sinks again;
  // Geoduck #1 waits in the slot under it, and the gate lifts you out like an elevator.
  // A hidden block above the gate holds the Flannel for the crow + gull gauntlet.
  k.solid(53, 55, 13); k.solid(56, 57, 12); k.solid(58, 59, 11); k.solid(60, 63, 10);
  // no floor tiles in the slot: the lowered gate is the floor, so it can lift whoever stands on it
  k.obj('lockgate', 64, 5, { w: 2, h: 7, props: { travel: 7, phase: 0 } });
  k.obj('geoduck', 64.5, 11, { props: { index: 0 } });
  k.obj('qblock', 61, 6, { props: { item: 'flannel', hidden: true } });
  k.solid(66, 81, 10);
  k.prop('bollard', 67, 9, { h: 1.1 });
  k.obj('enemy:crow', 71, 9, { props: { dir: -1 } });
  k.obj('enemy:seagull', 78, 6, { props: { dir: -1, swoop: true } });
  k.lattes([69, 70, 72, 73, 75, 76], 8);
  // Screen 4: down to the canal path. Banana slug intro: its trail is slippery.
  k.solid(82, 83, 11); k.solid(84, 85, 12); k.solid(86, 97, 13);
  k.obj('enemy:slug', 93, 12, { props: { dir: -1 } });
  k.prop('rope', 89, 12, { h: 0.7 });
  k.water(98, 100, 13);
  k.lattes([98, 99, 100], 10);
  // Screen 5: lock gate #2 (no secret this time, just lattes in its slot) and slug #2 on the wall.
  k.solid(101, 108, 13); k.solid(109, 110, 12); k.solid(111, 112, 11); k.solid(113, 115, 10);
  k.obj('lockgate', 116, 5, { w: 2, h: 7, props: { travel: 7, phase: 2600 } });
  k.lattes([116, 117], 11);
  k.solid(118, 127, 10);
  k.obj('enemy:slug', 123, 9, { props: { dir: -1 } });
  k.prop('lifering', 120, 9, { h: 1.6 });
  k.solid(128, 129, 11); k.solid(130, 131, 12); k.solid(132, 165, 13);
  // Screen 6 (joke): Herschel the sea lion, lounging with a salmon, immune to everything.
  // Tourists' camera flashes pop around him. Then the checkpoint.
  k.obj('sign', 137.5, 9.6, { w: 3, h: 3.4, props: { text: 'HERSCHEL\n(immune to\neverything)' } });
  k.prop('sealion', 146, 12, { h: 3.1 });
  k.obj('flashzone', 136, 6, { w: 20, h: 7 });
  k.lattes([152, 153, 154], 11);
  k.obj('checkpoint', 158, 11, { w: 1, h: 2, name: 'cp1' });
  // Screens 7-8: the salmon ladder. Pillars step up left to right over the fish ladder; salmon
  // leap out of each pool and hold for 1.2 s. Skip the last salmon and drop to the low dock for
  // Geoduck #2 — the salmon lifts you back up out of the water.
  k.water(166, 200, 13);
  k.salmon(168, 11, 0);
  k.solid(171, 172, 12);
  k.salmon(175, 10, 600);
  k.solid(178, 179, 11);
  k.salmon(182, 9, 1200);
  k.solid(185, 186, 10);
  k.salmon(189, 8, 1800);
  k.solid(192, 193, 9);
  k.lattes([168, 175, 182, 189], 9);
  k.plank(196, 198, 12);
  k.obj('geoduck', 197, 11, { props: { index: 1 } });
  k.salmon(197, 8, 2400);
  k.solid(201, 207, 7);
  k.prop('fishwindow', 204, 11, { h: 2, front: true });
  k.lattes([202, 203, 204, 205], 6);
  // Screen 9: down to the canal. A crow carrying Geoduck #3 patrols over the water between two
  // docks: jump off a dock and stomp it in mid-air.
  k.solid(208, 209, 9); k.solid(210, 211, 11); k.solid(212, 221, 13);
  k.lattes([214, 215, 216], 11);
  k.water(222, 235, 13);
  k.plank(225, 227, 10);
  k.plank(231, 233, 10);
  k.obj('enemy:crow', 229, 7, { props: { dir: -1, fly: true, carries: 2 } });
  // Screen 10: last stretch of quay with a swooping gull.
  k.solid(236, 279, 13);
  k.obj('enemy:seagull', 252, 9, { props: { dir: -1, swoop: true } });
  k.lattes([244, 245, 246, 258, 259, 260], 11);
  k.prop('bollard', 264, 12, { h: 1.1 });
  k.obj('sign', 268, 9.6, { w: 2.6, h: 3.4, props: { text: 'BOATS\n→' } });
  k.prop('rope', 274, 12, { h: 0.7 });
  // Screen 11: exit — hop aboard the lock boat.
  k.water(280, 289, 13);
  k.obj('exit', 282, 9, { w: 5, h: 4, props: { vehicle: 'boat' } });
  writeFileSync(join(OUT, '1-2.tmj'), JSON.stringify(k.toJSON()));
}

// ------------------------------------------------------------------------------------
// 1-3 "Golden Gardens at Dusk" — 8 screens + the goose arena (262 tiles). Sand, driftwood
// see-saw, bonfires, swooping gulls, one runaway cart. Exit: drift off in a kayak.
// ------------------------------------------------------------------------------------
{
  const g = new MapBuilder(262, 15, { music: 'dusk', parallaxSet: 'beach', timeLimit: 0, wind: 0, autoScroll: 0, par: 105, name: 'Golden Gardens at Dusk' }, beachTileset);
  // Swoopers dive for your Teriyaki: the bottom of the dive clips big Jimothy, not small.
  const swoop = (tx, ty = 8.5) => g.obj('enemy:seagull', tx, ty, { props: { dir: -1, swoop: true } });
  // Screen 1: the beach at sundown.
  g.solid(0, 59, 12);
  g.obj('player_spawn', 2, 11, { name: 'start' });
  g.obj('sign', 5, 8, { w: 3.4, h: 4, props: { text: 'GOLDEN GARDENS\nPARK CLOSES\nAT DUSK' } });
  g.prop('picnic', 12, 11, { h: 1.5 });
  g.prop('dunegrass', 16, 11, { h: 1.4 });
  g.lattes([18, 19, 20], 10);
  swoop(23);
  // Screen 2: the parking lot. Runaway cart intro, then the first bonfire on its own.
  g.prop('stones', 30, 11, { h: 1 });
  g.obj('enemy:cart', 40, 11, { props: { dir: -1 } });
  g.prop('dunegrass', 44, 11, { h: 1.4 });
  g.obj('bonfire', 48, 10, { w: 1, h: 2 });
  g.latte(47, 8); g.latte(48, 7); g.latte(49, 8);
  // Screen 3: a sand dip. The lattes say "jump over it"; Geoduck #1 says "don't".
  g.solid(60, 66, 14);
  g.obj('geoduck', 63, 13, { props: { index: 0 } });
  g.lattes([60, 61, 62, 64, 65, 66], 9);
  g.solid(67, 261, 12);
  swoop(56);
  g.plank(72, 74, 9);
  g.lattes([72, 73, 74], 8);
  swoop(76);
  // Screen 4: driftwood see-saw beside the bathhouse. Drop onto the high end holding jump to
  // launch onto the roof: Geoduck #2.
  g.obj('seesaw', 89, 9, { w: 6, h: 3, props: { tilt: -1 } });
  g.prop('bathhouse', 101, 11, { h: 5, front: false });
  g.ghost(99, 103, 7);
  g.obj('geoduck', 101, 6, { props: { index: 1 } });
  g.prop('dunegrass', 108, 11, { h: 1.2 });
  // Screen 5: bonfires to hop, checkpoint between them.
  g.obj('bonfire', 112, 10, { w: 1, h: 2 });
  swoop(113);
  g.plank(115, 116, 9);
  g.obj('checkpoint', 119, 10, { w: 1, h: 2, name: 'cp1' });
  g.obj('bonfire', 125, 10, { w: 1, h: 2 });
  g.lattes([124, 125, 126], 7);
  swoop(130);
  // Screen 6: a tidal inlet to jump, picnic tables, driftwood.
  g.prop('picnic', 140, 11, { h: 1.5 });
  g.water(146, 149, 12, 'dusk');
  for (let x = 146; x <= 149; x++) for (let y = 12; y < 15; y++) g.set('ground', x, y, 0);
  g.lattes([146, 147, 148, 149], 9);
  swoop(152);
  g.prop('driftstump', 156, 11, { h: 1.2 });
  // Screen 7: driftwood ledges, another bonfire.
  g.plank(166, 168, 9);
  g.plank(172, 174, 7);
  g.lattes([166, 167, 168], 8);
  g.lattes([172, 173, 174], 6);
  swoop(174);
  g.obj('bonfire', 179, 10, { w: 1, h: 2 });
  g.prop('stones', 185, 11, { h: 1 });
  // Screen 8: the approach.
  swoop(195);
  g.obj('sign', 200, 8, { w: 3.2, h: 4, props: { text: 'BEWARE\nOF GOOSE' } });
  g.prop('dunegrass', 206, 11, { h: 1.4 });
  g.lattes([207, 208, 209, 210], 10);
  // Goose arena (1.5 screens): driftwood walls drop in behind you; a hidden block holds
  // Geoduck #3 in case the no-damage reward slips away.
  g.obj('arena', 214, 0, { w: 40, h: 12 });
  g.plank(220, 223, 8);
  g.plank(234, 237, 8);
  g.plank(246, 249, 8);
  g.obj('qblock', 229, 8, { props: { item: 'geoduck:2', hidden: true } });
  g.obj('enemy:goose', 244, 11, { props: { dir: -1 } });
  // Exit: the kayak at the waterline.
  g.water(256, 261, 12, 'dusk');
  for (let x = 256; x <= 261; x++) for (let y = 12; y < 15; y++) g.set('ground', x, y, 0);
  g.obj('exit', 257, 8, { w: 4, h: 4, props: { vehicle: 'kayak' } });
  writeFileSync(join(OUT, '1-3.tmj'), JSON.stringify(g.toJSON()));
}

// ------------------------------------------------------------------------------------
// 2-1 "Market Arcade" — 12 screens (320 tiles). Fishmongers lob salmon you can ride, dahlia
// buckets bounce, produce crates break, crows steal lattes, one Freeze blocks the aisle, and the
// brass pig pays out if you stand on it. Exit: hop on a fish-delivery hand truck.
// ------------------------------------------------------------------------------------
{
  const a = new MapBuilder(320, 15, { music: 'market', parallaxSet: 'pike', timeLimit: 0, wind: 0, autoScroll: 0, par: 135, name: 'Market Arcade' }, marketTileset);
  const crate = (x, y) => a.obj('brick', x, y, { props: { style: 'crate' } });
  // Screen 1: under the PUBLIC MARKET sign.
  a.solid(0, 33, 12);
  a.obj('player_spawn', 2, 11, { name: 'start' });
  a.obj('sign', 6, 8, { w: 3.4, h: 4, props: { text: 'PIKE PLACE\nwatch for\nflying fish' } });
  a.prop('fishstall', 12, 11, { h: 2.3 });
  a.lattes([16, 17, 18, 19, 20], 10);
  a.prop('fishstall', 24, 11, { h: 2.3 });
  // Screen 2: the first salmon toss, across a gap between stalls. Ride the fish.
  a.obj('salmonthrow', 31, 9, { w: 13, h: 3, props: { apex: 2.5, phase: 0 } });
  a.solid(39, 60, 12);
  a.lattes([34, 35, 36, 37, 38], 7);
  a.obj('enemy:crow', 50, 11, { props: { dir: -1 } });
  a.lattes([47, 48, 49, 50, 51, 52], 11); // the crow eats these if you dawdle
  // Screen 3: the Freeze stands in the aisle. Go over on the stall awning (or wait for the pulse).
  a.obj('qblock', 56, 8, { props: { item: 'teriyaki' } });
  a.plank(60, 68, 8);
  a.lattes([61, 62, 63, 64, 65, 66, 67], 7);
  a.solid(61, 108, 12);
  a.obj('enemy:freeze', 64, 11);
  crate(71, 8); crate(72, 8); a.obj('qblock', 73, 8, { props: { item: 'latte' } }); crate(74, 8);
  a.prop('fishstall', 78, 11, { h: 2.3 });
  // Screen 4: the long throw. Ride its peak up to the upper arcade: Geoduck #1.
  a.obj('salmonthrow', 84, 9, { w: 18, h: 3, props: { apex: 6.2, phase: 900 } });
  a.plank(90, 96, 4);
  a.obj('geoduck', 93, 3, { props: { index: 0 } });
  a.lattes([90, 91, 95, 96], 3);
  a.obj('enemy:seagull', 104, 11, { props: { dir: -1 } });
  // Screen 5: dahlia buckets bounce you up to the flower-stall roofs.
  a.obj('bouncepad', 112, 10, { w: 1, h: 2, props: { style: 'dahlia' } });
  a.plank(114, 117, 6);
  a.lattes([114, 115, 116, 117], 5);
  a.obj('bouncepad', 120, 10, { w: 1, h: 2, props: { style: 'dahlia' } });
  a.plank(122, 125, 5);
  a.lattes([122, 123, 124, 125], 4);
  a.solid(109, 175, 12);
  a.obj('enemy:crow', 128, 11, { props: { dir: -1 } });
  crate(131, 8); crate(132, 8); crate(133, 8);
  // Screen 6 (joke): the brass pig. Stand on it for three seconds. A hidden block above it.
  a.obj('pig', 143, 10, { w: 2, h: 2 });
  a.obj('qblock', 143.5, 6, { props: { item: 'doubleshot', hidden: true } });
  a.obj('sign', 137, 8, { w: 3, h: 4, props: { text: 'PLEASE DO\nNOT RIDE\nTHE PIG' } });
  a.obj('qblock', 156, 8, { props: { item: 'teriyaki' } });
  a.obj('enemy:seagull', 164, 11, { props: { dir: -1 } });
  a.obj('enemy:seagull', 169, 11, { props: { dir: -1 } });
  // Screen 7: checkpoint, second toss over another gap.
  a.obj('checkpoint', 173, 10, { w: 1, h: 2, name: 'cp1' });
  a.obj('salmonthrow', 176, 9, { w: 13, h: 3, props: { apex: 3, phase: 1500 } });
  a.lattes([179, 180, 181, 182, 183], 6);
  a.solid(184, 245, 12);
  // Screen 8: the fish-ice display — bump it from below for Geoduck #2. Crows work the stalls.
  a.prop('fishstall', 191, 11, { h: 2.3 });
  a.obj('qblock', 196, 8, { props: { item: 'geoduck:1', style: 'icebox' } });
  a.obj('enemy:crow', 200, 11, { props: { dir: -1 } });
  a.obj('enemy:crow', 206, 11, { props: { dir: 1 } });
  a.lattes([199, 200, 201, 202, 203, 204, 205, 206], 11);
  crate(210, 8); crate(211, 8);
  // Screen 9: bounce up and over a crow line.
  a.obj('bouncepad', 216, 10, { w: 1, h: 2, props: { style: 'dahlia' } });
  a.plank(218, 224, 6);
  a.lattes([218, 219, 220, 221, 222, 223, 224], 5);
  a.obj('enemy:seagull', 226, 11, { props: { dir: -1 } });
  // Screen 10: the Sanitary Market alley — a high walkway of planks, crows on patrol, and
  // Geoduck #3 tucked behind the crow nest at the far end.
  a.obj('sign', 237, 8, { w: 3, h: 4, props: { text: 'SANITARY\nMARKET\n↗' } });
  a.obj('bouncepad', 241, 10, { w: 1, h: 2, props: { style: 'dahlia' } });
  a.plank(243, 263, 7);
  a.obj('enemy:crow', 248, 6, { props: { dir: 1 } });
  a.obj('enemy:crow', 255, 6, { props: { dir: -1 } });
  a.lattes([246, 247, 251, 252, 258, 259], 6);
  a.obj('geoduck', 262, 6, { props: { index: 2 } });
  a.prop('crownest', 262, 6, { h: 1.3, front: true, dx: 0.3 });
  a.solid(249, 320 - 1, 12);
  a.lattes([270, 271, 272, 273], 11);
  a.prop('fishstall', 280, 11, { h: 2.3 });
  // Screens 11-12: home stretch, then the delivery hand truck out of the market.
  a.lattes([290, 291, 292, 293, 294, 295], 10);
  a.obj('sign', 300, 8, { w: 3, h: 4, props: { text: 'DELIVERIES\n→' } });
  a.obj('exit', 308, 9, { w: 4, h: 3, props: { vehicle: 'handtruck' } });
  writeFileSync(join(OUT, '2-1.tmj'), JSON.stringify(a.toJSON()));
}

// ------------------------------------------------------------------------------------
// 2-2 "The Gum Wall" — down Post Alley and back up (140 × 30 tiles). The gum wall is sticky:
// push into it while falling to slide down slowly. Gum blobs on the floor are slippery.
// Scooters honk before they shoot through the low corridor. Exit: the service elevator.
// ------------------------------------------------------------------------------------
{
  const g = new MapBuilder(140, 30, { music: 'alley', parallaxSet: 'alley', timeLimit: 0, wind: 0, autoScroll: 0, par: 150, name: 'The Gum Wall' }, alleyTileset);
  // Top of the alley (surface row 8).
  g.solid(0, 30, 8);
  g.obj('player_spawn', 2, 7, { name: 'start' });
  g.obj('sign', 5, 4, { w: 3, h: 4, props: { text: 'POST\nALLEY\n↓' } });
  g.lattes([10, 11, 12], 6);
  g.obj('enemy:slug', 20, 7, { props: { dir: -1 } });
  g.gum(24, 26, 7);
  // The drop: a shaft with the giant gum wall on its far side. Most players land on the
  // ledge; hug the gum wall past it for Geoduck #1.
  g.gumWall(41, 42, 3, 21);
  g.plank(32, 37, 18);
  g.lattes([33, 34, 35, 36], 17);
  g.obj('geoduck', 39.5, 23, { props: { index: 0 } });
  g.latte(40, 15); g.latte(40, 17); g.latte(40, 19);
  // The low corridor (rows 22-25) under the buildings.
  g.solid(31, 130, 26); // 129-130 run under the gum column
  g.block(43, 96, 8, 21);
  g.obj('enemy:cone', 46, 25);
  g.obj('qblock', 52, 22, { props: { item: 'jacket' } }); // the Rain Jacket: throw Rain Drops (A) at the slug line
  g.obj('enemy:slug', 58, 25, { props: { dir: -1 } });
  g.obj('enemy:slug', 61, 25, { props: { dir: -1 } });
  g.obj('enemy:slug', 64, 25, { props: { dir: -1 } });
  g.gum(66, 69, 25);
  g.obj('enemy:scooter', 69, 25);
  g.lattes([54, 55, 56, 67, 68], 24);
  g.obj('checkpoint', 72, 24, { w: 1, h: 2, name: 'cp1' });
  // The theater's stage door (Down) — a hidden alcove with Geoduck #2.
  g.prop('stagedoor', 77, 25, { h: 3.1 });
  g.obj('door', 76.5, 24, { w: 1, h: 2, props: { target: 'alcove' } });
  g.obj('player_spawn', 79, 25, { name: 'alcove_out' });
  g.obj('enemy:cone', 81, 25);
  // Joke screen: a tourist's selfie with the gum (gum wall backdrop, no collision).
  g.gumDecor(83, 92, 22, 25);
  g.prop('tourist', 87, 25, { h: 2.2 });
  // parked past the stage door, so it honks once he walks on: a respawn at cp1 (72) gets a breather
  g.obj('enemy:scooter', 96, 25);
  g.obj('enemy:cone', 90, 25);
  g.obj('enemy:slug', 93, 25, { props: { dir: -1 } });
  // The courtyard: climb back up on fire-escape landings (3 rows apart).
  g.plank(98, 101, 23); g.plank(103, 106, 20); g.plank(98, 101, 17); g.plank(103, 106, 14);
  g.plank(98, 101, 11);
  g.lattes([99, 100], 22); g.lattes([104, 105], 19); g.lattes([99, 100], 16); g.lattes([104, 105], 13);
  g.gumWall(129, 130, 0, 25);
  g.obj('enemy:scooter', 104, 25);
  // Sprint-jump off the tipped e-scooter for Geoduck #3 (the latte arc shows the way).
  g.obj('bouncepad', 110, 24, { w: 1, h: 2, props: { style: 'scooter_pad' } });
  g.latte(112, 20); g.latte(114, 17); g.latte(116, 15); g.latte(118, 15);
  g.plank(118, 122, 17);
  g.obj('geoduck', 120.5, 16, { props: { index: 2 } });
  // Top right: the service elevator down to the waterfront.
  g.plank(103, 128, 8);
  g.lattes([110, 112, 114, 116], 7);
  g.obj('exit', 123, 5, { w: 4, h: 3, props: { vehicle: 'elevator' } });
  // The secret alcove (walled off; only the stage door leads here).
  g.block(131, 139, 20, 21);
  g.solid(131, 139, 26);
  g.gumWall(139, 139, 22, 25);
  g.obj('player_spawn', 133, 25, { name: 'alcove' });
  g.obj('door', 132.5, 24, { w: 1, h: 2, props: { target: 'alcove_out' } });
  g.prop('stagedoor', 133, 25, { h: 3.1 });
  g.lattes([135, 136, 137, 138], 23);
  g.obj('geoduck', 137, 24, { props: { index: 1 } });
  writeFileSync(join(OUT, '2-2.tmj'), JSON.stringify(g.toJSON()));
}

// ------------------------------------------------------------------------------------
// 2-3 "Waterfront Run" — 13 screens (347 tiles), gentle auto-chase. A seagull flock rolls in
// from the left a little faster than you walk; it steals your power-up if it catches you and
// hangs back while you're out on a side pier. Great Wheel gondolas, piers over the water.
// Exit: leap onto the departing water taxi.
// ------------------------------------------------------------------------------------
{
  const w = new MapBuilder(347, 15, { music: 'chase', parallaxSet: 'waterfront', timeLimit: 0, wind: 0, autoScroll: 0, par: 120, name: 'Waterfront Run' }, pierTileset);
  const gap = (x0, x1) => w.water(x0, x1, 13);
  w.obj('flock', -12, 4, { w: 1, h: 6 });
  // Screen 1: Double Shot early — it feels great in a chase.
  w.solid(0, 33, 12);
  w.obj('player_spawn', 3, 11, { name: 'start' });
  w.obj('qblock', 9, 8, { props: { item: 'doubleshot' } });
  w.obj('sign', 14, 8, { w: 3, h: 4, props: { text: 'WATERFRONT\n→' } });
  w.lattes([18, 19, 20, 21, 22], 10);
  gap(34, 37);
  w.lattes([34, 35, 36, 37], 9);
  // Screen 2: the first Freeze, standing on the boardwalk staring at its phone.
  w.solid(38, 85, 12);
  w.obj('enemy:freeze', 47, 11);
  w.lattes([52, 53, 54], 10);
  // Screen 3: the Great Wheel. Geoduck #1 rides the bottom gondola.
  w.obj('wheel', 61, 1.5, { w: 10, h: 8, props: { radius: 3.6, gondolas: 6, carryGeoduck: 0 } });
  w.plank(74, 79, 4);
  w.lattes([74, 75, 76, 77, 78, 79], 3);
  // Screen 4: stairs up to the promenade; straight ahead, a dead-end side pier (the flock
  // waits while you're on it) with Geoduck #2 at the very end.
  w.plank(85, 87, 10);
  w.plank(89, 113, 7);
  w.solid(86, 104, 12);
  w.obj('pier', 88, 10, { w: 17, h: 2 });
  w.plank(95, 96, 10); w.plank(100, 101, 10);
  w.obj('geoduck', 103, 11, { props: { index: 1 } });
  w.lattes([92, 93, 94, 97, 98, 99], 11);
  gap(105, 112);
  w.lattes([106, 107, 108, 109, 110, 111], 6);
  // Screen 5 (joke): the World's Largest Fry, and the gulls who worship it.
  w.solid(113, 145, 12);
  w.prop('fry', 122, 11, { h: 5.4 });
  w.prop('seagull', 119, 11, { h: 0.9, atlas: 'enemies' });
  w.prop('seagull', 125, 11, { h: 0.9, atlas: 'enemies', flip: true });
  w.prop('seagull', 120.5, 11, { h: 0.9, atlas: 'enemies' });
  w.obj('sign', 128, 8, { w: 3, h: 4, props: { text: "WORLD'S\nLARGEST\nFRY" } });
  w.obj('enemy:cart', 140, 11, { props: { dir: -1 } });
  // Screen 6: the Flannel, mid-run.
  w.obj('qblock', 143, 8, { props: { item: 'flannel' } });
  gap(146, 150);
  w.plank(147, 149, 10);
  w.solid(151, 195, 12);
  w.lattes([153, 154, 155, 156], 10);
  // Screen 7: Freeze #2 between two crate stacks.
  w.obj('brick', 168, 11); w.obj('brick', 168, 10);
  w.obj('enemy:freeze', 172, 11);
  w.obj('brick', 176, 11); w.obj('brick', 176, 10);
  w.lattes([167, 168, 175, 176], 8);
  w.obj('checkpoint', 186, 10, { w: 1, h: 2, name: 'cp1' });
  // Screen 8: water, then a runaway cart.
  gap(196, 200);
  w.plank(197, 199, 9);
  w.solid(201, 260, 12);
  w.obj('enemy:cart', 212, 11, { props: { dir: -1 } });
  // Screen 9: the aquarium window — bump it from below for Geoduck #3.
  w.obj('qblock', 226, 8, { props: { item: 'geoduck:2', style: 'aquarium' } });
  w.lattes([223, 224, 228, 229], 10);
  w.obj('pier', 236, 10, { w: 8, h: 2 });
  w.lattes([237, 238, 239, 240, 241, 242], 11);
  // Screens 10-12: piers and gaps, latte lines.
  gap(261, 265);
  w.plank(262, 264, 9);
  w.solid(266, 300, 12);
  w.lattes([270, 272, 274, 276, 278, 280], 10);
  gap(301, 304);
  w.lattes([301, 302, 303, 304], 9);
  w.solid(305, 332, 12);
  w.lattes([310, 311, 312, 313, 314, 315], 10);
  w.obj('sign', 322, 8, { w: 3, h: 4, props: { text: 'WATER\nTAXI\n→' } });
  // Screen 13: leap onto the departing water taxi.
  gap(333, 346);
  w.obj('exit', 335, 8, { w: 6, h: 4, props: { vehicle: 'watertaxi' } });
  writeFileSync(join(OUT, '2-3.tmj'), JSON.stringify(w.toJSON()));
}

// ------------------------------------------------------------------------------------
// 3-1 "Fountain Plaza" — 11 screens (293 tiles), Seattle Center at night. Fountain jets fire on
// a 2 s cycle and launch you up; the wet paving slides a little. Freezes come in pairs now.
// Exit: the monorail station.
// ------------------------------------------------------------------------------------
{
  const f = new MapBuilder(293, 15, { music: 'needle', parallaxSet: 'center', timeLimit: 0, wind: 0, autoScroll: 0, par: 120, name: 'Fountain Plaza' }, plazaTileset);
  const jet = (x, phase = 0, height = 5, w = 1) => f.obj('geyser', x - (w - 1) / 2, 11, { w, props: { phase, height } });
  const lamp = (x, h = 5.4) => f.prop('lamp', x, 11, { h });
  // Screen 1: the plaza. One jet on flat ground with a latte column showing how high it goes.
  f.solid(0, 40, 12);
  f.obj('player_spawn', 2, 11, { name: 'start' });
  f.obj('sign', 6, 8, { w: 3.4, h: 4, props: { text: 'SEATTLE CENTER\nfountain jets\nlaunch you ↑' } });
  lamp(11);
  jet(16, 0);
  f.lattes([16], 10); f.lattes([16], 9); f.lattes([16], 8); f.lattes([16], 7);
  lamp(21);
  f.plank(23, 27, 7);
  f.lattes([23, 24, 25, 26, 27], 6);
  jet(30, 600);
  // Screen 2: the first Freeze pair, "the line", on flat ground with room to back off.
  f.obj('qblock', 35, 8, { props: { item: 'teriyaki' } });
  // a jet at the lip of the pit is the way across
  f.solid(41, 41, 12);
  jet(41, 0);
  f.solid(46, 80, 12);
  f.obj('enemy:freeze', 52, 11);
  f.obj('enemy:freeze', 54, 11, { props: { phase: 500 } });
  f.lattes([52, 53, 54], 7);
  f.lattes([42, 43], 6);
  // Screen 3: crows on patrol, a cone, platforms.
  f.obj('enemy:crow', 62, 11, { props: { dir: -1 } });
  f.plank(60, 65, 8);
  f.lattes([60, 61, 62, 63, 64, 65], 7);
  f.obj('enemy:cone', 70, 11, { props: { dir: -1 } });
  lamp(75);
  f.obj('enemy:crow', 78, 11, { props: { dir: -1 } });
  // Screen 4: the triple geyser rides you all the way up to the lamp wire — Geoduck #1.
  f.solid(81, 108, 12);
  lamp(86, 9); lamp(102, 9);
  f.plank(87, 101, 3);
  f.lattes([88, 89, 90, 91, 96, 97, 98], 2);
  f.obj('geoduck', 100, 2, { props: { index: 0 } });
  jet(94, 0, 9, 3);
  f.lattes([94], 9); f.lattes([94], 7); f.lattes([94], 5);
  f.obj('sign', 89, 8, { w: 3, h: 4, props: { text: 'TRIPLE\nFOUNTAIN\n(hold jump)' } });
  // Screen 5: Rain Jacket, then a cone and a run of jets over a gap.
  f.obj('qblock', 111, 8, { props: { item: 'jacket' } });
  f.solid(109, 117, 12);
  f.obj('enemy:cone', 115, 11, { props: { dir: -1 } });
  f.solid(121, 122, 12); jet(121.5, 0, 5, 2);
  f.solid(126, 127, 12); jet(126.5, 1000, 5, 2);
  f.lattes([119, 120, 123, 124, 125], 7);
  f.solid(131, 160, 12);
  // Screen 6 (joke): kids splashing in a fountain at midnight, the parent on their phone, smiling.
  f.prop('fountainkids', 141, 11, { h: 4.1 });
  f.obj('sign', 135, 8, { w: 3, h: 4, props: { text: 'IT IS\n12:04 AM' } });
  f.lattes([148, 149, 150, 151], 10);
  f.obj('enemy:freeze', 154, 11);
  f.obj('enemy:freeze', 156, 11, { props: { phase: 1500 } });
  f.plank(152, 158, 7);
  f.lattes([152, 153, 154, 155, 156, 157, 158], 6);
  // Screen 7: checkpoint (~55%), then the glass sculpture garden: crouch through the glowing
  // tube — Geoduck #2 is inside, behind the glass.
  f.obj('checkpoint', 162, 10, { w: 1, h: 2, name: 'cp1' });
  f.solid(161, 200, 12);
  f.block(172, 184, 8, 11);
  f.clear(172, 184, 11, 11);
  f.prop('glasstube', 178, 11, { h: 1.3, w: 13, stretch: true, front: true, alpha: 0.72 });
  f.prop('lamp', 172, 7, { h: 3 }); f.prop('lamp', 184, 7, { h: 3 });
  f.lattes([174, 176, 180, 182], 11);
  f.obj('geoduck', 178, 11.25, { props: { index: 1 } });
  f.obj('sign', 168.5, 8, { w: 3, h: 4, props: { text: 'GLASS\nGARDEN\n↓ duck' } });
  // a jet up onto the garden's roof for the lattes, clear of the tube's mouth
  jet(165, 0, 6);
  f.lattes([173, 174, 175, 176, 177, 178, 179, 180, 181, 182, 183], 7);
  // Screen 8: Freezes and crows, then stepping-stone islands with jets.
  f.obj('enemy:freeze', 190, 11, { props: { phase: 0 } });
  f.obj('enemy:freeze', 192, 11, { props: { phase: 400 } });
  f.obj('enemy:crow', 200, 11, { props: { dir: -1 } });
  f.solid(204, 205, 12); jet(204.5, 0, 6, 2);
  f.solid(209, 210, 12); jet(209.5, 700, 6, 2);
  f.solid(214, 215, 12); jet(214.5, 1400, 6, 2);
  f.lattes([202, 207, 212, 217], 6);
  // Screen 9: the base of the Needle — a hidden block at its leg (Geoduck #3).
  f.solid(219, 292, 12);
  f.obj('sign', 225, 8, { w: 3, h: 4, props: { text: 'THE NEEDLE\n↑\n605 FT' } });
  f.obj('qblock', 231, 8, { props: { item: 'geoduck:2', hidden: true } });
  f.lattes([234, 235, 236], 10);
  f.obj('enemy:crow', 240, 11, { props: { dir: -1 } });
  f.obj('enemy:cone', 247, 11, { props: { dir: -1 } });
  // Screens 10-11: last jets, then the monorail station — doors open.
  jet(253, 0); jet(258, 500);
  f.plank(255, 256, 7);
  f.lattes([253, 255, 256, 258], 6);
  lamp(264); lamp(272);
  f.lattes([266, 267, 268, 269, 270], 10);
  f.obj('sign', 276, 8, { w: 3, h: 4, props: { text: 'MONORAIL\n→' } });
  f.obj('exit', 284, 9, { w: 4, h: 3, props: { vehicle: 'station' } });
  writeFileSync(join(OUT, '3-1.tmj'), JSON.stringify(f.toJSON()));
}

// ------------------------------------------------------------------------------------
// 3-2 "Monorail" — auto-scroller, 14 screens (373 tiles). The camera rides along at 140 px/s
// with the train; its roof is the floor. Duck the signal gantries, hop over the museum the
// line runs through, dodge diving crows. Falling (or getting left behind) is a lost life; no
// checkpoint. Exit: Westlake station.
// ------------------------------------------------------------------------------------
{
  const m = new MapBuilder(373, 15, { music: 'monorail', parallaxSet: 'monorail', timeLimit: 0, wind: 0, autoScroll: 140, par: 140, name: 'Monorail' }, plazaTileset);
  const ROOF = 9; // the roof top is the top of row 9
  // a gantry's underside sits 34 px over the roof: standing hits it, crouching slips under
  const gantry = (x, w = 3) => m.obj('gantry', x, ROOF - (34 + 40) / T, { w, h: 40 / T });
  const museum = (x0, x1) => {
    m.wall(x0, x1, ROOF - 2, ROOF - 1);
    m.prop('wavyroof', (x0 + x1) / 2, ROOF - 1, { h: 2.15, w: x1 - x0 + 1.6, stretch: true });
  };
  // the train (its rear starts ~300 px off-screen), the starting station, and the beam track
  m.obj('monorail', -300 / T, ROOF, { w: 1000 / T, h: 4.4, props: { stopAt: 360, revealAt: 306, carryGeoduck: 2 } });
  // its deck (27% up the art) lines up with the train roof
  m.prop('station', 4, ROOF + 0.25, { h: 4.67, atlas: 'blocks' });
  m.obj('player_spawn', 8, ROOF - 1, { name: 'start' });
  for (let x = -4; x < 373; x += 4) m.prop('beam', x, 14, { h: 1.9 });
  // Screen 1-2: lattes on the roof, then the first gantry. Jump *over* it for Geoduck #1.
  m.lattes([24, 26, 28, 30], ROOF - 1);
  m.obj('sign', 30, 2, { w: 3, h: 3.4, props: { text: 'DUCK ↓\nfor\ngantries' } });
  gantry(42);
  m.obj('geoduck', 43, 4, { props: { index: 0 } });
  m.lattes([41, 42, 44, 45], 5);
  m.obj('qblock', 56, 5, { props: { item: 'doubleshot' } });
  m.obj('enemy:crow', 70, 2, { props: { dive: true } });
  gantry(78);
  m.obj('enemy:seagull', 92, 6, { props: { swoop: true, dir: -1, speedMul: 1.6 } });
  m.lattes([86, 87, 88, 89], 7);
  // Screens 4-5: the line runs through the museum. Hop up onto its wavy roof and run along it;
  // the detour up top holds Geoduck #2.
  museum(104, 132);
  m.lattes([106, 108, 110, 112, 126, 128, 130], ROOF - 3);
  m.plank(114, 122, 3);
  m.lattes([114, 115, 116, 120, 121, 122], 2);
  m.obj('geoduck', 118, 2, { props: { index: 1 } });
  m.obj('enemy:crow', 125, 1, { props: { dive: true } });
  gantry(146);
  m.obj('enemy:crow', 156, 2, { props: { dive: true } });
  // Screen 6 (joke): SEATTLE'S BEST WORST TRAFFIC. The billboards are a high road with lattes.
  m.prop('billboard', 172, ROOF, { h: 3.8 });
  m.ghost(170, 174, 6);
  m.lattes([170, 171, 172, 173, 174], 5);
  m.prop('billboard', 184, ROOF, { h: 3.8 });
  m.ghost(182, 186, 6);
  m.lattes([182, 184, 186], 5);
  // Screen 7: the Flannel, mid-ride (no checkpoint on an auto-scroller).
  m.obj('qblock', 194, 5, { props: { item: 'flannel' } });
  m.obj('enemy:seagull', 204, 6, { props: { swoop: true, dir: -1, speedMul: 1.6 } });
  // Screens 8-9: a run of gantries under an elevated bike lane. Crouch the whole way, or take
  // the lane — where the rogue scooters ride.
  m.plank(214, 252, 6);
  m.lattes([218, 222, 226, 230, 234, 238, 242, 246], 5);
  for (const x of [218, 224, 230, 236, 242]) gantry(x);
  m.obj('enemy:scooter', 236, 5);
  m.obj('enemy:scooter', 252, 5);
  m.obj('enemy:crow', 262, 1, { props: { dive: true } });
  m.obj('enemy:seagull', 268, 6, { props: { swoop: true, dir: -1, speedMul: 1.6 } });
  // Screen 10-11: crates left on the track — jump them like hurdles.
  for (const x of [280, 288, 296]) {
    m.obj('brick', x, ROOF - 1, { props: { style: 'crate' } });
    m.lattes([x], ROOF - 3);
  }
  m.obj('enemy:crow', 292, 1, { props: { dive: true } });
  m.obj('enemy:seagull', 300, 6, { props: { swoop: true, dir: -1, speedMul: 1.6 } });
  // Screens 12-13: the last straight. The train pulls ahead: its rear window (Geoduck #3)
  // comes into view at the back of the car.
  m.obj('sign', 316, 2, { w: 3, h: 3.4, props: { text: '← check\nthe back\nof the car' } });
  m.obj('enemy:crow', 330, 1, { props: { dive: true } });
  m.lattes([336, 338, 340, 342], ROOF - 1);
  // Screen 14: Westlake station.
  m.solid(360, 372, ROOF);
  m.obj('sign', 362, ROOF - 4, { w: 3, h: 3.4, props: { text: 'WESTLAKE\n→' } });
  m.obj('exit', 367, ROOF - 3, { w: 4, h: 3, props: { vehicle: 'station' } });
  writeFileSync(join(OUT, '3-2.tmj'), JSON.stringify(m.toJSON()));
}

// ------------------------------------------------------------------------------------
// 3-3 "The Line" — gauntlet, 9 screens (240 tiles). A queue for the hottest restaurant in
// town: Freezes pulsing in a wave. Travel above on the awnings; when it rains (every 6 s) the
// tourists' umbrellas pop open as stepping stones. Rain Drops thaw a Freeze for 3 s.
// Exit: the restaurant's back door.
// ------------------------------------------------------------------------------------
{
  const l = new MapBuilder(240, 15, { music: 'line', parallaxSet: 'line', timeLimit: 0, wind: 0, autoScroll: 0, par: 105, name: 'The Line' }, alleyTileset);
  let n = 0;
  // the queue pulses front-to-back like a wave
  const fz = (x, props = {}) => l.obj('enemy:freeze', x, 11, { props: { phase: (n++ % 5) * 380, ...props } });
  // every tourist in the line has an umbrella ready (it only opens in the rain)
  const umbrella = (x) => l.obj('umbrella', x - 1.06, 8.55, { w: 2.1, h: 2.4 });
  const awning = (x0, x1) => {
    l.ghost(x0, x1, 8);
    l.prop('awning', (x0 + x1) / 2, 9.2, { h: 2.2, w: x1 - x0 + 1.4, stretch: true });
  };
  l.solid(0, 239, 12);
  l.obj('player_spawn', 2, 11, { name: 'start' });
  // Screen 1: the Rain Jacket first — you'll want Rain Drops.
  l.obj('qblock', 7, 8, { props: { item: 'jacket' } });
  l.obj('sign', 11, 8, { w: 3.4, h: 4, props: { text: 'THE LINE\nstarts here\n(the wait: yes)' } });
  // Screen 1-2: the queue begins. Awnings over it; gaps you can jump.
  fz(20); fz(23); fz(26);
  awning(17, 22); awning(26, 31);
  l.lattes([18, 19, 20, 21, 27, 28, 29, 30], 7);
  umbrella(24.5);
  fz(32); fz(35);
  // Screen 3: a long gap between awnings: wait for the rain and hop the umbrellas.
  awning(36, 40);
  umbrella(43); umbrella(47);
  fz(43); fz(47);
  awning(50, 56);
  l.obj('enemy:crow', 54, 7, { props: { dir: -1 } });
  l.lattes([42, 43, 44, 46, 47, 48], 6);
  fz(52); fz(55);
  // Geoduck #2: under an awning, between two Freezes — drop in between pulses
  l.obj('geoduck', 58.5, 11, { props: { index: 1 } });
  fz(61);
  awning(60, 66);
  // Screen 4-5: more queue; the midpoint Freeze with a geoduck for whoever thaws her 3 times.
  fz(65); fz(69);
  umbrella(69);
  awning(72, 78);
  l.obj('sign', 82, 8, { w: 3, h: 4, props: { text: 'waiting\nsince\nlunch' } });
  fz(86, { gift: 2 });
  l.lattes([84, 85, 87, 88], 11);
  // a break in the line where it turns the corner: the checkpoint
  l.obj('checkpoint', 95, 10, { w: 1, h: 2, name: 'cp1' });
  l.lattes([96, 97, 98, 99, 100], 10);
  // Screen 6-7: the busiest stretch. Crows on the awnings.
  fz(106); fz(109); fz(112);
  awning(104, 110);
  umbrella(113.5);
  awning(117, 123);
  l.obj('enemy:crow', 121, 7, { props: { dir: -1 } });
  fz(118); fz(121); fz(124);
  umbrella(127); umbrella(131);
  fz(127); fz(131);
  awning(134, 141);
  l.lattes([126, 127, 128, 130, 131, 132], 6);
  l.obj('enemy:crow', 139, 7, { props: { dir: -1 } });
  fz(137); fz(140);
  umbrella(144.5);
  awning(148, 154);
  l.lattes([149, 150, 151, 152, 153], 7);
  fz(146); fz(150); fz(153);
  // Screen 8 (joke): the wait board.
  l.obj('sign', 162, 8, { w: 3.4, h: 4, props: { text: 'CURRENT\nWAIT\n40 MIN' } });
  awning(166, 172);
  fz(168); fz(171);
  // Screen 9: the front of the line — SOLD OUT (Geoduck #1 behind the easel), then the alley
  // and the back door the crate went through.
  l.prop('soldout', 185, 11, { h: 3.5 });
  l.obj('geoduck', 186, 11, { props: { index: 0 } });
  l.lattes([192, 193, 194, 195, 196], 10);
  l.obj('sign', 205, 8, { w: 3, h: 4, props: { text: 'DELIVERIES\n→' } });
  l.obj('exit', 226, 9, { w: 4, h: 3, props: { vehicle: 'backdoor' } });
  writeFileSync(join(OUT, '3-3.tmj'), JSON.stringify(l.toJSON()));
}

console.log('maps written: 1-1, 1-1-bonus, 1-2, 1-3, 2-1, 2-2, 2-3, 3-1, 3-2, 3-3');

// ------------------------------------------------------------------------------------
// 4-1 "Sunday Market" — 10 screens (266 tiles), Fremont on a Sunday afternoon. Market canopies
// are trampolines, stacked vintage furniture is a staircase, and Solstice cyclists in rainbow
// capes pedal by: hop on their shoulders and ride. Exit: the bus at the far end, bridge-bound.
// ------------------------------------------------------------------------------------
{
  const m = new MapBuilder(266, 15, { music: 'fremont', parallaxSet: 'fremont', timeLimit: 0, wind: 0, autoScroll: 0, par: 110, name: 'Sunday Market' }, fremontTileset);
  const A = { atlas: 'fremont' };
  const canopy = (x, style = 'teal') => m.obj('bouncepad', x - 1, 11, { w: 3, props: { style: `canopy_${style}` } });
  const table = (x0, x1) => { m.prop('table', (x0 + x1) / 2, 11, { h: 1.25, ...A }); m.ghost(x0, x1, 11); };
  // furniture stairs: the art is ~3.5 tiles tall; three invisible steps up its face
  const furniture = (x) => { m.prop('furniture', x + 1, 11, { h: 3.6, ...A }); m.ghost(x, x, 11); m.ghost(x + 1, x + 1, 10); m.ghost(x + 2, x + 2, 9); };
  // Screen 1: the market opens. A table to hop on, a canopy to try.
  m.solid(0, 70, 12);
  m.obj('player_spawn', 2, 11, { name: 'start' });
  m.obj('sign', 5, 8, { w: 3.4, h: 4, props: { text: 'FREMONT\nSUNDAY MARKET\ncanopies bounce' } });
  table(11, 13);
  m.lattes([11, 12, 13], 9);
  canopy(18);
  m.lattes([18], 7); m.lattes([18], 5); m.lattes([18], 3);
  m.obj('qblock', 23, 8, { props: { item: 'teriyaki' } });
  m.obj('enemy:slug', 27, 11, { props: { dir: -1 } });
  // Screen 2: three canopies in a row, lattes in arcs between them
  canopy(34, 'orange'); canopy(40); canopy(46, 'orange');
  m.lattes([36, 37, 38, 42, 43, 44], 5);
  m.obj('enemy:seagull', 44, 6, { props: { dir: -1 } });
  m.obj('enemy:slug', 52, 11, { props: { dir: -1 } });
  furniture(56);
  m.plank(59, 64, 8);
  m.lattes([59, 60, 61, 62, 63, 64], 7);
  m.obj('enemy:cart', 67, 11, { props: { dir: -1 } });
  // Screen 3: the cyclist lane. A cyclist rides 71 → 112 carrying Geoduck #1: ride the whole way.
  m.solid(71, 130, 12);
  m.obj('sign', 72, 8, { w: 3.4, h: 4, props: { text: 'BIKE LANE\nhop on, ride\nthe whole way' } });
  table(76, 78);
  m.obj('cyclist', 74, 11, { w: 40, props: { style: 'yellow', speed: 240, phase: 0, carryGeoduck: 0 } });
  m.lattes([84, 88, 92, 96, 100, 104, 108], 8);
  m.obj('enemy:seagull', 92, 5, { props: { dir: -1 } });
  m.obj('enemy:slug', 118, 11, { props: { dir: -1 } });
  m.obj('qblock', 116, 8, {});
  m.obj('qblock', 117, 8, { props: { item: 'latte' } });
  // Screen 4 (joke): the signpost at the center of the universe, and a dinosaur hedge
  m.prop('signpost', 124, 11, { h: 5.8, ...A });
  m.obj('sign', 119.5, 8, { w: 3.6, h: 4, props: { text: 'CENTER OF\nTHE UNIVERSE\nRAPTURE 0 MI' } });
  m.prop('dino', 129, 11, { h: 4.6, ...A });
  m.prop('dandelions', 132, 11, { h: 1.6, ...A });
  // a gap with a canopy before it
  canopy(133);
  m.solid(138, 200, 12);
  m.lattes([135, 136, 137], 6);
  // Screen 5: the big guy statue. Bump the hidden block at his pedestal: Geoduck #2.
  m.prop('statue', 145, 11, { h: 6, ...A });
  m.obj('qblock', 142, 8, { props: { item: 'geoduck:1', hidden: true } });
  m.obj('sign', 149, 8, { w: 3, h: 4, props: { text: 'A BIG GUY\n(do not\nask)' } });
  m.obj('enemy:cart', 156, 11, { props: { dir: -1 } });
  // past the cart's reach (losRange 420 px): a respawn must not land in its charge
  m.obj('checkpoint', 167, 10, { w: 1, h: 2, name: 'cp1' });
  // Screen 6: Flannel, slugs and a gull over a row of tables
  m.obj('qblock', 166, 8, { props: { item: 'flannel' } });
  table(170, 172); table(176, 178); table(182, 184);
  m.lattes([170, 171, 172, 176, 177, 178, 182, 183, 184], 9);
  m.obj('enemy:slug', 174, 11, { props: { dir: -1 } });
  m.obj('enemy:slug', 180, 11, { props: { dir: -1 } });
  m.obj('enemy:seagull', 186, 6, { props: { dir: -1 } });
  // Screen 7: two purple cyclists over a drainage ditch (ride them across)
  m.obj('cyclist', 190, 11, { w: 30, props: { style: 'purple', speed: 260, phase: 600 } });
  m.solid(201, 202, 12);
  m.solid(212, 265, 12);
  m.obj('cyclist', 200, 11, { w: 22, props: { style: 'purple', speed: 260, phase: 1300 } });
  m.lattes([203, 206, 209, 212], 8);
  m.obj('enemy:cart', 218, 11, { props: { dir: -1 } });
  // Screens 8-9: the rocket. Three canopies in a row bounce you to its nose: Geoduck #3.
  m.solid(232, 240, 8);
  m.prop('rocket', 236, 7, { h: 5, ...A });
  m.ghost(235, 237, 3);
  m.obj('geoduck', 236, 2, { props: { index: 2 } });
  canopy(222, 'orange'); canopy(226); canopy(230, 'orange');
  m.lattes([222], 6); m.lattes([226], 4); m.lattes([230], 2);
  m.obj('sign', 214.5, 8, { w: 3, h: 4, props: { text: 'ROCKET\n(hold jump on\neach canopy)' } });
  m.lattes([233, 234, 238, 239], 5);
  // Screen 10: the bus to the bridge
  m.obj('enemy:slug', 246, 11, { props: { dir: -1 } });
  m.lattes([248, 249, 250, 251], 10);
  m.obj('sign', 253, 8, { w: 3, h: 4, props: { text: 'THE BRIDGE\n→' } });
  m.obj('exit', 259, 9, { w: 4, h: 3, props: { vehicle: 'bus' } });
  writeFileSync(join(OUT, '4-1.tmj'), JSON.stringify(m.toJSON()));
}

// ------------------------------------------------------------------------------------
// 4-2 "Under the Bridge" — a vertical climb (48 × 64 tiles: ~2 screens wide, 4+ tall) up the
// bridge's mossy footings on scaffold boards. Crows roost on every board. Geoducks: behind the
// waterfall (#1), in the crows' nest at the very top (#2), in a hidden block mid-climb (#3).
// Exit: the giant hubcap door at the top, into the troll's den.
// ------------------------------------------------------------------------------------
{
  const W = 48, H = 64;
  const b = new MapBuilder(W, H, { music: 'bridge', parallaxSet: 'bridge', timeLimit: 0, wind: 0, autoScroll: 0, par: 150, name: 'Under the Bridge' }, bridgeTileset);
  const A = { atlas: 'fremont' };
  // concrete footings left and right, the canal bank at the bottom
  b.block(0, 1, 0, H - 1);
  b.block(W - 2, W - 1, 0, H - 1);
  b.solid(2, W - 3, 61);
  b.obj('player_spawn', 5, 60, { name: 'start' });
  b.obj('sign', 15.3, 57, { w: 3.4, h: 4, props: { text: 'UNDER THE\nBRIDGE\nclimb ↑' } });
  b.obj('qblock', 14, 57, { props: { item: 'teriyaki' } });
  // a zig-zag of scaffold boards: centres step left → middle → right → middle…, 3 rows apart
  const xs = [9, 19, 29, 19];
  const rows = [];
  for (let k = 0; k < 18; k++) {
    const row = 58 - 3 * k;
    const cx = xs[k % 4];
    b.plank(cx - 4, cx + 4, row);
    rows.push({ row, cx });
  }
  // lattes along the climb, crows and cones on the boards
  rows.forEach(({ row, cx }, k) => {
    if (k % 2 === 0) b.lattes([cx - 2, cx, cx + 2], row - 1);
    if (k >= 2 && k % 3 === 2) b.obj('enemy:crow', cx + 2, row - 1, { props: { dir: -1, turnAtEdges: true } });
    if (k === 4 || k === 11) b.obj('enemy:cone', cx - 2, row - 1, { props: { dir: 1 } });
    if (k === 7 || k === 14) b.obj('enemy:slug', cx + 3, row - 1, { props: { dir: -1, turnAtEdges: true } });
  });
  // side ledges off the footings: a waterfall pours over the left one, Geoduck #1 behind it
  b.solid(2, 6, 37); b.clear(2, 6, 38, 60);
  b.block(2, 6, 38, 39);
  b.obj('geoduck', 3, 36, { props: { index: 0 } });
  b.prop('waterfall', 4, 36, { h: 5.4, front: true, alpha: 0.82, ...A });
  b.lattes([5, 6], 36);
  // checkpoint on a wide board halfway up, a Rain Jacket for the troll
  b.plank(24, 42, 31);
  b.obj('checkpoint', 41, 29, { w: 1, h: 2, name: 'cp1' });
  b.obj('qblock', 36, 28, { props: { item: 'jacket' } });
  b.obj('qblock', 39, 28, { props: { item: 'geoduck:2', hidden: true } });
  // the top: a wide concrete ledge with the hubcap door, and the crows' nest up on the left
  b.solid(26, W - 3, 5); b.clear(26, W - 3, 6, 60); b.block(26, W - 3, 6, 7);
  b.prop('nest', 6, 4, { h: 1.2, ...A });
  b.plank(3, 9, 5);
  b.plank(11, 14, 7); // the step up to it from the last left-hand board
  b.obj('geoduck', 6, 3, { props: { index: 1 } });
  b.obj('enemy:crow', 30, 4, { props: { dir: 1, turnAtEdges: true } });
  b.lattes([28, 29, 30, 31, 32], 3);
  b.obj('sign', 35, 1, { w: 3, h: 4, props: { text: 'KNOCK\nFIRST' } });
  b.obj('exit', 41, 2, { w: 4, h: 3, props: { vehicle: 'hubcap' } });
  writeFileSync(join(OUT, '4-2.tmj'), JSON.stringify(b.toJSON()));
}

// ------------------------------------------------------------------------------------
// 4-BOSS "The Bridge Troll" — a short corridor (checkpoint, Rain Jacket) then the troll's den
// under the end of the bridge: flat floor, three stone pillars to stand on. Walls close behind
// you. Phase 1: jump the shockwave, stomp his head from a pillar while he's dazed. Phase 2: wind,
// pillars smashed, cars two at a time; daze him with 3 Rain Drops or stomp him from a car husk.
// ------------------------------------------------------------------------------------
{
  const t = new MapBuilder(56, 15, { music: 'bridge', parallaxSet: 'troll', timeLimit: 0, wind: 0, autoScroll: 0, par: 120, name: 'The Bridge Troll' }, bridgeTileset);
  t.block(0, 1, 0, 14);
  t.solid(2, 55, 12);
  t.obj('player_spawn', 4, 11, { name: 'start' });
  t.obj('checkpoint', 7, 10, { w: 1, h: 2, name: 'cp1' });
  t.obj('qblock', 10, 8, { props: { item: 'jacket' } });
  t.plank(3, 6, 8);
  t.obj('geoduck', 4.5, 7, { props: { index: 0 } });
  t.lattes([12, 13, 14], 10);
  // the arena: x 15 → 47
  t.obj('arena', 15, 0, { w: 33, h: 15 });
  for (const [x0, x1] of [[20, 21], [27, 28], [34, 35]]) {
    t.block(x0, x1, 9, 11);
    for (let x = x0; x <= x1; x++) t.set('ground', x, 9, 1 + (x % 4));
    t.obj('pillar', x0, 9, { w: x1 - x0 + 1, h: 3 });
  }
  // hidden between the first two pillars: bump it from the floor, then jump on from a pillar
  t.obj('qblock', 24, 8, { props: { item: 'geoduck:1', hidden: true } });
  t.obj('geoduck', 27.5, 6, { props: { index: 2 } });
  t.obj('enemy:troll', 41, 11, {});
  // past the arena: the way out (the troll points it out)
  t.lattes([49, 50, 51], 10);
  t.obj('sign', 48.5, 8, { w: 3, h: 4, props: { text: 'FERRY\n→' } });
  t.obj('exit', 51, 9, { w: 4, h: 3, props: { vehicle: 'bus' } });
  t.block(54, 55, 0, 11);
  writeFileSync(join(OUT, '4-B.tmj'), JSON.stringify(t.toJSON()));
}
console.log('maps written: 4-1, 4-2, 4-B');

// ------------------------------------------------------------------------------------
// 5-1 "Walk-On Passenger" — 12 screens (320 tiles). The ferry to the island. The deck rolls
// (camera tilt, and the cargo crates slide a tile each way with it); gusts of wind push you about,
// headwind then tailwind, telegraphed by spray and a whoosh; over the open-water gaps orcas
// surface and swim across: stand on their backs. A goose rematch on the sun deck.
// Geoducks: the snack bar's pretzel sign (#1), riding the long orca all the way (#2), off the
// end of the wheelhouse roof with a tailwind (#3). Exit: down the car ramp onto the island.
// ------------------------------------------------------------------------------------
{
  const m = new MapBuilder(320, 15, { music: 'ferry', parallaxSet: 'ferry', timeLimit: 0, wind: 0, autoScroll: 0, par: 165, name: 'Walk-On Passenger' }, deckTileset);
  const A = { atlas: 'ferry' };
  const gap = (x0, x1) => m.water(x0, x1, 13, 'canal');
  // a parked car (or the pickup) you can stand on: the roof is a ghost ledge
  const car = (x, kind = 'car') => {
    const wide = kind === 'pickup' ? 5 : 4;
    m.prop(kind, x, 11, { h: 2, w: wide, ...A });
    m.ghost(x - Math.floor(wide / 2) + 1, x + Math.floor(wide / 2) - 1, 10);
  };
  m.obj('tilt', 0, 0, { props: { deg: 2 } });
  m.obj('gusts', 1, 0, { props: { period: 7000, warn: 1000, push: 1500, vx: 120 } });
  // Screen 1: the terminal dock, boarding
  m.solid(0, 30, 12);
  m.obj('player_spawn', 2, 11, { name: 'start' });
  m.obj('sign', 4.5, 8, { w: 3.6, h: 4, props: { text: 'WALK-ON\nPASSENGERS\n→' } });
  m.obj('qblock', 11, 8, { props: { item: 'teriyaki' } });
  m.lattes([14, 15, 16], 10);
  m.prop('lifering', 20, 9, { h: 1.2, ...A });
  m.obj('enemy:seagull', 24, 6, { props: { dir: -1 } });
  m.prop('bench', 27, 11, { h: 1.2, w: 2.4, ...A });
  m.ghost(26, 28, 11);
  m.obj('sign', 28.5, 8, { w: 3.6, h: 4, props: { text: 'GUSTS!\nhold on to\nyour lattes' } });
  // Screens 2-3: the car deck. Car roofs are ledges; runaway carts roll down the lanes.
  m.solid(31, 135, 12);
  car(36);
  m.lattes([35, 36, 37], 8);
  car(45, 'pickup');
  m.obj('enemy:cart', 53, 11, { props: { dir: -1 } });
  car(59);
  m.lattes([58, 59, 60], 8);
  m.obj('sign', 64, 8, { w: 4.2, h: 4, props: { text: 'PLEASE\nDO NOT FEED\nJIMOTHY' } });
  m.prop('passengers', 70, 11, { h: 3, w: 3.4, ...A });
  m.obj('enemy:seagull', 72, 5, { props: { dir: -1 } });
  // the flatbed with THE crate on it (it's strapped down: not yet)
  car(78, 'pickup');
  m.prop('crate', 77, 9, { h: 1.6, w: 1.8, ...A });
  m.obj('enemy:cart', 86, 11, { props: { dir: -1 } });
  car(90);
  // Screen 4: up on the passenger deck. Freezes at the rail; benches to hop over them.
  m.prop('bench', 96, 11, { h: 1.2, w: 2.4, ...A });
  m.ghost(95, 97, 11);
  m.obj('enemy:freeze', 100, 11);
  m.prop('bench', 104, 11, { h: 1.2, w: 2.4, ...A });
  m.ghost(103, 105, 11);
  m.obj('enemy:freeze', 108, 11);
  m.lattes([100, 108], 7);
  // the snack bar: bump its pretzel sign from below for Geoduck #1
  m.prop('snackbar', 116, 11, { h: 4, w: 4.4, ...A });
  m.obj('qblock', 118, 8, { props: { item: 'geoduck:0', hidden: true } });
  m.obj('checkpoint', 128, 10, { w: 1, h: 2, name: 'cp1' });
  m.obj('enemy:freeze', 132, 11);
  // Screens 5-6: the outer deck, half of it taken up for repairs. Sliding cargo crates over the gaps.
  gap(136, 143);
  m.obj('crate', 139, 10, { props: { slide: 1 } });
  m.solid(144, 152, 12);
  m.lattes([146, 147, 148], 10);
  gap(153, 162);
  m.obj('crate', 156, 10, { props: { slide: 1 } });
  m.obj('crate', 160, 9, { props: { slide: 1, phase: 2500 } });
  m.solid(163, 176, 12);
  m.obj('qblock', 168, 8, { props: { item: 'doubleshot' } });
  m.obj('enemy:seagull', 172, 6, { props: { dir: -1 } });
  m.obj('sign', 173.5, 8, { w: 3, h: 4, props: { text: 'ORCAS!\nstand on\ntheir backs' } });
  // Screens 7-9: open water. Orcas surface and swim across the gaps.
  gap(177, 185);
  m.obj('orca', 176, 12, { w: 10, props: { swim: 2400, wait: 1300 } });
  m.solid(186, 193, 12);
  m.lattes([188, 189, 190], 10);
  // the long crossing: two short orcas with a buoy in the middle, or the long one all the way
  // (it carries Geoduck #2)
  gap(194, 215);
  m.obj('orca', 193, 12, { w: 11, props: { swim: 2400, wait: 1500 } });
  m.plank(204, 206, 12);
  m.prop('lifering', 205, 11, { h: 1.2, ...A });
  m.obj('orca', 206, 12, { w: 10, props: { swim: 2200, wait: 1700, phase: 900 } });
  m.obj('orca', 193, 12, { w: 23, props: { swim: 4400, wait: 3000, phase: 2600, carryGeoduck: 1 } });
  m.solid(216, 226, 12);
  m.obj('checkpoint', 219, 10, { w: 1, h: 2, name: 'cp2' });
  gap(227, 235);
  m.obj('orca', 226, 12, { w: 10, props: { swim: 2400, wait: 1200, phase: 400 } });
  // Screen 10: the sun deck. The goose is back (two stomps this time).
  m.solid(236, 319, 12);
  m.obj('arena', 240, 0, { w: 26, h: 12 });
  m.plank(245, 248, 8);
  m.obj('enemy:goose', 261, 11, { props: { dir: -1, hp: 2 } });
  // Screens 11-12: the wheelhouse. Climb the crates to its roof; off the far end, with a tailwind,
  // a long jump to Geoduck #3 over the bridge wing.
  m.obj('enemy:seagull', 270, 6, { props: { dir: -1 } });
  m.solid(274, 275, 10);
  m.prop('wheelhouse', 283, 11, { h: 7.5, w: 12.4, ...A });
  m.ghost(279, 284, 7);
  // along the top of the bridge wing's railing
  m.ghost(285, 289, 9);
  m.obj('geoduck', 296, 6, { props: { index: 2 } });
  m.lattes([290, 291, 292], 7);
  m.obj('sign', 298.5, 8, { w: 3.6, h: 4, props: { text: 'ISLAND\n→\nmind the ramp' } });
  m.obj('enemy:seagull', 303, 6, { props: { dir: -1 } });
  m.lattes([306, 307, 308, 309], 10);
  m.obj('exit', 312, 9, { w: 4, h: 3, props: { vehicle: 'ramp' } });
  writeFileSync(join(OUT, '5-1.tmj'), JSON.stringify(m.toJSON()));
}
// ------------------------------------------------------------------------------------
// 5-2 "Home" — 5 screens (130 tiles). A deliberate exhale: a mossy forest path at dusk, no
// enemies. Three friendly crows fly over and drop lattes; the lattes trace the path to a cedar
// grove. All three geoducks sit in plain sight. The last ? block is empty: Jimothy looks at
// the camera. Mom waits at the cedar. Exit: into the hollow.
// ------------------------------------------------------------------------------------
{
  const h = new MapBuilder(130, 15, { music: 'home', parallaxSet: 'home', timeLimit: 0, wind: 0, autoScroll: 0, par: 50, name: 'Home' }, forestTileset);
  const A = { atlas: 'ferry' };
  h.solid(0, 129, 12);
  h.obj('player_spawn', 2, 11, { name: 'start' });
  h.prop('ferns', 6, 11, { h: 2, w: 2, ...A });
  h.lattes([9, 10, 11, 12, 13], 10);
  h.obj('lattecrow', 24, 3);
  h.prop('log', 30, 11, { h: 1.3, w: 3, ...A });
  h.ghost(29, 31, 11);
  h.obj('geoduck', 30, 9, { props: { index: 0 } });
  h.lattes([35, 36, 37, 38], 9);
  h.prop('ferns', 42, 11, { h: 2, w: 2, ...A });
  h.lattes([46, 47, 48, 49, 50], 10);
  h.obj('lattecrow', 56, 3);
  h.plank(60, 63, 9);
  h.obj('geoduck', 61.5, 7, { props: { index: 1 } });
  h.prop('ferns', 68, 11, { h: 2, w: 2, flip: true, ...A });
  h.lattes([72, 73, 74, 75, 76], 10);
  h.obj('lattecrow', 86, 3);
  h.prop('log', 92, 11, { h: 1.3, w: 3, flip: true, ...A });
  h.ghost(91, 93, 11);
  h.lattes([96, 97, 98, 99], 9);
  h.obj('geoduck', 102, 11, { props: { index: 2 } });
  // the last ? block: nothing in it
  h.obj('qblock', 108, 8, { props: { item: 'nothing' } });
  h.prop('ferns', 113, 11, { h: 2, w: 2, ...A });
  // Mom, at the new cedar; the hollow is the exit
  h.prop('mom', 118, 11, { h: 2.3, w: 1.8, ...A });
  h.obj('exit', 123, 9, { w: 4, h: 3, props: { vehicle: 'cedar' } });
  writeFileSync(join(OUT, '5-2.tmj'), JSON.stringify(h.toJSON()));
}
console.log('maps written: 5-1, 5-2');

// ------------------------------------------------------------------------------------
// SECRET "Capitol Hill After Dark" — 12 screens (300 tiles), difficulty 5. Opens on the map at
// 30 geoducks. Neon, wet sidewalks, giant bubble teas that bounce like trampolines, a stone cone
// fountain, a rainbow crosswalk that keeps Jimothy invincible for as long as he's on it, a queue
// of Freezes outside a club, and the karaoke bar where the Crow DJ drops the beat.
// Geoducks: over the cone fountain (#1), high over the rainbow crosswalk (#2), a hidden block
// behind the bar (#3). Exit: the night bus.
// ------------------------------------------------------------------------------------
{
  const c = new MapBuilder(300, 15, { music: 'capitol', parallaxSet: 'capitol', timeLimit: 0, wind: 0, autoScroll: 0, par: 150, name: 'Capitol Hill After Dark' }, capitolTileset);
  const A = { atlas: 'capitol' };
  const tea = (x, kind = 'milk') => c.obj('bouncepad', x - 1, 11, { w: 2, props: { style: `bubbletea_${kind}` } });
  // Screen 1: the top of the hill
  c.solid(0, 33, 12);
  c.obj('player_spawn', 2, 11, { name: 'start' });
  c.obj('sign', 4.5, 8, { w: 3.6, h: 4, props: { text: 'CAPITOL HILL\nAFTER DARK\n(you made it)' } });
  c.obj('qblock', 9, 8, { props: { item: 'teriyaki' } });
  c.prop('neonmic', 14, 6, { h: 2.6, w: 1.8, ...A });
  c.lattes([12, 13, 14, 15, 16], 10);
  c.obj('enemy:crow', 20, 11, { props: { dir: -1 } });
  c.obj('enemy:cone', 27, 11, { props: { dir: -1 } });
  // Screens 2-3: bubble teas over the gaps (they bounce like the Fremont canopies)
  c.obj('sign', 29.5, 8, { w: 3, h: 4, props: { text: 'BUBBLE TEA\nbounces' } });
  tea(32);
  c.solid(39, 46, 12);
  tea(44, 'taro');
  c.lattes([35, 36, 37], 6);
  c.lattes([48, 49, 50], 5);
  c.solid(53, 90, 12);
  c.obj('enemy:crow', 58, 11, { props: { dir: -1 } });
  c.obj('enemy:scooter', 64, 11, { props: { dir: -1 } });
  // Screen 4: the cone fountain. A bubble tea in front of it: Geoduck #1 over the tip.
  tea(70);
  c.prop('cone', 76, 11, { h: 5.4, w: 3.8, ...A });
  c.obj('geoduck', 76, 4, { props: { index: 0 } });
  c.lattes([79, 80, 81], 10);
  c.obj('checkpoint', 88, 10, { w: 1, h: 2, name: 'cp1' });
  // ahead of the checkpoint, not behind it: cones hop after him, so a respawn would be rammed from behind
  c.obj('enemy:cone', 96, 11, { props: { dir: -1 } });
  // Screens 5-6: the rainbow crosswalk. On it, Jimothy is invincible: plough through.
  c.solid(91, 160, 12);
  c.obj('sign', 95, 8, { w: 3.6, h: 4, props: { text: 'RAINBOW\nCROSSWALK\nwalk tall' } });
  c.obj('rainbow', 100, 8, { w: 32, h: 4 });
  for (const x of [100, 120]) c.prop('crosswalk', x + 10, 12, { h: 0.85, w: 20, front: true, ...A });
  for (const [x, id] of [[104, 'crow'], [107, 'slug'], [110, 'cart'], [113, 'cone'], [116, 'crow'], [121, 'freeze'], [124, 'cart'], [127, 'crow'], [129, 'slug']]) {
    c.obj(`enemy:${id}`, x, 11, { props: { dir: -1 } });
  }
  c.lattes([102, 104, 106, 108, 110, 112, 114, 116, 118, 120, 122, 124, 126, 128, 130], 10);
  tea(118, 'taro');
  c.obj('geoduck', 118, 2, { props: { index: 1 } });
  c.prop('discoball', 134, 4, { h: 2, w: 2, ...A });
  c.obj('enemy:crow', 140, 11, { props: { dir: -1 } });
  c.obj('qblock', 146, 8, { props: { item: 'jacket' } });
  c.obj('enemy:scooter', 154, 11, { props: { dir: -1 } });
  // Screens 7-8: the queue outside the club. Freezes in a line; fire-escape planks overhead.
  c.solid(161, 169, 12);
  c.plank(171, 173, 9);
  c.solid(175, 210, 12);
  c.obj('sign', 176, 8, { w: 3, h: 4, props: { text: 'THE LINE\nis the\nfloor' } });
  c.plank(179, 186, 9);
  c.plank(189, 196, 9);
  for (const x of [181, 185, 190, 194]) c.obj('enemy:freeze', x, 11);
  c.lattes([180, 182, 184, 186, 189, 191, 193, 195], 7);
  c.obj('checkpoint', 200, 10, { w: 1, h: 2, name: 'cp2' });
  c.obj('enemy:crow', 205, 11, { props: { dir: -1 } });
  // Screen 9: an island in a gap, a bubble tea on it, a gull above
  c.solid(214, 219, 12);
  tea(217);
  c.obj('enemy:seagull', 220, 5, { props: { dir: -1 } });
  c.solid(224, 299, 12);
  c.lattes([212, 213, 220, 221, 222], 6);
  c.obj('enemy:cone', 232, 11, { props: { dir: -1 } });
  c.prop('neonmic', 238, 7, { h: 2.6, w: 1.8, ...A });
  c.obj('enemy:crow', 244, 11, { props: { dir: -1 } });
  // Screens 10-11: the karaoke bar. The Crow DJ on the stage; waves roll across the dance floor.
  // the painted stage in the backdrop lines up with the stage ledge the DJ stands on
  c.prop('karaoke', 281, 11, { h: 8.6, w: 20.3, dx: 0.3, ...A });
  c.obj('arena', 254, 0, { w: 36, h: 12 });
  c.prop('discoball', 268, 4, { h: 2, w: 2, ...A });
  c.obj('qblock', 262, 8, { props: { item: 'geoduck:2', hidden: true } });
  // the stage is three high (jump up through it, or bounce off the bubble tea)
  tea(277, 'taro');
  c.ghost(281, 289, 9);
  c.prop('djbooth', 288, 8, { h: 3.2, w: 4.6, ...A });
  c.obj('enemy:crowdj', 285, 8, { props: { floor: 12, left: 255, emit: 281 } });
  c.lattes([292, 293, 294], 10);
  c.obj('exit', 295, 9, { w: 4, h: 3, props: { vehicle: 'bus' } });
  c.block(298, 299, 0, 11);
  writeFileSync(join(OUT, 'S.tmj'), JSON.stringify(c.toJSON()));
}
console.log('maps written: S');
