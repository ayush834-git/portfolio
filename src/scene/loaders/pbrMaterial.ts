import * as THREE from 'three';

export interface PbrMaterialOptions {
  slug: string;
  basePath?: string;
  repeat?: [number, number];
  anisotropy?: number;
  roughness?: number;
  metalness?: number;
  aoMapIntensity?: number;
  normalScale?: number;
  fallbackColor?: THREE.ColorRepresentation;
  ext?: {
    diffuse?: string;
    nor_gl?: string;
    arm?: string;
  };
}

export interface PbrMaterialResult {
  material: THREE.MeshStandardMaterial;
  ready: Promise<void>;
  dispose: () => void;
}

/**
 * Ensures `uv1` exists on a BufferGeometry by copying `uv` -> `uv1`.
 * Three.js r151+ samples `aoMap` from `uv1`, so procedural geometries
 * without a second UV set need this helper to render AO properly.
 */
export function ensureAoUv(geometry: THREE.BufferGeometry): boolean {
  const uv = geometry.getAttribute('uv');
  if (!uv) return false;
  if (!geometry.getAttribute('uv1')) {
    geometry.setAttribute('uv1', uv.clone());
    return true;
  }
  return false;
}

/**
 * Traverses an Object3D and runs `ensureAoUv` on every Mesh geometry.
 */
export function ensureAoUvOnObject(root: THREE.Object3D): number {
  let updated = 0;
  root.traverse((child) => {
    if (child instanceof THREE.Mesh && child.geometry instanceof THREE.BufferGeometry) {
      if (ensureAoUv(child.geometry)) {
        updated += 1;
      }
    }
  });
  return updated;
}

export function getPbrTexturePaths(
  slug: string,
  basePath = '/textures',
  ext?: PbrMaterialOptions['ext'],
): { diffuse: string; norGl: string; arm: string } {
  const cleanBase = basePath.replace(/\/$/, '');
  const dExt = ext?.diffuse ?? 'webp';
  const nExt = ext?.nor_gl ?? 'webp';
  const aExt = ext?.arm ?? 'webp';
  return {
    diffuse: `${cleanBase}/${slug}/diffuse.${dExt}`,
    norGl: `${cleanBase}/${slug}/nor_gl.${nExt}`,
    arm: `${cleanBase}/${slug}/arm.${aExt}`,
  };
}

function configureTexture(
  tex: THREE.Texture,
  repeat: [number, number],
  anisotropy: number,
  colorSpace: THREE.ColorSpace,
): THREE.Texture {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.anisotropy = Math.max(1, anisotropy);
  tex.colorSpace = colorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Creates a MeshStandardMaterial backed by Poly Haven scanned PBR maps:
 * - Diffuse (sRGB)
 * - nor_gl (OpenGL normal map, linear)
 * - arm (packed R=AO, G=Roughness, B=Metalness, linear)
 */
export function createPbrMaterial(
  options: PbrMaterialOptions,
  loader: THREE.TextureLoader = new THREE.TextureLoader(),
): PbrMaterialResult {
  const repeat = options.repeat ?? [1, 1];
  const anisotropy = options.anisotropy ?? 8;
  const paths = getPbrTexturePaths(options.slug, options.basePath, options.ext);

  const material = new THREE.MeshStandardMaterial({
    color: new THREE.Color(options.fallbackColor ?? 0xffffff),
    roughness: options.roughness ?? 1.0,
    metalness: options.metalness ?? 0.0,
    aoMapIntensity: options.aoMapIntensity ?? 1.0,
    normalScale: new THREE.Vector2(
      options.normalScale ?? 1.0,
      options.normalScale ?? 1.0,
    ),
  });

  const loadedTextures: THREE.Texture[] = [];

  const loadOne = (url: string): Promise<THREE.Texture | null> =>
    new Promise((resolve) => {
      loader.load(
        url,
        (tex) => {
          loadedTextures.push(tex);
          resolve(tex);
        },
        undefined,
        () => resolve(null),
      );
    });

  const ready = Promise.all([
    loadOne(paths.diffuse),
    loadOne(paths.norGl),
    loadOne(paths.arm),
  ]).then(([diffuseTex, norTex, armTex]) => {
    if (diffuseTex) {
      configureTexture(diffuseTex, repeat, anisotropy, THREE.SRGBColorSpace);
      material.map = diffuseTex;
      material.color.setHex(0xffffff);
    }
    if (norTex) {
      configureTexture(norTex, repeat, anisotropy, THREE.NoColorSpace);
      material.normalMap = norTex;
    }
    if (armTex) {
      configureTexture(armTex, repeat, anisotropy, THREE.NoColorSpace);
      material.aoMap = armTex;
      material.roughnessMap = armTex;
      material.metalnessMap = armTex;
    }
    material.needsUpdate = true;
  });

  const dispose = () => {
    for (const tex of loadedTextures) {
      tex.dispose();
    }
    material.dispose();
  };

  return { material, ready, dispose };
}
