import { PHONOGRAPH_TRACKS, type MusicTrack } from '../config/music.ts';
import type { PhonographPlaybackState } from '../scene/phonograph.ts';

interface YTPlayerInstance {
  playVideo: () => void;
  pauseVideo: () => void;
  loadVideoById: (id: string) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  setSize?: (width: number, height: number) => void;
  destroy: () => void;
}

interface YTGlobal {
  Player: new (
    el: HTMLElement | string,
    opts: {
      width: number;
      height: number;
      videoId: string;
      playerVars: Record<string, string | number>;
      events: {
        onReady?: () => void;
        onStateChange?: (e: { data: number }) => void;
        onAutoplayBlocked?: () => void;
        onError?: (e: { data: number }) => void;
      };
    }
  ) => YTPlayerInstance;
}

declare global {
  interface Window {
    YT?: YTGlobal;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<YTGlobal | null> | null = null;

function loadYouTubeIframeApi(): Promise<YTGlobal | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<YTGlobal | null>((resolve) => {
    const prevReady = window.onYouTubeIframeAPIReady;
    const timeout = window.setTimeout(() => resolve(window.YT ?? null), 8000);
    window.onYouTubeIframeAPIReady = () => {
      window.clearTimeout(timeout);
      prevReady?.();
      resolve(window.YT ?? null);
    };
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.async = true;
    script.onerror = () => {
      window.clearTimeout(timeout);
      resolve(null);
    };
    document.head.appendChild(script);
  });

  return ytApiPromise;
}

/**
 * Compliant YouTube IFrame "Now Playing" Glass Sleeve Player:
 * - Lazy loads youtube.com/iframe_api strictly on first user click (never on page load).
 * - Unobstructed real 260x200px iframe (>= 200x200 YouTube minimum on both axes).
 * - Never hides iframe with opacity:0 / display:none / 1x1 while playing; closing pauses immediately.
 * - Valid playerVars only (enablejsapi, playsinline, controls, fs:0, rel:0, origin).
 */
export class PhonographPlayer {
  private readonly root: HTMLElement;
  private readonly titleEl: HTMLElement;
  private readonly artistEl: HTMLElement;
  private readonly hintEl: HTMLElement;
  private readonly embedHost: HTMLElement;
  private readonly tracks: readonly MusicTrack[];
  private readonly onStatusChange?: (playing: boolean, open: boolean) => void;

  private trackIndex = 0;
  private isOpen = false;
  private isPlaying = false;
  private ready = false;
  private loading = false;
  private consecutiveErrors = 0;
  private player: YTPlayerInstance | null = null;
  private wantsPlay = false;

  constructor(onStatusChange?: (playing: boolean, open: boolean) => void) {
    this.tracks = PHONOGRAPH_TRACKS;
    this.onStatusChange = onStatusChange;

    this.root = document.createElement('aside');
    this.root.className = 'phonograph-sleeve liquid-glass-card';
    this.root.id = 'phonograph-sleeve';
    this.root.setAttribute('aria-label', 'Phonograph music player');
    this.root.hidden = true;

    this.root.innerHTML = `
      <div class="sleeve-header">
        <div class="sleeve-meta">
          <span class="sleeve-eyebrow">
            <span class="sleeve-dot" aria-hidden="true"></span>
            NOW PLAYING
          </span>
          <span class="sleeve-title" id="sleeve-title"></span>
          <span class="sleeve-artist" id="sleeve-artist"></span>
        </div>
        <div class="sleeve-controls">
          <button type="button" class="sleeve-btn" id="sleeve-prev" aria-label="Previous track" title="Previous track">‹</button>
          <button type="button" class="sleeve-btn" id="sleeve-next" aria-label="Next track" title="Next track">›</button>
          <button type="button" class="sleeve-btn sleeve-close" id="sleeve-close" aria-label="Pause and close player" title="Pause and close">×</button>
        </div>
      </div>
      <div class="sleeve-hint" id="sleeve-hint" hidden></div>
      <div class="sleeve-frame-wrap">
        <div id="yt-phonograph-host" class="yt-embed-host"></div>
      </div>
    `;

    document.body.appendChild(this.root);
    this.titleEl = this.root.querySelector('#sleeve-title')!;
    this.artistEl = this.root.querySelector('#sleeve-artist')!;
    this.hintEl = this.root.querySelector('#sleeve-hint')!;
    this.embedHost = this.root.querySelector('#yt-phonograph-host')!;

    this.root.querySelector('#sleeve-prev')?.addEventListener('click', () => this.stepTrack(-1));
    this.root.querySelector('#sleeve-next')?.addEventListener('click', () => this.stepTrack(1));
    this.root.querySelector('#sleeve-close')?.addEventListener('click', () => this.closeAndPause());

    this.syncTrackLabels();
  }

  public isPlayingNow(): boolean {
    return this.isPlaying;
  }

  public isOpenNow(): boolean {
    return this.isOpen;
  }

  public getPlaybackState(): PhonographPlaybackState {
    if (!this.isPlaying || !this.player || !this.ready) {
      return { playing: this.isPlaying, progress: 0 };
    }
    try {
      const dur = this.player.getDuration();
      const cur = this.player.getCurrentTime();
      if (Number.isFinite(dur) && dur > 0 && Number.isFinite(cur)) {
        return { playing: true, progress: Math.max(0, Math.min(1, cur / dur)) };
      }
    } catch {
      // Ignore transient API access before metadata settles
    }
    return { playing: true, progress: 0.2 };
  }

  public toggleFromGlobalSound(): void {
    if (this.isOpen && this.isPlaying) {
      this.closeAndPause();
    } else if (this.isOpen && !this.isPlaying) {
      this.wantsPlay = true;
      if (this.ready && this.player) {
        try {
          this.player.playVideo();
        } catch {
          this.setHint('Tap play inside the record card');
        }
      } else {
        void this.ensurePlayerLoaded();
      }
    } else {
      this.openAndPlay();
    }
  }

  public openAndPlay(): void {
    this.isOpen = true;
    this.wantsPlay = true;
    this.root.hidden = false;
    this.setHint('');
    this.notify();

    if (this.ready && this.player) {
      this.syncEmbedDimensions();
      try {
        this.player.playVideo();
      } catch {
        this.setHint('Tap play inside the record card');
      }
    } else {
      void this.ensurePlayerLoaded();
    }
  }

  private syncEmbedDimensions(): void {
    const wrap = this.root.querySelector<HTMLElement>('.sleeve-frame-wrap');
    const iframe = this.root.querySelector<HTMLIFrameElement>('iframe');
    const targetW = Math.max(240, Math.round(wrap?.clientWidth || 260));
    if (iframe) {
      iframe.setAttribute('width', String(targetW));
      iframe.setAttribute('height', '200');
      iframe.style.width = '100%';
      iframe.style.height = '200px';
      iframe.style.minWidth = '240px';
      iframe.style.display = 'block';
    }
    try {
      this.player?.setSize?.(targetW, 200);
    } catch {
      // Ignore
    }
  }

  public closeAndPause(): void {
    this.wantsPlay = false;
    this.isPlaying = false;
    this.isOpen = false;
    try {
      this.player?.pauseVideo();
    } catch {
      // Ignore
    }
    this.root.hidden = true;
    this.root.classList.remove('is-playing');
    this.setHint('');
    this.notify();
  }

  private stepTrack(delta: number): void {
    if (this.tracks.length === 0) return;
    this.trackIndex = (this.trackIndex + delta + this.tracks.length) % this.tracks.length;
    this.consecutiveErrors = 0;
    this.syncTrackLabels();
    this.setHint('');
    const track = this.tracks[this.trackIndex]!;
    if (this.ready && this.player) {
      try {
        this.player.loadVideoById(track.youtubeId);
        this.wantsPlay = true;
      } catch {
        this.setHint('Tap play inside the record card');
      }
    } else if (this.isOpen) {
      void this.ensurePlayerLoaded();
    }
  }

  private syncTrackLabels(): void {
    const t = this.tracks[this.trackIndex];
    if (!t) return;
    this.titleEl.textContent = t.title;
    this.artistEl.textContent = t.artist;
  }

  private setHint(message: string): void {
    this.hintEl.textContent = message;
    this.hintEl.hidden = !message;
  }

  private notify(): void {
    this.root.classList.toggle('is-playing', this.isPlaying);
    this.onStatusChange?.(this.isPlaying, this.isOpen);
  }

  private async ensurePlayerLoaded(): Promise<void> {
    if (this.ready || this.loading) return;
    this.loading = true;
    this.setHint('Loading turntable stream...');
    const YT = await loadYouTubeIframeApi();
    if (!YT?.Player) {
      this.loading = false;
      this.setHint('Unable to load YouTube player');
      return;
    }

    const track = this.tracks[this.trackIndex];
    if (!track) {
      this.loading = false;
      return;
    }

    // Create real unobstructed 260x200px embed (>= 200x200px YouTube minimum on both axes)
    this.player = new YT.Player(this.embedHost, {
      width: 260,
      height: 200,
      videoId: track.youtubeId,
      playerVars: {
        enablejsapi: 1,
        playsinline: 1,
        controls: 1,
        fs: 0,
        rel: 0,
        origin: window.location.origin,
      },
      events: {
        onReady: () => {
          this.ready = true;
          this.loading = false;
          this.setHint('');
          this.syncEmbedDimensions();
          if (this.wantsPlay && this.isOpen) {
            try {
              this.player?.playVideo();
            } catch {
              this.setHint('Tap play inside the record card');
            }
          }
        },
        onStateChange: (e) => {
          // 1 = PLAYING, 2 = PAUSED, 0 = ENDED
          if (e.data === 1) {
            this.isPlaying = true;
            this.consecutiveErrors = 0;
            this.setHint('');
            this.notify();
          } else if (e.data === 2) {
            this.isPlaying = false;
            this.notify();
          } else if (e.data === 0) {
            this.isPlaying = false;
            this.notify();
            this.stepTrack(1);
          }
        },
        onAutoplayBlocked: () => {
          this.isPlaying = false;
          this.setHint('Tap play inside the record card');
          this.notify();
        },
        onError: (e) => {
          // 101 / 150 / 153 = embedding restricted / origin error
          this.isPlaying = false;
          this.consecutiveErrors += 1;
          if (
            (e.data === 101 || e.data === 150 || e.data === 153) &&
            this.consecutiveErrors < this.tracks.length
          ) {
            this.setHint('Skipping restricted track...');
            window.setTimeout(() => this.stepTrack(1), 650);
          } else {
            this.setHint('Tap play inside the record card');
          }
          this.notify();
        },
      },
    });
  }

  public dispose(): void {
    try {
      this.player?.destroy();
    } catch {
      // Ignore
    }
    this.player = null;
    this.root.remove();
  }
}
