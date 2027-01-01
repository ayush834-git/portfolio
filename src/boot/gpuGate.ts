/**
 * Synchronous <5 ms pre-download GPU gate.
 * Runs BEFORE any Three.js / GLB dynamic import so Fast 2D View downloads 0 KB of 3D code or assets.
 */

export type BootMode = '2d' | '3d';
export type BootTier = 'high' | 'medium' | 'low';

export interface BootDecision {
  mode: BootMode;
  tier: BootTier;
  reason: string;
  rendererInfo?: string;
}

export const VIEW_MODE_STORAGE_KEY = 'cabin_view_mode';

const SOFTWARE_GPU_RE = /swiftshader|llvmpipe|software|mesa|microsoft basic render/i;
const INTEGRATED_GPU_RE = /intel.*(uhd|hd graphics|iris)|radeon.*vega/i;
// Handles "Intel Arc 130T", ANGLE's "Intel(R) Arc(TM) 130T GPU", desktop GPUs, and Apple Silicon Macs (M1+)
// while avoiding matching generic iOS/iPadOS "Apple GPU" strings as desktop-high.
const CAPABLE_GPU_RE =
  /arc\s*(?:\(tm\)\s*)?\d+|nvidia|rtx|gtx|quadro|radeon\s+rx|radeon\s+(680m|780m|880m)|apple\s+m[1-9]/i;
const SLOW_CONNECTION_RE = /^(slow-2g|2g|3g)$/i;
const MOBILE_UA_RE = /iphone|ipad|ipod|android|mobile/i;

export interface BootGateOptions {
  search?: string;
  savedMode?: string | null;
  prefersReducedMotion?: boolean;
  saveData?: boolean;
  effectiveType?: string;
  isMobile?: boolean;
  probe?: () => { ok: boolean; rendererInfo: string };
}

/** Synchronous 1x1 WebGL2 probe that releases its context immediately. */
export function probeWebGL2Renderer(): { ok: boolean; rendererInfo: string } {
  if (typeof document === 'undefined') {
    return { ok: false, rendererInfo: '' };
  }
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  let gl: WebGL2RenderingContext | null = null;
  try {
    gl = canvas.getContext('webgl2', {
      failIfMajorPerformanceCaveat: true,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'default',
    });
    if (!gl) return { ok: false, rendererInfo: '' };

    let raw = '';
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (dbg) {
      raw = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) ?? '');
    }
    if (!raw) {
      raw = String(gl.getParameter(gl.RENDERER) ?? '');
    }
    return { ok: true, rendererInfo: raw.toLowerCase() };
  } catch {
    return { ok: false, rendererInfo: '' };
  } finally {
    try {
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {
      // Ignore probe disposal errors
    }
    canvas.width = 0;
    canvas.height = 0;
  }
}

export function getSavedViewMode(): '2d' | '3d' | null {
  if (typeof window === 'undefined') return null;
  try {
    const val = window.localStorage.getItem(VIEW_MODE_STORAGE_KEY);
    return val === '2d' || val === '3d' ? val : null;
  } catch {
    return null;
  }
}

export function saveViewMode(mode: BootMode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore private-mode storage errors
  }
}

interface HardwareProbeResult {
  tier: BootTier;
  reason: string;
  rendererInfo?: string;
}

function isMobileOrTouchDevice(override?: boolean): boolean {
  if (override !== undefined) return override;
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (MOBILE_UA_RE.test(ua)) return true;
  // iPadOS 13+ Safari identifies as Macintosh with multi-touch support.
  if (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1) return true;
  if (typeof window !== 'undefined') {
    const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    if (coarse && window.innerWidth < 1024) return true;
  }
  return false;
}

function classifyHardware(options?: BootGateOptions): HardwareProbeResult {
  const prefersReducedMotion =
    options?.prefersReducedMotion ??
    (typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  if (prefersReducedMotion) {
    return { tier: 'low', reason: 'reduced-motion' };
  }

  const nav =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & {
          connection?: { saveData?: boolean; effectiveType?: string };
        })
      : null;
  const saveData = options?.saveData ?? Boolean(nav?.connection?.saveData === true);
  if (saveData) {
    return { tier: 'low', reason: 'save-data' };
  }

  const effectiveType = (
    options?.effectiveType ??
    nav?.connection?.effectiveType ??
    ''
  )
    .trim()
    .toLowerCase();
  if (SLOW_CONNECTION_RE.test(effectiveType)) {
    return { tier: 'low', reason: 'slow-connection' };
  }

  // Catch phones/tablets before the GPU regex so iOS "Apple GPU" never enters desktop HIGH tier.
  if (isMobileOrTouchDevice(options?.isMobile)) {
    return { tier: 'low', reason: 'mobile-device' };
  }

  const probed = (options?.probe ?? probeWebGL2Renderer)();
  if (!probed.ok) {
    return { tier: 'low', reason: 'no-webgl2' };
  }

  const r = (probed.rendererInfo || '').toLowerCase();
  if (SOFTWARE_GPU_RE.test(r)) {
    return { tier: 'low', reason: 'software-gpu', rendererInfo: r };
  }
  if (INTEGRATED_GPU_RE.test(r)) {
    return { tier: 'medium', reason: 'integrated-gpu', rendererInfo: r };
  }
  if (CAPABLE_GPU_RE.test(r)) {
    return { tier: 'high', reason: 'capable-gpu', rendererInfo: r };
  }

  // Masked / unknown renderer string (e.g. privacy browsers or generic "Apple GPU") -> safe MEDIUM tier.
  return { tier: 'medium', reason: 'masked-safe', rendererInfo: r };
}

export function detectBootMode(options?: BootGateOptions): BootDecision {
  const search =
    options?.search ?? (typeof window !== 'undefined' ? window.location.search : '');
  const params = new URLSearchParams(search);
  const modeParam = params.get('mode')?.trim().toLowerCase();

  // 1. Explicit URL override (highest priority — keeps ?mode=3d showcase links working)
  if (modeParam === '2d') {
    return { mode: '2d', tier: 'low', reason: 'url' };
  }
  if (modeParam === '3d') {
    return { mode: '3d', tier: 'high', reason: 'url' };
  }
  if (modeParam === '3d-medium') {
    return { mode: '3d', tier: 'medium', reason: 'url' };
  }

  // 2. Saved preference
  const savedMode = options?.savedMode !== undefined ? options.savedMode : getSavedViewMode();
  if (savedMode === '2d') {
    return { mode: '2d', tier: 'low', reason: 'saved' };
  }

  const hw = classifyHardware(options);
  if (savedMode === '3d') {
    if (
      hw.reason === 'no-webgl2' ||
      hw.reason === 'software-gpu' ||
      hw.reason === 'reduced-motion' ||
      hw.reason === 'save-data' ||
      hw.reason === 'slow-connection' ||
      hw.reason === 'mobile-device'
    ) {
      return { mode: '2d', ...hw };
    }
    return { mode: '3d', tier: hw.tier, reason: 'saved-3d', rendererInfo: hw.rendererInfo };
  }

  // 3. Option B — 2D-first for every first-time visitor, carrying the detected hardware tier
  //    so opting into 3D Cabin starts at the right quality level with zero wasted 3D download upfront.
  return {
    mode: '2d',
    tier: hw.tier,
    reason: hw.reason === 'capable-gpu' || hw.reason === 'integrated-gpu' || hw.reason === 'masked-safe'
      ? 'default-2d'
      : hw.reason,
    ...(hw.rendererInfo ? { rendererInfo: hw.rendererInfo } : {}),
  };
}
