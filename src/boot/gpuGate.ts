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
// Handles both "Intel Arc 130T" and ANGLE's "Intel(R) Arc(TM) 130T GPU" strings.
const CAPABLE_GPU_RE =
  /arc\s*(?:\(tm\)\s*)?\d+|nvidia|rtx|gtx|quadro|radeon\s+rx|radeon\s+(680m|780m|880m)|apple/i;

export interface BootGateOptions {
  search?: string;
  savedMode?: string | null;
  prefersReducedMotion?: boolean;
  saveData?: boolean;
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

export function detectBootMode(options?: BootGateOptions): BootDecision {
  const search =
    options?.search ?? (typeof window !== 'undefined' ? window.location.search : '');
  const params = new URLSearchParams(search);
  const modeParam = params.get('mode')?.trim().toLowerCase();

  // 1. Explicit URL override (highest priority)
  if (modeParam === '2d') {
    return { mode: '2d', tier: 'low', reason: 'url' };
  }
  if (modeParam === '3d') {
    return { mode: '3d', tier: 'high', reason: 'url' };
  }
  if (modeParam === '3d-medium') {
    return { mode: '3d', tier: 'medium', reason: 'url' };
  }

  // 2. Saved preference ('2d' short-circuits before probing)
  const savedMode = options?.savedMode !== undefined ? options.savedMode : getSavedViewMode();
  if (savedMode === '2d') {
    return { mode: '2d', tier: 'low', reason: 'saved' };
  }

  // 3. Accessibility & Data Saver
  const prefersReducedMotion =
    options?.prefersReducedMotion ??
    (typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  if (prefersReducedMotion) {
    return { mode: '2d', tier: 'low', reason: 'reduced-motion' };
  }

  const nav =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & { connection?: { saveData?: boolean } })
      : null;
  const saveData = options?.saveData ?? Boolean(nav?.connection?.saveData === true);
  if (saveData) {
    return { mode: '2d', tier: 'low', reason: 'save-data' };
  }

  // 4. Synchronous WebGL2 probe
  const probed = (options?.probe ?? probeWebGL2Renderer)();
  if (!probed.ok) {
    return { mode: '2d', tier: 'low', reason: 'no-webgl2' };
  }

  const r = (probed.rendererInfo || '').toLowerCase();
  if (SOFTWARE_GPU_RE.test(r)) {
    return { mode: '2d', tier: 'low', reason: 'software-gpu', rendererInfo: r };
  }
  if (INTEGRATED_GPU_RE.test(r)) {
    return { mode: '3d', tier: 'medium', reason: 'integrated-gpu', rendererInfo: r };
  }
  if (CAPABLE_GPU_RE.test(r)) {
    return { mode: '3d', tier: 'high', reason: 'capable-gpu', rendererInfo: r };
  }

  // Masked / unknown renderer string (e.g. privacy browsers) -> safe 60 FPS MEDIUM tier
  return { mode: '3d', tier: 'medium', reason: 'masked-safe', rendererInfo: r };
}
