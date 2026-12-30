/**
 * Dual-track CC0 ambient <audio> loader & crossfader (zero procedural synthesis / zero Web Audio nodes).
 *
 * - Phase 1 Exterior Approach & Porch (t < 0.34):   ./audio/night-forest-ambience.mp3 (0.28)
 * - Phase 2 Cabin Interior (0.34 <= t < 0.855):     ./audio/hearth-crackle.mp3 (0.35)
 * - Phase 3 Trail & Watchtower Climb (t >= 0.855):  ./audio/night-forest-ambience.mp3 (0.28 -> 0.35 wind lift on tower deck)
 * - Smoothly crossfades by scroll progress, capped at 0.35 max gain.
 * - Auto-pauses when document.hidden, resumes when visible (if unmuted).
 * - Auto-ducks smoothly to 0 whenever the Hearth Phonograph YouTube player is active.
 * - Gracefully reports unavailable when either file is absent (zero console errors).
 */
export type AmbientAvailability = 'pending' | 'yes' | 'no';

const EXTERIOR_URL = './audio/night-forest-ambience.mp3';
const INTERIOR_URL = './audio/hearth-crackle.mp3';
const MAX_GAIN = 0.35;
const EXTERIOR_BASE_GAIN = 0.28;

function getAudioPhase(t: number): 'exterior' | 'interior' | 'tower' {
  if (t >= 0.34 && t < 0.855) return 'interior';
  if (t >= 0.935) return 'tower';
  return 'exterior';
}

export class CabinAmbience {
  private extAudio: HTMLAudioElement | null = null;
  private intAudio: HTMLAudioElement | null = null;
  private hasExt = false;
  private hasInt = false;
  private availability: AmbientAvailability = 'pending';
  private probePromise: Promise<boolean> | null = null;

  private started = false;
  private userMuted = false;
  private youtubeActive = false;
  private tabHidden = false;
  private currentProgress = 0;
  private disposed = false;

  private curExtGain = 0;
  private curIntGain = 0;
  private rafId = 0;
  private lastTick = 0;

  private readonly onVisibilityChange = () => {
    this.tabHidden = document.hidden;
    if (!this.started || this.userMuted) return;
    if (this.tabHidden) {
      this.extAudio?.pause();
      this.intAudio?.pause();
    } else if (!this.youtubeActive) {
      this.ensurePlaybackForAvailable();
      this.startFadeLoop();
    }
  };

  constructor() {
    if (typeof document !== 'undefined') {
      this.tabHidden = document.hidden;
      document.addEventListener('visibilitychange', this.onVisibilityChange);
    }
  }

  public getAvailability(): AmbientAvailability {
    return this.availability;
  }

  public isMuted(): boolean {
    return this.userMuted;
  }

  public isActive(): boolean {
    if (!this.started || this.userMuted || this.availability !== 'yes') return false;
    return Boolean((this.extAudio && !this.extAudio.paused) || (this.intAudio && !this.intAudio.paused));
  }

  private async headCheckAudio(url: string): Promise<boolean> {
    try {
      const res = await fetch(url, { method: 'HEAD' });
      const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
      return res.ok && !contentType.includes('text/html') && !contentType.includes('application/json');
    } catch {
      return false;
    }
  }

  public probe(): Promise<boolean> {
    if (this.availability === 'yes') return Promise.resolve(true);
    if (this.availability === 'no') return Promise.resolve(false);
    if (this.probePromise) return this.probePromise;

    this.probePromise = (async () => {
      const [extOk, intOk] = await Promise.all([
        this.headCheckAudio(EXTERIOR_URL),
        this.headCheckAudio(INTERIOR_URL),
      ]);
      this.hasExt = extOk;
      this.hasInt = intOk;
      this.availability = extOk || intOk ? 'yes' : 'no';
      return this.availability === 'yes';
    })();

    return this.probePromise;
  }

  private createTrack(url: string, onFail: () => void): HTMLAudioElement {
    const el = new Audio(url);
    el.loop = true;
    el.preload = 'none';
    el.volume = 0;
    el.addEventListener('error', onFail);
    return el;
  }

  private ensureAudioElements(): void {
    if (this.hasExt && !this.extAudio) {
      this.extAudio = this.createTrack(EXTERIOR_URL, () => {
        this.hasExt = false;
        if (!this.hasInt) this.availability = 'no';
      });
    }
    if (this.hasInt && !this.intAudio) {
      this.intAudio = this.createTrack(INTERIOR_URL, () => {
        this.hasInt = false;
        if (!this.hasExt) this.availability = 'no';
      });
    }
  }

  private ensurePlaybackForAvailable(): void {
    this.ensureAudioElements();
    if (this.extAudio && this.extAudio.paused) {
      void this.extAudio.play().catch(() => {});
    }
    if (this.intAudio && this.intAudio.paused) {
      void this.intAudio.play().catch(() => {});
    }
  }

  private getTargets(): { ext: number; int: number } {
    if (!this.started || this.userMuted || this.youtubeActive || this.tabHidden || this.availability !== 'yes') {
      return { ext: 0, int: 0 };
    }
    const phase = getAudioPhase(this.currentProgress);
    const towerLift = phase === 'tower' ? MAX_GAIN : EXTERIOR_BASE_GAIN;
    if (this.hasExt && this.hasInt) {
      return phase === 'interior' ? { ext: 0, int: MAX_GAIN } : { ext: towerLift, int: 0 };
    }
    if (this.hasExt) return { ext: towerLift, int: 0 };
    if (this.hasInt) return { ext: 0, int: MAX_GAIN };
    return { ext: 0, int: 0 };
  }

  private stopFadeLoop(): void {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  private startFadeLoop(): void {
    if (this.rafId || this.disposed) return;
    this.lastTick = performance.now();
    const tick = (now: number) => {
      if (this.disposed) return;
      const dt = Math.min(0.08, Math.max(0.001, (now - this.lastTick) / 1000));
      this.lastTick = now;

      const targets = this.getTargets();
      const rate = 1 - Math.exp(-3.2 * dt);
      this.curExtGain += (targets.ext - this.curExtGain) * rate;
      this.curIntGain += (targets.int - this.curIntGain) * rate;

      if (Math.abs(targets.ext - this.curExtGain) < 0.002) this.curExtGain = targets.ext;
      if (Math.abs(targets.int - this.curIntGain) < 0.002) this.curIntGain = targets.int;

      if (this.extAudio) {
        this.extAudio.volume = Math.max(0, Math.min(MAX_GAIN, this.curExtGain));
        if (this.curExtGain === 0 && targets.ext === 0 && !this.extAudio.paused && (this.userMuted || this.youtubeActive)) {
          this.extAudio.pause();
        }
      }
      if (this.intAudio) {
        this.intAudio.volume = Math.max(0, Math.min(MAX_GAIN, this.curIntGain));
        if (this.curIntGain === 0 && targets.int === 0 && !this.intAudio.paused && (this.userMuted || this.youtubeActive)) {
          this.intAudio.pause();
        }
      }

      const settled =
        Math.abs(targets.ext - this.curExtGain) < 0.002 &&
        Math.abs(targets.int - this.curIntGain) < 0.002;
      if (settled) {
        this.rafId = 0;
      } else {
        this.rafId = requestAnimationFrame(tick);
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public updateProgress(t: number): void {
    const prevPhase = getAudioPhase(this.currentProgress);
    this.currentProgress = Number.isFinite(t) ? Math.max(0, Math.min(1, t)) : 0;
    const nextPhase = getAudioPhase(this.currentProgress);
    if (prevPhase !== nextPhase && this.started && !this.userMuted && !this.youtubeActive && !this.tabHidden) {
      this.ensurePlaybackForAvailable();
      this.startFadeLoop();
    }
  }

  /**
   * Starts fading in the active zone's ambient loop if available.
   * Returns `true` if playback started, or `false` if neither MP3 is present.
   */
  public playIfAvailable(): boolean {
    if (this.disposed || this.availability !== 'yes') return false;
    this.userMuted = false;
    this.started = true;
    if (!this.tabHidden && !this.youtubeActive) {
      this.ensurePlaybackForAvailable();
    }
    this.startFadeLoop();
    return true;
  }

  public setYouTubeActive(active: boolean): void {
    if (this.youtubeActive === active) return;
    this.youtubeActive = active;
    if (!this.started) return;
    if (!active && !this.userMuted && !this.tabHidden && this.availability === 'yes') {
      this.ensurePlaybackForAvailable();
    }
    this.startFadeLoop();
  }

  public pauseAndMute(): void {
    this.userMuted = true;
    this.stopFadeLoop();
    this.curExtGain = 0;
    this.curIntGain = 0;
    if (this.extAudio) {
      this.extAudio.volume = 0;
      this.extAudio.pause();
    }
    if (this.intAudio) {
      this.intAudio.volume = 0;
      this.intAudio.pause();
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.stopFadeLoop();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibilityChange);
    }
    if (this.extAudio) {
      this.extAudio.pause();
      this.extAudio.src = '';
      this.extAudio = null;
    }
    if (this.intAudio) {
      this.intAudio.pause();
      this.intAudio.src = '';
      this.intAudio = null;
    }
  }
}
