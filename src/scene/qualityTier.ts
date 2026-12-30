export type QualityTier = 'high' | 'medium' | 'low';
export type QualityPreference = 'auto' | QualityTier;

export const QUALITY_STORAGE_KEY = 'cabin_quality_tier';
export const QUALITY_ORDER: readonly QualityTier[] = ['high', 'medium', 'low'];
export const QUALITY_PREF_ORDER: readonly QualityPreference[] = ['auto', 'high', 'medium', 'low'];

export interface HardwareSignals {
  prefersReducedMotion: boolean;
  rendererInfo: string;
  hardwareConcurrency: number;
  deviceMemory?: number;
  isCoarsePointer: boolean;
  devicePixelRatio: number;
  viewportWidth: number;
}

export interface QualityTierConfig {
  tier: QualityTier;
  useComposer: boolean;
  useN8ao: boolean;
  useBloom: boolean;
  maxDpr: number;
  shadowMapEnabled: boolean;
  shadowMapSize: number;
  useContactShadows: boolean;
  treeRatio: number;
  starCount: number;
  enableCirrusAndMeteors: boolean;
  particleRatio: number;
  enableVolumetrics: boolean;
  maxAnisotropy: number;
  exposureBoost: number;
}

const WEAK_SOFTWARE_RE = /swiftshader|llvmpipe|microsoft basic render|software|mesa/i;
const WEAK_GPU_RE =
  /intel\s*\(?(?:r\))?\s*hd|uhd\s*graphics\s*6\d\d|mali-g5|mali-g3|adreno\s*(?:tm\s*)?[1-5]\d\d|powervr/i;
const STRONG_GPU_RE =
  /nvidia|geforce|rtx|gtx|quadro|radeon\s*rx|radeon\s*(680m|780m|880m)|apple\s*(?:m[1-9]|gpu)|intel\(r\)\s*arc|arc\s*(?:\(tm\)\s*)?\d+|iris\s*xe\s*max/i;
const MID_LAPTOP_GPU_RE = /intel.*(uhd|hd graphics|iris)|radeon.*(?:vega|graphics|\d{3}m)/i;

export function detectInitialQualityTier(signals: HardwareSignals): QualityTier {
  if (signals.prefersReducedMotion) return 'low';
  const info = signals.rendererInfo || '';
  if (WEAK_SOFTWARE_RE.test(info)) return 'low';
  if (WEAK_GPU_RE.test(info)) return 'low';
  if (signals.hardwareConcurrency > 0 && signals.hardwareConcurrency <= 4) return 'low';
  if (typeof signals.deviceMemory === 'number' && signals.deviceMemory > 0 && signals.deviceMemory <= 4) {
    return 'low';
  }

  if (signals.isCoarsePointer) {
    const lowMem = typeof signals.deviceMemory === 'number' && signals.deviceMemory <= 6;
    return lowMem && !STRONG_GPU_RE.test(info) ? 'low' : 'medium';
  }

  if (STRONG_GPU_RE.test(info)) return 'high';
  if (MID_LAPTOP_GPU_RE.test(info)) return 'medium';
  return 'medium';
}

export function getQualityTierConfig(
  tier: QualityTier,
  opts?: { isCoarsePointer?: boolean; viewportWidth?: number; devicePixelRatio?: number }
): QualityTierConfig {
  const isMobile = Boolean(opts?.isCoarsePointer);
  const dpr = opts?.devicePixelRatio ?? 1;
  const vpW = opts?.viewportWidth ?? 1280;
  const physicalW = vpW * dpr;

  if (tier === 'low') {
    return {
      tier: 'low',
      useComposer: false,
      useN8ao: false,
      useBloom: false,
      maxDpr: isMobile && physicalW > 1080 ? 0.9 : 1.0,
      shadowMapEnabled: false,
      shadowMapSize: 0,
      useContactShadows: true,
      treeRatio: 0.45,
      starCount: 1500,
      enableCirrusAndMeteors: false,
      particleRatio: 0.38,
      enableVolumetrics: false,
      maxAnisotropy: 1,
      exposureBoost: 1.08,
    };
  }

  if (tier === 'medium') {
    return {
      tier: 'medium',
      // Bypass EffectComposer/MSAA completely on integrated GPUs -> native antialias + AgX, >530MB saved.
      useComposer: false,
      useN8ao: false,
      useBloom: false,
      maxDpr: 1.25,
      shadowMapEnabled: true,
      shadowMapSize: 1024,
      useContactShadows: false,
      treeRatio: 0.72,
      starCount: 3000,
      enableCirrusAndMeteors: true,
      particleRatio: 0.58,
      enableVolumetrics: true,
      maxAnisotropy: 4,
      exposureBoost: isMobile ? 1.05 : 1.0,
    };
  }

  return {
    tier: 'high',
    useComposer: true,
    useN8ao: false,
    useBloom: true,
    maxDpr: 1.5,
    shadowMapEnabled: true,
    shadowMapSize: 2048,
    useContactShadows: false,
    treeRatio: 1.0,
    starCount: 5500,
    enableCirrusAndMeteors: true,
    particleRatio: 1.0,
    enableVolumetrics: true,
    maxAnisotropy: 16,
    exposureBoost: 1.0,
  };
}

export function stepDownTier(tier: QualityTier): QualityTier | null {
  if (tier === 'high') return 'medium';
  if (tier === 'medium') return 'low';
  return null;
}

export function parseQualityParam(raw: string | null | undefined): QualityPreference | null {
  if (!raw) return null;
  const norm = raw.trim().toLowerCase();
  if (norm === 'auto' || norm === 'high' || norm === 'medium' || norm === 'low') {
    return norm;
  }
  // Backwards-compatible aliases for old bookmarks / localStorage entries.
  if (norm === 'balanced') return 'medium';
  if (norm === 'lite') return 'low';
  return null;
}

export function probeHardwareSignals(gl?: WebGLRenderingContext | WebGL2RenderingContext | null): HardwareSignals {
  if (typeof window === 'undefined') {
    return {
      prefersReducedMotion: false,
      rendererInfo: '',
      hardwareConcurrency: 8,
      isCoarsePointer: false,
      devicePixelRatio: 1,
      viewportWidth: 1280,
    };
  }

  let rendererInfo = '';
  try {
    let ctx: WebGLRenderingContext | WebGL2RenderingContext | null = gl ?? null;
    if (!ctx) {
      const c = document.createElement('canvas');
      ctx = (c.getContext('webgl2') || c.getContext('webgl')) as WebGLRenderingContext | WebGL2RenderingContext | null;
    }
    if (ctx) {
      const dbg = ctx.getExtension('WEBGL_debug_renderer_info');
      if (dbg) {
        rendererInfo = String(ctx.getParameter(dbg.UNMASKED_RENDERER_WEBGL) ?? '');
      }
      if (!rendererInfo) {
        rendererInfo = String(ctx.getParameter(ctx.RENDERER) ?? '');
      }
    }
  } catch {
    rendererInfo = '';
  }

  const nav = navigator as Navigator & { deviceMemory?: number };
  return {
    prefersReducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    rendererInfo,
    hardwareConcurrency: nav.hardwareConcurrency ?? 4,
    deviceMemory: typeof nav.deviceMemory === 'number' ? nav.deviceMemory : undefined,
    isCoarsePointer:
      window.matchMedia('(hover: none), (pointer: coarse)').matches ||
      (window.innerWidth <= 768 && (nav.maxTouchPoints ?? 0) > 0),
    devicePixelRatio: window.devicePixelRatio || 1,
    viewportWidth: window.innerWidth || 1280,
  };
}

/**
 * Gradual rolling 60-frame FPS governor with 6s cooldown between downgrades.
 * - Never jumps high -> low directly; steps strictly high -> medium -> low.
 * - On medium/low, if < 26 FPS sustains for 4s, surfaces a non-blocking Fast 2D View suggestion.
 */
export class QualityWatchdog {
  private readonly sampleSize: number;
  private readonly cooldownSec: number;
  private readonly downgradeFps: number;
  private readonly suggest2dFps: number;
  private readonly suggest2dHoldSec: number;

  private samples: number[] = [];
  private cooldownLeft = 0;
  private low2dAccumSec = 0;
  private suggested2d = false;
  private active = true;

  constructor(options?: {
    sampleSize?: number;
    cooldownSec?: number;
    downgradeFps?: number;
    suggest2dFps?: number;
    suggest2dHoldSec?: number;
    startCooldown?: boolean;
  }) {
    this.sampleSize = options?.sampleSize ?? 60;
    this.cooldownSec = options?.cooldownSec ?? 6.0;
    this.downgradeFps = options?.downgradeFps ?? 30;
    this.suggest2dFps = options?.suggest2dFps ?? 26;
    this.suggest2dHoldSec = options?.suggest2dHoldSec ?? 4.0;
    this.cooldownLeft = options?.startCooldown === false ? 0 : this.cooldownSec;
  }

  public reset(active = true, startCooldown = true): void {
    this.samples = [];
    this.cooldownLeft = startCooldown ? this.cooldownSec : 0;
    this.low2dAccumSec = 0;
    this.active = active;
  }

  /**
   * Records one rendered frame delta and returns:
   * - 'downgrade' when rolling 60-frame average drops below threshold after cooldown
   * - 'suggest-2d' once when medium/low sustains < 26 FPS for 4s
   * - null otherwise
   */
  public tick(
    dt: number,
    isVisible: boolean,
    currentTier: QualityTier
  ): 'downgrade' | 'suggest-2d' | null {
    if (!this.active || !isVisible) return null;
    if (!Number.isFinite(dt) || dt <= 0 || dt > 0.25) return null;

    if (this.cooldownLeft > 0) {
      this.cooldownLeft = Math.max(0, this.cooldownLeft - dt);
    }

    this.samples.push(dt);
    if (this.samples.length > this.sampleSize) {
      this.samples.shift();
    }

    const totalSec = this.samples.reduce((sum, v) => sum + v, 0);
    const avgFps = totalSec > 0 ? this.samples.length / totalSec : 60;

    // Sustained < 26 FPS check on medium/low -> suggest Fast 2D View once
    if (!this.suggested2d && (currentTier === 'medium' || currentTier === 'low')) {
      if (this.samples.length >= Math.min(20, this.sampleSize) && avgFps < this.suggest2dFps) {
        this.low2dAccumSec += dt;
        if (this.low2dAccumSec >= this.suggest2dHoldSec) {
          this.suggested2d = true;
          return 'suggest-2d';
        }
      } else {
        this.low2dAccumSec = 0;
      }
    }

    if (this.cooldownLeft > 0 || this.samples.length < this.sampleSize) return null;

    if (avgFps < this.downgradeFps && currentTier !== 'low') {
      this.samples = [];
      this.cooldownLeft = this.cooldownSec;
      return 'downgrade';
    }

    return null;
  }
}

export class QualityController {
  private pref: QualityPreference;
  private tier: QualityTier;
  private config: QualityTierConfig;
  private readonly signals: HardwareSignals;
  private readonly isUrlOverride: boolean;
  private readonly watchdog = new QualityWatchdog();
  private readonly listeners = new Set<
    (cfg: QualityTierConfig, pref: QualityPreference, reason: 'init' | 'manual' | 'watchdog') => void
  >();

  constructor(initialTierOverride?: QualityTier) {
    this.signals = probeHardwareSignals();

    const params =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const urlPref = parseQualityParam(params?.get('quality'));
    let storedPref: QualityPreference | null = null;
    if (typeof window !== 'undefined') {
      try {
        storedPref = parseQualityParam(window.localStorage.getItem(QUALITY_STORAGE_KEY));
      } catch {
        storedPref = null;
      }
    }

    this.isUrlOverride = urlPref !== null || initialTierOverride !== undefined;
    this.pref = urlPref ?? storedPref ?? 'auto';
    this.tier =
      urlPref && urlPref !== 'auto'
        ? urlPref
        : initialTierOverride ?? (this.pref === 'auto' ? detectInitialQualityTier(this.signals) : this.pref);
    this.config = getQualityTierConfig(this.tier, this.signals);
    this.watchdog.reset(this.pref === 'auto', true);
    this.syncDom();
  }

  public getPreference(): QualityPreference {
    return this.pref;
  }

  public getTier(): QualityTier {
    return this.tier;
  }

  public getConfig(): QualityTierConfig {
    return this.config;
  }

  public getSignals(): HardwareSignals {
    return this.signals;
  }

  public setPreference(nextPref: QualityPreference): void {
    this.pref = nextPref;
    if (typeof window !== 'undefined' && !this.isUrlOverride) {
      try {
        window.localStorage.setItem(QUALITY_STORAGE_KEY, nextPref);
      } catch {
        // Ignore private-mode storage errors
      }
    }
    const nextTier = nextPref === 'auto' ? detectInitialQualityTier(this.signals) : nextPref;
    this.applyTier(nextTier, 'manual');
    this.watchdog.reset(nextPref === 'auto', true);
  }

  public recordFrame(dt: number): 'downgrade' | 'suggest-2d' | null {
    const visible = typeof document === 'undefined' ? true : document.visibilityState === 'visible';
    const action = this.watchdog.tick(dt, visible, this.tier);
    if (action === 'downgrade' && this.pref === 'auto') {
      const next = stepDownTier(this.tier);
      if (next) {
        this.applyTier(next, 'watchdog');
        this.watchdog.reset(true, true);
        return 'downgrade';
      }
    }
    if (action === 'suggest-2d') {
      return 'suggest-2d';
    }
    return null;
  }

  public refreshViewport(): void {
    if (typeof window === 'undefined') return;
    this.signals.viewportWidth = window.innerWidth || 1280;
    this.signals.devicePixelRatio = window.devicePixelRatio || 1;
    this.config = getQualityTierConfig(this.tier, this.signals);
  }

  public subscribe(
    listener: (cfg: QualityTierConfig, pref: QualityPreference, reason: 'init' | 'manual' | 'watchdog') => void
  ): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private applyTier(nextTier: QualityTier, reason: 'init' | 'manual' | 'watchdog'): void {
    this.tier = nextTier;
    this.config = getQualityTierConfig(nextTier, this.signals);
    this.syncDom();
    for (const fn of this.listeners) {
      fn(this.config, this.pref, reason);
    }
  }

  private syncDom(): void {
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.quality = this.tier;
      document.documentElement.dataset.qualityPref = this.pref;
    }
  }
}
