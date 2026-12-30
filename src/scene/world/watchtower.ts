import { Group, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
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

/** Local coordinates extracted from blender/watchtower_process_report.json (Three.js Y-up). */
export const WATCHTOWER_LOCAL = {
  totalHeight: 14.5,
  deckY: 7.984,
  stairCenterX: -0.041,
  stairWidth: 1.48,
  stairBase: [0.0, 0.0, 14.02] as const,
  stairTop: [-0.041, 7.984, 4.842] as const,
  balconyFrontEdgeZ: 4.95,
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
  ready: Promise<void>;
  dispose: () => void;
}

export function buildWatchtower(): WatchtowerRig {
  const group = new Group();
  group.name = 'hero-watchtower-rig';
  const baseY = getWatchtowerBaseY();
  group.position.set(WATCHTOWER_WORLD_X, baseY, WATCHTOWER_WORLD_Z);
  group.rotation.y = WATCHTOWER_ROT_Y;

  const matsToDispose: MeshStandardMaterial[] = [];

  const gltfLoader = new GLTFLoader();
  gltfLoader.setMeshoptDecoder(MeshoptDecoder);
  const ready = gltfLoader
    .loadAsync('./models/hero_watchtower.glb')
    .then((gltf) => {
      const root = gltf.scene;
      root.name = 'hero-watchtower-glb';
      root.traverse((obj) => {
        const mesh = obj as Mesh;
        if (!mesh.isMesh) return;
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          const sm = m as MeshStandardMaterial;
          if (!sm || matsToDispose.includes(sm)) continue;
          sm.roughness = 0.9;
          sm.metalness = 0.0;
          sm.envMapIntensity = 0.65;
          applyHeightFog(sm, 9.2);
          matsToDispose.push(sm);
        }
      });
      group.add(root);
    })
    .catch((err) => {
      console.warn('[watchtower] Failed to load hero_watchtower.glb:', err);
    });

  const dispose = () => {
    for (const m of matsToDispose) m.dispose();
  };

  return { group, ready, dispose };
}
