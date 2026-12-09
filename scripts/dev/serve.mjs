// Starts the game for a dev probe: `vite preview` of dist/ (or the dev server with dev: true) on a
// fixed port, and fails loudly if the port is taken instead of quietly talking to some other
// server. The server is stopped when the probe exits, even on a crash.
import { spawn } from 'node:child_process';
/* global fetch */
import { join } from 'node:path';
import { existsSync } from 'node:fs';

/** The Chromium to launch: $CHROMIUM_PATH, the one pre-installed here, or Playwright's own (in CI). */
export const chromiumPath = process.env.CHROMIUM_PATH ?? (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);

const vite = join(process.cwd(), 'node_modules', 'vite', 'bin', 'vite.js');

export async function serve(port, { dev = false } = {}) {
  const args = [vite, ...(dev ? [] : ['preview']), '--port', String(port), '--host', '127.0.0.1', '--strictPort'];
  const child = spawn(process.execPath, args, { cwd: process.cwd(), stdio: ['ignore', 'ignore', 'pipe'] });
  let err = '';
  child.stderr.on('data', (d) => (err += d));
  const stop = () => { if (child.exitCode === null) child.kill(); };
  process.on('exit', stop);
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { stop(); process.exit(130); });
  const url = `http://127.0.0.1:${port}/`;
  for (let i = 0; i < 200; i++) {
    if (child.exitCode !== null) throw new Error(`vite on port ${port} exited: ${err.trim()}`);
    try {
      if ((await fetch(url)).ok) return { url, kill: stop };
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  stop();
  throw new Error(`vite on port ${port} did not start: ${err.trim()}`);
}
