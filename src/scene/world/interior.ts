import {
  Box3,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  PointLight,
  Points,
  ShaderMaterial,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  Vector3,
} from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { GALLERY_ITEMS, type GalleryItem } from '../../config/gallery.ts';
import type { PortfolioConfig, ProjectItem } from '../../config/portfolio.ts';
import { createPbrMaterial, ensureAoUv, ensureAoUvOnObject } from '../loaders/pbrMaterial.ts';
import type { MoodState } from '../mood.ts';
import type { ProceduralTextureLibrary } from '../textures.ts';

export type InteractablePayload =
  | { kind: 'project'; project: ProjectItem; label: string }
  | { kind: 'blog'; label: string }
  | { kind: 'resume'; label: string }
  | { kind: 'gallery'; item: GalleryItem; label: string }
  | { kind: 'contact'; label: string };

export interface InteriorInteractable {
  mesh: Object3D;
  payload: InteractablePayload;
  setHover: (hovered: boolean) => void;
}

export interface InteriorRig {
  group: Group;
  interactables: InteriorInteractable[];
  ready: Promise<void>;
  update: (time: number, dt: number, mood: MoodState) => void;
  dispose: () => void;
}

async function createMeshoptLoader(): Promise<GLTFLoader> {
  const { GLTFLoader: Loader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
  const loader = new Loader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  return loader;
}

async function loadProp(url: string, loader: GLTFLoader): Promise<Group | null> {
  try {
    const gltf = await loader.loadAsync(url);
    const root = gltf.scene;
    ensureAoUvOnObject(root);
    return root;
  } catch (err) {
    console.warn(`[interior] Failed to load prop ${url}.`, err);
    return null;
  }
}

function fitToHeight(
  obj: Group,
  targetHeight: number,
  castShadow = false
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
  obj.position.set(-center.x, -box.min.y, -center.z);
  obj.traverse((c) => {
    const m = c as Mesh;
    if (m.isMesh) {
      m.castShadow = castShadow;
      m.receiveShadow = true;
    }
  });
  return { width: size.x, height: size.y, depth: size.z };
}

function makeCanvasTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void
): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  draw(ctx, width, height);
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createWindowBackdropTexture(): CanvasTexture {
  return makeCanvasTexture(512, 512, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#c8d6e2');
    g.addColorStop(0.45, '#b4bcc4');
    g.addColorStop(0.7, '#707b84');
    g.addColorStop(1, '#20262c');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // Soft layered misty mountain ridges
    const drawRidge = (baseY: number, amp: number, freq: number, phase: number, col: string) => {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w; x += 6) {
        const y =
          baseY -
          amp * (0.48 + 0.34 * Math.sin(x * freq + phase) + 0.18 * Math.cos(x * freq * 2.3 + phase * 1.6));
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();
    };
    drawRidge(h * 0.58, 52, 0.01, 0.5, 'rgba(78, 88, 96, 0.42)');

    // Organic jagged conifer forest layers (multi-branch drooping silhouettes, never flat discs!)
    const drawForestLayer = (count: number, seed: number, baseMin: number, baseMax: number, col: string, hMin: number, hMax: number) => {
      ctx.fillStyle = col;
      // Ground/understory skirt blending trunks seamlessly
      ctx.fillRect(0, h * 0.72, w, h * 0.28);
      for (let i = 0; i < count; i++) {
        const r1 = Math.abs(Math.sin((i + 1) * 12.9898 + seed * 78.233) * 43758.5453) % 1;
        const r2 = Math.abs(Math.sin((i + 1) * 45.164 + seed * 19.19) * 15731.743) % 1;
        const r3 = Math.abs(Math.sin((i + 1) * 91.73 + seed * 51.4) * 28411.12) % 1;
        const tx = (i / Math.max(1, count - 1)) * (w + 30) - 15 + (r1 - 0.5) * 18;
        const th = hMin + r2 * (hMax - hMin);
        const topY = h * (baseMin + r3 * (baseMax - baseMin)) - th;
        const halfBase = th * (0.14 + r1 * 0.07);

        ctx.beginPath();
        ctx.moveTo(tx, topY);
        const tiers = 11;
        // Right drooping bough edge
        for (let t = 1; t <= tiers; t++) {
          const f = t / tiers;
          const jit = 0.78 + 0.36 * Math.abs(Math.sin(i * 7.3 + t * 4.1));
          const bx = tx + halfBase * f * jit;
          const by = topY + th * f;
          ctx.lineTo(bx, by);
          if (t < tiers) {
            ctx.lineTo(tx + halfBase * f * 0.42, by + th * 0.025);
          }
        }
        ctx.lineTo(tx + 4, h);
        ctx.lineTo(tx - 4, h);
        // Left drooping bough edge
        for (let t = tiers; t >= 1; t--) {
          const f = t / tiers;
          const jit = 0.78 + 0.36 * Math.abs(Math.cos(i * 6.1 + t * 3.7));
          const bx = tx - halfBase * f * jit;
          const by = topY + th * f;
          if (t < tiers) {
            ctx.lineTo(tx - halfBase * f * 0.42, by + th * 0.025);
          }
          ctx.lineTo(bx, by);
        }
        ctx.closePath();
        ctx.fill();
      }
    };

    // Distant hazy pine line
    drawForestLayer(22, 1.7, 0.78, 0.84, 'rgba(66, 76, 84, 0.55)', 125, 195);
    // Midground soft atmospheric wash separating ridges
    const mist = ctx.createLinearGradient(0, h * 0.45, 0, h * 0.85);
    mist.addColorStop(0, 'rgba(182, 190, 196, 0)');
    mist.addColorStop(0.55, 'rgba(176, 184, 190, 0.22)');
    mist.addColorStop(1, 'rgba(26, 32, 36, 0.35)');
    ctx.fillStyle = mist;
    ctx.fillRect(0, h * 0.45, w, h * 0.45);
    // Foreground darker Douglas-firs
    drawForestLayer(13, 4.3, 0.86, 0.94, 'rgba(24, 30, 32, 0.86)', 165, 255);
  });
}

function createDraftingSheetTexture(): CanvasTexture {
  return makeCanvasTexture(640, 384, (ctx, w, h) => {
    ctx.fillStyle = '#e7dcc8';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(46, 58, 72, 0.16)';
    ctx.lineWidth = 1;
    for (let x = 24; x < w; x += 24) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 24; y < h; y += 24) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
    // Clean schematic cabin gable elevation & process nodes
    ctx.strokeStyle = '#242b33';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(42, 42, 230, 150);
    ctx.beginPath();
    ctx.moveTo(42, 118);
    ctx.lineTo(157, 56);
    ctx.lineTo(272, 118);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(157, 56);
    ctx.lineTo(157, 192);
    ctx.stroke();

    ctx.fillStyle = '#242b33';
    ctx.font = '600 18px monospace';
    ctx.fillText('05 / STUDIO WORKFLOW', 310, 82);
    ctx.font = '14px monospace';
    ctx.fillText('I.   MODEL CONSTRAINT', 310, 128);
    ctx.fillText('II.  BUILD VERTICAL SLICE', 310, 162);
    ctx.fillText('III. MEASURE & POLISH', 310, 196);
    ctx.strokeStyle = '#c87236';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(310, 224);
    ctx.lineTo(560, 224);
    ctx.stroke();
  });
}

function createRugTexture(): CanvasTexture {
  return makeCanvasTexture(512, 384, (ctx, w, h) => {
    ctx.fillStyle = '#332924';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#8e6c4e';
    ctx.lineWidth = 10;
    ctx.strokeRect(20, 20, w - 40, h - 40);
    ctx.strokeStyle = '#5a4334';
    ctx.lineWidth = 3;
    ctx.strokeRect(44, 44, w - 88, h - 88);
    // Subtle diamond weave motif
    ctx.strokeStyle = 'rgba(205, 164, 118, 0.28)';
    ctx.lineWidth = 2;
    for (let x = 88; x < w - 60; x += 64) {
      for (let y = 88; y < h - 60; y += 64) {
        ctx.beginPath();
        ctx.moveTo(x, y - 16);
        ctx.lineTo(x + 16, y);
        ctx.lineTo(x, y + 16);
        ctx.lineTo(x - 16, y);
        ctx.closePath();
        ctx.stroke();
      }
    }
  });
}

function createCaptionPlateTexture(index: string, title: string): CanvasTexture {
  return makeCanvasTexture(384, 72, (ctx, w, h) => {
    ctx.fillStyle = '#181412';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#c99354';
    ctx.lineWidth = 3;
    ctx.strokeRect(2, 2, w - 4, h - 4);
    ctx.fillStyle = '#e7c18d';
    ctx.font = '500 18px monospace';
    ctx.fillText(index, 22, 43);
    ctx.fillStyle = '#f4ede2';
    ctx.font = '400 28px Georgia, serif';
    ctx.fillText(title, 72, 45);
  });
}

function createResumePageTexture(ownerName: string): CanvasTexture {
  return makeCanvasTexture(320, 420, (ctx, w, h) => {
    ctx.fillStyle = '#eee4d2';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#1b1d22';
    ctx.font = '600 22px Georgia, serif';
    ctx.fillText('RESUME', 28, 52);
    ctx.font = '13px monospace';
    ctx.fillStyle = '#6f4b2a';
    ctx.fillText(ownerName.toUpperCase(), 28, 76);
    ctx.fillStyle = 'rgba(27, 29, 34, 0.25)';
    for (let y = 112; y < 380; y += 22) {
      const rw = y % 44 === 0 ? w - 82 : w - 58;
      ctx.fillRect(28, y, rw, 5);
    }
  });
}

function createJournalPageTexture(): CanvasTexture {
  return makeCanvasTexture(384, 256, (ctx, w, h) => {
    ctx.fillStyle = '#ebe0cb';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#d3c4aa';
    ctx.fillRect(w / 2 - 4, 0, 8, h);
    ctx.fillStyle = '#25211c';
    ctx.font = 'italic 16px Georgia, serif';
    ctx.fillText('Field Notes', 28, 42);
    ctx.fillText('Blog · Log', w / 2 + 24, 42);
    ctx.fillStyle = 'rgba(37, 33, 28, 0.28)';
    for (let y = 66; y < 224; y += 16) {
      ctx.fillRect(28, y, 134, 3);
      ctx.fillRect(w / 2 + 24, y, 132, 3);
    }
  });
}

export function buildInterior(
  config: PortfolioConfig,
  textures: ProceduralTextureLibrary,
  maxAnisotropy = 8
): InteriorRig {
  const group = new Group();
  group.name = 'vaulted-studio-interior';
  const interactables: InteriorInteractable[] = [];
  const disposableTextures: Texture[] = [];
  const disposableMaterials: MeshStandardMaterial[] = [];

  const roomW = 14.0; // x in [-7, +7]
  const roomD = 11.0; // z in [-5.5, +5.5]
  const wallH = 3.4;
  const ridgeH = 5.4;

  // Shared scanned PBRs (reuses existing cached public/textures/)
  const floorPbr = createPbrMaterial({
    slug: 'weathered_brown_planks',
    basePath: './textures',
    repeat: [6, 5],
    anisotropy: maxAnisotropy,
    roughness: 0.65,
    metalness: 0.0,
    aoMapIntensity: 1.15,
    normalScale: 0.95,
    fallbackColor: '#433022',
  });
  floorPbr.material.color.set('#967a62');

  const wallPbr = createPbrMaterial({
    slug: 'weathered_brown_planks',
    basePath: './textures',
    repeat: [4, 2],
    anisotropy: maxAnisotropy,
    roughness: 0.9,
    metalness: 0.0,
    aoMapIntensity: 1.18,
    normalScale: 1.1,
    fallbackColor: '#4b3627',
  });
  wallPbr.material.color.set('#a88c72');

  const beamPbr = createPbrMaterial({
    slug: 'knotted_pine_bark',
    basePath: './textures',
    repeat: [1.5, 4],
    anisotropy: maxAnisotropy,
    roughness: 0.92,
    metalness: 0.0,
    aoMapIntensity: 1.2,
    normalScale: 1.15,
    fallbackColor: '#3a2a1e',
  });
  beamPbr.material.color.set('#7a6250');

  const stonePbr = createPbrMaterial({
    slug: 'rock_wall_02',
    basePath: './textures',
    repeat: [1.6, 2.8],
    anisotropy: maxAnisotropy,
    roughness: 0.95,
    metalness: 0.0,
    aoMapIntensity: 1.25,
    normalScale: 1.35,
    fallbackColor: '#5c5750',
  });

  const darkTrimMat = new MeshStandardMaterial({ color: '#1f1814', roughness: 0.78, metalness: 0.06 });
  const walnutMat = new MeshStandardMaterial({ color: '#2b1e16', roughness: 0.68, metalness: 0.08 });
  const brassMat = new MeshStandardMaterial({ color: '#c8954e', roughness: 0.34, metalness: 0.85 });
  const ironMat = new MeshStandardMaterial({ color: '#1b1d20', roughness: 0.44, metalness: 0.82 });
  disposableMaterials.push(darkTrimMat, walnutMat, brassMat, ironMat);

  const addBox = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: MeshStandardMaterial,
    parent: Object3D = group,
    castShadow = false
  ) => {
    const geo = new BoxGeometry(w, h, d);
    ensureAoUv(geo);
    const mesh = new Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  // ── 1. Floor, Rug & Baseboards ───────────────────────────────────────────
  const floorGeo = new PlaneGeometry(roomW, roomD);
  floorGeo.rotateX(-Math.PI / 2);
  ensureAoUv(floorGeo);
  const floorMesh = new Mesh(floorGeo, floorPbr.material);
  floorMesh.receiveShadow = true;
  group.add(floorMesh);

  const rugTex = createRugTexture();
  disposableTextures.push(rugTex);
  const rugMat = new MeshStandardMaterial({ map: rugTex, roughness: 0.96, metalness: 0.0 });
  disposableMaterials.push(rugMat);
  const rugGeo = new PlaneGeometry(5.2, 3.8);
  rugGeo.rotateX(-Math.PI / 2);
  ensureAoUv(rugGeo);
  const rugMesh = new Mesh(rugGeo, rugMat);
  rugMesh.position.set(0, 0.012, 0.2);
  rugMesh.receiveShadow = true;
  group.add(rugMesh);

  // Baseboards along perimeter
  addBox(roomW, 0.16, 0.08, 0, 0.08, -roomD / 2 + 0.04, darkTrimMat);
  addBox(roomW, 0.16, 0.08, 0, 0.08, roomD / 2 - 0.04, darkTrimMat);
  addBox(0.08, 0.16, roomD, -roomW / 2 + 0.04, 0.08, 0, darkTrimMat);
  addBox(0.08, 0.16, roomD, roomW / 2 - 0.04, 0.08, 0, darkTrimMat);

  // ── 2. Perimeter Walls with Window Openings (East & North-East) ──────────
  // West wall (solid behind hearth & drafting board)
  addBox(0.14, wallH, roomD, -roomW / 2, wallH / 2, 0, wallPbr.material);
  // South wall (solid behind Gallery & entry door)
  addBox(roomW, wallH, 0.14, 0, wallH / 2, roomD / 2, wallPbr.material);

  // North wall (split around North-East window: x in [4.0, 5.6], y in [0.85, 2.75])
  addBox(11.0, wallH, 0.14, -1.5, wallH / 2, -roomD / 2, wallPbr.material);
  addBox(1.4, wallH, 0.14, 6.3, wallH / 2, -roomD / 2, wallPbr.material);
  addBox(1.6, 0.85, 0.14, 4.8, 0.425, -roomD / 2, wallPbr.material);
  addBox(1.6, 0.65, 0.14, 4.8, 3.075, -roomD / 2, wallPbr.material);

  // East wall (split around East Study Desk window: z in [-0.6, +1.6], y in [0.85, 2.95])
  addBox(0.14, wallH, 4.9, roomW / 2, wallH / 2, -3.05, wallPbr.material);
  addBox(0.14, wallH, 3.9, roomW / 2, wallH / 2, 3.55, wallPbr.material);
  addBox(0.14, 0.85, 2.2, roomW / 2, 0.425, 0.5, wallPbr.material);
  addBox(0.14, 0.45, 2.2, roomW / 2, 3.175, 0.5, wallPbr.material);

  // Stone hearth chimney breast (West wall, x=-6.68, z=-1.2)
  addBox(0.68, ridgeH, 2.4, -6.68, ridgeH / 2, -1.2, stonePbr.material, group, true);
  // Hearth stone slab on floor
  addBox(1.35, 0.12, 2.65, -6.32, 0.06, -1.2, stonePbr.material);

  // Entry Door on South Wall (z = +5.44, x = 0)
  addBox(1.22, 2.32, 0.1, 0, 1.16, 5.41, darkTrimMat);
  addBox(1.42, 0.12, 0.14, 0, 2.38, 5.4, walnutMat);
  addBox(0.12, 2.36, 0.14, -0.66, 1.18, 5.4, walnutMat);
  addBox(0.12, 2.36, 0.14, 0.66, 1.18, 5.4, walnutMat);

  // ── 3. Vaulted Timber Roof + 5 Exposed Trusses + Gable End Triangles ─────
  const roofRise = ridgeH - wallH; // 2.0m
  const halfW = roomW / 2 + 0.18;
  const slopeAngle = Math.atan2(roofRise, roomW / 2);
  const slopeLen = halfW / Math.cos(slopeAngle);

  for (const side of [-1, 1]) {
    const slab = addBox(slopeLen, 0.14, roomD + 0.2, side * Math.cos(slopeAngle) * (slopeLen / 2), ridgeH - Math.sin(slopeAngle) * (slopeLen / 2) + 0.06, 0, wallPbr.material);
    slab.rotation.z = -side * slopeAngle;
  }

  // Solid gable triangles sealing North & South ends up to ridgeH
  const makeGableEnd = (zPos: number) => {
    const gPos = new Float32Array([
      -roomW / 2, wallH, 0, roomW / 2, wallH, 0, 0, ridgeH, 0,
      roomW / 2, wallH, 0, -roomW / 2, wallH, 0, 0, ridgeH, 0,
    ]);
    const gUv = new Float32Array([0, 0, 2, 0, 1, 1, 0, 0, 2, 0, 1, 1]);
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(gPos, 3));
    geo.setAttribute('uv', new BufferAttribute(gUv, 2));
    geo.setAttribute('uv1', new BufferAttribute(gUv.slice(), 2));
    geo.computeVertexNormals();
    const m = new Mesh(geo, wallPbr.material);
    m.position.z = zPos;
    group.add(m);
  };
  makeGableEnd(-roomD / 2 + 0.05);
  makeGableEnd(roomD / 2 - 0.05);

  // Ridge beam + 5 exposed timber trusses along Z
  addBox(0.26, 0.28, roomD + 0.1, 0, ridgeH - 0.12, 0, beamPbr.material);
  for (const tz of [-4.4, -2.2, 0.0, 2.2, 4.4]) {
    addBox(roomW - 0.1, 0.22, 0.22, 0, 3.35, tz, beamPbr.material);
    addBox(0.2, roofRise - 0.1, 0.2, 0, 3.35 + roofRise / 2, tz, beamPbr.material);
    for (const side of [-1, 1]) {
      const r = addBox(slopeLen - 0.1, 0.18, 0.18, side * Math.cos(slopeAngle) * ((slopeLen - 0.1) / 2), ridgeH - Math.sin(slopeAngle) * ((slopeLen - 0.1) / 2) - 0.08, tz, beamPbr.material);
      r.rotation.z = -side * slopeAngle;
    }
  }

  // ── 4. Mood-Synced Windows & Backdrop Cards ──────────────────────────────
  const backdropTex = createWindowBackdropTexture();
  disposableTextures.push(backdropTex);
  const backdropMat = new MeshBasicMaterial({
    map: backdropTex,
    color: new Color('#e8b88a'),
    side: DoubleSide,
  });

  const addWindowTrim = (x: number, y: number, z: number, w: number, h: number, rotY: number) => {
    const win = new Group();
    win.position.set(x, y, z);
    win.rotation.y = rotY;
    addBox(w + 0.18, 0.1, 0.18, 0, h / 2 + 0.04, 0, darkTrimMat, win);
    addBox(w + 0.24, 0.11, 0.24, 0, -h / 2 - 0.04, 0.02, darkTrimMat, win);
    addBox(0.1, h, 0.18, -w / 2 - 0.04, 0, 0, darkTrimMat, win);
    addBox(0.1, h, 0.18, w / 2 + 0.04, 0, 0, darkTrimMat, win);
    addBox(0.05, h, 0.06, 0, 0, 0, darkTrimMat, win);
    addBox(w, 0.05, 0.06, 0, 0, 0, darkTrimMat, win);
    // Exterior sky + pine silhouette card 4.5m outside the window
    const card = new Mesh(new PlaneGeometry(w * 2.8, h * 2.4), backdropMat);
    card.position.set(0, 0.15, -4.5);
    win.add(card);
    group.add(win);
  };
  addWindowTrim(6.95, 1.9, 0.5, 2.2, 2.1, -Math.PI / 2);
  addWindowTrim(4.8, 1.8, -5.45, 1.6, 1.9, 0);

  // ── 5. Interactive Zone A: Craft Wall (03 · WORK, North Wall z = -5.42) ─
  const texLoader = new TextureLoader();
  const craftXs = [-2.7, -0.9, 0.9, 2.7];
  const craftReady: Array<Promise<void>> = [];

  for (let i = 0; i < Math.min(config.projects.length, 4); i++) {
    const project = config.projects[i]!;
    const fx = craftXs[i]!;
    const frameGroup = new Group();
    frameGroup.position.set(fx, 2.34, -5.42);
    frameGroup.name = `craft-frame-${project.id}`;

    // Walnut outer shadow-box frame
    addBox(1.56, 1.11, 0.08, 0, 0, 0.04, walnutMat, frameGroup);
    // Subtle hover brass rim
    const rimMat = new MeshStandardMaterial({
      color: '#c8954e',
      emissive: new Color('#ff9f43'),
      emissiveIntensity: 0.08,
      roughness: 0.35,
      metalness: 0.85,
    });
    disposableMaterials.push(rimMat);
    addBox(1.48, 1.03, 0.025, 0, 0, 0.075, rimMat, frameGroup);

    const artMat = new MeshStandardMaterial({
      color: '#201e1c',
      roughness: 0.45,
      metalness: 0.05,
    });
    disposableMaterials.push(artMat);
    const artPlane = new Mesh(new PlaneGeometry(1.4, 0.94), artMat);
    artPlane.position.set(0, 0, 0.092);
    frameGroup.add(artPlane);

    craftReady.push(
      new Promise<void>((resolve) => {
        texLoader.load(
          project.plateImage,
          (t) => {
            t.colorSpace = SRGBColorSpace;
            disposableTextures.push(t);
            artMat.map = t;
            artMat.color.setHex(0xffffff);
            artMat.needsUpdate = true;
            resolve();
          },
          undefined,
          () => resolve()
        );
      })
    );

    // Brass title plaque underneath frame
    const plaqueTex = createCaptionPlateTexture(project.index, project.title);
    disposableTextures.push(plaqueTex);
    const plaqueMat = new MeshStandardMaterial({ map: plaqueTex, roughness: 0.42, metalness: 0.3 });
    disposableMaterials.push(plaqueMat);
    const plaque = new Mesh(new PlaneGeometry(0.92, 0.17), plaqueMat);
    plaque.position.set(0, -0.68, 0.03);
    frameGroup.add(plaque);

    group.add(frameGroup);
    interactables.push({
      mesh: artPlane,
      payload: { kind: 'project', project, label: `${project.index} · ${project.title}` },
      setHover: (hovered) => {
        rimMat.emissiveIntensity = hovered ? 1.15 : 0.08;
      },
    });
  }

  // Warm sconce lights over Craft Wall (castShadow = false)
  const craftLightL = new PointLight(0xffb870, 2.8, 7.5, 1.8);
  craftLightL.position.set(-1.8, 2.95, -4.85);
  const craftLightR = new PointLight(0xffb870, 2.8, 7.5, 1.8);
  craftLightR.position.set(1.8, 2.95, -4.85);
  group.add(craftLightL, craftLightR);

  // ── 6. Zone B: Study Desk, Tea Steam, Journal & Resume Folio ─────────────
  const deskLampLight = new PointLight(0xffb060, 3.4, 6.0, 1.8);
  deskLampLight.position.set(5.45, 1.38, -0.2);
  group.add(deskLampLight);

  // Soft steam particles above tea_set_01 (8 low-opacity particles)
  const steamCount = 8;
  const steamPos = new Float32Array(steamCount * 3);
  const steamLife = new Float32Array(steamCount);
  for (let i = 0; i < steamCount; i++) steamLife[i] = i / steamCount;
  const steamGeo = new BufferGeometry();
  steamGeo.setAttribute('position', new BufferAttribute(steamPos, 3));
  steamGeo.setAttribute('aLife', new BufferAttribute(steamLife, 1));
  const steamMat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uMap: { value: textures.smokePuff } },
    vertexShader: /* glsl */ `
      attribute float aLife;
      varying float vLife;
      void main() {
        vLife = aLife;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = min(64.0, mix(14.0, 38.0, aLife) * (4.0 / max(1.0, -mv.z)));
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      varying float vLife;
      void main() {
        vec4 tex = texture2D(uMap, gl_PointCoord);
        float env = smoothstep(0.0, 0.25, vLife) * smoothstep(1.0, 0.2, vLife);
        gl_FragColor = vec4(vec3(0.95, 0.92, 0.88), tex.a * env * 0.22);
      }
    `,
  });
  const steamPoints = new Points(steamGeo, steamMat);
  const steamAnchor = new Vector3(5.15, 0.92, 1.05);
  group.add(steamPoints);

  // ── 7. Zone C: Hearth Light & Wall-Mounted Drafting Board ────────────────
  const hearthLight = new PointLight(0xff8a3d, 2.8, 8.5, 1.7);
  hearthLight.position.set(-5.45, 0.9, -1.2);
  group.add(hearthLight);

  const draftingTex = createDraftingSheetTexture();
  disposableTextures.push(draftingTex);
  const draftingMat = new MeshStandardMaterial({ map: draftingTex, roughness: 0.78 });
  disposableMaterials.push(draftingMat);
  const draftingFrame = new Group();
  draftingFrame.position.set(-6.88, 1.95, 1.6);
  draftingFrame.rotation.y = Math.PI / 2;
  addBox(2.2, 1.35, 0.06, 0, 0, 0, walnutMat, draftingFrame);
  const draftingSheet = new Mesh(new PlaneGeometry(2.04, 1.18), draftingMat);
  draftingSheet.position.z = 0.036;
  draftingFrame.add(draftingSheet);
  group.add(draftingFrame);

  // ── 8. Zone D: Gallery Wall Sconce Lights (South-West z = +5.34) ─────────
  const galLightL = new PointLight(0xffb870, 2.6, 6.8, 1.75);
  galLightL.position.set(-4.5, 2.95, 4.78);
  const galLightR = new PointLight(0xffb870, 3.6, 7.6, 1.65);
  galLightR.position.set(-1.9, 2.95, 4.65);
  const galLightFarR = new PointLight(0xffb670, 2.3, 6.2, 1.7);
  galLightFarR.position.set(-1.1, 2.45, 4.35);
  group.add(galLightL, galLightR, galLightFarR);

  // Soft interior fill bounce so dark timber corners never crush to pure black
  const bounceLight = new PointLight(0xc9b49c, 1.05, 18, 1.2);
  bounceLight.position.set(1.2, 3.6, 0.5);
  group.add(bounceLight);

  // ── 9. Async Load of All 10 Poly Haven Interior Props + Gallery Art ──────
  const loadInteriorProps = async () => {
    const loader = await createMeshoptLoader();
    const [
      tableGlb,
      deskLampGlb,
      teaGlb,
      booksGlb,
      sconceGlb,
      heaterGlb,
      chairGlb,
      cabinetGlb,
      oilLampGlb,
      frameGlb,
    ] = await Promise.all([
      loadProp('./models/wooden_table_02.glb', loader),
      loadProp('./models/desk_lamp_arm_01.glb', loader),
      loadProp('./models/tea_set_01.glb', loader),
      loadProp('./models/book_encyclopedia_set_01.glb', loader),
      loadProp('./models/industrial_wall_sconce.glb', loader),
      loadProp('./models/scandinavian_masonry_heater.glb', loader),
      loadProp('./models/mid_century_lounge_chair.glb', loader),
      loadProp('./models/vintage_cabinet_01.glb', loader),
      loadProp('./models/vintage_oil_lamp.glb', loader),
      loadProp('./models/fancy_picture_frame_01.glb', loader),
    ]);

    // Study Desk (Zone B) — measure exact WORLD-space Box3 after rotation so zero props float/overhang!
    let tBox = new Box3(new Vector3(4.78, 0, -0.58), new Vector3(5.82, 0.78, 1.58));
    const deskCenterX = 5.3;
    const deskCenterZ = 0.5;
    if (tableGlb) {
      const wrap = new Group();
      fitToHeight(tableGlb, 0.78, true);
      // Soften tabletop specular glare so journal & resume folio stay crisp under Dawn light
      tableGlb.traverse((c) => {
        const m = c as Mesh;
        if (m.isMesh && m.material instanceof MeshStandardMaterial) {
          m.material.roughness = Math.max(0.88, m.material.roughness);
          m.material.metalness = 0.0;
        }
      });
      wrap.add(tableGlb);
      wrap.position.set(deskCenterX, 0, deskCenterZ);
      wrap.rotation.y = Math.PI / 2;
      wrap.updateMatrixWorld(true);
      // Measure actual rotated world footprint; gently stretch along world Z only if narrower than 2.0m
      const preBox = new Box3().setFromObject(wrap);
      const preSize = preBox.getSize(new Vector3());
      const scaleZ = preSize.z < 2.05 ? Math.min(1.45, 2.1 / Math.max(0.5, preSize.z)) : 1.0;
      const scaleX = preSize.x < 0.92 ? Math.min(1.25, 0.96 / Math.max(0.4, preSize.x)) : 1.0;
      // Since wrap.rotation.y = PI/2, local X -> world -Z and local Z -> world +X
      tableGlb.scale.multiply(new Vector3(scaleZ, 1.0, scaleX));
      wrap.updateMatrixWorld(true);
      tBox = new Box3().setFromObject(wrap);
      group.add(wrap);
    } else {
      addBox(1.04, 0.78, 2.16, deskCenterX, 0.39, deskCenterZ, walnutMat, group, true);
    }

    const deskTopY = tBox.max.y;
    const tCenter = tBox.getCenter(new Vector3());
    const placeOnTable = (
      obj: Group,
      targetH: number,
      desiredX: number,
      desiredZ: number,
      rotY: number,
      embed = 0.005
    ): Box3 => {
      const wrap = new Group();
      fitToHeight(obj, targetH, false);
      wrap.add(obj);
      wrap.rotation.y = rotY;
      wrap.position.set(desiredX, deskTopY - embed, desiredZ);
      wrap.updateMatrixWorld(true);
      // Clamp cleanly inside exact world tabletop Box3 with generous margins
      const pb = new Box3().setFromObject(wrap);
      const marginX = 0.06;
      const marginZ = 0.09;
      let dx = 0;
      let dz = 0;
      if (pb.min.x < tBox.min.x + marginX) dx += tBox.min.x + marginX - pb.min.x;
      if (pb.max.x > tBox.max.x - marginX) dx -= pb.max.x - (tBox.max.x - marginX);
      if (pb.min.z < tBox.min.z + marginZ) dz += tBox.min.z + marginZ - pb.min.z;
      if (pb.max.z > tBox.max.z - marginZ) dz -= pb.max.z - (tBox.max.z - marginZ);
      wrap.position.x += dx;
      wrap.position.z += dz;
      wrap.updateMatrixWorld(true);
      group.add(wrap);
      return new Box3().setFromObject(wrap);
    };

    // Place every study prop mathematically inside the tabletop:
    //   left (-Z): books -> desk lamp -> journal -> resume folio -> tea set :right (+Z)
    if (booksGlb) {
      placeOnTable(booksGlb, 0.2, tCenter.x + 0.14, tBox.min.z + 0.28, Math.PI / 2);
    }
    if (deskLampGlb) {
      const lb = placeOnTable(deskLampGlb, 0.48, tCenter.x + 0.2, tCenter.z - 0.36, -Math.PI * 0.55);
      const lc = lb.getCenter(new Vector3());
      deskLampLight.position.set(lc.x - 0.08, lb.max.y - 0.04, lc.z + 0.05);
    }
    if (teaGlb) {
      const tb = placeOnTable(teaGlb, 0.16, tCenter.x - 0.02, tBox.max.z - 0.26, -0.5);
      const tc = tb.getCenter(new Vector3());
      steamAnchor.set(tc.x, tb.max.y - 0.02, tc.z);
    }

    // Open Leather Journal (Blog / Field Notes) — centered cleanly on tabletop
    const journalGroup = new Group();
    journalGroup.position.set(tCenter.x - 0.12, deskTopY + 0.015, tCenter.z - 0.08);
    journalGroup.rotation.y = -Math.PI / 2 + 0.08;
    const jRimMat = new MeshStandardMaterial({
      color: '#4a2618',
      emissive: new Color('#ff9f43'),
      emissiveIntensity: 0.06,
      roughness: 0.72,
    });
    disposableMaterials.push(jRimMat);
    addBox(0.46, 0.025, 0.3, 0, 0, 0, jRimMat, journalGroup);
    const jPageTex = createJournalPageTexture();
    disposableTextures.push(jPageTex);
    const jPageMat = new MeshStandardMaterial({ map: jPageTex, roughness: 0.85 });
    disposableMaterials.push(jPageMat);
    const jPage = new Mesh(new PlaneGeometry(0.42, 0.27), jPageMat);
    jPage.rotation.x = -Math.PI / 2;
    jPage.position.y = 0.016;
    journalGroup.add(jPage);
    group.add(journalGroup);
    interactables.push({
      mesh: jPage,
      payload: { kind: 'blog', label: 'Open Field Notes / Blog' },
      setHover: (h) => {
        jRimMat.emissiveIntensity = h ? 0.95 : 0.06;
      },
    });

    // Brass-Clipped Resume Folio — centered cleanly beside journal on tabletop
    const resumeGroup = new Group();
    resumeGroup.position.set(tCenter.x - 0.12, deskTopY + 0.012, tCenter.z + 0.3);
    resumeGroup.rotation.y = -Math.PI / 2 - 0.12;
    const rClipMat = new MeshStandardMaterial({
      color: '#c8954e',
      emissive: new Color('#ff9f43'),
      emissiveIntensity: 0.08,
      roughness: 0.32,
      metalness: 0.85,
    });
    disposableMaterials.push(rClipMat);
    addBox(0.24, 0.015, 0.33, 0, 0, 0, walnutMat, resumeGroup);
    addBox(0.11, 0.022, 0.036, 0, 0.014, -0.14, rClipMat, resumeGroup);
    const rPageTex = createResumePageTexture(config.owner.name);
    disposableTextures.push(rPageTex);
    const rPageMat = new MeshStandardMaterial({ map: rPageTex, roughness: 0.85 });
    disposableMaterials.push(rPageMat);
    const rPage = new Mesh(new PlaneGeometry(0.21, 0.29), rPageMat);
    rPage.rotation.x = -Math.PI / 2;
    rPage.position.set(0, 0.011, 0.01);
    resumeGroup.add(rPage);
    group.add(resumeGroup);
    interactables.push({
      mesh: rPage,
      payload: { kind: 'resume', label: 'Resume Folio (PDF)' },
      setHover: (h) => {
        rClipMat.emissiveIntensity = h ? 1.1 : 0.08;
      },
    });

    // Wall sconces (2x Craft Wall North, 2x Gallery Wall South-West)
    if (sconceGlb) {
      const sconceSpots: Array<[number, number, number, number]> = [
        [-1.8, 2.85, -5.32, 0],
        [1.8, 2.85, -5.32, 0],
        [-4.5, 2.85, 5.3, Math.PI],
        [-2.3, 2.85, 5.3, Math.PI],
      ];
      for (const [sx, sy, sz, ry] of sconceSpots) {
        const wrap = new Group();
        const clone = sconceGlb.clone(true);
        fitToHeight(clone, 0.36, false);
        wrap.add(clone);
        wrap.position.set(sx, sy, sz);
        wrap.rotation.y = ry;
        group.add(wrap);
      }
    }

    // Hearth & Drafting Corner (Zone C)
    if (heaterGlb) {
      const wrap = new Group();
      fitToHeight(heaterGlb, 2.15, true);
      wrap.add(heaterGlb);
      wrap.position.set(-6.05, 0, -1.2);
      wrap.rotation.y = Math.PI / 2;
      group.add(wrap);
      // Matte cast-iron top flue collar connecting heater up into stone chimney breast
      addBox(0.18, 1.45, 0.18, -6.28, 2.86, -1.2, ironMat);
      addBox(0.32, 0.08, 0.32, -6.28, 2.16, -1.2, ironMat);
    }
    if (chairGlb) {
      const wrap = new Group();
      fitToHeight(chairGlb, 0.88, true);
      wrap.add(chairGlb);
      wrap.position.set(-4.0, 0, 0.45);
      wrap.rotation.y = -2.35;
      group.add(wrap);
    }
    let cabinetTopY = 0.86;
    if (cabinetGlb) {
      const wrap = new Group();
      const fit = fitToHeight(cabinetGlb, 0.86, false);
      cabinetTopY = fit.height;
      wrap.add(cabinetGlb);
      wrap.position.set(-6.35, 0, 1.6);
      wrap.rotation.y = Math.PI / 2;
      group.add(wrap);
    }
    if (oilLampGlb) {
      const wrap = new Group();
      fitToHeight(oilLampGlb, 0.34, false);
      wrap.add(oilLampGlb);
      // Dead-center on top of vintage_cabinet_01 with subtle warm glow
      wrap.position.set(-6.35, cabinetTopY - 0.015, 1.6);
      const oilLight = new PointLight(0xffa44a, 1.4, 3.6, 1.8);
      oilLight.position.set(0.08, 0.22, 0);
      wrap.add(oilLight);
      group.add(wrap);
    }

    // Gallery Wall (Zone D, South-West z = +5.34)
    const galleryLoads: Array<Promise<void>> = [];
    for (const item of GALLERY_ITEMS) {
      const frameWrap = new Group();
      frameWrap.position.set(item.wallPos[0], item.wallPos[1], item.wallPos[2]);
      frameWrap.rotation.y = Math.PI;

      const hoverMat = new MeshStandardMaterial({
        color: '#c8954e',
        emissive: new Color('#ff9f43'),
        emissiveIntensity: 0.04,
        roughness: 0.36,
        metalness: 0.85,
      });
      disposableMaterials.push(hoverMat);

      const artW = (item.portrait ? 0.56 : 0.84) * item.frameScale;
      const artH = (item.portrait ? 0.82 : 0.62) * item.frameScale;
      const targetAspect = artW / artH;

      if (frameGlb) {
        const fc = frameGlb.clone(true);
        if (item.portrait) {
          fc.rotation.z = Math.PI / 2;
        }
        const fFit = fitToHeight(fc, artH + 0.24, false);
        // Align center vertically & push back against wall
        fc.position.y -= fFit.height / 2;
        frameWrap.add(fc);
      } else {
        addBox(artW + 0.14, artH + 0.14, 0.06, 0, 0, 0, walnutMat, frameWrap);
      }
      addBox(artW + 0.05, artH + 0.05, 0.02, 0, 0, 0.032, hoverMat, frameWrap);

      const picMat = new MeshStandardMaterial({ color: '#1b1d22', roughness: 0.55 });
      disposableMaterials.push(picMat);
      const pic = new Mesh(new PlaneGeometry(artW, artH), picMat);
      pic.position.z = 0.048;
      frameWrap.add(pic);

      galleryLoads.push(
        new Promise<void>((resolve) => {
          texLoader.load(
            item.imageUrl,
            (t) => {
              t.colorSpace = SRGBColorSpace;
              // Cover-fit texture UVs so landscape or portrait photos never stretch
              const img = t.image as HTMLImageElement | undefined;
              if (img && img.width > 0 && img.height > 0) {
                const imgAspect = img.width / img.height;
                if (imgAspect > targetAspect) {
                  const rx = targetAspect / imgAspect;
                  t.repeat.set(rx, 1);
                  t.offset.set((1 - rx) / 2, 0);
                } else {
                  const ry = imgAspect / targetAspect;
                  t.repeat.set(1, ry);
                  t.offset.set(0, (1 - ry) / 2);
                }
              }
              disposableTextures.push(t);
              picMat.map = t;
              picMat.color.setHex(0xffffff);
              picMat.needsUpdate = true;
              resolve();
            },
            undefined,
            () => resolve()
          );
        })
      );

      group.add(frameWrap);
      interactables.push({
        mesh: pic,
        payload: { kind: 'gallery', item, label: item.title },
        setHover: (h) => {
          hoverMat.emissiveIntensity = h ? 1.05 : 0.04;
        },
      });
    }
    await Promise.all(galleryLoads);
  };

  const ready = Promise.all([
    floorPbr.ready,
    wallPbr.ready,
    beamPbr.ready,
    stonePbr.ready,
    ...craftReady,
    loadInteriorProps(),
  ]).then(() => undefined);

  const steamPosAttr = steamGeo.attributes.position as BufferAttribute;
  const steamLifeAttr = steamGeo.attributes.aLife as BufferAttribute;

  const update = (time: number, dt: number, mood: MoodState) => {
    const safeDt = Math.min(0.05, Math.max(0, dt));

    // Sync window backdrop sky cards cleanly with Dawn / Dusk / Night
    backdropMat.color.setRGB(
      Math.max(0.14, mood.skyHorizon.r * 1.15),
      Math.max(0.16, mood.skyHorizon.g * 1.12),
      Math.max(0.24, mood.skyHorizon.b * 1.2)
    );

    // Subtle warm hearth firebox flicker
    const flicker = 0.85 + 0.1 * Math.sin(time * 9.7) + 0.05 * Math.sin(time * 21.3);
    hearthLight.intensity = (2.1 + mood.lanternIntensity * 0.45) * flicker;
    deskLampLight.intensity = 2.8 + Math.min(1.2, mood.lanternIntensity * 0.35);

    // Tea steam rising gently
    for (let i = 0; i < steamCount; i++) {
      let life = steamLife[i]! + safeDt * 0.38;
      if (life >= 1) life -= 1;
      steamLife[i] = life;
      steamPosAttr.setXYZ(
        i,
        steamAnchor.x + Math.sin(time * 1.4 + i) * 0.04 * life,
        steamAnchor.y + life * 0.36,
        steamAnchor.z + Math.cos(time * 1.1 + i * 1.3) * 0.04 * life
      );
      steamLifeAttr.setX(i, life);
    }
    steamPosAttr.needsUpdate = true;
    steamLifeAttr.needsUpdate = true;
  };

  const dispose = () => {
    group.traverse((obj) => {
      const m = obj as Mesh;
      if (m.geometry) m.geometry.dispose();
    });
    for (const t of disposableTextures) t.dispose();
    for (const m of disposableMaterials) m.dispose();
    floorPbr.dispose();
    wallPbr.dispose();
    beamPbr.dispose();
    stonePbr.dispose();
    backdropMat.dispose();
    steamGeo.dispose();
    steamMat.dispose();
  };

  return { group, interactables, ready, update, dispose };
}
