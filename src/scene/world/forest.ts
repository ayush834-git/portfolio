import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DodecahedronGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  Shape,
  SRGBColorSpace,
  Vector3,
} from 'three';
import { sampleRailPose } from '../cameraMath.ts';
import { createPbrMaterial, ensureAoUv } from '../loaders/pbrMaterial.ts';
import type { QualityTierConfig } from '../qualityTier.ts';
import type { ProceduralTextureLibrary } from '../textures.ts';
import { getGroundHeight, getTrailCenterX } from './terrain.ts';
import { applyHeightFog } from './heightFog.ts';
import type { WindField } from './windField.ts';

export interface ForestRig {
  group: Group;
  ready: Promise<void>;
  setQuality: (cfg: QualityTierConfig) => void;
  update: (time: number) => void;
  dispose: () => void;
}

function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Builds procedural tiered drooping conifer foliage (NOT basic cones!):
 * 13 spiraled whorls of curved quad cards mapped with our alpha-cutout pine spray.
 */
export function buildDroopingConiferFoliageGeometry(): BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let vOffset = 0;

  const tiers = 13;
  const startY = 3.2; // tall bare lower Douglas-fir trunk like our keyframes!
  const endY = 14.8;

  for (let i = 0; i < tiers; i++) {
    const h = i / (tiers - 1);
    const y = startY + h * (endY - startY);
    const cardLen = (1 - h * 0.72) * 3.15 + 0.55;
    const cardW = (1 - h * 0.65) * 1.95 + 0.45;
    const droop = (1 - h * 0.55) * 0.85 + 0.14;
    const count = Math.max(4, Math.round(7 - h * 3.5));

    for (let b = 0; b < count; b++) {
      const ang = (b / count) * Math.PI * 2 + i * 0.78;
      const cos = Math.cos(ang);
      const sin = Math.sin(ang);
      const perpX = -sin;
      const perpZ = cos;

      // 2-segment curved drooping card (base → mid arch → hanging tip)
      const r0 = 0.08;
      const r1 = cardLen * 0.52;
      const r2 = cardLen;

      const y0 = y;
      const y1 = y - droop * 0.34;
      const y2 = y - droop * 1.05;

      const w0 = cardW * 0.24;
      const w1 = cardW * 0.54;
      const w2 = cardW * 0.42;

      const pushPair = (r: number, yy: number, w: number, v: number, tilt = 0) => {
        const cx = cos * r;
        const cz = sin * r;
        positions.push(cx - perpX * w, yy + tilt, cz - perpZ * w);
        uvs.push(0, v);
        positions.push(cx + perpX * w, yy - tilt, cz + perpZ * w);
        uvs.push(1, v);
      };

      // Slight alternating transverse roll prevents razor-thin edge-on silhouettes
      const roll = ((b % 2 === 0 ? 1 : -1) * 0.22 + Math.sin(i * 1.9 + b) * 0.14) * cardW * 0.35;
      pushPair(r0, y0, w0, 0.0, roll * 0.35);
      pushPair(r1, y1, w1, 0.52, roll);
      pushPair(r2, y2, w2, 1.0, roll * 0.85);

      // 2 quads per drooping bough
      indices.push(
        vOffset, vOffset + 1, vOffset + 2,
        vOffset + 1, vOffset + 3, vOffset + 2,
        vOffset + 2, vOffset + 3, vOffset + 4,
        vOffset + 3, vOffset + 5, vOffset + 4
      );
      vOffset += 6;
    }
  }

  // Crown spire crossed cards at peak
  for (let c = 0; c < 2; c++) {
    const a = c * (Math.PI / 2);
    const dx = Math.cos(a) * 0.48;
    const dz = Math.sin(a) * 0.48;
    positions.push(-dx, endY - 0.5, -dz, dx, endY - 0.5, dz, -dx * 0.45, endY + 1.85, -dz * 0.45, dx * 0.45, endY + 1.85, dz * 0.45);
    uvs.push(0, 0, 1, 0, 0, 1, 1, 1);
    indices.push(vOffset, vOffset + 1, vOffset + 2, vOffset + 1, vOffset + 3, vOffset + 2);
    vOffset += 4;
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Lightweight distant conifer LOD (radius > 24m): 8 spiraled whorls of fuller single-quad
 * drooping boughs + crossed crown spire (~140 tris vs ~276 tris on hero/near trees, keeping lush pine silhouettes).
 */
function buildDistantConiferFoliageGeometry(): BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let vOffset = 0;

  const tiers = 8;
  const startY = 3.2;
  const endY = 14.8;

  for (let i = 0; i < tiers; i++) {
    const h = i / (tiers - 1);
    const y = startY + h * (endY - startY);
    const cardLen = (1 - h * 0.72) * 3.15 + 0.55;
    const cardW = (1 - h * 0.65) * 2.1 + 0.5;
    const droop = (1 - h * 0.55) * 0.85 + 0.14;
    const count = Math.max(3, Math.round(5 - h * 2.0));

    for (let b = 0; b < count; b++) {
      const ang = (b / count) * Math.PI * 2 + i * 0.78;
      const cos = Math.cos(ang);
      const sin = Math.sin(ang);
      const perpX = -sin;
      const perpZ = cos;
      const w0 = cardW * 0.36;
      const w1 = cardW * 0.56;
      const roll = ((b % 2 === 0 ? 1 : -1) * 0.24) * cardW * 0.35;

      positions.push(
        cos * 0.08 - perpX * w0, y + roll * 0.35, sin * 0.08 - perpZ * w0,
        cos * 0.08 + perpX * w0, y - roll * 0.35, sin * 0.08 + perpZ * w0,
        cos * cardLen - perpX * w1, y - droop + roll * 0.85, sin * cardLen - perpZ * w1,
        cos * cardLen + perpX * w1, y - droop - roll * 0.85, sin * cardLen + perpZ * w1
      );
      uvs.push(0, 0, 1, 0, 0, 1, 1, 1);
      indices.push(vOffset, vOffset + 1, vOffset + 2, vOffset + 1, vOffset + 3, vOffset + 2);
      vOffset += 4;
    }
  }

  for (let c = 0; c < 2; c++) {
    const a = c * (Math.PI / 2);
    const dx = Math.cos(a) * 0.48;
    const dz = Math.sin(a) * 0.48;
    positions.push(
      -dx, endY - 0.5, -dz, dx, endY - 0.5, dz,
      -dx * 0.45, endY + 1.85, -dz * 0.45, dx * 0.45, endY + 1.85, dz * 0.45
    );
    uvs.push(0, 0, 1, 0, 0, 1, 1, 1);
    indices.push(vOffset, vOffset + 1, vOffset + 2, vOffset + 1, vOffset + 3, vOffset + 2);
    vOffset += 4;
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Curving sword fern rosette made from 9 arched alpha-cutout fronds */
function buildFernClumpGeometry(): BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let vOffset = 0;

  const fronds = 9;
  for (let i = 0; i < fronds; i++) {
    const ang = (i / fronds) * Math.PI * 2 + (i % 2) * 0.22;
    const cos = Math.cos(ang);
    const sin = Math.sin(ang);
    const px = -sin;
    const pz = cos;
    const len = 0.68 + (i % 3) * 0.14;
    const hw = 0.19;

    // Base → arched mid → drooping tip
    const pts: Array<[number, number, number, number]> = [
      [0.02, 0.04, hw * 0.5, 0],
      [len * 0.5, 0.42, hw, 0.52],
      [len, 0.18, hw * 0.65, 1],
    ];
    for (const [r, y, w, v] of pts) {
      positions.push(cos * r - px * w, y, sin * r - pz * w);
      uvs.push(0, v);
      positions.push(cos * r + px * w, y, sin * r + pz * w);
      uvs.push(1, v);
    }
    indices.push(
      vOffset, vOffset + 1, vOffset + 2,
      vOffset + 1, vOffset + 3, vOffset + 2,
      vOffset + 2, vOffset + 3, vOffset + 4,
      vOffset + 3, vOffset + 5, vOffset + 4
    );
    vOffset += 6;
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Ensures no tree trunk blocks the camera rail path or cabin porch sightline */
function buildCameraSamplePoints(): Vector3[] {
  const pts: Vector3[] = [];
  for (let i = 0; i <= 40; i++) {
    const p = sampleRailPose(i / 40, 16 / 9);
    pts.push(new Vector3(p.position.x, 0, p.position.z));
  }
  return pts;
}

export function buildForest(
  textures: ProceduralTextureLibrary,
  maxAnisotropy = 8,
  windField?: WindField
): ForestRig {
  const group = new Group();
  group.name = 'forest';
  const rng = createRng(2026);
  const camSamples = buildCameraSamplePoints();

  const windUniform = { value: 0 };

  const isTooCloseToCamera = (x: number, z: number, minDist: number): boolean => {
    for (const cp of camSamples) {
      if (Math.hypot(x - cp.x, z - cp.z) < minDist) return true;
    }
    return false;
  };

  // Tree placements: deliberate framing trunks + dense clearing backdrop ring
  const trees: Array<{ x: number; z: number; scale: number; rotY: number; tint: number }> = [];

  // Hand-placed hero framing Douglas-firs framing outer edges with open sky behind text!
  const heroTrunks: Array<[number, number, number]> = [
    [-8.9, 17.8, 1.18],   // Act I far-left framing trunk (leaves open sky behind serif headline)
    [7.2, 20.6, 1.24],    // Act I right foreground trunk (shifted clear of watchtower overlook left half!)
    [-13.4, 10.6, 1.14],  // Act II left wing (pulled wider clear of hero headline)
    [23.2, 4.2, 1.12],    // Act III outer-right framing trunk (shifted right clear of watchtower overlook!)
    [6.4, -10.2, 1.28],   // Behind chimney right anchor (clear of Act IV crane ray)
    [-8.8, -4.8, 1.16],   // Behind cabin left silhouette
    [2.8, -14.2, 1.32],   // Tall backdrop framing roof peak
    [-12.8, 3.6, 1.1],
    [18.6, -2.8, 1.18],
    // Framing spruce corridor flanking the fern-lined woodland trail -> watchtower ridge (clear of overlook sightline!)
    [3.2, 20.5, 1.16],
    [10.5, 24.5, 1.22],
    [10.6, 1.4, 1.14],
    [17.2, 2.2, 1.25],
    [17.5, 24.8, 1.22],
    [29.5, 13.8, 1.18],
    [21.0, 26.8, 1.24],
    [32.2, 24.4, 1.16],
  ];
  for (const [x, z, s] of heroTrunks) {
    trees.push({ x, z, scale: s, rotY: rng() * Math.PI * 2, tint: 0.9 + rng() * 0.22 });
  }

  // Ring & woodland fill (avoid clearing pad, trail corridor, camera path, & upper-left valley vista!)
  let attempts = 0;
  while (trees.length < 185 && attempts < 2400) {
    attempts++;
    const angle = rng() * Math.PI * 2;
    const radius = 9.8 + Math.pow(rng(), 0.72) * 46;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;

    // Keep cabin + porch clearing open
    if (Math.hypot(x * 0.92, (z - 1.2) * 0.85) < 11.2) continue;
    // Keep curving trail & headline sightline open
    if (z > 4 && z < 32 && Math.abs(x - getTrailCenterX(z)) < 5.0) continue;
    if (z > 8 && z < 26 && x > -10.5 && x < 5.5) continue;
    // Keep Act III Golden Hour +X side orbit sightline completely unobstructed
    if (x > 2.5 && x < 18.5 && z > -2.5 && z < 11.5) continue;
    // Keep misty mountain vista valley corridor open behind cabin left!
    if (z < -10 && x < 2.2 && x > -22 && radius < 42) continue;
    // Keep woodland trail (campfire [4,6.7] -> watchtower stair base [13.5,11.5]), watchtower pad & valley sightline wide clear!
    const distToWt = Math.hypot(x - 25.0, z - 19.5);
    if (distToWt < 9.2) continue;
    // Trail + stair flight corridor segment from (4.0, 6.7) to (25.0, 19.5)
    {
      const vx = 21.0, vz = 12.8;
      const tSeg = Math.max(0, Math.min(1, ((x - 4.0) * vx + (z - 6.7) * vz) / (vx * vx + vz * vz)));
      const dTrail = Math.hypot(x - (4.0 + vx * tSeg), z - (6.7 + vz * tSeg));
      if (dTrail < 6.8) continue;
    }
    // Wide overlook sightline cone from watchtower balcony (21.5, 17.0) -> cabin & campfire (0.5, 2.0)
    {
      const vx = -21.0, vz = -15.0;
      const tSeg = Math.max(0, Math.min(1, ((x - 21.5) * vx + (z - 17.0) * vz) / (vx * vx + vz * vz)));
      const dSight = Math.hypot(x - (21.5 + vx * tSeg), z - (17.0 + vz * tSeg));
      if (dSight < 8.8) continue;
    }
    // Keep camera spline rail clear
    if (isTooCloseToCamera(x, z, 3.6)) continue;

    // Space trunks naturally
    let crowded = false;
    for (let j = 0; j < trees.length; j++) {
      const other = trees[j]!;
      if (Math.hypot(x - other.x, z - other.z) < 2.55) {
        crowded = true;
        break;
      }
    }
    if (crowded) continue;

    const scale = 0.76 + rng() * 0.68;
    trees.push({ x, z, scale, rotY: rng() * Math.PI * 2, tint: 0.76 + rng() * 0.42 });
  }

  const trunkGeo = new CylinderGeometry(0.11, 0.31, 14.5, 9);
  trunkGeo.translate(0, 7.25, 0);
  ensureAoUv(trunkGeo);

  const farTrunkGeo = new CylinderGeometry(0.11, 0.3, 14.5, 5);
  farTrunkGeo.translate(0, 7.25, 0);
  ensureAoUv(farTrunkGeo);

  const barkPbr = createPbrMaterial({
    slug: 'knotted_pine_bark',
    basePath: './textures',
    repeat: [1.5, 5],
    anisotropy: maxAnisotropy,
    roughness: 1.0,
    metalness: 0.0,
    aoMapIntensity: 1.15,
    normalScale: 1.35,
    fallbackColor: '#4c3828',
  });
  const trunkMat = barkPbr.material;
  applyHeightFog(trunkMat, 9.5);

  const foliageGeo = buildDroopingConiferFoliageGeometry();
  const farFoliageGeo = buildDistantConiferFoliageGeometry();
  const foliageMat = new MeshStandardMaterial({
    map: textures.pineBough,
    alphaTest: 0.42,
    alphaToCoverage: true,
    side: DoubleSide,
    roughness: 0.86,
    metalness: 0.0,
  });

  // Organic vertex-shader wind sway (shared wind_noise gust field — higher boughs sway smoothly, base stays rooted)
  foliageMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniform;
    if (windField) {
      shader.uniforms.uWindNoise = windField.uniforms.uWindNoise;
      shader.uniforms.uWindDir = windField.uniforms.uWindDir;
      shader.uniforms.uGustStrength = windField.uniforms.uGustStrength;
    }
    const decl = windField
      ? 'uniform float uWindTime;\nuniform sampler2D uWindNoise;\nuniform vec2 uWindDir;\nuniform float uGustStrength;'
      : 'uniform float uWindTime;';
    const swayBody = windField
      ? /* glsl */ `
        float hMask = smoothstep(2.6, 15.0, transformed.y);
        vec2 tXZ = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
        vec3 ws = texture2D(uWindNoise, tXZ * 0.024 - uWindDir * (uWindTime * 0.052)).rgb;
        float sway = (ws.r * 0.24 * uGustStrength + sin(uWindTime * 1.15 + tXZ.x * 0.35 + transformed.y * 0.3) * 0.09) * hMask;
        transformed.xz += (uWindDir * sway + (ws.gb - 0.5) * 0.07 * hMask);
        `
      : /* glsl */ `
        float hMask = smoothstep(2.6, 15.0, transformed.y);
        float sway = sin(uWindTime * 0.95 + instanceMatrix[3][0] * 0.35 + instanceMatrix[3][2] * 0.25 + transformed.y * 0.3) * 0.19 * hMask;
        transformed.x += sway;
        transformed.z += sway * 0.55;
        `;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${decl}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${swayBody}`);
  };
  foliageMat.customProgramCacheKey = () => (windField ? 'forest-foliage-sway-v2-wind' : 'forest-foliage-sway-v1');
  applyHeightFog(foliageMat, 9.5);

  // Sort non-hero trees by distance ascending, then split into Near (hero + <= 24m) and Far LOD (> 24m)
  const heroCount = heroTrunks.length;
  const fillTrees = trees.slice(heroCount).sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
  trees.splice(heroCount, fillTrees.length, ...fillTrees);

  const LOD_DIST = 24.0;
  const nearTrees = trees.filter((t, idx) => idx < heroCount || Math.hypot(t.x, t.z) <= LOD_DIST);
  const farTrees = trees.filter((t, idx) => idx >= heroCount && Math.hypot(t.x, t.z) > LOD_DIST);

  const trunkMesh = new InstancedMesh(trunkGeo, trunkMat, nearTrees.length);
  trunkMesh.castShadow = true;
  trunkMesh.receiveShadow = true;

  const foliageMesh = new InstancedMesh(foliageGeo, foliageMat, nearTrees.length);
  foliageMesh.castShadow = true;
  foliageMesh.receiveShadow = true;

  const farTrunkMesh = new InstancedMesh(farTrunkGeo, trunkMat, Math.max(1, farTrees.length));
  farTrunkMesh.castShadow = false;
  farTrunkMesh.receiveShadow = true;
  farTrunkMesh.count = farTrees.length;

  const farFoliageMesh = new InstancedMesh(farFoliageGeo, foliageMat, Math.max(1, farTrees.length));
  farFoliageMesh.castShadow = false;
  farFoliageMesh.receiveShadow = false;
  farFoliageMesh.count = farTrees.length;

  const dummy = new Object3D();
  const color = new Color();
  const fillTreeMesh = (
    list: typeof trees,
    tMesh: InstancedMesh,
    fMesh: InstancedMesh
  ) => {
    for (let i = 0; i < list.length; i++) {
      const t = list[i]!;
      const y = getGroundHeight(t.x, t.z) - 0.18;
      dummy.position.set(t.x, y, t.z);
      dummy.rotation.set((rng() - 0.5) * 0.03, t.rotY, (rng() - 0.5) * 0.03);
      dummy.scale.set(t.scale * (0.94 + rng() * 0.14), t.scale, t.scale * (0.94 + rng() * 0.14));
      dummy.updateMatrix();
      tMesh.setMatrixAt(i, dummy.matrix);
      fMesh.setMatrixAt(i, dummy.matrix);

      color.setRGB(0.84 * t.tint, 0.96 * t.tint, 0.86 * t.tint);
      fMesh.setColorAt(i, color);
    }
    tMesh.instanceMatrix.needsUpdate = true;
    fMesh.instanceMatrix.needsUpdate = true;
    if (fMesh.instanceColor) fMesh.instanceColor.needsUpdate = true;
  };
  fillTreeMesh(nearTrees, trunkMesh, foliageMesh);
  fillTreeMesh(farTrees, farTrunkMesh, farFoliageMesh);
  group.add(trunkMesh, foliageMesh, farTrunkMesh, farFoliageMesh);

  // Overhanging foreground pine bough clusters framing upper-left & upper-right corners of 01 Approach
  const overhangGeo = new BufferGeometry();
  {
    const oPos: number[] = [];
    const oUv: number[] = [];
    const oIdx: number[] = [];
    let vo = 0;
    const sprays: Array<[number, number, number, number, number, number]> = [
      [0, 0, 0, 1.9, 0.9, -0.18],
      [-0.55, -0.12, 0.25, 1.55, 0.75, -0.36],
      [0.45, -0.08, -0.22, 1.45, 0.72, 0.14],
    ];
    for (const [ox, oy, oz, len, w, droop] of sprays) {
      oPos.push(
        ox, oy, oz - w * 0.45,
        ox, oy, oz + w * 0.45,
        ox + len * 0.55, oy + droop * 0.45, oz - w * 0.55,
        ox + len * 0.55, oy + droop * 0.45, oz + w * 0.55,
        ox + len, oy + droop, oz - w * 0.35,
        ox + len, oy + droop, oz + w * 0.35
      );
      oUv.push(0, 0, 1, 0, 0, 0.52, 1, 0.52, 0, 1, 1, 1);
      oIdx.push(vo, vo + 1, vo + 2, vo + 1, vo + 3, vo + 2, vo + 2, vo + 3, vo + 4, vo + 3, vo + 5, vo + 4);
      vo += 6;
    }
    overhangGeo.setAttribute('position', new Float32BufferAttribute(oPos, 3));
    overhangGeo.setAttribute('uv', new Float32BufferAttribute(oUv, 2));
    overhangGeo.setIndex(oIdx);
    overhangGeo.computeVertexNormals();
  }
  const overhangSpots: Array<{ pos: [number, number, number]; rot: [number, number, number]; s: number }> = [
    { pos: [-7.2, 4.45, 11.2], rot: [0.56, -0.32, -0.30], s: 0.85 },
    { pos: [1.85, 3.32, 10.6], rot: [0.54, Math.PI + 0.34, -0.28], s: 1.14 },
    { pos: [2.42, 3.55, 11.1], rot: [0.46, Math.PI + 0.25, -0.22], s: 0.94 },
  ];
  const overhangMesh = new InstancedMesh(overhangGeo, foliageMat, overhangSpots.length);
  for (let i = 0; i < overhangSpots.length; i++) {
    const sp = overhangSpots[i]!;
    dummy.position.set(sp.pos[0], sp.pos[1], sp.pos[2]);
    dummy.rotation.set(sp.rot[0], sp.rot[1], sp.rot[2]);
    dummy.scale.setScalar(sp.s);
    dummy.updateMatrix();
    overhangMesh.setMatrixAt(i, dummy.matrix);
    overhangMesh.setColorAt(i, new Color(0.55, 0.68, 0.62));
  }
  overhangMesh.instanceMatrix.needsUpdate = true;
  if (overhangMesh.instanceColor) overhangMesh.instanceColor.needsUpdate = true;
  group.add(overhangMesh);

  // Removed redundant 200 procedural sword-fern alpha cards (hero fern_02.glb + shrub_03.glb own undergrowth cleanly!)
  const fernGeo = buildFernClumpGeometry();
  const fernMat = new MeshStandardMaterial({ map: textures.fernFrond, alphaTest: 0.42, side: DoubleSide, visible: false });
  const ferns = new InstancedMesh(fernGeo, fernMat, 1);
  ferns.count = 0;
  ferns.visible = false;

  // Mossy boulders & trail stepping stones leading to porch stairs
  const rockGeo = new DodecahedronGeometry(0.6, 2);
  ensureAoUv(rockGeo);

  const rockPbr = createPbrMaterial({
    slug: 'rock_wall_02',
    basePath: './textures',
    repeat: [1.5, 1.5],
    anisotropy: maxAnisotropy,
    roughness: 1.0,
    metalness: 0.0,
    aoMapIntensity: 1.15,
    normalScale: 1.25,
    fallbackColor: '#6d7267',
  });
  const rockMat = rockPbr.material;
  applyHeightFog(rockMat, 9.5);
  const rocks: Array<{ x: number; z: number; sx: number; sy: number; sz: number; rot: Quaternion }> = [];
  const fixedRocks: Array<[number, number, number, number, number]> = [
    [5.6, -2.5, 1.2, 0.62, 1.02],
    [-6.95, 9.8, 1.15, 0.62, 0.94],
    [6.5, 9.2, 1.08, 0.56, 0.88],
  ];
  for (const [x, z, sx, sy, sz] of fixedRocks) {
    const q = new Quaternion().setFromEuler(dummy.rotation.set(rng() * 0.3, rng() * Math.PI * 2, rng() * 0.3));
    rocks.push({ x, z, sx, sy, sz, rot: q });
  }
  // 10 flat dark-slate stepping stones separated cleanly with clear soil gaps between every stone
  const stoneCount = 10;
  for (let i = 0; i < stoneCount; i++) {
    const u = i / (stoneCount - 1);
    const z = 4.65 + u * 9.65;
    const x = -3.62 + u * 1.2 + Math.sin(u * Math.PI * 1.6) * 0.32 + (i % 2 === 0 ? -0.1 : 0.1);
    const q = new Quaternion().setFromEuler(dummy.rotation.set((rng() - 0.5) * 0.03, rng() * Math.PI, (rng() - 0.5) * 0.03));
    rocks.push({ x, z, sx: 0.48 + rng() * 0.1, sy: 0.14, sz: 0.37 + rng() * 0.08, rot: q });
  }
  // Scatter outer woodland boulders (strictly clear of the 01 Approach wet path & porch steps!)
  for (let i = 0; i < 16; i++) {
    const a = rng() * Math.PI * 2;
    const r = 11.2 + rng() * 19;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (x > -6.0 && x < 4.5 && z > 2.0 && z < 16.0) continue;
    if (isTooCloseToCamera(x, z, 2.2)) continue;
    const q = new Quaternion().setFromEuler(dummy.rotation.set(rng() * 0.25, rng() * Math.PI * 2, rng() * 0.25));
    rocks.push({ x, z, sx: 0.7 + rng() * 1.0, sy: 0.36 + rng() * 0.48, sz: 0.65 + rng() * 0.85, rot: q });
  }

  const dryRocks = rocks.filter((r) => r.sy >= 0.2);
  const stepStones = rocks.filter((r) => r.sy < 0.2);

  // Diegetic weathered cedar Trailhead Fingerpost tucked cleanly near right cabin corner (clear of bench & campfire sightline!)
  const fpGroup = new Group();
  fpGroup.name = 'trailhead-fingerpost';
  const fpX = 1.92;
  const fpZ = 5.42;
  fpGroup.position.set(fpX, getGroundHeight(fpX, fpZ) - 0.06, fpZ);
  fpGroup.rotation.y = -0.56;

  const fpWoodMat = new MeshStandardMaterial({
    color: '#523826',
    emissive: new Color('#361d0b'),
    emissiveIntensity: 0.22,
    roughness: 0.8,
    metalness: 0.04,
  });
  const fpCapMat = new MeshStandardMaterial({ color: '#8f6c3c', roughness: 0.44, metalness: 0.78 });
  const fpPost = new Mesh(new BoxGeometry(0.074, 1.15, 0.074), fpWoodMat);
  fpPost.position.y = 0.575;
  fpPost.castShadow = true;
  fpPost.receiveShadow = true;
  const fpCap = new Mesh(new BoxGeometry(0.098, 0.022, 0.098), fpCapMat);
  fpCap.position.y = 1.161;
  fpGroup.add(fpPost, fpCap);

  const fpDisposables: Array<{ dispose: () => void }> = [fpWoodMat, fpCapMat, fpPost.geometry, fpCap.geometry];
  const makeArrowSlat = (label: string, dirLeft: boolean, y: number, yawOffset: number) => {
    const w = 0.86;
    const tip = 0.095;
    const h = 0.15;
    const totalW = w + tip;
    const sh = new Shape();
    if (dirLeft) {
      sh.moveTo(-w * 0.5 - tip, 0);
      sh.lineTo(-w * 0.5 + 0.02, h * 0.5);
      sh.lineTo(w * 0.5, h * 0.5);
      sh.lineTo(w * 0.5, -h * 0.5);
      sh.lineTo(-w * 0.5 + 0.02, -h * 0.5);
    } else {
      sh.moveTo(w * 0.5 + tip, 0);
      sh.lineTo(w * 0.5 - 0.02, h * 0.5);
      sh.lineTo(-w * 0.5, h * 0.5);
      sh.lineTo(-w * 0.5, -h * 0.5);
      sh.lineTo(w * 0.5 - 0.02, -h * 0.5);
    }
    sh.closePath();
    const slatGeo = new ExtrudeGeometry(sh, { depth: 0.032, bevelEnabled: false });
    slatGeo.translate(0, 0, -0.016);
    const slat = new Mesh(slatGeo, fpWoodMat);
    slat.position.set(dirLeft ? -0.18 : 0.2, y, 0.044);
    slat.rotation.y = yawOffset;
    slat.castShadow = true;

    const cw = 896;
    const ch = 144;
    const cv = document.createElement('canvas');
    cv.width = cw;
    cv.height = ch;
    const ctx = cv.getContext('2d')!;
    ctx.clearRect(0, 0, cw, ch);

    const drawArrowPath = (pad: number) => {
      const shoulderPx = ((tip + 0.02) / totalW) * cw;
      ctx.beginPath();
      if (dirLeft) {
        ctx.moveTo(pad, ch * 0.5);
        ctx.lineTo(shoulderPx + pad * 0.5, pad);
        ctx.lineTo(cw - pad, pad);
        ctx.lineTo(cw - pad, ch - pad);
        ctx.lineTo(shoulderPx + pad * 0.5, ch - pad);
      } else {
        ctx.moveTo(cw - pad, ch * 0.5);
        ctx.lineTo(cw - shoulderPx - pad * 0.5, pad);
        ctx.lineTo(pad, pad);
        ctx.lineTo(pad, ch - pad);
        ctx.lineTo(cw - shoulderPx - pad * 0.5, ch - pad);
      }
      ctx.closePath();
    };

    drawArrowPath(2);
    ctx.fillStyle = '#2d1e14';
    ctx.fill();
    drawArrowPath(6);
    ctx.strokeStyle = '#b98f56';
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.fillStyle = '#fff0d4';
    ctx.font = '600 35px "Geist Mono", "Segoe UI", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const textCenterX = dirLeft ? cw * 0.53 : cw * 0.47;
    ctx.fillText(label, textCenterX, ch * 0.52);

    const tex = new CanvasTexture(cv);
    tex.colorSpace = SRGBColorSpace;
    tex.anisotropy = Math.min(maxAnisotropy, 16);
    const faceMat = new MeshStandardMaterial({
      map: tex,
      alphaTest: 0.45,
      emissive: new Color('#ffe2b8'),
      emissiveMap: tex,
      emissiveIntensity: 0.16,
      roughness: 0.72,
      metalness: 0.06,
    });
    const faceGeo = new BoxGeometry(totalW, h, 0.002);
    const face = new Mesh(faceGeo, faceMat);
    face.position.set(dirLeft ? -tip * 0.5 : tip * 0.5, 0, 0.0175);
    slat.add(face);
    fpGroup.add(slat);
    fpDisposables.push(slatGeo, faceGeo, faceMat, tex);
  };
  makeArrowSlat('CABIN · PROJECTS & DESK', true, 1.07, 0.06);
  makeArrowSlat('TRAIL · WATCHTOWER & SKY', false, 0.85, -0.05);
  group.add(fpGroup);

  const rockMesh = new InstancedMesh(rockGeo, rockMat, dryRocks.length);
  rockMesh.castShadow = true;
  rockMesh.receiveShadow = true;
  const mat4 = new Matrix4();
  const sVec = new Vector3();
  const pVec = new Vector3();
  for (let i = 0; i < dryRocks.length; i++) {
    const r = dryRocks[i]!;
    pVec.set(r.x, getGroundHeight(r.x, r.z) - 0.16, r.z);
    sVec.set(r.sx, r.sy, r.sz);
    mat4.compose(pVec, r.rot, sVec);
    rockMesh.setMatrixAt(i, mat4);
  }
  rockMesh.instanceMatrix.needsUpdate = true;
  group.add(rockMesh);

  // Flat irregular dark-slate slabs embedded cleanly into terrain with soft damp sheen (no chrome bevel glare!)
  const slabGeo = new CylinderGeometry(0.56, 0.62, 0.42, 14, 2);
  {
    const sp = slabGeo.attributes.position!;
    for (let i = 0; i < sp.count; i++) {
      const vx = sp.getX(i);
      const vy = sp.getY(i);
      const vz = sp.getZ(i);
      const ang = Math.atan2(vz, vx);
      const edgeJit = 0.9 + 0.1 * Math.sin(ang * 3.0 + 0.6) + 0.06 * Math.cos(ang * 5.0);
      const topWave = vy > 0.1 ? Math.sin(vx * 6.5) * Math.cos(vz * 5.5) * 0.016 : 0;
      sp.setXYZ(i, vx * edgeJit, vy + topWave, vz * edgeJit);
    }
    slabGeo.computeVertexNormals();
    ensureAoUv(slabGeo);
  }
  // Wet slate stepping stones (Lagarde wet-stone physics: patchy fractured slate wet sheen + matte vertical rims)
  const wetStoneMat = new MeshStandardMaterial({
    color: '#202731',
    roughness: 0.36,
    metalness: 0.05,
    envMapIntensity: 1.05,
  });
  wetStoneMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vStoneNormal;\nvarying vec3 vStoneWorld;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvStoneNormal = normalize(normal);\nvStoneWorld = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;'
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vStoneNormal;\nvarying vec3 vStoneWorld;')
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
        #include <map_fragment>
        float topMask = smoothstep(0.32, 0.85, vStoneNormal.y);
        float broad = sin(vStoneWorld.x * 5.8 + vStoneWorld.z * 4.9) * cos(vStoneWorld.x * 3.1 - vStoneWorld.z * 6.4) * 0.5 + 0.5;
        float grain = sin(vStoneWorld.x * 29.0 + vStoneWorld.z * 23.0) * sin(vStoneWorld.z * 37.0 - vStoneWorld.x * 19.0) * 0.5 + 0.5;
        float patchWet = smoothstep(0.28, 0.78, broad * 0.72 + grain * 0.28);
        // Lagarde non-linear porous darkening across patchy standing-water pockets on slate tops
        vec3 wetTop = pow(max(diffuseColor.rgb, vec3(0.0001)), vec3(1.24)) * mix(0.76, 0.40, patchWet);
        diffuseColor.rgb = mix(diffuseColor.rgb, wetTop, topMask);
        // Subtle blue-silver moonlight glint sparkle on wet fractured ridges facing the sky
        diffuseColor.rgb += vec3(0.055, 0.075, 0.105) * patchWet * smoothstep(0.55, 0.92, grain) * topMask * 0.75;
        `
      )
      .replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `
        #include <roughnessmap_fragment>
        float rTop = smoothstep(0.32, 0.85, vStoneNormal.y);
        float rBroad = sin(vStoneWorld.x * 5.8 + vStoneWorld.z * 4.9) * cos(vStoneWorld.x * 3.1 - vStoneWorld.z * 6.4) * 0.5 + 0.5;
        float rGrain = sin(vStoneWorld.x * 29.0 + vStoneWorld.z * 23.0) * sin(vStoneWorld.z * 37.0 - vStoneWorld.x * 19.0) * 0.5 + 0.5;
        float rPatch = smoothstep(0.28, 0.78, rBroad * 0.72 + rGrain * 0.28);
        roughnessFactor = mix(0.74, mix(0.46, 0.09, rPatch), rTop);
        `
      );
  };
  wetStoneMat.customProgramCacheKey = () => 'wet-slate-stones-v3-lagarde-patchy';
  applyHeightFog(wetStoneMat, 8.2);
  const stepStoneMesh = new InstancedMesh(slabGeo, wetStoneMat, stepStones.length);
  stepStoneMesh.castShadow = false;
  stepStoneMesh.receiveShadow = true;
  for (let i = 0; i < stepStones.length; i++) {
    const r = stepStones[i]!;
    // Height = 0.42 * 0.14 = 0.0588m (half = 0.0294m) -> center at -0.010 embeds minY at terrainY - 0.039m!
    pVec.set(r.x, getGroundHeight(r.x, r.z) - 0.01, r.z);
    sVec.set(r.sx, r.sy, r.sz);
    mat4.compose(pVec, r.rot, sVec);
    stepStoneMesh.setMatrixAt(i, mat4);
  }
  stepStoneMesh.instanceMatrix.needsUpdate = true;
  group.add(stepStoneMesh);

  // Fallen mossy log replaced in Phase 3 by real scanned dead_tree_trunk.glb assets in cabin.ts.
  // Also swap the nearest 14 ring-1 pines with artist hero_pine.glb (darkened midnight foliage, InstancedMesh!).
  const heroPineGroup = new Group();
  heroPineGroup.name = 'hero-pine-ring1';
  group.add(heroPineGroup);

  const loadHeroPines = async () => {
    try {
      const [{ GLTFLoader }, { MeshoptDecoder }] = await Promise.all([
        import('three/examples/jsm/loaders/GLTFLoader.js'),
        import('three/examples/jsm/libs/meshopt_decoder.module.js'),
      ]);
      const loader = new GLTFLoader();
      loader.setMeshoptDecoder(MeshoptDecoder);
      const gltf = await loader.loadAsync('./models/hero_pine.glb');
      const root = gltf.scene;
      root.updateMatrixWorld(true);

      const swapCount = Math.min(14, nearTrees.length);
      const zeroMat = new Matrix4().makeScale(0, 0, 0);
      const savedTransforms: Array<{ pos: Vector3; quat: Quaternion; scale: Vector3 }> = [];
      for (let i = 0; i < swapCount; i++) {
        const t = nearTrees[i]!;
        const y = getGroundHeight(t.x, t.z) - 0.14;
        savedTransforms.push({
          pos: new Vector3(t.x, y, t.z),
          quat: new Quaternion().setFromEuler(dummy.rotation.set(0, t.rotY, 0)),
          scale: new Vector3(t.scale * 0.92, t.scale * 0.98, t.scale * 0.92),
        });
        // Collapse replaced procedural slot cleanly to zero so zero overlapping double-trees render!
        trunkMesh.setMatrixAt(i, zeroMat);
        foliageMesh.setMatrixAt(i, zeroMat);
      }
      trunkMesh.instanceMatrix.needsUpdate = true;
      foliageMesh.instanceMatrix.needsUpdate = true;

      const tmpM = new Matrix4();
      const comb = new Matrix4();
      const leafTint = new Color('#1d2e24');
      root.traverse((child) => {
        const src = child as import('three').Mesh;
        if (!src.isMesh) return;
        const rawMat = (Array.isArray(src.material) ? src.material[0] : src.material) as MeshStandardMaterial;
        const mat = rawMat.clone();
        if ((mat.name || '').toLowerCase().includes('leav')) {
          mat.color.copy(leafTint).multiplyScalar(1.35);
          mat.alphaTest = 0.42;
          mat.alphaToCoverage = true;
          mat.transparent = false;
          mat.depthWrite = true;
          mat.side = DoubleSide;
          mat.roughness = 0.9;
        } else {
          mat.color.multiplyScalar(0.68);
        }
        applyHeightFog(mat, 9.5);
        const inst = new InstancedMesh(src.geometry, mat, swapCount);
        const isLeaf = (mat.name || '').toLowerCase().includes('leav');
        inst.castShadow = !isLeaf;
        inst.receiveShadow = true;
        for (let i = 0; i < swapCount; i++) {
          const st = savedTransforms[i]!;
          tmpM.compose(st.pos, st.quat, st.scale);
          comb.copy(tmpM).multiply(src.matrixWorld);
          inst.setMatrixAt(i, comb);
        }
        inst.instanceMatrix.needsUpdate = true;
        heroPineGroup.add(inst);
      });
    } catch (err) {
      console.warn('[forest] hero_pine.glb load skipped; keeping procedural Douglas-firs.', err);
    }
  };

  const ready = Promise.all([barkPbr.ready, rockPbr.ready, loadHeroPines()]).then(() => {
    if (rockMat.normalMap) {
      wetStoneMat.normalMap = rockMat.normalMap;
      wetStoneMat.normalScale.set(0.75, 0.75);
      wetStoneMat.needsUpdate = true;
    }
  });

  const setQuality = (cfg: QualityTierConfig) => {
    const keepTotal = Math.max(heroCount + 18, Math.round(trees.length * cfg.treeRatio));
    const keepNear = Math.min(nearTrees.length, keepTotal);
    const keepFar = Math.max(0, Math.min(farTrees.length, keepTotal - keepNear));
    trunkMesh.count = keepNear;
    foliageMesh.count = keepNear;
    farTrunkMesh.count = keepFar;
    farFoliageMesh.count = keepFar;
    const keepFerns = 0;
    ferns.count = keepFerns;
    trunkMesh.castShadow = cfg.shadowMapEnabled;
    foliageMesh.castShadow = cfg.shadowMapEnabled;
    rockMesh.castShadow = cfg.shadowMapEnabled;
  };

  const update = (time: number) => {
    windUniform.value = time;
  };

  const dispose = () => {
    trunkGeo.dispose();
    farTrunkGeo.dispose();
    barkPbr.dispose();
    foliageGeo.dispose();
    farFoliageGeo.dispose();
    foliageMat.dispose();
    fernGeo.dispose();
    fernMat.dispose();
    rockGeo.dispose();
    slabGeo.dispose();
    rockPbr.dispose();
    wetStoneMat.dispose();
    overhangGeo.dispose();
    for (const d of fpDisposables) d.dispose();
  };

  return { group, ready, setQuality, update, dispose };
}
