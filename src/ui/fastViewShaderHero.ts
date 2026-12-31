/**
 * Raw WebGL domain-warped FBM liquid-obsidian & warm-amber silk shader hero.
 * Zero Three.js dependencies (~3 KB gzip), inspired by Inigo Quilez nested domain warping
 * (pseudo-volumetric finite-difference normals + specular rim lighting), Stripe MiniGL,
 * and Paper Shaders lightweight DPR-capped / IntersectionObserver-paused architecture.
 */

const VERT_SRC = /* glsl */ `
  attribute vec2 aPos;
  varying vec2 vUv;
  void main() {
    vUv = aPos * 0.5 + 0.5;
    gl_Position = vec4(aPos, 0.0, 1.0);
  }
`;

const FRAG_SRC = /* glsl */ `
  precision highp float;

  uniform vec2 uRes;
  uniform float uTime;
  uniform vec2 uMouse;
  uniform float uMouseActive;
  uniform vec2 uPulsePos;
  uniform float uPulseAge;
  uniform float uScroll;

  varying vec2 vUv;

  // True 2D Simplex Noise (C2 continuous, zero grid seams — same smooth basis as Stripe MiniGL!)
  vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec2 mod289(vec2 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec3 permute(vec3 x) { return mod289(((x * 34.0) + 1.0) * x); }

  float snoise(vec2 v) {
    const vec4 C = vec4(
      0.211324865405187,   // (3.0-sqrt(3.0))/6.0
      0.366025403784439,   // 0.5*(sqrt(3.0)-1.0)
      -0.577350269189626,  // -1.0 + 2.0 * C.x
      0.024390243902439    // 1.0 / 41.0
    );
    vec2 i  = floor(v + dot(v, C.yy));
    vec2 x0 = v - i + dot(i, C.xx);
    vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
    vec4 x12 = x0.xyxy + C.xxzz;
    x12.xy -= i1;
    i = mod289(i);
    vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
    vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
    m = m * m;
    m = m * m;
    vec3 x = 2.0 * fract(p * C.www) - 1.0;
    vec3 h = abs(x) - 0.5;
    vec3 ox = floor(x + 0.5);
    vec3 a0 = x - ox;
    m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
    vec3 g;
    g.x  = a0.x * x0.x + h.x * x0.y;
    g.yz = a0.yz * x12.xz + h.yz * x12.yw;
    return 130.0 * dot(m, g) * 0.5 + 0.5;
  }

  const mat2 OCT_ROT = mat2(0.80, 0.60, -0.60, 0.80);

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.52;
    for (int i = 0; i < 4; i++) {
      v += a * snoise(p);
      p = OCT_ROT * p * 1.92 + vec2(1.4, -1.1);
      a *= 0.48;
    }
    return v;
  }

  // Nested domain warping returning both height & warp vectors for velvety liquid silk folds
  float warpPattern(vec2 p, float t, out vec2 q, out vec2 r) {
    q = vec2(
      fbm(p + vec2(0.0, 0.0) + vec2(0.09, -0.06) * t),
      fbm(p + vec2(5.2, 1.3) + vec2(-0.07, 0.08) * t)
    );
    r = vec2(
      fbm(p + 2.15 * q + vec2(1.7, 9.2) + vec2(-0.05, 0.04) * t),
      fbm(p + 2.15 * q + vec2(8.3, 2.8) + vec2(0.06, -0.03) * t)
    );
    return fbm(p + 2.25 * r + vec2(0.03, 0.02) * t);
  }

  void main() {
    float aspect = uRes.x / max(1.0, uRes.y);
    vec2 uv = vUv;
    vec2 p = (uv - 0.5) * vec2(aspect, 1.0) * 1.12;

    // Gentle scroll drift so shader unfolds smoothly beneath the typography
    p.y -= uScroll * 0.32;

    // Interactive lantern cursor warp + soft radial attraction (singularity-free core)
    vec2 m = (uMouse - 0.5) * vec2(aspect, 1.0) * 1.12;
    vec2 toM = p - m;
    float dM = length(toM);
    float mInfluence = exp(-dM * dM * 1.65) * uMouseActive;
    p += normalize(toM + vec2(0.0001)) * mInfluence * smoothstep(0.0, 0.08, dM) * -0.095;

    // Click/tap fluid ripple shockwave (smoothstep center guard prevents bow-tie pinch)
    if (uPulseAge < 1.6) {
      vec2 pp = (uPulsePos - 0.5) * vec2(aspect, 1.0) * 1.12;
      float dP = length(p - pp);
      float ring = exp(-pow(dP - uPulseAge * 0.92, 2.0) * 11.5)
        * smoothstep(0.0, 0.09, dP)
        * (1.0 - smoothstep(0.0, 1.6, uPulseAge));
      p += normalize(p - pp + vec2(0.0001)) * ring * 0.095;
    }

    float t = uTime * 0.19;
    vec2 q, r;
    float f = warpPattern(p, t, q, r);

    // Smooth analytic normals from C2 Simplex fBm (zero lattice seams!)
    float eps = 0.032;
    vec2 qx, rx, qy, ry;
    float fx = warpPattern(p + vec2(eps, 0.0), t, qx, rx) - f;
    float fy = warpPattern(p + vec2(0.0, eps), t, qy, ry) - f;
    vec3 N = normalize(vec3(-fx * 8.2, -fy * 8.2, 1.0));

    // Dual studio cinematic key lights: cool moonlight top-left + rich warm amber rim upper-right / pointer
    vec3 Lcool = normalize(vec3(-0.62, 0.72, 0.56));
    vec3 Lwarm = normalize(vec3(
      mix(0.68, m.x * 0.85, uMouseActive * 0.50),
      mix(0.28, m.y * 0.85, uMouseActive * 0.50),
      0.56
    ));
    vec3 V = vec3(0.0, 0.0, 1.0);

    float diffCool = max(dot(N, Lcool), 0.0);
    float diffWarm = max(dot(N, Lwarm), 0.0);
    float specCool = pow(max(dot(reflect(-Lcool, N), V), 0.0), 20.0);
    float specWarm = pow(max(dot(reflect(-Lwarm, N), V), 0.0), 16.0);

    // Timber & Code signature palette: Obsidian Void · Midnight Slate · Charred Copper · Warm Amber Silk
    vec3 voidCol    = vec3(0.018, 0.022, 0.032);
    vec3 slateCol   = vec3(0.072, 0.114, 0.178);
    vec3 copperCol  = vec3(0.52, 0.195, 0.044);
    vec3 amberCol   = vec3(0.94, 0.58, 0.24);
    vec3 creamCol   = vec3(1.00, 0.86, 0.66);

    float bodyMask = smoothstep(0.22, 0.84, f);
    float veinMask = smoothstep(0.46, 0.96, length(r) * 0.82);
    float ridgeMask = smoothstep(0.50, 0.96, f * 0.62 + length(q) * 0.42);

    vec3 col = mix(voidCol, slateCol, bodyMask * 0.92 + diffCool * 0.30);
    col = mix(col, copperCol, veinMask * (0.26 + diffWarm * 0.52) * 0.68);
    col = mix(col, amberCol, ridgeMask * (0.26 + diffWarm * 0.48) * 0.72);

    // Velvety specular crests & soft pointer lantern pool
    col += vec3(0.48, 0.66, 0.94) * specCool * 0.26;
    col += creamCol * specWarm * 0.34;
    col += amberCol * mInfluence * (0.11 + specWarm * 0.28);

    // Click pulse glow band
    if (uPulseAge < 1.6) {
      vec2 pp = (uPulsePos - 0.5) * vec2(aspect, 1.0) * 1.12;
      float dP = length(p - pp);
      float glow = exp(-pow(dP - uPulseAge * 0.92, 2.0) * 9.0) * (1.0 - smoothstep(0.0, 1.6, uPulseAge));
      col += amberCol * glow * 0.34;
    }

    // Soft editorial framing: keep bottom-left headline zone & top micro-rule deep for WCAG AA legibility
    float lowerLeftShade = smoothstep(0.08, 0.78, uv.x * 0.76 + uv.y * 0.96);
    col *= mix(0.24, 1.0, lowerLeftShade);
    float topBandShade = 1.0 - smoothstep(0.76, 1.0, uv.y) * 0.46;
    col *= topBandShade;

    // Smooth diagonal focus vignette toward screen center-right
    float radialVig = 1.0 - smoothstep(0.30, 1.30, length((uv - vec2(0.58, 0.46)) * vec2(1.06, 1.20)));
    col = mix(voidCol * 0.85, col, 0.20 + 0.80 * radialVig);

    // R2 low-discrepancy anti-banding dither
    float r2 = fract(dot(gl_FragCoord.xy, vec2(0.7548776662, 0.5698402910)));
    col += (r2 - 0.5) * 0.011;

    gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
  }
`;

function compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const s = gl.createShader(type);
  if (!s) return null;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    console.warn('[shaderHero] compile failed:', gl.getShaderInfoLog(s));
    gl.deleteShader(s);
    return null;
  }
  return s;
}

export class ShaderHero {
  private gl: WebGLRenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private buf: WebGLBuffer | null = null;
  private rafId = 0;
  private running = false;
  private visible = true;
  private lastTs = 0;
  private time = 12.4; // Start on a lush mid-curl composition immediately on frame 1!
  private width = 1280;
  private height = 720;

  private mx = 0.58;
  private my = 0.54;
  private mtx = 0.58;
  private mty = 0.54;
  private mActive = 0;
  private mActiveTarget = 0;
  private pulseX = 0.58;
  private pulseY = 0.54;
  private pulseAge = 3.0;
  private scrollRatio = 0;

  private uRes: WebGLUniformLocation | null = null;
  private uTime: WebGLUniformLocation | null = null;
  private uMouse: WebGLUniformLocation | null = null;
  private uMouseActive: WebGLUniformLocation | null = null;
  private uPulsePos: WebGLUniformLocation | null = null;
  private uPulseAge: WebGLUniformLocation | null = null;
  private uScroll: WebGLUniformLocation | null = null;

  private observer: IntersectionObserver | null = null;
  private readonly reducedMotion =
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  private readonly onResizeBound = () => this.resize();
  private readonly onPointerMoveBound = (e: PointerEvent) => this.handlePointerMove(e);
  private readonly onPointerLeaveBound = () => { this.mActiveTarget = 0; };
  private readonly onClickBound = (e: MouseEvent) => this.handleClick(e);
  private readonly onScrollBound = () => {
    this.scrollRatio = Math.max(0, Math.min(1, window.scrollY / Math.max(1, window.innerHeight)));
  };

  constructor(private readonly canvas: HTMLCanvasElement, private readonly host: HTMLElement) {}

  public start(): void {
    if (this.running) return;
    const gl =
      this.canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'low-power' }) ||
      this.canvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' });
    if (!gl) {
      this.host.classList.add('is-fallback-grad');
      return;
    }

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
    if (!vs || !fs) {
      this.host.classList.add('is-fallback-grad');
      return;
    }

    const prog = gl.createProgram();
    if (!prog) return;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.warn('[shaderHero] link failed:', gl.getProgramInfoLog(prog));
      gl.deleteProgram(prog);
      this.host.classList.add('is-fallback-grad');
      return;
    }

    this.gl = gl;
    this.program = prog;
    gl.useProgram(prog);

    // Full-screen oversized triangle (3 verts, zero seam!)
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    this.buf = buf;
    const aPos = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    this.uRes = gl.getUniformLocation(prog, 'uRes');
    this.uTime = gl.getUniformLocation(prog, 'uTime');
    this.uMouse = gl.getUniformLocation(prog, 'uMouse');
    this.uMouseActive = gl.getUniformLocation(prog, 'uMouseActive');
    this.uPulsePos = gl.getUniformLocation(prog, 'uPulsePos');
    this.uPulseAge = gl.getUniformLocation(prog, 'uPulseAge');
    this.uScroll = gl.getUniformLocation(prog, 'uScroll');

    this.running = true;
    this.resize();

    window.addEventListener('resize', this.onResizeBound, { passive: true });
    window.addEventListener('scroll', this.onScrollBound, { passive: true });
    this.host.addEventListener('pointermove', this.onPointerMoveBound, { passive: true });
    this.host.addEventListener('pointerleave', this.onPointerLeaveBound);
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

    this.draw();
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
    this.host.removeEventListener('pointerleave', this.onPointerLeaveBound);
    this.host.removeEventListener('click', this.onClickBound);
    this.observer?.disconnect();
    this.observer = null;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    if (this.gl) {
      if (this.buf) this.gl.deleteBuffer(this.buf);
      if (this.program) this.gl.deleteProgram(this.program);
      this.gl = null;
    }
  }

  private resize(): void {
    if (!this.gl) return;
    const rect = this.host.getBoundingClientRect();
    // Cap shader DPR at 1.35 — velvety smooth silk looks identical while keeping locked 60–120 FPS on iGPU/mobile!
    const dpr = Math.min(1.35, window.devicePixelRatio || 1);
    this.width = Math.max(300, Math.round(rect.width * dpr));
    this.height = Math.max(300, Math.round(rect.height * dpr));
    this.canvas.width = this.width;
    this.canvas.height = this.height;
    this.gl.viewport(0, 0, this.width, this.height);
    if (this.reducedMotion) this.draw();
  }

  private handlePointerMove(e: PointerEvent): void {
    const rect = this.host.getBoundingClientRect();
    this.mtx = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    this.mty = 1 - Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
    this.mActiveTarget = 1;
  }

  private handleClick(e: MouseEvent): void {
    if ((e.target as HTMLElement | null)?.closest('a, button')) return;
    const rect = this.host.getBoundingClientRect();
    this.pulseX = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    this.pulseY = 1 - Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
    this.pulseAge = 0;
  }

  private tick(now: number): void {
    if (!this.running || !this.visible) {
      this.rafId = 0;
      return;
    }
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTs) / 1000));
    this.lastTs = now;
    this.time += dt;

    const a = 1 - Math.exp(-5.0 * dt);
    this.mx += (this.mtx - this.mx) * a;
    this.my += (this.mty - this.my) * a;
    this.mActive += (this.mActiveTarget - this.mActive) * (1 - Math.exp(-4.0 * dt));
    if (this.pulseAge < 1.8) this.pulseAge += dt * 1.15;

    this.draw();
    this.rafId = requestAnimationFrame((t) => this.tick(t));
  }

  private draw(): void {
    const gl = this.gl;
    if (!gl || !this.program) return;
    gl.uniform2f(this.uRes, this.width, this.height);
    gl.uniform1f(this.uTime, this.time);
    gl.uniform2f(this.uMouse, this.mx, this.my);
    gl.uniform1f(this.uMouseActive, this.mActive);
    gl.uniform2f(this.uPulsePos, this.pulseX, this.pulseY);
    gl.uniform1f(this.uPulseAge, this.pulseAge);
    gl.uniform1f(this.uScroll, this.scrollRatio);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
