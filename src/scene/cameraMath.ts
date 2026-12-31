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
import { getGroundHeight } from './world/terrain.ts';
import { WATCHTOWER_LOCAL, watchtowerLocalToWorld } from './world/watchtower.ts';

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

/** 0..1 smooth moonlit cross-fade breath across 06b Moon Window -> 07a Woodland Trail (0.845 -> 0.870). */
export function computeCutPulse(t: number): number {
  const cuts = [DESK_CUT_T, HEARTH_CUT_T, GALLERY_CUT_T];
  let peak = 0;
  for (const c of cuts) {
    const d = (t - c) / 0.0085;
    peak = Math.max(peak, Math.exp(-d * d));
  }
  const exitD = (t - 0.856) / 0.0115;
  peak = Math.max(peak, Math.exp(-exitD * exitD) * 1.15);
  return Math.min(1, peak);
}

export function isInteriorProgress(progress: number): boolean {
  return progress >= WINDOW_SWAP_T && progress < FINALE_SWAP_T;
}

export function getZoneForProgress(progress: number): 'exterior' | 'interior' {
  return isInteriorProgress(progress) ? 'interior' : 'exterior';
}

// Precomputed Act 5 watchtower overlook -> NW full moon + Milky Way quaternions (zero gimbal lock)
const MOON_SKY_DIR = new Vector3(-0.62, 0.56, -0.55).normalize();
const SKY_YAW = Math.atan2(-MOON_SKY_DIR.x, -MOON_SKY_DIR.z);
const SKY_PITCH_RAD = Math.asin(MOON_SKY_DIR.y);
const Q_SKY_MOON = new Quaternion().setFromEuler(new Euler(SKY_PITCH_RAD, SKY_YAW, 0, 'YXZ'));

const _qWork = new Quaternion();
const _qFrom = new Quaternion();
const _lookMatPos = new Vector3();
const _lookMatTarget = new Vector3();
const _lookUp = new Vector3(0, 1, 0);
const _lookMat4 = new (class {
  m = new Float32Array(16);
})();
void _lookMat4;
const _fwd = new Vector3();
const _extPos = new Vector3();
const _extLook = new Vector3();
const _wtA = new Vector3();
const _wtB = new Vector3();
const _wtLookA = new Vector3();
const _wtLookB = new Vector3();
const _dirWork = new Vector3();

function setLookQuaternion(pos: Vector3, target: Vector3, out: Quaternion): Quaternion {
  _dirWork.subVectors(target, pos).normalize();
  const yaw = Math.atan2(-_dirWork.x, -_dirWork.z);
  const horiz = Math.hypot(_dirWork.x, _dirWork.z);
  const pitch = Math.atan2(_dirWork.y, horiz);
  return out.setFromEuler(new Euler(pitch, yaw, 0, 'YXZ'));
}
void _lookMatPos;
void _lookMatTarget;
void _lookUp;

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
  // Smooth upward tilt at end of Gallery Wall to A-frame gable moon window (pushes softly into 0.845 -> 0.855 cross-fade)
  {
    t0: 0.84,
    t1: 0.855,
    pos0: [0.85, 1.8, 0.92],
    pos1: [0.35, 2.18, 1.88],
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

  // Act 5: 07a Woodland Trail (0.855 -> 0.892) -> 07b Deliberate Watchtower Stair Climb (0.892 -> 0.968)
  //        -> 07c Tower Overlook (0.968 -> 0.988) -> 07d Sky & Moon (0.988 -> 1.000)
  if (t >= FINALE_SWAP_T) {
    const finaleCap = portraitFactor > 0.1 ? 72 : 62;
    const stairCx = WATCHTOWER_LOCAL.stairCenterX;
    const deckY = WATCHTOWER_LOCAL.deckY;

    // Anchor waypoints cleanly to ground & exact watchtower local geometry
    const sidePos = _wtA.set(6.5, getGroundHeight(6.5, 2.2) + 1.55, 2.2);
    const campPos = new Vector3(5.6, getGroundHeight(5.6, 7.6) + 1.52, 7.6);
    const trailPos = new Vector3(8.2, getGroundHeight(8.2, 8.95) + 1.56, 8.95);
    const stairBotPos = watchtowerLocalToWorld(stairCx, 1.58, WATCHTOWER_LOCAL.stairBase[2] + 1.65);
    const stairTopPos = watchtowerLocalToWorld(stairCx, deckY + 1.62, WATCHTOWER_LOCAL.stairTop[2] - 0.15);
    // Open left-front balcony overlooking wooden railing + unobstructed glowing cabin & campfire valley (ref_36s)
    const overlookPos = watchtowerLocalToWorld(-2.05, deckY + 1.84, WATCHTOWER_LOCAL.stairTop[2] - 0.82);
    const skyEdgePos = watchtowerLocalToWorld(-1.15, deckY + 1.86, WATCHTOWER_LOCAL.balconyFrontEdgeZ + 0.25);

    const lookCamp = new Vector3(4.0, getGroundHeight(4.0, 6.7) + 0.85, 6.7);
    const lookTrailMid = watchtowerLocalToWorld(stairCx, 5.2, 7.2);
    const lookStairTop = watchtowerLocalToWorld(stairCx, deckY + 1.35, 3.2);
    const lookCabinValley = new Vector3(1.15, 1.82, 2.85);

    let px: number;
    let py: number;
    let pz: number;

    if (t <= 0.874) {
      const s = smoothstep(FINALE_SWAP_T, 0.874, t);
      _wtB.lerpVectors(sidePos, campPos, s);
      _wtLookA.lerpVectors(lookCamp, lookTrailMid, s * 0.45);
      setLookQuaternion(_wtB, _wtLookA, _qWork);
    } else if (t <= 0.892) {
      const s = smoothstep(0.874, 0.892, t);
      _wtB.lerpVectors(campPos, trailPos, s);
      _wtLookA.lerpVectors(lookCamp, lookTrailMid, 0.45 + 0.55 * s);
      setLookQuaternion(_wtB, _wtLookA, _qWork);
    } else if (t <= 0.968) {
      // Unhurried, calm step-by-step ascent up the heavy-timber watchtower stairs (0.892 -> 0.968 = 146 dvh!)
      const s = smoothstep(0.892, 0.968, t);
      if (s <= 0.14) {
        const k = s / 0.14;
        _wtB.lerpVectors(trailPos, stairBotPos, k);
        _wtLookA.lerpVectors(lookTrailMid, lookStairTop, k);
      } else {
        const k = (s - 0.14) / 0.86;
        _wtB.lerpVectors(stairBotPos, stairTopPos, k);
        // Gentle grounded walking cadence synced to stair treads (fades out cleanly at bottom & top landing)
        const bobEnv = Math.sin(k * Math.PI);
        _wtB.y += Math.abs(Math.sin(k * Math.PI * 14)) * 0.028 * bobEnv;
        _wtLookB.copy(lookStairTop);
        _wtLookB.y = lerp(deckY + 0.72, deckY + 1.85, k);
        _wtLookA.copy(_wtLookB);
      }
      setLookQuaternion(_wtB, _wtLookA, _qWork);
    } else if (t <= 0.988) {
      // Reach upper balcony overlook cleanly by 0.981 and hold through 0.988
      const s = smoothstep(0.968, 0.981, t);
      _wtB.lerpVectors(stairTopPos, overlookPos, s);
      setLookQuaternion(stairTopPos, lookStairTop, _qFrom);
      setLookQuaternion(overlookPos, lookCabinValley, _qWork);
      _qFrom.slerp(_qWork, s);
      _qWork.copy(_qFrom);
    } else {
      const s = easeInOutQuint((t - 0.988) / 0.012);
      _wtB.lerpVectors(overlookPos, skyEdgePos, smoothstep(0, 0.55, s));
      setLookQuaternion(overlookPos, lookCabinValley, _qFrom);
      _qWork.copy(_qFrom).slerp(Q_SKY_MOON, s);
    }

    px = _wtB.x;
    py = _wtB.y;
    pz = _wtB.z;
    void sidePos;
    _fwd.set(0, 0, -1).applyQuaternion(_qWork);
    return {
      position: { x: px, y: Math.max(1.2, py), z: pz },
      target: { x: px + _fwd.x * 16, y: py + _fwd.y * 16, z: pz + _fwd.z * 16 },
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
