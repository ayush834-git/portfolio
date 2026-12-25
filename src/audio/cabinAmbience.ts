/**
 * Clean optional background <audio> track loader (zero procedural synthesis / zero Web Audio nodes).
 *
 * - Plays ONLY if a real user-supplied audio file exists at `/audio/cabin-ambient.mp3`
 *   (resolved relative to Vite `base: './'` as `./audio/cabin-ambient.mp3`).
 * - Loops smoothly with volume fade-in/out at 0.25 gain.
 * - Auto-ducks smoothly to 0 whenever the 3D Phonograph YouTube player is playing,
 *   and fades back to 0.25 when YouTube pauses/closes (unless the user muted audio).
 */
export type AmbientAvailability = 'pending' | 'yes' | 'no';

const AMBIENT_TRACK_URL = './audio/cabin-ambient.mp3';
const TARGET_VOLUME = 0.25;

export class CabinAmbience {
  private audio: HTMLAudioElement | null = null;
  private availability: AmbientAvailability = 'pending';
  private probePromise: Promise<boolean> | null = null;
  private fadeRafId = 0;

  private started = false;
  private userMuted = false;
  private youtubeActive = false;
  private disposed = false;

  public getAvailability(): AmbientAvailability {
    return this.availability;
  }

  public isMuted(): boolean {
    return this.userMuted;
  }

  public isActive(): boolean {
    return this.started && !this.userMuted && this.availability === 'yes' && Boolean(this.audio && !this.audio.paused);
  }

  public probe(): Promise<boolean> {
    if (this.availability === 'yes') return Promise.resolve(true);
    if (this.availability === 'no') return Promise.resolve(false);
    if (this.probePromise) return this.probePromise;

    this.probePromise = (async () => {
      try {
        const res = await fetch(AMBIENT_TRACK_URL, { method: 'HEAD' });
        const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
        const isRealAudioFile =
          res.ok && !contentType.includes('text/html') && !contentType.includes('application/json');
        this.availability = isRealAudioFile ? 'yes' : 'no';
        return isRealAudioFile;
      } catch {
        this.availability = 'no';
        return false;
      }
    })();

    return this.probePromise;
  }

  private ensureAudioElement(): HTMLAudioElement {
    if (this.audio) return this.audio;
    const el = new Audio(AMBIENT_TRACK_URL);
    el.loop = true;
    el.preload = 'none';
    el.volume = 0;
    el.addEventListener('error', () => {
      // Fallback safely if the file is missing or not decodable audio
      this.availability = 'no';
      this.started = false;
      this.cancelFade();
    });
    this.audio = el;
    return el;
  }

  private cancelFade(): void {
    if (this.fadeRafId) {
      cancelAnimationFrame(this.fadeRafId);
      this.fadeRafId = 0;
    }
  }

  private fadeTo(target: number, durationMs: number, pauseAtZero = false): void {
    const el = this.audio;
    if (!el || this.disposed) return;
    this.cancelFade();

    const startVol = el.volume;
    const clampedTarget = Math.max(0, Math.min(1, target));
    if (Math.abs(clampedTarget - startVol) < 0.002 || durationMs <= 0) {
      el.volume = clampedTarget;
      if (pauseAtZero && clampedTarget === 0) el.pause();
      return;
    }

    const startTime = performance.now();
    const step = (now: number) => {
      if (this.disposed || !this.audio) return;
      const t = Math.min(1, (now - startTime) / durationMs);
      const eased = t * t * (3 - 2 * t);
      this.audio.volume = startVol + (clampedTarget - startVol) * eased;
      if (t < 1) {
        this.fadeRafId = requestAnimationFrame(step);
      } else {
        this.fadeRafId = 0;
        if (pauseAtZero && clampedTarget === 0) {
          this.audio.pause();
        }
      }
    };
    this.fadeRafId = requestAnimationFrame(step);
  }

  /**
   * Starts fading in `/audio/cabin-ambient.mp3` if present.
   * Returns `true` if playback started, or `false` if no valid track exists.
   */
  public playIfAvailable(): boolean {
    if (this.disposed || this.availability !== 'yes') return false;
    this.userMuted = false;
    this.started = true;
    const el = this.ensureAudioElement();
    const playPromise = el.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        this.started = false;
      });
    }
    this.fadeTo(this.youtubeActive ? 0 : TARGET_VOLUME, 1200);
    return true;
  }

  public setYouTubeActive(active: boolean): void {
    if (this.youtubeActive === active) return;
    this.youtubeActive = active;
    if (!this.audio || !this.started) return;
    if (active) {
      this.fadeTo(0, 450);
    } else if (!this.userMuted && this.availability === 'yes') {
      if (this.audio.paused) {
        void this.audio.play().catch(() => {});
      }
      this.fadeTo(TARGET_VOLUME, 900);
    }
  }

  /**
   * Immediately mutes and pauses the background MP3.
   */
  public pauseAndMute(): void {
    this.userMuted = true;
    this.cancelFade();
    if (this.audio) {
      this.audio.volume = 0;
      this.audio.pause();
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.cancelFade();
    if (this.audio) {
      this.audio.pause();
      this.audio.src = '';
      this.audio = null;
    }
  }
}
