import { CatmullRomCurve3, Vector3 } from 'three';
import { smoothstep } from '../config/chapters.ts';

/**
 * 5-Act Weighted Camera Choreography using dual centripetal CatmullRomCurve3 splines (tension 0.5).
 *
 *  Act 1 — Clearing Approach:  0.00 -> 0.22 (22%, FOV 56° low-angle clearing)
 *  Act 2 — Porch Threshold:    0.22 -> 0.38 (16%, FOV 44°, brisk doorway arc, zero wall clip)
 *  Act 3 — Maker's Desk:       0.38 -> 0.68 (30%, FOV 34° intimate desk macro after Craft Wall)
 *  Act 4 — Hearth:             0.68 -> 0.86 (18%, FOV 38° warm hearth lounge + gallery wall)
 *  Act 5 — Night Sky Crane-Up: 0.86 -> 1.00 (14%, FOV 60° wide Milky Way sky)
 */
export const FIVE_ACT_RANGES = {
  approach: [0.0, 0.22],
  porch: [0.22, 0.38],
  desk: [0.38, 0.68],
  hearth: [0.68, 0.86],
  sky: [0.86, 1.0],
} as const;

export const FIVE_ACT_FOV_STOPS: ReadonlyArray<{ t: number; fov: number }> = [
  { t: 0.0, fov: 56 },
  { t: 0.22, fov: 46 },
  { t: 0.3, fov: 44 },
  { t: 0.38, fov: 44 },
  { t: 0.435, fov: 45 }, // Angled 3/4 Studio Gallery Craft Wall inside early Act 3
  { t: 0.54, fov: 34 }, // Intimate Maker's Desk macro linger
  { t: 0.64, fov: 34 },
  { t: 0.72, fov: 38 }, // Hearth Lounge linger
  { t: 0.81, fov: 46 }, // Gallery Wall glance inside late Act 4
  { t: 0.86, fov: 48 },
  { t: 1.0, fov: 60 }, // Wide Milky Way sky reveal
];

// Exterior dual centripetal curves (tension = 0.5):
// Off-axis 3/4 diagonal trail -> organic porch arc past lantern & doorknob -> open doorway (x < 0.19, z >= 2.05)
export const EXTERIOR_POS_CURVE = new CatmullRomCurve3(
  [
    new Vector3(-3.0, 1.56, 15.2),  // t = 0.00 dramatic 3/4 low-angle clearing (bonfire lower-right foreground)
    new Vector3(-2.35, 1.66, 11.4), // curving diagonally along trail toward cabin
    new Vector3(-0.85, 1.77, 7.5),  // aligning cleanly with porch steps (clear of right post & left rail)
    new Vector3(-0.34, 1.86, 4.35), // porch stair sweep past hanging brass lantern
    new Vector3(-0.28, 1.86, 3.88), // brass nameplate & satin-brass doorknob framed clear of dot rail
    new Vector3(-0.55, 1.88, 2.52), // dead-center open doorway threshold (z > front wall 1.70)
  ],
  false,
  'centripetal',
  0.5
);

export const EXTERIOR_LOOK_CURVE = new CatmullRomCurve3(
  [
    new Vector3(0.85, 2.32, 1.2),   // slightly upward toward gable, glowing windows, pines & bonfire edge
    new Vector3(0.52, 2.12, 1.45),
    new Vector3(0.26, 2.02, 1.82),  // warm window spill & hanging brass lantern
    new Vector3(0.16, 1.98, 2.15),  // porch plaque & lantern glow
    new Vector3(-0.18, 1.88, 1.45), // satin-brass doorknob & ajar door
    new Vector3(-0.55, 1.84, 0.0),  // into open doorway
  ],
  false,
  'centripetal',
  0.5
);

/** Continuous smooth FOV breathing across all 5 acts (56 -> 44 -> 34 -> 38 -> 60). */
export function getFiveActFov(progress: number): number {
  const t = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
  for (let i = 0; i < FIVE_ACT_FOV_STOPS.length - 1; i++) {
    const a = FIVE_ACT_FOV_STOPS[i]!;
    const b = FIVE_ACT_FOV_STOPS[i + 1]!;
    if (t >= a.t && t <= b.t) {
      const u = smoothstep(a.t, b.t, t);
      return a.fov + (b.fov - a.fov) * u;
    }
  }
  return FIVE_ACT_FOV_STOPS[FIVE_ACT_FOV_STOPS.length - 1]!.fov;
}

/**
 * Pure exterior curve sampler (Acts 1–2, t ∈ [0, 0.38]) with +0.022 look-ahead
 * so the camera naturally glances toward the warm cabin window before rounding the pines.
 */
export function sampleExteriorCurve(
  t: number,
  outPos: Vector3,
  outLook: Vector3
): void {
  const clamped = Math.max(0, Math.min(0.38, t));
  const uPos = clamped / 0.38;
  const uLook = Math.min(1, (clamped + 0.022) / 0.38);
  EXTERIOR_POS_CURVE.getPoint(uPos, outPos);
  EXTERIOR_LOOK_CURVE.getPoint(uLook, outLook);
}

/** Exponential frame-rate-independent damping factor: 1 - exp(-lambda * dt). */
export function getExpDampAlpha(dt: number, lambda = 12): number {
  const safeDt = Math.min(0.1, Math.max(0, dt));
  return 1 - Math.exp(-lambda * safeDt);
}
