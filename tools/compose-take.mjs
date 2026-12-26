// Development tool: lays the window videos made by THREE_YAWNS_RECORD (src/main/record.ts) over
// a backdrop, in the order the real windows are stacked, and writes one video of the whole
// pretend desktop.
//   node tools/compose-take.mjs <record-folder> <out.mp4> [--from=seconds] [--to=seconds]
// The backdrop is tools/take/backdrop.html: a plain page of grey bars standing in for whatever
// is on the person's screen. Nothing of a real screen is involved.
import { chromium } from 'playwright-core';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [dir, out, ...rest] = process.argv.slice(2);
const opt = Object.fromEntries(rest.map((a) => a.replace(/^--/, '').split('=')));
const layout = JSON.parse(readFileSync(join(dir, 'layout.json'), 'utf8'));
const FFMPEG = process.env.FFMPEG ?? '/opt/homebrew/bin/ffmpeg';

function browserPath() {
  const cache = join(homedir(), 'Library/Caches/ms-playwright');
  const d = readdirSync(cache).filter((x) => x.startsWith('chromium_headless_shell-')).sort().pop();
  return join(cache, d, 'chrome-headless-shell-mac-arm64/chrome-headless-shell');
}

// 1. The backdrop, at the recording's own size.
const scale = layout.scale ?? layout.width / 1280;
const backdrop = join(dir, 'backdrop.png');
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? browserPath() });
const page = await (await browser.newContext({ viewport: { width: Math.round(layout.width / scale), height: Math.round(layout.height / scale) }, deviceScaleFactor: scale })).newPage();
await page.goto(pathToFileURL(resolve('tools/take/backdrop.html')).href);
await page.screenshot({ path: backdrop });
await browser.close();

// 2. The windows over it: the moon lowest, then the screen-wide overlay, then the camera view.
const order = { moon: 0, overlay: 1, sees: 2 };
const streams = [...layout.streams].sort((a, b) => (order[a.name] ?? 9) - (order[b.name] ?? 9));
const args = ['-hide_banner', '-loglevel', 'error', '-y', '-loop', '1', '-framerate', String(layout.fps), '-i', backdrop];
for (const s of streams) args.push('-itsoffset', String(s.startSeconds), '-i', join(dir, s.file));
let last = '0:v';
const chain = [];
streams.forEach((s, i) => {
  const next = `v${i + 1}`;
  // The windows were drawn with see-through parts already multiplied in.
  chain.push(`[${last}][${i + 1}:v]overlay=x=${s.x}:y=${s.y}:alpha=premultiplied:eof_action=pass:enable='gte(t,${s.startSeconds})'[${next}]`);
  last = next;
});
const from = Number(opt.from ?? 0);
const to = Number(opt.to ?? layout.seconds);
chain.push(`[${last}]trim=start=${from}:end=${to},setpts=PTS-STARTPTS,format=yuv420p[out]`);
args.push('-filter_complex', chain.join(';'), '-map', '[out]', '-r', String(layout.fps), '-c:v', 'libx264', '-crf', '14', '-preset', 'medium', '-movflags', '+faststart', out);
const run = spawnSync(FFMPEG, args, { stdio: 'inherit' });
if (run.status !== 0) process.exit(run.status ?? 1);
console.log(`wrote ${out}: ${(to - from).toFixed(1)} s, ${layout.width}x${layout.height}, ${streams.length} windows`);
