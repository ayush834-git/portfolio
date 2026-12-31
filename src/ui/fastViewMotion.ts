/**
 * Lightweight zero-dependency motion engine for Flagship Fast 2D View.
 * Handles: View Transitions API helper, damped springs, fine-pointer context cursor,
 * velocity-skewed reversible ticker, auto-hiding header, sliding nav indicator,
 * scroll-lit manifesto words, magnetic CTAs, scramble text, and 2D->3D curtain wipe.
 */

const SCRAMBLE_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/·';

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function isFinePointer(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(pointer: fine)').matches;
}

/** Graceful View Transitions API wrapper with synchronous fallback. */
export function runViewTransition(update: () => void): Promise<void> {
  const doc = document as Document & {
    startViewTransition?: (cb: () => void) => { finished: Promise<void> };
  };
  if (prefersReducedMotion() || typeof doc.startViewTransition !== 'function') {
    update();
    return Promise.resolve();
  }
  try {
    const vt = doc.startViewTransition(update);
    return vt.finished.catch(() => {});
  } catch {
    update();
    return Promise.resolve();
  }
}

export function runScramble(el: HTMLElement, target: string): void {
  if (prefersReducedMotion()) return;
  const prev = Number(el.dataset.scrambleId || '0');
  if (prev) window.clearInterval(prev);
  let frame = 0;
  const total = 10;
  const id = window.setInterval(() => {
    frame += 1;
    const settled = Math.floor((frame / total) * target.length);
    let out = '';
    for (let i = 0; i < target.length; i++) {
      const ch = target[i] ?? '';
      out += ch === ' ' || ch === '·' || i < settled
        ? ch
        : SCRAMBLE_CHARS[Math.floor(Math.random() * SCRAMBLE_CHARS.length)] ?? ch;
    }
    el.textContent = out;
    if (frame >= total) {
      el.textContent = target;
      window.clearInterval(id);
      delete el.dataset.scrambleId;
    }
  }, 24);
  el.dataset.scrambleId = String(id);
}

/** Splits manifesto text into word spans for zero-reflow scroll-scrubbed reading opacity. */
export function splitWordsMarkup(text: string, escFn: (s: string) => string): string {
  return text
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => `<span class="fv-lit-word">${escFn(w)}</span>`)
    .join(' ');
}

export class FastViewMotion {
  private rafId = 0;
  private lastTs = 0;
  private lastScrollY = 0;
  private scrollVel = 0;
  private headerHidden = false;
  private tickerOffset = 0;
  private tickerPaused = false;
  private tickerDir = 1;

  // Custom fine-pointer cursor pill
  private cursorX = -100;
  private cursorY = -100;
  private cursorTx = -100;
  private cursorTy = -100;
  private cursorVisible = false;
  private cursorLabel = '';

  // Floating index preview spring + velocity tilt
  private floatActive = false;
  private floatX = -999;
  private floatY = -999;
  private floatTx = -999;
  private floatTy = -999;
  private floatVx = 0;
  private floatSlideIdx = 0;

  private activeNavId = '';
  private sectionObserver: IntersectionObserver | null = null;
  private processObserver: IntersectionObserver | null = null;
  private readonly cleanupFns: Array<() => void> = [];

  private readonly onScrollBound = () => this.handleScroll();
  private readonly onPointerMoveBound = (e: PointerEvent) => this.handlePointerMove(e);
  private readonly onPointerLeaveBound = () => this.hideCursor();

  constructor(private readonly root: HTMLElement) {}

  public attach(): void {
    this.detach();
    this.lastScrollY = window.scrollY || 0;
    this.lastTs = performance.now();

    window.addEventListener('scroll', this.onScrollBound, { passive: true });
    if (isFinePointer() && !prefersReducedMotion()) {
      document.addEventListener('pointermove', this.onPointerMoveBound, { passive: true });
      document.addEventListener('pointerleave', this.onPointerLeaveBound);
      this.bindMagneticControls();
    }

    this.bindTickerHover();
    this.bindNavScramble();
    this.observeSections();
    this.observeProcessLine();
    this.updateScrollDerived(this.lastScrollY);

    if (!prefersReducedMotion()) {
      this.rafId = requestAnimationFrame((t) => this.tick(t));
    } else {
      // Ensure scroll-lit words stay crisp 100% readable under reduced motion
      this.root.querySelectorAll<HTMLElement>('.fv-lit-word').forEach((w) => {
        w.style.opacity = '1';
      });
      this.root.querySelector('#fv-process-line')?.classList.add('is-drawn');
    }
  }

  public detach(): void {
    window.removeEventListener('scroll', this.onScrollBound);
    document.removeEventListener('pointermove', this.onPointerMoveBound);
    document.removeEventListener('pointerleave', this.onPointerLeaveBound);
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    this.sectionObserver?.disconnect();
    this.sectionObserver = null;
    this.processObserver?.disconnect();
    this.processObserver = null;
    this.setFloatPreview(false, 0);
    this.hideCursor();
    while (this.cleanupFns.length) {
      this.cleanupFns.pop()?.();
    }
  }

  /** Plays a smooth 420ms obsidian portal wipe curtain before handing off to 3D boot. */
  public playPortalWipe(onComplete: () => void): void {
    const curtain = this.root.querySelector<HTMLElement>('#fv-portal-curtain');
    if (!curtain || prefersReducedMotion()) {
      onComplete();
      return;
    }
    curtain.hidden = false;
    curtain.classList.remove('is-active');
    void curtain.offsetWidth;
    curtain.classList.add('is-active');
    window.setTimeout(() => {
      onComplete();
      window.setTimeout(() => {
        curtain.classList.remove('is-active');
        curtain.hidden = true;
      }, 120);
    }, 420);
  }

  /** Updates the stacked floating Index preview plate and cursor-target state. */
  public setFloatPreview(active: boolean, index: number, clientX?: number, clientY?: number): void {
    const el = this.root.querySelector<HTMLElement>('#fv-float-preview');
    const strip = this.root.querySelector<HTMLElement>('#fv-float-strip');
    if (typeof clientX === 'number' && typeof clientY === 'number') {
      this.floatTx = Math.min(window.innerWidth - 350, Math.max(16, clientX + 36));
      this.floatTy = Math.max(82, Math.min(window.innerHeight - 230, clientY - 108));
      if (!this.floatActive && active) {
        this.floatX = this.floatTx;
        this.floatY = this.floatTy;
      }
    }
    this.floatActive = active;
    this.floatSlideIdx = index;
    if (strip) {
      strip.style.transform = `translate3d(0, ${-(index * 100)}%, 0)`;
    }
    el?.classList.toggle('is-visible', active);
  }

  public updateFloatTarget(clientX: number, clientY: number): void {
    this.floatTx = Math.min(window.innerWidth - 350, Math.max(16, clientX + 36));
    this.floatTy = Math.max(82, Math.min(window.innerHeight - 230, clientY - 108));
  }

  /** Refreshes sliding active pill inside the mode toggle (`Plates` / `Index`). */
  public syncModePill(activeMode: 'plates' | 'index'): void {
    const thumb = this.root.querySelector<HTMLElement>('#fv-mode-thumb');
    if (!thumb) return;
    thumb.style.transform = activeMode === 'index' ? 'translate3d(100%, 0, 0)' : 'translate3d(0, 0, 0)';
  }

  private bindTickerHover(): void {
    const marquee = this.root.querySelector<HTMLElement>('#fv-marquee');
    if (!marquee) return;
    const enter = () => { this.tickerPaused = true; };
    const leave = () => { this.tickerPaused = false; };
    marquee.addEventListener('mouseenter', enter);
    marquee.addEventListener('mouseleave', leave);
    this.cleanupFns.push(() => {
      marquee.removeEventListener('mouseenter', enter);
      marquee.removeEventListener('mouseleave', leave);
    });
  }

  private bindNavScramble(): void {
    this.root.querySelectorAll<HTMLElement>('[data-fv-scramble]').forEach((link) => {
      const orig = link.dataset.fvScramble ?? '';
      const onEnter = () => runScramble(link, orig);
      link.addEventListener('mouseenter', onEnter);
      this.cleanupFns.push(() => link.removeEventListener('mouseenter', onEnter));
    });
  }

  private bindMagneticControls(): void {
    this.root.querySelectorAll<HTMLElement>('.fv-magnetic').forEach((el) => {
      const onMove = (e: MouseEvent) => {
        const rect = el.getBoundingClientRect();
        const dx = Math.max(-7, Math.min(7, (e.clientX - (rect.left + rect.width / 2)) * 0.16));
        const dy = Math.max(-5, Math.min(5, (e.clientY - (rect.top + rect.height / 2)) * 0.22));
        el.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
      };
      const onLeave = () => {
        el.style.transform = '';
      };
      el.addEventListener('mousemove', onMove);
      el.addEventListener('mouseleave', onLeave);
      this.cleanupFns.push(() => {
        el.removeEventListener('mousemove', onMove);
        el.removeEventListener('mouseleave', onLeave);
      });
    });
  }

  private observeSections(): void {
    if (!('IntersectionObserver' in window)) return;
    this.sectionObserver = new IntersectionObserver(
      (entries) => {
        const hit = entries.find((en) => en.isIntersecting);
        const id = hit?.target.id ?? '';
        if (!id || id === this.activeNavId) return;
        this.activeNavId = id;
        this.updateNavPill(id);
      },
      { rootMargin: '-38% 0px -50% 0px', threshold: 0 }
    );
    this.root.querySelectorAll('section[id], footer[id]').forEach((s) => this.sectionObserver?.observe(s));
  }

  private updateNavPill(id: string): void {
    const nav = this.root.querySelector<HTMLElement>('.fv-nav');
    const indicator = this.root.querySelector<HTMLElement>('#fv-nav-indicator');
    let targetEl: HTMLElement | null = null;
    this.root.querySelectorAll<HTMLElement>('[data-fv-nav]').forEach((a) => {
      const active = a.dataset.fvNav === id;
      a.classList.toggle('is-active', active);
      if (active) targetEl = a;
    });
    if (nav && indicator && targetEl) {
      const nr = nav.getBoundingClientRect();
      const tr = (targetEl as HTMLElement).getBoundingClientRect();
      indicator.style.width = `${tr.width.toFixed(1)}px`;
      indicator.style.transform = `translate3d(${(tr.left - nr.left).toFixed(1)}px, 0, 0)`;
      indicator.classList.add('is-visible');
    } else if (indicator) {
      indicator.classList.remove('is-visible');
    }
  }

  private observeProcessLine(): void {
    const line = this.root.querySelector<HTMLElement>('#fv-process-line');
    if (!line || !('IntersectionObserver' in window)) {
      line?.classList.add('is-drawn');
      return;
    }
    this.processObserver = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          line.classList.add('is-drawn');
          this.processObserver?.disconnect();
        }
      },
      { threshold: 0.25 }
    );
    this.processObserver.observe(line);
  }

  private handleScroll(): void {
    const y = window.scrollY || document.documentElement.scrollTop || 0;
    const dy = y - this.lastScrollY;
    this.lastScrollY = y;

    if (Math.abs(dy) > 0.5) {
      this.scrollVel = Math.max(-240, Math.min(240, this.scrollVel + dy * 1.15));
      this.tickerDir = dy >= 0 ? 1 : -1;
      if (this.floatActive && Math.abs(dy) > 12) {
        this.setFloatPreview(false, this.floatSlideIdx);
      }
    }

    // Smart auto-hiding header (stays pinned inside overlays or top 110px)
    const header = this.root.querySelector<HTMLElement>('#fv-header');
    if (header) {
      const locked = document.body.classList.contains('fv-modal-open');
      header.classList.toggle('is-scrolled', y > 32);
      if (locked || y < 110) {
        if (this.headerHidden) {
          this.headerHidden = false;
          header.classList.remove('is-hidden');
        }
      } else if (dy > 8 && !this.headerHidden) {
        this.headerHidden = true;
        header.classList.add('is-hidden');
      } else if (dy < -8 && this.headerHidden) {
        this.headerHidden = false;
        header.classList.remove('is-hidden');
      }
    }

    this.updateScrollDerived(y);
  }

  private updateScrollDerived(y: number): void {
    // Fallback scroll progress bar (browsers supporting animation-timeline handle it natively!)
    const bar = this.root.querySelector<HTMLElement>('#fv-progress-bar');
    if (bar && !CSS.supports('animation-timeline', 'scroll()')) {
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      bar.style.transform = `scaleX(${Math.max(0, Math.min(1, y / maxScroll)).toFixed(4)})`;
    }

    // Scroll-linked hero parallax depth inside clipped frame
    const stage = this.root.querySelector<HTMLElement>('#fv-hero-stage');
    if (stage && y < window.innerHeight * 1.3 && !prefersReducedMotion()) {
      const p = Math.max(0, Math.min(1, y / Math.max(1, window.innerHeight)));
      stage.style.setProperty('--fv-hero-zoom', p.toFixed(4));
      stage.style.setProperty('--fv-hero-shift', p.toFixed(4));
    }

    // Word-by-word scroll-lit manifesto headline (zero layout reflow!)
    const manifesto = this.root.querySelector<HTMLElement>('#fv-manifesto');
    if (manifesto && !prefersReducedMotion()) {
      const rect = manifesto.getBoundingClientRect();
      const vh = window.innerHeight || 900;
      const start = vh * 0.88;
      const end = vh * 0.30;
      const progress = Math.max(0, Math.min(1, (start - rect.top) / Math.max(1, start - end)));
      const words = manifesto.querySelectorAll<HTMLElement>('.fv-lit-word');
      const count = words.length;
      words.forEach((w, i) => {
        const local = Math.max(0, Math.min(1, progress * (count + 2.5) - i));
        w.style.opacity = (0.24 + local * 0.76).toFixed(3);
      });
    }
  }

  private handlePointerMove(e: PointerEvent): void {
    this.cursorTx = e.clientX;
    this.cursorTy = e.clientY;
    if (!this.cursorVisible) {
      this.cursorX = e.clientX;
      this.cursorY = e.clientY;
      this.cursorVisible = true;
    }
    const target = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-fv-cursor]');
    const nextLabel = target?.dataset.fvCursor ?? '';
    if (nextLabel !== this.cursorLabel) {
      this.cursorLabel = nextLabel;
      const pill = this.root.querySelector<HTMLElement>('#fv-cursor-pill');
      if (pill) {
        pill.textContent = nextLabel;
        pill.classList.toggle('is-active', Boolean(nextLabel));
      }
    }
  }

  private hideCursor(): void {
    this.cursorVisible = false;
    this.cursorLabel = '';
    this.root.querySelector('#fv-cursor-pill')?.classList.remove('is-active');
  }

  private tick(now: number): void {
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTs) / 1000));
    this.lastTs = now;

    // 1. Decay scroll velocity smoothly for reversible skewed ticker
    this.scrollVel *= Math.pow(0.02, dt);
    const rail = this.root.querySelector<HTMLElement>('#fv-marquee-rail');
    if (rail && !this.tickerPaused) {
      const halfW = rail.scrollWidth * 0.5;
      if (halfW > 0) {
        const speed = 38 * this.tickerDir + this.scrollVel * 1.15;
        this.tickerOffset = ((this.tickerOffset + speed * dt) % halfW + halfW) % halfW;
        const skew = Math.max(-4.5, Math.min(4.5, this.scrollVel * 0.022));
        rail.style.transform = `translate3d(${-this.tickerOffset.toFixed(2)}px, 0, 0) skewX(${skew.toFixed(2)}deg)`;
      }
    }

    // 2. Custom fine-pointer pill cursor spring (only when active label exists)
    const cursorPill = this.root.querySelector<HTMLElement>('#fv-cursor-pill');
    if (cursorPill && this.cursorVisible) {
      const alpha = 1 - Math.exp(-18 * dt);
      this.cursorX += (this.cursorTx - this.cursorX) * alpha;
      this.cursorY += (this.cursorTy - this.cursorY) * alpha;
      cursorPill.style.transform = `translate3d(${(this.cursorX + 14).toFixed(1)}px, ${(this.cursorY + 14).toFixed(1)}px, 0)`;
    }

    // 3. Floating stacked preview spring + subtle velocity tilt (±4 deg)
    const preview = this.root.querySelector<HTMLElement>('#fv-float-preview');
    if (preview && this.floatActive) {
      const alpha = 1 - Math.exp(-11 * dt);
      const prevX = this.floatX;
      this.floatX += (this.floatTx - this.floatX) * alpha;
      this.floatY += (this.floatTy - this.floatY) * alpha;
      this.floatVx = (this.floatX - prevX) / dt;
      const tilt = Math.max(-4.2, Math.min(4.2, this.floatVx * 0.0085));
      preview.style.transform = `translate3d(${this.floatX.toFixed(1)}px, ${this.floatY.toFixed(1)}px, 0) rotate(${tilt.toFixed(2)}deg) scale(1)`;
    }

    this.rafId = requestAnimationFrame((t) => this.tick(t));
  }

  public getActiveFloatSlide(): number {
    return this.floatSlideIdx;
  }
}
