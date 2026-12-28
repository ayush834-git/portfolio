export class Preloader {
  private readonly root: HTMLElement | null;
  private readonly countEl: HTMLElement | null;
  private readonly barEl: HTMLElement | null;
  private readonly logEl: HTMLElement | null;
  private readonly brandEl: HTMLElement | null;

  constructor(ownerName: string) {
    this.root = document.getElementById('preloader');
    this.countEl = document.getElementById('preloader-count');
    this.barEl = document.getElementById('preloader-bar');
    this.logEl = document.getElementById('preloader-log');
    this.brandEl = document.getElementById('preloader-brand');
    if (this.brandEl) this.brandEl.textContent = ownerName;
  }

  public setProgress(pct: number, message: string): void {
    const safe = Math.max(0, Math.min(100, Math.round(pct)));
    if (this.countEl) this.countEl.textContent = String(safe).padStart(2, '0');
    if (this.barEl) this.barEl.style.transform = `scaleX(${safe / 100})`;
    if (this.logEl) this.logEl.textContent = message;
  }

  public hide(onComplete?: () => void): void {
    this.setProgress(100, 'READY · TRAILHEAD');
    const instant = new URLSearchParams(window.location.search).get('clean') === '1';
    if (instant && this.root) {
      this.root.style.transition = 'none';
      this.root.classList.add('is-done');
      onComplete?.();
      return;
    }
    window.setTimeout(() => {
      this.root?.classList.add('is-done');
      window.setTimeout(() => {
        onComplete?.();
      }, 480);
    }, 90);
  }
}
