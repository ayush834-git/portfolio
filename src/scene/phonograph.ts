import {
  BoxGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  SRGBColorSpace,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
} from 'three';

export interface PhonographPlaybackState {
  playing: boolean;
  /** 0..1 track progress (drives gentle inward tonearm groove tracking). */
  progress: number;
}

export interface PhonographRig {
  group: Group;
  hitMesh: Mesh;
  setHover: (hovered: boolean) => void;
  updatePlayback: (dt: number, state: PhonographPlaybackState) => void;
  dispose: () => void;
}

/** 33 1/3 RPM in radians per second (~3.49066 rad/s). */
export const VINYL_33_RPM_RAD_S = (33.3333 / 60) * Math.PI * 2;

/**
 * Procedural 256x256 radial micro-groove CanvasTexture for the black vinyl disc:
 * returns both diffuse (grooves + warm cabin-amber center label) and bump/roughness map.
 */
function createVinylTextures(): { map: CanvasTexture; bumpMap: CanvasTexture } {
  const size = 256;
  const cx = size / 2;
  const cy = size / 2;

  const diffC = document.createElement('canvas');
  diffC.width = size;
  diffC.height = size;
  const dCtx = diffC.getContext('2d')!;
  dCtx.fillStyle = '#0e0d0f';
  dCtx.fillRect(0, 0, size, size);

  // Anisotropic-like sheen wedges + concentric record grooves
  for (let r = 46; r < 124; r += 2) {
    const shade = r % 4 === 0 ? 22 : 13;
    dCtx.strokeStyle = `rgb(${shade}, ${shade}, ${shade + 2})`;
    dCtx.lineWidth = 1.2;
    dCtx.beginPath();
    dCtx.arc(cx, cy, r, 0, Math.PI * 2);
    dCtx.stroke();
  }

  // Subtle sheen highlights across the grooves
  const sheen = dCtx.createConicGradient(0.4, cx, cy);
  sheen.addColorStop(0.0, 'rgba(255,255,255,0.0)');
  sheen.addColorStop(0.12, 'rgba(255,244,226,0.14)');
  sheen.addColorStop(0.24, 'rgba(255,255,255,0.0)');
  sheen.addColorStop(0.62, 'rgba(255,244,226,0.14)');
  sheen.addColorStop(0.74, 'rgba(255,255,255,0.0)');
  sheen.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  dCtx.fillStyle = sheen;
  dCtx.beginPath();
  dCtx.arc(cx, cy, 122, 0, Math.PI * 2);
  dCtx.fill();

  // Warm cabin-amber center paper label
  dCtx.fillStyle = '#d98c44';
  dCtx.beginPath();
  dCtx.arc(cx, cy, 42, 0, Math.PI * 2);
  dCtx.fill();

  dCtx.strokeStyle = '#3a2210';
  dCtx.lineWidth = 2.5;
  dCtx.beginPath();
  dCtx.arc(cx, cy, 35, 0, Math.PI * 2);
  dCtx.stroke();

  // Tiny cream label mark + spindle hole so rotation is clearly visible!
  dCtx.fillStyle = '#f6ebd8';
  dCtx.fillRect(cx - 18, cy - 16, 36, 5);
  dCtx.fillStyle = '#26180c';
  dCtx.fillRect(cx - 12, cy + 10, 24, 4);
  dCtx.beginPath();
  dCtx.arc(cx, cy, 5, 0, Math.PI * 2);
  dCtx.fill();

  const bumpC = document.createElement('canvas');
  bumpC.width = size;
  bumpC.height = size;
  const bCtx = bumpC.getContext('2d')!;
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  for (let r = 46; r < 124; r += 2) {
    bCtx.strokeStyle = r % 4 === 0 ? '#bcbcbc' : '#424242';
    bCtx.lineWidth = 1.2;
    bCtx.beginPath();
    bCtx.arc(cx, cy, r, 0, Math.PI * 2);
    bCtx.stroke();
  }

  const map = new CanvasTexture(diffC);
  map.colorSpace = SRGBColorSpace;
  map.needsUpdate = true;

  const bumpMap = new CanvasTexture(bumpC);
  bumpMap.needsUpdate = true;

  return { map, bumpMap };
}

/**
 * Articulated Vintage Brass-Horn Phonograph (~3k tris, zero external GLB downloads).
 * Named hierarchy: `plinth`, `horn`, `vinylRecord`, `tonearmPivot`.
 * Runs identically across HIGH, BAL, and LITE tiers.
 */
export function buildVintagePhonograph(woodMat?: MeshStandardMaterial): PhonographRig {
  const group = new Group();
  group.name = 'vintage-phonograph';

  const disposableGeos: Array<{ dispose: () => void }> = [];
  const disposableMats: Array<{ dispose: () => void }> = [];

  const walnutMat = woodMat
    ? woodMat.clone()
    : new MeshStandardMaterial({ color: '#3b2416', roughness: 0.45, metalness: 0.04 });
  walnutMat.roughness = 0.45;
  walnutMat.metalness = 0.04;
  walnutMat.color.set('#3d2415');
  walnutMat.emissive = new Color('#ff9f43');
  walnutMat.emissiveIntensity = 0.0;

  const agedBrassMat = new MeshStandardMaterial({
    color: '#c99b49',
    metalness: 0.88,
    roughness: 0.28,
    emissive: new Color('#ffb45c'),
    emissiveIntensity: 0.0,
    side: DoubleSide,
  });

  const darkMetalMat = new MeshStandardMaterial({
    color: '#201e1c',
    metalness: 0.82,
    roughness: 0.36,
  });

  const vinylTex = createVinylTextures();
  const vinylMat = new MeshStandardMaterial({
    map: vinylTex.map,
    bumpMap: vinylTex.bumpMap,
    bumpScale: 0.004,
    roughness: 0.32,
    metalness: 0.16,
  });

  disposableMats.push(walnutMat, agedBrassMat, darkMetalMat, vinylMat);

  // ── 1. plinth (stepped dark walnut box + 4 brass corner feet + side winding crank) ─
  const plinth = new Group();
  plinth.name = 'plinth';

  const baseStepGeo = new BoxGeometry(0.42, 0.028, 0.42);
  const bodyGeo = new BoxGeometry(0.36, 0.115, 0.36);
  const topLipGeo = new BoxGeometry(0.39, 0.022, 0.39);
  const footGeo = new CylinderGeometry(0.018, 0.012, 0.024, 10);
  const crankShaftGeo = new CylinderGeometry(0.007, 0.007, 0.075, 8);
  crankShaftGeo.rotateZ(Math.PI / 2);
  const crankArmGeo = new BoxGeometry(0.012, 0.068, 0.014);
  const crankKnobGeo = new CylinderGeometry(0.013, 0.011, 0.044, 10);
  crankKnobGeo.rotateZ(Math.PI / 2);
  const badgeGeo = new BoxGeometry(0.088, 0.036, 0.008);
  disposableGeos.push(baseStepGeo, bodyGeo, topLipGeo, footGeo, crankShaftGeo, crankArmGeo, crankKnobGeo, badgeGeo);

  const feetPositions: Array<[number, number]> = [
    [-0.175, -0.175],
    [0.175, -0.175],
    [-0.175, 0.175],
    [0.175, 0.175],
  ];
  for (const [fx, fz] of feetPositions) {
    const foot = new Mesh(footGeo, agedBrassMat);
    foot.position.set(fx, 0.012, fz);
    plinth.add(foot);
  }

  const baseStep = new Mesh(baseStepGeo, walnutMat);
  baseStep.position.y = 0.036;
  const plinthBody = new Mesh(bodyGeo, walnutMat);
  plinthBody.position.y = 0.106;
  plinthBody.castShadow = true;
  plinthBody.receiveShadow = true;
  const topLip = new Mesh(topLipGeo, walnutMat);
  topLip.position.y = 0.172;
  topLip.castShadow = true;
  topLip.receiveShadow = true;
  plinth.add(baseStep, plinthBody, topLip);

  // Brass front escutcheon badge
  const badge = new Mesh(badgeGeo, agedBrassMat);
  badge.position.set(0, 0.106, 0.184);
  plinth.add(badge);

  // Side winding crank (+X)
  const crankShaft = new Mesh(crankShaftGeo, darkMetalMat);
  crankShaft.position.set(0.215, 0.106, 0.04);
  const crankArm = new Mesh(crankArmGeo, agedBrassMat);
  crankArm.position.set(0.252, 0.132, 0.04);
  const crankKnob = new Mesh(crankKnobGeo, walnutMat);
  crankKnob.position.set(0.278, 0.16, 0.04);
  plinth.add(crankShaft, crankArm, crankKnob);

  group.add(plinth);

  // ── 2. vinylRecord (brass platter ring + grooved black vinyl + spindle) ──
  const vinylRecord = new Group();
  vinylRecord.name = 'vinylRecord';
  vinylRecord.position.set(0, 0.194, 0.012);

  const platterGeo = new CylinderGeometry(0.158, 0.162, 0.016, 32);
  const rimRingGeo = new TorusGeometry(0.158, 0.006, 8, 32);
  rimRingGeo.rotateX(Math.PI / 2);
  const discGeo = new CylinderGeometry(0.148, 0.148, 0.006, 32);
  const spindleGeo = new CylinderGeometry(0.0055, 0.0055, 0.026, 8);
  disposableGeos.push(platterGeo, rimRingGeo, discGeo, spindleGeo);

  const platter = new Mesh(platterGeo, agedBrassMat);
  const rimRing = new Mesh(rimRingGeo, agedBrassMat);
  rimRing.position.y = 0.005;
  const disc = new Mesh(discGeo, [darkMetalMat, vinylMat, darkMetalMat]);
  disc.position.y = 0.011;
  const spindle = new Mesh(spindleGeo, agedBrassMat);
  spindle.position.y = 0.02;
  vinylRecord.add(platter, rimRing, disc, spindle);

  group.add(vinylRecord);

  // ── 3. horn (curved brass elbow + flared exponential LatheGeometry bell) ──
  const horn = new Group();
  horn.name = 'horn';

  const bracketPostGeo = new CylinderGeometry(0.018, 0.026, 0.14, 12);
  disposableGeos.push(bracketPostGeo);
  const bracketPost = new Mesh(bracketPostGeo, darkMetalMat);
  bracketPost.position.set(-0.115, 0.245, -0.148);
  horn.add(bracketPost);

  const elbowCurve = new CatmullRomCurve3([
    new Vector3(-0.115, 0.26, -0.148),
    new Vector3(-0.13, 0.35, -0.185),
    new Vector3(-0.085, 0.445, -0.14),
    new Vector3(-0.02, 0.47, -0.05),
  ]);
  const elbowGeo = new TubeGeometry(elbowCurve, 18, 0.021, 12, false);
  disposableGeos.push(elbowGeo);
  const elbow = new Mesh(elbowGeo, agedBrassMat);
  elbow.castShadow = true;
  horn.add(elbow);

  // Flared exponential horn bell (28 radial segments)
  const bellPoints: Vector2[] = [];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    const r = 0.02 + Math.pow(t, 2.35) * 0.205;
    const y = t * 0.34;
    bellPoints.push(new Vector2(r, y));
  }
  const bellGeo = new LatheGeometry(bellPoints, 28);
  // Subtle scalloped vintage morning-glory flare rim via Torus lip
  const bellRimGeo = new TorusGeometry(0.225, 0.0085, 8, 28);
  bellRimGeo.rotateX(Math.PI / 2);
  disposableGeos.push(bellGeo, bellRimGeo);

  const bellPivot = new Group();
  bellPivot.position.set(-0.02, 0.468, -0.05);
  bellPivot.rotation.set(Math.PI * 0.4, 0.08, -0.12);
  const bellMesh = new Mesh(bellGeo, agedBrassMat);
  bellMesh.castShadow = true;
  const bellRim = new Mesh(bellRimGeo, agedBrassMat);
  bellRim.position.y = 0.34;
  bellPivot.add(bellMesh, bellRim);
  horn.add(bellPivot);

  group.add(horn);

  // ── 4. tonearmPivot (rear-corner bearing post + S-curved brass tonearm + headshell) ─
  const basePostGeo = new CylinderGeometry(0.02, 0.026, 0.068, 12);
  disposableGeos.push(basePostGeo);
  const bearingPost = new Mesh(basePostGeo, darkMetalMat);
  bearingPost.position.set(0.135, 0.214, -0.125);
  group.add(bearingPost);

  const tonearmPivot = new Group();
  tonearmPivot.name = 'tonearmPivot';
  tonearmPivot.position.set(0.135, 0.246, -0.125);

  const armCurve = new CatmullRomCurve3([
    new Vector3(0, 0, 0),
    new Vector3(0.012, 0.008, 0.055),
    new Vector3(-0.014, 0.004, 0.115),
    new Vector3(-0.004, -0.008, 0.162),
  ]);
  const armGeo = new TubeGeometry(armCurve, 14, 0.006, 8, false);
  const headGeo = new BoxGeometry(0.024, 0.014, 0.036);
  const needleGeo = new CylinderGeometry(0.0018, 0.0006, 0.02, 6);
  disposableGeos.push(armGeo, headGeo, needleGeo);

  const armMesh = new Mesh(armGeo, agedBrassMat);
  const headMesh = new Mesh(headGeo, darkMetalMat);
  headMesh.position.set(-0.004, -0.01, 0.17);
  const needleMesh = new Mesh(needleGeo, agedBrassMat);
  needleMesh.position.set(-0.004, -0.024, 0.176);
  tonearmPivot.add(armMesh, headMesh, needleMesh);

  // Start cleanly parked off the vinyl disc edge
  const PARK_YAW = -0.68;
  const PARK_LIFT = -0.14;
  tonearmPivot.rotation.set(PARK_LIFT, PARK_YAW, 0);
  group.add(tonearmPivot);

  // Generous invisible raycast hitbox enclosing plinth + horn + platter
  const hitGeo = new BoxGeometry(0.56, 0.72, 0.56);
  const hitMat = new MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
  disposableGeos.push(hitGeo);
  disposableMats.push(hitMat);
  const hitMesh = new Mesh(hitGeo, hitMat);
  hitMesh.position.set(0.01, 0.36, 0.02);
  hitMesh.name = 'phonograph-hitbox';
  group.add(hitMesh);

  let spinVelocity = 0;
  let hovered = false;
  let wasPlaying = false;

  const setHover = (h: boolean) => {
    hovered = h;
    walnutMat.emissiveIntensity = h ? 0.14 : 0.0;
    agedBrassMat.emissiveIntensity = h ? 0.28 : wasPlaying ? 0.11 : 0.0;
  };

  const updatePlayback = (dt: number, state: PhonographPlaybackState) => {
    const safeDt = Math.min(0.05, Math.max(0, dt));
    wasPlaying = state.playing;

    const targetVel = state.playing ? VINYL_33_RPM_RAD_S : 0;
    const accel = state.playing ? 3.2 : 1.45;
    spinVelocity += (targetVel - spinVelocity) * (1 - Math.exp(-accel * safeDt));
    if (spinVelocity < 0.004 && !state.playing) spinVelocity = 0;
    vinylRecord.rotation.y -= spinVelocity * safeDt;

    // Track tonearm inward gently from outer rim (0.04 rad) to inner runout (0.42 rad)
    const p = Math.max(0, Math.min(1, state.progress));
    const targetYaw = state.playing ? 0.04 + p * 0.36 : PARK_YAW;
    const targetLift = state.playing ? 0.05 : PARK_LIFT;
    const armRate = 1 - Math.exp(-4.2 * safeDt);
    tonearmPivot.rotation.y += (targetYaw - tonearmPivot.rotation.y) * armRate;
    tonearmPivot.rotation.x += (targetLift - tonearmPivot.rotation.x) * armRate;

    // Subtle warm brass horn rim glow when playing (never clips mullions or nearby wood)
    const targetEmissive = hovered ? 0.28 : state.playing ? 0.11 : 0.0;
    agedBrassMat.emissiveIntensity +=
      (targetEmissive - agedBrassMat.emissiveIntensity) * (1 - Math.exp(-5.0 * safeDt));
  };

  const dispose = () => {
    for (const g of disposableGeos) g.dispose();
    for (const m of disposableMats) m.dispose();
    vinylTex.map.dispose();
    vinylTex.bumpMap.dispose();
  };

  return { group, hitMesh, setHover, updatePlayback, dispose };
}
