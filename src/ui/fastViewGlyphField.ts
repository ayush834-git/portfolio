/**
 * "The Unspooling Colophon" — Whisper-quiet persistent ASCII / 8-dot Braille stream.
 * - Zero extra WebGL contexts (crisp device-pixel-snapped Canvas 2D overlay).
 * - Fades in silently as the WebGL2 hero monolith recedes past the first fold.
 * - Sparse margin-weighted flow (center reading column gently cleared for WCAG AA calm).
 * - Analytic trigonometric curl drift + scroll-velocity breeze + gentle cursor parting.
 * - Slows peacefully toward horizontal stillness at the Contact colophon.
 * - Full prefers-reduced-motion static frame + visibilitychange pause + instant pigment sync.
 */

import type { Pigment } from './fastViewPigments.ts';

interface GlyphParticle {
  x: number; // normalized 0..1 across viewport
  y: number; // normalized 0..1 across viewport
  vx: number;
  vy: number;
  depth: number; // 0.3..1.0 parallax & scale
  seed: number;
  accent: boolean;
  marginBias: number; // -1 left margin, +1 right margin, 0 ambient
}

const ASCII_FONT = '"IBM Plex Mono", "Cascadia Mono", "SFMono-Regular", ui-monospace, monospace';
const FLOW_DOTS = ['·', '·', '·', ':', '⠁', '⠄', '⠒', '⠔'];

function prefersReduced(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export class UnspoolingGlyphField {
  private readonly ctx: CanvasRenderingContext2D | null;
  private particles: GlyphParticle[] = [];
  private cssW = 0;
  private cssH = 0;
  private dpr = 1;
  private active = false;
  private rafId = 0;
  private lastTs = 0;
  private time = 0;
  private lastScrollY = 0;
  private scrollVel = 0;
  private scrollNorm = 0;
  private ptrX = -999;
  private ptrY = -999;
  private ptrActive = false;
  private pigment: Pigment;

  private readonly onResizeBound = () => this.resize();
  private readonly onScrollBound = () => this.handleScroll();
  private readonly onPtrMoveBound = (e: PointerEvent) => this.handlePointerMove(e);
  private readonly onPtrLeaveBound = () => { this.ptrActive = false; };
  private readonly onVisBound = () => this.handleVisibility();

  constructor(private readonly canvas: HTMLCanvasElement, initialPigment: Pigment) {
    this.ctx = canvas.getContext('2d', { alpha: true });
    this.pigment = initialPigment;
  }

  public start(): void {
    if (this.active || !this.ctx) return;
    this.active = true;
    this.lastScrollY = window.scrollY || 0;
    this.resize();
    this.initParticles();
    this.handleScroll();
    this.draw();

    window.addEventListener('resize', this.onResizeBound, { passive: true });
    window.addEventListener('scroll', this.onScrollBound, { passive: true });
    window.addEventListener('pointermove', this.onPtrMoveBound, { passive: true });
    document.addEventListener('pointerleave', this.onPtrLeaveBound);
    document.addEventListener('visibilitychange', this.onVisBound);

    if (!prefersReduced()) {
      this.lastTs = performance.now();
      this.rafId = requestAnimationFrame((t) => this.tick(t));
    }
  }

  public destroy(): void {
    this.active = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    window.removeEventListener('resize', this.onResizeBound);
    window.removeEventListener('scroll', this.onScrollBound);
    window.removeEventListener('pointermove', this.onPtrMoveBound);
    document.removeEventListener('pointerleave', this.onPtrLeaveBound);
    document.removeEventListener('visibilitychange', this.onVisBound);
  }

  public setPigment(next: Pigment, drawSync = true): void {
    this.pigment = next;
    if (drawSync && this.ctx) this.draw();
  }

  private resize(): void {
    const w = Math.max(320, window.innerWidth || 1280);
    const h = Math.max(420, window.innerHeight || 720);
    this.dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    if (w === this.cssW && h === this.cssH) return;
    this.cssW = w;
    this.cssH = h;
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    if (this.particles.length) this.initParticles();
  }

  private initParticles(): void {
    const count = this.cssW < 768 ? 54 : 138;
    this.particles = [];
    for (let i = 0; i < count; i++) {
      // Deterministic-feeling golden-ratio scatter heavily favoring calm left/right margins
      const seed = (i * 0.61803398875) % 1;
      const bandRoll = (i * 0.381966) % 1;
      let x: number;
      let marginBias = 0;
      if (bandRoll < 0.38) {
        x = Math.pow(Math.random(), 1.15) * 0.22;
        marginBias = -1;
      } else if (bandRoll < 0.76) {
        x = 1 - Math.pow(Math.random(), 1.15) * 0.22;
        marginBias = 1;
      } else {
        x = 0.2 + Math.random() * 0.6;
        marginBias = 0;
      }
      this.particles.push({
        x,
        y: Math.random(),
        vx: 0,
        vy: 0,
        depth: 0.35 + ((i * 0.2718) % 0.65),
        seed: seed * Math.PI * 2,
        accent: i % 15 === 0,
        marginBias,
      });
    }
  }

  private handleScroll(): void {
    const y = window.scrollY || document.documentElement.scrollTop || 0;
    const dy = y - this.lastScrollY;
    this.lastScrollY = y;
    const maxS = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    this.scrollNorm = Math.max(0, Math.min(1, y / maxS));
    this.scrollVel = Math.max(-0.55, Math.min(0.55, this.scrollVel + dy * 0.0014));
  }

  private handlePointerMove(e: PointerEvent): void {
    this.ptrX = e.clientX;
    this.ptrY = e.clientY;
    this.ptrActive = true;
  }

  private handleVisibility(): void {
    if (document.hidden && this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    } else if (!document.hidden && this.active && !prefersReduced() && !this.rafId) {
      this.lastTs = performance.now();
      this.rafId = requestAnimationFrame((t) => this.tick(t));
    }
  }

  private tick(now: number): void {
    this.rafId = 0;
    if (!this.active || document.hidden) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTs) / 1000));
    this.lastTs = now;
    this.time += dt;
    this.scrollVel *= Math.pow(0.04, dt);
    if (Math.abs(this.scrollVel) < 0.0005) this.scrollVel = 0;

    // Gentle calm-down near Contact colophon (bottom 14% of page)
    const contactCalm = this.scrollNorm > 0.84 ? Math.max(0.18, 1 - (this.scrollNorm - 0.84) * 5.2) : 1.0;

    for (const p of this.particles) {
      // Smooth analytic curl-like flow field (zero noise texture fetches)
      const fx = Math.sin(p.y * 5.2 + this.time * 0.32 + p.seed) * 0.011;
      const fy = Math.cos(p.x * 4.6 - this.time * 0.24 + p.seed * 0.7) * 0.0085 + 0.0065;
      let ax = fx * contactCalm;
      let ay = (fy - this.scrollVel * 0.065) * p.depth * contactCalm;

      // Soft reed-like cursor parting (strictly clamped so flicks never explode)
      if (this.ptrActive) {
        const px = p.x * this.cssW;
        const py = p.y * this.cssH;
        const dx = px - this.ptrX;
        const dy = py - this.ptrY;
        const dist = Math.hypot(dx, dy);
        const radius = 148;
        if (dist > 1 && dist < radius) {
          const push = Math.pow(1 - dist / radius, 2) * 0.14;
          ax += (dx / dist) * push;
          ay += (dy / dist) * push;
        }
      }

      // Gently pull margin particles back toward their serene outer lanes
      if (p.marginBias < 0 && p.x > 0.25) ax -= (p.x - 0.25) * 0.02;
      if (p.marginBias > 0 && p.x < 0.75) ax += (0.75 - p.x) * 0.02;

      p.vx = Math.max(-0.18, Math.min(0.18, (p.vx + ax * dt) * Math.pow(0.16, dt)));
      p.vy = Math.max(-0.22, Math.min(0.22, (p.vy + ay * dt) * Math.pow(0.16, dt)));
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      if (p.y > 1.04) { p.y = -0.04; }
      else if (p.y < -0.04) { p.y = 1.04; }
      if (p.x > 1.04) { p.x = -0.04; }
      else if (p.x < -0.04) { p.x = 1.04; }
    }

    this.draw();
    this.rafId = requestAnimationFrame((t) => this.tick(t));
  }

  private draw(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const W = this.cssW;
    const H = this.cssH;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // Hero stays spotless (WebGL2 monolith owns it); unspool smoothly past 40% of viewport height
    const vh = Math.max(480, window.innerHeight || 900);
    const y = window.scrollY || 0;
    const heroFade = Math.max(0.08, Math.min(1, (y - vh * 0.18) / (vh * 0.62)));
    const isLight = this.pigment.polarity === 'light';
    const baseInk = this.pigment.hex.particle;
    const accHex = this.pigment.hex.accent;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `400 12px ${ASCII_FONT}`;

    // Batch neutral glyphs vs rare accent glyphs (2 fillStyle switches total)
    for (let pass = 0; pass < 2; pass++) {
      ctx.fillStyle = pass === 0 ? baseInk : accHex;
      for (const p of this.particles) {
        if ((pass === 1) !== p.accent) continue;

        const px = Math.round(p.x * W);
        const py = Math.round(p.y * H);

        // Reading-column calm envelope: whisper-soft center, clear delicate rhythm in outer margins
        const centerDist = Math.abs(p.x - 0.5) * 2; // 0 center .. 1 edge
        const marginBoost = 0.14 + Math.pow(Math.min(1, centerDist / 0.88), 1.5) * 0.86;
        const rawAlpha = (isLight ? 0.52 : 0.46) * p.depth * marginBoost * heroFade * (p.accent ? 1.2 : 1);
        const alpha = Math.min(isLight ? 0.56 : 0.50, rawAlpha);
        if (alpha < 0.03) continue;

        const speed = Math.hypot(p.vx, p.vy);
        let ch: string;
        if (speed > 0.022 || Math.abs(this.scrollVel) > 0.06) {
          // Direction-aware calligraphic stroke matching flow vector
          const ang = Math.atan2(p.vy, p.vx);
          const a = Math.abs(ang);
          if (a < 0.42 || a > 2.72) ch = '—';
          else if (a > 1.15 && a < 1.99) ch = '│';
          else ch = (p.vx * p.vy >= 0) ? '╲' : '╱';
        } else {
          const idx = Math.floor((Math.sin(p.seed + this.time * 0.5) * 0.5 + 0.5) * FLOW_DOTS.length);
          ch = FLOW_DOTS[idx % FLOW_DOTS.length] ?? '·';
        }

        ctx.globalAlpha = alpha;
        ctx.fillText(ch, px, py);
      }
    }
    ctx.globalAlpha = 1;
  }
}
