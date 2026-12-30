import { Euler, Quaternion, Vector3 } from 'three';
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
import { GALLERY_ITEMS } from '../config/gallery.ts';
import { getFiveActFov, sampleExteriorCurve } from './cameraRig.ts';

export interface CameraPose {
  position: { x: number; y: number; z: number };
  target: { x: number; y: number; z: number };
  fov: number;
  rollDeg: number;
  /** Optional exact quaternion orientation (used in Act 5 slerp sky reveal to avoid gimbal lock). */
  quaternion?: { x: number; y: number; z: number; w: number };
  /** True when camera sits in the panoramic finale. */
  isFinale?: boolean;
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

export function easeInOutQuint(x: number): number {
  const c = Math.max(0, Math.min(1, x));
  return c < 0.5 ? 16 * c * c * c * c * c : 1 - Math.pow(-2 * c + 2, 5) / 2;
}

/** 0..1 physical door-open progress around porch approach (Act 2). */
export function getDoorOpenFactor(progress: number): number {
  return smoothstep(DOOR_THRESHOLD_OPEN_START, DOOR_THRESHOLD_OPEN_END, progress);
}

/** 0..1 warm doorway bloom envelope centered cleanly at WINDOW_SWAP_T (0.38). */
export function computeBlendPulse(t: number): number {
  const d = (t - WINDOW_SWAP_T) / 0.016;
  return Math.exp(-d * d);
}

/** 0..1 subtle editorial cut fade pulse at direct-cut boundaries. */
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

// Precomputed Act 5 porch-chair -> panoramic sky quaternions (zero gimbal lock)
const FINALE_HEADING_X = 0.74;
const FINALE_HEADING_Z = 0.67;
const FINALE_YAW = Math.atan2(-FINALE_HEADING_X, -FINALE_HEADING_Z);
const FINALE_PITCH_START_RAD = (-2 * Math.PI) / 180;
const FINALE_PITCH_EAVE_RAD = (6 * Math.PI) / 180;
const FINALE_PITCH_SKY_RAD = (54 * Math.PI) / 180;

const Q_PORCH_START = new Quaternion().setFromEuler(new Euler(FINALE_PITCH_START_RAD, FINALE_YAW, 0, 'YXZ'));
const Q_PORCH_EAVE = new Quaternion().setFromEuler(new Euler(FINALE_PITCH_EAVE_RAD, FINALE_YAW, 0, 'YXZ'));
const Q_PORCH_SKY = new Quaternion().setFromEuler(new Euler(FINALE_PITCH_SKY_RAD, FINALE_YAW, 0, 'YXZ'));

const _qWork = new Quaternion();
const _fwd = new Vector3();
const _extPos = new Vector3();
const _extLook = new Vector3();

interface StopSegment {
  t0: number;
  t1: number;
  pos0: readonly [number, number, number];
  pos1: readonly [number, number, number];
  look0: readonly [number, number, number];
  look1: readonly [number, number, number];
  ease?: 'smooth' | 'accel' | 'linear';
}

/**
 * Interior segments across Acts 3–4 (FOV driven continuously by getFiveActFov):
 *  - Craft Wall (inside early Act 3):   0.38 -> 0.49
 *  - Maker's Desk macro (FOV 34°):      0.49 -> 0.68  (pulled back inside walls to match 34° framing cleanly!)
 *  - Hearth Lounge (Act 4, FOV 38°):    0.68 -> 0.80  (frames fireplace, armchair, coffee table, phonograph & sofa)
 *  - Gallery Wall (inside late Act 4):  0.80 -> 0.86
 */
const INTERIOR_SEGMENTS: readonly StopSegment[] = [
  // 03 Craft Wall subtle 3/4 architectural studio gallery angle (keeps all 4 frames + plaques crisp & NE window peeking right!)
  {
    t0: 0.38,
    t1: 0.425,
    pos0: [-1.15, 1.68, 1.56],
    pos1: [-0.95, 1.68, 1.15],
    look0: [0.16, 1.86, -3.84],
    look1: [0.18, 1.84, -3.84],
  },
  {
    t0: 0.425,
    t1: 0.49,
    pos0: [-0.95, 1.68, 1.15],
    pos1: [-0.92, 1.67, 1.08],
    look0: [0.18, 1.84, -3.84],
    look1: [0.2, 1.84, -3.84],
  },
  // 04 Maker's Desk diagonal arrival (ref_06s: oak floorboards, lit corkboard left, roll-top desk + window)
  {
    t0: 0.49,
    t1: 0.56,
    pos0: [0.35, 1.62, 1.52],
    pos1: [0.82, 1.62, 1.42],
    look0: [3.95, 1.24, -0.32],
    look1: [3.92, 1.14, -0.18],
  },
  // Smooth push-in toward open journal (jPage) & resume clipboard (rPage) (ref_08s)
  {
    t0: 0.56,
    t1: 0.68,
    pos0: [1.18, 1.64, 1.32],
    pos1: [1.45, 1.68, 1.16],
    look0: [3.92, 1.12, -0.18],
    look1: [3.86, 1.04, 0.04],
  },
  // 05 Hearth Lounge (FOV 38° -> pulled gently back inside room perimeter x=1.65, z=2.55)
  {
    t0: 0.68,
    t1: 0.725,
    pos0: [1.72, 1.62, 2.58],
    pos1: [1.56, 1.58, 2.46],
    look0: [-2.72, 1.04, -0.3],
    look1: [-2.76, 1.04, -0.32],
  },
  {
    t0: 0.725,
    t1: 0.8,
    pos0: [1.56, 1.58, 2.46],
    pos1: [1.48, 1.56, 2.38],
    look0: [-2.76, 1.04, -0.32],
    look1: [-2.78, 1.04, -0.32],
  },
  // 06 Gallery Wall angled 3/4 tracking glide (ref_14s -> ref_16s -> ref_18s)
  {
    t0: 0.8,
    t1: 0.842,
    pos0: [1.75, 1.78, 0.72],
    pos1: [0.85, 1.8, 0.92],
    look0: [-2.05, 1.88, 3.78],
    look1: [-2.28, 1.92, 3.78],
    ease: 'smooth',
  },
  // Smooth upward tilt at end of Gallery Wall to A-frame gable moon window (ref_20s — frames above tie beam)
  {
    t0: 0.842,
    t1: 0.86,
    pos0: [0.85, 1.8, 0.92],
    pos1: [0.55, 2.08, 1.65],
    look0: [-2.28, 1.92, 3.78],
    look1: [-1.46, 3.30, 3.76],
    ease: 'smooth',
  },
];

export function sampleRailPose(progress: number, aspect = 16 / 9): CameraPose {
  const t = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0;
  const safeAspect = Number.isFinite(aspect) && aspect > 0.2 ? aspect : 16 / 9;
  const narrowFactor = Math.max(0, Math.min(1, (1.2 - safeAspect) / 0.72));
  const portraitFactor = Math.max(0, Math.min(1, (1.0 - safeAspect) / 0.55));
  const baseFov = getFiveActFov(t);

  // Act 5: Night Sky Crane-Up (0.86 -> 1.00, FOV -> 60° desktop / <= 72° portrait, Quaternion slerp)
  if (t >= FINALE_SWAP_T) {
    const u = Math.max(0, Math.min(1, (t - FINALE_SWAP_T) / (1.0 - FINALE_SWAP_T)));
    let px: number;
    let py: number;
    let pz: number;
    const finaleCap = portraitFactor > 0.1 ? 72 : 62;

    if (u <= 0.3) {
      const s = smoothstep(0, 1, u / 0.3);
      px = lerp(-1.98, -0.18, s);
      py = lerp(1.56, 1.58, s);
      pz = lerp(3.04, 6.08, s);
      _qWork.copy(Q_PORCH_START).slerp(Q_PORCH_EAVE, s);
    } else {
      const s = easeInOutQuint((u - 0.3) / 0.7);
      px = lerp(-0.18, 0.22, s);
      py = lerp(1.58, 1.62, s);
      pz = lerp(6.08, 6.52, s);
      _qWork.copy(Q_PORCH_EAVE).slerp(Q_PORCH_SKY, s);
    }

    _fwd.set(0, 0, -1).applyQuaternion(_qWork);
    return {
      position: { x: px, y: py, z: pz },
      target: { x: px + _fwd.x * 12, y: py + _fwd.y * 12, z: pz + _fwd.z * 12 },
      fov: Math.min(finaleCap, baseFov + portraitFactor * 8),
      rollDeg: 0,
      quaternion: { x: _qWork.x, y: _qWork.y, z: _qWork.z, w: _qWork.w },
      isFinale: true,
    };
  }

  // Acts 1 & 2: Dual centripetal CatmullRomCurve3 exterior choreography (0.00 -> 0.38)
  if (t < WINDOW_SWAP_T) {
    sampleExteriorCurve(t, _extPos, _extLook);
    // Gentle portrait pullback on exterior clearing without encroaching into porch posts
    const extPull = t < 0.22 ? portraitFactor * 1.1 : 0;
    if (extPull > 0.001) {
      const dir = _extPos.clone().sub(_extLook).normalize();
      _extPos.addScaledVector(dir, extPull);
      _extLook.y -= portraitFactor * 0.12;
    }
    return {
      position: { x: _extPos.x, y: Math.max(1.45, _extPos.y), z: Math.max(2.05, _extPos.z) },
      target: { x: _extLook.x, y: _extLook.y, z: _extLook.z },
      fov: Math.min(72, baseFov + portraitFactor * 10),
      rollDeg: 0,
    };
  }

  // Acts 3 & 4: Interior framed stops
  let seg = INTERIOR_SEGMENTS[0]!;
  for (let i = 0; i < INTERIOR_SEGMENTS.length; i++) {
    const s = INTERIOR_SEGMENTS[i]!;
    if (t >= s.t0 && (t <= s.t1 || i === INTERIOR_SEGMENTS.length - 1)) {
      seg = s;
      break;
    }
  }

  const rawU = (t - seg.t0) / Math.max(0.0001, seg.t1 - seg.t0);
  const clampedU = Math.max(0, Math.min(1, rawU));
  const u =
    seg.ease === 'linear'
      ? clampedU
      : smoothstep(0, 1, clampedU);

  const pArr = lerpVec(seg.pos0, seg.pos1, u);
  const lArr = lerpVec(seg.look0, seg.look1, u);

  const isMacroDesk = t >= DESK_CUT_T && t < HEARTH_CUT_T;
  const pullBack = Math.max(
    narrowFactor * (isMacroDesk ? 0.3 : 0.75),
    portraitFactor * (isMacroDesk ? 0.45 : 1.05)
  );
  const _pos = new Vector3(pArr[0], pArr[1], pArr[2]);
  const _target = new Vector3(lArr[0], lArr[1], lArr[2]);

  if (pullBack > 0.001) {
    const dir = _pos.clone().sub(_target).normalize();
    _pos.addScaledVector(dir, pullBack);
    if (portraitFactor > 0.01 && !isMacroDesk) {
      _target.y -= portraitFactor * 0.14;
    }
  }

  // Clamp interior camera safely inside cabin walls (x in [-4.2, +4.2], z in [-3.45, +3.45], y <= 3.15)
  _pos.x = Math.max(-4.2, Math.min(4.2, _pos.x));
  _pos.z = Math.max(-3.45, Math.min(3.45, _pos.z));
  _pos.y = Math.max(isMacroDesk ? 1.18 : 1.45, Math.min(3.15, _pos.y));

  return {
    position: { x: _pos.x, y: _pos.y, z: _pos.z },
    target: { x: _target.x, y: _target.y, z: _target.z },
    fov: Math.min(68, baseFov + portraitFactor * 12),
    rollDeg: 0,
  };
}

const CRAFT_FRAME_XS = [-2.16, -0.72, 0.72, 2.16] as const;

/** Centers a specific Craft Wall or Gallery Wall frame cleanly for mobile swipe-assist pills. */
export function computeWallFocusPose(
  wall: 'craft' | 'gallery',
  index: number,
  aspect = 390 / 844
): CameraPose {
  const safeAspect = Number.isFinite(aspect) && aspect > 0.2 ? aspect : 390 / 844;
  const portraitFactor = Math.max(0, Math.min(1, (1.0 - safeAspect) / 0.55));
  if (wall === 'craft') {
    const i = Math.max(0, Math.min(CRAFT_FRAME_XS.length - 1, index));
    const fx = CRAFT_FRAME_XS[i]!;
    return {
      position: { x: fx, y: 1.96, z: -1.45 + portraitFactor * 1.65 },
      target: { x: fx, y: 1.96 - portraitFactor * 0.14, z: -3.84 },
      fov: 48 + portraitFactor * 12,
      rollDeg: 0,
    };
  }
  const gIdx = Math.max(0, Math.min(GALLERY_ITEMS.length - 1, index));
  const g = GALLERY_ITEMS[gIdx]!;
  return {
    position: { x: g.wallPos[0], y: 1.84, z: 1.45 - portraitFactor * 1.35 },
    target: { x: g.wallPos[0], y: g.wallPos[1] - 0.08 - portraitFactor * 0.12, z: g.wallPos[2] },
    fov: 48 + portraitFactor * 12,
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
