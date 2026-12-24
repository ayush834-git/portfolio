import { CatmullRomCurve3, Vector3 } from 'three';
import { getActiveChapter } from '../config/chapters.ts';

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

/**
 * 5-act camera spline around the cabin (centered at origin, porch facing +Z).
 * Evenly balanced arc spacing so every chapter anchor lands squarely on its hero frame:
 *  0.00  Act I   Dawn Approach (Z dolly along trail, cabin framed right-of-center)
 *  0.285 Act II  Morning Threshold (X track, cabin framed left, open mist right for About)
 *  0.505 Act III Golden Hour Orbit (90° switch to +X side elevation, cabin right, Work left!)
 *  0.725 Act IV  Blue Hour Canopy (Y crane above smoking chimney looking over clearing & valley)
 *  0.96  Act V   Twilight Hearth (intimate Z return, porch lantern & ajar door LEFT, Contact RIGHT!)
 */
const CAM_POINTS = [
  new Vector3(-1.3, 2.25, 20.6),   // I   — Dawn approach
  new Vector3(-3.4, 2.2, 16.0),    // I→II
  new Vector3(-5.8, 2.35, 13.0),   // II  — Morning porch X-track (entire cabin clearly visible LEFT!)
  new Vector3(3.4, 2.65, 12.6),    // II→III
  new Vector3(11.6, 3.1, 10.6),    // III — Wide Golden Hour corner orbit
  new Vector3(15.6, 3.35, 4.6),    // III — 90° side elevation (firewood + side lamp + god rays!)
  new Vector3(14.8, 6.2, -5.2),    // III→IV — Lift around chimney side
  new Vector3(11.4, 10.8, -13.2),  // IV  — Elevated Y-axis canopy reveal over roof & valley
  new Vector3(1.8, 5.2, 12.4),     // IV→V — Smooth swoop back across front clearing
  new Vector3(-1.6, 2.2, 10.6),    // V   — Firmly grounded at eye level on front porch trail!
  new Vector3(-1.8, 2.15, 9.6),    // V   — Final intimate Hearth anchor (t = 1.0)
];

const LOOK_POINTS = [
  new Vector3(1.6, 2.8, 0.4),      // I   — Cabin slightly right, open dawn sky left
  new Vector3(1.3, 2.6, 0.8),      // I→II
  new Vector3(1.2, 2.35, 1.3),     // II  — Cabin framed clearly LEFT, About text over misty pines RIGHT
  new Vector3(0.4, 2.4, 1.4),      // II→III
  new Vector3(0.4, 2.5, 0.8),      // III — Frame corner & front porch
  new Vector3(-1.2, 2.45, 0.2),    // III — Side wall + firewood clearly visible RIGHT of Work grid!
  new Vector3(-0.2, 2.8, -0.4),    // III→IV
  new Vector3(-1.8, 2.2, 2.0),     // IV  — Look diagonally across smoking chimney into valley & porch light
  new Vector3(0.6, 2.3, 2.2),      // IV→V
  new Vector3(1.9, 2.15, 2.1),     // V   — Cabin glowing LEFT, quiet dark pines RIGHT for Contact CTA!
  new Vector3(2.1, 2.15, 2.0),     // V
];

const CAM_CURVE = new CatmullRomCurve3(CAM_POINTS, false, 'centripetal', 0.5);
const LOOK_CURVE = new CatmullRomCurve3(LOOK_POINTS, false, 'centripetal', 0.5);

const _pos = new Vector3();
const _target = new Vector3();

/** Base FOV progression adds subtle dolly-zoom feel across acts */
function baseFov(t: number): number {
  const approach = 46 - 4.5 * smoothRange(0, 0.22, t);
  const orbitWide = 3.5 * bellCurve(0.48, 0.14, t);
  const canopyWide = 5.5 * bellCurve(0.73, 0.13, t);
  const hearthTight = -4.2 * smoothRange(0.84, 1.0, t);
  return approach + orbitWide + canopyWide + hearthTight;
}

/** Subtle Steadicam Dutch roll strictly during axis-switch arcs */
function computeRollDeg(t: number): number {
  const orbitSwitch = 1.9 * Math.sin((t - 0.36) * Math.PI * 5.0) * bellCurve(0.44, 0.08, t);
  const craneDive = -1.6 * bellCurve(0.79, 0.08, t);
  return orbitSwitch + craneDive;
}

/** Gentle mist/exposure blend pulse right at major axis transitions */
export function computeBlendPulse(t: number): number {
  const p1 = bellCurve(0.39, 0.055, t) * 0.45;
  const p2 = bellCurve(0.63, 0.055, t) * 0.55;
  const p3 = bellCurve(0.82, 0.05, t) * 0.42;
  return Math.max(0, Math.min(1, p1 + p2 + p3));
}

function smoothRange(a: number, b: number, x: number): number {
  const u = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
}

function bellCurve(center: number, width: number, x: number): number {
  const d = (x - center) / width;
  return Math.exp(-d * d);
}

/**
 * Samples the 3D camera rail at normalized scroll `progress` in [0, 1],
 * widening FOV and backing out slightly on narrow portrait screens so the cabin stays framed.
 */
export function sampleRailPose(progress: number, aspect = 16 / 9): CameraPose {
  const t = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0;
  const safeAspect = Number.isFinite(aspect) && aspect > 0.2 ? aspect : 16 / 9;

  CAM_CURVE.getPointAt(t, _pos);
  LOOK_CURVE.getPointAt(t, _target);

  // Portrait/mobile adaptation: widen vertical FOV gently & step slightly backward along look ray
  const narrowFactor = Math.max(0, Math.min(1, (1.2 - safeAspect) / 0.72));
  const pullBack = narrowFactor * 3.8;

  if (pullBack > 0.001) {
    const dirX = _pos.x - _target.x;
    const dirY = _pos.y - _target.y;
    const dirZ = _pos.z - _target.z;
    const len = Math.hypot(dirX, dirY, dirZ) || 1;
    _pos.x += (dirX / len) * pullBack;
    _pos.y += (dirY / len) * pullBack * 0.45;
    _pos.z += (dirZ / len) * pullBack;
  }

  // Clamp ground clearance so extreme aspects never clip into terrain
  const safeY = Math.max(1.45, _pos.y);

  return {
    position: { x: _pos.x, y: safeY, z: _pos.z },
    target: { x: _target.x, y: _target.y, z: _target.z },
    fov: baseFov(t) + narrowFactor * 12,
    rollDeg: computeRollDeg(t),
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
