import {
  BufferGeometry,
  Color,
  CylinderGeometry,
  DodecahedronGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  Vector3,
} from 'three';
import { sampleRailPose } from '../cameraMath.ts';
import { createPbrMaterial, ensureAoUv } from '../loaders/pbrMaterial.ts';
import type { QualityTierConfig } from '../qualityTier.ts';
import type { ProceduralTextureLibrary } from '../textures.ts';
import { getGroundHeight, getTrailCenterX } from './terrain.ts';
import { applyHeightFog } from './heightFog.ts';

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
  maxAnisotropy = 8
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
    [6.9, 16.4, 1.24],    // Act I right foreground framing trunk
    [-11.6, 11.4, 1.14],  // Act II left wing
    [18.2, 10.6, 1.12],   // Act III outer-right framing trunk (leaves cabin side clear!)
    [6.4, -10.2, 1.28],   // Behind chimney right anchor (clear of Act IV crane ray)
    [-8.8, -4.8, 1.16],   // Behind cabin left silhouette
    [2.8, -14.2, 1.32],   // Tall backdrop framing roof peak
    [-12.8, 3.6, 1.1],
    [18.6, -2.8, 1.18],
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

  // Organic vertex-shader wind sway (higher boughs drift gently, base stays rooted)
  foliageMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWindTime;')
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        float hMask = smoothstep(2.6, 15.0, transformed.y);
        float sway = sin(uWindTime * 0.95 + instanceMatrix[3][0] * 0.35 + instanceMatrix[3][2] * 0.25 + transformed.y * 0.3) * 0.19 * hMask;
        transformed.x += sway;
        transformed.z += sway * 0.55;
        `
      );
  };
  foliageMat.customProgramCacheKey = () => 'forest-foliage-sway-v1';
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
    { pos: [-4.55, 3.12, 11.7], rot: [0.58, -0.35, -0.34], s: 1.05 },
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

  // Sword ferns clustering along trail edges & cabin plinth
  const fernGeo = buildFernClumpGeometry();
  const fernMat = new MeshStandardMaterial({
    map: textures.fernFrond,
    alphaTest: 0.42,
    alphaToCoverage: true,
    side: DoubleSide,
    roughness: 0.82,
    metalness: 0.0,
  });
  fernMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWindTime;')
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        float fMask = smoothstep(0.05, 0.45, transformed.y);
        transformed.x += sin(uWindTime * 1.45 + instanceMatrix[3][0] * 0.8 + instanceMatrix[3][2] * 0.6) * 0.055 * fMask;
        `
      );
  };
  fernMat.customProgramCacheKey = () => 'forest-fern-sway-v1';
  applyHeightFog(fernMat, 9.5);

  const fernPositions: Array<{ x: number; z: number; s: number; rot: number }> = [];
  for (let i = 0; i < 200; i++) {
    let x = 0;
    let z = 0;
    if (i < 105) {
      // Dense mossy ferns framing wet stepping-stone path & porch clearing parallax
      z = 4.5 + rng() * 16.5;
      const pathX = -3.62 + (z - 4.5) * 0.115;
      const side = rng() > 0.42 ? -1 : 1;
      const spread = i < 55 ? 0.95 + rng() * 2.2 : 1.8 + rng() * 4.8;
      x = pathX + side * spread;
      // Leave campfire ring clear
      if (Math.hypot(x - 4.0, z - 6.7) < 1.55) continue;
    } else {
      const a = rng() * Math.PI * 2;
      const r = 4.8 + rng() * 19;
      x = Math.cos(a) * r;
      z = Math.sin(a) * r;
      if (Math.abs(x) < 4.9 && z > -3.6 && z < 4.35) continue;
      if (Math.hypot(x - 4.0, z - 6.7) < 1.65) continue;
    }
    fernPositions.push({ x, z, s: 0.68 + rng() * 0.78, rot: rng() * Math.PI * 2 });
  }
  const ferns = new InstancedMesh(fernGeo, fernMat, fernPositions.length);
  ferns.receiveShadow = true;
  for (let i = 0; i < fernPositions.length; i++) {
    const f = fernPositions[i]!;
    dummy.position.set(f.x, getGroundHeight(f.x, f.z) - 0.04, f.z);
    dummy.rotation.set(0, f.rot, 0);
    dummy.scale.setScalar(f.s);
    dummy.updateMatrix();
    ferns.setMatrixAt(i, dummy.matrix);
    // Deep moody midnight-pine greens (zero neon saturation!)
    color.setHSL(0.28 + rng() * 0.06, 0.28, 0.26 + rng() * 0.12);
    ferns.setColorAt(i, color);
  }
  ferns.instanceMatrix.needsUpdate = true;
  if (ferns.instanceColor) ferns.instanceColor.needsUpdate = true;
  group.add(ferns);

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
    [3.8, 5.4, 0.95, 0.52, 0.78],
    [-4.3, 6.2, 0.88, 0.45, 0.72],
    [2.9, 11.4, 1.05, 0.58, 0.84],
    [-3.1, 13.8, 0.78, 0.42, 0.7],
    [5.6, -2.5, 1.25, 0.65, 1.05],
    // Two dark mossy foreground framing boulders anchored at lower-left & lower-right of 01 Approach
    [-4.85, 11.55, 1.48, 0.82, 1.15],
    [1.82, 11.15, 1.38, 0.76, 1.12],
  ];
  for (const [x, z, sx, sy, sz] of fixedRocks) {
    const q = new Quaternion().setFromEuler(dummy.rotation.set(rng() * 0.3, rng() * Math.PI * 2, rng() * 0.3));
    rocks.push({ x, z, sx, sy, sz, rot: q });
  }
  // 14 flat wet dark-slate stepping stones curving right from porch stairs (-3.62, 4.55) to foreground (-2.42, 14.3)
  const stoneCount = 14;
  for (let i = 0; i < stoneCount; i++) {
    const u = i / (stoneCount - 1);
    const z = 4.55 + u * 9.75;
    const x = -3.62 + u * 1.2 + Math.sin(u * Math.PI * 1.6) * 0.34 + (i % 2 === 0 ? -0.09 : 0.09);
    const q = new Quaternion().setFromEuler(dummy.rotation.set((rng() - 0.5) * 0.04, rng() * Math.PI, (rng() - 0.5) * 0.04));
    rocks.push({ x, z, sx: 0.58 + rng() * 0.22, sy: 0.1, sz: 0.44 + rng() * 0.16, rot: q });
  }
  // Scatter additional woodland boulders
  for (let i = 0; i < 18; i++) {
    const a = rng() * Math.PI * 2;
    const r = 8.2 + rng() * 20;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (isTooCloseToCamera(x, z, 2.0)) continue;
    const q = new Quaternion().setFromEuler(dummy.rotation.set(rng() * 0.25, rng() * Math.PI * 2, rng() * 0.25));
    rocks.push({ x, z, sx: 0.7 + rng() * 1.1, sy: 0.36 + rng() * 0.5, sz: 0.65 + rng() * 0.9, rot: q });
  }

  const dryRocks = rocks.filter((r) => r.sy >= 0.2);
  const stepStones = rocks.filter((r) => r.sy < 0.2);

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

  // Flat irregular dark-slate slab geometry for wet rain-slicked stepping stones (matches ref_00s & ref_02s!)
  const slabGeo = new CylinderGeometry(0.68, 0.78, 0.36, 9, 2);
  {
    const sp = slabGeo.attributes.position!;
    for (let i = 0; i < sp.count; i++) {
      const vx = sp.getX(i);
      const vy = sp.getY(i);
      const vz = sp.getZ(i);
      const ang = Math.atan2(vz, vx);
      const edgeJit = 0.88 + 0.14 * Math.sin(ang * 3.0 + 0.6) + 0.08 * Math.cos(ang * 5.0);
      // Slight wet micro-ripple across top surface (catches broken moonlight specular glints!)
      const topWave = vy > 0.1 ? Math.sin(vx * 6.5) * Math.cos(vz * 5.5) * 0.022 : 0;
      sp.setXYZ(i, vx * edgeJit, vy + topWave, vz * edgeJit);
    }
    slabGeo.computeVertexNormals();
    ensureAoUv(slabGeo);
  }
  const wetStoneMat = new MeshStandardMaterial({
    color: '#2c3542',
    roughness: 0.16,
    metalness: 0.26,
    envMapIntensity: 2.25,
  });
  applyHeightFog(wetStoneMat, 8.2);
  const stepStoneMesh = new InstancedMesh(slabGeo, wetStoneMat, stepStones.length);
  stepStoneMesh.castShadow = false;
  stepStoneMesh.receiveShadow = true;
  for (let i = 0; i < stepStones.length; i++) {
    const r = stepStones[i]!;
    pVec.set(r.x, getGroundHeight(r.x, r.z) + 0.008, r.z);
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
    const keepFerns = Math.max(24, Math.round(fernPositions.length * cfg.treeRatio));
    ferns.count = Math.min(fernPositions.length, keepFerns);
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
  };

  return { group, ready, setQuality, update, dispose };
}
