import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  Matrix4,
  Mesh,
  Points,
  Quaternion,
  ShaderMaterial,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { MoodState } from '../mood.ts';
import type { QualityTierConfig } from '../qualityTier.ts';

export interface VolumetricConeSpec {
  origin: Vector3;
  dir: Vector3;
  topRadius: number;
  bottomRadius: number;
  length: number;
}

export interface ExteriorVolumetricsRig {
  group: Group;
  setQuality: (cfg: QualityTierConfig) => void;
  update: (time: number, mood: MoodState) => void;
  dispose: () => void;
}

function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Builds 1 merged draw call for warm Fresnel volumetric light cones (2 exterior cabin windows +
 * porch lantern) plus 1 GPU-animated draw call for ~120 warm confined dust motes inside those cones.
 */
export function buildExteriorVolumetrics(
  windowOrigins: readonly Vector3[],
  lanternWorld: Vector3
): ExteriorVolumetricsRig {
  const group = new Group();
  group.name = 'exterior-volumetrics';
  const rng = createRng(4021);

  const specs: VolumetricConeSpec[] = [
    // Two front cabin windows angling gently downward/outward onto the porch & clearing
    ...windowOrigins.map((origin) => ({
      origin: origin.clone(),
      dir: new Vector3(0, -0.44, 0.9).normalize(),
      topRadius: 0.44,
      bottomRadius: 1.55,
      length: 3.3,
    })),
    // Hanging porch lantern pouring warm 2500K cone straight down onto deck & steps
    {
      origin: lanternWorld.clone().add(new Vector3(0, -0.06, 0)),
      dir: new Vector3(0, -1, 0),
      topRadius: 0.14,
      bottomRadius: 1.65,
      length: 2.38,
    },
  ];

  // 1. Merged Open-Ended Volumetric Light Cones (1 draw call)
  const coneGeos: BufferGeometry[] = [];
  const downVec = new Vector3(0, -1, 0);
  const quat = new Quaternion();
  const mat4 = new Matrix4();

  for (const s of specs) {
    const raw = new CylinderGeometry(s.topRadius, s.bottomRadius, s.length, 20, 1, true);
    raw.translate(0, -s.length * 0.5, 0);
    const nonIdx = raw.toNonIndexed();
    raw.dispose();

    const posAttr = nonIdx.getAttribute('position') as BufferAttribute;
    const distArr = new Float32Array(posAttr.count);
    const lenArr = new Float32Array(posAttr.count);
    for (let i = 0; i < posAttr.count; i++) {
      // Local Y runs from 0 (apex) to -length (far end)
      distArr[i] = Math.max(0, -posAttr.getY(i));
      lenArr[i] = s.length;
    }
    nonIdx.setAttribute('aDist', new BufferAttribute(distArr, 1));
    nonIdx.setAttribute('aLength', new BufferAttribute(lenArr, 1));
    nonIdx.deleteAttribute('uv');

    quat.setFromUnitVectors(downVec, s.dir);
    mat4.compose(s.origin, quat, new Vector3(1, 1, 1));
    nonIdx.applyMatrix4(mat4);
    nonIdx.computeVertexNormals();
    coneGeos.push(nonIdx);
  }

  const mergedConesGeo = mergeGeometries(coneGeos, false);
  for (const g of coneGeos) g.dispose();

  const coneMat = new ShaderMaterial({
    precision: 'highp',
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    fog: false,
    uniforms: {
      uColor: { value: new Color('#FFA757') },
      uIntensity: { value: 0.13 },
    },
    vertexShader: /* glsl */ `
      attribute float aDist;
      attribute float aLength;
      varying float vDist;
      varying float vLength;
      varying vec3 vNormalView;
      varying vec3 vViewPosition;
      void main() {
        vDist = aDist;
        vLength = aLength;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPosition = -mvPos.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform vec3 uColor;
      uniform float uIntensity;
      varying float vDist;
      varying float vLength;
      varying vec3 vNormalView;
      varying vec3 vViewPosition;
      void main() {
        vec3 N = normalize(vNormalView);
        vec3 V = normalize(vViewPosition);
        float fresnel = pow(max(abs(dot(N, V)), 0.0001), 3.0);
        float normDist = clamp(vDist / max(0.001, vLength), 0.0, 1.0);
        float falloff = pow(max(1.0 - normDist, 0.0001), 1.85);
        float topSoft = smoothstep(0.0, 0.28, normDist);
        float botSoft = smoothstep(1.0, 0.44, normDist);
        float camFade = smoothstep(1.6, 4.2, length(vViewPosition));
        float alpha = clamp(fresnel * falloff * topSoft * botSoft * camFade * uIntensity, 0.0, 0.24);
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });

  const conesMesh = mergedConesGeo ? new Mesh(mergedConesGeo, coneMat) : null;
  if (conesMesh) {
    conesMesh.name = 'volumetric-light-cones';
    conesMesh.renderOrder = 4;
    group.add(conesMesh);
  }

  // 1b. Cool Cyan-Blue Moonlight Volumetric God-Rays (1 merged draw call, Alan Wake 2 contrast)
  const moonShaftSpecs: VolumetricConeSpec[] = [
    {
      origin: new Vector3(7.4, 12.2, 6.4),
      dir: new Vector3(-0.46, -0.84, 0.28).normalize(),
      topRadius: 1.0,
      bottomRadius: 3.3,
      length: 15.2,
    },
    {
      origin: new Vector3(11.6, 13.0, 4.2),
      dir: new Vector3(-0.5, -0.82, 0.26).normalize(),
      topRadius: 1.15,
      bottomRadius: 3.6,
      length: 16.4,
    },
    {
      origin: new Vector3(4.8, 12.8, 0.6),
      dir: new Vector3(-0.44, -0.86, 0.24).normalize(),
      topRadius: 0.9,
      bottomRadius: 3.0,
      length: 15.6,
    },
  ];
  const moonGeos: BufferGeometry[] = [];
  for (const s of moonShaftSpecs) {
    const raw = new CylinderGeometry(s.topRadius, s.bottomRadius, s.length, 20, 1, true);
    raw.translate(0, -s.length * 0.5, 0);
    const nonIdx = raw.toNonIndexed();
    raw.dispose();
    const posAttr = nonIdx.getAttribute('position') as BufferAttribute;
    const distArr = new Float32Array(posAttr.count);
    const lenArr = new Float32Array(posAttr.count);
    for (let i = 0; i < posAttr.count; i++) {
      distArr[i] = Math.max(0, -posAttr.getY(i));
      lenArr[i] = s.length;
    }
    nonIdx.setAttribute('aDist', new BufferAttribute(distArr, 1));
    nonIdx.setAttribute('aLength', new BufferAttribute(lenArr, 1));
    nonIdx.deleteAttribute('uv');
    quat.setFromUnitVectors(downVec, s.dir);
    mat4.compose(s.origin, quat, new Vector3(1, 1, 1));
    nonIdx.applyMatrix4(mat4);
    nonIdx.computeVertexNormals();
    moonGeos.push(nonIdx);
  }
  const mergedMoonGeo = mergeGeometries(moonGeos, false);
  for (const g of moonGeos) g.dispose();

  const moonShaftMat = new ShaderMaterial({
    precision: 'highp',
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    fog: false,
    uniforms: {
      uColor: { value: new Color('#6ba3e8') },
      uIntensity: { value: 0.05 },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute float aDist;
      attribute float aLength;
      varying float vDist;
      varying float vLength;
      varying vec3 vNormalView;
      varying vec3 vViewPosition;
      void main() {
        vDist = aDist;
        vLength = aLength;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPosition = -mvPos.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform vec3 uColor;
      uniform float uIntensity;
      uniform float uTime;
      varying float vDist;
      varying float vLength;
      varying vec3 vNormalView;
      varying vec3 vViewPosition;
      void main() {
        vec3 N = normalize(vNormalView);
        vec3 V = normalize(vViewPosition);
        float fresnel = pow(max(abs(dot(N, V)), 0.0001), 2.5);
        float normDist = clamp(vDist / max(0.001, vLength), 0.0, 1.0);
        float fadeY = smoothstep(0.0, 0.26, normDist) * smoothstep(1.0, 0.26, normDist);
        float shimmer = 0.88 + 0.12 * sin(normDist * 9.0 - uTime * 0.18);
        float alpha = clamp(fresnel * fadeY * shimmer * uIntensity, 0.0, 0.09);
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });
  const moonShaftsMesh = mergedMoonGeo ? new Mesh(mergedMoonGeo, moonShaftMat) : null;
  if (moonShaftsMesh) {
    moonShaftsMesh.name = 'moonlight-god-rays';
    moonShaftsMesh.renderOrder = 3;
    group.add(moonShaftsMesh);
  }

  // 2. Confined Warm Dust Motes strictly inside the 3 light cones (1 draw call, pure GPU drift)
  const moteCount = 120;
  const motePositions = new Float32Array(moteCount * 3);
  const moteSeeds = new Float32Array(moteCount);
  const basisU = new Vector3();
  const basisV = new Vector3();
  const upRef = new Vector3(0, 1, 0);
  const xRef = new Vector3(1, 0, 0);
  const p = new Vector3();

  for (let i = 0; i < moteCount; i++) {
    const spec = specs[i % specs.length]!;
    const ref = Math.abs(spec.dir.y) > 0.9 ? xRef : upRef;
    basisU.crossVectors(spec.dir, ref).normalize();
    basisV.crossVectors(spec.dir, basisU).normalize();

    const along = 0.1 + rng() * 0.85;
    const coneR = (spec.topRadius + (spec.bottomRadius - spec.topRadius) * along) * Math.sqrt(rng()) * 0.82;
    const ang = rng() * Math.PI * 2;
    p.copy(spec.origin)
      .addScaledVector(spec.dir, spec.length * along)
      .addScaledVector(basisU, Math.cos(ang) * coneR)
      .addScaledVector(basisV, Math.sin(ang) * coneR);

    motePositions[i * 3] = p.x;
    motePositions[i * 3 + 1] = p.y;
    motePositions[i * 3 + 2] = p.z;
    moteSeeds[i] = rng() * Math.PI * 2;
  }

  const moteGeo = new BufferGeometry();
  moteGeo.setAttribute('position', new BufferAttribute(motePositions, 3));
  moteGeo.setAttribute('aSeed', new BufferAttribute(moteSeeds, 1));

  const moteMat = new ShaderMaterial({
    precision: 'highp',
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0.42 },
      uColor: { value: new Color('#FFE4B5') },
    },
    vertexShader: /* glsl */ `
      attribute float aSeed;
      uniform float uTime;
      varying float vTwinkle;
      void main() {
        float t = uTime * 0.12;
        vec3 drifted = position + vec3(
          sin(t * 2.1 + aSeed * 1.7) * 0.08,
          cos(t * 1.6 + aSeed * 2.3) * 0.07,
          sin(t * 1.9 + aSeed * 0.9) * 0.08
        );
        vTwinkle = 0.55 + 0.45 * sin(uTime * 0.9 + aSeed * 4.0);
        vec4 mv = modelViewMatrix * vec4(drifted, 1.0);
        gl_PointSize = clamp(12.0 / max(0.8, -mv.z), 1.4, 3.6);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uOpacity;
      uniform vec3 uColor;
      varying float vTwinkle;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        float glow = smoothstep(0.5, 0.04, d);
        gl_FragColor = vec4(uColor, glow * vTwinkle * uOpacity);
      }
    `,
  });

  const motesPoints = new Points(moteGeo, moteMat);
  motesPoints.name = 'cone-dust-motes';
  motesPoints.renderOrder = 5;
  group.add(motesPoints);

  const setQuality = (cfg: QualityTierConfig) => {
    group.visible = cfg.enableVolumetrics;
    moteGeo.setDrawRange(0, Math.max(24, Math.round(moteCount * cfg.particleRatio)));
  };

  const update = (time: number, mood: MoodState) => {
    // Strongest at night (lanternIntensity ~3.65), soft at dusk, off at dawn
    const nightStrength = Math.max(0, Math.min(1, (mood.lanternIntensity - 0.5) / 2.8));
    coneMat.uniforms.uIntensity!.value = nightStrength * 0.072;
    moonShaftMat.uniforms.uIntensity!.value = nightStrength * 0.056;
    moonShaftMat.uniforms.uTime!.value = time;
    moteMat.uniforms.uTime!.value = time;
    moteMat.uniforms.uOpacity!.value = nightStrength * 0.48;
  };

  const dispose = () => {
    mergedConesGeo?.dispose();
    coneMat.dispose();
    mergedMoonGeo?.dispose();
    moonShaftMat.dispose();
    moteGeo.dispose();
    moteMat.dispose();
  };

  return { group, setQuality, update, dispose };
}
