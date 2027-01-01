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
    effectiveType: '4g',
    isMobile: false,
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

  it('defaults first-time visitors to Fast 2D while accurately classifying desktop hardware tiers', () => {
    expect(
      detectBootMode({
        ...base,
        probe: () => ({ ok: true, rendererInfo: 'intel(r) arc(tm) 130t gpu' }),
      })
    ).toMatchObject({ mode: '2d', tier: 'high', reason: 'default-2d' });

    expect(
      detectBootMode({
        ...base,
        probe: () => ({ ok: true, rendererInfo: 'intel(r) uhd graphics 620' }),
      })
    ).toMatchObject({ mode: '2d', tier: 'medium', reason: 'default-2d' });

    expect(
      detectBootMode({
        ...base,
        probe: () => ({ ok: true, rendererInfo: 'apple m3 pro' }),
      })
    ).toMatchObject({ mode: '2d', tier: 'high', reason: 'default-2d' });

    // Generic iOS/masked "apple gpu" must never be misclassified as desktop HIGH
    expect(
      detectBootMode({
        ...base,
        probe: () => ({ ok: true, rendererInfo: 'apple gpu' }),
      })
    ).toMatchObject({ mode: '2d', tier: 'medium', reason: 'default-2d' });
  });

  it('short-circuits saved 2d, reduced-motion, save-data, slow networks, and mobile devices without probing WebGL', () => {
    let probeCalls = 0;
    const probe = () => {
      probeCalls += 1;
      return { ok: true, rendererInfo: 'nvidia rtx 4080' };
    };
    expect(detectBootMode({ ...base, savedMode: '2d', probe })).toMatchObject({ mode: '2d', reason: 'saved' });
    expect(detectBootMode({ ...base, prefersReducedMotion: true, probe })).toMatchObject({ mode: '2d', reason: 'reduced-motion' });
    expect(detectBootMode({ ...base, saveData: true, probe })).toMatchObject({ mode: '2d', reason: 'save-data' });
    expect(detectBootMode({ ...base, effectiveType: '2g', probe })).toMatchObject({ mode: '2d', tier: 'low', reason: 'slow-connection' });
    expect(detectBootMode({ ...base, effectiveType: '3g', probe })).toMatchObject({ mode: '2d', tier: 'low', reason: 'slow-connection' });
    expect(detectBootMode({ ...base, isMobile: true, probe })).toMatchObject({ mode: '2d', tier: 'low', reason: 'mobile-device' });
    expect(probeCalls).toBe(0);
  });

  it('routes returning saved-3d visitors by hardware tier and keeps weak/mobile/slow devices safely on 2D', () => {
    expect(
      detectBootMode({ ...base, savedMode: '3d', probe: () => ({ ok: false, rendererInfo: '' }) })
    ).toMatchObject({ mode: '2d', reason: 'no-webgl2' });

    expect(
      detectBootMode({
        ...base,
        savedMode: '3d',
        probe: () => ({ ok: true, rendererInfo: 'google swiftshader' }),
      })
    ).toMatchObject({ mode: '2d', reason: 'software-gpu' });

    expect(
      detectBootMode({
        ...base,
        savedMode: '3d',
        isMobile: true,
        probe: () => ({ ok: true, rendererInfo: 'apple gpu' }),
      })
    ).toMatchObject({ mode: '2d', tier: 'low', reason: 'mobile-device' });

    expect(
      detectBootMode({
        ...base,
        savedMode: '3d',
        effectiveType: '3g',
        probe: () => ({ ok: true, rendererInfo: 'nvidia rtx 4080' }),
      })
    ).toMatchObject({ mode: '2d', tier: 'low', reason: 'slow-connection' });

    expect(
      detectBootMode({
        ...base,
        savedMode: '3d',
        probe: () => ({ ok: true, rendererInfo: 'intel(r) uhd graphics 620' }),
      })
    ).toMatchObject({ mode: '3d', tier: 'medium', reason: 'saved-3d' });

    expect(
      detectBootMode({
        ...base,
        savedMode: '3d',
        probe: () => ({ ok: true, rendererInfo: 'intel(r) arc(tm) 130t gpu' }),
      })
    ).toMatchObject({ mode: '3d', tier: 'high', reason: 'saved-3d' });

    expect(
      detectBootMode({
        ...base,
        savedMode: '3d',
        probe: () => ({ ok: true, rendererInfo: 'masked renderer' }),
      })
    ).toMatchObject({ mode: '3d', tier: 'medium', reason: 'saved-3d' });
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
