import {
  AdditiveBlending,
  BackSide,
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
  HemisphereLight,
  InstancedMesh,
  LightProbe,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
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
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  Vector2,
  Vector3,
  WebGLCubeRenderTarget,
  WebGLRenderer,
} from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { LightProbeGenerator } from 'three/examples/jsm/lights/LightProbeGenerator.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { GALLERY_ITEMS, type GalleryItem } from '../../config/gallery.ts';
import type { PortfolioConfig, ProjectItem } from '../../config/portfolio.ts';
import { createPbrMaterial, ensureAoUv, ensureAoUvOnObject } from '../loaders/pbrMaterial.ts';
import type { MoodPresetId, MoodState } from '../mood.ts';
import type { QualityTierConfig } from '../qualityTier.ts';
import type { ProceduralTextureLibrary } from '../textures.ts';
import { computeBonfireFlicker } from './bonfire.ts';
import { createBlackbodyFireRig } from './glslFire.ts';
import { buildDroopingConiferFoliageGeometry } from './forest.ts';
import { buildVintagePhonograph, type PhonographPlaybackState } from '../phonograph.ts';

export type InteractablePayload =
  | { kind: 'project'; project: ProjectItem; label: string }
  | { kind: 'blog'; label: string }
  | { kind: 'resume'; label: string }
  | { kind: 'skills'; label: string }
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
  captureReflectionProbe: (renderer: WebGLRenderer, scene: Scene) => Promise<void>;
  update: (
    time: number,
    dt: number,
    mood: MoodState,
    moodId?: MoodPresetId,
    playback?: PhonographPlaybackState
  ) => void;
  dispose: () => void;
}

async function createMeshoptLoader(): Promise<{ loader: GLTFLoader; draco: DRACOLoader }> {
  const { GLTFLoader: Loader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
  const loader = new Loader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const draco = new DRACOLoader();
  draco.setDecoderPath('./draco/');
  draco.setDecoderConfig({ type: 'wasm' });
  draco.setWorkerLimit(2);
  loader.setDRACOLoader(draco);
  return { loader, draco };
}

async function loadProp(url: string, loader: GLTFLoader, retries = 1): Promise<Group | null> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const gltf = await loader.loadAsync(url);
      const root = gltf.scene;
      ensureAoUvOnObject(root);
      return root;
    } catch (err) {
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 350));
        continue;
      }
      console.warn(`[interior] Failed to load prop ${url}.`, err);
    }
  }
  return null;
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

/** Warm textured dark-charcoal linen/cork pinboard backing with stitched border & baked soft drop shadows (lit by real Cycles Process_PicBar!) */
function createCorkboardTexture(): CanvasTexture {
  return makeCanvasTexture(1024, 640, (ctx, w, h) => {
    // Rich warm umber-charcoal linen/cork base (never crushed #000000 void!)
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#5a4330');
    bg.addColorStop(0.6, '#402e21');
    bg.addColorStop(1, '#261b13');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle woven linen / cork cross-grain
    ctx.fillStyle = 'rgba(218, 174, 118, 0.042)';
    for (let y = 0; y < h; y += 6) ctx.fillRect(0, y, w, 1.5);
    ctx.fillStyle = 'rgba(18, 11, 6, 0.08)';
    for (let x = 0; x < w; x += 6) ctx.fillRect(x, 0, 1.5, h);

    let s = 1337;
    const rng = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
    for (let i = 0; i < 6500; i++) {
      const x = rng() * w;
      const y = rng() * h;
      const v = rng();
      ctx.fillStyle =
        v > 0.68
          ? 'rgba(196, 146, 92, 0.17)'
          : v > 0.34
            ? 'rgba(84, 58, 38, 0.24)'
            : 'rgba(18, 11, 7, 0.28)';
      ctx.fillRect(x, y, 2 + rng() * 3, 1.5 + rng() * 2.2);
    }

    // Subtle stitched perimeter border
    ctx.strokeStyle = 'rgba(218, 174, 112, 0.18)';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 8]);
    ctx.strokeRect(18, 18, w - 36, h - 36);
    ctx.setLineDash([]);

    // Baked soft multi-pass drop shadows matching the exact 3 pinned sheets on 1.78m x 1.02m face
    const paintShadow = (cx: number, cy: number, sw: number, sh: number, rot: number) => {
      const px = ((cx + 0.89) / 1.78) * w;
      const py = ((0.51 - cy) / 1.02) * h;
      const pw = (sw / 1.78) * w;
      const ph = (sh / 1.02) * h;
      ctx.save();
      ctx.translate(px + 9, py + 12);
      ctx.rotate(-rot);
      ctx.shadowColor = 'rgba(8, 4, 2, 0.72)';
      ctx.shadowBlur = 22;
      ctx.fillStyle = 'rgba(10, 5, 2, 0.56)';
      ctx.fillRect(-pw * 0.5, -ph * 0.5, pw, ph);
      ctx.restore();
    };
    paintShadow(-0.48, 0.255, 0.64, 0.41, 0.02);
    paintShadow(0.38, 0.255, 0.62, 0.40, -0.02);
    paintShadow(0.0, -0.255, 0.90, 0.43, 0.01);
  });
}

function createSchematicSheetTexture(variant: 'elevation' | 'notes' | 'list'): CanvasTexture {
  // High-res aged cotton graph-paper sheets (800×520) with fiber grain, foxing & drafted architectural ink
  return makeCanvasTexture(800, 520, (ctx, w, h) => {
    ctx.scale(2, 2);
    const lw = w / 2;
    const lh = h / 2;

    // Aged cotton paper base (warmer cream at edges, slightly lifted near overhead lamp)
    const paper = ctx.createLinearGradient(0, 0, 0, lh);
    paper.addColorStop(0, '#f2e4c9');
    paper.addColorStop(0.6, '#e8d6b4');
    paper.addColorStop(1, '#d8c29a');
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, lw, lh);

    // Subtle organic cotton fiber speckles & warm foxing spots
    let seed = variant === 'elevation' ? 101 : variant === 'notes' ? 202 : 303;
    const rng = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 650; i++) {
      ctx.fillStyle = rng() > 0.5 ? 'rgba(96, 66, 36, 0.05)' : 'rgba(255, 246, 224, 0.09)';
      ctx.fillRect(rng() * lw, rng() * lh, 1 + rng() * 2.5, 1);
    }
    for (let i = 0; i < 8; i++) {
      const fx = rng() * lw;
      const fy = rng() * lh;
      const fg = ctx.createRadialGradient(fx, fy, 1, fx, fy, 14 + rng() * 18);
      fg.addColorStop(0, 'rgba(138, 92, 46, 0.09)');
      fg.addColorStop(1, 'rgba(138, 92, 46, 0)');
      ctx.fillStyle = fg;
      ctx.fillRect(fx - 32, fy - 32, 64, 64);
    }

    // Architectural drafting graph grid
    ctx.strokeStyle = 'rgba(54, 72, 86, 0.13)';
    ctx.lineWidth = 0.7;
    for (let x = 16; x < lw; x += 16) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, lh);
      ctx.stroke();
    }
    for (let y = 16; y < lh; y += 16) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(lw, y);
      ctx.stroke();
    }
    // Soft darkened curled-edge vignette
    const ev = ctx.createRadialGradient(lw * 0.5, lh * 0.45, 90, lw * 0.5, lh * 0.5, 250);
    ev.addColorStop(0, 'rgba(0,0,0,0)');
    ev.addColorStop(1, 'rgba(64, 42, 22, 0.22)');
    ctx.fillStyle = ev;
    ctx.fillRect(0, 0, lw, lh);
    ctx.strokeStyle = 'rgba(68, 46, 26, 0.28)';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(2, 2, lw - 4, lh - 4);

    if (variant === 'elevation') {
      // Proper drafted timber cabin cross-section blueprint (rafters, notched logs, stone plinth, mullions, ticks!)
      ctx.strokeStyle = 'rgba(42, 34, 28, 0.45)';
      ctx.lineWidth = 0.9;
      ctx.strokeRect(14, 14, lw - 28, lh - 28);

      // Ground line & stone foundation hatching
      ctx.strokeStyle = '#1f1914';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(30, 198);
      ctx.lineTo(370, 198);
      ctx.stroke();
      ctx.fillStyle = 'rgba(72, 62, 52, 0.22)';
      ctx.fillRect(92, 182, 212, 16);
      ctx.strokeStyle = '#2d241d';
      ctx.lineWidth = 1.1;
      for (let hx = 96; hx < 300; hx += 12) {
        ctx.beginPath();
        ctx.moveTo(hx, 182);
        ctx.lineTo(hx + 8, 198);
        ctx.stroke();
      }
      // Stone chimney stack right-rear
      ctx.strokeStyle = '#332920';
      ctx.lineWidth = 1.3;
      ctx.strokeRect(262, 42, 24, 58);

      // Porch overhang & deck (left side!)
      ctx.strokeStyle = '#221a14';
      ctx.lineWidth = 1.8;
      ctx.strokeRect(46, 174, 48, 8);
      ctx.beginPath();
      ctx.moveTo(48, 174);
      ctx.lineTo(48, 118);
      ctx.lineTo(94, 96);
      ctx.stroke();
      // Porch steps
      for (let st = 0; st < 3; st++) {
        ctx.strokeRect(32 + st * 4, 182 + st * 5.5, 16, 5.5);
      }

      // Main cabin log courses & roof truss triangle
      ctx.fillStyle = 'rgba(128, 84, 44, 0.08)';
      ctx.fillRect(94, 102, 208, 80);
      ctx.strokeStyle = '#1b1612';
      ctx.lineWidth = 2.0;
      ctx.strokeRect(94, 102, 208, 80);
      ctx.strokeStyle = 'rgba(42, 30, 20, 0.34)';
      ctx.lineWidth = 0.85;
      for (let ly = 112; ly < 180; ly += 9.5) {
        ctx.beginPath();
        ctx.moveTo(94, ly);
        ctx.lineTo(302, ly);
        ctx.stroke();
      }
      // Pitched roof rafters & ridge truss
      ctx.strokeStyle = '#1b1612';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(74, 108);
      ctx.lineTo(198, 42);
      ctx.lineTo(322, 108);
      ctx.stroke();
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(198, 42);
      ctx.lineTo(198, 102);
      ctx.moveTo(198, 72);
      ctx.lineTo(142, 102);
      ctx.moveTo(198, 72);
      ctx.lineTo(254, 102);
      ctx.stroke();

      // Recessed attic window + 3 front windows with mullions in warm rust architectural ink
      const drawWin = (wx: number, wy: number, ww: number, wh: number) => {
        ctx.fillStyle = 'rgba(196, 126, 56, 0.20)';
        ctx.fillRect(wx, wy, ww, wh);
        ctx.strokeStyle = '#9e4b22';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(wx, wy, ww, wh);
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(wx + ww * 0.5, wy);
        ctx.lineTo(wx + ww * 0.5, wy + wh * 0.68);
        ctx.moveTo(wx, wy + wh * 0.68);
        ctx.lineTo(wx + ww, wy + wh * 0.68);
        ctx.stroke();
      };
      drawWin(186, 66, 24, 26);
      drawWin(118, 124, 34, 42);
      drawWin(181, 124, 34, 42);
      drawWin(244, 124, 34, 42);

      // Architectural dimension ticks & title block
      ctx.strokeStyle = '#9e4b22';
      ctx.fillStyle = '#6c3416';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(94, 212);
      ctx.lineTo(302, 212);
      ctx.moveTo(94, 207);
      ctx.lineTo(94, 217);
      ctx.moveTo(302, 207);
      ctx.lineTo(302, 217);
      ctx.stroke();
      ctx.font = '700 10.5px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('9.2 m SPAN  ·  SECTION A–A', 198, 226);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#241c15';
      ctx.font = '700 11.5px monospace';
      ctx.fillText('FIG. 01 · TIMBER ELEVATION', 24, 32);
      ctx.fillStyle = '#6c3416';
      ctx.font = '600 9.5px monospace';
      ctx.fillText('SCALE 1:50', 318, 32);
    } else if (variant === 'notes') {
      ctx.strokeStyle = 'rgba(42, 34, 28, 0.32)';
      ctx.lineWidth = 0.9;
      ctx.strokeRect(14, 14, lw - 28, lh - 28);
      ctx.fillStyle = '#1c1510';
      ctx.font = '700 22px Georgia, serif';
      ctx.fillText('05 / Workflow', 28, 52);
      ctx.strokeStyle = '#9e4b22';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(28, 64);
      ctx.lineTo(368, 64);
      ctx.stroke();

      const steps = [
        ['I.', 'SCOPE & SCHEMA', 'Define data flow & edge cases first'],
        ['II.', 'BUILD THIN SLICE', 'Typed APIs, real assets, clean UI'],
        ['III.', 'VERIFY & SHIP', 'Inspect live renders, tests & perf'],
      ];
      steps.forEach(([num, head, desc], i) => {
        const sy = 104 + i * 48;
        ctx.fillStyle = '#9e4b22';
        ctx.font = '700 17px Georgia, serif';
        ctx.fillText(num!, 28, sy);
        ctx.fillStyle = '#1a140f';
        ctx.font = '700 15.5px monospace';
        ctx.fillText(head!, 64, sy);
        ctx.fillStyle = '#5a3f28';
        ctx.font = '600 11.5px "Geist", "Segoe UI", system-ui, sans-serif';
        ctx.fillText(desc!, 64, sy + 18);
      });
    } else {
      ctx.strokeStyle = 'rgba(42, 34, 28, 0.32)';
      ctx.lineWidth = 0.9;
      ctx.strokeRect(14, 14, lw - 28, lh - 28);
      ctx.font = '700 23px Georgia, serif';
      ctx.fillStyle = '#17130f';
      ctx.fillText('Build Checklist', 28, 48);
      ctx.strokeStyle = '#9e4b22';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(28, 60);
      ctx.lineTo(372, 60);
      ctx.stroke();

      const items = [
        'Scope problem & clean schema',
        'Typed API + structured LLM pipeline',
        'Fast UI, edge cases & mobile pass',
        'Typecheck, unit tests & perf audit',
        'Live Vercel deploy & iteration',
      ];
      items.forEach((label, idx) => {
        const y = 94 + idx * 32;
        ctx.fillStyle = '#1b4730';
        ctx.fillRect(28, y - 12, 16, 16);
        ctx.strokeStyle = '#f2e6cf';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(31.5, y - 4);
        ctx.lineTo(35.5, y);
        ctx.lineTo(41, y - 8.5);
        ctx.stroke();
        ctx.fillStyle = '#191410';
        ctx.font = '700 13.8px "Geist", "Segoe UI", system-ui, sans-serif';
        ctx.fillText(label, 54, y + 1);
      });
    }
  });
}

function createCaptionPlateTexture(index: string, title: string, caption: string): CanvasTexture {
  return makeCanvasTexture(1024, 224, (ctx, w, h) => {
    // Rich dark brushed walnut-bronze plaque backing with subtle horizontal grain
    const base = ctx.createLinearGradient(0, 0, 0, h);
    base.addColorStop(0, '#2a1d13');
    base.addColorStop(0.55, '#19120c');
    base.addColorStop(1, '#100b08');
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);

    for (let i = 0; i < 650; i++) {
      const gy = (i * 19) % h;
      const gx = (i * 173) % w;
      const gw = 90 + (i % 5) * 60;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(218, 174, 114, 0.045)' : 'rgba(6, 4, 2, 0.18)';
      ctx.fillRect(gx, gy, gw, 1.5);
    }

    // Subtle warm top-down light wash from the picture light mounted above the frame
    const lampWash = ctx.createRadialGradient(w * 0.5, -24, 24, w * 0.5, 42, w * 0.54);
    lampWash.addColorStop(0, 'rgba(255, 212, 146, 0.28)');
    lampWash.addColorStop(0.55, 'rgba(220, 152, 82, 0.08)');
    lampWash.addColorStop(1, 'rgba(0, 0, 0, 0.24)');
    ctx.fillStyle = lampWash;
    ctx.fillRect(0, 0, w, h);

    // Double incised antique-brass border rules
    ctx.strokeStyle = '#c8954c';
    ctx.lineWidth = 4;
    ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.strokeStyle = 'rgba(224, 178, 108, 0.42)';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(18, 18, w - 36, h - 36);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // Subtle incised text shadow for tactile carved-plaque depth
    ctx.fillStyle = 'rgba(0, 0, 0, 0.65)';
    ctx.font = '700 48px "Geist", "Segoe UI", system-ui, sans-serif';
    ctx.fillText(`${index} · ${title.toUpperCase()}`, w * 0.5 + 2, 80, w - 76);
    ctx.fillStyle = '#fbf4e8';
    ctx.fillText(`${index} · ${title.toUpperCase()}`, w * 0.5, 78, w - 76);

    ctx.fillStyle = '#ecd0a0';
    ctx.font = '600 28px "Geist", "Segoe UI", system-ui, sans-serif';
    ctx.fillText(caption, w * 0.5, 150, w - 76);
  });
}

function createRagMatTexture(): CanvasTexture {
  return makeCanvasTexture(512, 512, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#efe3ce');
    g.addColorStop(0.55, '#dfd0b6');
    g.addColorStop(1, '#c8b698');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    // Archival cotton-rag paper fibers & foxing flecks
    for (let i = 0; i < 4200; i++) {
      const px = (i * 997) % w;
      const py = (i * 1721) % h;
      ctx.fillStyle =
        i % 3 === 0
          ? 'rgba(110, 86, 58, 0.08)'
          : i % 3 === 1
            ? 'rgba(255, 250, 238, 0.14)'
            : 'rgba(84, 62, 38, 0.05)';
      ctx.fillRect(px, py, 2 + (i % 3), 1.5);
    }
    // Inner bevel light-edge vignette
    ctx.strokeStyle = 'rgba(255, 248, 232, 0.45)';
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, w - 8, h - 8);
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

    // Multiply subtle warm 2700K lamp falloff matching Cycles baked desk lighting (left edge closer to lamp)
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    const lampFalloff = ctx.createRadialGradient(-28, 120, 40, 120, 260, 460);
    lampFalloff.addColorStop(0, '#fff0d6');
    lampFalloff.addColorStop(0.45, '#e2bd96');
    lampFalloff.addColorStop(1, '#987c65');
    ctx.fillStyle = lampFalloff;
    ctx.fillRect(0, 0, 384, 512);
    ctx.restore();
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

    // Multiply soft warm 2700K lamp falloff matching Cycles baked desk pool (top-left bright -> lower-right warm shade)
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    const jFalloff = ctx.createRadialGradient(290, 95, 65, 360, 210, 560);
    jFalloff.addColorStop(0, '#fff7e6');
    jFalloff.addColorStop(0.55, '#eccba2');
    jFalloff.addColorStop(1, '#c39c76');
    ctx.fillStyle = jFalloff;
    ctx.fillRect(0, 0, lw, lh);
    ctx.restore();
  });
}

/** Normalizes & merges multiple static geometries into a single draw call (disposes source parts). */
function mergePartGeometries(parts: BufferGeometry[]): BufferGeometry | null {
  const norm = parts.map((g) => {
    const out = g.index ? g.toNonIndexed() : g;
    if (out !== g) g.dispose();
    if (!out.getAttribute('normal')) out.computeVertexNormals();
    return out;
  });
  const merged = mergeGeometries(norm, false);
  for (const g of norm) g.dispose();
  return merged;
}

/** Multi-step beveled walnut & brass wall frame that catches warm sconce specular highlights (2 draw calls total!). */
function createBeveledPictureFrame(
  innerW: number,
  innerH: number,
  walnutMat: MeshStandardMaterial,
  disposableMaterials: Array<MeshStandardMaterial | MeshBasicMaterial | ShaderMaterial | SpriteMaterial>,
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

  const walnutParts: BufferGeometry[] = [];
  const brassParts: BufferGeometry[] = [];

  const pushBox = (target: BufferGeometry[], bw: number, bh: number, bd: number, x: number, y: number, z: number) => {
    const g = new BoxGeometry(bw, bh, bd);
    g.translate(x, y, z);
    target.push(g);
  };

  // Back recessed shadow-box panel
  pushBox(walnutParts, innerW + 0.17, innerH + 0.17, 0.024, 0, 0, 0.012);

  const pushRailSet = (
    target: BufferGeometry[],
    w: number,
    h: number,
    railThick: number,
    depth: number,
    zCenter: number
  ) => {
    const outerW = w + railThick * 2;
    pushBox(target, outerW, railThick, depth, 0, h / 2 + railThick / 2, zCenter);
    pushBox(target, outerW, railThick, depth, 0, -h / 2 - railThick / 2, zCenter);
    pushBox(target, railThick, h, depth, -w / 2 - railThick / 2, 0, zCenter);
    pushBox(target, railThick, h, depth, w / 2 + railThick / 2, 0, zCenter);
  };

  // Outer deep beveled grained-walnut molding -> stepped mid cove -> antique gilded brass inner rabbet lip
  pushRailSet(walnutParts, innerW + 0.082, innerH + 0.082, 0.056, 0.072, 0.044);
  pushRailSet(walnutParts, innerW + 0.036, innerH + 0.036, 0.026, 0.084, 0.048);
  pushRailSet(brassParts, innerW - 0.002, innerH - 0.002, 0.018, 0.090, 0.051);
  // 4 subtle antique-brass corner rosette pins merged cleanly into brassParts
  const rx = (innerW + 0.135) * 0.5;
  const ry = (innerH + 0.135) * 0.5;
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const rg = new CylinderGeometry(0.011, 0.013, 0.01, 10);
      rg.rotateX(Math.PI / 2);
      rg.translate(sx * rx, sy * ry, 0.083);
      brassParts.push(rg);
    }
  }

  const wGeo = mergePartGeometries(walnutParts);
  if (wGeo) frame.add(new Mesh(wGeo, walnutMat));
  const bGeo = mergePartGeometries(brassParts);
  if (bGeo) frame.add(new Mesh(bGeo, brassMat));
  return { group: frame, brassMat };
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
  const disposableMaterials: Array<MeshStandardMaterial | MeshBasicMaterial | ShaderMaterial | SpriteMaterial> = [];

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
  // Real wood-grain oiled-walnut PBR molding for all museum frames, signboards & plaque trays
  const frameWoodMat = new MeshStandardMaterial({
    color: '#5a3d28',
    roughness: 0.46,
    metalness: 0.06,
    envMapIntensity: 1.18,
    normalScale: new Vector2(1.5, 1.5),
  });
  void wallPbr.ready.then(() => {
    if (wallPbr.material.map) {
      const fm = wallPbr.material.map.clone();
      fm.repeat.set(1.6, 1.6);
      fm.needsUpdate = true;
      frameWoodMat.map = fm;
      disposableTextures.push(fm);
    }
    if (wallPbr.material.normalMap) {
      const fn = wallPbr.material.normalMap.clone();
      fn.repeat.set(1.6, 1.6);
      fn.needsUpdate = true;
      frameWoodMat.normalMap = fn;
      disposableTextures.push(fn);
    }
    if (wallPbr.material.roughnessMap) {
      const fr = wallPbr.material.roughnessMap.clone();
      fr.repeat.set(1.6, 1.6);
      fr.needsUpdate = true;
      frameWoodMat.roughnessMap = fr;
      disposableTextures.push(fr);
    }
    frameWoodMat.needsUpdate = true;
  });
  disposableMaterials.push(frameWoodMat);
  const brassMat = new MeshStandardMaterial({ color: '#cf9b52', roughness: 0.3, metalness: 0.88 });
  const ironMat = new MeshStandardMaterial({ color: '#1b1d20', roughness: 0.42, metalness: 0.82 });
  const lacquerMat = new MeshStandardMaterial({ color: '#261412', roughness: 0.25, metalness: 0.15 });
  const creamPageMat = new MeshStandardMaterial({ color: '#ebe0cb', roughness: 0.88, metalness: 0.0 });
  const logEndMat = new MeshStandardMaterial({ color: '#3a2a1c', roughness: 0.98 });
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
  // Grouped inside legacyShellGroup so room_shell_uv1.glb swaps in cleanly with zero duplicate geometry.
  const legacyShellGroup = new Group();
  legacyShellGroup.name = 'legacy-room-shell';
  group.add(legacyShellGroup);

  const floorGeo = new PlaneGeometry(roomW, roomD);
  floorGeo.rotateX(-Math.PI / 2);
  ensureAoUv(floorGeo);
  const floorMesh = new Mesh(floorGeo, floorPbr.material);
  floorMesh.receiveShadow = false;
  legacyShellGroup.add(floorMesh);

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
  rugMesh.receiveShadow = false;
  legacyShellGroup.add(rugMesh);

  // Baseboards & low timber wainscoting rail (y = 0.88) along all walls
  const addWainscotSpan = (x: number, z: number, len: number, rotY: number) => {
    const span = new Group();
    span.position.set(x, 0, z);
    span.rotation.y = rotY;
    addBox(len, 0.14, 0.055, 0, 0.07, 0, darkTrimMat, span);
    addBox(len, 0.72, 0.032, 0, 0.5, -0.008, wainscotMat, span);
    addBox(len, 0.055, 0.068, 0, 0.88, 0.006, walnutMat, span);
    legacyShellGroup.add(span);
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
  addBox(0.14, wallH, roomD, -roomW / 2, wallH / 2, 0, wallPbr.material, legacyShellGroup);
  // South wall (solid behind Gallery & entry door)
  addBox(roomW, wallH, 0.14, 0, wallH / 2, roomD / 2, wallPbr.material, legacyShellGroup);

  // North wall (split around North-East window: x in [3.15, 4.25], y in [0.90, 2.55])
  addBox(7.75, wallH, 0.14, -0.725, wallH / 2, -roomD / 2, wallPbr.material, legacyShellGroup);
  addBox(0.35, wallH, 0.14, 4.425, wallH / 2, -roomD / 2, wallPbr.material, legacyShellGroup);
  addBox(1.1, 0.9, 0.14, 3.7, 0.45, -roomD / 2, wallPbr.material, legacyShellGroup);
  addBox(1.1, 0.55, 0.14, 3.7, 2.825, -roomD / 2, wallPbr.material, legacyShellGroup);

  // East wall (split around East Study Desk window: z in [-0.85, +1.45], y in [0.85, 2.70])
  addBox(0.14, wallH, 3.05, roomW / 2, wallH / 2, -2.375, wallPbr.material, legacyShellGroup);
  addBox(0.14, wallH, 2.45, roomW / 2, wallH / 2, 2.675, wallPbr.material, legacyShellGroup);
  addBox(0.14, 0.85, 2.3, roomW / 2, 0.425, 0.3, wallPbr.material, legacyShellGroup);
  addBox(0.14, 0.4, 2.3, roomW / 2, 2.9, 0.3, wallPbr.material, legacyShellGroup);

  // Built-in Open Stone Hearth Fireplace recessed into rock_wall_02 chimney breast (West wall, z = -0.55)
  const sootMat = new MeshStandardMaterial({ color: '#110d0a', roughness: 0.98, metalness: 0.0 });
  disposableMaterials.push(sootMat);

  // Raised stone hearth slab
  addBox(1.3, 0.16, 2.34, -3.91, 0.08, -0.55, stonePbr.material, legacyShellGroup, false);
  addBox(1.34, 0.04, 2.38, -3.9, 0.15, -0.55, stonePbr.material, legacyShellGroup);
  // Stone back wall + left/right flanking jamb piers framing the recessed firebox (z in [-1.04, -0.06], y in [0.16, 0.96])
  addBox(0.16, 0.88, 1.94, -4.52, 0.58, -0.55, stonePbr.material, legacyShellGroup, false);
  addBox(0.84, 0.88, 0.48, -4.14, 0.58, -1.28, stonePbr.material, legacyShellGroup, false);
  addBox(0.84, 0.88, 0.48, -4.14, 0.58, 0.18, stonePbr.material, legacyShellGroup, false);
  // Upper stone chimney breast rising cleanly to vaulted ridge
  addBox(0.8, ridgeH - 1.0, 1.86, -4.16, 1.0 + (ridgeH - 1.0) / 2, -0.55, stonePbr.material, legacyShellGroup, false);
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
  archMesh.castShadow = false;
  archMesh.receiveShadow = false;
  legacyShellGroup.add(archMesh);
  // Dark soot-lined recessed firebox walls & floor
  addBox(0.05, 0.8, 0.98, -4.42, 0.56, -0.55, sootMat, legacyShellGroup);
  addBox(0.7, 0.8, 0.05, -4.08, 0.56, -1.03, sootMat, legacyShellGroup);
  addBox(0.7, 0.8, 0.05, -4.08, 0.56, -0.07, sootMat, legacyShellGroup);
  addBox(0.7, 0.04, 0.98, -4.08, 0.18, -0.55, sootMat, legacyShellGroup);
  addBox(0.7, 0.06, 0.98, -4.08, 0.93, -0.55, sootMat, legacyShellGroup);

  // Heavy weathered-timber mantelpiece + 2 corbel brackets (topY = 1.30)
  const mantelTopY = 1.3;
  addBox(0.38, 0.12, 2.18, -3.66, mantelTopY - 0.06, -0.55, walnutMat, legacyShellGroup, false);
  addBox(0.28, 0.14, 0.14, -3.68, mantelTopY - 0.18, -1.26, darkTrimMat, legacyShellGroup);
  addBox(0.28, 0.14, 0.14, -3.68, mantelTopY - 0.18, 0.16, darkTrimMat, legacyShellGroup);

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
      wallPbr.material,
      legacyShellGroup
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
    legacyShellGroup.add(m);
  };
  makeGableEnd(-roomD / 2 + 0.05);
  makeGableEnd(roomD / 2 - 0.05);

  // Ridge beam + 5 exposed timber trusses along Z
  addBox(0.22, 0.24, roomD + 0.08, 0, ridgeH - 0.1, 0, beamPbr.material, legacyShellGroup);
  for (const tz of [-3.1, -1.55, 0.0, 1.55, 3.1]) {
    addBox(roomW - 0.08, 0.18, 0.18, 0, 3.06, tz, beamPbr.material, legacyShellGroup);
    addBox(0.16, roofRise - 0.08, 0.16, 0, 3.06 + roofRise / 2, tz, beamPbr.material, legacyShellGroup);
    for (const side of [-1, 1]) {
      const r = addBox(
        slopeLen - 0.08,
        0.15,
        0.15,
        side * Math.cos(slopeAngle) * ((slopeLen - 0.08) / 2),
        ridgeH - Math.sin(slopeAngle) * ((slopeLen - 0.08) / 2) - 0.06,
        tz,
        beamPbr.material,
        legacyShellGroup
      );
      r.rotation.z = -side * slopeAngle;
    }
  }

  // Chandelier removed (2K Cycles GI bake owns room overhead lighting; keeps <= 3 interior PointLights)

  // ── 4. Detailed 13-Tier Douglas-Fir Silhouettes Outside Windows (distributed across both left & right panes!) ─
  const firFoliageGeo = buildDroopingConiferFoliageGeometry();
  const firTrunkGeo = new CylinderGeometry(0.11, 0.38, 24, 8);
  // Extend trunk roots deep below the window sill line so steep 46° desk views never expose floating trunk bases
  firTrunkGeo.translate(0, 2.5, 0);

  // 10 detailed Douglas-fir silhouettes evenly spanning left & right panes of East & North windows
  const windowFirSpecs: Array<[number, number, number, number, number]> = [
    // East Study Desk window view (x = +4.6 looking +X, balanced across left -Z & right +Z panes)
    [15.4, -4.6, -4.6, 1.12, 0.4],
    [17.8, -1.9, -4.9, 1.18, 1.4],
    [19.2, 0.4, -5.0, 1.24, 2.1],
    [16.6, 2.9, -4.7, 1.16, 3.2],
    [18.8, 5.4, -4.9, 1.28, 4.7],
    [14.8, 7.6, -4.6, 1.1, 5.4],
    // North-East corner window view (z = -3.9 looking -Z — covers both left & right panes!)
    [2.1, -15.6, -4.6, 1.16, 2.4],
    [4.6, -18.2, -4.8, 1.08, 1.1],
    [6.3, -16.4, -4.9, 1.22, 5.1],
    [8.0, -14.8, -4.6, 1.12, 3.7],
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

  // Unified wide curved cylindrical midnight-sky backdrop (225° arc, BackSide) completely sealing all 4 desk panes
  // and the NE corner window from every interior EXPLORE camera angle (zero vertical split seam!).
  const deskSkyMat = new ShaderMaterial({
    precision: 'highp',
    fog: false,
    depthWrite: true,
    side: BackSide,
    uniforms: {
      uHorizon: { value: new Color('#111c2c') },
      uZenith: { value: new Color('#050a14') },
      uTime: { value: 0 },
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
      uniform vec3 uHorizon;
      uniform vec3 uZenith;
      uniform float uTime;
      varying vec2 vUv;
      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0, a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * vnoise(p);
          p *= 2.06;
          a *= 0.49;
        }
        return v;
      }
      void main() {
        float h = smoothstep(0.10, 0.86, vUv.y);
        vec3 col = mix(uHorizon, uZenith, h);

        // Deep midnight atmospheric sky glow under AgX (linear HDR — matches ref_08s stormy night!)
        float skyGlow = exp(-pow((vUv.x - 0.52) * 3.0, 2.0) - pow((vUv.y - 0.56) * 3.2, 2.0));
        col += vec3(0.028, 0.048, 0.082) * skyGlow;

        // Crisp circular pinpoint stars peeking through dark cloud breaks
        vec2 grid = floor(vUv * vec2(170.0, 76.0));
        vec2 f = fract(vUv * vec2(170.0, 76.0)) - 0.5;
        float rnd = hash21(grid);
        if (rnd > 0.991 && vUv.y > 0.32) {
          float star = smoothstep(0.18, 0.03, length(f)) * smoothstep(0.32, 0.54, vUv.y);
          col += vec3(0.55, 0.68, 0.90) * star * (0.35 + 0.45 * fract(rnd * 97.3));
        }

        // Dramatic billowing midnight storm clouds (linear values calibrated for AgX: dark bellies + silver rims!)
        vec2 cUv = vUv * vec2(11.5, 5.4);
        float c1 = fbm(cUv + vec2(uTime * 0.004, 0.15));
        float c2 = fbm(cUv * 2.15 - vec2(uTime * 0.0025, 1.8));
        float cloud = smoothstep(0.32, 0.78, c1 * 0.68 + c2 * 0.32);
        float rimLit = pow(smoothstep(0.26, 0.72, c1) * (1.0 - smoothstep(0.52, 0.86, c2)), 1.15);
        vec3 cloudBelly = vec3(0.005, 0.010, 0.020);
        vec3 cloudSilver = mix(vec3(0.038, 0.062, 0.098), vec3(0.095, 0.135, 0.195), skyGlow);
        vec3 cloudCol = mix(cloudBelly, cloudSilver, clamp(rimLit * 0.95 + skyGlow * 0.25, 0.0, 1.0));
        col = mix(col, cloudCol, cloud * 0.90 * smoothstep(0.04, 0.28, vUv.y));

        // Low misty valley horizon fog smoothing pine bases
        float lowMist = smoothstep(0.46, 0.10, vUv.y);
        col = mix(col, vec3(0.018, 0.032, 0.052), lowMist * 0.55);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  disposableMaterials.push(deskSkyMat);
  // theta = 0 -> +Z (South), pi/2 -> +X (East Desk window), pi -> -Z (North window); 225° arc seals SE..E..N..NW!
  const deskSkyGeo = new CylinderGeometry(20.5, 20.5, 26, 48, 1, true, Math.PI * 0.05, Math.PI * 1.25);
  const deskSkyBackdrop = new Mesh(deskSkyGeo, deskSkyMat);
  deskSkyBackdrop.name = 'desk-curved-sky-backdrop';
  deskSkyBackdrop.position.set(2.2, 3.2, 0.3);
  group.add(deskSkyBackdrop);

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

  // Static 128x128 CubeCamera reflection probe (frosted glass reflection + interior LightProbe bounce; 0 per-frame cost!)
  const probeRT = new WebGLCubeRenderTarget(128, {
    type: HalfFloatType,
    format: RGBAFormat,
    generateMipmaps: true,
    minFilter: LinearMipmapLinearFilter,
    magFilter: LinearFilter,
  });
  const cubeCamera = new CubeCamera(0.2, 24, probeRT);
  cubeCamera.position.set(3.45, 1.72, 0.3);
  let probeCaptured = false;

  // Restrained interior bounce fill so ~70% smoky espresso shadows hold together as ONE room
  const interiorHemiLight = new HemisphereLight(0x46586e, 0x332215, 0.11);
  interiorHemiLight.castShadow = false;
  group.add(interiorHemiLight);

  const interiorLightProbe = new LightProbe();
  interiorLightProbe.intensity = 0.48;
  group.add(interiorLightProbe);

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
      uInteriorReflStrength: { value: 0.24 },
      uFrostWidth: { value: 0.05 },
      uFrostOpacity: { value: 0.045 },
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

  // ── 5. Interactive Zone A: Craft Wall Studio Gallery (03 · WORK, North Wall z = -3.84) ─
  const texLoader = new TextureLoader();
  const craftXs = [-2.16, -0.72, 0.72, 2.16];
  const craftReady: Array<() => Promise<void>> = [];
  const craftTextures: Texture[] = [];
  const CRAFT_PLANE_W = 1.08;
  const CRAFT_PLANE_H = 0.75;
  const CRAFT_PLANE_ASPECT = CRAFT_PLANE_W / CRAFT_PLANE_H;
  const CRAFT_CAPTIONS: Record<string, string> = {
    vaaniledger: 'Voice-first multilingual expense ledger · Groq · Supabase',
    preroll: 'AI film pre-production doc generator · Next.js · Structured LLMs',
    velora: 'Ritual-driven AI movie discovery · Vercel · Curated UX',
    agriflow: 'Agricultural market intelligence · Twilio · Supabase · Vercel',
  };
  const ragMatTex = createRagMatTexture();
  ragMatTex.anisotropy = Math.min(maxAnisotropy, 16);
  disposableTextures.push(ragMatTex);
  const galleryMatBoardMat = new MeshStandardMaterial({
    color: '#1b1714',
    map: ragMatTex,
    roughness: 0.94,
    metalness: 0.0,
  });
  const pictureLightBarMat = new MeshStandardMaterial({
    color: '#b08b4e',
    roughness: 0.28,
    metalness: 0.9,
    envMapIntensity: 1.35,
  });
  const pictureLightBulbMat = new MeshBasicMaterial({
    color: new Color(2.85, 2.05, 1.22),
  });
  disposableMaterials.push(galleryMatBoardMat, pictureLightBarMat, pictureLightBulbMat);

  for (let i = 0; i < Math.min(config.projects.length, 4); i++) {
    const project = config.projects[i]!;
    const fx = craftXs[i]!;
    const frameGroup = new Group();
    // Proud off the log wall for genuine shadow-box depth & real cast shadows from Cycles Craft_PicLight_*
    frameGroup.position.set(fx, 2.08, -3.81);
    frameGroup.name = `craft-frame-${project.id}`;

    // Multi-step beveled grained walnut & gilded brass wall frame + deep rabbet molding + dark museum mat
    const craftFrame = createBeveledPictureFrame(
      CRAFT_PLANE_W + 0.08,
      CRAFT_PLANE_H + 0.08,
      frameWoodMat,
      disposableMaterials,
      0.082
    );
    const rimMat = craftFrame.brassMat;
    frameGroup.add(craftFrame.group);

    // Recessed backing lip so angled views read real frame rabbet thickness instead of flat pasted screens
    const rabbetShadow = new Mesh(
      new BoxGeometry(CRAFT_PLANE_W + 0.14, CRAFT_PLANE_H + 0.14, 0.055),
      darkTrimMat
    );
    rabbetShadow.position.set(0, 0, -0.012);
    frameGroup.add(rabbetShadow);

    const matBoard = new Mesh(
      new PlaneGeometry(CRAFT_PLANE_W + 0.075, CRAFT_PLANE_H + 0.075),
      galleryMatBoardMat
    );
    matBoard.position.set(0, 0, 0.042);
    frameGroup.add(matBoard);

    // Museum-calibrated luminance so hearth fire remains the brightest anchor in the cabin
    const targetEmissive = project.id === 'preroll' ? 0.64 : 0.44;
    const artMat = new MeshStandardMaterial({
      color: new Color(0x3a3a3a),
      emissive: new Color(0xf2e7d5),
      emissiveIntensity: targetEmissive,
      roughness: 0.42,
      metalness: 0.04,
      toneMapped: true,
    });
    disposableMaterials.push(artMat);
    const artPlane = new Mesh(new PlaneGeometry(CRAFT_PLANE_W, CRAFT_PLANE_H), artMat);
    artPlane.position.set(0, 0, 0.052);
    frameGroup.add(artPlane);

    // Slim aged-brass gallery picture-light bar above frame (y = 2.58 world -> +0.50 local)
    const picLightGrp = new Group();
    picLightGrp.position.set(0, 0.50, 0.14);
    const armL = new Mesh(new BoxGeometry(0.018, 0.018, 0.14), pictureLightBarMat);
    armL.position.set(-0.14, 0, -0.06);
    const armR = new Mesh(new BoxGeometry(0.018, 0.018, 0.14), pictureLightBarMat);
    armR.position.set(0.14, 0, -0.06);
    const barTube = new Mesh(new CylinderGeometry(0.015, 0.015, 0.46, 12), pictureLightBarMat);
    barTube.rotation.z = Math.PI / 2;
    barTube.position.set(0, 0, 0.01);
    const bulbRod = new Mesh(new CylinderGeometry(0.011, 0.011, 0.38, 10), pictureLightBulbMat);
    bulbRod.rotation.z = Math.PI / 2;
    bulbRod.position.set(0, -0.011, 0.014);
    picLightGrp.add(armL, armR, barTube, bulbRod);
    frameGroup.add(picLightGrp);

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
            artMat.emissiveMap = t;
            artMat.color.setHex(0x3a3a3a);
            artMat.emissive.setHex(0xf2e7d5);
            artMat.emissiveIntensity = targetEmissive;
            artMat.needsUpdate = true;
            resolve();
          },
          undefined,
          () => resolve()
        );
      });
    craftReady.push(loadCraftTexture);

    const captionText = CRAFT_CAPTIONS[project.id] ?? `${project.subtitle} · ${project.stack.slice(0, 2).join(' · ')}`;
    const plaqueTex = createCaptionPlateTexture(project.index, project.title, captionText);
    plaqueTex.anisotropy = Math.min(maxAnisotropy, 16);
    disposableTextures.push(plaqueTex);
    const plaqueMat = new MeshStandardMaterial({
      map: plaqueTex,
      emissive: new Color(0xf4dcba),
      emissiveMap: plaqueTex,
      emissiveIntensity: 0.32,
      roughness: 0.52,
      metalness: 0.14,
    });
    disposableMaterials.push(plaqueMat);
    // 3D beveled walnut backing tray + merged slim brass rim & 4 corner rosette rivets
    const plaqueGrp = new Group();
    plaqueGrp.position.set(0, -0.655, 0.036);
    const pTray = new Mesh(new BoxGeometry(1.19, 0.30, 0.036), frameWoodMat);
    const pBrassParts: BufferGeometry[] = [];
    const pBzl = new BoxGeometry(1.148, 0.268, 0.012);
    pBzl.translate(0, 0, 0.015);
    pBrassParts.push(pBzl);
    for (const rsx of [-1, 1]) {
      for (const rsy of [-1, 1]) {
        const rg = new CylinderGeometry(0.008, 0.009, 0.01, 8);
        rg.rotateX(Math.PI / 2);
        rg.translate(rsx * 0.562, rsy * 0.122, 0.021);
        pBrassParts.push(rg);
      }
    }
    const pBrassMerged = mergePartGeometries(pBrassParts);
    const plaque = new Mesh(new PlaneGeometry(1.12, 0.245), plaqueMat);
    plaque.position.z = 0.023;
    plaqueGrp.add(pTray, plaque);
    if (pBrassMerged) plaqueGrp.add(new Mesh(pBrassMerged, pictureLightBarMat));
    frameGroup.add(plaqueGrp);

    group.add(frameGroup);
    interactables.push({
      mesh: artPlane,
      payload: { kind: 'project', project, label: `${project.index} · ${project.title}` },
      setHover: (hovered) => {
        rimMat.emissiveIntensity = hovered ? 1.15 : 0.06;
      },
    });
  }

  // 03 Craft Wall lighting is fully baked in Cycles (4x 2900K picture lights + credenza lamp)

  // Diegetic Sculpted Walnut + Satin-Brass Museum Signboards for 03 Craft Wall & 06 Gallery
  const addWallHeaderPlaque = (
    text: string,
    x: number,
    y: number,
    z: number,
    rotY: number,
    width: number,
    height: number
  ) => {
    const cv = document.createElement('canvas');
    cv.width = 1024;
    cv.height = 144;
    const ctx = cv.getContext('2d')!;
    const bg = ctx.createLinearGradient(0, 0, 0, 144);
    bg.addColorStop(0, '#2c1d12');
    bg.addColorStop(0.55, '#19110b');
    bg.addColorStop(1, '#100a07');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 1024, 144);
    for (let i = 0; i < 420; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(218, 174, 114, 0.05)' : 'rgba(6, 4, 2, 0.16)';
      ctx.fillRect((i * 197) % 1024, (i * 23) % 144, 120 + (i % 4) * 50, 1.5);
    }
    const wash = ctx.createRadialGradient(512, -14, 20, 512, 42, 490);
    wash.addColorStop(0, 'rgba(255, 214, 150, 0.28)');
    wash.addColorStop(0.58, 'rgba(216, 148, 78, 0.08)');
    wash.addColorStop(1, 'rgba(0, 0, 0, 0.22)');
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, 1024, 144);

    ctx.strokeStyle = '#c8954e';
    ctx.lineWidth = 4.5;
    ctx.strokeRect(10, 10, 1004, 124);
    ctx.strokeStyle = 'rgba(226, 180, 110, 0.40)';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(20, 20, 984, 104);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 40px "Geist Mono", "Segoe UI", monospace';
    ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
    ctx.fillText(text, 514, 76);
    ctx.fillStyle = '#fbf0dc';
    ctx.fillText(text, 512, 74);

    const tex = new CanvasTexture(cv);
    tex.colorSpace = SRGBColorSpace;
    tex.anisotropy = Math.min(maxAnisotropy, 16);
    disposableTextures.push(tex);
    const rimMat = new MeshStandardMaterial({
      color: '#a37b40',
      roughness: 0.32,
      metalness: 0.86,
      envMapIntensity: 1.25,
    });
    const faceMat = new MeshStandardMaterial({
      map: tex,
      emissive: new Color('#ffe7c6'),
      emissiveMap: tex,
      emissiveIntensity: 0.28,
      roughness: 0.58,
      metalness: 0.12,
    });
    disposableMaterials.push(rimMat, faceMat);
    const grp = new Group();
    grp.position.set(x, y, z);
    grp.rotation.y = rotY;
    // Deep grained walnut housing + merged stepped inner brass bezel & 4 corner brass rivets
    const housing = new Mesh(new BoxGeometry(width + 0.095, height + 0.075, 0.048), frameWoodMat);
    const hBrassParts: BufferGeometry[] = [];
    const hBzl = new BoxGeometry(width + 0.032, height + 0.028, 0.018);
    hBzl.translate(0, 0, 0.021);
    hBrassParts.push(hBzl);
    for (const rsx of [-1, 1]) {
      for (const rsy of [-1, 1]) {
        const rg = new CylinderGeometry(0.01, 0.011, 0.012, 8);
        rg.rotateX(Math.PI / 2);
        rg.translate(rsx * (width * 0.5 + 0.028), rsy * (height * 0.5 + 0.02), 0.026);
        hBrassParts.push(rg);
      }
    }
    const hBrassMerged = mergePartGeometries(hBrassParts);
    const face = new Mesh(new PlaneGeometry(width, height), faceMat);
    face.position.z = 0.032;
    grp.add(housing, face);
    if (hBrassMerged) grp.add(new Mesh(hBrassMerged, rimMat));
    group.add(grp);
  };
  // 03 Craft Wall header centered cleanly above frame picture lights (y=2.58) & clear of ceiling beam (y=3.06)
  addWallHeaderPlaque('SELECTED PROJECTS · SHIPPED WORK', 0.0, 2.86, -3.79, 0, 2.28, 0.18);
  // 06 Gallery header tucked neatly between frame picture lights (y=2.44) & recessed moon window sill (y=2.67)
  addWallHeaderPlaque('HACKATHONS & FIELD MOMENTS', -1.5, 2.55, 3.74, Math.PI, 2.02, 0.13);

  // Foreground Weathered Timber Studio Credenza / Bench beneath Craft Wall (ZERO fake additive light blobs!)
  // Waxed satin walnut catches Cycles Credenza_Lamp & floor bounce directly on real geometry.
  const credWalnutMat = new MeshStandardMaterial({
    color: '#4e3623',
    roughness: 0.44,
    metalness: 0.04,
    envMapIntensity: 0.92,
  });
  disposableMaterials.push(credWalnutMat);
  const credenza = new Group();
  credenza.name = 'craft-wall-credenza';
  credenza.position.set(0, 0, -3.52);
  const credW = 4.2;
  const credH = 0.62;
  const credD = 0.44;
  // Thick plank top + lower open shelf + dark iron apron + 4 pairs of sturdy legs (real oiled walnut wood grain!)
  addBox(credW, 0.055, credD, 0, credH - 0.0275, 0, frameWoodMat, credenza);
  addBox(credW - 0.24, 0.036, credD - 0.08, 0, 0.18, 0, frameWoodMat, credenza);
  for (const lx of [-1.96, -0.68, 0.68, 1.96]) {
    for (const lz of [-0.16, 0.16]) {
      addBox(0.062, credH - 0.04, 0.062, lx, (credH - 0.04) * 0.5, lz, frameWoodMat, credenza);
    }
    addBox(0.05, 0.045, credD - 0.1, lx, 0.18, 0, ironMat, credenza);
  }
  // Grounded stacked architectural books on left & center-right of credenza top
  const bookClothColors = ['#3c221b', '#23352f', '#3d3024', '#4a3520', '#242b36'];
  const bookPaperMat = new MeshStandardMaterial({
    color: '#d8c5a2',
    roughness: 0.88,
    envMapIntensity: 1.25,
    emissive: new Color('#362818'),
    emissiveIntensity: 0.22,
  });
  disposableMaterials.push(bookPaperMat);
  const addCredBookStack = (sx: number, sz: number, rotBase: number, count: number) => {
    // 2mm clearance above credenza top + 1mm between books; paper block inset >= 6mm on all sides (zero z-fighting!)
    let by = credH + 0.002;
    for (let i = 0; i < count; i++) {
      const bm = new MeshStandardMaterial({ color: bookClothColors[(i + (sx > 0 ? 2 : 0)) % bookClothColors.length], roughness: 0.84 });
      disposableMaterials.push(bm);
      const bw = 0.34 - i * 0.025;
      const bd = 0.25 - i * 0.015;
      const bh = 0.038 + (i % 2) * 0.01;
      const blk = new Group();
      blk.position.set(sx + (i % 2 === 0 ? 0.01 : -0.01), by + bh * 0.5, sz);
      blk.rotation.y = rotBase + (i - 1) * 0.12;
      addBox(bw, bh, bd, 0, 0, 0, bm, blk);
      addBox(bw - 0.016, bh - 0.012, bd - 0.016, 0, 0, 0, bookPaperMat, blk);
      credenza.add(blk);
      by += bh + 0.001;
    }
  };
  addCredBookStack(-1.42, 0.02, 0.14, 3);
  addCredBookStack(0.88, -0.01, -0.22, 2);

  // Primitive plastic cone lamp removed — real antique brass/glass vintage_oil_lamp.glb mounts here in Stage 2!

  // Credenza bounce PointLight removed (baked into 2K Cycles GI lightmap)

  group.add(credenza);

  // ── 6. Zone B: Study Desk (lighting baked in Cycles), Soft Steam Wisps, Curtains, Skills Corkboard & Dust Motes ──

  // Pleated dark-linen fabric curtains flanking East desk window (keeps night pines crisp in center)
  const curtainMat = new MeshStandardMaterial({
    color: '#4a3d34',
    roughness: 0.92,
    metalness: 0.02,
    side: DoubleSide,
  });
  disposableMaterials.push(curtainMat);
  const createPleatedCurtainGeo = (w: number, h: number): BufferGeometry => {
    const geo = new PlaneGeometry(w, h, 16, 4);
    const pos = geo.getAttribute('position') as BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const u = (pos.getX(i) + w * 0.5) / w;
      const v = (pos.getY(i) + h * 0.5) / h;
      const pleat = Math.sin(u * Math.PI * 8.0) * 0.036 * (0.45 + 0.55 * (1.0 - v));
      pos.setZ(i, pleat);
    }
    geo.computeVertexNormals();
    return geo;
  };
  const curtainGeo = createPleatedCurtainGeo(0.46, 1.92);
  const curtainL = new Mesh(curtainGeo, curtainMat);
  // Pull pleated linen curtains ~0.28m inward over left/right edges of window opening (z in [-0.85, +1.45])
  curtainL.position.set(4.43, 1.78, -0.68);
  curtainL.rotation.y = -Math.PI / 2;
  const curtainR = new Mesh(curtainGeo, curtainMat);
  curtainR.position.set(4.43, 1.78, 1.28);
  curtainR.rotation.y = -Math.PI / 2;
  const rodGeo = new CylinderGeometry(0.015, 0.015, 2.66, 10);
  rodGeo.rotateX(Math.PI / 2);
  const curtainRod = new Mesh(rodGeo, ironMat);
  curtainRod.position.set(4.41, 2.74, 0.3);
  group.add(curtainL, curtainR, curtainRod);

  // East-Wall Interactive Skills & Systems Corkboard (tactile warm cork grain, tilted pinned cards, brass pins)
  const createSkillsCorkboardTexture = (): CanvasTexture => {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 680;
    const ctx = c.getContext('2d')!;
    const baseGrad = ctx.createLinearGradient(0, 0, 1024, 680);
    baseGrad.addColorStop(0, '#724c2d');
    baseGrad.addColorStop(0.5, '#644023');
    baseGrad.addColorStop(1, '#52341b');
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, 1024, 680);
    // Rich multi-scale warm cork grain texture
    for (let i = 0; i < 6800; i++) {
      const rx = (i * 1973 + (i % 7) * 31) % 1024;
      const ry = (i * 3571 + (i % 5) * 47) % 680;
      const tone = i % 3;
      ctx.fillStyle =
        tone === 0
          ? 'rgba(24, 13, 6, 0.28)'
          : tone === 1
            ? 'rgba(218, 166, 104, 0.17)'
            : 'rgba(130, 82, 42, 0.22)';
      ctx.fillRect(rx, ry, 2 + (i % 4), 1.5 + (i % 3));
    }
    // Warm overhead brass picture-lamp falloff right across cork grain (matching ref_08s!)
    const lampGrad = ctx.createRadialGradient(512, -20, 40, 512, 160, 620);
    lampGrad.addColorStop(0, 'rgba(255, 212, 142, 0.30)');
    lampGrad.addColorStop(0.5, 'rgba(218, 148, 72, 0.10)');
    lampGrad.addColorStop(1, 'rgba(14, 8, 4, 0.38)');
    ctx.fillStyle = lampGrad;
    ctx.fillRect(0, 0, 1024, 680);

    const vig = ctx.createRadialGradient(512, 340, 150, 512, 340, 610);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(14, 8, 4, 0.44)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, 1024, 680);

    // Header label strip
    ctx.fillStyle = '#f6e4c4';
    ctx.font = '700 26px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('SKILLS & SYSTEMS  ·  CLICK TO INSPECT', 512, 46);

    const drawCard = (
      x: number,
      y: number,
      w: number,
      h: number,
      rotDeg: number,
      bg: string,
      title: string,
      lines: string[]
    ) => {
      ctx.save();
      ctx.translate(x + w * 0.5, y + h * 0.5);
      ctx.rotate((rotDeg * Math.PI) / 180);
      // Soft multi-pass drop shadow
      ctx.shadowColor = 'rgba(12, 6, 2, 0.52)';
      ctx.shadowBlur = 18;
      ctx.shadowOffsetX = 7;
      ctx.shadowOffsetY = 10;
      ctx.fillStyle = bg;
      ctx.fillRect(-w * 0.5, -h * 0.5, w, h);
      ctx.shadowColor = 'transparent';
      ctx.strokeStyle = 'rgba(65, 42, 22, 0.30)';
      ctx.lineWidth = 2;
      ctx.strokeRect(-w * 0.5, -h * 0.5, w, h);

      // Subtle ruled lines
      ctx.strokeStyle = 'rgba(90, 118, 140, 0.2)';
      ctx.lineWidth = 1.5;
      for (let ly = -h * 0.5 + 94; ly < h * 0.5 - 24; ly += 42) {
        ctx.beginPath();
        ctx.moveTo(-w * 0.5 + 24, ly);
        ctx.lineTo(w * 0.5 - 24, ly);
        ctx.stroke();
      }

      // 3D brass/amber pinhead with contact shadow & specular highlight
      ctx.fillStyle = 'rgba(18, 8, 2, 0.38)';
      ctx.beginPath();
      ctx.arc(3, -h * 0.5 + 24, 11, 0, Math.PI * 2);
      ctx.fill();
      const pinGrad = ctx.createRadialGradient(-3, -h * 0.5 + 16, 2, 0, -h * 0.5 + 20, 11);
      pinGrad.addColorStop(0, '#fff2c2');
      pinGrad.addColorStop(0.55, '#d9993c');
      pinGrad.addColorStop(1, '#7a4912');
      ctx.fillStyle = pinGrad;
      ctx.beginPath();
      ctx.arc(0, -h * 0.5 + 20, 11, 0, Math.PI * 2);
      ctx.fill();

      ctx.textAlign = 'left';
      ctx.fillStyle = '#6c3214';
      ctx.font = '700 26px monospace';
      ctx.fillText(title, -w * 0.5 + 26, -h * 0.5 + 68);

      ctx.fillStyle = '#1d1611';
      ctx.font = '600 32px Georgia, serif';
      lines.forEach((ln, idx) => {
        ctx.fillText(ln, -w * 0.5 + 26, -h * 0.5 + 124 + idx * 44, w - 52);
      });
      ctx.restore();
    };

    drawCard(48, 86, 444, 248, -1.2, '#f5e8cf', '01 · CORE CS', ['C (DSA) · Java · Python', 'Algorithms & Systems']);
    drawCard(530, 88, 446, 246, 1.15, '#ecd7b2', '02 · DATABASES', ['MySQL · MongoDB', 'Supabase · Prisma']);
    drawCard(54, 372, 442, 256, 0.95, '#efddb9', '03 · WEB & AI', ['TypeScript · Three.js', 'Groq · Twilio · Vercel']);
    drawCard(528, 370, 446, 258, -1.1, '#f5e8cf', '04 · SHIPPED', ['VaaniLedger · Preroll', 'Velora · AgriFlow', 'AniSpin · Forma']);

    const tex = new CanvasTexture(c);
    tex.colorSpace = SRGBColorSpace;
    tex.anisotropy = Math.min(maxAnisotropy, 16);
    tex.needsUpdate = true;
    return tex;
  };
  const skillsCorkTex = createSkillsCorkboardTexture();
  disposableTextures.push(skillsCorkTex);
  const skillsRimMat = new MeshStandardMaterial({
    color: '#281910',
    emissive: new Color('#ff9f43'),
    emissiveIntensity: 0.02,
    roughness: 0.48,
    metalness: 0.06,
  });
  const skillsFaceMat = new MeshStandardMaterial({
    map: skillsCorkTex,
    emissive: new Color('#f6e1c0'),
    emissiveMap: skillsCorkTex,
    emissiveIntensity: 0.25,
    roughness: 0.86,
    metalness: 0.0,
  });
  disposableMaterials.push(skillsRimMat, skillsFaceMat);

  const skillsBoard = new Group();
  skillsBoard.name = 'skills-corkboard';
  skillsBoard.position.set(4.505, 1.38, -1.52);
  skillsBoard.rotation.y = -Math.PI / 2;
  addBox(1.16, 0.78, 0.068, 0, 0, 0, skillsRimMat, skillsBoard);
  const skillsFace = new Mesh(new PlaneGeometry(1.06, 0.68), skillsFaceMat);
  skillsFace.name = 'skills-corkboard-face';
  skillsFace.position.z = 0.042;
  skillsBoard.add(skillsFace);
  // Slim aged-brass picture-light bar above skills-corkboard + soft warm grazing light (ref_06s)
  const skPicLight = new Group();
  skPicLight.position.set(0, 0.48, 0.14);
  const skArmL = new Mesh(new BoxGeometry(0.016, 0.016, 0.14), pictureLightBarMat);
  skArmL.position.set(-0.16, 0, -0.06);
  const skArmR = new Mesh(new BoxGeometry(0.016, 0.016, 0.14), pictureLightBarMat);
  skArmR.position.set(0.16, 0, -0.06);
  const skTube = new Mesh(new CylinderGeometry(0.014, 0.014, 0.48, 12), pictureLightBarMat);
  skTube.rotation.z = Math.PI / 2;
  skTube.position.set(0, 0, 0.01);
  const skBulb = new Mesh(new CylinderGeometry(0.011, 0.011, 0.40, 10), pictureLightBulbMat);
  skBulb.rotation.z = Math.PI / 2;
  skBulb.position.set(0, -0.011, 0.014);
  skPicLight.add(skArmL, skArmR, skTube, skBulb);
  skillsBoard.add(skPicLight);
  // Skills board PointLight removed (emissive picture-light strip + Cycles GI keep board crisp within 3-light budget)
  group.add(skillsBoard);

  interactables.push({
    mesh: skillsFace,
    payload: { kind: 'skills', label: 'Skills & Systems · View Stack' },
    setHover: (h) => {
      skillsRimMat.emissiveIntensity = h ? 0.85 : 0.06;
    },
  });

  // Real-time deskLampLight removed (04 Desk lighting & shadows live in Cycles GI + single rolltopLampLight)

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

  // 140 floating interior dust motes drifting lazily through desk, hearth & gallery lamp beams (1 draw call)
  const moteCount = 140;
  const moteBase = new Float32Array(moteCount * 3);
  const moteSeeds = new Float32Array(moteCount);
  for (let i = 0; i < moteCount; i++) {
    const u = ((i * 73) % 100) / 100;
    const v = ((i * 41) % 100) / 100;
    const w = ((i * 59) % 100) / 100;
    if (i < 42) {
      // Desk & corkboard warm cone
      moteBase[i * 3] = 2.85 + u * 1.45;
      moteBase[i * 3 + 1] = 0.85 + v * 1.35;
      moteBase[i * 3 + 2] = -1.75 + w * 2.8;
    } else if (i < 98) {
      // Hearth lounge, cream lamp & fireplace beam
      moteBase[i * 3] = -4.1 + u * 3.8;
      moteBase[i * 3 + 1] = 0.65 + v * 2.05;
      moteBase[i * 3 + 2] = -1.8 + w * 3.8;
    } else {
      // South gallery wall picture-light cones
      moteBase[i * 3] = -3.8 + u * 4.4;
      moteBase[i * 3 + 1] = 1.2 + v * 1.95;
      moteBase[i * 3 + 2] = 1.85 + w * 1.75;
    }
    moteSeeds[i] = i * 1.73;
  }
  const moteGeo = new BufferGeometry();
  moteGeo.setAttribute('position', new BufferAttribute(moteBase, 3));
  moteGeo.setAttribute('aSeed', new BufferAttribute(moteSeeds, 1));
  const moteMat = new ShaderMaterial({
    precision: 'highp',
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new Color('#ffd9a8') },
    },
    vertexShader: /* glsl */ `
      attribute float aSeed;
      uniform float uTime;
      varying float vTwinkle;
      void main() {
        float t = uTime * 0.14;
        vec3 p = position + vec3(
          sin(t * 2.1 + aSeed) * 0.085,
          cos(t * 1.6 + aSeed * 1.3) * 0.075,
          sin(t * 1.8 + aSeed * 0.8) * 0.085
        );
        vTwinkle = 0.42 + 0.58 * sin(uTime * 0.92 + aSeed * 2.7);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = clamp(8.2 / max(0.6, -mv.z), 1.4, 3.8);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform vec3 uColor;
      varying float vTwinkle;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        float glow = smoothstep(0.5, 0.05, d);
        gl_FragColor = vec4(uColor, glow * vTwinkle * 0.34);
      }
    `,
  });
  const motePoints = new Points(moteGeo, moteMat);
  motePoints.name = 'interior-dust-motes';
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

  // Warm pulsing ember glow bed ported from outdoor bonfire.ts (scaled cleanly to hearth grate)
  const emberBedGeo = new CircleGeometry(0.32, 24);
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
      void main() {
        vec2 c = vUv - 0.5;
        float r = length(c) * 2.0;
        float radial = smoothstep(1.0, 0.14, r);
        float n = noise(c * 14.0 + vec2(uTime * 0.35, -uTime * 0.25));
        float pulse = 0.72 + 0.28 * sin(uTime * 2.6 + n * 6.0);
        float mask = smoothstep(0.32, 0.85, n) * radial * pulse * (0.95 + uStoke * 0.75);
        vec3 col = mix(vec3(1.1, 0.22, 0.02), vec3(2.15, 0.82, 0.18), smoothstep(0.3, 0.9, mask));
        gl_FragColor = vec4(col * mask, mask * 0.88);
      }
    `,
  });
  disposableMaterials.push(fireboxEmberMat);
  const fireboxEmbers = new Mesh(emberBedGeo, fireboxEmberMat);
  fireboxEmbers.position.set(fbCenter.x + 0.02, fbCenter.y + 0.018, fbCenter.z);
  group.add(fireboxEmbers);

  // Subtle red-orange emissive ember crack strips tucked strictly along the log undersides/seams
  const logEmberStripGeo = new PlaneGeometry(0.38, 0.075, 1, 1);
  logEmberStripGeo.rotateX(-Math.PI / 2);
  for (const [dx, dy, dz, ry] of [
    [0.01, 0.036, -0.055, 1.38],
    [0.03, 0.038, 0.075, 1.72],
    [0.0, 0.094, 0.008, 0.94],
  ] as Array<[number, number, number, number]>) {
    const strip = new Mesh(logEmberStripGeo, fireboxEmberMat);
    strip.position.set(fbCenter.x + dx, fbCenter.y + dy, fbCenter.z + dz);
    strip.rotation.y = ry;
    group.add(strip);
  }

  // 5 realistic charred dark-bark firewood logs (20 radial segments, deep charcoal-brown diffuse)
  const charLogGeo = new CylinderGeometry(0.05, 0.056, 0.54, 20, 4);
  charLogGeo.rotateZ(Math.PI / 2);
  const clp = charLogGeo.attributes.position!;
  const charColors = new Float32Array(clp.count * 3);
  for (let i = 0; i < clp.count; i++) {
    const x = Math.abs(clp.getX(i));
    const y = clp.getY(i);
    const charMask = Math.max(0, Math.min(1, 1 - (x - 0.06) / 0.18));
    // Darken undersides slightly more into deep soot charcoal
    const sideShade = y < 0 ? 0.65 : 1.0;
    charColors[i * 3] = (0.28 * (1 - charMask) + 0.06 * charMask) * sideShade;
    charColors[i * 3 + 1] = (0.20 * (1 - charMask) + 0.045 * charMask) * sideShade;
    charColors[i * 3 + 2] = (0.15 * (1 - charMask) + 0.038 * charMask) * sideShade;
  }
  charLogGeo.setAttribute('color', new Float32BufferAttribute(charColors, 3));
  const charLogMat = new MeshStandardMaterial({
    color: '#ffffff',
    map: textures.bark.map,
    vertexColors: true,
    emissive: new Color('#b82806'),
    emissiveIntensity: 0.018,
    roughness: 0.98,
    metalness: 0.0,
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

  // Custom highp GLSL turbulence blackbody fire inside the hearth firebox (matches ref_12s!)
  const hearthFire = createBlackbodyFireRig({
    width: 0.58,
    height: 0.66,
    planes: 4,
    intensity: 1.08,
    seed: 3.7,
  });
  hearthFire.group.position.set(fbCenter.x + 0.09, fbCenter.y + 0.07, fbCenter.z);
  group.add(hearthFire.group);

  // Delicate rising ember sparks ported from outdoor bonfire.ts (softGlow radial sprite)
  const fbSparkCount = 20;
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
    uniforms: {
      uMap: { value: textures.softGlow },
    },
    vertexShader: /* glsl */ `
      attribute float aLife;
      varying float vLife;
      void main() {
        vLife = aLife;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp(12.0 / max(1.0, -mv.z), 1.4, 3.4);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform sampler2D uMap;
      varying float vLife;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        float dotCore = smoothstep(0.5, 0.08, d);
        float env = smoothstep(0.0, 0.12, vLife) * smoothstep(1.0, 0.3, vLife);
        gl_FragColor = vec4(vec3(2.6, 1.18, 0.28) * dotCore, dotCore * env);
      }
    `,
  });
  disposableMaterials.push(fbSparkMat);
  const fbSparks = new Points(fbSparkGeo, fbSparkMat);
  fbSparks.frustumCulled = false;
  group.add(fbSparks);

  // Small iron-framed stacked firewood basket beside the hearth (smooth 20-segment seasoned dark logs)
  const logMat = new MeshStandardMaterial({
    color: new Color('#4a3524'),
    map: textures.bark.map,
    roughness: 0.96,
  });
  disposableMaterials.push(logMat);
  const logGeo = new CylinderGeometry(0.064, 0.072, 0.44, 20);
  logGeo.rotateZ(Math.PI / 2);
  // Bottom bar sits at y = 0.032 -> rest each bottom log cleanly at 0.032 + 0.072 * s (zero floating octagons)
  const logCoords: Array<[number, number, number, number]> = [
    [-0.13, 0.104, 0, 1.0],
    [0, 0.098, 0.01, 0.92],
    [0.13, 0.101, -0.01, 0.96],
    [-0.07, 0.214, 0.01, 0.94],
    [0.08, 0.21, -0.01, 0.9],
    [0, 0.312, 0, 0.88],
    [-0.22, 0.092, 0.02, 0.84],
    [0.21, 0.095, -0.02, 0.88],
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
  const maxCardAniso = Math.min(maxAnisotropy, 16);
  sheetElevTex.anisotropy = maxCardAniso;
  sheetNotesTex.anisotropy = maxCardAniso;
  sheetListTex.anisotropy = maxCardAniso;
  disposableTextures.push(corkTex, sheetElevTex, sheetNotesTex, sheetListTex);

  const corkMat = new MeshStandardMaterial({
    map: corkTex,
    emissive: new Color('#f6e0be'),
    emissiveMap: corkTex,
    emissiveIntensity: 0.22,
    roughness: 0.94,
    metalness: 0.0,
  });
  const sheetElevMat = new MeshStandardMaterial({
    map: sheetElevTex,
    emissive: new Color('#f5e5c8'),
    emissiveMap: sheetElevTex,
    emissiveIntensity: 0.24,
    roughness: 0.86,
  });
  const sheetNotesMat = new MeshStandardMaterial({
    map: sheetNotesTex,
    emissive: new Color('#f5e5c8'),
    emissiveMap: sheetNotesTex,
    emissiveIntensity: 0.24,
    roughness: 0.86,
  });
  const sheetListMat = new MeshStandardMaterial({
    map: sheetListTex,
    emissive: new Color('#ecd9ba'),
    emissiveMap: sheetListTex,
    emissiveIntensity: 0.16,
    roughness: 0.88,
  });
  disposableMaterials.push(corkMat, sheetElevMat, sheetNotesMat, sheetListMat);

  const pinboardFrameMat = new MeshStandardMaterial({
    color: '#3c291d',
    roughness: 0.46,
    metalness: 0.06,
    envMapIntensity: 0.95,
  });
  disposableMaterials.push(pinboardFrameMat);

  const pinboard = new Group();
  pinboard.position.set(-4.51, 1.88, 1.68);
  pinboard.rotation.y = Math.PI / 2;
  // Aged-brass gallery picture-light bar above 05 Process board (real light baked in Cycles Process_PicBar -> ZERO blobs!)
  const pbPicLight = new Group();
  pbPicLight.position.set(0, 0.69, 0.14);
  const pbArmL = new Mesh(new BoxGeometry(0.018, 0.018, 0.14), pictureLightBarMat);
  pbArmL.position.set(-0.24, 0, -0.06);
  const pbArmR = new Mesh(new BoxGeometry(0.018, 0.018, 0.14), pictureLightBarMat);
  pbArmR.position.set(0.24, 0, -0.06);
  const pbTube = new Mesh(new CylinderGeometry(0.015, 0.015, 0.72, 12), pictureLightBarMat);
  pbTube.rotation.z = Math.PI / 2;
  pbTube.position.set(0, 0, 0.01);
  const pbBulb = new Mesh(new CylinderGeometry(0.011, 0.011, 0.62, 10), pictureLightBulbMat);
  pbBulb.rotation.z = Math.PI / 2;
  pbBulb.position.set(0, -0.011, 0.014);
  pbPicLight.add(pbArmL, pbArmR, pbTube, pbBulb);
  pinboard.add(pbPicLight);
  // Satin walnut outer molding frame (deeper 0.085m rabbet for real relief against logs)
  addBox(1.94, 1.18, 0.085, 0, 0, 0, pinboardFrameMat, pinboard);
  const corkFace = new Mesh(new PlaneGeometry(1.78, 1.02), corkMat);
  corkFace.position.z = 0.048;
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
    // Tiny brass thumbtack tucked cleanly in top margin clear of card titles
    const tack = new Mesh(new SphereGeometry(0.013, 8, 8), brassMat);
    tack.position.set(x, y + h * 0.455, 0.07);
    pinboard.add(tack);
  };
  // Exactly ONE 05 / WORKFLOW card + large legible Build Checklist with clean gap (zero overlap!)
  pinSheet(sheetElevMat, 0.64, 0.41, -0.48, 0.255, 0.02);
  pinSheet(sheetNotesMat, 0.62, 0.40, 0.38, 0.255, -0.02);
  pinSheet(sheetListMat, 0.90, 0.43, 0.0, -0.255, 0.01);
  group.add(pinboard);

  // Soft flame glow points for brass_candleholders on coffee table
  const candleFlameMat = new MeshBasicMaterial({ color: new Color(3.1, 1.65, 0.55) });
  disposableMaterials.push(candleFlameMat);
  const candleFlameMeshes: Mesh[] = [];
  const candleFlamesGroup = new Group();
  candleFlamesGroup.name = 'candleFlamesGroup';
  candleFlamesGroup.visible = false;
  group.add(candleFlamesGroup);

  // ── 8. Zone D: Flush Recessed Stormy Moon Window (matching ref_20s.png — ZERO hanging diorama box!) ──
  const moonWinGeo = new PlaneGeometry(48.0, 20.0);
  const moonWinMat = new ShaderMaterial({
    precision: 'highp',
    fog: false,
    side: DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uAspect: { value: 48.0 / 20.0 },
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
      uniform float uTime;
      uniform float uAspect;
      varying vec2 vUv;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
                   mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      float fbm(vec2 p) {
        float v = 0.0, a = 0.5;
        for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.08; a *= 0.48; }
        return v;
      }
      void main() {
        vec2 uv = vec2(1.0 - vUv.x, vUv.y);
        // Deep stormy Pacific NW indigo-slate sky calibrated in LINEAR HDR for AgX (matches ref_20s & 04 Desk!)
        vec3 sky = mix(vec3(0.014, 0.026, 0.048), vec3(0.003, 0.008, 0.018), smoothstep(0.26, 0.88, uv.y));

        // Crisp pinpoint stars peeking through cloud breaks
        vec2 sg = floor(uv * vec2(320.0, 140.0));
        float st = hash(sg);
        if (st > 0.990 && uv.y > 0.30) {
          vec2 sc = fract(uv * vec2(320.0, 140.0)) - 0.5;
          sky += vec3(0.58, 0.70, 0.92) * smoothstep(0.20, 0.02, length(sc)) * 0.55;
        }

        // Crisp circular realistic full moon tucked cleanly inside open glass pane clear of mullions & tie beam
        vec2 moonCenter = vec2(0.632, 0.546);
        vec2 dm = (uv - moonCenter) * vec2(uAspect, 1.0);
        float md = length(dm);
        float moonHalo = exp(-md * 10.5) * 0.14 + exp(-md * 28.0) * 0.28;
        sky += vec3(0.18, 0.28, 0.46) * moonHalo;

        // Dramatic billowing dark-indigo storm clouds with glowing silver-lit edges around the moon (ref_20s!)
        vec2 cUv = uv * vec2(17.5, 8.2);
        float c1 = fbm(cUv + vec2(uTime * 0.004, 0.38));
        float c2 = fbm(cUv * 2.15 - vec2(uTime * 0.0025, 1.42));
        float cloudRaw = c1 * 0.68 + c2 * 0.32;
        float moonClear = smoothstep(0.026, 0.088, md);
        float cloud = smoothstep(0.32, 0.76, cloudRaw) * (0.26 + 0.74 * moonClear);
        float rim = exp(-md * 6.2) * (1.0 - smoothstep(0.42, 0.78, c2));
        vec3 cloudDark = vec3(0.005, 0.010, 0.020);
        vec3 cloudSilver = mix(vec3(0.036, 0.058, 0.095), vec3(0.16, 0.23, 0.34), clamp(rim * 1.45, 0.0, 1.0));
        vec3 cloudCol = mix(cloudDark, cloudSilver, clamp(rim * 1.35 + (1.0 - cloudRaw) * 0.28, 0.0, 1.0));
        sky = mix(sky, cloudCol, cloud * 0.92);

        // Crisp circular full moon disc (radius 0.029 in height units — photographic scale matching ref_20s!)
        float disc = smoothstep(0.030, 0.025, md);
        if (disc > 0.01) {
          float crater = fbm((dm / 0.030) * 3.8 + 4.1);
          vec3 moonCol = mix(vec3(0.46, 0.52, 0.62), vec3(1.18, 1.16, 1.08), smoothstep(0.26, 0.76, crater));
          sky = mix(sky, moonCol, disc);
        }

        // Subtle atmospheric horizon mist band behind pine tips
        sky = mix(sky, vec3(0.018, 0.032, 0.054), smoothstep(0.54, 0.28, uv.y) * 0.45);
        gl_FragColor = vec4(sky, 1.0);
      }
    `,
  });
  disposableMaterials.push(moonWinMat);
  const moonWinGroup = new Group();
  moonWinGroup.name = 'aframe-gable-moon-window';

  // Wide sky backdrop seated behind cabin so neither straight-on nor extreme oblique views show any border seam!
  const moonWinMesh = new Mesh(moonWinGeo, moonWinMat);
  moonWinMesh.position.set(-1.5, 4.4, 10.6);
  moonWinGroup.add(moonWinMesh);

  // Soft misty-slate pine crowns flanking the moon bay (real 3D parallax!)
  const mwPineSpecs: Array<[number, number, number, number, number]> = [
    [-5.55, -9.8, 5.45, 0.96, 0.5],
    [-1.42, -9.7, 5.75, 0.92, 2.3],
    [-6.65, -10.5, 6.25, 1.02, 4.1],
    [-0.15, -10.1, 5.65, 0.94, 1.4],
  ];
  const mwTrunkInst = new InstancedMesh(firTrunkGeo, pineTrunkMat, mwPineSpecs.length);
  const mwFoliageInst = new InstancedMesh(firFoliageGeo, pineNeedleMat, mwPineSpecs.length);
  for (let i = 0; i < mwPineSpecs.length; i++) {
    const [px, py, pz, ps, pry] = mwPineSpecs[i]!;
    firDummy.position.set(px, py, pz);
    firDummy.rotation.set(0, pry, 0);
    firDummy.scale.setScalar(ps);
    firDummy.updateMatrix();
    mwTrunkInst.setMatrixAt(i, firDummy.matrix);
    mwFoliageInst.setMatrixAt(i, firDummy.matrix);
  }
  mwTrunkInst.instanceMatrix.needsUpdate = true;
  mwFoliageInst.instanceMatrix.needsUpdate = true;
  moonWinGroup.add(mwTrunkInst, mwFoliageInst);

  // Unified Schlick Fresnel glass pane rotated to face INTO cabin (-Z) cleanly behind flush mullions
  const mwGlass = new Mesh(new PlaneGeometry(2.66, 0.62), glassPaneMat);
  mwGlass.position.set(-1.5, 3.06, 3.84);
  mwGlass.rotation.y = Math.PI;
  moonWinGroup.add(mwGlass);

  // Flush recessed dark-walnut window casing (z = 3.74..3.94 — ZERO protruding diorama box!) + cross-mullion grid
  const mwWoodMat = darkTrimMat;
  addBox(2.78, 0.06, 0.22, -1.5, 2.74, 3.84, mwWoodMat, moonWinGroup);
  addBox(2.78, 0.06, 0.22, -1.5, 3.38, 3.84, mwWoodMat, moonWinGroup);
  addBox(0.068, 0.70, 0.22, -2.84, 3.06, 3.84, mwWoodMat, moonWinGroup);
  addBox(0.068, 0.70, 0.22, -0.16, 3.06, 3.84, mwWoodMat, moonWinGroup);
  // Slim flush dark casing lip framing opening right against the South wall (z = 3.74)
  addBox(2.84, 0.045, 0.04, -1.5, 2.72, 3.74, walnutMat, moonWinGroup);
  addBox(2.84, 0.045, 0.04, -1.5, 3.40, 3.74, walnutMat, moonWinGroup);
  addBox(0.05, 0.72, 0.04, -2.86, 3.06, 3.74, walnutMat, moonWinGroup);
  addBox(0.05, 0.72, 0.04, -0.14, 3.06, 3.74, walnutMat, moonWinGroup);
  // Crisp divided-light cross-mullion grid matching ref_20s (2 vertical + 1 slender horizontal muntin!)
  addBox(0.042, 0.64, 0.055, -1.96, 3.06, 3.80, mwWoodMat, moonWinGroup);
  addBox(0.042, 0.64, 0.055, -1.04, 3.06, 3.80, mwWoodMat, moonWinGroup);
  addBox(2.68, 0.036, 0.055, -1.5, 3.06, 3.80, mwWoodMat, moonWinGroup);

  group.add(moonWinGroup);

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

  const loadTexAsync = async (url: string, isColor: boolean, retries = 1): Promise<Texture | null> => {
    for (let attempt = 0; attempt <= retries; attempt++) {
      const tex = await new Promise<Texture | null>((resolve) => {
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
      if (tex) return tex;
      if (attempt < retries) await new Promise((r) => setTimeout(r, 350));
    }
    return null;
  };

  // Track high-res desk textures so setQuality preserves 16x anisotropy on High tier
  let jPageTexRef: CanvasTexture | null = null;
  let rPageTexRef: CanvasTexture | null = null;
  let roomLightMapRef: Texture | null = null;
  let heroVinylRef: Object3D | null = null;

  const yieldFrame = (): Promise<void> =>
    new Promise((resolve) => requestAnimationFrame(() => resolve()));

  // ── 9. Async Stage-2 Load of Cycles-Baked Desk, UV1 Lightmapped Room Shell, Props & Gallery Art ──
  const loadInteriorProps = async () => {
    const { loader, draco } = await createMeshoptLoader();
    try {
    const [
      heroDeskGlb,
      roomShellGlb,
      roomLightMap,
      sconceGlb,
      heroLoungeGlb,
      cabinetGlb,
      oilLampGlb,
      sofaGlb,
      coffeeTableGlb,
      plantGlb,
      candlesGlb,
      radioGlb,
      heroPhonoGlb,
      rugDiffTex,
      rugNorTex,
      rugArmTex,
    ] = await Promise.all([
      loadProp('./models/hero_desk.glb', loader),
      loader
        .loadAsync('./models/cabin_interior_uv1.glb')
        .catch(() => new Promise((r) => setTimeout(r, 350)).then(() => loader.loadAsync('./models/cabin_interior_uv1.glb')))
        .then((g) => g.scene)
        .catch(() => null),
      loadTexAsync('./textures/baked_cabin_int_2k.webp', true),
      loadProp('./models/industrial_wall_sconce.glb', loader),
      loadProp('./models/hero_lounge.glb', loader),
      loadProp('./models/vintage_cabinet_01.glb', loader),
      loadProp('./models/vintage_oil_lamp.glb', loader),
      loadProp('./models/sofa_03.glb', loader),
      loadProp('./models/coffee_table_round_01.glb', loader),
      loadProp('./models/potted_plant_01.glb', loader),
      loadProp('./models/brass_candleholders.glb', loader),
      loadProp('./models/vintage_radio_transceiver.glb', loader),
      loadProp('./models/hero_phonograph.glb', loader),
      loadTexAsync('./textures/hearth_rug/diffuse.webp', true),
      loadTexAsync('./textures/hearth_rug/nor_gl.webp', false),
      loadTexAsync('./textures/hearth_rug/arm.webp', false),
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

    // Bind UV1 Cycles Pure GI Lightmap onto room_shell_uv1.glb keeping crisp tiled Poly Haven PBR on UV0!
    if (roomShellGlb && roomLightMap) {
      roomLightMap.colorSpace = SRGBColorSpace;
      roomLightMap.flipY = false;
      roomLightMap.channel = 1;
      roomLightMap.anisotropy = Math.min(maxAnisotropy, 16);
      roomLightMap.needsUpdate = true;
      roomLightMapRef = roomLightMap;

      const cloneUnitRepeatTex = (src: Texture | null): Texture | null => {
        if (!src) return null;
        const t = src.clone();
        t.wrapS = RepeatWrapping;
        t.wrapT = RepeatWrapping;
        t.repeat.set(1, 1); // room_shell_uv1.glb TEXCOORD_0 already carries exact tiling scale
        t.anisotropy = Math.min(maxAnisotropy, 16);
        t.needsUpdate = true;
        disposableTextures.push(t);
        return t;
      };

      const makeShellMat = (src: MeshStandardMaterial, hasBakedUvRepeat = true): MeshStandardMaterial => {
        const m = src.clone();
        if (hasBakedUvRepeat) {
          m.map = cloneUnitRepeatTex(src.map);
          m.normalMap = cloneUnitRepeatTex(src.normalMap);
          m.roughnessMap = cloneUnitRepeatTex(src.roughnessMap);
          m.metalnessMap = cloneUnitRepeatTex(src.metalnessMap);
        }
        // Clear aoMap so arm.webp never samples BakeUV (uv1) instead of tiled uv0; Cycles GI carries occlusion!
        m.aoMap = null;
        m.lightMap = roomLightMap;
        m.lightMapIntensity = 1.14;
        m.needsUpdate = true;
        disposableMaterials.push(m);
        return m;
      };

      const applySouthMoonCutout = (mat: MeshStandardMaterial) => {
        mat.onBeforeCompile = (shader) => {
          shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vWinCutPos;')
            .replace(
              '#include <begin_vertex>',
              '#include <begin_vertex>\nvWinCutPos = (modelMatrix * vec4(transformed, 1.0)).xyz;'
            );
          shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vWinCutPos;')
            .replace(
              '#include <clipping_planes_fragment>',
              /* glsl */ `
              #include <clipping_planes_fragment>
              if (vWinCutPos.z > 3.70 && vWinCutPos.x > -2.82 && vWinCutPos.x < -0.18 && vWinCutPos.y > 2.75 && vWinCutPos.y < 3.37) discard;
              `
            );
        };
        mat.customProgramCacheKey = () => 'south-moon-win-cutout-v47';
      };

      const shellWallMat = makeShellMat(wallPbr.material, true);
      // Desaturate bright orange wall wood into unified smoky-espresso cabin timber (ref_16s / ref_20s)
      shellWallMat.color.multiply(new Color('#b8afa4'));
      // Carve a genuine open 3D portal hole cleanly through the South wall behind the recessed moon window!
      applySouthMoonCutout(shellWallMat);

      // Apply the exact same portal cutout to the dark chinking backing wall behind the South rounded half-logs!
      const shellSootMat = makeShellMat(sootMat, false);
      applySouthMoonCutout(shellSootMat);

      const shellMats: Record<string, MeshStandardMaterial> = {
        shell_floor_planks: makeShellMat(floorPbr.material, true),
        shell_wall_planks: shellWallMat,
        shell_timber_beams: makeShellMat(beamPbr.material, true),
        shell_stone_hearth: makeShellMat(stonePbr.material, true),
        shell_hearth_rug: makeShellMat(rugMat, true),
        shell_walnut: makeShellMat(walnutMat, false),
        shell_dark_trim: makeShellMat(darkTrimMat, false),
        shell_wainscot: makeShellMat(wainscotMat, false),
        shell_soot: shellSootMat,
      };

      roomShellGlb.name = 'room-shell-cycles-lightmap';
      roomShellGlb.traverse((c) => {
        const mesh = c as Mesh;
        if (!mesh.isMesh) return;
        const origName = Array.isArray(mesh.material) ? mesh.material[0]?.name : mesh.material?.name;
        const bound = origName ? shellMats[origName] : undefined;
        if (bound) mesh.material = bound;
        mesh.castShadow = false;
        mesh.receiveShadow = false;
      });
      legacyShellGroup.visible = false;
      group.add(roomShellGlb);
      await yieldFrame();
    }

    // Hero antique roll-top desk with twin green glass lamps & integrated chair against East window
    const deskCenterX = 3.82;
    const deskCenterZ = 0.30;
    const deskTopY = 0.785;
    let tBox = new Box3(new Vector3(3.41, 0, -0.51), new Vector3(4.23, deskTopY, 1.11));
    if (heroDeskGlb) {
      heroDeskGlb.name = 'study-desk-hero-rolltop';
      let deskLampMesh: Mesh | null = null;
      heroDeskGlb.traverse((c) => {
        const m = c as Mesh;
        if (!m.isMesh) return;
        m.castShadow = false;
        m.receiveShadow = true;
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const raw of mats) {
          if (!(raw instanceof MeshStandardMaterial)) continue;
          if ((raw.name || '').toLowerCase().includes('lamp')) {
            // Strip KHR_materials_emissive_strength=8 / white square emissiveTexture inside hero_desk.glb
            // while preserving the original brass/emerald-glass/clear-chimney baseColorTexture!
            raw.emissiveMap = null;
            raw.color.set('#ffffff');
            raw.emissive.set('#000000');
            raw.emissiveIntensity = 0;
            raw.needsUpdate = true;
            deskLampMesh = m;
          }
          raw.envMapIntensity = 0.72;
        }
      });
      const deskWrap = new Group();
      deskWrap.add(heroDeskGlb);
      deskWrap.position.set(deskCenterX, 0, deskCenterZ);
      deskWrap.rotation.y = -Math.PI / 2;
      group.add(deskWrap);
      deskWrap.updateMatrixWorld(true);

      // Only clean 3D teardrop flame meshes centered inside both green oil lamp chimneys — ZERO flat halo quads or sprites!
      // Cluster in LOCAL mesh space (deskWrap is rotated -90° Y, so the twin lamps separate along local X, NOT world X).
      if (deskLampMesh && (deskLampMesh as Mesh).geometry.attributes.position) {
        const lm = deskLampMesh as Mesh;
        const lp = lm.geometry.attributes.position as BufferAttribute;
        const lMat = lm.matrixWorld;
        const sidePts: [Vector3[], Vector3[]] = [[], []];
        for (let i = 0; i < lp.count; i++) {
          const lx = lp.getX(i);
          const ly = lp.getY(i);
          const lz = lp.getZ(i);
          // Isolate each lamp's burner/chimney neck (y in [-0.05, 0.18], excluding center stem |lx| <= 0.25)
          if (Math.abs(lx) <= 0.25 || ly < -0.05 || ly > 0.18) continue;
          sidePts[lx < 0 ? 0 : 1]!.push(new Vector3(lx, ly, lz));
        }
        const deskFlameMat = new MeshBasicMaterial({ color: 0xffcf78 });
        disposableMaterials.push(deskFlameMat);
        const deskFlameGeo = new SphereGeometry(0.010, 14, 10);
        deskFlameGeo.scale(0.62, 1.7, 0.62);

        for (const pts of sidePts) {
          if (pts.length === 0) continue;
          const b = new Box3().setFromPoints(pts);
          const localCenter = b.getCenter(new Vector3());
          localCenter.y = b.max.y - 0.01;
          localCenter.applyMatrix4(lMat);
          const fl = new Mesh(deskFlameGeo, deskFlameMat);
          fl.position.copy(localCenter);
          group.add(fl);
        }
      }
      // Position cleanly just below the left green shade rim (warm golden bounce onto aged journal & resume paper)
      const rolltopLampLight = new PointLight(0xffae56, 0.92, 3.1, 1.55);
      rolltopLampLight.position.set(deskCenterX - 0.16, 1.00, deskCenterZ + 0.25);
      rolltopLampLight.castShadow = false;
      group.add(rolltopLampLight);
    } else {
      addBox(0.92, 0.78, 1.72, deskCenterX, 0.39, deskCenterZ, walnutMat, group, true);
      const studyChair = createWoodenStudyChair(walnutMat, darkTrimMat);
      studyChair.position.set(2.94, 0, -0.78);
      studyChair.rotation.y = 1.05;
      group.add(studyChair);
    }
    await yieldFrame();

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
      await yieldFrame();
    }

    const tCenter = tBox.getCenter(new Vector3());
    // motePoints stay distributed across desk, hearth & gallery lamp beams (room-wide origin 0,0,0)

    // Open Leather Journal (gently arched 2048px pages, flush on roll-top writing pad clear of green ink bottle)
    const journalW = 0.42;
    const journalD = 0.29;
    const journalGroup = new Group();
    journalGroup.position.set(tCenter.x - 0.14, deskTopY + 0.005, tCenter.z - 0.12);
    journalGroup.rotation.y = -Math.PI / 2 + 0.06;

    const jRimMat = new MeshStandardMaterial({
      color: '#3a1e13',
      emissive: new Color('#ff9f43'),
      emissiveIntensity: 0.08,
      roughness: 0.78,
    });
    disposableMaterials.push(jRimMat);
    addBox(journalW + 0.036, 0.016, journalD + 0.026, 0, 0, 0, jRimMat, journalGroup);
    addBox(0.044, 0.018, journalD + 0.028, 0, -0.002, 0, jRimMat, journalGroup);

    const jPageTex = createJournalPageTexture();
    jPageTex.anisotropy = Math.min(maxAnisotropy, 16);
    jPageTexRef = jPageTex;
    disposableTextures.push(jPageTex);
    const jPageMat = new MeshBasicMaterial({
      color: '#fff1db',
      map: jPageTex,
      toneMapped: false,
      side: DoubleSide,
    });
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
    interactables.push({
      mesh: jPage,
      payload: { kind: 'blog', label: 'Open Field Notes / Blog' },
      setHover: (h) => {
        jRimMat.emissiveIntensity = h ? 0.95 : 0.08;
      },
    });

    // Brass-Clipped Resume Folio — pulled forward/left cleanly clear of the twin green lamp brass base
    const resumeGroup = new Group();
    resumeGroup.position.set(tCenter.x - 0.16, deskTopY + 0.004, tCenter.z + 0.26);
    resumeGroup.rotation.y = -Math.PI / 2 - 0.12;
    const rClipMat = new MeshStandardMaterial({
      color: '#cf9b52',
      emissive: new Color('#ff9f43'),
      emissiveIntensity: 0.12,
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
    const rPageMat = new MeshBasicMaterial({
      color: '#f5e4cc',
      map: rPageTex,
      toneMapped: false,
    });
    disposableMaterials.push(rPageMat);
    const rPage = new Mesh(new PlaneGeometry(0.21, 0.29), rPageMat);
    rPage.rotation.x = -Math.PI / 2;
    rPage.position.set(0, 0.009, 0.01);
    resumeGroup.add(rPage);
    group.add(resumeGroup);
    interactables.push({
      mesh: rPage,
      payload: { kind: 'resume', label: 'Resume Folio (PDF)' },
      setHover: (h) => {
        rClipMat.emissiveIntensity = h ? 1.15 : 0.12;
      },
    });

    // Anchor gentle coffee steam right above the Cycles-baked ceramic cup
    const coasterX = tCenter.x + 0.16;
    const coasterZ = tBox.max.z - 0.28;
    const coasterH = 0.009;
    steamAnchor.set(coasterX, deskTopY + coasterH + 0.088, coasterZ);

    // Vintage Radio Transceiver seated cleanly on upper roll-top shelf (clear of Book_2 & green lamps)
    const radioWrap = new Group();
    radioWrap.name = 'vintage-radio';
    radioWrap.position.set(4.06, heroDeskGlb ? 1.128 : deskTopY, 0.22);
    radioWrap.rotation.y = -Math.PI / 2 + 0.42;
    const dialMat = new MeshStandardMaterial({
      color: '#d99242',
      emissive: new Color('#d99242'),
      emissiveIntensity: 0.22,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      roughness: 0.55,
      metalness: 0.08,
    });
    disposableMaterials.push(dialMat);
    if (radioGlb) {
      let bodyMesh: Object3D | null = null;
      radioGlb.traverse((c) => {
        const m = c as Mesh;
        if (m.isMesh && m.material instanceof MeshStandardMaterial) {
          m.material.envMapIntensity = 1.15;
          m.material.color.multiplyScalar(1.35);
        }
        if (c.name === 'vintage_radio_transceiver') bodyMesh = c;
      });
      radioGlb.updateMatrixWorld(true);
      const rBox = new Box3().setFromObject(radioGlb);
      const rSize = rBox.getSize(new Vector3());
      const maxSpan = Math.max(rSize.x, rSize.z, 0.001);
      const s = 0.34 / maxSpan;
      radioGlb.scale.setScalar(s);
      radioGlb.updateMatrixWorld(true);
      const fittedBox = new Box3().setFromObject(radioGlb);
      const fittedCenter = fittedBox.getCenter(new Vector3());
      radioGlb.position.set(-fittedCenter.x, -fittedBox.min.y, -fittedCenter.z);
      radioWrap.add(radioGlb);
      radioWrap.updateMatrixWorld(true);
      // Anchor glowing amber frequency dial strictly to the radio body mesh (NOT the detached cable!)
      const bTarget = bodyMesh ?? radioGlb;
      const bBox = new Box3().setFromObject(bTarget);
      const invWrap = new Matrix4().copy(radioWrap.matrixWorld).invert();
      bBox.applyMatrix4(invWrap);
      const bCenter = bBox.getCenter(new Vector3());
      const bSize = bBox.getSize(new Vector3());
      const dialBar = new Mesh(
        new BoxGeometry(Math.min(0.072, bSize.x * 0.34), 0.013, 0.006),
        dialMat
      );
      dialBar.position.set(bCenter.x, bBox.min.y + bSize.y * 0.68, bBox.max.z + 0.002);
      radioWrap.add(dialBar);
      // Radio dial PointLight removed (emissive amber dial carries glow within 3-light budget)
    } else {
      addBox(0.34, 0.18, 0.14, 0, 0.09, 0, darkTrimMat, radioWrap);
      const dialBar = new Mesh(new BoxGeometry(0.13, 0.032, 0.01), dialMat);
      dialBar.position.set(-0.02, 0.12, 0.072);
      radioWrap.add(dialBar);
    }
    group.add(radioWrap);
    await yieldFrame();

    // Wall sconces (2x Craft Wall North only — South Gallery uses 4 focused museum picture-light bars)
    if (sconceGlb) {
      const sconceSpots: Array<[number, number, number, number]> = [
        [-1.44, 2.66, -3.76, 0],
        [1.44, 2.66, -3.76, 0],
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
      await yieldFrame();
    }

    // ── Mantelpiece Props (brass_candleholders + small framed alpine accent) ─
    if (candlesGlb) {
      const wrap = new Group();
      fitToHeight(candlesGlb, 0.24, false);
      wrap.add(candlesGlb);
      wrap.position.set(-3.66, mantelTopY - 0.004, -1.04);
      wrap.rotation.y = Math.PI / 2 + 0.14;
      group.add(wrap);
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
      sofaGlb.traverse((c) => {
        const m = c as Mesh;
        if (m.isMesh && m.material instanceof MeshStandardMaterial) {
          m.material.envMapIntensity = 1.85;
          m.material.roughness = Math.min(m.material.roughness, 0.54);
          m.material.emissive = new Color('#241208');
          m.material.emissiveIntensity = 0.22;
          m.material.needsUpdate = true;
        }
      });
      const wrap = new Group();
      fitToHeight(sofaGlb, 0.88, false);
      wrap.add(sofaGlb);
      wrap.position.set(-0.92, 0.012, -0.55);
      wrap.rotation.y = -Math.PI / 2;
      group.add(wrap);
      await yieldFrame();
    }

    // coffee_table_round_01 between sofa and hearth, topped with open book + ceramic candle jar
    let coffeeTopY = 0.45;
    let coffeeCenter = new Vector3(-2.18, 0, -0.55);
    if (coffeeTableGlb) {
      // Restyle bright white modern marble top -> dark honed travertine / oiled antique walnut
      coffeeTableGlb.traverse((c) => {
        const m = c as Mesh;
        if (m.isMesh && m.material instanceof MeshStandardMaterial) {
          m.material.color.multiply(new Color('#5a4838'));
          m.material.roughness = 0.44;
          m.material.envMapIntensity = 0.85;
          m.material.needsUpdate = true;
        }
      });
      const wrap = new Group();
      fitToHeight(coffeeTableGlb, 0.45, false);
      wrap.add(coffeeTableGlb);
      wrap.position.set(-2.18, 0.012, -0.55);
      wrap.updateMatrixWorld(true);
      const cb = new Box3().setFromObject(wrap);
      coffeeTopY = cb.max.y;
      coffeeCenter = cb.getCenter(new Vector3());
      group.add(wrap);
      await yieldFrame();
    }

    // Warm ivory/beeswax pillar candle on coffee table (recessed dark wick + smooth teardrop flame + soft halo)
    const cxC = coffeeCenter.x - 0.14;
    const czC = coffeeCenter.z - 0.1;
    const waxMat = new MeshStandardMaterial({
      color: '#e8d5b0',
      emissive: new Color('#d49a4c'),
      emissiveIntensity: 0.12,
      roughness: 0.78,
      metalness: 0.0,
    });
    const waxRimMat = new MeshStandardMaterial({
      color: '#d9b988',
      emissive: new Color('#ffae52'),
      emissiveIntensity: 0.22,
      roughness: 0.65,
      metalness: 0.0,
    });
    const wickMat = new MeshStandardMaterial({ color: '#1d1714', roughness: 0.95 });
    disposableMaterials.push(waxMat, waxRimMat, wickMat);
    const candlePillar = new Mesh(new CylinderGeometry(0.04, 0.044, 0.092, 24), waxMat);
    candlePillar.position.set(cxC, coffeeTopY + 0.046, czC);
    const waxPool = new Mesh(new CircleGeometry(0.036, 20), waxRimMat);
    waxPool.rotation.x = -Math.PI / 2;
    waxPool.position.set(cxC, coffeeTopY + 0.0925, czC);
    const wick = new Mesh(new CylinderGeometry(0.0022, 0.0025, 0.018, 8), wickMat);
    wick.position.set(cxC, coffeeTopY + 0.096, czC);
    group.add(candlePillar, waxPool, wick);

    const flameGeo = new SphereGeometry(0.0085, 16, 12);
    flameGeo.scale(0.82, 2.05, 0.82);
    const jarFlame = new Mesh(flameGeo, candleFlameMat);
    jarFlame.position.set(cxC, coffeeTopY + 0.114, czC);
    candleFlamesGroup.add(jarFlame);
    const candleHaloMat = new SpriteMaterial({
      map: textures.softGlow,
      color: new Color('#ffb45c'),
      transparent: true,
      opacity: 0.42,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    disposableMaterials.push(candleHaloMat);
    const candleHalo = new Sprite(candleHaloMat);
    candleHalo.scale.set(0.14, 0.16, 1);
    candleHalo.position.set(cxC, coffeeTopY + 0.116, czC);
    candleFlamesGroup.add(candleHalo);
    candleFlameMeshes.push(jarFlame);
    candleFlamesGroup.visible = true;
    // Tight warm candle bounce pool onto dark honed travertine coffee table & open book
    const coffeeCandleLight = new PointLight(0xff9a38, 0.68, 2.1, 2.0);
    coffeeCandleLight.position.set(cxC, coffeeTopY + 0.22, czC);
    coffeeCandleLight.castShadow = false;
    group.add(coffeeCandleLight);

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

    // Hero tufted black leather lounge chair + round side table beside stone fireplace (table lamp removed for clean firelit mood)
    if (heroLoungeGlb) {
      const wrap = new Group();
      // Fit before hiding the lamp sub-mesh so chair & end table keep their exact original scale and floor grounding.
      fitToHeight(heroLoungeGlb, 1.56, false);
      const lampMeshes: Mesh[] = [];
      heroLoungeGlb.traverse((c) => {
        const m = c as Mesh;
        if (!m.isMesh) return;
        const meshName = (m.name || '').toLowerCase();
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        const isLampMat = mats.some((raw) => (raw?.name || '').toLowerCase().includes('lamp'));
        if (meshName.includes('lamp') || isLampMat) {
          lampMeshes.push(m);
        }
      });
      for (const lamp of lampMeshes) {
        lamp.visible = false;
        lamp.removeFromParent();
      }
      wrap.add(heroLoungeGlb);
      wrap.position.set(-2.45, 0.012, 1.24);
      wrap.rotation.y = 2.38;
      group.add(wrap);
      await yieldFrame();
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
      await yieldFrame();
    }

    // Ornate artist vintage brass-horn gramophone (1k optimized, stray Icosphere removed; Z-up -> Y-up!)
    phonograph.group.name = 'phonographGroup';
    phonograph.group.position.set(-4.04, cabinetTopY - 0.004, 1.68);
    phonograph.group.rotation.y = Math.PI * 0.36;
    if (heroPhonoGlb) {
      for (const ch of phonograph.group.children) {
        if (ch !== phonograph.hitMesh) ch.visible = false;
      }
      const pWrap = new Group();
      heroPhonoGlb.rotation.x = Math.PI / 2;
      fitToHeight(heroPhonoGlb, 0.64, false);
      heroPhonoGlb.traverse((c) => {
        if (c.name.toLowerCase().includes('vinyl_disk')) heroVinylRef = c;
      });
      pWrap.add(heroPhonoGlb);
      phonograph.group.add(pWrap);
    }
    group.add(phonograph.group);
    interactables.push({
      mesh: phonograph.hitMesh,
      payload: { kind: 'phonograph', label: 'Vintage Phonograph · Play Music' },
      setHover: (h) => phonograph.setHover(h),
    });

    if (oilLampGlb) {
      const wrap = new Group();
      fitToHeight(oilLampGlb, 0.3, false);
      wrap.add(oilLampGlb);
      wrap.position.set(-3.66, mantelTopY - 0.004, 0.14);
      group.add(wrap);

      // Reuse scanned antique brass & glass oil lamp tucked neatly between 03 Velora & 04 AgriFlow plaques (0 extra bytes!)
      const credOilLamp = oilLampGlb.clone(true);
      const credOilWrap = new Group();
      credOilWrap.name = 'craft-credenza-antique-lamp';
      fitToHeight(credOilLamp, 0.29, false);
      credOilWrap.add(credOilLamp);
      credOilWrap.position.set(1.44, credH - 0.002, -3.50);
      credOilWrap.rotation.y = 0.42;
      group.add(credOilWrap);
      // Warm 3D teardrop flame seated cleanly at the wick inside the oil lamp's glass chimney
      const cFlameGeo = new SphereGeometry(0.011, 12, 10);
      cFlameGeo.scale(0.66, 1.85, 0.66);
      const cFlameMat = new MeshBasicMaterial({ color: new Color(2.8, 1.65, 0.55) });
      disposableMaterials.push(cFlameMat);
      const cFlame = new Mesh(cFlameGeo, cFlameMat);
      cFlame.position.set(1.44, credH + 0.195, -3.50);
      group.add(cFlame);
    }

    // ── Gallery Wall: Crisp Mitered Museum Frames + 4 Focused Picture Lights (South-West z = +3.78) ──
    const galWalnutMat = new MeshStandardMaterial({
      color: '#3c291d',
      roughness: 0.46,
      metalness: 0.06,
      envMapIntensity: 0.95,
    });
    const galPasseMat = new MeshStandardMaterial({
      color: '#f2e6d2',
      map: ragMatTex,
      emissive: new Color('#dfc9a4'),
      emissiveMap: ragMatTex,
      emissiveIntensity: 0.18,
      roughness: 0.92,
      metalness: 0.0,
    });
    disposableMaterials.push(galWalnutMat, galPasseMat);

    const buildMiteredBarGeo = (
      outerSpan: number,
      barWidth: number,
      depth: number,
      bevel = 0.002
    ): ExtrudeGeometry => {
      const halfOut = outerSpan * 0.5;
      const halfIn = halfOut - barWidth;
      const s = new Shape();
      s.moveTo(-halfOut, barWidth * 0.5);
      s.lineTo(halfOut, barWidth * 0.5);
      s.lineTo(halfIn, -barWidth * 0.5);
      s.lineTo(-halfIn, -barWidth * 0.5);
      s.closePath();
      const geo = new ExtrudeGeometry(s, {
        depth,
        bevelEnabled: bevel > 0,
        bevelThickness: bevel,
        bevelSize: bevel,
        bevelSegments: 2,
      });
      return geo;
    };

    const addMiteredRect = (
      parent: Group,
      outerW: number,
      outerH: number,
      barW: number,
      depth: number,
      zStart: number,
      mat: MeshStandardMaterial,
      bevel = 0.002
    ) => {
      const topGeo = buildMiteredBarGeo(outerW, barW, depth, bevel);
      const top = new Mesh(topGeo, mat);
      top.position.set(0, outerH * 0.5 - barW * 0.5, zStart);
      const bot = new Mesh(topGeo, mat);
      bot.rotation.z = Math.PI;
      bot.position.set(0, -outerH * 0.5 + barW * 0.5, zStart);

      const sideGeo = buildMiteredBarGeo(outerH, barW, depth, bevel);
      const left = new Mesh(sideGeo, mat);
      left.rotation.z = Math.PI * 0.5;
      left.position.set(-outerW * 0.5 + barW * 0.5, 0, zStart);
      const right = new Mesh(sideGeo, mat);
      right.rotation.z = -Math.PI * 0.5;
      right.position.set(outerW * 0.5 - barW * 0.5, 0, zStart);

      parent.add(top, bot, left, right);
    };

    const galleryLoads: Array<Promise<void>> = [];
    for (const item of GALLERY_ITEMS) {
      const frameWrap = new Group();
      frameWrap.position.set(item.wallPos[0], item.wallPos[1], item.wallPos[2]);
      frameWrap.rotation.y = Math.PI;

      const artW = (item.portrait ? 0.54 : 0.82) * item.frameScale;
      const artH = (item.portrait ? 0.78 : 0.6) * item.frameScale;
      const targetAspect = artW / artH;

      const passeMargin = 0.055;
      const matW = artW + passeMargin * 2;
      const matH = artH + passeMargin * 2;
      const brassW = 0.01;
      const brassOuterW = matW + brassW * 2;
      const brassOuterH = matH + brassW * 2;
      const walnutW = 0.034;
      const walnutOuterW = brassOuterW + walnutW * 2;
      const walnutOuterH = brassOuterH + walnutW * 2;

      // Backing board (z = 0.000 .. +0.014)
      const backing = new Mesh(new BoxGeometry(walnutOuterW - 0.02, walnutOuterH - 0.02, 0.014), darkTrimMat);
      backing.position.z = 0.007;
      frameWrap.add(backing);

      // Recessed unfiltered photo plane behind deep stepped museum passe-partout matte (z = 0.018)
      const picMat = new MeshStandardMaterial({
        color: '#383838',
        emissive: new Color(0xf0e5d2),
        emissiveIntensity: 0.44,
        roughness: 0.46,
      });
      disposableMaterials.push(picMat);
      const pic = new Mesh(new PlaneGeometry(artW, artH), picMat);
      pic.position.z = 0.018;
      frameWrap.add(pic);

      // Deep archival textured cotton-rag passe-partout matte (stepped forward off print for real rabbet shadow!)
      const passeThick = 0.012;
      const passeZ = 0.034;
      const pTop = new Mesh(new BoxGeometry(matW, passeMargin, passeThick), galPasseMat);
      pTop.position.set(0, artH * 0.5 + passeMargin * 0.5, passeZ);
      const pBot = new Mesh(new BoxGeometry(matW, passeMargin, passeThick), galPasseMat);
      pBot.position.set(0, -(artH * 0.5 + passeMargin * 0.5), passeZ);
      const pLeft = new Mesh(new BoxGeometry(passeMargin, artH, passeThick), galPasseMat);
      pLeft.position.set(-(artW * 0.5 + passeMargin * 0.5), 0, passeZ);
      const pRight = new Mesh(new BoxGeometry(passeMargin, artH, passeThick), galPasseMat);
      pRight.position.set(artW * 0.5 + passeMargin * 0.5, 0, passeZ);
      frameWrap.add(pTop, pBot, pLeft, pRight);

      // Slim aged-brass inner fillet (z = 0.036 .. +0.056)
      const hoverMat = new MeshStandardMaterial({
        color: '#8d7142',
        emissive: new Color('#b88948'),
        emissiveIntensity: 0.06,
        roughness: 0.36,
        metalness: 0.78,
      });
      disposableMaterials.push(hoverMat);
      addMiteredRect(frameWrap, brassOuterW, brassOuterH, brassW, 0.02, 0.036, hoverMat, 0.001);

      // Deeper grained dark oiled-walnut outer museum molding (4 true 45° mitered bars, depth 0.088 m)
      addMiteredRect(frameWrap, walnutOuterW, walnutOuterH, walnutW, 0.088, 0.002, frameWoodMat, 0.003);

      // Slim aged-brass gallery picture-light bar above each frame (real light baked in Cycles Gallery_PicLight_*!)
      const galPicLight = new Group();
      galPicLight.position.set(0, walnutOuterH * 0.5 + 0.12, 0.14);
      const barLen = item.portrait ? 0.34 : 0.46;
      const gArmL = new Mesh(new BoxGeometry(0.016, 0.016, 0.14), hoverMat);
      gArmL.position.set(-barLen * 0.3, 0, -0.06);
      const gArmR = new Mesh(new BoxGeometry(0.016, 0.016, 0.14), hoverMat);
      gArmR.position.set(barLen * 0.3, 0, -0.06);
      const gBarTube = new Mesh(new CylinderGeometry(0.014, 0.014, barLen, 12), hoverMat);
      gBarTube.rotation.z = Math.PI / 2;
      gBarTube.position.set(0, 0, 0.01);
      const gBulbRod = new Mesh(new CylinderGeometry(0.011, 0.011, barLen - 0.06, 10), pictureLightBulbMat);
      gBulbRod.rotation.z = Math.PI / 2;
      gBulbRod.position.set(0, -0.011, 0.014);
      galPicLight.add(gArmL, gArmR, gBarTube, gBulbRod);
      frameWrap.add(galPicLight);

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
              picMat.emissiveMap = t;
              picMat.color.setHex(0x383838);
              picMat.emissive.setHex(0xf0e5d2);
              picMat.emissiveIntensity = 0.44;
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
          hoverMat.emissiveIntensity = h ? 1.05 : 0.14;
        },
      });
    }
    await Promise.all(galleryLoads);
    } finally {
      // Terminate Draco WASM worker pool immediately once all Stage-2 GLBs finish parsing.
      draco.dispose();
    }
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
  let allowVolumetrics = true;
  let isLowTier = false;
  let isHighTier = true;
  const isCoarseMobile =
    typeof window !== 'undefined' &&
    window.matchMedia('(hover: none), (pointer: coarse)').matches;

  const setQuality = (cfg: QualityTierConfig) => {
    contactShadowGroup.visible = cfg.useContactShadows;
    allowVolumetrics = cfg.enableVolumetrics;
    isLowTier = cfg.tier === 'low';
    isHighTier = cfg.tier === 'high';
    motePoints.visible = cfg.enableVolumetrics;
    const sCount = cfg.tier === 'low' ? 6 : cfg.tier === 'medium' ? 12 : fbSparkCount;
    fbSparkGeo.setDrawRange(0, sCount);
    for (const gm of windowGlassMeshes) {
      gm.material = isLowTier ? glassLiteMat : glassPaneMat;
    }
    const targetAniso = Math.min(cfg.maxAnisotropy, 16);
    for (const ct of [...craftTextures, ...rugTextures]) {
      if (ct.anisotropy !== targetAniso) {
        ct.anisotropy = targetAniso;
        ct.needsUpdate = true;
      }
    }
    for (const dt of [jPageTexRef, rPageTexRef, roomLightMapRef]) {
      if (dt && dt.anisotropy !== targetAniso) {
        dt.anisotropy = targetAniso;
        dt.needsUpdate = true;
      }
    }
  };

  /** Captures one static 128x128 CubeCamera reflection probe + LightProbe SH bounce of the interior cabin. */
  const captureReflectionProbe = async (renderer: WebGLRenderer, scene: Scene): Promise<void> => {
    if (probeCaptured || !isHighTier || isCoarseMobile) return;
    probeCaptured = true;
    const prevVis = windowGlassMeshes.map((m) => m.visible);
    for (const m of windowGlassMeshes) m.visible = false;
    cubeCamera.update(renderer, scene);
    for (let i = 0; i < windowGlassMeshes.length; i++) {
      windowGlassMeshes[i]!.visible = prevVis[i]!;
    }
    glassPaneMat.uniforms.uHasProbe!.value = 1.0;
    try {
      const generated = await LightProbeGenerator.fromCubeRenderTarget(renderer, probeRT);
      interiorLightProbe.sh.copy(generated.sh);
      interiorLightProbe.intensity = 0.42;
    } catch {
      // Keep default zero-SH LightProbe if async GPU readback is unavailable
    }
  };

  const phonograph = buildVintagePhonograph(walnutMat);

  const GLASS_MOOD_PRESETS: Record<MoodPresetId, { refl: number; frost: number }> = {
    night: { refl: 0.16, frost: 0.04 },
    dusk: { refl: 0.08, frost: 0.02 },
    dawn: { refl: 0.04, frost: 0.035 },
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

    // Tint detailed 13-tier Douglas-fir silhouettes with cool misty slate-blue depth (never flat paper-cutout black!)
    pineNeedleMat.color.setRGB(
      0.06 + mood.skyHorizon.r * 0.26,
      0.08 + mood.skyHorizon.g * 0.30,
      0.11 + mood.skyHorizon.b * 0.34
    );
    deskSkyMat.uniforms.uTime!.value = time;
    const gPreset = GLASS_MOOD_PRESETS[moodId];
    glassPaneMat.uniforms.uTime!.value = time;
    glassPaneMat.uniforms.uInteriorReflStrength!.value = gPreset.refl;
    glassPaneMat.uniforms.uFrostOpacity!.value = gPreset.frost;
    if (playback) {
      phonograph.updatePlayback(safeDt, playback);
      if (heroVinylRef && playback.playing) {
        // vinyl_disk lies in local XY inside Z-up hero_phonograph.glb -> spin around local Z
        heroVinylRef.rotation.z -= 3.49 * safeDt;
      }
    }

    // Richer deep-amber firelight casting warm antique sheen across leather, brass horn & stone bevels
    const flicker = computeBonfireFlicker(time, 1.0);
    const stokeBoost = 1.0 + stokeEnergy * 1.15 + (logsHovered ? 0.18 : 0);
    hearthLight.intensity = (3.25 + mood.lanternIntensity * 0.28) * flicker * stokeBoost;
    const hShift = (flicker - 0.72) * 0.07;
    hearthLight.color.setRGB(
      1.0,
      Math.max(0.45, Math.min(0.56, 0.48 + hShift)),
      Math.max(0.14, Math.min(0.24, 0.17 + hShift * 0.35))
    );
    charLogMat.emissiveIntensity = (0.012 + flicker * 0.022) * (1.0 + stokeEnergy * 1.4);
    fireboxEmberMat.uniforms.uTime!.value = time;
    fireboxEmberMat.uniforms.uStoke!.value = stokeEnergy;
    hearthFire.update(time, (1.0 + stokeEnergy * 0.42) * (0.94 + flicker * 0.16));
    moonWinMat.uniforms.uTime!.value = time;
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
    // Active interior PointLights capped strictly at 3 (hearthLight + rolltopLampLight + coffeeCandleLight)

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

    // Pure GPU vertex-shader drift for dust motes inside desk lamp cone
    if (allowVolumetrics) {
      moteMat.uniforms.uTime!.value = time;
    }
  };

  const disposeTextureSafe = (t: Texture) => {
    const bmp = (t.source as { data?: unknown } | undefined)?.data as { close?: () => void } | undefined;
    if (bmp && typeof bmp.close === 'function') {
      try {
        bmp.close();
      } catch {
        // Ignore already-closed ImageBitmap
      }
    }
    t.dispose();
  };

  const dispose = () => {
    group.traverse((obj) => {
      const m = obj as Mesh;
      if (m.geometry) m.geometry.dispose();
    });
    for (const t of disposableTextures) disposeTextureSafe(t);
    for (const m of disposableMaterials) m.dispose();
    floorPbr.dispose();
    wallPbr.dispose();
    beamPbr.dispose();
    stonePbr.dispose();
    steamGeo.dispose();
    steamMat.dispose();
    moteGeo.dispose();
    moteMat.dispose();
    hearthFire.dispose();
    moonWinGeo.dispose();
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
