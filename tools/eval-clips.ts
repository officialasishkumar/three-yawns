/**
 * Development tool. Runs the yawn detector over landmark files made from recorded clips
 * (tools/landmarks_from_clips.py) and compares what it counts with the hand labels.
 *
 *   node tools/run.mjs eval-clips <landmarks-dir> <manifest.json> [--fps=10] [--verbose] [--set key=value ...]
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { faceFeatures, LANDMARK_COUNT, type FaceFeatures } from '../src/core/landmarks';
import { DEFAULT_CONFIG, YawnDetector, type DetectorConfig, type DetectorEvent } from '../src/core/yawn-detector';

interface Label {
  start_s: number;
  peak_s: number;
  end_s: number;
  uncertain?: boolean;
  hand_over_mouth?: boolean;
}
interface Clip {
  file: string;
  kind: 'yawn' | 'negative';
  negative_type?: string | null;
  duration_s: number;
  events?: Label[];
}

const args = process.argv.slice(2);
const [dir, manifestPath] = args as [string, string];
const flag = (name: string) => args.find((a) => a.startsWith(`--${name}`));
const fps = Number(flag('fps')?.split('=')[1] ?? 30);
const verbose = !!flag('verbose');
const config: Partial<DetectorConfig> = {};
for (const a of args.filter((x) => x.startsWith('--set'))) {
  const [k, v] = a.replace(/^--set[= ]?/, '').split('=') as [keyof DetectorConfig, string];
  (config as Record<string, number>)[k] = Number(v);
}

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { clips: Clip[] };
const files = new Set(readdirSync(dir));

function frames(file: string): { t: number; f: FaceFeatures | null }[] {
  const out: { t: number; f: FaceFeatures | null }[] = [];
  const keep = Math.max(1, Math.round(30 / fps));
  let i = 0;
  for (const line of readFileSync(join(dir, file), 'utf8').split('\n')) {
    if (!line) continue;
    if (i++ % keep !== 0) continue;
    const row = JSON.parse(line) as { t: number; p: Record<string, [number, number]> | null };
    if (!row.p) {
      out.push({ t: row.t, f: null });
      continue;
    }
    const pts = new Float32Array(LANDMARK_COUNT * 2);
    for (const [k, [x, y]] of Object.entries(row.p)) {
      pts[Number(k) * 2] = x;
      pts[Number(k) * 2 + 1] = y;
    }
    out.push({ t: row.t, f: faceFeatures(pts, row.t) });
  }
  return out;
}

let tp = 0;
let fn = 0;
let fp = 0;
let tpOpen = 0;
let fnOpen = 0;
let tpCovered = 0;
let fnCovered = 0;
let negMinutes = 0;
const fpList: string[] = [];
const missList: string[] = [];
const reasons: Record<string, number> = {};

for (const clip of manifest.clips) {
  const file = clip.file.replace('.mp4', '.jsonl');
  if (!files.has(file) || clip.file.startsWith('pos-14')) continue;
  const det = new YawnDetector(config);
  const events: DetectorEvent[] = [];
  const fr = frames(file);
  // Files made through the SDK also carry its breathing waveform and its blink and talking flags.
  const side = <T>(ext: string): T[] => {
    const path = join(dir, file.replace('.jsonl', ext));
    return existsSync(path) ? readFileSync(path, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as T) : [];
  };
  const breath = side<{ t: number; v: number }>('.breath.jsonl');
  const flagRows = side<{ t: number; blinking?: boolean; talking?: boolean }>('.flags.jsonl');
  let bi = 0;
  let fi = 0;
  const flags = { blinking: false, talking: false };
  for (const { t, f } of fr) {
    while (bi < breath.length && breath[bi]!.t <= t) det.pushBreath(breath[bi]!.t, breath[bi++]!.v);
    while (fi < flagRows.length && flagRows[fi]!.t <= t) {
      const r = flagRows[fi++]!;
      if (r.blinking !== undefined) flags.blinking = r.blinking;
      if (r.talking !== undefined) flags.talking = r.talking;
    }
    events.push(...det.push(f, t, flags));
  }
  const yawns = events.filter((e) => e.kind === 'yawn');
  const labels = clip.events ?? [];
  const used = new Set<number>();
  for (const l of labels) {
    const hit = yawns.findIndex((y, i) => !used.has(i) && y.t / 1000 >= l.start_s - 1 && y.t / 1000 <= l.end_s + 1.5);
    const covered = !!l.hand_over_mouth;
    if (hit >= 0) {
      used.add(hit);
      tp++;
      covered ? tpCovered++ : tpOpen++;
    } else {
      fn++;
      covered ? fnCovered++ : fnOpen++;
      // What did the mouth do inside the labelled stretch?
      const inside = fr.filter((x) => x.f && x.t / 1000 >= l.start_s - 0.5 && x.t / 1000 <= l.end_s + 0.5).map((x) => x.f!);
      const peak = inside.reduce((m, f) => Math.max(m, f.gape), 0);
      const mar = inside.reduce((m, f) => Math.max(m, f.mar), 0);
      const rej = events.filter((e) => e.kind === 'rejected' && e.t / 1000 >= l.start_s - 1 && e.t / 1000 <= l.end_s + 2);
      missList.push(
        `${clip.file} @${l.start_s}-${l.end_s}s ${covered ? '(hand)' : ''} peak gape ${peak.toFixed(2)} mar ${mar.toFixed(2)} ` +
          `faces ${inside.length} ${rej.map((r) => (r.kind === 'rejected' ? `${r.reason}/${r.peakGape.toFixed(2)}/${Math.round(r.holdMs)}ms` : '')).join(' ')}`,
      );
    }
  }
  yawns.forEach((y, i) => {
    if (used.has(i)) return;
    fp++;
    fpList.push(`${clip.file} @${(y.t / 1000).toFixed(1)}s peak ${y.kind === 'yawn' ? y.peakGape.toFixed(2) : ''} hold ${y.kind === 'yawn' ? Math.round(y.holdMs) : ''}ms eyes ${y.kind === 'yawn' ? y.votes.eyes : ''} breath ${y.kind === 'yawn' ? y.votes.breath : ''}`);
  });
  for (const e of events) if (e.kind === 'rejected') reasons[e.reason] = (reasons[e.reason] ?? 0) + 1;
  const labelled = labels.reduce((s, l) => s + (l.end_s - l.start_s), 0);
  negMinutes += (clip.duration_s - labelled) / 60;
  if (verbose) {
    console.log(
      `${clip.file.padEnd(48)} labels ${labels.length} counted ${yawns.length} ` +
        events.filter((e) => e.kind === 'rejected').map((e) => (e.kind === 'rejected' ? e.reason : '')).join(','),
    );
    for (const y of yawns) {
      if (y.kind !== 'yawn') continue;
      console.log(
        `    counted @${(y.t / 1000).toFixed(1)}s after ${Math.round(y.holdMs)} ms open, peak ${y.peakGape.toFixed(2)}, ` +
          `eyes ${y.votes.eyes}${y.eyeRatio === null ? '' : ` (${y.eyeRatio.toFixed(2)} of resting)`}, ` +
          `breath ${y.votes.breath}${y.breathRatio === null ? '' : ` (${y.breathRatio.toFixed(2)} of the usual swing)`}`,
      );
    }
  }
}

console.log(`\nconfig: ${JSON.stringify({ ...DEFAULT_CONFIG, ...config })}`);
console.log(`frames per second: ${fps}`);
console.log(`yawns caught: ${tp} of ${tp + fn}   (uncovered ${tpOpen} of ${tpOpen + fnOpen}, hand over mouth ${tpCovered} of ${tpCovered + fnCovered})`);
console.log(`false counts: ${fp} in ${negMinutes.toFixed(1)} minutes of other footage`);
console.log(`refused: ${JSON.stringify(reasons)}`);
if (fpList.length) console.log('\nfalse counts:\n  ' + fpList.join('\n  '));
if (missList.length) console.log('\nmissed:\n  ' + missList.join('\n  '));
