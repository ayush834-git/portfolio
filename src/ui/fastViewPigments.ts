/**
 * Six curated, sRGB-verified OKLCH pigment palettes (3 Light papers + 3 Rich darks).
 * Synchronizes CSS custom properties, WebGL2 hero linear RGB uniforms, persistent
 * glyph flow-field canvas, circular ASCII portrait, and Bayer halftone proofs.
 */

export type PigmentId =
  | 'washi-cinnabar'
  | 'matcha-cedar'
  | 'linen-forest'
  | 'sumi-vermilion'
  | 'cyanotype-bone'
  | 'cobalt-saffron';

export interface Pigment {
  id: PigmentId;
  index: string;
  shortName: string;
  name: string;
  polarity: 'light' | 'dark';
  hex: {
    bg: string;
    surface: string;
    surface2: string;
    ink: string;
    muted: string;
    accent: string;
    accentInk: string;
    particle: string;
  };
  linear: {
    bg: [number, number, number];
    ink: [number, number, number];
    accent: [number, number, number];
  };
}

export const PIGMENTS: readonly Pigment[] = [
  {
    id: 'washi-cinnabar',
    index: '01',
    shortName: 'Washi',
    name: 'Kyoto Washi & Cinnabar',
    polarity: 'light',
    hex: {
      bg: '#F4F0E6',
      surface: '#EAE4D6',
      surface2: '#DED6C4',
      ink: '#1E1510',
      muted: '#60544C',
      accent: '#BA271E',
      accentInk: '#F8F5EE',
      particle: '#62554C',
    },
    linear: {
      bg: [0.9047, 0.8714, 0.7913],
      ink: [0.0130, 0.0075, 0.0052],
      accent: [0.4910, 0.0203, 0.0130],
    },
  },
  {
    id: 'matcha-cedar',
    index: '02',
    shortName: 'Matcha',
    name: 'Matcha Paper & Cedar',
    polarity: 'light',
    hex: {
      bg: '#E9EFDC',
      surface: '#DCE4CE',
      surface2: '#CDD7BB',
      ink: '#162010',
      muted: '#4D5644',
      accent: '#824421',
      accentInk: '#F0F4E6',
      particle: '#45543C',
    },
    linear: {
      bg: [0.8148, 0.8632, 0.7157],
      ink: [0.0080, 0.0144, 0.0052],
      accent: [0.2232, 0.0578, 0.0152],
    },
  },
  {
    id: 'linen-forest',
    index: '03',
    shortName: 'Linen',
    name: 'Raw Linen & Forest Ink',
    polarity: 'light',
    hex: {
      bg: '#F4EDE0',
      surface: '#EAE0D0',
      surface2: '#DDD1BD',
      ink: '#112416',
      muted: '#495A4B',
      accent: '#2B6842',
      accentInk: '#F7F3EB',
      particle: '#4B5E4C',
    },
    linear: {
      bg: [0.9047, 0.8469, 0.7454],
      ink: [0.0056, 0.0176, 0.0080],
      accent: [0.0242, 0.1384, 0.0545],
    },
  },
  {
    id: 'sumi-vermilion',
    index: '04',
    shortName: 'Sumi',
    name: 'Sumi Obsidian & Vermilion',
    polarity: 'dark',
    hex: {
      bg: '#110E0B',
      surface: '#1C1814',
      surface2: '#27221D',
      ink: '#EBE6DA',
      muted: '#B5AFA4',
      accent: '#F46043',
      accentInk: '#0E0907',
      particle: '#8E867C',
    },
    linear: {
      bg: [0.0056, 0.0044, 0.0033],
      ink: [0.8308, 0.7913, 0.7011],
      accent: [0.9047, 0.1170, 0.0561],
    },
  },
  {
    id: 'cyanotype-bone',
    index: '05',
    shortName: 'Cyanotype',
    name: 'Prussian Cyanotype & Bone',
    polarity: 'dark',
    hex: {
      bg: '#0B233C',
      surface: '#132D49',
      surface2: '#1C3958',
      ink: '#F0ECE0',
      muted: '#A8BCCB',
      accent: '#81CDDD',
      accentInk: '#051628',
      particle: '#7DA5B6',
    },
    linear: {
      bg: [0.0033, 0.0168, 0.0452],
      ink: [0.8714, 0.8388, 0.7454],
      accent: [0.2195, 0.6105, 0.7231],
    },
  },
  {
    id: 'cobalt-saffron',
    index: '06',
    shortName: 'Cobalt',
    name: 'Cobalt Dusk & Saffron',
    polarity: 'dark',
    hex: {
      bg: '#08132F',
      surface: '#111E3E',
      surface2: '#1A294E',
      ink: '#F1EADA',
      muted: '#A9B5C6',
      accent: '#F1BC30',
      accentInk: '#081027',
      particle: '#BBA46C',
    },
    linear: {
      bg: [0.0024, 0.0065, 0.0284],
      ink: [0.8796, 0.8228, 0.7011],
      accent: [0.8796, 0.5029, 0.0296],
    },
  },
];

const PIGMENT_MAP = new Map<PigmentId, Pigment>(PIGMENTS.map((p) => [p.id, p]));

export function getPigment(id: string | null | undefined): Pigment {
  if (id && PIGMENT_MAP.has(id as PigmentId)) {
    return PIGMENT_MAP.get(id as PigmentId)!;
  }
  return PIGMENT_MAP.get('sumi-vermilion')!;
}

export function getInitialPigment(): Pigment {
  try {
    const savedPigment = localStorage.getItem('fv_pigment');
    if (savedPigment && PIGMENT_MAP.has(savedPigment as PigmentId)) {
      return PIGMENT_MAP.get(savedPigment as PigmentId)!;
    }
    const legacy = localStorage.getItem('fv_theme');
    if (legacy === 'light') return PIGMENT_MAP.get('washi-cinnabar')!;
    if (legacy === 'dark') return PIGMENT_MAP.get('sumi-vermilion')!;
    if (window.matchMedia?.('(prefers-color-scheme: light)').matches) {
      return PIGMENT_MAP.get('washi-cinnabar')!;
    }
  } catch {
    /* storage unavailable */
  }
  return PIGMENT_MAP.get('sumi-vermilion')!;
}

export function savePigment(p: Pigment): void {
  try {
    localStorage.setItem('fv_pigment', p.id);
    localStorage.setItem('fv_theme', p.polarity);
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

/** Applies CSS custom properties for one pigment across :root synchronously. */
export function applyPigmentVars(p: Pigment): void {
  const root = document.documentElement;
  const isLight = p.polarity === 'light';
  root.dataset.fvPigment = p.id;
  root.dataset.fvTheme = p.polarity;
  const s = root.style;
  s.setProperty('color-scheme', p.polarity);
  s.setProperty('--fv-bg', p.hex.bg);
  s.setProperty('--fv-surface', p.hex.surface);
  s.setProperty('--fv-surface-2', p.hex.surface2);
  s.setProperty('--fv-ink', p.hex.ink);
  s.setProperty('--fv-ink-2', hexToRgba(p.hex.ink, 0.8));
  s.setProperty('--fv-ink-3', hexToRgba(p.hex.ink, isLight ? 0.62 : 0.6));
  s.setProperty('--fv-muted', p.hex.muted);
  s.setProperty('--fv-accent', p.hex.accent);
  s.setProperty('--fv-accent-ink', p.hex.accentInk);
  s.setProperty('--fv-particle', p.hex.particle);
  s.setProperty('--fv-line', hexToRgba(p.hex.ink, isLight ? 0.12 : 0.11));
  s.setProperty('--fv-line-strong', hexToRgba(p.hex.ink, isLight ? 0.28 : 0.26));
  s.setProperty('--fv-wash', hexToRgba(p.hex.ink, isLight ? 0.04 : 0.045));
  s.setProperty('--fv-header-bg', hexToRgba(p.hex.bg, 0.82));
  s.setProperty('--fv-spot-color', hexToRgba(p.hex.accent, isLight ? 0.26 : 0.34));
  s.setProperty('--fv-backdrop', hexToRgba(p.hex.bg, isLight ? 0.72 : 0.82));
  s.setProperty('--fv-code-bg', isLight ? '#1a1816' : hexToRgba('#000000', 0.42));
  s.setProperty('--fv-code-ink', isLight ? '#f4f0e6' : p.hex.ink);
  s.setProperty('--fv-grain-opacity', isLight ? '0.044' : '0.032');
  s.setProperty('--fv-grain-blend', isLight ? 'multiply' : 'screen');
}

/**
 * Tactile circular View Transition ink-ripple expanding from the clicked pigment dot.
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
        clipPath: [`circle(0px at ${x.toFixed(1)}px ${y.toFixed(1)}px)`, `circle(${endR.toFixed(1)}px at ${x.toFixed(1)}px ${y.toFixed(1)}px)`],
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
