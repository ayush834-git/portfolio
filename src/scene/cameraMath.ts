import { Vector3 } from 'three';
import {
  DOOR_SWAP_T,
  DOOR_THRESHOLD_OPEN_END,
  DOOR_THRESHOLD_OPEN_START,
  getActiveChapter,
  smoothstep,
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
}

function lerp(a: number, b: number, u: number): number {
  return a + (b - a) * u;
}

function lerpVec(a: readonly [number, number, number], b: readonly [number, number, number], u: number): [number, number, number] {
  return [lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u)];
}

/** 0..1 physical door-open progress around doorway threshold (t = 0.28 -> 0.34). */
export function getDoorOpenFactor(progress: number): number {
  return smoothstep(DOOR_THRESHOLD_OPEN_START, DOOR_THRESHOLD_OPEN_END, progress);
}

/** 0..1 warm doorway crossfade envelope centered cleanly at DOOR_SWAP_T (0.33). */
export function computeBlendPulse(t: number): number {
  const d = (t - DOOR_SWAP_T) / 0.032;
  return Math.exp(-d * d);
}

export function isInteriorProgress(progress: number): boolean {
  return progress >= DOOR_SWAP_T;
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
}

/**
 * Exact 6-stop camera choreography:
 *  01 Approach (Exterior)      t=0.00->0.16
 *  02 Porch Nameplate/Contact  t=0.16->0.34 (door opens 0.28->0.34, swap to Interior at 0.33)
 *  03 Craft Wall / Work        t=0.34->0.52 (Interior)
 *  04 Study Desk / Blog+Resume t=0.52->0.70 (Interior)
 *  05 Hearth / Process         t=0.70->0.85 (Interior)
 *  06 Gallery Wall             t=0.85->1.00 (Interior)
 */
const SEGMENTS: readonly StopSegment[] = [
  {
    t0: 0.0,
    t1: 0.16,
    pos0: [0.0, 2.2, 14.5],
    pos1: [0.0, 1.95, 7.2],
    look0: [0.0, 2.3, 0.5],
    look1: [0.0, 2.2, 0.8],
    fov0: 46,
    fov1: 44,
  },
  {
    t0: 0.16,
    t1: 0.33,
    pos0: [-0.6, 1.85, 4.4],
    pos1: [0.55, 1.78, 3.0],
    look0: [0.75, 1.85, 1.82],
    look1: [0.95, 1.82, 1.82],
    fov0: 44,
    fov1: 42,
  },
  {
    t0: 0.33,
    t1: 0.52,
    pos0: [0.0, 1.75, 3.6],
    pos1: [0.0, 1.85, -1.1],
    look0: [0.0, 1.95, -5.4],
    look1: [0.0, 1.95, -5.4],
    fov0: 48,
    fov1: 46,
  },
  {
    t0: 0.52,
    t1: 0.7,
    pos0: [0.0, 1.85, -1.1],
    pos1: [2.3, 1.68, 0.9],
    look0: [2.6, 1.4, -2.1],
    look1: [5.2, 1.08, 0.45],
    fov0: 46,
    fov1: 45,
  },
  {
    t0: 0.7,
    t1: 0.85,
    pos0: [2.3, 1.68, 0.9],
    pos1: [0.35, 1.78, -0.35],
    look0: [-2.2, 1.5, -0.2],
    look1: [-6.15, 1.52, -0.35],
    fov0: 45,
    fov1: 49,
  },
  {
    t0: 0.85,
    t1: 1.0,
    pos0: [0.35, 1.78, -0.35],
    pos1: [-3.4, 1.82, 1.8],
    look0: [-3.4, 1.8, 3.2],
    look1: [-3.5, 1.92, 5.35],
    fov0: 49,
    fov1: 47,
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
  const u = smoothstep(0, 1, rawU);

  const pArr = lerpVec(seg.pos0, seg.pos1, u);
  const lArr = lerpVec(seg.look0, seg.look1, u);

  const narrowFactor = Math.max(0, Math.min(1, (1.2 - safeAspect) / 0.72));
  const pullBack = narrowFactor * 1.4;
  const _pos = new Vector3(pArr[0], pArr[1], pArr[2]);
  const _target = new Vector3(lArr[0], lArr[1], lArr[2]);

  if (pullBack > 0.001) {
    const dir = _pos.clone().sub(_target).normalize();
    _pos.addScaledVector(dir, pullBack);
  }

  const safeY = Math.max(1.45, _pos.y);

  return {
    position: { x: _pos.x, y: safeY, z: _pos.z },
    target: { x: _target.x, y: _target.y, z: _target.z },
    fov: lerp(seg.fov0, seg.fov1, u) + narrowFactor * 11,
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
  };
}

export function dampScalar(current: number, target: number, lambda: number, dt: number): number {
  const safeDt = Math.min(0.1, Math.max(0, dt));
  return current + (target - current) * (1 - Math.exp(-lambda * safeDt));
}
