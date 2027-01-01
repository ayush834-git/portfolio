/**
 * Raw WebGL Silk shader hero adapted directly from ayush834-git/sih1
 * (`ui/src/components/ui/rds-silk.tsx`, 21st.dev "Silk" — zero dependencies).
 *
 * Adapted strictly to the Timber & Code high-contrast obsidian & amber palette:
 * - Pure OLED black -> charcoal -> smoked bronze -> exact #f3a664 warm amber
 * - Perceptual OKLab colour interpolation & smooth Dave Hoskins anti-banding grain
 * - Interactive cursor swirl vortex (lerped smoothly on pointer move)
 * - 2M pixel cap, ResizeObserver, IntersectionObserver & visibility pause,
 *   reduced-motion static frame support, and clean WebGL context disposal.
 */

const VERT = /* glsl */ `
  attribute vec2 a_position;
  void main() {
    gl_Position = vec4(a_position, 0.0, 1.0);
  }
`;

const FRAG = /* glsl */ `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

uniform vec3 u_colors[8];
uniform vec4 u_scene;      // resolution.xy, time, colour count
uniform vec4 u_shape;      // scale, intensity, paramA, warp
uniform vec4 u_surface;    // detail, contrast, brightness, saturation
uniform vec4 u_finish;     // hue, vignette, blur, grain
uniform vec4 u_transform;  // seed, rotation, drift, OKLab toggle
uniform vec4 u_space;      // offset.xy, pointer.xy
uniform vec4 u_cursor;     // presence, effect, strength, radius

#define u_resolution u_scene.xy
#define u_time u_scene.z
#define u_colorCount u_scene.w
#define u_scale u_shape.x
#define u_intensity u_shape.y
#define u_paramA u_shape.z
#define u_warp u_shape.w
#define u_detail u_surface.x
#define u_contrast u_surface.y
#define u_brightness u_surface.z
#define u_saturation u_surface.w
#define u_hue u_finish.x
#define u_vignette u_finish.y
#define u_blur u_finish.z
#define u_grain u_finish.w
#ifdef GL_FRAGMENT_PRECISION_HIGH
#define u_seed u_transform.x
#else
#define u_seed mod(u_transform.x, 31.0)
#endif
#define u_rotate u_transform.y
#define u_drift u_transform.z
#define u_oklab u_transform.w
#define u_offset u_space.xy
#define u_mouse u_space.zw
#define u_cursorPresence u_cursor.x
#define u_cursorEffect u_cursor.y
#define u_cursorStrength u_cursor.z
#define u_cursorRadius u_cursor.w

float hash21(vec2 p) {
#ifndef GL_FRAGMENT_PRECISION_HIGH
  p = mod(p, 31.0);
#endif
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float grainHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = p * 2.03 + vec2(17.0, 9.2);
    a *= 0.5;
  }
  return v;
}

vec3 srgbToLinear(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
}

vec3 linearToSrgb(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

vec3 linToOklab(vec3 c) {
  float l = 0.4122214708 * c.r + 0.5363325363 * c.g + 0.0514459929 * c.b;
  float m = 0.2119034982 * c.r + 0.6806995451 * c.g + 0.1073969566 * c.b;
  float s = 0.0883024619 * c.r + 0.2817188376 * c.g + 0.6299787005 * c.b;
  l = pow(max(l, 0.0), 1.0 / 3.0);
  m = pow(max(m, 0.0), 1.0 / 3.0);
  s = pow(max(s, 0.0), 1.0 / 3.0);
  return vec3(
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s
  );
}

vec3 oklabToLin(vec3 c) {
  float l = c.x + 0.3963377774 * c.y + 0.2158037573 * c.z;
  float m = c.x - 0.1055613458 * c.y - 0.0638541728 * c.z;
  float s = c.x - 0.0894841775 * c.y - 1.2914855480 * c.z;
  l = l * l * l;
  m = m * m * m;
  s = s * s * s;
  return vec3(
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
  );
}

vec3 mixColour(vec3 a, vec3 b, float t) {
  if (u_oklab > 0.5) {
    vec3 la = linToOklab(srgbToLinear(a));
    vec3 lb = linToOklab(srgbToLinear(b));
    return clamp(linearToSrgb(oklabToLin(mix(la, lb, t))), 0.0, 1.0);
  }
  return mix(a, b, t);
}

vec3 palette(float x) {
  float n = max(u_colorCount - 1.0, 1.0);
  float f = clamp(x, 0.0, 1.0) * n;
  vec3 col = u_colors[0];
  for (int i = 0; i < 7; i++) {
    if (float(i) < n) {
      col = mixColour(col, u_colors[i + 1], smoothstep(0.0, 1.0, clamp(f - float(i), 0.0, 1.0)));
    }
  }
  return col;
}

vec3 hueRotate(vec3 col, float a) {
  const mat3 toYIQ = mat3(
    0.299, 0.596, 0.211,
    0.587, -0.274, -0.523,
    0.114, -0.322, 0.312
  );
  const mat3 toRGB = mat3(
    1.0, 1.0, 1.0,
    0.956, -0.272, -1.106,
    0.621, -0.647, 1.703
  );
  vec3 yiq = toYIQ * col;
  float ca = cos(a), sa = sin(a);
  yiq = vec3(yiq.x, yiq.y * ca - yiq.z * sa, yiq.y * sa + yiq.z * ca);
  return toRGB * yiq;
}

vec3 shade(vec2 p, float t) {
  vec2 q = p * 1.6;
  float amp = 0.25 + u_intensity * 0.85;
  for (float i = 1.0; i < 5.0; i += 1.0) {
    q.x += amp / i * cos(i * 2.4 * q.y + t * 0.8 + u_seed);
    q.y += amp / i * cos(i * 1.7 * q.x + t * 0.6);
  }
  return palette(0.5 + 0.5 * sin(q.x + q.y));
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_resolution.xy;
  vec2 screenUv = uv;
  vec2 p = (gl_FragCoord.xy - 0.5 * u_resolution.xy) / min(u_resolution.x, u_resolution.y);
  float cursorMask = 0.0;

  if (u_cursorPresence > 0.001) {
    vec2 cursor = (0.5 * u_mouse * u_resolution.xy) / min(u_resolution.x, u_resolution.y);
    vec2 cursorDelta = p - cursor;
    float cursorDistance = length(cursorDelta);
    vec2 cursorDirection = cursorDelta / max(cursorDistance, 0.0001);
    cursorMask = u_cursorPresence * (1.0 - smoothstep(0.0, u_cursorRadius, cursorDistance));
    if (u_cursorEffect < 1.5) {
      p -= cursorDirection * cursorMask * u_cursorStrength * 0.24;
    } else if (u_cursorEffect < 2.5) {
      float cursorAngle = cursorMask * u_cursorStrength * 2.2;
      float cc = cos(cursorAngle), cs = sin(cursorAngle);
      p = cursor + mat2(cc, -cs, cs, cc) * cursorDelta;
    } else if (u_cursorEffect < 3.5) {
      float ripple = sin(cursorDistance / max(u_cursorRadius, 0.001) * 18.0 - u_time * 5.0);
      p -= cursorDirection * ripple * cursorMask * u_cursorStrength * 0.07;
    }
  }

  p *= u_scale;
  if (abs(u_rotate) > 0.0001) {
    float cr = cos(u_rotate), sr = sin(u_rotate);
    p = mat2(cr, -sr, sr, cr) * p;
  }
  p += u_offset;
  if (u_drift > 0.0001) {
    p += u_drift * vec2(sin(u_time * 0.31), cos(u_time * 0.23));
  }
  if (u_warp > 0.0) {
    p += u_warp * (vec2(fbm(p * u_detail + u_seed), fbm(p * u_detail + vec2(5.2, 1.3))) - 0.5);
  }

  vec3 col = shade(p, u_time);

  if (abs(u_contrast - 1.0) > 0.0001) col = (col - 0.5) * u_contrast + 0.5;
  if (abs(u_saturation - 1.0) > 0.0001) {
    float luma = dot(col, vec3(0.299, 0.587, 0.114));
    col = mix(vec3(luma), col, u_saturation);
  }
  if (abs(u_hue) > 0.0001) col = hueRotate(col, u_hue);
  if (abs(u_brightness) > 0.0001) col += u_brightness;
  if (u_vignette > 0.0001) {
    float vd = length(screenUv - 0.5) * 1.41421356;
    col *= 1.0 - u_vignette * smoothstep(0.35, 1.0, vd);
  }
  if (u_grain > 0.0001) {
    col += (grainHash(gl_FragCoord.xy + vec2(u_seed * 17.0, u_seed * 31.0)) - 0.5) * u_grain;
  }

  // Keep bottom-left headline resting cleanly against ground tone (darkens on dark, brightens on light)
  float leftQuiet = smoothstep(0.06, 0.62, screenUv.x * 0.88 + screenUv.y * 0.52);
  col = mix(mix(u_colors[0], col, 0.28), col, leftQuiet);

  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

export type HeroThemeMode = 'light' | 'dark';

// S01 Kyoto Washi & Hanko dual-theme Silk stops (washi paper + sumi ink + hanko vermilion)
const THEME_CONFIG: Record<
  HeroThemeMode,
  { colors: [number, number, number][]; contrast: number; brightness: number; vignette: number; grain: number }
> = {
  dark: {
    colors: [
      [0.078, 0.071, 0.063], // #141210 sumi charcoal
      [0.141, 0.106, 0.090], // #241B17 deep cedar-sumi
      [0.769, 0.243, 0.161], // #C43E29 hanko vermilion
      [0.941, 0.922, 0.882], // #F0EBE1 warm washi parchment
      [0.941, 0.922, 0.882],
      [0.941, 0.922, 0.882],
      [0.941, 0.922, 0.882],
      [0.941, 0.922, 0.882],
    ],
    contrast: 1.12,
    brightness: -0.02,
    vignette: 0.36,
    grain: 0.028,
  },
  light: {
    colors: [
      [0.957, 0.941, 0.902], // #F4F0E6 washi bone paper
      [0.894, 0.855, 0.784], // #E4DAC8 warm stone
      [0.820, 0.286, 0.231], // #D1493B vermilion seal
      [0.118, 0.110, 0.102], // #1E1C1A sumi ink
      [0.118, 0.110, 0.102],
      [0.118, 0.110, 0.102],
      [0.118, 0.110, 0.102],
      [0.118, 0.110, 0.102],
    ],
    contrast: 1.04,
    brightness: 0.02,
    vignette: 0.10,
    grain: 0.025,
  },
};

const UNIFORMS = {
  colorCount: 4.0,
  scale: 1.18,
  intensity: 0.44,
  paramA: 0.5,
  warp: 0.0,
  detail: 2.4,
  saturation: 0.96,
  hue: 0.0,
  blur: 0.0,
  seed: 707.0,
  rotate: 0.0,
  offsetX: -0.10,
  offsetY: 0.0,
  drift: 0.0,
  cursorEffect: 2.0,    // smooth interactive swirl vortex under cursor
  cursorStrength: 0.68,
  cursorRadius: 0.48,
  oklab: 1.0,
  timeScale: -0.34,     // serene, calm slow-flowing silk drift
};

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
  private inView = true;
  private visible = true;
  private lastNow: number | null = null;
  private startTs = 0;
  private readonly initialTimeOffset = 3.4; // Open directly on the iconic curved amber ribbon

  private mouseX = 0.32;
  private mouseY = 0.16;
  private targetX = 0.32;
  private targetY = 0.16;
  private cursorPresence = 0;
  private targetPresence = 0;
  private pointerKnown = false;
  private pointerClientX = 0;
  private pointerClientY = 0;
  private bounds: DOMRect | null = null;

  private theme: HeroThemeMode = 'dark';
  private uColors: WebGLUniformLocation | null = null;
  private uSurface: WebGLUniformLocation | null = null;
  private uFinish: WebGLUniformLocation | null = null;
  private uScene: WebGLUniformLocation | null = null;
  private uSpace: WebGLUniformLocation | null = null;
  private uCursor: WebGLUniformLocation | null = null;

  private resizeObserver: ResizeObserver | null = null;
  private intersectionObserver: IntersectionObserver | null = null;
  private readonly reducedMotion =
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  private readonly onResizeBound = () => this.updateLayout();
  private readonly onPointerMoveBound = (e: PointerEvent) => this.handlePointerMove(e);
  private readonly onPointerLeaveBound = () => this.handlePointerLeave();
  private readonly onVisibilityBound = () => this.handleVisibility();

  constructor(private readonly canvas: HTMLCanvasElement, private readonly host: HTMLElement, initialTheme: HeroThemeMode = 'dark') {
    this.theme = initialTheme;
  }

  public setTheme(mode: HeroThemeMode): void {
    this.theme = mode;
    if (!this.gl || !this.program) return;
    this.applyThemeUniforms();
    this.draw(performance.now());
  }

  private applyThemeUniforms(): void {
    const gl = this.gl;
    if (!gl) return;
    const tc = THEME_CONFIG[this.theme];
    gl.uniform3fv(this.uColors, new Float32Array(tc.colors.flat()));
    gl.uniform4f(this.uSurface, UNIFORMS.detail, tc.contrast, tc.brightness, UNIFORMS.saturation);
    gl.uniform4f(this.uFinish, UNIFORMS.hue, tc.vignette, UNIFORMS.blur, tc.grain);
  }

  public start(): void {
    if (this.running) return;
    const gl = this.canvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' });
    if (!gl) {
      this.host.classList.add('is-fallback-grad');
      return;
    }

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERT);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG);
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

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    this.buf = buf;

    const loc = gl.getAttribLocation(prog, 'a_position');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    this.uColors = gl.getUniformLocation(prog, 'u_colors');
    const uShape = gl.getUniformLocation(prog, 'u_shape');
    this.uSurface = gl.getUniformLocation(prog, 'u_surface');
    this.uFinish = gl.getUniformLocation(prog, 'u_finish');
    const uTransform = gl.getUniformLocation(prog, 'u_transform');
    this.uScene = gl.getUniformLocation(prog, 'u_scene');
    this.uSpace = gl.getUniformLocation(prog, 'u_space');
    this.uCursor = gl.getUniformLocation(prog, 'u_cursor');

    gl.uniform4f(uShape, UNIFORMS.scale, UNIFORMS.intensity, UNIFORMS.paramA, UNIFORMS.warp);
    gl.uniform4f(uTransform, UNIFORMS.seed, UNIFORMS.rotate, UNIFORMS.drift, UNIFORMS.oklab);
    this.applyThemeUniforms();

    this.running = true;
    this.startTs = performance.now();
    this.visible = document.visibilityState === 'visible';
    this.bounds = this.host.getBoundingClientRect();
    this.resizeCanvas();

    window.addEventListener('resize', this.onResizeBound, { passive: true });
    window.addEventListener('pointermove', this.onPointerMoveBound, { passive: true });
    window.addEventListener('pointercancel', this.onPointerLeaveBound);
    window.addEventListener('blur', this.onPointerLeaveBound);
    document.documentElement.addEventListener('pointerleave', this.onPointerLeaveBound);
    document.addEventListener('visibilitychange', this.onVisibilityBound);

    if ('ResizeObserver' in window) {
      this.resizeObserver = new ResizeObserver(() => this.updateLayout());
      this.resizeObserver.observe(this.host);
    }
    if ('IntersectionObserver' in window) {
      this.intersectionObserver = new IntersectionObserver(([entry]) => {
        this.inView = entry?.isIntersecting ?? true;
        if (this.inView) {
          this.requestRender();
        } else if (this.rafId !== 0) {
          cancelAnimationFrame(this.rafId);
          this.rafId = 0;
          this.lastNow = null;
        }
      });
      this.intersectionObserver.observe(this.host);
    }

    this.draw(performance.now());
    if (!this.reducedMotion) {
      this.requestRender();
    }
  }

  public destroy(): void {
    this.running = false;
    cancelAnimationFrame(this.rafId);
    this.rafId = 0;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.intersectionObserver?.disconnect();
    this.intersectionObserver = null;
    window.removeEventListener('resize', this.onResizeBound);
    window.removeEventListener('pointermove', this.onPointerMoveBound);
    window.removeEventListener('pointercancel', this.onPointerLeaveBound);
    window.removeEventListener('blur', this.onPointerLeaveBound);
    document.documentElement.removeEventListener('pointerleave', this.onPointerLeaveBound);
    document.removeEventListener('visibilitychange', this.onVisibilityBound);
    if (this.gl) {
      if (this.buf) this.gl.deleteBuffer(this.buf);
      if (this.program) this.gl.deleteProgram(this.program);
      this.gl.getExtension('WEBGL_lose_context')?.loseContext();
      this.gl = null;
    }
  }

  private resizeCanvas(): void {
    if (!this.gl || !this.bounds) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rawW = Math.max(1, Math.round(this.bounds.width * dpr));
    const rawH = Math.max(1, Math.round(this.bounds.height * dpr));
    const pixelScale = Math.min(1, Math.sqrt(2_000_000 / Math.max(1, rawW * rawH)));
    const w = Math.max(1, Math.round(rawW * pixelScale));
    const h = Math.max(1, Math.round(rawH * pixelScale));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      this.gl.viewport(0, 0, w, h);
    }
  }

  private updatePointerTarget(): void {
    if (!this.pointerKnown || !this.bounds || !this.bounds.width || !this.bounds.height) return;
    const inside =
      this.pointerClientX >= this.bounds.left &&
      this.pointerClientX <= this.bounds.right &&
      this.pointerClientY >= this.bounds.top &&
      this.pointerClientY <= this.bounds.bottom;
    if (!inside) {
      this.targetPresence = 0;
      return;
    }
    const nextX = ((this.pointerClientX - this.bounds.left) / this.bounds.width) * 2 - 1;
    const nextY = -(((this.pointerClientY - this.bounds.top) / this.bounds.height) * 2 - 1);
    if (this.targetPresence === 0 && this.cursorPresence < 0.01) {
      this.mouseX = nextX;
      this.mouseY = nextY;
    }
    this.targetX = nextX;
    this.targetY = nextY;
    this.targetPresence = 1;
  }

  private handlePointerMove(e: PointerEvent): void {
    this.pointerKnown = true;
    this.pointerClientX = e.clientX;
    this.pointerClientY = e.clientY;
    this.bounds = this.host.getBoundingClientRect();
    this.updatePointerTarget();
    this.requestRender();
  }

  private handlePointerLeave(): void {
    this.pointerKnown = false;
    this.targetPresence = 0;
    this.requestRender();
  }

  private handleVisibility(): void {
    this.visible = document.visibilityState === 'visible';
    if (this.visible) {
      this.requestRender();
    } else if (this.rafId !== 0) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
      this.lastNow = null;
    }
  }

  private updateLayout(): void {
    this.bounds = this.host.getBoundingClientRect();
    this.resizeCanvas();
    this.updatePointerTarget();
    if (this.reducedMotion) this.draw(performance.now());
    else this.requestRender();
  }

  private requestRender(): void {
    if (this.running && this.visible && this.inView && !this.reducedMotion && this.rafId === 0) {
      this.rafId = requestAnimationFrame((t) => this.render(t));
    }
  }

  private render(now: number): void {
    this.rafId = 0;
    if (!this.running || !this.visible || !this.inView) return;
    const dt = this.lastNow === null ? 0 : Math.min((now - this.lastNow) / 1000, 0.1);
    this.lastNow = now;

    const follow = 1 - Math.exp(-10 * dt);
    this.mouseX += (this.targetX - this.mouseX) * follow;
    this.mouseY += (this.targetY - this.mouseY) * follow;
    this.cursorPresence += (this.targetPresence - this.cursorPresence) * follow;

    this.resizeCanvas();
    this.draw(now);
    this.requestRender();
  }

  private draw(now: number): void {
    const gl = this.gl;
    if (!gl || !this.program) return;
    const elapsed = this.reducedMotion ? 0 : (now - this.startTs) / 1000;
    const shaderTime = (this.initialTimeOffset + elapsed) * UNIFORMS.timeScale;
    gl.uniform4f(this.uScene, this.canvas.width, this.canvas.height, shaderTime, UNIFORMS.colorCount);
    gl.uniform4f(this.uSpace, UNIFORMS.offsetX, UNIFORMS.offsetY, this.mouseX, this.mouseY);
    gl.uniform4f(
      this.uCursor,
      this.cursorPresence,
      UNIFORMS.cursorEffect,
      UNIFORMS.cursorStrength,
      UNIFORMS.cursorRadius
    );
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
