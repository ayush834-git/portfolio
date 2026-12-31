import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  Color,
  ConeGeometry,
  DoubleSide,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  NormalBlending,
  PlaneGeometry,
  Points,
  ShaderMaterial,
  SphereGeometry,
  UniformsLib,
  UniformsUtils,
  Vector2,
  Vector3,
} from 'three';
import type { MoodState } from '../mood.ts';
import type { QualityTierConfig } from '../qualityTier.ts';
import type { ProceduralTextureLibrary } from '../textures.ts';
import { buildNightSky } from './nightSky.ts';
import { buildExteriorVolumetrics } from './volumetrics.ts';
import type { WindField } from './windField.ts';

export interface AtmosphereRig {
  /** Outdoor volumetric FX (shafts, mist, Fresnel cones, dust motes, smoke, fireflies, embers) hidden indoors. */
  group: Group;
  /** Shared real sky dome + NASA Milky Way Night Sky (stays visible behind interior windows!). */
  skyGroup: Group;
  moonHitMesh: Mesh;
  ready: Promise<void>;
  setQuality: (cfg: QualityTierConfig) => void;
  triggerWishMeteor: () => void;
  update: (time: number, dt: number, mood: MoodState, dpr?: number, includeOutdoorFx?: boolean) => void;
  dispose: () => void;
}

function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function buildAtmosphere(
  textures: ProceduralTextureLibrary,
  chimneyTop: Vector3,
  lanternWorld: Vector3,
  frontWindowWorlds: readonly Vector3[] = [],
  bonfireWorld?: Vector3,
  windField?: WindField
): AtmosphereRig {
  const group = new Group();
  group.name = 'atmosphere-outdoor-fx';
  const skyGroup = new Group();
  skyGroup.name = 'shared-sky-dome';
  const rng = createRng(9001);
  const fireOrigin = bonfireWorld ?? new Vector3(4.0, 0.2, 6.7);

  // 1. Custom GLSL Sky Dome (fog: false so Milky Way & night sky stay razor-sharp)
  const skyGeo = new SphereGeometry(160, 36, 24);
  const skyMat = new ShaderMaterial({
    precision: 'highp',
    side: BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uZenith: { value: new Color('#738b9b') },
      uMid: { value: new Color('#a9bbc4') },
      uHorizon: { value: new Color('#d4dce0') },
      uSunDir: { value: new Vector3(-0.45, 0.24, -0.86).normalize() },
      uSunColor: { value: new Color('#f5a654') },
      uSunGlow: { value: 0.35 },
      uStarOpacity: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uTime;
      uniform vec3 uZenith;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uSunGlow;
      uniform float uStarOpacity;
      varying vec3 vDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 2; i++) {
          v += a * noise(p);
          p *= 2.03;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, 0.0, 1.0);
        vec3 sky = mix(uHorizon, uMid, smoothstep(0.0, 0.34, h));
        sky = mix(sky, uZenith, smoothstep(0.28, 0.92, h));

        float sunCos = max(dot(d, normalize(uSunDir)), 0.0);
        float halo = pow(max(sunCos, 0.0001), 9.0) * 0.42 * uSunGlow;
        float disc = smoothstep(0.9965, 0.9992, sunCos) * 1.15 * uSunGlow;
        sky += uSunColor * (halo + disc);

        if (d.y > 0.03) {
          vec2 cuv = d.xz / (d.y + 0.24) * 1.55 + vec2(uTime * 0.014, uTime * 0.005);
          float cl = smoothstep(0.46, 0.82, fbm(cuv));
          float horizonFade = smoothstep(0.03, 0.22, d.y) * smoothstep(0.95, 0.45, d.y);
          vec3 cloudCol = mix(uHorizon, uSunColor, 0.25 + 0.45 * pow(max(sunCos, 0.0001), 3.0) * uSunGlow);
          sky = mix(sky, cloudCol, cl * horizonFade * 0.32);
        }

        sky += (hash(gl_FragCoord.xy) - 0.5) * 0.008;
        gl_FragColor = vec4(clamp(sky, 0.0, 5.0), 1.0);
      }
    `,
  });
  const skyDome = new Mesh(skyGeo, skyMat);
  skyDome.renderOrder = -2;
  skyDome.frustumCulled = false;
  skyGroup.add(skyDome);

  // Realistic Night Sky overlay (2K Milky Way + Moon + Mie halo + cirrus + 5.5k stars + meteors)
  const nightSky = buildNightSky();
  skyGroup.add(nightSky.group);

  // 2. Additive Volumetric Sun Shafts (Dawn/Dusk only; hidden at Night when opacity=0)
  const shaftGeo = new ConeGeometry(2.5, 16.5, 10, 1, true);
  shaftGeo.translate(0, -8.25, 0);
  const shaftMat = new ShaderMaterial({
    precision: 'highp',
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0.0 },
      uColor: { value: new Color('#ffcf86') },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      void main() {
        vUv = uv;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uTime;
      uniform float uOpacity;
      uniform vec3 uColor;
      varying vec2 vUv;
      varying vec3 vNormalView;
      void main() {
        float edgeMask =
          smoothstep(0.0, 0.28, vUv.x) *
          smoothstep(1.0, 0.72, vUv.x) *
          smoothstep(0.0, 0.28, vUv.y) *
          smoothstep(1.0, 0.72, vUv.y);
        float edge = pow(max(abs(vNormalView.z), 0.0001), 1.8);
        float dust = 0.74 + 0.26 * sin(vUv.y * 16.0 - uTime * 0.6 + vUv.x * 8.0);
        float alpha = edgeMask * edge * dust * uOpacity * 0.11;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });

  const shaftSpecs: Array<[number, number, number, number, number]> = [
    [6.6, 11.6, -2.2, 0.42, 0.62],
    [3.4, 12.1, 2.0, 0.45, 0.58],
    [0.8, 11.4, -5.2, 0.4, 0.64],
  ];
  const shafts: Mesh[] = [];
  for (const [x, y, z, rx, rz] of shaftSpecs) {
    const shaft = new Mesh(shaftGeo, shaftMat);
    shaft.position.set(x, y, z);
    shaft.rotation.set(rx, 0.2, rz);
    shafts.push(shaft);
    group.add(shaft);
  }

  // 3. Drifting Cool Blue-Silver Valley Fog Sheets with strict 4-edge alpha falloff (zero visible quad borders!)
  const mistMat = new ShaderMaterial({
    precision: 'highp',
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    fog: false,
    uniforms: {
      uMap: { value: textures.mistSheet },
      uColor: { value: new Color('#7fa4cc') },
      uOpacity: { value: 0.22 },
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
      uniform sampler2D uMap;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        float edgeMask =
          smoothstep(0.0, 0.28, vUv.x) *
          smoothstep(1.0, 0.72, vUv.x) *
          smoothstep(0.0, 0.28, vUv.y) *
          smoothstep(1.0, 0.72, vUv.y);
        float texA = texture2D(uMap, vUv).a;
        float alpha = texA * edgeMask * uOpacity;
        if (alpha < 0.002) discard;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });
  const mistGeo = new PlaneGeometry(26, 12);
  const mistCards: Array<{ mesh: Mesh; baseX: number; speed: number; phase: number }> = [];
  const mistCoords: Array<[number, number, number, number, number]> = [
    [-12, 2.2, -16, 1.9, 0.18],
    [10, 2.0, -15, 1.8, -0.14],
    [2, 1.75, -10.5, 1.62, 0.04],
    [12.5, 1.75, 2.5, 1.48, 0.68],
    // Soft valley mist drift visible down between watchtower ridge and glowing cabin clearing (ref_36s)
    [12.5, 2.4, 11.0, 1.85, -0.58],
    [6.5, 2.6, -4.5, 2.1, 0.22],
  ];
  for (let i = 0; i < mistCoords.length; i++) {
    const [x, y, z, s, ry] = mistCoords[i]!;
    const card = new Mesh(mistGeo, mistMat);
    card.position.set(x, y, z);
    card.rotation.y = ry;
    card.scale.setScalar(s);
    group.add(card);
    mistCards.push({ mesh: card, baseX: x, speed: 0.16 + i * 0.03, phase: i * 1.4 });
  }

  // 4. Exterior Fresnel Volumetric Light Cones + Confined GPU Dust Motes (2 draw calls)
  const volumetrics = buildExteriorVolumetrics(frontWindowWorlds, lanternWorld);
  group.add(volumetrics.group);

  // 5. GPU Chimney Smoke Plume (1 draw call, InstancedMesh of 18 NormalBlending billboards, moonlit slate #6B7C93)
  const smokeCount = 18;
  const smokeGeo = new PlaneGeometry(1.0, 1.0);
  const smokeOffsets = new Float32Array(smokeCount);
  const smokeSeeds = new Float32Array(smokeCount);
  for (let i = 0; i < smokeCount; i++) {
    smokeOffsets[i] = i / smokeCount;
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
    fog: false,
    uniforms: {
      uNoiseMap: { value: smokeNoiseFallback },
      uUseWindAtlas: { value: windField ? 1.0 : 0.0 },
      uTime: { value: 0 },
      uWindDir: windField ? windField.uniforms.uWindDir : { value: new Vector2(0.84, 0.54) },
      uGust: windField ? windField.uniforms.uGustStrength : { value: 1.0 },
      uOrigin: { value: chimneyTop.clone() },
      uColor: { value: new Color('#5A6C82') },
      uOpacity: { value: 0.36 },
    },
    vertexShader: /* glsl */ `
      attribute float aOffset;
      attribute float aSeed;
      uniform float uTime;
      uniform vec2 uWindDir;
      uniform float uGust;
      uniform vec3 uOrigin;
      varying vec2 vUv;
      varying float vLife;
      varying float vSeed;
      void main() {
        vUv = uv;
        vSeed = aSeed;
        float t = fract(uTime * 0.105 + aOffset);
        vLife = t;
        float gustBend = (0.85 + 0.35 * uGust) * t * t;
        // Upward rise with shared forest wind bend & subtle curl
        vec3 center = uOrigin + vec3(
          uWindDir.x * gustBend * 4.2 + sin(uTime * 0.45 + aSeed + t * 4.2) * (0.20 + t * 0.58),
          t * 7.8,
          uWindDir.y * gustBend * -2.2 + cos(uTime * 0.38 + aSeed + t * 3.4) * (0.16 + t * 0.42)
        );
        float scale = mix(0.68, 3.6, pow(t, 0.82));
        vec4 mvCenter = modelViewMatrix * vec4(center, 1.0);
        // Camera-facing billboard quad offset in view space
        float rot = aSeed + t * 0.95;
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
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying float vLife;
      varying float vSeed;
      void main() {
        float r = length(vUv - 0.5);
        float radial = smoothstep(0.49, 0.12, r);
        if (radial < 0.005) discard;
        float alphaNoise = 1.0;
        if (uUseWindAtlas > 0.5) {
          vec2 nUv = vUv * 0.82 + vec2(vSeed * 0.17, -uTime * 0.055 - vLife * 0.22);
          vec4 n1 = texture2D(uNoiseMap, nUv);
          vec2 warp = (n1.gb - 0.5) * 0.24;
          vec4 n2 = texture2D(uNoiseMap, nUv * 1.85 + warp);
          float fbm = n1.a * 0.62 + n2.a * 0.38;
          alphaNoise = smoothstep(0.24 + vLife * 0.18, 0.78, fbm * radial * 1.55);
        } else {
          alphaNoise = texture2D(uNoiseMap, vUv).a * radial;
        }
        float env = smoothstep(0.0, 0.18, vLife) * smoothstep(1.0, 0.22, vLife) * uOpacity;
        float alpha = alphaNoise * env;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });
  const smokeMesh = new InstancedMesh(smokeGeo, smokeMat, smokeCount);
  smokeMesh.name = 'gpu-chimney-smoke';
  smokeMesh.frustumCulled = false;
  smokeMesh.renderOrder = 3;
  const idMat = new Matrix4();
  for (let i = 0; i < smokeCount; i++) {
    smokeMesh.setMatrixAt(i, idMat);
  }
  smokeMesh.instanceMatrix.needsUpdate = true;
  group.add(smokeMesh);

  // 6. GPU Forest Fireflies (1 draw call, 190 low-altitude yellow-green #D6F56B over clearing & rich firefly trail!)
  const fireflyCount = 190;
  const ffPos = new Float32Array(fireflyCount * 3);
  const ffPhase = new Float32Array(fireflyCount);
  const ffSpeed = new Float32Array(fireflyCount);
  for (let i = 0; i < fireflyCount; i++) {
    let x = 0;
    let y = 1.0;
    let z = 0;
    if (i < 65) {
      x = -5.8 + rng() * 14.5;
      y = 0.35 + rng() * 1.65;
      z = 2.6 + rng() * 12.2;
    } else if (i < 150) {
      // Rich waist-high firefly swarm lining the damp woodland trail from campfire -> watchtower stairs (ref_28s/30s)
      const u = rng();
      const spread = (rng() - 0.5) * 6.4;
      x = 4.2 + u * 11.2 - spread * 0.45;
      z = 6.8 + u * 6.2 + spread * 0.88;
      y = 0.5 + rng() * 2.5;
    } else {
      x = (rng() - 0.5) * 32;
      y = 1.0 + rng() * 2.8;
      z = -6.0 + rng() * 24.0;
    }
    ffPos[i * 3] = x;
    ffPos[i * 3 + 1] = y;
    ffPos[i * 3 + 2] = z;
    ffPhase[i] = rng() * Math.PI * 2;
    ffSpeed[i] = 0.55 + rng() * 0.65;
  }
  const ffGeo = new BufferGeometry();
  ffGeo.setAttribute('position', new BufferAttribute(ffPos, 3));
  ffGeo.setAttribute('aPhase', new BufferAttribute(ffPhase, 1));
  ffGeo.setAttribute('aSpeed', new BufferAttribute(ffSpeed, 1));

  const ffUniforms = UniformsUtils.merge([
    UniformsLib.fog,
    {
      uTime: { value: 0 },
      uOpacity: { value: 1.0 },
      uColor: { value: new Color('#d6f56b') },
    },
  ]);
  const ffMat = new ShaderMaterial({
    precision: 'highp',
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    fog: true,
    uniforms: ffUniforms,
    vertexShader: /* glsl */ `
      #include <fog_pars_vertex>
      attribute float aPhase;
      attribute float aSpeed;
      uniform float uTime;
      varying float vPulse;
      void main() {
        float t = uTime * aSpeed + aPhase;
        vec3 wander = position + vec3(
          sin(t * 0.58) * 0.85 + cos(t * 0.27) * 0.42,
          sin(t * 0.92 + 1.3) * 0.34,
          cos(t * 0.51 + 0.7) * 0.78
        );
        vPulse = 0.28 + 0.72 * pow(max(0.5 + 0.5 * sin(uTime * 1.45 + aPhase * 3.1), 0.0001), 2.4);
        vec4 mvPosition = modelViewMatrix * vec4(wander, 1.0);
        gl_PointSize = clamp((38.0 + 18.0 * vPulse) / max(1.0, -mvPosition.z), 2.2, 8.8);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      #include <fog_pars_fragment>
      uniform float uOpacity;
      uniform vec3 uColor;
      varying float vPulse;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        float glow = smoothstep(0.5, 0.04, d);
        gl_FragColor = vec4(uColor * (1.28 * glow), glow * vPulse * uOpacity * 0.9);
        #include <fog_fragment>
      }
    `,
  });
  const fireflyPoints = new Points(ffGeo, ffMat);
  fireflyPoints.name = 'gpu-forest-fireflies';
  fireflyPoints.frustumCulled = false;
  fireflyPoints.renderOrder = 5;
  group.add(fireflyPoints);

  // 7. GPU Rising Bonfire & Chimney Embers (1 draw call, 90 embers: heat-to-ash ramp)
  const emberCount = 90;
  const embOrigin = new Float32Array(emberCount * 3);
  const embOffset = new Float32Array(emberCount);
  const embSpeed = new Float32Array(emberCount);
  const embRise = new Float32Array(emberCount);
  const embPhase = new Float32Array(emberCount);
  for (let i = 0; i < emberCount; i++) {
    const fromBonfire = i < 55;
    if (fromBonfire) {
      embOrigin[i * 3] = fireOrigin.x + (rng() - 0.5) * 0.72;
      embOrigin[i * 3 + 1] = fireOrigin.y + 0.25;
      embOrigin[i * 3 + 2] = fireOrigin.z + (rng() - 0.5) * 0.72;
      embSpeed[i] = 0.2 + rng() * 0.22;
      embRise[i] = 4.0 + rng() * 3.0;
    } else {
      embOrigin[i * 3] = chimneyTop.x + (rng() - 0.5) * 0.22;
      embOrigin[i * 3 + 1] = chimneyTop.y + 0.1;
      embOrigin[i * 3 + 2] = chimneyTop.z + (rng() - 0.5) * 0.22;
      embSpeed[i] = 0.18 + rng() * 0.16;
      embRise[i] = 3.8 + rng() * 2.2;
    }
    embOffset[i] = rng();
    embPhase[i] = rng() * Math.PI * 2;
  }
  const embGeo = new BufferGeometry();
  embGeo.setAttribute('position', new BufferAttribute(embOrigin, 3));
  embGeo.setAttribute('aOffset', new BufferAttribute(embOffset, 1));
  embGeo.setAttribute('aSpeed', new BufferAttribute(embSpeed, 1));
  embGeo.setAttribute('aRise', new BufferAttribute(embRise, 1));
  embGeo.setAttribute('aPhase', new BufferAttribute(embPhase, 1));

  const embMat = new ShaderMaterial({
    precision: 'highp',
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      attribute float aOffset;
      attribute float aSpeed;
      attribute float aRise;
      attribute float aPhase;
      uniform float uTime;
      varying float vLife;
      void main() {
        float t = fract(uTime * aSpeed + aOffset);
        vLife = t;
        vec3 p = position + vec3(
          t * t * 0.85 + sin(uTime * 2.4 + aPhase + t * 6.5) * (0.08 + 0.34 * t),
          t * aRise,
          -t * t * 0.4 + cos(uTime * 2.0 + aPhase + t * 5.8) * (0.08 + 0.28 * t)
        );
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = clamp(mix(42.0, 14.0, t) / max(1.0, -mv.z), 1.5, 6.2);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uOpacity;
      varying float vLife;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        float glow = smoothstep(0.5, 0.06, d);
        vec3 hot = vec3(1.0, 0.941, 0.761);    // #FFF0C2
        vec3 mid = vec3(1.0, 0.494, 0.0);      // #FF7E00
        vec3 ash = vec3(0.2, 0.067, 0.0);      // #331100
        vec3 col = vLife < 0.45
          ? mix(hot, mid, vLife / 0.45)
          : mix(mid, ash, (vLife - 0.45) / 0.55);
        float alpha = glow * smoothstep(0.0, 0.08, vLife) * smoothstep(1.0, 0.65, vLife) * uOpacity;
        gl_FragColor = vec4(col * 1.4, alpha);
      }
    `,
  });
  const emberPoints = new Points(embGeo, embMat);
  emberPoints.name = 'gpu-rising-embers';
  emberPoints.frustumCulled = false;
  emberPoints.renderOrder = 5;
  group.add(emberPoints);

  // 8. Igloo-style Sparse Toroidal GPU Wind Motes (1 draw call, mod()-wrapped box, 0% CPU — subtle cool mist specks!)
  const moteCount = 96;
  const wmPos = new Float32Array(moteCount * 3);
  const wmSeed = new Float32Array(moteCount);
  const wmSpeed = new Float32Array(moteCount);
  for (let i = 0; i < moteCount; i++) {
    wmPos[i * 3] = (rng() - 0.5) * 34;
    wmPos[i * 3 + 1] = rng() * 10;
    wmPos[i * 3 + 2] = (rng() - 0.5) * 28;
    wmSeed[i] = rng() * 6.2831;
    wmSpeed[i] = 0.55 + rng() * 0.95;
  }
  const wmGeo = new BufferGeometry();
  wmGeo.setAttribute('position', new BufferAttribute(wmPos, 3));
  wmGeo.setAttribute('aSeed', new BufferAttribute(wmSeed, 1));
  wmGeo.setAttribute('aSpeed', new BufferAttribute(wmSpeed, 1));
  const wmMat = new ShaderMaterial({
    precision: 'highp',
    transparent: true,
    depthWrite: false,
    blending: NormalBlending,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uWindDir: windField ? windField.uniforms.uWindDir : { value: new Vector2(0.84, 0.54) },
      uGust: windField ? windField.uniforms.uGustStrength : { value: 1.0 },
      uColor: { value: new Color('#9ab4d2') },
      uOpacity: { value: 0.24 },
    },
    vertexShader: /* glsl */ `
      attribute float aSeed;
      attribute float aSpeed;
      uniform float uTime;
      uniform vec2 uWindDir;
      uniform float uGust;
      varying float vFade;
      void main() {
        vec3 bounds = vec3(17.0, 5.2, 14.0);
        vec3 center = vec3(3.0, 4.6, 5.0);
        float drift = uTime * aSpeed * 1.15 * (0.85 + 0.25 * uGust);
        vec3 p = position;
        p.x += uWindDir.x * drift + sin(uTime * 0.6 + aSeed) * 0.45;
        p.y -= uTime * (0.28 + aSpeed * 0.16) + cos(uTime * 0.5 + aSeed) * 0.22;
        p.z += uWindDir.y * drift * 0.55;
        // Toroidal modular wrap around clearing/trail box (zero CPU respawns!)
        p = mod(p + bounds, bounds * 2.0) - bounds;
        float yFade = smoothstep(bounds.y, bounds.y * 0.55, abs(p.y));
        float xFade = smoothstep(bounds.x, bounds.x * 0.72, abs(p.x));
        vFade = yFade * xFade;
        vec4 mv = modelViewMatrix * vec4(p + center, 1.0);
        float nearFade = smoothstep(1.8, 4.5, -mv.z);
        vFade *= nearFade;
        gl_PointSize = clamp((1.6 + aSpeed * 1.1) * (16.0 / max(1.0, -mv.z)), 1.4, 5.2);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying float vFade;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        float soft = smoothstep(0.5, 0.08, d);
        gl_FragColor = vec4(uColor, soft * vFade * uOpacity);
      }
    `,
  });
  const windMotes = new Points(wmGeo, wmMat);
  windMotes.name = 'igloo-wind-motes';
  windMotes.frustumCulled = false;
  windMotes.renderOrder = 3;
  group.add(windMotes);

  let allowVolumetrics = true;
  const setQuality = (cfg: QualityTierConfig) => {
    allowVolumetrics = cfg.enableVolumetrics;
    nightSky.setQuality(cfg);
    volumetrics.setQuality(cfg);
    for (const s of shafts) s.visible = cfg.enableVolumetrics;
    smokeMesh.count = Math.max(6, Math.round(smokeCount * cfg.particleRatio));
    ffGeo.setDrawRange(0, Math.max(24, Math.round(fireflyCount * cfg.particleRatio)));
    embGeo.setDrawRange(0, Math.max(24, Math.round(emberCount * cfg.particleRatio)));
    wmGeo.setDrawRange(0, cfg.tier === 'low' ? 24 : Math.max(36, Math.round(moteCount * cfg.particleRatio)));
    for (let i = 0; i < mistCards.length; i++) {
      mistCards[i]!.mesh.visible = cfg.tier === 'low' ? i < 2 : true;
    }
  };

  const update = (time: number, dt: number, mood: MoodState, dpr = 1.0, includeOutdoorFx = true) => {
    const safeDt = Math.min(0.05, Math.max(0, dt));
    nightSky.update(time, safeDt, mood, dpr);

    // Sky Dome
    skyMat.uniforms.uTime!.value = time;
    skyMat.uniforms.uZenith!.value.setRGB(mood.skyZenith.r, mood.skyZenith.g, mood.skyZenith.b);
    skyMat.uniforms.uMid!.value.setRGB(mood.skyMid.r, mood.skyMid.g, mood.skyMid.b);
    skyMat.uniforms.uHorizon!.value.setRGB(mood.skyHorizon.r, mood.skyHorizon.g, mood.skyHorizon.b);
    skyMat.uniforms.uSunDir!.value.set(mood.sunDir[0], mood.sunDir[1], mood.sunDir[2]);
    skyMat.uniforms.uSunColor!.value.setRGB(mood.sunColor.r, mood.sunColor.g, mood.sunColor.b);
    skyMat.uniforms.uSunGlow!.value = mood.sunGlow;
    skyMat.uniforms.uStarOpacity!.value = mood.starOpacity;

    if (!includeOutdoorFx) return;

    // God Rays (skip work when invisible at night or on Low tier)
    const showShafts = allowVolumetrics && mood.sunShaftOpacity > 0.005;
    for (const s of shafts) s.visible = showShafts;
    if (showShafts) {
      shaftMat.uniforms.uTime!.value = time;
      shaftMat.uniforms.uOpacity!.value = mood.sunShaftOpacity;
      shaftMat.uniforms.uColor!.value.setRGB(mood.sunColor.r, mood.sunColor.g, mood.sunColor.b);
    }

    // Mist drift (slightly richer cool blue-silver valley depth haze across clearing & watchtower trail!)
    mistMat.uniforms.uColor!.value.setRGB(mood.fogColor.r * 1.18, mood.fogColor.g * 1.2, mood.fogColor.b * 1.24);
    mistMat.uniforms.uOpacity!.value = Math.min(0.28, mood.mistOpacity * 0.28);
    for (const mc of mistCards) {
      mc.mesh.position.x = mc.baseX + Math.sin(time * mc.speed + mc.phase) * 2.8;
    }

    // Fresnel Light Cones + Confined Dust Motes
    volumetrics.update(time, mood);

    // Pure GPU uniform updates (ZERO CPU particle loops!)
    smokeMat.uniforms.uTime!.value = time;
    smokeMat.uniforms.uColor!.value.set('#5C7088').lerp(
      new Color(mood.fogColor.r, mood.fogColor.g, mood.fogColor.b),
      0.34
    );
    ffMat.uniforms.uTime!.value = time;
    ffMat.uniforms.uOpacity!.value = mood.fireflyOpacity;
    embMat.uniforms.uTime!.value = time;
    embMat.uniforms.uOpacity!.value = Math.max(0.0, Math.min(1.0, (mood.lanternIntensity - 0.5) / 2.2));
    wmMat.uniforms.uTime!.value = time;
    wmMat.uniforms.uColor!.value.setRGB(
      Math.min(1, mood.fogColor.r * 2.2 + 0.34),
      Math.min(1, mood.fogColor.g * 2.2 + 0.38),
      Math.min(1, mood.fogColor.b * 2.2 + 0.44)
    );
    wmMat.uniforms.uOpacity!.value = mood.starOpacity > 0.3 ? 0.24 : 0.14;
  };

  const dispose = () => {
    nightSky.dispose();
    volumetrics.dispose();
    skyGeo.dispose();
    skyMat.dispose();
    shaftGeo.dispose();
    shaftMat.dispose();
    mistGeo.dispose();
    mistMat.dispose();
    smokeGeo.dispose();
    smokeMat.dispose();
    ffGeo.dispose();
    ffMat.dispose();
    embGeo.dispose();
    embMat.dispose();
    wmGeo.dispose();
    wmMat.dispose();
  };

  return {
    group,
    skyGroup,
    moonHitMesh: nightSky.moonHitMesh,
    ready: nightSky.ready,
    setQuality,
    triggerWishMeteor: () => nightSky.triggerWishMeteor(),
    update,
    dispose,
  };
}
