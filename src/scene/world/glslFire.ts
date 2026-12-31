import {
  AdditiveBlending,
  DoubleSide,
  Group,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
} from 'three';

export interface BlackbodyFireOptions {
  /** Base flame width in meters */
  width: number;
  /** Flame height in meters */
  height: number;
  /** Number of crossed curved planes (3–4 outer + 1 inner core) */
  planes?: number;
  /** Baseline flame brightness multiplier */
  intensity?: number;
  /** Seed offset to decouple multiple fires */
  seed?: number;
}

export interface BlackbodyFireRig {
  group: Group;
  update: (time: number, intensity: number) => void;
  dispose: () => void;
}

/**
 * Custom highp GLSL volumetric-style turbulence fire using crossed tapered planes.
 * Features sharp licking flame tongues (tight smoothstep edge clip) and a physically
 * inspired blackbody color ramp (#fff4c8 core -> #ff9e2c mid -> #d9380a tips).
 */
export function createBlackbodyFireRig(opts: BlackbodyFireOptions): BlackbodyFireRig {
  const { width, height, planes = 4, intensity = 1.0, seed = 1.0 } = opts;
  const group = new Group();
  group.name = 'glsl-blackbody-fire';

  const outerGeo = new PlaneGeometry(width, height, 4, 8);
  outerGeo.translate(0, height * 0.44, 0);
  // Subtle outward arch so crossed blades never look razor-flat edge-on
  const op = outerGeo.attributes.position!;
  for (let i = 0; i < op.count; i++) {
    const x = op.getX(i);
    const y = op.getY(i);
    const ny = Math.max(0, y / height);
    op.setZ(i, Math.sin((x / width) * Math.PI) * width * 0.08 * (1 - ny * 0.5));
  }
  outerGeo.computeVertexNormals();

  const makeMat = (coreBias: number, phaseOffset: number, speed: number): ShaderMaterial =>
    new ShaderMaterial({
      precision: 'highp',
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      blending: AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: intensity },
        uCoreBias: { value: coreBias },
        uSeed: { value: seed + phaseOffset },
        uSpeed: { value: speed },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform float uTime;
        uniform float uIntensity;
        uniform float uCoreBias;
        uniform float uSeed;
        uniform float uSpeed;
        varying vec2 vUv;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = hash21(i);
          float b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0));
          float d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }

        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.54;
          mat2 m = mat2(0.80, -0.60, 0.60, 0.80);
          for (int i = 0; i < 4; i++) {
            v += a * noise(p);
            p = m * p * 2.08 + vec2(1.7, 9.2);
            a *= 0.5;
          }
          return v;
        }

        void main() {
          float x = (vUv.x - 0.5) * 2.0; // -1 .. +1
          float y = vUv.y;               // 0 (base) .. 1 (tip)
          float t = uTime * uSpeed + uSeed * 3.17;

          // Upward-scrolling 2D FBM turbulence for sharp licking flame tongues
          float n1 = fbm(vec2(x * 2.25 + uSeed, y * 3.1 - t * 2.15));
          float n2 = fbm(vec2(x * 4.4 - uSeed * 0.6, y * 5.6 - t * 3.45));
          float turb = (n1 * 0.68 + n2 * 0.32) - 0.46;

          // Tapered teardrop flame SDF warped sharply more toward the tips
          float sway = sin(t * 1.9 + y * 4.2 + uSeed) * 0.16 * y;
          float widthEnv = pow(clamp(1.0 - y, 0.0, 1.0), 0.72) * (0.86 + 0.28 * smoothstep(0.0, 0.24, y));
          float dist = abs(x - sway - turb * (0.36 + y * 0.92)) / max(0.04, widthEnv);

          // Split upper tongues so the tip licks organically into separate bright fingers
          float tongueBreak = turb * smoothstep(0.28, 0.92, y) * 1.15;
          float sdf = dist - tongueBreak;

          // Tight smoothstep clipping = sharp licking flames (zero blurry cotton-candy radial glow!)
          float flameMask = 1.0 - smoothstep(0.46, 0.74, sdf);
          float baseFade = smoothstep(0.0, 0.11, y);
          float tipFade = smoothstep(1.0, 0.58, y - turb * 0.22);
          float alpha = flameMask * baseFade * tipFade;

          if (alpha < 0.025) discard;

          // Physically calibrated LINEAR HDR blackbody ramp (additive across 4+2 crossed blades without white blowout!)
          float heat = clamp((1.0 - y * 0.98) * (1.0 - sdf * 0.55) + uCoreBias + (n2 - 0.5) * 0.30, 0.0, 1.25);
          vec3 tipCol = vec3(0.68, 0.038, 0.002);    // deep molten crimson-ember tips
          vec3 midCol = vec3(1.00, 0.255, 0.016);    // saturated amber-orange mid tongues
          vec3 coreCol = vec3(1.00, 0.78, 0.28);     // warm incandescent gold core

          vec3 col = mix(tipCol, midCol, smoothstep(0.16, 0.56, heat));
          col = mix(col, coreCol, smoothstep(0.60, 1.02, heat));

          // Balanced energy across overlapping additive blades keeps flames crisp & glowing without white clipping
          float energy = mix(0.42, 0.94, smoothstep(0.28, 0.96, heat)) * uIntensity;
          gl_FragColor = vec4(col * energy * alpha, alpha * min(1.0, uIntensity));
        }
      `,
    });

  const materials: ShaderMaterial[] = [];
  for (let i = 0; i < planes; i++) {
    const mat = makeMat(0.04, i * 2.13, 0.96 + (i % 3) * 0.09);
    materials.push(mat);
    const blade = new Mesh(outerGeo, mat);
    blade.rotation.y = (i / planes) * Math.PI;
    blade.renderOrder = 3;
    group.add(blade);
  }

  // Tight incandescent inner core blade pair
  const coreGeo = new PlaneGeometry(width * 0.56, height * 0.66, 2, 4);
  coreGeo.translate(0, height * 0.28, 0);
  const coreMat = makeMat(0.28, 7.41, 1.18);
  materials.push(coreMat);
  for (let c = 0; c < 2; c++) {
    const inner = new Mesh(coreGeo, coreMat);
    inner.rotation.y = c * (Math.PI * 0.5) + 0.4;
    inner.renderOrder = 4;
    group.add(inner);
  }

  const update = (time: number, nextIntensity: number) => {
    const active = nextIntensity > 0.01;
    group.visible = active;
    if (!active) return;
    for (const m of materials) {
      m.uniforms.uTime!.value = time;
      m.uniforms.uIntensity!.value = nextIntensity;
    }
  };

  const dispose = () => {
    outerGeo.dispose();
    coreGeo.dispose();
    for (const m of materials) m.dispose();
  };

  return { group, update, dispose };
}
