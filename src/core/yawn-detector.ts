/**
 * Reads yawns from a stream of face frames.
 *
 * The SDK has no "yawn" output. A yawn is recognised here by its shape:
 *
 *   1. the mouth opens tall and narrow (not wide like a laugh),
 *   2. it stays open for well over a second in one slow movement (speech and chewing wobble),
 *   3. and a second sign agrees: the eyes narrow, or the chest takes one deep breath.
 *
 * When neither second sign can be measured the mouth has to stay open for longer.
 * Every candidate that is not counted is reported with the reason, so the app can show
 * what it refused to count and a person can check it against what they really did.
 */
import type { FaceFeatures } from './landmarks';
import { BreathTracker, type Vote } from './breath';

export interface DetectorConfig {
  /** The mouth counts as wide open above this gape. */
  openGape: number;
  /** The candidate ends once gape falls back under this. */
  closeGape: number;
  /** The widest point has to reach at least this gape. */
  peakGape: number;
  /** Tall and narrow: gape over mouth width, averaged while the mouth is wide open. */
  minMar: number;
  /**
   * A yawn does not stretch the mouth sideways; a hard laugh does. Mouth width (corner to
   * corner, in eye-corner distances), averaged while the mouth is wide open, at most this.
   */
  maxWidth: number;
  /** How long the mouth has to stay wide open, in milliseconds. */
  minHoldMs: number;
  /** Open for longer than this is something else (a held note, a dentist). */
  maxHoldMs: number;
  /** A yawn is one slow movement: at most this many changes of direction a second. */
  maxWobblePerSec: number;
  /** A change of direction only counts if the gape moved back by this much. */
  wobbleStep: number;
  /** Eyes count as narrowed under this share of their resting openness. */
  eyeNarrowRatio: number;
  /** A breath counts as deep above this multiple of the usual swing. */
  deepBreathRatio: number;
  /** With no second sign measurable, the hold has to be this many times longer. */
  unmeasuredHoldFactor: number;
  /** With second signs measured and both saying no, this many times longer. */
  unsupportedHoldFactor: number;
  /** After a counted yawn, ignore the mouth for this long. */
  refractoryMs: number;
  /** Head turned further than this: do not start a candidate. */
  maxYaw: number;
  /**
   * A candidate survives a gap in frames up to this long. The SDK stops reporting the face
   * for a moment when the head tips up or down in the picture, which a yawn often does.
   */
  maxGapMs: number;
  /**
   * The mouth has to read as shut for this long before the opening is over. The SDK's
   * landmarks can snap shut for a moment in the middle of a yawn when the head tips back.
   */
  closeConfirmMs: number;
}

/**
 * Starting values, set from 33 recorded clips of real people (yawning, talking, laughing,
 * eating, singing, drinking) rather than from guesswork; see VALIDATION.md. In those clips:
 *   - speech never held the gape above 0.25 for longer than a quarter of a second,
 *   - laughs and bites were wide and shallow (gape over width at most 0.43),
 *   - uncovered yawns peaked between 0.34 and 0.65 and stayed open for 1.3 seconds or more,
 *     with gape over width of 0.54 or more.
 */
export const DEFAULT_CONFIG: DetectorConfig = {
  openGape: 0.24,
  closeGape: 0.14,
  peakGape: 0.33,
  minMar: 0.48,
  maxWidth: 0.72,
  minHoldMs: 900,
  maxHoldMs: 12_000,
  maxWobblePerSec: 2.5,
  wobbleStep: 0.08,
  eyeNarrowRatio: 0.9,
  deepBreathRatio: 1.5,
  unmeasuredHoldFactor: 1.8,
  unsupportedHoldFactor: 2.2,
  refractoryMs: 2500,
  maxYaw: 1.0,
  maxGapMs: 1500,
  closeConfirmMs: 800,
};

export type RejectReason =
  | 'too-short' // mouth did not stay open long enough: a word, a bite
  | 'too-shallow' // never opened far enough
  | 'too-wide' // wide and shallow: a laugh or a grin
  | 'wobbly' // kept moving: speech, chewing, singing
  | 'no-second-sign' // eyes stayed open and the breath stayed ordinary
  | 'too-long' // open for longer than any yawn
  | 'lost'; // the face left the frame mid-way

export interface YawnEvent {
  kind: 'yawn';
  /** When it was counted (while the mouth was still open). */
  t: number;
  startT: number;
  peakGape: number;
  holdMs: number;
  /** Mouth width, averaged while the mouth was wide open. */
  width: number;
  votes: { eyes: Vote; breath: Vote };
  /** Eye openness during the yawn over resting openness, when known. */
  eyeRatio: number | null;
  /** Breath swing during the yawn over the usual swing, when known. */
  breathRatio: number | null;
}

export interface RejectEvent {
  kind: 'rejected';
  t: number;
  startT: number;
  reason: RejectReason;
  peakGape: number;
  holdMs: number;
}

/** The mouth has closed again after a counted yawn: `totalMs` is the full length of that yawn. */
export interface ClosedEvent {
  kind: 'closed';
  t: number;
  startT: number;
  totalMs: number;
  peakGape: number;
}

export type DetectorEvent = YawnEvent | RejectEvent | ClosedEvent;

/** The SDK's own per-frame flags, when it reported them. */
export interface Flags {
  /** A blink is in progress: the eyes are left out of the measurement for this frame. */
  blinking?: boolean;
}

interface Candidate {
  startT: number;
  lastT: number;
  holdMs: number;
  peak: number;
  marSum: number;
  widthSum: number;
  marN: number;
  reversals: number;
  dir: 1 | -1;
  extreme: number;
  eyes: number[];
  belowSince: number | null;
  counted: boolean;
  dead: RejectReason | null;
}

const SMOOTH_MS = 120;
const REST_KEEP = 240;
const REST_EVERY_MS = 200;
const REST_MIN = 25;
/** Longest step between two frames that still counts as watching continuously. */
const MAX_FRAME_MS = 250;
/** Eye openness is only trusted with the head this close to facing the camera: a turn squashes it. */
const EYE_MAX_YAW = 0.6;

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
}

export class YawnDetector {
  readonly config: DetectorConfig;
  readonly breath = new BreathTracker();

  private gape = 0;
  private mar = 0;
  private lastT: number | null = null;
  private cand: Candidate | null = null;
  private quietUntil = -Infinity;
  private rest: number[] = [];
  private restLastT = -Infinity;

  constructor(config: Partial<DetectorConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /** How open the mouth is right now, 0 to 1 against the peak a yawn must reach. For drawing only. */
  get openness(): number {
    return Math.max(0, Math.min(1, this.gape / this.config.peakGape));
  }

  /** True while a mouth-open candidate is being followed. */
  get following(): boolean {
    return this.cand !== null && !this.cand.dead;
  }

  /** Resting eye openness learned from frames with the mouth shut, or null until enough are seen. */
  get restingEye(): number | null {
    return this.rest.length >= REST_MIN ? median(this.rest) : null;
  }

  pushBreath(t: number, v: number): void {
    this.breath.push(t, v);
  }

  /** Feed one frame. Pass null when no face was found. Returns what happened, usually nothing. */
  push(f: FaceFeatures | null, t = f?.t ?? 0, flags: Flags = {}): DetectorEvent[] {
    const out: DetectorEvent[] = [];
    const c = this.config;

    if (f === null) {
      const cand = this.cand;
      if (cand && t - cand.lastT > c.maxGapMs) this.finish(cand, t, out, 'lost');
      this.lastT = null;
      return out;
    }

    const dt = this.lastT === null ? 0 : Math.max(0, f.t - this.lastT);
    this.lastT = f.t;
    // A long gap means the smoothed value is stale: start again from this frame.
    const a = dt === 0 || dt > c.maxGapMs ? 1 : 1 - Math.exp(-dt / SMOOTH_MS);
    this.gape += (f.gape - this.gape) * a;
    this.mar += (f.mar - this.mar) * a;

    const facing = Math.abs(f.yaw) <= c.maxYaw;
    const eyesReadable = !flags.blinking && Math.abs(f.yaw) <= EYE_MAX_YAW;

    // Learn resting eye openness while the mouth is shut and the head is facing the camera.
    if (this.gape < c.closeGape * 0.6 && eyesReadable && f.t - this.restLastT >= REST_EVERY_MS) {
      this.rest.push(f.eye);
      if (this.rest.length > REST_KEEP) this.rest.shift();
      this.restLastT = f.t;
    }

    let cand = this.cand;
    if (cand && f.t - cand.lastT > c.maxGapMs) {
      this.finish(cand, f.t, out, 'lost');
      cand = null;
    }

    if (!cand) {
      if (this.gape >= c.openGape && facing && f.t >= this.quietUntil) {
        this.cand = cand = {
          startT: f.t,
          lastT: f.t,
          holdMs: 0,
          peak: this.gape,
          marSum: this.mar,
          widthSum: f.width,
          marN: 1,
          reversals: 0,
          dir: 1,
          extreme: this.gape,
          eyes: eyesReadable ? [f.eye] : [],
          belowSince: null,
          counted: false,
          dead: null,
        };
      }
      return out;
    }

    cand.lastT = f.t;
    const g = this.gape;

    if (g >= c.openGape) {
      // Time the face was not reported does not count as time with the mouth open.
      cand.holdMs += Math.min(dt, MAX_FRAME_MS);
      if (eyesReadable) cand.eyes.push(f.eye);
      cand.marSum += this.mar;
      cand.widthSum += f.width;
      cand.marN++;
    }
    if (g > cand.peak) cand.peak = g;

    // Count changes of direction, ignoring ripples smaller than wobbleStep.
    if (cand.dir === 1) {
      if (g > cand.extreme) cand.extreme = g;
      else if (cand.extreme - g >= c.wobbleStep) {
        cand.dir = -1;
        cand.extreme = g;
        cand.reversals++;
      }
    } else {
      if (g < cand.extreme) cand.extreme = g;
      else if (g - cand.extreme >= c.wobbleStep) {
        cand.dir = 1;
        cand.extreme = g;
        cand.reversals++;
      }
    }

    // Closed again?
    if (g < c.closeGape) {
      cand.belowSince ??= f.t;
      if (f.t - cand.belowSince >= c.closeConfirmMs) {
        this.finish(cand, f.t, out, null);
        return out;
      }
    } else {
      cand.belowSince = null;
    }

    if (cand.counted || cand.dead) return out;

    if (cand.holdMs > c.maxHoldMs) {
      cand.dead = 'too-long';
      return out;
    }

    const verdict = this.judge(cand, f.t);
    if (verdict) {
      cand.counted = true;
      out.push(verdict);
    }
    return out;
  }

  /** Forget everything learned and followed (new session, new person). */
  reset(): void {
    this.cand = null;
    this.lastT = null;
    this.gape = 0;
    this.mar = 0;
    this.quietUntil = -Infinity;
    this.rest = [];
    this.restLastT = -Infinity;
    this.breath.clear();
  }

  /**
   * Speech: the mouth keeps changing direction. The SDK's talking flag is not consulted:
   * played through the SDK, the test clips showed it switched on during yawns as often as
   * during speech.
   */
  private speechLike(cand: Candidate, now: number): boolean {
    return this.wobbleRate(cand, now) > this.config.maxWobblePerSec;
  }

  private wobbleRate(cand: Candidate, now: number): number {
    const seconds = Math.max(0.5, (now - cand.startT) / 1000);
    // One change of direction is the yawn itself: opening, then closing.
    return Math.max(0, cand.reversals - 1) / seconds;
  }

  private eyeVote(cand: Candidate): { vote: Vote; ratio: number | null } {
    const rest = this.restingEye;
    if (rest === null || rest <= 0 || cand.eyes.length < 5) return { vote: 'unknown', ratio: null };
    const ratio = median(cand.eyes) / rest;
    return { vote: ratio <= this.config.eyeNarrowRatio ? 'yes' : 'no', ratio };
  }

  private judge(cand: Candidate, now: number): YawnEvent | null {
    const c = this.config;
    if (cand.holdMs < c.minHoldMs) return null;
    if (cand.peak < c.peakGape) return null;
    if (cand.marSum / cand.marN < c.minMar) return null;
    if (cand.widthSum / cand.marN > c.maxWidth) return null;
    if (this.speechLike(cand, now)) return null;

    const eyes = this.eyeVote(cand);
    const breath = this.breath.deepBreath(cand.startT - 2500, now, c.deepBreathRatio);
    const yes = (eyes.vote === 'yes' ? 1 : 0) + (breath.vote === 'yes' ? 1 : 0);
    const measured = (eyes.vote !== 'unknown' ? 1 : 0) + (breath.vote !== 'unknown' ? 1 : 0);

    let needed = c.minHoldMs;
    if (yes === 0) needed *= measured === 0 ? c.unmeasuredHoldFactor : c.unsupportedHoldFactor;
    if (cand.holdMs < needed) return null;

    return {
      kind: 'yawn',
      t: now,
      startT: cand.startT,
      peakGape: cand.peak,
      holdMs: cand.holdMs,
      width: cand.widthSum / cand.marN,
      votes: { eyes: eyes.vote, breath: breath.vote },
      eyeRatio: eyes.ratio,
      breathRatio: breath.ratio,
    };
  }

  private whyNot(cand: Candidate, now: number): RejectReason {
    const c = this.config;
    if (cand.dead) return cand.dead;
    if (cand.peak < c.peakGape) return 'too-shallow';
    if (cand.holdMs < c.minHoldMs) return 'too-short';
    if (cand.marSum / cand.marN < c.minMar || cand.widthSum / cand.marN > c.maxWidth) return 'too-wide';
    if (this.speechLike(cand, now)) return 'wobbly';
    return 'no-second-sign';
  }

  private finish(cand: Candidate, t: number, out: DetectorEvent[], forced: RejectReason | null): void {
    this.cand = null;
    if (cand.counted) {
      this.quietUntil = t + this.config.refractoryMs;
      out.push({ kind: 'closed', t, startT: cand.startT, totalMs: cand.lastT - cand.startT, peakGape: cand.peak });
      return;
    }
    out.push({
      kind: 'rejected',
      t,
      startT: cand.startT,
      reason: forced ?? this.whyNot(cand, t),
      peakGape: cand.peak,
      holdMs: cand.holdMs,
    });
  }
}

/**
 * Fit the detector to one person from the yawns seen in the set-up test.
 * Uses the smallest of their yawns so that a modest one still counts, inside safe bounds.
 */
export function personalise(peaks: number[], lengthsMs: number[], widths: number[] = []): Partial<DetectorConfig> {
  if (peaks.length === 0) return {};
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const peakGape = clamp(Math.min(...peaks) * 0.8, 0.27, 0.5);
  const openGape = clamp(peakGape * 0.72, 0.2, peakGape - 0.05);
  const out: Partial<DetectorConfig> = { peakGape, openGape, closeGape: openGape * 0.58 };
  // `lengthsMs` are whole yawns, first opening to closed; the wide part is well under half of that.
  if (lengthsMs.length > 0) out.minHoldMs = clamp(Math.min(...lengthsMs) * 0.4, 700, 1200);
  // A person with a wide mouth yawns wider than the standard limit: make room for their widest.
  if (widths.length > 0) out.maxWidth = clamp(Math.max(...widths) * 1.1, DEFAULT_CONFIG.maxWidth, 0.95);
  return out;
}
