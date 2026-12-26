// Builds the landing page into site/dist. It is drawn with the app's own components.
import { build } from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';

await rm('site/dist', { recursive: true, force: true });
await mkdir('site/dist', { recursive: true });
await build({
  entryPoints: { site: 'site/index.tsx' },
  outdir: 'site/dist',
  bundle: true,
  minify: true,
  platform: 'browser',
  format: 'iife',
  target: 'es2020',
  jsx: 'automatic',
  jsxImportSource: 'preact',
  loader: { '.woff2': 'file' },
  assetNames: 'assets/[name]-[hash]',
  define: { 'process.env.NODE_ENV': '"production"' },
  logLevel: 'info',
});
await cp('site/index.html', 'site/dist/index.html');
await cp('docs/bedtime.png', 'site/dist/og.png');
await cp('build/icon.png', 'site/dist/icon.png');
