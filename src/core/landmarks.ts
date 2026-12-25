/**
 * Geometry read from the SDK's face landmarks.
 *
 * SmartSpectra reports 478 points per face as x/y pixel positions, numbered like the
 * MediaPipe face mesh. Everything here is a ratio against the distance between the outer
 * eye corners, so it does not change when the person leans towards or away from the camera.
 */

export const LM = {
  lipUpperInner: 13,
  lipLowerInner: 14,
  mouthLeft: 61,
  mouthRight: 291,
  eyeLeftOuter: 33,
  eyeLeftInner: 133,
  eyeLeftTopA: 159,
  eyeLeftBottomA: 145,
  eyeLeftTopB: 158,
  eyeLeftBottomB: 153,
  eyeRightOuter: 263,
  eyeRightInner: 362,
  eyeRightTopA: 386,
  eyeRightBottomA: 374,
  eyeRightTopB: 385,
  eyeRightBottomB: 380,
  noseTip: 1,
  noseBridge: 168,
  chin: 152,
} as const;

export const LANDMARK_COUNT = 478;

/** Flat x0,y0,x1,y1… array, or anything indexable the same way. */
export type Points = ArrayLike<number>;

export interface FaceFeatures {
  /** Milliseconds on any monotonic clock. */
  t: number;
  /** Gap between the inner lips, as a share of the eye-corner distance. Closed ≈ 0, a yawn ≈ 0.5 or more. */
  gape: number;
  /** Mouth width (corner to corner), same unit. A smile or laugh widens it; a yawn does not. */
  width: number;
  /** gape / width. A yawn is tall and narrow, a laugh is wide and shallow. */
  mar: number;
  /** Nose bridge to chin, same unit. Lengthens when the jaw drops. */
  jaw: number;
  /** Eye openness: lid gap over eye width, mean of both eyes. Open ≈ 0.28, shut ≈ 0.08. */
  eye: number;
  /** Rough head turn, 0 when facing the camera, about ±1 in full profile. */
  yaw: number;
  /** Eye-corner distance in pixels: how large the face is in the frame. */
  scalePx: number;
}

function dist(p: Points, a: number, b: number): number {
  const dx = p[a * 2]! - p[b * 2]!;
  const dy = p[a * 2 + 1]! - p[b * 2 + 1]!;
  return Math.hypot(dx, dy);
}

/**
 * Returns null when the points cannot be a usable face: too few points, a degenerate
 * (zero-size) face, or non-finite numbers.
 */
export function faceFeatures(points: Points, t: number): FaceFeatures | null {
  if (points.length < LANDMARK_COUNT * 2) return null;
  const scale = dist(points, LM.eyeLeftOuter, LM.eyeRightOuter);
  if (!Number.isFinite(scale) || scale < 8) return null;

  const gape = dist(points, LM.lipUpperInner, LM.lipLowerInner) / scale;
  const width = dist(points, LM.mouthLeft, LM.mouthRight) / scale;
  const jaw = dist(points, LM.noseBridge, LM.chin) / scale;

  const leftWidth = dist(points, LM.eyeLeftOuter, LM.eyeLeftInner);
  const rightWidth = dist(points, LM.eyeRightOuter, LM.eyeRightInner);
  if (leftWidth < 1 || rightWidth < 1) return null;
  const left =
    (dist(points, LM.eyeLeftTopA, LM.eyeLeftBottomA) + dist(points, LM.eyeLeftTopB, LM.eyeLeftBottomB)) /
    (2 * leftWidth);
  const right =
    (dist(points, LM.eyeRightTopA, LM.eyeRightBottomA) + dist(points, LM.eyeRightTopB, LM.eyeRightBottomB)) /
    (2 * rightWidth);

  // Head turn: where the nose tip sits between the two outer eye corners, along the eye line.
  const lx = points[LM.eyeLeftOuter * 2]!;
  const ly = points[LM.eyeLeftOuter * 2 + 1]!;
  const rx = points[LM.eyeRightOuter * 2]!;
  const ry = points[LM.eyeRightOuter * 2 + 1]!;
  const nx = points[LM.noseTip * 2]!;
  const ny = points[LM.noseTip * 2 + 1]!;
  const along = ((nx - lx) * (rx - lx) + (ny - ly) * (ry - ly)) / (scale * scale);
  const yaw = (along - 0.5) * 2;

  const out: FaceFeatures = {
    t,
    gape,
    width,
    mar: width > 1e-6 ? gape / width : 0,
    jaw,
    eye: (left + right) / 2,
    yaw,
    scalePx: scale,
  };
  for (const v of Object.values(out)) if (!Number.isFinite(v)) return null;
  return out;
}
