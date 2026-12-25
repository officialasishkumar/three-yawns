/**
 * Second opinion from the chest: a yawn starts with one long, deep breath in.
 *
 * The SDK's chest waveform has no fixed unit and no fixed direction (up can be in or out),
 * so the only thing compared here is size: how far the trace swings during a candidate yawn
 * against how far it usually swings in one breath.
 */

export type Vote = 'yes' | 'no' | 'unknown';

interface Sample {
  t: number;
  v: number;
}

const KEEP_MS = 90_000;
const USUAL_SPAN_MS = 45_000;
const CHUNK_MS = 5_000;
const MIN_CHUNKS = 4;

export class BreathTracker {
  private samples: Sample[] = [];

  push(t: number, v: number): void {
    if (!Number.isFinite(v) || !Number.isFinite(t)) return;
    const last = this.samples[this.samples.length - 1];
    if (last && t <= last.t) return;
    this.samples.push({ t, v });
    const cut = t - KEEP_MS;
    let drop = 0;
    while (drop < this.samples.length && this.samples[drop]!.t < cut) drop++;
    if (drop > 0) this.samples.splice(0, drop);
  }

  clear(): void {
    this.samples = [];
  }

  private range(from: number, to: number): { range: number; n: number; span: number } {
    let lo = Infinity;
    let hi = -Infinity;
    let n = 0;
    let first = 0;
    let last = 0;
    for (const s of this.samples) {
      if (s.t < from) continue;
      if (s.t > to) break;
      if (n === 0) first = s.t;
      last = s.t;
      if (s.v < lo) lo = s.v;
      if (s.v > hi) hi = s.v;
      n++;
    }
    return { range: n > 1 ? hi - lo : 0, n, span: last - first };
  }

  /** The usual size of one breath before `before`: the median swing over five-second pieces. */
  usualSwing(before: number): number | null {
    const swings: number[] = [];
    for (let end = before; end - CHUNK_MS >= before - USUAL_SPAN_MS; end -= CHUNK_MS) {
      const r = this.range(end - CHUNK_MS, end);
      // A piece only counts if the trace really covered it.
      if (r.n >= 20 && r.span >= CHUNK_MS * 0.8) swings.push(r.range);
    }
    if (swings.length < MIN_CHUNKS) return null;
    swings.sort((a, b) => a - b);
    const mid = swings[Math.floor(swings.length / 2)]!;
    return mid > 0 ? mid : null;
  }

  /**
   * Was the breath between `from` and `to` deeper than usual?
   * `ratio` is the swing in that stretch over the usual swing (null when unknown).
   */
  deepBreath(from: number, to: number, needed: number): { vote: Vote; ratio: number | null } {
    const usual = this.usualSwing(from - 500);
    const now = this.range(from, to);
    if (usual === null || now.n < 10 || now.span < Math.min(1000, (to - from) * 0.5)) {
      return { vote: 'unknown', ratio: null };
    }
    const ratio = now.range / usual;
    return { vote: ratio >= needed ? 'yes' : 'no', ratio };
  }
}
