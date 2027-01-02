/**
 * Zero-dependency Canvas 2D Plotter ASCII & 8x8 Bayer Risograph Proof engine.
 * - Pre-rendered 3-row offscreen Glyph Atlas (quiet ink / active ink / cinnabar crest)
 * - Double-buffered Float32Array 2D discrete wave equation with calligraphic wake + click ripples
 * - Dirty-cell redraw + IntersectionObserver + visibilitychange + idle energy auto-sleep (< 2 ms/frame)
 * - Explicit monospace stack avoiding Geist Mono's missing U+2500-U+257F box-drawing glyphs
 */

export type AsciiTheme = 'light' | 'dark';
export type AsciiGlyphMode = 'dots' | 'strokes';

const GLYPH_MODES: Record<AsciiGlyphMode, readonly string[]> = {
  dots: [' ', ' ', '·', '·', ':', '+', '×', '◇'],
  strokes: [' ', ' ', '·', '─', '│', '╱', '╲', '┼'],
};

const ASCII_FONT_STACK = '"IBM Plex Mono", "Cascadia Mono", "SFMono-Regular", ui-monospace, monospace';

const BAYER_8X8: readonly number[] = [
  0, 32, 8, 40, 2, 34, 10, 42,
  48, 16, 56, 24, 50, 18, 58, 26,
  12, 44, 4, 36, 14, 46, 6, 38,
  60, 28, 52, 20, 62, 30, 54, 22,
  3, 35, 11, 43, 1, 33, 9, 41,
  51, 19, 59, 27, 49, 17, 57, 25,
  15, 47, 7, 39, 13, 45, 5, 37,
  63, 31, 55, 23, 61, 29, 53, 21,
];

/** Static geometric A·S Braille colophon specimen (aria-hidden, pure decorative mark). */
export const BRAILLE_COLOPHON_MARK = [
  '⠀⢀⣴⣶⣶⣦⡀⠀   ⠀⢀⣴⣶⣶⣦⡀',
  '⠀⣾⠃⠀⠀⠘⣷⠀   ⠀⣿⠁⠀⠀⠉⠁',
  '⠀⣿⣤⣤⣤⣤⣿⠀ ⣿ ⠀⠻⣷⣶⣤⡀⠀',
  '⠀⣿⠉⠉⠉⠉⣿⠀   ⠀⠀⠉⠉⠙⣿⠀',
  '⠀⣿⠀⠀⠀⠀⣿⠀   ⠀⣷⣤⣤⣴⡿⠀',
  '⠀⠛⠀⠀⠀⠀⠛⠀   ⠀⠈⠛⠛⠛⠁⠀',
].join('\n');

function prefersReduced(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function isCoarse(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
}

export interface PlotterAsciiOptions {
  theme: AsciiTheme;
  mode?: AsciiGlyphMode;
  onCellMove?: (col: number, row: number) => void;
}

/**
 * Quiet, paper-integrated Plotter ASCII field driven by a damped 2D wave equation.
 * Keeps >= 70% calm stillness at rest, ripples softly under cursor or click, and sleeps when idle.
 */
export class PlotterAsciiField {
  private readonly ctx: CanvasRenderingContext2D | null;
  private atlas: HTMLCanvasElement;
  private cols = 0;
  private rows = 0;
  private cellW = 18;
  private cellH = 22;
  private cssW = 0;
  private cssH = 0;
  private dpr = 1;
  private curr = new Float32Array(0);
  private prev = new Float32Array(0);
  private cache = new Uint8Array(0);

  private theme: AsciiTheme;
  private mode: AsciiGlyphMode;
  private active = false;
  private inView = true;
  private rafId = 0;
  private lastTs = 0;
  private phase = 0;
  private scrollShear = 0;
  private lastScrollY = 0;
  private lastPtrX = -999;
  private lastPtrY = -999;
  private ptrCol = -1;
  private ptrRow = -1;
  private idleFrames = 0;
  private resizeObs: ResizeObserver | null = null;
  private viewObs: IntersectionObserver | null = null;
  private readonly onCellMove?: (col: number, row: number) => void;

  private readonly onPtrMoveBound = (e: PointerEvent) => this.handlePointerMove(e);
  private readonly onPtrDownBound = (e: PointerEvent) => this.handlePointerDown(e);
  private readonly onScrollBound = () => this.handleScroll();
  private readonly onVisBound = () => this.handleVisibility();

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly host: HTMLElement,
    opts: PlotterAsciiOptions
  ) {
    this.ctx = canvas.getContext('2d', { alpha: true });
    this.theme = opts.theme;
    this.mode = opts.mode ?? 'dots';
    this.onCellMove = opts.onCellMove;
    this.atlas = document.createElement('canvas');
  }

  public start(): void {
    if (this.active || !this.ctx) return;
    this.active = true;
    this.lastScrollY = window.scrollY || 0;
    this.resize();
    this.paintAll(true);

    this.resizeObs = new ResizeObserver(() => {
      this.resize();
      this.paintAll(true);
    });
    this.resizeObs.observe(this.host);

    if ('IntersectionObserver' in window) {
      this.viewObs = new IntersectionObserver(
        (entries) => {
          this.inView = entries.some((e) => e.isIntersecting);
          if (this.inView && !prefersReduced()) this.wake();
        },
        { threshold: 0 }
      );
      this.viewObs.observe(this.host);
    }

    document.addEventListener('visibilitychange', this.onVisBound);
    if (!prefersReduced() && !isCoarse()) {
      this.host.addEventListener('pointermove', this.onPtrMoveBound, { passive: true });
      this.host.addEventListener('pointerdown', this.onPtrDownBound, { passive: true });
      window.addEventListener('scroll', this.onScrollBound, { passive: true });
      // Seed one delicate opening ripple across the upper-right Ma whitespace
      this.dropStone(Math.floor(this.cols * 0.72), Math.floor(this.rows * 0.34), 1.65);
      this.wake();
    }
  }

  public destroy(): void {
    this.active = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    this.resizeObs?.disconnect();
    this.resizeObs = null;
    this.viewObs?.disconnect();
    this.viewObs = null;
    document.removeEventListener('visibilitychange', this.onVisBound);
    this.host.removeEventListener('pointermove', this.onPtrMoveBound);
    this.host.removeEventListener('pointerdown', this.onPtrDownBound);
    window.removeEventListener('scroll', this.onScrollBound);
  }

  public setTheme(next: AsciiTheme): void {
    if (next === this.theme) return;
    this.theme = next;
    this.buildAtlas();
    this.paintAll(true);
  }

  public toggleMode(): AsciiGlyphMode {
    this.mode = this.mode === 'dots' ? 'strokes' : 'dots';
    this.buildAtlas();
    this.dropStone(Math.floor(this.cols * 0.5), Math.floor(this.rows * 0.4), 1.8);
    this.paintAll(true);
    this.wake();
    return this.mode;
  }

  public pulseCenter(): void {
    if (prefersReduced()) return;
    this.dropStone(Math.floor(this.cols * 0.56), Math.floor(this.rows * 0.38), 2.1);
    this.wake();
  }

  public getMode(): AsciiGlyphMode {
    return this.mode;
  }

  private resize(): void {
    const rect = this.host.getBoundingClientRect();
    const w = Math.max(320, Math.round(rect.width));
    const h = Math.max(260, Math.round(rect.height));
    if (w === this.cssW && h === this.cssH && this.cols > 0) return;

    this.cssW = w;
    this.cssH = h;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);

    this.cellW = w < 640 ? 22 : 20;
    this.cellH = w < 640 ? 24 : 24;
    this.cols = Math.max(12, Math.ceil(w / this.cellW));
    this.rows = Math.max(10, Math.ceil(h / this.cellH));

    const len = this.cols * this.rows;
    this.curr = new Float32Array(len);
    this.prev = new Float32Array(len);
    this.cache = new Uint8Array(len);
    this.cache.fill(255);
    this.buildAtlas();
  }

  /** Pre-renders 3 ink rows (0: quiet margin, 1: active sumi/parchment, 2: rare cinnabar crest). */
  private buildAtlas(): void {
    const glyphs = GLYPH_MODES[this.mode];
    const dpr = this.dpr;
    const cw = Math.round(this.cellW * dpr);
    const ch = Math.round(this.cellH * dpr);
    this.atlas.width = cw * glyphs.length;
    this.atlas.height = ch * 3;
    const aCtx = this.atlas.getContext('2d');
    if (!aCtx) return;

    aCtx.clearRect(0, 0, this.atlas.width, this.atlas.height);
    const isLight = this.theme === 'light';
    const colors = isLight
      ? ['rgba(30, 28, 26, 0.20)', 'rgba(30, 28, 26, 0.48)', 'rgba(166, 47, 27, 0.82)']
      : ['rgba(240, 235, 225, 0.18)', 'rgba(240, 235, 225, 0.46)', 'rgba(229, 90, 66, 0.82)'];

    const px = Math.round((isLight ? 12.5 : 12.5) * dpr);
    aCtx.font = `400 ${px}px ${ASCII_FONT_STACK}`;
    aCtx.textAlign = 'center';
    aCtx.textBaseline = 'middle';

    for (let tier = 0; tier < 3; tier++) {
      aCtx.fillStyle = colors[tier] ?? colors[0] ?? '#1e1c1a';
      const cy = tier * ch + ch * 0.5;
      for (let i = 0; i < glyphs.length; i++) {
        const g = glyphs[i];
        if (!g || g === ' ') continue;
        aCtx.fillText(g, i * cw + cw * 0.5, cy);
      }
    }
  }

  private dropStone(cx: number, cy: number, amp: number): void {
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x <= 1 || x >= this.cols - 2 || y <= 1 || y >= this.rows - 2) continue;
        const d = Math.hypot(dx, dy);
        if (d <= 2.2) {
          const pIdx = y * this.cols + x;
          this.prev[pIdx] = (this.prev[pIdx] ?? 0) + amp * (1 - d / 2.6);
        }
      }
    }
  }

  private handlePointerMove(e: PointerEvent): void {
    const rect = this.host.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    if (x < 0 || y < 0 || x > rect.width || y > rect.height) return;

    const col = Math.min(this.cols - 1, Math.max(0, Math.floor(x / this.cellW)));
    const row = Math.min(this.rows - 1, Math.max(0, Math.floor(y / this.cellH)));
    if (col !== this.ptrCol || row !== this.ptrRow) {
      this.ptrCol = col;
      this.ptrRow = row;
      this.onCellMove?.(col + 1, row + 1);
    }

    const dx = this.lastPtrX > -500 ? x - this.lastPtrX : 0;
    const dy = this.lastPtrY > -500 ? y - this.lastPtrY : 0;
    this.lastPtrX = x;
    this.lastPtrY = y;
    const speed = Math.min(18, Math.hypot(dx, dy));
    if (speed > 0.8 && col > 1 && col < this.cols - 2 && row > 1 && row < this.rows - 2) {
      const pIdx = row * this.cols + col;
      this.prev[pIdx] = (this.prev[pIdx] ?? 0) + 0.24 + speed * 0.048;
      this.wake();
    }
  }

  private handlePointerDown(e: PointerEvent): void {
    if ((e.target as HTMLElement | null)?.closest('a, button')) return;
    const rect = this.host.getBoundingClientRect();
    const col = Math.floor((e.clientX - rect.left) / this.cellW);
    const row = Math.floor((e.clientY - rect.top) / this.cellH);
    this.dropStone(col, row, 2.0);
    this.wake();
  }

  private handleScroll(): void {
    const y = window.scrollY || 0;
    const dy = y - this.lastScrollY;
    this.lastScrollY = y;
    if (Math.abs(dy) > 1) {
      this.scrollShear = Math.max(-1.6, Math.min(1.6, this.scrollShear + dy * 0.008));
      this.wake();
    }
  }

  private handleVisibility(): void {
    if (document.hidden && this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    } else if (!document.hidden && this.inView && !prefersReduced()) {
      this.wake();
    }
  }

  private wake(): void {
    if (!this.active || document.hidden || this.rafId || prefersReduced() || isCoarse()) return;
    this.idleFrames = 0;
    this.lastTs = performance.now();
    this.rafId = requestAnimationFrame((t) => this.tick(t));
  }

  private tick(now: number): void {
    this.rafId = 0;
    if (!this.active || !this.inView || document.hidden) return;
    const dt = Math.min(0.032, Math.max(0.004, (now - this.lastTs) / 1000));
    this.lastTs = now;
    this.phase += dt * 0.42;
    this.scrollShear *= Math.pow(0.08, dt);

    // Double-buffered discrete 2D wave step (damping = 0.962)
    const cols = this.cols;
    const rows = this.rows;
    const curr = this.curr;
    const prev = this.prev;
    let maxEnergy = Math.abs(this.scrollShear) * 0.1;

    for (let y = 1; y < rows - 1; y++) {
      const rowOff = y * cols;
      for (let x = 1; x < cols - 1; x++) {
        const i = rowOff + x;
        const next = ((prev[i - 1]! + prev[i + 1]! + prev[i - cols]! + prev[i + cols]!) * 0.5 - curr[i]!) * 0.96;
        curr[i] = next;
        const a = Math.abs(next);
        if (a > maxEnergy) maxEnergy = a;
      }
    }
    this.prev = curr;
    this.curr = prev;

    const changed = this.paintAll(false);
    if (maxEnergy < 0.012 && changed === 0) {
      this.idleFrames += 1;
    } else {
      this.idleFrames = 0;
    }
    // Sleep cleanly once waves settle to zero idle CPU
    if (this.idleFrames < 32) {
      this.rafId = requestAnimationFrame((t) => this.tick(t));
    }
  }

  private paintAll(force: boolean): number {
    const ctx = this.ctx;
    if (!ctx || this.cols === 0 || this.rows === 0) return 0;

    const dpr = this.dpr;
    const cw = Math.round(this.cellW * dpr);
    const ch = Math.round(this.cellH * dpr);
    const maxGlyph = GLYPH_MODES[this.mode].length - 1;
    const cols = this.cols;
    const rows = this.rows;
    const field = this.prev;
    let dirty = 0;

    if (force) {
      ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      this.cache.fill(255);
    }

    for (let y = 0; y < rows; y++) {
      const ny = y / Math.max(1, rows - 1);
      for (let x = 0; x < cols; x++) {
        const nx = x / Math.max(1, cols - 1);
        const i = y * cols + x;

        // Calm editorial contour base anchored quietly toward the right/upper-right Ma space
        const wave = field[i] ?? 0;
        const energy = Math.abs(wave);
        const calmField =
          (Math.sin(nx * 5.2 + ny * 3.1 + this.phase * 0.6 + this.scrollShear) *
            Math.cos(ny * 4.4 - nx * 2.2) +
            1) *
          0.5;
        // Fade strongly near bottom-left headline & plate strip to preserve 75%+ pure paper
        const mask = Math.max(0.08, Math.min(1, nx * 1.15 + (1 - ny) * 0.52 - 0.36));
        const quietDot = x % 2 === 0 && y % 2 === 0 ? 0.19 * mask * (0.45 + calmField * 0.55) : 0;

        let val = quietDot + energy * 0.88;
        if (val > 1) val = 1;

        let gIdx = Math.min(maxGlyph, Math.floor(val * (maxGlyph + 0.35)));
        let tier = 0;
        if (energy > 0.58) {
          tier = 2; // rare cinnabar crest (top ~3-4%)
          gIdx = Math.max(4, gIdx);
        } else if (energy > 0.14) {
          tier = 1;
          gIdx = Math.max(2, gIdx);
        } else if (gIdx > 2) {
          gIdx = 2; // keep resting sheet ultra-whisper quiet
        }

        const packed = (tier << 4) | gIdx;
        if (!force && this.cache[i] === packed) continue;
        this.cache[i] = packed;
        dirty += 1;

        const dx = x * cw;
        const dy = y * ch;
        if (!force) ctx.clearRect(dx, dy, cw, ch);
        if (gIdx > 1) {
          ctx.drawImage(this.atlas, gIdx * cw, tier * ch, cw, ch, dx, dy, cw, ch);
        }
      }
    }
    return dirty;
  }
}

/**
 * Renders a crisp 8x8 Bayer-dithered duotone ASCII / Risograph proof of an HTMLImageElement
 * onto an overlay <canvas>. Pure Canvas 2D, < 10 ms one-shot draw on toggle.
 */
export function renderBayerProofCanvas(
  img: HTMLImageElement,
  canvas: HTMLCanvasElement,
  theme: AsciiTheme,
  colors?: { paper: string; ink: string; accent: string }
): boolean {
  if (!img.complete || img.naturalWidth === 0) return false;
  const rect = canvas.getBoundingClientRect();
  const cssW = Math.max(120, Math.round(rect.width || 640));
  const cssH = Math.max(80, Math.round(rect.height || 400));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);

  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const isLight = theme === 'light';
  const paper = colors?.paper ?? (isLight ? '#f4f0e6' : '#141210');
  const ink = colors?.ink ?? (isLight ? '#1e1c1a' : '#f0ebe1');
  const spot = colors?.accent ?? (isLight ? '#a62f1b' : '#e55a42');

  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, cssW, cssH);

  // Sample image at fine monospace cell grid matching aspect ratio
  const cellW = Math.max(5, Math.round(cssW / 108));
  const cellH = Math.round(cellW * 1.32);
  const cols = Math.floor(cssW / cellW);
  const rows = Math.floor(cssH / cellH);
  if (cols < 8 || rows < 6) return false;

  const sample = document.createElement('canvas');
  sample.width = cols;
  sample.height = rows;
  const sCtx = sample.getContext('2d');
  if (!sCtx) return false;

  // Center-cover draw mirroring object-fit: cover
  const ir = img.naturalWidth / img.naturalHeight;
  const cr = cols / rows;
  let sx = 0;
  let sy = 0;
  let sw = img.naturalWidth;
  let sh = img.naturalHeight;
  if (ir > cr) {
    sw = sh * cr;
    sx = (img.naturalWidth - sw) * 0.5;
  } else {
    sh = sw / cr;
    sy = (img.naturalHeight - sh) * 0.5;
  }
  sCtx.drawImage(img, sx, sy, sw, sh, 0, 0, cols, rows);
  const data = sCtx.getImageData(0, 0, cols, rows).data;

  const ramp = ' .:-=+*#%@';
  const fontSize = Math.max(7, Math.round(cellH * 0.92));
  ctx.font = `500 ${fontSize}px ${ASCII_FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Two-pass batch: ink layer first, rare cinnabar edge-contrast spot pass second (<= 5%)
  ctx.fillStyle = ink;
  const spotCells: Array<[number, number, string]> = [];

  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const p = (y * cols + x) * 4;
      const r = data[p] ?? 0;
      const g = data[p + 1] ?? 0;
      const b = data[p + 2] ?? 0;
      const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

      // Invert ramp polarity on warm paper so dark shadows hold dense ink; gamma lifts bright UIs
      const baseDensity = isLight ? 1 - lum : lum;
      const pR = (y * cols + Math.min(cols - 1, x + 1)) * 4;
      const pD = (Math.min(rows - 1, y + 1) * cols + x) * 4;
      const lumR = (0.2126 * (data[pR] ?? r) + 0.7152 * (data[pR + 1] ?? g) + 0.0722 * (data[pR + 2] ?? b)) / 255;
      const lumD = (0.2126 * (data[pD] ?? r) + 0.7152 * (data[pD + 1] ?? g) + 0.0722 * (data[pD + 2] ?? b)) / 255;
      const edge = Math.min(1, Math.hypot(lum - lumR, lum - lumD) * 3.2);

      // Blend structural contour edges with tonal Bayer dithering for crisp UI blueprints
      const toned = Math.pow(baseDensity, 0.72) * 0.78 + edge * 0.65;
      const threshold = (BAYER_8X8[(y & 7) * 8 + (x & 7)]! + 0.5) / 64;
      const dithered = Math.max(0, Math.min(1, toned + (threshold - 0.5) * 0.28));
      const idx = Math.floor(dithered * (ramp.length - 1));
      const ch = ramp[idx];
      if (!ch || ch === ' ') continue;

      if (edge > 0.32 && (x + y) % 2 === 0 && spotCells.length < cols * rows * 0.05) {
        spotCells.push([x * cellW + cellW * 0.5 + 0.7, y * cellH + cellH * 0.5, ch]);
      } else {
        ctx.fillText(ch, x * cellW + cellW * 0.5, y * cellH + cellH * 0.5);
      }
    }
  }

  if (spotCells.length) {
    ctx.fillStyle = spot;
    for (const [cx, cy, ch] of spotCells) {
      ctx.fillText(ch, cx, cy);
    }
  }
  return true;
}

/**
 * Renders a high-DPI circular ASCII halftone portrait tailored for Kyoto Washi (Light)
 * and Sumi (Dark) themes. Pure Canvas 2D one-shot draw (0% idle CPU).
 */
export function renderCircularAsciiPortrait(
  img: HTMLImageElement,
  canvas: HTMLCanvasElement,
  theme: AsciiTheme,
  colors?: { paper: string; ink: string }
): boolean {
  if (!img.complete || img.naturalWidth === 0) return false;
  const size = Math.max(180, Math.round(canvas.getBoundingClientRect().width || 240));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(size * dpr);
  canvas.height = Math.round(size * dpr);

  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const isLight = theme === 'light';
  const paper = colors?.paper ?? (isLight ? '#f4f0e6' : '#141210');
  const ink = colors?.ink ?? (isLight ? '#1e1c1a' : '#f0ebe1');

  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.beginPath();
  ctx.arc(size * 0.5, size * 0.5, size * 0.495, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, size, size);

  // Fine square-proportioned grid so eyes, glasses, brows, and collar stay razor-sharp
  const cols = size < 170 ? 50 : 62;
  const cellW = size / cols;
  const cellH = cellW * 1.1;
  const rows = Math.ceil(size / cellH);

  const sample = document.createElement('canvas');
  sample.width = cols;
  sample.height = rows;
  const sCtx = sample.getContext('2d');
  if (!sCtx) {
    ctx.restore();
    return false;
  }

  // Slight zoom inside the already circular portrait to ensure clean edge-to-edge fill
  const inset = img.naturalWidth * 0.03;
  sCtx.drawImage(
    img,
    inset,
    inset,
    img.naturalWidth - inset * 2,
    img.naturalHeight - inset * 2,
    0,
    0,
    cols,
    rows
  );
  const data = sCtx.getImageData(0, 0, cols, rows).data;

  // Luminance buffer for smooth edge-contrast sharpening (keeps glasses, brows, collar crisp)
  const lumBuf = new Float32Array(cols * rows);
  for (let i = 0; i < cols * rows; i++) {
    const p = i * 4;
    const a = (data[p + 3] ?? 255) / 255;
    const r = data[p] ?? 0;
    const g = data[p + 1] ?? 0;
    const b = data[p + 2] ?? 0;
    const l = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    lumBuf[i] = a < 0.25 ? (isLight ? 0.98 : 0.04) : l;
  }

  const ramp = ' .:-=+*#%@';
  const fontSize = Math.max(4.4, cellH * 1.1);
  ctx.font = `700 ${fontSize.toFixed(2)}px ${ASCII_FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = ink;

  const cx = size * 0.5;
  const cy = size * 0.5;
  const maxR = size * 0.478;

  for (let y = 0; y < rows; y++) {
    const py = y * cellH + cellH * 0.5;
    for (let x = 0; x < cols; x++) {
      const px = x * cellW + cellW * 0.5;
      const dist = Math.hypot(px - cx, py - cy);
      if (dist > maxR) continue;

      const i = y * cols + x;
      const l = lumBuf[i] ?? 0;
      const lR = lumBuf[y * cols + Math.min(cols - 1, x + 1)] ?? l;
      const lD = lumBuf[Math.min(rows - 1, y + 1) * cols + x] ?? l;
      const edge = Math.min(1, Math.hypot(l - lR, l - lD) * 2.9);

      // Contrast S-curve calibrated per polarity so face, hair, and glasses separate cleanly from the studio backdrop
      const norm = Math.max(0, Math.min(1, (l - 0.12) / 0.78));
      const baseDensity = isLight
        ? Math.pow(1 - norm, 1.32)
        : Math.pow(norm, 0.86);
      const density = Math.max(0, Math.min(1, baseDensity * 0.94 + edge * 0.34));
      const idx = Math.round(density * (ramp.length - 1));
      const ch = ramp[idx];
      if (!ch || ch === ' ') continue;

      ctx.fillText(ch, px, py);
    }
  }

  ctx.restore();
  return true;
}
