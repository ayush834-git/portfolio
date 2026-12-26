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

export interface CameraPose {
  position: { x: number; y: number; z: number };
  target: { x: number; y: number; z: number };
  fov: number;
  rollDeg: number;
  /** Optional exact quaternion orientation (used in Stop 07 slerp sky reveal to avoid gimbal lock). */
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

/** 0..1 physical door-open progress around porch approach. */
export function getDoorOpenFactor(progress: number): number {
  return smoothstep(DOOR_THRESHOLD_OPEN_START, DOOR_THRESHOLD_OPEN_END, progress);
}

/** 0..1 warm doorway bloom envelope centered cleanly at WINDOW_SWAP_T (0.29). */
export function computeBlendPulse(t: number): number {
  const d = (t - WINDOW_SWAP_T) / 0.015;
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

// Precomputed Stop 07 porch-chair -> panoramic sky quaternions (zero gimbal lock)
const FINALE_HEADING_X = 0.74;
const FINALE_HEADING_Z = 0.67;
const FINALE_YAW = Math.atan2(-FINALE_HEADING_X, -FINALE_HEADING_Z);
const FINALE_PITCH_START_RAD = (-2 * Math.PI) / 180; // seated eye-level view across bonfire & mug
const FINALE_PITCH_EAVE_RAD = (6 * Math.PI) / 180; // clearing porch eave fascia
const FINALE_PITCH_SKY_RAD = (54 * Math.PI) / 180; // panoramic Milky Way + moon + pine rim silhouette (capped <= 64 deg)

const Q_PORCH_START = new Quaternion().setFromEuler(new Euler(FINALE_PITCH_START_RAD, FINALE_YAW, 0, 'YXZ'));
const Q_PORCH_EAVE = new Quaternion().setFromEuler(new Euler(FINALE_PITCH_EAVE_RAD, FINALE_YAW, 0, 'YXZ'));
const Q_PORCH_SKY = new Quaternion().setFromEuler(new Euler(FINALE_PITCH_SKY_RAD, FINALE_YAW, 0, 'YXZ'));

const _qWork = new Quaternion();
const _fwd = new Vector3();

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
 * 7-stop calm, deliberate camera choreography with dwell plateaus (cozy 9.2m x 7.8m interior):
 *  01 Approach (Exterior + dwell)             t=0.000->0.140
 *  02a Porch Walk & Nameplate (+ dwell)       t=0.140->0.245  (clears right post x=0.54 by >0.95m!)
 *  02b Clean Open-Doorway Entry               t=0.245->0.290  (dead-center x=-0.55, 0.52m jamb clearance!)
 *  03 Craft Wall / Work (+ dwell)             t=0.290->0.440
 *  04a Craft Right Corner Glide               t=0.440->0.485
 *  04b Macro Study Desk / Blog+Resume (+dwell)t=0.485->0.600
 *  05 Direct Cut -> Hearth Lounge (+ dwell)   t=0.600->0.740
 *  06a Side-Angle Entry Cut -> Gallery        t=0.740->0.800
 *  06b Gallery Wall Settle (+ dwell)          t=0.800->0.880
 *  07 Porch Chair -> Panoramic Sky Finale     t=0.880->1.000 (Quaternion slerp + sky dwell)
 */
const SEGMENTS: readonly StopSegment[] = [
  // 01 Approach walk + subtle dwell plateau
  {
    t0: 0.0,
    t1: 0.105,
    pos0: [0.0, 2.2, 14.5],
    pos1: [-0.32, 1.96, 6.95],
    look0: [0.0, 2.3, 0.5],
    look1: [-0.14, 2.02, 1.4],
    fov0: 46,
    fov1: 44,
  },
  {
    t0: 0.105,
    t1: 0.14,
    pos0: [-0.32, 1.96, 6.95],
    pos1: [-0.35, 1.95, 6.8],
    look0: [-0.14, 2.02, 1.4],
    look1: [-0.12, 2.0, 1.48],
    fov0: 44,
    fov1: 44,
  },
  // 02a Smooth walk up porch steps (zero jump!), framing nameplate (x=+0.44) + open ajar door (x=-0.55)
  {
    t0: 0.14,
    t1: 0.195,
    pos0: [-0.35, 1.95, 6.8],
    pos1: [-0.24, 1.89, 3.68],
    look0: [-0.12, 2.0, 1.48],
    look1: [0.3, 1.91, 1.76],
    fov0: 44,
    fov1: 42,
  },
  // 02a Porch dwell plateau (clearly inside open stair gap, 0.89m clear of right post x=+0.65)
  {
    t0: 0.195,
    t1: 0.245,
    pos0: [-0.24, 1.89, 3.68],
    pos1: [-0.28, 1.88, 3.55],
    look0: [0.3, 1.91, 1.76],
    look1: [0.24, 1.9, 1.76],
    fov0: 42,
    fov1: 42,
  },
  // 02b Clean centered entry framing the open doorway jambs (x=-0.55, opening [-1.07, -0.03], 0.52m side clearance, 1.2m outside wall!)
  {
    t0: 0.245,
    t1: 0.29,
    pos0: [-0.28, 1.88, 3.55],
    pos1: [-0.55, 1.88, 2.9],
    look0: [0.24, 1.9, 1.76],
    look1: [-0.55, 1.86, 0.0],
    fov0: 42,
    fov1: 42,
    ease: 'accel',
  },
  // 03 Craft Wall settle + generous dwell plateau (all 4 frames clearly inside viewport!)
  {
    t0: 0.29,
    t1: 0.34,
    pos0: [0.0, 1.72, 1.48],
    pos1: [0.0, 1.75, 0.86],
    look0: [0.0, 1.88, -3.84],
    look1: [0.0, 1.88, -3.84],
    fov0: 50,
    fov1: 49,
  },
  {
    t0: 0.34,
    t1: 0.44,
    pos0: [0.0, 1.75, 0.86],
    pos1: [0.0, 1.75, 0.72],
    look0: [0.0, 1.88, -3.84],
    look1: [0.0, 1.88, -3.84],
    fov0: 49,
    fov1: 48,
  },
  // 04a Corner glide toward Desk
  {
    t0: 0.44,
    t1: 0.485,
    pos0: [0.0, 1.75, 0.72],
    pos1: [2.25, 1.68, -1.35],
    look0: [0.95, 1.86, -3.84],
    look1: [3.25, 1.48, -2.55],
    fov0: 48,
    fov1: 44,
    ease: 'accel',
  },
  // 04b Macro Study Desk settle + calm dwell plateau (~46° downward angle keeping frosted night pines visible at top)
  {
    t0: 0.485,
    t1: 0.525,
    pos0: [2.62, 1.74, 0.3],
    pos1: [2.72, 1.82, 0.3],
    look0: [3.74, 0.8, 0.28],
    look1: [3.72, 0.78, 0.28],
    fov0: 55,
    fov1: 56,
  },
  {
    t0: 0.525,
    t1: 0.6,
    pos0: [2.72, 1.82, 0.3],
    pos1: [2.74, 1.83, 0.29],
    look0: [3.72, 0.78, 0.28],
    look1: [3.72, 0.77, 0.28],
    fov0: 56,
    fov1: 56,
  },
  // 05 Hearth Lounge settle + calm dwell plateau
  {
    t0: 0.6,
    t1: 0.64,
    pos0: [0.55, 1.54, 2.02],
    pos1: [0.3, 1.5, 1.84],
    look0: [-2.68, 1.02, -0.25],
    look1: [-2.75, 1.02, -0.3],
    fov0: 54,
    fov1: 53,
  },
  {
    t0: 0.64,
    t1: 0.74,
    pos0: [0.3, 1.5, 1.84],
    pos1: [0.22, 1.48, 1.78],
    look0: [-2.75, 1.02, -0.3],
    look1: [-2.78, 1.02, -0.32],
    fov0: 53,
    fov1: 52,
  },
  // 06 Gallery Wall side-angle entry + calm dwell plateau
  {
    t0: 0.74,
    t1: 0.8,
    pos0: [-4.0, 1.66, 1.42],
    pos1: [-2.15, 1.71, 0.3],
    look0: [-1.1, 1.84, 3.78],
    look1: [-1.7, 1.85, 3.78],
    fov0: 48,
    fov1: 48,
    ease: 'linear',
  },
  {
    t0: 0.8,
    t1: 0.88,
    pos0: [-2.15, 1.71, 0.3],
    pos1: [-1.72, 1.72, -0.08],
    look0: [-1.7, 1.85, 3.78],
    look1: [-1.72, 1.86, 3.78],
    fov0: 48,
    fov1: 50,
  },
];

export function sampleRailPose(progress: number, aspect = 16 / 9): CameraPose {
  const t = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0;
  const safeAspect = Number.isFinite(aspect) && aspect > 0.2 ? aspect : 16 / 9;
  const narrowFactor = Math.max(0, Math.min(1, (1.2 - safeAspect) / 0.72));
  const portraitFactor = Math.max(0, Math.min(1, (1.0 - safeAspect) / 0.55));

  // Stop 07: Two-beat Porch Chair -> Panoramic Night Sky Finale (Quaternion slerp, FOV 46 -> 72, portrait <= 78)
  if (t >= FINALE_SWAP_T) {
    const u = Math.max(0, Math.min(1, (t - FINALE_SWAP_T) / (1.0 - FINALE_SWAP_T)));
    let px: number;
    let py: number;
    let pz: number;
    let fov: number;
    const finaleCap = portraitFactor > 0.1 ? 78 : 75;

    if (u <= 0.3) {
      // Beat 1: Seated in Adirondack chair beside wooden stool + mug, gliding cleanly past porch roof eave (z = 4.82)
      const s = smoothstep(0, 1, u / 0.3);
      px = lerp(-1.98, -0.18, s);
      py = lerp(1.56, 1.58, s);
      pz = lerp(3.04, 6.08, s);
      fov = 46 + portraitFactor * 10;
      _qWork.copy(Q_PORCH_START).slerp(Q_PORCH_EAVE, s);
    } else {
      // Beat 2: Panoramic Sky Reveal (Quaternion slerp easeInOutQuint, capped <= 75 desktop / <= 78 portrait)
      const s = easeInOutQuint((u - 0.3) / 0.7);
      px = lerp(-0.18, 0.22, s);
      py = lerp(1.58, 1.62, s);
      pz = lerp(6.08, 6.52, s);
      fov = Math.min(finaleCap, lerp(46, 72, s) + portraitFactor * 6);
      _qWork.copy(Q_PORCH_EAVE).slerp(Q_PORCH_SKY, s);
    }

    _fwd.set(0, 0, -1).applyQuaternion(_qWork);
    return {
      position: { x: px, y: py, z: pz },
      target: { x: px + _fwd.x * 12, y: py + _fwd.y * 12, z: pz + _fwd.z * 12 },
      fov: Math.min(finaleCap, fov),
      rollDeg: 0,
      quaternion: { x: _qWork.x, y: _qWork.y, z: _qWork.z, w: _qWork.w },
      isFinale: true,
    };
  }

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
  const isPullbackHero =
    t < 0.14 || // 01 Approach
    (t >= WINDOW_SWAP_T && t < 0.44) || // 03 Craft Wall
    (t >= HEARTH_CUT_T && t < GALLERY_CUT_T) || // 05 Hearth
    (t >= GALLERY_CUT_T && t < FINALE_SWAP_T); // 06 Gallery

  const basePull = isMacroDesk ? 0.58 : isPullbackHero ? 1.25 : 0.8;
  const pullBack = Math.max(narrowFactor * (isMacroDesk ? 0.35 : 0.9), portraitFactor * basePull);
  const _pos = new Vector3(pArr[0], pArr[1], pArr[2]);
  const _target = new Vector3(lArr[0], lArr[1], lArr[2]);

  if (pullBack > 0.001) {
    const dir = _pos.clone().sub(_target).normalize();
    _pos.addScaledVector(dir, pullBack);
    // Bias portrait framing downward so hero sits cleanly in upper 65% above bottom dock
    if (portraitFactor > 0.01 && isPullbackHero) {
      _target.y -= portraitFactor * 0.15;
    }
  }

  // Clamp interior pullback inside cabin walls so portrait phones never clip behind timber
  if (isInteriorProgress(t)) {
    _pos.x = Math.max(-4.2, Math.min(4.2, _pos.x));
    _pos.z = Math.max(-3.45, Math.min(3.45, _pos.z));
  }

  const safeY = Math.max(isMacroDesk ? 1.18 : 1.45, _pos.y);

  return {
    position: { x: _pos.x, y: safeY, z: _pos.z },
    target: { x: _target.x, y: _target.y, z: _target.z },
    fov: Math.min(72, lerp(seg.fov0, seg.fov1, u) + portraitFactor * 12),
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
