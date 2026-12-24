#!/usr/bin/env node
/**
 * Stage 1 CC0 Asset Pipeline (Poly Haven API -> public/env, public/textures, public/models)
 * Fetches verified 1K mood HDRIs (Dawn/Dusk/Night), scanned PBR texture sets
 * (2K hero clearing/cabin + 1K bonfire ash bed), and 4 Meshopt + WebP glTF props.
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
  { slug: 'knotted_pine_bark', res: '2k' },
  { slug: 'burned_ground_01', res: '1k' },
];

const MODEL_SLUGS = [
  'Lantern_01',
  'fern_02',
  'rock_moss_set_01',
  'wooden_stool_01',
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
  const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const outModelsDir = path.join(ROOT, 'public', 'models');
  await fs.mkdir(outModelsDir, { recursive: true });

  for (const slug of MODEL_SLUGS) {
    const finalGlb = path.join(outModelsDir, `${slug}.glb`);
    if (!FORCE && (await exists(finalGlb))) {
      console.log(`\n[MODEL] Cached: public/models/${slug}.glb`);
      continue;
    }

    console.log(`\n[MODEL] Fetching ${slug} (2k glTF)...`);
    const files = await fetchJson(`https://api.polyhaven.com/files/${slug}`);
    const gltfEntry = files?.gltf?.['2k']?.gltf;
    if (!gltfEntry?.url) {
      throw new Error(`Missing 2k gltf entry for model "${slug}"`);
    }

    const rawDir = path.join(ROOT, 'assets-raw', 'models', slug);
    await fs.mkdir(rawDir, { recursive: true });

    const mainGltfPath = path.join(rawDir, `${slug}.gltf`);
    await downloadFile(gltfEntry.url, mainGltfPath);

    const includes = gltfEntry.include ?? {};
    for (const [relPath, meta] of Object.entries(includes)) {
      if (meta?.url) {
        const dest = path.join(rawDir, relPath);
        await downloadFile(meta.url, dest);
      }
    }

    const resizedGlb = path.join(rawDir, `${slug}.resized.glb`);
    console.log(`  Resizing textures (2048x2048)...`);
    execFileSync(
      npxCmd,
      ['gltf-transform', 'resize', mainGltfPath, resizedGlb, '--width', '2048', '--height', '2048'],
      { cwd: ROOT, stdio: 'inherit' },
    );

    console.log(`  Optimizing (meshopt + webp) -> public/models/${slug}.glb...`);
    execFileSync(
      npxCmd,
      [
        'gltf-transform',
        'optimize',
        resizedGlb,
        finalGlb,
        '--compress',
        'meshopt',
        '--texture-compress',
        'webp',
      ],
      { cwd: ROOT, stdio: 'inherit' },
    );

    const stat = await fs.stat(finalGlb);
    console.log(`  Ready: public/models/${slug}.glb (${(stat.size / 1024).toFixed(1)} KB)`);
  }
}

async function main() {
  console.log('=== cabin-portfolio Stage 1 CC0 Asset Pipeline ===');
  await setupHdris();
  await setupTextures();
  await setupModels();
  console.log('\nAll Stage 1 CC0 assets are ready.');
}

main().catch((err) => {
  console.error('\n[ERROR]', err);
  process.exit(1);
});
