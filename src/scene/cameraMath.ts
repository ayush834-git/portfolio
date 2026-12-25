import { Vector3 } from 'three';
import {
  DESK_CUT_T,
  DOOR_THRESHOLD_OPEN_END,
  DOOR_THRESHOLD_OPEN_START,
  FINALE_SWAP_T,
  GALLERY_CUT_T,
  getActiveChapter,
  HEARTH_CUT_T,
  smoothstep,
  WINDOW_SWAP_T,
} from '../config/chapters.ts';

export interface CameraPose {
  position: { x: number; y: number; z: number };
  target: { x: number; y: number; z: number };
  fov: number;
  rollDeg: number;
}

export interface AxisTelemetry {
  axisCode: string;
  axisLabel: string;
  elevationM: number;
  headingDeg: number;
  progressPct: number;
  blendPulse: number;
  cutPulse: number;
}

function lerp(a: number, b: number, u: number): number {
  return a + (b - a) * u;
}

function lerpVec(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  u: number
): [number, number, number] {
  return [lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u)];
}

/** 0..1 physical door-open progress around porch approach. */
export function getDoorOpenFactor(progress: number): number {
  return smoothstep(DOOR_THRESHOLD_OPEN_START, DOOR_THRESHOLD_OPEN_END, progress);
}

/** 0..1 warm window bloom envelope centered cleanly at WINDOW_SWAP_T (0.29). */
export function computeBlendPulse(t: number): number {
  const d = (t - WINDOW_SWAP_T) / 0.026;
  return Math.exp(-d * d);
}

/** 0..1 subtle editorial cut fade pulse at direct-cut boundaries (0.485, 0.60, 0.74, 0.88). */
export function computeCutPulse(t: number): number {
  const cuts = [DESK_CUT_T, HEARTH_CUT_T, GALLERY_CUT_T, FINALE_SWAP_T];
  let peak = 0;
  for (const c of cuts) {
    const d = (t - c) / 0.0085;
    peak = Math.max(peak, Math.exp(-d * d));
  }
  return peak;
}

export function isInteriorProgress(progress: number): boolean {
  return progress >= WINDOW_SWAP_T && progress < FINALE_SWAP_T;
}

export function getZoneForProgress(progress: number): 'exterior' | 'interior' {
  return isInteriorProgress(progress) ? 'interior' : 'exterior';
}

interface StopSegment {
  t0: number;
  t1: number;
  pos0: readonly [number, number, number];
  pos1: readonly [number, number, number];
  look0: readonly [number, number, number];
  look1: readonly [number, number, number];
  fov0: number;
  fov1: number;
  ease?: 'smooth' | 'accel' | 'linear';
}

/**
 * 7-stop snappy cinematic camera choreography (cozy 9.2m x 7.8m cabin interior):
 *  01 Approach (Exterior, Night)          t=0.000->0.140
 *  02a Porch Nameplate (Exterior)         t=0.140->0.240
 *  02b Window Push-In (Exterior->Bloom)   t=0.240->0.290
 *  03 Craft Wall / Work (Interior)        t=0.290->0.440
 *  04a Craft Right Corner Glide           t=0.440->0.485
 *  04b Macro Study Desk / Blog+Resume     t=0.485->0.600
 *  05 Direct Cut -> Hearth Lounge         t=0.600->0.740
 *  06a Side-Angle Entry Cut -> Gallery    t=0.740->0.815
 *  06b Gallery Wall Settle                t=0.815->0.880
 *  07 Porch Chair Finale — Night Sky      t=0.880->1.000
 */
const SEGMENTS: readonly StopSegment[] = [
  // 01 Approach
  {
    t0: 0.0,
    t1: 0.14,
    pos0: [0.0, 2.2, 14.5],
    pos1: [0.0, 1.92, 6.8],
    look0: [0.0, 2.3, 0.5],
    look1: [0.0, 2.12, 0.85],
    fov0: 46,
    fov1: 44,
  },
  // 02a Porch Nameplate framing beside glowing front window
  {
    t0: 0.14,
    t1: 0.24,
    pos0: [-0.28, 1.84, 4.18],
    pos1: [0.76, 1.9, 3.12],
    look0: [0.74, 1.92, 1.76],
    look1: [1.08, 2.02, 1.72],
    fov0: 44,
    fov1: 43,
  },
  // 02b Push straight into glowing right front window (x=1.55, y=2.16, z=1.70)
  {
    t0: 0.24,
    t1: 0.29,
    pos0: [0.76, 1.9, 3.12],
    pos1: [1.55, 2.14, 1.74],
    look0: [1.08, 2.02, 1.72],
    look1: [1.55, 2.16, -0.4],
    fov0: 43,
    fov1: 35,
    ease: 'accel',
  },
  // 03 Craft Wall / Work (4 sconce-lit frames on North Wall z=-3.84)
  {
    t0: 0.29,
    t1: 0.44,
    pos0: [0.0, 1.7, 1.38],
    pos1: [0.0, 1.74, 0.12],
    look0: [0.0, 1.88, -3.84],
    look1: [0.0, 1.88, -3.84],
    fov0: 48,
    fov1: 46,
  },
  // 04a Tight corner glide past right side of Craft Wall
  {
    t0: 0.44,
    t1: 0.485,
    pos0: [0.0, 1.74, 0.12],
    pos1: [2.25, 1.68, -1.35],
    look0: [0.95, 1.86, -3.84],
    look1: [3.25, 1.48, -2.55],
    fov0: 46,
    fov1: 44,
    ease: 'accel',
  },
  // 04b Macro Study Desk (~1.35m from widened tabletop at 3.72, 0.82, 0.30, angled ~25 deg downward)
  {
    t0: 0.485,
    t1: 0.6,
    pos0: [2.42, 1.46, 0.48],
    pos1: [2.56, 1.38, 0.4],
    look0: [3.72, 0.84, 0.28],
    look1: [3.72, 0.82, 0.26],
    fov0: 47,
    fov1: 45,
  },
  // 05 Direct Cut -> Hearth Lounge (wide hero view: stove embers, firewood, armchair, coffee table + candles, sofa, corkboard)
  {
    t0: 0.6,
    t1: 0.74,
    pos0: [0.55, 1.54, 2.02],
    pos1: [0.22, 1.48, 1.78],
    look0: [-2.68, 1.02, -0.25],
    look1: [-2.78, 1.02, -0.32],
    fov0: 54,
    fov1: 52,
  },
  // 06a Side-Angle Entry Cut -> Oblique glide along South-West Gallery Wall
  {
    t0: 0.74,
    t1: 0.815,
    pos0: [-4.0, 1.66, 1.42],
    pos1: [-2.55, 1.7, 0.62],
    look0: [-1.1, 1.84, 3.78],
    look1: [-1.68, 1.85, 3.78],
    fov0: 48,
    fov1: 47,
    ease: 'linear',
  },
  // 06b Settle squarely facing all 4 framed paintings + corner plant
  {
    t0: 0.815,
    t1: 0.88,
    pos0: [-2.55, 1.7, 0.62],
    pos1: [-1.72, 1.72, -0.08],
    look0: [-1.68, 1.85, 3.78],
    look1: [-1.72, 1.86, 3.78],
    fov0: 48,
    fov1: 50,
  },
  // 07 Porch Chair Finale — seated in Adirondack chair keeping bonfire & railing low, tilting up past eaves to starry Night sky
  {
    t0: 0.88,
    t1: 1.0,
    pos0: [-2.22, 1.72, 2.86],
    pos1: [-2.24, 1.68, 2.82],
    look0: [2.95, 1.32, 6.72],
    look1: [2.75, 3.05, 7.18],
    fov0: 56,
    fov1: 60,
  },
];

export function sampleRailPose(progress: number, aspect = 16 / 9): CameraPose {
  const t = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0;
  const safeAspect = Number.isFinite(aspect) && aspect > 0.2 ? aspect : 16 / 9;

  let seg = SEGMENTS[0]!;
  for (let i = 0; i < SEGMENTS.length; i++) {
    const s = SEGMENTS[i]!;
    if (t >= s.t0 && (t <= s.t1 || i === SEGMENTS.length - 1)) {
      seg = s;
      break;
    }
  }

  const rawU = (t - seg.t0) / Math.max(0.0001, seg.t1 - seg.t0);
  const clampedU = Math.max(0, Math.min(1, rawU));
  const u =
    seg.ease === 'accel'
      ? clampedU * clampedU * (2.2 - 1.2 * clampedU)
      : seg.ease === 'linear'
        ? clampedU
        : smoothstep(0, 1, clampedU);

  const pArr = lerpVec(seg.pos0, seg.pos1, u);
  const lArr = lerpVec(seg.look0, seg.look1, u);

  const isMacroDesk = t >= DESK_CUT_T && t < HEARTH_CUT_T;
  const isPorchFinale = t >= FINALE_SWAP_T;
  const narrowFactor = Math.max(0, Math.min(1, (1.2 - safeAspect) / 0.72));
  const pullBack = narrowFactor * (isMacroDesk || isPorchFinale ? 0.35 : 0.95);
  const _pos = new Vector3(pArr[0], pArr[1], pArr[2]);
  const _target = new Vector3(lArr[0], lArr[1], lArr[2]);

  if (pullBack > 0.001) {
    const dir = _pos.clone().sub(_target).normalize();
    _pos.addScaledVector(dir, pullBack);
  }

  // Keep camera comfortably above floor/porch (macro desk sits ~1.28-1.38m)
  const safeY = Math.max(isMacroDesk ? 1.18 : 1.45, _pos.y);

  return {
    position: { x: _pos.x, y: safeY, z: _pos.z },
    target: { x: _target.x, y: _target.y, z: _target.z },
    fov: lerp(seg.fov0, seg.fov1, u) + narrowFactor * 10,
    rollDeg: 0,
  };
}

export function computeAxisReadout(progress: number, pose?: CameraPose): AxisTelemetry {
  const t = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0;
  const chapter = getActiveChapter(t);
  const p = pose ?? sampleRailPose(t, 16 / 9);
  const headingRad = Math.atan2(p.target.x - p.position.x, p.target.z - p.position.z);
  const headingDeg = ((Math.round((headingRad * 180) / Math.PI) % 360) + 360) % 360;

  return {
    axisCode: chapter.axisCode,
    axisLabel: chapter.axisLabel,
    elevationM: Number(p.position.y.toFixed(1)),
    headingDeg,
    progressPct: Math.round(t * 100),
    blendPulse: computeBlendPulse(t),
    cutPulse: computeCutPulse(t),
  };
}

export function dampScalar(current: number, target: number, lambda: number, dt: number): number {
  const safeDt = Math.min(0.1, Math.max(0, dt));
  return current + (target - current) * (1 - Math.exp(-lambda * safeDt));
}
