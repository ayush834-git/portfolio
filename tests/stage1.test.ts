import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import {
  ensureAoUv,
  ensureAoUvOnObject,
  getPbrTexturePaths,
} from '../src/scene/loaders/pbrMaterial.ts';
import { DEFAULT_CINEMATIC_CONFIG } from '../src/scene/post/cinematicComposer.ts';
import { getGroundHeight } from '../src/scene/world/terrain.ts';
import {
  ExploreController,
  clampExplorePosition,
  clampInteriorPosition,
  DEFAULT_EXPLORE_BOUNDS,
  DEFAULT_INTERIOR_BOUNDS,
} from '../src/scene/controls/exploreController.ts';
import { BLOG_ENTRIES } from '../src/config/blog.ts';
import { GALLERY_ITEMS } from '../src/config/gallery.ts';
import { PORTFOLIO } from '../src/config/portfolio.ts';
import { DEFAULT_MOOD_PRESET_ID, MOOD_PRESET_ORDER, MOOD_PRESETS } from '../src/scene/mood.ts';
import { computeBonfireFlicker } from '../src/scene/world/bonfire.ts';

describe('pbrMaterial & AO UV helpers', () => {
  it('copies uv to uv1 when uv1 is missing on procedural geometry', () => {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    expect(geo.getAttribute('uv1')).toBeUndefined();
    const added = ensureAoUv(geo);
    expect(added).toBe(true);
    expect(geo.getAttribute('uv1')).toBeDefined();
    expect(geo.getAttribute('uv1').count).toBe(geo.getAttribute('uv').count);
  });

  it('does not overwrite an existing uv1 attribute', () => {
    const geo = new THREE.PlaneGeometry(2, 2);
    const customUv1 = new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), 2);
    geo.setAttribute('uv1', customUv1);
    expect(ensureAoUv(geo)).toBe(false);
    expect(geo.getAttribute('uv1')).toBe(customUv1);
  });

  it('updates every mesh inside an Object3D hierarchy', () => {
    const group = new THREE.Group();
    group.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1)));
    group.add(new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 2)));
    expect(ensureAoUvOnObject(group)).toBe(2);
  });

  it('resolves canonical diffuse, nor_gl, and arm texture paths', () => {
    const paths = getPbrTexturePaths('weathered_brown_planks', './textures');
    expect(paths).toEqual({
      diffuse: './textures/weathered_brown_planks/diffuse.webp',
      norGl: './textures/weathered_brown_planks/nor_gl.webp',
      arm: './textures/weathered_brown_planks/arm.webp',
    });
  });
});

describe('cinematicComposer defaults', () => {
  it('uses stable full-res N8AO with transparencyAware and gammaCorrection disabled', () => {
    expect(DEFAULT_CINEMATIC_CONFIG.qualityMode).toBe('Medium');
    expect(DEFAULT_CINEMATIC_CONFIG.aoSamples).toBe(16);
    expect(DEFAULT_CINEMATIC_CONFIG.denoiseSamples).toBe(8);
    expect(DEFAULT_CINEMATIC_CONFIG.denoiseRadius).toBe(12);
    expect(DEFAULT_CINEMATIC_CONFIG.halfRes).toBe(true);
    expect(DEFAULT_CINEMATIC_CONFIG.transparencyAware).toBe(false);
    expect(DEFAULT_CINEMATIC_CONFIG.gammaCorrection).toBe(false);
    expect(DEFAULT_CINEMATIC_CONFIG.bloomResolutionScale).toBeCloseTo(0.5, 2);
    expect(DEFAULT_CINEMATIC_CONFIG.bloomThreshold).toBeCloseTo(1.0, 2);
    expect(DEFAULT_CINEMATIC_CONFIG.bloomStrength).toBeCloseTo(0.22, 2);
    expect(DEFAULT_CINEMATIC_CONFIG.bloomRadius).toBeCloseTo(0.65, 2);
  });
});

describe('ExploreController', () => {
  it('pauses Lenis in explore mode and resumes in story mode', () => {
    const camera = new THREE.PerspectiveCamera(46, 16 / 9, 0.1, 100);
    camera.position.set(0, 2, 10);
    const scroll = { stop: vi.fn(), start: vi.fn() };
    const onModeChange = vi.fn();

    const controller = new ExploreController({
      camera,
      domElement: null,
      getTerrainHeight: getGroundHeight,
      scrollController: scroll,
      onModeChange,
    });

    expect(controller.getMode()).toBe('story');
    controller.toggleMode();
    expect(controller.getMode()).toBe('explore');
    expect(scroll.stop).toHaveBeenCalledTimes(1);
    expect(onModeChange).toHaveBeenLastCalledWith('explore');

    controller.toggleMode();
    expect(controller.getMode()).toBe('story');
    expect(scroll.start).toHaveBeenCalledTimes(1);
    expect(onModeChange).toHaveBeenLastCalledWith('story');
    controller.dispose();
  });

  it('clamps explore position to clearing radius and terrain eye height', () => {
    const pos = new THREE.Vector3(60, -10, 0);
    clampExplorePosition(pos, getGroundHeight, DEFAULT_EXPLORE_BOUNDS);
    expect(Math.hypot(pos.x, pos.z)).toBeCloseTo(DEFAULT_EXPLORE_BOUNDS.maxRadius, 3);
    expect(pos.y).toBeCloseTo(
      getGroundHeight(pos.x, pos.z) + DEFAULT_EXPLORE_BOUNDS.eyeHeight,
      4
    );
  });

  it('prevents clipping inside the enclosed cabin footprint', () => {
    const inside = new THREE.Vector3(0.1, 1.65, 1.5);
    clampExplorePosition(inside, getGroundHeight, DEFAULT_EXPLORE_BOUNDS);
    expect(inside.z).toBeCloseTo(DEFAULT_EXPLORE_BOUNDS.cabinMaxZ, 4);
  });

  it('clamps interior explore positions inside studio walls and outside desk/stove obstacles', () => {
    const far = new THREE.Vector3(20, 0.5, -20);
    clampInteriorPosition(far, DEFAULT_INTERIOR_BOUNDS);
    expect(far.x).toBe(DEFAULT_INTERIOR_BOUNDS.maxX);
    expect(far.z).toBe(DEFAULT_INTERIOR_BOUNDS.minZ);
    expect(far.y).toBe(DEFAULT_INTERIOR_BOUNDS.eyeHeight);

    const inDesk = new THREE.Vector3(3.6, 1.65, 0.3);
    clampInteriorPosition(inDesk, DEFAULT_INTERIOR_BOUNDS);
    expect(inDesk.x).toBeCloseTo(3.12, 3);
  });

  it('wires real resume PDF, blog entries (AniSpin + Forma), and gallery items', () => {
    const root = path.resolve(__dirname, '..');
    expect(PORTFOLIO.owner.resumeUrl).toBe('/resume.pdf');
    expect(fs.existsSync(path.join(root, 'public/resume.pdf'))).toBe(true);
    expect(BLOG_ENTRIES.length).toBeGreaterThanOrEqual(4);
    const anispin = BLOG_ENTRIES.find((b) => b.tag === 'AniSpin');
    const forma = BLOG_ENTRIES.find((b) => b.tag === 'Forma');
    expect(anispin?.imageUrl).toBe('/projects/anispin.webp');
    expect(anispin?.repoUrl).toBe('https://github.com/ayush834-git/anispin');
    expect(forma?.repoUrl).toBe('https://github.com/ayush834-git/forma');
    expect(GALLERY_ITEMS).toHaveLength(4);
    expect(fs.existsSync(path.join(root, 'public/gallery/forge-ms-team.jpg'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'public/gallery/forge-ms-dusk.jpg'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'public/gallery/forge-ms-solo.jpg'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'public/gallery/invenza-cert-merit.jpg'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'public/gallery/invenza-cert-ayush.jpg'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'public/gallery/invenza-stage-award.jpg'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'public/models/dining_chair_02.glb'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'public/models/ceramic_cup_01.glb'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'public/models/desk_baked.glb'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'public/models/room_shell_uv1.glb'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'public/draco/draco_decoder.wasm'))).toBe(true);
    const bakedWebp = path.join(root, 'public/textures/baked_desk_2k.webp');
    expect(fs.existsSync(bakedWebp)).toBe(true);
    expect(fs.statSync(bakedWebp).size).toBeLessThanOrEqual(700 * 1024);
    const roomLm = path.join(root, 'public/textures/baked_room_lightmap_2k.webp');
    expect(fs.existsSync(roomLm)).toBe(true);
    expect(fs.statSync(roomLm).size).toBeLessThanOrEqual(700 * 1024);
    expect(fs.existsSync(path.join(root, 'public/textures/hearth_rug/diffuse.webp'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'public/textures/hearth_rug/nor_gl.webp'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'public/textures/hearth_rug/arm.webp'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'public/textures/book_leather/diffuse.webp'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'public/gallery/invenza-team-photo.jpg'))).toBe(true);
    const vaani = PORTFOLIO.projects.find((p) => p.id === 'vaaniledger');
    expect(vaani?.role).toMatch(/Team Project/i);
    expect(vaani?.summary).toMatch(/2 hours.*3 hours/i);
    expect(vaani?.gallery).toHaveLength(4);
    expect(JSON.stringify(PORTFOLIO)).not.toMatch(/red\s*bull/i);
    expect(JSON.stringify(BLOG_ENTRIES)).not.toMatch(/red\s*bull/i);
    for (const item of GALLERY_ITEMS.slice(0, 3)) {
      expect(item.caption).toMatch(/commercial use prohibited/i);
    }
  });
});

describe('Dawn / Dusk / Night mood presets & bonfire flicker', () => {
  it('defaults to Night mood and defines 1K HDRI presets with bonfire scaling from off (dawn) to full (night)', () => {
    expect(DEFAULT_MOOD_PRESET_ID).toBe('night');
    expect(MOOD_PRESET_ORDER).toEqual(['dawn', 'dusk', 'night']);
    expect(MOOD_PRESETS.dawn.hdriUrl).toContain('misty_pines_1k.hdr');
    expect(MOOD_PRESETS.dusk.hdriUrl).toContain('sunset_forest_1k.hdr');
    expect(MOOD_PRESETS.night.hdriUrl).toContain('satara_night_no_lamps_1k.hdr');
    expect(MOOD_PRESETS.dawn.bonfireIntensity).toBe(0);
    expect(MOOD_PRESETS.dusk.bonfireIntensity).toBeGreaterThan(0);
    expect(MOOD_PRESETS.dusk.bonfireIntensity).toBeLessThan(MOOD_PRESETS.night.bonfireIntensity);
    expect(MOOD_PRESETS.night.bonfireIntensity).toBe(1);
    expect(MOOD_PRESETS.night.mood.sunShaftOpacity).toBe(0);
  });

  it('returns zero flicker when unlit and bounded positive values when lit', () => {
    expect(computeBonfireFlicker(2.5, 0)).toBe(0);
    for (let i = 0; i < 20; i++) {
      const f = computeBonfireFlicker(i * 0.37, 1.0);
      expect(f).toBeGreaterThanOrEqual(0.25);
      expect(f).toBeLessThanOrEqual(1.2);
    }
  });
});

describe('Stage 1 CC0 assets on disk', () => {
  const root = path.resolve(__dirname, '..');

  it('has all 3 1K mood HDRIs, 6 PBR texture sets, 25 GLB models, and 4 gallery images', () => {
    const expectedFiles = [
      'public/env/misty_pines_1k.hdr',
      'public/env/sunset_forest_1k.hdr',
      'public/env/satara_night_no_lamps_1k.hdr',
      'public/env/milkyway_2020_2k.webp',
      'public/env/night_cirrus_256.png',
      'public/textures/weathered_brown_planks/diffuse.webp',
      'public/textures/weathered_brown_planks/nor_gl.webp',
      'public/textures/weathered_brown_planks/arm.webp',
      'public/textures/rock_wall_02/diffuse.webp',
      'public/textures/rock_wall_02/nor_gl.webp',
      'public/textures/rock_wall_02/arm.webp',
      'public/textures/forest_leaves_02/diffuse.webp',
      'public/textures/forest_leaves_02/nor_gl.webp',
      'public/textures/forest_leaves_02/arm.webp',
      'public/textures/knotted_pine_bark/diffuse.webp',
      'public/textures/knotted_pine_bark/nor_gl.webp',
      'public/textures/knotted_pine_bark/arm.webp',
      'public/textures/burned_ground_01/diffuse.webp',
      'public/textures/burned_ground_01/nor_gl.webp',
      'public/textures/burned_ground_01/arm.webp',
      'public/textures/rocky_trail/diffuse.webp',
      'public/textures/rocky_trail/nor_gl.webp',
      'public/textures/rocky_trail/arm.webp',
      'public/models/Lantern_01.glb',
      'public/models/fern_02.glb',
      'public/models/rock_moss_set_01.glb',
      'public/models/wooden_stool_01.glb',
      'public/models/tree_stump_01.glb',
      'public/models/wooden_axe_03.glb',
      'public/models/dead_tree_trunk.glb',
      'public/models/dry_branches_medium_01.glb',
      'public/models/shrub_03.glb',
      'public/models/wooden_table_02.glb',
      'public/models/desk_lamp_arm_01.glb',
      'public/models/tea_set_01.glb',
      'public/models/book_encyclopedia_set_01.glb',
      'public/models/industrial_wall_sconce.glb',
      'public/models/scandinavian_masonry_heater.glb',
      'public/models/mid_century_lounge_chair.glb',
      'public/models/vintage_cabinet_01.glb',
      'public/models/vintage_oil_lamp.glb',
      'public/models/fancy_picture_frame_01.glb',
      'public/models/sofa_03.glb',
      'public/models/coffee_table_round_01.glb',
      'public/models/potted_plant_01.glb',
      'public/models/brass_candleholders.glb',
      'public/models/Chandelier_01.glb',
      'public/models/vintage_pocket_watch.glb',
      'public/gallery/gallery-01-twilight.jpg',
      'public/gallery/gallery-02-sierra.jpg',
      'public/gallery/gallery-03-pines.jpg',
      'public/gallery/gallery-04-forest.jpg',
    ];

    for (const rel of expectedFiles) {
      const full = path.join(root, rel);
      expect(fs.existsSync(full), `Missing asset: ${rel}`).toBe(true);
      expect(fs.statSync(full).size, `Empty asset: ${rel}`).toBeGreaterThan(0);
    }
  });

  it('uses Clash Display instead of Instrument Serif and omits FPS from normal HUD', () => {
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    const css = fs.readFileSync(path.join(root, 'src/styles/main.css'), 'utf8');
    const hud = fs.readFileSync(path.join(root, 'src/ui/Hud.ts'), 'utf8');
    expect(html).not.toMatch(/Instrument\+Serif|Instrument Serif/i);
    expect(css).not.toMatch(/Instrument Serif/i);
    expect(html).toContain('clash-display');
    expect(html).toContain('viewport-fit=cover');
    expect(css).toContain('Clash Display');
    expect(css).toContain('100dvh');
    expect(hud).not.toMatch(/\bfps\b/i);
  });
});

import {
  detectInitialQualityTier,
  getQualityTierConfig,
  parseQualityParam,
  QualityWatchdog,
  stepDownTier,
} from '../src/scene/qualityTier.ts';
import { computeWallFocusPose, sampleRailPose } from '../src/scene/cameraMath.ts';

describe('qualityTier engine & portrait camera framing', () => {
  it('classifies weak GPUs, low memory, software WebGL, and reduced motion as low', () => {
    expect(
      detectInitialQualityTier({
        prefersReducedMotion: true,
        rendererInfo: 'NVIDIA RTX 4080',
        hardwareConcurrency: 16,
        deviceMemory: 16,
        isCoarsePointer: false,
        devicePixelRatio: 1,
        viewportWidth: 1920,
      })
    ).toBe('low');
    expect(
      detectInitialQualityTier({
        prefersReducedMotion: false,
        rendererInfo: 'Google SwiftShader',
        hardwareConcurrency: 8,
        deviceMemory: 8,
        isCoarsePointer: false,
        devicePixelRatio: 1,
        viewportWidth: 1440,
      })
    ).toBe('low');
    expect(
      detectInitialQualityTier({
        prefersReducedMotion: false,
        rendererInfo: 'Intel UHD Graphics 620',
        hardwareConcurrency: 8,
        deviceMemory: 8,
        isCoarsePointer: false,
        devicePixelRatio: 1,
        viewportWidth: 1440,
      })
    ).toBe('low');
    expect(
      detectInitialQualityTier({
        prefersReducedMotion: false,
        rendererInfo: 'Intel(R) Arc(TM) 130T GPU',
        hardwareConcurrency: 16,
        deviceMemory: 16,
        isCoarsePointer: false,
        devicePixelRatio: 1,
        viewportWidth: 1920,
      })
    ).toBe('high');
    expect(
      detectInitialQualityTier({
        prefersReducedMotion: false,
        rendererInfo: 'Apple GPU',
        hardwareConcurrency: 6,
        isCoarsePointer: true,
        devicePixelRatio: 3,
        viewportWidth: 390,
      })
    ).toBe('medium');
  });

  it('enforces per-tier budgets and caps low mobile dpr at 0.9 when physical width > 1080', () => {
    const high = getQualityTierConfig('high');
    const med = getQualityTierConfig('medium', { isCoarsePointer: false });
    const lowMobile = getQualityTierConfig('low', {
      isCoarsePointer: true,
      viewportWidth: 390,
      devicePixelRatio: 3,
    });
    expect(high.useN8ao).toBe(false);
    expect(high.shadowMapSize).toBe(2048);
    expect(high.starCount).toBe(5500);
    expect(med.useComposer).toBe(false);
    expect(med.useN8ao).toBe(false);
    expect(med.useBloom).toBe(false);
    expect(med.maxDpr).toBe(1.0);
    expect(med.shadowMapSize).toBe(1024);
    expect(med.starCount).toBe(3000);
    expect(lowMobile.useComposer).toBe(false);
    expect(lowMobile.useN8ao).toBe(false);
    expect(lowMobile.shadowMapEnabled).toBe(false);
    expect(lowMobile.useContactShadows).toBe(true);
    expect(lowMobile.maxDpr).toBe(0.9);
    expect(lowMobile.starCount).toBe(1500);
    expect(lowMobile.maxAnisotropy).toBe(1);
    expect(stepDownTier('high')).toBe('medium');
    expect(stepDownTier('medium')).toBe('low');
    expect(stepDownTier('low')).toBeNull();
    expect(parseQualityParam('LITE')).toBe('low');
    expect(parseQualityParam('BALANCED')).toBe('medium');
    expect(parseQualityParam('medium')).toBe('medium');
    expect(parseQualityParam('invalid')).toBeNull();
  });

  it('steps down only after 6s cooldown + rolling 60 frames below 30 FPS and suggests 2D once below 26 FPS for 4s', () => {
    const wd = new QualityWatchdog({
      sampleSize: 60,
      cooldownSec: 6.0,
      downgradeFps: 30,
      suggest2dFps: 26,
      suggest2dHoldSec: 4.0,
    });
    // Cooldown frames at 20 FPS must NOT downgrade immediately
    for (let i = 0; i < 60; i++) expect(wd.tick(0.05, true, 'high')).toBeNull();
    // Hidden tab frames ignored
    expect(wd.tick(0.1, false, 'high')).toBeNull();
    // Tab-switch spike ignored
    expect(wd.tick(1.5, true, 'high')).toBeNull();
    // Finish remaining 3s cooldown at 20 FPS -> triggers downgrade (high -> medium)
    let downgraded = false;
    for (let i = 0; i < 65; i++) {
      if (wd.tick(0.05, true, 'high') === 'downgrade') downgraded = true;
    }
    expect(downgraded).toBe(true);

    // On medium, sustained ~20 FPS for >4s suggests Fast 2D View exactly once
    let suggestCount = 0;
    for (let i = 0; i < 110; i++) {
      if (wd.tick(0.05, true, 'medium') === 'suggest-2d') suggestCount += 1;
    }
    expect(suggestCount).toBe(1);
  });

  it('frames portrait mobile stops wider with <= 72 FOV finale and wall focus poses', () => {
    const d01 = sampleRailPose(0.05, 16 / 9);
    const m01 = sampleRailPose(0.05, 390 / 844);
    expect(m01.fov).toBeGreaterThanOrEqual(d01.fov + 9);
    expect(m01.target.y).toBeLessThan(d01.target.y);
    const mSky = sampleRailPose(1.0, 390 / 844);
    expect(mSky.fov).toBeLessThanOrEqual(72);
    const craft0 = computeWallFocusPose('craft', 0, 390 / 844);
    const craft3 = computeWallFocusPose('craft', 3, 390 / 844);
    expect(craft0.target.x).toBeLessThan(craft3.target.x);
    const gal1 = computeWallFocusPose('gallery', 1, 390 / 844);
    expect(gal1.target.z).toBeGreaterThan(3);
  });

  it('enforces highp window shaders without transmission and gallery shortTitles', () => {
    const root = path.resolve(__dirname, '..');
    const cabinSrc = fs.readFileSync(path.join(root, 'src/scene/world/cabin.ts'), 'utf8');
    const intSrc = fs.readFileSync(path.join(root, 'src/scene/world/interior.ts'), 'utf8');
    expect(cabinSrc).not.toMatch(/transmission\s*:/);
    expect(intSrc).not.toMatch(/transmission\s*:/);
    expect(cabinSrc).toContain("precision: 'highp'");
    expect(cabinSrc).toContain('precision highp float;');
    expect(intSrc).toContain("precision: 'highp'");
    expect(intSrc).toContain('precision highp float;');
    for (const g of GALLERY_ITEMS) {
      expect(g.shortTitle.length).toBeGreaterThan(2);
    }
  });
});

import { PHONOGRAPH_TRACKS } from '../src/config/music.ts';
import { VINYL_33_RPM_RAD_S } from '../src/scene/phonograph.ts';

describe('phonograph & compliant YouTube player', () => {
  it('defines editable tracks, 33 1/3 RPM spin rate, and omits deprecated YouTube params and Rain UI', () => {
    const root = path.resolve(__dirname, '..');
    const playerSrc = fs.readFileSync(path.join(root, 'src/ui/PhonographPlayer.ts'), 'utf8');
    const hudSrc = fs.readFileSync(path.join(root, 'src/ui/Hud.ts'), 'utf8');
    const intSrc = fs.readFileSync(path.join(root, 'src/scene/world/interior.ts'), 'utf8');
    const atmSrc = fs.readFileSync(path.join(root, 'src/scene/world/atmosphere.ts'), 'utf8');

    expect(PHONOGRAPH_TRACKS.length).toBeGreaterThanOrEqual(3);
    for (const t of PHONOGRAPH_TRACKS) {
      expect(t.youtubeId.length).toBeGreaterThanOrEqual(8);
      expect(t.title.length).toBeGreaterThan(2);
    }
    expect(VINYL_33_RPM_RAD_S).toBeCloseTo(3.49066, 3);
    expect(playerSrc).toContain('width: 260');
    expect(playerSrc).toContain('height: 200');
    expect(playerSrc).not.toMatch(/modestbranding|showinfo/);
    expect(hudSrc).not.toMatch(/data-rain-toggle|Rain on Glass/i);
    expect(intSrc).not.toMatch(/uRainEnabled|winRainMesh/);
    expect(atmSrc).not.toMatch(/extRainMesh/);
  });
});

describe('Step 3 guidance, optional MP3 ambience, curiosities & sleeve sizing', () => {
  it('wires SplitText + ScrambleTextPlugin, pure <audio> MP3 loader with zero synth nodes, 4 curiosities, and full-width mobile iframe', () => {
    const root = path.resolve(__dirname, '..');
    const overlaySrc = fs.readFileSync(path.join(root, 'src/ui/ChaptersOverlay.ts'), 'utf8');
    const ambienceSrc = fs.readFileSync(path.join(root, 'src/audio/cabinAmbience.ts'), 'utf8');
    const mainSrc = fs.readFileSync(path.join(root, 'src/main.ts'), 'utf8');
    const expSrc = fs.readFileSync(path.join(root, 'src/scene/experience.ts'), 'utf8');
    const cssSrc = fs.readFileSync(path.join(root, 'src/styles/main.css'), 'utf8');

    expect(overlaySrc).toContain('SplitText');
    expect(overlaySrc).toContain('ScrambleTextPlugin');
    expect(overlaySrc).toContain('Enter with Sound');
    expect(overlaySrc).toContain('Click the brass phonograph for YouTube music');
    expect(overlaySrc).toContain('Click the moon to launch a shooting star');

    // Zero procedural Web Audio synth / oscillator / noise generators
    expect(ambienceSrc).not.toMatch(/OscillatorNode|createOscillator|createBufferSource|createBiquadFilter|AudioContext|webkitAudioContext|Dmaj9|playStokePop/);
    expect(ambienceSrc).toContain('./audio/cabin-ambient.mp3');
    expect(ambienceSrc).toContain('TARGET_VOLUME = 0.25');
    expect(ambienceSrc).toContain('setYouTubeActive');
    expect(ambienceSrc).toContain('pauseAndMute');
    expect(ambienceSrc).toContain("contentType.includes('text/html')");

    // Routes Sound pill & Enter with Sound to YouTube sleeve when MP3 is absent
    expect(mainSrc).toContain('playRealSound');
    expect(mainSrc).toContain('phonographPlayer.openAndPlay()');
    expect(mainSrc).toContain('ambience.pauseAndMute()');

    for (const label of [
      'PLAY VINYL',
      'OPEN JOURNAL',
      'VIEW RESUME',
      'STOKE FIRE',
      'FLICKER',
      'WISH',
      'CONNECT',
    ]) {
      expect(expSrc).toContain(`'${label}'`);
    }
    expect(expSrc).not.toContain('SYNC TIME');
    expect(overlaySrc).not.toMatch(/pocket watch/i);
    expect(cssSrc).toContain('min-width: 240px');
    expect(cssSrc).toContain('rgba(255, 255, 255, 0.12)');
    expect(cssSrc).not.toContain('feTurbulence');
    const mainTs = fs.readFileSync(path.join(root, 'src/main.ts'), 'utf8');
    expect(mainTs).not.toContain('glass-grain.png');
    expect(cssSrc).not.toContain('glass-grain.png');
    const bonfireSrc = fs.readFileSync(path.join(root, 'src/scene/world/bonfire.ts'), 'utf8');
    expect(bonfireSrc).not.toMatch(/fireLight\.position\.set\(\s*Math\.sin/);
  });
});

describe('Porch clearance & calm pacing', () => {
  it('routes II Porch (0.22..0.38) through the open doorway clear of the right porch post (x=+0.54) and door jambs', () => {
    for (let t = 0.22; t < 0.38; t += 0.005) {
      const p = sampleRailPose(t, 16 / 9).position;
      // Right porch post face is x=+0.54 at z∈[3.87,4.09]; maintain >= 0.35m horizontal clearance
      expect(p.x).toBeLessThan(0.19);
      // Left railing end is x=-1.72
      expect(p.x).toBeGreaterThan(-1.37);
      // Never clip behind solid front wall at z=1.70
      expect(p.z).toBeGreaterThanOrEqual(2.05);
    }
  });
});
