export interface PreloaderCallbacks {
  onEnter?: (audioPreferred: boolean) => void;
  onFast2D?: () => void;
}

declare global {
  interface Window {
    __cabinAudioPreferred?: boolean;
  }
}

export function getDiegeticLoadLine(pct: number): string {
  if (pct >= 100) return 'Cabin ready';
  if (pct >= 75) return 'Stoking the hearth…';
  if (pct >= 35) return 'Lighting the lantern…';
  return 'Listening to the pines…';
}

/**
 * Pure CSS-composited preloader curtain ("Swinging Brass Lantern + Rising Embers SVG").
 * Zero JS rAF loops — all animation runs strictly via CSS transform/opacity @keyframes.
 */
export class Preloader {
  private readonly root: HTMLElement | null;
  private readonly countEl: HTMLElement | null;
  private readonly barEl: HTMLElement | null;
  private readonly trackEl: HTMLElement | null;
  private readonly logEl: HTMLElement | null;
  private readonly brandEl: HTMLElement | null;
  private readonly enterActionsEl: HTMLElement | null;
  private readonly enterBtn: HTMLButtonElement | null;
  private readonly enterMutedBtn: HTMLButtonElement | null;
  private readonly fast2dBtn: HTMLButtonElement | null;
  private readonly defaultFast2dText: string;
  private readonly cb: PreloaderCallbacks;
  private slowTimer = 0;
  private dismissed = false;

  constructor(ownerName: string, cb: PreloaderCallbacks = {}) {
    this.cb = cb;
    this.root = document.getElementById('preloader');
    this.countEl = document.getElementById('preloader-count');
    this.barEl = document.getElementById('preloader-bar');
    this.trackEl = document.getElementById('preloader-track');
    this.logEl = document.getElementById('preloader-log');
    this.brandEl = document.getElementById('preloader-brand');
    this.enterActionsEl = document.getElementById('preloader-enter-actions');
    this.enterBtn = document.getElementById('preloader-enter-btn') as HTMLButtonElement | null;
    this.enterMutedBtn = document.getElementById('preloader-enter-muted') as HTMLButtonElement | null;
    this.fast2dBtn = document.getElementById('preloader-fast-2d') as HTMLButtonElement | null;
    this.defaultFast2dText = this.fast2dBtn?.textContent?.trim() || 'Fast 2D Folio →';

    if (this.brandEl) this.brandEl.textContent = ownerName.toUpperCase();

    this.enterBtn?.addEventListener('click', () => this.finishEnter(true));
    this.enterMutedBtn?.addEventListener('click', () => this.finishEnter(false));
    this.fast2dBtn?.addEventListener('click', () => {
      if (this.dismissed) return;
      this.hideImmediate();
      this.cb.onFast2D?.();
    });
  }

  private clearSlowNudge(): void {
    if (this.slowTimer) {
      window.clearTimeout(this.slowTimer);
      this.slowTimer = 0;
    }
    if (this.fast2dBtn) {
      this.fast2dBtn.classList.remove('is-nudged');
      this.fast2dBtn.textContent = this.defaultFast2dText;
    }
  }

  public show(): void {
    this.dismissed = false;
    this.clearSlowNudge();
    if (!this.root) return;
    this.root.style.transition = '';
    this.root.classList.remove('is-done', 'is-ready');
    this.root.hidden = false;
    if (this.enterActionsEl) this.enterActionsEl.hidden = true;
    if (this.trackEl) this.trackEl.classList.remove('is-hidden');
    this.setProgress(0);

    // 4s slow-load nudge: gently elevates the Fast 2D escape hatch with zero rAF overhead.
    this.slowTimer = window.setTimeout(() => {
      this.slowTimer = 0;
      if (this.dismissed || !this.root || this.root.hidden || this.root.classList.contains('is-ready')) {
        return;
      }
      if (this.fast2dBtn) {
        this.fast2dBtn.classList.add('is-nudged');
        this.fast2dBtn.textContent = 'Taking a moment · Switch to Fast 2D →';
      }
    }, 4000);
  }

  public setProgress(pct: number, _technicalLabel?: string): void {
    const safe = Math.max(0, Math.min(100, Math.round(pct)));
    if (this.countEl) this.countEl.textContent = String(safe).padStart(2, '0');
    if (this.barEl) this.barEl.style.transform = `scaleX(${safe / 100})`;
    if (this.logEl) this.logEl.textContent = getDiegeticLoadLine(safe);
  }

  /** Transitions progress bar into the interactive Enter Cabin + Enter muted controls. */
  public markReady(onComplete?: (audioPreferred: boolean) => void): void {
    this.clearSlowNudge();
    this.setProgress(100);
    const instant =
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('clean') === '1';

    if (onComplete) {
      this.autoComplete = onComplete;
    }

    if (instant) {
      window.__cabinAudioPreferred = false;
      this.hideImmediate();
      onComplete?.(false);
      return;
    }

    this.root?.classList.add('is-ready');
    if (this.trackEl) this.trackEl.classList.add('is-hidden');
    if (this.enterActionsEl) this.enterActionsEl.hidden = false;
  }

  private autoComplete?: (audioPreferred: boolean) => void;

  private finishEnter(audioPreferred: boolean): void {
    if (this.dismissed) return;
    this.dismissed = true;
    this.clearSlowNudge();
    window.__cabinAudioPreferred = audioPreferred;
    this.root?.classList.add('is-done');
    this.cb.onEnter?.(audioPreferred);
    window.setTimeout(() => {
      if (this.root) this.root.hidden = true;
      this.autoComplete?.(audioPreferred);
    }, 700);
  }

  public hideImmediate(): void {
    this.dismissed = true;
    this.clearSlowNudge();
    if (!this.root) return;
    this.root.style.transition = 'none';
    this.root.classList.add('is-done');
    this.root.hidden = true;
  }

  /** Legacy helper for fallback paths. */
  public hide(onComplete?: () => void): void {
    this.clearSlowNudge();
    this.setProgress(100);
    const instant =
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('clean') === '1';
    if (instant) {
      this.hideImmediate();
      onComplete?.();
      return;
    }
    this.dismissed = true;
    this.root?.classList.add('is-done');
    window.setTimeout(() => {
      if (this.root) this.root.hidden = true;
      onComplete?.();
    }, 700);
  }
}
