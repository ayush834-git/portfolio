import {
  AdditiveBlending,
  Box3,
  BoxGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  PointLight,
  ShaderMaterial,
  Shape,
  SphereGeometry,
  Texture,
  Vector3,
} from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { createPbrMaterial, ensureAoUvOnObject } from '../loaders/pbrMaterial.ts';
import type { MoodState } from '../mood.ts';
import type { ProceduralTextureLibrary } from '../textures.ts';
import { getGroundHeight } from './terrain.ts';

export interface CabinRig {
  group: Group;
  anchorGroup: Group;
  chimneyTopWorld: Vector3;
  lanternWorld: Vector3;
  ready: Promise<void>;
  update: (time: number, mood: MoodState) => void;
  dispose: () => void;
}

/**
 * Interior Mapping GLSL shader: creates fake 3D parallax room depth behind
 * flat mullioned cabin windows with warm lamp/bookshelf silhouette & Fresnel glass.
 */
function createInteriorWindowMaterial(variant: number): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: {
      uGlow: { value: 1.0 },
      uTime: { value: 0.0 },
      uVariant: { value: variant },
      uSkyTint: { value: new Color('#3c5674') },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vLocalPos;
      varying vec3 vLocalViewDir;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vLocalPos = position;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        // Orthonormal inverse transform (GLSL ES 1.00 safe — zero inverse() dependency!)
        vec3 rel = cameraPosition - modelMatrix[3].xyz;
        vec3 camLocal = vec3(
          dot(rel, modelMatrix[0].xyz) / max(0.0001, dot(modelMatrix[0].xyz, modelMatrix[0].xyz)),
          dot(rel, modelMatrix[1].xyz) / max(0.0001, dot(modelMatrix[1].xyz, modelMatrix[1].xyz)),
          dot(rel, modelMatrix[2].xyz) / max(0.0001, dot(modelMatrix[2].xyz, modelMatrix[2].xyz))
        );
        vLocalViewDir = normalize(position - camLocal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uGlow;
      uniform float uTime;
      uniform float uVariant;
      uniform vec3 uSkyTint;
      varying vec2 vUv;
      varying vec3 vLocalPos;
      varying vec3 vLocalViewDir;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      void main() {
        // Normalize ray inside virtual cabin room box [-0.5..0.5, -0.5..0.5, -1.35..0]
        vec3 p = vec3(vUv.x - 0.5, vUv.y - 0.5, 0.0);
        vec3 d = normalize(vLocalViewDir);
        d.z = min(-0.08, d.z); // ensure inward direction

        float depth = 1.25;
        vec3 invD = 1.0 / vec3(
          abs(d.x) < 0.001 ? 0.001 : d.x,
          abs(d.y) < 0.001 ? 0.001 : d.y,
          d.z
        );

        float tX = ((d.x > 0.0 ? 0.5 : -0.5) - p.x) * invD.x;
        float tY = ((d.y > 0.0 ? 0.5 : -0.5) - p.y) * invD.y;
        float tZ = (-depth - p.z) * invD.z;
        float tHit = min(min(tX, tY), tZ);

        vec3 hit = p + d * tHit;
        float isBack = step(tZ - 0.002, min(tX, tY));
        float isFloor = step(tY - 0.002, tX) * (1.0 - isBack) * step(d.y, 0.0);
        float isCeil = step(tY - 0.002, tX) * (1.0 - isBack) * step(0.0, d.y);

        // Warm cedar interior planks
        float plank = 0.85 + 0.15 * sin((hit.y * 28.0) + hash(vec2(floor(hit.y * 14.0), 2.0)));
        vec3 wallCol = vec3(0.46, 0.25, 0.12) * plank;
        vec3 floorCol = vec3(0.32, 0.17, 0.09) * (0.85 + 0.15 * sin(hit.x * 36.0));
        vec3 ceilCol = vec3(0.36, 0.20, 0.10);

        vec3 room = mix(wallCol, floorCol, isFloor);
        room = mix(room, ceilCol, isCeil);

        // Warm soft lamp pool + subtle flicker (hearth warmth!)
        float flicker = 0.94 + 0.06 * sin(uTime * 3.1 + uVariant * 4.0) * sin(uTime * 1.7 + 0.5);
        vec2 lampCenter = mix(vec2(0.16, -0.05), vec2(-0.18, -0.08), uVariant);
        float lampDist = length(hit.xy - lampCenter);
        float lampFalloff = exp(-lampDist * 2.55);

        // Variant 0: Bookshelf silhouette on back wall; Variant 1: Desk lamp & framed print
        float silhouette = 1.0;
        if (isBack > 0.5) {
          if (uVariant < 0.5) {
            // Soft out-of-focus bookshelf bands behind frosted/warm glass
            float shelves = 0.68 + 0.32 * smoothstep(0.06, 0.18, abs(fract(hit.y * 4.5) - 0.5));
            float books = 0.78 + 0.22 * hash(vec2(floor(hit.x * 16.0), floor(hit.y * 4.5)));
            float shelfArea = smoothstep(-0.46, -0.34, hit.x) * smoothstep(0.14, 0.02, hit.x)
                            * smoothstep(-0.46, -0.34, hit.y) * smoothstep(0.42, 0.28, hit.y);
            silhouette = mix(1.0, 0.58 * shelves * books, shelfArea);
          } else {
            // Brass lamp shade glow cone & soft desk horizon
            float shade = smoothstep(0.12, 0.015, length(vec2((hit.x - lampCenter.x) * 1.15, hit.y - lampCenter.y - 0.08)));
            room += vec3(1.15, 0.72, 0.32) * shade * 0.85;
            float desk = smoothstep(-0.18, -0.26, hit.y) * smoothstep(-0.42, -0.30, hit.x) * smoothstep(0.44, 0.32, hit.x);
            silhouette = mix(1.0, 0.62, desk);
          }
        }

        vec3 warmBounce = vec3(1.18, 0.62, 0.24) * (0.24 + 1.05 * lampFalloff) * silhouette * flicker;
        // Soft edge AO near frame + curtain-like corner warmth
        float edgeAO = smoothstep(0.0, 0.22, vUv.x) * smoothstep(1.0, 0.78, vUv.x)
                     * smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.78, vUv.y);
        vec3 interior = (room * 0.42 + warmBounce * 0.78) * uGlow * (0.58 + 0.42 * edgeAO);

        // Glass Fresnel reflecting cool sky/twilight exterior (clamp avoids pow(0) NaN!)
        vec3 V = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(max(1.0 - max(dot(normalize(vWorldNormal), V), 0.0), 0.0001), 3.0);
        vec3 finalCol = mix(interior, uSkyTint * 0.72, fresnel * 0.46);

        gl_FragColor = vec4(clamp(finalCol, 0.0, 5.0), 1.0);
      }
    `,
    side: DoubleSide,
  });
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
  paneMat: ShaderMaterial
): void {
  const win = new Group();
  win.position.set(x, y, z);
  win.rotation.y = rotY;

  const pane = new Mesh(new PlaneGeometry(width, height), paneMat);
  pane.position.z = 0.02;
  win.add(pane);

  // Outer perimeter casing frame
  const t = 0.09;
  const d = 0.1;
  const top = new Mesh(new BoxGeometry(width + t * 2, t, d), trimMat);
  top.position.set(0, height / 2 + t / 2, 0.03);
  const bot = new Mesh(new BoxGeometry(width + t * 2.6, t * 1.15, d + 0.05), trimMat);
  bot.position.set(0, -height / 2 - t / 2, 0.05);
  const left = new Mesh(new BoxGeometry(t, height, d), trimMat);
  left.position.set(-width / 2 - t / 2, 0, 0.03);
  const right = new Mesh(new BoxGeometry(t, height, d), trimMat);
  right.position.set(width / 2 + t / 2, 0, 0.03);
  win.add(top, bot, left, right);

  // Cross mullions (classic double-hung cabin grid)
  const vBar = new Mesh(new BoxGeometry(0.042, height, 0.045), trimMat);
  vBar.position.z = 0.04;
  const hBar = new Mesh(new BoxGeometry(width, 0.048, 0.045), trimMat);
  hBar.position.z = 0.04;
  win.add(vBar, hBar);

  parent.add(win);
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
      if ((child as Mesh).isMesh) {
        child.castShadow = true;
        child.receiveShadow = true;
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

export function buildCabin(
  textures: ProceduralTextureLibrary,
  maxAnisotropy = 8,
  onRockGlbLoaded?: (root: Group) => void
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
    color: new Color('#1b1d1e'),
    roughness: 0.42,
    metalness: 0.82,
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

  const pbrReady = Promise.all([planksPbr.ready, stonePbr.ready]).then(() => {
    applyRepeatVariant(deckMat, cedarMat, 3.2, 1.4, clonedTextures, '#d6c0a8');
    applyRepeatVariant(beamMat, cedarMat, 1.6, 1.0, clonedTextures, '#7b5c43');
    applyRepeatVariant(stonePierMat, stonePlinthMat, 0.65, 0.65, clonedTextures);
    applyRepeatVariant(stoneChimneyMat, stonePlinthMat, 0.8, 2.8, clonedTextures);
    applyRepeatVariant(stoneCapMat, stonePlinthMat, 0.9, 0.4, clonedTextures);
  });

  const winMatLeft = createInteriorWindowMaterial(0.0);
  const winMatRight = createInteriorWindowMaterial(1.0);
  const winMatSide = createInteriorWindowMaterial(0.85);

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
  anchorGroup.add(plinth);

  // Porch deck apron & stone piers
  const deckY = plinthH + 0.06;
  for (const px of [-3.15, -1.05, 1.05, 3.15]) {
    const pier = new Mesh(new BoxGeometry(0.46, plinthH + 0.25, 0.46), stonePierMat);
    pier.position.set(px, plinthH / 2 - 0.14, porchZCenter + porchD / 2 - 0.28);
    pier.castShadow = true;
    pier.receiveShadow = true;
    anchorGroup.add(pier);
  }
  const deck = new Mesh(new BoxGeometry(bodyW + 0.46, 0.14, porchD + 0.24), deckMat);
  deck.position.set(0, deckY, porchZCenter);
  deck.castShadow = true;
  deck.receiveShadow = true;
  anchorGroup.add(deck);

  // Dark recessed porch rim fascia
  const rim = new Mesh(new BoxGeometry(bodyW + 0.5, 0.16, porchD + 0.26), beamMat);
  rim.position.set(0, deckY - 0.13, porchZCenter);
  rim.castShadow = true;
  anchorGroup.add(rim);

  // 3 chunky slab timber front steps descending to trail (+Z)
  for (let s = 0; s < 3; s++) {
    const stepW = 2.25 + s * 0.1;
    const stepD = 0.38;
    const stepH = 0.16;
    const step = new Mesh(new BoxGeometry(stepW, stepH, stepD), deckMat);
    step.position.set(-0.55, deckY - 0.15 - s * 0.19, porchZCenter + porchD / 2 + 0.28 + s * 0.34);
    step.castShadow = true;
    step.receiveShadow = true;
    anchorGroup.add(step);
  }

  // 2. Main cabin body & pitched gable walls
  const body = new Mesh(new BoxGeometry(bodyW, wallH, bodyD), cedarMat);
  body.position.set(0, deckY + wallH / 2, bodyZ);
  body.castShadow = true;
  body.receiveShadow = true;
  anchorGroup.add(body);

  // Corner timber pilasters
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const corner = new Mesh(new BoxGeometry(0.18, wallH + 0.08, 0.18), beamMat);
      corner.position.set(sx * (bodyW / 2 - 0.02), deckY + wallH / 2, bodyZ + sz * (bodyD / 2 - 0.02));
      corner.castShadow = true;
      anchorGroup.add(corner);
    }
  }

  // Extruded gable triangle walls (front & back of cabin body)
  const gableShape = new Shape();
  gableShape.moveTo(-bodyW / 2, 0);
  gableShape.lineTo(bodyW / 2, 0);
  gableShape.lineTo(0, ridgeExtra);
  gableShape.closePath();

  const gableGeo = new ExtrudeGeometry(gableShape, { depth: bodyD, bevelEnabled: false });
  gableGeo.translate(0, 0, -bodyD / 2);
  const gables = new Mesh(gableGeo, cedarMat);
  gables.position.set(0, deckY + wallH, bodyZ);
  gables.castShadow = true;
  gables.receiveShadow = true;
  anchorGroup.add(gables);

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
    anchorGroup.add(slab);

    // Dark painted fascia trim board
    const fascia = new Mesh(new BoxGeometry(slopeLen + 0.05, 0.22, 0.08), beamMat);
    fascia.position.set(
      side * Math.cos(roofSlope) * (slopeLen / 2),
      deckY + wallH + ridgeExtra - Math.sin(roofSlope) * (slopeLen / 2) + 0.06,
      roofEndZ - 0.03
    );
    fascia.rotation.z = -side * roofSlope;
    anchorGroup.add(fascia);
  }

  // Heavy ridge beam cap running full length
  const ridgeCap = new Mesh(new BoxGeometry(0.28, 0.24, roofLenZ + 0.1), beamMat);
  ridgeCap.position.set(0, deckY + wallH + ridgeExtra + 0.16, roofMidZ);
  ridgeCap.castShadow = true;
  anchorGroup.add(ridgeCap);

  // Exposed porch ceiling rafters under the gable overhang
  for (let i = 0; i < 6; i++) {
    const rz = bodyZ + bodyD / 2 + 0.25 + i * 0.52;
    for (const side of [-1, 1]) {
      const rafter = new Mesh(new BoxGeometry(slopeLen - 0.15, 0.12, 0.1), beamMat);
      rafter.position.set(
        side * Math.cos(roofSlope) * ((slopeLen - 0.15) / 2),
        deckY + wallH + ridgeExtra - Math.sin(roofSlope) * ((slopeLen - 0.15) / 2) - 0.02,
        rz
      );
      rafter.rotation.z = -side * roofSlope;
      anchorGroup.add(rafter);
    }
  }

  // 4. ICONIC FRONT KING-POST GABLE TRUSS (from Dawn Keyframe!)
  const trussZ = porchZCenter + porchD / 2 - 0.22;
  const tieBeam = new Mesh(new BoxGeometry(bodyW + 0.45, 0.24, 0.24), beamMat);
  tieBeam.position.set(0, deckY + wallH + 0.05, trussZ);
  tieBeam.castShadow = true;
  anchorGroup.add(tieBeam);

  const kingPost = new Mesh(new BoxGeometry(0.22, ridgeExtra - 0.18, 0.22), beamMat);
  kingPost.position.set(0, deckY + wallH + ridgeExtra * 0.48, trussZ);
  kingPost.castShadow = true;
  anchorGroup.add(kingPost);

  for (const side of [-1, 1]) {
    const strut = new Mesh(new BoxGeometry(0.16, 1.58, 0.18), beamMat);
    strut.position.set(side * 0.72, deckY + wallH + 0.65, trussZ);
    strut.rotation.z = -side * 0.82;
    strut.castShadow = true;
    anchorGroup.add(strut);
  }

  // 5. Porch chamfered posts, diagonal knee braces & railings
  const postPositions = [-3.15, 0.65, 3.15];
  const postZ = trussZ;
  for (const px of postPositions) {
    const post = new Mesh(new BoxGeometry(0.22, wallH + 0.08, 0.22), beamMat);
    post.position.set(px, deckY + wallH / 2 + 0.02, postZ);
    post.castShadow = true;
    post.receiveShadow = true;
    anchorGroup.add(post);

    // Diagonal knee braces connecting post up to tie beam
    if (px < 2.5) {
      const braceR = new Mesh(new BoxGeometry(0.11, 0.82, 0.12), beamMat);
      braceR.position.set(px + 0.28, deckY + wallH - 0.24, postZ);
      braceR.rotation.z = -Math.PI * 0.25;
      anchorGroup.add(braceR);
    }
    if (px > -2.5) {
      const braceL = new Mesh(new BoxGeometry(0.11, 0.82, 0.12), beamMat);
      braceL.position.set(px - 0.28, deckY + wallH - 0.24, postZ);
      braceL.rotation.z = Math.PI * 0.25;
      anchorGroup.add(braceL);
    }
  }

  // Front railing right section (leaves front stairs open on left-center!)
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

    const count = Math.max(2, Math.floor(len / 0.22));
    for (let i = 1; i < count; i++) {
      const bal = new Mesh(new BoxGeometry(0.048, 0.68, 0.048), beamMat);
      bal.position.set(-len / 2 + (len * i) / count, 0.53, 0);
      bal.castShadow = true;
      seg.add(bal);
    }
    anchorGroup.add(seg);
  };

  addRailingSegment(0.65, postZ, 3.15, postZ);
  addRailingSegment(-3.15, postZ, -1.72, postZ);
  addRailingSegment(-3.15, bodyZ + bodyD / 2, -3.15, postZ);
  addRailingSegment(3.15, bodyZ + bodyD / 2, 3.15, postZ);

  // 6. Dry-stacked cobblestone chimney piercing side roof eave
  const chimney = new Mesh(new BoxGeometry(0.95, wallH + ridgeExtra + 1.35, 1.05), stoneChimneyMat);
  chimney.position.set(bodyW / 2 - 0.15, deckY + (wallH + ridgeExtra + 0.5) * 0.5, bodyZ - 0.9);
  chimney.castShadow = true;
  chimney.receiveShadow = true;
  anchorGroup.add(chimney);

  const chimneyCap = new Mesh(new BoxGeometry(1.16, 0.16, 1.24), stoneCapMat);
  chimneyCap.position.set(bodyW / 2 - 0.15, deckY + wallH + ridgeExtra + 0.94, bodyZ - 0.9);
  anchorGroup.add(chimneyCap);

  const flue = new Mesh(new CylinderGeometry(0.18, 0.22, 0.36, 12), ironMat);
  flue.position.set(bodyW / 2 - 0.15, deckY + wallH + ridgeExtra + 1.16, bodyZ - 0.9);
  anchorGroup.add(flue);

  // 7. Slightly AJAR heavy plank front door + golden interior light wedge!
  const doorW = 1.04;
  const doorH = 2.08;
  const frontWallZ = bodyZ + bodyD / 2;

  const doorWarmBack = new Mesh(
    new PlaneGeometry(doorW - 0.04, doorH - 0.04),
    new MeshBasicMaterial({ color: new Color(2.4, 1.35, 0.55) })
  );
  doorWarmBack.position.set(-0.55, deckY + doorH / 2 + 0.06, frontWallZ + 0.01);
  anchorGroup.add(doorWarmBack);

  // Door jamb frame
  const jTop = new Mesh(new BoxGeometry(doorW + 0.22, 0.12, 0.14), trimMat);
  jTop.position.set(-0.55, deckY + doorH + 0.1, frontWallZ + 0.05);
  const jL = new Mesh(new BoxGeometry(0.11, doorH + 0.08, 0.14), trimMat);
  jL.position.set(-0.55 - doorW / 2 - 0.055, deckY + doorH / 2 + 0.05, frontWallZ + 0.05);
  const jR = new Mesh(new BoxGeometry(0.11, doorH + 0.08, 0.14), trimMat);
  jR.position.set(-0.55 + doorW / 2 + 0.055, deckY + doorH / 2 + 0.05, frontWallZ + 0.05);
  anchorGroup.add(jTop, jL, jR);

  // Hinged door slab cracked inward/outward revealing sliver of golden light!
  const doorPivot = new Group();
  doorPivot.position.set(-0.55 - doorW / 2 + 0.02, deckY + 0.06, frontWallZ + 0.05);
  doorPivot.rotation.y = -0.34; // ~19.5° ajar!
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
  const knob = new Mesh(
    new SphereGeometry(0.045, 10, 10),
    new MeshStandardMaterial({ color: '#c79a52', roughness: 0.3, metalness: 0.85 })
  );
  knob.position.set(doorW - 0.14, 0.96, 0.065);
  doorPivot.add(knob);
  anchorGroup.add(doorPivot);

  // Soft additive golden light wedge spilled onto porch planks from ajar door
  const wedgeMat = new MeshBasicMaterial({
    color: new Color('#ffbb66'),
    transparent: true,
    opacity: 0.22,
    blending: AdditiveBlending,
    depthWrite: false,
    side: DoubleSide,
  });
  const doorWedge = new Mesh(new PlaneGeometry(0.95, 2.25), wedgeMat);
  doorWedge.rotation.x = -Math.PI / 2;
  doorWedge.rotation.z = -0.22;
  doorWedge.position.set(-0.18, deckY + 0.076, frontWallZ + 1.05);
  anchorGroup.add(doorWedge);

  const doorLight = new PointLight(0xffa94a, 0.8, 5.2, 2);
  doorLight.position.set(-0.28, deckY + 1.25, frontWallZ + 0.28);
  anchorGroup.add(doorLight);

  // 8. Interior Mapping Parallax Mullioned Windows (front left, front right, +X side large, rear accent!)
  addMullionedWindow(anchorGroup, -2.05, deckY + 1.48, frontWallZ, 0, 1.12, 1.38, trimMat, winMatLeft);
  addMullionedWindow(anchorGroup, 1.55, deckY + 1.48, frontWallZ, 0, 1.32, 1.38, trimMat, winMatRight);
  addMullionedWindow(anchorGroup, bodyW / 2, deckY + 1.5, bodyZ + 0.95, Math.PI / 2, 1.72, 1.26, trimMat, winMatSide);
  addMullionedWindow(anchorGroup, -bodyW / 2, deckY + 1.5, bodyZ + 0.4, -Math.PI / 2, 1.2, 1.15, trimMat, winMatLeft);
  addMullionedWindow(anchorGroup, -1.1, deckY + 1.55, bodyZ - bodyD / 2, Math.PI, 1.35, 1.15, trimMat, winMatRight);

  // 9. Swinging Wrought-Iron Hanging Porch Lantern + HDR Filament + Warm Bounce Light
  const lanternPivot = new Group();
  lanternPivot.position.set(0.18, deckY + wallH - 0.04, frontWallZ + 1.15);

  const chain = new Mesh(new CylinderGeometry(0.018, 0.018, 0.48, 6), ironMat);
  chain.position.y = -0.24;
  lanternPivot.add(chain);

  const hood = new Mesh(new CylinderGeometry(0.08, 0.2, 0.14, 4), ironMat);
  hood.rotation.y = Math.PI / 4;
  hood.position.y = -0.52;
  lanternPivot.add(hood);

  const glassMat = new MeshBasicMaterial({ color: new Color(3.2, 1.95, 0.78) });
  const glassCore = new Mesh(new BoxGeometry(0.18, 0.26, 0.18), glassMat);
  glassCore.position.y = -0.71;
  lanternPivot.add(glassCore);

  const baseCap = new Mesh(new BoxGeometry(0.22, 0.04, 0.22), ironMat);
  baseCap.position.y = -0.85;
  lanternPivot.add(baseCap);

  const lanternLight = new PointLight(0xffb454, 1.4, 9.5, 1.75);
  lanternLight.position.set(0, -0.7, 0);
  lanternLight.castShadow = false;
  lanternPivot.add(lanternLight);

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
  for (let row = 0; row < 4; row++) {
    const count = 9 - (row % 2);
    for (let i = 0; i < count; i++) {
      const log = new Mesh(logGeo, [logMat, logEndMat, logEndMat]);
      const zOff = -0.88 + i * 0.21 + (row % 2) * 0.1;
      log.position.set((nextR() - 0.5) * 0.08, 0.14 + row * 0.18, zOff);
      log.rotation.x = nextR() * Math.PI;
      log.scale.setScalar(0.84 + nextR() * 0.34);
      log.castShadow = true;
      log.receiveShadow = true;
      rack.add(log);
    }
  }
  anchorGroup.add(rack);

  const propsGroup = new Group();
  propsGroup.name = 'cc0-stage1-props';
  group.add(propsGroup);

  const loadProps = async () => {
    const gltfLoader = await createMeshoptGLTFLoader();
    const [lanternGlb, stoolGlb, fernGlb, rocksGlb] = await Promise.all([
      loadMeshoptProp('./models/Lantern_01.glb', gltfLoader),
      loadMeshoptProp('./models/wooden_stool_01.glb', gltfLoader),
      loadMeshoptProp('./models/fern_02.glb', gltfLoader),
      loadMeshoptProp('./models/rock_moss_set_01.glb', gltfLoader),
    ]);

    // 1. Replace blocky hanging lantern housing with photographed Poly Haven Lantern_01.glb
    if (lanternGlb) {
      hood.visible = false;
      baseCap.visible = false;
      glassCore.scale.setScalar(0.55);
      glassCore.position.y = -0.68;
      const lanternWrap = new Group();
      lanternWrap.position.y = -0.46;
      fitPropToTargetHeight(lanternGlb, 0.44, 'top');
      lanternWrap.add(lanternGlb);
      lanternPivot.add(lanternWrap);
    }

    // 2. Replace primitive porch stool with Poly Haven wooden_stool_01.glb + flush ceramic mug
    if (stoolGlb) {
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

    // 3. Hero fern_02.glb clumps hugging porch plinth, steps, and trail edges
    if (fernGlb) {
      const fernSpots: Array<[number, number, number, number]> = [
        [-3.95, 2.95, 0.56, 0.4],
        [-4.25, 1.35, 0.48, 1.9],
        [3.85, 2.6, 0.62, 2.5],
        [4.15, 0.85, 0.52, 0.8],
        [-2.75, 4.95, 0.5, 1.2],
        [1.95, 4.85, 0.58, 3.4],
        [-3.3, 5.85, 0.64, 0.7],
        [6.1, 6.5, 0.56, 4.1],
        [-1.85, 8.2, 0.54, 2.2],
        [2.45, 9.2, 0.6, 5.0],
      ];
      for (const [fx, fz, h, rotY] of fernSpots) {
        const wrapper = new Group();
        const clone = fernGlb.clone(true);
        fitPropToTargetHeight(clone, h, 'bottom');
        wrapper.add(clone);
        wrapper.position.set(fx, getGroundHeight(fx, fz) - groundY - 0.02, fz);
        wrapper.rotation.y = rotY;
        propsGroup.add(wrapper);
      }
    }

    // 4. Hero mossy rock sets anchoring porch corners, chimney base, and clearing edge
    if (rocksGlb) {
      onRockGlbLoaded?.(rocksGlb);
      const rockSpots: Array<[number, number, number, number]> = [
        [-4.6, 4.2, 0.68, 0.5],
        [4.7, 3.6, 0.74, 2.1],
        [4.55, -2.2, 0.82, 3.6],
        [-5.2, -1.6, 0.72, 1.4],
        [1.9, 7.6, 0.48, 0.9],
        [-3.45, 7.6, 0.52, 4.4],
      ];
      for (const [rx, rz, h, rotY] of rockSpots) {
        const wrapper = new Group();
        const clone = rocksGlb.clone(true);
        fitPropToTargetHeight(clone, h, 'bottom');
        wrapper.add(clone);
        wrapper.position.set(rx, getGroundHeight(rx, rz) - groundY - 0.06, rz);
        wrapper.rotation.y = rotY;
        propsGroup.add(wrapper);
      }
    }
  };

  // Ensure every procedural cabin geometry carries uv1 so aoMap samples properly.
  ensureAoUvOnObject(anchorGroup);

  const ready = Promise.all([pbrReady, loadProps()]).then(() => undefined);

  const chimneyTopWorld = new Vector3(bodyW / 2 - 0.15, groundY + deckY + wallH + ridgeExtra + 1.38, bodyZ - 0.9);
  const lanternWorld = new Vector3(0.18, groundY + deckY + wallH - 0.72, frontWallZ + 1.15);

  const update = (time: number, mood: MoodState) => {
    // Organic wind pendulum on porch lantern
    lanternPivot.rotation.z = Math.sin(time * 1.15) * 0.032 + Math.sin(time * 2.3) * 0.008;
    lanternPivot.rotation.x = Math.cos(time * 0.92) * 0.018;

    const flicker = 0.92 + 0.08 * Math.sin(time * 5.8) * Math.sin(time * 2.9 + 1.1);
    // Warm amber bounce on underside porch rafters matching golden-hour mood
    lanternLight.intensity = (1.1 + mood.lanternIntensity * 4.4) * flicker;
    doorLight.intensity = (0.45 + mood.doorLightIntensity * 2.0) * flicker;

    const glowScale = 0.5 + mood.lanternIntensity * 0.72;
    glassMat.color.setRGB(2.8 * glowScale, 1.65 * glowScale, 0.65 * glowScale);
    wedgeMat.opacity = Math.min(0.22, mood.doorLightIntensity * 0.062);

    const skyTint = new Color(mood.skyMid.r, mood.skyMid.g, mood.skyMid.b);
    for (const mat of [winMatLeft, winMatRight, winMatSide]) {
      mat.uniforms.uTime!.value = time;
      mat.uniforms.uGlow!.value = mood.windowGlow * 0.86;
      mat.uniforms.uSkyTint!.value.copy(skyTint);
    }
  };

  const dispose = () => {
    group.traverse((obj) => {
      const m = obj as Mesh;
      if (m.geometry) m.geometry.dispose();
    });
    for (const tex of clonedTextures) tex.dispose();
    planksPbr.dispose();
    stonePbr.dispose();
    for (const mat of [
      deckMat, beamMat, trimMat, ironMat, shingleMat,
      stonePierMat, stoneChimneyMat, stoneCapMat,
      winMatLeft, winMatRight, winMatSide, wedgeMat, glassMat, logMat, logEndMat,
    ]) {
      mat.dispose();
    }
  };

  return { group, anchorGroup, chimneyTopWorld, lanternWorld, ready, update, dispose };
}
