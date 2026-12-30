import {
  Color,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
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

/** Local coordinates extracted from blender/watchtower_v47_report.json (Three.js Y-up). */
export const WATCHTOWER_LOCAL = {
  totalHeight: 14.5,
  deckY: 7.984,
  stairCenterX: -0.041,
  stairWidth: 1.48,
  stairBase: [0.0, 0.0, 14.024] as const,
  stairTop: [-0.041, 7.984, 4.842] as const,
  lanternPos: [-0.041, 10.07, 4.577] as const,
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
  // Stay hidden during Stage 1 blocking boot; Stage 2B mounts, compiles, and reveals it silently.
  group.visible = false;
  const baseY = getWatchtowerBaseY();
  group.position.set(WATCHTOWER_WORLD_X, baseY, WATCHTOWER_WORLD_Z);
  group.rotation.y = WATCHTOWER_ROT_Y;

  // Rich weathered dark-cedar PBR (Poly Haven weathered_brown_planks on UV0) + Cycles 1K AO/GI lightMap on UV1!
  const cedarPbr = createPbrMaterial({
    slug: 'weathered_brown_planks',
    basePath: './textures',
    repeat: [1, 1],
    anisotropy: 12,
    roughness: 1.0,
    metalness: 0.0,
    aoMapIntensity: 1.15,
    normalScale: 1.55,
    fallbackColor: '#7a5a42',
  });
  cedarPbr.material.color.set('#ad8766');
  cedarPbr.material.envMapIntensity = 0.72;
  applyHeightFog(cedarPbr.material, 9.2);

  let lightMapTex: Texture | null = null;
  const texLoader = new TextureLoader();

  // Warm 2500K brass lookout lantern hanging beneath the front gable overhang
  const [lx, ly, lz] = WATCHTOWER_LOCAL.lanternPos;
  const lanternGrp = new Group();
  lanternGrp.name = 'watchtower-lookout-lantern';
  lanternGrp.position.set(lx, ly, lz);

  const brassMat = new MeshStandardMaterial({ color: '#7a5b32', metalness: 0.85, roughness: 0.36 });
  const glowGlassMat = new MeshBasicMaterial({ color: new Color(2.4, 1.38, 0.52) });
  const rod = new Mesh(new CylinderGeometry(0.022, 0.022, 0.72, 6), brassMat);
  rod.position.y = 0.42;
  const cap = new Mesh(new CylinderGeometry(0.06, 0.19, 0.11, 8), brassMat);
  cap.position.y = 0.08;
  const basePlate = new Mesh(new CylinderGeometry(0.14, 0.16, 0.06, 8), brassMat);
  basePlate.position.y = -0.22;
  const bulb = new Mesh(new SphereGeometry(0.095, 10, 10), glowGlassMat);
  bulb.position.y = -0.06;
  lanternGrp.add(rod, cap, basePlate, bulb);

  // Local warm amber PointLight bathing top steps, deck planks & balustrade (off until Act 5 trail!)
  const lanternLight = new PointLight(0xffa44a, 24, 13.5, 1.5);
  lanternLight.position.set(0, -0.18, 0.08);
  lanternLight.castShadow = false;
  lanternLight.visible = false;
  lanternGrp.add(lanternLight);
  group.add(lanternGrp);

  // Crisp cool-silver moonlight rim grazing the angled wooden stair treads & X-braced rails (off until Act 5 trail!)
  const stairMoonRim = new PointLight(0x8cb8f5, 22, 22, 1.45);
  stairMoonRim.position.set(-3.8, 7.6, 12.6);
  stairMoonRim.castShadow = false;
  stairMoonRim.visible = false;
  group.add(stairMoonRim);

  const setLightsActive = (active: boolean) => {
    lanternLight.visible = active;
    stairMoonRim.visible = active;
  };

  // Stage 1: zero blocking watchtower GLB/AO download; Stage 2B calls startBackgroundLoad().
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
          cedarPbr.material.lightMapIntensity = 1.65;
          cedarPbr.material.needsUpdate = true;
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
          mesh.material = cedarPbr.material;
          mesh.castShadow = false;
          mesh.receiveShadow = true;
        });
        group.add(root);
      })
      .catch((err) => {
        console.warn('[watchtower] Failed to load hero_watchtower.glb:', err);
      });
    bgLoadPromise = Promise.all([cedarPbr.ready, lightMapReady, glbReady]).then(() => undefined);
    return bgLoadPromise;
  };

  const dispose = () => {
    cedarPbr.dispose();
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
