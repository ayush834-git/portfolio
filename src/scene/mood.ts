export interface RGB {
  r: number;
  g: number;
  b: number;
}

export interface MoodState {
  t: number;
  label: string;
  kelvinLabel: string;
  skyZenith: RGB;
  skyMid: RGB;
  skyHorizon: RGB;
  fogColor: RGB;
  fogDensity: number;
  ridgeFar: RGB;
  ridgeMid: RGB;
  ridgeNear: RGB;
  sunDir: readonly [number, number, number];
  sunColor: RGB;
  sunIntensity: number;
  sunGlow: number;
  hemiSky: RGB;
  hemiGround: RGB;
  hemiIntensity: number;
  lanternIntensity: number;
  windowGlow: number;
  doorLightIntensity: number;
  sunShaftOpacity: number;
  mistOpacity: number;
  starOpacity: number;
  fireflyOpacity: number;
  pollenOpacity: number;
  /** 0 = dark slate ink on bright sky/mist, 1 = warm ivory ink on twilight/night */
  themeBlend: number;
  exposure: number;
}

function hex(value: string): RGB {
  const clean = value.replace('#', '');
  const n = parseInt(clean, 16);
  return {
    r: ((n >> 16) & 255) / 255,
    g: ((n >> 8) & 255) / 255,
    b: (n & 255) / 255,
  };
}

function lerp(a: number, b: number, u: number): number {
  return a + (b - a) * u;
}

function lerpRGB(a: RGB, b: RGB, u: number): RGB {
  return {
    r: lerp(a.r, b.r, u),
    g: lerp(a.g, b.g, u),
    b: lerp(a.b, b.b, u),
  };
}

function lerpVec3(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  u: number
): readonly [number, number, number] {
  const x = lerp(a[0], b[0], u);
  const y = lerp(a[1], b[1], u);
  const z = lerp(a[2], b[2], u);
  const len = Math.hypot(x, y, z) || 1;
  return [x / len, y / len, z / len];
}

function smooth(u: number): number {
  const c = Math.max(0, Math.min(1, u));
  return c * c * (3 - 2 * c);
}

interface MoodStop extends Omit<MoodState, 'label' | 'kelvinLabel'> {
  label: string;
  kelvinLabel: string;
}

/** Cinematographic Kelvin-calibrated keyframes: Dawn Mist → Morning → Golden Hour → Blue Hour → Night Lantern */
const MOOD_STOPS: readonly MoodStop[] = [
  {
    t: 0.0,
    label: 'Dawn Mist',
    kelvinLabel: '5600K',
    skyZenith: hex('#738b9b'),
    skyMid: hex('#a9bbc4'),
    skyHorizon: hex('#d4dce0'),
    fogColor: hex('#c0cbd0'),
    fogDensity: 0.0135,
    ridgeFar: hex('#8fa1aa'),
    ridgeMid: hex('#6c7f88'),
    ridgeNear: hex('#4c5f63'),
    sunDir: [-0.45, 0.24, -0.86],
    sunColor: hex('#e6dfd2'),
    sunIntensity: 1.38,
    sunGlow: 0.42,
    hemiSky: hex('#c8dae3'),
    hemiGround: hex('#4c5442'),
    hemiIntensity: 1.32,
    lanternIntensity: 0.55,
    windowGlow: 0.72,
    doorLightIntensity: 0.52,
    sunShaftOpacity: 0.06,
    mistOpacity: 0.46,
    starOpacity: 0.0,
    fireflyOpacity: 0.0,
    pollenOpacity: 0.16,
    themeBlend: 0.0,
    exposure: 1.06,
  },
  {
    t: 0.26,
    label: 'Morning Clearing',
    kelvinLabel: '5000K',
    skyZenith: hex('#567794'),
    skyMid: hex('#93aebc'),
    skyHorizon: hex('#ddd9c6'),
    fogColor: hex('#b9c1bd'),
    fogDensity: 0.0125,
    ridgeFar: hex('#7d9098'),
    ridgeMid: hex('#586a6e'),
    ridgeNear: hex('#3b4e49'),
    sunDir: [-0.62, 0.38, -0.68],
    sunColor: hex('#f5e5c8'),
    sunIntensity: 1.75,
    sunGlow: 0.55,
    hemiSky: hex('#c8d5dc'),
    hemiGround: hex('#474c3b'),
    hemiIntensity: 0.96,
    lanternIntensity: 0.52,
    windowGlow: 0.72,
    doorLightIntensity: 0.48,
    sunShaftOpacity: 0.22,
    mistOpacity: 0.42,
    starOpacity: 0.0,
    fireflyOpacity: 0.02,
    pollenOpacity: 0.52,
    themeBlend: 0.18,
    exposure: 1.08,
  },
  {
    t: 0.50,
    label: 'Golden Hour',
    kelvinLabel: '3000K',
    skyZenith: hex('#354b66'),
    skyMid: hex('#9a897c'),
    skyHorizon: hex('#e2a15e'),
    fogColor: hex('#8d7f74'),
    fogDensity: 0.0132,
    ridgeFar: hex('#6c6466'),
    ridgeMid: hex('#47474c'),
    ridgeNear: hex('#2a3130'),
    sunDir: [0.68, 0.23, -0.69],
    sunColor: hex('#f5a654'),
    sunIntensity: 2.35,
    sunGlow: 1.0,
    hemiSky: hex('#bfa28e'),
    hemiGround: hex('#342a22'),
    hemiIntensity: 0.72,
    lanternIntensity: 1.35,
    windowGlow: 1.25,
    doorLightIntensity: 0.95,
    sunShaftOpacity: 0.72,
    mistOpacity: 0.34,
    starOpacity: 0.05,
    fireflyOpacity: 0.18,
    pollenOpacity: 0.88,
    themeBlend: 0.82,
    exposure: 1.05,
  },
  {
    t: 0.74,
    label: 'Blue Hour',
    kelvinLabel: '7500K',
    skyZenith: hex('#132036'),
    skyMid: hex('#263b57'),
    skyHorizon: hex('#4d5f78'),
    fogColor: hex('#223244'),
    fogDensity: 0.0165,
    ridgeFar: hex('#2d3e53'),
    ridgeMid: hex('#1c2a3a'),
    ridgeNear: hex('#121e28'),
    sunDir: [0.58, 0.08, -0.81],
    sunColor: hex('#7c98be'),
    sunIntensity: 1.55,
    sunGlow: 0.45,
    hemiSky: hex('#5b7aa0'),
    hemiGround: hex('#232c2f'),
    hemiIntensity: 0.92,
    lanternIntensity: 3.4,
    windowGlow: 2.35,
    doorLightIntensity: 2.65,
    sunShaftOpacity: 0.14,
    mistOpacity: 0.36,
    starOpacity: 0.72,
    fireflyOpacity: 0.85,
    pollenOpacity: 0.12,
    themeBlend: 1.0,
    exposure: 1.24,
  },
  {
    t: 1.0,
    label: 'Night Lantern',
    kelvinLabel: '8500K / 2200K',
    skyZenith: hex('#09101d'),
    skyMid: hex('#142032'),
    skyHorizon: hex('#223448'),
    fogColor: hex('#111b27'),
    fogDensity: 0.0195,
    ridgeFar: hex('#192636'),
    ridgeMid: hex('#111c28'),
    ridgeNear: hex('#0b131b'),
    sunDir: [-0.42, 0.48, -0.77],
    sunColor: hex('#7f9ec4'),
    sunIntensity: 0.95,
    sunGlow: 0.18,
    hemiSky: hex('#3c5678'),
    hemiGround: hex('#141c20'),
    hemiIntensity: 0.68,
    lanternIntensity: 3.9,
    windowGlow: 2.05,
    doorLightIntensity: 2.65,
    sunShaftOpacity: 0.0,
    mistOpacity: 0.34,
    starOpacity: 1.0,
    fireflyOpacity: 1.0,
    pollenOpacity: 0.0,
    themeBlend: 1.0,
    exposure: 1.24,
  },
];

export function evaluateMood(inputT: number): MoodState {
  const t = Number.isFinite(inputT) ? Math.max(0, Math.min(1, inputT)) : 0;

  let a = MOOD_STOPS[0]!;
  let b = MOOD_STOPS[MOOD_STOPS.length - 1]!;

  for (let i = 0; i < MOOD_STOPS.length - 1; i++) {
    const left = MOOD_STOPS[i]!;
    const right = MOOD_STOPS[i + 1]!;
    if (t >= left.t && t <= right.t) {
      a = left;
      b = right;
      break;
    }
  }

  const span = Math.max(0.0001, b.t - a.t);
  const u = smooth((t - a.t) / span);
  const active = u < 0.5 ? a : b;

  return {
    t,
    label: active.label,
    kelvinLabel: active.kelvinLabel,
    skyZenith: lerpRGB(a.skyZenith, b.skyZenith, u),
    skyMid: lerpRGB(a.skyMid, b.skyMid, u),
    skyHorizon: lerpRGB(a.skyHorizon, b.skyHorizon, u),
    fogColor: lerpRGB(a.fogColor, b.fogColor, u),
    fogDensity: lerp(a.fogDensity, b.fogDensity, u),
    ridgeFar: lerpRGB(a.ridgeFar, b.ridgeFar, u),
    ridgeMid: lerpRGB(a.ridgeMid, b.ridgeMid, u),
    ridgeNear: lerpRGB(a.ridgeNear, b.ridgeNear, u),
    sunDir: lerpVec3(a.sunDir, b.sunDir, u),
    sunColor: lerpRGB(a.sunColor, b.sunColor, u),
    sunIntensity: lerp(a.sunIntensity, b.sunIntensity, u),
    sunGlow: lerp(a.sunGlow, b.sunGlow, u),
    hemiSky: lerpRGB(a.hemiSky, b.hemiSky, u),
    hemiGround: lerpRGB(a.hemiGround, b.hemiGround, u),
    hemiIntensity: lerp(a.hemiIntensity, b.hemiIntensity, u),
    lanternIntensity: lerp(a.lanternIntensity, b.lanternIntensity, u),
    windowGlow: lerp(a.windowGlow, b.windowGlow, u),
    doorLightIntensity: lerp(a.doorLightIntensity, b.doorLightIntensity, u),
    sunShaftOpacity: lerp(a.sunShaftOpacity, b.sunShaftOpacity, u),
    mistOpacity: lerp(a.mistOpacity, b.mistOpacity, u),
    starOpacity: lerp(a.starOpacity, b.starOpacity, u),
    fireflyOpacity: lerp(a.fireflyOpacity, b.fireflyOpacity, u),
    pollenOpacity: lerp(a.pollenOpacity, b.pollenOpacity, u),
    themeBlend: lerp(a.themeBlend, b.themeBlend, u),
    exposure: lerp(a.exposure, b.exposure, u),
  };
}

export function rgbToHexCss(c: RGB): string {
  const toByte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
  return `#${toByte(c.r).toString(16).padStart(2, '0')}${toByte(c.g).toString(16).padStart(2, '0')}${toByte(c.b).toString(16).padStart(2, '0')}`;
}

export function computeAdaptiveUiPalette(themeBlend: number): {
  ink: string;
  inkMuted: string;
  accent: string;
  hairline: string;
  glassBg: string;
  scrimTop: string;
  isDark: boolean;
} {
  const u = Math.max(0, Math.min(1, themeBlend));
  const ink = rgbToHexCss(lerpRGB(hex('#172126'), hex('#f2ebde'), u));
  const inkMuted = rgbToHexCss(lerpRGB(hex('#3b4a52'), hex('#b2bec4'), u));
  const accent = rgbToHexCss(lerpRGB(hex('#8c5324'), hex('#ebb15a'), u));
  const hairlineR = Math.round(lerp(23, 242, u));
  const hairlineG = Math.round(lerp(33, 235, u));
  const hairlineB = Math.round(lerp(38, 222, u));
  const glassR = Math.round(lerp(232, 13, u));
  const glassG = Math.round(lerp(238, 20, u));
  const glassB = Math.round(lerp(240, 26, u));
  const glassA = lerp(0.58, 0.56, u).toFixed(2);
  const scrimA = lerp(0.32, 0.42, u).toFixed(2);

  return {
    ink,
    inkMuted,
    accent,
    hairline: `rgba(${hairlineR}, ${hairlineG}, ${hairlineB}, 0.16)`,
    glassBg: `rgba(${glassR}, ${glassG}, ${glassB}, ${glassA})`,
    scrimTop: `rgba(${glassR}, ${glassG}, ${glassB}, ${scrimA})`,
    isDark: u >= 0.48,
  };
}

/* ── Stage 2 Mood Presets (1K HDRI + Bonfire + Adaptive CSS Tokens) ─ */

export type MoodPresetId = 'dawn' | 'dusk' | 'night';

export interface MoodPreset {
  id: MoodPresetId;
  label: string;
  shortcut: '1' | '2' | '3';
  hdriUrl: string;
  envRotationY: number;
  envIntensity: number;
  /** 0 = off/unlit, ~0.42 = low smolder, 1.0 = full roaring fire */
  bonfireIntensity: number;
  mood: MoodState;
}

export const MOOD_PRESET_ORDER: readonly MoodPresetId[] = ['dawn', 'dusk', 'night'];
export const DEFAULT_MOOD_PRESET_ID: MoodPresetId = 'night';

export const MOOD_PRESETS: Record<MoodPresetId, MoodPreset> = {
  dawn: {
    id: 'dawn',
    label: 'Dawn',
    shortcut: '1',
    hdriUrl: './env/misty_pines_512.hdr',
    envRotationY: 0.4,
    envIntensity: 0.78,
    bonfireIntensity: 0.0,
    mood: {
      t: 0.08,
      label: 'Dawn Mist',
      kelvinLabel: '5200K',
      skyZenith: hex('#566d82'),
      skyMid: hex('#9eaab5'),
      skyHorizon: hex('#d9beb0'),
      fogColor: hex('#c3b4ab'),
      fogDensity: 0.0155,
      ridgeFar: hex('#8f8b92'),
      ridgeMid: hex('#6c717a'),
      ridgeNear: hex('#485358'),
      sunDir: [-0.52, 0.28, -0.81],
      sunColor: hex('#f2ccb4'),
      sunIntensity: 1.55,
      sunGlow: 0.62,
      hemiSky: hex('#c8d1da'),
      hemiGround: hex('#4a433d'),
      hemiIntensity: 0.85,
      lanternIntensity: 0.45,
      windowGlow: 0.62,
      doorLightIntensity: 0.45,
      sunShaftOpacity: 0.42,
      mistOpacity: 0.48,
      starOpacity: 0.0,
      fireflyOpacity: 0.0,
      pollenOpacity: 0.34,
      themeBlend: 1.0,
      exposure: 1.02,
    },
  },
  dusk: {
    id: 'dusk',
    label: 'Dusk',
    shortcut: '2',
    hdriUrl: './env/sunset_forest_512.hdr',
    envRotationY: -0.78,
    envIntensity: 0.88,
    bonfireIntensity: 0.42,
    mood: {
      ...MOOD_STOPS[2]!,
      label: 'Golden Dusk',
      kelvinLabel: '3000K',
      fogColor: hex('#8d7f74'),
      fogDensity: 0.0132,
      lanternIntensity: 1.45,
      windowGlow: 1.15,
      doorLightIntensity: 0.98,
      sunShaftOpacity: 0.72,
      mistOpacity: 0.34,
      starOpacity: 0.35,
      fireflyOpacity: 0.2,
      pollenOpacity: 0.86,
      themeBlend: 1.0,
      exposure: 1.05,
    },
  },
  night: {
    id: 'night',
    label: 'Night',
    shortcut: '3',
    hdriUrl: './env/satara_night_no_lamps_512.hdr',
    envRotationY: 1.15,
    envIntensity: 0.34,
    bonfireIntensity: 1.0,
    mood: {
      t: 0.98,
      label: 'Night Hearth',
      kelvinLabel: '8500K / 2000K',
      skyZenith: hex('#070d18'),
      skyMid: hex('#0f1d31'),
      skyHorizon: hex('#1c2f48'),
      fogColor: hex('#122033'),
      fogDensity: 0.0185,
      ridgeFar: hex('#142236'),
      ridgeMid: hex('#0d1727'),
      ridgeNear: hex('#080f1a'),
      sunDir: [-0.14, 0.38, -0.91],
      sunColor: hex('#7aa0cc'),
      sunIntensity: 0.46,
      sunGlow: 0.28,
      hemiSky: hex('#2b4568'),
      hemiGround: hex('#0c1117'),
      hemiIntensity: 0.22,
      lanternIntensity: 4.65,
      windowGlow: 2.15,
      doorLightIntensity: 2.95,
      sunShaftOpacity: 0.0,
      mistOpacity: 0.40,
      starOpacity: 1.0,
      fireflyOpacity: 1.0,
      pollenOpacity: 0.0,
      themeBlend: 1.0,
      exposure: 1.08,
    },
  },
};

export function lerpMoodState(a: MoodState, b: MoodState, u: number): MoodState {
  const s = Math.max(0, Math.min(1, u));
  const active = s < 0.5 ? a : b;
  return {
    t: lerp(a.t, b.t, s),
    label: active.label,
    kelvinLabel: active.kelvinLabel,
    skyZenith: lerpRGB(a.skyZenith, b.skyZenith, s),
    skyMid: lerpRGB(a.skyMid, b.skyMid, s),
    skyHorizon: lerpRGB(a.skyHorizon, b.skyHorizon, s),
    fogColor: lerpRGB(a.fogColor, b.fogColor, s),
    fogDensity: lerp(a.fogDensity, b.fogDensity, s),
    ridgeFar: lerpRGB(a.ridgeFar, b.ridgeFar, s),
    ridgeMid: lerpRGB(a.ridgeMid, b.ridgeMid, s),
    ridgeNear: lerpRGB(a.ridgeNear, b.ridgeNear, s),
    sunDir: lerpVec3(a.sunDir, b.sunDir, s),
    sunColor: lerpRGB(a.sunColor, b.sunColor, s),
    sunIntensity: lerp(a.sunIntensity, b.sunIntensity, s),
    sunGlow: lerp(a.sunGlow, b.sunGlow, s),
    hemiSky: lerpRGB(a.hemiSky, b.hemiSky, s),
    hemiGround: lerpRGB(a.hemiGround, b.hemiGround, s),
    hemiIntensity: lerp(a.hemiIntensity, b.hemiIntensity, s),
    lanternIntensity: lerp(a.lanternIntensity, b.lanternIntensity, s),
    windowGlow: lerp(a.windowGlow, b.windowGlow, s),
    doorLightIntensity: lerp(a.doorLightIntensity, b.doorLightIntensity, s),
    sunShaftOpacity: lerp(a.sunShaftOpacity, b.sunShaftOpacity, s),
    mistOpacity: lerp(a.mistOpacity, b.mistOpacity, s),
    starOpacity: lerp(a.starOpacity, b.starOpacity, s),
    fireflyOpacity: lerp(a.fireflyOpacity, b.fireflyOpacity, s),
    pollenOpacity: lerp(a.pollenOpacity, b.pollenOpacity, s),
    themeBlend: lerp(a.themeBlend, b.themeBlend, s),
    exposure: lerp(a.exposure, b.exposure, s),
  };
}
