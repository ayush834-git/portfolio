import {
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
} from 'three';
import type { MoodState } from '../mood.ts';
import { createPbrMaterial, ensureAoUv } from '../loaders/pbrMaterial.ts';
import type { ProceduralTextureLibrary } from '../textures.ts';

/** Winding dirt trail center X as a function of Z (+Z approaches cabin porch stairs) */
export function getTrailCenterX(z: number): number {
  if (z < 4.5) return 0;
  return Math.sin((z - 4.5) * 0.145) * 1.45 - Math.max(0, z - 12) * 0.08;
}

/** Deterministic shared terrain height so cabin, trees, boulders & ferns sit flush */
export function getGroundHeight(x: number, z: number): number {
  const distFromCabin = Math.hypot(x * 0.85, z * 0.92);

  // Smooth flat clearing pad around cabin & porch footprint
  const padMask = Math.max(0, Math.min(1, (distFromCabin - 6.8) / 10.5));
  const smoothPad = padMask * padMask * (3 - 2 * padMask);

  // Gentle organic woodland undulations
  const undulation =
    Math.sin(x * 0.085 + 0.6) * Math.cos(z * 0.072) * 0.9 +
    Math.sin(x * 0.19 - z * 0.14) * 0.34;

  // Rise softly into forest hillside behind & flanking the cabin (keep front trail low & valley open left!)
  const bowl = Math.pow(Math.max(0, distFromCabin - 14) / 36, 1.75) * 4.2;
  const valleyOpenLeft =
    z < -12 && x < 2
      ? Math.max(0.28, 1 - Math.exp(-Math.pow((x + 14) / 16, 2)) * 0.72)
      : 1;

  // Slight worn depression along the curving approach trail
  const trailDx = Math.abs(x - getTrailCenterX(z));
  const onTrail = z > 4.2 && z < 34 ? Math.max(0, 1 - trailDx / 1.85) : 0;

  return (undulation * 0.75 + bowl * valleyOpenLeft) * smoothPad - onTrail * 0.07;
}

export interface TerrainRig {
  group: Group;
  ready: Promise<void>;
  updateMood: (mood: MoodState) => void;
  dispose: () => void;
}

function createRidgeRing(
  radius: number,
  heightBase: number,
  heightAmp: number,
  seed: number,
  arcStart: number,
  arcSpan: number,
  colorHex: number
): { mesh: Mesh; material: ShaderMaterial } {
  const segments = 96;
  const positions: number[] = [];
  const heights: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const angle = arcStart + u * arcSpan;
    const ridgeWave =
      Math.sin(u * Math.PI * 5.2 + seed) * 0.45 +
      Math.sin(u * Math.PI * 11.4 + seed * 2.1) * 0.25 +
      Math.cos(u * Math.PI * 22.0 + seed * 0.7) * 0.12;
    const edgeFade = Math.sin(u * Math.PI);
    const peakY = heightBase + (ridgeWave * 0.5 + 0.5) * heightAmp * (0.45 + 0.55 * edgeFade);

    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;

    positions.push(x, -8, z);
    heights.push(0);
    positions.push(x, peakY, z);
    heights.push(1);

    if (i < segments) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geo.setAttribute('aHeight', new Float32BufferAttribute(heights, 1));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const material = new ShaderMaterial({
    uniforms: {
      uColor: { value: new Color(colorHex) },
      uFogColor: { value: new Color('#b9c6cb') },
      uSunDir: { value: new Vector3(-0.4, 0.25, -0.85).normalize() },
      uSunColor: { value: new Color('#f5a654') },
      uHazeStrength: { value: 0.45 },
    },
    vertexShader: /* glsl */ `
      attribute float aHeight;
      varying float vHeight;
      varying vec3 vWorldPos;
      void main() {
        vHeight = aHeight;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform vec3 uFogColor;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uHazeStrength;
      varying float vHeight;
      varying vec3 vWorldPos;
      void main() {
        vec3 viewDir = normalize(vWorldPos - cameraPosition);
        float sunAlign = pow(max(dot(viewDir, normalize(uSunDir)), 0.0001), 6.0);
        vec3 rim = uSunColor * sunAlign * 0.35 * vHeight;
        float valleyMist = smoothstep(0.68, 0.0, vHeight) * uHazeStrength;
        vec3 col = mix(uColor, uFogColor, valleyMist) + rim;
        gl_FragColor = vec4(clamp(col, 0.0, 5.0), 1.0);
      }
    `,
    side: DoubleSide,
    depthWrite: true,
  });

  const mesh = new Mesh(geo, material);
  mesh.frustumCulled = false;
  return { mesh, material };
}

export function buildTerrain(
  _textures: ProceduralTextureLibrary,
  maxAnisotropy = 8
): TerrainRig {
  const group = new Group();
  group.name = 'terrain';

  const size = 160;
  const segs = 128;
  const geo = new PlaneGeometry(size, size, segs, segs);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position!;
  const colors = new Float32Array(pos.count * 3);
  // Subtle tint multipliers so scanned forest_leaves_02 albedo stays crisp and rich.
  const clearingColor = new Color('#c2c7a8');
  const needleColor = new Color('#b4a48d');
  const trailColor = new Color('#d6bc98');
  const tmpColor = new Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = getGroundHeight(x, z);
    pos.setY(i, y);

    const trailDx = Math.abs(x - getTrailCenterX(z));
    const trailMask =
      z > 3.6 && z < 35
        ? Math.max(0, Math.min(1, 1 - (trailDx - 0.55) / 1.15))
        : 0;
    const pineMix = Math.max(0, Math.min(1, (Math.hypot(x, z) - 9) / 20));
    tmpColor.copy(clearingColor).lerp(needleColor, pineMix * 0.6);
    tmpColor.lerp(trailColor, trailMask * 0.8);
    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }

  geo.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  ensureAoUv(geo);

  const floorPbr = createPbrMaterial({
    slug: 'forest_leaves_02',
    basePath: './textures',
    repeat: [28, 28],
    anisotropy: maxAnisotropy,
    roughness: 1.0,
    metalness: 0.0,
    aoMapIntensity: 1.12,
    normalScale: 1.35,
    fallbackColor: '#4c4132',
  });
  floorPbr.material.vertexColors = true;

  const groundMesh = new Mesh(geo, floorPbr.material);
  groundMesh.receiveShadow = true;
  groundMesh.name = 'forest-floor';
  group.add(groundMesh);

  // 3 concentric distant mountain ridge silhouettes (aerial perspective layers)
  const ridgeFar = createRidgeRing(118, 12, 34, 1.2, Math.PI * 0.15, Math.PI * 2.0, 0x8ea0aa);
  const ridgeMid = createRidgeRing(92, 6, 26, 3.7, Math.PI * 0.0, Math.PI * 2.0, 0x677982);
  const ridgeNear = createRidgeRing(70, 2, 18, 6.4, Math.PI * 0.65, Math.PI * 1.45, 0x45585c);

  group.add(ridgeFar.mesh, ridgeMid.mesh, ridgeNear.mesh);

  const ridges = [
    { ...ridgeFar, key: 'ridgeFar' as const, haze: 0.64 },
    { ...ridgeMid, key: 'ridgeMid' as const, haze: 0.48 },
    { ...ridgeNear, key: 'ridgeNear' as const, haze: 0.34 },
  ];

  const updateMood = (mood: MoodState) => {
    for (const r of ridges) {
      const c = mood[r.key];
      r.material.uniforms.uColor!.value.setRGB(c.r, c.g, c.b);
      r.material.uniforms.uFogColor!.value.setRGB(mood.fogColor.r, mood.fogColor.g, mood.fogColor.b);
      r.material.uniforms.uSunColor!.value.setRGB(mood.sunColor.r, mood.sunColor.g, mood.sunColor.b);
      r.material.uniforms.uSunDir!.value.set(mood.sunDir[0], mood.sunDir[1], mood.sunDir[2]);
      r.material.uniforms.uHazeStrength!.value = r.haze * (0.65 + mood.mistOpacity * 0.55);
    }
  };

  const dispose = () => {
    geo.dispose();
    floorPbr.dispose();
    for (const r of ridges) {
      r.mesh.geometry.dispose();
      r.material.dispose();
    }
  };

  return { group, ready: floorPbr.ready, updateMood, dispose };
}
