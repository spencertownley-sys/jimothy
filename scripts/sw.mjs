// Post-build: fills in dist/sw.js with this build's id and its two cache lists.
//   BOOT: the page, its scripts and the boot pack (World 1 and its cutscenes, the title, sound effects).
//   FULL: every other file the game uses. PNGs with a WebP twin, the title loop video (offline, the
//   title shows its still), the music (about 24 MB, which streams as it's needed) and the launch page are left out.
// usage: node scripts/sw.mjs [dist]
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = process.argv[2] ?? 'dist';
const all = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else all.push(relative(root, p).split('\\').join('/'));
  }
};
walk(root);
const has = new Set(all);
const files = all.filter((f) => {
  if (f === 'sw.js' || f.startsWith('launch/')) return false;
  if (/^assets\/(atlases|backgrounds)\/.*\.png$/.test(f) && has.has(f.replace(/\.png$/, '.webp'))) return false;
  if (/\.(mp4|webm)$/.test(f)) return false; // video streams with Range requests, which the worker leaves alone
  if (/^assets\/audio\/(?!sfx_).*\.mp3$/.test(f)) return false;
  return true;
});
// the opening and World 1's cutscenes, so a first play works offline from start to the goose
const W1 = new Set(['opening', '1-2', '1-3', 'postcard-w1']);
const w1Story = new Set();
let section = '';
for (const line of readFileSync('src/data/stories.ts', 'utf8').split('\n')) {
  const head = /^ {2}'?([\w-]+)'?: \{/.exec(line);
  if (head) section = head[1];
  for (const m of line.matchAll(/story:(\w+)/g)) if (W1.has(section)) w1Story.add(`assets/story/${m[1]}.jpg`);
}
const boot = (f) =>
  w1Story.has(f) ||
  f === 'index.html' || f === 'manifest.webmanifest' || f.startsWith('icons/') || /^assets\/[^/]+\.(js|css)$/.test(f) ||
  f.startsWith('assets/atlases/') || /^assets\/audio\/sfx_/.test(f) || f.startsWith('assets/ui/') || f.startsWith('assets/fonts/') ||
  /^assets\/(tilesets\/ballard|backgrounds\/(bg_ballard_|title_|worldmap|map_ballard))/.test(f) || /^assets\/maps\/1-/.test(f);
const BOOT = ['./', ...files.filter(boot)];
const FULL = files.filter((f) => !boot(f));
const hash = createHash('sha256');
hash.update(readFileSync('public/sw.js')); // a change to the worker itself is a new build too
for (const f of files.sort()) hash.update(f).update(readFileSync(join(root, f)));
const version = hash.digest('hex').slice(0, 12);
const swPath = join(root, 'sw.js');
const sw = readFileSync('public/sw.js', 'utf8') // the template, so a second run still works
  .replace("const VERSION = 'dev';", `const VERSION = '${version}';`)
  .replace('const BOOT = [];', `const BOOT = ${JSON.stringify(BOOT)};`)
  .replace('const FULL = [];', `const FULL = ${JSON.stringify(FULL)};`);
writeFileSync(swPath, sw);
const mb = (list) => (list.filter((f) => f !== './').reduce((n, f) => n + statSync(join(root, f)).size, 0) / 1e6).toFixed(1);
console.log(`sw: build ${version}, boot ${BOOT.length} files (${mb(BOOT)} MB), full ${FULL.length} more (${mb(FULL)} MB)`);
