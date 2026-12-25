/** Development tool: lists every stretch where the mouth is open in each clip, with its shape. */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { faceFeatures, LANDMARK_COUNT } from '../src/core/landmarks';

const [dir, manifestPath, lowArg] = process.argv.slice(2) as [string, string, string?];
const LOW = Number(lowArg ?? 0.14);
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { clips: any[] };
const med = (a: number[]) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)]! : NaN);

for (const clip of manifest.clips) {
  const file = clip.file.replace('.mp4', '.jsonl');
  if (!readdirSync(dir).includes(file)) continue;
  const rows = readFileSync(join(dir, file), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const fs = rows.map((r: any) => {
    if (!r.p) return null;
    const pts = new Float32Array(LANDMARK_COUNT * 2);
    for (const [k, [x, y]] of Object.entries(r.p) as any) { pts[+k * 2] = x; pts[+k * 2 + 1] = y; }
    return faceFeatures(pts, r.t);
  });
  // smooth gape (120 ms)
  let g = 0; let last: number | null = null;
  const sm: (number | null)[] = fs.map((f: any) => {
    if (!f) { last = null; return null; }
    const dt = last === null ? 0 : f.t - last; last = f.t;
    g += (f.gape - g) * (dt === 0 ? 1 : 1 - Math.exp(-dt / 120));
    return g;
  });
  const restEyes = fs.filter((f: any, i: number) => f && (sm[i] ?? 1) < 0.08).map((f: any) => f.eye);
  const restEye = med(restEyes);
  const restJaw = med(fs.filter((f: any, i: number) => f && (sm[i] ?? 1) < 0.08).map((f: any) => f.jaw));
  const segs: string[] = [];
  let start = -1;
  for (let i = 0; i <= fs.length; i++) {
    const open = i < fs.length && sm[i] !== null && sm[i]! > LOW;
    if (open && start < 0) start = i;
    if (!open && start >= 0) {
      const seg = fs.slice(start, i).filter(Boolean) as any[];
      const s = sm.slice(start, i).filter((x) => x !== null) as number[];
      const dur = (fs[i - 1]?.t ?? seg[seg.length - 1].t) - seg[0].t;
      if (dur >= 500) {
        const peak = Math.max(...s);
        const above = (th: number) => (s.filter((x) => x > th).length * 1000) / 30;
        // direction changes with a 0.04 step
        let rev = 0; let dirn = 1; let ext = s[0]!;
        for (const v of s) {
          if (dirn === 1) { if (v > ext) ext = v; else if (ext - v >= 0.04) { dirn = -1; ext = v; rev++; } }
          else { if (v < ext) ext = v; else if (v - ext >= 0.04) { dirn = 1; ext = v; rev++; } }
        }
        const t0 = seg[0].t / 1000; const t1 = t0 + dur / 1000;
        const lab = (clip.events ?? []).some((e: any) => t0 < e.end_s + 0.5 && t1 > e.start_s - 0.5);
        const wide = seg.filter((f, k) => s[k]! > peak * 0.7);
        segs.push(
          `   ${lab ? 'YAWN ' : '     '}${t0.toFixed(1).padStart(5)}s dur ${(dur / 1000).toFixed(1)} peak ${peak.toFixed(2)} ` +
          `>.2 ${Math.round(above(0.2))} >.25 ${Math.round(above(0.25))} >.3 ${Math.round(above(0.3))} ` +
          `mar ${med(wide.map((f) => f.mar)).toFixed(2)} width ${med(wide.map((f) => f.width)).toFixed(2)} rev ${rev} ` +
          `eye ${(med(wide.map((f) => f.eye)) / restEye).toFixed(2)} jaw ${(med(wide.map((f) => f.jaw)) / restJaw).toFixed(2)} yaw ${med(wide.map((f) => Math.abs(f.yaw))).toFixed(2)}`,
        );
      }
      start = -1;
    }
  }
  console.log(`${clip.file}  [${clip.kind}${clip.negative_type ? ': ' + clip.negative_type : ''}] restEye ${restEye.toFixed(2)} labels ${(clip.events ?? []).map((e: any) => `${e.start_s}-${e.end_s}${e.hand_over_mouth ? 'H' : ''}`).join(' ')}`);
  for (const s of segs) console.log(s);
}
