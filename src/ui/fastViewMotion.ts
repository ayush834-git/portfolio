/**
 * Lightweight zero-dependency motion engine for the Kyoto Washi & Cinnabar Plotter Folio.
 * Synthesizes verified patterns from Osmo Supply, Smooothy, Details.so, Annnimate,
 * Rauno Freiberg, Emil Kowalski, Obys, and Keita Yamada — 0 KB GSAP / Lenis / Three.js.
 */

import { renderBayerProofCanvas, type AsciiTheme } from './fastViewAscii.ts';
import type { Pigment } from './fastViewPigments.ts';

export const SCRAMBLE_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/·';

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function isFinePointer(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
}

/** Frame-rate independent exponential damping (Smooothy pattern). */
export function damp(cur: number, target: number, lambda: number, dt: number): number {
  return cur + (target - cur) * (1 - Math.exp(-lambda * dt));
}

/** Maps a repo project plate image to its tight 16:10 2D crop under /projects/2d/. */
export function get2dPlateUrl(url: string): string {
  return url.startsWith('/projects/') && !url.startsWith('/projects/2d/')
    ? url.replace('/projects/', '/projects/2d/')
    : url;
}

/** Rauno Freiberg rule: suppress transition smears when toggling Light <-> Dark. */
export function applyThemeSnap(fn: () => void): void {
  const html = document.documentElement;
  html.classList.add('fv-theme-snap');
  fn();
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      html.classList.remove('fv-theme-snap');
    });
  });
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

/** Splits manifesto text into word spans for zero-reflow scroll-scrubbed reading opacity. */
export function splitWordsMarkup(text: string, escFn: (s: string) => string): string {
  return text
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => `<span class="fv-lit-word">${escFn(w)}</span>`)
    .join(' ');
}

/**
 * Per-character staggered roll + lagged arrow follow-through (Osmo + Details.so pattern).
 * Automatically separates trailing arrows (↗ / ↓ / → / ↑) so they lag +80ms behind the label.
 */
export function hankoBtnMarkup(label: string, escFn: (s: string) => string): string {
  const match = label.match(/^(.*?)(\s*[↗↓→←↑])$/);
  const textPart = match?.[1] ?? label;
  const arrowPart = match?.[2]?.trim() ?? '';
  const chars = [...textPart];
  const makeRow = (hidden: boolean) =>
    chars
      .map((ch, i) => {
        const safe = ch === ' ' ? '&nbsp;' : escFn(ch);
        return `<span class="fv-char" style="--i:${Math.min(i, 16)};"${hidden ? ' aria-hidden="true"' : ''}>${safe}</span>`;
      })
      .join('');

  return `<span class="fv-hbtn-inner"><span class="fv-hbtn-label" aria-label="${escFn(textPart)}"><span class="fv-hbtn-row">${makeRow(false)}</span><span class="fv-hbtn-row fv-hbtn-row--alt" aria-hidden="true">${makeRow(true)}</span></span>${arrowPart ? `<span class="fv-hbtn-arrow" aria-hidden="true">${escFn(arrowPart)}</span>` : ''}</span>`;
}

/** Dual-stacked vertical slot-swap markup for nav & editorial links (ERA Residence pattern). */
export function slotLinkMarkup(label: string, escFn: (s: string) => string): string {
  return `<span class="fv-slot"><span class="fv-slot-a">${escFn(label)}</span><span class="fv-slot-b" aria-hidden="true">${escFn(label)}</span></span>`;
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

  // Plotter Drafting Reticle & Ink-Stamp Cursor (fine pointers only)
  private cursorX = -100;
  private cursorY = -100;
  private cursorTx = -100;
  private cursorTy = -100;
  private cursorVisible = false;
  private cursorLabel = '';
  private cursorInteractive = false;
  private cursorOverInput = false;
  private cursorAngle = 0;
  private cursorSpinBoost = 0;

  // Floating Index preview plate spring + velocity tilt
  private floatActive = false;
  private floatX = -999;
  private floatY = -999;
  private floatTx = -999;
  private floatTy = -999;
  private floatVx = 0;
  private floatSlideIdx = 0;

  private activeSectionIdx = '01';
  private currentTheme: AsciiTheme = 'dark';
  private currentPigment: Pigment | null = null;
  private sectionObserver: IntersectionObserver | null = null;
  private revealObserver: IntersectionObserver | null = null;
  private plateRevealObserver: IntersectionObserver | null = null;
  private plateFocusObserver: IntersectionObserver | null = null;
  private processObserver: IntersectionObserver | null = null;
  private readonly plateRatios = new Map<HTMLElement, number>();
  private readonly sectionRatios = new Map<HTMLElement, number>();
  private readonly cleanupFns: Array<() => void> = [];

  private readonly onScrollBound = () => this.handleScroll();
  private readonly onPointerMoveBound = (e: PointerEvent) => this.handlePointerMove(e);
  private readonly onPointerDownBound = (e: PointerEvent) => this.handlePointerDown(e);
  private readonly onPointerLeaveBound = () => this.hideCursor();

  constructor(private readonly root: HTMLElement) {}

  public attach(): void {
    this.detach();
    this.lastScrollY = window.scrollY || 0;
    this.lastTs = performance.now();

    window.addEventListener('scroll', this.onScrollBound, { passive: true });
    if (isFinePointer() && !prefersReducedMotion()) {
      document.documentElement.classList.add('fv-has-reticle');
      document.addEventListener('pointermove', this.onPointerMoveBound, { passive: true });
      document.addEventListener('pointerdown', this.onPointerDownBound, { passive: true });
      document.addEventListener('pointerleave', this.onPointerLeaveBound);
      this.bindMagneticControls();
      this.bindGridSpotlight();
    }

    this.bindTickerHover();
    this.bindPlateMicroTilt();
    this.observeSections();
    this.observeProcessLine();
    this.refreshPlates();
    this.updateScrollDerived(this.lastScrollY);

    if (!prefersReducedMotion()) {
      this.rafId = requestAnimationFrame((t) => this.tick(t));
    } else {
      this.root.querySelectorAll<HTMLElement>('.fv-lit-word').forEach((w) => {
        w.style.opacity = '1';
      });
      this.root.querySelector('#fv-process-line')?.classList.add('is-drawn');
    }
  }

  public detach(): void {
    window.removeEventListener('scroll', this.onScrollBound);
    document.removeEventListener('pointermove', this.onPointerMoveBound);
    document.removeEventListener('pointerdown', this.onPointerDownBound);
    document.removeEventListener('pointerleave', this.onPointerLeaveBound);
    document.documentElement.classList.remove('fv-has-reticle');
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    this.sectionObserver?.disconnect();
    this.sectionObserver = null;
    this.revealObserver?.disconnect();
    this.revealObserver = null;
    this.plateRevealObserver?.disconnect();
    this.plateRevealObserver = null;
    this.plateFocusObserver?.disconnect();
    this.plateFocusObserver = null;
    this.processObserver?.disconnect();
    this.processObserver = null;
    this.plateRatios.clear();
    this.sectionRatios.clear();
    this.setFloatPreview(false, 0);
    this.hideCursor();
    while (this.cleanupFns.length) {
      this.cleanupFns.pop()?.();
    }
  }

  /** Plays a smooth 400ms curtain wipe before launching the Night 3D Cabin. */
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

  /** Immediately clears the floating context cursor pill (called on scroll / menu / modal). */
  public clearCursorPill(): void {
    this.hideCursor();
  }

  /** Updates the stacked floating Index preview plate and cursor-target state. */
  public setFloatPreview(active: boolean, index: number, clientX?: number, clientY?: number): void {
    const el = this.root.querySelector<HTMLElement>('#fv-float-preview');
    const strip = this.root.querySelector<HTMLElement>('#fv-float-strip');
    if (typeof clientX === 'number' && typeof clientY === 'number') {
      this.floatTx = Math.min(window.innerWidth - 344, Math.max(window.innerWidth * 0.54, clientX + 36));
      this.floatTy = Math.max(82, Math.min(window.innerHeight - 236, clientY - 104));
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
    this.floatTx = Math.min(window.innerWidth - 344, Math.max(window.innerWidth * 0.54, clientX + 36));
    this.floatTy = Math.max(82, Math.min(window.innerHeight - 236, clientY - 104));
  }

  /** Refreshes sliding active thumb inside the mode toggle (`Plates` / `Index`). */
  public syncModePill(activeMode: 'plates' | 'index'): void {
    const thumb = this.root.querySelector<HTMLElement>('#fv-mode-thumb');
    if (!thumb) return;
    thumb.style.transform = activeMode === 'index' ? 'translate3d(100%, 0, 0)' : 'translate3d(0, 0, 0)';
  }

  /** Binds Osmo Directional List Hover Wipe (top / bottom entry edge tracking) to rows. */
  public bindDirectionalRows(container: HTMLElement): void {
    if (!isFinePointer() || prefersReducedMotion()) return;
    container.querySelectorAll<HTMLElement>('[data-fv-dir-row]').forEach((row) => {
      const wipe = row.querySelector<HTMLElement>('.fv-dir-bg');
      if (!wipe) return;
      const enter = (e: PointerEvent) => {
        const rect = row.getBoundingClientRect();
        const fromTop = e.clientY - rect.top < rect.height * 0.5;
        wipe.style.transition = 'none';
        wipe.style.transform = fromTop ? 'translate3d(0, -100%, 0)' : 'translate3d(0, 100%, 0)';
        void wipe.offsetHeight;
        wipe.style.transition = '';
        wipe.style.transform = 'translate3d(0, 0, 0)';
      };
      const leave = (e: PointerEvent) => {
        const rect = row.getBoundingClientRect();
        const toTop = e.clientY - rect.top < rect.height * 0.5;
        wipe.style.transform = toTop ? 'translate3d(0, -100%, 0)' : 'translate3d(0, 100%, 0)';
      };
      row.addEventListener('pointerenter', enter);
      row.addEventListener('pointerleave', leave);
    });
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

  private bindMagneticControls(): void {
    this.root.querySelectorAll<HTMLElement>('.fv-magnetic').forEach((el) => {
      const onMove = (e: MouseEvent) => {
        const rect = el.getBoundingClientRect();
        const dx = Math.max(-6, Math.min(6, (e.clientX - (rect.left + rect.width / 2)) * 0.14));
        const dy = Math.max(-4, Math.min(4, (e.clientY - (rect.top + rect.height / 2)) * 0.18));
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

  /** Details.so border-beam spotlight: one container listener updates --mx/--my across sibling cards. */
  private bindGridSpotlight(): void {
    const grid = this.root.querySelector<HTMLElement>('#fv-lab-grid');
    if (!grid) return;
    const cards = Array.from(grid.querySelectorAll<HTMLElement>('.fv-lab-card'));
    const onMove = (e: PointerEvent) => {
      for (const card of cards) {
        const r = card.getBoundingClientRect();
        card.style.setProperty('--mx', `${(e.clientX - r.left).toFixed(0)}px`);
        card.style.setProperty('--my', `${(e.clientY - r.top).toFixed(0)}px`);
      }
    };
    grid.addEventListener('pointermove', onMove, { passive: true });
    this.cleanupFns.push(() => grid.removeEventListener('pointermove', onMove));
  }

  /** Keeps active pigment polarity & exact ink colors synced for one-shot Bayer reveals. */
  public setTheme(theme: AsciiTheme, pigment?: Pigment): void {
    this.currentTheme = theme;
    if (pigment) this.currentPigment = pigment;
  }

  /** Subtle damped micro-tilt (±1.6deg) on Work plates for tactile physical depth. */
  private bindPlateMicroTilt(): void {
    if (!isFinePointer() || prefersReducedMotion()) return;
    const onMove = (e: PointerEvent) => {
      const shell = (e.target as HTMLElement | null)?.closest<HTMLElement>('.fv-plate-matte');
      if (!shell) return;
      const r = shell.getBoundingClientRect();
      const nx = ((e.clientX - r.left) / Math.max(1, r.width)) * 2 - 1;
      const ny = ((e.clientY - r.top) / Math.max(1, r.height)) * 2 - 1;
      shell.style.transform = `perspective(1100px) rotateY(${(nx * 1.65).toFixed(2)}deg) rotateX(${(-ny * 1.35).toFixed(2)}deg)`;
    };
    const onOut = (e: PointerEvent) => {
      const shell = (e.target as HTMLElement | null)?.closest<HTMLElement>('.fv-plate-matte');
      if (shell && !shell.contains(e.relatedTarget as Node | null)) {
        shell.style.transform = '';
      }
    };
    this.root.addEventListener('pointermove', onMove, { passive: true });
    this.root.addEventListener('pointerout', onOut, { passive: true });
    this.cleanupFns.push(() => {
      this.root.removeEventListener('pointermove', onMove);
      this.root.removeEventListener('pointerout', onOut);
    });
  }

  private triggerPlateReveal(plate: HTMLElement): void {
    if (plate.dataset.fvRevealed === '1') return;
    plate.dataset.fvRevealed = '1';
    if (prefersReducedMotion()) {
      plate.classList.add('is-revealed');
      return;
    }

    const img = plate.querySelector<HTMLImageElement>('.fv-plate-frame img');
    const cv = plate.querySelector<HTMLCanvasElement>('.fv-plate-reveal-canvas');

    const startWipe = () => {
      // One-shot halftone render (0% ongoing GPU loop): draw Bayer ink proof, then shutter-wipe it away
      if (img && cv && img.complete && img.naturalWidth > 0) {
        cv.hidden = false;
        renderBayerProofCanvas(
          img,
          cv,
          this.currentTheme,
          this.currentPigment
            ? { paper: this.currentPigment.hex.bg, ink: this.currentPigment.hex.ink, accent: this.currentPigment.hex.accent }
            : undefined
        );
        void cv.offsetWidth;
      }
      plate.classList.add('is-revealed');
      if (cv) {
        window.setTimeout(() => {
          cv.hidden = true;
        }, 1120);
      }
    };

    if (!img || (img.complete && img.naturalWidth > 0)) {
      startWipe();
    } else {
      // Safety timer ensures wipe never stalls if an image loads slowly
      let fired = false;
      const runOnce = () => {
        if (fired) return;
        fired = true;
        startWipe();
      };
      img.addEventListener('load', runOnce, { once: true });
      img.addEventListener('error', runOnce, { once: true });
      window.setTimeout(runOnce, 900);
    }
  }

  /** Re-binds press-wipe reveal & Obys equator spotlight on .fv-plate elements (call after view toggle). */
  public refreshPlates(scope: HTMLElement = this.root): void {
    this.plateRevealObserver?.disconnect();
    this.plateFocusObserver?.disconnect();
    this.plateRatios.clear();

    const plates = Array.from(scope.querySelectorAll<HTMLElement>('.fv-plate'));
    if (!plates.length) return;

    if (prefersReducedMotion() || !('IntersectionObserver' in window)) {
      plates.forEach((p, idx) => {
        p.classList.add('is-revealed');
        p.classList.toggle('is-spotlight', idx === 0);
      });
      this.setWorkOdom(0);
      return;
    }

    // Observe the UNCLIPPED outer .fv-plate wrapper (prevents clip-path IntersectionObserver stuck bugs)
    this.plateRevealObserver = new IntersectionObserver(
      (entries) => {
        for (const en of entries) {
          if (en.isIntersecting) {
            const p = en.target as HTMLElement;
            this.triggerPlateReveal(p);
            this.plateRevealObserver?.unobserve(p);
          }
        }
      },
      { threshold: 0, rootMargin: '0px 0px -10% 0px' }
    );

    // Center-equator spotlight observer (Obys [ ] pattern: 1 active vivid plate, siblings gently yield)
    this.plateFocusObserver = new IntersectionObserver(
      (entries) => {
        for (const en of entries) {
          this.plateRatios.set(en.target as HTMLElement, en.intersectionRect.height);
        }
        let bestIdx = -1;
        let bestH = 0;
        plates.forEach((p, idx) => {
          const h = this.plateRatios.get(p) ?? 0;
          if (h > bestH) {
            bestH = h;
            bestIdx = idx;
          }
        });
        if (bestIdx >= 0 && bestH > 40) {
          plates.forEach((p, idx) => p.classList.toggle('is-spotlight', idx === bestIdx));
          this.setWorkOdom(bestIdx);
          this.syncAmbientBleed(plates[bestIdx]?.dataset.bleed ?? null);
        }
      },
      { threshold: [0, 0.1, 0.25, 0.45, 0.65, 0.85, 1], rootMargin: '-22% 0px -22% 0px' }
    );

    const vh = window.innerHeight || 900;
    plates.forEach((p, idx) => {
      if (idx === 0) p.classList.add('is-spotlight');
      const rect = p.getBoundingClientRect();
      if (rect.top < vh * 0.92 && rect.bottom > 0) {
        this.triggerPlateReveal(p);
      } else {
        this.plateRevealObserver?.observe(p);
      }
      this.plateFocusObserver?.observe(p);
    });
    this.setWorkOdom(0);
  }

  private syncAmbientBleed(hex: string | null): void {
    const bleed = this.root.querySelector<HTMLElement>('#fv-ambient-bleed');
    if (!bleed) return;
    if (!hex) {
      bleed.classList.remove('is-on');
      return;
    }
    bleed.style.setProperty('--fv-bleed-color', hex);
    bleed.classList.add('is-on');
  }

  private setWorkOdom(idx: number): void {
    const track = this.root.querySelector<HTMLElement>('#fv-work-odom-track');
    if (track) {
      track.style.transform = `translate3d(0, ${-(idx * 100)}%, 0)`;
    }
  }

  private observeSections(): void {
    if (!('IntersectionObserver' in window)) return;
    const idxMap: Record<string, string> = {
      'fv-hero-stage': '01',
      'fv-about': '01',
      'fv-work': '02',
      'fv-lab': '03',
      'fv-process': '04',
      'fv-archive': '05',
      'fv-contact': '06',
    };

    const targets = Array.from(this.root.querySelectorAll<HTMLElement>('section[id], footer[id]'));

    // One-shot section reveal (draws hairline rule scaleX 0->1 before unveiling section head)
    this.revealObserver = new IntersectionObserver(
      (entries) => {
        for (const en of entries) {
          if (en.isIntersecting) {
            (en.target as HTMLElement).classList.add('is-inview');
            this.revealObserver?.unobserve(en.target);
          }
        }
      },
      { threshold: 0, rootMargin: '0px 0px -8% 0px' }
    );

    // Center-band active-section spotlight & folio rail number (measure visible px so tall sections win cleanly)
    this.sectionObserver = new IntersectionObserver(
      (entries) => {
        for (const en of entries) {
          this.sectionRatios.set(en.target as HTMLElement, en.intersectionRect.height);
        }
        let bestEl: HTMLElement | null = null;
        let bestH = 0;
        for (const [el, h] of this.sectionRatios) {
          if (h > bestH) {
            bestH = h;
            bestEl = el;
          }
        }
        if (!bestEl || bestH <= 0) return;
        targets.forEach((el) => {
          el.dataset.focus = el === bestEl ? 'active' : 'ambient';
        });
        if (bestEl.id !== 'fv-work') {
          this.syncAmbientBleed(null);
          if (bestEl.id === 'fv-about' || bestEl.id === 'fv-hero-stage') {
            this.setWorkOdom(0);
          }
        } else {
          const spot = this.root.querySelector<HTMLElement>('.fv-plate.is-spotlight');
          this.syncAmbientBleed(spot?.dataset.bleed ?? null);
        }
        const nextIdx = idxMap[bestEl.id];
        if (nextIdx && nextIdx !== this.activeSectionIdx) {
          this.activeSectionIdx = nextIdx;
          const numEl = this.root.querySelector('#fv-folio-active-num');
          if (numEl) numEl.textContent = nextIdx;
        }
      },
      { rootMargin: '-24% 0px -24% 0px', threshold: [0, 0.05, 0.15, 0.3, 0.5, 0.75, 1] }
    );

    const vh = window.innerHeight || 900;
    targets.forEach((s, i) => {
      s.dataset.focus = i === 0 ? 'active' : 'ambient';
      if (s.getBoundingClientRect().top < vh * 0.94 || prefersReducedMotion()) {
        s.classList.add('is-inview');
      } else {
        this.revealObserver?.observe(s);
      }
      this.sectionObserver?.observe(s);
    });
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
      { threshold: 0.15 }
    );
    this.processObserver.observe(line);
  }

  private handleScroll(): void {
    const y = window.scrollY || document.documentElement.scrollTop || 0;
    const dy = y - this.lastScrollY;
    this.lastScrollY = y;

    if (Math.abs(dy) > 0.5) {
      this.scrollVel = Math.max(-220, Math.min(220, this.scrollVel + dy * 1.05));
      this.tickerDir = dy >= 0 ? 1 : -1;
      if (Math.abs(dy) > 4) {
        this.hideCursor();
      }
      if (this.floatActive && Math.abs(dy) > 12) {
        this.setFloatPreview(false, this.floatSlideIdx);
      }
    }

    const header = this.root.querySelector<HTMLElement>('#fv-header');
    if (header) {
      const locked = document.body.classList.contains('fv-modal-open');
      header.classList.toggle('is-scrolled', y > 24);
      if (locked || y < 120) {
        if (this.headerHidden) {
          this.headerHidden = false;
          header.classList.remove('is-hidden');
        }
      } else if (dy > 10 && !this.headerHidden) {
        this.headerHidden = true;
        header.classList.add('is-hidden');
      } else if (dy < -10 && this.headerHidden) {
        this.headerHidden = false;
        header.classList.remove('is-hidden');
      }
    }

    this.updateScrollDerived(y);
  }

  private updateScrollDerived(y: number): void {
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const p = Math.max(0, Math.min(1, y / maxScroll));

    // Top reading bar fallback
    const bar = this.root.querySelector<HTMLElement>('#fv-progress-bar');
    if (bar && !CSS.supports('animation-timeline', 'scroll()')) {
      bar.style.transform = `scaleX(${p.toFixed(4)})`;
    }

    // Right-edge vertical folio rail thumb (translate only, GPU composited)
    const railThumb = this.root.querySelector<HTMLElement>('#fv-folio-rail-thumb');
    if (railThumb) {
      railThumb.style.transform = `translate3d(0, ${(p * 360).toFixed(1)}%, 0)`;
    }

    // 12-cell monospace ASCII reading progress gauge in printer's colophon
    const gauge = this.root.querySelector<HTMLElement>('#fv-ascii-gauge');
    if (gauge) {
      const total = 12;
      const pos = Math.min(total - 1, Math.round(p * (total - 1)));
      let s = '';
      for (let i = 0; i < total; i++) {
        if (i === pos) s += `<span class="fv-accent-word">◆</span>`;
        else if (i < pos) s += '─';
        else s += '·';
      }
      gauge.innerHTML = s;
    }

    // Word-by-word scroll-lit manifesto headline (zero layout reflow)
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
        w.style.opacity = (0.28 + local * 0.72).toFixed(3);
      });
    }
  }

  private handlePointerMove(e: PointerEvent): void {
    const moveDist = this.cursorVisible ? Math.hypot(e.clientX - this.cursorTx, e.clientY - this.cursorTy) : 0;
    this.cursorSpinBoost = Math.min(130, this.cursorSpinBoost + moveDist * 0.55);
    this.cursorTx = e.clientX;
    this.cursorTy = e.clientY;
    if (!this.cursorVisible) {
      this.cursorX = e.clientX;
      this.cursorY = e.clientY;
      this.cursorVisible = true;
    }

    const rawTarget = e.target as HTMLElement | null;
    const isInput = Boolean(rawTarget?.closest('input, textarea, select'));
    const rawContext = rawTarget?.closest<HTMLElement>('[data-fv-cursor]');
    let inHeroChrome = false;
    if (rawContext?.tagName === 'CANVAS') {
      const inRect = (el: HTMLElement | null) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top - 10 && e.clientY <= r.bottom + 8;
      };
      inHeroChrome =
        Boolean(rawTarget?.closest('.fv-hero-foot, .fv-hero-center')) ||
        inRect(this.root.querySelector<HTMLElement>('.fv-hero-foot')) ||
        inRect(this.root.querySelector<HTMLElement>('.fv-hero-center'));
    }
    const contextTarget = rawContext?.tagName === 'CANVAS' && inHeroChrome ? null : rawContext;
    // Only lock-brake upright on compact buttons/links (let the reticle keep spinning gracefully over full-bleed canvases!)
    const isInteractive = Boolean(
      rawTarget?.closest('a[href], button:not([disabled])') ||
      (contextTarget && contextTarget.tagName !== 'CANVAS')
    );
    const nextLabel = contextTarget?.dataset.fvCursor ?? '';

    this.cursorOverInput = isInput;
    this.cursorInteractive = isInteractive;

    const reticle = this.root.querySelector<HTMLElement>('#fv-reticle');
    const dot = this.root.querySelector<HTMLElement>('#fv-reticle-dot');
    const coords = this.root.querySelector<HTMLElement>('#fv-reticle-coords');
    const tag = this.root.querySelector<HTMLElement>('#fv-reticle-tag');

    // Dot snaps 1:1 to true pointer coordinates (zero-latency feel)
    if (dot) {
      dot.style.transform = `translate3d(${e.clientX}px, ${e.clientY}px, 0)`;
    }
    if (reticle) {
      reticle.classList.toggle('is-visible', !isInput);
      reticle.classList.toggle('is-lock', isInteractive && !isInput);
      reticle.classList.toggle('is-tagged', Boolean(nextLabel) && !isInput);
    }
    if (coords && !nextLabel && !isInteractive) {
      coords.textContent = `${String(Math.round(e.clientX)).padStart(4, '0')}·${String(Math.round(e.clientY)).padStart(3, '0')}`;
    }
    if (nextLabel !== this.cursorLabel) {
      this.cursorLabel = nextLabel;
      if (tag) tag.textContent = nextLabel;
    }
  }

  private handlePointerDown(e: PointerEvent): void {
    if (e.button !== 0 || prefersReducedMotion() || !isFinePointer()) return;
    this.cursorSpinBoost = Math.min(130, this.cursorSpinBoost + 85);
    const reticle = this.root.querySelector<HTMLElement>('#fv-reticle');
    if (reticle) {
      reticle.classList.remove('is-press');
      void reticle.offsetWidth;
      reticle.classList.add('is-press');
    }
    const stamp = document.createElement('span');
    stamp.className = 'fv-ink-stamp';
    stamp.setAttribute('aria-hidden', 'true');
    stamp.style.transform = `translate3d(${e.clientX}px, ${e.clientY}px, 0)`;
    this.root.appendChild(stamp);
    window.setTimeout(() => stamp.remove(), 540);
  }

  private hideCursor(): void {
    this.cursorVisible = false;
    this.cursorLabel = '';
    this.cursorInteractive = false;
    this.cursorSpinBoost = 0;
    const reticle = this.root.querySelector<HTMLElement>('#fv-reticle');
    reticle?.classList.remove('is-visible', 'is-lock', 'is-tagged', 'is-press');
    const tag = this.root.querySelector<HTMLElement>('#fv-reticle-tag');
    if (tag) tag.textContent = '';
  }

  private tick(now: number): void {
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTs) / 1000));
    this.lastTs = now;

    // 1. Scroll-velocity reactive reversible marquee (Osmo pattern)
    this.scrollVel *= Math.pow(0.025, dt);
    const rail = this.root.querySelector<HTMLElement>('#fv-marquee-rail');
    if (rail && !this.tickerPaused) {
      const halfW = rail.scrollWidth * 0.5;
      if (halfW > 0) {
        const speed = 34 * this.tickerDir + this.scrollVel * 1.1;
        this.tickerOffset = ((this.tickerOffset + speed * dt) % halfW + halfW) % halfW;
        const skew = Math.max(-3.5, Math.min(3.5, this.scrollVel * 0.018));
        rail.style.transform = `translate3d(${-this.tickerOffset.toFixed(2)}px, 0, 0) skewX(${skew.toFixed(2)}deg)`;
      }
    }

    // 2. Damped drafting reticle frame (tight 14px max drift clamp so dot NEVER detaches!) & HUD
    const frame = this.root.querySelector<HTMLElement>('#fv-reticle-frame');
    const hud = this.root.querySelector<HTMLElement>('#fv-reticle-hud');
    if (this.cursorVisible && !this.cursorOverInput) {
      const lambda = this.cursorInteractive ? 40 : 32;
      this.cursorX = damp(this.cursorX, this.cursorTx, lambda, dt);
      this.cursorY = damp(this.cursorY, this.cursorTy, lambda, dt);
      const dx = this.cursorX - this.cursorTx;
      const dy = this.cursorY - this.cursorTy;
      const dist = Math.hypot(dx, dy);
      if (dist > 14) {
        const s = 14 / dist;
        this.cursorX = this.cursorTx + dx * s;
        this.cursorY = this.cursorTy + dy * s;
      }
      this.cursorSpinBoost *= Math.pow(0.06, dt);
      if (this.cursorInteractive) {
        const lockAngle = Math.round(this.cursorAngle / 90) * 90;
        this.cursorAngle = damp(this.cursorAngle, lockAngle, 12, dt);
      } else {
        this.cursorAngle += (42 + this.cursorSpinBoost) * dt;
        if (this.cursorAngle > 3600) this.cursorAngle -= 3600;
      }
      if (frame) {
        frame.style.transform = `translate3d(${this.cursorX.toFixed(1)}px, ${this.cursorY.toFixed(1)}px, 0) rotate(${this.cursorAngle.toFixed(2)}deg)`;
      }
      if (hud) {
        const flipX = this.cursorTx > window.innerWidth - 156 ? -138 : 24;
        const flipY = this.cursorTy > window.innerHeight - 48 ? -30 : 22;
        hud.style.transform = `translate3d(${(this.cursorTx + flipX).toFixed(1)}px, ${(this.cursorTy + flipY).toFixed(1)}px, 0)`;
      }
    }

    // 3. Floating stacked preview plate with damped lag + velocity tilt (±3.2 deg)
    const preview = this.root.querySelector<HTMLElement>('#fv-float-preview');
    if (preview && this.floatActive) {
      const prevX = this.floatX;
      this.floatX = damp(this.floatX, this.floatTx, 12, dt);
      this.floatY = damp(this.floatY, this.floatTy, 12, dt);
      this.floatVx = (this.floatX - prevX) / dt;
      const tilt = Math.max(-3.2, Math.min(3.2, this.floatVx * 0.007));
      preview.style.transform = `translate3d(${this.floatX.toFixed(1)}px, ${this.floatY.toFixed(1)}px, 0) rotate(${tilt.toFixed(2)}deg)`;
    }

    this.rafId = requestAnimationFrame((t) => this.tick(t));
  }

  public getActiveFloatSlide(): number {
    return this.floatSlideIdx;
  }
}
