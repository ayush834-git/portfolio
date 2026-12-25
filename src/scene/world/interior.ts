import {
  AdditiveBlending,
  Box3,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  ConeGeometry,
  CubeCamera,
  CylinderGeometry,
  DataTexture,
  DoubleSide,
  ExtrudeGeometry,
  Float32BufferAttribute,
  FrontSide,
  Group,
  HalfFloatType,
  InstancedMesh,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  PointLight,
  Points,
  RepeatWrapping,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  Shape,
  SphereGeometry,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  Vector2,
  Vector3,
  WebGLCubeRenderTarget,
  WebGLRenderer,
} from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { GALLERY_ITEMS, type GalleryItem } from '../../config/gallery.ts';
import type { PortfolioConfig, ProjectItem } from '../../config/portfolio.ts';
import { createPbrMaterial, ensureAoUv, ensureAoUvOnObject } from '../loaders/pbrMaterial.ts';
import type { MoodPresetId, MoodState } from '../mood.ts';
import type { QualityTierConfig } from '../qualityTier.ts';
import type { ProceduralTextureLibrary } from '../textures.ts';
import { computeBonfireFlicker } from './bonfire.ts';
import { buildDroopingConiferFoliageGeometry } from './forest.ts';
import { buildVintagePhonograph, type PhonographPlaybackState } from '../phonograph.ts';

export type InteractablePayload =
  | { kind: 'project'; project: ProjectItem; label: string }
  | { kind: 'blog'; label: string }
  | { kind: 'resume'; label: string }
  | { kind: 'gallery'; item: GalleryItem; label: string }
  | { kind: 'contact'; label: string }
  | { kind: 'phonograph'; label: string }
  | { kind: 'fireplace'; label: string }
  | { kind: 'lantern'; label: string }
  | { kind: 'moon'; label: string };

export interface InteriorInteractable {
  mesh: Object3D;
  payload: InteractablePayload;
  setHover: (hovered: boolean) => void;
}

export interface InteriorRig {
  group: Group;
  interactables: InteriorInteractable[];
  /** Stage 1: fast shared PBR readiness (cached from exterior). */
  ready: Promise<void>;
  /** Stage 2: lazily loads interior GLBs, Craft Wall snapshots & Gallery photos in background. */
  startBackgroundLoad: () => Promise<void>;
  setQuality: (cfg: QualityTierConfig) => void;
  stokeFireplace: () => void;
  captureReflectionProbe: (renderer: WebGLRenderer, scene: Scene) => void;
  update: (
    time: number,
    dt: number,
    mood: MoodState,
    moodId?: MoodPresetId,
    playback?: PhonographPlaybackState
  ) => void;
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

/** Warm dark cork pinboard surface texture (#2a2018 base with fine natural grain) */
function createCorkboardTexture(): CanvasTexture {
  return makeCanvasTexture(512, 320, (ctx, w, h) => {
    ctx.fillStyle = '#2a2018';
    ctx.fillRect(0, 0, w, h);
    let s = 1337;
    const rng = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
    for (let i = 0; i < 4200; i++) {
      const x = rng() * w;
      const y = rng() * h;
      const v = rng();
      ctx.fillStyle =
        v > 0.65
          ? 'rgba(116, 86, 58, 0.28)'
          : v > 0.3
            ? 'rgba(62, 44, 30, 0.35)'
            : 'rgba(18, 13, 10, 0.32)';
      ctx.fillRect(x, y, 2 + rng() * 2.5, 1 + rng() * 2);
    }
  });
}

function createSchematicSheetTexture(variant: 'elevation' | 'notes' | 'list'): CanvasTexture {
  return makeCanvasTexture(320, 220, (ctx, w, h) => {
    ctx.fillStyle = '#e5d8c0';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(42, 48, 56, 0.14)';
    ctx.lineWidth = 1;
    for (let x = 20; x < w; x += 20) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 20; y < h; y += 20) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
    ctx.strokeStyle = '#252220';
    ctx.fillStyle = '#252220';
    if (variant === 'elevation') {
      ctx.lineWidth = 2.4;
      ctx.strokeRect(48, 72, 224, 108);
      ctx.beginPath();
      ctx.moveTo(38, 78);
      ctx.lineTo(160, 28);
      ctx.lineTo(282, 78);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(160, 28);
      ctx.lineTo(160, 180);
      ctx.stroke();
      ctx.strokeStyle = '#b45c2a';
      ctx.lineWidth = 2;
      ctx.strokeRect(102, 114, 48, 66);
      ctx.strokeRect(184, 104, 54, 44);
      ctx.font = '600 13px monospace';
      ctx.fillText('CABIN SECTION · 9.2m x 7.8m', 48, 202);
    } else if (variant === 'notes') {
      ctx.font = '600 16px monospace';
      ctx.fillText('05 / WORKFLOW', 28, 42);
      ctx.strokeStyle = '#b45c2a';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(28, 54);
      ctx.lineTo(240, 54);
      ctx.stroke();
      ctx.font = '14px monospace';
      ctx.fillText('I.   MODEL CONSTRAINT', 28, 92);
      ctx.fillText('II.  BUILD THIN SLICE', 28, 124);
      ctx.fillText('III. MEASURE & POLISH', 28, 156);
    } else {
      ctx.font = 'italic 18px Georgia, serif';
      ctx.fillText('Build Checklist', 28, 42);
      ctx.fillStyle = 'rgba(37, 34, 32, 0.34)';
      for (let y = 72; y < 190; y += 22) {
        ctx.strokeRect(28, y - 9, 10, 10);
        ctx.fillRect(48, y - 5, y % 44 === 0 ? 185 : 225, 3);
      }
    }
  });
}

function createCaptionPlateTexture(index: string, title: string): CanvasTexture {
  return makeCanvasTexture(768, 144, (ctx, w, h) => {
    ctx.fillStyle = '#181412';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#c99354';
    ctx.lineWidth = 6;
    ctx.strokeRect(4, 4, w - 8, h - 8);
    ctx.fillStyle = '#e7c18d';
    ctx.font = '500 36px monospace';
    ctx.fillText(index, 44, 86);
    ctx.fillStyle = '#f4ede2';
    ctx.font = '400 56px Georgia, serif';
    ctx.fillText(title, 144, 90);
  });
}

function createResumePageTexture(ownerName: string): CanvasTexture {
  return makeCanvasTexture(1536, 2048, (ctx, w, h) => {
    const sx = w / 384;
    const sy = h / 512;
    ctx.scale(sx, sy);
    ctx.fillStyle = '#e4d8c0';
    ctx.fillRect(0, 0, 384, 512);
    ctx.strokeStyle = 'rgba(72, 46, 24, 0.45)';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(20, 20, 344, 472);
    ctx.fillStyle = '#120f0c';
    ctx.font = '700 34px Georgia, serif';
    ctx.fillText('RESUME', 36, 70);
    ctx.font = '600 15px monospace';
    ctx.fillStyle = '#5a381b';
    ctx.fillText(ownerName.toUpperCase(), 36, 98);
    ctx.strokeStyle = '#6f4826';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(36, 114);
    ctx.lineTo(348, 114);
    ctx.stroke();

    const blocks: Array<{ y: number; h: string; lines: string[] }> = [
      {
        y: 148,
        h: 'EDUCATION',
        lines: [
          'B.Tech Computer Science · Year II',
          'Algorithms, Systems & Applied AI',
          'Hackathon Finalist & Team Lead',
        ],
      },
      {
        y: 262,
        h: 'SELECTED SYSTEMS',
        lines: [
          'VaaniLedger — Voice-to-Zod Ledger',
          'Preroll — Pre-Production Pipeline',
          'Velora — Curated Film Discovery',
          'AgriFlow — Crop Market Advisory',
        ],
      },
      {
        y: 400,
        h: 'STACK & WORKFLOW',
        lines: [
          'TypeScript · React · Next.js · Three.js',
          'Supabase · Groq · Visual QA · Vercel',
        ],
      },
    ];
    for (const blk of blocks) {
      ctx.fillStyle = '#4e2e14';
      ctx.font = '700 13.5px monospace';
      ctx.fillText(blk.h, 36, blk.y);
      ctx.fillStyle = '#1c1510';
      ctx.font = '400 13px Georgia, serif';
      for (let i = 0; i < blk.lines.length; i++) {
        ctx.fillText(blk.lines[i]!, 36, blk.y + 24 + i * 21);
      }
    }
  });
}

function createJournalPageTexture(): CanvasTexture {
  return makeCanvasTexture(2048, 1365, (ctx, w, h) => {
    ctx.scale(w / 768, h / 512);
    const lw = 768;
    const lh = 512;
    ctx.fillStyle = '#e0d0b2';
    ctx.fillRect(0, 0, lw, lh);

    // Rich arched-page crease shadow down center spine
    const gutter = ctx.createLinearGradient(lw / 2 - 58, 0, lw / 2 + 58, 0);
    gutter.addColorStop(0, 'rgba(60, 42, 22, 0)');
    gutter.addColorStop(0.42, 'rgba(54, 36, 20, 0.24)');
    gutter.addColorStop(0.495, 'rgba(26, 16, 8, 0.56)');
    gutter.addColorStop(0.505, 'rgba(26, 16, 8, 0.56)');
    gutter.addColorStop(0.58, 'rgba(54, 36, 20, 0.24)');
    gutter.addColorStop(1, 'rgba(60, 42, 22, 0)');
    ctx.fillStyle = gutter;
    ctx.fillRect(lw / 2 - 58, 0, 116, lh);

    // Ruled parchment lines
    ctx.strokeStyle = 'rgba(72, 54, 34, 0.28)';
    ctx.lineWidth = 1.2;
    for (let y = 104; y < lh - 42; y += 28) {
      ctx.beginPath();
      ctx.moveTo(42, y);
      ctx.lineTo(lw / 2 - 36, y);
      ctx.moveTo(lw / 2 + 36, y);
      ctx.lineTo(lw - 42, y);
      ctx.stroke();
    }

    // Left page: crisp dark espresso serif ink + architectural gable sketch
    ctx.fillStyle = '#16100b';
    ctx.font = 'italic 700 34px Georgia, serif';
    ctx.fillText('Field Notes', 46, 68);
    ctx.fillStyle = '#5a361a';
    ctx.font = '700 13.5px monospace';
    ctx.fillText('ENTRY · BUILD LOG', 46, 94);

    ctx.fillStyle = '#1d1610';
    const leftLines = [
      'Quiet craft beats spectacle.',
      'Tighten the room until every',
      'lamp casts onto real grain.',
      'Measure frame pacing live,',
      'then pare back the excess.',
    ];
    ctx.font = 'italic 22px Georgia, serif';
    for (let i = 0; i < leftLines.length; i++) {
      ctx.fillText(leftLines[i]!, 46, 130 + i * 28);
    }

    // Crisp inked architectural cabin sketch on lower-left page
    ctx.strokeStyle = '#1b140e';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(64, 412);
    ctx.lineTo(156, 336);
    ctx.lineTo(248, 412);
    ctx.stroke();
    ctx.strokeRect(86, 404, 140, 56);
    ctx.strokeRect(138, 424, 30, 36);
    ctx.strokeRect(98, 418, 26, 22);
    ctx.strokeRect(186, 418, 26, 22);

    // Right page: essay notes + clear CTA
    ctx.fillStyle = '#16100b';
    ctx.font = 'italic 700 34px Georgia, serif';
    ctx.fillText('Blog & Sketches', lw / 2 + 44, 68);
    ctx.fillStyle = '#5a361a';
    ctx.font = '700 13.5px monospace';
    ctx.fillText('CLICK TO READ FULL NOTES', lw / 2 + 44, 94);

    const rightLines = [
      '• Forma — spatial layout',
      '• AniSpin — kinetic motion',
      '• Preroll — render pipe',
      '• Velora — interface craft',
      '',
      'Notes drafted by window',
      'light with warm tea.',
    ];
    ctx.fillStyle = '#1d1610';
    ctx.font = 'italic 22px Georgia, serif';
    for (let i = 0; i < rightLines.length; i++) {
      ctx.fillText(rightLines[i]!, lw / 2 + 44, 130 + i * 28);
    }
  });
}

/** Multi-step beveled walnut & brass wall frame that catches warm sconce specular highlights. */
function createBeveledPictureFrame(
  innerW: number,
  innerH: number,
  walnutMat: MeshStandardMaterial,
  disposableMaterials: Array<MeshStandardMaterial | MeshBasicMaterial | ShaderMaterial>,
  initialEmissive = 0.08
): { group: Group; brassMat: MeshStandardMaterial } {
  const frame = new Group();
  const brassMat = new MeshStandardMaterial({
    color: '#cca058',
    emissive: new Color('#ff9f43'),
    emissiveIntensity: initialEmissive,
    roughness: 0.28,
    metalness: 0.88,
  });
  disposableMaterials.push(brassMat);

  // Back recessed shadow-box panel
  const back = new Mesh(new BoxGeometry(innerW + 0.17, innerH + 0.17, 0.024), walnutMat);
  back.position.z = 0.012;
  frame.add(back);

  const addRailSet = (
    w: number,
    h: number,
    railThick: number,
    depth: number,
    zCenter: number,
    mat: MeshStandardMaterial
  ) => {
    const outerW = w + railThick * 2;
    const top = new Mesh(new BoxGeometry(outerW, railThick, depth), mat);
    top.position.set(0, h / 2 + railThick / 2, zCenter);
    const bot = new Mesh(new BoxGeometry(outerW, railThick, depth), mat);
    bot.position.set(0, -h / 2 - railThick / 2, zCenter);
    const left = new Mesh(new BoxGeometry(railThick, h, depth), mat);
    left.position.set(-w / 2 - railThick / 2, 0, zCenter);
    const right = new Mesh(new BoxGeometry(railThick, h, depth), mat);
    right.position.set(w / 2 + railThick / 2, 0, zCenter);
    frame.add(top, bot, left, right);
  };

  // Outer deep beveled walnut molding -> mid step -> gilded brass inner fillet lip
  addRailSet(innerW + 0.068, innerH + 0.068, 0.048, 0.056, 0.042, walnutMat);
  addRailSet(innerW + 0.028, innerH + 0.028, 0.024, 0.068, 0.046, walnutMat);
  addRailSet(innerW - 0.002, innerH - 0.002, 0.016, 0.072, 0.049, brassMat);
  return { group: frame, brassMat };
}

/** Builds a beveled leather-bound vintage book with curved spine, raised cords & gold-foil bands. */
function createLeatherBook(
  height: number,
  depth: number,
  thickness: number,
  leatherMat: MeshStandardMaterial,
  pageMat: MeshStandardMaterial,
  brassMat: MeshStandardMaterial,
  castShadow = true
): Group {
  const b = new Group();
  const boardT = 0.0055;
  // Back & front leather cover boards
  const frontBoard = new Mesh(new BoxGeometry(depth, height, boardT), leatherMat);
  frontBoard.position.set(0, 0, thickness / 2 - boardT / 2);
  const backBoard = new Mesh(new BoxGeometry(depth, height, boardT), leatherMat);
  backBoard.position.set(0, 0, -thickness / 2 + boardT / 2);
  frontBoard.castShadow = castShadow;
  backBoard.castShadow = castShadow;
  b.add(frontBoard, backBoard);

  // Recessed cream page block
  const pages = new Mesh(new BoxGeometry(depth - 0.012, height - 0.014, thickness - boardT * 2 + 0.001), pageMat);
  pages.position.set(0.005, 0, 0);
  b.add(pages);

  // Curved rounded leather spine on -X face
  const spineGeo = new CylinderGeometry(thickness / 2, thickness / 2, height, 10, 1, false, Math.PI, Math.PI);
  const spine = new Mesh(spineGeo, leatherMat);
  spine.position.set(-depth / 2 + 0.004, 0, 0);
  spine.castShadow = castShadow;
  b.add(spine);

  // Raised horizontal binding cords + gold-foil spine fillets
  for (const frac of [-0.34, -0.14, 0.14, 0.34]) {
    const bandGeo = new CylinderGeometry(thickness / 2 + 0.0018, thickness / 2 + 0.0018, 0.0055, 10, 1, false, Math.PI, Math.PI);
    const band = new Mesh(bandGeo, Math.abs(frac) > 0.2 ? brassMat : leatherMat);
    band.position.set(-depth / 2 + 0.004, height * frac, 0);
    b.add(band);
  }
  const titlePlate = new Mesh(
    new CylinderGeometry(thickness / 2 + 0.0012, thickness / 2 + 0.0012, height * 0.14, 10, 1, false, Math.PI * 1.15, Math.PI * 0.7),
    brassMat
  );
  titlePlate.position.set(-depth / 2 + 0.004, height * 0.24, 0);
  b.add(titlePlate);

  return b;
}

/** Builds a curved open-book double-page mesh (natural raised arch on both sides of the spine) */
function createCurvedOpenPagesGeometry(width: number, depth: number, archH = 0.022): BufferGeometry {
  const geo = new PlaneGeometry(width, depth, 24, 2);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const nx = x / (width * 0.5); // -1..+1
    const absX = Math.abs(nx);
    // Spine dips right down at x=0, pages arch gently upward peaking around |x|=0.52
    const arch = Math.sin(absX * Math.PI * 0.88) * archH;
    pos.setY(i, arch);
  }
  geo.computeVertexNormals();
  ensureAoUv(geo);
  return geo;
}

/** Returns Y height of the curved open journal page at local X coordinate */
function sampleOpenPageY(localX: number, width: number, archH = 0.022): number {
  const absX = Math.min(1, Math.abs(localX) / (width * 0.5));
  return Math.sin(absX * Math.PI * 0.88) * archH;
}

/** Soft gaussian radial-gradient steam wisp texture (zero hard round dot edges) */
function createSoftSteamTexture(): CanvasTexture {
  return makeCanvasTexture(128, 128, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    const drawPuff = (cx: number, cy: number, r: number, a: number) => {
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      g.addColorStop(0, `rgba(255, 250, 242, ${a})`);
      g.addColorStop(0.42, `rgba(248, 242, 234, ${a * 0.48})`);
      g.addColorStop(1, 'rgba(248, 242, 234, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    };
    drawPuff(w * 0.5, h * 0.52, w * 0.44, 0.52);
    drawPuff(w * 0.38, h * 0.42, w * 0.28, 0.28);
    drawPuff(w * 0.64, h * 0.44, w * 0.26, 0.26);
  });
}

/** Builds a crafted timber cabin study chair (slat-back, tapered legs, beveled seat) */
function createWoodenStudyChair(woodMat: MeshStandardMaterial, darkMat: MeshStandardMaterial): Group {
  const chair = new Group();
  const seatY = 0.45;
  const seat = new Mesh(new BoxGeometry(0.46, 0.04, 0.44), woodMat);
  seat.position.y = seatY;
  seat.castShadow = true;
  seat.receiveShadow = true;
  chair.add(seat);

  for (const lx of [-0.19, 0.19]) {
    for (const lz of [-0.18, 0.18]) {
      const leg = new Mesh(new BoxGeometry(0.042, seatY, 0.042), darkMat);
      leg.position.set(lx, seatY / 2, lz);
      chair.add(leg);
    }
  }
  // Back stiles & top crest rail + 3 vertical slats
  for (const sx of [-0.19, 0.19]) {
    const stile = new Mesh(new BoxGeometry(0.04, 0.48, 0.04), darkMat);
    stile.position.set(sx, seatY + 0.24, -0.19);
    stile.rotation.x = -0.09;
    chair.add(stile);
  }
  const crest = new Mesh(new BoxGeometry(0.44, 0.065, 0.042), woodMat);
  crest.position.set(0, seatY + 0.47, -0.22);
  crest.rotation.x = -0.09;
  chair.add(crest);
  for (const slx of [-0.1, 0, 0.1]) {
    const slat = new Mesh(new BoxGeometry(0.036, 0.4, 0.02), woodMat);
    slat.position.set(slx, seatY + 0.23, -0.2);
    slat.rotation.x = -0.09;
    chair.add(slat);
  }
  return chair;
}

/** Builds a procedural brass & dark-lacquer fountain pen resting cleanly at local origin */
function createBrassFountainPen(brassMat: MeshStandardMaterial, lacquerMat: MeshStandardMaterial): Group {
  const pen = new Group();
  pen.rotation.z = Math.PI / 2; // lie flat along X axis (nib at +X)

  // Tapered dark lacquer barrel
  const barrel = new Mesh(new CylinderGeometry(0.0052, 0.0038, 0.095, 10), lacquerMat);
  barrel.position.y = 0.025;
  pen.add(barrel);

  // Brushed brass end finial & mid ring
  const finial = new Mesh(new CylinderGeometry(0.0038, 0.0022, 0.012, 10), brassMat);
  finial.position.y = 0.078;
  const ring = new Mesh(new CylinderGeometry(0.0059, 0.0059, 0.008, 10), brassMat);
  ring.position.y = -0.022;
  const section = new Mesh(new CylinderGeometry(0.0044, 0.0032, 0.026, 10), brassMat);
  section.position.y = -0.038;
  // Pocket clip
  const clip = new Mesh(new BoxGeometry(0.0022, 0.036, 0.0018), brassMat);
  clip.position.set(0.0068, 0.056, 0);
  // Gold nib (flat tapered spear tip)
  const nib = new Mesh(new ConeGeometry(0.0032, 0.018, 4), brassMat);
  nib.rotation.x = Math.PI;
  nib.scale.set(1.0, 1.0, 0.25);
  nib.position.y = -0.058;

  pen.add(finial, ring, section, clip, nib);
  return pen;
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
  const disposableMaterials: Array<MeshStandardMaterial | MeshBasicMaterial | ShaderMaterial> = [];

  // ── Tighter Coherent Cabin Proportions: 9.2m x 7.8m, walls 3.1m, ridge 4.35m ─
  const roomW = 9.2; // x in [-4.6, +4.6]
  const roomD = 7.8; // z in [-3.9, +3.9]
  const wallH = 3.1;
  const ridgeH = 4.35;

  // Shared scanned PBRs (reuses existing cached public/textures/)
  const floorPbr = createPbrMaterial({
    slug: 'weathered_brown_planks',
    basePath: './textures',
    repeat: [4.5, 3.8],
    anisotropy: maxAnisotropy,
    roughness: 0.68,
    metalness: 0.0,
    aoMapIntensity: 1.18,
    normalScale: 1.0,
    fallbackColor: '#433022',
  });
  floorPbr.material.color.set('#967a62');

  const wallPbr = createPbrMaterial({
    slug: 'weathered_brown_planks',
    basePath: './textures',
    repeat: [3.2, 1.8],
    anisotropy: maxAnisotropy,
    roughness: 0.9,
    metalness: 0.0,
    aoMapIntensity: 1.18,
    normalScale: 1.08,
    fallbackColor: '#4b3627',
  });
  wallPbr.material.color.set('#a08368');

  const beamPbr = createPbrMaterial({
    slug: 'knotted_pine_bark',
    basePath: './textures',
    repeat: [1.5, 3.5],
    anisotropy: maxAnisotropy,
    roughness: 0.92,
    metalness: 0.0,
    aoMapIntensity: 1.2,
    normalScale: 1.15,
    fallbackColor: '#3a2a1e',
  });
  beamPbr.material.color.set('#735b49');

  const stonePbr = createPbrMaterial({
    slug: 'rock_wall_02',
    basePath: './textures',
    repeat: [1.5, 2.5],
    anisotropy: maxAnisotropy,
    roughness: 0.95,
    metalness: 0.0,
    aoMapIntensity: 1.25,
    normalScale: 1.35,
    fallbackColor: '#5c5750',
  });

  const darkTrimMat = new MeshStandardMaterial({ color: '#1d1612', roughness: 0.78, metalness: 0.05 });
  const wainscotMat = new MeshStandardMaterial({ color: '#2b2019', roughness: 0.84, metalness: 0.02 });
  const walnutMat = new MeshStandardMaterial({ color: '#2c1e15', roughness: 0.66, metalness: 0.08 });
  const brassMat = new MeshStandardMaterial({ color: '#cf9b52', roughness: 0.3, metalness: 0.88 });
  const ironMat = new MeshStandardMaterial({ color: '#1b1d20', roughness: 0.42, metalness: 0.82 });
  const lacquerMat = new MeshStandardMaterial({ color: '#261412', roughness: 0.25, metalness: 0.15 });
  const creamPageMat = new MeshStandardMaterial({ color: '#ebe0cb', roughness: 0.88, metalness: 0.0 });
  const logEndMat = new MeshStandardMaterial({ color: '#6b4e33', roughness: 0.96 });
  const pineNeedleMat = new MeshBasicMaterial({
    map: textures.pineBough,
    alphaTest: 0.42,
    color: new Color('#0e1722'),
    side: DoubleSide,
    fog: false,
  });
  const pineTrunkMat = new MeshBasicMaterial({ color: new Color('#080c12'), fog: false });
  disposableMaterials.push(
    darkTrimMat,
    wainscotMat,
    walnutMat,
    brassMat,
    ironMat,
    lacquerMat,
    creamPageMat,
    logEndMat,
    pineNeedleMat,
    pineTrunkMat
  );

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

  // ── 1. Floor, Baseboards, Wainscoting Rails & Lounge Rug ─────────────────
  const floorGeo = new PlaneGeometry(roomW, roomD);
  floorGeo.rotateX(-Math.PI / 2);
  ensureAoUv(floorGeo);
  const floorMesh = new Mesh(floorGeo, floorPbr.material);
  floorMesh.receiveShadow = true;
  group.add(floorMesh);

  // Large woven Persian/cabin area rug (real PBR diffuse + nor_gl + arm loaded lazily in Stage 2!)
  const rugMat = new MeshStandardMaterial({
    color: '#3d1c17',
    roughness: 1.0,
    metalness: 0.0,
    normalScale: new Vector2(0.85, 0.85),
  });
  disposableMaterials.push(rugMat);
  const rugTextures: Texture[] = [];
  const rugGeo = new PlaneGeometry(3.85, 3.4);
  rugGeo.rotateX(-Math.PI / 2);
  ensureAoUv(rugGeo);
  const rugMesh = new Mesh(rugGeo, rugMat);
  rugMesh.position.set(-2.08, 0.012, -0.45);
  rugMesh.receiveShadow = true;
  group.add(rugMesh);

  // Baseboards & low timber wainscoting rail (y = 0.88) along all walls
  const addWainscotSpan = (x: number, z: number, len: number, rotY: number) => {
    const span = new Group();
    span.position.set(x, 0, z);
    span.rotation.y = rotY;
    addBox(len, 0.14, 0.055, 0, 0.07, 0, darkTrimMat, span);
    addBox(len, 0.72, 0.032, 0, 0.5, -0.008, wainscotMat, span);
    addBox(len, 0.055, 0.068, 0, 0.88, 0.006, walnutMat, span);
    group.add(span);
  };
  // North Craft wall (left of NE window x in [-4.6, +3.1])
  addWainscotSpan(-0.75, -roomD / 2 + 0.065, 7.7, 0);
  // West Hearth wall (south & north of chimney breast)
  addWainscotSpan(-roomW / 2 + 0.065, -2.72, 2.35, Math.PI / 2);
  addWainscotSpan(-roomW / 2 + 0.065, 2.22, 3.35, Math.PI / 2);
  // South Gallery wall (left of entry door x in [-4.6, +1.8])
  addWainscotSpan(-1.4, roomD / 2 - 0.065, 6.4, Math.PI);
  // East Study wall (north & south of East window z in [-0.85, +1.45])
  addWainscotSpan(roomW / 2 - 0.065, -2.38, 3.05, -Math.PI / 2);
  addWainscotSpan(roomW / 2 - 0.065, 2.68, 2.45, -Math.PI / 2);

  // ── 2. Perimeter Walls with Clean Window Openings ────────────────────────
  // West wall (solid behind hearth & corkboard)
  addBox(0.14, wallH, roomD, -roomW / 2, wallH / 2, 0, wallPbr.material);
  // South wall (solid behind Gallery & entry door)
  addBox(roomW, wallH, 0.14, 0, wallH / 2, roomD / 2, wallPbr.material);

  // North wall (split around North-East window: x in [3.15, 4.25], y in [0.90, 2.55])
  addBox(7.75, wallH, 0.14, -0.725, wallH / 2, -roomD / 2, wallPbr.material);
  addBox(0.35, wallH, 0.14, 4.425, wallH / 2, -roomD / 2, wallPbr.material);
  addBox(1.1, 0.9, 0.14, 3.7, 0.45, -roomD / 2, wallPbr.material);
  addBox(1.1, 0.55, 0.14, 3.7, 2.825, -roomD / 2, wallPbr.material);

  // East wall (split around East Study Desk window: z in [-0.85, +1.45], y in [0.85, 2.70])
  addBox(0.14, wallH, 3.05, roomW / 2, wallH / 2, -2.375, wallPbr.material);
  addBox(0.14, wallH, 2.45, roomW / 2, wallH / 2, 2.675, wallPbr.material);
  addBox(0.14, 0.85, 2.3, roomW / 2, 0.425, 0.3, wallPbr.material);
  addBox(0.14, 0.4, 2.3, roomW / 2, 2.9, 0.3, wallPbr.material);

  // Built-in Open Stone Hearth Fireplace recessed into rock_wall_02 chimney breast (West wall, z = -0.55)
  const sootMat = new MeshStandardMaterial({ color: '#110d0a', roughness: 0.98, metalness: 0.0 });
  disposableMaterials.push(sootMat);

  // Raised stone hearth slab
  addBox(1.3, 0.16, 2.34, -3.91, 0.08, -0.55, stonePbr.material, group, true);
  addBox(1.34, 0.04, 2.38, -3.9, 0.15, -0.55, stonePbr.material);
  // Stone back wall + left/right flanking jamb piers framing the recessed firebox (z in [-1.04, -0.06], y in [0.16, 0.96])
  addBox(0.16, 0.88, 1.94, -4.52, 0.58, -0.55, stonePbr.material, group, true);
  addBox(0.84, 0.88, 0.48, -4.14, 0.58, -1.28, stonePbr.material, group, true);
  addBox(0.84, 0.88, 0.48, -4.14, 0.58, 0.18, stonePbr.material, group, true);
  // Upper stone chimney breast rising cleanly to vaulted ridge
  addBox(0.8, ridgeH - 1.0, 1.86, -4.16, 1.0 + (ridgeH - 1.0) / 2, -0.55, stonePbr.material, group, true);
  // Smooth carved segmental stone arch surround seated flush on hearth slab (y=0.16) & jamb piers
  const archShape = new Shape();
  archShape.moveTo(-0.74, 0.16);
  archShape.lineTo(-0.5, 0.16);
  archShape.lineTo(-0.5, 0.72);
  archShape.quadraticCurveTo(-0.48, 0.92, 0, 0.96);
  archShape.quadraticCurveTo(0.48, 0.92, 0.5, 0.72);
  archShape.lineTo(0.5, 0.16);
  archShape.lineTo(0.74, 0.16);
  archShape.lineTo(0.74, 1.12);
  archShape.lineTo(-0.74, 1.12);
  archShape.closePath();
  const archGeo = new ExtrudeGeometry(archShape, {
    depth: 0.24,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.018,
    bevelSegments: 4,
    curveSegments: 18,
  });
  archGeo.rotateY(Math.PI / 2);
  ensureAoUv(archGeo);
  const archMesh = new Mesh(archGeo, stonePbr.material);
  archMesh.position.set(-3.95, 0, -0.55);
  archMesh.castShadow = true;
  archMesh.receiveShadow = true;
  group.add(archMesh);
  // Dark soot-lined recessed firebox walls & floor
  addBox(0.05, 0.8, 0.98, -4.42, 0.56, -0.55, sootMat);
  addBox(0.7, 0.8, 0.05, -4.08, 0.56, -1.03, sootMat);
  addBox(0.7, 0.8, 0.05, -4.08, 0.56, -0.07, sootMat);
  addBox(0.7, 0.04, 0.98, -4.08, 0.18, -0.55, sootMat);
  addBox(0.7, 0.06, 0.98, -4.08, 0.93, -0.55, sootMat);

  // Heavy weathered-timber mantelpiece + 2 corbel brackets (topY = 1.30)
  const mantelTopY = 1.3;
  addBox(0.38, 0.12, 2.18, -3.66, mantelTopY - 0.06, -0.55, walnutMat, group, true);
  addBox(0.28, 0.14, 0.14, -3.68, mantelTopY - 0.18, -1.26, darkTrimMat);
  addBox(0.28, 0.14, 0.14, -3.68, mantelTopY - 0.18, 0.16, darkTrimMat);

  // Entry Door on South-East Wall (x = 2.45, z = +3.83)
  addBox(1.06, 2.16, 0.09, 2.45, 1.08, 3.81, darkTrimMat);
  addBox(1.24, 0.1, 0.12, 2.45, 2.2, 3.8, walnutMat);
  addBox(0.1, 2.2, 0.12, 1.88, 1.1, 3.8, walnutMat);
  addBox(0.1, 2.2, 0.12, 3.02, 1.1, 3.8, walnutMat);

  // ── 3. Vaulted Timber Roof + 5 Exposed Trusses + Gable End Triangles ─────
  const roofRise = ridgeH - wallH; // 1.25m
  const halfW = roomW / 2 + 0.14;
  const slopeAngle = Math.atan2(roofRise, roomW / 2);
  const slopeLen = halfW / Math.cos(slopeAngle);

  for (const side of [-1, 1]) {
    const slab = addBox(
      slopeLen,
      0.12,
      roomD + 0.18,
      side * Math.cos(slopeAngle) * (slopeLen / 2),
      ridgeH - Math.sin(slopeAngle) * (slopeLen / 2) + 0.05,
      0,
      wallPbr.material
    );
    slab.rotation.z = -side * slopeAngle;
  }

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
  addBox(0.22, 0.24, roomD + 0.08, 0, ridgeH - 0.1, 0, beamPbr.material);
  for (const tz of [-3.1, -1.55, 0.0, 1.55, 3.1]) {
    addBox(roomW - 0.08, 0.18, 0.18, 0, 3.06, tz, beamPbr.material);
    addBox(0.16, roofRise - 0.08, 0.16, 0, 3.06 + roofRise / 2, tz, beamPbr.material);
    for (const side of [-1, 1]) {
      const r = addBox(
        slopeLen - 0.08,
        0.15,
        0.15,
        side * Math.cos(slopeAngle) * ((slopeLen - 0.08) / 2),
        ridgeH - Math.sin(slopeAngle) * ((slopeLen - 0.08) / 2) - 0.06,
        tz,
        beamPbr.material
      );
      r.rotation.z = -side * slopeAngle;
    }
  }

  // Hanging iron chain rod from ridge beam down to Chandelier_01 at (0, 3.05, -0.2)
  const chandAnchor = new Vector3(0, 3.05, -0.2);
  const chandRod = new Mesh(new CylinderGeometry(0.016, 0.016, 0.94, 8), ironMat);
  chandRod.position.set(chandAnchor.x, 3.75, chandAnchor.z);
  group.add(chandRod);
  const chandLight = new PointLight(0xff9e48, 2.8, 11.5, 1.55);
  chandLight.position.set(chandAnchor.x, chandAnchor.y - 0.1, chandAnchor.z);
  group.add(chandLight);

  // ── 4. Detailed 13-Tier Douglas-Fir Silhouettes Outside Windows (real shared nightSky / mood sky shows behind!) ─
  const firFoliageGeo = buildDroopingConiferFoliageGeometry();
  const firTrunkGeo = new CylinderGeometry(0.11, 0.38, 24, 8);
  // Extend trunk roots deep below the window sill line so steep 46° desk views never expose floating trunk bases
  firTrunkGeo.translate(0, 2.5, 0);

  // 6 real detailed Douglas-fir silhouettes 12–20m outside East & North-East windows (zero grey cones!)
  const windowFirSpecs: Array<[number, number, number, number, number]> = [
    // East Study Desk window view (x = +4.6 looking +X)
    [16.8, -3.6, -4.6, 1.08, 0.4],
    [19.4, -0.4, -5.0, 1.24, 1.9],
    [17.6, 2.8, -4.8, 1.14, 3.2],
    [22.4, 1.6, -5.2, 1.32, 4.7],
    // North-East corner window view (z = -3.9 looking -Z)
    [2.6, -15.8, -4.6, 1.16, 2.4],
    [6.4, -18.2, -4.9, 1.22, 5.1],
  ];
  const firTrunkInst = new InstancedMesh(firTrunkGeo, pineTrunkMat, windowFirSpecs.length);
  const firFoliageInst = new InstancedMesh(firFoliageGeo, pineNeedleMat, windowFirSpecs.length);
  const firDummy = new Object3D();
  for (let i = 0; i < windowFirSpecs.length; i++) {
    const [fx, fz, fy, fs, fry] = windowFirSpecs[i]!;
    firDummy.position.set(fx, fy, fz);
    firDummy.rotation.set(0, fry, 0);
    firDummy.scale.setScalar(fs);
    firDummy.updateMatrix();
    firTrunkInst.setMatrixAt(i, firDummy.matrix);
    firFoliageInst.setMatrixAt(i, firDummy.matrix);
  }
  firTrunkInst.instanceMatrix.needsUpdate = true;
  firFoliageInst.instanceMatrix.needsUpdate = true;
  group.add(firTrunkInst, firFoliageInst);

  /** Builds one merged 2x2 bay glass mesh so vPaneUv spans [0,1] per mullion bay in 1 draw call. */
  const createBayGlassGeometry = (w: number, h: number): BufferGeometry => {
    const hw = w * 0.5;
    const hh = h * 0.5;
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const bays: Array<[number, number, number, number]> = [
      [-hw, 0, 0, hh],
      [0, hw, 0, hh],
      [-hw, 0, -hh, 0],
      [0, hw, -hh, 0],
    ];
    let v = 0;
    for (const [x0, x1, y0, y1] of bays) {
      positions.push(x0, y0, 0, x1, y0, 0, x1, y1, 0, x0, y1, 0);
      normals.push(0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1);
      uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
      indices.push(v, v + 1, v + 2, v, v + 2, v + 3);
      v += 4;
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    return geo;
  };

  /** Procedural 256x256 RG DataTexture: R = smudge roughness, G = frost grain */
  const createFrostSmudgeTexture = (): DataTexture => {
    const size = 256;
    const data = new Uint8Array(size * size * 4);
    const hash2 = (x: number, y: number) => {
      const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
      return n - Math.floor(n);
    };
    const vNoise = (px: number, py: number) => {
      const ix = Math.floor(px);
      const iy = Math.floor(py);
      const fx = px - ix;
      const fy = py - iy;
      const ux = fx * fx * (3 - 2 * fx);
      const uy = fy * fy * (3 - 2 * fy);
      const a = hash2(ix, iy);
      const b = hash2(ix + 1, iy);
      const c = hash2(ix, iy + 1);
      const d = hash2(ix + 1, iy + 1);
      return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
    };
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const v = y / size;
        const smudge =
          vNoise(u * 6, v * 6) * 0.58 +
          vNoise(u * 13 + 3.1, v * 13 + 1.7) * 0.42;
        const frost =
          vNoise(u * 26 + 5.2, v * 26 + 2.4) * 0.52 +
          vNoise(u * 54 + 1.3, v * 54 + 7.9) * 0.3 +
          hash2(x, y) * 0.18;
        const idx = (y * size + x) * 4;
        data[idx] = Math.round(Math.max(0, Math.min(255, smudge * 255)));
        data[idx + 1] = Math.round(Math.max(0, Math.min(255, frost * 255)));
        data[idx + 2] = 0;
        data[idx + 3] = 255;
      }
    }
    const tex = new DataTexture(data, size, size, RGBAFormat);
    tex.wrapS = RepeatWrapping;
    tex.wrapT = RepeatWrapping;
    tex.minFilter = LinearFilter;
    tex.magFilter = LinearFilter;
    tex.needsUpdate = true;
    return tex;
  };

  /** Baked 256x256 alpha frost-vignette + faint diagonal sheen for LITE mode interior glass */
  const createLiteGlassFallbackTexture = (): CanvasTexture => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, 256, 256);

    // Soft milky condensation edge vignette along frame
    const vig = ctx.createRadialGradient(128, 128, 62, 128, 128, 168);
    vig.addColorStop(0, 'rgba(218, 226, 236, 0.0)');
    vig.addColorStop(0.72, 'rgba(218, 226, 236, 0.06)');
    vig.addColorStop(1, 'rgba(220, 228, 238, 0.34)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, 256, 256);

    // Subtle diagonal warm specular sheen streak
    const sheen = ctx.createLinearGradient(20, 20, 210, 220);
    sheen.addColorStop(0, 'rgba(255, 220, 175, 0)');
    sheen.addColorStop(0.45, 'rgba(255, 222, 180, 0.12)');
    sheen.addColorStop(0.55, 'rgba(255, 222, 180, 0.04)');
    sheen.addColorStop(1, 'rgba(255, 220, 175, 0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, 256, 256);

    const tex = new CanvasTexture(c);
    tex.colorSpace = SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  const frostSmudgeTex = createFrostSmudgeTexture();
  const liteGlassTex = createLiteGlassFallbackTexture();
  disposableTextures.push(frostSmudgeTex, liteGlassTex);

  // Static 256x256 CubeCamera reflection probe (captured ONCE on first interior frame; 0 per-frame cost!)
  const probeRT = new WebGLCubeRenderTarget(256, {
    type: HalfFloatType,
    generateMipmaps: true,
    minFilter: LinearMipmapLinearFilter,
    magFilter: LinearFilter,
  });
  const cubeCamera = new CubeCamera(0.2, 24, probeRT);
  cubeCamera.position.set(3.45, 1.72, 0.3);
  let probeCaptured = false;

  // Single-pass highp Fresnel glass ShaderMaterial (HIGH & BAL) with static CubeCamera reflection,
  // per-bay cold-edge condensation frost vignette, and optional Heartfelt-style layered raindrop shader!
  const glassPaneMat = new ShaderMaterial({
    precision: 'highp',
    transparent: true,
    depthWrite: false,
    side: FrontSide,
    uniforms: {
      uInteriorProbe: { value: probeRT.texture },
      uHasProbe: { value: 0.0 },
      uFrostSmudge: { value: frostSmudgeTex },
      uInteriorReflStrength: { value: 0.28 },
      uFrostWidth: { value: 0.1 },
      uFrostOpacity: { value: 0.3 },
      uWarmColor: { value: new Color('#ffc480') },
      uMoonColor: { value: new Color('#9cb8e8') },
      uTime: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vPaneUv;
      varying vec3 vNormalW;
      varying vec3 vViewDirW;
      void main() {
        vPaneUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vViewDirW = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;

      uniform samplerCube uInteriorProbe;
      uniform float uHasProbe;
      uniform sampler2D uFrostSmudge;
      uniform float uInteriorReflStrength;
      uniform float uFrostWidth;
      uniform float uFrostOpacity;
      uniform vec3 uWarmColor;
      uniform vec3 uMoonColor;
      uniform float uTime;

      varying vec2 vPaneUv;
      varying vec3 vNormalW;
      varying vec3 vViewDirW;

      void main() {
        vec3 N = normalize(vNormalW);
        vec3 V = normalize(vViewDirW);
        vec2 rg = texture2D(uFrostSmudge, vPaneUv).rg;
        float smudge = rg.r;
        float frostGrain = rg.g;

        // Per-mullion-bay edge condensation/frost vignette
        float edgeDist = min(min(vPaneUv.x, 1.0 - vPaneUv.x), min(vPaneUv.y, 1.0 - vPaneUv.y));
        float edgeBand = smoothstep(uFrostWidth + 0.055 * (frostGrain - 0.5), 0.0, edgeDist);
        float frost = edgeBand * uFrostOpacity * (0.68 + 0.48 * frostGrain);

        float NoV = max(dot(N, V), 0.0);
        float fresnel = 0.04 + 0.96 * pow(1.0 - NoV, 5.0);

        vec3 reflDir = reflect(-V, N);
        vec3 probeCol = uHasProbe > 0.5
          ? textureCube(uInteriorProbe, reflDir).rgb
          : uWarmColor * 0.25;
        float reflAmt = clamp(fresnel * uInteriorReflStrength * (1.0 + smudge * 0.25), 0.0, 0.55);

        vec3 frostCol = mix(uMoonColor * 0.42, uWarmColor * 0.52, 0.48);
        vec3 col = probeCol * reflAmt + frostCol * frost * 0.65;

        float alpha = clamp(reflAmt * 0.72 + frost * 0.85, 0.0, 0.72);
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const glassLiteMat = new MeshBasicMaterial({
    map: liteGlassTex,
    transparent: true,
    depthWrite: false,
    side: FrontSide,
    opacity: 0.85,
  });
  disposableMaterials.push(glassPaneMat, glassLiteMat);
  const windowGlassMeshes: Mesh[] = [];

  const addWindowTrim = (x: number, y: number, z: number, w: number, h: number, rotY: number) => {
    const win = new Group();
    win.position.set(x, y, z);
    win.rotation.y = rotY;
    addBox(w + 0.16, 0.09, 0.16, 0, h / 2 + 0.04, 0, darkTrimMat, win);
    addBox(w + 0.22, 0.1, 0.22, 0, -h / 2 - 0.04, 0.02, darkTrimMat, win);
    addBox(0.09, h, 0.16, -w / 2 - 0.04, 0, 0, darkTrimMat, win);
    addBox(0.09, h, 0.16, w / 2 + 0.04, 0, 0, darkTrimMat, win);
    addBox(0.045, h, 0.055, 0, 0, 0, darkTrimMat, win);
    addBox(w, 0.045, 0.055, 0, 0, 0, darkTrimMat, win);
    // Single merged 4-bay glass pane inset 3cm inside window frame (local +Z faces into cabin!)
    const pane = new Mesh(createBayGlassGeometry(w, h), glassPaneMat);
    pane.position.z = -0.028;
    win.add(pane);
    windowGlassMeshes.push(pane);
    group.add(win);
  };
  addWindowTrim(4.56, 1.775, 0.3, 2.3, 1.85, -Math.PI / 2);
  addWindowTrim(3.7, 1.725, -3.86, 1.1, 1.65, 0);

  // ── 5. Interactive Zone A: Craft Wall (03 · WORK, North Wall z = -3.84) ─
  const texLoader = new TextureLoader();
  const craftXs = [-2.16, -0.72, 0.72, 2.16];
  const craftReady: Array<() => Promise<void>> = [];
  const craftTextures: Texture[] = [];
  const CRAFT_PLANE_W = 1.16;
  const CRAFT_PLANE_H = 0.82;
  const CRAFT_PLANE_ASPECT = CRAFT_PLANE_W / CRAFT_PLANE_H;

  for (let i = 0; i < Math.min(config.projects.length, 4); i++) {
    const project = config.projects[i]!;
    const fx = craftXs[i]!;
    const frameGroup = new Group();
    frameGroup.position.set(fx, 2.08, -3.84);
    frameGroup.name = `craft-frame-${project.id}`;

    // Multi-step beveled walnut & gilded brass wall frame catching warm sconce highlights
    const craftFrame = createBeveledPictureFrame(
      CRAFT_PLANE_W,
      CRAFT_PLANE_H,
      walnutMat,
      disposableMaterials,
      0.08
    );
    const rimMat = craftFrame.brassMat;
    frameGroup.add(craftFrame.group);

    const artMat = new MeshStandardMaterial({
      color: '#201e1c',
      roughness: 0.65,
      metalness: 0.02,
    });
    disposableMaterials.push(artMat);
    const artPlane = new Mesh(new PlaneGeometry(CRAFT_PLANE_W, CRAFT_PLANE_H), artMat);
    // >= 0.012m clearance above frame back panel to prevent Z-fighting
    artPlane.position.set(0, 0, 0.068);
    frameGroup.add(artPlane);

    const loadCraftTexture = () =>
      new Promise<void>((resolve) => {
        texLoader.load(
          project.plateImage,
          (t) => {
            t.colorSpace = SRGBColorSpace;
            t.anisotropy = Math.min(maxAnisotropy, 16);
            const img = t.image as { width?: number; height?: number } | undefined;
            const imgW = img?.width ?? 0;
            const imgH = img?.height ?? 0;
            if (imgW > 0 && imgH > 0) {
              const texAspect = imgW / imgH;
              if (texAspect > CRAFT_PLANE_ASPECT) {
                const scaleX = CRAFT_PLANE_ASPECT / texAspect;
                t.repeat.set(scaleX, 1);
                t.offset.set((1 - scaleX) * 0.5, 0);
              } else {
                const scaleY = texAspect / CRAFT_PLANE_ASPECT;
                t.repeat.set(1, scaleY);
                t.offset.set(0, (1 - scaleY) * 0.5);
              }
            }
            craftTextures.push(t);
            disposableTextures.push(t);
            artMat.map = t;
            // Tone bright web UIs (~0.76) so white pages stay razor-sharp under warm 0.85 bloom
            artMat.color.setRGB(0.76, 0.74, 0.71);
            artMat.needsUpdate = true;
            resolve();
          },
          undefined,
          () => resolve()
        );
      });
    craftReady.push(loadCraftTexture);

    const plaqueTex = createCaptionPlateTexture(project.index, project.title);
    disposableTextures.push(plaqueTex);
    const plaqueMat = new MeshStandardMaterial({ map: plaqueTex, roughness: 0.42, metalness: 0.3 });
    disposableMaterials.push(plaqueMat);
    const plaque = new Mesh(new PlaneGeometry(0.84, 0.15), plaqueMat);
    plaque.position.set(0, -0.59, 0.038);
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

  // Warm amber sconce lights over Craft Wall (castShadow = false)
  const craftLightL = new PointLight(0xff9c48, 3.0, 6.8, 1.7);
  craftLightL.position.set(-1.68, 2.65, -3.15);
  const craftLightR = new PointLight(0xff9c48, 3.0, 6.8, 1.7);
  craftLightR.position.set(1.68, 2.65, -3.15);
  group.add(craftLightL, craftLightR);

  // ── 6. Zone B: Study Desk Lamp, Soft Steam Wisps & Lamp-Cone Dust Motes ──
  const deskLampLight = new PointLight(0xffb46c, 1.15, 3.2, 2.0);
  deskLampLight.position.set(3.72, 1.18, -0.04);
  group.add(deskLampLight);

  // Very subtle slow-rising steam wisps above ceramic coffee mug
  const softSteamTex = createSoftSteamTexture();
  disposableTextures.push(softSteamTex);
  const steamCount = 5;
  const steamPos = new Float32Array(steamCount * 3);
  const steamLife = new Float32Array(steamCount);
  for (let i = 0; i < steamCount; i++) steamLife[i] = i / steamCount;
  const steamGeo = new BufferGeometry();
  steamGeo.setAttribute('position', new BufferAttribute(steamPos, 3));
  steamGeo.setAttribute('aLife', new BufferAttribute(steamLife, 1));
  const steamMat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uMap: { value: softSteamTex } },
    vertexShader: /* glsl */ `
      attribute float aLife;
      varying float vLife;
      void main() {
        vLife = aLife;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = min(76.0, mix(26.0, 68.0, aLife) * (2.2 / max(0.85, -mv.z)));
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform sampler2D uMap;
      varying float vLife;
      void main() {
        vec4 tex = texture2D(uMap, gl_PointCoord);
        float env = smoothstep(0.0, 0.3, vLife) * smoothstep(1.0, 0.22, vLife);
        gl_FragColor = vec4(vec3(0.95, 0.91, 0.85), tex.a * env * 0.068);
      }
    `,
  });
  const steamPoints = new Points(steamGeo, steamMat);
  const steamAnchor = new Vector3(3.88, 0.9, 1.06);
  group.add(steamPoints);

  // Subtle slow-drifting atmospheric dust motes inside the warm desk lamp cone (opacity ~0.18)
  const moteCount = 16;
  const moteBase = new Float32Array(moteCount * 3);
  const motePos = new Float32Array(moteCount * 3);
  for (let i = 0; i < moteCount; i++) {
    const a = (i / moteCount) * Math.PI * 2 + i * 1.1;
    const r = 0.08 + ((i * 37) % 100) / 100 * 0.32;
    const h = 0.08 + ((i * 53) % 100) / 100 * 0.38;
    moteBase[i * 3] = Math.cos(a) * r;
    moteBase[i * 3 + 1] = h;
    moteBase[i * 3 + 2] = Math.sin(a) * r;
  }
  const moteGeo = new BufferGeometry();
  moteGeo.setAttribute('position', new BufferAttribute(motePos, 3));
  const moteMat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: { uMap: { value: textures.softGlow } },
    vertexShader: /* glsl */ `
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp(4.8 / max(0.5, -mv.z), 1.4, 3.2);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform sampler2D uMap;
      void main() {
        vec4 tex = texture2D(uMap, gl_PointCoord);
        gl_FragColor = vec4(vec3(1.15, 0.88, 0.56), tex.a * 0.18);
      }
    `,
  });
  const motePoints = new Points(moteGeo, moteMat);
  const moteAnchor = new Vector3(3.8, 0.84, -0.1);
  group.add(motePoints);

  // ── 7. Zone C: Open Stone Fireplace VFX, Firewood Basket & Dark Cork Pinboard ─
  const hearthLight = new PointLight(0xff8c38, 5.6, 11.0, 1.55);
  hearthLight.position.set(-3.36, 0.58, -0.55);
  hearthLight.castShadow = false;
  group.add(hearthLight);

  // Firebox center on stone floor recess
  const fbCenter = new Vector3(-4.06, 0.2, -0.55);

  // Forged iron andiron grate cradling logs
  for (const gz of [-0.74, -0.36]) {
    addBox(0.36, 0.032, 0.032, fbCenter.x + 0.02, fbCenter.y + 0.05, gz, ironMat);
    addBox(0.032, 0.14, 0.032, fbCenter.x + 0.2, fbCenter.y + 0.07, gz, ironMat);
  }
  addBox(0.032, 0.028, 0.44, fbCenter.x + 0.18, fbCenter.y + 0.07, fbCenter.z, ironMat);

  // Pulsing HDR glowing charred-ember fissure bed on firebox floor
  const emberBedGeo = new CircleGeometry(0.36, 24);
  emberBedGeo.rotateX(-Math.PI / 2);
  const fireboxEmberMat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uStoke: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uTime;
      uniform float uStoke;
      varying vec2 vUv;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
                   mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      float fbm(vec2 p) {
        return noise(p) * 0.55 + noise(p * 2.13 + 4.1) * 0.3 + noise(p * 4.27 - 1.7) * 0.15;
      }
      void main() {
        vec2 c = vUv - 0.5;
        float r = length(c) * 2.0;
        float n = fbm(c * 9.5 + vec2(uTime * 0.12, -uTime * 0.09));
        // Sharp glowing cracks between dark charred coals
        float cracks = pow(1.0 - abs(n * 2.0 - 1.0), 3.6);
        float pulse = 0.78 + 0.22 * sin(uTime * 2.8 + n * 7.0);
        float glow = smoothstep(1.0, 0.12, r) * (cracks * 0.95 + n * 0.32) * pulse * (1.0 + uStoke * 0.85);
        vec3 col = mix(vec3(0.95, 0.12, 0.01), vec3(2.8, 1.18, 0.22), clamp(cracks * 1.15, 0.0, 1.0));
        col = mix(col, vec3(3.2, 2.2, 0.95), smoothstep(0.75, 1.0, cracks) * pulse);
        gl_FragColor = vec4(col * glow, clamp(glow * 0.98, 0.0, 1.0));
      }
    `,
  });
  disposableMaterials.push(fireboxEmberMat);
  const fireboxEmbers = new Mesh(emberBedGeo, fireboxEmberMat);
  fireboxEmbers.position.set(fbCenter.x + 0.02, fbCenter.y + 0.012, fbCenter.z);
  group.add(fireboxEmbers);

  // Glowing charred-ember crack strips hugging the underside of the stacked firebox logs
  const logEmberStripGeo = new PlaneGeometry(0.42, 0.14, 1, 1);
  logEmberStripGeo.rotateX(-Math.PI / 2);
  for (const [dx, dy, dz, ry] of [
    [0.01, 0.046, -0.05, 1.38],
    [0.03, 0.048, 0.08, 1.72],
    [0.01, 0.105, 0.01, 0.95],
  ] as Array<[number, number, number, number]>) {
    const strip = new Mesh(logEmberStripGeo, fireboxEmberMat);
    strip.position.set(fbCenter.x + dx, fbCenter.y + dy, fbCenter.z + dz);
    strip.rotation.y = ry;
    group.add(strip);
  }

  // 5 crossed charred firewood logs inside firebox (vertex-colored bark + glowing ember underside)
  const charLogGeo = new CylinderGeometry(0.052, 0.058, 0.56, 7, 3);
  charLogGeo.rotateZ(Math.PI / 2);
  const clp = charLogGeo.attributes.position!;
  const charColors = new Float32Array(clp.count * 3);
  for (let i = 0; i < clp.count; i++) {
    const x = Math.abs(clp.getX(i));
    const charMask = Math.max(0, Math.min(1, 1 - (x - 0.08) / 0.16));
    charColors[i * 3] = 0.72 * (1 - charMask) + 0.08 * charMask;
    charColors[i * 3 + 1] = 0.58 * (1 - charMask) + 0.06 * charMask;
    charColors[i * 3 + 2] = 0.45 * (1 - charMask) + 0.05 * charMask;
  }
  charLogGeo.setAttribute('color', new Float32BufferAttribute(charColors, 3));
  const charLogMat = new MeshStandardMaterial({
    color: '#ffffff',
    map: textures.bark.map,
    vertexColors: true,
    emissive: new Color('#ff4a0e'),
    emissiveIntensity: 0.08,
    roughness: 0.98,
  });
  disposableMaterials.push(charLogMat);
  const fbLogs = new InstancedMesh(charLogGeo, charLogMat, 5);
  const fbDummy = new Object3D();
  const fbLogSpots: Array<[number, number, number, number, number, number]> = [
    [0, 0.075, -0.06, 0.0, 1.38, 0.1],
    [0.02, 0.075, 0.08, 0.0, 1.72, -0.08],
    [0.0, 0.145, -0.01, 0.16, 0.92, 0.24],
    [0.03, 0.155, 0.02, -0.14, 2.24, 0.22],
    [-0.04, 0.195, -0.02, 0.1, 1.56, 0.32],
  ];
  for (let i = 0; i < fbLogSpots.length; i++) {
    const [dx, dy, dz, rx, ry, rz] = fbLogSpots[i]!;
    fbDummy.position.set(fbCenter.x + dx, fbCenter.y + dy, fbCenter.z + dz);
    fbDummy.rotation.set(rx, ry, rz);
    fbDummy.scale.setScalar(1);
    fbDummy.updateMatrix();
    fbLogs.setMatrixAt(i, fbDummy.matrix);
  }
  fbLogs.instanceMatrix.needsUpdate = true;

  // Clickable fireplace logs curiosity hitbox + stoke flare state
  let stokeEnergy = 0;
  let logsHovered = false;
  const stokeFireplace = () => {
    stokeEnergy = 1.0;
    for (let i = 0; i < fbSparkCount; i++) {
      fbSparkLife[i] = (i / fbSparkCount) * 0.25;
    }
  };
  const logHitMat = new MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
  disposableMaterials.push(logHitMat);
  const logHitMesh = new Mesh(new BoxGeometry(0.68, 0.44, 0.72), logHitMat);
  logHitMesh.position.set(fbCenter.x + 0.04, fbCenter.y + 0.2, fbCenter.z);
  logHitMesh.name = 'fireplace-logs-hitbox';
  group.add(logHitMesh);
  interactables.push({
    mesh: logHitMesh,
    payload: { kind: 'fireplace', label: 'Fireplace Logs · Stoke Fire' },
    setHover: (h) => {
      logsHovered = h;
    },
  });
  group.add(fbLogs);

  // Custom highp GLSL animated flame shader on 4 crossed/curved planes (no blurry sprite dots!)
  const makeCurvedFlameGeo = () => {
    const geo = new PlaneGeometry(0.46, 0.56, 8, 12);
    const p = geo.attributes.position as BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const y = p.getY(i);
      const v = (y + 0.28) / 0.56;
      const bow = Math.sin(((x + 0.23) / 0.46) * Math.PI) * 0.055 * (1 - v * 0.5);
      p.setZ(i, bow);
      p.setX(i, x * (1 - v * 0.25));
    }
    geo.computeVertexNormals();
    return geo;
  };
  const fbFlamePlaneGeo = makeCurvedFlameGeo();
  const fbFlameMat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uStoke: { value: 0 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uStoke;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 p = position;
        float h = clamp(uv.y, 0.0, 1.0);
        p.y *= (1.0 + uStoke * 0.28);
        p.x += sin(uTime * 3.8 + h * 4.2 + p.z * 8.0) * 0.032 * h * h;
        p.z += cos(uTime * 3.1 + h * 3.6 + p.x * 6.0) * 0.022 * h * h;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uTime;
      uniform float uStoke;
      varying vec2 vUv;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.55;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p = p * 2.06 + vec2(1.7, 9.2);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec2 uv = vUv;
        float x = (uv.x - 0.5) * 2.0;
        float y = uv.y;

        // Rising layered FBM tongues with organic flickering sway
        float t = uTime * 1.95;
        vec2 q = vec2(x * 1.9, y * 2.6 - t);
        float n1 = fbm(q);
        float n2 = fbm(q * 1.7 + vec2(n1 * 1.1, -t * 0.65));
        float sway = (n1 - 0.5) * 0.52 * y;

        // Narrow upward flame tongue envelope
        float distX = abs(x + sway);
        float width = mix(0.88, 0.08, pow(y, 0.85));
        float flame = 1.0 - smoothstep(width * 0.15, width + 0.18, distX + (n2 - 0.45) * 0.48);
        flame *= smoothstep(0.0, 0.12, y) * smoothstep(1.0, 0.18, y);

        // Secondary crisp inner tongues
        float tongues = smoothstep(0.28, 0.78, n2 * (1.15 - y * 0.72));
        float intensity = clamp(flame * (0.72 + tongues * 0.58) * (1.0 + uStoke * 0.42), 0.0, 1.35);
        if (intensity < 0.015) discard;

        // Color ramp: hot yellow-white inner core -> rich orange -> deep crimson fading tips
        vec3 tipRed = vec3(0.75, 0.08, 0.01);
        vec3 midOrange = vec3(1.95, 0.64, 0.08);
        vec3 hotCore = vec3(2.85, 2.25, 1.25);

        float coreMask = smoothstep(0.45, 0.96, intensity * (1.0 - y * 0.62));
        vec3 col = mix(tipRed, midOrange, smoothstep(0.06, 0.52, intensity));
        col = mix(col, hotCore, coreMask);

        float alpha = smoothstep(0.04, 0.42, intensity) * 0.72;
        gl_FragColor = vec4(col * alpha, alpha);
      }
    `,
  });
  disposableMaterials.push(fbFlameMat);
  const fbFlameGroup = new Group();
  fbFlameGroup.position.set(fbCenter.x + 0.02, fbCenter.y + 0.34, fbCenter.z);
  const fbFlamePlanes: Mesh[] = [];
  const planeConfigs: Array<[number, number, number, number, number]> = [
    [0, 0, 0, Math.PI * 0.5, 1.0],
    [0.04, 0.02, -0.06, Math.PI * 0.5 + 0.44, 0.88],
    [-0.03, 0.01, 0.07, Math.PI * 0.5 - 0.48, 0.92],
    [0.02, -0.01, 0.0, 0.14, 0.82],
  ];
  for (const [ox, oy, oz, ry, sc] of planeConfigs) {
    const plane = new Mesh(fbFlamePlaneGeo, fbFlameMat);
    plane.position.set(ox, oy, oz);
    plane.rotation.y = ry;
    plane.scale.set(sc, sc * (0.94 + Math.abs(oz) * 1.4), 1);
    fbFlamePlanes.push(plane);
    fbFlameGroup.add(plane);
  }
  group.add(fbFlameGroup);

  // 26 warm glowing amber rising hearth ember motes catching selective bloom (zero squares!)
  const fbSparkCount = 26;
  const fbSparkPos = new Float32Array(fbSparkCount * 3);
  const fbSparkLife = new Float32Array(fbSparkCount);
  for (let i = 0; i < fbSparkCount; i++) fbSparkLife[i] = i / fbSparkCount;
  const fbSparkGeo = new BufferGeometry();
  fbSparkGeo.setAttribute('position', new BufferAttribute(fbSparkPos, 3));
  fbSparkGeo.setAttribute('aLife', new BufferAttribute(fbSparkLife, 1));
  const fbSparkMat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute float aLife;
      varying float vLife;
      void main() {
        vLife = aLife;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp(14.5 / max(1.0, -mv.z), 2.0, 5.2);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying float vLife;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        if (r > 1.0) discard;
        float glow = pow(1.0 - r, 2.2);
        float env = smoothstep(0.0, 0.14, vLife) * smoothstep(1.0, 0.3, vLife);
        vec3 col = mix(vec3(3.4, 1.85, 0.52), vec3(1.85, 0.48, 0.1), vLife);
        gl_FragColor = vec4(col * glow * env, glow * env);
      }
    `,
  });
  disposableMaterials.push(fbSparkMat);
  const fbSparks = new Points(fbSparkGeo, fbSparkMat);
  fbSparks.frustumCulled = false;
  group.add(fbSparks);

  // Small iron-framed stacked firewood basket beside the hearth
  const logMat = new MeshStandardMaterial({
    color: new Color('#8f6b48'),
    map: textures.bark.map,
    roughness: 0.92,
  });
  disposableMaterials.push(logMat);
  const logGeo = new CylinderGeometry(0.064, 0.072, 0.44, 7);
  logGeo.rotateZ(Math.PI / 2);
  const logCoords: Array<[number, number, number, number]> = [
    [-0.12, 0.09, 0, 1.0],
    [0, 0.09, 0.01, 0.92],
    [0.12, 0.09, -0.01, 0.96],
    [-0.07, 0.21, 0.01, 0.94],
    [0.08, 0.21, -0.01, 0.9],
    [0, 0.32, 0, 0.88],
    [-0.22, 0.09, 0.02, 0.84],
    [0.21, 0.09, -0.02, 0.88],
  ];
  const firewoodInst = new InstancedMesh(logGeo, [logMat, logEndMat, logEndMat], logCoords.length);
  firewoodInst.castShadow = true;
  firewoodInst.receiveShadow = true;
  const dummy = new Object3D();
  for (let i = 0; i < logCoords.length; i++) {
    const [lx, ly, lz, s] = logCoords[i]!;
    dummy.position.set(lz, ly, lx);
    dummy.rotation.set(i * 0.8, 0, 0);
    dummy.scale.setScalar(s);
    dummy.updateMatrix();
    firewoodInst.setMatrixAt(i, dummy.matrix);
  }
  firewoodInst.instanceMatrix.needsUpdate = true;
  const firewoodGroup = new Group();
  firewoodGroup.position.set(-4.04, 0.0, -1.86);
  firewoodGroup.rotation.y = 0.08;
  // Dark forged iron hearth firewood cradle
  addBox(0.36, 0.024, 0.56, 0, 0.02, 0, ironMat, firewoodGroup);
  for (const bz of [-0.28, 0.28]) {
    addBox(0.36, 0.34, 0.024, 0, 0.19, bz, ironMat, firewoodGroup);
    addBox(0.38, 0.028, 0.04, 0, 0.36, bz, ironMat, firewoodGroup);
  }
  for (const bx of [-0.17, 0.17]) {
    addBox(0.024, 0.024, 0.58, bx, 0.22, 0, ironMat, firewoodGroup);
  }
  firewoodGroup.add(firewoodInst);
  group.add(firewoodGroup);

  // Dark walnut framed corkboard/pinboard with pinned cream schematic sheets (West wall)
  const corkTex = createCorkboardTexture();
  const sheetElevTex = createSchematicSheetTexture('elevation');
  const sheetNotesTex = createSchematicSheetTexture('notes');
  const sheetListTex = createSchematicSheetTexture('list');
  disposableTextures.push(corkTex, sheetElevTex, sheetNotesTex, sheetListTex);

  const corkMat = new MeshStandardMaterial({ map: corkTex, roughness: 0.95, metalness: 0.0 });
  const sheetElevMat = new MeshStandardMaterial({ map: sheetElevTex, roughness: 0.88 });
  const sheetNotesMat = new MeshStandardMaterial({ map: sheetNotesTex, roughness: 0.88 });
  const sheetListMat = new MeshStandardMaterial({ map: sheetListTex, roughness: 0.88 });
  disposableMaterials.push(corkMat, sheetElevMat, sheetNotesMat, sheetListMat);

  const pinboard = new Group();
  pinboard.position.set(-4.51, 1.88, 1.68);
  pinboard.rotation.y = Math.PI / 2;
  // Dark walnut outer molding frame (Z-offsets >= 0.012 to prevent paper/cork Z-fighting)
  addBox(1.94, 1.18, 0.06, 0, 0, 0, walnutMat, pinboard);
  const corkFace = new Mesh(new PlaneGeometry(1.78, 1.02), corkMat);
  corkFace.position.z = 0.042;
  pinboard.add(corkFace);

  const pinSheet = (
    mat: MeshStandardMaterial,
    w: number,
    h: number,
    x: number,
    y: number,
    rotZ: number
  ) => {
    const sh = new Mesh(new PlaneGeometry(w, h), mat);
    sh.position.set(x, y, 0.056);
    sh.rotation.z = rotZ;
    pinboard.add(sh);
    // Tiny brass thumbtack
    const tack = new Mesh(new SphereGeometry(0.014, 8, 8), brassMat);
    tack.position.set(x, y + h * 0.42, 0.07);
    pinboard.add(tack);
  };
  pinSheet(sheetElevMat, 0.68, 0.46, -0.44, 0.16, 0.03);
  pinSheet(sheetNotesMat, 0.56, 0.4, 0.24, 0.2, -0.04);
  pinSheet(sheetListMat, 0.46, 0.34, 0.56, -0.22, 0.05);
  pinSheet(sheetNotesMat, 0.44, 0.31, -0.22, -0.26, -0.025);
  group.add(pinboard);

  // Soft flame glow points for brass_candleholders on coffee table
  const candleFlameMat = new MeshBasicMaterial({ color: new Color(3.1, 1.65, 0.55) });
  disposableMaterials.push(candleFlameMat);
  const candleFlameMeshes: Mesh[] = [];
  const candleFlamesGroup = new Group();
  candleFlamesGroup.visible = false;
  group.add(candleFlamesGroup);

  // ── 8. Zone D: Gallery Wall Sconce Lights (South-West z = +3.78) ─────────
  const galLightL = new PointLight(0xff9a46, 2.9, 5.6, 1.7);
  galLightL.position.set(-2.92, 2.55, 3.22);
  const galLightR = new PointLight(0xff9a46, 2.9, 5.6, 1.7);
  galLightR.position.set(-0.48, 2.55, 3.22);
  const galWash = new PointLight(0xff9240, 1.65, 5.2, 1.8);
  galWash.position.set(-1.7, 1.45, 3.05);
  group.add(galLightL, galLightR, galWash);

  // Deepened warm ambient bounce fill so timber shadows stay rich and moody (never flat gray-brown)
  const bounceLight = new PointLight(0xe8a462, 0.58, 13, 1.5);
  bounceLight.position.set(0.3, 2.65, 0.2);
  group.add(bounceLight);

  // Baked radial-gradient contact shadows for Lite tier (no shadow maps)
  const csCanvas = document.createElement('canvas');
  csCanvas.width = 128;
  csCanvas.height = 128;
  const csCtx = csCanvas.getContext('2d')!;
  const csGrad = csCtx.createRadialGradient(64, 64, 8, 64, 64, 62);
  csGrad.addColorStop(0, 'rgba(0, 0, 0, 0.62)');
  csGrad.addColorStop(0.55, 'rgba(0, 0, 0, 0.26)');
  csGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  csCtx.fillStyle = csGrad;
  csCtx.fillRect(0, 0, 128, 128);
  const contactTex = new CanvasTexture(csCanvas);
  disposableTextures.push(contactTex);
  const contactMat = new MeshBasicMaterial({
    map: contactTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.78,
  });
  disposableMaterials.push(contactMat);
  const contactGeo = new PlaneGeometry(1, 1);
  contactGeo.rotateX(-Math.PI / 2);
  const contactShadowGroup = new Group();
  contactShadowGroup.name = 'interior-lite-contact-shadows';
  contactShadowGroup.visible = false;
  const addContactShadow = (x: number, y: number, z: number, sx: number, sz: number) => {
    const plane = new Mesh(contactGeo, contactMat);
    plane.position.set(x, y + 0.008, z);
    plane.scale.set(sx, 1, sz);
    contactShadowGroup.add(plane);
  };
  // Grounded furniture & plants (y + 0.008 above floor / rug)
  addContactShadow(-0.92, 0.012, -0.55, 1.38, 2.55); // sofa_03
  addContactShadow(-2.18, 0.012, -0.55, 1.24, 1.24); // coffee_table_round_01
  addContactShadow(-2.68, 0.012, 1.05, 1.12, 1.12); // mid_century_lounge_chair
  addContactShadow(3.72, 0.0, 0.3, 1.32, 2.6); // wooden_table_02 desk
  addContactShadow(2.94, 0.0, -0.78, 0.68, 0.68); // study chair
  addContactShadow(-4.1, 0.0, 1.68, 0.72, 1.48); // vintage_cabinet_01
  addContactShadow(4.02, 0.0, -1.62, 0.64, 0.64); // desk potted plant
  addContactShadow(-4.04, 0.0, 3.16, 0.64, 0.64); // gallery potted plant
  addContactShadow(-4.04, 0.0, -1.86, 0.68, 0.78); // firewood cradle
  group.add(contactShadowGroup);

  const loadTexAsync = (url: string, isColor: boolean): Promise<Texture | null> =>
    new Promise((resolve) => {
      texLoader.load(
        url,
        (t) => {
          if (isColor) t.colorSpace = SRGBColorSpace;
          t.anisotropy = Math.min(maxAnisotropy, 16);
          disposableTextures.push(t);
          resolve(t);
        },
        undefined,
        () => resolve(null)
      );
    });

  // Track high-res desk textures so setQuality preserves 16x anisotropy on High tier
  let jPageTexRef: CanvasTexture | null = null;
  let rPageTexRef: CanvasTexture | null = null;

  // ── 9. Async Stage-2 Load of Poly Haven Interior Props, Rug PBR, Leather PBR & Gallery Art ──
  const loadInteriorProps = async () => {
    const loader = await createMeshoptLoader();
    const [
      tableGlb,
      deskLampGlb,
      cupGlb,
      studyChairGlb,
      sconceGlb,
      chairGlb,
      cabinetGlb,
      oilLampGlb,
      sofaGlb,
      coffeeTableGlb,
      plantGlb,
      candlesGlb,
      chandelierGlb,
      rugDiffTex,
      rugNorTex,
      rugArmTex,
      leatherDiffTex,
      leatherNorTex,
      leatherArmTex,
    ] = await Promise.all([
      loadProp('./models/wooden_table_02.glb', loader),
      loadProp('./models/desk_lamp_arm_01.glb', loader),
      loadProp('./models/ceramic_cup_01.glb', loader),
      loadProp('./models/dining_chair_02.glb', loader),
      loadProp('./models/industrial_wall_sconce.glb', loader),
      loadProp('./models/mid_century_lounge_chair.glb', loader),
      loadProp('./models/vintage_cabinet_01.glb', loader),
      loadProp('./models/vintage_oil_lamp.glb', loader),
      loadProp('./models/sofa_03.glb', loader),
      loadProp('./models/coffee_table_round_01.glb', loader),
      loadProp('./models/potted_plant_01.glb', loader),
      loadProp('./models/brass_candleholders.glb', loader),
      loadProp('./models/Chandelier_01.glb', loader),
      loadTexAsync('./textures/hearth_rug/diffuse.webp', true),
      loadTexAsync('./textures/hearth_rug/nor_gl.webp', false),
      loadTexAsync('./textures/hearth_rug/arm.webp', false),
      loadTexAsync('./textures/book_leather/diffuse.webp', true),
      loadTexAsync('./textures/book_leather/nor_gl.webp', false),
      loadTexAsync('./textures/book_leather/arm.webp', false),
    ]);

    // Apply Stage-2 woven Persian/cabin rug PBR (diffuse + normal + roughness/AO)
    if (rugDiffTex && rugNorTex && rugArmTex) {
      rugTextures.push(rugDiffTex, rugNorTex, rugArmTex);
      rugMat.color.set('#ffffff');
      rugMat.map = rugDiffTex;
      rugMat.normalMap = rugNorTex;
      rugMat.roughnessMap = rugArmTex;
      rugMat.aoMap = rugArmTex;
      rugMat.aoMapIntensity = 0.72;
      rugMat.roughness = 1.0;
      rugMat.needsUpdate = true;
    }

    // Central Ridge Beam Chandelier_01 at (0, 3.05, -0.2)
    if (chandelierGlb) {
      const wrap = new Group();
      fitToHeight(chandelierGlb, 0.72, false);
      chandelierGlb.position.y -= 0.36; // center vertically on anchor
      wrap.add(chandelierGlb);
      wrap.position.copy(chandAnchor);
      group.add(wrap);
    }

    // Study Desk (East Window Wall x = +3.72, z = +0.30) — measure exact WORLD Box3
    let tBox = new Box3(new Vector3(3.26, 0, -0.68), new Vector3(4.18, 0.78, 1.28));
    const deskCenterX = 3.72;
    const deskCenterZ = 0.3;
    if (tableGlb) {
      const wrap = new Group();
      fitToHeight(tableGlb, 0.78, true);
      tableGlb.traverse((c) => {
        const m = c as Mesh;
        if (m.isMesh && m.material instanceof MeshStandardMaterial) {
          // Keep the wood roughness map intact, gently remapped into [0.58, 0.72] to stop white glare spots!
          m.material.roughness = 1.0;
          m.material.metalness = 0.0;
          m.material.envMapIntensity = 0.24;
          m.material.onBeforeCompile = (shader) => {
            shader.fragmentShader = shader.fragmentShader.replace(
              '#include <roughnessmap_fragment>',
              `#include <roughnessmap_fragment>
               roughnessFactor = mix(0.58, 0.72, clamp(roughnessFactor, 0.0, 1.0));`
            );
          };
          m.material.customProgramCacheKey = () => 'desk-wood-matte-058-072';
          m.material.needsUpdate = true;
        }
      });
      wrap.add(tableGlb);
      wrap.position.set(deskCenterX, 0, deskCenterZ);
      wrap.rotation.y = Math.PI / 2;
      wrap.updateMatrixWorld(true);
      const preBox = new Box3().setFromObject(wrap);
      const preSize = preBox.getSize(new Vector3());
      const scaleZ = preSize.z < 2.24 ? Math.min(1.55, 2.28 / Math.max(0.5, preSize.z)) : 1.0;
      const scaleX = preSize.x < 0.94 ? Math.min(1.3, 1.0 / Math.max(0.4, preSize.x)) : 1.0;
      tableGlb.scale.multiply(new Vector3(scaleZ, 1.0, scaleX));
      wrap.updateMatrixWorld(true);
      tBox = new Box3().setFromObject(wrap);
      group.add(wrap);
    } else {
      addBox(0.92, 0.78, 1.96, deskCenterX, 0.39, deskCenterZ, walnutMat, group, true);
    }

    // Real Poly Haven CC0 tufted leather study chair (dining_chair_02.glb) pulled back beside desk
    if (studyChairGlb) {
      studyChairGlb.traverse((c) => {
        const m = c as Mesh;
        if (m.isMesh && m.material instanceof MeshStandardMaterial) {
          m.material.envMapIntensity = 0.55;
        }
      });
      fitToHeight(studyChairGlb, 0.96, true);
      const chWrap = new Group();
      chWrap.add(studyChairGlb);
      chWrap.position.set(2.94, 0, -0.78);
      chWrap.rotation.y = 1.05;
      group.add(chWrap);
    } else {
      const studyChair = createWoodenStudyChair(walnutMat, darkTrimMat);
      studyChair.position.set(2.94, 0, -0.78);
      studyChair.rotation.y = 1.05;
      group.add(studyChair);
    }

    // Potted greenery in corners: beside desk & beside gallery wall
    if (plantGlb) {
      const deskPlant = plantGlb.clone(true);
      fitToHeight(deskPlant, 1.04, false);
      const dpWrap = new Group();
      dpWrap.add(deskPlant);
      dpWrap.position.set(4.02, 0, -1.62);
      dpWrap.rotation.y = 0.6;
      group.add(dpWrap);

      const galPlant = plantGlb.clone(true);
      fitToHeight(galPlant, 1.02, false);
      const gpWrap = new Group();
      gpWrap.add(galPlant);
      gpWrap.position.set(-4.04, 0, 3.16);
      gpWrap.rotation.y = 2.1;
      group.add(gpWrap);
    }

    const deskTopY = tBox.max.y;
    const tCenter = tBox.getCenter(new Vector3());
    const placeOnTable = (
      obj: Group,
      targetH: number,
      desiredX: number,
      desiredZ: number,
      rotY: number,
      embed = 0.004,
      castShadow = false
    ): Box3 => {
      const wrap = new Group();
      fitToHeight(obj, targetH, castShadow);
      wrap.add(obj);
      wrap.rotation.y = rotY;
      wrap.position.set(desiredX, deskTopY - embed, desiredZ);
      wrap.updateMatrixWorld(true);
      const pb = new Box3().setFromObject(wrap);
      const marginX = 0.045;
      const marginZ = 0.06;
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

    // Always-visible feathered contact-shadow decals (0.002 above desk surface) grounding every tabletop prop
    const deskShadowCanvas = document.createElement('canvas');
    deskShadowCanvas.width = 128;
    deskShadowCanvas.height = 128;
    const dsCtx = deskShadowCanvas.getContext('2d')!;
    const dsGrad = dsCtx.createRadialGradient(64, 64, 14, 64, 64, 62);
    dsGrad.addColorStop(0, 'rgba(8, 4, 2, 0.72)');
    dsGrad.addColorStop(0.52, 'rgba(10, 5, 2, 0.36)');
    dsGrad.addColorStop(1, 'rgba(10, 5, 2, 0)');
    dsCtx.fillStyle = dsGrad;
    dsCtx.fillRect(0, 0, 128, 128);
    const deskShadowTex = new CanvasTexture(deskShadowCanvas);
    disposableTextures.push(deskShadowTex);
    const deskShadowMat = new MeshBasicMaterial({
      map: deskShadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.85,
    });
    disposableMaterials.push(deskShadowMat);
    const deskContactGroup = new Group();
    deskContactGroup.name = 'desk-contact-shadows';
    const addDeskShadow = (x: number, z: number, sx: number, sz: number, rotY = 0) => {
      const plane = new Mesh(contactGeo, deskShadowMat);
      plane.position.set(x, deskTopY + 0.002, z);
      plane.rotation.y = rotY;
      plane.scale.set(sx, 1, sz);
      deskContactGroup.add(plane);
    };
    group.add(deskContactGroup);

    // Varied leather-bound beveled vintage books using real Poly Haven fabric_leather_02 PBR
    const makeBookLeatherMat = (tint: string, rough = 0.72) => {
      const m = new MeshStandardMaterial({
        color: tint,
        map: leatherDiffTex ?? undefined,
        normalMap: leatherNorTex ?? undefined,
        normalScale: new Vector2(0.55, 0.55),
        roughnessMap: leatherArmTex ?? undefined,
        roughness: leatherArmTex ? 1.0 : rough,
        metalness: 0.04,
      });
      disposableMaterials.push(m);
      return m;
    };
    const leatherPalette = [
      makeBookLeatherMat('#6b2428'), // oxblood
      makeBookLeatherMat('#224533'), // racing green
      makeBookLeatherMat('#23344f'), // midnight navy
      makeBookLeatherMat('#8d5e32'), // saddle cognac
      makeBookLeatherMat('#4d2e22'), // dark espresso
      makeBookLeatherMat('#6b4d29'), // aged ochre
    ];
    const bookRowSpecs: Array<{ h: number; d: number; t: number; idx: number; tilt?: number }> = [
      { h: 0.215, d: 0.16, t: 0.036, idx: 0 },
      { h: 0.238, d: 0.172, t: 0.044, idx: 1 },
      { h: 0.205, d: 0.155, t: 0.03, idx: 3 },
      { h: 0.232, d: 0.168, t: 0.04, idx: 2 },
      { h: 0.218, d: 0.162, t: 0.034, idx: 4 },
      { h: 0.244, d: 0.175, t: 0.042, idx: 5 },
      { h: 0.212, d: 0.158, t: 0.032, idx: 0 },
      { h: 0.228, d: 0.165, t: 0.038, idx: 1, tilt: -0.14 },
    ];
    const rowGroup = new Group();
    let curZ = 0;
    for (const bs of bookRowSpecs) {
      const vol = createLeatherBook(
        bs.h,
        bs.d,
        bs.t,
        leatherPalette[bs.idx % leatherPalette.length]!,
        creamPageMat,
        brassMat,
        true
      );
      curZ += bs.t / 2 + 0.002;
      vol.position.set(0, bs.h / 2, curZ + (bs.tilt ? 0.018 : 0));
      if (bs.tilt) vol.rotation.x = bs.tilt;
      rowGroup.add(vol);
      curZ += bs.t / 2 + 0.003;
    }
    rowGroup.position.set(tCenter.x + 0.22, deskTopY, tBox.min.z + 0.08);
    rowGroup.rotation.y = 0.14;
    group.add(rowGroup);
    rowGroup.updateMatrixWorld(true);
    const rowBox = new Box3().setFromObject(rowGroup);
    const rowC = rowBox.getCenter(new Vector3());
    const rowSz = rowBox.getSize(new Vector3());
    addDeskShadow(rowC.x, rowC.z, rowSz.x + 0.12, rowSz.z + 0.14, 0.14);

    // Horizontal stack of 4 varied leather-bound beveled vintage books beside the upright row
    const clothSpecs: Array<{ w: number; h: number; d: number; idx: number; rot: number }> = [
      { w: 0.23, h: 0.036, d: 0.175, idx: 0, rot: -0.06 },
      { w: 0.215, h: 0.032, d: 0.16, idx: 1, rot: 0.08 },
      { w: 0.195, h: 0.03, d: 0.15, idx: 2, rot: -0.03 },
      { w: 0.18, h: 0.028, d: 0.138, idx: 3, rot: 0.12 },
    ];
    let stackY = deskTopY;
    for (const bk of clothSpecs) {
      const vol = createLeatherBook(
        bk.d,
        bk.w,
        bk.h,
        leatherPalette[bk.idx % leatherPalette.length]!,
        creamPageMat,
        brassMat,
        true
      );
      vol.rotation.order = 'YXZ';
      vol.rotation.x = Math.PI / 2;
      vol.rotation.y = Math.PI / 2 + bk.rot;
      vol.position.set(tCenter.x - 0.14, stackY + bk.h / 2, tBox.min.z + 0.34);
      group.add(vol);
      stackY += bk.h;
    }
    addDeskShadow(tCenter.x - 0.14, tBox.min.z + 0.34, 0.3, 0.34);

    // Desk lamp repositioned off-center (back-left near books, angled warmly toward open journal)
    if (deskLampGlb) {
      deskLampGlb.traverse((c) => {
        const m = c as Mesh;
        if (m.isMesh && m.material instanceof MeshStandardMaterial) {
          if (m.material.emissiveIntensity > 0.45) {
            m.material.emissive.set('#ffcb88');
            m.material.emissiveIntensity = 0.46;
          }
          m.material.roughness = Math.max(0.32, m.material.roughness);
        }
      });
      const lb = placeOnTable(deskLampGlb, 0.44, tCenter.x + 0.22, tBox.min.z + 0.48, -Math.PI * 0.3);
      const lc = lb.getCenter(new Vector3());
      addDeskShadow(lc.x + 0.04, lc.z - 0.02, 0.26, 0.26);
      deskLampLight.intensity = 0.7;
      deskLampLight.position.set(lc.x - 0.16, lb.max.y - 0.04, lc.z + 0.24);
      moteAnchor.set(lc.x - 0.12, deskTopY + 0.02, lc.z + 0.22);
    }

    // Open Leather Journal (gently arched 2048px pages + painted crease shadow) — clickable Blog!
    const journalW = 0.42;
    const journalD = 0.29;
    const journalGroup = new Group();
    journalGroup.position.set(tCenter.x - 0.08, deskTopY + 0.009, tCenter.z - 0.16);
    journalGroup.rotation.y = -Math.PI / 2 + 0.06;

    const jRimMat = new MeshStandardMaterial({
      color: '#3a1e13',
      emissive: new Color('#ff9f43'),
      emissiveIntensity: 0.05,
      roughness: 0.78,
    });
    disposableMaterials.push(jRimMat);
    addBox(journalW + 0.036, 0.016, journalD + 0.026, 0, 0, 0, jRimMat, journalGroup);
    addBox(0.044, 0.018, journalD + 0.028, 0, -0.002, 0, jRimMat, journalGroup);

    const jPageTex = createJournalPageTexture();
    jPageTex.anisotropy = Math.min(maxAnisotropy, 16);
    jPageTexRef = jPageTex;
    disposableTextures.push(jPageTex);
    const jPageMat = new MeshStandardMaterial({ color: '#d0bea0', map: jPageTex, roughness: 0.96, metalness: 0.0, side: DoubleSide });
    disposableMaterials.push(jPageMat);
    const jPageGeo = createCurvedOpenPagesGeometry(journalW, journalD, 0.025);
    const jPage = new Mesh(jPageGeo, jPageMat);
    jPage.position.y = 0.011;
    journalGroup.add(jPage);

    // Brass fountain pen resting diagonally across the right-hand open journal page
    const pen = createBrassFountainPen(brassMat, lacquerMat);
    const penCenterX = 0.105;
    pen.position.set(penCenterX, 0.017 + sampleOpenPageY(penCenterX, journalW, 0.025), 0.034);
    pen.rotation.y = -0.62;
    journalGroup.add(pen);

    group.add(journalGroup);
    addDeskShadow(journalGroup.position.x, journalGroup.position.z, journalD + 0.12, journalW + 0.14, 0.06);
    interactables.push({
      mesh: jPage,
      payload: { kind: 'blog', label: 'Open Field Notes / Blog' },
      setHover: (h) => {
        jRimMat.emissiveIntensity = h ? 0.9 : 0.05;
      },
    });

    // Brass-Clipped Resume Folio — cleanly separated beside journal & well clear of the ceramic coffee mug
    const resumeGroup = new Group();
    resumeGroup.position.set(tCenter.x - 0.06, deskTopY + 0.008, tCenter.z + 0.34);
    resumeGroup.rotation.y = -Math.PI / 2 - 0.1;
    const rClipMat = new MeshStandardMaterial({
      color: '#cf9b52',
      emissive: new Color('#ff9f43'),
      emissiveIntensity: 0.08,
      roughness: 0.3,
      metalness: 0.88,
    });
    disposableMaterials.push(rClipMat);
    addBox(0.24, 0.012, 0.33, 0, 0, 0, walnutMat, resumeGroup);
    addBox(0.11, 0.022, 0.034, 0, 0.013, -0.14, rClipMat, resumeGroup);
    const rPageTex = createResumePageTexture(config.owner.name);
    rPageTex.anisotropy = Math.min(maxAnisotropy, 16);
    rPageTexRef = rPageTex;
    disposableTextures.push(rPageTex);
    const rPageMat = new MeshStandardMaterial({ color: '#d6c8ae', map: rPageTex, roughness: 0.96, metalness: 0.0 });
    disposableMaterials.push(rPageMat);
    const rPage = new Mesh(new PlaneGeometry(0.21, 0.29), rPageMat);
    rPage.rotation.x = -Math.PI / 2;
    rPage.position.set(0, 0.009, 0.01);
    resumeGroup.add(rPage);
    group.add(resumeGroup);
    addDeskShadow(resumeGroup.position.x, resumeGroup.position.z, 0.42, 0.34, -0.1);
    interactables.push({
      mesh: rPage,
      payload: { kind: 'resume', label: 'Resume Folio (PDF)' },
      setHover: (h) => {
        rClipMat.emissiveIntensity = h ? 1.1 : 0.08;
      },
    });

    // Single Poly Haven CC0 1k ceramic coffee cup on beveled walnut + leather coaster (top-right corner, clear of resume)
    const coasterX = tCenter.x + 0.16;
    const coasterZ = tBox.max.z - 0.28;
    const coasterH = 0.009;
    const coasterGroup = new Group();
    coasterGroup.position.set(coasterX, deskTopY, coasterZ);
    const coasterRim = new Mesh(new CylinderGeometry(0.068, 0.065, coasterH, 28), walnutMat);
    coasterRim.position.y = coasterH / 2;
    coasterRim.castShadow = true;
    coasterRim.receiveShadow = true;
    const coasterInlayMat = new MeshStandardMaterial({
      color: '#3c241b',
      map: leatherDiffTex ?? undefined,
      normalMap: leatherNorTex ?? undefined,
      roughnessMap: leatherArmTex ?? undefined,
      roughness: leatherArmTex ? 1.0 : 0.78,
      metalness: 0.02,
    });
    disposableMaterials.push(coasterInlayMat);
    const coasterInlay = new Mesh(new CylinderGeometry(0.056, 0.056, 0.002, 24), coasterInlayMat);
    coasterInlay.position.y = coasterH + 0.001;
    coasterGroup.add(coasterRim, coasterInlay);
    group.add(coasterGroup);
    addDeskShadow(coasterX, coasterZ, 0.21, 0.21);

    if (cupGlb) {
      cupGlb.traverse((c) => {
        const m = c as Mesh;
        if (m.isMesh && m.material instanceof MeshStandardMaterial) {
          m.material.roughness = Math.max(0.28, m.material.roughness);
          m.material.envMapIntensity = 0.45;
        }
      });
      const cupWrap = new Group();
      const cupFit = fitToHeight(cupGlb, 0.082, true);
      cupWrap.add(cupGlb);
      cupWrap.rotation.y = -0.68;
      cupWrap.position.set(coasterX, deskTopY + coasterH + 0.002, coasterZ);
      group.add(cupWrap);
      // Warm dark coffee meniscus right inside the ceramic cup rim
      const coffeeMat = new MeshStandardMaterial({ color: '#1b110b', roughness: 0.16, metalness: 0.05 });
      disposableMaterials.push(coffeeMat);
      const coffeeDisc = new Mesh(new CircleGeometry(0.036, 20), coffeeMat);
      coffeeDisc.rotation.x = -Math.PI / 2;
      coffeeDisc.position.set(coasterX, deskTopY + coasterH + cupFit.height * 0.78, coasterZ);
      group.add(coffeeDisc);
      steamAnchor.set(coasterX, deskTopY + coasterH + cupFit.height + 0.006, coasterZ);
    }

    // Wall sconces (2x Craft Wall North, 2x Gallery Wall South-West)
    if (sconceGlb) {
      const sconceSpots: Array<[number, number, number, number]> = [
        [-1.44, 2.66, -3.76, 0],
        [1.44, 2.66, -3.76, 0],
        [-2.92, 2.64, 3.74, Math.PI],
        [-0.48, 2.64, 3.74, Math.PI],
      ];
      for (const [sx, sy, sz, ry] of sconceSpots) {
        const wrap = new Group();
        const clone = sconceGlb.clone(true);
        fitToHeight(clone, 0.34, false);
        wrap.add(clone);
        wrap.position.set(sx, sy, sz);
        wrap.rotation.y = ry;
        group.add(wrap);
      }
    }

    // ── Mantelpiece Props (brass_candleholders + small framed alpine accent) ─
    if (candlesGlb) {
      const wrap = new Group();
      fitToHeight(candlesGlb, 0.24, false);
      wrap.add(candlesGlb);
      wrap.position.set(-3.66, mantelTopY - 0.004, -1.04);
      wrap.rotation.y = Math.PI / 2 + 0.14;
      group.add(wrap);
      const mantelGlow = new PointLight(0xffb454, 0.95, 2.4, 1.9);
      mantelGlow.position.set(-3.52, mantelTopY + 0.26, -1.04);
      group.add(mantelGlow);
    }

    // Small framed accent painting resting cleanly on the timber mantelpiece
    const mantelArtGroup = new Group();
    mantelArtGroup.position.set(-3.72, mantelTopY + 0.22, -0.34);
    mantelArtGroup.rotation.y = Math.PI / 2;
    mantelArtGroup.rotation.x = -0.06;
    addBox(0.54, 0.42, 0.04, 0, 0, 0, walnutMat, mantelArtGroup);
    addBox(0.49, 0.37, 0.02, 0, 0, 0.018, brassMat, mantelArtGroup);
    const mantelArtMat = new MeshStandardMaterial({ color: '#242220', roughness: 0.6 });
    disposableMaterials.push(mantelArtMat);
    const mantelArtPlane = new Mesh(new PlaneGeometry(0.45, 0.33), mantelArtMat);
    mantelArtPlane.position.z = 0.038;
    mantelArtGroup.add(mantelArtPlane);
    group.add(mantelArtGroup);
    texLoader.load('./gallery/gallery-02-sierra.jpg', (t) => {
      t.colorSpace = SRGBColorSpace;
      disposableTextures.push(t);
      mantelArtMat.map = t;
      mantelArtMat.color.setHex(0xffffff);
      mantelArtMat.needsUpdate = true;
    });

    // Cozy sofa_03 facing the open stone fireplace (-X)
    if (sofaGlb) {
      const wrap = new Group();
      fitToHeight(sofaGlb, 0.88, true);
      wrap.add(sofaGlb);
      wrap.position.set(-0.92, 0.012, -0.55);
      wrap.rotation.y = -Math.PI / 2;
      group.add(wrap);
    }

    // coffee_table_round_01 between sofa and hearth, topped with open book + ceramic candle jar
    let coffeeTopY = 0.45;
    let coffeeCenter = new Vector3(-2.18, 0, -0.55);
    if (coffeeTableGlb) {
      const wrap = new Group();
      fitToHeight(coffeeTableGlb, 0.45, true);
      wrap.add(coffeeTableGlb);
      wrap.position.set(-2.18, 0.012, -0.55);
      wrap.updateMatrixWorld(true);
      const cb = new Box3().setFromObject(wrap);
      coffeeTopY = cb.max.y;
      coffeeCenter = cb.getCenter(new Vector3());
      group.add(wrap);
    }

    // Small ceramic candle jar on coffee table
    const jarMat = new MeshStandardMaterial({ color: '#d8cbb8', roughness: 0.42, metalness: 0.05 });
    disposableMaterials.push(jarMat);
    const candleJar = new Mesh(new CylinderGeometry(0.042, 0.046, 0.088, 12), jarMat);
    candleJar.position.set(coffeeCenter.x - 0.14, coffeeTopY + 0.044, coffeeCenter.z - 0.1);
    group.add(candleJar);
    const jarFlame = new Mesh(new ConeGeometry(0.008, 0.026, 6), candleFlameMat);
    jarFlame.position.set(coffeeCenter.x - 0.14, coffeeTopY + 0.104, coffeeCenter.z - 0.1);
    candleFlamesGroup.add(jarFlame);
    candleFlameMeshes.push(jarFlame);
    candleFlamesGroup.visible = true;

    // Open book resting on the coffee table beside the candleholders
    const ctBook = new Group();
    ctBook.position.set(coffeeCenter.x + 0.14, coffeeTopY + 0.008, coffeeCenter.z + 0.14);
    ctBook.rotation.y = -0.82;
    const ctCoverMat = new MeshStandardMaterial({ color: '#2b3e36', roughness: 0.85 });
    disposableMaterials.push(ctCoverMat);
    addBox(0.32, 0.012, 0.22, 0, 0, 0, ctCoverMat, ctBook);
    const ctPages = new Mesh(createCurvedOpenPagesGeometry(0.29, 0.2, 0.014), jPageMat);
    ctPages.position.y = 0.009;
    ctBook.add(ctPages);
    group.add(ctBook);

    // mid_century_lounge_chair angled beside the stove
    if (chairGlb) {
      const wrap = new Group();
      fitToHeight(chairGlb, 0.84, true);
      wrap.add(chairGlb);
      wrap.position.set(-2.68, 0.012, 1.05);
      wrap.rotation.y = 2.48;
      group.add(wrap);
    }

    // vintage_cabinet_01 + hero Vintage Brass-Horn Phonograph (oil lamp shifted to fireplace mantel!)
    let cabinetTopY = 0.82;
    if (cabinetGlb) {
      const wrap = new Group();
      const fit = fitToHeight(cabinetGlb, 0.82, false);
      cabinetTopY = fit.height;
      wrap.add(cabinetGlb);
      wrap.position.set(-4.1, 0, 1.68);
      wrap.rotation.y = Math.PI / 2;
      group.add(wrap);
    }

    // Articulated procedural vintage brass-horn gramophone (~3k tris) — hero interactive music prop!
    phonograph.group.position.set(-4.04, cabinetTopY - 0.015, 1.68);
    phonograph.group.rotation.y = Math.PI * 0.42;
    group.add(phonograph.group);
    interactables.push({
      mesh: phonograph.hitMesh,
      payload: { kind: 'phonograph', label: 'Vintage Phonograph · Play Music' },
      setHover: (h) => phonograph.setHover(h),
    });

    // Warm pinboard/phonograph glow light so corkboard schematics & brass horn remain warmly lit
    const pinLight = new PointLight(0xffaa52, 2.0, 4.4, 1.7);
    pinLight.position.set(-3.92, cabinetTopY + 0.42, 1.62);
    group.add(pinLight);

    if (oilLampGlb) {
      const wrap = new Group();
      fitToHeight(oilLampGlb, 0.3, false);
      wrap.add(oilLampGlb);
      wrap.position.set(-3.66, mantelTopY - 0.004, 0.14);
      const oilLight = new PointLight(0xffa448, 0.95, 2.8, 1.8);
      oilLight.position.set(0.08, 0.22, 0);
      wrap.add(oilLight);
      group.add(wrap);
    }

    // ── Gallery Wall (South-West z = +3.78) ───────────────────────────────
    const galleryLoads: Array<Promise<void>> = [];
    for (const item of GALLERY_ITEMS) {
      const frameWrap = new Group();
      frameWrap.position.set(item.wallPos[0], item.wallPos[1], item.wallPos[2]);
      frameWrap.rotation.y = Math.PI;

      const artW = (item.portrait ? 0.54 : 0.82) * item.frameScale;
      const artH = (item.portrait ? 0.78 : 0.6) * item.frameScale;
      const targetAspect = artW / artH;

      // Multi-step beveled walnut & gilded brass frame matching 03 Craft Wall
      const galFrame = createBeveledPictureFrame(artW, artH, walnutMat, disposableMaterials, 0.04);
      const hoverMat = galFrame.brassMat;
      frameWrap.add(galFrame.group);

      const picMat = new MeshStandardMaterial({ color: '#1b1d22', roughness: 0.55 });
      disposableMaterials.push(picMat);
      const pic = new Mesh(new PlaneGeometry(artW, artH), picMat);
      // >= 0.014m above back panel to prevent Z-fighting
      pic.position.z = 0.056;
      frameWrap.add(pic);

      galleryLoads.push(
        new Promise<void>((resolve) => {
          texLoader.load(
            item.imageUrl,
            (t) => {
              t.colorSpace = SRGBColorSpace;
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

  // Stage 1: only shared PBR cache (zero blocking interior GLB downloads during trailhead boot!)
  const ready = Promise.all([
    floorPbr.ready,
    wallPbr.ready,
    beamPbr.ready,
    stonePbr.ready,
  ]).then(() => undefined);

  // Stage 2: lazily load all 15 interior GLBs, 4 Craft Wall snapshots & 4 Gallery photos in background
  let bgLoadPromise: Promise<void> | null = null;
  const startBackgroundLoad = (): Promise<void> => {
    if (bgLoadPromise) return bgLoadPromise;
    bgLoadPromise = Promise.all([
      ...craftReady.map((fn) => fn()),
      loadInteriorProps(),
    ]).then(() => undefined);
    return bgLoadPromise;
  };

  const steamPosAttr = steamGeo.attributes.position as BufferAttribute;
  const steamLifeAttr = steamGeo.attributes.aLife as BufferAttribute;
  const motePosAttr = moteGeo.attributes.position as BufferAttribute;
  let allowVolumetrics = true;
  let isLiteTier = false;

  const setQuality = (cfg: QualityTierConfig) => {
    contactShadowGroup.visible = cfg.useContactShadows;
    allowVolumetrics = cfg.enableVolumetrics;
    isLiteTier = cfg.tier === 'lite';
    motePoints.visible = cfg.enableVolumetrics;
    const fCount = cfg.tier === 'lite' ? 2 : cfg.tier === 'balanced' ? 3 : fbFlamePlanes.length;
    const sCount = cfg.tier === 'lite' ? 6 : cfg.tier === 'balanced' ? 12 : fbSparkCount;
    for (let i = 0; i < fbFlamePlanes.length; i++) {
      fbFlamePlanes[i]!.visible = i < fCount;
    }
    fbSparkGeo.setDrawRange(0, sCount);
    for (const gm of windowGlassMeshes) {
      gm.material = isLiteTier ? glassLiteMat : glassPaneMat;
    }
    const targetAniso = Math.min(cfg.maxAnisotropy, 16);
    for (const ct of [...craftTextures, ...rugTextures]) {
      if (ct.anisotropy !== targetAniso) {
        ct.anisotropy = targetAniso;
        ct.needsUpdate = true;
      }
    }
    for (const dt of [jPageTexRef, rPageTexRef]) {
      if (dt && dt.anisotropy !== targetAniso) {
        dt.anisotropy = targetAniso;
        dt.needsUpdate = true;
      }
    }
  };

  /** Captures one static 256x256 CubeCamera reflection probe of the interior cabin (zero per-frame cost). */
  const captureReflectionProbe = (renderer: WebGLRenderer, scene: Scene) => {
    if (probeCaptured || isLiteTier) return;
    probeCaptured = true;
    const prevVis = windowGlassMeshes.map((m) => m.visible);
    for (const m of windowGlassMeshes) m.visible = false;
    cubeCamera.update(renderer, scene);
    for (let i = 0; i < windowGlassMeshes.length; i++) {
      windowGlassMeshes[i]!.visible = prevVis[i]!;
    }
    glassPaneMat.uniforms.uHasProbe!.value = 1.0;
  };

  const phonograph = buildVintagePhonograph(walnutMat);

  const GLASS_MOOD_PRESETS: Record<MoodPresetId, { refl: number; frost: number }> = {
    night: { refl: 0.28, frost: 0.3 },
    dusk: { refl: 0.1, frost: 0.1 },
    dawn: { refl: 0.04, frost: 0.3 },
  };

  const update = (
    time: number,
    dt: number,
    mood: MoodState,
    moodId: MoodPresetId = 'night',
    playback?: PhonographPlaybackState
  ) => {
    const safeDt = Math.min(0.05, Math.max(0, dt));
    if (stokeEnergy > 0) stokeEnergy = Math.max(0, stokeEnergy - safeDt * 0.58);

    // Tint detailed 13-tier Douglas-fir silhouettes subtly with mood horizon (dark needle silhouettes)
    pineNeedleMat.color.setRGB(
      0.04 + mood.skyHorizon.r * 0.16,
      0.055 + mood.skyHorizon.g * 0.18,
      0.075 + mood.skyHorizon.b * 0.2
    );
    const gPreset = GLASS_MOOD_PRESETS[moodId];
    glassPaneMat.uniforms.uTime!.value = time;
    glassPaneMat.uniforms.uInteriorReflStrength!.value = gPreset.refl;
    glassPaneMat.uniforms.uFrostOpacity!.value = gPreset.frost;
    if (playback) {
      phonograph.updatePlayback(safeDt, playback);
    }

    // Warm open-hearth firebox flicker: animate ONLY intensity & subtle warm amber color shift (fixed position!)
    const flicker = computeBonfireFlicker(time, 1.0);
    const stokeBoost = 1.0 + stokeEnergy * 1.15 + (logsHovered ? 0.18 : 0);
    hearthLight.intensity = (5.4 + mood.lanternIntensity * 0.65) * flicker * stokeBoost;
    const hShift = (flicker - 0.72) * 0.08;
    hearthLight.color.setRGB(
      1.0,
      Math.max(0.54, Math.min(0.64, 0.56 + hShift)),
      Math.max(0.22, Math.min(0.32, 0.24 + hShift * 0.4))
    );
    charLogMat.emissiveIntensity = (0.06 + flicker * 0.14) * (1.0 + stokeEnergy * 2.1);
    fireboxEmberMat.uniforms.uTime!.value = time;
    fireboxEmberMat.uniforms.uStoke!.value = stokeEnergy;
    fbFlameMat.uniforms.uTime!.value = time;
    fbFlameMat.uniforms.uStoke!.value = stokeEnergy;
    const fbSparkPosAttr = fbSparkGeo.attributes.position as BufferAttribute;
    const fbSparkLifeAttr = fbSparkGeo.attributes.aLife as BufferAttribute;
    for (let i = 0; i < fbSparkCount; i++) {
      let life = fbSparkLife[i]! + safeDt * ((0.38 + (i % 4) * 0.11) * (1.0 + stokeEnergy * 1.4));
      if (life >= 1) life -= 1;
      fbSparkLife[i] = life;
      fbSparkLifeAttr.setX(i, life);
      fbSparkPosAttr.setXYZ(
        i,
        fbCenter.x + Math.sin(time * 2.6 + i * 2.1) * (0.09 + stokeEnergy * 0.1),
        fbCenter.y + 0.14 + life * (0.64 + stokeEnergy * 0.48),
        fbCenter.z + Math.cos(time * 2.2 + i * 1.7) * (0.15 + stokeEnergy * 0.12)
      );
    }
    fbSparkPosAttr.needsUpdate = true;
    fbSparkLifeAttr.needsUpdate = true;
    chandLight.intensity = 2.6 + Math.min(1.4, mood.lanternIntensity * 0.35);
    // Keep desk lamp warm & cozy without blooming the open journal ink
    deskLampLight.intensity = 0.72 + Math.min(0.14, mood.lanternIntensity * 0.04);

    if (candleFlameMeshes.length > 0) {
      for (let i = 0; i < candleFlameMeshes.length; i++) {
        candleFlameMeshes[i]!.scale.y = 0.88 + 0.2 * Math.sin(time * 12.1 + i * 2.3);
      }
    }

    // Very subtle slow-rising steam wisps above ceramic coffee mug
    for (let i = 0; i < steamCount; i++) {
      let life = steamLife[i]! + safeDt * 0.16;
      if (life >= 1) life -= 1;
      steamLife[i] = life;
      steamPosAttr.setXYZ(
        i,
        steamAnchor.x + Math.sin(time * 0.65 + i * 1.6 + life * 2.5) * (0.02 + 0.032 * life),
        steamAnchor.y + life * 0.24,
        steamAnchor.z + Math.cos(time * 0.55 + i * 1.4 + life * 2.1) * (0.018 + 0.028 * life)
      );
      steamLifeAttr.setX(i, life);
    }
    steamPosAttr.needsUpdate = true;
    steamLifeAttr.needsUpdate = true;

    // Gentle slow-drifting atmospheric dust motes floating inside desk lamp cone (hidden on Lite tier)
    if (allowVolumetrics) {
      for (let i = 0; i < moteCount; i++) {
        motePosAttr.setXYZ(
          i,
          moteAnchor.x + moteBase[i * 3]! + Math.sin(time * 0.26 + i * 1.7) * 0.03,
          moteAnchor.y + moteBase[i * 3 + 1]! + Math.cos(time * 0.22 + i * 2.1) * 0.022,
          moteAnchor.z + moteBase[i * 3 + 2]! + Math.sin(time * 0.24 + i * 1.3) * 0.03
        );
      }
      motePosAttr.needsUpdate = true;
    }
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
    steamGeo.dispose();
    steamMat.dispose();
    moteGeo.dispose();
    moteMat.dispose();
    fbFlamePlaneGeo.dispose();
    fbFlameMat.dispose();
    fbSparkGeo.dispose();
    fbSparkMat.dispose();
    emberBedGeo.dispose();
    logEmberStripGeo.dispose();
    archGeo.dispose();
    charLogGeo.dispose();
    probeRT.dispose();
    phonograph.dispose();
  };

  return { group, interactables, ready, startBackgroundLoad, setQuality, stokeFireplace, captureReflectionProbe, update, dispose };
}
