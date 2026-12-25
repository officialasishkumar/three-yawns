// Bundles one of the TypeScript tools in this folder and runs it: node tools/run.mjs <name> [args]
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
const [name, ...rest] = process.argv.slice(2);
const out = `dist/tools/${name}.cjs`;
await build({ entryPoints: [`tools/${name}.ts`], bundle: true, platform: 'node', format: 'cjs', outfile: out, logLevel: 'warning', external: ['electron', '@smartspectra/node-sdk', 'koffi'] });
process.exit(spawnSync(process.execPath, [out, ...rest], { stdio: 'inherit' }).status ?? 1);
