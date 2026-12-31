import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  ClampToEdgeWrapping,
  Color,
  DoubleSide,
  InstancedMesh,
  MeshStandardMaterial,
  Object3D,
  SRGBColorSpace,
} from 'three';
import type { QualityTier } from '../qualityTier.ts';
import { applyHeightFog } from './heightFog.ts';
import { getGroundHeight } from './terrain.ts';
import type { WindField } from './windField.ts';

export interface MeadowGrassField {
  mesh: InstancedMesh;
  setTier: (tier: QualityTier) => void;
  update: (time: number) => void;
  dispose: () => void;
}

/**
 * Generates a crisp 512x512 painted botanical grass-tuft alpha texture:
 * ~44 overlapping, gracefully curving tapered blades with dark soil-AO roots,
 * lush muted forest-olive mid-shafts, silvery moonlit tips, and a few warm dry rye blades.
 */
function createMeadowTuftTexture(maxAnisotropy: number): CanvasTexture {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  let seed = 918273;
  const rng = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  interface BladeSpec {
    bx: number;
    h: number;
    lean: number;
    w: number;
    layer: 0 | 1 | 2;
    dry: boolean;
  }

  const blades: BladeSpec[] = [];
  // Back layer (fuller dark silhouette filler), mid layer (body), front layer (crisp lit tips)
  const counts: [number, number, number] = [22, 18, 14];
  for (let layer = 0 as 0 | 1 | 2; layer < 3; layer = (layer + 1) as 0 | 1 | 2) {
    const n = counts[layer]!;
    for (let i = 0; i < n; i++) {
      const spread = (i / Math.max(1, n - 1)) * 0.88 + 0.06 + (rng() - 0.5) * 0.07;
      const bx = Math.max(20, Math.min(size - 20, spread * size));
      const hFrac =
        layer === 0
          ? 0.44 + rng() * 0.36
          : layer === 1
            ? 0.50 + rng() * 0.38
            : 0.34 + rng() * 0.52;
      const h = hFrac * size;
      // Fan gently outward from center so the tuft arches and blooms naturally
      const centerBias = (bx / size - 0.5) * 1.65;
      const lean = (centerBias + (rng() - 0.5) * 0.85) * (size * 0.27);
      const w = (layer === 0 ? 17 : layer === 1 ? 14 : 11) + rng() * 6;
      const dry = layer >= 1 && rng() < 0.13;
      blades.push({ bx, h, lean, w, layer, dry });
    }
  }

  for (const b of blades) {
    const baseY = size + 6;
    const tipX = Math.max(8, Math.min(size - 8, b.bx + b.lean));
    const tipY = Math.max(10, size - b.h);
    const ctrlX = b.bx + b.lean * 0.36;
    const ctrlY = baseY - b.h * 0.58;

    const grad = ctx.createLinearGradient(b.bx, baseY, tipX, tipY);
    if (b.dry) {
      grad.addColorStop(0.0, '#1e1b0f');
      grad.addColorStop(0.42, '#4a4324');
      grad.addColorStop(0.82, '#736a3d');
      grad.addColorStop(1.0, '#8e8452');
    } else if (b.layer === 0) {
      grad.addColorStop(0.0, '#111a0d');
      grad.addColorStop(0.45, '#213318');
      grad.addColorStop(0.85, '#375029');
      grad.addColorStop(1.0, '#466135');
    } else if (b.layer === 1) {
      grad.addColorStop(0.0, '#14200f');
      grad.addColorStop(0.42, '#2a421e');
      grad.addColorStop(0.82, '#476533');
      grad.addColorStop(1.0, '#5a7a42');
    } else {
      grad.addColorStop(0.0, '#172411');
      grad.addColorStop(0.38, '#324e23');
      grad.addColorStop(0.78, '#52723c');
      grad.addColorStop(1.0, '#66874d');
    }

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(b.bx - b.w * 0.5, baseY);
    // Smooth tapered quadratic leaf silhouette on both sides
    ctx.quadraticCurveTo(ctrlX - b.w * 0.24, ctrlY, tipX, tipY);
    ctx.quadraticCurveTo(ctrlX + b.w * 0.24, ctrlY, b.bx + b.w * 0.5, baseY);
    ctx.closePath();
    ctx.fill();

    // Soft central rib highlight on mid/front blades for botanical dimensionality
    if (b.layer >= 1) {
      ctx.strokeStyle = b.dry ? 'rgba(210, 196, 130, 0.16)' : 'rgba(170, 206, 138, 0.15)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(b.bx, baseY - 12);
      ctx.quadraticCurveTo(ctrlX, ctrlY, tipX * 0.85 + ctrlX * 0.15, tipY + 18);
      ctx.stroke();
    }
  }

  // Soft grounded root cluster bridging gaps right along the soil contact line
  const rootGrad = ctx.createLinearGradient(0, size - 48, 0, size);
  rootGrad.addColorStop(0.0, 'rgba(20, 30, 14, 0.0)');
  rootGrad.addColorStop(0.65, 'rgba(22, 34, 16, 0.65)');
  rootGrad.addColorStop(1.0, 'rgba(18, 28, 13, 0.92)');
  ctx.fillStyle = rootGrad;
  ctx.beginPath();
  ctx.ellipse(size * 0.5, size - 2, size * 0.34, 44, 0, Math.PI, Math.PI * 2);
  ctx.fill();

  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = ClampToEdgeWrapping;
  tex.wrapT = ClampToEdgeWrapping;
  tex.anisotropy = Math.min(maxAnisotropy, 8);
  tex.needsUpdate = true;
  return tex;
}

/**
 * 3 crossed curved vertical cards rotated 0° / 60° / 120° around +Y (18 tris total per clump).
 * Upward-biased normals eliminate dark card-seam lighting artifacts so the meadow shades like velvet.
 */
function createCrossedGrassCardGeometry(): BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const heights: number[] = [];
  const indices: number[] = [];

  const cardW = 0.54;
  const cardH = 0.36;
  const segsY = 3;
  const archOffset = 0.088;
  let vertOffset = 0;

  for (let c = 0; c < 3; c++) {
    const angle = (c * Math.PI) / 3;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    // Perpendicular bend direction so each card arches gently outward
    const bendX = -sinA;
    const bendZ = cosA;

    for (let r = 0; r <= segsY; r++) {
      const v = r / segsY;
      const y = v * cardH;
      const arch = v * v * archOffset * (c % 2 === 0 ? 1 : -1);
      for (let s = 0; s <= 1; s++) {
        const u = s;
        const localX = (u - 0.5) * cardW;
        const px = localX * cosA + arch * bendX;
        const pz = localX * sinA + arch * bendZ;
        positions.push(px, y, pz);

        // Mostly upward-facing spherical normal for silky unified meadow lighting
        const nx = px * 0.25;
        const ny = 1.0;
        const nz = pz * 0.25;
        const nl = Math.hypot(nx, ny, nz) || 1;
        normals.push(nx / nl, ny / nl, nz / nl);

        uvs.push(u, v);
        heights.push(v);
      }
    }

    for (let r = 0; r < segsY; r++) {
      const i0 = vertOffset + r * 2;
      const i1 = i0 + 1;
      const i2 = i0 + 2;
      const i3 = i0 + 3;
      indices.push(i0, i1, i3, i0, i3, i2);
    }
    vertOffset += (segsY + 1) * 2;
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geo.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
  geo.setAttribute('aBladeHeight', new BufferAttribute(new Float32Array(heights), 1));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

export function buildMeadowGrassField(
  groundY: number,
  maxAnisotropy: number,
  initialTier: QualityTier = 'high',
  windField?: WindField
): MeadowGrassField {
  const MAX_HIGH = 5000;
  const countForTier = (t: QualityTier): number =>
    t === 'low' ? 1100 : t === 'medium' ? 2600 : MAX_HIGH;

  const tuftTex = createMeadowTuftTexture(maxAnisotropy);
  const geo = createCrossedGrassCardGeometry();
  const timeUniform = { value: 0 };

  const mat = new MeshStandardMaterial({
    map: tuftTex,
    color: new Color(0xffffff),
    alphaTest: 0.36,
    alphaToCoverage: true,
    transparent: false,
    depthWrite: true,
    side: DoubleSide,
    roughness: 0.9,
    metalness: 0.0,
    envMapIntensity: 0.56,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = timeUniform;
    if (windField) {
      shader.uniforms.uWindNoise = windField.uniforms.uWindNoise;
      shader.uniforms.uWindDir = windField.uniforms.uWindDir;
      shader.uniforms.uGustStrength = windField.uniforms.uGustStrength;
    }
    const noiseDecl = windField
      ? 'uniform sampler2D uWindNoise;\nuniform vec2 uWindDir;\nuniform float uGustStrength;\n'
      : '';
    const swayCode = windField
      ? /* glsl */ `
        vec2 wUv = wPosXZ * 0.038 - uWindDir * (uTime * 0.075);
        vec3 windSample = texture2D(uWindNoise, wUv).rgb;
        float gust = pow(windSample.r, 1.25) * 0.23 * uGustStrength;
        vec2 curl = (windSample.gb - 0.5) * 0.088;
        float flutter = sin(uTime * 3.8 + wPosXZ.x * 2.3 + wPosXZ.y * 1.9 + vClumpSeed * 6.28) * 0.028;
        transformed.xz += (uWindDir * (gust + flutter) + curl) * bend;
        vWaveCrest = clamp(windSample.r * 1.18, 0.0, 1.0);
        `
      : /* glsl */ `
        float wave = pow(sin(dot(wPosXZ, vec2(0.28, 0.16)) - uTime * 1.45) * 0.5 + 0.5, 1.8) * 0.14;
        float flutter = sin(uTime * 3.8 + wPosXZ.x * 2.3 + wPosXZ.y * 1.9 + vClumpSeed * 6.28) * 0.026;
        transformed.xz += vec2(0.85, 0.52) * (wave + flutter) * bend;
        vWaveCrest = wave / 0.14;
        `;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>\nattribute float aBladeHeight;\nuniform float uTime;\n${noiseDecl}varying float vBladeH;\nvarying float vWaveCrest;\nvarying vec2 vFieldPos;\nvarying float vClumpSeed;`
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        vBladeH = aBladeHeight;
        vec2 wPosXZ = vec2(0.0);
        #ifdef USE_INSTANCING
          wPosXZ = instanceMatrix[3].xz;
        #endif
        vClumpSeed = fract(sin(dot(wPosXZ, vec2(12.9898, 78.233))) * 43758.5453);
        float bend = aBladeHeight * aBladeHeight;
        ${swayCode}
        vFieldPos = wPosXZ + transformed.xz;
        `
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying float vBladeH;\nvarying float vWaveCrest;\nvarying vec2 vFieldPos;\nvarying float vClumpSeed;'
      )
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
        #include <map_fragment>
        // Per-clump organic color variation so 5,000 clumps never look uniform
        float tintVar = mix(0.82, 1.18, vClumpSeed);
        vec3 hueShift = mix(vec3(0.92, 1.0, 0.96), vec3(1.06, 0.98, 0.86), fract(vClumpSeed * 3.7));
        diffuseColor.rgb *= tintVar * hueShift;
        // Soft soil-contact AO darkening at root -> cool moonlit olive tips
        diffuseColor.rgb *= mix(0.36, 1.06, smoothstep(0.0, 0.92, vBladeH));
        // Subtle green-preserving rolling sheen + cool moon tip rim on wave crests
        float crest = vWaveCrest * vBladeH;
        diffuseColor.rgb *= mix(1.0, 1.32, crest);
        diffuseColor.rgb += vec3(0.004, 0.010, 0.014) * crest * smoothstep(0.45, 1.0, vBladeH);
        // Tight physical inverse-square campfire translucency glow pool close to stones (4.0, 6.7)
        float dFire = length(vFieldPos - vec2(4.0, 6.7));
        float fireRim = (1.0 / (1.0 + dFire * dFire * 0.44)) * smoothstep(5.5, 1.4, dFire) * vBladeH;
        diffuseColor.rgb += vec3(0.36, 0.155, 0.032) * fireRim;
        `
      );
  };
  mat.customProgramCacheKey = () => (windField ? 'meadow-crossed-cards-v4-wind-sss' : 'meadow-crossed-cards-v2');
  applyHeightFog(mat, 9.0);
  mat.needsUpdate = true;

  // Deterministic jittered grid across entire clearing, approach foreground, campfire meadow & watchtower hillside
  let seed = 73319;
  const rng = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // True inner mirror puddle cores + 0.08m rim
  const puddleEllipses: Array<[number, number, number, number, number]> = [
    [-3.15, 13.4, 1.35, 1.9, 0.25],
    [-2.35, 11.4, 1.5, 1.65, -0.35],
    [-1.05, 10.2, 1.4, 1.3, 0.4],
    [-3.05, 8.9, 1.45, 1.75, 0.18],
    [-1.4, 8.1, 1.6, 1.4, -0.22],
    [-3.55, 6.7, 1.35, 1.45, 0.1],
    [0.4, 8.4, 1.8, 1.35, -0.2],
    [1.8, 7.6, 1.55, 1.25, 0.35],
    [-0.2, 6.2, 1.75, 1.5, 0.12],
    [1.9, 5.4, 1.5, 1.35, -0.18],
    [5.85, 4.1, 1.65, 2.2, 0.15],
    [6.15, 1.4, 1.45, 2.4, -0.12],
    [5.75, -1.2, 1.5, 1.9, 0.22],
    [7.15, 2.8, 1.6, 1.85, 0.3],
    [6.85, 5.6, 1.35, 1.5, -0.25],
    [-5.95, 4.9, 1.25, 1.55, 0.2],
  ];
  const stones: Array<[number, number]> = [];
  for (let i = 0; i < 10; i++) {
    const u = i / 9;
    const sz = 4.65 + u * 9.65;
    const sx = -3.62 + u * 1.2 + Math.sin(u * Math.PI * 1.6) * 0.32 + (i % 2 === 0 ? -0.1 : 0.1);
    stones.push([sx, sz]);
  }
  const nearStoneDist = (x: number, z: number): number => {
    let best = 99;
    for (const [sx, sz] of stones) {
      const d = Math.hypot(x - sx, z - sz);
      if (d < best) best = d;
    }
    return best;
  };
  const distToSeg2D = (px: number, pz: number, ax: number, az: number, bx: number, bz: number): number => {
    const abx = bx - ax;
    const abz = bz - az;
    const lenSq = abx * abx + abz * abz || 1;
    const u = Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / lenSq));
    return Math.hypot(px - (ax + abx * u), pz - (az + abz * u));
  };
  const isExcluded = (x: number, z: number): boolean => {
    // Cabin body + porch footprint + steps
    if (x > -5.65 && x < 4.45 && z > -3.85 && z < 3.55) return true;
    if (x > -4.45 && x < -2.75 && z > 3.35 && z < 5.05) return true;
    // Campfire pit + stone ring + chopping stump + watchtower stair entry
    if (Math.hypot(x - 4.0, z - 6.7) < 1.30) return true;
    if (Math.hypot(x - 5.35, z - 5.55) < 0.62) return true;
    if (Math.hypot(x - 13.48, z - 11.51) < 1.05) return true;
    // Carve worn woodland trail corridor connecting campfire clearing -> watchtower stair base
    if (distToSeg2D(x, z, 4.2, 6.9, 9.2, 9.2) < 0.72) return true;
    if (distToSeg2D(x, z, 9.2, 9.2, 13.47, 11.51) < 0.72) return true;
    // Tight 0.37m radius around each slate stepping stone so turf hugs the stone edges
    if (nearStoneDist(x, z) < 0.37) return true;
    // Tight inner mirror puddle core + 0.08m rim
    for (const [cx, cz, rx, rz, rot] of puddleEllipses) {
      const dx = x - cx;
      const dz = z - cz;
      const cr = Math.cos(rot);
      const sr = Math.sin(rot);
      const lx = (dx * cr + dz * sr) / (rx * 0.32 + 0.08);
      const lz = (-dx * sr + dz * cr) / (rz * 0.32 + 0.08);
      if (lx * lx + lz * lz < 1.0) return true;
    }
    return false;
  };

  interface MeadowSpot {
    x: number;
    z: number;
    sxz: number;
    sy: number;
    rotY: number;
  }
  const spots: MeadowSpot[] = [];
  const pushGrid = (xMin: number, xMax: number, zMin: number, zMax: number, step: number, tallBoost = 1.0) => {
    for (let gz = zMin; gz <= zMax; gz += step) {
      for (let gx = xMin; gx <= xMax; gx += step) {
        const x = gx + (rng() - 0.5) * step * 0.88;
        const z = gz + (rng() - 0.5) * step * 0.88;
        if (isExcluded(x, z)) continue;
        // Smooth velvet height taper hugging the walking stones, slightly taller around edges/boulders/cabin
        const sd = nearStoneDist(x, z);
        const stoneT = Math.max(0, Math.min(1, (sd - 0.37) / 0.85));
        const edgeBoost = 0.56 + stoneT * stoneT * (3 - 2 * stoneT) * 0.44;
        const dCabin = Math.hypot(x + 0.6, z - 0.2);
        const outerBoost = dCabin > 7.5 ? 1.12 : 1.0;
        spots.push({
          x,
          z,
          sxz: 0.94 + rng() * 0.48,
          sy: (0.64 + rng() * 0.46) * edgeBoost * outerBoost * tallBoost,
          rotY: rng() * Math.PI * 2,
        });
      }
    }
  };

  // Ultra-dense hero clearing & foreground carpet (0.34m jittered cells) + wider hillside framing (0.58m)
  pushGrid(-10.5, 13.5, -2.2, 16.0, 0.36, 1.0);
  pushGrid(-13.5, 17.5, -6.0, 18.5, 0.62, 1.12);

  // Shuffle deterministically so LOW (1,100) and MEDIUM (2,600) spread seamlessly over every zone
  for (let i = spots.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = spots[i]!;
    spots[i] = spots[j]!;
    spots[j] = tmp;
  }

  const totalAllocated = Math.min(MAX_HIGH, spots.length);
  const mesh = new InstancedMesh(geo, mat, totalAllocated);
  mesh.name = 'meadow-grass-field';
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;

  const dummy = new Object3D();
  for (let i = 0; i < totalAllocated; i++) {
    const sp = spots[i]!;
    dummy.position.set(sp.x, getGroundHeight(sp.x, sp.z) - groundY - 0.03, sp.z);
    dummy.rotation.set(0, sp.rotY, 0);
    dummy.scale.set(sp.sxz, sp.sy, sp.sxz);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;

  const setTier = (tier: QualityTier) => {
    mesh.count = Math.min(totalAllocated, countForTier(tier));
    mesh.instanceMatrix.needsUpdate = true;
  };
  setTier(initialTier);

  return {
    mesh,
    setTier,
    update: (time: number) => {
      timeUniform.value = time;
    },
    dispose: () => {
      geo.dispose();
      mat.dispose();
      tuftTex.dispose();
    },
  };
}
