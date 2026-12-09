// Render dashboard screenshots with headless Chromium (from the Playwright cache).
// Usage:
//   node server.mjs &            (in another shell, or set LP_URL)
//   node scripts/screenshot.mjs
// Screenshots land in screenshots/. The page fetches /api/plan on load, and
// --virtual-time-budget waits for the fetch + render.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = join(here, '..');
const CHROME = join(process.env.HOME, '.cache/ms-playwright/chromium-1255/chrome-linux64/chrome');
const BASE = process.env.LP_URL || 'http://localhost:3000';
const OUT_DIR = join(ROOT, 'screenshots');

if (!existsSync(CHROME)) {
  console.error(`Chromium not found at ${CHROME}. Install Playwright browsers first.`);
  process.exit(1);
}

mkdirSync(OUT_DIR, { recursive: true });
// Heights are the measured document heights at each width (Dec 2026:
// desktop body.scrollHeight 2118px at 1280px, mobile 3600px at 390px —
// measured by pixel scan of a 6000px-tall shot, NOT --dump-dom, because old
// headless Chrome clamps --dump-dom windows to a 500px minimum width and
// reports a wrong height. The old mobile value 3178px was wrong: it cut the
// screenshot off mid-methodology. Re-measure if the page changes, or the
// full shot will have trailing whitespace / cut off.
const shots = [
  { name: 'planner-top.png', size: '1280,1000' },
  { name: 'planner-full.png', size: '1280,2118' },
  { name: 'planner-mobile.png', size: '390,3600' },
];
for (const shot of shots) {
  const out = join(OUT_DIR, shot.name);
  execFileSync(CHROME, [
    '--headless', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
    `--screenshot=${out}`, `--window-size=${shot.size}`,
    '--virtual-time-budget=9000', `${BASE}/`,
  ], { stdio: 'inherit' });
  console.log(`${shot.name}: ${out}`);
}
console.log('done.');
