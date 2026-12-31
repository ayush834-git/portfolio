import {
  AdditiveBlending,
  Box3,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DodecahedronGeometry,
  DoubleSide,
  FrontSide,
  Group,
  InstancedMesh,
  Material,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  PointLight,
  ShaderMaterial,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  TorusGeometry,
  Vector3,
} from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { PortfolioConfig } from '../../config/portfolio.ts';
import { createPbrMaterial, ensureAoUvOnObject } from '../loaders/pbrMaterial.ts';
import type { MoodPresetId, MoodState } from '../mood.ts';
import type { QualityTier, QualityTierConfig } from '../qualityTier.ts';
import type { ProceduralTextureLibrary } from '../textures.ts';
import { getGroundHeight } from './terrain.ts';
import { applyHeightFog } from './heightFog.ts';
import { buildMeadowGrassField, type MeadowGrassField } from './meadowGrass.ts';
import type { WindField } from './windField.ts';

export interface PorchNameplateHook {
  mesh: Mesh;
  setHover: (hovered: boolean) => void;
}

export interface CabinRig {
  group: Group;
  anchorGroup: Group;
  chimneyTopWorld: Vector3;
  lanternWorld: Vector3;
  frontWindowWorlds: readonly Vector3[];
  pushInWindowWorld: Vector3;
  nameplate: PorchNameplateHook;
  lanternHit: PorchNameplateHook;
  toggleLanternBoost: () => boolean;
  setLanternLightActive: (active: boolean) => void;
  setDoorOpenFactor: (factor: number) => void;
  setQuality: (cfg: QualityTierConfig) => void;
  ready: Promise<void>;
  update: (time: number, mood: MoodState, moodId?: MoodPresetId, glassFade?: number) => void;
  dispose: () => void;
}

/**
 * 256x256 procedural CanvasTexture for LITE mode exterior windows:
 * soft curtain folds, warm interior lamp halo, and subtle timber/bookshelf depth silhouettes.
 */
function createLiteWindowTexture(variant: number): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  // Warm timber interior background
  const bg = ctx.createLinearGradient(0, 0, 0, 256);
  bg.addColorStop(0, '#2a160c');
  bg.addColorStop(0.55, '#432110');
  bg.addColorStop(1, '#1e0f08');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle horizontal cedar wall planks
  ctx.fillStyle = 'rgba(20, 9, 4, 0.28)';
  for (let y = 18; y < 256; y += 22) {
    ctx.fillRect(0, y, 256, 2);
  }

  // Faint bookshelf silhouette on opposite side from lamp
  const shelfX = variant > 0.5 ? 16 : 168;
  ctx.fillStyle = 'rgba(22, 11, 6, 0.62)';
  ctx.fillRect(shelfX, 78, 72, 165);
  ctx.fillStyle = 'rgba(255, 180, 100, 0.14)';
  for (let sy = 94; sy < 210; sy += 30) {
    ctx.fillRect(shelfX + 6, sy, 58, 3);
  }

  // Warm lamp glow halo (localized so mullions stay crisp)
  const lx = variant > 0.5 ? 162 : 96;
  const ly = 128;
  const glow = ctx.createRadialGradient(lx, ly, 4, lx, ly, 112);
  glow.addColorStop(0, 'rgba(255, 224, 168, 0.96)');
  glow.addColorStop(0.24, 'rgba(255, 172, 86, 0.72)');
  glow.addColorStop(0.62, 'rgba(170, 82, 28, 0.26)');
  glow.addColorStop(1, 'rgba(40, 18, 8, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 256, 256);

  // Soft table lamp shade silhouette
  ctx.fillStyle = 'rgba(255, 232, 188, 0.9)';
  ctx.beginPath();
  ctx.moveTo(lx - 18, ly + 8);
  ctx.lineTo(lx - 11, ly - 16);
  ctx.lineTo(lx + 11, ly - 16);
  ctx.lineTo(lx + 18, ly + 8);
  ctx.closePath();
  ctx.fill();

  // Soft sheer pleated curtain drapes framing left & right edges
  for (const side of [0, 1]) {
    const cx0 = side === 0 ? 0 : 256;
    const dir = side === 0 ? 1 : -1;
    const curW = 54;
    const cg = ctx.createLinearGradient(cx0, 0, cx0 + dir * curW, 0);
    cg.addColorStop(0, 'rgba(204, 168, 128, 0.76)');
    cg.addColorStop(0.62, 'rgba(174, 134, 96, 0.42)');
    cg.addColorStop(1, 'rgba(140, 100, 68, 0.0)');
    ctx.fillStyle = cg;
    ctx.fillRect(side === 0 ? 0 : 256 - curW, 0, curW, 256);

    ctx.strokeStyle = 'rgba(62, 36, 20, 0.22)';
    ctx.lineWidth = 4;
    for (let f = 1; f <= 3; f++) {
      const fx = cx0 + dir * (f * 13);
      ctx.beginPath();
      ctx.moveTo(fx, 0);
      ctx.quadraticCurveTo(fx + dir * 4, 128, fx - dir * 3, 256);
      ctx.stroke();
    }
  }

  // Deep recessed perimeter shadow
  const vig = ctx.createLinearGradient(0, 0, 0, 256);
  vig.addColorStop(0, 'rgba(8, 4, 2, 0.42)');
  vig.addColorStop(0.22, 'rgba(8, 4, 2, 0)');
  vig.addColorStop(0.84, 'rgba(8, 4, 2, 0)');
  vig.addColorStop(1, 'rgba(8, 4, 2, 0.46)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, 256, 256);

  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Multi-layer highp tangent-space parallax interior room depth shader (HIGH & BAL):
 * - Sheer curtain pleats on left/right edges
 * - Recessed 2.2m room projection (timber planks, bookshelf/hearth silhouette, warm lamp core)
 * - Calibrated luminance: 0.35-0.88 general pane, inner lamp hotspot 1.2-1.9 linear
 */
function createInteriorRoomShaderMaterial(variant: number): ShaderMaterial {
  return new ShaderMaterial({
    precision: 'highp',
    side: FrontSide,
    uniforms: {
      uTime: { value: 0.0 },
      uVariant: { value: variant },
      uRoomDepth: { value: 2.2 },
      uInteriorColor: { value: new Color('#ffaa55') },
      uIntensity: { value: 1.0 },
      uGlassFade: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vLocalViewDir;
      void main() {
        vUv = uv;
        vec3 rel = cameraPosition - modelMatrix[3].xyz;
        vec3 camLocal = vec3(
          dot(rel, modelMatrix[0].xyz) / max(0.0001, dot(modelMatrix[0].xyz, modelMatrix[0].xyz)),
          dot(rel, modelMatrix[1].xyz) / max(0.0001, dot(modelMatrix[1].xyz, modelMatrix[1].xyz)),
          dot(rel, modelMatrix[2].xyz) / max(0.0001, dot(modelMatrix[2].xyz, modelMatrix[2].xyz))
        );
        vLocalViewDir = normalize(position - camLocal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;

      uniform float uTime;
      uniform float uVariant;
      uniform float uRoomDepth;
      uniform vec3 uInteriorColor;
      uniform float uIntensity;
      uniform float uGlassFade;
      varying vec2 vUv;
      varying vec3 vLocalViewDir;

      void main() {
        // Tangent-space ray intersection into a recessed mini-room box of depth uRoomDepth
        vec3 dir = normalize(vLocalViewDir);
        vec2 p = vUv * 2.0 - 1.0;
        float invZ = 1.0 / max(0.18, abs(dir.z));
        float backT = uRoomDepth * invZ;
        vec2 backUv = clamp((p + dir.xy * backT * 0.42) * 0.5 + 0.5, 0.0, 1.0);

        // Mid-plane parallax layer for floating bookshelf / desk silhouette
        vec2 midUv = clamp((p + dir.xy * (uRoomDepth * 0.48) * invZ * 0.36) * 0.5 + 0.5, 0.0, 1.0);

        // Organic hearth/tungsten flicker (0.94..1.06)
        float flicker = 1.0 + 0.042 * sin(uTime * 3.1 + uVariant * 4.7) + 0.018 * sin(uTime * 7.3 + uVariant * 1.9);

        // Back timber wall planks with subtle warm vertical gradient
        float plank = 0.86 + 0.14 * sin(backUv.y * 46.0);
        float wallGroove = smoothstep(0.02, 0.09, abs(fract(backUv.y * 7.0) - 0.5));
        vec3 timber = uInteriorColor * vec3(0.32, 0.19, 0.12) * plank * (0.72 + 0.28 * wallGroove);

        // Warm ambient room wash (kept <= 0.88 linear so mullions never clip)
        vec2 lampCenter = mix(vec2(0.36, 0.48), vec2(0.64, 0.5), uVariant);
        float roomWash = exp(-length((backUv - lampCenter) * vec2(1.05, 1.2)) * 2.1);
        vec3 room = timber * (0.55 + 0.8 * roomWash) + uInteriorColor * (0.34 + 0.44 * roomWash);

        // Localized lamp shade & hearth hotspot (> 1.0 linear only at core for soft bloom)
        vec2 shadeUv = (backUv - lampCenter) * vec2(1.0, 1.3);
        float bulbCore = exp(-length(shadeUv) * 9.5);
        float shadeShape = smoothstep(0.14, 0.09, abs(shadeUv.x) + shadeUv.y * 0.45)
                         * smoothstep(-0.08, 0.0, shadeUv.y)
                         * smoothstep(0.18, 0.08, shadeUv.y);
        room += uInteriorColor * vec3(1.18, 0.96, 0.72) * (bulbCore * 1.25 + shadeShape * 0.68);

        // Subtle mid-plane bookshelf / hearth furniture silhouette for strong walk-past depth
        float shelfX = mix(0.76, 0.24, uVariant);
        float shelf = smoothstep(0.24, 0.19, abs(midUv.x - shelfX)) * smoothstep(0.84, 0.72, midUv.y);
        float shelfGaps = smoothstep(0.04, 0.12, abs(fract(midUv.y * 5.0) - 0.5));
        room *= mix(1.0, 0.34 + 0.2 * shelfGaps, shelf * 0.78);

        // Low desk / hearth sill horizon silhouette
        float sillSil = smoothstep(0.26, 0.14, midUv.y);
        room *= (1.0 - sillSil * 0.45);

        // Soft pleated sheer curtain drapes along left & right edges + deeper upward vignette
        float tieBack = 0.22 + 0.1 * pow(abs(vUv.y - 0.36), 1.35) + 0.07 * (1.0 - vUv.y);
        float edgeDist = min(vUv.x, 1.0 - vUv.x);
        float curtainMask = smoothstep(tieBack + 0.14, tieBack - 0.07, edgeDist);
        float pleat = 0.62 + 0.38 * sin(vUv.x * 62.0 + sin(vUv.y * 5.0) * 1.6);
        vec3 curtainCol = uInteriorColor * vec3(0.32, 0.22, 0.16) * pleat * (0.35 + 0.65 * roomWash);
        room = mix(room, curtainCol, curtainMask * 0.84);

        // Warm core fading gently upward so panes never read as flat orange rectangles
        float upperFade = smoothstep(1.06, 0.26, vUv.y);
        float edgeAO = smoothstep(0.0, 0.2, vUv.x) * smoothstep(1.0, 0.8, vUv.x)
                     * smoothstep(0.0, 0.18, vUv.y) * smoothstep(1.0, 0.78, vUv.y);
        vec3 finalCol = room * uIntensity * flicker * (0.28 + 0.72 * edgeAO) * (0.48 + 0.52 * upperFade);

        // Slight dim as camera enters the push-in window to prevent any 1-frame flash
        finalCol *= mix(0.25, 1.0, uGlassFade);
        gl_FragColor = vec4(clamp(finalCol, 0.0, 1.9), 1.0);
      }
    `,
  });
}

/**
 * Outer thin Schlick Fresnel glass pane (F0 = 0.04) reflecting cool night-sky & bonfire highlights.
 */
function createExteriorGlassMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    precision: 'highp',
    transparent: true,
    depthWrite: false,
    side: FrontSide,
    uniforms: {
      uSkyTint: { value: new Color('#3c5674') },
      uBonfireTint: { value: new Color('#ff9248') },
      uExteriorReflect: { value: 0.22 },
      uGlassFade: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * modelViewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;

      uniform vec3 uSkyTint;
      uniform vec3 uBonfireTint;
      uniform float uExteriorReflect;
      uniform float uGlassFade;
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float NoV = max(dot(N, V), 0.0);
        float fresnel = 0.04 + 0.96 * pow(1.0 - NoV, 5.0);

        float sheen = smoothstep(0.65, 0.0, abs(vUv.x - 0.34 + (vUv.y - 0.5) * 0.32)) * 0.14;
        float skyGrad = smoothstep(0.15, 0.95, vUv.y);
        vec3 reflCol = mix(uBonfireTint * 0.42, uSkyTint * 1.15, skyGrad);
        float alpha = clamp((fresnel * uExteriorReflect + sheen * uExteriorReflect * 0.5) * uGlassFade, 0.0, 0.72);
        gl_FragColor = vec4(reflCol, alpha);
      }
    `,
  });
}

interface ExteriorWindowUnit {
  roomMesh: Mesh;
  glassMesh: Mesh;
  trimGroup: Group;
  roomShader: ShaderMaterial;
  roomLite: MeshBasicMaterial;
}

function addMullionedWindow(
  parent: Group,
  x: number,
  y: number,
  z: number,
  rotY: number,
  width: number,
  height: number,
  trimMat: MeshStandardMaterial,
  roomShader: ShaderMaterial,
  roomLite: MeshBasicMaterial,
  glassMat: ShaderMaterial
): ExteriorWindowUnit {
  const win = new Group();
  win.position.set(x, y, z);
  win.rotation.y = rotY;

  // Inner warm curtain/room-depth plane recessed 0.10m behind outer glass pane
  const roomMesh = new Mesh(new PlaneGeometry(width, height), roomShader);
  roomMesh.position.z = 0.012;
  win.add(roomMesh);

  // Outer Schlick Fresnel glass pane separated 0.10m forward for true deep-shadow recess
  const glassMesh = new Mesh(new PlaneGeometry(width, height), glassMat);
  glassMesh.position.z = 0.112;
  win.add(glassMesh);

  // Legacy procedural window casing/sill/mullions (hidden cleanly once cabin_shell_uv1.glb binds)
  const trimGroup = new Group();
  const t = 0.095;
  const d = 0.165;
  const zC = 0.092;
  const top = new Mesh(new BoxGeometry(width + t * 2 + 0.04, t, d + 0.02), trimMat);
  top.position.set(0, height / 2 + t / 2, zC + 0.01);
  const topCap = new Mesh(new BoxGeometry(width + t * 2 + 0.09, 0.032, d + 0.055), trimMat);
  topCap.position.set(0, height / 2 + t + 0.01, zC + 0.025);

  const bot = new Mesh(new BoxGeometry(width + t * 2.8, t * 1.15, d + 0.09), trimMat);
  bot.position.set(0, -height / 2 - t / 2, zC + 0.045);
  bot.rotation.x = 0.07; // sloped water-shedding sill bevel
  const left = new Mesh(new BoxGeometry(t, height, d), trimMat);
  left.position.set(-width / 2 - t / 2, 0, zC);
  const right = new Mesh(new BoxGeometry(t, height, d), trimMat);
  right.position.set(width / 2 + t / 2, 0, zC);
  trimGroup.add(top, topCap, bot, left, right);

  // Deeper beveled cross mullions catching warm porch lantern highlights (0.045m depth)
  const vBar = new Mesh(new BoxGeometry(0.05, height, 0.045), trimMat);
  vBar.position.z = 0.145;
  const hBar = new Mesh(new BoxGeometry(width, 0.056, 0.045), trimMat);
  hBar.position.z = 0.145;
  trimGroup.add(vBar, hBar);
  win.add(trimGroup);

  parent.add(win);
  return { roomMesh, glassMesh, trimGroup, roomShader, roomLite };
}

async function createMeshoptGLTFLoader(): Promise<GLTFLoader> {
  const { GLTFLoader: Loader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
  const loader = new Loader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  return loader;
}

async function loadMeshoptProp(url: string, loader: GLTFLoader): Promise<Group | null> {
  try {
    const gltf = await loader.loadAsync(url);
    const root = gltf.scene;
    ensureAoUvOnObject(root);
    root.traverse((child) => {
      const mesh = child as Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        // Strip hidden glTF KHR_materials_transmission (e.g. Lantern_01 glass) so Three.js never
        // triggers a full extra 340k-tri renderTransmissionPass every frame on 01 Approach!
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          const pm = m as Material & { transmission?: number };
          if (typeof pm.transmission === 'number' && pm.transmission > 0) {
            pm.transmission = 0;
            pm.transparent = true;
            pm.opacity = 0.28;
            pm.depthWrite = false;
            pm.needsUpdate = true;
          }
        }
      }
    });
    return root;
  } catch (err) {
    console.warn(`[cabin] Failed to load CC0 prop ${url}.`, err);
    return null;
  }
}

/** Scales and aligns a loaded prop so its bounding-box anchor sits cleanly flush. */
function fitPropToTargetHeight(
  obj: Group,
  targetHeight: number,
  align: 'bottom' | 'top' = 'bottom'
): { width: number; height: number; depth: number } {
  obj.updateMatrixWorld(true);
  const rawBox = new Box3().setFromObject(obj);
  const rawSize = rawBox.getSize(new Vector3());
  const scale = rawSize.y > 0.0001 ? targetHeight / rawSize.y : 1;
  obj.scale.setScalar(scale);
  obj.updateMatrixWorld(true);

  const box = new Box3().setFromObject(obj);
  const center = box.getCenter(new Vector3());
  const size = box.getSize(new Vector3());
  const yShift = align === 'top' ? -box.max.y : -box.min.y;
  obj.position.set(-center.x, yShift, -center.z);
  return { width: size.x, height: size.y, depth: size.z };
}

/** Attaches lightweight base-pinned vertex-shader wind sway via a shared uWindTime uniform. */
function applyFoliageWindSway(
  material: Material,
  windUniform: { value: number },
  amplitude: number,
  cacheKey: string,
  baseY: number,
  topY: number,
  enforceAlphaCutout = false
): void {
  const mat = material as MeshStandardMaterial;
  if (enforceAlphaCutout) {
    mat.alphaTest = 0.5;
    mat.alphaToCoverage = true;
    mat.transparent = false;
    mat.depthWrite = true;
    mat.side = DoubleSide;
  }
  const safeSpan = Math.max(0.05, topY - baseY);
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniform;
    shader.uniforms.uWindAmp = { value: amplitude };
    shader.uniforms.uWindBaseY = { value: baseY };
    shader.uniforms.uWindSpanY = { value: safeSpan };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform float uWindTime;\nuniform float uWindAmp;\nuniform float uWindBaseY;\nuniform float uWindSpanY;'
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        float wMask = clamp((position.y - uWindBaseY) / uWindSpanY, 0.0, 1.0);
        wMask *= wMask;
        float phase = uWindTime * 1.35;
        #ifdef USE_INSTANCING
          phase += instanceMatrix[3][0] * 0.72 + instanceMatrix[3][2] * 0.58;
        #endif
        transformed.x += sin(phase) * uWindAmp * wMask;
        transformed.z += cos(phase * 0.77) * uWindAmp * 0.55 * wMask;
        `
      );
  };
  mat.customProgramCacheKey = () => cacheKey;
  mat.needsUpdate = true;
}

interface InstanceSpot {
  x: number;
  y: number;
  z: number;
  targetHeight: number;
  rotX?: number;
  rotY: number;
  rotZ?: number;
  embed?: number;
}

/**
 * Converts a multi-mesh GLB into InstancedMeshes WITHOUT mutating quantized geometries.
 * Applying normalize * src.matrixWorld in instance matrices avoids KHR_mesh_quantization
 * Int16Array clamping that occurs with BufferGeometry.applyMatrix4().
 */
function buildInstancedGlb(
  glbRoot: Group,
  spots: InstanceSpot[],
  options?: {
    windUniform?: { value: number };
    windAmp?: number;
    windCacheKey?: string;
    enforceAlphaCutout?: boolean;
    tintColor?: string;
  }
): Group {
  const container = new Group();
  glbRoot.updateMatrixWorld(true);
  const rawBox = new Box3().setFromObject(glbRoot);
  const rawSize = rawBox.getSize(new Vector3());
  const rawCenter = rawBox.getCenter(new Vector3());
  const baseScaleInv = rawSize.y > 0.0001 ? 1 / rawSize.y : 1;

  const normalize = new Matrix4()
    .makeScale(baseScaleInv, baseScaleInv, baseScaleInv)
    .multiply(new Matrix4().makeTranslation(-rawCenter.x, -rawBox.min.y, -rawCenter.z));

  const dummy = new Object3D();
  const combined = new Matrix4();
  const patchedMaterials = new Set<Material>();

  glbRoot.traverse((child) => {
    const src = child as Mesh;
    if (!src.isMesh) return;
    const geo = src.geometry;
    if (!geo.boundingBox) geo.computeBoundingBox();
    if (geo.getAttribute('uv') && !geo.getAttribute('uv1')) {
      geo.setAttribute('uv1', geo.getAttribute('uv')!.clone());
    }

    const baseY = geo.boundingBox?.min.y ?? 0;
    const topY = geo.boundingBox?.max.y ?? 1;
    const rawMat = Array.isArray(src.material) ? src.material[0]! : src.material;
    if (!patchedMaterials.has(rawMat)) {
      patchedMaterials.add(rawMat);
      if (options?.enforceAlphaCutout) {
        const sm = rawMat as MeshStandardMaterial;
        sm.alphaTest = 0.5;
        sm.alphaToCoverage = true;
        sm.transparent = false;
        sm.depthWrite = true;
        sm.side = DoubleSide;
      }
      if (options?.tintColor) {
        (rawMat as MeshStandardMaterial).color.multiply(new Color(options.tintColor));
      }
      if (options?.windUniform && options.windAmp && options.windCacheKey) {
        applyFoliageWindSway(
          rawMat,
          options.windUniform,
          options.windAmp,
          options.windCacheKey,
          baseY,
          topY,
          options.enforceAlphaCutout
        );
      }
    }

    const inst = new InstancedMesh(geo, rawMat, spots.length);
    inst.castShadow = true;
    inst.receiveShadow = true;

    for (let i = 0; i < spots.length; i++) {
      const s = spots[i]!;
      dummy.position.set(s.x, s.y - (s.embed ?? 0), s.z);
      dummy.rotation.set(s.rotX ?? 0, s.rotY, s.rotZ ?? 0);
      dummy.scale.setScalar(s.targetHeight);
      dummy.updateMatrix();
      // Right-to-left: src local -> glbRoot -> unit-height centered -> world spot
      combined.copy(dummy.matrix).multiply(normalize).multiply(src.matrixWorld);
      inst.setMatrixAt(i, combined);
    }
    inst.instanceMatrix.needsUpdate = true;
    container.add(inst);
  });

  return container;
}

/** Option 3 upgrade hook: swap procedural cabin with a Meshopt/Blender `.glb` seamlessly */
export async function loadOptionalCabinGLB(url: string, anchorGroup: Group): Promise<boolean> {
  try {
    const loader = await createMeshoptGLTFLoader();
    const gltf = await loader.loadAsync(url);
    anchorGroup.clear();
    ensureAoUvOnObject(gltf.scene);
    gltf.scene.traverse((child) => {
      if ((child as Mesh).isMesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });
    anchorGroup.add(gltf.scene);
    return true;
  } catch (err) {
    console.warn('[cabin] Optional GLB cabin failed to load; keeping upgraded cabin.', err);
    return false;
  }
}

function applyRepeatVariant(
  target: MeshStandardMaterial,
  source: MeshStandardMaterial,
  rx: number,
  ry: number,
  clonedTextures: Texture[],
  tintHex?: string
): void {
  const cloneTex = (t: Texture | null): Texture | null => {
    if (!t) return null;
    const c = t.clone();
    c.repeat.set(rx, ry);
    c.needsUpdate = true;
    clonedTextures.push(c);
    return c;
  };
  const map = cloneTex(source.map);
  const normalMap = cloneTex(source.normalMap);
  const arm = cloneTex(source.roughnessMap);
  if (map) {
    target.map = map;
    target.color.set(tintHex ?? '#ffffff');
  }
  if (normalMap) target.normalMap = normalMap;
  if (arm) {
    target.aoMap = arm;
    target.roughnessMap = arm;
    target.metalnessMap = arm;
  }
  target.needsUpdate = true;
}

function createNameplateTexture(owner: PortfolioConfig['owner'], maxAnisotropy = 8): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 640;
  const ctx = canvas.getContext('2d')!;

  // Dark walnut board
  ctx.fillStyle = '#1b130e';
  ctx.fillRect(0, 0, 1024, 640);

  // Subtle horizontal wood grain streaks
  ctx.fillStyle = 'rgba(255, 224, 180, 0.032)';
  for (let y = 0; y < 640; y += 18) {
    ctx.fillRect(0, y, 1024, (y % 54 === 0 ? 5 : 2));
  }

  // Crisp brushed brass perimeter frame + corner rivets
  ctx.strokeStyle = '#d49d52';
  ctx.lineWidth = 14;
  ctx.strokeRect(20, 20, 984, 600);
  ctx.fillStyle = '#e8bd78';
  for (const [rx, ry] of [[46, 46], [978, 46], [46, 594], [978, 594]]) {
    ctx.beginPath();
    ctx.arc(rx!, ry!, 10, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.fillStyle = '#e6b566';
  ctx.font = '700 36px "Geist", "Segoe UI", system-ui, sans-serif';
  ctx.fillText('02 · PORCH CONTACT', 512, 92, 910);

  ctx.fillStyle = '#fff8ed';
  ctx.font = '700 138px Georgia, serif';
  ctx.fillText(owner.name, 512, 224, 910);

  ctx.fillStyle = '#f2e5d2';
  ctx.font = '600 44px "Geist", "Segoe UI", system-ui, sans-serif';
  ctx.fillText(owner.location, 512, 344, 910);

  ctx.fillStyle = '#ffd074';
  ctx.font = '700 49px "Geist", "Segoe UI", system-ui, sans-serif';
  ctx.fillText(owner.email, 512, 438, 910);

  ctx.fillStyle = '#f0e2cc';
  ctx.font = '700 31px "Geist", "Segoe UI", system-ui, sans-serif';
  ctx.fillText('CLICK PLAQUE TO CONNECT', 512, 536, 910);

  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = Math.min(maxAnisotropy, 16);
  tex.needsUpdate = true;
  return tex;
}

export function buildCabin(
  textures: ProceduralTextureLibrary,
  maxAnisotropy = 8,
  onRockGlbLoaded?: (root: Group) => void,
  owner?: PortfolioConfig['owner'],
  windField?: WindField
): CabinRig {
  const group = new Group();
  group.name = 'cabin-root';
  const groundY = getGroundHeight(0, 0);
  group.position.set(0, groundY, 0);

  const anchorGroup = new Group();
  anchorGroup.name = 'cabin-anchor';
  group.add(anchorGroup);

  const clonedTextures: Texture[] = [];

  const planksPbr = createPbrMaterial({
    slug: 'weathered_brown_planks',
    basePath: './textures',
    repeat: [2.4, 1.4],
    anisotropy: maxAnisotropy,
    roughness: 1.0,
    metalness: 0.0,
    aoMapIntensity: 1.15,
    normalScale: 1.2,
    fallbackColor: '#6b4d34',
  });
  const cedarMat = planksPbr.material;

  const deckMat = new MeshStandardMaterial({
    color: new Color('#5e432d'),
    roughness: 1.0,
    metalness: 0.0,
    aoMapIntensity: 1.2,
  });
  deckMat.normalScale.set(1.15, 1.15);

  // Milled dark-stained timber for door, porch posts, balusters, truss & Adirondack chair
  // (keeps rough knotted_pine_bark strictly on forest trunks & firewood logs).
  const beamMat = new MeshStandardMaterial({
    color: new Color('#583d29'),
    roughness: 1.0,
    metalness: 0.0,
    aoMapIntensity: 1.12,
  });
  beamMat.normalScale.set(0.88, 0.88);

  const trimMat = new MeshStandardMaterial({
    color: new Color('#262b26'),
    roughness: 0.72,
    metalness: 0.06,
  });

  const ironMat = new MeshStandardMaterial({
    color: new Color(0x1f1b18),
    roughness: 0.42,
    metalness: 0.82,
    envMapIntensity: 0.9,
  });

  const shingleMat = new MeshStandardMaterial({
    map: textures.roofShingles.map,
    bumpMap: textures.roofShingles.bumpMap,
    bumpScale: 0.085,
    roughnessMap: textures.roofShingles.roughnessMap,
    roughness: 0.92,
    metalness: 0.02,
  });

  const stonePbr = createPbrMaterial({
    slug: 'rock_wall_02',
    basePath: './textures',
    repeat: [2.8, 0.75],
    anisotropy: maxAnisotropy,
    roughness: 1.0,
    metalness: 0.0,
    aoMapIntensity: 1.2,
    normalScale: 1.35,
    fallbackColor: '#66615a',
  });
  const stonePlinthMat = stonePbr.material;

  const makeStoneVariant = () => {
    const m = new MeshStandardMaterial({
      color: new Color('#66615a'),
      roughness: 1.0,
      metalness: 0.0,
      aoMapIntensity: 1.2,
    });
    m.normalScale.set(1.35, 1.35);
    return m;
  };
  const stonePierMat = makeStoneVariant();
  const stoneChimneyMat = makeStoneVariant();
  const stoneCapMat = makeStoneVariant();

  for (const m of [
    cedarMat,
    deckMat,
    beamMat,
    trimMat,
    shingleMat,
    stonePlinthMat,
    stonePierMat,
    stoneChimneyMat,
    stoneCapMat,
  ]) {
    applyHeightFog(m, 9.5);
  }

  const pbrReady = Promise.all([planksPbr.ready, stonePbr.ready]).then(() => {
    applyRepeatVariant(deckMat, cedarMat, 3.2, 1.4, clonedTextures, '#d6c0a8');
    applyRepeatVariant(beamMat, cedarMat, 1.6, 1.0, clonedTextures, '#7b5c43');
    applyRepeatVariant(stonePierMat, stonePlinthMat, 0.65, 0.65, clonedTextures);
    applyRepeatVariant(stoneChimneyMat, stonePlinthMat, 0.8, 2.8, clonedTextures);
    applyRepeatVariant(stoneCapMat, stonePlinthMat, 0.9, 0.4, clonedTextures);
  });

  const winMatLeft = createInteriorRoomShaderMaterial(0.0);
  const winMatRight = createInteriorRoomShaderMaterial(1.0);
  const winMatSide = createInteriorRoomShaderMaterial(0.72);
  const extGlassMat = createExteriorGlassMaterial();
  const liteWinTexL = createLiteWindowTexture(0.0);
  const liteWinTexR = createLiteWindowTexture(1.0);
  const winLiteLeft = new MeshBasicMaterial({ map: liteWinTexL });
  const winLiteRight = new MeshBasicMaterial({ map: liteWinTexR });
  const exteriorWindows: ExteriorWindowUnit[] = [];

  // Static procedural shell fallback (hidden cleanly once Cycles-baked cabin_shell_uv1.glb binds)
  const legacyExtShellGroup = new Group();
  legacyExtShellGroup.name = 'legacy-ext-shell';
  anchorGroup.add(legacyExtShellGroup);
  const extShellMaterials: MeshStandardMaterial[] = [];
  const heroWindowMats: Material[] = [];
  let heroRoomMat: ShaderMaterial | null = null;
  let heroGlassMat: ShaderMaterial | null = null;
  let heroGroundSpillMat: ShaderMaterial | null = null;
  const heroSpillUniforms: {
    uWinPos: { value: Vector3[] };
    uWinNorm: { value: Vector3[] };
    uWinPower: { value: number[] };
    uWinSpillScale: { value: number };
    uTime: { value: number };
  } = {
    uWinPos: { value: Array.from({ length: 7 }, () => new Vector3(0, -100, 0)) },
    uWinNorm: { value: Array.from({ length: 7 }, () => new Vector3(0, 0, 1)) },
    uWinPower: { value: Array.from({ length: 7 }, () => 0) },
    uWinSpillScale: { value: 0 },
    uTime: { value: 0 },
  };
  let cabinShellLoaded = false;

  // Dimensions (meters) matching ArchDaily PNW micro-cabin proportions
  const plinthH = 0.62;
  const bodyW = 6.6;
  const bodyD = 5.4;
  const wallH = 2.95;
  const ridgeExtra = 2.35;
  const bodyZ = -1.0; // Body spans z = -3.7 → +1.7; porch spans z = +1.7 → +4.2
  const porchD = 2.5;
  const porchZCenter = bodyZ + bodyD / 2 + porchD / 2;

  // 1. Stone foundation plinth + front porch piers
  const plinth = new Mesh(new BoxGeometry(bodyW + 0.28, plinthH + 0.3, bodyD + 0.22), stonePlinthMat);
  plinth.position.set(0, plinthH / 2 - 0.15, bodyZ);
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  legacyExtShellGroup.add(plinth);

  // Porch deck apron & stone piers
  const deckY = plinthH + 0.06;
  for (const px of [-3.15, -1.05, 1.05, 3.15]) {
    const pier = new Mesh(new BoxGeometry(0.46, plinthH + 0.25, 0.46), stonePierMat);
    pier.position.set(px, plinthH / 2 - 0.14, porchZCenter + porchD / 2 - 0.28);
    pier.castShadow = true;
    pier.receiveShadow = true;
    legacyExtShellGroup.add(pier);
  }
  const deck = new Mesh(new BoxGeometry(bodyW + 0.46, 0.14, porchD + 0.24), deckMat);
  deck.position.set(0, deckY, porchZCenter);
  deck.castShadow = true;
  deck.receiveShadow = true;
  legacyExtShellGroup.add(deck);

  // Dark recessed porch rim fascia
  const rim = new Mesh(new BoxGeometry(bodyW + 0.5, 0.16, porchD + 0.26), beamMat);
  rim.position.set(0, deckY - 0.13, porchZCenter);
  rim.castShadow = true;
  legacyExtShellGroup.add(rim);

  // 3 chunky slab timber front steps descending to trail (+Z)
  for (let s = 0; s < 3; s++) {
    const stepW = 2.25 + s * 0.1;
    const stepD = 0.38;
    const stepH = 0.16;
    const step = new Mesh(new BoxGeometry(stepW, stepH, stepD), deckMat);
    step.position.set(-0.55, deckY - 0.15 - s * 0.19, porchZCenter + porchD / 2 + 0.28 + s * 0.34);
    step.castShadow = true;
    step.receiveShadow = true;
    legacyExtShellGroup.add(step);
  }

  // 2. Main cabin body & pitched gable walls
  const body = new Mesh(new BoxGeometry(bodyW, wallH, bodyD), cedarMat);
  body.position.set(0, deckY + wallH / 2, bodyZ);
  body.castShadow = true;
  body.receiveShadow = true;
  legacyExtShellGroup.add(body);

  // Corner timber pilasters
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const corner = new Mesh(new BoxGeometry(0.18, wallH + 0.08, 0.18), beamMat);
      corner.position.set(sx * (bodyW / 2 - 0.02), deckY + wallH / 2, bodyZ + sz * (bodyD / 2 - 0.02));
      corner.castShadow = true;
      legacyExtShellGroup.add(corner);
    }
  }

  // Solid front & back attic gable triangles (guarantees solid caps regardless of ExtrudeGeometry winding)
  const makeSolidGableTriangle = (zPos: number) => {
    const bw = bodyW / 2 + 0.02;
    const bh = ridgeExtra + 0.02;
    const gPos = new Float32Array([
      -bw, -0.05, 0,  bw, -0.05, 0,  0, bh, 0,
       bw, -0.05, 0, -bw, -0.05, 0,  0, bh, 0,
    ]);
    const gUv = new Float32Array([0, 0, 1, 0, 0.5, 1, 0, 0, 1, 0, 0.5, 1]);
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(gPos, 3));
    geo.setAttribute('uv', new BufferAttribute(gUv, 2));
    geo.setAttribute('uv1', new BufferAttribute(gUv.slice(), 2));
    geo.computeVertexNormals();
    const mesh = new Mesh(geo, cedarMat);
    mesh.position.set(0, deckY + wallH, zPos);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    legacyExtShellGroup.add(mesh);
  };
  makeSolidGableTriangle(bodyZ + bodyD / 2 - 0.01);
  makeSolidGableTriangle(bodyZ - bodyD / 2 + 0.01);

  // Horizontal dark timber porch ceiling soffit sealing body wall to front truss (eliminates sky slit!)
  const porchSoffit = new Mesh(new BoxGeometry(bodyW + 0.22, 0.14, porchD + 0.2), beamMat);
  porchSoffit.position.set(0, deckY + wallH - 0.04, porchZCenter - 0.08);
  porchSoffit.castShadow = true;
  porchSoffit.receiveShadow = true;
  legacyExtShellGroup.add(porchSoffit);

  // 3. Steep pitched shingle roof spanning body + full front porch overhang!
  const roofStartZ = bodyZ - bodyD / 2 - 0.55;
  const roofEndZ = porchZCenter + porchD / 2 + 0.62;
  const roofLenZ = roofEndZ - roofStartZ;
  const roofMidZ = (roofStartZ + roofEndZ) * 0.5;
  const halfSpanX = bodyW / 2 + 0.72;
  const roofSlope = Math.atan2(ridgeExtra, bodyW / 2);
  const slopeLen = halfSpanX / Math.cos(roofSlope);

  for (const side of [-1, 1]) {
    const slab = new Mesh(new BoxGeometry(slopeLen, 0.16, roofLenZ), shingleMat);
    slab.position.set(
      side * Math.cos(roofSlope) * (slopeLen / 2),
      deckY + wallH + ridgeExtra - Math.sin(roofSlope) * (slopeLen / 2) + 0.09,
      roofMidZ
    );
    slab.rotation.z = -side * roofSlope;
    slab.castShadow = true;
    slab.receiveShadow = true;
    legacyExtShellGroup.add(slab);

    // Thicker dark fascia trim boards along BOTH front & rear gable eaves for solid silhouette
    const fasciaGeo = new BoxGeometry(slopeLen + 0.08, 0.28, 0.11);
    const frontFascia = new Mesh(fasciaGeo, beamMat);
    frontFascia.position.set(
      side * Math.cos(roofSlope) * (slopeLen / 2),
      deckY + wallH + ridgeExtra - Math.sin(roofSlope) * (slopeLen / 2) + 0.06,
      roofEndZ - 0.03
    );
    frontFascia.rotation.z = -side * roofSlope;
    frontFascia.castShadow = true;
    legacyExtShellGroup.add(frontFascia);

    const rearFascia = new Mesh(fasciaGeo, beamMat);
    rearFascia.position.set(
      side * Math.cos(roofSlope) * (slopeLen / 2),
      deckY + wallH + ridgeExtra - Math.sin(roofSlope) * (slopeLen / 2) + 0.06,
      roofStartZ + 0.03
    );
    rearFascia.rotation.z = -side * roofSlope;
    rearFascia.castShadow = true;
    legacyExtShellGroup.add(rearFascia);
  }

  // Heavier ridge beam cap running full length
  const ridgeCap = new Mesh(new BoxGeometry(0.34, 0.28, roofLenZ + 0.14), beamMat);
  ridgeCap.position.set(0, deckY + wallH + ridgeExtra + 0.16, roofMidZ);
  ridgeCap.castShadow = true;
  legacyExtShellGroup.add(ridgeCap);

  // Exposed porch ceiling rafters instanced into 1 single draw call
  const rafterGeo = new BoxGeometry(slopeLen - 0.15, 0.12, 0.1);
  const rafterInst = new InstancedMesh(rafterGeo, beamMat, 12);
  const rafterDummy = new Object3D();
  let rIdx = 0;
  for (let i = 0; i < 6; i++) {
    const rz = bodyZ + bodyD / 2 + 0.25 + i * 0.52;
    for (const side of [-1, 1]) {
      rafterDummy.position.set(
        side * Math.cos(roofSlope) * ((slopeLen - 0.15) / 2),
        deckY + wallH + ridgeExtra - Math.sin(roofSlope) * ((slopeLen - 0.15) / 2) - 0.02,
        rz
      );
      rafterDummy.rotation.set(0, 0, -side * roofSlope);
      rafterDummy.scale.setScalar(1);
      rafterDummy.updateMatrix();
      rafterInst.setMatrixAt(rIdx++, rafterDummy.matrix);
    }
  }
  rafterInst.instanceMatrix.needsUpdate = true;
  legacyExtShellGroup.add(rafterInst);

  // 4. FRONT KING-POST GABLE TRUSS + RECESSED WEATHERED-PLANK ATTIC WALL
  const trussZ = porchZCenter + porchD / 2 - 0.22;

  // Solid recessed triangular gable wall closing the open attic gap behind the proud king-post truss
  // Built directly from BufferGeometry so cap faces are guaranteed solid with meter-scaled UVs.
  const hw = bodyW / 2 + 0.04;
  const gh = ridgeExtra + 0.04;
  const gd = 0.14;
  const triPos = new Float32Array([
    // Front face (+Z) — drop base -0.18m so zero horizontal light slit leaks above front wall header
    -hw, -0.18, gd,   hw, -0.18, gd,   0, gh, gd,
    // Back face (-Z)
     hw, -0.18, 0,   -hw, -0.18, 0,    0, gh, 0,
  ]);
  const triUv = new Float32Array([
    0, 0,  1, 0,  0.5, 1,
    0, 0,  1, 0,  0.5, 1,
  ]);
  const porchGableGeo = new BufferGeometry();
  porchGableGeo.setAttribute('position', new BufferAttribute(triPos, 3));
  porchGableGeo.setAttribute('uv', new BufferAttribute(triUv, 2));
  porchGableGeo.setAttribute('uv1', new BufferAttribute(triUv.slice(), 2));
  porchGableGeo.computeVertexNormals();
  const porchGableWall = new Mesh(porchGableGeo, cedarMat);
  porchGableWall.position.set(0, deckY + wallH, trussZ - 0.24);
  porchGableWall.castShadow = true;
  porchGableWall.receiveShadow = true;
  legacyExtShellGroup.add(porchGableWall);

  const tieBeam = new Mesh(new BoxGeometry(bodyW + 0.45, 0.24, 0.24), beamMat);
  tieBeam.position.set(0, deckY + wallH + 0.05, trussZ);
  tieBeam.castShadow = true;
  tieBeam.receiveShadow = true;
  legacyExtShellGroup.add(tieBeam);

  const kingPost = new Mesh(new BoxGeometry(0.22, ridgeExtra - 0.18, 0.22), beamMat);
  kingPost.position.set(0, deckY + wallH + ridgeExtra * 0.48, trussZ);
  kingPost.castShadow = true;
  kingPost.receiveShadow = true;
  legacyExtShellGroup.add(kingPost);

  for (const side of [-1, 1]) {
    const strut = new Mesh(new BoxGeometry(0.16, 1.58, 0.18), beamMat);
    strut.position.set(side * 0.72, deckY + wallH + 0.65, trussZ);
    strut.rotation.z = -side * 0.82;
    strut.castShadow = true;
    strut.receiveShadow = true;
    legacyExtShellGroup.add(strut);
  }

  // 5. Porch chamfered posts, diagonal knee braces & railings
  const postPositions = [-3.15, 0.65, 3.15];
  const postZ = trussZ;
  for (const px of postPositions) {
    const post = new Mesh(new BoxGeometry(0.22, wallH + 0.08, 0.22), beamMat);
    post.position.set(px, deckY + wallH / 2 + 0.02, postZ);
    post.castShadow = true;
    post.receiveShadow = true;
    legacyExtShellGroup.add(post);

    // Diagonal knee braces connecting post up to tie beam
    if (px < 2.5) {
      const braceR = new Mesh(new BoxGeometry(0.11, 0.82, 0.12), beamMat);
      braceR.position.set(px + 0.28, deckY + wallH - 0.24, postZ);
      braceR.rotation.z = -Math.PI * 0.25;
      legacyExtShellGroup.add(braceR);
    }
    if (px > -2.5) {
      const braceL = new Mesh(new BoxGeometry(0.11, 0.82, 0.12), beamMat);
      braceL.position.set(px - 0.28, deckY + wallH - 0.24, postZ);
      braceL.rotation.z = Math.PI * 0.25;
      legacyExtShellGroup.add(braceL);
    }
  }

  // Front & side porch railings (balusters consolidated into 1 InstancedMesh draw call)
  const balusterMatrices: Matrix4[] = [];
  const balDummy = new Object3D();
  const addRailingSegment = (x1: number, z1: number, x2: number, z2: number) => {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    const angle = -Math.atan2(dz, dx);
    const seg = new Group();
    seg.position.set((x1 + x2) * 0.5, deckY, (z1 + z2) * 0.5);
    seg.rotation.y = angle;

    const topRail = new Mesh(new BoxGeometry(len, 0.09, 0.12), beamMat);
    topRail.position.y = 0.88;
    const botRail = new Mesh(new BoxGeometry(len, 0.07, 0.09), beamMat);
    botRail.position.y = 0.18;
    seg.add(topRail, botRail);

    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const count = Math.max(2, Math.floor(len / 0.22));
    for (let i = 1; i < count; i++) {
      const lx = -len / 2 + (len * i) / count;
      balDummy.position.set(
        seg.position.x + lx * cosA,
        deckY + 0.53,
        seg.position.z - lx * sinA
      );
      balDummy.rotation.set(0, angle, 0);
      balDummy.scale.setScalar(1);
      balDummy.updateMatrix();
      balusterMatrices.push(balDummy.matrix.clone());
    }
    legacyExtShellGroup.add(seg);
  };

  addRailingSegment(0.65, postZ, 3.15, postZ);
  addRailingSegment(-3.15, postZ, -1.72, postZ);
  addRailingSegment(-3.15, bodyZ + bodyD / 2, -3.15, postZ);
  addRailingSegment(3.15, bodyZ + bodyD / 2, 3.15, postZ);

  const balusterGeo = new BoxGeometry(0.048, 0.68, 0.048);
  const balusterInst = new InstancedMesh(balusterGeo, beamMat, balusterMatrices.length);
  balusterInst.castShadow = true;
  for (let i = 0; i < balusterMatrices.length; i++) {
    balusterInst.setMatrixAt(i, balusterMatrices[i]!);
  }
  balusterInst.instanceMatrix.needsUpdate = true;
  legacyExtShellGroup.add(balusterInst);

  // 6. Dry-stacked cobblestone chimney piercing side roof eave
  const chimney = new Mesh(new BoxGeometry(0.95, wallH + ridgeExtra + 1.35, 1.05), stoneChimneyMat);
  chimney.position.set(bodyW / 2 - 0.15, deckY + (wallH + ridgeExtra + 0.5) * 0.5, bodyZ - 0.9);
  chimney.castShadow = true;
  chimney.receiveShadow = true;
  legacyExtShellGroup.add(chimney);

  const chimneyCap = new Mesh(new BoxGeometry(1.16, 0.16, 1.24), stoneCapMat);
  chimneyCap.position.set(bodyW / 2 - 0.15, deckY + wallH + ridgeExtra + 0.94, bodyZ - 0.9);
  legacyExtShellGroup.add(chimneyCap);

  const flue = new Mesh(new CylinderGeometry(0.18, 0.22, 0.36, 12), ironMat);
  flue.position.set(bodyW / 2 - 0.15, deckY + wallH + ridgeExtra + 1.16, bodyZ - 0.9);
  legacyExtShellGroup.add(flue);

  // 7. Slightly AJAR heavy plank front door (swings 0 -> 82° at doorway threshold) + golden interior light wedge!
  const doorW = 1.04;
  const doorH = 2.08;
  const frontWallZ = bodyZ + bodyD / 2;
  let doorSwingOpen = 0;
  let porchDoorHinge: Group | null = null;
  let vestibuleGrp: Group | null = null;
  let vestibuleGlowMat: ShaderMaterial | null = null;
  const vestibuleMats: Array<MeshBasicMaterial | ShaderMaterial> = [];

  const doorInteriorCanvas = document.createElement('canvas');
  doorInteriorCanvas.width = 128;
  doorInteriorCanvas.height = 256;
  const diCtx = doorInteriorCanvas.getContext('2d')!;
  const diGrad = diCtx.createLinearGradient(0, 0, 0, 256);
  diGrad.addColorStop(0.0, '#140c07');
  diGrad.addColorStop(0.36, '#361c0e');
  diGrad.addColorStop(0.74, '#925224');
  diGrad.addColorStop(1.0, '#d88c42');
  diCtx.fillStyle = diGrad;
  diCtx.fillRect(0, 0, 128, 256);
  // Soft radial hearthlight spilling warmly from deep inside the cabin
  const diRadial = diCtx.createRadialGradient(64, 178, 8, 64, 165, 118);
  diRadial.addColorStop(0.0, 'rgba(255, 208, 140, 0.58)');
  diRadial.addColorStop(0.45, 'rgba(218, 130, 58, 0.28)');
  diRadial.addColorStop(1.0, 'rgba(18, 10, 6, 0.0)');
  diCtx.fillStyle = diRadial;
  diCtx.fillRect(0, 0, 128, 256);
  const doorInteriorTex = new CanvasTexture(doorInteriorCanvas);
  doorInteriorTex.colorSpace = SRGBColorSpace;
  const doorWarmBack = new Mesh(
    new PlaneGeometry(doorW - 0.04, doorH - 0.04),
    new MeshBasicMaterial({ map: doorInteriorTex, color: new Color(1.05, 0.96, 0.86) })
  );
  doorWarmBack.position.set(-0.55, deckY + doorH / 2 + 0.06, frontWallZ + 0.01);
  anchorGroup.add(doorWarmBack);

  // Door jamb frame (hidden once cabin_shell_uv1.glb provides bevelled textured jambs)
  const jTop = new Mesh(new BoxGeometry(doorW + 0.22, 0.12, 0.14), trimMat);
  jTop.position.set(-0.55, deckY + doorH + 0.1, frontWallZ + 0.05);
  const jL = new Mesh(new BoxGeometry(0.11, doorH + 0.08, 0.14), trimMat);
  jL.position.set(-0.55 - doorW / 2 - 0.055, deckY + doorH / 2 + 0.05, frontWallZ + 0.05);
  const jR = new Mesh(new BoxGeometry(0.11, doorH + 0.08, 0.14), trimMat);
  jR.position.set(-0.55 + doorW / 2 + 0.055, deckY + doorH / 2 + 0.05, frontWallZ + 0.05);
  legacyExtShellGroup.add(jTop, jL, jR);

  // Physical Porch Brass Nameplate / Address Plaque beside the front door under the lantern
  const plaqueTex = createNameplateTexture(
    owner ?? {
      name: 'Your Name',
      wordmark: 'Your Name',
      monogram: 'YN',
      role: 'CS Student & Creative Developer',
      school: '',
      location: 'India · IST',
      coordinates: '',
      availability: '',
      email: 'hello@yourdomain.dev',
      resumeUrl: null,
      socials: [],
    },
    maxAnisotropy
  );
  const plaqueRimMat = new MeshStandardMaterial({
    color: '#c29150',
    emissive: new Color('#ff9f43'),
    emissiveIntensity: 0.04,
    roughness: 0.62,
    metalness: 0.52,
  });
  const plaqueFaceMat = new MeshStandardMaterial({
    map: plaqueTex,
    emissive: new Color('#ffffff'),
    emissiveMap: plaqueTex,
    emissiveIntensity: 0.14,
    roughness: 0.85,
    metalness: 0.02,
  });
  const plaqueGroup = new Group();
  plaqueGroup.name = 'porch-nameplate';
  plaqueGroup.position.set(0.44, deckY + 1.18, frontWallZ + 0.06);
  const plaqueBack = new Mesh(new BoxGeometry(0.66, 0.42, 0.04), plaqueRimMat);
  const plaqueFace = new Mesh(new PlaneGeometry(0.62, 0.39), plaqueFaceMat);
  plaqueFace.position.z = 0.022;
  plaqueGroup.add(plaqueBack, plaqueFace);
  anchorGroup.add(plaqueGroup);

  const nameplate: PorchNameplateHook = {
    mesh: plaqueFace,
    setHover: (hovered: boolean) => {
      plaqueRimMat.emissiveIntensity = hovered ? 0.95 : 0.04;
    },
  };

  // Hinged door slab cracked open ~19.5° by default, pivoting smoothly to 82° at doorway threshold
  const doorPivot = new Group();
  doorPivot.name = 'doorPivot';
  doorPivot.position.set(-0.55 - doorW / 2 + 0.02, deckY + 0.06, frontWallZ + 0.05);
  doorPivot.rotation.y = -0.34;
  const setDoorOpenFactor = (factor: number) => {
    const f = Math.max(0, Math.min(1, factor));
    doorSwingOpen = f;
    // Open legacy procedural door when fallback shell active
    doorPivot.rotation.y = -0.34 - f * (Math.PI * (82 / 180) - 0.34);
    // Open hinged hero Izba plank door inward (+75 deg = +1.309 rad around +Y on LEFT vertical doorpost!)
    if (porchDoorHinge) {
      porchDoorHinge.rotation.y = f * 1.309;
    }
    if (vestibuleGrp) {
      vestibuleGrp.visible = f > 0.01;
    }
  };
  const doorLeaf = new Mesh(new BoxGeometry(doorW, doorH, 0.08), beamMat);
  doorLeaf.position.set(doorW / 2, doorH / 2, 0);
  doorLeaf.castShadow = true;
  doorPivot.add(doorLeaf);

  // Forged iron strap hinges & brass ring handle
  for (const hy of [0.38, 1.65]) {
    const strap = new Mesh(new BoxGeometry(0.56, 0.07, 0.095), ironMat);
    strap.position.set(0.3, hy, 0);
    doorPivot.add(strap);
  }
  // Doorknob assembly: dark forged-iron rosette backplate flush on door + stem neck + forged-iron/satin knob
  const knobRosetteMat = new MeshStandardMaterial({
    color: new Color(0x1f1b18),
    roughness: 0.42,
    metalness: 0.82,
    envMapIntensity: 0.9,
  });
  const knobBrassMat = new MeshStandardMaterial({ color: '#c79a52', roughness: 0.42, metalness: 0.82 });
  const knobRosette = new Mesh(new CylinderGeometry(0.052, 0.055, 0.012, 24), knobRosetteMat);
  knobRosette.rotation.x = Math.PI / 2;
  knobRosette.position.set(doorW - 0.14, 0.96, 0.045);
  const knobStem = new Mesh(new CylinderGeometry(0.013, 0.016, 0.052, 16), knobBrassMat);
  knobStem.rotation.x = Math.PI / 2;
  knobStem.position.set(doorW - 0.14, 0.96, 0.070);
  const knob = new Mesh(new SphereGeometry(0.038, 20, 16), knobBrassMat);
  knob.scale.set(1, 1, 0.82);
  knob.position.set(doorW - 0.14, 0.96, 0.104);
  doorPivot.add(knobRosette, knobStem, knob);
  anchorGroup.add(doorPivot);

  // Flat additive doorWedge rectangle & extra doorLight removed so zero rectangular light box can spill onto the porch
  // and active exterior PointLights stay strictly <= 2 (campfire + porch lantern).

  // 8. Recessed Multi-Layer Parallax Mullioned Windows + Schlick Fresnel Glass (LITE canvas fallback)
  exteriorWindows.push(
    addMullionedWindow(anchorGroup, -2.05, deckY + 1.48, frontWallZ, 0, 1.12, 1.38, trimMat, winMatLeft, winLiteLeft, extGlassMat),
    addMullionedWindow(anchorGroup, 1.55, deckY + 1.48, frontWallZ, 0, 1.32, 1.38, trimMat, winMatRight, winLiteRight, extGlassMat),
    addMullionedWindow(anchorGroup, bodyW / 2, deckY + 1.5, bodyZ + 0.95, Math.PI / 2, 1.72, 1.26, trimMat, winMatSide, winLiteRight, extGlassMat),
    addMullionedWindow(anchorGroup, -bodyW / 2, deckY + 1.5, bodyZ + 0.4, -Math.PI / 2, 1.2, 1.15, trimMat, winMatLeft, winLiteLeft, extGlassMat),
    addMullionedWindow(anchorGroup, -1.1, deckY + 1.55, bodyZ - bodyD / 2, Math.PI, 1.35, 1.15, trimMat, winMatRight, winLiteRight, extGlassMat)
  );

  // 9. Swinging Wrought-Iron Hanging Porch Lantern + HDR Filament + Warm Bounce Light
  const lanternPivot = new Group();
  lanternPivot.name = 'lanternPivot';
  lanternPivot.position.set(0.18, deckY + wallH - 0.04, frontWallZ + 1.15);

  const chain = new Mesh(new CylinderGeometry(0.014, 0.014, 0.2, 6), ironMat);
  chain.position.y = -0.1;
  chain.castShadow = false;
  chain.receiveShadow = false;
  lanternPivot.add(chain);

  const bracketBack = new Mesh(new BoxGeometry(0.06, 0.18, 0.03), ironMat);
  bracketBack.position.set(0, -0.02, -0.34);
  bracketBack.castShadow = false;
  bracketBack.receiveShadow = false;
  const bracketArm = new Mesh(new BoxGeometry(0.032, 0.032, 0.36), ironMat);
  bracketArm.position.set(0, 0.02, -0.17);
  bracketArm.castShadow = false;
  bracketArm.receiveShadow = false;
  const bracketBrace = new Mesh(new BoxGeometry(0.024, 0.24, 0.024), ironMat);
  bracketBrace.rotation.x = Math.PI / 4;
  bracketBrace.position.set(0, -0.04, -0.24);
  bracketBrace.castShadow = false;
  bracketBrace.receiveShadow = false;
  lanternPivot.add(bracketBack, bracketArm, bracketBrace);

  const hood = new Mesh(new CylinderGeometry(0.06, 0.15, 0.11, 4), ironMat);
  hood.rotation.y = Math.PI / 4;
  hood.position.y = -0.24;
  hood.castShadow = false;
  hood.receiveShadow = false;
  lanternPivot.add(hood);

  // Small centered teardrop flame sprite seated inside Lantern_01.glb (zero oversized sphere clipping inner oil cap!)
  const flameCanvas = document.createElement('canvas');
  flameCanvas.width = 64;
  flameCanvas.height = 96;
  const fctx = flameCanvas.getContext('2d')!;
  const fg = fctx.createRadialGradient(32, 60, 2, 32, 56, 30);
  fg.addColorStop(0.0, 'rgba(255, 248, 214, 1.0)');
  fg.addColorStop(0.28, 'rgba(255, 198, 102, 0.92)');
  fg.addColorStop(0.62, 'rgba(255, 128, 36, 0.35)');
  fg.addColorStop(1.0, 'rgba(255, 100, 20, 0.0)');
  fctx.fillStyle = fg;
  fctx.save();
  fctx.beginPath();
  fctx.moveTo(32, 10);
  fctx.quadraticCurveTo(56, 52, 46, 74);
  fctx.quadraticCurveTo(32, 88, 18, 74);
  fctx.quadraticCurveTo(8, 52, 32, 10);
  fctx.closePath();
  fctx.fill();
  fctx.restore();
  const flameTex = new CanvasTexture(flameCanvas);
  flameTex.colorSpace = SRGBColorSpace;
  clonedTextures.push(flameTex);

  const lanternFlameMat = new SpriteMaterial({
    map: flameTex,
    color: new Color('#ffc470'),
    transparent: true,
    opacity: 0.92,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  const lanternFlameSprite = new Sprite(lanternFlameMat);
  lanternFlameSprite.name = 'porch-lantern-flame-sprite';
  lanternFlameSprite.scale.set(0.044, 0.068, 1);
  lanternFlameSprite.position.set(0, -0.37, 0);
  lanternPivot.add(lanternFlameSprite);

  const baseCap = new Mesh(new BoxGeometry(0.16, 0.03, 0.16), ironMat);
  baseCap.position.y = -0.49;
  baseCap.castShadow = false;
  baseCap.receiveShadow = false;
  lanternPivot.add(baseCap);

  // Offset slightly below/forward of Lantern_01_brass & plaque so point-light falloff never blows out the bezel!
  const lanternLight = new PointLight(0xffb454, 1.32, 9.5, 1.75);
  lanternLight.position.set(0.24, -0.54, 0.46);
  lanternLight.castShadow = false;
  lanternPivot.add(lanternLight);

  const lanternHitMat = new MeshBasicMaterial({
    transparent: true,
    opacity: 0,
    colorWrite: false,
    depthWrite: false,
  });
  const lanternHitMesh = new Mesh(new SphereGeometry(0.28, 10, 10), lanternHitMat);
  lanternHitMesh.position.set(0, -0.36, 0);
  lanternHitMesh.name = 'porch-lantern-hitbox';
  lanternHitMesh.castShadow = false;
  lanternHitMesh.receiveShadow = false;
  lanternPivot.add(lanternHitMesh);

  let lanternBoosted = false;
  let lanternHovered = false;
  const toggleLanternBoost = () => {
    lanternBoosted = !lanternBoosted;
    return lanternBoosted;
  };
  const lanternHit: PorchNameplateHook = {
    mesh: lanternHitMesh,
    setHover: (h) => {
      lanternHovered = h;
    },
  };

  anchorGroup.add(lanternPivot);

  // 10. Porch Storytelling Props: Adirondack Chair, Low Side Table + Ceramic Mug, Stacked Firewood Rack!
  const chair = new Group();
  chair.position.set(-2.05, deckY + 0.07, frontWallZ + 1.42);
  chair.rotation.y = 0.56;
  const seat = new Mesh(new BoxGeometry(0.68, 0.06, 0.62), beamMat);
  seat.position.set(0, 0.36, 0);
  seat.rotation.x = -0.14;
  const back = new Mesh(new BoxGeometry(0.62, 0.86, 0.06), beamMat);
  back.position.set(0, 0.76, -0.34);
  back.rotation.x = -0.34;
  for (const ax of [-0.36, 0.36]) {
    const arm = new Mesh(new BoxGeometry(0.13, 0.05, 0.72), beamMat);
    arm.position.set(ax, 0.58, -0.02);
    const legF = new Mesh(new BoxGeometry(0.08, 0.56, 0.08), beamMat);
    legF.position.set(ax * 0.88, 0.28, 0.22);
    const legB = new Mesh(new BoxGeometry(0.08, 0.42, 0.08), beamMat);
    legB.position.set(ax * 0.88, 0.2, -0.22);
    legB.rotation.x = -0.35;
    chair.add(arm, legF, legB);
  }
  chair.add(seat, back);
  chair.traverse((c) => {
    if ((c as Mesh).isMesh) {
      c.castShadow = true;
      c.receiveShadow = true;
    }
  });
  anchorGroup.add(chair);

  // Low side stool + ceramic mug
  const stool = new Group();
  stool.position.set(-1.38, deckY + 0.07, frontWallZ + 1.46);
  const stoolTop = new Mesh(new BoxGeometry(0.46, 0.05, 0.36), beamMat);
  stoolTop.position.y = 0.38;
  stool.add(stoolTop);
  for (const lx of [-0.18, 0.18]) {
    for (const lz of [-0.12, 0.12]) {
      const leg = new Mesh(new BoxGeometry(0.05, 0.38, 0.05), beamMat);
      leg.position.set(lx, 0.19, lz);
      stool.add(leg);
    }
  }
  const mug = new Mesh(
    new CylinderGeometry(0.048, 0.044, 0.095, 12),
    new MeshStandardMaterial({ color: '#d8cec0', roughness: 0.38, metalness: 0.05 })
  );
  mug.position.set(-0.04, 0.45, 0.02);
  stool.add(mug);
  anchorGroup.add(stool);

  // Stacked split-log firewood rack against +X side wall (featured in Act III Orbit!)
  const rack = new Group();
  rack.position.set(bodyW / 2 + 0.34, 0, bodyZ + 0.95);
  const logMat = new MeshStandardMaterial({
    color: new Color('#96704c'),
    map: textures.bark.map,
    roughness: 0.92,
  });
  const logEndMat = new MeshStandardMaterial({ color: new Color('#c49b6c'), roughness: 0.88 });
  const rackFrameL = new Mesh(new BoxGeometry(0.42, 0.86, 0.06), ironMat);
  rackFrameL.position.set(0, 0.43, -1.08);
  const rackFrameR = new Mesh(new BoxGeometry(0.42, 0.86, 0.06), ironMat);
  rackFrameR.position.set(0, 0.43, 1.08);
  rack.add(rackFrameL, rackFrameR);

  const logGeo = new CylinderGeometry(0.095, 0.105, 0.52, 7);
  logGeo.rotateZ(Math.PI / 2);
  let seed = 42;
  const nextR = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const rackLogMats: Matrix4[] = [];
  const logDummy = new Object3D();
  for (let row = 0; row < 4; row++) {
    const count = 9 - (row % 2);
    for (let i = 0; i < count; i++) {
      const zOff = -0.88 + i * 0.21 + (row % 2) * 0.1;
      logDummy.position.set((nextR() - 0.5) * 0.08, 0.14 + row * 0.18, zOff);
      logDummy.rotation.set(nextR() * Math.PI, 0, 0);
      logDummy.scale.setScalar(0.84 + nextR() * 0.34);
      logDummy.updateMatrix();
      rackLogMats.push(logDummy.matrix.clone());
    }
  }
  const rackLogsInst = new InstancedMesh(logGeo, [logMat, logEndMat, logEndMat], rackLogMats.length);
  rackLogsInst.castShadow = true;
  rackLogsInst.receiveShadow = true;
  for (let i = 0; i < rackLogMats.length; i++) {
    rackLogsInst.setMatrixAt(i, rackLogMats[i]!);
  }
  rackLogsInst.instanceMatrix.needsUpdate = true;
  rack.add(rackLogsInst);
  anchorGroup.add(rack);

  // Small split-log stack (7 logs, 1 InstancedMesh) beside the chopping stump near bonfire
  const chopLogGroup = new Group();
  const chopStackX = 6.0;
  const chopStackZ = 4.95;
  chopLogGroup.position.set(chopStackX, getGroundHeight(chopStackX, chopStackZ) - groundY, chopStackZ);
  chopLogGroup.rotation.y = -0.55;
  const chopLogSlots: Array<[number, number, number, number]> = [
    [-0.18, 0.09, 0.0, 0.92],
    [0.0, 0.09, 0.02, 1.0],
    [0.19, 0.09, -0.02, 0.88],
    [-0.09, 0.25, 0.01, 0.95],
    [0.10, 0.25, -0.01, 0.91],
    [0.01, 0.40, 0.0, 0.86],
    [0.36, 0.09, 0.14, 0.84],
  ];
  const chopLogsInst = new InstancedMesh(logGeo, [logMat, logEndMat, logEndMat], chopLogSlots.length);
  chopLogsInst.castShadow = true;
  chopLogsInst.receiveShadow = true;
  for (let i = 0; i < chopLogSlots.length; i++) {
    const [cx, cy, cz, s] = chopLogSlots[i]!;
    logDummy.position.set(cx, cy, cz);
    logDummy.rotation.set(i * 0.9, i === 6 ? 0.65 : 0, 0);
    logDummy.scale.setScalar(s);
    logDummy.updateMatrix();
    chopLogsInst.setMatrixAt(i, logDummy.matrix);
  }
  chopLogsInst.instanceMatrix.needsUpdate = true;
  chopLogGroup.add(chopLogsInst);
  group.add(chopLogGroup);

  const windTimeUniform = { value: 0 };
  let activeGrassTier: QualityTier = 'high';
  const meadowGrass: MeadowGrassField = buildMeadowGrassField(groundY, maxAnisotropy, activeGrassTier, windField);
  group.add(meadowGrass.mesh);

  const propsGroup = new Group();
  propsGroup.name = 'cc0-stage1-props';
  group.add(propsGroup);

  const loadProps = async () => {
    const gltfLoader = await createMeshoptGLTFLoader();
    const texLoader = new TextureLoader();
    const loadExtLightMap = () =>
      new Promise<Texture | null>((resolve) => {
        texLoader.load(
          './textures/baked_cabin_ext_2k.webp',
          (t) => resolve(t),
          undefined,
          () => resolve(null)
        );
      });
    const [
      extShellGlb,
      extLightMap,
      lanternGlb,
      stoolGlb,
      rocksGlb,
      stumpGlb,
      axeGlb,
      trunkGlb,
      branchesGlb,
    ] = await Promise.all([
      loadMeshoptProp('./models/cabin_shell_uv1.glb', gltfLoader),
      loadExtLightMap(),
      loadMeshoptProp('./models/Lantern_01.glb', gltfLoader),
      loadMeshoptProp('./models/wooden_stool_01.glb', gltfLoader),
      loadMeshoptProp('./models/rock_moss_set_01.glb', gltfLoader),
      loadMeshoptProp('./models/tree_stump_01.glb', gltfLoader),
      loadMeshoptProp('./models/wooden_axe_03.glb', gltfLoader),
      loadMeshoptProp('./models/dead_tree_trunk.glb', gltfLoader),
      loadMeshoptProp('./models/dry_branches_medium_01.glb', gltfLoader),
    ]);

  // 0. Bind new artist notched-log cabin GLB (russian_izba_game_asset_v05) + Cycles UV1 night lightmap
    if (extShellGlb && extLightMap) {
      await pbrReady;
      extLightMap.colorSpace = SRGBColorSpace;
      extLightMap.flipY = false;
      extLightMap.channel = 1;
      extLightMap.anisotropy = Math.min(maxAnisotropy, 16);
      extLightMap.needsUpdate = true;
      clonedTextures.push(extLightMap);

      const opaqueNames = new Set([
        'izba_opaque_wood_and_stone',
        'chimney_mortar',
        'weathered_sheet_metal',
      ]);
      const seenMats = new Set<Material>();
      const noShadowRe = /decal|patina|cobweb|moss|hinge|peg|rope/i;
      extShellGlb.name = 'hero-izba-cabin-cycles-uv1';
      extShellGlb.traverse((c) => {
        const mesh = c as Mesh;
        if (!mesh.isMesh) return;
        // Hide detached/floating window shutters, loose shutter hinges, stray rope peg & porch cobwebs without modifying the cabin shell.
        if (
          /shutter|rope_peg|cobweb/i.test(mesh.name || '') ||
          /shutter|rope_peg|cobweb/i.test(mesh.parent?.name || '')
        ) {
          mesh.visible = false;
          mesh.castShadow = false;
          mesh.receiveShadow = false;
          return;
        }
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const raw of mats) {
          if (!(raw instanceof MeshStandardMaterial) || seenMats.has(raw)) continue;
          seenMats.add(raw);
          const mn = raw.name || '';
          if (mn.includes('cobweb') || mn.includes('patina')) {
            // Hide stock cobweb/smear decals on porch logs & door (matches clean weathered ref_04s!)
            mesh.visible = false;
            mesh.castShadow = false;
            mesh.receiveShadow = false;
            continue;
          }
          if (mn.includes('porch_door_timber')) {
            // Clean weathered_brown_planks PBR rotated 90° so grain/seams run VERTICALLY like real rustic doors!
            const doorMat = planksPbr.material.clone();
            doorMat.name = 'porch_door_weathered_planks';
            const rotateTex90 = (src: Texture | null): Texture | null => {
              if (!src) return null;
              const t = src.clone();
              t.center.set(0.5, 0.5);
              t.rotation = Math.PI / 2;
              t.repeat.set(1.4, 1.4);
              t.anisotropy = Math.min(maxAnisotropy, 16);
              t.needsUpdate = true;
              clonedTextures.push(t);
              return t;
            };
            doorMat.map = rotateTex90(planksPbr.material.map);
            doorMat.normalMap = rotateTex90(planksPbr.material.normalMap);
            doorMat.roughnessMap = rotateTex90(planksPbr.material.roughnessMap);
            doorMat.color.set('#523824');
            doorMat.roughness = 0.72;
            doorMat.metalness = 0.04;
            doorMat.normalScale.set(1.65, 1.65);
            doorMat.aoMap = null;
            doorMat.lightMap = null;
            doorMat.envMapIntensity = 0.65;
            doorMat.side = DoubleSide;
            doorMat.needsUpdate = true;
            extShellMaterials.push(doorMat);
            mesh.material = doorMat;
            applyHeightFog(doorMat, 9.5);
            continue;
          } else if (mn.includes('weathered_sheet_metal')) {
            // Dark forged-iron door strap & latch hardware catching subtle moonlight (never flat tan!)
            raw.color.setHex(0x191614);
            raw.metalness = 0.84;
            raw.roughness = 0.42;
            raw.envMapIntensity = 0.9;
            raw.aoMap = null;
            raw.lightMap = null;
            raw.needsUpdate = true;
            extShellMaterials.push(raw);
          } else if (opaqueNames.has(mn)) {
            raw.aoMap = null;
            raw.lightMap = extLightMap;
            raw.lightMapIntensity = 0.74;
            // Cool weathered dark-cedar shift at night + eliminate screaming bright white concrete plinth strip!
            raw.color.set('#7a828f');
            raw.envMapIntensity = 0.42;
            if (raw.map) raw.map.anisotropy = Math.min(maxAnisotropy, 16);
            if (mn === 'izba_opaque_wood_and_stone') {
              raw.onBeforeCompile = (shader) => {
                shader.uniforms.uWinPos = heroSpillUniforms.uWinPos;
                shader.uniforms.uWinNorm = heroSpillUniforms.uWinNorm;
                shader.uniforms.uWinPower = heroSpillUniforms.uWinPower;
                shader.uniforms.uWinSpillScale = heroSpillUniforms.uWinSpillScale;
                shader.uniforms.uWinTime = heroSpillUniforms.uTime;
                shader.vertexShader = shader.vertexShader
                  .replace(
                    '#include <common>',
                    '#include <common>\nvarying vec3 vCabWorld;\nvarying vec3 vCabNormal;'
                  )
                  .replace(
                    '#include <begin_vertex>',
                    /* glsl */ `
                    #include <begin_vertex>
                    vCabWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
                    vCabNormal = normalize(mat3(modelMatrix) * objectNormal);
                    `
                  );
                shader.fragmentShader = shader.fragmentShader
                  .replace(
                    '#include <common>',
                    /* glsl */ `
                    #include <common>
                    varying vec3 vCabWorld;
                    varying vec3 vCabNormal;
                    uniform vec3 uWinPos[7];
                    uniform vec3 uWinNorm[7];
                    uniform float uWinPower[7];
                    uniform float uWinSpillScale;
                    uniform float uWinTime;
                    `
                  )
                  .replace(
                    '#include <map_fragment>',
                    /* glsl */ `
                    #include <map_fragment>
                    // Ground foundation strip (y < 0.74m) in dark mossy river stone so zero bright white plinth shows!
                    float plinthMask = 1.0 - smoothstep(0.46, 0.78, vCabWorld.y);
                    float stoneMottle = sin(vCabWorld.x * 6.5 + vCabWorld.z * 5.2) * cos(vCabWorld.x * 13.0 - vCabWorld.y * 18.0) * 0.5 + 0.5;
                    vec3 mossyBase = mix(vec3(0.055, 0.062, 0.058), vec3(0.095, 0.115, 0.088), stoneMottle);
                    // Suppress bright plaster/whitewash strips along base & weather logs cooler outside the porch lantern!
                    float brightLuma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
                    float whiteSuppress = smoothstep(0.32, 0.62, brightLuma) * plinthMask;
                    diffuseColor.rgb = mix(diffuseColor.rgb, mossyBase, max(plinthMask * 0.78, whiteSuppress * 0.94));
                    // Darken bright gable ornament & chunky yellow-orange window sills into aged Pacific NW cedar
                    float yellowTrim = smoothstep(0.06, 0.25, diffuseColor.r - diffuseColor.b) * smoothstep(0.09, 0.32, diffuseColor.g);
                    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.42, 0.38, 0.36), yellowTrim * 0.80);
                    // Subtle cool blue-slate night bias across non-porch upper logs so lantern & windows pop
                    float upperWall = smoothstep(0.85, 2.2, vCabWorld.y);
                    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.86, 0.94, 1.08), upperWall * 0.28);
                    // Subtle grass-line contact AO darkening right where cabin meets soil
                    diffuseColor.rgb *= mix(0.48, 1.0, smoothstep(0.02, 0.65, vCabWorld.y));
                    `
                  )
                  .replace(
                    '#include <lights_fragment_end>',
                    /* glsl */ `
                    #include <lights_fragment_end>
                    // Analytical warm 2400K spill from all 7 window openings directly onto real 3D logs, sills & frames!
                    if (uWinSpillScale > 0.001) {
                      vec3 winN = normalize(vCabNormal);
                      vec3 winV = normalize(cameraPosition - vCabWorld);
                      vec3 winDiff = vec3(0.0);
                      vec3 winSpec = vec3(0.0);
                      vec3 winWarm = vec3(1.0, 0.50, 0.16);
                      for (int wi = 0; wi < 7; wi++) {
                        vec3 wn = uWinNorm[wi];
                        vec3 emitPos = uWinPos[wi] + wn * 0.26;
                        vec3 toSurf = vCabWorld - emitPos;
                        float d = length(toSurf);
                        // Keep spill strictly on exterior side of the wall opening (never bleeding inside backfaces)
                        float frontPlane = dot(vCabWorld - uWinPos[wi], wn);
                        if (d < 2.25 && frontPlane > -0.22) {
                          vec3 dir = toSurf / max(d, 0.001);
                          // Wrap generously on upward-facing sills & round log crowns flanking/beneath the window
                          float ndl = clamp(dot(winN, -dir) * 0.72 + 0.28, 0.0, 1.0);
                          float underSill = smoothstep(0.48, -0.35, vCabWorld.y - uWinPos[wi].y);
                          float wallWrap = smoothstep(-0.22, 0.05, frontPlane);
                          float flicker = 0.96 + 0.04 * sin(uWinTime * 3.1 + float(wi) * 2.13);
                          float atten = 1.0 / (1.0 + d * d * 2.8);
                          float cutoff = smoothstep(2.65, 0.45, d);
                          float w = uWinPower[wi] * wallWrap * ndl * atten * cutoff * flicker * (0.70 + 0.34 * underSill);
                          winDiff += winWarm * w;
                          vec3 H = normalize(-dir + winV);
                          float specPow = mix(24.0, 6.0, clamp(roughnessFactor, 0.0, 1.0));
                          float spec = pow(max(dot(winN, H), 0.0), specPow);
                          winSpec += winWarm * spec * w * 0.24;
                        }
                      }
                      reflectedLight.directDiffuse += diffuseColor.rgb * winDiff * uWinSpillScale * 1.12;
                      reflectedLight.directSpecular += winSpec * uWinSpillScale;
                    }
                    `
                  );
              };
              raw.customProgramCacheKey = () => 'izba-night-moss-plinth-v4';
            }
            raw.needsUpdate = true;
            extShellMaterials.push(raw);
          } else if (mn.includes('cutout')) {
            raw.alphaTest = 0.42;
            raw.alphaToCoverage = true;
            raw.transparent = false;
            raw.depthWrite = true;
            raw.side = DoubleSide;
            raw.needsUpdate = true;
          }
          applyHeightFog(raw, 9.5);
        }
        const skipShadow = noShadowRe.test(mesh.name || '');
        mesh.castShadow = !skipShadow;
        mesh.receiveShadow = !skipShadow;
      });

      // Hide legacy procedural cabin shell, old door, old windows, old porch chair/stool/rack
      legacyExtShellGroup.visible = false;
      doorPivot.visible = false;
      doorWarmBack.visible = false;
      chair.visible = false;
      stool.visible = false;
      rack.visible = false;
      for (const w of exteriorWindows) {
        w.trimGroup.visible = false;
        w.roomMesh.visible = false;
        w.glassMesh.visible = false;
      }

      // ── 3-Layer AAA Recessed Cabin Windows: Ray-Box 3D Parallax Rooms + Real Log Spill + Wavy Fresnel Glass ──
      interface HeroWindowDef {
        cx: number;
        cy: number;
        cz: number;
        w: number;
        h: number;
        rotY: number;
        depth: number;
        roomId: number;
        power: number;
      }
      const heroWinDefs: readonly HeroWindowDef[] = [
        { cx: -1.326, cy: 1.749, cz: 3.195, w: 0.78, h: 0.96, rotY: 0, depth: 2.05, roomId: 0, power: 0.96 },
        { cx: 0.90, cy: 1.749, cz: 3.195, w: 0.78, h: 0.96, rotY: 0, depth: 2.45, roomId: 1, power: 1.18 },
        { cx: 3.126, cy: 1.749, cz: 3.195, w: 0.78, h: 0.96, rotY: 0, depth: 1.95, roomId: 2, power: 1.04 },
        { cx: 0.90, cy: 4.053, cz: 3.19, w: 0.56, h: 0.68, rotY: 0, depth: 1.65, roomId: 3, power: 0.64 },
        { cx: 4.79, cy: 1.791, cz: -0.308, w: 0.64, h: 0.78, rotY: Math.PI / 2, depth: 1.9, roomId: 2, power: 0.88 },
        { cx: 0.90, cy: 1.769, cz: -3.19, w: 0.60, h: 0.74, rotY: Math.PI, depth: 2.2, roomId: 1, power: 0.80 },
        { cx: -5.36, cy: 1.45, cz: -0.598, w: 0.54, h: 0.66, rotY: -Math.PI / 2, depth: 1.8, roomId: 0, power: 0.78 },
      ];

      // Feed exact world-space window emitters to izba_opaque_wood_and_stone log/sill spill patch
      heroWinDefs.forEach((wd, idx) => {
        heroSpillUniforms.uWinPos.value[idx]!.set(wd.cx, groundY + wd.cy, wd.cz);
        heroSpillUniforms.uWinNorm.value[idx]!.set(Math.sin(wd.rotY), 0, Math.cos(wd.rotY));
        heroSpillUniforms.uWinPower.value[idx] = wd.power;
      });
      heroSpillUniforms.uWinSpillScale.value = 1.0;

      // Layer 1 Material: True 2-stage ray-box Interior Mapping (17cm thick log-wall jamb reveal + spacious 3D room + gathered backlit sheer curtains)
      heroRoomMat = new ShaderMaterial({
        precision: 'highp',
        side: FrontSide,
        uniforms: {
          uTime: { value: 0.0 },
          uIntensity: { value: 1.0 },
          uTint: { value: new Color('#ffba73') },
          uFogColor: { value: new Color('#111b27') },
          uFogDensity: { value: 0.0195 },
          uFogHeight: { value: 9.5 },
        },
        vertexShader: /* glsl */ `
          attribute vec3 aWinCenter;
          attribute vec3 aWinRight;
          attribute vec3 aWinUp;
          attribute vec3 aWinNormal;
          attribute vec2 aWinSize;
          attribute vec2 aWinMeta;

          varying vec2 vUv;
          varying vec2 vWinSize;
          varying vec2 vWinMeta;
          varying vec3 vCamLocal;
          varying vec3 vP;
          varying vec3 vWorldPos;
          varying float vFogDepth;

          void main() {
            vUv = uv;
            vWinSize = aWinSize;
            vWinMeta = aWinMeta;

            vec3 winWorldCenter = (modelMatrix * vec4(aWinCenter, 1.0)).xyz;
            vec3 R = normalize(mat3(modelMatrix) * aWinRight);
            vec3 U = normalize(mat3(modelMatrix) * aWinUp);
            vec3 N = normalize(mat3(modelMatrix) * aWinNormal);
            vec3 relCam = cameraPosition - winWorldCenter;

            vCamLocal = vec3(dot(relCam, R), dot(relCam, U), dot(relCam, N));
            vP = vec3((uv - 0.5) * aWinSize, 0.0);

            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            vec4 mv = viewMatrix * wp;
            vFogDepth = -mv.z;
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: /* glsl */ `
          precision highp float;

          uniform float uTime;
          uniform float uIntensity;
          uniform vec3 uTint;
          uniform vec3 uFogColor;
          uniform float uFogDensity;
          uniform float uFogHeight;

          varying vec2 vUv;
          varying vec2 vWinSize;
          varying vec2 vWinMeta;
          varying vec3 vCamLocal;
          varying vec3 vP;
          varying vec3 vWorldPos;
          varying float vFogDepth;

          float hash21(vec2 p) {
            p = fract(p * vec2(123.34, 456.21));
            p += dot(p, p + 45.32);
            return fract(p.x * p.y);
          }

          float vnoise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            float a = hash21(i);
            float b = hash21(i + vec2(1.0, 0.0));
            float c = hash21(i + vec2(0.0, 1.0));
            float d = hash21(i + vec2(1.0, 1.0));
            return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
          }

          vec3 timberPlanks(vec2 uv, float freq, float grainScale) {
            float row = floor(uv.y * freq);
            float rowF = fract(uv.y * freq);
            float seam = smoothstep(0.0, 0.075, rowF) * smoothstep(1.0, 0.925, rowF);
            float grain = vnoise(vec2(uv.x * grainScale + row * 3.17, uv.y * freq * 3.4));
            float plankVar = 0.72 + 0.36 * hash21(vec2(row, 1.7));
            return vec3(0.145, 0.064, 0.026) * plankVar * (0.68 + 0.40 * grain) * (0.18 + 0.82 * seam);
          }

          void main() {
            float roomDepth = vWinMeta.x;
            float roomId = vWinMeta.y;
            float isStudy = step(abs(roomId - 0.0), 0.25);
            float isHearth = step(abs(roomId - 1.0), 0.25);
            float isNook = step(abs(roomId - 2.0), 0.25);
            float isAttic = step(abs(roomId - 3.0), 0.25);

            vec3 rd = normalize(vP - vCamLocal);
            vec3 safeRd = vec3(
              abs(rd.x) < 1e-4 ? (rd.x < 0.0 ? -1e-4 : 1e-4) : rd.x,
              abs(rd.y) < 1e-4 ? (rd.y < 0.0 ? -1e-4 : 1e-4) : rd.y,
              min(rd.z, -1e-4)
            );
            vec3 invRd = 1.0 / safeRd;

            // Gentle unique per-room tungsten/hearth flicker
            float flick = 0.96 + 0.032 * sin(uTime * 2.8 + roomId * 3.7)
                        + 0.016 * sin(uTime * 6.9 + roomId * 1.9);
            float hearthFlick = 0.90 + 0.08 * sin(uTime * 5.2 + roomId)
                              + 0.045 * sin(uTime * 11.4 + roomId * 2.7);
            float roomFlick = mix(flick, hearthFlick, isHearth * 0.85);

            // Stage 1: Solid 17cm deep log-wall window reveal / jamb box
            float jambDepth = 0.17;
            vec2 hs = vWinSize * 0.5;
            float tBackJamb = -jambDepth * invRd.z;
            vec2 jSign = vec2(safeRd.x > 0.0 ? 1.0 : -1.0, safeRd.y > 0.0 ? 1.0 : -1.0);
            vec2 tWallJ = (jSign * hs - vP.xy) * invRd.xy;
            float tJamb = min(min(tWallJ.x, tWallJ.y), tBackJamb);

            vec3 roomCol = vec3(0.0);
            float isJambHit = step(tJamb, tBackJamb - 0.0005);

            if (isJambHit > 0.5) {
              vec3 hp = vP + rd * tJamb;
              float hitBottom = step(tWallJ.y, tWallJ.x) * step(safeRd.y, 0.0);
              float hitTop = step(tWallJ.y, tWallJ.x) * step(0.0, safeRd.y);
              float woodGrain = 0.72 + 0.38 * vnoise(vec2(hp.x * 16.0 + hp.y * 16.0, hp.z * 32.0));
              // Inner edge nearest the lit room catches bright golden bounce; outer sash stays dark walnut!
              float depthBounce = smoothstep(-0.005, -jambDepth, hp.z);
              float cornerAO = smoothstep(0.0, 0.08, min(hs.x - abs(hp.x), hs.y - abs(hp.y)) + 0.02);
              vec3 jambAlbedo = vec3(0.075, 0.042, 0.024) * woodGrain;
              vec3 sillBoost = mix(vec3(0.62, 0.36, 0.17), vec3(1.18, 0.68, 0.30), hitBottom);
              sillBoost *= mix(1.0, 0.38, hitTop);
              float roomAmp = mix(1.0, 0.62, isAttic);
              roomCol = jambAlbedo * (0.14 + 2.6 * depthBounce * roomAmp) * sillBoost * uTint * (0.58 + 0.42 * cornerAO);
              // Faint golden rim catch right along the beveled wooden sill edge
              roomCol += hitBottom * uTint * vec3(0.32, 0.16, 0.05) * pow(depthBounce, 1.8) * roomAmp;
            } else {
              // Stage 2: Spacious interior cabin room behind the 17cm wall thickness
              vec3 p0 = vP + rd * tBackJamb;
              float rx0 = -hs.x - 0.58;
              float rx1 = hs.x + 0.58;
              float ry0 = -hs.y - 0.44;
              float ry1 = hs.y + (isAttic > 0.5 ? 0.30 : 0.54);
              float zBack = -roomDepth;

              float tZ = (zBack - p0.z) * invRd.z;
              float tX = ((safeRd.x > 0.0 ? rx1 : rx0) - p0.x) * invRd.x;
              float tY = ((safeRd.y > 0.0 ? ry1 : ry0) - p0.y) * invRd.y;
              float tRoom = min(tZ, min(tX, tY));
              vec3 hp = p0 + rd * tRoom;

              // Practical 3D light anchor per unique room (world-coherent position inside the box!)
              vec3 lampPos = vec3(-0.34, -0.06, -roomDepth * 0.62); // Room 0: desk lamp back-left
              vec3 lampCol = vec3(1.0, 0.68, 0.32);
              if (isHearth > 0.5) {
                lampPos = vec3(0.18, -0.18, -roomDepth * 0.72); // Room 1: hearth + warm low table glow
                lampCol = vec3(1.0, 0.52, 0.20);
              } else if (isNook > 0.5) {
                lampPos = vec3(0.32, 0.02, -roomDepth * 0.58); // Room 2: reading lamp back-right
                lampCol = vec3(1.0, 0.72, 0.38);
              } else if (isAttic > 0.5) {
                lampPos = vec3(-0.14, -0.08, -roomDepth * 0.54); // Room 3: dim attic lantern
                lampCol = vec3(1.0, 0.58, 0.24);
              }

              float distLamp = length(hp - lampPos);
              float lampFalloff = 1.0 / (0.26 + distLamp * distLamp * 2.55);
              float ambFill = isAttic > 0.5 ? 0.11 : 0.10;

              // Determine hit face normal for real 3D lighting & wood planks
              vec3 hitN = vec3(0.0, 0.0, 1.0);
              vec3 albedo = vec3(0.14, 0.062, 0.026);
              if (tZ <= tX && tZ <= tY) {
                hitN = vec3(0.0, 0.0, 1.0);
                vec2 wallUv = vec2((hp.x - rx0) / (rx1 - rx0), (hp.y - ry0) / (ry1 - ry0));
                albedo = timberPlanks(wallUv, 7.5, 9.0);
                // Architectural back-wall details unique to each room!
                if (isStudy > 0.5) {
                  // Dark walnut framed wall sketch near center-right
                  float pic = step(abs(hp.x - 0.14), 0.24) * step(abs(hp.y - 0.16), 0.20);
                  float picIn = step(abs(hp.x - 0.14), 0.19) * step(abs(hp.y - 0.16), 0.15);
                  albedo = mix(albedo, vec3(0.032, 0.016, 0.008), pic);
                  albedo = mix(albedo, vec3(0.22, 0.16, 0.10), picIn * 0.72);
                } else if (isHearth > 0.5) {
                  // Crisp dark fieldstone chimney breast on right + rich hearth fire bounce low down
                  float hearthCol = step(0.12, hp.x) * step(hp.x, 0.74);
                  float stNoise = vnoise(hp.xy * 13.0) * 0.65 + vnoise(hp.xy * 28.0) * 0.35;
                  albedo = mix(albedo, vec3(0.075, 0.058, 0.048) * (0.58 + 0.52 * stNoise), hearthCol * 0.90);
                  // Warm subtle firebox reflection tucked low on right stone wall (no bright semicircle dome on sill!)
                  vec2 fbp = vec2(hp.x - 0.46, hp.y - ry0 - 0.08);
                  float fireGlow = exp(-dot(fbp * vec2(2.6, 2.1), fbp * vec2(2.6, 2.1)) * 2.4);
                  roomCol += vec3(1.15, 0.38, 0.08) * fireGlow * roomFlick * 0.48;
                } else if (isNook > 0.5) {
                  // Tall dark bookcase edge hugging far left back wall
                  float caseM = step(hp.x, -0.18) * step(hp.y, 0.46);
                  float shelves = smoothstep(0.04, 0.10, abs(fract(hp.y * 5.2) - 0.5));
                  albedo = mix(albedo, vec3(0.032, 0.015, 0.008) * (0.35 + 0.65 * shelves), caseM * 0.88);
                } else {
                  // Dim pitched attic rafters across back gable
                  float roofL = smoothstep(0.02, -0.06, hp.y - (0.38 - abs(hp.x) * 0.68));
                  albedo *= mix(0.12, 1.0, roofL);
                }
              } else if (tX <= tY) {
                hitN = vec3(safeRd.x > 0.0 ? -1.0 : 1.0, 0.0, 0.0);
                vec2 sideUv = vec2((-hp.z) / roomDepth, (hp.y - ry0) / (ry1 - ry0));
                albedo = timberPlanks(sideUv, 7.5, 6.0) * 0.86;
                // Bookshelf / cabinet recess on right wall of Room 0
                if (isStudy > 0.5 && safeRd.x > 0.0) {
                  float sh = smoothstep(0.05, 0.12, abs(fract(hp.y * 5.5) - 0.5));
                  albedo *= (0.35 + 0.45 * sh);
                }
              } else if (safeRd.y > 0.0) {
                // Ceiling beams (deep moody overhead timber rafters)
                hitN = vec3(0.0, -1.0, 0.0);
                vec2 ceilUv = vec2((hp.x - rx0) / (rx1 - rx0), (-hp.z) / roomDepth);
                float joist = smoothstep(0.14, 0.24, abs(fract(ceilUv.y * 4.0) - 0.5));
                albedo = timberPlanks(ceilUv, 6.0, 8.0) * (0.28 + 0.35 * joist) * 0.48;
              } else {
                // Wide oak plank floor catching warm specular sheen from lamp/hearth
                hitN = vec3(0.0, 1.0, 0.0);
                vec2 floorUv = vec2((-hp.z) / roomDepth, (hp.x - rx0) / (rx1 - rx0));
                albedo = timberPlanks(floorUv, 8.5, 10.0) * 1.12;
                float rug = step(abs(hp.x), 0.52) * step(abs(hp.z + roomDepth * 0.55), 0.55);
                albedo = mix(albedo, vec3(0.20, 0.072, 0.042), rug * 0.68);
              }

              // Real corner AO inside the 3D room box so depth reads crisply!
              float aoX = smoothstep(0.0, 0.30, min(hp.x - rx0, rx1 - hp.x));
              float aoY = smoothstep(0.0, 0.28, min(hp.y - ry0, ry1 - hp.y));
              float aoZ = smoothstep(0.0, 0.32, hp.z - zBack);
              float boxAO = 0.24 + 0.76 * clamp(aoX * 0.48 + aoY * 0.42 + aoZ * 0.52, 0.0, 1.0);
              // Deep subtle shadow corners (warm/cool chiaroscuro without washing out blacks!)
              vec3 coolBounce = vec3(0.014, 0.022, 0.036) * (1.0 - clamp(lampFalloff * 0.75, 0.0, 1.0));
              vec3 toLamp = normalize(lampPos - hp);
              float ndl = max(dot(hitN, toLamp), 0.0) * 0.80 + 0.20;
              vec3 richTint = vec3(1.0, 0.68, 0.36);
              roomCol += albedo * (lampCol * richTint * uTint * lampFalloff * ndl * 3.15 + vec3(ambFill, ambFill * 0.55, ambFill * 0.28) * uTint + coolBounce) * boxAO * roomFlick;

              // Ray-billboard crisp glowing practical lamp shade & filament bulb INSIDE the 3D room!
              if (isAttic < 0.5 && isHearth < 0.5) {
                float tLamp = (lampPos.z - p0.z) * invRd.z;
                if (tLamp > 0.0 && tLamp < tRoom) {
                  vec3 lp = p0 + rd * tLamp - lampPos;
                  float shadeW = mix(0.145, 0.095, clamp((lp.y + 0.08) / 0.19, 0.0, 1.0));
                  float shade = smoothstep(shadeW + 0.012, shadeW - 0.006, abs(lp.x))
                              * smoothstep(-0.085, -0.070, lp.y)
                              * smoothstep(0.115, 0.100, lp.y);
                  float shadeGrad = 0.72 + 0.48 * exp(-lp.y * lp.y * 260.0);
                  float halo = exp(-dot(lp.xy, lp.xy) * 18.0) * 0.34;
                  float stem = step(abs(lp.x), 0.018) * step(lp.y, -0.075) * step(-0.36, lp.y);
                  float base = step(abs(lp.x), 0.085) * step(lp.y, -0.32) * step(-0.38, lp.y);
                  roomCol = mix(roomCol, vec3(0.04, 0.02, 0.01), max(stem, base) * 0.92);
                  // Crisp warm linen lamp shade + subtle tight bloom halo (never a foggy white ball!)
                  roomCol = mix(roomCol, lampCol * vec3(1.12, 0.88, 0.52) * shadeGrad * 1.48 * roomFlick, shade);
                  roomCol += lampCol * halo * roomFlick;
                }
              } else if (isHearth > 0.5) {
                // Crisp forged-iron hanging oil lantern with small glowing glass globe & warm filament
                vec3 lanternP = vec3(-0.18, 0.16, -roomDepth * 0.48);
                float tL = (lanternP.z - p0.z) * invRd.z;
                if (tL > 0.0 && tL < tRoom) {
                  vec3 lp = p0 + rd * tL - lanternP;
                  float cord = step(abs(lp.x), 0.007) * step(0.09, lp.y);
                  float cap = smoothstep(0.095, 0.075, abs(lp.x)) * smoothstep(0.06, 0.09, lp.y) * smoothstep(0.11, 0.09, lp.y);
                  float cage = smoothstep(0.062, 0.052, abs(lp.x)) * smoothstep(-0.07, -0.055, lp.y) * smoothstep(0.065, 0.05, lp.y);
                  float glassCore = exp(-dot(lp.xy * vec2(1.15, 0.9), lp.xy * vec2(1.15, 0.9)) * 220.0);
                  float halo = exp(-dot(lp.xy, lp.xy) * 18.0) * 0.28;
                  roomCol = mix(roomCol, vec3(0.032, 0.018, 0.01), max(cord, cap) * 0.92);
                  roomCol += vec3(1.0, 0.62, 0.22) * (cage * 0.52 + glassCore * 1.75 + halo) * flick;
                }
              } else {
                // Warm poetic attic lantern glow (visible clearly once straight-on haze is removed!)
                vec3 atticP = vec3(-0.06, -0.06, -roomDepth * 0.48);
                float tA = (atticP.z - p0.z) * invRd.z;
                if (tA > 0.0 && tA < tRoom) {
                  vec3 lp = p0 + rd * tA - atticP;
                  float flame = exp(-dot(lp.xy, lp.xy) * 110.0);
                  float halo = exp(-dot(lp.xy, lp.xy) * 14.0) * 0.55;
                  roomCol += vec3(1.0, 0.60, 0.22) * (flame * 1.55 + halo) * flick;
                }
              }

              // Soft mid-depth foreground shadow vignette (avoids blocky square silhouettes at bottom corners!)
              float zMid = -jambDepth - 0.38;
              float tMid = (zMid - vP.z) * invRd.z;
              if (tMid > tBackJamb && tMid < tBackJamb + tRoom) {
                vec3 mp = vP + rd * tMid;
                float furn = 0.0;
                if (isStudy > 0.5) {
                  furn = smoothstep(-0.34, -0.48, mp.y) * smoothstep(-0.06, 0.24, mp.x);
                } else if (isHearth > 0.5) {
                  furn = smoothstep(-0.32, -0.48, mp.y) * smoothstep(0.10, -0.22, mp.x);
                } else if (isNook > 0.5) {
                  furn = smoothstep(-0.36, -0.48, mp.y) * smoothstep(0.12, -0.20, mp.x);
                }
                roomCol = mix(roomCol, vec3(0.028, 0.014, 0.008) * (0.55 + 0.45 * lampFalloff), furn * 0.48);
              }
            }

            // Stage 3: Translucent gathered linen sheer curtains recessed at z = -0.075 (true parallax behind outer glass!)
            float tCurt = -0.075 * invRd.z;
            if (tCurt > 0.0 && tCurt < tJamb && isAttic < 0.5) {
              vec3 cp = vP + rd * tCurt;
              vec2 cuv = cp.xy / vWinSize + 0.5;
              if (cuv.x > 0.0 && cuv.x < 1.0 && cuv.y > 0.0 && cuv.y < 1.0) {
                float cwL = isStudy > 0.5 ? 0.22 : isHearth > 0.5 ? 0.26 : 0.24;
                float cwR = isStudy > 0.5 ? 0.27 : isHearth > 0.5 ? 0.23 : 0.20;
                float gather = 0.052 * pow(abs(cuv.y - 0.34), 1.35) - 0.028 * (1.0 - cuv.y);
                float edgeL = smoothstep(cwL + gather + 0.035, cwL + gather - 0.055, cuv.x);
                float edgeR = smoothstep(1.0 - cwR - gather - 0.035, 1.0 - cwR - gather + 0.055, cuv.x);
                float curtMask = clamp(max(edgeL, edgeR), 0.0, 1.0);
                float pleat = 0.42 + 0.58 * sin(cuv.x * 78.0 + sin(cuv.y * 5.2) * 1.2 + roomId * 2.1);
                // Bright warm translucent backlit edge where room lamp shines through thin gathered linen!
                float backlitEdge = pow(clamp(1.0 - abs(cuv.x - (cuv.x < 0.5 ? cwL : 1.0 - cwR)) * 6.5, 0.0, 1.0), 1.7);
                vec3 curtDark = vec3(0.065, 0.030, 0.014) * pleat;
                vec3 curtLit = uTint * vec3(0.68, 0.36, 0.14) * (0.42 + 0.58 * pleat);
                vec3 curtCol = mix(curtDark, curtLit, 0.28 + 0.72 * backlitEdge) * roomFlick;
                roomCol = mix(roomCol, curtCol, curtMask * (0.62 + 0.26 * (1.0 - backlitEdge)));
              }
            }

            // Perimeter sash AO darkening so window panes sit deeply embedded inside the timber crossbars
            float sashAO = smoothstep(0.0, 0.13, vUv.x) * smoothstep(1.0, 0.87, vUv.x)
                         * smoothstep(0.0, 0.12, vUv.y) * smoothstep(1.0, 0.82, vUv.y);
            vec3 finalCol = roomCol * (0.46 + 0.54 * sashAO) * uIntensity;
            finalCol *= mix(1.0, 0.92, isAttic);

            // Height-based exponential valley fog matching scene atmosphere
            float distFog = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
            float hFog = 1.0 - smoothstep(0.0, uFogHeight, vWorldPos.y);
            float combinedFog = clamp(distFog * mix(0.72, 1.0, hFog), 0.0, 1.0);
            finalCol = mix(finalCol, uFogColor, combinedFog);

            gl_FragColor = vec4(clamp(finalCol, 0.0, 1.9), 1.0);
          }
        `,
      });

      const mullionMatHero = new MeshStandardMaterial({
        color: '#1b110b',
        roughness: 0.64,
        metalness: 0.06,
        envMapIntensity: 0.65,
      });

      // Layer 3 Material: Antique hand-blown wavy crown glass with Schlick Fresnel (F0=0.04),
      // reflected night sky + pine treeline + soft moon/campfire glints & sash-corner patina!
      heroGlassMat = new ShaderMaterial({
        precision: 'highp',
        transparent: true,
        depthWrite: false,
        side: FrontSide,
        uniforms: {
          uSkyZenith: { value: new Color('#09101d') },
          uSkyMid: { value: new Color('#142032') },
          uSkyHorizon: { value: new Color('#223448') },
          uMoonDir: { value: new Vector3(-0.08, 0.34, -0.935).normalize() },
          uBonfireWorld: { value: new Vector3(7.6, 1.05, 4.6) },
          uReflectStrength: { value: 1.0 },
          uFogColor: { value: new Color('#111b27') },
          uFogDensity: { value: 0.0195 },
          uFogHeight: { value: 9.5 },
        },
        vertexShader: /* glsl */ `
          attribute vec2 aWinMeta;
          varying vec2 vUv;
          varying vec2 vWinMeta;
          varying vec3 vWorldNormal;
          varying vec3 vWorldPos;
          varying float vFogDepth;

          void main() {
            vUv = uv;
            vWinMeta = aWinMeta;
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            vWorldNormal = normalize(mat3(modelMatrix) * normal);
            vec4 mv = viewMatrix * wp;
            vFogDepth = -mv.z;
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: /* glsl */ `
          precision highp float;

          uniform vec3 uSkyZenith;
          uniform vec3 uSkyMid;
          uniform vec3 uSkyHorizon;
          uniform vec3 uMoonDir;
          uniform vec3 uBonfireWorld;
          uniform float uReflectStrength;
          uniform vec3 uFogColor;
          uniform float uFogDensity;
          uniform float uFogHeight;

          varying vec2 vUv;
          varying vec2 vWinMeta;
          varying vec3 vWorldNormal;
          varying vec3 vWorldPos;
          varying float vFogDepth;

          void main() {
            vec3 N = normalize(vWorldNormal);
            vec3 V = normalize(cameraPosition - vWorldPos);

            // Subtle antique hand-blown crown-glass wave normal perturbation (per-window seed)
            float seed = vWinMeta.y * 2.31;
            float w1 = sin(vUv.x * 11.0 + vUv.y * 4.5 + seed) * cos(vUv.y * 9.0 - seed);
            float w2 = sin(vUv.x * 19.0 - vUv.y * 13.0 + seed * 1.7) * 0.45;
            vec3 tangent = normalize(abs(N.y) < 0.9 ? cross(vec3(0.0, 1.0, 0.0), N) : vec3(1.0, 0.0, 0.0));
            vec3 bitan = normalize(cross(N, tangent));
            vec3 nw = normalize(N + tangent * ((w1 + w2) * 0.036) + bitan * ((w1 - w2) * 0.028));

            float NoV = clamp(dot(nw, V), 0.0, 1.0);
            // Physical dielectric Schlick Fresnel (glass F0 = 0.04)
            float fresnel = 0.04 + 0.96 * pow(1.0 - NoV, 5.0);

            // World-space sky + jagged distant pine treeline reflection
            vec3 R = reflect(-V, nw);
            float skyT = clamp(R.y * 1.85 + 0.14, 0.0, 1.0);
            vec3 skyRefl = mix(uSkyHorizon, uSkyMid, smoothstep(0.0, 0.48, skyT));
            skyRefl = mix(skyRefl, uSkyZenith, smoothstep(0.45, 1.0, skyT));

            float az = atan(R.x, R.z);
            float treeLine = 0.04 + 0.085 * abs(sin(az * 9.0 + 0.6)) + 0.045 * sin(az * 23.0 + 1.4);
            float isTree = 1.0 - smoothstep(treeLine - 0.015, treeLine + 0.03, R.y);
            vec3 envRefl = mix(skyRefl * 1.38, vec3(0.018, 0.028, 0.042), isTree * 0.85);

            // Crisp moon/sky specular glint across wavy glass
            vec3 moonR = normalize(vec3(uMoonDir.x * 0.85, max(0.15, uMoonDir.y), abs(uMoonDir.z)));
            float moonSpec = pow(max(dot(R, moonR), 0.0), 42.0) * 0.55;
            envRefl += vec3(0.72, 0.84, 1.0) * moonSpec;

            // Subtle warm campfire grazing glint on outer glass facing the clearing fire
            vec3 toFire = normalize(uBonfireWorld - vWorldPos);
            float fireGlint = pow(max(dot(R, toFire), 0.0), 16.0) * smoothstep(-0.1, 0.6, dot(N, toFire));
            envRefl += vec3(1.0, 0.52, 0.18) * fireGlint * 0.48;

            // Subtle antique sash-corner dust patina (kept crystal-clear straight-on, visible only in outer corners!)
            float edgeD = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
            float dust = smoothstep(0.14, 0.0, edgeD) * 0.065;
            vec3 dustCol = mix(vec3(0.28, 0.19, 0.12), uSkyHorizon * 1.1, 0.45);

            // Crystal-clear straight-on (~3.5%), strong grazing Fresnel sky/pine reflection (~45–60% at 45–75 deg)!
            float grazing = pow(1.0 - NoV, 4.0);
            float alpha = clamp((fresnel * 0.55 + grazing * 0.48 + dust * 0.55) * uReflectStrength, 0.0, 0.62);
            vec3 col = mix(envRefl, dustCol, dust);

            float distFog = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
            float hFog = 1.0 - smoothstep(0.0, uFogHeight, vWorldPos.y);
            float combinedFog = clamp(distFog * mix(0.72, 1.0, hFog), 0.0, 1.0);
            col = mix(col, uFogColor, combinedFog);

            gl_FragColor = vec4(col, alpha);
          }
        `,
      });

      // Soft terrain-hugging warm ground light-pool spilled onto grass/soil directly below the 3 front windows
      heroGroundSpillMat = new ShaderMaterial({
        precision: 'highp',
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        uniforms: {
          uColor: { value: new Color(1.0, 0.58, 0.22) },
          uOpacity: { value: 0.13 },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          precision highp float;
          uniform vec3 uColor;
          uniform float uOpacity;
          varying vec2 vUv;
          void main() {
            vec2 p = vUv * 2.0 - 1.0;
            // Four-edge smooth mask guaranteeing zero visible border seams!
            float e = smoothstep(0.0, 0.30, vUv.x) * smoothstep(1.0, 0.70, vUv.x)
                    * smoothstep(0.0, 0.30, vUv.y) * smoothstep(1.0, 0.70, vUv.y);
            float g = exp(-dot(p * vec2(1.0, 1.15), p * vec2(1.0, 1.15)) * 3.8) * e;
            gl_FragColor = vec4(uColor * g * uOpacity, 1.0);
          }
        `,
      });

      heroWindowMats.push(heroRoomMat, mullionMatHero, heroGlassMat, heroGroundSpillMat);
      applyHeightFog(mullionMatHero, 9.5);
      const heroWinGroup = new Group();
      heroWinGroup.name = 'hero-recessed-windows';

      const innerGeos: BufferGeometry[] = [];
      const mullionGeos: BufferGeometry[] = [];
      const glassGeos: BufferGeometry[] = [];
      const spillGeos: BufferGeometry[] = [];
      const winXform = new Matrix4();

      const pushConstVecAttr = (geo: BufferGeometry, name: string, count: number, values: number[]) => {
        const arr = new Float32Array(count * values.length);
        for (let i = 0; i < count; i++) {
          for (let k = 0; k < values.length; k++) arr[i * values.length + k] = values[k]!;
        }
        geo.setAttribute(name, new BufferAttribute(arr, values.length));
      };

      const addHeroWindowGlow = (wd: HeroWindowDef) => {
        const { cx, cy, cz, w, h, rotY, depth, roomId } = wd;
        winXform.makeRotationY(rotY).setPosition(cx, cy, cz);

        // Layer 1: Parallax room plane recessed flush inside carved casing (z = -0.008)
        const innerGeo = new PlaneGeometry(w - 0.008, h - 0.008);
        const vCount = innerGeo.attributes.position!.count;
        pushConstVecAttr(innerGeo, 'aWinCenter', vCount, [cx, cy, cz]);
        pushConstVecAttr(innerGeo, 'aWinRight', vCount, [Math.cos(rotY), 0, -Math.sin(rotY)]);
        pushConstVecAttr(innerGeo, 'aWinUp', vCount, [0, 1, 0]);
        pushConstVecAttr(innerGeo, 'aWinNormal', vCount, [Math.sin(rotY), 0, Math.cos(rotY)]);
        pushConstVecAttr(innerGeo, 'aWinSize', vCount, [w - 0.008, h - 0.008]);
        pushConstVecAttr(innerGeo, 'aWinMeta', vCount, [depth, roomId]);
        innerGeo.translate(0, 0, -0.008);
        innerGeo.applyMatrix4(winXform);
        innerGeos.push(innerGeo);

        // Layer 2: True divided-light dark-walnut cross-mullions seated IN FRONT of the glass & flush inside casing
        const mDepth = 0.024;
        const mZ = 0.012;
        const lip = 0.022;
        const barW = 0.022;
        const fw = w - 0.008;
        const fh = h - 0.008;
        const transomY = -fh * 0.18;
        const upperH = fh * 0.5 - transomY - lip * 0.5;
        const pushMullion = (bw: number, bh: number, lx: number, ly: number) => {
          const g = new BoxGeometry(bw, bh, mDepth);
          g.translate(lx, ly, mZ);
          g.applyMatrix4(winXform);
          mullionGeos.push(g);
        };
        pushMullion(fw, lip, 0, fh * 0.5 - lip * 0.5);
        pushMullion(fw, lip, 0, -fh * 0.5 + lip * 0.5);
        pushMullion(lip, fh, -fw * 0.5 + lip * 0.5, 0);
        pushMullion(lip, fh, fw * 0.5 - lip * 0.5, 0);
        pushMullion(fw - lip * 1.4, barW, 0, transomY);
        pushMullion(barW, upperH, 0, transomY + upperH * 0.5);

        // Layer 3: Recessed antique wavy crown-glass pane BEHIND the outer walnut muntin faces (never washing bars blue!)
        const glassGeo = new PlaneGeometry(fw - 0.016, fh - 0.016);
        pushConstVecAttr(glassGeo, 'aWinMeta', glassGeo.attributes.position!.count, [depth, roomId]);
        glassGeo.translate(0, 0, 0.006);
        glassGeo.applyMatrix4(winXform);
        glassGeos.push(glassGeo);

        // Ground warm light pool under the 3 front ground-floor windows hugging terrain contour
        if (rotY === 0 && cy < 2.5) {
          const sg = new PlaneGeometry(2.6, 2.3, 6, 6);
          sg.rotateX(-Math.PI / 2);
          const posAttr = sg.attributes.position!;
          for (let i = 0; i < posAttr.count; i++) {
            const wx = cx + posAttr.getX(i);
            const wz = cz + 1.12 + posAttr.getZ(i);
            posAttr.setXYZ(i, wx, getGroundHeight(wx, wz) - groundY + 0.04, wz);
          }
          sg.computeVertexNormals();
          spillGeos.push(sg);
        }
      };

      for (const wd of heroWinDefs) addHeroWindowGlow(wd);

      // Merge into 4 minimal draw calls total (parallax rooms, mullions, wavy glass, ground pools).
      const mergedInner = mergeGeometries(innerGeos, false);
      const mergedMullions = mergeGeometries(mullionGeos, false);
      const mergedGlass = mergeGeometries(glassGeos, false);
      const mergedSpills = mergeGeometries(spillGeos, false);
      for (const g of innerGeos) g.dispose();
      for (const g of mullionGeos) g.dispose();
      for (const g of glassGeos) g.dispose();
      for (const g of spillGeos) g.dispose();
      if (mergedInner) {
        const m = new Mesh(mergedInner, heroRoomMat);
        m.name = 'hero-windows-glow';
        m.renderOrder = 0;
        heroWinGroup.add(m);
      }
      if (mergedMullions) {
        const m = new Mesh(mergedMullions, mullionMatHero);
        m.name = 'hero-windows-mullions';
        m.renderOrder = 2;
        heroWinGroup.add(m);
      }
      if (mergedGlass) {
        const m = new Mesh(mergedGlass, heroGlassMat);
        m.name = 'hero-windows-glass';
        m.renderOrder = 1;
        heroWinGroup.add(m);
      }
      if (mergedSpills) {
        const m = new Mesh(mergedSpills, heroGroundSpillMat);
        m.name = 'hero-windows-ground-spill';
        m.renderOrder = 1;
        heroWinGroup.add(m);
      }
      anchorGroup.add(heroWinGroup);

      // Re-anchor porch nameplate flush beside left door jamb (~0.18m trim gap) & scaled warm bracket lantern clear of top HUD
      lanternPivot.position.set(-4.38, 2.28, 2.02);
      plaqueGroup.position.set(-4.46, 1.5, 1.88);
      plaqueGroup.scale.setScalar(0.76);
      plaqueGroup.rotation.y = 0;

      // Attach quantized Meshopt GLB directly (skipping mergeGeometries so Interleaved/quantized buffers never drop!)
      anchorGroup.add(extShellGlb);
      anchorGroup.updateMatrixWorld(true);

      // Re-parent separated porch_entry_door onto exact LEFT vertical doorpost hinge [-4.024, 1.329, 1.619]
      const doorNode = extShellGlb.getObjectByName('porch_entry_door');
      if (doorNode) {
        porchDoorHinge = new Group();
        porchDoorHinge.name = 'porch-door-hinge-pivot';
        porchDoorHinge.position.set(-4.024, 1.329, 1.619);
        anchorGroup.add(porchDoorHinge);
        porchDoorHinge.updateMatrixWorld(true);
        porchDoorHinge.attach(doorNode);

        // Measure exact door slab bounds in hinge-local space (at closed angle = 0) so relief trim sits 100% flush!
        const doorBox = new Box3().setFromObject(doorNode);
        const invHinge = new Matrix4().copy(porchDoorHinge.matrixWorld).invert();
        doorBox.applyMatrix4(invHinge);
        const dw = doorBox.max.x - doorBox.min.x;
        const dh = doorBox.max.y - doorBox.min.y;
        const dCx = (doorBox.min.x + doorBox.max.x) * 0.5;
        const dCy = (doorBox.min.y + doorBox.max.y) * 0.5;
        const frontZ = doorBox.max.z;

        const doorTrimGrp = new Group();
        doorTrimGrp.name = 'porch-door-3d-relief';
        const reliefTimberMat = new MeshStandardMaterial({
          map: planksPbr.material.map,
          normalMap: planksPbr.material.normalMap,
          roughnessMap: planksPbr.material.roughnessMap,
          color: '#3f2a1a',
          roughness: 0.74,
          metalness: 0.03,
          envMapIntensity: 0.58,
        });
        const seamMat = new MeshStandardMaterial({
          color: '#120b06',
          roughness: 0.94,
          metalness: 0.0,
        });
        const forgeMat = new MeshStandardMaterial({
          color: '#1a1715',
          roughness: 0.36,
          metalness: 0.88,
          envMapIntensity: 1.1,
        });
        extShellMaterials.push(reliefTimberMat, seamMat, forgeMat);

        // Merge door 3D relief pieces into 3 minimal draw calls (seams, timber battens, forged iron)
        const seamGeos: BufferGeometry[] = [];
        const battenGeos: BufferGeometry[] = [];
        const ironGeos: BufferGeometry[] = [];
        const pushDoorGeo = (target: BufferGeometry[], geo: BufferGeometry, x: number, y: number, z: number, rx = 0, rz = 0) => {
          if (rx) geo.rotateX(rx);
          if (rz) geo.rotateZ(rz);
          geo.translate(x, y, z);
          const clean = geo.index ? geo.toNonIndexed() : geo;
          if (clean !== geo) geo.dispose();
          if (!clean.getAttribute('normal')) clean.computeVertexNormals();
          target.push(clean);
        };

        // 5 vertical timber plank shadow seams catching crisp lantern rake across the door face
        const plankCount = 6;
        for (let p = 1; p < plankCount; p++) {
          const px = doorBox.min.x + (dw * p) / plankCount;
          pushDoorGeo(seamGeos, new BoxGeometry(0.011, dh * 0.96, 0.008), px, dCy, frontZ + 0.003);
        }
        // 2 heavy horizontal ledge cross-battens + 1 diagonal Z-brace (matching ref_04s!)
        const railH = Math.min(0.11, dh * 0.068);
        const railD = 0.032;
        const railW = dw * 0.94;
        const topRailY = dCy + dh * 0.31;
        const botRailY = dCy - dh * 0.31;
        for (const ry of [topRailY, botRailY]) {
          pushDoorGeo(battenGeos, new BoxGeometry(railW, railH, railD), dCx, ry, frontZ + railD * 0.5 - 0.004);
        }
        const diagSpan = Math.hypot(railW * 0.82, topRailY - botRailY - railH * 0.8);
        const diagAng = Math.atan2(topRailY - botRailY - railH * 0.8, railW * 0.82);
        pushDoorGeo(battenGeos, new BoxGeometry(diagSpan, railH * 0.72, railD * 0.78), dCx, dCy, frontZ + railD * 0.36, 0, diagAng);

        // 2 forged-iron strap hinges with domed rivets + right-side iron escutcheon & hollow torus ring pull
        for (const hy of [topRailY, botRailY]) {
          const strapLen = dw * 0.48;
          pushDoorGeo(ironGeos, new BoxGeometry(strapLen, 0.038, 0.014), doorBox.min.x + strapLen * 0.5 + 0.015, hy, frontZ + railD + 0.002);
          for (const rx of [0.06, strapLen * 0.46, strapLen * 0.86]) {
            pushDoorGeo(ironGeos, new SphereGeometry(0.01, 8, 6), doorBox.min.x + rx, hy, frontZ + railD + 0.01);
          }
        }
        const latchX = doorBox.max.x - dw * 0.14;
        const latchY = dCy - dh * 0.04;
        pushDoorGeo(ironGeos, new BoxGeometry(0.052, 0.19, 0.012), latchX, latchY, frontZ + 0.01);
        pushDoorGeo(ironGeos, new TorusGeometry(0.028, 0.006, 8, 18), latchX, latchY - 0.018, frontZ + 0.028);
        pushDoorGeo(ironGeos, new CylinderGeometry(0.011, 0.013, 0.028, 10), latchX, latchY + 0.018, frontZ + 0.02, Math.PI / 2);

        const attachMerged = (geos: BufferGeometry[], mat: MeshStandardMaterial, name: string) => {
          const mGeo = mergeGeometries(geos, false);
          for (const g of geos) g.dispose();
          if (mGeo) {
            const mesh = new Mesh(mGeo, mat);
            mesh.name = name;
            doorTrimGrp.add(mesh);
          }
        };
        attachMerged(seamGeos, seamMat, 'door-relief-seams');
        attachMerged(battenGeos, reliefTimberMat, 'door-relief-battens');
        attachMerged(ironGeos, forgeMat, 'door-relief-iron');

        // Attach to doorNode's parent (porchDoorHinge) so all 3D planks/battens/iron swing cleanly with the door!
        porchDoorHinge.add(doorTrimGrp);
        porchDoorHinge.rotation.y = doorSwingOpen * 1.309;
      }

      // Warm-lit textured interior vestibule directly behind doorway (ZERO plastic glow / ZERO void!)
      const vestGrp = new Group();
      vestGrp.name = 'porch-interior-vestibule';
      vestGrp.visible = doorSwingOpen > 0.01;
      vestibuleGrp = vestGrp;
      const vestWallMat = planksPbr.material.clone();
      vestWallMat.color.set('#3a2516');
      vestWallMat.emissive.set('#220f04');
      vestWallMat.emissiveIntensity = 0.16;
      vestWallMat.roughness = 0.9;
      vestWallMat.aoMap = null;
      vestWallMat.side = DoubleSide;
      // Texture vestibule floor with dark oak planks + subtle woven rug runner edge & deeper warm glow (matches ref_04s!)
      const vestFloorMat = new MeshBasicMaterial({
        map: planksPbr.material.map,
        color: new Color('#3a2515'),
        side: DoubleSide,
      });
      const vestRugCanvas = document.createElement('canvas');
      vestRugCanvas.width = 256;
      vestRugCanvas.height = 128;
      const vctx = vestRugCanvas.getContext('2d')!;
      vctx.fillStyle = '#3c1f16';
      vctx.fillRect(0, 0, 256, 128);
      vctx.fillStyle = '#5c2d1f';
      vctx.fillRect(10, 12, 236, 104);
      vctx.strokeStyle = '#8b5e3c';
      vctx.lineWidth = 4;
      vctx.strokeRect(18, 20, 220, 88);
      vctx.fillStyle = '#472217';
      for (let rx = 28; rx < 228; rx += 20) {
        vctx.beginPath();
        vctx.moveTo(rx, 64);
        vctx.lineTo(rx + 9, 44);
        vctx.lineTo(rx + 18, 64);
        vctx.lineTo(rx + 9, 84);
        vctx.closePath();
        vctx.fill();
      }
      const vestRugTex = new CanvasTexture(vestRugCanvas);
      vestRugTex.colorSpace = SRGBColorSpace;
      clonedTextures.push(vestRugTex);
      const vestRugMat = new MeshBasicMaterial({
        map: vestRugTex,
        color: new Color('#8c5339'),
        side: DoubleSide,
      });
      vestibuleGlowMat = new ShaderMaterial({
        precision: 'highp',
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        side: DoubleSide,
        fog: false,
        uniforms: {
          uColor: { value: new Color(1.0, 0.56, 0.22) },
          uOpacity: { value: 0.06 },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          precision highp float;
          uniform vec3 uColor;
          uniform float uOpacity;
          varying vec2 vUv;
          void main() {
            float edgeMask =
              smoothstep(0.0, 0.28, vUv.x) *
              smoothstep(1.0, 0.72, vUv.x) *
              smoothstep(0.0, 0.28, vUv.y) *
              smoothstep(1.0, 0.72, vUv.y);
            float radial = smoothstep(0.5, 0.08, length(vUv - 0.5));
            gl_FragColor = vec4(uColor, edgeMask * radial * uOpacity);
          }
        `,
      });
      extShellMaterials.push(vestWallMat);
      vestibuleMats.push(vestFloorMat, vestRugMat, vestibuleGlowMat);

      const vFloor = new Mesh(new PlaneGeometry(1.78, 1.92), vestFloorMat);
      vFloor.rotation.x = -Math.PI / 2;
      vFloor.position.set(-3.58, 0.486, 0.56);
      const vRug = new Mesh(new PlaneGeometry(1.06, 0.72), vestRugMat);
      vRug.rotation.x = -Math.PI / 2;
      vRug.position.set(-3.55, 0.491, 0.86);
      const vGlow = new Mesh(new PlaneGeometry(1.5, 1.6), vestibuleGlowMat);
      vGlow.rotation.x = -Math.PI / 2;
      vGlow.position.set(-3.58, 0.494, 0.46);
      const vBack = new Mesh(new PlaneGeometry(1.9, 2.15), vestWallMat);
      vBack.position.set(-3.58, 1.52, -0.36);
      const vSideL = new Mesh(new PlaneGeometry(1.92, 2.15), vestWallMat);
      vSideL.rotation.y = Math.PI / 2;
      vSideL.position.set(-4.46, 1.52, 0.56);
      const vSideR = new Mesh(new PlaneGeometry(1.92, 2.15), vestWallMat);
      vSideR.rotation.y = -Math.PI / 2;
      vSideR.position.set(-2.72, 1.52, 0.56);
      const vCeil = new Mesh(new PlaneGeometry(1.78, 1.92), vestWallMat);
      vCeil.rotation.x = Math.PI / 2;
      vCeil.position.set(-3.58, 2.38, 0.56);
      // Timber doorway jamb reveals bridging z = 1.426 .. 1.62
      const jambGeo = new BoxGeometry(0.06, 1.72, 0.24);
      const jambL = new Mesh(jambGeo, vestWallMat);
      jambL.position.set(-4.04, 1.33, 1.52);
      const jambR = new Mesh(jambGeo, vestWallMat);
      jambR.position.set(-3.13, 1.33, 1.52);
      const lintel = new Mesh(new BoxGeometry(0.96, 0.08, 0.24), vestWallMat);
      lintel.position.set(-3.585, 2.19, 1.52);

      // Extra vestibuleLight omitted to cap active exterior PointLights at 2 (campfire + porch lantern)
      vestGrp.add(vFloor, vRug, vGlow, vBack, vSideL, vSideR, vCeil, jambL, jambR, lintel);
      anchorGroup.add(vestGrp);
      cabinShellLoaded = true;
    }

    // 1. Replace blocky hanging lantern housing with photographed Poly Haven Lantern_01.glb
    if (lanternGlb) {
      hood.visible = false;
      baseCap.visible = false;
      const lanternWrap = new Group();
      lanternWrap.position.y = -0.19;
      fitPropToTargetHeight(lanternGlb, 0.315, 'top');

      let glassObj: Object3D | null = null;
      lanternGlb.traverse((c) => {
        const m = c as Mesh;
        if (!m.isMesh) return;
        // Disable close-range shadow casting/receiving on all lantern parts so zero boxy shadow falls on logs!
        m.castShadow = false;
        m.receiveShadow = false;
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const raw of mats) {
          if (raw instanceof MeshStandardMaterial && raw.name.toLowerCase().includes('glass')) {
            raw.color.set('#e8b67a');
            raw.transparent = true;
            raw.opacity = 0.25;
            raw.roughness = 0.15;
            raw.metalness = 0.04;
            raw.depthWrite = false;
            raw.side = DoubleSide;
            raw.needsUpdate = true;
            glassObj = m;
          }
        }
      });

      lanternWrap.add(lanternGlb);
      lanternPivot.add(lanternWrap);
      lanternPivot.updateMatrixWorld(true);

      // Seat the small teardrop flame sprite cleanly on the wick centered inside Lantern_01_glass
      const gTarget = glassObj ?? lanternGlb;
      const gBox = new Box3().setFromObject(gTarget);
      const invPivot = new Matrix4().copy(lanternPivot.matrixWorld).invert();
      gBox.applyMatrix4(invPivot);
      const gCenter = gBox.getCenter(new Vector3());
      const gSize = gBox.getSize(new Vector3());
      lanternFlameSprite.position.set(gCenter.x, gBox.min.y + gSize.y * 0.42, gCenter.z);
    }

    // 2. Replace primitive porch stool with Poly Haven wooden_stool_01.glb + flush ceramic mug (only when legacy shell active)
    if (stoolGlb && !cabinShellLoaded) {
      stool.visible = false;
      const warmTint = new Color('#c2a586');
      stoolGlb.traverse((child) => {
        const mesh = child as Mesh;
        if (mesh.isMesh && mesh.material instanceof MeshStandardMaterial) {
          mesh.material.color.multiply(warmTint);
          mesh.material.roughness = Math.min(1, mesh.material.roughness * 1.08);
        }
      });
      const stoolWrap = new Group();
      stoolWrap.position.set(-1.38, deckY + 0.07, frontWallZ + 1.46);
      stoolWrap.rotation.y = 0.35;
      const fitted = fitPropToTargetHeight(stoolGlb, 0.44, 'bottom');
      stoolWrap.add(stoolGlb);

      const mugClone = mug.clone();
      mugClone.position.set(-0.04, fitted.height + 0.0475, 0.02);
      stoolWrap.add(mugClone);
      propsGroup.add(stoolWrap);
    }

    // 3. Meadow grass field is mounted synchronously via buildMeadowGrassField (1 draw call, 5k soft curved cards)

    // 4. Perimeter mossy boulders only (leaves wet stepping-stone path & porch steps 100% clear!)
    if (rocksGlb) {
      onRockGlbLoaded?.(rocksGlb);
      const rockCoords: Array<[number, number, number, number]> = [
        [4.7, 3.6, 0.72, 2.1],
        [4.55, -2.2, 0.78, 3.6],
        [-5.95, -1.85, 0.7, 1.4],
      ];
      propsGroup.add(
        buildInstancedGlb(
          rocksGlb,
          rockCoords.map(([x, z, targetHeight, rotY]) => ({
            x,
            y: getGroundHeight(x, z) - groundY,
            z,
            targetHeight,
            rotY,
            embed: 0.06,
          }))
        )
      );
    }

    // 5. Chopping station beside bonfire: tree_stump_01 + embedded wooden_axe_03
    if (stumpGlb) {
      const sx = 5.35;
      const sz = 5.55;
      const stumpWrap = new Group();
      const stumpFit = fitPropToTargetHeight(stumpGlb, 0.58, 'bottom');
      stumpWrap.add(stumpGlb);
      stumpWrap.position.set(sx, getGroundHeight(sx, sz) - groundY - 0.03, sz);
      stumpWrap.rotation.y = 0.7;
      propsGroup.add(stumpWrap);

      if (axeGlb) {
        const axeWrap = new Group();
        fitPropToTargetHeight(axeGlb, 0.76, 'bottom');
        axeWrap.add(axeGlb);
        axeWrap.position.set(0.05, stumpFit.height - 0.14, 0.04);
        axeWrap.rotation.set(0.42, 0.65, -0.48);
        stumpWrap.add(axeWrap);
      }
    }

    // 6. Two grounded dead_tree_trunk fallen logs framing left & right clearing edges
    // Raw trunk is ~3.05m long x 0.29m tall, so targetHeight 0.42 => ~4.4m natural fallen log.
    if (trunkGlb) {
      const trunkSpots: InstanceSpot[] = [
        {
          x: -6.4,
          y: getGroundHeight(-6.4, 7.6) - groundY,
          z: 7.6,
          targetHeight: 0.44,
          rotY: 0.58,
          embed: 0.05,
        },
        {
          x: 6.4,
          y: getGroundHeight(6.4, 9.2) - groundY,
          z: 9.2,
          targetHeight: 0.46,
          rotY: -0.46,
          embed: 0.06,
        },
      ];
      propsGroup.add(buildInstancedGlb(trunkGlb, trunkSpots));
    }

    // 7. Old shrub_03 clumps removed — replaced by Poly Haven grass_medium_01 instanced tufts above

    // 8. Instanced dry_branches_medium_01 scattered flat around clearing & dead trunks
    if (branchesGlb) {
      // Kept clear of all 10 slate stepping stones
      const branchCoords: Array<[number, number, number, number]> = [
        [-5.35, 6.4, 0.16, 0.5],
        [-5.9, 8.2, 0.19, 2.1],
        [4.8, 7.9, 0.15, 1.3],
        [5.8, 6.9, 0.18, 3.8],
        [-1.15, 10.7, 0.17, 0.9],
        [3.1, 10.4, 0.16, 4.7],
        [-6.6, 3.6, 0.18, 2.9],
        [6.4, 2.4, 0.16, 1.7],
      ];
      propsGroup.add(
        buildInstancedGlb(
          branchesGlb,
          branchCoords.map(([x, z, targetHeight, rotY]) => ({
            x,
            y: getGroundHeight(x, z) - groundY,
            z,
            targetHeight,
            rotY,
            embed: 0.015,
          }))
        )
      );
    }
  };

  // Split-firewood stacks (1 single InstancedMesh draw call):
  //   1) Neatly tucked under cabin's East side eaves (matches ref_22s!)
  //   2) Stacked behind campfire next to chopping stump (matches ref_26s!)
  //   3) Front-right corner rack
  {
    const stackX = 5.45;
    const stackZ = 3.15;
    const stackY = getGroundHeight(stackX, stackZ) - groundY;
    const stackGrp = new Group();
    stackGrp.name = 'porch-side-firewood';
    stackGrp.position.set(stackX, stackY, stackZ);
    stackGrp.rotation.y = 0.08;
    const fPostGeo = new BoxGeometry(0.036, 0.56, 0.036);
    const fBarGeo = new BoxGeometry(0.036, 0.036, 0.96);
    for (const sx of [-0.18, 0.18]) {
      for (const sz of [-0.46, 0.46]) {
        const p = new Mesh(fPostGeo, ironMat);
        p.position.set(sx, 0.28, sz);
        stackGrp.add(p);
      }
      const b = new Mesh(fBarGeo, ironMat);
      b.position.set(sx, 0.07, 0);
      stackGrp.add(b);
    }
    anchorGroup.add(stackGrp);

    // Combine all 3 firewood stacks into 1 InstancedMesh draw call!
    const allLogs: Array<{ x: number; y: number; z: number; rotY: number; rotX: number; s: number }> = [];
    const pushRackLogs = (bx: number, bz: number, by: number, ry: number, rows: number[], spacing: number) => {
      const cos = Math.cos(ry);
      const sin = Math.sin(ry);
      for (let r = 0; r < rows.length; r++) {
        const n = rows[r]!;
        const ly = 0.09 + r * 0.125;
        for (let c = 0; c < n; c++) {
          const lz = (c - (n - 1) * 0.5) * spacing;
          allLogs.push({
            x: bx + lz * sin,
            y: by + ly,
            z: bz + lz * cos,
            rotY: ry,
            rotX: (r * 7 + c * 1.1) * 0.7,
            s: 0.9 + ((r + c) % 3) * 0.07,
          });
        }
      }
    };
    // Front-right corner rack
    pushRackLogs(stackX, stackZ, stackY, 0.08, [5, 4, 3], 0.15);
    // Side eaves firewood stack (hugged tightly under right log cabin overhang, ref_22s!)
    const eaveX = 5.02;
    const eaveZ = 0.65;
    pushRackLogs(eaveX, eaveZ, getGroundHeight(eaveX, eaveZ) - groundY, 0.02, [10, 9, 8, 6], 0.155);
    // Campfire rear firewood stack (next to chopping stump, ref_26s!)
    const fireStackX = 5.85;
    const fireStackZ = 4.95;
    pushRackLogs(fireStackX, fireStackZ, getGroundHeight(fireStackX, fireStackZ) - groundY, -0.42, [7, 6, 4], 0.15);

    const splitLogGeo = new CylinderGeometry(0.068, 0.076, 0.48, 8);
    splitLogGeo.rotateZ(Math.PI / 2);
    const allLogsInst = new InstancedMesh(splitLogGeo, [logMat, logEndMat, logEndMat], allLogs.length);
    const ld = new Object3D();
    for (let i = 0; i < allLogs.length; i++) {
      const sl = allLogs[i]!;
      ld.position.set(sl.x, sl.y, sl.z);
      ld.rotation.set(sl.rotX, sl.rotY, 0);
      ld.scale.set(1, sl.s, sl.s);
      ld.updateMatrix();
      allLogsInst.setMatrixAt(i, ld.matrix);
    }
    allLogsInst.instanceMatrix.needsUpdate = true;
    allLogsInst.castShadow = true;
    allLogsInst.receiveShadow = true;
    allLogsInst.name = 'split-firewood-stacks';
    anchorGroup.add(allLogsInst);
  }

  // Rustic split-log campfire bench beside bonfire (matches ref_00s lower-right!)
  {
    const benchX = 2.15;
    const benchZ = 7.65;
    const benchY = getGroundHeight(benchX, benchZ) - groundY;
    const benchGrp = new Group();
    benchGrp.name = 'campfire-split-log-bench';
    benchGrp.position.set(benchX, benchY, benchZ);
    benchGrp.rotation.y = 0.68;
    // Two short bark stump supports
    const suppGeo = new CylinderGeometry(0.16, 0.19, 0.34, 10);
    for (const sx of [-0.56, 0.56]) {
      const st = new Mesh(suppGeo, [logMat, logEndMat, logEndMat]);
      st.position.set(sx, 0.16, 0);
      st.castShadow = true;
      st.receiveShadow = true;
      benchGrp.add(st);
    }
    // Beveled half-log seat (bark rounded belly underneath + weathered cedar split seat top!)
    const halfLogGeo = new CylinderGeometry(0.19, 0.19, 1.56, 14, 1, false, 0, Math.PI);
    halfLogGeo.rotateZ(Math.PI / 2);
    halfLogGeo.rotateX(Math.PI); // rounded bark belly down, flat split face up
    const seatCurve = new Mesh(halfLogGeo, [logMat, logEndMat, logEndMat]);
    seatCurve.position.set(0, 0.42, 0);
    seatCurve.castShadow = true;
    seatCurve.receiveShadow = true;
    const seatTop = new Mesh(new BoxGeometry(1.54, 0.022, 0.34), logMat);
    seatTop.position.set(0, 0.422, 0);
    seatTop.receiveShadow = true;
    benchGrp.add(seatCurve, seatTop);
    anchorGroup.add(benchGrp);
  }

  // Sculpted mossy river-stone foundation cobbles & wet drip-line stones (1 InstancedMesh draw call, ref_00s/02s/24s!)
  {
    const cobbleGeo = new DodecahedronGeometry(0.16, 1);
    const cp = cobbleGeo.attributes.position as BufferAttribute;
    for (let i = 0; i < cp.count; i++) {
      const x = cp.getX(i);
      const y = cp.getY(i);
      const z = cp.getZ(i);
      // Flatten slightly like natural river cobbles & subtly break silhouette regularity
      const n = 0.88 + 0.20 * Math.sin(x * 19.3 + z * 13.7) * Math.cos(y * 17.1 - x * 9.4);
      cp.setXYZ(i, x * n * 1.18, y * n * 0.68, z * n * 0.96);
    }
    cobbleGeo.computeVertexNormals();

    const cobbleMat = new MeshStandardMaterial({
      color: '#525852',
      roughness: 0.48,
      metalness: 0.06,
      envMapIntensity: 0.95,
    });
    void stonePbr.ready.then(() => {
      if (stonePbr.material.normalMap) cobbleMat.normalMap = stonePbr.material.normalMap;
      if (stonePbr.material.roughnessMap) {
        cobbleMat.roughnessMap = stonePbr.material.roughnessMap;
        cobbleMat.roughness = 0.62;
      }
      cobbleMat.needsUpdate = true;
    });
    applyHeightFog(cobbleMat, 9.5);
    extShellMaterials.push(cobbleMat);

    const rngC = (seed: number) => {
      const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
      return s - Math.floor(s);
    };
    const cobbles: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number; rx: number; tint: string }> = [];
    let ci = 1;
    const addCobble = (x: number, z: number, sc: number, yBoost = 0.0, tint?: string) => {
      const gy = getGroundHeight(x, z) - groundY;
      const r1 = rngC(ci++);
      const r2 = rngC(ci++);
      const r3 = rngC(ci++);
      cobbles.push({
        x,
        y: gy + yBoost + sc * 0.045,
        z,
        sx: sc * (0.85 + r1 * 0.55),
        sy: sc * (0.68 + r2 * 0.48),
        sz: sc * (0.78 + r3 * 0.48),
        ry: r1 * Math.PI * 2,
        rx: (r2 - 0.5) * 0.24,
        tint: tint ?? (r3 > 0.66 ? '#5c6b58' : r3 > 0.32 ? '#606466' : '#4a4e4c'),
      });
    };

    // 1) Front wall dry-stone foundation skirt (two staggered mossy courses, clear of porch steps!)
    for (let x = -2.28; x <= 4.76; x += 0.33) {
      addCobble(x + (rngC(ci++) - 0.5) * 0.06, 3.24 + (rngC(ci++) - 0.5) * 0.06, 1.18 + rngC(ci++) * 0.34, 0.04);
      if (rngC(ci++) > 0.22) {
        addCobble(x + 0.14 + (rngC(ci++) - 0.5) * 0.05, 3.20 + (rngC(ci++) - 0.5) * 0.04, 0.96 + rngC(ci++) * 0.28, 0.22);
      }
    }
    // 2) Porch left skirt & front-left edge (clear of porch stairs x in [-4.5, -2.5])
    for (let z = -3.12; z <= 3.12; z += 0.38) {
      addCobble(-5.38 + (rngC(ci++) - 0.5) * 0.06, z + (rngC(ci++) - 0.5) * 0.06, 1.08 + rngC(ci++) * 0.32, 0.04);
    }
    for (let x = -5.28; x <= -4.58; x += 0.32) {
      addCobble(x, 3.24 + (rngC(ci++) - 0.5) * 0.05, 1.02 + rngC(ci++) * 0.28, 0.04);
    }
    // 3) East side foundation & wet mossy eave drip-line scatter (matches ref_24s!)
    for (let z = -3.12; z <= 3.12; z += 0.36) {
      addCobble(4.84 + (rngC(ci++) - 0.5) * 0.05, z, 1.05 + rngC(ci++) * 0.30, 0.03);
      if (rngC(ci++) > 0.38) {
        addCobble(5.26 + rngC(ci++) * 0.45, z + (rngC(ci++) - 0.5) * 0.22, 0.46 + rngC(ci++) * 0.34, -0.02, '#4c5458');
      }
    }
    // 4) Rear wall foundation skirt (complete 360° explore realism)
    for (let x = -5.18; x <= 4.68; x += 0.44) {
      addCobble(x + (rngC(ci++) - 0.5) * 0.06, -3.22 + (rngC(ci++) - 0.5) * 0.05, 1.08 + rngC(ci++) * 0.32, 0.04);
    }
    // 5) Wet small river cobbles edging both sides of stepping-stone approach path (ref_00s/02s!)
    for (let i = 0; i < 36; i++) {
      const t = i / 35;
      const z = 4.5 + t * 6.8;
      const side = i % 2 === 0 ? -1 : 1;
      const pathCenterX = -2.35 + t * 1.15;
      const x = pathCenterX + side * (0.76 + rngC(ci++) * 0.52);
      addCobble(x, z + (rngC(ci++) - 0.5) * 0.28, 0.34 + rngC(ci++) * 0.30, -0.025, '#545b60');
    }

    const cobbleInst = new InstancedMesh(cobbleGeo, cobbleMat, cobbles.length);
    cobbleInst.name = 'foundation-river-cobbles';
    const cd = new Object3D();
    const cc = new Color();
    for (let i = 0; i < cobbles.length; i++) {
      const cb = cobbles[i]!;
      cd.position.set(cb.x, cb.y, cb.z);
      cd.rotation.set(cb.rx, cb.ry, 0);
      cd.scale.set(cb.sx, cb.sy, cb.sz);
      cd.updateMatrix();
      cobbleInst.setMatrixAt(i, cd.matrix);
      cobbleInst.setColorAt(i, cc.set(cb.tint));
    }
    cobbleInst.instanceMatrix.needsUpdate = true;
    if (cobbleInst.instanceColor) cobbleInst.instanceColor.needsUpdate = true;
    cobbleInst.castShadow = false;
    cobbleInst.receiveShadow = true;
    anchorGroup.add(cobbleInst);
  }

  // Removed freestanding yard signpost ("AYUSH") — flush lit brass porch-nameplate handles identity cleanly!

  // Ensure every procedural cabin geometry carries uv1 so aoMap samples properly.
  ensureAoUvOnObject(anchorGroup);

  // Merge all static non-interactive exterior cabin/porch meshes sharing a material into 1 draw call each.
  // Excludes clickable/animated doorPivot, plaqueGroup, lanternPivot, dynamic window panes, stool/mug, and InstancedMeshes.
  {
    const excludeSet = new Set<Object3D>([
      legacyExtShellGroup,
      doorPivot,
      plaqueGroup,
      lanternPivot,
      chair,
      rack,
      stool,
      mug,
      doorWarmBack,
    ]);
    for (const w of exteriorWindows) {
      excludeSet.add(w.roomMesh);
      excludeSet.add(w.glassMesh);
      excludeSet.add(w.trimGroup);
    }
    const isExcluded = (obj: Object3D): boolean => {
      let cur: Object3D | null = obj;
      while (cur && cur !== anchorGroup) {
        if (excludeSet.has(cur)) return true;
        cur = cur.parent;
      }
      return false;
    };

    anchorGroup.updateMatrixWorld(true);
    const invRoot = new Matrix4().copy(anchorGroup.matrixWorld).invert();
    const relMat = new Matrix4();
    const buckets = new Map<
      Material,
      { geos: BufferGeometry[]; srcMeshes: Mesh[]; castShadow: boolean; receiveShadow: boolean }
    >();

    anchorGroup.traverse((obj) => {
      if (!(obj as Mesh).isMesh || (obj as InstancedMesh).isInstancedMesh) return;
      if (isExcluded(obj)) return;
      const mesh = obj as Mesh;
      if (Array.isArray(mesh.material)) return;
      const mat = mesh.material;
      let bucket = buckets.get(mat);
      if (!bucket) {
        bucket = { geos: [], srcMeshes: [], castShadow: false, receiveShadow: false };
        buckets.set(mat, bucket);
      }

      const raw = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      relMat.multiplyMatrices(invRoot, mesh.matrixWorld);
      raw.applyMatrix4(relMat);
      if (!raw.getAttribute('normal')) raw.computeVertexNormals();
      if (raw.getAttribute('uv') && !raw.getAttribute('uv1')) {
        raw.setAttribute('uv1', raw.getAttribute('uv')!.clone());
      }
      // Keep strictly matching common attribute set so mergeGeometries never returns null
      for (const attrName of Object.keys(raw.attributes)) {
        if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv' && attrName !== 'uv1') {
          raw.deleteAttribute(attrName);
        }
      }
      bucket.geos.push(raw);
      bucket.srcMeshes.push(mesh);
      if (mesh.castShadow) bucket.castShadow = true;
      if (mesh.receiveShadow) bucket.receiveShadow = true;
    });

    const mergedGroup = new Group();
    mergedGroup.name = 'cabin-static-merged';
    for (const [mat, bucket] of buckets.entries()) {
      if (bucket.geos.length < 2) {
        for (const g of bucket.geos) g.dispose();
        continue;
      }
      const merged = mergeGeometries(bucket.geos, false);
      for (const g of bucket.geos) g.dispose();
      if (!merged) continue;
      for (const sm of bucket.srcMeshes) {
        sm.parent?.remove(sm);
        sm.geometry.dispose();
      }
      const mergedMesh = new Mesh(merged, mat);
      mergedMesh.castShadow = bucket.castShadow;
      mergedMesh.receiveShadow = bucket.receiveShadow;
      mergedGroup.add(mergedMesh);
    }
    anchorGroup.add(mergedGroup);
  }

  // Baked radial-gradient contact shadows (Lite tier fallback when shadow maps are disabled)
  const contactCanvas = document.createElement('canvas');
  contactCanvas.width = 128;
  contactCanvas.height = 128;
  const cCtx = contactCanvas.getContext('2d')!;
  const grad = cCtx.createRadialGradient(64, 64, 6, 64, 64, 62);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.58)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.24)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  cCtx.fillStyle = grad;
  cCtx.fillRect(0, 0, 128, 128);
  const contactTex = new CanvasTexture(contactCanvas);
  const contactMat = new MeshBasicMaterial({
    map: contactTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.72,
  });
  const contactGeo = new PlaneGeometry(1, 1);
  contactGeo.rotateX(-Math.PI / 2);
  const contactShadowGroup = new Group();
  contactShadowGroup.name = 'cabin-lite-contact-shadows';
  contactShadowGroup.visible = false;
  const addContactShadow = (x: number, y: number, z: number, sx: number, sz: number) => {
    const m = new Mesh(contactGeo, contactMat);
    m.position.set(x, y + 0.004, z);
    m.scale.set(sx, 1, sz);
    contactShadowGroup.add(m);
  };
  // Grounded porch Adirondack chair, stool, front steps & stone foundation apron
  const porchFloorY = deckY + 0.072;
  addContactShadow(-1.95, porchFloorY, 2.75, 1.35, 1.35);
  addContactShadow(-1.02, porchFloorY, 2.78, 0.56, 0.56);
  addContactShadow(-0.55, getGroundHeight(-0.55, porchZCenter + porchD / 2 + 1.05) - groundY, porchZCenter + porchD / 2 + 1.05, 3.1, 1.35);
  addContactShadow(0, getGroundHeight(0, porchZCenter) - groundY, porchZCenter, bodyW + 1.6, porchD + 1.2);
  group.add(contactShadowGroup);

  const setQuality = (cfg: QualityTierConfig) => {
    activeGrassTier = cfg.tier;
    meadowGrass.setTier(cfg.tier);
    contactShadowGroup.visible = cfg.useContactShadows && !cabinShellLoaded;
    const isLow = cfg.tier === 'low';
    for (const w of exteriorWindows) {
      // Never re-enable legacy procedural window planes once cabin_shell_uv1.glb owns the exterior shell.
      if (cabinShellLoaded) {
        w.roomMesh.visible = false;
        w.glassMesh.visible = false;
        w.trimGroup.visible = false;
        continue;
      }
      w.roomMesh.material = isLow ? w.roomLite : w.roomShader;
      w.glassMesh.visible = !isLow;
    }
  };

  const ready = Promise.all([pbrReady, loadProps()]).then(() => undefined);

  const chimneyTopWorld = new Vector3(2.22, groundY + 5.75, -0.80);
  const lanternWorld = new Vector3(-4.133, groundY + 1.92, 3.32);
  const frontWindowWorlds: readonly Vector3[] = [
    new Vector3(-1.326, groundY + 1.749, 3.34),
    new Vector3(0.90, groundY + 1.749, 3.34),
    new Vector3(3.126, groundY + 1.749, 3.34),
  ];
  const pushInWindowWorld = new Vector3(-1.326, groundY + 1.749, 3.30);

  const WINDOW_PRESETS: Record<MoodPresetId, { tint: Color; intensity: number; reflect: number; extLm: number }> = {
    night: { tint: new Color('#ffaa55'), intensity: 1.0, reflect: 0.28, extLm: 0.74 },
    dusk: { tint: new Color('#ff9e58'), intensity: 0.78, reflect: 0.45, extLm: 0.65 },
    dawn: { tint: new Color('#d9c5a8'), intensity: 0.56, reflect: 0.65, extLm: 0.3 },
  };

  const update = (time: number, mood: MoodState, moodId: MoodPresetId = 'night', glassFade = 1.0) => {
    windTimeUniform.value = time;
    meadowGrass.update(time);
    // Organic wind pendulum on porch lantern
    lanternPivot.rotation.z = Math.sin(time * 1.15) * 0.032 + Math.sin(time * 2.3) * 0.008;
    lanternPivot.rotation.x = Math.cos(time * 0.92) * 0.018;

    const flicker = 0.92 + 0.08 * Math.sin(time * 5.8) * Math.sin(time * 2.9 + 1.1);
    const boostFlicker = lanternBoosted
      ? 1.45 + 0.22 * Math.sin(time * 16.5) * Math.cos(time * 7.2)
      : lanternHovered
        ? 1.18
        : 1.0;
    // Dial back real-time lantern & door fill once Cycles UV1 lightmap owns static porch bounce
    const dynScale = cabinShellLoaded ? 0.36 : 1.0;
    lanternLight.intensity = (1.1 + mood.lanternIntensity * 4.4) * flicker * boostFlicker * dynScale;
    if (vestibuleGlowMat) {
      vestibuleGlowMat.uniforms.uOpacity!.value = Math.min(0.11, 0.03 + doorSwingOpen * 0.08);
    }

    const glowScale = (0.55 + mood.lanternIntensity * 0.42) * (lanternBoosted ? 1.28 : 1.0);
    lanternFlameMat.opacity = Math.min(0.98, 0.62 + glowScale * 0.22);
    const fScale = 0.92 + 0.12 * Math.sin(time * 9.4) + (lanternBoosted ? 0.12 : 0.0);
    lanternFlameSprite.scale.set(0.044 * fScale, 0.068 * fScale, 1);

    const preset = WINDOW_PRESETS[moodId];
    for (const m of extShellMaterials) {
      m.lightMapIntensity = m.metalness > 0.5 ? preset.extLm * 0.72 : preset.extLm;
    }
    heroSpillUniforms.uTime.value = time;
    heroSpillUniforms.uWinSpillScale.value =
      moodId === 'night' ? 0.82 : moodId === 'dusk' ? 0.52 : 0.12;
    if (heroRoomMat) {
      heroRoomMat.uniforms.uTime!.value = time;
      heroRoomMat.uniforms.uIntensity!.value =
        moodId === 'night' ? 1.12 : moodId === 'dusk' ? 0.78 : 0.34;
      heroRoomMat.uniforms.uTint!.value.setRGB(
        moodId === 'night' ? 1.0 : moodId === 'dusk' ? 0.96 : 0.85,
        moodId === 'night' ? 0.68 : moodId === 'dusk' ? 0.64 : 0.72,
        moodId === 'night' ? 0.38 : moodId === 'dusk' ? 0.38 : 0.58
      );
      heroRoomMat.uniforms.uFogColor!.value.setRGB(mood.fogColor.r, mood.fogColor.g, mood.fogColor.b);
      heroRoomMat.uniforms.uFogDensity!.value = mood.fogDensity;
    }
    if (heroGlassMat) {
      heroGlassMat.uniforms.uSkyZenith!.value.setRGB(mood.skyZenith.r, mood.skyZenith.g, mood.skyZenith.b);
      heroGlassMat.uniforms.uSkyMid!.value.setRGB(mood.skyMid.r, mood.skyMid.g, mood.skyMid.b);
      heroGlassMat.uniforms.uSkyHorizon!.value.setRGB(mood.skyHorizon.r, mood.skyHorizon.g, mood.skyHorizon.b);
      heroGlassMat.uniforms.uReflectStrength!.value =
        moodId === 'night' ? 1.0 : moodId === 'dusk' ? 0.95 : 0.85;
      heroGlassMat.uniforms.uFogColor!.value.setRGB(mood.fogColor.r, mood.fogColor.g, mood.fogColor.b);
      heroGlassMat.uniforms.uFogDensity!.value = mood.fogDensity;
    }
    if (heroGroundSpillMat) {
      heroGroundSpillMat.uniforms.uOpacity!.value =
        moodId === 'night' ? 0.14 : moodId === 'dusk' ? 0.08 : 0.0;
    }
    const safeFade = Math.max(0, Math.min(1, glassFade));
    for (const mat of [winMatLeft, winMatRight, winMatSide]) {
      mat.uniforms.uTime!.value = time;
      mat.uniforms.uInteriorColor!.value.copy(preset.tint);
      mat.uniforms.uIntensity!.value = preset.intensity;
      mat.uniforms.uGlassFade!.value = safeFade;
    }
    extGlassMat.uniforms.uSkyTint!.value.setRGB(mood.skyMid.r, mood.skyMid.g, mood.skyMid.b);
    extGlassMat.uniforms.uExteriorReflect!.value = preset.reflect;
    extGlassMat.uniforms.uGlassFade!.value = safeFade;
    winLiteLeft.color.copy(preset.tint).lerp(new Color('#ffffff'), 0.45);
    winLiteRight.color.copy(preset.tint).lerp(new Color('#ffffff'), 0.45);
  };

  const disposeTextureSafe = (tex: Texture) => {
    const bmp = (tex.source as { data?: unknown } | undefined)?.data as { close?: () => void } | undefined;
    if (bmp && typeof bmp.close === 'function') {
      try {
        bmp.close();
      } catch {
        // Ignore already-closed ImageBitmap
      }
    }
    tex.dispose();
  };

  const dispose = () => {
    group.traverse((obj) => {
      const m = obj as Mesh;
      if (m.geometry) m.geometry.dispose();
    });
    for (const tex of clonedTextures) disposeTextureSafe(tex);
    planksPbr.dispose();
    stonePbr.dispose();
    for (const mat of [
      deckMat, beamMat, trimMat, ironMat, shingleMat,
      stonePierMat, stoneChimneyMat, stoneCapMat,
      winMatLeft, winMatRight, winMatSide, extGlassMat,
      winLiteLeft, winLiteRight,
      lanternFlameMat, logMat, logEndMat,
      plaqueRimMat, plaqueFaceMat, knobRosetteMat, knobBrassMat,
      ...extShellMaterials,
      ...heroWindowMats,
      ...vestibuleMats,
    ]) {
      mat.dispose();
    }
    disposeTextureSafe(liteWinTexL);
    disposeTextureSafe(liteWinTexR);
    disposeTextureSafe(plaqueTex);
    disposeTextureSafe(contactTex);
    meadowGrass.dispose();
    contactMat.dispose();
    contactGeo.dispose();
    lanternHitMat.dispose();
  };

  const setLanternLightActive = (active: boolean) => {
    lanternLight.visible = active;
  };

  return { group, anchorGroup, chimneyTopWorld, lanternWorld, frontWindowWorlds, pushInWindowWorld, nameplate, lanternHit, toggleLanternBoost, setLanternLightActive, setDoorOpenFactor, setQuality, ready, update, dispose };
}
