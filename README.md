# JIMOTHY: A Seattle Story

A cozy classic side-scrolling platformer starring Jimothy, Ballard's short-spined raccoon. Phaser 3 +
TypeScript + Vite; the website and the iPhone app (Capacitor, see [docs/IOS_APP.md](docs/IOS_APP.md)) are one codebase.

**Play it:** https://jimothy.straydartstudios.com/
**Launch page:** https://jimothy.straydartstudios.com/launch/ (a static page in `public/launch/`: scrolling plays a Higgsfield-generated film of Jimothy's trip across Seattle, then worlds, enemies, controls and a Play button)

**Status:** the whole story is playable, Worlds 1 to 5 and the ending, with saving:
- **World 1 · Ballard** — 1-1 "Welcome to Ballard" (with the storm-drain bonus room), 1-2 "The
  Locks", 1-3 "Golden Gardens at Dusk" (Canada Goose mini-boss), then the World 1 postcard.
- **World 2 · Pike Place** — 2-1 "Market Arcade" (ride thrown salmon, dahlia bounce pads, the
  brass pig, latte-stealing crows, the Freeze), 2-2 "The Gum Wall" (down Post Alley and back up;
  slide down the sticky gum wall, scooters that honk before they shoot through, a secret alcove
  behind the stage door), 2-3 "Waterfront Run" (a seagull flock chases you; Great Wheel gondolas;
  side piers), then the World 2 postcard.
- **World 3 · Seattle Center (night)** — 3-1 "Fountain Plaza" (fountain jets launch you, wet
  paving slides, Freeze pairs, a crawl through the glass-garden tube), 3-2 "Monorail" (an
  auto-scroller on the train roof: duck the signal gantries, hop over the museum the line runs
  through, diving crows), 3-3 "The Line" (a Freeze queue pulsing in a wave; awnings overhead,
  tourists' umbrellas that only open in the rain; thaw a Freeze three times for a geoduck), then
  the World 3 postcard.
- **World 4 · Fremont** — 4-1 "Sunday Market" (market canopies are trampolines, vintage-furniture
  stairs, ride on the shoulders of caped Solstice cyclists, bounce up to the rocket's nose), 4-2
  "Under the Bridge" (a vertical climb up scaffold boards past roosting crows; a geoduck behind the
  waterfall, the crows' nest at the top), 4-BOSS "The Bridge Troll" (jump his shockwaves, stomp him
  from a pillar while he's dazed; in phase 2 a dandelion wind blows, his slams smash the pillars and
  he lobs car husks you can stand on; win and he becomes a friend), then the World 4 postcard.
- **World 5 · The Ferry** — 5-1 "Walk-On Passenger" (the deck rolls and the cargo crates slide with
  it; gusts of wind, telegraphed by spray; orcas surface over the open water and you ride their
  backs; a car deck where nobody may feed Jimothy; a goose rematch on the sun deck), 5-2 "Home"
  (a quiet forest path at dusk, friendly crows dropping lattes, an empty last ? block, Mom at the
  new cedar), then the ending and the end credits.
- **Secret · Capitol Hill After Dark** — opens on the map once you've found 30 geoducks (step right
  off the ferry map). Neon streets, giant bubble teas that bounce like trampolines, a cone fountain,
  a rainbow crosswalk that keeps Jimothy invincible for as long as he's on it, the queue outside the
  club, and the karaoke bar's Crow DJ: jump his low sound waves, stay down under the high ones, and
  stomp him when he gets dizzy. Then a postcard.

Every level after 1-1 opens with a short painted cutscene the first time you enter it from the map;
the map shows one neighbourhood at a time (◀ ▶ past the last stop to change world). See
`CLAUDE.md` for the build plan and `docs/` for the design bundle.

## Run it

```
npm install
npm run dev          # http://localhost:5173
```

Controls: ← → move · ↓ crouch · ↑ jump · **A** throw (Rain Jacket) · **S** sprint · **Space** pause.
Gamepad: d-pad / stick, Up = jump, A/B buttons (Options → "Modern" puts jump on A).
On phones a wooden controller appears on both sides of the game (d-pad + pause on the left,
paw-print jump, A and B on the right) so your thumbs never cover the screen; add `?touch=1` to
force it on desktop. Vibration (Options → Vibration) pulses on block bumps, hits, stomps,
power-ups, 1-ups, geoducks, the checkpoint and level clear. It works in Android browsers and the
iPhone app. Safari in a browser has no vibration for web pages, so iPhone web play is silent by
design; use the iPhone app for haptics. Browsers that block it (including pages embedded in a
cross-origin frame) just skip it.
Backtick toggles the debug overlay; `?debug=1` draws physics bodies.

**Route review** (Title → Route Review, Pause → Watch the route, or `?review=1-2`): watch any
level played the intended way, with captions for each beat (blocks, geoducks, bosses, things to
wait for). Jimothy can't be hurt or lose a life in it, and nothing is saved. ← → jump between
beats, ↑ ↓ change speed (¼× to 4×), Space plays/pauses, A / S skip ∓3 s, click the timeline to
seek, Esc exits. The level runs for real and replays deterministically, so rewinding is exact.
Routes live in `src/review/routes.ts`; `node scripts/dev/review.mjs [level] [--look 12,20]` charts
them headlessly and reports whether each clears with every geoduck.

## Scripts

| Command | What it does |
|---|---|
| `npm run build` | typecheck + static build to `dist/` (`base: './'`, so it works from any Pages subpath) |
| `npm run lint` / `npm run test` | ESLint · Vitest (input edge detection, jump-feel sim, save migration) |
| `npm run test:e2e` | Playwright smoke test: boots, starts 1-1, runs right, no console errors. Set `CHROMIUM_PATH` to use a preinstalled Chromium. |
| `npm run gen:art` | builds every sprite, the tilesets (Ballard, lock wall, beach, market, gum alley, pier, plaza), water and parallax layers, world maps and story panels from the Higgsfield images (needs ImageMagick) |
| `npm run pack:atlases` | packs `art/sprites/*` into `public/assets/atlases/*.png + .json` |
| `npm run gen:level` | regenerates the World 1–3 maps (`1-1`, `1-1-bonus`, `1-2`, `1-3`, `2-1`, `2-2`, `2-3`, `3-1`, `3-2`, `3-3`) in `public/assets/maps/` from `scripts/gen-level.mjs` |
| `node scripts/dev/review.mjs` | charts every level's review route and fails if one doesn't clear cleanly (`--look 12,20 --shots dir` screenshots moments) |
| `node scripts/dev/flow.mjs out/` | dev probe that drives the built game through the whole 1-1 flow and screenshots each screen |

## Layout

```
src/
  config.ts              every tunable (physics, camera, timers)
  core/input/            InputState + Keyboard/Gamepad/Touch sources — gameplay never reads key codes
  core/save/             SaveV1 schema, migration, LocalStorageAdapter
  core/audio/            AudioManager: synthesized placeholder SFX/music, crossfade, duck, unlock, mute on hide
  core/physics/jump.ts   the jump rules, shared by the Player and the headless feel test
  entities/              Player state machine, enemies (Seagull, Hopping Cone + base), items, blocks
  levels/                levels.json manifest, Tiled loader, parallax
  scenes/                Boot, Title, Intro, WorldMap, Game, HUD, Pause, Options, Gallery, Credits, LevelClear, GameOver
  ui/                    TouchControls overlay, Menu, text styles
public/assets/           atlases, backgrounds, tilesets, maps (Tiled .tmj)
art/concept              Higgsfield concept sheets (characters, enemies, items)
art/higgsfield           Higgsfield World 1 generations (tiles, blocks, props, backgrounds)
art/sprites              cut frames that get packed into atlases — replace a PNG and re-pack to swap art
```

## Art & audio

All art is Higgsfield output. Jimothy, enemies and items are cut from the concept sheets in
`art/concept`. Tiles, blocks, props (trees, bins, signs, porch) and parallax layers are cut from
the World 1 generations in `art/higgsfield`, listed with their job ids in that folder's README.
`npm run gen:art` rebuilds everything from those images; swapping art is a file replace there
followed by `npm run gen:art && npm run pack:atlases`. Decor is placed as `prop` objects in the
map so each sprite keeps its painted shape instead of being chopped into tiles. Each sprite is a
single pose for now (no frame-by-frame animation yet). Music (original, composed for the game) and sound effects (free CC0 recordings, plus a few made
in code) live in `public/assets/audio/` (see `CREDITS.md`), fetched at boot and decoded on the first tap or key press; the synthesized sounds
in `AudioManager` remain as a fallback for anything not loaded yet.

Deviation from the spec worth knowing: `JUMP_HOLD_GRAVITY_SCALE` is 0.6 (spec says 0.45) because
with the spec's gravity and jump velocity 0.45 gives a 4.6-tile jump; 0.6 lands the full jump on
the spec's 4.0 tiles (asserted in `tests/unit/jump.test.ts`).

## Deploying

Every push to `main` deploys to GitHub Pages (`.github/workflows/deploy.yml`): lint, unit tests,
build, then publish `dist/` to https://spencertownley-sys.github.io/jimothy/. It can also be run
by hand from the Actions tab ("deploy" → Run workflow). One-time setup: Settings → Pages →
Build and deployment → Source: **GitHub Actions**.

Every push to `main` is also built and deployed by Cloudflare Workers Builds to
https://jimothy.straydartstudios.com/, the address the Stray Dart Studios site links to.
`wrangler.jsonc` names the Worker (`jimothy`), serves `dist/` as static files and attaches the
custom domain. In the Cloudflare dashboard the build command is `npm run build` and the deploy
command is `npx wrangler deploy`.

CI (`.github/workflows/ci.yml`) runs lint, tests and a build on every push and pull request and
uploads `dist/` as an artifact.

If any recording ever has to come out, delete its `.mp3` in `public/assets/audio/` and the game
falls back to its synthesized music and sound effects.
