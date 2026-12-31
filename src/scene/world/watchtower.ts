import {
  BufferAttribute,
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

  // Weathered dark Pacific NW cedar matching cabin_shell_uv1.glb (cool slate-brown night tone, zero bright orange!)
  const cedarPbr = createPbrMaterial({
    slug: 'weathered_brown_planks',
    basePath: './textures',
    repeat: [1, 1],
    anisotropy: 12,
    roughness: 0.96,
    metalness: 0.0,
    aoMapIntensity: 1.18,
    normalScale: 1.35,
    fallbackColor: '#453c34',
  });
  cedarPbr.material.color.set('#584f46');
  cedarPbr.material.envMapIntensity = 0.52;
  // Rotate plank seams 90° so grain runs LENGTHWISE down every timber post, stringer & X-brace (zero cross-stripes!)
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

  // Mossy rough concrete/slate pier footings & lightning rod
  const concretePbr = createPbrMaterial({
    slug: 'rock_wall_02',
    basePath: './textures',
    repeat: [1, 1],
    anisotropy: 8,
    roughness: 0.94,
    metalness: 0.02,
    normalScale: 1.25,
    fallbackColor: '#3f433e',
  });
  concretePbr.material.color.set('#5c635c');
  concretePbr.material.envMapIntensity = 0.45;
  applyHeightFog(concretePbr.material, 9.2);

  // Dark recessed lookout cab glass catching subtle moonlight glint
  const cabGlassMat = new MeshStandardMaterial({
    color: '#182434',
    emissive: new Color('#3a2514'),
    emissiveIntensity: 0.08,
    roughness: 0.14,
    metalness: 0.28,
    envMapIntensity: 1.15,
  });
  applyHeightFog(cabGlassMat, 9.2);

  // 1-draw-call mossy boulders/cobbles grounding the 4 corner piers & stair base into the ridge (ref_32s!)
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
    color: '#4a5248',
    roughness: 0.72,
    metalness: 0.04,
    envMapIntensity: 0.58,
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
  const cobbleInst = new InstancedMesh(cobbleGeo, cobbleMat, rockSpots.length);
  cobbleInst.name = 'watchtower-base-rocks';
  const dummy = new Object3D();
  for (let i = 0; i < rockSpots.length; i++) {
    const [rx, ry, rz, sc] = rockSpots[i]!;
    dummy.position.set(rx, ry, rz);
    dummy.rotation.set(i * 0.21, i * 1.4, i * 0.13);
    dummy.scale.set(sc * 1.1, sc * 0.78, sc);
    dummy.updateMatrix();
    cobbleInst.setMatrixAt(i, dummy.matrix);
  }
  cobbleInst.instanceMatrix.needsUpdate = true;
  cobbleInst.receiveShadow = true;
  group.add(cobbleInst);

  let lightMapTex: Texture | null = null;
  const texLoader = new TextureLoader();

  // Warm 2500K brass lookout lantern hanging beneath the cab front overhang
  const [lx, ly, lz] = WATCHTOWER_LOCAL.lanternPos;
  const lanternGrp = new Group();
  lanternGrp.name = 'watchtower-lookout-lantern';
  lanternGrp.position.set(lx, ly, lz);

  const brassMat = new MeshStandardMaterial({ color: '#7a5b32', metalness: 0.85, roughness: 0.36 });
  const glowGlassMat = new MeshBasicMaterial({ color: new Color(2.2, 1.28, 0.48) });
  const rod = new Mesh(new CylinderGeometry(0.02, 0.02, 0.52, 6), brassMat);
  rod.position.y = 0.32;
  const cap = new Mesh(new CylinderGeometry(0.055, 0.17, 0.10, 8), brassMat);
  cap.position.y = 0.08;
  const basePlate = new Mesh(new CylinderGeometry(0.13, 0.15, 0.05, 8), brassMat);
  basePlate.position.y = -0.19;
  const bulb = new Mesh(new SphereGeometry(0.085, 10, 10), glowGlassMat);
  bulb.position.y = -0.05;
  lanternGrp.add(rod, cap, basePlate, bulb);

  // Warm amber PointLight illuminating cab balcony, front railing & top treads (off until Act 5 trail!)
  const lanternLight = new PointLight(0xffa044, 18, 12.5, 1.55);
  lanternLight.position.set(0, -0.18, 0.16);
  lanternLight.castShadow = false;
  lanternLight.visible = false;
  lanternGrp.add(lanternLight);
  group.add(lanternGrp);

  // Subtle cool-silver moonlight rim grazing the X-bracing & angled wooden stair treads
  const stairMoonRim = new PointLight(0x8cb8f5, 18, 22, 1.45);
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
          cedarPbr.material.lightMapIntensity = 1.05;
          cedarPbr.material.needsUpdate = true;
          concretePbr.material.lightMap = tex;
          concretePbr.material.lightMapIntensity = 0.9;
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
