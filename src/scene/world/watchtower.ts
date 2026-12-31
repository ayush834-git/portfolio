import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DodecahedronGeometry,
  Group,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PointLight,
  Points,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  Vector3,
} from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { createPbrMaterial } from '../loaders/pbrMaterial.ts';
import { applyHeightFog } from './heightFog.ts';
import { getGroundHeight } from './terrain.ts';

/** Shared world anchor for the single weathered watchtower on the SE ridge (100% out of 01 Approach frustum!). */
export const WATCHTOWER_WORLD_X = 25.0;
export const WATCHTOWER_WORLD_Z = 19.5;
export const WATCHTOWER_CABIN_TARGET_X = 1.2;
export const WATCHTOWER_CABIN_TARGET_Z = 3.0;
export const WATCHTOWER_ROT_Y = Math.atan2(
  WATCHTOWER_CABIN_TARGET_X - WATCHTOWER_WORLD_X,
  WATCHTOWER_CABIN_TARGET_Z - WATCHTOWER_WORLD_Z
);

/** Local coordinates matching blender/scripts/build_watchtower_v5.py (Three.js Y-up). */
export const WATCHTOWER_LOCAL = {
  totalHeight: 12.9,
  deckY: 7.984,
  stairCenterX: -0.041,
  stairWidth: 1.48,
  stairBase: [0.0, 0.0, 14.024] as const,
  stairTop: [-0.041, 7.984, 4.842] as const,
  lanternPos: [-0.041, 10.12, 2.52] as const,
  balconyFrontEdgeZ: 4.842,
} as const;

export function getWatchtowerBaseY(): number {
  return getGroundHeight(WATCHTOWER_WORLD_X, WATCHTOWER_WORLD_Z) - 0.14;
}

/** Converts a local watchtower point (lx, ly, lz) into exact world-space coordinates. */
export function watchtowerLocalToWorld(lx: number, ly: number, lz: number, out = new Vector3()): Vector3 {
  const c = Math.cos(WATCHTOWER_ROT_Y);
  const s = Math.sin(WATCHTOWER_ROT_Y);
  const wx = WATCHTOWER_WORLD_X + lx * c + lz * s;
  const wz = WATCHTOWER_WORLD_Z - lx * s + lz * c;
  const wy = getWatchtowerBaseY() + ly;
  return out.set(wx, wy, wz);
}

/** Inverse transform: world (wx, wy, wz) -> watchtower local coordinates. */
function worldToWatchtowerLocal(wx: number, wy: number, wz: number): [number, number, number] {
  const dx = wx - WATCHTOWER_WORLD_X;
  const dz = wz - WATCHTOWER_WORLD_Z;
  const c = Math.cos(WATCHTOWER_ROT_Y);
  const s = Math.sin(WATCHTOWER_ROT_Y);
  return [dx * c - dz * s, wy - getWatchtowerBaseY(), dx * s + dz * c];
}

export interface WatchtowerRig {
  group: Group;
  setLightsActive: (active: boolean) => void;
  ready: Promise<void>;
  startBackgroundLoad: () => Promise<void>;
  dispose: () => void;
}

export function buildWatchtower(): WatchtowerRig {
  const group = new Group();
  group.name = 'hero-watchtower-rig';
  group.visible = false;
  const baseY = getWatchtowerBaseY();
  group.position.set(WATCHTOWER_WORLD_X, baseY, WATCHTOWER_WORLD_Z);
  group.rotation.y = WATCHTOWER_ROT_Y;

  // Damp, tar-darkened old-ship-hull espresso-umber timber (matches moody Pacific NW night forest vibe!)
  const cedarPbr = createPbrMaterial({
    slug: 'weathered_brown_planks',
    basePath: './textures',
    repeat: [1, 1],
    anisotropy: 12,
    roughness: 0.90,
    metalness: 0.02,
    aoMapIntensity: 1.3,
    normalScale: 2.15,
    fallbackColor: '#1b140f',
  });
  cedarPbr.material.color.set('#140f0c');
  cedarPbr.material.envMapIntensity = 0.25;
  // Rotate plank seams 90° so wood grain runs LENGTHWISE down every timber post, girt, stringer & X-brace
  void cedarPbr.ready.then(() => {
    for (const tex of [cedarPbr.material.map, cedarPbr.material.normalMap, cedarPbr.material.roughnessMap]) {
      if (!tex) continue;
      tex.center.set(0.5, 0.5);
      tex.rotation = Math.PI / 2;
      tex.needsUpdate = true;
    }
    cedarPbr.material.needsUpdate = true;
  });
  applyHeightFog(cedarPbr.material, 9.2);

  // Dark mossy dock-stone pier footings & lightning rod
  const concretePbr = createPbrMaterial({
    slug: 'rock_wall_02',
    basePath: './textures',
    repeat: [1, 1],
    anisotropy: 8,
    roughness: 0.94,
    metalness: 0.02,
    normalScale: 1.35,
    fallbackColor: '#262925',
  });
  concretePbr.material.color.set('#262a25');
  concretePbr.material.envMapIntensity = 0.26;
  applyHeightFog(concretePbr.material, 9.2);

  // Dark recessed lookout cab glass catching cool moonlight sheen
  const cabGlassMat = new MeshStandardMaterial({
    color: '#101824',
    emissive: new Color('#362110'),
    emissiveIntensity: 0.06,
    roughness: 0.14,
    metalness: 0.32,
    envMapIntensity: 0.95,
  });
  applyHeightFog(cabGlassMat, 9.2);

  // ── Grounding Rocks & Wet Woodland Trail (cabin/campfire -> watchtower stair base!) ──
  const cobbleGeo = new DodecahedronGeometry(0.28, 1);
  const cp = cobbleGeo.attributes.position as BufferAttribute;
  for (let i = 0; i < cp.count; i++) {
    const x = cp.getX(i);
    const y = cp.getY(i);
    const z = cp.getZ(i);
    const n = 0.86 + 0.22 * Math.sin(x * 11.3 + z * 9.7) * Math.cos(y * 13.1 - x * 6.4);
    cp.setXYZ(i, x * n * 1.15, y * n * 0.65, z * n);
  }
  cobbleGeo.computeVertexNormals();
  const cobbleMat = new MeshStandardMaterial({
    color: '#343b35',
    roughness: 0.64,
    metalness: 0.05,
    envMapIntensity: 0.45,
  });
  applyHeightFog(cobbleMat, 9.2);

  const rockSpots: Array<[number, number, number, number]> = [
    // Around all 4 heavy timber pier footings
    [-3.7, -0.05, 3.6, 1.3], [-2.7, -0.08, 3.8, 0.9], [-3.8, -0.06, 2.7, 1.0],
    [3.7, -0.05, 3.6, 1.2], [2.6, -0.08, 3.8, 0.95], [3.8, -0.06, 2.7, 1.1],
    [-3.7, -0.05, -3.6, 1.3], [-2.6, -0.08, -3.8, 1.0],
    [3.7, -0.05, -3.6, 1.25], [2.7, -0.08, -3.8, 0.9],
    // Flanking stair landing slab & mid-span footing posts
    [-1.45, -0.05, 14.2, 1.1], [1.45, -0.06, 14.1, 1.05], [-1.85, -0.08, 13.3, 0.85], [1.78, -0.08, 13.4, 0.8],
    [-1.35, -0.06, 9.4, 0.95], [1.25, -0.06, 9.5, 0.9],
  ];
  // Add small mossy river cobbles edging both flanks of the winding trail (4.8, 7.2) -> (9.2, 9.2) -> (13.1, 11.4)
  const sampleTrailPt = (u: number): [number, number] => {
    const p0x = 4.9, p0z = 7.25;
    const p1x = 9.2, p1z = 9.2;
    const p2x = 13.25, p2z = 11.42;
    const inv = 1 - u;
    return [
      inv * inv * p0x + 2 * inv * u * p1x + u * u * p2x,
      inv * inv * p0z + 2 * inv * u * p1z + u * u * p2z,
    ];
  };
  for (let i = 0; i < 24; i++) {
    const u = i / 23;
    const [tx, tz] = sampleTrailPt(u);
    const [nx, nz] = sampleTrailPt(Math.min(1, u + 0.02));
    const txDir = nx - tx;
    const tzDir = nz - tz;
    const len = Math.hypot(txDir, tzDir) || 1;
    const px = -tzDir / len;
    const pz = txDir / len;
    const side = i % 2 === 0 ? -1 : 1;
    const off = 0.62 + ((i * 37) % 10) * 0.028;
    const wx = tx + px * side * off;
    const wz = tz + pz * side * off;
    const wy = getGroundHeight(wx, wz) - 0.03;
    const [lx, ly, lz] = worldToWatchtowerLocal(wx, wy, wz);
    rockSpots.push([lx, ly, lz, 0.34 + ((i * 19) % 7) * 0.05]);
  }

  const cobbleInst = new InstancedMesh(cobbleGeo, cobbleMat, rockSpots.length);
  cobbleInst.name = 'watchtower-base-rocks-and-trail-edge';
  const dummy = new Object3D();
  for (let i = 0; i < rockSpots.length; i++) {
    const [rx, ry, rz, sc] = rockSpots[i]!;
    dummy.position.set(rx, ry, rz);
    dummy.rotation.set(i * 0.21, i * 1.4, i * 0.13);
    dummy.scale.set(sc * 1.12, sc * 0.72, sc);
    dummy.updateMatrix();
    cobbleInst.setMatrixAt(i, dummy.matrix);
  }
  cobbleInst.instanceMatrix.needsUpdate = true;
  cobbleInst.receiveShadow = true;
  group.add(cobbleInst);

  // 14 wet dark-slate stepping stones forming the physical trail from campfire clearing -> watchtower stairs (1 draw call!)
  const slateGeo = new DodecahedronGeometry(0.36, 1);
  const sp = slateGeo.attributes.position as BufferAttribute;
  for (let i = 0; i < sp.count; i++) {
    const x = sp.getX(i);
    const y = sp.getY(i);
    const z = sp.getZ(i);
    const warp = 0.9 + 0.18 * Math.sin(x * 7.5 + z * 9.2);
    sp.setXYZ(i, x * warp * 1.12, Math.max(-0.08, Math.min(0.055, y * 0.28)), z * warp * 0.88);
  }
  slateGeo.computeVertexNormals();
  const slateMat = new MeshStandardMaterial({
    color: '#343a42',
    roughness: 0.34,
    metalness: 0.08,
    envMapIntensity: 1.05,
  });
  void concretePbr.ready.then(() => {
    if (concretePbr.material.normalMap) {
      slateMat.normalMap = concretePbr.material.normalMap;
      slateMat.needsUpdate = true;
    }
  });
  applyHeightFog(slateMat, 9.2);
  const stoneCount = 13;
  const trailStones = new InstancedMesh(slateGeo, slateMat, stoneCount);
  trailStones.name = 'woodland-trail-stepping-stones';
  for (let i = 0; i < stoneCount; i++) {
    const u = i / (stoneCount - 1);
    const [tx, tz] = sampleTrailPt(u);
    const jitter = (i % 2 === 0 ? -1 : 1) * 0.11;
    const wx = tx + jitter * 0.55;
    const wz = tz - jitter * 0.82;
    const wy = getGroundHeight(wx, wz) + 0.015;
    const [lx, ly, lz] = worldToWatchtowerLocal(wx, wy, wz);
    dummy.position.set(lx, ly, lz);
    dummy.rotation.set(0.02 * (i % 3 - 1), i * 0.85, 0);
    const sc = 0.88 + ((i * 13) % 5) * 0.08;
    dummy.scale.set(sc * 1.08, 1.0, sc * 0.92);
    dummy.updateMatrix();
    trailStones.setMatrixAt(i, dummy.matrix);
  }
  trailStones.instanceMatrix.needsUpdate = true;
  trailStones.receiveShadow = true;
  group.add(trailStones);

  // 2 dark-timber trail guide bollards (campfire trailhead & watchtower stair foot) with soft amber lantern cores (0 PointLights!)
  const bollardTimberMat = new MeshStandardMaterial({ color: '#2b2018', roughness: 0.92, metalness: 0.02 });
  const bollardGlowMat = new MeshBasicMaterial({ color: new Color(2.2, 1.2, 0.36) });
  applyHeightFog(bollardTimberMat, 9.2);
  const bollardCoords: Array<[number, number]> = [
    [5.65, 7.85],
    [12.45, 12.15],
  ];
  const bollardGeos: BufferGeometry[] = [];
  const postGeo = new BoxGeometry(0.11, 0.68, 0.11);
  const capGeo = new BoxGeometry(0.17, 0.05, 0.17);
  const glassGeo = new BoxGeometry(0.085, 0.12, 0.085);
  bollardGeos.push(postGeo, capGeo, glassGeo);
  for (const [bx, bz] of bollardCoords) {
    const by = getGroundHeight(bx, bz) - 0.04;
    const [lx, ly, lz] = worldToWatchtowerLocal(bx, by, bz);
    const bGrp = new Group();
    bGrp.position.set(lx, ly, lz);
    const post = new Mesh(postGeo, bollardTimberMat);
    post.position.y = 0.34;
    const lanternCore = new Mesh(glassGeo, bollardGlowMat);
    lanternCore.position.y = 0.60;
    const cap = new Mesh(capGeo, bollardTimberMat);
    cap.position.y = 0.68;
    bGrp.add(post, lanternCore, cap);
    group.add(bGrp);
  }

  // Soft circular golden trail-guide fireflies hovering gently along the cabin -> watchtower footpath (ref_28s/30s!)
  const trailFlyCount = 12;
  const flyPos = new Float32Array(trailFlyCount * 3);
  for (let i = 0; i < trailFlyCount; i++) {
    const u = i / (trailFlyCount - 1);
    const [tx, tz] = sampleTrailPt(u);
    const side = (i % 2 === 0 ? -1 : 1) * (0.45 + (i % 3) * 0.25);
    const wx = tx + side * 0.5;
    const wz = tz - side * 0.7;
    const wy = getGroundHeight(wx, wz) + 0.85 + (i % 4) * 0.36;
    const [lx, ly, lz] = worldToWatchtowerLocal(wx, wy, wz);
    flyPos[i * 3] = lx;
    flyPos[i * 3 + 1] = ly;
    flyPos[i * 3 + 2] = lz;
  }
  const flyGeo = new BufferGeometry();
  flyGeo.setAttribute('position', new BufferAttribute(flyPos, 3));
  const flyMat = new ShaderMaterial({
    precision: 'highp',
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp(24.0 / max(1.0, -mv.z), 2.5, 6.5);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        float a = smoothstep(0.5, 0.04, d);
        gl_FragColor = vec4(vec3(1.15, 0.85, 0.32) * a, a * 0.85);
      }
    `,
  });
  const trailFlies = new Points(flyGeo, flyMat);
  trailFlies.name = 'woodland-trail-fireflies';
  group.add(trailFlies);

  let lightMapTex: Texture | null = null;
  const texLoader = new TextureLoader();

  // Warm 2400K brass lookout lantern hanging beneath the cab front overhang
  const [lx, ly, lz] = WATCHTOWER_LOCAL.lanternPos;
  const lanternGrp = new Group();
  lanternGrp.name = 'watchtower-lookout-lantern';
  lanternGrp.position.set(lx, ly, lz);

  const brassMat = new MeshStandardMaterial({ color: '#5c4424', metalness: 0.85, roughness: 0.42 });
  const glowGlassMat = new MeshBasicMaterial({ color: new Color(2.1, 1.15, 0.42) });
  const rod = new Mesh(new CylinderGeometry(0.02, 0.02, 0.52, 6), brassMat);
  rod.position.y = 0.32;
  const cap = new Mesh(new CylinderGeometry(0.055, 0.17, 0.10, 8), brassMat);
  cap.position.y = 0.08;
  const basePlate = new Mesh(new CylinderGeometry(0.13, 0.15, 0.05, 8), brassMat);
  basePlate.position.y = -0.19;
  const bulb = new Mesh(new SphereGeometry(0.085, 10, 10), glowGlassMat);
  bulb.position.y = -0.05;
  lanternGrp.add(rod, cap, basePlate, bulb);

  // Restrained warm amber PointLight bathing dark ship-timber balcony & upper steps without washing out night mood
  const lanternLight = new PointLight(0xff8e2c, 12.0, 10.5, 1.6);
  lanternLight.position.set(0, -0.18, 0.16);
  lanternLight.castShadow = false;
  lanternLight.visible = false;
  lanternGrp.add(lanternLight);
  group.add(lanternGrp);

  // Subtle cool-silver moonlight rim grazing dark tarred X-bracing & wet stair treads
  const stairMoonRim = new PointLight(0x6e96cf, 10.5, 22, 1.5);
  stairMoonRim.position.set(-4.2, 7.6, 13.0);
  stairMoonRim.castShadow = false;
  stairMoonRim.visible = false;
  group.add(stairMoonRim);

  const setLightsActive = (active: boolean) => {
    lanternLight.visible = active;
    stairMoonRim.visible = active;
  };

  const ready = Promise.resolve();
  let bgLoadPromise: Promise<void> | null = null;
  const startBackgroundLoad = (): Promise<void> => {
    if (bgLoadPromise) return bgLoadPromise;
    const lightMapReady = new Promise<void>((resolve) => {
      texLoader.load(
        './textures/baked_watchtower_ao_2k.webp',
        (tex) => {
          tex.colorSpace = SRGBColorSpace;
          tex.flipY = false;
          tex.channel = 1;
          tex.needsUpdate = true;
          lightMapTex = tex;
          cedarPbr.material.lightMap = tex;
          cedarPbr.material.lightMapIntensity = 0.56;
          cedarPbr.material.needsUpdate = true;
          concretePbr.material.lightMap = tex;
          concretePbr.material.lightMapIntensity = 0.52;
          concretePbr.material.needsUpdate = true;
          resolve();
        },
        undefined,
        () => resolve()
      );
    });
    const gltfLoader = new GLTFLoader();
    gltfLoader.setMeshoptDecoder(MeshoptDecoder);
    const glbReady = gltfLoader
      .loadAsync('./models/hero_watchtower.glb')
      .then((gltf) => {
        const root = gltf.scene;
        root.name = 'hero-watchtower-glb';
        root.traverse((obj) => {
          const mesh = obj as Mesh;
          if (!mesh.isMesh) return;
          const mName = Array.isArray(mesh.material) ? mesh.material[0]?.name ?? '' : mesh.material?.name ?? '';
          if (mName === 'wt_concrete') {
            mesh.material = concretePbr.material;
          } else if (mName === 'wt_glass') {
            mesh.material = cabGlassMat;
          } else {
            mesh.material = cedarPbr.material;
          }
          mesh.castShadow = false;
          mesh.receiveShadow = true;
        });
        group.add(root);
      })
      .catch((err) => {
        console.warn('[watchtower] Failed to load hero_watchtower.glb:', err);
      });
    bgLoadPromise = Promise.all([cedarPbr.ready, concretePbr.ready, lightMapReady, glbReady]).then(() => undefined);
    return bgLoadPromise;
  };

  const dispose = () => {
    cedarPbr.dispose();
    concretePbr.dispose();
    cabGlassMat.dispose();
    cobbleGeo.dispose();
    cobbleMat.dispose();
    slateGeo.dispose();
    slateMat.dispose();
    bollardTimberMat.dispose();
    bollardGlowMat.dispose();
    for (const g of bollardGeos) g.dispose();
    flyGeo.dispose();
    flyMat.dispose();
    lightMapTex?.dispose();
    brassMat.dispose();
    glowGlassMat.dispose();
    rod.geometry.dispose();
    cap.geometry.dispose();
    basePlate.geometry.dispose();
    bulb.geometry.dispose();
  };

  return { group, setLightsActive, ready, startBackgroundLoad, dispose };
}
