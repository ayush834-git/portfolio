import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { Euler, Quaternion, Vector3 } from 'three';
import type { PortfolioConfig } from '../config/portfolio.ts';
import { computeAxisReadout, dampScalar, sampleRailPose, type AxisTelemetry } from './cameraMath.ts';
import { computeAdaptiveUiPalette, evaluateMood, type MoodState } from './mood.ts';
import { createSceneRenderer } from './renderer.ts';
import { createProceduralTextures } from './textures.ts';
import { buildAtmosphere } from './world/atmosphere.ts';
import { buildCabin, loadOptionalCabinGLB } from './world/cabin.ts';
import { buildForest } from './world/forest.ts';
import { buildTerrain } from './world/terrain.ts';

gsap.registerPlugin(ScrollTrigger);

export interface FrameUpdate {
  progress: number;
  mood: MoodState;
  telemetry: AxisTelemetry;
}

export interface ExperienceController {
  scrollToProgress: (progress: number) => void;
  setScrollLocked: (locked: boolean) => void;
  setProgressManual: (progress: number) => void;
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
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  onLoadProgress(18, 'SYNTH · CEDAR, STONE & PINE BARK PBR');
  const textures = createProceduralTextures();

  onLoadProgress(42, 'INIT · WEBGL2 & ACES FILMIC PIPELINE');
  const sceneRenderer = createSceneRenderer(canvas, config.sceneOptions.enableBloom);
  const { scene, camera } = sceneRenderer;

  onLoadProgress(60, 'BUILD · TERRAIN, VALLEY & RIDGE SHADERS');
  const terrain = buildTerrain(textures);
  scene.add(terrain.group);

  onLoadProgress(74, 'BUILD · TIMBER CABIN, PORCH & INTERIOR MAPPING');
  const cabin = buildCabin(textures);
  scene.add(cabin.group);

  // Option 3 upgrade seam: load custom `.glb` cabin only if user configures one later
  if (config.sceneOptions.cabinModelUrl) {
    void loadOptionalCabinGLB(config.sceneOptions.cabinModelUrl, cabin.anchorGroup);
  }

  onLoadProgress(88, 'SCATTER · DOUGLAS-FIRS, FERNS & ATMOSPHERE');
  const forest = buildForest(textures);
  scene.add(forest.group);

  const atmosphere = buildAtmosphere(textures, cabin.chimneyTopWorld, cabin.lanternWorld);
  scene.add(atmosphere.group);

  // Smooth Lenis virtual scroll wired straight into GSAP ticker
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

  lenis.on('scroll', (e) => {
    scrollVelocity = e.velocity;
    ScrollTrigger.update();
  });

  const scrollState = { progress: 0 };
  const scrollTrigger = ScrollTrigger.create({
    trigger: scrollTrack,
    start: 'top top',
    end: 'bottom bottom',
    scrub: true,
    onUpdate: (self) => {
      targetProgress = self.progress;
      scrollState.progress = self.progress;
    },
  });

  // Mouse-look micro-parallax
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

  // Pre-compile shaders & warm frame 0 before lifting curtain
  const initialMood = evaluateMood(0);
  sceneRenderer.applyMood(initialMood, config.sceneOptions.fogDensityScale);
  terrain.updateMood(initialMood);
  cabin.update(0, initialMood);
  atmosphere.update(0, 0.016, initialMood);

  const initialPose = sampleRailPose(0, window.innerWidth / Math.max(1, window.innerHeight));
  camera.position.set(initialPose.position.x, initialPose.position.y, initialPose.position.z);
  camera.lookAt(initialPose.target.x, initialPose.target.y, initialPose.target.z);
  camera.fov = initialPose.fov;
  camera.updateProjectionMatrix();
  sceneRenderer.render();

  const blendVeil = document.getElementById('blend-veil');
  const rootStyle = document.documentElement.style;
  let lastThemeDark: boolean | null = null;

  const lookTarget = new Vector3();
  const rollQuat = new Quaternion();
  const rollEuler = new Euler();
  const zAxis = new Vector3(0, 0, 1);

  let elapsed = 0;
  let lastTime = performance.now() / 1000;
  let manualOverride = false;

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

  const tickerFn = (timeSec: number) => {
    lenis.raf(timeSec * 1000);
    const dt = Math.min(0.05, Math.max(0.001, timeSec - lastTime));
    lastTime = timeSec;
    elapsed += dt;

    const dampFactor = prefersReducedMotion ? 16 : 6.2;
    if (!manualOverride) {
      currentProgress = dampScalar(currentProgress, targetProgress, dampFactor, dt);
    }
    smoothMouseX = dampScalar(smoothMouseX, prefersReducedMotion ? 0 : mouseX, 4.0, dt);
    smoothMouseY = dampScalar(smoothMouseY, prefersReducedMotion ? 0 : mouseY, 4.0, dt);
    scrollVelocity = dampScalar(scrollVelocity, 0, 8.0, dt);

    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    const pose = sampleRailPose(currentProgress, aspect);
    const mood = evaluateMood(currentProgress);
    const telemetry = computeAxisReadout(currentProgress, pose);

    // Layer subtle mouse-look + breathing handheld micro-motion on top of spline pose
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

    // Apply Steadicam Dutch roll strictly during axis-switch transitions
    if (!prefersReducedMotion && Math.abs(pose.rollDeg) > 0.01) {
      rollEuler.set(0, 0, (pose.rollDeg * Math.PI) / 180);
      rollQuat.setFromAxisAngle(zAxis, rollEuler.z);
      camera.quaternion.multiply(rollQuat);
    }

    // Subtle velocity dolly-FOV kick
    const velocityKick = prefersReducedMotion ? 0 : Math.min(2.6, Math.abs(scrollVelocity) * 0.032);
    const nextFov = pose.fov + velocityKick;
    if (Math.abs(camera.fov - nextFov) > 0.02) {
      camera.fov = dampScalar(camera.fov, nextFov, 9.0, dt);
      camera.updateProjectionMatrix();
    }

    // Update all unified world & mood shaders
    sceneRenderer.applyMood(mood, config.sceneOptions.fogDensityScale);
    terrain.updateMood(mood);
    cabin.update(elapsed, mood);
    forest.update(elapsed);
    atmosphere.update(elapsed, dt, mood);
    applyThemeTokens(mood);

    if (blendVeil) {
      blendVeil.style.opacity = (telemetry.blendPulse * 0.26).toFixed(3);
    }

    sceneRenderer.render();
    onFrame({ progress: currentProgress, mood, telemetry });
  };

  gsap.ticker.add(tickerFn);
  gsap.ticker.lagSmoothing(0);

  onLoadProgress(100, 'READY · TRAILHEAD');
  // Yield one tick so curtain transition animates crisply
  requestAnimationFrame(() => onReady());

  const scrollToProgress = (progress: number) => {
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
      lenis.start();
    }
  };

  const setProgressManual = (progress: number) => {
    manualOverride = true;
    const clamped = Math.max(0, Math.min(1, progress));
    currentProgress = clamped;
    targetProgress = clamped;
    const immediateMood = evaluateMood(clamped);
    applyThemeTokens(immediateMood);
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    const pose = sampleRailPose(clamped, aspect);
    camera.position.set(pose.position.x, pose.position.y, pose.position.z);
    camera.lookAt(pose.target.x, pose.target.y, pose.target.z);
    camera.fov = pose.fov;
    camera.updateProjectionMatrix();
    sceneRenderer.applyMood(immediateMood, config.sceneOptions.fogDensityScale);
    terrain.updateMood(immediateMood);
    cabin.update(elapsed, immediateMood);
    atmosphere.update(elapsed, 0.016, immediateMood);
    sceneRenderer.render();
    onFrame({ progress: clamped, mood: immediateMood, telemetry: computeAxisReadout(clamped, pose) });
  };

  const destroy = () => {
    gsap.ticker.remove(tickerFn);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('resize', onResize);
    scrollTrigger.kill();
    lenis.destroy();
    terrain.dispose();
    cabin.dispose();
    forest.dispose();
    atmosphere.dispose();
    textures.dispose();
    sceneRenderer.dispose();
  };

  return { scrollToProgress, setScrollLocked, setProgressManual, destroy };
}
