import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  ClampToEdgeWrapping,
  Color,
  Group,
  LinearFilter,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  Points,
  RepeatWrapping,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  TextureLoader,
  Vector3,
} from 'three';
import type { MoodState } from '../mood.ts';
import type { QualityTierConfig } from '../qualityTier.ts';

export interface NightSkyRig {
  group: Group;
  moonHitMesh: Mesh;
  ready: Promise<void>;
  setQuality: (cfg: QualityTierConfig) => void;
  triggerWishMeteor: () => void;
  update: (time: number, dt: number, mood: MoodState, dpr: number) => void;
  dispose: () => void;
}

const STAR_COUNT = 5500;
const METEOR_SLOTS = 2;

function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Realistic blackbody stellar color distribution: O/B/A blue-white, F/G cream-white, K/M warm amber */
function sampleBlackbodyRgb(u: number): [number, number, number] {
  if (u < 0.18) return [0.749, 0.843, 1.0]; // O/B/A (#bfd7ff)
  if (u < 0.7) return [1.0, 0.957, 0.902]; // F/G (#fff4e6)
  return [1.0, 0.8, 0.533]; // K/M (#ffcc88)
}

/** Smoothly computes night sky visibility factor (1.0 in Night, 0.18 subtle twilight in Dusk, 0.0 in Dawn) */
export function computeNightVisibility(starOpacity: number): number {
  const s = Math.max(0, Math.min(1, starOpacity));
  if (s <= 0.01) return 0.0;
  if (s < 0.35) return 0.18 * (s / 0.35);
  return Math.min(1.0, 0.18 + ((s - 0.35) / 0.65) * 0.82);
}

interface MeteorState {
  active: boolean;
  age: number;
  duration: number;
  cooldown: number;
  origin: Vector3;
  dir: Vector3;
  length: number;
}

/**
 * Photorealistic, iGPU-friendly Night Sky (~1.5ms budget on Intel Arc 130T):
 *  1. 2048x1024 NASA SVS 2020 Milky Way dome (BackSide, depthTest=true so opaque cabin/trees occlude cleanly)
 *     + Moon disc & Henyey-Greenstein Mie halo (g=0.78) + 2-tap drifting silver-lined cirrus
 *     + seamless fogColor horizon blending + R2 dithering (highp float throughout)
 *  2. 5,500 twinkling spectral blackbody stars (1 draw call, pixel-clamped, cloud-occluded)
 *  3. 2 pooled shooting stars on a 6–12s cooldown (1 LineSegments draw call)
 */
export function buildNightSky(): NightSkyRig {
  const group = new Group();
  group.name = 'realistic-night-sky';
  const rng = createRng(20261225);

  // Moon positioned cleanly above the NW valley pines (visible over clearing & directly framed from watchtower deck in 07d!)
  const moonDir = new Vector3(-0.62, 0.56, -0.55).normalize();
  const loader = new TextureLoader();

  const milkyWayReady = new Promise<ShaderMaterial['uniforms']['uMilkyWayMap']['value']>((resolve) => {
    loader.load(
      './env/milkyway_2020_2k.webp',
      (tex) => {
        tex.colorSpace = SRGBColorSpace;
        tex.wrapS = RepeatWrapping;
        tex.wrapT = ClampToEdgeWrapping;
        tex.minFilter = LinearFilter;
        tex.magFilter = LinearFilter;
        tex.generateMipmaps = false;
        tex.needsUpdate = true;
        resolve(tex);
      },
      undefined,
      () => resolve(null)
    );
  });

  const cirrusReady = new Promise<ShaderMaterial['uniforms']['uCirrusMap']['value']>((resolve) => {
    loader.load(
      './env/night_cirrus_256.png',
      (tex) => {
        tex.wrapS = RepeatWrapping;
        tex.wrapT = RepeatWrapping;
        tex.minFilter = LinearFilter;
        tex.magFilter = LinearFilter;
        tex.generateMipmaps = false;
        tex.needsUpdate = true;
        resolve(tex);
      },
      undefined,
      () => resolve(null)
    );
  });

  // ── 1. Milky Way + Moon + Henyey-Greenstein Mie Halo + Drifting Cirrus Dome ─
  // depthTest: true (with radius 152 < skyDome 160) so opaque cabin, terrain, and pines ALWAYS occlude sky!
  const domeGeo = new SphereGeometry(152, 48, 32);
  const domeMat = new ShaderMaterial({
    side: BackSide,
    depthTest: true,
    depthWrite: false,
    transparent: true,
    fog: false,
    uniforms: {
      uMilkyWayMap: { value: null },
      uCirrusMap: { value: null },
      uHasMilkyWay: { value: 0.0 },
      uHasCirrus: { value: 0.0 },
      uEnableCirrus: { value: 1.0 },
      uNightVis: { value: 1.0 },
      uZenith: { value: new Color('#02050d') },
      uHorizon: { value: new Color('#111829') },
      uMoonDir: { value: moonDir.clone() },
      uWindA: { value: new Vector3(0, 0, 0) },
      uWindB: { value: new Vector3(0, 0, 0) },
      uGalYaw: { value: -0.68 },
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

      uniform sampler2D uMilkyWayMap;
      uniform sampler2D uCirrusMap;
      uniform float uHasMilkyWay;
      uniform float uHasCirrus;
      uniform float uEnableCirrus;
      uniform float uNightVis;
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      uniform vec3 uMoonDir;
      uniform vec2 uWindA;
      uniform vec2 uWindB;
      uniform float uGalYaw;
      varying vec3 vDir;

      const float PI = 3.14159265359;
      const float INV_2PI = 0.15915494309;
      const float INV_PI = 0.31830988618;

      // Henyey-Greenstein Mie phase function (g = 0.78)
      float hgPhase(float cosTheta, float g) {
        float g2 = g * g;
        float denom = pow(max(1.0 + g2 - 2.0 * g * cosTheta, 0.0001), 1.5);
        return (1.0 - g2) / (4.0 * PI * denom);
      }

      // Equirectangular UV rotated so the bright Sagittarius core sweeps diagonally over Stop 07
      vec2 sampleGalacticUv(vec3 d, float yaw) {
        float cy = cos(yaw);
        float sy = sin(yaw);
        vec3 r = vec3(cy * d.x + sy * d.z, d.y, -sy * d.x + cy * d.z);
        float ct = cos(-0.24);
        float st = sin(-0.24);
        vec3 t = vec3(r.x, ct * r.y - st * r.z, st * r.y + ct * r.z);
        float u = atan(t.z, t.x) * INV_2PI + 0.5;
        float v = asin(clamp(t.y, -1.0, 1.0)) * INV_PI + 0.5;
        return vec2(u, v);
      }

      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, 0.0, 1.0);

        // Deep velvety night airglow fading seamlessly into scene.fog.color at the horizon
        vec3 airglow = mix(uHorizon, uZenith, smoothstep(0.0, 0.42, pow(max(h, 0.0001), 0.68)));
        vec3 col = airglow;

        // 2048x1024 NASA SVS 2020 Milky Way (contrast-shaped so dark dust rifts read velvety black)
        if (uHasMilkyWay > 0.5) {
          vec2 mwUv = sampleGalacticUv(d, uGalYaw);
          vec3 mwRaw = texture2D(uMilkyWayMap, mwUv).rgb;
          vec3 mw = pow(max(mwRaw, vec3(0.0001)), vec3(1.36)) * vec3(1.78, 1.66, 1.88);
          float horizonMask = smoothstep(0.04, 0.28, d.y);
          col += mw * horizonMask * smoothstep(0.15, 1.0, uNightVis);
        }

        // Subtle atmospheric Henyey-Greenstein Mie moon corona (g = 0.78)
        float cosM = max(dot(d, normalize(uMoonDir)), -1.0);
        float mie = hgPhase(max(cosM, 0.0), 0.78);
        vec3 moonGlowCol = vec3(0.72, 0.82, 1.0);
        float moonVis = smoothstep(0.02, 0.16, d.y) * smoothstep(0.15, 0.9, uNightVis);
        col += moonGlowCol * min(mie * 0.095, 0.28) * moonVis;

        // Analytic crisp Moon disc with subtle maria & limb darkening
        float moonDisc = smoothstep(0.99915, 0.99945, cosM);
        if (moonDisc > 0.001) {
          float limb = smoothstep(0.99915, 0.99962, cosM);
          float maria = 0.84 + 0.16 * sin(d.x * 165.0 + d.z * 90.0) * cos(d.y * 140.0);
          vec3 discCol = vec3(1.85, 1.78, 1.62) * (0.7 + 0.3 * limb) * maria;
          col = mix(col, discCol, moonDisc * moonVis);
        }

        // 2-tap drifting night cirrus wisps (smoothly faded near zenith to avoid radial pole pinch)
        if (uHasCirrus > 0.5 && uEnableCirrus > 0.5 && d.y > 0.03) {
          vec2 cuv = d.xz / (d.y + 0.36);
          float c1 = texture2D(uCirrusMap, cuv * 0.38 + uWindA).r;
          float c2 = texture2D(uCirrusMap, cuv * 0.74 - uWindB + vec2(0.37, 0.61)).r;
          float wisp = smoothstep(0.5, 0.85, c1 * 0.62 + c2 * 0.38);
          float fade = smoothstep(0.03, 0.2, d.y) * smoothstep(0.88, 0.48, d.y);
          float silver = pow(max(cosM, 0.0001), 5.5) * 0.72 + 0.14;
          vec3 cloudCol = mix(uHorizon * 0.94, vec3(0.76, 0.84, 1.0), silver);
          col = mix(col, cloudCol, wisp * fade * 0.46 * smoothstep(0.15, 1.0, uNightVis));
        }

        // R2 low-discrepancy anti-banding dither
        float r2 = fract(dot(gl_FragCoord.xy, vec2(0.7548776662, 0.5698402910)));
        col += (r2 - 0.5) * 0.009;

        float alpha = clamp(uNightVis, 0.0, 1.0);
        gl_FragColor = vec4(clamp(col, 0.0, 3.6), alpha);
      }
    `,
  });
  const domeMesh = new Mesh(domeGeo, domeMat);
  domeMesh.renderOrder = -1;
  domeMesh.frustumCulled = false;
  group.add(domeMesh);

  // ── 2. 5,500 Twinkling Spectral Blackbody Stars (1 draw call, cloud-occluded) ─
  const starPos = new Float32Array(STAR_COUNT * 3);
  const starCol = new Float32Array(STAR_COUNT * 3);
  const starSize = new Float32Array(STAR_COUNT);
  const starPhase = new Float32Array(STAR_COUNT);

  for (let i = 0; i < STAR_COUNT; i++) {
    const u = rng();
    const v = rng();
    const theta = u * Math.PI * 2;
    const sinEl = 0.04 + Math.pow(v, 0.84) * 0.96;
    const cosEl = Math.sqrt(Math.max(0, 1 - sinEl * sinEl));
    const rad = 149;
    starPos[i * 3] = Math.cos(theta) * cosEl * rad;
    starPos[i * 3 + 1] = sinEl * rad;
    starPos[i * 3 + 2] = Math.sin(theta) * cosEl * rad;

    const [cr, cg, cb] = sampleBlackbodyRgb(rng());
    // Keep star brightness safely below 1.0 bloom threshold so stars never trigger square halos
    const mag = 0.28 + Math.pow(rng(), 4.2) * 0.62;
    starCol[i * 3] = cr * mag;
    starCol[i * 3 + 1] = cg * mag;
    starCol[i * 3 + 2] = cb * mag;

    starSize[i] = 1.05 + Math.pow(rng(), 3.6) * 2.4;
    starPhase[i] = rng() * Math.PI * 2;
  }

  const starGeo = new BufferGeometry();
  starGeo.setAttribute('position', new BufferAttribute(starPos, 3));
  starGeo.setAttribute('aColor', new BufferAttribute(starCol, 3));
  starGeo.setAttribute('aSize', new BufferAttribute(starSize, 1));
  starGeo.setAttribute('aPhase', new BufferAttribute(starPhase, 1));

  const starMat = new ShaderMaterial({
    transparent: true,
    depthTest: true,
    depthWrite: false,
    blending: AdditiveBlending,
    fog: false,
    uniforms: {
      uWrappedTime: { value: 0 },
      uNightVis: { value: 1.0 },
      uDpr: { value: 1.0 },
      uCirrusMap: { value: null },
      uHasCirrus: { value: 0.0 },
      uEnableCirrus: { value: 1.0 },
      uWindA: { value: new Vector3(0, 0, 0) },
      uWindB: { value: new Vector3(0, 0, 0) },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aPhase;
      uniform float uWrappedTime;
      uniform float uDpr;
      uniform sampler2D uCirrusMap;
      uniform float uHasCirrus;
      uniform float uEnableCirrus;
      uniform vec2 uWindA;
      uniform vec2 uWindB;
      varying vec3 vColor;
      varying float vAlpha;

      void main() {
        vec3 d = normalize(position);
        float twinkle = 0.72 + 0.28 * sin(uWrappedTime * (1.4 + fract(aPhase) * 2.6) + aPhase * 12.0);
        float horizonFade = smoothstep(0.04, 0.2, d.y);

        float cloudOcc = 1.0;
        if (uHasCirrus > 0.5 && uEnableCirrus > 0.5 && d.y > 0.03 && d.y < 0.88) {
          vec2 cuv = d.xz / (d.y + 0.36);
          float c1 = texture2D(uCirrusMap, cuv * 0.38 + uWindA).r;
          float c2 = texture2D(uCirrusMap, cuv * 0.74 - uWindB + vec2(0.37, 0.61)).r;
          float wisp = smoothstep(0.48, 0.82, c1 * 0.62 + c2 * 0.38);
          float fade = smoothstep(0.03, 0.2, d.y) * smoothstep(0.88, 0.48, d.y);
          cloudOcc = 1.0 - wisp * fade * 0.8;
        }

        vColor = aColor;
        vAlpha = twinkle * horizonFade * cloudOcc;
        gl_PointSize = clamp(aSize * uDpr, 1.0 * uDpr, 3.5 * uDpr);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uNightVis;
      varying vec3 vColor;
      varying float vAlpha;

      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        float alpha = smoothstep(0.5, 0.05, d);
        float glow = alpha * alpha;
        float finalAlpha = glow * vAlpha * uNightVis;
        if (finalAlpha < 0.01) discard;
        gl_FragColor = vec4(min(vColor, vec3(0.92)) * glow * uNightVis, finalAlpha);
      }
    `,
  });
  const stars = new Points(starGeo, starMat);
  stars.renderOrder = 0;
  stars.frustumCulled = false;
  group.add(stars);

  // ── 3. Pooled Shooting Stars (2 LineSegments slots, 6–12s cooldown) ────────
  const meteorPos = new Float32Array(METEOR_SLOTS * 2 * 3);
  const meteorCol = new Float32Array(METEOR_SLOTS * 2 * 3);
  const meteorGeo = new BufferGeometry();
  meteorGeo.setAttribute('position', new BufferAttribute(meteorPos, 3));
  meteorGeo.setAttribute('color', new BufferAttribute(meteorCol, 3));
  const meteorMat = new LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.9,
    blending: AdditiveBlending,
    depthTest: true,
    depthWrite: false,
    fog: false,
  });
  const meteorsLine = new LineSegments(meteorGeo, meteorMat);
  meteorsLine.renderOrder = 1;
  meteorsLine.frustumCulled = false;
  group.add(meteorsLine);

  // Invisible raycast sphere centered on the Moon disc for the "WISH" curiosity
  const moonHitGeo = new SphereGeometry(18, 12, 12);
  const moonHitMat = new MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
  const moonHitMesh = new Mesh(moonHitGeo, moonHitMat);
  moonHitMesh.position.copy(moonDir).multiplyScalar(140);
  moonHitMesh.name = 'moon-wish-hitbox';
  group.add(moonHitMesh);

  const meteors: MeteorState[] = Array.from({ length: METEOR_SLOTS }, (_, i) => ({
    active: false,
    age: 0,
    duration: 0.72,
    cooldown: i === 0 ? 3.5 : 8.5,
    origin: new Vector3(),
    dir: new Vector3(),
    length: 14,
  }));

  const spawnMeteor = (m: MeteorState) => {
    const az = rng() * Math.PI * 2;
    const el = 0.42 + rng() * 0.42;
    m.origin.set(
      Math.cos(az) * Math.cos(el) * 142,
      Math.sin(el) * 142,
      Math.sin(az) * Math.cos(el) * 142
    );
    const tangent = new Vector3(-Math.sin(az), -0.35 - rng() * 0.25, Math.cos(az)).normalize();
    m.dir.copy(tangent);
    m.age = 0;
    m.duration = 0.58 + rng() * 0.34;
    m.length = 12 + rng() * 10;
    m.active = true;
  };

  let loadedTextures: Array<ShaderMaterial['uniforms']['uMilkyWayMap']['value']> = [];
  const ready = Promise.all([milkyWayReady, cirrusReady]).then(([mwTex, cirrusTex]) => {
    if (mwTex) {
      domeMat.uniforms.uMilkyWayMap!.value = mwTex;
      domeMat.uniforms.uHasMilkyWay!.value = 1.0;
      loadedTextures.push(mwTex);
    }
    if (cirrusTex) {
      domeMat.uniforms.uCirrusMap!.value = cirrusTex;
      domeMat.uniforms.uHasCirrus!.value = 1.0;
      starMat.uniforms.uCirrusMap!.value = cirrusTex;
      starMat.uniforms.uHasCirrus!.value = 1.0;
      loadedTextures.push(cirrusTex);
    }
  });

  const mPosAttr = meteorGeo.attributes.position as BufferAttribute;
  const mColAttr = meteorGeo.attributes.color as BufferAttribute;
  let allowCirrusAndMeteors = true;
  let wishActiveBoost = 0;

  const triggerWishMeteor = () => {
    const m = meteors[0]!;
    // Launch a slow, luminous streak arcing dramatically across the NW Milky Way night sky near the moon
    m.origin.set(-96, 108, -32);
    m.dir.set(0.68, -0.34, -0.65).normalize();
    m.age = 0;
    m.duration = 2.05;
    m.length = 28;
    m.active = true;
    wishActiveBoost = 1.0;
  };

  const setQuality = (cfg: QualityTierConfig) => {
    const count = Math.max(200, Math.min(STAR_COUNT, cfg.starCount));
    starGeo.setDrawRange(0, count);
    allowCirrusAndMeteors = cfg.enableCirrusAndMeteors;
    domeMat.uniforms.uEnableCirrus!.value = allowCirrusAndMeteors ? 1.0 : 0.0;
    starMat.uniforms.uEnableCirrus!.value = allowCirrusAndMeteors ? 1.0 : 0.0;
    if (!allowCirrusAndMeteors) {
      meteorsLine.visible = false;
    }
  };

  const update = (time: number, dt: number, mood: MoodState, dpr: number) => {
    const safeDt = Math.min(0.05, Math.max(0, dt));
    const nightVis = computeNightVisibility(mood.starOpacity);
    const showNight = nightVis > 0.005;

    domeMesh.visible = showNight;
    stars.visible = showNight;
    meteorsLine.visible = showNight && (allowCirrusAndMeteors || wishActiveBoost > 0.01) && nightVis > 0.3;

    if (!showNight) return;

    const wrappedTime = time % 1024.0;
    const windAx = (time * 0.0042) % 1.0;
    const windAy = (time * 0.0018) % 1.0;
    const windBx = (time * 0.0029) % 1.0;
    const windBy = (time * 0.0034) % 1.0;

    domeMat.uniforms.uNightVis!.value = nightVis;
    domeMat.uniforms.uZenith!.value.setRGB(
      mood.skyZenith.r * 0.36,
      mood.skyZenith.g * 0.42,
      mood.skyZenith.b * 0.56
    );
    // Horizon anchored directly to scene.fog.color for zero terrain/sky seam
    domeMat.uniforms.uHorizon!.value.setRGB(
      mood.fogColor.r * 0.85,
      mood.fogColor.g * 0.85,
      mood.fogColor.b * 0.88
    );
    domeMat.uniforms.uWindA!.value.set(windAx, windAy, 0);
    domeMat.uniforms.uWindB!.value.set(windBx, windBy, 0);

    starMat.uniforms.uWrappedTime!.value = wrappedTime;
    starMat.uniforms.uNightVis!.value = nightVis;
    starMat.uniforms.uDpr!.value = Math.max(1.0, Math.min(2.0, dpr));
    starMat.uniforms.uWindA!.value.set(windAx, windAy, 0);
    starMat.uniforms.uWindB!.value.set(windBx, windBy, 0);

    if (meteorsLine.visible) {
      for (let i = 0; i < METEOR_SLOTS; i++) {
        const m = meteors[i]!;
        const v0 = i * 2;
        if (!m.active) {
          m.cooldown -= safeDt;
          if (m.cooldown <= 0) {
            spawnMeteor(m);
          } else {
            mColAttr.setXYZ(v0, 0, 0, 0);
            mColAttr.setXYZ(v0 + 1, 0, 0, 0);
            continue;
          }
        }
        m.age += safeDt;
        const life = m.age / m.duration;
        if (life >= 1.0) {
          m.active = false;
          if (i === 0) wishActiveBoost = 0;
          m.cooldown = 6.0 + rng() * 6.0;
          mColAttr.setXYZ(v0, 0, 0, 0);
          mColAttr.setXYZ(v0 + 1, 0, 0, 0);
          continue;
        }
        const travel = life * (i === 0 && wishActiveBoost > 0.5 ? 64.0 : 36.0);
        const hx = m.origin.x + m.dir.x * travel;
        const hy = m.origin.y + m.dir.y * travel;
        const hz = m.origin.z + m.dir.z * travel;
        const tailLen = m.length * Math.sin(life * Math.PI);
        const env = Math.sin(life * Math.PI) * nightVis * (i === 0 && wishActiveBoost > 0.5 ? 1.8 : 1.0);
        mPosAttr.setXYZ(v0, hx - m.dir.x * tailLen, hy - m.dir.y * tailLen, hz - m.dir.z * tailLen);
        mPosAttr.setXYZ(v0 + 1, hx, hy, hz);
        mColAttr.setXYZ(v0, 0.0, 0.0, 0.0);
        mColAttr.setXYZ(v0 + 1, 1.35 * env, 1.42 * env, 1.65 * env);
      }
      mPosAttr.needsUpdate = true;
      mColAttr.needsUpdate = true;
    }
  };

  const dispose = () => {
    domeGeo.dispose();
    domeMat.dispose();
    starGeo.dispose();
    starMat.dispose();
    meteorGeo.dispose();
    meteorMat.dispose();
    moonHitGeo.dispose();
    moonHitMat.dispose();
    for (const tex of loadedTextures) tex?.dispose();
    loadedTextures = [];
  };

  return { group, moonHitMesh, ready, setQuality, triggerWishMeteor, update, dispose };
}
