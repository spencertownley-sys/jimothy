// Dev probe: what the built game downloads before the title screen can show (music streams in
// afterwards and isn't counted), and that sprite atlases and painted layers come as WebP.
// usage: npm run build && node scripts/dev/boot-size.mjs
import { chromium } from '@playwright/test';
import { serve } from './serve.mjs';
const BUDGET_MB = 6;
const server = await serve(4189);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/opt/pw-browsers/chromium', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const files = [];
const pending = [];
let titleUp = false;
page.on('response', (r) => {
  if (titleUp || r.url().startsWith('blob:')) return;
  pending.push(r.body().then((b) => files.push([b.length, r.url().replace(server.url, '')]), () => { /* no body */ }));
});
const t0 = Date.now();
await page.goto(server.url);
await page.waitForFunction(() => window.__jimothy?.activeScenes().includes('Title'), null, { timeout: 60000 });
titleUp = true;
const secs = (Date.now() - t0) / 1000;
await Promise.all(pending);
const counted = files.filter(([, u]) => !/^assets\/audio\/.*\.mp3$/.test(u));
const mb = counted.reduce((n, [b]) => n + b, 0) / 1e6;
counted.sort((a, b) => b[0] - a[0]);
for (const [b, u] of counted.slice(0, 8)) console.log(`${(b / 1e3).toFixed(0).padStart(6)} KB  ${u}`);
const pngArt = counted.filter(([, u]) => /assets\/(atlases|backgrounds)\/.*\.png$/.test(u)).map(([, u]) => u);
const results = [
  [`before the title: ${mb.toFixed(2)} MB in ${counted.length} files (budget ${BUDGET_MB} MB), up in ${secs.toFixed(1)} s locally`, mb < BUDGET_MB],
  [`atlases and painted layers load as WebP${pngArt.length ? ` (PNG: ${pngArt.join(', ')})` : ''}`, pngArt.length === 0],
];
for (const [name, ok] of results) console.log(ok ? 'PASS' : 'FAIL', name);
await browser.close();
server.kill();
const failed = results.filter(([, ok]) => !ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
