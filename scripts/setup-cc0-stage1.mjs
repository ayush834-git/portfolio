#!/usr/bin/env node
/**
 * Stage 1+3 CC0 Asset Pipeline (Poly Haven API -> public/env, public/textures, public/models)
 * Fetches verified 1K mood HDRIs (Dawn/Dusk/Night), scanned PBR texture sets,
 * and Meshopt + WebP compressed glTF props with optional weld + simplify passes.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const FORCE = process.argv.includes('--force');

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
  { slug: 'Lantern_01', gltfRes: '2k', resize: 2048, simplifyRatio: null, simplifyError: null },
  { slug: 'fern_02', gltfRes: '2k', resize: 2048, simplifyRatio: null, simplifyError: null },
  { slug: 'rock_moss_set_01', gltfRes: '2k', resize: 2048, simplifyRatio: null, simplifyError: null },
  { slug: 'wooden_stool_01', gltfRes: '2k', resize: 2048, simplifyRatio: null, simplifyError: null },
  { slug: 'tree_stump_01', gltfRes: '1k', resize: 1024, simplifyTargetTris: 7000, simplifyError: 0.02 },
  { slug: 'wooden_axe_03', gltfRes: '1k', resize: 1024, simplifyTargetTris: null, simplifyError: null },
  { slug: 'dead_tree_trunk', gltfRes: '1k', resize: 1024, simplifyTargetTris: 9000, simplifyError: 0.02 },
  { slug: 'dry_branches_medium_01', gltfRes: '1k', resize: 1024, simplifyTargetTris: 6000, simplifyError: 0.03 },
  { slug: 'shrub_03', gltfRes: '1k', resize: 1024, simplifyTargetTris: null, simplifyError: null },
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
  const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const isWin = process.platform === 'win32';
  return execFileSync(npxCmd, ['gltf-transform', ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    shell: isWin,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function countTrianglesFromInspect(inspectOut) {
  // Parse gltf-transform inspect "total" or mesh row renderVertexCount/primitive triangles
  const lines = inspectOut.split(/\r?\n/);
  let sum = 0;
  for (const line of lines) {
    // Table lines look like: │ 0 │ ... │ TRIANGLES │ 12,345 │ ...
    const m = line.match(/TRIANGLES\s*│\s*([\d,]+)/i);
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
      console.log(`\n[HDRI] Cached: public/env/${outName}`);
      continue;
    }
    console.log(`\n[HDRI] Fetching ${slug} (${res} .hdr)...`);
    const files = await fetchJson(`https://api.polyhaven.com/files/${slug}`);
    const hdrUrl = files?.hdri?.[res]?.hdr?.url;
    if (!hdrUrl) {
      throw new Error(`Could not locate ${res} .hdr URL for ${slug}`);
    }
    const downloaded = await downloadFile(hdrUrl, dest);
    console.log(`  ${downloaded ? 'Downloaded' : 'Cached'}: public/env/${outName}`);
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
      console.log(`\n[PBR] Cached: public/textures/${slug}/ (${res})`);
      continue;
    }

    console.log(`\n[PBR] Fetching ${slug} (${res} Diffuse, nor_gl, arm)...`);
    const files = await fetchJson(`https://api.polyhaven.com/files/${slug}`);

    const diffuseBlock = files?.Diffuse?.[res] ?? files?.diff?.[res];
    const norBlock = files?.nor_gl?.[res];
    const armBlock = files?.arm?.[res];

    const mapSpecs = [
      { key: 'diffuse', block: diffuseBlock, preferred: ['jpg', 'png'] },
      { key: 'nor_gl', block: norBlock, preferred: ['jpg', 'png'] },
      { key: 'arm', block: armBlock, preferred: ['jpg', 'png'] },
    ];

    manifest[slug] = {};
    for (const spec of mapSpecs) {
      const picked = pickFormat(spec.block, spec.preferred);
      if (!picked) {
        throw new Error(`Missing ${res} ${spec.key} map for texture "${slug}"`);
      }
      const filename = `${spec.key}.${picked.ext}`;
      const dest = path.join(outDir, filename);
      const downloaded = await downloadFile(picked.url, dest);
      manifest[slug][spec.key] = `/textures/${slug}/${filename}`;
      console.log(`  ${downloaded ? 'Downloaded' : 'Cached'}: public/textures/${slug}/${filename}`);
    }
  }
  const manifestPath = path.join(ROOT, 'public', 'textures', 'manifest.json');
  await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  console.log(`\n[PBR] Wrote public/textures/manifest.json`);
}

async function setupModels() {
  const outModelsDir = path.join(ROOT, 'public', 'models');
  await fs.mkdir(outModelsDir, { recursive: true });

  for (const spec of MODEL_SPECS) {
    const finalGlb = path.join(outModelsDir, `${spec.slug}.glb`);
    if (!FORCE && (await exists(finalGlb))) {
      console.log(`\n[MODEL] Cached: public/models/${spec.slug}.glb`);
      continue;
    }

    console.log(`\n[MODEL] Fetching ${spec.slug} (${spec.gltfRes} glTF)...`);
    const files = await fetchJson(`https://api.polyhaven.com/files/${spec.slug}`);
    const gltfEntry = files?.gltf?.[spec.gltfRes]?.gltf ?? files?.gltf?.['1k']?.gltf ?? files?.gltf?.['2k']?.gltf;
    if (!gltfEntry?.url) {
      throw new Error(`Missing gltf entry for model "${spec.slug}"`);
    }

    const rawDir = path.join(ROOT, 'assets-raw', 'models', spec.slug);
    await fs.mkdir(rawDir, { recursive: true });

    const mainGltfPath = path.join(rawDir, `${spec.slug}.gltf`);
    await downloadFile(gltfEntry.url, mainGltfPath);

    const includes = gltfEntry.include ?? {};
    for (const [relPath, meta] of Object.entries(includes)) {
      if (meta?.url) {
        const dest = path.join(rawDir, relPath);
        await downloadFile(meta.url, dest);
      }
    }

    let workingGlb = path.join(rawDir, `${spec.slug}.resized.glb`);
    console.log(`  Resizing textures (${spec.resize}x${spec.resize})...`);
    runGltfTransform(['resize', mainGltfPath, workingGlb, '--width', String(spec.resize), '--height', String(spec.resize)]);

    if (spec.simplifyTargetTris) {
      const weldedGlb = path.join(rawDir, `${spec.slug}.welded.glb`);
      runGltfTransform(['weld', workingGlb, weldedGlb]);
      const inspectOut = runGltfTransform(['inspect', weldedGlb]);
      const rawTris = countTrianglesFromInspect(inspectOut);
      if (rawTris > spec.simplifyTargetTris) {
        const ratio = Math.max(0.05, Math.min(0.95, spec.simplifyTargetTris / rawTris));
        const simplifiedGlb = path.join(rawDir, `${spec.slug}.simplified.glb`);
        console.log(`  Simplifying ${rawTris} tris -> target ~${spec.simplifyTargetTris} (ratio ${ratio.toFixed(3)}, error ${spec.simplifyError})...`);
        runGltfTransform([
          'simplify',
          weldedGlb,
          simplifiedGlb,
          '--ratio',
          ratio.toFixed(4),
          '--error',
          String(spec.simplifyError ?? 0.02),
        ]);
        workingGlb = simplifiedGlb;
      } else {
        console.log(`  Raw triangles (${rawTris}) already within target ${spec.simplifyTargetTris}.`);
        workingGlb = weldedGlb;
      }
    }

    console.log(`  Optimizing (meshopt + webp) -> public/models/${spec.slug}.glb...`);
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
    const finalInspect = runGltfTransform(['inspect', finalGlb]);
    const finalTris = countTrianglesFromInspect(finalInspect);
    console.log(`  Ready: public/models/${spec.slug}.glb (${(stat.size / 1024).toFixed(1)} KB, ~${finalTris} tris)`);
  }
}

async function main() {
  console.log('=== cabin-portfolio CC0 Asset Pipeline ===');
  await setupHdris();
  await setupTextures();
  await setupModels();
  console.log('\nAll CC0 assets are ready.');
}

main().catch((err) => {
  console.error('\n[ERROR]', err);
  process.exit(1);
});
