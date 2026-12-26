import { describe, expect, it } from 'vitest';
import { faceFeatures } from '../src/core/landmarks';
import { YawnDetector, personalise, type DetectorEvent } from '../src/core/yawn-detector';
import { bump, facePoints, type Pose } from './helpers';

const FPS = 30;
const STEP = 1000 / FPS;

/** Runs `seconds` of frames through a detector; `pose(t)` gives the face at time t (ms). */
function run(
  det: YawnDetector,
  seconds: number,
  pose: (t: number) => Pose | null,
  opts: { from?: number; breath?: (t: number) => number } = {},
): DetectorEvent[] {
  const events: DetectorEvent[] = [];
  const from = opts.from ?? 0;
  for (let t = from; t < from + seconds * 1000; t += STEP) {
    if (opts.breath) det.pushBreath(t, opts.breath(t));
    const p = pose(t);
    events.push(...det.push(p ? faceFeatures(facePoints(p), t) : null, t));
  }
  return events;
}

const yawns = (e: DetectorEvent[]) => e.filter((x) => x.kind === 'yawn');
const rejects = (e: DetectorEvent[]) => e.filter((x) => x.kind === 'rejected');
const rest = (): Pose => ({ gape: 0.02 });

/** Ten seconds of a resting face so the detector has learned the resting eye openness. */
function settled(): YawnDetector {
  const det = new YawnDetector();
  run(det, 10, rest);
  return det;
}

describe('faceFeatures', () => {
  it('reads the mouth and eyes as ratios, whatever the face size', () => {
    const near = faceFeatures(facePoints({ gape: 0.5, eye: 0.2, scale: 320 }), 0)!;
    const far = faceFeatures(facePoints({ gape: 0.5, eye: 0.2, scale: 90 }), 0)!;
    expect(near.gape).toBeCloseTo(0.5, 2);
    expect(far.gape).toBeCloseTo(0.5, 2);
    expect(near.eye).toBeCloseTo(0.2, 2);
    expect(near.scalePx).toBeCloseTo(320, 0);
    expect(Math.abs(near.yaw)).toBeLessThan(0.05);
  });

  it('refuses points that cannot be a face', () => {
    expect(faceFeatures(new Float32Array(10), 0)).toBeNull();
    expect(faceFeatures(new Float32Array(478 * 2), 0)).toBeNull();
  });

  it('reports a head turn', () => {
    expect(faceFeatures(facePoints({ yaw: 0.9 }), 0)!.yaw).toBeGreaterThan(0.6);
  });
});

describe('YawnDetector', () => {
  it('counts a slow, tall yawn with narrowed eyes, once, while the mouth is still open', () => {
    const det = settled();
    const start = 10_000;
    const e = run(
      det,
      8,
      (t) => {
        const k = bump(t, start + 500, 1200, 2500, 900);
        return { gape: 0.02 + 0.55 * k, eye: 0.28 - 0.12 * k, width: 0.55 - 0.08 * k };
      },
      { from: start },
    );
    const y = yawns(e);
    expect(y).toHaveLength(1);
    expect(y[0]!.votes.eyes).toBe('yes');
    // Counted during the hold, not after the mouth closed.
    expect(y[0]!.t).toBeLessThan(start + 500 + 1200 + 2500);
    expect(e.some((x) => x.kind === 'closed')).toBe(true);
  });

  it('does not count speech: fast, shallow mouth movement', () => {
    const det = settled();
    const e = run(det, 20, (t) => ({ gape: 0.12 + 0.11 * Math.sin((2 * Math.PI * 4 * t) / 1000) }), {
      from: 10_000,
    });
    expect(yawns(e)).toHaveLength(0);
  });

  it('does not count a quick wide opening such as a bite', () => {
    const det = settled();
    const e = run(det, 5, (t) => ({ gape: 0.02 + 0.6 * bump(t, 11_000, 250, 300, 250) }), { from: 10_000 });
    expect(yawns(e)).toHaveLength(0);
    expect(rejects(e).map((r) => r.kind === 'rejected' && r.reason)).toEqual(['too-short']);
  });

  it('does not count a hard laugh held wide open: the mouth is stretched sideways', () => {
    // Tall enough to pass as a yawn by height alone, eyes narrowed, held for seconds.
    const det = settled();
    const e = run(
      det,
      7,
      (t) => {
        const k = bump(t, 11_000, 500, 4000, 600);
        return { gape: 0.02 + 0.42 * k, width: 0.55 + 0.2 * k, eye: 0.28 - 0.1 * k };
      },
      { from: 10_000 },
    );
    expect(yawns(e)).toHaveLength(0);
    expect(rejects(e)[0]).toMatchObject({ reason: 'too-wide' });
  });

  it('does not count a laugh: wide, shallow and shaking', () => {
    const det = settled();
    const e = run(
      det,
      8,
      (t) => {
        const k = bump(t, 11_000, 300, 3500, 400);
        const shake = 0.07 * Math.sin((2 * Math.PI * 5 * t) / 1000);
        return { gape: 0.02 + k * (0.3 + shake), width: 0.55 + 0.3 * k, eye: 0.28 - 0.12 * k };
      },
      { from: 10_000 },
    );
    expect(yawns(e)).toHaveLength(0);
  });

  it('does not count chewing with the mouth opening wide each time', () => {
    const det = settled();
    const e = run(
      det,
      12,
      (t) => ({ gape: 0.2 + 0.25 * Math.max(0, Math.sin((2 * Math.PI * 1.6 * t) / 1000)) }),
      { from: 10_000 },
    );
    expect(yawns(e)).toHaveLength(0);
  });

  it('needs a longer hold when the eyes stay open and the breath is ordinary', () => {
    const quiet = (t: number) => Math.sin((2 * Math.PI * 0.25 * t) / 1000);

    // A held "aah" of about a second and a half with open eyes: not counted.
    const a = new YawnDetector();
    run(a, 60, rest, { breath: quiet });
    const short = run(a, 6, (t) => ({ gape: 0.02 + 0.5 * bump(t, 61_000, 400, 1100, 400) }), {
      from: 60_000,
      breath: quiet,
    });
    expect(yawns(short)).toHaveLength(0);
    expect(rejects(short).map((r) => r.kind === 'rejected' && r.reason)).toEqual(['no-second-sign']);

    // The same mouth held for over three seconds is counted on shape alone.
    const b = new YawnDetector();
    run(b, 60, rest, { breath: quiet });
    const long = run(b, 8, (t) => ({ gape: 0.02 + 0.5 * bump(t, 61_000, 400, 3600, 400) }), {
      from: 60_000,
      breath: quiet,
    });
    expect(yawns(long)).toHaveLength(1);
    expect(yawns(long)[0]).toMatchObject({ votes: { eyes: 'no', breath: 'no' } });
  });

  it('takes one deep breath as the second sign when the eyes stay open', () => {
    const det = new YawnDetector();
    const breath = (t: number) =>
      Math.sin((2 * Math.PI * 0.25 * t) / 1000) + 3 * bump(t, 60_500, 1500, 500, 1500);
    run(det, 60, rest, { breath });
    const e = run(det, 6, (t) => ({ gape: 0.02 + 0.5 * bump(t, 61_000, 500, 900, 400) }), {
      from: 60_000,
      breath,
    });
    expect(yawns(e)).toHaveLength(1);
    expect(yawns(e)[0]).toMatchObject({ votes: { eyes: 'no', breath: 'yes' } });
  });

  it('counts two yawns a few seconds apart as two', () => {
    const det = settled();
    const shape = (t: number, s: number) => bump(t, s, 1000, 2200, 800);
    const e = run(
      det,
      16,
      (t) => {
        const k = Math.max(shape(t, 11_000), shape(t, 19_000));
        return { gape: 0.02 + 0.55 * k, eye: 0.28 - 0.12 * k };
      },
      { from: 10_000 },
    );
    expect(yawns(e)).toHaveLength(2);
  });

  it('drops a candidate when the face leaves the frame, and says so', () => {
    const det = settled();
    const e = run(
      det,
      6,
      (t) => (t > 11_800 && t < 14_000 ? null : { gape: 0.02 + 0.55 * bump(t, 11_000, 600, 4000, 600) }),
      { from: 10_000 },
    );
    expect(yawns(e)).toHaveLength(0);
    expect(rejects(e)[0]).toMatchObject({ reason: 'lost' });
  });

  it('does not start a candidate while the head is turned away', () => {
    const det = settled();
    const e = run(
      det,
      6,
      (t) => ({ gape: 0.02 + 0.55 * bump(t, 11_000, 1000, 2500, 800), yaw: 1.3, eye: 0.16 }),
      { from: 10_000 },
    );
    expect(yawns(e)).toHaveLength(0);
  });

  it('still counts a yawn with the head a little to one side', () => {
    // One of the recorded yawns sits at a turn of about 0.9: the limit is 1.
    const det = settled();
    const e = run(
      det,
      6,
      (t) => ({ gape: 0.02 + 0.55 * bump(t, 11_000, 1000, 2500, 800), yaw: 0.9, eye: 0.16 }),
      { from: 10_000 },
    );
    expect(yawns(e)).toHaveLength(1);
  });

  it('refuses a mouth held open far longer than any yawn', () => {
    const det = new YawnDetector({ maxHoldMs: 3000, unsupportedHoldFactor: 4 });
    run(det, 10, rest);
    const e = run(det, 10, (t) => ({ gape: 0.02 + 0.5 * bump(t, 11_000, 400, 6000, 400) }), { from: 10_000 });
    expect(yawns(e)).toHaveLength(0);
    expect(rejects(e)[0]).toMatchObject({ reason: 'too-long' });
  });
});

describe('personalise', () => {
  it('fits the thresholds under the smallest yawn seen, inside safe bounds', () => {
    const fit = personalise([0.62, 0.48, 0.7], [2400, 1900, 3100]);
    expect(fit.peakGape).toBeCloseTo(0.384, 3);
    expect(fit.openGape!).toBeLessThan(fit.peakGape!);
    expect(fit.closeGape!).toBeLessThan(fit.openGape!);
    expect(fit.minHoldMs).toBeCloseTo(760, 0);
    // A huge yawn does not make the app deaf to ordinary ones, and a tiny one does not make it jumpy.
    expect(personalise([2], [20_000])).toMatchObject({ peakGape: 0.5, minHoldMs: 1200 });
    expect(personalise([0.2], [900])).toMatchObject({ peakGape: 0.27, minHoldMs: 700 });
    expect(personalise([], [])).toEqual({});
    // A wide mouth gets room for its widest yawn; an ordinary one keeps the standard limit.
    expect(personalise([0.5], [2400], [0.8]).maxWidth).toBeCloseTo(0.88, 2);
    expect(personalise([0.5], [2400], [0.55]).maxWidth).toBe(0.72);
  });
});

describe('the SDK flags', () => {
  it('leaves blinks out of the eye measurement', () => {
    // Half of the resting frames are blinks (eyes shut). Flagged, they do not drag the baseline down.
    const flagged = new YawnDetector();
    const blind = new YawnDetector();
    for (let t = 0; t < 12_000; t += STEP) {
      const blink = Math.floor(t / 300) % 2 === 0;
      const f = faceFeatures(facePoints({ gape: 0.02, eye: blink ? 0.05 : 0.28 }), t);
      flagged.push(f, t, { blinking: blink });
      blind.push(f, t);
    }
    expect(flagged.restingEye).toBeCloseTo(0.28, 2);
    expect(blind.restingEye!).toBeLessThan(0.28);
  });

  it('keeps one yawn whole when the landmarks snap shut for a moment in the middle', () => {
    // Seen with the SDK when the head tips back mid-yawn: half a second of "mouth shut"
    // between two halves of the same opening.
    const det = settled();
    const events: DetectorEvent[] = [];
    for (let t = 10_000; t < 18_000; t += STEP) {
      const k = bump(t, 10_500, 600, 2600, 800);
      const glitch = t >= 11_600 && t < 12_100;
      events.push(...det.push(faceFeatures(facePoints({ gape: glitch ? 0.01 : 0.02 + 0.55 * k, eye: 0.28 - 0.12 * k }), t), t));
    }
    expect(yawns(events)).toHaveLength(1);
    expect(rejects(events)).toHaveLength(0);
  });
});
