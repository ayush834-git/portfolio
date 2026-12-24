import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { Cache, Euler, Quaternion, Vector3 } from 'three';
import type { PortfolioConfig } from '../config/portfolio.ts';
import { computeAxisReadout, dampScalar, sampleRailPose, type AxisTelemetry } from './cameraMath.ts';
import { ExploreController, type CameraMode } from './controls/exploreController.ts';
import { computeAdaptiveUiPalette, evaluateMood, type MoodState } from './mood.ts';
import { createSceneRenderer, type RenderStats } from './renderer.ts';
import { createProceduralTextures } from './textures.ts';
import { buildAtmosphere } from './world/atmosphere.ts';
import { buildCabin, loadOptionalCabinGLB } from './world/cabin.ts';
import { buildForest } from './world/forest.ts';
import { buildTerrain, getGroundHeight } from './world/terrain.ts';

gsap.registerPlugin(ScrollTrigger);

// Stage 1 locks lighting to Golden Hour (3000K) to match sunset_forest_2k.hdr cohesively.
const GOLDEN_HOUR_T = 0.5;

export interface FrameUpdate {
  progress: number;
  mood: MoodState;
  telemetry: AxisTelemetry;
  mode: CameraMode;
  fps: number;
  stats: RenderStats;
}

export interface ExperienceController {
  scrollToProgress: (progress: number) => void;
  setScrollLocked: (locked: boolean) => void;
  setProgressManual: (progress: number) => void;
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

  onLoadProgress(24, 'BUILD · TERRAIN, CABIN & FOREST RIGS');
  const terrain = buildTerrain(textures, maxAniso);
  scene.add(terrain.group);

  const cabin = buildCabin(textures, maxAniso);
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

  const rootStyle = document.documentElement.style;
  const blendVeil = document.getElementById('blend-veil');
  let lastThemeDark: boolean | null = null;

  const applyThemeTokens = (mood: MoodState) => {
    const palette = computeAdaptiveUiPalette(mood.themeBlend);
    rootStyle.setProperty('--ink', palette.ink);
    rootStyle.setProperty('--ink-muted', palette.inkMuted);
    rootStyle.setProperty('--accent', palette.accent);
    rootStyle.setProperty('--hairline', palette.hairline);
    rootStyle.setProperty('--glass-bg', palette.glassBg);
    rootStyle.setProperty('--scrim-tint', palette.scrimTop);
    if (lastThemeDark !== palette.isDark) {
      lastThemeDark = palette.isDark;
      document.body.dataset.themeMode = palette.isDark ? 'dark' : 'light';
    }
  };

  const goldenMood = evaluateMood(GOLDEN_HOUR_T);
  applyThemeTokens(goldenMood);

  // Hybrid Story <-> Explore free-roam controller (E key or HUD button).
  const exploreController = new ExploreController({
    camera,
    domElement: canvas,
    getTerrainHeight: getGroundHeight,
    scrollController: lenis,
    bounds: {
      maxRadius: 21,
      eyeHeight: 1.65,
      // Keep visitor outside enclosed cabin body, porch railings & firewood rack.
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

    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    const mood = goldenMood;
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

    sceneRenderer.applyMood(mood, config.sceneOptions.fogDensityScale);
    terrain.updateMood(mood);
    cabin.update(elapsed, mood);
    forest.update(elapsed);
    atmosphere.update(elapsed, dt, mood);
    applyThemeTokens(mood);

    if (blendVeil) {
      blendVeil.style.opacity = exploreController.isExploring()
        ? '0'
        : (telemetry.blendPulse * 0.22).toFixed(3);
    }

    sceneRenderer.render(dt);
    const stats = sceneRenderer.getStats();

    (window as unknown as Record<string, unknown>).__CABIN_DEBUG__ = {
      mode: currentMode,
      progress: Number(currentProgress.toFixed(3)),
      fps: Math.round(smoothedFps),
      drawCalls: stats.drawCalls,
      triangles: stats.triangles,
      geometries: stats.geometries,
      textures: stats.textures,
      camera: {
        x: Number(camera.position.x.toFixed(2)),
        y: Number(camera.position.y.toFixed(2)),
        z: Number(camera.position.z.toFixed(2)),
      },
    };

    onFrame({
      progress: currentProgress,
      mood,
      telemetry,
      mode: currentMode,
      fps: smoothedFps,
      stats,
    });
  };

  // Await HDRI + all scanned 2K PBR maps + all 4 Meshopt GLB props before hiding Preloader.
  const bootstrapAssets = async () => {
    onLoadProgress(38, 'LOAD · SUNSET_FOREST 2K HDRI ENVIRONMENT');
    await sceneRenderer.loadEnvironmentHDRI('./env/sunset_forest_2k.hdr');
    if (destroyed) return;

    onLoadProgress(68, 'LOAD · SCANNED 2K PBR & MESHOPT CC0 PROPS');
    const loads: Array<Promise<unknown>> = [terrain.ready, cabin.ready, forest.ready];
    if (config.sceneOptions.cabinModelUrl) {
      loads.push(loadOptionalCabinGLB(config.sceneOptions.cabinModelUrl, cabin.anchorGroup));
    }
    await Promise.all(loads);
    if (destroyed) return;

    onLoadProgress(92, 'COMPILE · GOLDEN-HOUR SHADERS & N8AO');
    sceneRenderer.applyMood(goldenMood, config.sceneOptions.fogDensityScale);
    terrain.updateMood(goldenMood);
    cabin.update(0, goldenMood);
    atmosphere.update(0, 0.016, goldenMood);
    // Bake static 2048x2048 PCFSoft shadow map once after all GLB props & PBR assets are mounted.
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

    onLoadProgress(100, 'READY · GOLDEN-HOUR CLEARING');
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
    applyThemeTokens(goldenMood);
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    const pose = sampleRailPose(clamped, aspect);
    camera.position.set(pose.position.x, pose.position.y, pose.position.z);
    camera.lookAt(pose.target.x, pose.target.y, pose.target.z);
    camera.fov = pose.fov;
    camera.updateProjectionMatrix();
    sceneRenderer.applyMood(goldenMood, config.sceneOptions.fogDensityScale);
    terrain.updateMood(goldenMood);
    cabin.update(elapsed, goldenMood);
    atmosphere.update(elapsed, 0.016, goldenMood);
    sceneRenderer.render(0.016);
    onFrame({
      progress: clamped,
      mood: goldenMood,
      telemetry: computeAxisReadout(clamped, pose),
      mode: currentMode,
      fps: smoothedFps,
      stats: sceneRenderer.getStats(),
    });
  };

  const toggleExploreMode = (): CameraMode => exploreController.toggleMode();
  const getExploreMode = (): CameraMode => exploreController.getMode();

  const destroy = () => {
    destroyed = true;
    if (tickerAttached) gsap.ticker.remove(tickerFn);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('resize', onResize);
    exploreController.dispose();
    scrollTrigger.kill();
    lenis.destroy();
    terrain.dispose();
    cabin.dispose();
    forest.dispose();
    atmosphere.dispose();
    textures.dispose();
    sceneRenderer.dispose();
  };

  return {
    scrollToProgress,
    setScrollLocked,
    setProgressManual,
    toggleExploreMode,
    getExploreMode,
    destroy,
  };
}
