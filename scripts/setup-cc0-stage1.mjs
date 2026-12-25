#!/usr/bin/env node
/**
 * cabin-portfolio CC0 Asset Pipeline (Poly Haven API -> public/env, public/textures, public/models)
 * Runs @gltf-transform/cli directly via node (no npx shell overhead or deprecation warnings).
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const FORCE = process.argv.includes('--force');
const GLTF_CLI = path.join(ROOT, 'node_modules', '@gltf-transform', 'cli', 'bin', 'cli.js');

const USER_AGENT =
  'Mozilla/5.0 (compatible; CabinPortfolioAssets/1.0; +https://polyhaven.com)';

const HDRI_SPECS = [
  { slug: 'misty_pines', res: '1k', outName: 'misty_pines_1k.hdr' },
  { slug: 'sunset_forest', res: '1k', outName: 'sunset_forest_1k.hdr' },
  { slug: 'satara_night_no_lamps', res: '1k', outName: 'satara_night_no_lamps_1k.hdr' },
];

const TEXTURE_SPECS = [
  { slug: 'weathered_brown_planks', res: '2k' },
  { slug: 'rock_wall_02', res: '2k' },
  { slug: 'forest_leaves_02', res: '2k' },
  { slug: 'knotted_pine_bark', res: '1k' },
  { slug: 'burned_ground_01', res: '1k' },
  { slug: 'rocky_trail', res: '1k' },
];

const MODEL_SPECS = [
  // Exterior hero props
  { slug: 'Lantern_01', gltfRes: '2k', resize: 2048, simplifyTargetTris: null, simplifyError: null },
  { slug: 'fern_02', gltfRes: '2k', resize: 2048, simplifyTargetTris: null, simplifyError: null },
  { slug: 'rock_moss_set_01', gltfRes: '1k', resize: 1024, simplifyTargetTris: 10000, simplifyError: 0.04, forceRebuild: false },
  { slug: 'wooden_stool_01', gltfRes: '2k', resize: 2048, simplifyTargetTris: null, simplifyError: null },
  { slug: 'tree_stump_01', gltfRes: '1k', resize: 1024, simplifyTargetTris: 3500, simplifyError: 0.05 },
  { slug: 'wooden_axe_03', gltfRes: '1k', resize: 1024, simplifyTargetTris: null, simplifyError: null },
  { slug: 'dead_tree_trunk', gltfRes: '1k', resize: 1024, simplifyTargetTris: 5000, simplifyError: 0.1 },
  { slug: 'dry_branches_medium_01', gltfRes: '1k', resize: 1024, simplifyTargetTris: 5500, simplifyError: 0.04 },
  { slug: 'shrub_03', gltfRes: '1k', resize: 1024, simplifyTargetTris: 3200, simplifyError: 0.05 },

  // Interior vaulted cabin studio props (1K glTF, resize 1024, simplify < 12k tris)
  { slug: 'wooden_table_02', gltfRes: '1k', resize: 1024, simplifyTargetTris: 9000, simplifyError: 0.03 },
  { slug: 'desk_lamp_arm_01', gltfRes: '1k', resize: 1024, simplifyTargetTris: 10000, simplifyError: 0.02 },
  { slug: 'tea_set_01', gltfRes: '1k', resize: 1024, simplifyTargetTris: 9000, simplifyError: 0.02 },
  { slug: 'book_encyclopedia_set_01', gltfRes: '1k', resize: 1024, simplifyTargetTris: 8000, simplifyError: 0.02 },
  { slug: 'industrial_wall_sconce', gltfRes: '1k', resize: 1024, simplifyTargetTris: 8000, simplifyError: 0.02 },
  { slug: 'scandinavian_masonry_heater', gltfRes: '1k', resize: 1024, simplifyTargetTris: 10000, simplifyError: 0.025 },
  { slug: 'mid_century_lounge_chair', gltfRes: '1k', resize: 1024, simplifyTargetTris: 10000, simplifyError: 0.025 },
  { slug: 'vintage_cabinet_01', gltfRes: '1k', resize: 1024, simplifyTargetTris: 9000, simplifyError: 0.025 },
  { slug: 'vintage_oil_lamp', gltfRes: '1k', resize: 1024, simplifyTargetTris: 9000, simplifyError: 0.02 },
  { slug: 'fancy_picture_frame_01', gltfRes: '1k', resize: 1024, simplifyTargetTris: 8000, simplifyError: 0.02 },

  // v2-world cozy interior density props (1K glTF, resize 1024, simplify < 12k tris)
  { slug: 'sofa_03', gltfRes: '1k', resize: 1024, simplifyTargetTris: 9500, simplifyError: 0.025 },
  { slug: 'coffee_table_round_01', gltfRes: '1k', resize: 1024, simplifyTargetTris: 6500, simplifyError: 0.025 },
  { slug: 'potted_plant_01', gltfRes: '1k', resize: 1024, simplifyTargetTris: 9500, simplifyError: 0.25 },
  { slug: 'brass_candleholders', gltfRes: '1k', resize: 1024, simplifyTargetTris: 8500, simplifyError: 0.12 },
  { slug: 'Chandelier_01', gltfRes: '1k', resize: 1024, simplifyTargetTris: 9500, simplifyError: 0.15 },
  { slug: 'vintage_pocket_watch', gltfRes: '1k', resize: 1024, simplifyTargetTris: 8500, simplifyError: 0.08 },
];

async function exists(filePath) {
  try {
    const stat = await fs.stat(filePath);
    return stat.size > 0;
  } catch {
    return false;
  }
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  return res.json();
}

async function downloadFile(url, destPath) {
  if (!FORCE && (await exists(destPath))) {
    return false;
  }
  await fs.mkdir(path.dirname(destPath), { recursive: true });
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} downloading ${url}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  await fs.writeFile(destPath, buf);
  return true;
}

function pickFormat(resBlock, preferred = ['jpg', 'png']) {
  if (!resBlock) return null;
  for (const ext of preferred) {
    if (resBlock[ext]?.url) return { ext, url: resBlock[ext].url };
  }
  const firstKey = Object.keys(resBlock)[0];
  if (firstKey && resBlock[firstKey]?.url) {
    return { ext: firstKey, url: resBlock[firstKey].url };
  }
  return null;
}

function runGltfTransform(args) {
  return execFileSync(process.execPath, [GLTF_CLI, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function countTrianglesFromInspect(inspectOut) {
  const clean = inspectOut.replace(/\x1b\[[0-9;]*m/g, '');
  let sum = 0;
  for (const line of clean.split(/\r?\n/)) {
    const m = line.match(/TRIANGLES\s*│\s*\d+\s*│\s*([\d,]+)/i);
    if (m && m[1]) {
      sum += Number(m[1].replaceAll(',', ''));
    }
  }
  return sum;
}

async function setupHdris() {
  for (const { slug, res, outName } of HDRI_SPECS) {
    const dest = path.join(ROOT, 'public', 'env', outName);
    if (!FORCE && (await exists(dest))) {
      console.log(`[HDRI] Cached: public/env/${outName}`);
      continue;
    }
    console.log(`[HDRI] Fetching ${slug} (${res} .hdr)...`);
    const files = await fetchJson(`https://api.polyhaven.com/files/${slug}`);
    const hdrUrl = files?.hdri?.[res]?.hdr?.url;
    if (!hdrUrl) throw new Error(`Could not locate ${res} .hdr URL for ${slug}`);
    await downloadFile(hdrUrl, dest);
    console.log(`  Downloaded: public/env/${outName}`);
  }
}

async function setupTextures() {
  const manifest = {};
  for (const { slug, res } of TEXTURE_SPECS) {
    const outDir = path.join(ROOT, 'public', 'textures', slug);
    await fs.mkdir(outDir, { recursive: true });
    const allCached =
      !FORCE &&
      (await exists(path.join(outDir, 'diffuse.jpg'))) &&
      (await exists(path.join(outDir, 'nor_gl.jpg'))) &&
      (await exists(path.join(outDir, 'arm.jpg')));
    if (allCached) {
      manifest[slug] = {
        diffuse: `/textures/${slug}/diffuse.jpg`,
        nor_gl: `/textures/${slug}/nor_gl.jpg`,
        arm: `/textures/${slug}/arm.jpg`,
      };
      continue;
    }

    console.log(`[PBR] Fetching ${slug} (${res})...`);
    const files = await fetchJson(`https://api.polyhaven.com/files/${slug}`);
    const mapSpecs = [
      { key: 'diffuse', block: files?.Diffuse?.[res] ?? files?.diff?.[res] },
      { key: 'nor_gl', block: files?.nor_gl?.[res] },
      { key: 'arm', block: files?.arm?.[res] },
    ];
    manifest[slug] = {};
    for (const spec of mapSpecs) {
      const picked = pickFormat(spec.block, ['jpg', 'png']);
      if (!picked) throw new Error(`Missing ${res} ${spec.key} for "${slug}"`);
      const filename = `${spec.key}.${picked.ext}`;
      await downloadFile(picked.url, path.join(outDir, filename));
      manifest[slug][spec.key] = `/textures/${slug}/${filename}`;
    }
  }
  await fs.writeFile(
    path.join(ROOT, 'public', 'textures', 'manifest.json'),
    JSON.stringify(manifest, null, 2) + '\n',
    'utf8'
  );
}

async function setupModels() {
  const outModelsDir = path.join(ROOT, 'public', 'models');
  await fs.mkdir(outModelsDir, { recursive: true });
  const onlyArg = process.argv.find((a) => a.startsWith('--only='));
  const onlySet = onlyArg ? new Set(onlyArg.slice(7).split(',')) : null;

  for (const spec of MODEL_SPECS) {
    if (onlySet && !onlySet.has(spec.slug)) continue;
    const finalGlb = path.join(outModelsDir, `${spec.slug}.glb`);
    if (!FORCE && !onlySet && (await exists(finalGlb))) {
      console.log(`[MODEL] Cached: public/models/${spec.slug}.glb`);
      continue;
    }

    console.log(`[MODEL] Fetching ${spec.slug} (${spec.gltfRes} glTF)...`);
    let files;
    try {
      files = await fetchJson(`https://api.polyhaven.com/files/${spec.slug}`);
    } catch (err) {
      console.warn(`  [WARN] Could not fetch ${spec.slug}: ${err.message}`);
      continue;
    }
    const gltfEntry =
      files?.gltf?.[spec.gltfRes]?.gltf ??
      files?.gltf?.['1k']?.gltf ??
      files?.gltf?.['2k']?.gltf;
    if (!gltfEntry?.url) {
      console.warn(`  [WARN] Missing gltf entry for "${spec.slug}"`);
      continue;
    }

    const rawDir = path.join(ROOT, 'assets-raw', 'models', spec.slug);
    await fs.mkdir(rawDir, { recursive: true });
    const mainGltfPath = path.join(rawDir, `${spec.slug}.gltf`);
    await downloadFile(gltfEntry.url, mainGltfPath);

    for (const [relPath, meta] of Object.entries(gltfEntry.include ?? {})) {
      if (meta?.url) await downloadFile(meta.url, path.join(rawDir, relPath));
    }

    let workingGlb = path.join(rawDir, `${spec.slug}.resized.glb`);
    runGltfTransform([
      'resize',
      mainGltfPath,
      workingGlb,
      '--width',
      String(spec.resize),
      '--height',
      String(spec.resize),
    ]);

    if (spec.simplifyTargetTris) {
      const weldedGlb = path.join(rawDir, `${spec.slug}.welded.glb`);
      runGltfTransform(['weld', workingGlb, weldedGlb]);
      const rawTris = countTrianglesFromInspect(runGltfTransform(['inspect', weldedGlb]));
      if (rawTris > spec.simplifyTargetTris) {
        const ratio = Math.max(0.05, Math.min(0.95, spec.simplifyTargetTris / rawTris));
        const simplifiedGlb = path.join(rawDir, `${spec.slug}.simplified.glb`);
        runGltfTransform([
          'simplify',
          weldedGlb,
          simplifiedGlb,
          '--ratio',
          ratio.toFixed(4),
          '--error',
          String(spec.simplifyError ?? 0.03),
        ]);
        workingGlb = simplifiedGlb;
      } else {
        workingGlb = weldedGlb;
      }
    }

    runGltfTransform([
      'optimize',
      workingGlb,
      finalGlb,
      '--compress',
      'meshopt',
      '--texture-compress',
      'webp',
    ]);

    const stat = await fs.stat(finalGlb);
    const finalTris = countTrianglesFromInspect(runGltfTransform(['inspect', finalGlb]));
    console.log(
      `  Ready: public/models/${spec.slug}.glb (${(stat.size / 1024).toFixed(1)} KB, ~${finalTris} tris)`
    );
  }
}

async function main() {
  console.log('=== cabin-portfolio CC0 Asset Pipeline ===');
  await setupHdris();
  await setupTextures();
  await setupModels();
  console.log('All CC0 assets are ready.');
}

main().catch((err) => {
  console.error('\n[ERROR]', err);
  process.exit(1);
});
