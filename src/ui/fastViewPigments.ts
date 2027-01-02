/**
 * Curated Dual-Theme Color Systems Atlas (from color_systems_atlas.md).
 * Every system ships tailored Light AND Dark modes with exact sRGB-verified
 * WCAG 2.1 AAA/AA+ contrast and precomputed linear-sRGB uniforms for WebGL2.
 * Default: S01 — Kyoto Washi & Hanko.
 */

export type PalettePolarity = 'light' | 'dark';
export type PaletteSystemId = 'S01' | 'S07' | 'S09' | 'S04' | 'S10' | 'S02';

export interface ModeTokens {
  bg: string;
  surface: string;
  surface2: string;
  ink: string;
  accent: string;
  accentInk: string;
  /** Optional secondary stamp/seal pigment (e.g. vermilion Hanko seal on S07 Indigo). */
  seal: string;
  linear: {
    bg: [number, number, number];
    ink: [number, number, number];
    accent: [number, number, number];
  };
}

export interface PaletteSystem {
  id: PaletteSystemId;
  shortName: string;
  name: string;
  light: ModeTokens;
  dark: ModeTokens;
}

/** Resolved active pigment passed to CSS, WebGL2 monolith, ASCII portrait & Bayer proofs. */
export interface Pigment {
  id: string;
  systemId: PaletteSystemId;
  index: string;
  shortName: string;
  name: string;
  polarity: PalettePolarity;
  hex: {
    bg: string;
    surface: string;
    surface2: string;
    ink: string;
    muted: string;
    accent: string;
    accentInk: string;
    seal: string;
    particle: string;
  };
  linear: {
    bg: [number, number, number];
    ink: [number, number, number];
    accent: [number, number, number];
  };
}

export const PALETTE_SYSTEMS: readonly PaletteSystem[] = [
  {
    id: 'S01',
    shortName: 'Washi',
    name: 'Kyoto Washi & Hanko',
    light: {
      bg: '#F4F0E6',
      surface: '#EAE4D6',
      surface2: '#DED6C4',
      ink: '#1E1C1A',
      accent: '#A62F1B',
      accentInk: '#FAF6EE',
      seal: '#A62F1B',
      linear: {
        bg: [0.9047, 0.8714, 0.7913],
        ink: [0.0130, 0.0116, 0.0103],
        accent: [0.3813, 0.0284, 0.0110],
      },
    },
    dark: {
      bg: '#141210',
      surface: '#1E1B18',
      surface2: '#282420',
      ink: '#F0EBE1',
      accent: '#E55A42',
      accentInk: '#141210',
      seal: '#E55A42',
      linear: {
        bg: [0.0070, 0.0060, 0.0052],
        ink: [0.8714, 0.8308, 0.7529],
        accent: [0.7835, 0.1022, 0.0545],
      },
    },
  },
  {
    id: 'S07',
    shortName: 'Ai-Iro',
    name: 'Ai-Iro Indigo & Seal',
    light: {
      bg: '#F2F1EA',
      surface: '#E6E5DC',
      surface2: '#D8D6CA',
      ink: '#182233',
      accent: '#1F4478',
      accentInk: '#F8F7F2',
      seal: '#C24B34',
      linear: {
        bg: [0.8879, 0.8796, 0.8228],
        ink: [0.0091, 0.0160, 0.0331],
        accent: [0.0137, 0.0578, 0.1878],
      },
    },
    dark: {
      bg: '#0D1422',
      surface: '#141F33',
      surface2: '#1C2B44',
      ink: '#EEECE3',
      accent: '#7EA5E3',
      accentInk: '#0D1422',
      seal: '#E26D56',
      linear: {
        bg: [0.0040, 0.0070, 0.0160],
        ink: [0.8550, 0.8388, 0.7682],
        accent: [0.2086, 0.3763, 0.7682],
      },
    },
  },
  {
    id: 'S09',
    shortName: 'Petrol',
    name: 'Petrol Teal & Crimson',
    light: {
      bg: '#F0F5F3',
      surface: '#E2EBE8',
      surface2: '#D2DFDA',
      ink: '#0C2124',
      accent: '#BE3128',
      accentInk: '#F7FAF9',
      seal: '#BE3128',
      linear: {
        bg: [0.8714, 0.9131, 0.8963],
        ink: [0.0037, 0.0152, 0.0176],
        accent: [0.5149, 0.0307, 0.0212],
      },
    },
    dark: {
      bg: '#061A1D',
      surface: '#0C262B',
      surface2: '#14343A',
      ink: '#E2F2EE',
      accent: '#F06356',
      accentInk: '#061A1D',
      seal: '#F06356',
      linear: {
        bg: [0.0018, 0.0103, 0.0123],
        ink: [0.7605, 0.8879, 0.8550],
        accent: [0.8714, 0.1248, 0.0931],
      },
    },
  },
  {
    id: 'S04',
    shortName: 'Cobalt',
    name: 'Swiss Parchment & Cobalt',
    light: {
      bg: '#F9F9F6',
      surface: '#EEF0F6',
      surface2: '#DFE4EE',
      ink: '#101622',
      accent: '#0044EE',
      accentInk: '#FFFFFF',
      seal: '#0044EE',
      linear: {
        bg: [0.9473, 0.9473, 0.9216],
        ink: [0.0052, 0.0080, 0.0160],
        accent: [0.0000, 0.0578, 0.8550],
      },
    },
    dark: {
      bg: '#0B0F17',
      surface: '#131926',
      surface2: '#1D2638',
      ink: '#F2F4F8',
      accent: '#5D92FF',
      accentInk: '#0B0F17',
      seal: '#5D92FF',
      linear: {
        bg: [0.0033, 0.0048, 0.0086],
        ink: [0.8879, 0.9047, 0.9387],
        accent: [0.1095, 0.2874, 1.0000],
      },
    },
  },
  {
    id: 'S10',
    shortName: 'Mono',
    name: 'Gallery Monochrome',
    light: {
      bg: '#F7F6F3',
      surface: '#ECEBE6',
      surface2: '#E0DED7',
      ink: '#111111',
      accent: '#111111',
      accentInk: '#F7F6F3',
      seal: '#111111',
      linear: {
        bg: [0.9301, 0.9216, 0.8963],
        ink: [0.0056, 0.0056, 0.0056],
        accent: [0.0056, 0.0056, 0.0056],
      },
    },
    dark: {
      bg: '#0C0C0C',
      surface: '#151515',
      surface2: '#202020',
      ink: '#F3F2EE',
      accent: '#F3F2EE',
      accentInk: '#0C0C0C',
      seal: '#F3F2EE',
      linear: {
        bg: [0.0037, 0.0037, 0.0037],
        ink: [0.8963, 0.8879, 0.8550],
        accent: [0.8963, 0.8879, 0.8550],
      },
    },
  },
  {
    id: 'S02',
    shortName: 'Botanical',
    name: 'Botanical Signal',
    light: {
      bg: '#F0F8EA',
      surface: '#E2EEDB',
      surface2: '#D0E2C5',
      ink: '#182014',
      accent: '#C64018',
      accentInk: '#F7FBF3',
      seal: '#E4572E',
      linear: {
        bg: [0.8714, 0.9387, 0.8228],
        ink: [0.0091, 0.0144, 0.0070],
        accent: [0.5647, 0.0513, 0.0091],
      },
    },
    dark: {
      bg: '#11160F',
      surface: '#192016',
      surface2: '#232D1F',
      ink: '#ECF4E6',
      accent: '#F0F66E',
      accentInk: '#11160F',
      seal: '#E4572E',
      linear: {
        bg: [0.0056, 0.0080, 0.0048],
        ink: [0.8388, 0.9047, 0.7913],
        accent: [0.8714, 0.9216, 0.1559],
      },
    },
  },
];

const SYSTEM_MAP = new Map<PaletteSystemId, PaletteSystem>(PALETTE_SYSTEMS.map((s) => [s.id, s]));

export function resolvePigment(systemId: string | null | undefined, polarity: PalettePolarity): Pigment {
  const sys = SYSTEM_MAP.get((systemId as PaletteSystemId) ?? 'S01') ?? PALETTE_SYSTEMS[0]!;
  const m = sys[polarity];
  return {
    id: `${sys.id}-${polarity}`,
    systemId: sys.id,
    index: sys.id,
    shortName: sys.shortName,
    name: sys.name,
    polarity,
    hex: {
      bg: m.bg,
      surface: m.surface,
      surface2: m.surface2,
      ink: m.ink,
      muted: m.ink,
      accent: m.accent,
      accentInk: m.accentInk,
      seal: m.seal,
      particle: m.ink,
    },
    linear: m.linear,
  };
}

export function getInitialState(): { systemId: PaletteSystemId; polarity: PalettePolarity } {
  let systemId: PaletteSystemId = 'S01';
  let polarity: PalettePolarity = 'dark';
  try {
    const savedSys = localStorage.getItem('fv_system');
    if (savedSys && SYSTEM_MAP.has(savedSys as PaletteSystemId)) {
      systemId = savedSys as PaletteSystemId;
    }
    const savedTheme = localStorage.getItem('fv_theme');
    if (savedTheme === 'light' || savedTheme === 'dark') {
      polarity = savedTheme;
    } else if (window.matchMedia?.('(prefers-color-scheme: light)').matches) {
      polarity = 'light';
    }
  } catch {
    /* storage unavailable */
  }
  return { systemId, polarity };
}

export function savePaletteState(systemId: PaletteSystemId, polarity: PalettePolarity): void {
  try {
    localStorage.setItem('fv_system', systemId);
    localStorage.setItem('fv_theme', polarity);
  } catch {
    /* storage unavailable */
  }
}

function hexToRgba(hex: string, alpha: number): string {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Applies CSS custom properties for the active dual-mode system across :root synchronously. */
export function applyPigmentVars(p: Pigment): void {
  const root = document.documentElement;
  const isLight = p.polarity === 'light';
  root.dataset.fvSystem = p.systemId;
  root.dataset.fvTheme = p.polarity;
  const s = root.style;
  s.setProperty('color-scheme', p.polarity);
  s.setProperty('--fv-bg', p.hex.bg);
  s.setProperty('--fv-surface', p.hex.surface);
  s.setProperty('--fv-surface-2', p.hex.surface2);
  s.setProperty('--fv-ink', p.hex.ink);
  s.setProperty('--fv-ink-2', hexToRgba(p.hex.ink, 0.78));
  s.setProperty('--fv-ink-3', hexToRgba(p.hex.ink, isLight ? 0.58 : 0.56));
  s.setProperty('--fv-accent', p.hex.accent);
  s.setProperty('--fv-accent-ink', p.hex.accentInk);
  s.setProperty('--fv-seal', p.hex.seal);
  s.setProperty('--fv-line', hexToRgba(p.hex.ink, isLight ? 0.14 : 0.13));
  s.setProperty('--fv-line-strong', hexToRgba(p.hex.ink, isLight ? 0.30 : 0.28));
  s.setProperty('--fv-wash', hexToRgba(p.hex.ink, isLight ? 0.04 : 0.045));
  s.setProperty('--fv-header-bg', hexToRgba(p.hex.bg, 0.88));
  s.setProperty('--fv-spot-color', hexToRgba(p.hex.accent, isLight ? 0.26 : 0.34));
  s.setProperty('--fv-backdrop', hexToRgba(p.hex.bg, isLight ? 0.72 : 0.82));
  s.setProperty('--fv-code-bg', isLight ? p.hex.ink : hexToRgba('#000000', 0.44));
  s.setProperty('--fv-code-ink', isLight ? p.hex.bg : p.hex.ink);
  s.setProperty('--fv-grain-opacity', isLight ? '0.044' : '0.032');
  s.setProperty('--fv-grain-blend', isLight ? 'multiply' : 'screen');
}

/**
 * Tactile circular View Transition ink-ripple expanding from the clicked control.
 * Snap-commits CSS + WebGL2 + 2D canvases synchronously so incoming snapshot is sharp.
 */
export async function applyPigmentWithWipe(
  triggerEl: HTMLElement | null,
  commit: () => void
): Promise<void> {
  const doc = document as Document & {
    startViewTransition?: (cb: () => void) => { ready: Promise<void>; finished: Promise<void> };
  };
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced || typeof doc.startViewTransition !== 'function') {
    commit();
    return;
  }

  const rect = triggerEl?.getBoundingClientRect();
  const x = rect ? rect.left + rect.width * 0.5 : window.innerWidth - 160;
  const y = rect ? rect.top + rect.height * 0.5 : 32;
  const endR = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));

  document.documentElement.classList.add('fv-pigment-wipe');
  try {
    const vt = doc.startViewTransition(() => {
      document.documentElement.classList.add('fv-theme-snap');
      commit();
    });
    await vt.ready;
    const anim = document.documentElement.animate(
      {
        clipPath: [
          `circle(0px at ${x.toFixed(1)}px ${y.toFixed(1)}px)`,
          `circle(${endR.toFixed(1)}px at ${x.toFixed(1)}px ${y.toFixed(1)}px)`,
        ],
      },
      {
        duration: 540,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        pseudoElement: '::view-transition-new(root)',
      }
    );
    await Promise.allSettled([anim.finished, vt.finished]);
  } catch {
    commit();
  } finally {
    document.documentElement.classList.remove('fv-theme-snap', 'fv-pigment-wipe');
  }
}
