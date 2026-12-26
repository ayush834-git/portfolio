import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  Color,
  ConeGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Points,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
} from 'three';
import type { MoodState } from '../mood.ts';
import type { QualityTierConfig } from '../qualityTier.ts';
import type { ProceduralTextureLibrary } from '../textures.ts';
import { buildNightSky } from './nightSky.ts';

export interface AtmosphereRig {
  /** Outdoor volumetric FX (shafts, mist, chimney smoke, pollen, fireflies) hidden indoors. */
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
  lanternWorld: Vector3
): AtmosphereRig {
  const group = new Group();
  group.name = 'atmosphere-outdoor-fx';
  const skyGroup = new Group();
  skyGroup.name = 'shared-sky-dome';
  const rng = createRng(9001);

  // 1. Custom GLSL Sky Dome: 3-stop gradient + Rayleigh/Mie sun halo + drifting FBM clouds + dithering
  const skyGeo = new SphereGeometry(160, 36, 24);
  const skyMat = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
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

        // Mie sun halo & soft sun disc (max 0.0001 guards GLSL pow(0.0) NaN in bloom!)
        float sunCos = max(dot(d, normalize(uSunDir)), 0.0);
        float halo = pow(max(sunCos, 0.0001), 9.0) * 0.42 * uSunGlow;
        float disc = smoothstep(0.9965, 0.9992, sunCos) * 1.15 * uSunGlow;
        sky += uSunColor * (halo + disc);

        // Soft drifting FBM cloud wisps above horizon
        if (d.y > 0.03) {
          vec2 cuv = d.xz / (d.y + 0.24) * 1.55 + vec2(uTime * 0.014, uTime * 0.005);
          float cl = smoothstep(0.46, 0.82, fbm(cuv));
          float horizonFade = smoothstep(0.03, 0.22, d.y) * smoothstep(0.95, 0.45, d.y);
          vec3 cloudCol = mix(uHorizon, uSunColor, 0.25 + 0.45 * pow(max(sunCos, 0.0001), 3.0) * uSunGlow);
          sky = mix(sky, cloudCol, cl * horizonFade * 0.32);
        }

        // Faint base sky stars delegated to dedicated NightSkyRig (keeps shader crisp & zero boxy squares)

        // Anti-banding dither
        sky += (hash(gl_FragCoord.xy) - 0.5) * 0.008;
        gl_FragColor = vec4(clamp(sky, 0.0, 5.0), 1.0);
      }
    `,
  });
  const skyDome = new Mesh(skyGeo, skyMat);
  skyDome.renderOrder = -2;
  skyDome.frustumCulled = false;
  skyGroup.add(skyDome);

  // Realistic Night Sky overlay (2K NASA SVS Milky Way + Moon + Mie halo + cirrus + 5.5k spectral stars + meteors)
  const nightSky = buildNightSky();
  skyGroup.add(nightSky.group);

  // 2. Additive Volumetric Light Shafts (3 FrontSide hero beams cut back-face & overlap overdraw ~70%)
  const shaftGeo = new ConeGeometry(2.5, 16.5, 10, 1, true);
  shaftGeo.translate(0, -8.25, 0);
  const shaftMat = new ShaderMaterial({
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
      uniform float uTime;
      uniform float uOpacity;
      uniform vec3 uColor;
      varying vec2 vUv;
      varying vec3 vNormalView;
      void main() {
        float vertical = smoothstep(0.0, 0.32, vUv.y) * smoothstep(1.0, 0.52, vUv.y);
        float edge = pow(max(abs(vNormalView.z), 0.0001), 1.55);
        float dust = 0.74 + 0.26 * sin(vUv.y * 16.0 - uTime * 0.6 + vUv.x * 8.0);
        float alpha = vertical * edge * dust * uOpacity * 0.19;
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

  // 3. Drifting Low-Lying Ground Mist Sheets (valley depth & trail atmosphere)
  const mistMat = new MeshBasicMaterial({
    map: textures.mistSheet,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    color: new Color('#cad5da'),
    side: DoubleSide,
  });
  const mistGeo = new PlaneGeometry(24, 11);
  const mistCards: Array<{ mesh: Mesh; baseX: number; speed: number; phase: number }> = [];
  const mistCoords: Array<[number, number, number, number, number]> = [
    [-11, 2.1, -16, 1.75, 0.18],
    [9, 1.9, -16, 1.6, -0.14],
    [-3, 1.4, -8, 1.2, 0.08],
    [12, 1.6, 4, 1.15, 0.75],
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

  // 4. Curling Chimney Smoke Puffs (trimmed from 26 -> 16 to cut overlapping sprite fill)
  const smokeCount = 16;
  const smokePos = new Float32Array(smokeCount * 3);
  const smokeLife = new Float32Array(smokeCount);
  const smokeSeed = new Float32Array(smokeCount);
  for (let i = 0; i < smokeCount; i++) {
    smokeLife[i] = i / smokeCount;
    smokeSeed[i] = rng() * Math.PI * 2;
    smokePos[i * 3] = chimneyTop.x;
    smokePos[i * 3 + 1] = chimneyTop.y + smokeLife[i]! * 6.5;
    smokePos[i * 3 + 2] = chimneyTop.z;
  }
  const smokeGeo = new BufferGeometry();
  smokeGeo.setAttribute('position', new BufferAttribute(smokePos, 3));
  smokeGeo.setAttribute('aLife', new BufferAttribute(smokeLife, 1));
  const smokeMat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uMap: { value: textures.smokePuff },
      uColor: { value: new Color('#d5dde0') },
    },
    vertexShader: /* glsl */ `
      attribute float aLife;
      varying float vLife;
      void main() {
        vLife = aLife;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = mix(22.0, 148.0, aLife) * (24.0 / max(1.0, -mv.z));
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform vec3 uColor;
      varying float vLife;
      void main() {
        vec4 tex = texture2D(uMap, gl_PointCoord);
        float env = smoothstep(0.0, 0.16, vLife) * smoothstep(1.0, 0.25, vLife);
        gl_FragColor = vec4(uColor, tex.a * env * 0.56);
      }
    `,
  });
  const smokePoints = new Points(smokeGeo, smokeMat);
  smokePoints.frustumCulled = false;
  group.add(smokePoints);

  // 5. Golden-Hour Pollen / Dust Motes (trimmed from 130 -> 85)
  const pollenCount = 85;
  const pollenBase = new Float32Array(pollenCount * 3);
  const pollenPos = new Float32Array(pollenCount * 3);
  for (let i = 0; i < pollenCount; i++) {
    const px = (rng() - 0.5) * 32;
    const py = 0.8 + rng() * 9.5;
    const pz = -8 + rng() * 32;
    pollenBase[i * 3] = px;
    pollenBase[i * 3 + 1] = py;
    pollenBase[i * 3 + 2] = pz;
    pollenPos[i * 3] = px;
    pollenPos[i * 3 + 1] = py;
    pollenPos[i * 3 + 2] = pz;
  }
  const pollenGeo = new BufferGeometry();
  pollenGeo.setAttribute('position', new BufferAttribute(pollenPos, 3));
  const pollenMat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      uMap: { value: textures.softGlow },
      uOpacity: { value: 0.35 },
      uColor: { value: new Color('#ffe0a3') },
    },
    vertexShader: /* glsl */ `
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp(24.0 / max(1.0, -mv.z), 2.0, 8.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uOpacity;
      uniform vec3 uColor;
      void main() {
        vec4 tex = texture2D(uMap, gl_PointCoord);
        gl_FragColor = vec4(uColor, tex.a * uOpacity * 0.72);
      }
    `,
  });
  const pollenPoints = new Points(pollenGeo, pollenMat);
  group.add(pollenPoints);

  // 6. Dusk / Night 16 small soft warm-gold fireflies drifting gently near the clearing/porch (no extra lights)
  const fireflyCount = 16;
  const ffBase = new Float32Array(fireflyCount * 3);
  const ffPhase = new Float32Array(fireflyCount);
  const ffPos = new Float32Array(fireflyCount * 3);
  for (let i = 0; i < fireflyCount; i++) {
    const nearPorch = i < 9;
    const x = nearPorch ? lanternWorld.x + (rng() - 0.5) * 8.5 : (rng() - 0.5) * 16;
    const y = nearPorch ? 0.9 + rng() * 2.6 : 0.8 + rng() * 3.8;
    const z = nearPorch ? lanternWorld.z + (rng() - 0.5) * 7.5 : 1.5 + rng() * 14;
    ffBase[i * 3] = x;
    ffBase[i * 3 + 1] = y;
    ffBase[i * 3 + 2] = z;
    ffPhase[i] = rng() * Math.PI * 2;
    ffPos[i * 3] = x;
    ffPos[i * 3 + 1] = y;
    ffPos[i * 3 + 2] = z;
  }
  const ffGeo = new BufferGeometry();
  ffGeo.setAttribute('position', new BufferAttribute(ffPos, 3));
  ffGeo.setAttribute('aPhase', new BufferAttribute(ffPhase, 1));
  const ffMat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      uMap: { value: textures.softGlow },
      uTime: { value: 0 },
      uOpacity: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      attribute float aPhase;
      uniform float uTime;
      varying float vPulse;
      void main() {
        vPulse = 0.35 + 0.65 * pow(max(0.5 + 0.5 * sin(uTime * 1.65 + aPhase * 3.0), 0.0001), 2.0);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp((34.0 + 18.0 * vPulse) / max(1.0, -mv.z), 2.5, 9.5);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uOpacity;
      varying float vPulse;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        float alpha = smoothstep(0.5, 0.05, d);
        vec3 col = vec3(1.45, 1.05, 0.42);
        gl_FragColor = vec4(col * alpha, alpha * vPulse * uOpacity * 0.88);
      }
    `,
  });
  const fireflyPoints = new Points(ffGeo, ffMat);
  group.add(fireflyPoints);

  const setQuality = (cfg: QualityTierConfig) => {
    nightSky.setQuality(cfg);
    for (const s of shafts) s.visible = cfg.enableVolumetrics;
    pollenPoints.visible = cfg.enableVolumetrics;
    smokeGeo.setDrawRange(0, Math.max(4, Math.round(smokeCount * cfg.particleRatio)));
    ffGeo.setDrawRange(0, Math.max(8, Math.round(fireflyCount * cfg.particleRatio)));
    for (let i = 0; i < mistCards.length; i++) {
      mistCards[i]!.mesh.visible = cfg.tier === 'lite' ? i < 2 : true;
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

    // God Rays
    shaftMat.uniforms.uTime!.value = time;
    shaftMat.uniforms.uOpacity!.value = mood.sunShaftOpacity;
    shaftMat.uniforms.uColor!.value.setRGB(mood.sunColor.r, mood.sunColor.g, mood.sunColor.b);

    // Mist drift
    mistMat.color.setRGB(mood.fogColor.r * 1.06, mood.fogColor.g * 1.06, mood.fogColor.b * 1.06);
    mistMat.opacity = mood.mistOpacity * 0.34;
    for (const mc of mistCards) {
      mc.mesh.position.x = mc.baseX + Math.sin(time * mc.speed + mc.phase) * 2.8;
    }

    // Smoke curl
    const sAttr = smokeGeo.attributes.position as BufferAttribute;
    const lAttr = smokeGeo.attributes.aLife as BufferAttribute;
    for (let i = 0; i < smokeCount; i++) {
      let life = smokeLife[i]! + safeDt * 0.125;
      if (life >= 1) life -= 1;
      smokeLife[i] = life;
      const curl = smokeSeed[i]!;
      sAttr.setXYZ(
        i,
        chimneyTop.x + life * 2.9 + Math.sin(time * 0.8 + curl + life * 4) * (0.28 + life * 0.55),
        chimneyTop.y + life * 7.8,
        chimneyTop.z - life * 1.6 + Math.cos(time * 0.7 + curl + life * 3) * (0.22 + life * 0.45)
      );
      lAttr.setX(i, life);
    }
    sAttr.needsUpdate = true;
    lAttr.needsUpdate = true;
    smokeMat.uniforms.uColor!.value.setRGB(
      0.32 + mood.fogColor.r * 0.68,
      0.34 + mood.fogColor.g * 0.66,
      0.38 + mood.fogColor.b * 0.62
    );

    // Pollen float
    const pAttr = pollenGeo.attributes.position as BufferAttribute;
    pollenMat.uniforms.uOpacity!.value = mood.pollenOpacity;
    for (let i = 0; i < pollenCount; i++) {
      pAttr.setXYZ(
        i,
        pollenBase[i * 3]! + Math.sin(time * 0.35 + i) * 0.85,
        pollenBase[i * 3 + 1]! + Math.cos(time * 0.28 + i * 1.3) * 0.48,
        pollenBase[i * 3 + 2]! + Math.sin(time * 0.24 + i * 0.7) * 0.65
      );
    }
    pAttr.needsUpdate = true;

    // Fireflies drift
    const fAttr = ffGeo.attributes.position as BufferAttribute;
    ffMat.uniforms.uTime!.value = time;
    ffMat.uniforms.uOpacity!.value = mood.fireflyOpacity;
    for (let i = 0; i < fireflyCount; i++) {
      const ph = ffPhase[i]!;
      fAttr.setXYZ(
        i,
        ffBase[i * 3]! + Math.sin(time * 0.6 + ph) * 0.65,
        ffBase[i * 3 + 1]! + Math.sin(time * 1.15 + ph * 2) * 0.32,
        ffBase[i * 3 + 2]! + Math.cos(time * 0.52 + ph) * 0.55
      );
    }
    fAttr.needsUpdate = true;
  };

  const dispose = () => {
    nightSky.dispose();
    skyGeo.dispose();
    skyMat.dispose();
    shaftGeo.dispose();
    shaftMat.dispose();
    mistGeo.dispose();
    mistMat.dispose();
    smokeGeo.dispose();
    smokeMat.dispose();
    pollenGeo.dispose();
    pollenMat.dispose();
    ffGeo.dispose();
    ffMat.dispose();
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
