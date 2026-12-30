import { describe, expect, it } from 'vitest';
import { CHAPTERS, getActiveChapter, getChapterOpacity } from '../src/config/chapters.ts';
import { PORTFOLIO, validatePortfolioConfig } from '../src/config/portfolio.ts';
import {
  computeAxisReadout,
  computeBlendPulse,
  computeCutPulse,
  dampScalar,
  easeInOutQuint,
  getZoneForProgress,
  sampleRailPose,
} from '../src/scene/cameraMath.ts';
import { computeNightVisibility } from '../src/scene/world/nightSky.ts';
import { computeAdaptiveUiPalette, evaluateMood } from '../src/scene/mood.ts';

describe('portfolio config & chapters', () => {
  it('has a valid editable portfolio configuration with all 4 real project snapshots', () => {
    expect(validatePortfolioConfig(PORTFOLIO)).toEqual([]);
    expect(PORTFOLIO.projects).toHaveLength(4);
    for (const project of PORTFOLIO.projects) {
      expect(project.plateImage).toMatch(/^\/projects\/.+\.webp$/);
      expect(project.optimization.snippet.length).toBeGreaterThan(10);
      expect(project.links.live).toMatch(/^https:\/\//);
      expect(project.links.source).toMatch(/^https:\/\/github\.com\/ayush834-git\//);
    }
  });

  it('flags missing required fields in validatePortfolioConfig', () => {
    const broken = structuredClone(PORTFOLIO);
    broken.owner.name = '   ';
    broken.owner.email = 'not-an-email';
    expect(validatePortfolioConfig(broken)).toEqual([
      'owner.name is required',
      'owner.email must contain @',
    ]);
  });

  it('keeps chapter ranges contiguous across [0, 1]', () => {
    expect(CHAPTERS[0]?.range[0]).toBe(0);
    expect(CHAPTERS[CHAPTERS.length - 1]?.range[1]).toBe(1);
    for (let i = 0; i < CHAPTERS.length - 1; i++) {
      expect(CHAPTERS[i]!.range[1]).toBeCloseTo(CHAPTERS[i + 1]!.range[0], 6);
    }
  });

  it('resolves active chapter and boundary opacities cleanly', () => {
    expect(getActiveChapter(0).id).toBe('approach');
    expect(getActiveChapter(0.22).id).toBe('threshold');
    expect(getActiveChapter(0.38).id).toBe('craft');
    expect(getActiveChapter(0.55).id).toBe('desk');
    expect(getActiveChapter(0.68).id).toBe('hearth');
    expect(getActiveChapter(0.83).id).toBe('gallery');
    expect(getActiveChapter(0.96).id).toBe('finale');
    expect(getChapterOpacity(0, CHAPTERS[0]!)).toBe(1);
    expect(getChapterOpacity(1, CHAPTERS[CHAPTERS.length - 1]!)).toBe(1);
    expect(getChapterOpacity(0.5, CHAPTERS[0]!)).toBe(0);
  });
});

describe('mood keyframe evaluator', () => {
  it('clamps out-of-range values and keeps RGB channels finite in [0, 1]', () => {
    const low = evaluateMood(-0.4);
    const high = evaluateMood(1.6);
    expect(low.t).toBe(0);
    expect(high.t).toBe(1);

    for (let i = 0; i <= 20; i++) {
      const m = evaluateMood(i / 20);
      for (const rgb of [m.skyZenith, m.skyHorizon, m.fogColor, m.sunColor]) {
        expect(rgb.r).toBeGreaterThanOrEqual(0);
        expect(rgb.r).toBeLessThanOrEqual(1);
        expect(rgb.g).toBeGreaterThanOrEqual(0);
        expect(rgb.g).toBeLessThanOrEqual(1);
        expect(rgb.b).toBeGreaterThanOrEqual(0);
        expect(rgb.b).toBeLessThanOrEqual(1);
      }
    }
  });

  it('ramps lantern intensity up from dawn to night and peaks god rays at golden hour', () => {
    const dawn = evaluateMood(0.0);
    const golden = evaluateMood(0.5);
    const night = evaluateMood(1.0);

    expect(night.lanternIntensity).toBeGreaterThan(golden.lanternIntensity);
    expect(golden.lanternIntensity).toBeGreaterThan(dawn.lanternIntensity);
    expect(golden.sunShaftOpacity).toBeGreaterThan(dawn.sunShaftOpacity);
    expect(golden.sunShaftOpacity).toBeGreaterThan(night.sunShaftOpacity);
    expect(night.starOpacity).toBeGreaterThan(0.9);
    expect(dawn.starOpacity).toBe(0);
  });

  it('switches adaptive UI ink polarity smoothly between dawn light and dusk dark', () => {
    const light = computeAdaptiveUiPalette(0.0);
    const dark = computeAdaptiveUiPalette(1.0);
    expect(light.isDark).toBe(false);
    expect(dark.isDark).toBe(true);
    expect(light.ink).not.toBe(dark.ink);
  });
});

describe('camera rail math', () => {
  it('stays finite and above safe clearance across 100 samples', () => {
    for (let i = 0; i <= 100; i++) {
      const pose = sampleRailPose(i / 100, 16 / 9);
      expect(Number.isFinite(pose.position.x)).toBe(true);
      expect(Number.isFinite(pose.position.y)).toBe(true);
      expect(Number.isFinite(pose.position.z)).toBe(true);
      expect(pose.position.y).toBeGreaterThanOrEqual(1.18);
      expect(pose.fov).toBeGreaterThan(32);
      expect(pose.fov).toBeLessThanOrEqual(75);
    }
  });

  it('uses quaternion slerp and widens FOV 48->60 (<=62) during the Act 5 Night Sky finale', () => {
    const start = sampleRailPose(0.855, 16 / 9);
    const eave = sampleRailPose(0.855 + 0.145 * 0.3, 16 / 9);
    const end = sampleRailPose(1.0, 16 / 9);
    expect(start.fov).toBeCloseTo(48, 1);
    expect(eave.fov).toBeGreaterThanOrEqual(48);
    expect(end.fov).toBeCloseTo(60, 1);
    expect(start.quaternion).toBeDefined();
    expect(end.quaternion).toBeDefined();
    const qLen = Math.hypot(end.quaternion!.x, end.quaternion!.y, end.quaternion!.z, end.quaternion!.w);
    expect(qLen).toBeCloseTo(1, 4);
    expect(end.target.y).toBeGreaterThan(eave.target.y);
    expect(easeInOutQuint(0)).toBe(0);
    expect(easeInOutQuint(0.5)).toBe(0.5);
    expect(easeInOutQuint(1)).toBe(1);
    expect(computeNightVisibility(0)).toBe(0);
    expect(computeNightVisibility(0.35)).toBeCloseTo(0.18, 2);
    expect(computeNightVisibility(1)).toBe(1);
  });

  it('backs out and widens FOV slightly on narrow portrait screens', () => {
    const desktop = sampleRailPose(0.5, 16 / 9);
    const mobile = sampleRailPose(0.5, 390 / 844);
    expect(mobile.fov).toBeGreaterThan(desktop.fov);
    const dDist = Math.hypot(
      desktop.position.x - desktop.target.x,
      desktop.position.z - desktop.target.z
    );
    const mDist = Math.hypot(
      mobile.position.x - mobile.target.x,
      mobile.position.z - mobile.target.z
    );
    expect(mDist).toBeGreaterThan(dDist);
  });

  it('pulses bloom at window push-in, cuts cleanly, and returns to exterior for the porch finale', () => {
    expect(computeBlendPulse(0.38)).toBeGreaterThan(computeBlendPulse(0.2));
    expect(computeCutPulse(0.68)).toBeGreaterThan(computeCutPulse(0.6));
    expect(computeCutPulse(0.8)).toBeGreaterThan(computeCutPulse(0.74));
    expect(getZoneForProgress(0.1)).toBe('exterior');
    expect(getZoneForProgress(0.38)).toBe('interior');
    expect(getZoneForProgress(0.84)).toBe('interior');
    expect(getZoneForProgress(0.855)).toBe('exterior');
    expect(getZoneForProgress(0.96)).toBe('exterior');
    const telemetry = computeAxisReadout(0.74);
    expect(telemetry.axisCode).toBe('ACT 4');
    expect(telemetry.elevationM).toBeGreaterThan(1.4);
    expect(dampScalar(0, 10, 10, 0.016)).toBeGreaterThan(0);
    expect(dampScalar(0, 10, 10, 0.016)).toBeLessThan(10);
  });
});
