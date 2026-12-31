import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DodecahedronGeometry,
  Float32BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  NormalBlending,
  Object3D,
  PlaneGeometry,
  PointLight,
  Points,
  Quaternion,
  ShaderMaterial,
  Vector2,
  Vector3,
} from 'three';
import { createPbrMaterial, ensureAoUv } from '../loaders/pbrMaterial.ts';
import type { QualityTierConfig } from '../qualityTier.ts';
import type { ProceduralTextureLibrary } from '../textures.ts';
import { getGroundHeight } from './terrain.ts';
import { createBlackbodyFireRig } from './glslFire.ts';
import type { WindField } from './windField.ts';

export interface BonfireRig {
  group: Group;
  worldPos: Vector3;
  ready: Promise<void>;
  /** Replaces fallback ring stones with instanced stones cloned from loaded rock_moss_set_01.glb */
  attachRingStonesFromGlb: (rockGlbRoot: Object3D) => void;
  setLightActive: (active: boolean) => void;
  setQuality: (cfg: QualityTierConfig) => void;
  update: (time: number, dt: number, intensity: number) => void;
  dispose: () => void;
}

const BONFIRE_X = 4.0;
const BONFIRE_Z = 6.7;

const SPARK_COUNT = 38;
const SMOKE_COUNT = 18;

function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Deterministic non-harmonic bonfire flicker formula with subtle jitter. */
export function computeBonfireFlicker(time: number, intensity: number): number {
  const clamped = Math.max(0, Math.min(1, intensity));
  if (clamped <= 0.001) return 0;
  const jitter = Math.sin(time * 43.7) * Math.sin(time * 19.3) * 0.06;
  const wave = 0.75 + 0.15 * Math.sin(13.0 * time) + 0.1 * Math.sin(27.3 * time) + jitter;
  return Math.max(0.25, wave) * clamped;
}

/**
 * Builds a grounded clearing bonfire using:
 * - burned_ground_01 1K PBR ash bed + pulsing HDR ember bed
 * - 10 instanced ring stones cloned from rock_moss_set_01.glb (zero extra payload)
 * - 6 instanced crossed star-pattern firewood logs with charred vertex colors
 * - Single Points flame shader (gl_PointSize <= 220), preallocated sparks & low-opacity smoke
 * - Non-shadow-casting flickering PointLight + soft radial ground glow decal
 */
export function buildBonfire(
  textures: ProceduralTextureLibrary,
  maxAnisotropy = 8,
  windField?: WindField
): BonfireRig {
  const group = new Group();
  group.name = 'bonfire';
  const groundY = getGroundHeight(BONFIRE_X, BONFIRE_Z);
  group.position.set(BONFIRE_X, groundY, BONFIRE_Z);
  const worldPos = new Vector3(BONFIRE_X, groundY, BONFIRE_Z);
  const rng = createRng(7741);

  // 1. Mounded ash bed using burned_ground_01 (1K PBR)
  const ashGeo = new CylinderGeometry(0.68, 0.88, 0.14, 24, 1, false);
  ashGeo.translate(0, 0.04, 0);
  ensureAoUv(ashGeo);
  const ashPbr = createPbrMaterial({
    slug: 'burned_ground_01',
    basePath: './textures',
    repeat: [1.4, 1.4],
    anisotropy: maxAnisotropy,
    roughness: 1.0,
    metalness: 0.0,
    aoMapIntensity: 1.2,
    normalScale: 1.35,
    fallbackColor: '#2a221d',
  });
  const ashMesh = new Mesh(ashGeo, ashPbr.material);
  ashMesh.receiveShadow = true;
  ashMesh.castShadow = true;
  group.add(ashMesh);

  // 2. Pulsing orange ember bed mask (HDR > 1.0 feeds half-res UnrealBloomPass)
  const emberGeo = new CircleGeometry(0.54, 24);
  emberGeo.rotateX(-Math.PI / 2);
  const emberMat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      varying vec2 vUv;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
                   mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      void main() {
        vec2 c = vUv - 0.5;
        float r = length(c) * 2.0;
        float radial = smoothstep(1.0, 0.12, r);
        float n = noise(c * 14.0 + vec2(uTime * 0.4, -uTime * 0.3));
        float pulse = 0.72 + 0.28 * sin(uTime * 2.6 + n * 6.0);
        float mask = smoothstep(0.32, 0.85, n) * radial * pulse * uIntensity;
        vec3 col = mix(vec3(1.1, 0.24, 0.02), vec3(2.35, 0.92, 0.22), smoothstep(0.3, 0.9, mask));
        gl_FragColor = vec4(col * mask, mask * 0.92);
      }
    `,
  });
  const emberBed = new Mesh(emberGeo, emberMat);
  emberBed.position.y = 0.118;
  group.add(emberBed);

  // 3. Soft radial ground glow decal under the stone ring
  const glowGeo = new CircleGeometry(3.4, 24);
  glowGeo.rotateX(-Math.PI / 2);
  const glowMat = new MeshBasicMaterial({
    color: new Color(1.4, 0.58, 0.16),
    map: textures.softGlow,
    transparent: true,
    opacity: 0.0,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  const groundGlow = new Mesh(glowGeo, glowMat);
  groundGlow.position.y = 0.022;
  group.add(groundGlow);

  // 4. Tightened 14-stone mossy ring around glowing ember bed (matches ref_00s & ref_26s)
  const stoneCount = 14;
  const stoneMatrices: Matrix4[] = [];
  const dummy = new Object3D();
  for (let i = 0; i < stoneCount; i++) {
    const angle = (i / stoneCount) * Math.PI * 2 + (rng() - 0.5) * 0.1;
    const radius = 0.72 + (rng() - 0.5) * 0.08;
    dummy.position.set(Math.cos(angle) * radius, 0.09, Math.sin(angle) * radius);
    dummy.rotation.set((rng() - 0.5) * 0.2, angle + rng() * 1.4, (rng() - 0.5) * 0.2);
    dummy.scale.set(0.88 + rng() * 0.34, 0.72 + rng() * 0.24, 0.8 + rng() * 0.26);
    dummy.updateMatrix();
    stoneMatrices.push(dummy.matrix.clone());
  }

  const ringStoneGeo = new DodecahedronGeometry(0.21, 2);
  const rsp = ringStoneGeo.attributes.position!;
  for (let i = 0; i < rsp.count; i++) {
    const vx = rsp.getX(i);
    const vy = rsp.getY(i);
    const vz = rsp.getZ(i);
    const wobble = 0.88 + 0.22 * Math.sin(vx * 9.0 + vy * 7.0) * Math.cos(vz * 8.0);
    rsp.setXYZ(i, vx * wobble, vy * wobble * 0.86, vz * wobble);
  }
  ringStoneGeo.computeVertexNormals();
  ensureAoUv(ringStoneGeo);

  const ringStonePbr = createPbrMaterial({
    slug: 'rock_wall_02',
    basePath: './textures',
    repeat: [1.0, 1.0],
    anisotropy: maxAnisotropy,
    roughness: 1.0,
    metalness: 0.0,
    aoMapIntensity: 1.2,
    normalScale: 1.35,
    fallbackColor: '#5c5852',
  });

  const ringMesh = new InstancedMesh(ringStoneGeo, ringStonePbr.material, stoneCount);
  ringMesh.castShadow = true;
  ringMesh.receiveShadow = true;
  for (let i = 0; i < stoneCount; i++) ringMesh.setMatrixAt(i, stoneMatrices[i]!);
  ringMesh.instanceMatrix.needsUpdate = true;
  group.add(ringMesh);

  // Kept as a no-op seam for caller compatibility (low-poly PBR ring protects the 1M tri budget).
  const attachRingStonesFromGlb = (_rockGlbRoot: Object3D) => {
    void _rockGlbRoot;
  };

  // 5. Flat crossed star-pattern firewood logs (deep charred charcoal core + wet dark bark ends — matches ref_26s!)
  const logGeo = new CylinderGeometry(0.068, 0.078, 0.92, 8, 4);
  logGeo.rotateZ(Math.PI / 2);
  ensureAoUv(logGeo);
  const lp = logGeo.attributes.position!;
  const logColors = new Float32Array(lp.count * 3);
  for (let i = 0; i < lp.count; i++) {
    const x = Math.abs(lp.getX(i)); // 0 = charred center inside fire, 0.46 = outer bark end
    const charMask = Math.max(0, Math.min(1, 1 - (x - 0.16) / 0.26));
    const r = 0.11 * (1 - charMask) + 0.02 * charMask;
    const g = 0.08 * (1 - charMask) + 0.015 * charMask;
    const b = 0.06 * (1 - charMask) + 0.014 * charMask;
    logColors[i * 3] = r;
    logColors[i * 3 + 1] = g;
    logColors[i * 3 + 2] = b;
  }
  logGeo.setAttribute('color', new Float32BufferAttribute(logColors, 3));

  const logPbr = createPbrMaterial({
    slug: 'knotted_pine_bark',
    basePath: './textures',
    repeat: [1.0, 1.4],
    anisotropy: maxAnisotropy,
    roughness: 1.0,
    metalness: 0.0,
    aoMapIntensity: 1.15,
    normalScale: 1.25,
    fallbackColor: '#4c3828',
  });
  logPbr.material.vertexColors = true;
  logPbr.material.emissive = new Color('#ff5a14');
  logPbr.material.emissiveIntensity = 0.0;

  const logCount = 8;
  const logsMesh = new InstancedMesh(logGeo, logPbr.material, logCount);
  logsMesh.castShadow = true;
  logsMesh.receiveShadow = true;
  const q = new Quaternion();
  for (let i = 0; i < logCount; i++) {
    const ang = (i / logCount) * Math.PI * 2 + (i % 2) * 0.18;
    const isTepee = i >= 4;
    const tilt = isTepee ? 0.52 + (i % 2) * 0.14 : 0.2 + (i % 2) * 0.08;
    q.setFromEuler(dummy.rotation.set(0, ang, tilt));
    dummy.position.set(
      Math.cos(ang) * (isTepee ? 0.18 : 0.1),
      isTepee ? 0.28 : 0.16 + (i % 2) * 0.04,
      Math.sin(ang) * (isTepee ? 0.18 : 0.1)
    );
    dummy.quaternion.copy(q);
    dummy.scale.set(isTepee ? 0.86 : 0.94 + (i % 3) * 0.08, 1, 1);
    dummy.updateMatrix();
    logsMesh.setMatrixAt(i, dummy.matrix);
  }
  logsMesh.instanceMatrix.needsUpdate = true;
  group.add(logsMesh);

  // 6. Custom highp GLSL turbulence blackbody fire (sharp licking flame tongues, zero blurry sprites!)
  const glslFire = createBlackbodyFireRig({
    width: 0.96,
    height: 1.24,
    planes: 4,
    intensity: 1.15,
    seed: 1.3,
  });
  glslFire.group.position.set(0, 0.1, 0);
  group.add(glslFire.group);

  // Keep lightweight dummy Flame objects out — glslFire replaces the blurry Points cloud completely.

  // 7. Rising Ember Sparks (preallocated Float32Arrays — zero per-frame allocations)
  const sparkPos = new Float32Array(SPARK_COUNT * 3);
  const sparkBaseX = new Float32Array(SPARK_COUNT);
  const sparkBaseZ = new Float32Array(SPARK_COUNT);
  const sparkLife = new Float32Array(SPARK_COUNT);
  const sparkSpeed = new Float32Array(SPARK_COUNT);
  const sparkPhase = new Float32Array(SPARK_COUNT);
  for (let i = 0; i < SPARK_COUNT; i++) {
    const a = rng() * Math.PI * 2;
    const r = rng() * 0.28;
    sparkBaseX[i] = Math.cos(a) * r;
    sparkBaseZ[i] = Math.sin(a) * r;
    sparkLife[i] = rng();
    sparkSpeed[i] = 0.28 + rng() * 0.34;
    sparkPhase[i] = rng() * Math.PI * 2;
  }
  const sparkGeo = new BufferGeometry();
  sparkGeo.setAttribute('position', new BufferAttribute(sparkPos, 3));
  const sparkMat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      uMap: { value: textures.softGlow },
      uIntensity: { value: 0 },
    },
    vertexShader: /* glsl */ `
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp(16.0 / max(1.0, -mv.z), 1.6, 3.8);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform sampler2D uMap;
      uniform float uIntensity;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        float core = smoothstep(0.5, 0.08, d);
        vec3 col = vec3(2.8, 1.25, 0.28);
        gl_FragColor = vec4(col * core, core * uIntensity);
      }
    `,
  });
  const sparks = new Points(sparkGeo, sparkMat);
  sparks.frustumCulled = false;
  group.add(sparks);

  // 8. Zero-CPU billowing FBM campfire smoke plume (InstancedMesh of domain-warped wind-noise billboards!)
  const smokeGeo = new PlaneGeometry(1.0, 1.0);
  const smokeOffsets = new Float32Array(SMOKE_COUNT);
  const smokeSeeds = new Float32Array(SMOKE_COUNT);
  for (let i = 0; i < SMOKE_COUNT; i++) {
    smokeOffsets[i] = i / SMOKE_COUNT;
    smokeSeeds[i] = rng() * Math.PI * 2;
  }
  smokeGeo.setAttribute('aOffset', new InstancedBufferAttribute(smokeOffsets, 1));
  smokeGeo.setAttribute('aSeed', new InstancedBufferAttribute(smokeSeeds, 1));

  const smokeNoiseFallback = windField?.uniforms.uWindNoise.value ?? textures.smokePuff;
  const smokeMat = new ShaderMaterial({
    precision: 'highp',
    transparent: true,
    depthWrite: false,
    blending: NormalBlending,
    uniforms: {
      uNoiseMap: { value: smokeNoiseFallback },
      uUseWindAtlas: { value: windField ? 1.0 : 0.0 },
      uTime: { value: 0 },
      uWindDir: windField ? windField.uniforms.uWindDir : { value: new Vector2(0.84, 0.54) },
      uGust: windField ? windField.uniforms.uGustStrength : { value: 1.0 },
      uIntensity: { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute float aOffset;
      attribute float aSeed;
      uniform float uTime;
      uniform vec2 uWindDir;
      uniform float uGust;
      varying vec2 vUv;
      varying float vLife;
      varying float vSeed;
      void main() {
        vUv = uv;
        vSeed = aSeed;
        float t = fract(uTime * 0.165 + aOffset);
        vLife = t;
        // Organic upward rise with shared wind-gust bend & subtle curl
        float gustBend = (0.85 + 0.35 * uGust) * t * t;
        vec3 center = vec3(
          uWindDir.x * gustBend * 1.45 + sin(uTime * 0.72 + aSeed + t * 4.0) * (0.08 + t * 0.28),
          0.62 + t * 4.15,
          uWindDir.y * gustBend * -0.85 + cos(uTime * 0.64 + aSeed + t * 3.3) * (0.08 + t * 0.24)
        );
        float scale = mix(0.62, 2.55, pow(t, 0.78));
        vec4 mvCenter = modelViewMatrix * vec4(center, 1.0);
        float rot = aSeed + t * 0.85;
        float cr = cos(rot);
        float sr = sin(rot);
        vec2 bill = vec2(
          position.x * cr - position.y * sr,
          position.x * sr + position.y * cr
        ) * scale;
        mvCenter.xy += bill;
        gl_Position = projectionMatrix * mvCenter;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform sampler2D uNoiseMap;
      uniform float uUseWindAtlas;
      uniform float uTime;
      uniform float uIntensity;
      varying vec2 vUv;
      varying float vLife;
      varying float vSeed;
      void main() {
        vec2 p = vUv - 0.5;
        float r = length(p);
        float radial = smoothstep(0.49, 0.11, r);
        if (radial < 0.005) discard;

        float alphaNoise = 1.0;
        float densityShade = 0.5;
        if (uUseWindAtlas > 0.5) {
          vec2 nUv = vUv * 0.85 + vec2(vSeed * 0.13, -uTime * 0.075 - vLife * 0.25);
          vec4 n1 = texture2D(uNoiseMap, nUv);
          vec2 warp = (n1.gb - 0.5) * 0.26;
          vec4 n2 = texture2D(uNoiseMap, nUv * 1.9 + warp + vec2(0.17, -uTime * 0.05));
          float fbm = n1.a * 0.62 + n2.a * 0.38;
          // Erode outer edge softly with FBM billow so smoke curls instead of forming circles
          float erode = smoothstep(0.24 + vLife * 0.18, 0.78, fbm * radial * 1.55);
          alphaNoise = erode;
          densityShade = clamp(fbm, 0.0, 1.0);
        } else {
          alphaNoise = texture2D(uNoiseMap, vUv).a * radial;
        }

        float env = smoothstep(0.0, 0.18, vLife) * smoothstep(1.0, 0.26, vLife);
        float alpha = alphaNoise * env * 0.26 * uIntensity;
        if (alpha < 0.004) discard;

        // Dark charcoal campfire smoke (warm amber under-belly fading to translucent cool slate — pines stay visible!)
        vec3 warmBelly = vec3(0.42, 0.18, 0.06) * (0.72 + 0.42 * densityShade);
        vec3 coolPlume = vec3(0.068, 0.090, 0.122) * (0.75 + 0.38 * densityShade);
        vec3 col = mix(warmBelly, coolPlume, smoothstep(0.05, 0.42, vLife));
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  const smoke = new InstancedMesh(smokeGeo, smokeMat, SMOKE_COUNT);
  smoke.name = 'bonfire-fbm-smoke';
  smoke.frustumCulled = false;
  smoke.renderOrder = 4;
  const idSmokeMat = new Matrix4();
  for (let i = 0; i < SMOKE_COUNT; i++) smoke.setMatrixAt(i, idSmokeMat);
  smoke.instanceMatrix.needsUpdate = true;
  group.add(smoke);

  // 9. Flickering warm PointLight (castShadow = false — zero cube shadow map overhead!)
  const fireLight = new PointLight(0xff8c36, 0, 19, 1.65);
  fireLight.position.set(0, 0.72, 0);
  fireLight.castShadow = false;
  group.add(fireLight);

  const sparkAttr = sparkGeo.attributes.position as BufferAttribute;
  let smokeDrawCount = SMOKE_COUNT;

  const setQuality = (cfg: QualityTierConfig) => {
    const sCount = cfg.tier === 'low' ? 10 : Math.max(10, Math.round(SPARK_COUNT * cfg.particleRatio));
    smokeDrawCount = cfg.tier === 'low' ? 0 : Math.max(6, Math.round(SMOKE_COUNT * cfg.particleRatio));
    sparkGeo.setDrawRange(0, sCount);
    smoke.count = smokeDrawCount;
    ashMesh.castShadow = cfg.shadowMapEnabled;
    ringMesh.castShadow = cfg.shadowMapEnabled;
    logsMesh.castShadow = cfg.shadowMapEnabled;
  };

  const update = (time: number, dt: number, intensity: number) => {
    const safeDt = Math.min(0.05, Math.max(0, dt));
    const clamped = Math.max(0, Math.min(1, intensity));
    const active = clamped > 0.01;

    glslFire.group.visible = active;
    sparks.visible = active;
    smoke.visible = active && smokeDrawCount > 0;
    emberBed.visible = active;
    groundGlow.visible = active;

    if (!active) {
      fireLight.intensity = 0;
      logPbr.material.emissiveIntensity = 0;
      return;
    }

    const flicker = computeBonfireFlicker(time, clamped);
    glslFire.update(time, clamped * (0.95 + flicker * 0.25));
    emberMat.uniforms.uTime!.value = time;
    emberMat.uniforms.uIntensity!.value = clamped;
    sparkMat.uniforms.uIntensity!.value = clamped;
    smokeMat.uniforms.uTime!.value = time;
    smokeMat.uniforms.uIntensity!.value = clamped;

    logPbr.material.emissiveIntensity = 0.02 + flicker * 0.04;
    glowMat.opacity = Math.min(0.45, flicker * 0.36);

    // Animate ONLY intensity & subtle warm color shift (fixed position prevents shadow-edge crawl!)
    fireLight.intensity = flicker * 7.6;
    const warmShift = (flicker - 0.72) * 0.14;
    fireLight.color.setRGB(
      1.0,
      Math.max(0.46, Math.min(0.68, 0.56 + warmShift)),
      Math.max(0.16, Math.min(0.32, 0.22 + warmShift * 0.45))
    );

    // Update rising ember sparks in-place
    for (let i = 0; i < SPARK_COUNT; i++) {
      let life = sparkLife[i]! + safeDt * sparkSpeed[i]!;
      if (life >= 1) life -= 1;
      sparkLife[i] = life;
      const ph = sparkPhase[i]!;
      sparkAttr.setXYZ(
        i,
        sparkBaseX[i]! + life * 0.38 + Math.sin(time * 3.4 + ph + life * 7.0) * 0.14 * life,
        0.24 + life * (1.8 + 1.2 * clamped),
        sparkBaseZ[i]! - life * 0.18 + Math.cos(time * 2.9 + ph + life * 6.0) * 0.14 * life
      );
    }
    sparkAttr.needsUpdate = true;
  };

  const ready = Promise.all([ashPbr.ready, ringStonePbr.ready, logPbr.ready]).then(() => undefined);

  const dispose = () => {
    ashGeo.dispose();
    ashPbr.dispose();
    emberGeo.dispose();
    emberMat.dispose();
    glowGeo.dispose();
    glowMat.dispose();
    ringStoneGeo.dispose();
    ringStonePbr.dispose();
    logGeo.dispose();
    logPbr.dispose();
    glslFire.dispose();
    sparkGeo.dispose();
    sparkMat.dispose();
    smokeGeo.dispose();
    smokeMat.dispose();
  };

  const setLightActive = (active: boolean) => {
    fireLight.visible = active;
  };

  return { group, worldPos, ready, attachRingStonesFromGlb, setLightActive, setQuality, update, dispose };
}
