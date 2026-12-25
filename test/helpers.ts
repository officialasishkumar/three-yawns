/**
 * Builds face-point arrays with a chosen mouth and eye opening, for the unit tests.
 * These are geometric fixtures for the maths, not recordings: the detector's accuracy on
 * real faces is measured separately, on real clips (see tools/ and VALIDATION.md).
 */
import { LANDMARK_COUNT, LM } from '../src/core/landmarks';

export interface Pose {
  /** Inner-lip gap as a share of the eye-corner distance. */
  gape?: number;
  /** Mouth width, same unit. */
  width?: number;
  /** Lid gap over eye width. */
  eye?: number;
  /** Eye-corner distance in pixels. */
  scale?: number;
  /** Shift the nose sideways to imitate a head turn, -1 to 1. */
  yaw?: number;
}

export function facePoints(pose: Pose = {}): Float32Array {
  const { gape = 0.02, width = 0.55, eye = 0.28, scale = 200, yaw = 0 } = pose;
  const p = new Float32Array(LANDMARK_COUNT * 2);
  const cx = 640;
  const cy = 360;
  const set = (i: number, x: number, y: number) => {
    p[i * 2] = cx + x * scale;
    p[i * 2 + 1] = cy + y * scale;
  };
  const eyeWidth = 0.32;
  // Outer eye corners sit one unit apart.
  set(LM.eyeLeftOuter, -0.5, 0);
  set(LM.eyeLeftInner, -0.5 + eyeWidth, 0);
  set(LM.eyeRightOuter, 0.5, 0);
  set(LM.eyeRightInner, 0.5 - eyeWidth, 0);
  const lid = (eye * eyeWidth) / 2;
  set(LM.eyeLeftTopA, -0.36, -lid);
  set(LM.eyeLeftBottomA, -0.36, lid);
  set(LM.eyeLeftTopB, -0.3, -lid);
  set(LM.eyeLeftBottomB, -0.3, lid);
  set(LM.eyeRightTopA, 0.36, -lid);
  set(LM.eyeRightBottomA, 0.36, lid);
  set(LM.eyeRightTopB, 0.3, -lid);
  set(LM.eyeRightBottomB, 0.3, lid);
  set(LM.noseBridge, 0, 0);
  set(LM.noseTip, yaw * 0.5, 0.35);
  const mouthY = 0.75;
  set(LM.mouthLeft, -width / 2, mouthY + gape / 2);
  set(LM.mouthRight, width / 2, mouthY + gape / 2);
  set(LM.lipUpperInner, 0, mouthY);
  set(LM.lipLowerInner, 0, mouthY + gape);
  set(LM.chin, 0, mouthY + gape + 0.35);
  return p;
}

/** Smooth 0→1→0 bump: rise over `up`, stay for `hold`, fall over `down` (all ms). */
export function bump(t: number, start: number, up: number, hold: number, down: number): number {
  const x = t - start;
  if (x <= 0) return 0;
  if (x < up) return 0.5 - 0.5 * Math.cos((Math.PI * x) / up);
  if (x < up + hold) return 1;
  if (x < up + hold + down) return 0.5 + 0.5 * Math.cos((Math.PI * (x - up - hold)) / down);
  return 0;
}
