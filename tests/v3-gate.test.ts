import { describe, expect, it } from 'vitest';
import { detectBootMode } from '../src/boot/gpuGate.ts';
import {
  EXTERIOR_POS_CURVE,
  getExpDampAlpha,
  getFiveActFov,
  sampleExteriorCurve,
} from '../src/scene/cameraRig.ts';
import { getDiegeticLoadLine } from '../src/ui/Preloader.ts';
import { Vector3 } from 'three';

describe('v3 GPU Gate (detectBootMode)', () => {
  const base = {
    search: '',
    savedMode: null,
    prefersReducedMotion: false,
    saveData: false,
  };

  it('honors explicit URL overrides first', () => {
    expect(detectBootMode({ ...base, search: '?mode=2d' })).toMatchObject({
      mode: '2d',
      tier: 'low',
      reason: 'url',
    });
    expect(detectBootMode({ ...base, search: '?mode=3d' })).toMatchObject({
      mode: '3d',
      tier: 'high',
      reason: 'url',
    });
    expect(detectBootMode({ ...base, search: '?mode=3d-medium' })).toMatchObject({
      mode: '3d',
      tier: 'medium',
      reason: 'url',
    });
  });

  it('routes saved 2d, reduced-motion, and save-data straight to Fast 2D without probing WebGL', () => {
    let probeCalls = 0;
    const probe = () => {
      probeCalls += 1;
      return { ok: true, rendererInfo: 'nvidia rtx 4080' };
    };
    expect(detectBootMode({ ...base, savedMode: '2d', probe }).mode).toBe('2d');
    expect(detectBootMode({ ...base, prefersReducedMotion: true, probe }).mode).toBe('2d');
    expect(detectBootMode({ ...base, saveData: true, probe }).mode).toBe('2d');
    expect(probeCalls).toBe(0);
  });

  it('classifies software WebGL, failed WebGL2 probe, integrated GPUs, Arc, and masked strings accurately', () => {
    expect(
      detectBootMode({ ...base, probe: () => ({ ok: false, rendererInfo: '' }) })
    ).toMatchObject({ mode: '2d', reason: 'no-webgl2' });

    expect(
      detectBootMode({
        ...base,
        probe: () => ({ ok: true, rendererInfo: 'google swiftshader' }),
      })
    ).toMatchObject({ mode: '2d', reason: 'software-gpu' });

    expect(
      detectBootMode({
        ...base,
        probe: () => ({ ok: true, rendererInfo: 'intel(r) uhd graphics 620' }),
      })
    ).toMatchObject({ mode: '3d', tier: 'medium', reason: 'integrated-gpu' });

    expect(
      detectBootMode({
        ...base,
        probe: () => ({ ok: true, rendererInfo: 'intel(r) arc(tm) 130t gpu' }),
      })
    ).toMatchObject({ mode: '3d', tier: 'high', reason: 'capable-gpu' });

    expect(
      detectBootMode({
        ...base,
        probe: () => ({ ok: true, rendererInfo: 'arc 130t' }),
      })
    ).toMatchObject({ mode: '3d', tier: 'high', reason: 'capable-gpu' });

    expect(
      detectBootMode({
        ...base,
        probe: () => ({ ok: true, rendererInfo: 'masked renderer' }),
      })
    ).toMatchObject({ mode: '3d', tier: 'medium', reason: 'masked-safe' });
  });
});

describe('v3 5-Act Camera Rig & Preloader copy', () => {
  it('breathes FOV continuously across 56 -> 44 -> 34 -> 38 -> 60', () => {
    expect(getFiveActFov(0.0)).toBeCloseTo(56, 2);
    expect(getFiveActFov(0.3)).toBeCloseTo(44, 2);
    expect(getFiveActFov(0.54)).toBeCloseTo(34, 2);
    expect(getFiveActFov(0.72)).toBeCloseTo(38, 2);
    expect(getFiveActFov(1.0)).toBeCloseTo(60, 2);
    // Clamps safely outside [0, 1]
    expect(getFiveActFov(-0.5)).toBeCloseTo(56, 2);
    expect(getFiveActFov(1.5)).toBeCloseTo(60, 2);
  });

  it('uses centripetal CatmullRomCurve3 with forward look-ahead and frame-rate-independent damping', () => {
    expect(EXTERIOR_POS_CURVE.curveType).toBe('centripetal');
    const pos = new Vector3();
    const look = new Vector3();
    sampleExteriorCurve(0.0, pos, look);
    expect(pos.z).toBeGreaterThan(11.5);
    expect(look.z).toBeLessThan(pos.z);

    // Two 16.67ms steps at lambda=12 match one 33.33ms step
    const a1 = getExpDampAlpha(1 / 60, 12);
    const twoStep = 1 - (1 - a1) * (1 - a1);
    const oneStep = getExpDampAlpha(1 / 30, 12);
    expect(twoStep).toBeCloseTo(oneStep, 5);
  });

  it('renders diegetic preloader copy across progress thresholds', () => {
    expect(getDiegeticLoadLine(0)).toBe('Listening to the pines…');
    expect(getDiegeticLoadLine(50)).toBe('Lighting the lantern…');
    expect(getDiegeticLoadLine(85)).toBe('Stoking the hearth…');
    expect(getDiegeticLoadLine(100)).toBe('Cabin ready');
  });
});
