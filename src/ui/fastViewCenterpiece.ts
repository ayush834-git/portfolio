/**
 * High-DPI zero-dependency interactive 3D architectural centerpiece for Fast 2D View.
 * Inspired by igloo.inc's serene spatial artifact: a translucent faceted timber cabin
 * & geodesic contour pavilion orbiting softly in 3D with pointer tilt, drag momentum,
 * click-to-pulse amber illumination wave, subtle scroll unfold, and 0 KB Three.js.
 */

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface Projected {
  x: number;
  y: number;
  z: number;
  scale: number;
}

interface FaceDef {
  verts: number[];
  kind: 'roof' | 'wall' | 'window' | 'deck' | 'chimney';
}

interface EdgeDef {
  a: number;
  b: number;
  weight: number;
  warm?: boolean;
}

interface Particle {
  x: number;
  y: number;
  z: number;
  phase: number;
  speed: number;
  size: number;
  warm: boolean;
}

interface ContourRing {
  radius: number;
  y: number;
  amp: number;
  freq: number;
  phase: number;
  alpha: number;
}

function rotatePoint(p: Vec3, yaw: number, pitch: number): Vec3 {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const x1 = p.x * cy - p.z * sy;
  const z1 = p.x * sy + p.z * cy;
  const cx = Math.cos(pitch);
  const sx = Math.sin(pitch);
  const y2 = p.y * cx - z1 * sx;
  const z2 = p.y * sx + z1 * cx;
  return { x: x1, y: y2, z: z2 };
}

function normalize(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function buildCabinArtifact(): { verts: Vec3[]; faces: FaceDef[]; edges: EdgeDef[]; innerHearth: Vec3 } {
  // Architectural A-frame / log cabin pavilion + side porch + stone chimney (centered around origin)
  const verts: Vec3[] = [
    // Main cabin base (0..3)
    { x: -1.12, y: -0.56, z: -0.82 },
    { x: 1.12, y: -0.56, z: -0.82 },
    { x: 1.12, y: -0.56, z: 0.72 },
    { x: -1.12, y: -0.56, z: 0.72 },
    // Main eaves (4..7)
    { x: -1.12, y: 0.16, z: -0.82 },
    { x: 1.12, y: 0.16, z: -0.82 },
    { x: 1.12, y: 0.16, z: 0.72 },
    { x: -1.12, y: 0.16, z: 0.72 },
    // Gable ridge (8..9)
    { x: 0.0, y: 0.96, z: -0.82 },
    { x: 0.0, y: 0.96, z: 0.72 },
    // Overhanging roof eaves (10..15)
    { x: -1.34, y: 0.07, z: -1.04 },
    { x: 1.34, y: 0.07, z: -1.04 },
    { x: 1.34, y: 0.07, z: 0.96 },
    { x: -1.34, y: 0.07, z: 0.96 },
    { x: 0.0, y: 1.05, z: -1.06 },
    { x: 0.0, y: 1.05, z: 0.98 },
    // Left covered entry porch base/deck (16..19)
    { x: -1.86, y: -0.56, z: -0.18 },
    { x: -1.12, y: -0.56, z: -0.18 },
    { x: -1.12, y: -0.56, z: 0.72 },
    { x: -1.86, y: -0.56, z: 0.72 },
    // Porch roof corners & peak (20..24)
    { x: -1.94, y: -0.02, z: -0.26 },
    { x: -1.12, y: -0.02, z: -0.26 },
    { x: -1.12, y: -0.02, z: 0.80 },
    { x: -1.94, y: -0.02, z: 0.80 },
    { x: -1.52, y: 0.36, z: 0.80 },
    { x: -1.52, y: 0.36, z: -0.26 },
    // Front glowing window panes (26..37 — 3 panes)
    // Pane L (26..29)
    { x: -0.82, y: -0.26, z: 0.735 }, { x: -0.44, y: -0.26, z: 0.735 }, { x: -0.44, y: 0.06, z: 0.735 }, { x: -0.82, y: 0.06, z: 0.735 },
    // Pane M (30..33)
    { x: -0.19, y: -0.26, z: 0.735 }, { x: 0.19, y: -0.26, z: 0.735 }, { x: 0.19, y: 0.06, z: 0.735 }, { x: -0.19, y: 0.06, z: 0.735 },
    // Pane R (34..37)
    { x: 0.44, y: -0.26, z: 0.735 }, { x: 0.82, y: -0.26, z: 0.735 }, { x: 0.82, y: 0.06, z: 0.735 }, { x: 0.44, y: 0.06, z: 0.735 },
    // Attic gable window (38..41)
    { x: -0.16, y: 0.38, z: 0.735 }, { x: 0.16, y: 0.38, z: 0.735 }, { x: 0.16, y: 0.66, z: 0.735 }, { x: -0.16, y: 0.66, z: 0.735 },
    // Chimney stack (42..49)
    { x: 0.48, y: 0.35, z: -0.52 }, { x: 0.82, y: 0.35, z: -0.52 }, { x: 0.82, y: 0.35, z: -0.18 }, { x: 0.48, y: 0.35, z: -0.18 },
    { x: 0.48, y: 1.24, z: -0.52 }, { x: 0.82, y: 1.24, z: -0.52 }, { x: 0.82, y: 1.24, z: -0.18 }, { x: 0.48, y: 1.24, z: -0.18 },
  ];

  const faces: FaceDef[] = [
    // Walls
    { verts: [3, 2, 6, 9, 7], kind: 'wall' }, // front gable
    { verts: [1, 0, 4, 8, 5], kind: 'wall' }, // back gable
    { verts: [2, 1, 5, 6], kind: 'wall' },    // right side
    { verts: [0, 3, 7, 4], kind: 'wall' },    // left side
    // Roof slopes
    { verts: [10, 14, 15, 13], kind: 'roof' },
    { verts: [14, 11, 12, 15], kind: 'roof' },
    // Porch roof & deck
    { verts: [16, 17, 18, 19], kind: 'deck' },
    { verts: [20, 25, 24, 23], kind: 'roof' },
    { verts: [25, 21, 22, 24], kind: 'roof' },
    // Glowing amber windows
    { verts: [26, 27, 28, 29], kind: 'window' },
    { verts: [30, 31, 32, 33], kind: 'window' },
    { verts: [34, 35, 36, 37], kind: 'window' },
    { verts: [38, 39, 40, 41], kind: 'window' },
    // Chimney
    { verts: [42, 43, 47, 46], kind: 'chimney' },
    { verts: [43, 44, 48, 47], kind: 'chimney' },
    { verts: [44, 45, 49, 48], kind: 'chimney' },
    { verts: [45, 42, 46, 49], kind: 'chimney' },
    { verts: [46, 47, 48, 49], kind: 'chimney' },
  ];

  // Structural log ribs + crisp architectural wireframes
  const edges: EdgeDef[] = [
    // Foundation & eaves
    { a: 0, b: 1, weight: 0.9 }, { a: 1, b: 2, weight: 0.9 }, { a: 2, b: 3, weight: 1.0 }, { a: 3, b: 0, weight: 0.9 },
    { a: 4, b: 5, weight: 0.7 }, { a: 5, b: 6, weight: 0.7 }, { a: 6, b: 7, weight: 0.7 }, { a: 7, b: 4, weight: 0.7 },
    { a: 0, b: 4, weight: 0.9 }, { a: 1, b: 5, weight: 0.9 }, { a: 2, b: 6, weight: 0.9 }, { a: 3, b: 7, weight: 0.9 },
    // Roof frame (bright hero silhouette)
    { a: 10, b: 14, weight: 1.35 }, { a: 14, b: 11, weight: 1.35 }, { a: 13, b: 15, weight: 1.45 }, { a: 15, b: 12, weight: 1.45 },
    { a: 14, b: 15, weight: 1.4 }, { a: 10, b: 13, weight: 1.15 }, { a: 11, b: 12, weight: 1.15 },
    // Porch posts & gable
    { a: 16, b: 19, weight: 0.85 }, { a: 19, b: 18, weight: 0.95 }, { a: 16, b: 17, weight: 0.8 },
    { a: 16, b: 20, weight: 0.9 }, { a: 19, b: 23, weight: 0.95 },
    { a: 20, b: 25, weight: 1.0 }, { a: 25, b: 21, weight: 1.0 }, { a: 23, b: 24, weight: 1.05 }, { a: 24, b: 22, weight: 1.05 }, { a: 25, b: 24, weight: 1.05 },
    // Warm window frames
    { a: 26, b: 27, weight: 1.1, warm: true }, { a: 27, b: 28, weight: 1.1, warm: true }, { a: 28, b: 29, weight: 1.1, warm: true }, { a: 29, b: 26, weight: 1.1, warm: true },
    { a: 30, b: 31, weight: 1.1, warm: true }, { a: 31, b: 32, weight: 1.1, warm: true }, { a: 32, b: 33, weight: 1.1, warm: true }, { a: 33, b: 30, weight: 1.1, warm: true },
    { a: 34, b: 35, weight: 1.1, warm: true }, { a: 35, b: 36, weight: 1.1, warm: true }, { a: 36, b: 37, weight: 1.1, warm: true }, { a: 37, b: 34, weight: 1.1, warm: true },
    { a: 38, b: 39, weight: 1.1, warm: true }, { a: 39, b: 40, weight: 1.1, warm: true }, { a: 40, b: 41, weight: 1.1, warm: true }, { a: 41, b: 38, weight: 1.1, warm: true },
    // Chimney
    { a: 42, b: 46, weight: 0.9 }, { a: 43, b: 47, weight: 0.9 }, { a: 44, b: 48, weight: 0.9 }, { a: 45, b: 49, weight: 0.9 },
    { a: 46, b: 47, weight: 1.0 }, { a: 47, b: 48, weight: 1.0 }, { a: 48, b: 49, weight: 1.0 }, { a: 49, b: 46, weight: 1.0 },
  ];

  // Add horizontal notched log courses across walls (gives unmistakable cabin craftsmanship)
  for (let i = 1; i <= 3; i++) {
    const t = i / 4;
    const ly = -0.56 + t * 0.72;
    const baseIdx = verts.length;
    verts.push(
      { x: -1.12, y: ly, z: 0.725 },
      { x: 1.12, y: ly, z: 0.725 },
      { x: 1.12, y: ly, z: -0.825 },
      { x: -1.12, y: ly, z: -0.825 }
    );
    edges.push(
      { a: baseIdx, b: baseIdx + 1, weight: 0.45 },
      { a: baseIdx + 1, b: baseIdx + 2, weight: 0.45 },
      { a: baseIdx + 2, b: baseIdx + 3, weight: 0.45 },
      { a: baseIdx + 3, b: baseIdx, weight: 0.45 }
    );
  }

  return { verts, faces, edges, innerHearth: { x: 0.0, y: -0.05, z: 0.0 } };
}

export class HeroCenterpiece {
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly model = buildCabinArtifact();
  private readonly particles: Particle[] = [];
  private readonly rings: ContourRing[] = [];
  private rafId = 0;
  private visible = true;
  private running = false;
  private lastTs = 0;
  private time = 0;
  private width = 1280;
  private height = 720;
  private dpr = 1;

  // Damped orbit + drag inertia
  private baseYaw = -0.56;
  private yaw = -0.56;
  private pitch = 0.24;
  private targetYawOffset = 0;
  private targetPitchOffset = 0;
  private yawVel = 0;
  private dragging = false;
  private lastPtrX = 0;
  private scrollUnfold = 0;
  private pulseProgress = 2.0; // >1.0 means idle

  private observer: IntersectionObserver | null = null;
  private readonly reducedMotion =
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  private readonly onResizeBound = () => this.resize();
  private readonly onPointerMoveBound = (e: PointerEvent) => this.handlePointerMove(e);
  private readonly onPointerDownBound = (e: PointerEvent) => this.handlePointerDown(e);
  private readonly onPointerUpBound = () => { this.dragging = false; };
  private readonly onClickBound = (e: MouseEvent) => this.handleClick(e);
  private readonly onScrollBound = () => {
    const vh = Math.max(1, window.innerHeight);
    this.scrollUnfold = Math.max(0, Math.min(1, window.scrollY / (vh * 0.9)));
  };

  constructor(private readonly canvas: HTMLCanvasElement, private readonly host: HTMLElement) {
    this.ctx = canvas.getContext('2d');

    // Deterministic orbiting firefly/snow-mote field + chimney embers
    let seed = 90210;
    const rng = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < 64; i++) {
      const a = rng() * Math.PI * 2;
      const r = 1.45 + rng() * 2.6;
      const isEmber = i < 18;
      this.particles.push({
        x: isEmber ? 0.65 + (rng() - 0.5) * 0.35 : Math.cos(a) * r,
        y: isEmber ? 1.15 + rng() * 1.4 : (rng() - 0.42) * 2.4,
        z: isEmber ? -0.35 + (rng() - 0.5) * 0.35 : Math.sin(a) * r,
        phase: rng() * Math.PI * 2,
        speed: isEmber ? 0.35 + rng() * 0.35 : 0.14 + rng() * 0.22,
        size: isEmber ? 1.4 + rng() * 1.8 : 1.0 + rng() * 1.6,
        warm: i < 28,
      });
    }

    // Subtle igloo-style floating topographic elevation rings beneath the cabin
    for (let i = 0; i < 4; i++) {
      this.rings.push({
        radius: 1.95 + i * 0.58,
        y: -0.68 - i * 0.18,
        amp: 0.08 + i * 0.025,
        freq: 3 + (i % 2),
        phase: i * 1.2,
        alpha: 0.26 - i * 0.048,
      });
    }
  }

  public start(): void {
    if (!this.ctx || this.running) return;
    this.running = true;
    this.resize();
    window.addEventListener('resize', this.onResizeBound, { passive: true });
    window.addEventListener('scroll', this.onScrollBound, { passive: true });
    this.host.addEventListener('pointermove', this.onPointerMoveBound, { passive: true });
    this.host.addEventListener('pointerdown', this.onPointerDownBound);
    window.addEventListener('pointerup', this.onPointerUpBound);
    this.host.addEventListener('click', this.onClickBound);

    if ('IntersectionObserver' in window) {
      this.observer = new IntersectionObserver(
        (entries) => {
          this.visible = entries.some((en) => en.isIntersecting);
          if (this.visible && !this.reducedMotion && !this.rafId) {
            this.lastTs = performance.now();
            this.rafId = requestAnimationFrame((t) => this.tick(t));
          }
        },
        { threshold: 0.02 }
      );
      this.observer.observe(this.host);
    }

    this.renderFrame();
    if (!this.reducedMotion) {
      this.lastTs = performance.now();
      this.rafId = requestAnimationFrame((t) => this.tick(t));
    }
  }

  public destroy(): void {
    this.running = false;
    window.removeEventListener('resize', this.onResizeBound);
    window.removeEventListener('scroll', this.onScrollBound);
    this.host.removeEventListener('pointermove', this.onPointerMoveBound);
    this.host.removeEventListener('pointerdown', this.onPointerDownBound);
    window.removeEventListener('pointerup', this.onPointerUpBound);
    this.host.removeEventListener('click', this.onClickBound);
    this.observer?.disconnect();
    this.observer = null;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  private resize(): void {
    const rect = this.host.getBoundingClientRect();
    this.width = Math.max(300, Math.round(rect.width));
    this.height = Math.max(300, Math.round(rect.height));
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
    if (this.reducedMotion) this.renderFrame();
  }

  private handlePointerMove(e: PointerEvent): void {
    const rect = this.host.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const ny = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1;
    if (this.dragging) {
      const dx = e.clientX - this.lastPtrX;
      this.lastPtrX = e.clientX;
      this.yawVel = dx * 0.011;
      this.baseYaw += dx * 0.0085;
    } else {
      this.targetYawOffset = nx * 0.42;
      this.targetPitchOffset = ny * 0.14;
    }
  }

  private handlePointerDown(e: PointerEvent): void {
    if ((e.target as HTMLElement | null)?.closest('a, button')) return;
    this.dragging = true;
    this.lastPtrX = e.clientX;
  }

  private handleClick(e: MouseEvent): void {
    if ((e.target as HTMLElement | null)?.closest('a, button')) return;
    this.pulseProgress = 0;
  }

  private tick(now: number): void {
    if (!this.running || !this.visible) {
      this.rafId = 0;
      return;
    }
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTs) / 1000));
    this.lastTs = now;
    this.time += dt;

    if (!this.dragging) {
      this.baseYaw += (0.095 + this.yawVel) * dt;
      this.yawVel *= Math.pow(0.08, dt);
    }

    const alpha = 1 - Math.exp(-5.5 * dt);
    const targetYaw = this.baseYaw + this.targetYawOffset;
    const targetPitch = 0.24 + this.targetPitchOffset + this.scrollUnfold * 0.22;
    this.yaw += (targetYaw - this.yaw) * alpha;
    this.pitch += (targetPitch - this.pitch) * alpha;

    if (this.pulseProgress < 1.2) {
      this.pulseProgress += dt * 1.15;
    }

    this.renderFrame();
    this.rafId = requestAnimationFrame((t) => this.tick(t));
  }

  private project(p: Vec3, focal: number, cx: number, cy: number): Projected {
    const r = rotatePoint(p, this.yaw, this.pitch);
    const camZ = 5.4 - this.scrollUnfold * 1.05;
    const z = camZ - r.z;
    const scale = focal / Math.max(1.2, z);
    return {
      x: cx + r.x * scale,
      y: cy - r.y * scale,
      z: r.z,
      scale,
    };
  }

  private renderFrame(): void {
    const ctx = this.ctx;
    if (!ctx) return;

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);

    const cx = this.width * 0.5;
    const cy = this.height * (this.width < 700 ? 0.39 : 0.40) - this.scrollUnfold * 28;
    const minDim = Math.min(this.width, this.height);
    const focal = minDim * (this.width < 700 ? 1.12 : 0.94);

    const pulseActive = this.pulseProgress < 1.0;
    const pulseWave = pulseActive ? Math.sin(this.pulseProgress * Math.PI) : 0;

    // 1. Soft atmospheric radial aura behind the cabin artifact (midnight slate + warm hearth core)
    const aura = ctx.createRadialGradient(cx, cy + minDim * 0.03, 12, cx, cy, minDim * 0.48);
    aura.addColorStop(0, `rgba(243, 166, 100, ${(0.14 + pulseWave * 0.14).toFixed(3)})`);
    aura.addColorStop(0.32, 'rgba(64, 96, 138, 0.11)');
    aura.addColorStop(0.7, 'rgba(18, 26, 39, 0.04)');
    aura.addColorStop(1, 'rgba(6, 7, 9, 0)');
    ctx.fillStyle = aura;
    ctx.fillRect(0, 0, this.width, this.height);

    // 2. Subtle floating topographic contour elevation rings (igloo.inc ground poetry)
    ctx.lineCap = 'round';
    for (const ring of this.rings) {
      ctx.beginPath();
      const segs = 72;
      for (let i = 0; i <= segs; i++) {
        const ang = (i / segs) * Math.PI * 2;
        const elev =
          ring.y +
          Math.sin(ang * ring.freq + this.time * 0.35 + ring.phase) * ring.amp -
          this.scrollUnfold * 0.25;
        const pr = this.project(
          { x: Math.cos(ang) * ring.radius, y: elev, z: Math.sin(ang) * ring.radius },
          focal,
          cx,
          cy
        );
        if (i === 0) ctx.moveTo(pr.x, pr.y);
        else ctx.lineTo(pr.x, pr.y);
      }
      ctx.strokeStyle = `rgba(196, 212, 232, ${(ring.alpha * (1 - this.scrollUnfold * 0.45)).toFixed(3)})`;
      ctx.lineWidth = 0.85;
      ctx.stroke();
    }

    // 3. Expanding amber ripple ring when clicked
    if (pulseActive) {
      const rRad = minDim * (0.06 + this.pulseProgress * 0.46);
      ctx.beginPath();
      ctx.arc(cx, cy, rRad, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(243, 166, 100, ${((1 - this.pulseProgress) * 0.55).toFixed(3)})`;
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }

    // 4. Project model vertices with subtle scroll unfold dispersion
    const floatY = Math.sin(this.time * 0.72) * 0.055;
    const unfold = this.scrollUnfold * 0.42;
    const projVerts = this.model.verts.map((v) => {
      const dy = v.y > 0.1 ? unfold * 0.35 : -unfold * 0.18;
      return this.project({ x: v.x, y: v.y + floatY + dy, z: v.z }, focal, cx, cy);
    });

    // Light direction (cool moonlight front-left + warm hearth bounce)
    const moonDir = normalize({ x: -0.45, y: 0.68, z: 0.58 });

    // 5. Painter-sorted translucent crystalline cabin facets
    const sortedFaces = this.model.faces
      .map((f) => {
        const pts = f.verts.map((i) => projVerts[i]!);
        const avgZ = pts.reduce((sum, p) => sum + p.z, 0) / pts.length;
        const v0 = rotatePoint(this.model.verts[f.verts[0]!]!, this.yaw, this.pitch);
        const v1 = rotatePoint(this.model.verts[f.verts[1]!]!, this.yaw, this.pitch);
        const v2 = rotatePoint(this.model.verts[f.verts[2]!]!, this.yaw, this.pitch);
        const e1 = { x: v1.x - v0.x, y: v1.y - v0.y, z: v1.z - v0.z };
        const e2 = { x: v2.x - v0.x, y: v2.y - v0.y, z: v2.z - v0.z };
        const n = normalize(cross(e1, e2));
        const light = Math.max(0, Math.abs(dot(n, moonDir)));
        return { f, pts, avgZ, light };
      })
      .sort((a, b) => a.avgZ - b.avgZ);

    for (const { f, pts, light } of sortedFaces) {
      ctx.beginPath();
      pts.forEach((p, idx) => {
        if (idx === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.closePath();

      if (f.kind === 'window') {
        const g = 0.72 + Math.sin(this.time * 2.2) * 0.08 + pulseWave * 0.25;
        ctx.fillStyle = `rgba(248, 174, 96, ${Math.min(0.95, g).toFixed(3)})`;
        ctx.shadowColor = 'rgba(243, 166, 100, 0.8)';
        ctx.shadowBlur = 18 + pulseWave * 16;
        ctx.fill();
        ctx.shadowBlur = 0;
      } else if (f.kind === 'roof') {
        const shade = (0.12 + light * 0.14).toFixed(3);
        ctx.fillStyle = `rgba(148, 174, 206, ${shade})`;
        ctx.fill();
      } else if (f.kind === 'deck') {
        ctx.fillStyle = 'rgba(72, 86, 104, 0.22)';
        ctx.fill();
      } else if (f.kind === 'chimney') {
        ctx.fillStyle = `rgba(120, 134, 152, ${(0.18 + light * 0.14).toFixed(3)})`;
        ctx.fill();
      } else {
        ctx.fillStyle = `rgba(28, 36, 48, ${(0.42 + light * 0.14).toFixed(3)})`;
        ctx.fill();
      }
    }

    // 6. Crisp architectural wireframe edges
    for (const e of this.model.edges) {
      const a = projVerts[e.a]!;
      const b = projVerts[e.b]!;
      const depthAlpha = Math.max(0.18, Math.min(0.92, (a.z + b.z + 2.8) * 0.18));
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      if (e.warm) {
        ctx.strokeStyle = `rgba(252, 198, 128, ${(depthAlpha + pulseWave * 0.28).toFixed(3)})`;
      } else {
        ctx.strokeStyle = `rgba(222, 232, 244, ${(depthAlpha * (e.weight > 1 ? 0.72 : 0.34)).toFixed(3)})`;
      }
      ctx.lineWidth = e.weight;
      ctx.stroke();
    }

    // 7. Soft glowing hearth core orb inside the cabin center
    const core = this.project({ x: 0, y: -0.06 + floatY, z: 0 }, focal, cx, cy);
    const coreR = Math.max(14, minDim * (0.048 + pulseWave * 0.025));
    const coreGlow = ctx.createRadialGradient(core.x, core.y, 1, core.x, core.y, coreR * 2.2);
    coreGlow.addColorStop(0, `rgba(255, 224, 168, ${(0.75 + pulseWave * 0.22).toFixed(3)})`);
    coreGlow.addColorStop(0.35, 'rgba(243, 166, 100, 0.32)');
    coreGlow.addColorStop(1, 'rgba(243, 166, 100, 0)');
    ctx.fillStyle = coreGlow;
    ctx.beginPath();
    ctx.arc(core.x, core.y, coreR * 2.2, 0, Math.PI * 2);
    ctx.fill();

    // 8. Orbiting ambient fireflies & chimney ember motes
    for (const pt of this.particles) {
      const driftY = pt.warm && pt.y > 0.9
        ? ((pt.y - 1.1 + this.time * pt.speed) % 1.8) + 1.1
        : pt.y + Math.sin(this.time * pt.speed + pt.phase) * 0.24;
      const pr = this.project(
        {
          x: pt.x + Math.cos(this.time * 0.25 + pt.phase) * 0.14,
          y: driftY,
          z: pt.z + Math.sin(this.time * 0.22 + pt.phase) * 0.14,
        },
        focal,
        cx,
        cy
      );
      const twinkle = 0.4 + 0.6 * (0.5 + 0.5 * Math.sin(this.time * 1.9 + pt.phase));
      const r = Math.max(0.8, pt.size * (pr.scale / (focal * 0.22)));
      ctx.beginPath();
      ctx.arc(pr.x, pr.y, r, 0, Math.PI * 2);
      ctx.fillStyle = pt.warm
        ? `rgba(248, 186, 106, ${(twinkle * (0.85 + pulseWave * 0.15)).toFixed(3)})`
        : `rgba(186, 210, 240, ${(twinkle * 0.48).toFixed(3)})`;
      ctx.fill();
    }

    ctx.restore();
  }
}
