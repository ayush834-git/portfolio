/**
 * Surface-aware velocity-driven footstep foley player (zero procedural synthesis / zero Web Audio nodes).
 *
 * - Exterior dirt / wet gravel / stone (t < 0.24 or 0.855 <= t < 0.91): ./audio/footsteps/dirt-{1..3}.mp3
 * - Porch & cabin hardwood floorboards (0.24 <= t < 0.855):           ./audio/footsteps/wood-{1..3}.mp3
 * - Watchtower wooden stair climb (0.91 <= t < 0.96):                 ./audio/footsteps/stair-{1..3}.mp3
 * - Triggers strictly from active scroll/camera movement velocity; stops instantly when stationary.
 * - Subtle pitch (0.94..1.06) and gain (+/-12%) randomization per step so strides feel organic.
 */
export type FootstepSurface = 'dirt' | 'wood' | 'stair';

const SURFACE_URLS: Record<FootstepSurface, readonly string[]> = {
  dirt: [
    './audio/footsteps/dirt-1.mp3',
    './audio/footsteps/dirt-2.mp3',
    './audio/footsteps/dirt-3.mp3',
  ],
  wood: [
    './audio/footsteps/wood-1.mp3',
    './audio/footsteps/wood-2.mp3',
    './audio/footsteps/wood-3.mp3',
  ],
  stair: [
    './audio/footsteps/stair-1.mp3',
    './audio/footsteps/stair-2.mp3',
    './audio/footsteps/stair-3.mp3',
  ],
};

const BASE_STEP_GAIN = 0.38;

export function getFootstepSurface(t: number): FootstepSurface {
  if (t >= 0.892 && t < 0.968) return 'stair';
  if (t >= 0.24 && t < 0.855) return 'wood';
  return 'dirt';
}

export class SurfaceFootsteps {
  private readonly pools: Record<FootstepSurface, HTMLAudioElement[]> = {
    dirt: [],
    wood: [],
    stair: [],
  };
  private enabled = false;
  private loaded = false;
  private tabHidden = false;
  private lastProgress = 0;
  private lastTimeMs = 0;
  private distAccum = 0;
  private lastIdx = -1;
  private disposed = false;

  private readonly onVisibilityChange = () => {
    this.tabHidden = document.hidden;
    if (this.tabHidden) this.silenceAll();
  };

  constructor() {
    if (typeof document !== 'undefined') {
      this.tabHidden = document.hidden;
      document.addEventListener('visibilitychange', this.onVisibilityChange);
    }
  }

  private ensureLoaded(): void {
    if (this.loaded || this.disposed) return;
    this.loaded = true;
    // 2 overlapping voices per clip so rapid hollow-wood stair steps never clip previous echo tails
    (Object.keys(SURFACE_URLS) as FootstepSurface[]).forEach((surface) => {
      for (const url of SURFACE_URLS[surface]) {
        for (let v = 0; v < 2; v++) {
          const el = new Audio(url);
          el.preload = 'auto';
          el.volume = 0;
          this.pools[surface].push(el);
        }
      }
    });
  }

  public setEnabled(next: boolean): void {
    if (this.disposed) return;
    this.enabled = next;
    if (next) {
      this.ensureLoaded();
    } else {
      this.silenceAll();
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  private silenceAll(): void {
    this.distAccum = 0;
    for (const surface of Object.keys(this.pools) as FootstepSurface[]) {
      for (const el of this.pools[surface]) {
        el.pause();
        el.currentTime = 0;
      }
    }
  }

  private playStep(surface: FootstepSurface, speedNorm: number): void {
    const pool = this.pools[surface];
    if (!pool.length) return;
    let idx = Math.floor(Math.random() * pool.length);
    if (pool.length > 1 && idx === this.lastIdx) {
      idx = (idx + 1) % pool.length;
    }
    this.lastIdx = idx;

    const el = pool[idx]!;
    const pitch = 0.94 + Math.random() * 0.12;
    const gainJit = 0.88 + Math.random() * 0.24;
    // stair-*.mp3 peaks at -8.5 dB (6.6 dB quieter than ambience), so scale it higher cleanly
    const surfaceScale = surface === 'stair' ? 1.85 : surface === 'wood' ? 1.24 : 1.2;
    const vol = Math.max(0.12, Math.min(0.78, BASE_STEP_GAIN * gainJit * surfaceScale * (0.76 + speedNorm * 0.30)));

    try {
      el.currentTime = 0;
      el.playbackRate = pitch;
      el.preservesPitch = false;
      el.volume = vol;
      void el.play().catch(() => {});
    } catch {
      // Ignore autoplay errors before user gesture
    }
  }

  /** Called each animation frame with normalized scroll progress [0..1]. */
  public updateProgress(t: number): void {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (this.lastTimeMs === 0) {
      this.lastTimeMs = now;
      this.lastProgress = t;
      return;
    }
    const dt = Math.min(0.08, Math.max(0.001, (now - this.lastTimeMs) / 1000));
    this.lastTimeMs = now;

    const deltaP = Math.abs(t - this.lastProgress);
    this.lastProgress = t;

    if (!this.enabled || this.tabHidden || this.disposed) {
      this.distAccum = 0;
      return;
    }

    // Ignore stationary jitter or instant nav-jump spikes (> 0.10 per frame)
    if (deltaP < 0.00006 || deltaP > 0.1) {
      if (deltaP < 0.00006) this.distAccum *= 0.88;
      return;
    }

    // Skip footsteps on upper balcony sky tilt (t >= 0.968)
    if (t >= 0.968) {
      this.distAccum = 0;
      return;
    }

    this.ensureLoaded();
    const speed = deltaP / dt; // progress units per second
    const speedNorm = Math.max(0, Math.min(1, speed / 0.08));
    // Stride cadence tuned per surface (~12 audible deliberate steps climbing watchtower stairs!)
    const surface = getFootstepSurface(t);
    const strideThreshold = surface === 'stair' ? 0.0062 : 0.015;

    this.distAccum += deltaP;
    if (this.distAccum >= strideThreshold) {
      this.distAccum = 0;
      this.playStep(surface, speedNorm);
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.silenceAll();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibilityChange);
    }
    for (const surface of Object.keys(this.pools) as FootstepSurface[]) {
      for (const el of this.pools[surface]) {
        el.src = '';
      }
      this.pools[surface].length = 0;
    }
  }
}
