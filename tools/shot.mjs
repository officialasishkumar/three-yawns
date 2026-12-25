// Development tool: photographs one of the app's windows in a chosen stage state.
//   node tools/shot.mjs <page> <stage> <width>x<height> <out.png> [--bg=light|dark|none] [--wait=ms] [--eval="js"] [--query="a=b"]
// The page runs in a plain browser with the stand-in bridge from src/renderer/ui/stage.ts.
import { chromium } from 'playwright-core';
import { readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [page, stage, size, out, ...rest] = process.argv.slice(2);
const opt = Object.fromEntries(rest.map((a) => a.replace(/^--/, '').split(/=(.*)/s).slice(0, 2)));
const [width, height] = size.split('x').map(Number);

function browserPath() {
  const cache = join(homedir(), 'Library/Caches/ms-playwright');
  const dir = readdirSync(cache).filter((d) => d.startsWith('chromium_headless_shell-')).sort().pop();
  return join(cache, dir, 'chrome-headless-shell-mac-arm64/chrome-headless-shell');
}

const BACKGROUNDS = {
  none: 'transparent',
  dark: '#1e1e24',
  light: '#f4f4f1',
};

const browser = await chromium.launch({ executablePath: process.env.CHROME ?? browserPath() });
const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: Number(opt.scale ?? 2) });
const p = await ctx.newPage();
p.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && console.log(`[${m.type()}]`, m.text()));
p.on('pageerror', (e) => console.log('[pageerror]', e.message));
const url = pathToFileURL(resolve(`dist/renderer/${page}.html`)).href + `?stage=${stage}${opt.query ? '&' + opt.query : ''}`;
await p.goto(url);
const bg = opt.bg ?? 'none';
if (bg !== 'none') {
  // A stand-in for whatever is on the person's screen under a see-through window.
  await p.addStyleTag({
    content:
      bg === 'light'
        ? `html{background:${BACKGROUNDS.light} repeating-linear-gradient(#0000 0 26px,#d9d9d4 26px 27px)}`
        : `html{background:${BACKGROUNDS.dark} repeating-linear-gradient(#0000 0 26px,#2c2c35 26px 27px)}`,
  });
}
await p.evaluate(() => document.fonts.ready);
if (opt.eval) await p.evaluate(opt.eval);
await p.waitForTimeout(Number(opt.wait ?? 600));
if (opt.eval2) {
  await p.evaluate(opt.eval2);
  await p.waitForTimeout(Number(opt.wait2 ?? 600));
}
await p.screenshot({ path: out, omitBackground: bg === 'none' });
await browser.close();
console.log('wrote', out);
