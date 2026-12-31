import {
  DataTexture,
  LinearFilter,
  NoColorSpace,
  RepeatWrapping,
  RGBAFormat,
  UnsignedByteType,
  Vector2,
} from 'three';

/**
 * Shared seamless tileable wind & noise field (inspired by Abeto's pre-baked `wind_noise.ktx2`).
 * Zero network download: generated once at boot in < 5 ms as a periodic 256x256 RGBA texture.
 *
 * Channels (all normalized 0..1, linear):
 *   R — low-frequency rolling wind gust strength
 *   G — pseudo-curl swirl X (centered at 0.5)
 *   B — pseudo-curl swirl Y (centered at 0.5)
 *   A — multi-octave wispy FBM billow density for smoke, spindrift & mist erosion
 */
export interface WindField {
  texture: DataTexture;
  uniforms: {
    uWindNoise: { value: DataTexture };
    uWindTime: { value: number };
    uWindDir: { value: Vector2 };
    uGustStrength: { value: number };
  };
  update: (time: number) => void;
  dispose: () => void;
}

function hashPeriodic(ix: number, iy: number, period: number, seed: number): number {
  const px = ((ix % period) + period) % period;
  const py = ((iy % period) + period) % period;
  let h = (px * 374761393 + py * 668265263 + seed * 1442695041) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function periodicValueNoise(u: number, v: number, period: number, seed: number): number {
  const x = u * period;
  const y = v * period;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = smooth(x - ix);
  const fy = smooth(y - iy);

  const a = hashPeriodic(ix, iy, period, seed);
  const b = hashPeriodic(ix + 1, iy, period, seed);
  const c = hashPeriodic(ix, iy + 1, period, seed);
  const d = hashPeriodic(ix + 1, iy + 1, period, seed);

  return (a + (b - a) * fx) + (c - a + (a - b - c + d) * fx) * fy;
}

function periodicFbm(
  u: number,
  v: number,
  basePeriod: number,
  octaves: number,
  seed: number
): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let period = basePeriod;
  for (let o = 0; o < octaves; o++) {
    sum += periodicValueNoise(u, v, period, seed + o * 97) * amp;
    norm += amp;
    period *= 2;
    amp *= 0.5;
  }
  return sum / Math.max(0.0001, norm);
}

export function createWindField(size = 256): WindField {
  const data = new Uint8Array(size * size * 4);
  const eps = 1 / size;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;

      // R: rolling broad gust waves
      const gust = periodicFbm(u, v, 3, 2, 11);

      // G/B: divergence-free-ish curl vector from finite differences of periodic scalar potential
      const pN = periodicFbm(u, v + eps * 2, 5, 2, 41);
      const pS = periodicFbm(u, v - eps * 2, 5, 2, 41);
      const pE = periodicFbm(u + eps * 2, v, 5, 2, 41);
      const pW = periodicFbm(u - eps * 2, v, 5, 2, 41);
      const curlX = Math.max(0, Math.min(1, 0.5 + (pN - pS) * 4.5));
      const curlY = Math.max(0, Math.min(1, 0.5 - (pE - pW) * 4.5));

      // A: rich 4-octave wispy smoke/cloud billow FBM with subtle contrast shaping
      const rawBillow = periodicFbm(u, v, 4, 4, 73);
      const billow = Math.max(0, Math.min(1, (rawBillow - 0.16) / 0.72));

      const i = (y * size + x) * 4;
      data[i] = Math.round(gust * 255);
      data[i + 1] = Math.round(curlX * 255);
      data[i + 2] = Math.round(curlY * 255);
      data[i + 3] = Math.round(billow * 255);
    }
  }

  const texture = new DataTexture(data, size, size, RGBAFormat, UnsignedByteType);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = NoColorSpace;
  texture.needsUpdate = true;

  // Consistent gentle night breeze direction across grass, pines, campfire smoke, chimney & mist motes
  const windDir = new Vector2(0.84, 0.54).normalize();
  const uniforms = {
    uWindNoise: { value: texture },
    uWindTime: { value: 0 },
    uWindDir: { value: windDir },
    uGustStrength: { value: 1.0 },
  };

  return {
    texture,
    uniforms,
    update: (time: number) => {
      uniforms.uWindTime.value = time;
      // Slow natural breathing gust rhythm (~12–20s cycles)
      uniforms.uGustStrength.value =
        0.92 + Math.sin(time * 0.34) * 0.22 + Math.sin(time * 0.79 + 1.4) * 0.1;
    },
    dispose: () => {
      texture.dispose();
    },
  };
}
