import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { Cache, Euler, Quaternion, Vector3 } from 'three';
import type { PortfolioConfig } from '../config/portfolio.ts';
import { computeAxisReadout, dampScalar, sampleRailPose, type AxisTelemetry } from './cameraMath.ts';
import { ExploreController, type CameraMode } from './controls/exploreController.ts';
import {
  lerpMoodState,
  MOOD_PRESET_ORDER,
  MOOD_PRESETS,
  type MoodPresetId,
  type MoodState,
} from './mood.ts';
import { createSceneRenderer, type RenderStats } from './renderer.ts';
import { createProceduralTextures } from './textures.ts';
import { buildAtmosphere } from './world/atmosphere.ts';
import { buildBonfire } from './world/bonfire.ts';
import { buildCabin, loadOptionalCabinGLB } from './world/cabin.ts';
import { buildForest } from './world/forest.ts';
import { buildTerrain, getGroundHeight } from './world/terrain.ts';

gsap.registerPlugin(ScrollTrigger);

export interface FrameUpdate {
  progress: number;
  mood: MoodState;
  moodId: MoodPresetId;
  telemetry: AxisTelemetry;
  mode: CameraMode;
  fps: number;
  stats: RenderStats;
}

export interface ExperienceController {
  scrollToProgress: (progress: number) => void;
  setScrollLocked: (locked: boolean) => void;
  setProgressManual: (progress: number) => void;
  setMoodPreset: (id: MoodPresetId) => void;
  getMoodPreset: () => MoodPresetId;
  toggleExploreMode: () => CameraMode;
  getExploreMode: () => CameraMode;
  destroy: () => void;
}

export function createCabinExperience(
  canvas: HTMLCanvasElement,
  scrollTrack: HTMLElement,
  config: PortfolioConfig,
  onFrame: (state: FrameUpdate) => void,
  onReady: () => void,
  onLoadProgress: (pct: number, message: string) => void
): ExperienceController {
  Cache.enabled = true;
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  onLoadProgress(12, 'INIT · WEBGL2, N8AO & ACES FILMIC PIPELINE');
  const textures = createProceduralTextures();
  const sceneRenderer = createSceneRenderer(canvas, config.sceneOptions.enableBloom);
  const { scene, camera, renderer } = sceneRenderer;
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  onLoadProgress(24, 'BUILD · TERRAIN, CABIN, BONFIRE & FOREST');
  const terrain = buildTerrain(textures, maxAniso);
  scene.add(terrain.group);

  const bonfire = buildBonfire(textures, maxAniso);
  scene.add(bonfire.group);

  const cabin = buildCabin(textures, maxAniso, (rockGlbRoot) => {
    bonfire.attachRingStonesFromGlb(rockGlbRoot);
  });
  scene.add(cabin.group);

  const forest = buildForest(textures, maxAniso);
  scene.add(forest.group);

  const atmosphere = buildAtmosphere(textures, cabin.chimneyTopWorld, cabin.lanternWorld);
  scene.add(atmosphere.group);

  // Smooth Lenis virtual scroll wired into GSAP ticker (paused automatically in Explore mode).
  const lenis = new Lenis({
    duration: prefersReducedMotion ? 0.45 : 1.28,
    easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
    smoothWheel: true,
    wheelMultiplier: 0.92,
    touchMultiplier: 1.5,
  });

  let targetProgress = 0;
  let currentProgress = 0;
  let scrollVelocity = 0;
  let currentMode: CameraMode = 'story';
  let smoothedFps = 60;

  // Dawn / Dusk / Night mood state with smooth exposure/env dip swap (no jarring HDRI pop).
  let activeMoodId: MoodPresetId = 'dusk';
  let transitionFromMood: MoodState = MOOD_PRESETS.dusk.mood;
  let transitionToMood: MoodState = MOOD_PRESETS.dusk.mood;
  let currentMood: MoodState = MOOD_PRESETS.dusk.mood;
  let transitionFromFire = MOOD_PRESETS.dusk.bonfireIntensity;
  let transitionToFire = MOOD_PRESETS.dusk.bonfireIntensity;
  let currentFireIntensity = MOOD_PRESETS.dusk.bonfireIntensity;
  let transitionT = 1.0;
  let envSwappedForTransition = true;
  const TRANSITION_DURATION_SEC = prefersReducedMotion ? 0.08 : 0.46;

  const syncDomMood = (id: MoodPresetId) => {
    document.documentElement.dataset.mood = id;
    document.body.dataset.themeMode = 'dark';
  };
  syncDomMood(activeMoodId);

  const setMoodPreset = (nextId: MoodPresetId) => {
    if (!MOOD_PRESETS[nextId]) return;
    if (nextId === activeMoodId && transitionT >= 1.0) return;
    activeMoodId = nextId;
    transitionFromMood = { ...currentMood };
    transitionToMood = MOOD_PRESETS[nextId].mood;
    transitionFromFire = currentFireIntensity;
    transitionToFire = MOOD_PRESETS[nextId].bonfireIntensity;
    transitionT = 0.0;
    envSwappedForTransition = false;
    syncDomMood(nextId);
  };

  // Keyboard shortcuts 1 / 2 / 3 for Dawn / Dusk / Night
  const onMoodKeyDown = (event: KeyboardEvent) => {
    const tag = (event.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;
    if (event.key === '1') setMoodPreset('dawn');
    else if (event.key === '2') setMoodPreset('dusk');
    else if (event.key === '3') setMoodPreset('night');
  };
  window.addEventListener('keydown', onMoodKeyDown);

  // Hybrid Story <-> Explore free-roam controller (E key or HUD button).
  const exploreController = new ExploreController({
    camera,
    domElement: canvas,
    getTerrainHeight: getGroundHeight,
    scrollController: lenis,
    bounds: {
      maxRadius: 21,
      eyeHeight: 1.65,
      cabinMinX: -3.9,
      cabinMaxX: 4.25,
      cabinMinZ: -4.25,
      cabinMaxZ: 4.55,
    },
    onModeChange: (mode) => {
      currentMode = mode;
      document.body.classList.toggle('is-exploring', mode === 'explore');
    },
  });

  lenis.on('scroll', (e) => {
    scrollVelocity = e.velocity;
    ScrollTrigger.update();
  });

  const scrollTrigger = ScrollTrigger.create({
    trigger: scrollTrack,
    start: 'top top',
    end: 'bottom bottom',
    scrub: true,
    onUpdate: (self) => {
      targetProgress = self.progress;
    },
  });

  // Subtle mouse-look micro-parallax in Story mode
  let mouseX = 0;
  let mouseY = 0;
  let smoothMouseX = 0;
  let smoothMouseY = 0;

  const onPointerMove = (e: PointerEvent) => {
    mouseX = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
    mouseY = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
  };
  window.addEventListener('pointermove', onPointerMove, { passive: true });

  const onResize = () => {
    sceneRenderer.resize(window.innerWidth, window.innerHeight);
    ScrollTrigger.refresh();
  };
  window.addEventListener('resize', onResize, { passive: true });

  const lookTarget = new Vector3();
  const rollQuat = new Quaternion();
  const rollEuler = new Euler();
  const zAxis = new Vector3(0, 0, 1);

  let elapsed = 0;
  let lastTime = performance.now() / 1000;
  let manualOverride = false;
  let destroyed = false;
  let tickerAttached = false;

  const tickerFn = (timeSec: number) => {
    if (destroyed) return;
    const dt = Math.min(0.05, Math.max(0.001, timeSec - lastTime));
    lastTime = timeSec;
    elapsed += dt;

    const instFps = 1 / dt;
    smoothedFps = smoothedFps * 0.92 + instFps * 0.08;

    // Step smooth Dawn/Dusk/Night transition + trough HDRI/shadow swap
    if (transitionT < 1.0) {
      transitionT = Math.min(1.0, transitionT + dt / TRANSITION_DURATION_SEC);
      const ease = transitionT * transitionT * (3 - 2 * transitionT);
      currentMood = lerpMoodState(transitionFromMood, transitionToMood, ease);
      currentFireIntensity =
        transitionFromFire + (transitionToFire - transitionFromFire) * ease;

      // Subtle dip trough around 0.5 masks the PMREM swap and single shadow-map bake cleanly
      const dip = 1.0 - Math.sin(transitionT * Math.PI) * 0.42;
      sceneRenderer.setExposureScale(dip);

      if (!envSwappedForTransition && transitionT >= 0.48) {
        envSwappedForTransition = true;
        sceneRenderer.setEnvironmentPreset(activeMoodId, dip);
        sceneRenderer.requestShadowUpdate();
      } else {
        sceneRenderer.setEnvironmentPreset(
          envSwappedForTransition ? activeMoodId : (sceneRenderer.scene.environment ? activeMoodId : 'dusk'),
          dip
        );
      }

      if (transitionT >= 1.0) {
        sceneRenderer.setExposureScale(1.0);
        sceneRenderer.setEnvironmentPreset(activeMoodId, 1.0);
      }
    }

    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    let pose = sampleRailPose(currentProgress, aspect);

    if (exploreController.isExploring()) {
      exploreController.update(dt);
      pose = {
        ...pose,
        position: {
          x: camera.position.x,
          y: camera.position.y,
          z: camera.position.z,
        },
      };
    } else {
      lenis.raf(timeSec * 1000);
      const dampFactor = prefersReducedMotion ? 16 : 6.2;
      if (!manualOverride) {
        currentProgress = dampScalar(currentProgress, targetProgress, dampFactor, dt);
      }
      smoothMouseX = dampScalar(smoothMouseX, prefersReducedMotion ? 0 : mouseX, 4.0, dt);
      smoothMouseY = dampScalar(smoothMouseY, prefersReducedMotion ? 0 : mouseY, 4.0, dt);
      scrollVelocity = dampScalar(scrollVelocity, 0, 8.0, dt);

      pose = sampleRailPose(currentProgress, aspect);

      const breatheX = prefersReducedMotion ? 0 : Math.sin(elapsed * 0.42) * 0.08;
      const breatheY = prefersReducedMotion ? 0 : Math.cos(elapsed * 0.36) * 0.05;
      camera.position.set(
        pose.position.x + smoothMouseX * 0.42 + breatheX,
        pose.position.y - smoothMouseY * 0.24 + breatheY,
        pose.position.z
      );
      lookTarget.set(
        pose.target.x + smoothMouseX * 0.28,
        pose.target.y - smoothMouseY * 0.16,
        pose.target.z
      );
      camera.lookAt(lookTarget);

      if (!prefersReducedMotion && Math.abs(pose.rollDeg) > 0.01) {
        rollEuler.set(0, 0, (pose.rollDeg * Math.PI) / 180);
        rollQuat.setFromAxisAngle(zAxis, rollEuler.z);
        camera.quaternion.multiply(rollQuat);
      }

      const velocityKick = prefersReducedMotion ? 0 : Math.min(2.6, Math.abs(scrollVelocity) * 0.032);
      const nextFov = pose.fov + velocityKick;
      if (Math.abs(camera.fov - nextFov) > 0.02) {
        camera.fov = dampScalar(camera.fov, nextFov, 9.0, dt);
        camera.updateProjectionMatrix();
      }
    }

    const telemetry = computeAxisReadout(currentProgress, pose);

    sceneRenderer.applyMood(currentMood, config.sceneOptions.fogDensityScale);
    terrain.updateMood(currentMood);
    cabin.update(elapsed, currentMood);
    bonfire.update(elapsed, dt, currentFireIntensity);
    forest.update(elapsed);
    atmosphere.update(elapsed, dt, currentMood);

    if (blendVeil) {
      blendVeil.style.opacity = exploreController.isExploring()
        ? '0'
        : (telemetry.blendPulse * 0.18).toFixed(3);
    }

    sceneRenderer.render(dt);
    const stats = sceneRenderer.getStats();

    (window as unknown as Record<string, unknown>).__CABIN_DEBUG__ = {
      mode: currentMode,
      mood: activeMoodId,
      moodsAvailable: MOOD_PRESET_ORDER,
      progress: Number(currentProgress.toFixed(3)),
      fps: Math.round(smoothedFps),
      drawCalls: stats.drawCalls,
      triangles: stats.triangles,
      geometries: stats.geometries,
      textures: stats.textures,
      bonfireIntensity: Number(currentFireIntensity.toFixed(2)),
      camera: {
        x: Number(camera.position.x.toFixed(2)),
        y: Number(camera.position.y.toFixed(2)),
        z: Number(camera.position.z.toFixed(2)),
      },
    };

    onFrame({
      progress: currentProgress,
      mood: currentMood,
      moodId: activeMoodId,
      telemetry,
      mode: currentMode,
      fps: smoothedFps,
      stats,
    });
  };

  const blendVeil = document.getElementById('blend-veil');

  // Pre-bake all 3x 1K HDRIs + load all PBR maps & Meshopt GLB props before hiding Preloader.
  const bootstrapAssets = async () => {
    onLoadProgress(36, 'PRE-BAKE · DAWN, DUSK & NIGHT 1K HDRIS');
    await sceneRenderer.loadEnvironmentHDRIs();
    if (destroyed) return;

    onLoadProgress(68, 'LOAD · SCANNED PBR, ASH BED & MESHOPT PROPS');
    const loads: Array<Promise<unknown>> = [
      terrain.ready,
      cabin.ready,
      bonfire.ready,
      forest.ready,
    ];
    if (config.sceneOptions.cabinModelUrl) {
      loads.push(loadOptionalCabinGLB(config.sceneOptions.cabinModelUrl, cabin.anchorGroup));
    }
    await Promise.all(loads);
    if (destroyed) return;

    onLoadProgress(92, 'BAKE · STATIC SHADOWS, N8AO & SHADERS');
    sceneRenderer.setEnvironmentPreset(activeMoodId, 1.0);
    sceneRenderer.applyMood(currentMood, config.sceneOptions.fogDensityScale);
    terrain.updateMood(currentMood);
    cabin.update(0, currentMood);
    bonfire.update(0, 0.016, currentFireIntensity);
    atmosphere.update(0, 0.016, currentMood);
    sceneRenderer.requestShadowUpdate();

    const initialPose = sampleRailPose(0, window.innerWidth / Math.max(1, window.innerHeight));
    camera.position.set(initialPose.position.x, initialPose.position.y, initialPose.position.z);
    camera.lookAt(initialPose.target.x, initialPose.target.y, initialPose.target.z);
    camera.fov = initialPose.fov;
    camera.updateProjectionMatrix();
    renderer.compile(scene, camera);
    sceneRenderer.render(0.016);

    lastTime = performance.now() / 1000;
    gsap.ticker.add(tickerFn);
    gsap.ticker.lagSmoothing(0);
    tickerAttached = true;

    onLoadProgress(100, 'READY · CLEARING');
    requestAnimationFrame(() => {
      if (!destroyed) onReady();
    });
  };

  void bootstrapAssets();

  const scrollToProgress = (progress: number) => {
    if (exploreController.isExploring()) {
      exploreController.setMode('story');
    }
    manualOverride = false;
    const clamped = Math.max(0, Math.min(1, progress));
    const maxScroll = Math.max(1, scrollTrack.offsetHeight - window.innerHeight);
    lenis.scrollTo(clamped * maxScroll, {
      duration: prefersReducedMotion ? 0.2 : 1.35,
      immediate: false,
    });
  };

  const setScrollLocked = (locked: boolean) => {
    if (locked) {
      lenis.stop();
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
      if (!exploreController.isExploring()) lenis.start();
    }
  };

  const setProgressManual = (progress: number) => {
    if (exploreController.isExploring()) {
      exploreController.setMode('story');
    }
    manualOverride = true;
    const clamped = Math.max(0, Math.min(1, progress));
    currentProgress = clamped;
    targetProgress = clamped;
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    const pose = sampleRailPose(clamped, aspect);
    camera.position.set(pose.position.x, pose.position.y, pose.position.z);
    camera.lookAt(pose.target.x, pose.target.y, pose.target.z);
    camera.fov = pose.fov;
    camera.updateProjectionMatrix();
    sceneRenderer.applyMood(currentMood, config.sceneOptions.fogDensityScale);
    terrain.updateMood(currentMood);
    cabin.update(elapsed, currentMood);
    bonfire.update(elapsed, 0.016, currentFireIntensity);
    atmosphere.update(elapsed, 0.016, currentMood);
    sceneRenderer.render(0.016);
    onFrame({
      progress: clamped,
      mood: currentMood,
      moodId: activeMoodId,
      telemetry: computeAxisReadout(clamped, pose),
      mode: currentMode,
      fps: smoothedFps,
      stats: sceneRenderer.getStats(),
    });
  };

  const toggleExploreMode = (): CameraMode => exploreController.toggleMode();
  const getExploreMode = (): CameraMode => exploreController.getMode();
  const getMoodPreset = (): MoodPresetId => activeMoodId;

  const destroy = () => {
    destroyed = true;
    if (tickerAttached) gsap.ticker.remove(tickerFn);
    window.removeEventListener('keydown', onMoodKeyDown);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('resize', onResize);
    exploreController.dispose();
    scrollTrigger.kill();
    lenis.destroy();
    terrain.dispose();
    cabin.dispose();
    bonfire.dispose();
    forest.dispose();
    atmosphere.dispose();
    textures.dispose();
    sceneRenderer.dispose();
  };

  return {
    scrollToProgress,
    setScrollLocked,
    setProgressManual,
    setMoodPreset,
    getMoodPreset,
    toggleExploreMode,
    getExploreMode,
    destroy,
  };
}
