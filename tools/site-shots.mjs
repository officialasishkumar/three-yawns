// Development tool: photographs the landing page at several scroll positions.
//   node tools/site-shots.mjs <url> <out-dir> [width] [height]
import { chromium } from 'playwright-core';
import { readdirSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const [url, out, w = '1440', h = '900'] = process.argv.slice(2);
const cache = join(homedir(), 'Library/Caches/ms-playwright');
const dir = readdirSync(cache).filter((d) => d.startsWith('chromium_headless_shell-')).sort().pop();
const browser = await chromium.launch({
  executablePath: join(cache, dir, 'chrome-headless-shell-mac-arm64/chrome-headless-shell'),
});
const page = await (await browser.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1 })).newPage();
page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && console.log(`[${m.type()}]`, m.text()));
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
mkdirSync(out, { recursive: true });
await page.goto(url);
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(1200);
const vh = +h;
const stops = { hero: 0, one: 0.95 * vh, two: 1.8 * vh, three: 2.75 * vh };
for (const [name, y] of Object.entries(stops)) {
  await page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), y);
  await page.waitForTimeout(name === 'three' ? 4200 : 2600);
  await page.screenshot({ path: join(out, `${w}-${name}.png`) });
}
// tick the whole list (through the page: the list sways, so Playwright never sees it "stable")
await page.evaluate(() => document.querySelectorAll('.tick').forEach((b) => b.click()));
await page.waitForTimeout(2200);
await page.screenshot({ path: join(out, `${w}-done.png`) });
const total = await page.evaluate(() => document.documentElement.scrollHeight);
const evening = await page.evaluate(() => document.querySelector('.evening').offsetHeight);
let i = 0;
for (let y = evening; y < total - 10; y += vh * 0.9) {
  await page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), y);
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(out, `${w}-after-${i++}.png`) });
}
console.log('screens after the evening:', i, 'page height', total);
await browser.close();
