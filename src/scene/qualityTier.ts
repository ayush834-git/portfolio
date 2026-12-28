export type QualityTier = 'high' | 'balanced' | 'lite';
export type QualityPreference = 'auto' | QualityTier;

export const QUALITY_STORAGE_KEY = 'cabin_quality_tier';
export const QUALITY_ORDER: readonly QualityTier[] = ['high', 'balanced', 'lite'];
export const QUALITY_PREF_ORDER: readonly QualityPreference[] = ['auto', 'high', 'balanced', 'lite'];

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

const WEAK_SOFTWARE_RE = /swiftshader|llvmpipe|microsoft basic render|software/i;
const WEAK_GPU_RE =
  /intel\s*\(?(?:r\))?\s*hd|uhd\s*graphics\s*6\d\d|mali-g5|mali-g3|adreno\s*(?:tm\s*)?[1-5]\d\d|powervr/i;
const STRONG_GPU_RE =
  /nvidia|geforce|rtx|gtx|radeon\s*rx|apple\s*(?:m[1-9]|gpu)|intel\(r\)\s*arc|arc\(tm\)|iris\s*xe\s*max/i;
const MID_LAPTOP_GPU_RE = /uhd\s*graphics\s*7|iris|radeon\s*(?:tm\s*)?(?:graphics|vega|\d{3}m)/i;

export function detectInitialQualityTier(signals: HardwareSignals): QualityTier {
  if (signals.prefersReducedMotion) return 'lite';
  const info = signals.rendererInfo || '';
  if (WEAK_SOFTWARE_RE.test(info)) return 'lite';
  if (WEAK_GPU_RE.test(info)) return 'lite';
  if (signals.hardwareConcurrency > 0 && signals.hardwareConcurrency <= 4) return 'lite';
  if (typeof signals.deviceMemory === 'number' && signals.deviceMemory > 0 && signals.deviceMemory <= 4) {
    return 'lite';
  }

  if (signals.isCoarsePointer) {
    const lowMem = typeof signals.deviceMemory === 'number' && signals.deviceMemory <= 6;
    return lowMem && !STRONG_GPU_RE.test(info) ? 'lite' : 'balanced';
  }

  if (STRONG_GPU_RE.test(info)) return 'high';
  if (MID_LAPTOP_GPU_RE.test(info)) return 'balanced';
  return 'high';
}

export function getQualityTierConfig(
  tier: QualityTier,
  opts?: { isCoarsePointer?: boolean; viewportWidth?: number; devicePixelRatio?: number }
): QualityTierConfig {
  const isMobile = Boolean(opts?.isCoarsePointer);
  const dpr = opts?.devicePixelRatio ?? 1;
  const vpW = opts?.viewportWidth ?? 1280;
  const physicalW = vpW * dpr;

  if (tier === 'lite') {
    return {
      tier: 'lite',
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
      exposureBoost: 1.12,
    };
  }

  if (tier === 'balanced') {
    return {
      tier: 'balanced',
      useComposer: !isMobile,
      useN8ao: false,
      useBloom: !isMobile,
      maxDpr: 1.0,
      shadowMapEnabled: true,
      shadowMapSize: 1024,
      useContactShadows: false,
      treeRatio: 0.65,
      starCount: 3000,
      enableCirrusAndMeteors: true,
      particleRatio: 0.5,
      enableVolumetrics: true,
      maxAnisotropy: 4,
      exposureBoost: isMobile ? 1.08 : 1.03,
    };
  }

  return {
    tier: 'high',
    useComposer: true,
    useN8ao: false,
    useBloom: true,
    maxDpr: 1.25,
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
  if (tier === 'high') return 'balanced';
  if (tier === 'balanced') return 'lite';
  return null;
}

export function parseQualityParam(raw: string | null | undefined): QualityPreference | null {
  if (!raw) return null;
  const norm = raw.trim().toLowerCase();
  if (norm === 'auto' || norm === 'high' || norm === 'balanced' || norm === 'lite') {
    return norm;
  }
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
 * Rolling 2-second FPS watchdog (auto-downgrade only, never auto-upgrades mid-session).
 * Waits for a 2.5s warmup before measuring, skips hidden tabs & tab-switch frame spikes.
 */
export class QualityWatchdog {
  private readonly warmupSec: number;
  private readonly windowSec: number;
  private readonly thresholdFps: number;
  private readonly requiredWindows: number;

  private elapsedWarmup = 0;
  private windowAccumSec = 0;
  private windowFrames = 0;
  private consecutiveLow = 0;
  private active = true;

  constructor(options?: {
    warmupSec?: number;
    windowSec?: number;
    thresholdFps?: number;
    requiredWindows?: number;
  }) {
    this.warmupSec = options?.warmupSec ?? 2.5;
    this.windowSec = options?.windowSec ?? 2.0;
    this.thresholdFps = options?.thresholdFps ?? 32;
    this.requiredWindows = options?.requiredWindows ?? 2;
  }

  public reset(active = true): void {
    this.elapsedWarmup = 0;
    this.windowAccumSec = 0;
    this.windowFrames = 0;
    this.consecutiveLow = 0;
    this.active = active;
  }

  /** Returns true when FPS stayed below threshold for 2 consecutive 2s windows. */
  public tick(dt: number, isVisible: boolean): boolean {
    if (!this.active || !isVisible) return false;
    // Ignore tab-switch spikes or zero/negative deltas
    if (!Number.isFinite(dt) || dt <= 0 || dt > 0.25) return false;

    if (this.elapsedWarmup < this.warmupSec) {
      this.elapsedWarmup += dt;
      return false;
    }

    this.windowAccumSec += dt;
    this.windowFrames += 1;

    if (this.windowAccumSec < this.windowSec) return false;

    const avgFps = this.windowFrames / this.windowAccumSec;
    this.windowAccumSec = 0;
    this.windowFrames = 0;

    if (avgFps < this.thresholdFps) {
      this.consecutiveLow += 1;
      if (this.consecutiveLow >= this.requiredWindows) {
        this.consecutiveLow = 0;
        return true;
      }
    } else {
      this.consecutiveLow = 0;
    }

    return false;
  }
}

export class QualityController {
  private pref: QualityPreference;
  private tier: QualityTier;
  private config: QualityTierConfig;
  private readonly signals: HardwareSignals;
  private readonly isUrlOverride: boolean;
  private readonly watchdog = new QualityWatchdog();
  private readonly listeners = new Set<(cfg: QualityTierConfig, pref: QualityPreference, reason: 'init' | 'manual' | 'watchdog') => void>();

  constructor() {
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

    this.isUrlOverride = urlPref !== null;
    this.pref = urlPref ?? storedPref ?? 'auto';
    this.tier = this.pref === 'auto' ? detectInitialQualityTier(this.signals) : this.pref;
    this.config = getQualityTierConfig(this.tier, this.signals);
    this.watchdog.reset(this.pref === 'auto' && this.tier !== 'lite');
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
    this.watchdog.reset(nextPref === 'auto' && nextTier !== 'lite');
  }

  public recordFrame(dt: number): void {
    if (this.pref !== 'auto' || this.tier === 'lite') return;
    const visible = typeof document === 'undefined' ? true : document.visibilityState === 'visible';
    if (!this.watchdog.tick(dt, visible)) return;
    const next = stepDownTier(this.tier);
    if (!next) return;
    this.applyTier(next, 'watchdog');
    this.watchdog.reset(next !== 'lite');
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
