// Which InDesign to talk to.
//
//   1. INDESIGN_APP_NAME, if set ("Adobe InDesign 2026")
//   2. the newest InDesign that is running
//   3. the newest InDesign installed in /Applications
//   4. "Adobe InDesign 2027"

import { execFileSync } from 'child_process';
import fs from 'fs';

export const DEFAULT_APP_NAME = 'Adobe InDesign 2027';
const NAME = /^Adobe InDesign (\d{4})$/;

const newest = (names) => names.filter((n) => NAME.test(n)).sort((a, b) => Number(b.match(NAME)[1]) - Number(a.match(NAME)[1]))[0];

// Pure choice, for tests: running and installed are lists of application names
export function pickAppName({ env, running = [], installed = [] }) {
  if (env && env.trim()) return env.trim();
  return newest(running) || newest(installed) || DEFAULT_APP_NAME;
}

export function runningInDesigns() {
  try {
    const out = execFileSync('pgrep', ['-lf', 'Adobe InDesign 20[0-9][0-9]\\.app/Contents/MacOS/Adobe InDesign'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return [...new Set([...out.matchAll(/\/(Adobe InDesign \d{4})\.app\/Contents\/MacOS\//g)].map((m) => m[1]))];
  } catch {
    return [];   // pgrep exits 1 when nothing matches
  }
}

export function installedInDesigns(dir = '/Applications') {
  try {
    return fs.readdirSync(dir).filter((n) => NAME.test(n) && fs.existsSync(`${dir}/${n}/${n}.app`));
  } catch {
    return [];
  }
}

export function resolveAppName(env = process.env.INDESIGN_APP_NAME) {
  if (env && env.trim()) return env.trim();
  return pickAppName({ running: runningInDesigns(), installed: installedInDesigns() });
}
