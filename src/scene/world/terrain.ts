import {
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  LinearFilter,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Texture,
  Vector2,
  Vector3,
} from 'three';
import type { MoodState } from '../mood.ts';
import { createPbrMaterial, ensureAoUv } from '../loaders/pbrMaterial.ts';
import type { ProceduralTextureLibrary } from '../textures.ts';
import { applyHeightFog } from './heightFog.ts';
import type { WindField } from './windField.ts';

/** Winding dirt trail center X as a function of Z (+Z approaches cabin porch stairs) */
export function getTrailCenterX(z: number): number {
  if (z < 4.5) return 0;
  return Math.sin((z - 4.5) * 0.145) * 1.45 - Math.max(0, z - 12) * 0.08;
}

/** Distance from (x, z) to a line segment (ax, az)-(bx, bz) */
function distToSegment(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): number {
  const vx = bx - ax;
  const vz = bz - az;
  const wx = px - ax;
  const wz = pz - az;
  const lenSq = vx * vx + vz * vz || 1;
  const t = Math.max(0, Math.min(1, (wx * vx + wz * vz) / lenSq));
  return Math.hypot(px - (ax + vx * t), pz - (az + vz * t));
}

/** Smooth worn-footpath mask [0..1]: main winding trail -> porch steps + subtle branch -> bonfire */
export function getTrailMask(x: number, z: number): number {
  let mainMask = 0;
  if (z > 3.8 && z < 35) {
    const cx = getTrailCenterX(z);
    const dx = Math.abs(x - cx);
    const endFade = Math.min(1, (z - 3.8) / 1.4) * Math.min(1, (35 - z) / 5.0);
    mainMask = Math.max(0, Math.min(1, 1 - (dx - 0.55) / 1.35)) * endFade;
  }

  // Winding path connecting porch stairs (-3.6, 4.3) -> clearing approach foreground (-2.5, 14.5)
  const porchTrailDist = distToSegment(x, z, -3.6, 4.3, -2.55, 15.2);
  const porchTrailMask = Math.max(0, Math.min(1, 1 - (porchTrailDist - 0.55) / 1.45));

  // Wet side trail hugging cabin East/right eaves toward bonfire clearing (matches ref_22s)
  const sideTrailDist = distToSegment(x, z, 5.75, -1.8, 5.55, 6.2);
  const sideTrailMask = Math.max(0, Math.min(1, 1 - (sideTrailDist - 0.65) / 1.45)) * 0.85;

  // Subtle curved spur branching from main trail (~z=8.4) toward bonfire clearing (4.0, 6.7)
  const spurDist = distToSegment(x, z, -1.8, 9.2, 3.65, 6.85);
  const spurMask = Math.max(0, Math.min(1, 1 - (spurDist - 0.45) / 1.15)) * 0.78;

  // Extended fern-lined woodland trail from campfire clearing (4.0, 6.7) -> watchtower stair base (13.48, 11.51)
  const wtTrailA = distToSegment(x, z, 4.2, 6.9, 9.2, 9.2);
  const wtTrailB = distToSegment(x, z, 9.2, 9.2, 13.7, 11.65);
  const wtMask = Math.max(0, Math.min(1, 1 - (Math.min(wtTrailA, wtTrailB) - 0.72) / 1.35)) * 0.95;

  return Math.max(mainMask, porchTrailMask, sideTrailMask, spurMask, wtMask);
}

/** Deterministic shared terrain height so cabin, trees, boulders & ferns sit flush */
export function getGroundHeight(x: number, z: number): number {
  const distFromCabin = Math.hypot(x * 0.85, z * 0.92);

  // Smooth flat clearing pad around cabin & porch footprint
  const padMask = Math.max(0, Math.min(1, (distFromCabin - 6.8) / 10.5));
  const smoothPad = padMask * padMask * (3 - 2 * padMask);

  // Gentle organic woodland undulations
  const undulation =
    Math.sin(x * 0.085 + 0.6) * Math.cos(z * 0.072) * 0.9 +
    Math.sin(x * 0.19 - z * 0.14) * 0.34;

  // Rise softly into forest hillside behind & flanking the cabin (keep front trail low & valley open left!)
  const bowl = Math.pow(Math.max(0, distFromCabin - 14) / 36, 1.75) * 4.2;
  const valleyOpenLeft =
    z < -12 && x < 2
      ? Math.max(0.28, 1 - Math.exp(-Math.pow((x + 14) / 16, 2)) * 0.72)
      : 1;

  // Slight worn depression along the curving approach trail & spur
  const onTrail = getTrailMask(x, z);

  // Smooth flat ridge pad under the SE watchtower (25.0, 19.5) so all 4 legs & stair landing seat flush!
  const wtDist = Math.hypot(x - 25.0, z - 19.5);
  const wtPad = Math.max(0, Math.min(1, 1 - (wtDist - 5.2) / 8.5));
  const wtSmooth = wtPad * wtPad * (3 - 2 * wtPad);
  const baseH = (undulation * 0.75 + bowl * valleyOpenLeft) * smoothPad - onTrail * 0.065;
  return baseH * (1 - wtSmooth) + 1.45 * wtSmooth;
}

export interface TerrainRig {
  group: Group;
  ready: Promise<void>;
  updateMood: (mood: MoodState) => void;
  dispose: () => void;
}

function createRidgeRing(
  radius: number,
  heightBase: number,
  heightAmp: number,
  seed: number,
  arcStart: number,
  arcSpan: number,
  colorHex: number
): { mesh: Mesh; material: ShaderMaterial } {
  const segments = 96;
  const positions: number[] = [];
  const heights: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const angle = arcStart + u * arcSpan;
    const ridgeWave =
      Math.sin(u * Math.PI * 5.2 + seed) * 0.45 +
      Math.sin(u * Math.PI * 11.4 + seed * 2.1) * 0.25 +
      Math.cos(u * Math.PI * 22.0 + seed * 0.7) * 0.12;
    const edgeFade = Math.sin(u * Math.PI);
    const peakY = heightBase + (ridgeWave * 0.5 + 0.5) * heightAmp * (0.45 + 0.55 * edgeFade);

    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;

    positions.push(x, -18, z);
    heights.push(0);
    positions.push(x, peakY, z);
    heights.push(1);

    if (i < segments) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geo.setAttribute('aHeight', new Float32BufferAttribute(heights, 1));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const material = new ShaderMaterial({
    precision: 'highp',
    uniforms: {
      uColor: { value: new Color(colorHex) },
      uFogColor: { value: new Color('#111c2d') },
      uHorizonColor: { value: new Color('#182238') },
      uSunDir: { value: new Vector3(-0.4, 0.25, -0.85).normalize() },
      uSunColor: { value: new Color('#f5a654') },
      uHazeStrength: { value: 0.45 },
      uRimScale: { value: 0.1 },
    },
    vertexShader: /* glsl */ `
      attribute float aHeight;
      varying float vHeight;
      varying vec3 vWorldPos;
      void main() {
        vHeight = aHeight;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform vec3 uColor;
      uniform vec3 uFogColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uHazeStrength;
      uniform float uRimScale;
      varying float vHeight;
      varying vec3 vWorldPos;
      void main() {
        vec3 viewDir = normalize(vWorldPos - cameraPosition);
        float sunAlign = pow(max(dot(viewDir, normalize(uSunDir)), 0.0001), 7.0);
        vec3 rim = uSunColor * sunAlign * 0.24 * uRimScale * vHeight;
        // Soften valley mist smoothly across bottom AND far upper horizon crest (zero floating ridge strips in 07c!)
        float valleyMist = smoothstep(0.68, 0.08, vHeight) * uHazeStrength;
        float crestMist = smoothstep(0.72, 1.0, vHeight) * (0.28 + 0.14 * uHazeStrength);
        vec3 col = mix(uColor, uHorizonColor, crestMist);
        col = mix(col, uFogColor, clamp(valleyMist, 0.0, 0.92)) + rim;
        gl_FragColor = vec4(clamp(col, 0.0, 4.0), 1.0);
      }
    `,
    side: DoubleSide,
    depthWrite: true,
    fog: false,
  });

  const mesh = new Mesh(geo, material);
  mesh.frustumCulled = false;
  return { mesh, material };
}

export function buildTerrain(
  _textures: ProceduralTextureLibrary,
  maxAnisotropy = 8,
  windField?: WindField
): TerrainRig {
  const group = new Group();
  group.name = 'terrain';

  const size = 160;
  const segs = 128;
  const geo = new PlaneGeometry(size, size, segs, segs);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position!;
  const colors = new Float32Array(pos.count * 3);
  const trailMaskAttr = new Float32Array(pos.count);
  const clearingColor = new Color('#c2c7a8');
  const needleColor = new Color('#b4a48d');
  const trailTint = new Color('#d7c2a4');
  const tmpColor = new Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = getGroundHeight(x, z);
    pos.setY(i, y);

    const trailMask = getTrailMask(x, z);
    trailMaskAttr[i] = trailMask;

    const pineMix = Math.max(0, Math.min(1, (Math.hypot(x, z) - 9) / 20));
    tmpColor.copy(clearingColor).lerp(needleColor, pineMix * 0.6);
    tmpColor.lerp(trailTint, trailMask * 0.65);
    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }

  geo.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geo.setAttribute('aTrailMask', new Float32BufferAttribute(trailMaskAttr, 1));
  geo.computeVertexNormals();
  ensureAoUv(geo);

  const floorPbr = createPbrMaterial({
    slug: 'forest_leaves_02',
    basePath: './textures',
    repeat: [28, 28],
    anisotropy: maxAnisotropy,
    roughness: 1.0,
    metalness: 0.0,
    aoMapIntensity: 1.12,
    normalScale: 1.35,
    fallbackColor: '#4c4132',
  });
  floorPbr.material.vertexColors = true;

  const trailPbr = createPbrMaterial({
    slug: 'rocky_trail',
    basePath: './textures',
    repeat: [36, 36],
    anisotropy: maxAnisotropy,
    roughness: 1.0,
    metalness: 0.0,
    aoMapIntensity: 1.0,
    normalScale: 1.2,
    fallbackColor: '#7b6852',
  });

  // Procedural puddle/wetness mask (512x512 pre-baked organic roughness noise — 1 cheap lookup per fragment!)
  const buildWetnessMaskTexture = (): CanvasTexture => {
    const size = 512;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(size, size);
    const data = img.data;

    // Seeded puddle center ellipses covering world XZ in [-20..+20]
    const puddles: Array<[number, number, number, number, number, number]> = [
      [-3.15, 13.4, 1.35, 1.9, 0.25, 0.96],
      [-2.35, 11.4, 1.5, 1.65, -0.35, 0.92],
      [-1.05, 10.2, 1.4, 1.3, 0.4, 0.88],
      [-3.05, 8.9, 1.45, 1.75, 0.18, 0.94],
      [-1.4, 8.1, 1.6, 1.4, -0.22, 0.9],
      [-3.55, 6.7, 1.35, 1.45, 0.1, 0.92],
      [0.4, 8.4, 1.8, 1.35, -0.2, 0.86],
      [1.8, 7.6, 1.55, 1.25, 0.35, 0.84],
      [-0.2, 6.2, 1.75, 1.5, 0.12, 0.88],
      [1.9, 5.4, 1.5, 1.35, -0.18, 0.85],
      [5.85, 4.1, 1.65, 2.2, 0.15, 0.96],
      [6.15, 1.4, 1.45, 2.4, -0.12, 0.95],
      [5.75, -1.2, 1.5, 1.9, 0.22, 0.9],
      [7.15, 2.8, 1.6, 1.85, 0.3, 0.88],
      [6.85, 5.6, 1.35, 1.5, -0.25, 0.86],
      [-5.95, 4.9, 1.25, 1.55, 0.2, 0.82],
    ];
    const hash = (x: number, y: number) => {
      const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
      return s - Math.floor(s);
    };
    const vnoise = (x: number, y: number) => {
      const ix = Math.floor(x);
      const iy = Math.floor(y);
      const fx = x - ix;
      const fy = y - iy;
      const u = fx * fx * (3 - 2 * fx);
      const v = fy * fy * (3 - 2 * fy);
      return (
        (hash(ix, iy) * (1 - u) + hash(ix + 1, iy) * u) * (1 - v) +
        (hash(ix, iy + 1) * (1 - u) + hash(ix + 1, iy + 1) * u) * v
      );
    };

    for (let py = 0; py < size; py++) {
      const wz = (py / size) * 40 - 20;
      for (let px = 0; px < size; px++) {
        const wx = (px / size) * 40 - 20;
        let base = 0;
        for (let k = 0; k < puddles.length; k++) {
          const [cx, cz, rx, rz, rot, a] = puddles[k]!;
          const dx = wx - cx;
          const dz = wz - cz;
          const cr = Math.cos(rot);
          const sr = Math.sin(rot);
          const lx = (dx * cr + dz * sr) / rx;
          const lz = (-dx * sr + dz * cr) / rz;
          const d = Math.hypot(lx, lz);
          if (d < 1.0) {
            const w = Math.max(0, 1 - d);
            base = Math.max(base, w * w * (3 - 2 * w) * a);
          }
        }
        const idx = (py * size + px) * 4;
        if (base > 0.01) {
          const detail = vnoise(wx * 1.45, wz * 1.45) * 0.55 + vnoise(wx * 3.8, wz * 3.8) * 0.45;
          const t = Math.max(0, Math.min(1, (base * 0.92 + detail * 0.42 - 0.12 - 0.28) / 0.46));
          const val = Math.round(t * t * (3 - 2 * t) * 255);
          data[idx] = val;
          data[idx + 1] = Math.round(vnoise(wx * 8.5, wz * 8.5) * 255);
          data[idx + 2] = Math.round(vnoise(wx * 8.5 + 7.1, wz * 8.5) * 255);
          data[idx + 3] = 255;
        } else {
          data[idx] = 0;
          data[idx + 1] = 128;
          data[idx + 2] = 128;
          data[idx + 3] = 255;
        }
      }
    }
    ctx.putImageData(img, 0, 0);

    const tex = new CanvasTexture(c);
    tex.minFilter = LinearFilter;
    tex.magFilter = LinearFilter;
    tex.needsUpdate = true;
    return tex;
  };
  const wetnessTex = buildWetnessMaskTexture();

  // Single-draw-call GPU blend of rocky_trail PBR + pre-baked rain puddle speculars (1 texture lookup!)
  const trailUniforms: {
    uTrailMap: { value: Texture | null };
    uTrailArm: { value: Texture | null };
    uTrailReady: { value: number };
    uWetMask: { value: Texture };
    uMoonDir: { value: Vector3 };
    uMoonColor: { value: Color };
    uMoonSheen: { value: number };
    uWindTime: { value: number };
    uWindDir: { value: Vector2 };
  } = {
    uTrailMap: { value: null },
    uTrailArm: { value: null },
    uTrailReady: { value: 0 },
    uWetMask: { value: wetnessTex },
    uMoonDir: { value: new Vector3(-0.36, 0.48, -0.8).normalize() },
    uMoonColor: { value: new Color('#9ec2ee') },
    uMoonSheen: { value: 1.0 },
    uWindTime: windField ? windField.uniforms.uWindTime : { value: 0 },
    uWindDir: windField ? windField.uniforms.uWindDir : { value: new Vector2(0.84, 0.54) },
  };

  floorPbr.material.onBeforeCompile = (shader) => {
    shader.uniforms.uTrailMap = trailUniforms.uTrailMap;
    shader.uniforms.uTrailArm = trailUniforms.uTrailArm;
    shader.uniforms.uTrailReady = trailUniforms.uTrailReady;
    shader.uniforms.uWetMask = trailUniforms.uWetMask;
    shader.uniforms.uMoonDir = trailUniforms.uMoonDir;
    shader.uniforms.uMoonColor = trailUniforms.uMoonColor;
    shader.uniforms.uMoonSheen = trailUniforms.uMoonSheen;
    shader.uniforms.uWindTime = trailUniforms.uWindTime;
    shader.uniforms.uWindDir = trailUniforms.uWindDir;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float aTrailMask;\nvarying float vTrailMask;\nvarying vec2 vTrailUv;\nvarying vec3 vWetWorldPos;\nvarying vec2 vWetUv;'
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvTrailMask = aTrailMask;\nvTrailUv = position.xz * 0.24;\nvWetWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWetUv = clamp((vWetWorldPos.xz + 20.0) / 40.0, 0.0, 1.0);'
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform sampler2D uTrailMap;\nuniform sampler2D uTrailArm;\nuniform float uTrailReady;\nuniform sampler2D uWetMask;\nuniform vec3 uMoonDir;\nuniform vec3 uMoonColor;\nuniform float uMoonSheen;\nuniform float uWindTime;\nuniform vec2 uWindDir;\nvarying float vTrailMask;\nvarying vec2 vTrailUv;\nvarying vec3 vWetWorldPos;\nvarying vec2 vWetUv;'
      )
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
        #include <map_fragment>
        vec3 wetSample = texture2D(uWetMask, vWetUv).rgb;
        float puddleMask = wetSample.r;
        float trailBlend = 0.0;
        if (uTrailReady > 0.5 && vTrailMask > 0.005) {
          vec4 trailCol = texture2D(uTrailMap, vTrailUv);
          trailBlend = smoothstep(0.08, 0.78, vTrailMask);
          vec3 dampTrail = trailCol.rgb * vColor.rgb * vec3(0.54, 0.50, 0.43);
          diffuseColor.rgb = mix(diffuseColor.rgb, dampTrail, trailBlend);
        }
        // Blend pale sandy soil seamlessly into rich dark mossy meadow turf outside the worn path & puddle cores
        float meadowMask = (1.0 - smoothstep(0.10, 0.74, vTrailMask)) * (1.0 - puddleMask * 0.55);
        float turfPatch = sin(vWetWorldPos.x * 0.42 + vWetWorldPos.z * 0.31) * cos(vWetWorldPos.x * 0.23 - vWetWorldPos.z * 0.39) * 0.5 + 0.5;
        vec3 mossyTurf = mix(vec3(0.032, 0.056, 0.022), vec3(0.064, 0.100, 0.038), turfPatch);
        float soilLuma = clamp(dot(diffuseColor.rgb, vec3(0.30, 0.59, 0.11)) * 4.2 + 0.58, 0.52, 1.38);
        diffuseColor.rgb = mix(diffuseColor.rgb, mossyTurf * soilLuma, meadowMask * 0.92);
        // Sébastien Lagarde non-linear porous wet albedo darkening (Water drop 3a/3b: boosts richness & saturation!)
        vec3 lagardeWet = pow(max(diffuseColor.rgb, vec3(0.0001)), vec3(1.28)) * 0.52;
        diffuseColor.rgb = mix(diffuseColor.rgb, lagardeWet, smoothstep(0.08, 0.75, puddleMask));
        `
      )
      .replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `
        #include <roughnessmap_fragment>
        if (uTrailReady > 0.5 && vTrailMask > 0.005) {
          float trailRough = texture2D(uTrailArm, vTrailUv).g;
          roughnessFactor = mix(roughnessFactor, trailRough, smoothstep(0.08, 0.78, vTrailMask));
        }
        // Sharp wet-core roughness collapse: dry 0.80..0.94 -> damp rim 0.34 -> puddle mirror 0.04
        float coreWet = smoothstep(0.32, 0.78, puddleMask);
        float dampRim = smoothstep(0.06, 0.42, puddleMask);
        roughnessFactor = mix(clamp(roughnessFactor, 0.80, 0.94), 0.34, dampRim);
        roughnessFactor = mix(roughnessFactor, 0.04, coreWet);
        `
      )
      .replace(
        '#include <opaque_fragment>',
        /* glsl */ `
        if (puddleMask > 0.02 && uMoonSheen > 0.01) {
          vec3 Vw = normalize(cameraPosition - vWetWorldPos);
          // Subtle wind-driven micro-ripples strictly inside standing puddle cores (zero CubeCamera cost!)
          float ripPhaseA = dot(vWetWorldPos.xz, uWindDir * 5.2) - uWindTime * 1.9;
          float ripPhaseB = dot(vWetWorldPos.xz, vec2(-uWindDir.y, uWindDir.x) * 7.8) - uWindTime * 1.3;
          vec2 rip = vec2(sin(ripPhaseA), cos(ripPhaseB)) * 0.018 * smoothstep(0.35, 0.85, puddleMask);
          vec3 Nw = normalize(vec3((wetSample.g - 0.5) * 0.065 + rip.x, 1.0, (wetSample.b - 0.5) * 0.065 + rip.y));
          // Schlick Fresnel for pure water (IOR 1.33 -> F0 = 0.02)
          float NdotV = max(dot(Nw, Vw), 0.0);
          float fres = 0.02 + 0.98 * pow(1.0 - NdotV, 5.0);
          vec3 Lmoon = normalize(uMoonDir);
          vec3 Hmoon = normalize(Vw + Lmoon);
          float moonSpec = pow(max(dot(Nw, Hmoon), 0.0), 68.0) * 1.25;
          float skyRefl = fres * 0.56;
          float distFade = 1.0 - smoothstep(17.0, 32.0, length(cameraPosition - vWetWorldPos));
          vec3 wetTint = uMoonColor * vec3(0.68, 0.82, 1.12);
          outgoingLight += wetTint * (skyRefl + moonSpec) * puddleMask * uMoonSheen * distFade * 0.62;

          // Warm stretched campfire & porch-lantern grazing glints across foreground wet puddles!
          vec3 toFire = normalize(vec3(4.0, 0.85, 6.7) - vWetWorldPos);
          float fireDist = length(vec2(4.0, 6.7) - vWetWorldPos.xz);
          float fireGlint = pow(max(dot(Nw, normalize(Vw + toFire)), 0.0), 42.0) * exp(-fireDist * fireDist * 0.032);
          vec3 toLant = normalize(vec3(-4.0, 2.2, 3.85) - vWetWorldPos);
          float lantDist = length(vec2(-4.0, 3.85) - vWetWorldPos.xz);
          float lantGlint = pow(max(dot(Nw, normalize(Vw + toLant)), 0.0), 38.0) * exp(-lantDist * lantDist * 0.038);
          outgoingLight += vec3(1.0, 0.56, 0.22) * (fireGlint * 1.15 + lantGlint * 0.72) * puddleMask * fres * 1.8 * distFade;
        }
        #include <opaque_fragment>
        `
      );
  };
  floorPbr.material.customProgramCacheKey = () => 'terrain-forest-wet-puddles-v7-lagarde';
  applyHeightFog(floorPbr.material, 8.2);

  const ready = Promise.all([floorPbr.ready, trailPbr.ready]).then(() => {
    if (trailPbr.material.map) {
      trailUniforms.uTrailMap.value = trailPbr.material.map;
      trailUniforms.uTrailReady.value = 1;
    }
    if (trailPbr.material.roughnessMap) {
      trailUniforms.uTrailArm.value = trailPbr.material.roughnessMap;
    }
  });

  const groundMesh = new Mesh(geo, floorPbr.material);
  groundMesh.receiveShadow = true;
  groundMesh.name = 'forest-floor';
  group.add(groundMesh);

  // 3 concentric distant mountain ridge silhouettes (dark blue-slate aerial perspective layers)
  const ridgeFar = createRidgeRing(118, 9, 26, 1.2, Math.PI * 0.15, Math.PI * 2.0, 0x132033);
  const ridgeMid = createRidgeRing(92, 4, 21, 3.7, Math.PI * 0.0, Math.PI * 2.0, 0x0d1624);
  const ridgeNear = createRidgeRing(70, 1, 15, 6.4, Math.PI * 0.65, Math.PI * 1.45, 0x09101b);

  group.add(ridgeFar.mesh, ridgeMid.mesh, ridgeNear.mesh);

  const ridges = [
    { ...ridgeFar, key: 'ridgeFar' as const, haze: 0.42 },
    { ...ridgeMid, key: 'ridgeMid' as const, haze: 0.34 },
    { ...ridgeNear, key: 'ridgeNear' as const, haze: 0.24 },
  ];

  const updateMood = (mood: MoodState) => {
    // Eliminate stray warm brown horizon rim line at night (seen in v52-07c-overlook upper-left!)
    const rimScale = mood.starOpacity > 0.8 ? 0.0 : Math.max(0.02, 1.0 - mood.starOpacity * 0.96);
    for (const r of ridges) {
      const c = mood[r.key];
      r.material.uniforms.uColor!.value.setRGB(c.r, c.g, c.b);
      r.material.uniforms.uFogColor!.value.setRGB(mood.fogColor.r, mood.fogColor.g, mood.fogColor.b);
      r.material.uniforms.uHorizonColor!.value.setRGB(mood.skyHorizon.r, mood.skyHorizon.g, mood.skyHorizon.b);
      r.material.uniforms.uSunColor!.value.setRGB(mood.sunColor.r, mood.sunColor.g, mood.sunColor.b);
      r.material.uniforms.uSunDir!.value.set(mood.sunDir[0], mood.sunDir[1], mood.sunDir[2]);
      r.material.uniforms.uHazeStrength!.value = r.haze * (0.55 + mood.mistOpacity * 0.45);
      r.material.uniforms.uRimScale!.value = rimScale;
    }
    trailUniforms.uMoonDir.value.set(mood.sunDir[0], Math.max(0.28, mood.sunDir[1]), mood.sunDir[2]).normalize();
    trailUniforms.uMoonColor.value.setRGB(mood.sunColor.r, mood.sunColor.g, mood.sunColor.b);
    trailUniforms.uMoonSheen.value = Math.max(0.25, 0.35 + mood.starOpacity * 0.9);
  };

  const dispose = () => {
    geo.dispose();
    wetnessTex.dispose();
    floorPbr.dispose();
    trailPbr.dispose();
    for (const r of ridges) {
      r.mesh.geometry.dispose();
      r.material.dispose();
    }
  };

  return { group, ready, updateMood, dispose };
}
