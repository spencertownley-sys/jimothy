// Post-build: a WebP copy of every sprite atlas and painted background in dist/ (the game loads
// those in a build; see src/core/assets.ts). The PNGs stay next to them. usage: node scripts/webp.mjs [dist]
import sharp from 'sharp';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = process.argv[2] ?? 'dist';
let before = 0;
let after = 0;
for (const dir of ['assets/atlases', 'assets/backgrounds']) {
  const abs = join(root, dir);
  for (const f of readdirSync(abs).filter((n) => n.endsWith('.png'))) {
    const src = join(abs, f);
    const out = src.replace(/\.png$/, '.webp');
    await sharp(src).webp({ quality: 88, alphaQuality: 95, effort: 5, smartSubsample: true }).toFile(out);
    before += statSync(src).size;
    after += statSync(out).size;
  }
}
console.log(`webp: ${(before / 1e6).toFixed(1)} MB of PNG → ${(after / 1e6).toFixed(1)} MB of WebP`);
