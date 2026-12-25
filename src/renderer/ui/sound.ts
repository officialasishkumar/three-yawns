/**
 * Every sound is made here with WebAudio: no audio files are shipped.
 * A music-box voice (a sine with two quiet, slightly-off partials and a fast decay) plays one
 * lullaby phrase across the evening, a note or two per yawn. Paper sounds are short bursts
 * of filtered noise. Quiet by design, and nothing ever loops.
 */

let ctx: AudioContext | null = null;
let out: GainNode | null = null;
let enabled = true;

export function setSound(on: boolean): void {
  enabled = on;
}

function audio(): { ctx: AudioContext; out: GainNode } | null {
  if (!enabled) return null;
  try {
    if (!ctx) {
      ctx = new AudioContext();
      out = ctx.createGain();
      out.gain.value = 0.5;
      // A short, soft tail so notes do not stop dead.
      const delay = ctx.createDelay(0.5);
      delay.delayTime.value = 0.19;
      const feedback = ctx.createGain();
      feedback.gain.value = 0.24;
      const damp = ctx.createBiquadFilter();
      damp.type = 'lowpass';
      damp.frequency.value = 2400;
      out.connect(ctx.destination);
      out.connect(delay);
      delay.connect(damp);
      damp.connect(feedback);
      feedback.connect(delay);
      damp.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') void ctx.resume();
    return { ctx, out: out! };
  } catch {
    return null;
  }
}

// D major pentatonic, the phrase the evening plays.
const NOTE: Record<string, number> = {
  D4: 293.66,
  A4: 440.0,
  B4: 493.88,
  D5: 587.33,
  E5: 659.25,
  Fs5: 739.99,
  A5: 880.0,
  B5: 987.77,
  D6: 1174.66,
  E6: 1318.51,
};

function pluck(name: keyof typeof NOTE | number, when = 0, level = 0.22): void {
  const a = audio();
  if (!a) return;
  const f = typeof name === 'number' ? name : NOTE[name]!;
  const t = a.ctx.currentTime + when;
  const partials: [number, number, number][] = [
    [1, 1, 1.6],
    [2.76, 0.22, 0.5],
    [5.4, 0.08, 0.22],
  ];
  for (const [ratio, amp, decay] of partials) {
    const osc = a.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = f * ratio;
    const g = a.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level * amp, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    osc.connect(g).connect(a.out);
    osc.start(t);
    osc.stop(t + decay + 0.05);
  }
}

function pad(freqs: number[], when: number, seconds: number, level = 0.05): void {
  const a = audio();
  if (!a) return;
  const t = a.ctx.currentTime + when;
  for (const f of freqs) {
    const osc = a.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = f;
    const g = a.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + seconds * 0.35);
    g.gain.linearRampToValueAtTime(0, t + seconds);
    osc.connect(g).connect(a.out);
    osc.start(t);
    osc.stop(t + seconds + 0.1);
  }
}

function paper(when = 0, seconds = 0.16, level = 0.06, tone = 2600): void {
  const a = audio();
  if (!a) return;
  const t = a.ctx.currentTime + when;
  const n = Math.floor(a.ctx.sampleRate * seconds);
  const buffer = a.ctx.createBuffer(1, n, a.ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < n; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2;
  const src = a.ctx.createBufferSource();
  src.buffer = buffer;
  const band = a.ctx.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = tone;
  band.Q.value = 0.7;
  const g = a.ctx.createGain();
  g.gain.value = level;
  src.connect(band).connect(g).connect(a.out);
  src.start(t);
}

export const sounds = {
  /** Yawn number `n` of the evening: a little more of the phrase each time. */
  yawn(n: number): void {
    if (n <= 1) {
      pluck('Fs5');
    } else if (n === 2) {
      pluck('Fs5');
      pluck('A5', 0.22);
    } else {
      pad([NOTE.D4!, NOTE.A4!], 0.5, 5.5);
      pluck('B5', 0.6);
      pluck('A5', 1.0);
      pluck('Fs5', 1.4);
      pluck('D5', 2.0, 0.26);
    }
  },
  /** The list unrolls. */
  unroll(): void {
    paper(0, 0.34, 0.05, 1800);
    paper(0.12, 0.2, 0.035, 3200);
  },
  /** Tick number `i` (0-based) of `total`; each is a step higher and the last one resolves. */
  tick(i: number, total: number): void {
    const steps: (keyof typeof NOTE)[] = ['D5', 'E5', 'Fs5', 'A5', 'B5', 'D6', 'E6'];
    paper(0, 0.07, 0.03, 4200);
    if (i >= total - 1) {
      pluck('A5', 0.02);
      pluck('D6', 0.2, 0.24);
      pluck('Fs5', 0.2, 0.12);
      pad([NOTE.D4!, NOTE.A4!], 0.2, 4.5, 0.04);
    } else {
      pluck(steps[Math.min(i, steps.length - 1)]!, 0.02);
    }
  },
  /** A tick taken back. */
  untick(): void {
    paper(0, 0.06, 0.03, 2200);
  },
  /** The dim lifts ("not yet"). */
  lift(): void {
    pluck('A4', 0, 0.12);
  },
  /** A soft tap for ordinary presses. */
  tap(): void {
    paper(0, 0.05, 0.03, 3000);
  },
  /** The thread snaps (delete everything). */
  snap(): void {
    paper(0, 0.1, 0.09, 5200);
    pluck('D4', 0.03, 0.12);
  },
};
