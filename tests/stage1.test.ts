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
  DEFAULT_EXPLORE_BOUNDS,
} from '../src/scene/controls/exploreController.ts';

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
      diffuse: './textures/weathered_brown_planks/diffuse.jpg',
      norGl: './textures/weathered_brown_planks/nor_gl.jpg',
      arm: './textures/weathered_brown_planks/arm.jpg',
    });
  });
});

describe('cinematicComposer defaults', () => {
  it('uses tuned Low N8AO half-res settings with transparencyAware and gammaCorrection disabled', () => {
    expect(DEFAULT_CINEMATIC_CONFIG.qualityMode).toBe('Low');
    expect(DEFAULT_CINEMATIC_CONFIG.aoSamples).toBe(8);
    expect(DEFAULT_CINEMATIC_CONFIG.denoiseSamples).toBe(4);
    expect(DEFAULT_CINEMATIC_CONFIG.denoiseRadius).toBe(12);
    expect(DEFAULT_CINEMATIC_CONFIG.halfRes).toBe(true);
    expect(DEFAULT_CINEMATIC_CONFIG.transparencyAware).toBe(false);
    expect(DEFAULT_CINEMATIC_CONFIG.gammaCorrection).toBe(false);
    expect(DEFAULT_CINEMATIC_CONFIG.bloomResolutionScale).toBe(0.5);
    expect(DEFAULT_CINEMATIC_CONFIG.bloomThreshold).toBeGreaterThanOrEqual(0.9);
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
});

describe('Stage 1 CC0 assets on disk', () => {
  const root = path.resolve(__dirname, '..');

  it('has the 2K HDRI, 4 PBR texture sets, and 4 compressed GLB models', () => {
    const expectedFiles = [
      'public/env/sunset_forest_2k.hdr',
      'public/textures/weathered_brown_planks/diffuse.jpg',
      'public/textures/weathered_brown_planks/nor_gl.jpg',
      'public/textures/weathered_brown_planks/arm.jpg',
      'public/textures/rock_wall_02/diffuse.jpg',
      'public/textures/rock_wall_02/nor_gl.jpg',
      'public/textures/rock_wall_02/arm.jpg',
      'public/textures/forest_leaves_02/diffuse.jpg',
      'public/textures/forest_leaves_02/nor_gl.jpg',
      'public/textures/forest_leaves_02/arm.jpg',
      'public/textures/knotted_pine_bark/diffuse.jpg',
      'public/textures/knotted_pine_bark/nor_gl.jpg',
      'public/textures/knotted_pine_bark/arm.jpg',
      'public/models/Lantern_01.glb',
      'public/models/fern_02.glb',
      'public/models/rock_moss_set_01.glb',
      'public/models/wooden_stool_01.glb',
    ];

    for (const rel of expectedFiles) {
      const full = path.join(root, rel);
      expect(fs.existsSync(full), `Missing asset: ${rel}`).toBe(true);
      expect(fs.statSync(full).size, `Empty asset: ${rel}`).toBeGreaterThan(0);
    }
  });
});
