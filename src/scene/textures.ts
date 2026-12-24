import { CanvasTexture, LinearFilter, RepeatWrapping, SRGBColorSpace } from 'three';

export interface PBRMapSet {
  map: CanvasTexture;
  bumpMap: CanvasTexture;
  roughnessMap: CanvasTexture;
}

export interface ProceduralTextureLibrary {
  cedarSiding: PBRMapSet;
  porchDeck: PBRMapSet;
  roofShingles: PBRMapSet;
  stoneWall: PBRMapSet;
  bark: PBRMapSet;
  ground: PBRMapSet;
  pineBough: CanvasTexture;
  fernFrond: CanvasTexture;
  softGlow: CanvasTexture;
  smokePuff: CanvasTexture;
  mistSheet: CanvasTexture;
  dispose: () => void;
}

function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function finishTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  repeatX = 1,
  repeatY = 1,
  wrap = true
): CanvasTexture {
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = isColor ? SRGBColorSpace : '';
  tex.wrapS = wrap ? RepeatWrapping : tex.wrapS;
  tex.wrapT = wrap ? RepeatWrapping : tex.wrapT;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createCedarSidingMaps(seed: number, darkDeck = false): PBRMapSet {
  const size = 512;
  const rng = createRng(seed);
  const [cCol, ctxC] = makeCanvas(size, size);
  const [cBmp, ctxB] = makeCanvas(size, size);
  const [cRgh, ctxR] = makeCanvas(size, size);

  const plankCount = darkDeck ? 10 : 9;
  const plankH = size / plankCount;

  ctxC.fillStyle = darkDeck ? '#2d2219' : '#3a291d';
  ctxC.fillRect(0, 0, size, size);
  ctxB.fillStyle = '#202020';
  ctxB.fillRect(0, 0, size, size);
  ctxR.fillStyle = '#e0e0e0';
  ctxR.fillRect(0, 0, size, size);

  for (let p = 0; p < plankCount; p++) {
    const y0 = p * plankH;
    const shade = 0.84 + rng() * 0.28;
    const baseR = Math.round((darkDeck ? 124 : 154) * shade);
    const baseG = Math.round((darkDeck ? 94 : 108) * shade);
    const baseB = Math.round((darkDeck ? 68 : 70) * shade);

    // Slight plank overlap gradient
    const g = ctxC.createLinearGradient(0, y0, 0, y0 + plankH - 3);
    g.addColorStop(0, `rgb(${Math.min(255, baseR + 12)}, ${Math.min(255, baseG + 9)}, ${Math.min(255, baseB + 6)})`);
    g.addColorStop(0.8, `rgb(${baseR}, ${baseG}, ${baseB})`);
    g.addColorStop(1, `rgb(${Math.max(0, baseR - 26)}, ${Math.max(0, baseG - 22)}, ${Math.max(0, baseB - 18)})`);
    ctxC.fillStyle = g;
    ctxC.fillRect(0, y0 + 1, size, plankH - 3);

    // Bump bevel
    const gb = ctxB.createLinearGradient(0, y0, 0, y0 + plankH);
    gb.addColorStop(0, '#9a9a9a');
    gb.addColorStop(0.08, '#d4d4d4');
    gb.addColorStop(0.88, '#bcbcbc');
    gb.addColorStop(1, '#181818');
    ctxB.fillStyle = gb;
    ctxB.fillRect(0, y0, size, plankH);

    // Roughness per plank
    const rVal = Math.round(175 + rng() * 52);
    ctxR.fillStyle = `rgb(${rVal},${rVal},${rVal})`;
    ctxR.fillRect(0, y0 + 1, size, plankH - 2);

    // Wood grain fibers
    for (let i = 0; i < 42; i++) {
      const fy = y0 + 3 + rng() * (plankH - 6);
      const alpha = 0.06 + rng() * 0.14;
      ctxC.strokeStyle = rng() > 0.5 ? `rgba(28, 18, 12, ${alpha})` : `rgba(182, 138, 96, ${alpha * 0.6})`;
      ctxC.lineWidth = 0.6 + rng() * 1.4;
      ctxC.beginPath();
      ctxC.moveTo(0, fy);
      const amp = 1.5 + rng() * 2.5;
      const phase = rng() * Math.PI * 2;
      for (let x = 0; x <= size; x += 32) {
        ctxC.lineTo(x, fy + Math.sin(x * 0.02 + phase) * amp);
      }
      ctxC.stroke();

      ctxB.strokeStyle = `rgba(90,90,90,${alpha * 0.9})`;
      ctxB.lineWidth = 0.8;
      ctxB.stroke();
    }

    // Subtle knots
    if (rng() > 0.52) {
      const kx = 40 + rng() * (size - 80);
      const ky = y0 + plankH * (0.28 + rng() * 0.44);
      const kr = 4 + rng() * 5;
      const kg = ctxC.createRadialGradient(kx, ky, 0.5, kx, ky, kr * 2.2);
      kg.addColorStop(0, 'rgba(32, 20, 12, 0.65)');
      kg.addColorStop(0.5, 'rgba(62, 40, 24, 0.28)');
      kg.addColorStop(1, 'rgba(0,0,0,0)');
      ctxC.fillStyle = kg;
      ctxC.beginPath();
      ctxC.ellipse(kx, ky, kr * 2.2, kr * 0.85, 0, 0, Math.PI * 2);
      ctxC.fill();
    }

    // Butt seam
    const seamX = Math.floor(rng() * size);
    ctxC.fillStyle = 'rgba(20, 14, 10, 0.72)';
    ctxC.fillRect(seamX, y0, 2, plankH);
    ctxB.fillStyle = '#151515';
    ctxB.fillRect(seamX, y0, 3, plankH);
  }

  return {
    map: finishTexture(cCol, true, darkDeck ? 2.5 : 2, darkDeck ? 1.5 : 1.4),
    bumpMap: finishTexture(cBmp, false, darkDeck ? 2.5 : 2, darkDeck ? 1.5 : 1.4),
    roughnessMap: finishTexture(cRgh, false, darkDeck ? 2.5 : 2, darkDeck ? 1.5 : 1.4),
  };
}

function createRoofShingleMaps(seed: number): PBRMapSet {
  const size = 512;
  const rng = createRng(seed);
  const [cCol, ctxC] = makeCanvas(size, size);
  const [cBmp, ctxB] = makeCanvas(size, size);
  const [cRgh, ctxR] = makeCanvas(size, size);

  ctxC.fillStyle = '#1f1916';
  ctxC.fillRect(0, 0, size, size);
  ctxB.fillStyle = '#141414';
  ctxB.fillRect(0, 0, size, size);
  ctxR.fillStyle = '#dadada';
  ctxR.fillRect(0, 0, size, size);

  const rows = 14;
  const rowH = size / rows;

  for (let r = 0; r < rows; r++) {
    const y = r * rowH;
    let x = -rng() * 30;
    while (x < size) {
      const w = 26 + rng() * 28;
      const shade = 0.72 + rng() * 0.45;
      const rr = Math.round(92 * shade);
      const gg = Math.round(78 * shade);
      const bb = Math.round(67 * shade);
      const g = ctxC.createLinearGradient(0, y, 0, y + rowH);
      g.addColorStop(0, `rgb(${Math.max(0, rr - 18)}, ${Math.max(0, gg - 16)}, ${Math.max(0, bb - 13)})`);
      g.addColorStop(0.85, `rgb(${rr}, ${gg}, ${bb})`);
      g.addColorStop(1, `rgb(${Math.min(255, rr + 10)}, ${Math.min(255, gg + 8)}, ${Math.min(255, bb + 6)})`);
      ctxC.fillStyle = g;
      ctxC.fillRect(x + 1, y + 1, w - 2, rowH - 2);

      // Occasional subtle moss patch
      if (rng() > 0.82) {
        ctxC.fillStyle = `rgba(68, 86, 54, ${0.22 + rng() * 0.25})`;
        ctxC.fillRect(x + 2, y + rowH * 0.45, w - 4, rowH * 0.5);
      }

      const bv = ctxB.createLinearGradient(0, y, 0, y + rowH);
      bv.addColorStop(0, '#444444');
      bv.addColorStop(0.92, '#e2e2e2');
      bv.addColorStop(1, '#181818');
      ctxB.fillStyle = bv;
      ctxB.fillRect(x + 1, y + 1, w - 2, rowH - 1);

      const rv = Math.round(188 + rng() * 50);
      ctxR.fillStyle = `rgb(${rv},${rv},${rv})`;
      ctxR.fillRect(x + 1, y + 1, w - 2, rowH - 2);

      x += w;
    }
  }

  return {
    map: finishTexture(cCol, true, 3.2, 2.2),
    bumpMap: finishTexture(cBmp, false, 3.2, 2.2),
    roughnessMap: finishTexture(cRgh, false, 3.2, 2.2),
  };
}

function createStoneWallMaps(seed: number): PBRMapSet {
  const size = 512;
  const rng = createRng(seed);
  const [cCol, ctxC] = makeCanvas(size, size);
  const [cBmp, ctxB] = makeCanvas(size, size);
  const [cRgh, ctxR] = makeCanvas(size, size);

  // Natural weathered mortar base (reduced polka-dot contrast against river stones)
  ctxC.fillStyle = '#48443d';
  ctxC.fillRect(0, 0, size, size);
  ctxB.fillStyle = '#181818';
  ctxB.fillRect(0, 0, size, size);
  ctxR.fillStyle = '#f2f2f2';
  ctxR.fillRect(0, 0, size, size);

  const rows = 9;
  const rowH = size / rows;
  for (let r = 0; r < rows; r++) {
    let x = -rng() * 34;
    const yCenter = r * rowH + rowH * 0.5;
    while (x < size + 20) {
      const w = 44 + rng() * 54;
      const h = rowH * (0.76 + rng() * 0.18);
      const tone = 82 + rng() * 58;
      const warm = (rng() - 0.45) * 18;
      const sr = Math.round(tone + warm);
      const sg = Math.round(tone + warm * 0.5);
      const sb = Math.round(tone - warm * 0.4);

      const cx = x + w * 0.5;
      const cy = yCenter + (rng() - 0.5) * 5;
      const drawStone = (ctx: CanvasRenderingContext2D, fill: string | CanvasGradient) => {
        ctx.fillStyle = fill;
        ctx.beginPath();
        const steps = 8;
        for (let s = 0; s <= steps; s++) {
          const ang = (s / steps) * Math.PI * 2;
          const jitter = 0.88 + Math.sin(ang * 3 + cx * 0.1) * 0.08 + (rng() - 0.5) * 0.06;
          const px = cx + Math.cos(ang) * w * 0.46 * jitter;
          const py = cy + Math.sin(ang) * h * 0.48 * jitter;
          if (s === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
      };

      const cg = ctxC.createRadialGradient(cx - w * 0.12, cy - h * 0.15, 2, cx, cy, w * 0.55);
      cg.addColorStop(0, `rgb(${Math.min(255, sr + 10)}, ${Math.min(255, sg + 8)}, ${Math.min(255, sb + 6)})`);
      cg.addColorStop(1, `rgb(${Math.max(0, sr - 14)}, ${Math.max(0, sg - 14)}, ${Math.max(0, sb - 12)})`);
      drawStone(ctxC, cg);

      if (rng() > 0.72) {
        ctxC.fillStyle = `rgba(68, 88, 52, ${0.18 + rng() * 0.24})`;
        ctxC.beginPath();
        ctxC.ellipse(cx + (rng() - 0.5) * 14, cy + h * 0.22, w * 0.26, h * 0.18, 0, 0, Math.PI * 2);
        ctxC.fill();
      }

      const bg = ctxB.createRadialGradient(cx, cy, 2, cx, cy, w * 0.5);
      bg.addColorStop(0, '#ededed');
      bg.addColorStop(0.7, '#bdbdbd');
      bg.addColorStop(1, '#303030');
      drawStone(ctxB, bg);

      const rv = Math.round(170 + rng() * 55);
      drawStone(ctxR, `rgb(${rv},${rv},${rv})`);

      x += w + 4;
    }
  }

  return {
    map: finishTexture(cCol, true, 1.8, 1.2),
    bumpMap: finishTexture(cBmp, false, 1.8, 1.2),
    roughnessMap: finishTexture(cRgh, false, 1.8, 1.2),
  };
}

function createBarkMaps(seed: number): PBRMapSet {
  const size = 256;
  const rng = createRng(seed);
  const [cCol, ctxC] = makeCanvas(size, size);
  const [cBmp, ctxB] = makeCanvas(size, size);
  const [cRgh, ctxR] = makeCanvas(size, size);

  ctxC.fillStyle = '#33251b';
  ctxC.fillRect(0, 0, size, size);
  ctxB.fillStyle = '#505050';
  ctxB.fillRect(0, 0, size, size);
  ctxR.fillStyle = '#e8e8e8';
  ctxR.fillRect(0, 0, size, size);

  for (let i = 0; i < 160; i++) {
    const x = rng() * size;
    const w = 2 + rng() * 8;
    const h = 30 + rng() * 140;
    const y = rng() * size;
    const dark = rng() > 0.45;
    ctxC.fillStyle = dark
      ? `rgba(28, 19, 14, ${0.35 + rng() * 0.35})`
      : `rgba(88, 66, 48, ${0.24 + rng() * 0.3})`;
    ctxC.fillRect(x, y, w, h);
    if (y + h > size) ctxC.fillRect(x, y - size, w, h);

    ctxB.fillStyle = dark ? '#242424' : '#cccccc';
    ctxB.fillRect(x, y, w * 0.85, h);
  }

  // Slight mossy vertical tint near base feel
  for (let i = 0; i < 24; i++) {
    ctxC.fillStyle = `rgba(62, 79, 49, ${0.14 + rng() * 0.16})`;
    ctxC.beginPath();
    ctxC.ellipse(rng() * size, rng() * size, 8 + rng() * 14, 18 + rng() * 28, 0, 0, Math.PI * 2);
    ctxC.fill();
  }

  return {
    map: finishTexture(cCol, true, 2, 4),
    bumpMap: finishTexture(cBmp, false, 2, 4),
    roughnessMap: finishTexture(cRgh, false, 2, 4),
  };
}

function createGroundMaps(seed: number): PBRMapSet {
  const size = 512;
  const rng = createRng(seed);
  const [cCol, ctxC] = makeCanvas(size, size);
  const [cBmp, ctxB] = makeCanvas(size, size);
  const [cRgh, ctxR] = makeCanvas(size, size);

  ctxC.fillStyle = '#48523d';
  ctxC.fillRect(0, 0, size, size);
  ctxB.fillStyle = '#808080';
  ctxB.fillRect(0, 0, size, size);
  ctxR.fillStyle = '#dcdcdc';
  ctxR.fillRect(0, 0, size, size);

  // Moss & loam patches
  for (let i = 0; i < 220; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = 12 + rng() * 38;
    const isMoss = rng() > 0.36;
    const g = ctxC.createRadialGradient(x, y, 2, x, y, r);
    if (isMoss) {
      g.addColorStop(0, `rgba(82, 98, 60, ${0.22 + rng() * 0.24})`);
      g.addColorStop(1, 'rgba(82,98,60,0)');
    } else {
      g.addColorStop(0, `rgba(92, 72, 52, ${0.22 + rng() * 0.22})`);
      g.addColorStop(1, 'rgba(92,72,52,0)');
    }
    ctxC.fillStyle = g;
    ctxC.beginPath();
    ctxC.arc(x, y, r, 0, Math.PI * 2);
    ctxC.fill();
  }

  // Scattered pine needles & pebbles
  for (let i = 0; i < 1800; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const ang = rng() * Math.PI * 2;
    const len = 3 + rng() * 8;
    ctxC.strokeStyle = rng() > 0.4 ? 'rgba(110, 82, 54, 0.38)' : 'rgba(54, 68, 42, 0.42)';
    ctxC.lineWidth = 0.9;
    ctxC.beginPath();
    ctxC.moveTo(x, y);
    ctxC.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    ctxC.stroke();

    ctxB.fillStyle = rng() > 0.5 ? 'rgba(210,210,210,0.22)' : 'rgba(60,60,60,0.22)';
    ctxB.fillRect(x, y, 2, 2);
  }

  return {
    map: finishTexture(cCol, true, 16, 16),
    bumpMap: finishTexture(cBmp, false, 16, 16),
    roughnessMap: finishTexture(cRgh, false, 16, 16),
  };
}

/** High-detail alpha-cutout conifer branch spray so pines look feathery, NEVER solid cones */
function createPineBoughTexture(seed: number): CanvasTexture {
  const size = 256;
  const rng = createRng(seed);
  const [canvas, ctx] = makeCanvas(size, size);
  ctx.clearRect(0, 0, size, size);

  // Central twig running bottom (trunk) → top (drooping tip)
  ctx.strokeStyle = '#3b2e22';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(size * 0.5, size * 0.98);
  ctx.quadraticCurveTo(size * 0.49, size * 0.5, size * 0.5, size * 0.08);
  ctx.stroke();

  // Radiating sub-twigs with dense needles
  const branches = 11;
  for (let b = 0; b < branches; b++) {
    const t = b / (branches - 1);
    const by = size * (0.9 - t * 0.78);
    const spread = (1 - t * 0.68) * size * 0.45;
    for (const dir of [-1, 1]) {
      const tipX = size * 0.5 + dir * spread * (0.85 + rng() * 0.25);
      const tipY = by - size * (0.06 + (1 - t) * 0.08);
      ctx.strokeStyle = '#3e3226';
      ctx.lineWidth = 2.4 * (1 - t * 0.5);
      ctx.beginPath();
      ctx.moveTo(size * 0.5, by);
      ctx.quadraticCurveTo(size * 0.5 + dir * spread * 0.45, by - 4, tipX, tipY);
      ctx.stroke();

      // Pine needles clustered along sub-twig
      const needles = 34;
      for (let n = 0; n < needles; n++) {
        const u = n / needles;
        const px = size * 0.5 + (tipX - size * 0.5) * u;
        const py = by + (tipY - by) * u;
        const ang = (dir === 1 ? -0.45 : Math.PI + 0.45) + (rng() - 0.5) * 1.9;
        const nLen = (11 + rng() * 14) * (1 - u * 0.35);
        const shade = 0.75 + rng() * 0.45 + (1 - t) * -0.08;
        ctx.strokeStyle = `rgb(${Math.round(38 * shade)}, ${Math.round(72 * shade)}, ${Math.round(48 * shade)})`;
        ctx.lineWidth = 2.4 + rng() * 1.8;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + Math.cos(ang) * nLen, py + Math.sin(ang) * nLen);
        ctx.stroke();
      }
    }
  }

  // Soft feathery tip needles
  for (let i = 0; i < 42; i++) {
    const px = size * (0.44 + rng() * 0.12);
    const py = size * (0.06 + rng() * 0.16);
    const ang = -Math.PI * 0.5 + (rng() - 0.5) * 1.8;
    const nLen = 10 + rng() * 14;
    const shade = 0.85 + rng() * 0.38;
    ctx.strokeStyle = `rgb(${Math.round(46 * shade)}, ${Math.round(84 * shade)}, ${Math.round(54 * shade)})`;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px + Math.cos(ang) * nLen, py + Math.sin(ang) * nLen);
    ctx.stroke();
  }

  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.minFilter = LinearFilter;
  tex.anisotropy = 4;
  return tex;
}

/** Alpha-cutout Pacific Northwest sword fern frond */
function createFernFrondTexture(): CanvasTexture {
  const w = 128;
  const h = 256;
  const [canvas, ctx] = makeCanvas(w, h);
  ctx.clearRect(0, 0, w, h);

  ctx.strokeStyle = '#334d28';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(w * 0.5, h * 0.98);
  ctx.quadraticCurveTo(w * 0.49, h * 0.5, w * 0.5, h * 0.04);
  ctx.stroke();

  const pairs = 19;
  for (let i = 0; i < pairs; i++) {
    const t = i / (pairs - 1);
    const y = h * (0.94 - t * 0.87);
    const env = Math.sin(Math.pow(t, 0.72) * Math.PI);
    const leafLen = Math.max(4, env * w * 0.44);
    for (const dir of [-1, 1]) {
      const green = Math.round(78 + t * 38);
      ctx.fillStyle = `rgb(${Math.round(48 + t * 20)}, ${green}, ${Math.round(34 + t * 14)})`;
      ctx.beginPath();
      ctx.moveTo(w * 0.5, y + 2);
      ctx.quadraticCurveTo(w * 0.5 + dir * leafLen * 0.55, y - 8, w * 0.5 + dir * leafLen, y - 6);
      ctx.quadraticCurveTo(w * 0.5 + dir * leafLen * 0.55, y + 2, w * 0.5, y - 3);
      ctx.closePath();
      ctx.fill();
    }
  }

  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

function createRadialTexture(innerAlpha: number, exponent: number): CanvasTexture {
  const size = 128;
  const [canvas, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x / (size - 1)) * 2 - 1;
      const dy = (y / (size - 1)) * 2 - 1;
      const d = Math.min(1, Math.hypot(dx, dy));
      const a = Math.pow(1 - d, exponent) * innerAlpha;
      const i = (y * size + x) * 4;
      img.data[i] = 255;
      img.data[i + 1] = 255;
      img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(a * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  return new CanvasTexture(canvas);
}

function createSmokePuffTexture(seed: number): CanvasTexture {
  const size = 128;
  const rng = createRng(seed);
  const [canvas, ctx] = makeCanvas(size, size);
  ctx.clearRect(0, 0, size, size);
  for (let i = 0; i < 16; i++) {
    const x = size * (0.34 + rng() * 0.32);
    const y = size * (0.34 + rng() * 0.32);
    const r = 18 + rng() * 28;
    const g = ctx.createRadialGradient(x, y, 2, x, y, r);
    g.addColorStop(0, 'rgba(236, 238, 240, 0.24)');
    g.addColorStop(1, 'rgba(236, 238, 240, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  return new CanvasTexture(canvas);
}

function createMistSheetTexture(seed: number): CanvasTexture {
  const size = 256;
  const rng = createRng(seed);
  const [canvas, ctx] = makeCanvas(size, size);
  ctx.clearRect(0, 0, size, size);
  for (let i = 0; i < 28; i++) {
    const x = size * (0.18 + rng() * 0.64);
    const y = size * (0.24 + rng() * 0.52);
    const rx = 32 + rng() * 58;
    const ry = 20 + rng() * 34;
    const g = ctx.createRadialGradient(x, y, 2, x, y, rx);
    g.addColorStop(0, 'rgba(255, 255, 255, 0.16)');
    g.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1, ry / rx);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  return new CanvasTexture(canvas);
}

export function createProceduralTextures(): ProceduralTextureLibrary {
  const cedarSiding = createCedarSidingMaps(101, false);
  const porchDeck = createCedarSidingMaps(202, true);
  const roofShingles = createRoofShingleMaps(303);
  const stoneWall = createStoneWallMaps(404);
  const bark = createBarkMaps(505);
  const ground = createGroundMaps(606);
  const pineBough = createPineBoughTexture(707);
  const fernFrond = createFernFrondTexture();
  const softGlow = createRadialTexture(1.0, 2.2);
  const smokePuff = createSmokePuffTexture(808);
  const mistSheet = createMistSheetTexture(909);

  const all: CanvasTexture[] = [
    cedarSiding.map, cedarSiding.bumpMap, cedarSiding.roughnessMap,
    porchDeck.map, porchDeck.bumpMap, porchDeck.roughnessMap,
    roofShingles.map, roofShingles.bumpMap, roofShingles.roughnessMap,
    stoneWall.map, stoneWall.bumpMap, stoneWall.roughnessMap,
    bark.map, bark.bumpMap, bark.roughnessMap,
    ground.map, ground.bumpMap, ground.roughnessMap,
    pineBough, fernFrond, softGlow, smokePuff, mistSheet,
  ];

  return {
    cedarSiding,
    porchDeck,
    roofShingles,
    stoneWall,
    bark,
    ground,
    pineBough,
    fernFrond,
    softGlow,
    smokePuff,
    mistSheet,
    dispose: () => {
      for (const tex of all) tex.dispose();
    },
  };
}
