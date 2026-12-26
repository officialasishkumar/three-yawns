// Bundles the three parts of the app with esbuild:
//   main     → Node/Electron main process (CommonJS, SDK left external so koffi can load its native library)
//   preload  → the small bridge exposed to every window
//   renderer → one bundle per window (moon, panel, overlay)
import { build, context } from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';

const watch = process.argv.includes('--watch');
const production = process.argv.includes('--production');

const common = {
  bundle: true,
  sourcemap: !production,
  minify: production,
  logLevel: 'info',
  define: { 'process.env.NODE_ENV': JSON.stringify(production ? 'production' : 'development') },
};

const targets = [
  {
    ...common,
    entryPoints: ['src/main/main.ts'],
    outfile: 'dist/main/main.js',
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    external: ['electron', '@smartspectra/node-sdk', 'koffi'],
  },
  {
    ...common,
    entryPoints: ['src/preload/preload.ts'],
    outfile: 'dist/preload/preload.js',
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    external: ['electron'],
  },
  {
    ...common,
    entryPoints: {
      moon: 'src/renderer/moon/index.tsx',
      panel: 'src/renderer/panel/index.tsx',
      overlay: 'src/renderer/overlay/index.tsx',
      sees: 'src/renderer/sees/index.tsx',
    },
    outdir: 'dist/renderer',
    platform: 'browser',
    format: 'iife',
    target: 'chrome130',
    jsx: 'automatic',
    jsxImportSource: 'preact',
    loader: { '.woff2': 'file', '.svg': 'text', '.png': 'file', '.mp3': 'file', '.ogg': 'file' },
    assetNames: 'assets/[name]-[hash]',
  },
];

async function copyStatic() {
  await mkdir('dist/renderer', { recursive: true });
  await cp('src/renderer/static', 'dist/renderer', { recursive: true });
  if (existsSync('assets')) await cp('assets', 'dist/assets', { recursive: true });
}

if (!watch) await rm('dist', { recursive: true, force: true });
await copyStatic();

if (watch) {
  for (const t of targets) (await context(t)).watch();
} else {
  await Promise.all(targets.map((t) => build(t)));
}
