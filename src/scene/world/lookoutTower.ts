import {
  AdditiveBlending,
  BoxGeometry,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Euler,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Quaternion,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { MoodState } from '../mood.ts';
import type { QualityTierConfig } from '../qualityTier.ts';
import { applyHeightFog } from './heightFog.ts';
import { getGroundHeight } from './terrain.ts';

export interface LookoutTowerRig {
  group: Group;
  setQuality: (cfg: QualityTierConfig) => void;
  update: (time: number, mood: MoodState) => void;
  dispose: () => void;
}

/**
 * Distant USFS R-6 timber fire lookout tower on the upper-right forest ridge.
 * Built strictly as 4 draw calls (< 1,500 tris):
 *   1) Merged dark timber truss tower, X-braces, switchback stairs, catwalk, roof & lightning rod
 *   2) Glowing 360° amber cab window band (slow breathing glow)
 *   3) Slow-blinking red aviation warning beacon at roof peak
 *   4) Soft Fresnel-faded additive volumetric spotlight cone sweeping gently into the valley
 */
export function buildLookoutTower(
  x = 20.5,
  z = -28.0,
  heightLift = 3.1
): LookoutTowerRig {
  const group = new Group();
  group.name = 'fire-lookout-tower';
  const baseY = getGroundHeight(x, z) + heightLift;
  group.position.set(x, baseY, z);
  group.rotation.y = -0.38;

  // ── 1. Merged Structural Timber Silhouette (1 draw call) ────────────────
  const parts: BufferGeometry[] = [];
  const tmpM = new Matrix4();
  const q = new Quaternion();

  const pushBox = (
    w: number,
    h: number,
    d: number,
    px: number,
    py: number,
    pz: number,
    rx = 0,
    ry = 0,
    rz = 0
  ) => {
    const g = new BoxGeometry(w, h, d).toNonIndexed();
    g.deleteAttribute('uv');
    tmpM.makeTranslation(px, py, pz);
    if (rx !== 0 || ry !== 0 || rz !== 0) {
      tmpM.multiply(new Matrix4().makeRotationFromEuler(new Euler(rx, ry, rz, 'XYZ')));
    }
    g.applyMatrix4(tmpM);
    parts.push(g);
  };

  const pushBeamBetween = (a: Vector3, b: Vector3, thickness: number) => {
    const dir = b.clone().sub(a);
    const len = dir.length();
    if (len < 0.01) return;
    const g = new BoxGeometry(thickness, len, thickness).toNonIndexed();
    g.deleteAttribute('uv');
    q.setFromUnitVectors(new Vector3(0, 1, 0), dir.normalize());
    tmpM.compose(a.clone().add(b).multiplyScalar(0.5), q, new Vector3(1, 1, 1));
    g.applyMatrix4(tmpM);
    parts.push(g);
  };

  const pushCyl = (
    rt: number,
    rb: number,
    h: number,
    segs: number,
    px: number,
    py: number,
    pz: number,
    ry = 0
  ) => {
    const g = new CylinderGeometry(rt, rb, h, segs).toNonIndexed();
    g.deleteAttribute('uv');
    tmpM.makeTranslation(px, py, pz);
    if (ry !== 0) tmpM.multiply(new Matrix4().makeRotationY(ry));
    g.applyMatrix4(tmpM);
    parts.push(g);
  };

  // Solid rocky ridge footing buried deep into hillside so zero legs ever float
  pushBox(7.2, 6.2, 7.2, 0, -2.9, 0);

  const towerH = 11.4;
  const botHalf = 2.65;
  const topHalf = 1.55;
  const corners: Array<[number, number]> = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  const legBot = (sx: number, sz: number) => new Vector3(sx * botHalf, 0, sz * botHalf);
  const legTop = (sx: number, sz: number) => new Vector3(sx * topHalf, towerH, sz * topHalf);

  // 4 tapered corner timber legs
  for (const [sx, sz] of corners) {
    pushBeamBetween(legBot(sx, sz), legTop(sx, sz), 0.24);
  }

  // 4 tiers of horizontal girts + X-bracing
  const tiers = 4;
  for (let i = 0; i <= tiers; i++) {
    const u = i / tiers;
    const hw = botHalf + (topHalf - botHalf) * u;
    const y = u * towerH;
    for (let c = 0; c < 4; c++) {
      const [ax, az] = corners[c]!;
      const [bx, bz] = corners[(c + 1) % 4]!;
      if (i > 0) {
        pushBeamBetween(new Vector3(ax * hw, y, az * hw), new Vector3(bx * hw, y, bz * hw), 0.14);
      }
      if (i < tiers) {
        const un = (i + 1) / tiers;
        const hwn = botHalf + (topHalf - botHalf) * un;
        const yn = un * towerH;
        pushBeamBetween(new Vector3(ax * hw, y, az * hw), new Vector3(bx * hwn, yn, bz * hwn), 0.09);
        pushBeamBetween(new Vector3(bx * hw, y, bz * hw), new Vector3(ax * hwn, yn, az * hwn), 0.09);
      }
    }
  }

  // Exterior switchback stairs ascending 4 flights inside tower envelope
  for (let f = 0; f < tiers; f++) {
    const u0 = f / tiers;
    const u1 = (f + 1) / tiers;
    const hw0 = (botHalf + (topHalf - botHalf) * u0) * 0.72;
    const hw1 = (botHalf + (topHalf - botHalf) * u1) * 0.72;
    const [sx, sz] = corners[f % 4]!;
    const [ex, ez] = corners[(f + 1) % 4]!;
    pushBeamBetween(new Vector3(sx * hw0, u0 * towerH, sz * hw0), new Vector3(ex * hw1, u1 * towerH, ez * hw1), 0.13);
    // Landing deck
    pushBox(1.1, 0.14, 1.1, ex * hw1, u1 * towerH, ez * hw1);
  }

  // Wrap-around catwalk deck + corner railing posts + top rail
  const cabFloorY = towerH;
  const catHalf = 2.68;
  pushBox(catHalf * 2, 0.22, catHalf * 2, 0, cabFloorY, 0);
  for (const [sx, sz] of corners) {
    pushBox(0.11, 1.05, 0.11, sx * (catHalf - 0.08), cabFloorY + 0.56, sz * (catHalf - 0.08));
  }
  const rY = cabFloorY + 1.04;
  pushBox(catHalf * 2, 0.1, 0.1, 0, rY, catHalf - 0.08);
  pushBox(catHalf * 2, 0.1, 0.1, 0, rY, -(catHalf - 0.08));
  pushBox(0.1, 0.1, catHalf * 2, catHalf - 0.08, rY, 0);
  pushBox(0.1, 0.1, catHalf * 2, -(catHalf - 0.08), rY, 0);

  // Lower cab solid waist wall + window mullions + upper frieze
  const cabW = 3.25;
  pushBox(cabW, 1.02, cabW, 0, cabFloorY + 0.62, 0);
  pushBox(cabW + 0.1, 0.28, cabW + 0.1, 0, cabFloorY + 2.48, 0);
  for (const [sx, sz] of corners) {
    pushBox(0.16, 1.4, 0.16, sx * (cabW * 0.5 - 0.02), cabFloorY + 1.76, sz * (cabW * 0.5 - 0.02));
  }
  for (const mOff of [-0.55, 0.55]) {
    pushBox(0.08, 1.32, 0.12, mOff, cabFloorY + 1.76, cabW * 0.5);
    pushBox(0.08, 1.32, 0.12, mOff, cabFloorY + 1.76, -cabW * 0.5);
    pushBox(0.12, 1.32, 0.08, cabW * 0.5, cabFloorY + 1.76, mOff);
    pushBox(0.12, 1.32, 0.08, -cabW * 0.5, cabFloorY + 1.76, mOff);
  }

  // Overhanging pyramidal lookout roof + fascia + lightning rod / anemometer mast
  pushCyl(0.14, 3.62, 1.42, 4, 0, cabFloorY + 3.24, 0, Math.PI / 4);
  pushBox(4.78, 0.16, 4.78, 0, cabFloorY + 2.58, 0);
  const mastTopY = cabFloorY + 5.75;
  pushCyl(0.032, 0.045, 1.85, 6, 0, cabFloorY + 4.82, 0);
  pushBox(0.86, 0.04, 0.04, 0, cabFloorY + 5.2, 0);
  pushBox(0.04, 0.04, 0.86, 0, cabFloorY + 5.2, 0);

  const structGeo = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  const structMat = new MeshStandardMaterial({
    color: '#1b2029',
    roughness: 0.9,
    metalness: 0.06,
  });
  applyHeightFog(structMat, 9.5);
  if (structGeo) {
    const structMesh = new Mesh(structGeo, structMat);
    structMesh.name = 'lookout-structure';
    structMesh.castShadow = false;
    structMesh.receiveShadow = false;
    group.add(structMesh);
  }

  // ── 2. Glowing 360° Warm Amber Cab Windows (1 draw call) ────────────────
  const winGlowGeo = new BoxGeometry(cabW - 0.12, 1.24, cabW - 0.12);
  const winGlowMat = new MeshBasicMaterial({
    color: new Color('#ff9c3b').multiplyScalar(1.8),
  });
  const winGlowMesh = new Mesh(winGlowGeo, winGlowMat);
  winGlowMesh.name = 'lookout-cab-glow';
  winGlowMesh.position.set(0, cabFloorY + 1.76, 0);
  group.add(winGlowMesh);

  // ── 3. Slow-Blinking Red Aviation Warning Beacon (1 draw call) ──────────
  const beaconGeo = new SphereGeometry(0.18, 10, 8);
  const beaconMat = new MeshBasicMaterial({
    color: new Color('#ff3b2f').multiplyScalar(2.4),
  });
  const beaconMesh = new Mesh(beaconGeo, beaconMat);
  beaconMesh.name = 'lookout-aviation-beacon';
  beaconMesh.position.set(0, mastTopY + 0.08, 0);
  group.add(beaconMesh);

  // ── 4. Subtle Fresnel-Faded Volumetric Spotlight Beam (1 draw call) ─────
  const beamLen = 32;
  const beamGeo = new CylinderGeometry(0.38, 3.6, beamLen, 20, 1, true);
  beamGeo.translate(0, -beamLen * 0.5, 0);
  const beamMat = new ShaderMaterial({
    precision: 'highp',
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    fog: false,
    uniforms: {
      uColor: { value: new Color('#a8c8ff') },
      uOpacity: { value: 0.08 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mv.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        vec3 N = normalize(vNormalView);
        vec3 V = normalize(vViewPos);
        float fresnel = pow(max(abs(dot(N, V)), 0.0001), 1.65);
        float along = smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.88, vUv.y);
        float alpha = clamp(fresnel * along * uOpacity, 0.0, 0.18);
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });
  const beamMesh = new Mesh(beamGeo, beamMat);
  beamMesh.name = 'lookout-spotlight-cone';
  beamMesh.position.set(-1.3, cabFloorY + 1.55, 1.25);
  // Aim beam gently down-left into the misty pine valley
  const beamDir = new Vector3(-0.62, -0.52, 0.58).normalize();
  beamMesh.quaternion.setFromUnitVectors(new Vector3(0, -1, 0), beamDir);
  beamMesh.renderOrder = 4;
  group.add(beamMesh);

  const baseAmber = new Color('#ff9c3b');
  const baseRed = new Color('#ff3b2f');
  let allowVolumetrics = true;

  const setQuality = (cfg: QualityTierConfig) => {
    allowVolumetrics = cfg.enableVolumetrics;
    beamMesh.visible = allowVolumetrics;
  };

  const update = (time: number, mood: MoodState) => {
    const nightWeight = Math.max(0.15, Math.min(1, (mood.lanternIntensity - 0.3) / 3.0));
    const breathe = 0.88 + 0.12 * Math.sin(time * 0.85) + 0.05 * Math.sin(time * 2.1 + 0.6);
    winGlowMat.color.copy(baseAmber).multiplyScalar(1.85 * nightWeight * breathe);

    // Slow aviation beacon pulse (~2.4s period)
    const blink = Math.pow(Math.max(0, Math.sin(time * 2.6)), 6.0);
    beaconMat.color.copy(baseRed).multiplyScalar(0.25 + blink * 2.9 * Math.max(0.45, nightWeight));

    // Very gentle slow sweep of spotlight beam across the valley mist
    if (allowVolumetrics) {
      const sway = Math.sin(time * 0.18) * 0.14;
      const d = new Vector3(-0.62 + sway, -0.52, 0.58).normalize();
      beamMesh.quaternion.setFromUnitVectors(new Vector3(0, -1, 0), d);
      beamMat.uniforms.uOpacity!.value = nightWeight * 0.135;
    }
  };

  const dispose = () => {
    structGeo?.dispose();
    structMat.dispose();
    winGlowGeo.dispose();
    winGlowMat.dispose();
    beaconGeo.dispose();
    beaconMat.dispose();
    beamGeo.dispose();
    beamMat.dispose();
  };

  return { group, setQuality, update, dispose };
}
