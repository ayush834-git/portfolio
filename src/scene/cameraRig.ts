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
  hearth: [0.68, 0.855],
  sky: [0.855, 1.0],
} as const;

export const FIVE_ACT_FOV_STOPS: ReadonlyArray<{ t: number; fov: number }> = [
  { t: 0.0, fov: 56 },
  { t: 0.22, fov: 46 },
  { t: 0.3, fov: 44 },
  { t: 0.38, fov: 44 },
  { t: 0.435, fov: 45 }, // Angled 3/4 Studio Gallery Craft Wall inside early Act 3
  { t: 0.49, fov: 42 }, // Diagonal wide Desk arrival (ref_06s)
  { t: 0.54, fov: 34 }, // Intimate Maker's Desk linger
  { t: 0.64, fov: 34 }, // Push onto journal & resume clipboard (ref_08s)
  { t: 0.72, fov: 38 }, // Hearth Lounge linger
  { t: 0.81, fov: 50 }, // Angled 3/4 Gallery tracking glide (ref_16s/18s)
  { t: 0.842, fov: 49 }, // Upward tilt to A-frame clerestory moon window (ref_20s)
  { t: 0.855, fov: 48 }, // Moonlit cross-fade through window onto misty trail
  { t: 0.892, fov: 52 }, // 07a Firefly woodland trail (0.855 -> 0.892)
  { t: 0.968, fov: 56 }, // 07b Calm, deliberate step-by-step watchtower stair climb (0.892 -> 0.968)
  { t: 0.988, fov: 54 }, // 07c Upper lookout balcony overlooking glowing cabin & campfire (0.968 -> 0.988)
  { t: 1.0, fov: 60 },   // 07d Upward tilt to full moon & Milky Way starfield (0.988 -> 1.000)
];

// Exterior dual centripetal curves (tension = 0.5):
// Framing asymmetric notched-log cabin heroically right of headline -> left-side covered entry porch & plaque!
export const EXTERIOR_POS_CURVE = new CatmullRomCurve3(
  [
    new Vector3(-3.08, 1.32, 13.4), // t = 0.00 closer heroic view down moonlit wet slate stones toward porch + campfire (ref_00s!)
    new Vector3(-2.88, 1.38, 10.2), // curving cleanly over wet stones toward left-side entry porch
    new Vector3(-3.32, 1.52, 7.6),  // lining up cleanly with left-side descending porch stairs
    new Vector3(-3.78, 1.56, 6.25), // porch stairs & carved handrail sweep (shifted left clear of right log ends)
    new Vector3(-3.88, 1.56, 5.45), // 02 Porch: doorway, lantern & brass plaque balanced cleanly
    new Vector3(-3.72, 1.56, 4.42), // subtle off-axis doorway reveal (clear of thick porch post!)
  ],
  false,
  'centripetal',
  0.5
);

export const EXTERIOR_LOOK_CURVE = new CatmullRomCurve3(
  [
    new Vector3(0.45, 1.92, 0.85),  // heroic close framing: notched logs, warm windows, wet stones & campfire right
    new Vector3(-0.45, 1.96, 1.4),
    new Vector3(-2.85, 1.78, 2.4),  // aiming toward left-side covered entry porch & lantern
    new Vector3(-3.98, 1.62, 2.45), // hanging lantern & brass nameplate centered cleanly
    new Vector3(-4.12, 1.58, 2.15), // brass nameplate & porch doorway (clear of right-side logs)
    new Vector3(-3.96, 1.44, 0.85), // sightline straight through open doorway onto dark warm oak interior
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
