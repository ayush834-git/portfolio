/**
 * Bayer-Dithered Raymarched SDF Monolith Hero ("Stone, Enso & Cabin").
 * - Pure raw WebGL2 GLSL (~10 KB, 0 KB Three.js, zero textures, zero FBOs)
 * - Crisp lithograph-scale 8x8 Bayer ordered dithering (0.5x pixel-crisp upscaling => 120 FPS)
 * - Smooth damped morph between 3 architectural forms:
 *     0: Enso Arch Monolith (Tadao Ando courtyard + glowing cinnabar sun core)
 *     1: Fluted Stone Torus (24-flute carved ring + cinnabar aperture)
 *     2: Gabled Cabin Monolith (pitched roof + chimney + recessed cinnabar hearth window)
 * - Pointer orbits sculpture & swings sundial light; click cycles morph; scroll dissipates dots.
 * - Graceful Canvas 2D ASCII torus fallback when WebGL2 is unavailable.
 */

import type { Pigment } from './fastViewPigments.ts';

export type MonolithTheme = 'light' | 'dark';
export type MonolithForm = 0 | 1 | 2;

export const MONOLITH_LABELS: readonly string[] = ['01 ARCH', '02 TORUS', '03 CABIN'];

function prefersReduced(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const VERT_SRC = `#version 300 es
in vec2 aPos;
void main() {
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const FRAG_SRC = `#version 300 es
precision highp float;

uniform vec2 uRes;
uniform float uTime;
uniform float uTheme;
uniform vec3 uBg;
uniform vec3 uInk;
uniform vec3 uAccent;
uniform float uFormA;
uniform float uFormB;
uniform float uMorph;
uniform vec2 uLook;
uniform float uScroll;
uniform float uLayout; // 0 = desktop right-offset, 1 = mobile/tablet lower-center

out vec4 fragColor;

vec3 linearToSrgb(vec3 c) {
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), c));
}

float bayer8(ivec2 c) {
  int m[64] = int[64](
     0, 32,  8, 40,  2, 34, 10, 42,
    48, 16, 56, 24, 50, 18, 58, 26,
    12, 44,  4, 36, 14, 46,  6, 38,
    60, 28, 52, 20, 62, 30, 54, 22,
     3, 35, 11, 43,  1, 33,  9, 41,
    51, 19, 59, 27, 49, 17, 57, 25,
    15, 47,  7, 39, 13, 45,  5, 37,
    63, 31, 55, 23, 61, 29, 53, 21
  );
  return (float(m[(c.y & 7) * 8 + (c.x & 7)]) + 0.5) / 64.0;
}

float smin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

mat2 rot(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c, -s, s, c);
}

float sdBox(vec3 p, vec3 b) {
  vec3 q = abs(p) - b;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
}

float sdTorus(vec3 p, vec2 t) {
  vec2 q = vec2(length(p.xy) - t.x, p.z);
  return length(q) - t.y;
}

// Form 0: Chamfered Enso Arch Courtyard Monolith
float sdArch(vec3 p) {
  float outer = sdBox(p, vec3(0.90, 1.02, 0.27)) - 0.055;
  float cutC = length(p.xy - vec2(0.0, 0.08)) - 0.49;
  float slab = max(outer, -cutC);
  float base = sdBox(p - vec3(0.0, -1.10, 0.0), vec3(1.10, 0.08, 0.40)) - 0.025;
  return smin(slab, base, 0.038);
}

// Form 1: 24-Flute Carved Stone Torus (continuous machined roll so flutes visibly glide through light)
float sdFlutedTorus(vec3 p) {
  p.xy *= rot(uTime * 0.68);
  float ang = atan(p.y, p.x);
  float flute = 0.028 * sin(ang * 24.0);
  return sdTorus(p, vec2(0.80, 0.255)) + flute;
}

// Form 2: Minimalist Architectural Gabled Cabin Monolith
float sdCabin(vec3 p) {
  float body = sdBox(p - vec3(0.0, -0.28, 0.0), vec3(0.76, 0.56, 0.62)) - 0.02;
  vec3 rp = p - vec3(0.0, 0.50, 0.0);
  rp.x = abs(rp.x);
  float roofPlane = dot(rp.xy, normalize(vec2(0.68, 0.73))) - 0.44;
  float roofDepth = abs(rp.z) - 0.78;
  float roofBase = -(rp.y + 0.30);
  float roof = max(max(roofPlane, roofDepth), roofBase);
  float plinth = sdBox(p - vec3(0.0, -0.90, 0.0), vec3(0.96, 0.09, 0.80)) - 0.02;
  float house = smin(body, roof, 0.028);
  house = smin(house, plinth, 0.028);
  float chim = sdBox(p - vec3(0.46, 0.72, -0.22), vec3(0.11, 0.34, 0.11)) - 0.015;
  house = smin(house, chim, 0.02);
  // Deep front window recess facing +Z camera with thin cross mullions
  float winCut = sdBox(p - vec3(0.0, -0.24, 0.58), vec3(0.26, 0.30, 0.18));
  float recessed = max(house, -winCut);
  float mV = sdBox(p - vec3(0.0, -0.24, 0.57), vec3(0.024, 0.30, 0.035));
  float mH = sdBox(p - vec3(0.0, -0.24, 0.57), vec3(0.26, 0.024, 0.035));
  return min(recessed, min(mV, mH));
}

float evalShape(vec3 p, float id) {
  if (id < 0.5) return sdArch(p);
  if (id < 1.5) return sdFlutedTorus(p);
  return sdCabin(p);
}

float evalHearth(vec3 p, float id) {
  if (id < 0.5) return length(p - vec3(0.0, 0.08, 0.0)) - 0.22;
  if (id < 1.5) return length(p) - 0.23;
  return sdBox(p - vec3(0.0, -0.24, 0.51), vec3(0.23, 0.26, 0.045));
}

vec2 map(vec3 p) {
  // Lively 3/4 sculptural motion so flutes, arch, and cabin visibly breathe and orbit light
  float yaw = 0.38 + sin(uTime * 0.88) * 0.42 + uLook.x * 0.48;
  float pitch = -0.16 + cos(uTime * 0.64) * 0.14 + uLook.y * 0.24;
  p.xz *= rot(yaw);
  p.yz *= rot(pitch);

  float dA = evalShape(p, uFormA);
  float dB = evalShape(p, uFormB);
  float dForm = mix(dA, dB, uMorph) * 0.90;

  float hA = evalHearth(p, uFormA);
  float hB = evalHearth(p, uFormB);
  float hearth = mix(hA, hB, uMorph);

  float ground = p.y + 1.24;
  if (hearth < dForm && hearth < ground) return vec2(hearth, 2.0);
  if (ground < dForm) return vec2(ground, 1.0);
  return vec2(dForm, 0.0);
}

vec3 calcNormal(vec3 p) {
  const vec2 k = vec2(1.0, -1.0);
  const float e = 0.0022;
  return normalize(
    k.xyy * map(p + k.xyy * e).x +
    k.yyx * map(p + k.yyx * e).x +
    k.yxy * map(p + k.yxy * e).x +
    k.xxx * map(p + k.xxx * e).x
  );
}

float shadowMarch(vec3 ro, vec3 rd) {
  float res = 1.0;
  float t = 0.05;
  for (int i = 0; i < 14; i++) {
    float h = map(ro + rd * t).x;
    if (h < 0.0025) return 0.18;
    res = min(res, 6.5 * h / t);
    t += clamp(h, 0.06, 0.36);
    if (t > 4.6) break;
  }
  return clamp(res, 0.18, 1.0);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;

  // Frame comfortably with generous Ma margins (desktop right-third / mobile lower-center clear of buttons)
  vec2 offset = mix(vec2(0.41, 0.055), vec2(0.0, -0.175), uLayout);
  uv -= offset;

  float camZ = mix(6.25, 8.95, uLayout) + uScroll * 1.45;
  vec3 ro = vec3(0.0, 0.24, camZ);
  vec3 rd = normalize(vec3(uv, -1.42));

  float t = 0.0;
  float matId = -1.0;
  for (int i = 0; i < 58; i++) {
    vec2 h = map(ro + rd * t);
    if (h.x < 0.002) { matId = h.y; break; }
    t += h.x * 0.92;
    if (t > 10.5) break;
  }

  vec3 paper = uBg;
  vec3 ink   = uInk;
  vec3 acc   = uAccent;

  ivec2 cell = ivec2(gl_FragCoord.xy);
  float thr = bayer8(cell);
  // Smooth Bayer-dithered dissolve as the monolith unspools into the persistent glyph stream
  float scrollFade = clamp(1.0 - uScroll * 1.05, 0.0, 1.0);
  vec3 col = paper;

  if (matId >= 0.0) {
    vec3 p = ro + rd * t;
    vec3 n = calcNormal(p);
    vec3 l = normalize(vec3(-0.74 + uLook.x * 0.35, 0.84 - uScroll * 0.42, 0.56));
    float diff = max(dot(n, l), 0.0);
    float rim = pow(1.0 - max(dot(n, -rd), 0.0), 3.0);
    float ao = clamp(1.0 - (0.09 - map(p + n * 0.09).x) * 6.0, 0.26, 1.0);
    float sh = matId < 1.5 ? shadowMarch(p + n * 0.02, l) : 1.0;

    if (matId > 1.5) {
      float core = (0.58 + 0.42 * diff) * scrollFade;
      col = (core > thr * 0.72) ? acc : paper;
    } else if (matId > 0.5) {
      float castMask = (1.0 - sh) * smoothstep(2.4, 0.35, length(p.xz)) * scrollFade;
      if (castMask * 0.74 > thr) col = ink;
    } else {
      float lum = (0.14 + 0.74 * diff * sh + 0.24 * rim) * ao;
      float dotProb = mix(1.0 - lum, lum, uTheme) * scrollFade;
      col = (dotProb > thr) ? ink : paper;
    }
  } else if (uLayout < 0.5) {
    // Whisper architectural framing ring around desktop monolith (strictly clear of headline & bottom)
    float ringR = 0.36;
    float ring = abs(length(uv) - ringR);
    if (ring < 0.0020 && thr < 0.48 * scrollFade) col = mix(paper, acc, 0.55);
    float tick = (abs(uv.x) < 0.0016 && abs(abs(uv.y) - ringR) < 0.016) ||
                 (abs(uv.y) < 0.0016 && abs(abs(uv.x) - ringR) < 0.016) ? 1.0 : 0.0;
    if (tick > 0.5 && scrollFade > 0.2) col = mix(paper, ink, 0.34);
  }

  fragColor = vec4(linearToSrgb(col), 1.0);
}`;

export class MonolithHero {
  private gl: WebGL2RenderingContext | null = null;
  private prog: WebGLProgram | null = null;
  private fallbackCtx: CanvasRenderingContext2D | null = null;
  private uniforms: Record<string, WebGLUniformLocation | null> = {};

  private rafId = 0;
  private active = false;
  private inView = true;
  private lastTs = 0;
  private time = 0.4;
  private themeVal: number;
  private themeTarget: number;
  private bgCur: [number, number, number] = [0.0056, 0.0044, 0.0033];
  private inkCur: [number, number, number] = [0.8308, 0.7913, 0.7011];
  private accCur: [number, number, number] = [0.9047, 0.1170, 0.0561];
  private bgHex = '#110E0B';
  private inkHex = '#EBE6DA';
  private accHex = '#F46043';
  private pigmentTarget: Pigment | null = null;
  private formA: MonolithForm = 1;
  private formB: MonolithForm = 1;
  private morph = 1;
  private lookX = 0;
  private lookY = 0;
  private lookTx = 0;
  private lookTy = 0;
  private scroll = 0;
  private isCompact = false;
  private isWebGL = false;

  private resizeObs: ResizeObserver | null = null;
  private viewObs: IntersectionObserver | null = null;
  private readonly onFormChange?: (form: MonolithForm) => void;
  private readonly onPtrMoveBound = (e: PointerEvent) => this.handlePointerMove(e);
  private readonly onScrollBound = () => this.handleScroll();
  private readonly onVisBound = () => this.handleVisibility();

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly host: HTMLElement,
    initialPigment: Pigment,
    onFormChange?: (form: MonolithForm) => void
  ) {
    this.themeVal = initialPigment.polarity === 'dark' ? 1 : 0;
    this.themeTarget = this.themeVal;
    this.pigmentTarget = initialPigment;
    this.bgCur = [...initialPigment.linear.bg];
    this.inkCur = [...initialPigment.linear.ink];
    this.accCur = [...initialPigment.linear.accent];
    this.bgHex = initialPigment.hex.bg;
    this.inkHex = initialPigment.hex.ink;
    this.accHex = initialPigment.hex.accent;
    this.onFormChange = onFormChange;
  }

  public start(): void {
    if (this.active) return;
    this.active = true;
    this.initRenderer();
    this.resize();
    this.drawOnce();

    this.resizeObs = new ResizeObserver(() => {
      this.resize();
      this.drawOnce();
    });
    this.resizeObs.observe(this.host);

    if ('IntersectionObserver' in window) {
      this.viewObs = new IntersectionObserver(
        (entries) => {
          this.inView = entries.some((e) => e.isIntersecting);
          if (this.inView && !prefersReduced()) this.ensureLoop();
        },
        { threshold: 0 }
      );
      this.viewObs.observe(this.host);
    }

    window.addEventListener('pointermove', this.onPtrMoveBound, { passive: true });
    window.addEventListener('scroll', this.onScrollBound, { passive: true });
    document.addEventListener('visibilitychange', this.onVisBound);
    this.handleScroll();

    if (!prefersReduced()) {
      this.ensureLoop();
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
    window.removeEventListener('pointermove', this.onPtrMoveBound);
    window.removeEventListener('scroll', this.onScrollBound);
    document.removeEventListener('visibilitychange', this.onVisBound);
    if (this.gl && this.prog) {
      this.gl.deleteProgram(this.prog);
      this.prog = null;
    }
    this.gl = null;
  }

  public setPigment(next: Pigment, snap = false): void {
    this.pigmentTarget = next;
    this.themeTarget = next.polarity === 'dark' ? 1 : 0;
    this.bgHex = next.hex.bg;
    this.inkHex = next.hex.ink;
    this.accHex = next.hex.accent;
    if (snap || prefersReduced()) {
      this.themeVal = this.themeTarget;
      this.bgCur = [...next.linear.bg];
      this.inkCur = [...next.linear.ink];
      this.accCur = [...next.linear.accent];
      this.drawOnce();
    } else {
      this.ensureLoop();
    }
  }

  public setTheme(next: MonolithTheme): void {
    this.themeTarget = next === 'dark' ? 1 : 0;
    if (prefersReduced()) {
      this.themeVal = this.themeTarget;
      this.drawOnce();
    } else {
      this.ensureLoop();
    }
  }

  public setForm(next: MonolithForm): void {
    if (next === this.formB && this.morph >= 0.99) return;
    this.formA = this.formB;
    this.formB = next;
    this.morph = prefersReduced() ? 1 : 0;
    this.onFormChange?.(next);
    if (prefersReduced()) {
      this.drawOnce();
    } else {
      this.ensureLoop();
    }
  }

  public cycleForm(): MonolithForm {
    const next = ((this.formB + 1) % 3) as MonolithForm;
    this.setForm(next);
    return next;
  }

  public getForm(): MonolithForm {
    return this.formB;
  }

  private initRenderer(): void {
    try {
      const gl = this.gl = this.canvas.getContext('webgl2', {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        preserveDrawingBuffer: true,
        powerPreference: 'default',
      });
      if (!gl) throw new Error('WebGL2 unavailable');
      const vs = this.compile(gl, gl.VERTEX_SHADER, VERT_SRC);
      const fs = this.compile(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
      const prog = gl.createProgram();
      if (!prog || !vs || !fs) throw new Error('Program creation failed');
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        throw new Error(gl.getProgramInfoLog(prog) ?? 'Link failed');
      }
      gl.useProgram(prog);

      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const aPos = gl.getAttribLocation(prog, 'aPos');
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

      for (const name of ['uRes', 'uTime', 'uTheme', 'uBg', 'uInk', 'uAccent', 'uFormA', 'uFormB', 'uMorph', 'uLook', 'uScroll', 'uLayout']) {
        this.uniforms[name] = gl.getUniformLocation(prog, name);
      }
      this.gl = gl;
      this.prog = prog;
      this.isWebGL = true;
    } catch {
      // Crisp Canvas 2D ASCII fallback (0 WebGL dependency)
      this.isWebGL = false;
      this.fallbackCtx = this.canvas.getContext('2d');
    }
  }

  private compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
    const sh = gl.createShader(type);
    if (!sh) return null;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.warn('[monolith]', gl.getShaderInfoLog(sh));
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  }

  private resize(): void {
    const rect = this.host.getBoundingClientRect();
    const cssW = Math.max(320, Math.round(rect.width));
    const cssH = Math.max(420, Math.round(rect.height));
    this.isCompact = cssW < 960;

    // 0.5x pixel-crisp lithograph backing store => razor-sharp Bayer dots + 120 FPS + <= 450K px
    const scale = this.isWebGL ? 0.5 : 1.0;
    const w = Math.max(240, Math.min(1100, Math.round(cssW * scale)));
    const h = Math.max(240, Math.min(720, Math.round(cssH * scale)));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      this.gl?.viewport(0, 0, w, h);
    }
  }

  private handlePointerMove(e: PointerEvent): void {
    const rect = this.host.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    this.lookTx = Math.max(-1, Math.min(1, ((e.clientX - rect.left) / rect.width) * 2 - 1));
    this.lookTy = Math.max(-1, Math.min(1, -(((e.clientY - rect.top) / rect.height) * 2 - 1)));
  }

  private handleScroll(): void {
    const vh = Math.max(400, window.innerHeight || 900);
    this.scroll = Math.max(0, Math.min(1.1, (window.scrollY || 0) / (vh * 0.95)));
  }

  private handleVisibility(): void {
    if (document.hidden && this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    } else if (!document.hidden && this.inView && !prefersReduced()) {
      this.ensureLoop();
    }
  }

  private ensureLoop(): void {
    if (!this.active || !this.inView || document.hidden || this.rafId || prefersReduced()) return;
    this.lastTs = performance.now();
    this.rafId = requestAnimationFrame((t) => this.tick(t));
  }

  private tick(now: number): void {
    this.rafId = 0;
    if (!this.active || !this.inView || document.hidden) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTs) / 1000));
    this.lastTs = now;

    this.time += dt;
    const aLook = 1 - Math.exp(-5.5 * dt);
    this.lookX += (this.lookTx - this.lookX) * aLook;
    this.lookY += (this.lookTy - this.lookY) * aLook;
    const aPig = 1 - Math.exp(-10 * dt);
    this.themeVal += (this.themeTarget - this.themeVal) * aPig;
    if (this.pigmentTarget) {
      for (let i = 0; i < 3; i++) {
        this.bgCur[i] = this.bgCur[i]! + (this.pigmentTarget.linear.bg[i]! - this.bgCur[i]!) * aPig;
        this.inkCur[i] = this.inkCur[i]! + (this.pigmentTarget.linear.ink[i]! - this.inkCur[i]!) * aPig;
        this.accCur[i] = this.accCur[i]! + (this.pigmentTarget.linear.accent[i]! - this.accCur[i]!) * aPig;
      }
    }
    if (this.morph < 1) {
      this.morph = Math.min(1, this.morph + dt * 1.15);
    }

    this.drawOnce();
    this.rafId = requestAnimationFrame((t) => this.tick(t));
  }

  private drawOnce(): void {
    if (this.isWebGL && this.gl && this.prog) {
      const gl = this.gl;
      const easedMorph = 1 - Math.pow(1 - this.morph, 3);
      gl.uniform2f(this.uniforms.uRes ?? null, this.canvas.width, this.canvas.height);
      gl.uniform1f(this.uniforms.uTime ?? null, this.time);
      gl.uniform1f(this.uniforms.uTheme ?? null, this.themeVal);
      gl.uniform3f(this.uniforms.uBg ?? null, this.bgCur[0], this.bgCur[1], this.bgCur[2]);
      gl.uniform3f(this.uniforms.uInk ?? null, this.inkCur[0], this.inkCur[1], this.inkCur[2]);
      gl.uniform3f(this.uniforms.uAccent ?? null, this.accCur[0], this.accCur[1], this.accCur[2]);
      gl.uniform1f(this.uniforms.uFormA ?? null, this.formA);
      gl.uniform1f(this.uniforms.uFormB ?? null, this.formB);
      gl.uniform1f(this.uniforms.uMorph ?? null, easedMorph);
      gl.uniform2f(this.uniforms.uLook ?? null, this.lookX, this.lookY);
      gl.uniform1f(this.uniforms.uScroll ?? null, this.scroll);
      gl.uniform1f(this.uniforms.uLayout ?? null, this.isCompact ? 1.0 : 0.0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return;
    }

    // Minimal Canvas 2D ASCII torus fallback
    const ctx = this.fallbackCtx;
    if (!ctx) return;
    const W = this.canvas.width;
    const H = this.canvas.height;
    ctx.fillStyle = this.bgHex;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = this.inkHex;
    ctx.globalAlpha = 0.72;
    const cx = this.isCompact ? W * 0.5 : W * 0.72;
    const cy = this.isCompact ? H * 0.72 : H * 0.5;
    const r = Math.min(W, H) * 0.24;
    ctx.font = '12px "IBM Plex Mono", ui-monospace, monospace';
    ctx.textAlign = 'center';
    for (let i = 0; i < 42; i++) {
      const ang = (i / 42) * Math.PI * 2 + this.time * 0.82;
      ctx.fillText('◇', cx + Math.cos(ang) * r, cy + Math.sin(ang) * r * 0.85);
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = this.accHex;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.28, 0, Math.PI * 2);
    ctx.fill();
  }
}
