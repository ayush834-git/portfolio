import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { Cache, Group, Object3D, Quaternion, Raycaster, Vector2, Vector3 } from 'three';
import {
  DESK_CUT_T,
  FINALE_SWAP_T,
  GALLERY_CUT_T,
  HEARTH_CUT_T,
  WINDOW_SWAP_T,
} from '../config/chapters.ts';
import type { PortfolioConfig } from '../config/portfolio.ts';
import {
  computeAxisReadout,
  computeWallFocusPose,
  dampScalar,
  getDoorOpenFactor,
  getZoneForProgress,
  sampleRailPose,
  type AxisTelemetry,
  type CameraPose,
} from './cameraMath.ts';
import { getExpDampAlpha } from './cameraRig.ts';
import { ExploreController, type CameraMode, type ExploreZone } from './controls/exploreController.ts';
import {
  DEFAULT_MOOD_PRESET_ID,
  lerpMoodState,
  MOOD_PRESET_ORDER,
  MOOD_PRESETS,
  type MoodPresetId,
  type MoodState,
} from './mood.ts';
import {
  QualityController,
  type QualityPreference,
  type QualityTier,
  type QualityTierConfig,
} from './qualityTier.ts';
import { createSceneRenderer, type RenderStats } from './renderer.ts';
import { createProceduralTextures } from './textures.ts';
import { buildAtmosphere } from './world/atmosphere.ts';
import { buildBonfire } from './world/bonfire.ts';
import { buildCabin, loadOptionalCabinGLB } from './world/cabin.ts';
import { buildForest } from './world/forest.ts';
import { buildInterior, type InteractablePayload, type InteriorInteractable } from './world/interior.ts';
import type { PhonographPlaybackState } from './phonograph.ts';
import { buildTerrain, getGroundHeight } from './world/terrain.ts';
import { buildWatchtower } from './world/watchtower.ts';
import { createWindField } from './world/windField.ts';

gsap.registerPlugin(ScrollTrigger);

export interface FrameUpdate {
  progress: number;
  mood: MoodState;
  moodId: MoodPresetId;
  zone: ExploreZone;
  telemetry: AxisTelemetry;
  mode: CameraMode;
  qualityTier: QualityTier;
  qualityPref: QualityPreference;
  focusedWall: { wall: 'craft' | 'gallery'; index: number } | null;
  fps: number;
  stats: RenderStats;
}

export interface ExperienceController {
  scrollToProgress: (progress: number) => void;
  setScrollLocked: (locked: boolean) => void;
  setProgressManual: (progress: number) => void;
  setMoodPreset: (id: MoodPresetId) => void;
  getMoodPreset: () => MoodPresetId;
  setQualityPreference: (pref: QualityPreference) => void;
  getQualityTier: () => QualityTier;
  getQualityPreference: () => QualityPreference;
  focusWallFrame: (wall: 'craft' | 'gallery' | null, index?: number) => void;
  setTouchMoveInput: (dir: 'forward' | 'back' | 'left' | 'right', active: boolean) => void;
  toggleLanternBoost: () => boolean;
  stokeFireplace: () => void;
  triggerWishMeteor: () => void;
  toggleZone: () => void;
  ensureInteriorReady: () => Promise<void>;
  ensureWatchtowerReady: () => Promise<void>;
  toggleExploreMode: () => CameraMode;
  getExploreMode: () => CameraMode;
  setPaused: (paused: boolean) => void;
  setPreloaderActive: (active: boolean) => void;
  destroy: () => void;
}

export interface ExperienceCallbacks {
  initialTier?: QualityTier;
  onInteract?: (payload: InteractablePayload) => void;
  onHoverProp?: (microLabel: string | null) => void;
  onZoneChange?: (zone: ExploreZone) => void;
  onExploreModeChange?: (exploring: boolean) => void;
  onExploreDragChange?: (dragging: boolean) => void;
  onQualityDowngrade?: (tier: QualityTier) => void;
  onSuggest2D?: () => void;
  onContextLost?: () => void;
  onContextRestored?: () => void;
  getPlaybackState?: () => PhonographPlaybackState;
}

export function createCabinExperience(
  canvas: HTMLCanvasElement,
  scrollTrack: HTMLElement,
  config: PortfolioConfig,
  onFrame: (state: FrameUpdate) => void,
  onReady: () => void,
  onLoadProgress: (pct: number, message: string) => void,
  callbacks?: ExperienceCallbacks | ((payload: InteractablePayload) => void)
): ExperienceController {
  const cb: ExperienceCallbacks =
    typeof callbacks === 'function' ? { onInteract: callbacks } : (callbacks ?? {});
  const onInteract = cb.onInteract;
  const isDebugMode =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('debug') === '1';
  let debugCamOverride: {
    pos: [number, number, number];
    target: [number, number, number];
    fov: number;
  } | null = null;
  const isCoarseTouch =
    typeof window !== 'undefined' &&
    window.matchMedia('(hover: none), (pointer: coarse)').matches;
  Cache.enabled = true;
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const qualityController = new QualityController(cb.initialTier);
  let activeQualityConfig: QualityTierConfig = qualityController.getConfig();

  onLoadProgress(10, 'INIT · WEBGL2 & ACES FILMIC PIPELINE');
  const textures = createProceduralTextures();
  const sceneRenderer = createSceneRenderer(
    canvas,
    config.sceneOptions.enableBloom,
    activeQualityConfig
  );
  const { scene, camera, renderer } = sceneRenderer;
  const maxAniso = Math.min(activeQualityConfig.maxAnisotropy, renderer.capabilities.getMaxAnisotropy());

  const onContextLost = (e: Event) => {
    e.preventDefault();
    cb.onContextLost?.();
  };
  const onContextRestored = () => {
    sceneRenderer.setQuality(qualityController.getConfig());
    sceneRenderer.requestShadowUpdate();
    cb.onContextRestored?.();
  };
  canvas.addEventListener('webglcontextlost', onContextLost, false);
  canvas.addEventListener('webglcontextrestored', onContextRestored, false);

  // ── World Separation: heavy exterior culled completely while inside studio ──
  const exteriorGroup = new Group();
  exteriorGroup.name = 'exteriorGroup';
  const interiorGroup = new Group();
  interiorGroup.name = 'interiorGroup';
  interiorGroup.visible = false;
  scene.add(exteriorGroup, interiorGroup);

  onLoadProgress(22, 'BUILD · EXTERIOR CLEARING, BONFIRE & VAULTED STUDIO');
  const windField = createWindField(256);

  const terrain = buildTerrain(textures, maxAniso, windField);
  exteriorGroup.add(terrain.group);

  const bonfire = buildBonfire(textures, maxAniso, windField);
  exteriorGroup.add(bonfire.group);

  const cabin = buildCabin(
    textures,
    maxAniso,
    (rockGlbRoot) => bonfire.attachRingStonesFromGlb(rockGlbRoot),
    config.owner,
    windField
  );
  exteriorGroup.add(cabin.group);

  const forest = buildForest(textures, maxAniso, windField);
  exteriorGroup.add(forest.group);

  const watchtower = buildWatchtower();
  exteriorGroup.add(watchtower.group);

  const atmosphere = buildAtmosphere(
    textures,
    cabin.chimneyTopWorld,
    cabin.lanternWorld,
    cabin.frontWindowWorlds,
    bonfire.worldPos,
    windField
  );
  // Real sky dome + NASA Milky Way Night Sky stays visible behind BOTH exterior AND interior windows
  scene.add(atmosphere.skyGroup);
  exteriorGroup.add(atmosphere.group);

  const interior = buildInterior(config, textures, maxAniso);
  interiorGroup.add(interior.group);

  // Unified interactive raycast registry (exterior porch plaque, lantern, moon + interior zones)
  const exteriorInteractables: InteriorInteractable[] = [
    {
      mesh: cabin.nameplate.mesh,
      payload: { kind: 'contact', label: 'Porch Nameplate · Connect' },
      setHover: (h) => cabin.nameplate.setHover(h),
    },
    {
      mesh: cabin.lanternHit.mesh,
      payload: { kind: 'lantern', label: 'Porch Lantern · Flicker' },
      setHover: (h) => cabin.lanternHit.setHover(h),
    },
    {
      mesh: atmosphere.moonHitMesh,
      payload: { kind: 'moon', label: 'Moon · Wish' },
      setHover: () => {},
    },
  ];

  // Calm, deliberate weighted Lenis inertia on desktop; crisp native touch on phones.
  // Explicitly allow native wheel/touch scrolling inside drawers, modals, lightbox & menus even while stopped.
  const lenis = isCoarseTouch
    ? null
    : new Lenis({
        lerp: prefersReducedMotion ? 0.25 : 0.065,
        smoothWheel: true,
        wheelMultiplier: 0.65,
        touchMultiplier: 0.85,
        prevent: (node) =>
          document.body.classList.contains('is-fast-2d') ||
          Boolean(
            node.closest?.(
              '[data-lenis-prevent], .fast-view, #fast-view-root, .drawer-backdrop, .drawer-panel, .lightbox-backdrop, .mobile-menu-sheet, .phonograph-sleeve'
            )
          ),
      });

  const applyQualityToWorld = (cfg: QualityTierConfig) => {
    activeQualityConfig = cfg;
    sceneRenderer.setQuality(cfg);
    forest.setQuality(cfg);
    atmosphere.setQuality(cfg);
    bonfire.setQuality(cfg);
    cabin.setQuality(cfg);
    interior.setQuality(cfg);
  };

  const unsubscribeQuality = qualityController.subscribe((cfg, _pref, reason) => {
    applyQualityToWorld(cfg);
    if (reason === 'watchdog') {
      cb.onQualityDowngrade?.(cfg.tier);
    }
  });

  let targetProgress = 0;
  let currentProgress = 0;
  let scrollVelocity = 0;
  let lastNativeScrollY = typeof window !== 'undefined' ? window.scrollY : 0;
  let currentMode: CameraMode = 'story';
  let currentZone: ExploreZone = 'exterior';
  let smoothedFps = 60;
  let focusedWall: { wall: 'craft' | 'gallery'; index: number } | null = null;
  let focusBlendPose: CameraPose | null = null;
  let assetsBooted = false;
  let stage2DataLoaded = false;
  let stage2Ready = false;
  let stage2Warming = false;
  let stage2CompileActive = false;
  let stage2Promise: Promise<void> | null = null;
  let watchtowerReady = false;
  let watchtowerPromise: Promise<void> | null = null;
  let bgStreamStarted = false;
  const textureWarmupQueue: Array<{ isTexture?: boolean }> = [];
  const warmedTextures = new Set<object>();

  const collectTexturesFrom = (root: Object3D) => {
    const pushTex = (tex: unknown) => {
      if (!tex || typeof tex !== 'object') return;
      const t = tex as { isTexture?: boolean };
      if (t.isTexture && !warmedTextures.has(t)) {
        warmedTextures.add(t);
        textureWarmupQueue.push(t);
      }
    };
    root.traverse((obj) => {
      const m = obj as { material?: unknown };
      const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      for (const mat of mats) {
        if (!mat || typeof mat !== 'object') continue;
        const rec = mat as Record<string, unknown>;
        for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'lightMap', 'emissiveMap', 'bumpMap', 'alphaMap', 'envMap']) {
          pushTex(rec[k]);
        }
        const uniforms = rec.uniforms as Record<string, { value?: unknown }> | undefined;
        if (uniforms) {
          for (const u of Object.values(uniforms)) {
            pushTex(u?.value);
          }
        }
      }
    });
  };

  let stage2TimerId: number | null = null;
  let hdriTimerId: number | null = null;
  let warmupFrameCounter = 0;

  const yieldRaf = (): Promise<void> =>
    new Promise((resolve) => requestAnimationFrame(() => resolve()));

  const DYNAMIC_NAME_RE = /pivot|flame|spark|smoke|steam|mote|firefly|cloud|star|meteor|phonograph|door|lantern|candle|moon|sun|hit/i;

  const freezeStaticMatrices = (root: Object3D, skipDynamic = false) => {
    if (skipDynamic || root === camera) return;
    const isDynamicNode =
      DYNAMIC_NAME_RE.test(root.name) ||
      Boolean((root as { isPoints?: boolean }).isPoints) ||
      Boolean((root as { isSprite?: boolean }).isSprite);
    const nextSkip = isDynamicNode;
    if (!nextSkip) {
      root.updateMatrix();
      root.matrixAutoUpdate = false;
    }
    for (const child of root.children) {
      freezeStaticMatrices(child, nextSkip);
    }
  };

  /** Forces one hidden draw with frustumCulled=false so off-screen meshes never hitch on the first scroll. */
  const warmUp = (root: Object3D, draw: () => void) => {
    const saved: Array<{ obj: Object3D; culled: boolean }> = [];
    root.traverse((obj) => {
      if (obj.frustumCulled) {
        saved.push({ obj, culled: true });
        obj.frustumCulled = false;
      }
    });
    try {
      draw();
    } finally {
      for (const entry of saved) {
        entry.obj.frustumCulled = entry.culled;
      }
    }
  };

  const markPerf = (name: string) => {
    try {
      performance.mark(name);
    } catch {
      // Ignore missing Performance API in constrained contexts
    }
  };

  let interiorFastTrack = false;
  const uploadTexturesSliced = async (
    root: Object3D,
    perFrame: number,
    onProgress?: (done: number, total: number) => void,
    fastWhenUrgent = false
  ) => {
    const startIdx = textureWarmupQueue.length;
    collectTexturesFrom(root);
    const slice = textureWarmupQueue.splice(startIdx);
    const total = Math.max(1, slice.length);
    let done = 0;
    while (slice.length > 0) {
      await yieldRaf();
      if (destroyed) return;
      const batch = fastWhenUrgent && interiorFastTrack ? Math.max(perFrame, 6) : perFrame;
      for (let i = 0; i < batch && slice.length > 0; i++) {
        const tex = slice.shift();
        if (tex) renderer.initTexture(tex as never);
        done += 1;
      }
      onProgress?.(done, total);
    }
  };

  // ── Priority 2A: Silent Background Cabin Interior Streaming & Idle Layer-31 Warm-Up ──
  const ensureInteriorReady = (urgent = false): Promise<void> => {
    if (stage2Ready || destroyed) return Promise.resolve();
    if (urgent) interiorFastTrack = true;
    if (stage2Promise) return stage2Promise;
    stage2Warming = true;
    stage2Promise = (async () => {
      try {
        await interior.startBackgroundLoad();
        if (destroyed) return;
        interior.setQuality(qualityController.getConfig());
        interior.update(elapsed, 0.016, currentMood, activeMoodId, cb.getPlaybackState?.());
        stage2DataLoaded = true;

        // Idle slice: 1 texture initTexture per rAF while 01 Approach renders smoothly
        // (accelerates to 6/frame behind #cut-veil if user clicks WORK/DESK/STEP INSIDE early!)
        await uploadTexturesSliced(interiorGroup, 1, undefined, true);
        if (destroyed) return;

        // Idle slice: 1 material compile per rAF using exact v52 layer-31 light masking!
        // Toggle visibility ONLY synchronously inside each compile slice so tickerFn never flashes both zones.
        let savedExtVis = exteriorGroup.visible;
        let savedIntVis = interiorGroup.visible;
        const enterIntCompile = () => {
          savedExtVis = exteriorGroup.visible;
          savedIntVis = interiorGroup.visible;
          exteriorGroup.visible = false;
          interiorGroup.visible = true;
        };
        const exitIntCompile = () => {
          exteriorGroup.visible = savedExtVis;
          interiorGroup.visible = savedIntVis;
        };
        await sceneRenderer.precompile(
          interiorGroup,
          scene,
          activeQualityConfig.useComposer,
          'interior',
          undefined,
          { sliceSize: 1, beforeSlice: enterIntCompile, afterSlice: exitIntCompile }
        );
        if (destroyed) return;

        // Desktop High only: capture static 256x256 CubeCamera probe strictly after precompile finishes
        await yieldRaf();
        if (destroyed) return;
        const prevExt = exteriorGroup.visible;
        const prevInt = interiorGroup.visible;
        const prevZone = currentZone;
        try {
          stage2CompileActive = true;
          exteriorGroup.visible = false;
          interiorGroup.visible = true;
          sceneRenderer.setZone('interior', false);
          sceneRenderer.applyMood(currentMood, config.sceneOptions.fogDensityScale);
          if (!isCoarseTouch && activeQualityConfig.tier === 'high') {
            await interior.captureReflectionProbe(renderer, scene);
          }
          freezeStaticMatrices(interiorGroup);
          warmUp(interiorGroup, () => sceneRenderer.renderOffscreen(64, 64));
        } finally {
          stage2CompileActive = false;
          exteriorGroup.visible = prevExt;
          interiorGroup.visible = prevInt;
          sceneRenderer.setZone(prevZone, false);
          sceneRenderer.applyMood(currentMood, config.sceneOptions.fogDensityScale);
        }
        stage2Ready = true;
        markPerf('cabin:stage2a-ready');
      } finally {
        stage2Warming = false;
      }
    })();
    return stage2Promise;
  };

  // ── Priority 2B: Silent Background Watchtower Finale Streaming & Idle Layer-31 Warm-Up ──
  const ensureWatchtowerReady = (): Promise<void> => {
    if (watchtowerReady || destroyed) return Promise.resolve();
    if (watchtowerPromise) return watchtowerPromise;
    watchtowerPromise = (async () => {
      await watchtower.startBackgroundLoad();
      if (destroyed) return;
      watchtower.group.visible = false;

      // Idle slice: 1 texture initTexture per rAF
      await uploadTexturesSliced(watchtower.group, 1);
      if (destroyed) return;

      // Compile watchtower strictly with exterior clearing light count (NUM_POINT_LIGHTS = 2)
      let savedExtVis = exteriorGroup.visible;
      let savedIntVis = interiorGroup.visible;
      let savedWtVis = watchtower.group.visible;
      const enterWtCompile = () => {
        savedExtVis = exteriorGroup.visible;
        savedIntVis = interiorGroup.visible;
        savedWtVis = watchtower.group.visible;
        exteriorGroup.visible = true;
        interiorGroup.visible = false;
        watchtower.group.visible = true;
        watchtower.setLightsActive(false);
        cabin.setLanternLightActive(true);
        bonfire.setLightActive(true);
      };
      const exitWtCompile = () => {
        exteriorGroup.visible = savedExtVis;
        interiorGroup.visible = savedIntVis;
        watchtower.group.visible = savedWtVis;
        const nearWatchtower = !exploreController.isExploring() && currentProgress >= 0.885;
        watchtower.setLightsActive(currentZone === 'exterior' && nearWatchtower);
        cabin.setLanternLightActive(currentZone === 'exterior' && !nearWatchtower);
        bonfire.setLightActive(currentZone === 'exterior' && !nearWatchtower);
      };
      await sceneRenderer.precompile(
        watchtower.group,
        scene,
        activeQualityConfig.useComposer,
        'exterior',
        undefined,
        { sliceSize: 1, beforeSlice: enterWtCompile, afterSlice: exitWtCompile }
      );
      if (destroyed) return;

      freezeStaticMatrices(watchtower.group);
      watchtower.group.visible = true;
      watchtowerReady = true;
      markPerf('cabin:stage2b-ready');
    })();
    return watchtowerPromise;
  };

  const streamRemainingZones = async () => {
    if (bgStreamStarted || destroyed) return;
    bgStreamStarted = true;
    await ensureInteriorReady();
    if (destroyed) return;
    await yieldRaf();
    if (destroyed) return;
    await ensureWatchtowerReady();
    if (destroyed) return;
    if (!isCoarseTouch) {
      hdriTimerId = window.setTimeout(() => {
        if (!destroyed) void sceneRenderer.loadRemainingEnvironmentHDRIs();
      }, 3500);
    }
  };

  const scheduleStage2Warmup = () => {
    if (!stage2Ready) void ensureInteriorReady();
  };

  const kickOffStage2Background = () => {
    if (!stage2Ready) void ensureInteriorReady();
  };

  // Night (3) is the default starting mood; Dawn (1) and Dusk (2) remain switchable anytime.
  let activeMoodId: MoodPresetId = DEFAULT_MOOD_PRESET_ID;
  let transitionFromMood: MoodState = MOOD_PRESETS[DEFAULT_MOOD_PRESET_ID].mood;
  let transitionToMood: MoodState = MOOD_PRESETS[DEFAULT_MOOD_PRESET_ID].mood;
  let currentMood: MoodState = MOOD_PRESETS[DEFAULT_MOOD_PRESET_ID].mood;
  let transitionFromFire = MOOD_PRESETS[DEFAULT_MOOD_PRESET_ID].bonfireIntensity;
  let transitionToFire = MOOD_PRESETS[DEFAULT_MOOD_PRESET_ID].bonfireIntensity;
  let currentFireIntensity = MOOD_PRESETS[DEFAULT_MOOD_PRESET_ID].bonfireIntensity;
  let transitionT = 1.0;
  let envSwappedForTransition = true;
  const TRANSITION_DURATION_SEC = prefersReducedMotion ? 0.08 : 0.46;

  // Brief ~120ms editorial cut fade tracker when crossing direct-cut boundaries
  const CUT_POINTS = [DESK_CUT_T, HEARTH_CUT_T, GALLERY_CUT_T, FINALE_SWAP_T] as const;
  let prevProgressForCut = 0;
  let cutFlashAlpha = 0;

  const syncDomMood = (id: MoodPresetId) => {
    document.documentElement.dataset.mood = id;
    document.body.dataset.themeMode = 'dark';
  };
  syncDomMood(activeMoodId);

  const getCursorMicroLabel = (payload: InteractablePayload): string => {
    switch (payload.kind) {
      case 'phonograph':
        return 'PLAY VINYL';
      case 'blog':
        return 'OPEN JOURNAL';
      case 'resume':
        return 'VIEW RESUME';
      case 'skills':
        return 'VIEW STACK';
      case 'fireplace':
        return 'STOKE FIRE';
      case 'lantern':
        return 'FLICKER';
      case 'moon':
        return 'WISH';
      case 'contact':
        return 'CONNECT';
      case 'project':
      case 'gallery':
      default:
        return 'INSPECT';
    }
  };

  const clearHover = () => {
    if (hoveredItem) {
      hoveredItem.setHover(false);
      hoveredItem = null;
    }
    cb.onHoverProp?.(null);
    if (!document.body.classList.contains('has-custom-cursor')) {
      document.body.style.cursor = '';
    }
    if (hoverCaption) hoverCaption.hidden = true;
  };

  const applyZone = (zone: ExploreZone, snapExplorePose = false) => {
    if (currentZone === zone && !snapExplorePose) return;
    clearHover();
    currentZone = zone;
    exteriorGroup.visible = zone === 'exterior';
    interiorGroup.visible = zone === 'interior';
    if (zone === 'exterior') {
      const nearWatchtower = !exploreController.isExploring() && currentProgress >= 0.885;
      watchtower.setLightsActive(nearWatchtower);
      cabin.setLanternLightActive(!nearWatchtower);
      bonfire.setLightActive(!nearWatchtower);
    }
    sceneRenderer.setZone(zone, false);
    document.body.dataset.zone = zone;
    if (snapExplorePose) {
      if (zone === 'interior') {
        exploreController.setZone('interior', { x: 0, y: 1.65, z: 2.1, yaw: 0, pitch: 0 });
      } else {
        exploreController.setZone('exterior', { x: -3.55, y: 1.65, z: 6.2, yaw: 0.05, pitch: 0.04 });
      }
    } else {
      exploreController.setZone(zone);
    }
    sceneRenderer.applyMood(currentMood, config.sceneOptions.fogDensityScale);
    cb.onZoneChange?.(zone);
  };

  const fadeWaitFor = async (guard: () => Promise<void>) => {
    if (zoneFadeActive) return;
    zoneFadeActive = true;
    if (cutVeil) {
      cutVeil.style.transition = 'opacity 120ms ease';
      cutVeil.style.opacity = '0.96';
    }
    await new Promise<void>((r) => window.setTimeout(r, 120));
    try {
      await guard();
    } finally {
      if (cutVeil) {
        cutVeil.style.opacity = '0';
        await new Promise<void>((r) => window.setTimeout(r, 120));
        cutVeil.style.transition = '';
      }
      zoneFadeActive = false;
    }
  };

  const toggleZone = () => {
    if (exploreController.isExploring()) {
      const nextZone: ExploreZone = currentZone === 'exterior' ? 'interior' : 'exterior';
      if (zoneFadeActive) return;
      zoneFadeActive = true;
      const runSwap = async () => {
        if (cutVeil) {
          cutVeil.style.transition = 'opacity 125ms ease';
          cutVeil.style.opacity = '0.96';
        }
        await new Promise<void>((r) => window.setTimeout(r, 125));
        if (nextZone === 'interior' && !stage2Ready) {
          await ensureInteriorReady(true);
        }
        if (destroyed) return;
        applyZone(nextZone, true);
        if (cutVeil) {
          cutVeil.style.opacity = '0';
        }
        await new Promise<void>((r) => window.setTimeout(r, 125));
        if (cutVeil) cutVeil.style.transition = '';
        zoneFadeActive = false;
      };
      void runSwap();
    } else {
      scrollToProgress(currentZone === 'exterior' ? 0.435 : 0.0);
    }
  };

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
    // Lazily fetch & PMREM-bake Dawn/Dusk HDRIs on mobile when tapped (avoids startup/doorway PMREM stalls)
    void sceneRenderer.loadEnvironmentHDRIs(nextId).then(() => {
      if (!destroyed && activeMoodId === nextId) {
        sceneRenderer.setEnvironmentPreset(nextId, 1.0);
      }
    });
  };

  const onMoodKeyDown = (event: KeyboardEvent) => {
    const tag = (event.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;
    if (event.key === '1') setMoodPreset('dawn');
    else if (event.key === '2') setMoodPreset('dusk');
    else if (event.key === '3') setMoodPreset('night');
  };
  window.addEventListener('keydown', onMoodKeyDown);

  // Hybrid Story <-> Explore controller (automatic Exterior/Interior bounds + F toggle)
  const exploreController = new ExploreController({
    camera,
    domElement: canvas,
    getTerrainHeight: getGroundHeight,
    scrollController: lenis ?? {
      stop: () => {
        document.body.style.overflow = 'hidden';
      },
      start: () => {
        document.body.style.overflow = '';
      },
    },
    bounds: {
      maxRadius: 24,
      eyeHeight: 1.65,
      cabinMinX: -5.85,
      cabinMaxX: 5.5,
      cabinMinZ: -3.8,
      cabinMaxZ: 3.65,
    },
    onModeChange: (mode) => {
      currentMode = mode;
      const exploring = mode === 'explore';
      document.body.classList.toggle('is-exploring', exploring);
      cb.onExploreModeChange?.(exploring);
      if (exploring) {
        clearHover();
        exploreController.setZone(currentZone);
      }
    },
    onZoneSwitchRequest: toggleZone,
    onDragChange: (dragging) => cb.onExploreDragChange?.(dragging),
  });

  // ── Hover & Click Raycasting for Porch Plaque + 4 Interior Zones ──────────
  const raycaster = new Raycaster();
  const pointerNdc = new Vector2(-2, -2);
  let hoveredItem: InteriorInteractable | null = null;
  let pointerDownXY = { x: 0, y: 0 };
  const hoverCaption = document.getElementById('hover-caption');

  const getActiveInteractables = () =>
    currentZone === 'interior' ? interior.interactables : exteriorInteractables;

  const updateHover = (clientX: number, clientY: number) => {
    pointerNdc.x = (clientX / Math.max(1, window.innerWidth)) * 2 - 1;
    pointerNdc.y = -(clientY / Math.max(1, window.innerHeight)) * 2 + 1;
    raycaster.setFromCamera(pointerNdc, camera);
    const list = getActiveInteractables();
    const hits = raycaster.intersectObjects(
      list.map((i) => i.mesh),
      false
    );
    const next = hits.length > 0 ? (list.find((i) => i.mesh === hits[0]!.object) ?? null) : null;
    if (next !== hoveredItem) {
      hoveredItem?.setHover(false);
      hoveredItem = next;
      hoveredItem?.setHover(true);
      cb.onHoverProp?.(hoveredItem ? getCursorMicroLabel(hoveredItem.payload) : null);
      if (!document.body.classList.contains('has-custom-cursor')) {
        document.body.style.cursor = hoveredItem ? 'pointer' : '';
      }
      if (hoverCaption) {
        if (hoveredItem && !document.body.classList.contains('has-custom-cursor')) {
          hoverCaption.textContent = hoveredItem.payload.label;
          hoverCaption.hidden = false;
        } else {
          hoverCaption.hidden = true;
        }
      }
    }
    if (hoverCaption && hoveredItem && !document.body.classList.contains('has-custom-cursor')) {
      hoverCaption.style.transform = `translate3d(${clientX + 14}px, ${clientY + 14}px, 0)`;
    }
  };

  let mouseX = 0;
  let mouseY = 0;
  let smoothMouseX = 0;
  let smoothMouseY = 0;

  const onPointerMove = (e: PointerEvent) => {
    mouseX = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
    mouseY = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
    updateHover(e.clientX, e.clientY);
  };
  const onPointerDown = (e: PointerEvent) => {
    pointerDownXY = { x: e.clientX, y: e.clientY };
  };
  const onPointerUp = (e: PointerEvent) => {
    // Ignore pointer clicks while in Explore drag mode
    if (exploreController.isExploring()) return;
    // Ignore drag-to-look gestures
    if (Math.hypot(e.clientX - pointerDownXY.x, e.clientY - pointerDownXY.y) > 8) return;
    // Ignore clicks on UI overlays/buttons
    const target = e.target as HTMLElement | null;
    if (target && target !== canvas && target.closest('button, a, input, .drawer-panel, .hud-topbar, .hud-mood-dock, .hud-rail, .debug-panel')) {
      return;
    }
    updateHover(e.clientX, e.clientY);
    if (hoveredItem && onInteract) {
      const payload = hoveredItem.payload;
      clearHover();
      onInteract(payload);
    }
  };

  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('pointerdown', onPointerDown, { passive: true });
  window.addEventListener('pointerup', onPointerUp, { passive: true });

  lenis?.on('scroll', (e) => {
    scrollVelocity = e.velocity;
    if (Math.abs(e.velocity) > 0.08 && focusedWall) {
      focusedWall = null;
      focusBlendPose = null;
    }
    ScrollTrigger.update();
  });

  const onNativeScroll = () => {
    const sy = window.scrollY;
    const dy = sy - lastNativeScrollY;
    lastNativeScrollY = sy;
    scrollVelocity = dy * 0.25;
    if (Math.abs(dy) > 3 && focusedWall) {
      focusedWall = null;
      focusBlendPose = null;
    }
  };
  if (isCoarseTouch) {
    window.addEventListener('scroll', onNativeScroll, { passive: true });
  }

  const scrollTrigger = ScrollTrigger.create({
    trigger: scrollTrack,
    start: 'top top',
    end: 'bottom bottom',
    scrub: 1.4,
    onUpdate: (self) => {
      targetProgress = self.progress;
    },
  });

  let lastResizeW = window.innerWidth;
  let lastResizeH = window.innerHeight;
  let resizeTimerId: number | null = null;
  let lastAppliedTier = activeQualityConfig.tier;
  let lastAppliedMaxDpr = activeQualityConfig.maxDpr;

  const applyResize = () => {
    if (destroyed) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    lastResizeW = w;
    lastResizeH = h;
    qualityController.refreshViewport();
    const nextCfg = qualityController.getConfig();
    activeQualityConfig = nextCfg;
    if (nextCfg.tier !== lastAppliedTier || nextCfg.maxDpr !== lastAppliedMaxDpr) {
      lastAppliedTier = nextCfg.tier;
      lastAppliedMaxDpr = nextCfg.maxDpr;
      sceneRenderer.setQuality(nextCfg);
    }
    sceneRenderer.resize(w, h);
    ScrollTrigger.refresh();
  };

  const onResize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    // Ignore mobile URL-bar show/hide vertical resize jitter mid-scroll (prevents doorway stalls & jumps)
    if (isCoarseTouch && w === lastResizeW && Math.abs(h - lastResizeH) < 120) {
      return;
    }
    if (resizeTimerId !== null) window.clearTimeout(resizeTimerId);
    resizeTimerId = window.setTimeout(() => {
      resizeTimerId = null;
      applyResize();
    }, isCoarseTouch ? 160 : 60);
  };
  window.addEventListener('resize', onResize, { passive: true });

  const lookTarget = new Vector3();
  const baseQuat = new Quaternion();
  const microQuat = new Quaternion();
  const rollQuat = new Quaternion();
  const xAxis = new Vector3(1, 0, 0);
  const yAxis = new Vector3(0, 1, 0);
  const zAxis = new Vector3(0, 0, 1);

  let elapsed = 0;
  let lastTime = performance.now() / 1000;
  let manualOverride = false;
  let paused = false;
  let preloaderActive =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('clean') !== '1';
  let destroyed = false;
  let tickerAttached = false;
  let lastBlendVeil = '';
  let lastCutVeil = '';
  let zoneFadeActive = false;
  let lastScrollCamValid = false;
  let lastCamPx = 0;
  let lastCamPy = 0;
  let lastCamPz = 0;
  let lastCamTx = 0;
  let lastCamTy = 0;
  let lastCamTz = 0;
  let lastCamQx = 0;
  let lastCamQy = 0;
  let lastCamQz = 0;
  let lastCamQw = 1;
  let lastCamHasQuat = false;
  let lastCamRoll = 0;

  const snapDamp = (
    current: number,
    target: number,
    lambda: number,
    dt: number,
    eps = 1e-4
  ): number => {
    if (Math.abs(target - current) < eps) return target;
    const next = dampScalar(current, target, lambda, dt);
    return Math.abs(target - next) < eps ? target : next;
  };

  const tickerFn = (timeSec: number) => {
    if (destroyed || paused || document.hidden || preloaderActive) return;
    const dt = Math.min(0.05, Math.max(0.001, timeSec - lastTime));
    lastTime = timeSec;
    elapsed += dt;

    const instFps = 1 / dt;
    smoothedFps = smoothedFps * 0.92 + instFps * 0.08;
    if (assetsBooted) {
      const qAction = qualityController.recordFrame(dt);
      if (qAction === 'suggest-2d') {
        cb.onSuggest2D?.();
      }
    }

    // Stage 2 trickle GPU upload: 1 texture every 2 frames (or 1/frame near doorway so mobile never freezes!)
    warmupFrameCounter += 1;
    if (textureWarmupQueue.length > 0) {
      const uploadStride = currentProgress >= 0.20 ? 1 : 2;
      if (warmupFrameCounter % uploadStride === 0) {
        const tex = textureWarmupQueue.shift();
        if (tex) renderer.initTexture(tex as never);
      }
      if (textureWarmupQueue.length === 0 && stage2DataLoaded && !stage2Ready && !stage2Warming) {
        scheduleStage2Warmup();
      }
    }

    // Step smooth Dawn/Dusk/Night transition + trough HDRI/shadow swap
    if (transitionT < 1.0) {
      transitionT = Math.min(1.0, transitionT + dt / TRANSITION_DURATION_SEC);
      const ease = transitionT * transitionT * (3 - 2 * transitionT);
      currentMood = lerpMoodState(transitionFromMood, transitionToMood, ease);
      currentFireIntensity =
        transitionFromFire + (transitionToFire - transitionFromFire) * ease;

      const dip = 1.0 - Math.sin(transitionT * Math.PI) * 0.42;
      sceneRenderer.setExposureScale(dip);

      if (!envSwappedForTransition && transitionT >= 0.48) {
        envSwappedForTransition = true;
        sceneRenderer.setEnvironmentPreset(activeMoodId, dip);
        sceneRenderer.requestShadowUpdate();
      } else {
        sceneRenderer.setEnvironmentPreset(activeMoodId, dip);
      }

      if (transitionT >= 1.0) {
        sceneRenderer.setExposureScale(1.0);
        sceneRenderer.setEnvironmentPreset(activeMoodId, 1.0);
      }
    }

    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    let pose = sampleRailPose(currentProgress, aspect);

    if (exploreController.isExploring()) {
      lastScrollCamValid = false;
      exploreController.update(dt);
      pose = {
        ...pose,
        position: { x: camera.position.x, y: camera.position.y, z: camera.position.z },
      };
    } else {
      lenis?.raf(timeSec * 1000);
      const dampAlpha12 = getExpDampAlpha(dt, prefersReducedMotion ? 18 : 10);
      const dampFactor = prefersReducedMotion ? 16 : 8.5;
      if (!manualOverride) {
        currentProgress = snapDamp(currentProgress, targetProgress, dampFactor, dt, 1e-4);
      }
      const clampedMouseX = Math.max(-1, Math.min(1, prefersReducedMotion ? 0 : mouseX));
      const clampedMouseY = Math.max(-1, Math.min(1, prefersReducedMotion ? 0 : mouseY));
      smoothMouseX = Math.abs(clampedMouseX - smoothMouseX) < 1e-4 ? clampedMouseX : smoothMouseX + (clampedMouseX - smoothMouseX) * dampAlpha12;
      smoothMouseY = Math.abs(clampedMouseY - smoothMouseY) < 1e-4 ? clampedMouseY : smoothMouseY + (clampedMouseY - smoothMouseY) * dampAlpha12;
      scrollVelocity = snapDamp(scrollVelocity, 0, 8.0, dt, 1e-4);

      // Clear wall-frame mobile focus automatically if scrolled off that chapter
      if (focusedWall) {
        const expectedZone: ExploreZone = 'interior';
        const onWall =
          (focusedWall.wall === 'craft' && currentProgress >= WINDOW_SWAP_T && currentProgress < DESK_CUT_T) ||
          (focusedWall.wall === 'gallery' && currentProgress >= GALLERY_CUT_T && currentProgress < FINALE_SWAP_T);
        if (!onWall || currentZone !== expectedZone) {
          focusedWall = null;
          focusBlendPose = null;
        }
      }

      // Schedule Stage-2 warmup once (never spam .then() every frame or flush all textures synchronously!)
      if (currentProgress >= 0.24 && !stage2Ready && !stage2Warming && stage2Promise) {
        scheduleStage2Warmup();
      }

      // Physical exterior door swing & non-overlapping zone swap at doorway (t >= 0.378) and finale (0.855).
      // Doorway vestibule fills the sightline during 02b Door Open while interiorGroup stays hidden until t >= 0.378.
      cabin.setDoorOpenFactor(getDoorOpenFactor(currentProgress));
      const rawWantInterior = currentProgress >= 0.378 && currentProgress < FINALE_SWAP_T;
      const desiredZone: ExploreZone = rawWantInterior ? 'interior' : 'exterior';
      const holdingAtDoorway = desiredZone === 'interior' && !stage2Ready;
      if (holdingAtDoorway) {
        void ensureInteriorReady();
        if (currentZone !== 'exterior') {
          applyZone('exterior', false);
        }
        pose = sampleRailPose(WINDOW_SWAP_T - 0.002, aspect);
      } else if (desiredZone !== currentZone) {
        applyZone(desiredZone, false);
      }
      if (currentProgress >= 0.84 && !watchtowerReady) {
        void ensureWatchtowerReady();
      }

      // Detect editorial direct cuts and fire a crisp ~120ms subtle fade pulse
      if (!prefersReducedMotion) {
        for (const cp of CUT_POINTS) {
          const crossedForward = prevProgressForCut < cp && currentProgress >= cp;
          const crossedBackward = prevProgressForCut >= cp && currentProgress < cp;
          if (crossedForward || crossedBackward) {
            cutFlashAlpha = Math.max(cutFlashAlpha, 0.56);
            break;
          }
        }
      }
      prevProgressForCut = currentProgress;
      cutFlashAlpha = Math.max(0, cutFlashAlpha - dt * 4.6);

      if (focusedWall) {
        const goal = computeWallFocusPose(focusedWall.wall, focusedWall.index, aspect);
        if (!focusBlendPose) {
          focusBlendPose = {
            position: { x: camera.position.x, y: camera.position.y, z: camera.position.z },
            target: { x: goal.target.x, y: goal.target.y, z: goal.target.z },
            fov: camera.fov,
            rollDeg: 0,
          };
        }
        const fDamp = prefersReducedMotion ? 16 : 8.5;
        focusBlendPose.position.x = snapDamp(focusBlendPose.position.x, goal.position.x, fDamp, dt, 1e-4);
        focusBlendPose.position.y = snapDamp(focusBlendPose.position.y, goal.position.y, fDamp, dt, 1e-4);
        focusBlendPose.position.z = snapDamp(focusBlendPose.position.z, goal.position.z, fDamp, dt, 1e-4);
        focusBlendPose.target.x = snapDamp(focusBlendPose.target.x, goal.target.x, fDamp, dt, 1e-4);
        focusBlendPose.target.y = snapDamp(focusBlendPose.target.y, goal.target.y, fDamp, dt, 1e-4);
        focusBlendPose.target.z = snapDamp(focusBlendPose.target.z, goal.target.z, fDamp, dt, 1e-4);
        focusBlendPose.fov = snapDamp(focusBlendPose.fov, goal.fov, fDamp, dt, 1e-3);
        pose = focusBlendPose;
      } else {
        pose = sampleRailPose(currentProgress, aspect);
      }

      const isMacroOrFinale = currentProgress >= DESK_CUT_T;
      const debugOverride = isDebugMode ? debugCamOverride : null;
      if (debugOverride) {
        camera.position.set(debugOverride.pos[0], debugOverride.pos[1], debugOverride.pos[2]);
        lookTarget.set(debugOverride.target[0], debugOverride.target[1], debugOverride.target[2]);
        camera.lookAt(lookTarget);
        if (Math.abs(debugOverride.fov - camera.fov) > 0.01) {
          camera.fov = debugOverride.fov;
          camera.updateProjectionMatrix();
        }
        camera.updateMatrixWorld();
        lastScrollCamValid = false;
      } else if (pose.quaternion) {
        // Stop 07 Quaternion slerp sky reveal (zero gimbal lock, zero idle breathing drift)
        const px = pose.position.x;
        const py = pose.position.y;
        const pz = pose.position.z;
        baseQuat.set(pose.quaternion.x, pose.quaternion.y, pose.quaternion.z, pose.quaternion.w);
        if (!prefersReducedMotion) {
          microQuat.setFromAxisAngle(yAxis, -smoothMouseX * 0.045);
          baseQuat.premultiply(microQuat);
          microQuat.setFromAxisAngle(xAxis, -smoothMouseY * 0.025);
          baseQuat.multiply(microQuat);
        }
        const changed =
          !lastScrollCamValid ||
          !lastCamHasQuat ||
          Math.abs(px - lastCamPx) > 1e-6 ||
          Math.abs(py - lastCamPy) > 1e-6 ||
          Math.abs(pz - lastCamPz) > 1e-6 ||
          Math.abs(baseQuat.x - lastCamQx) > 1e-6 ||
          Math.abs(baseQuat.y - lastCamQy) > 1e-6 ||
          Math.abs(baseQuat.z - lastCamQz) > 1e-6 ||
          Math.abs(baseQuat.w - lastCamQw) > 1e-6;
        if (changed) {
          camera.position.set(px, py, pz);
          camera.quaternion.copy(baseQuat);
          camera.updateMatrixWorld();
          lastCamPx = px;
          lastCamPy = py;
          lastCamPz = pz;
          lastCamQx = baseQuat.x;
          lastCamQy = baseQuat.y;
          lastCamQz = baseQuat.z;
          lastCamQw = baseQuat.w;
          lastCamHasQuat = true;
          lastScrollCamValid = true;
        }
      } else {
        const microX =
          currentZone === 'interior'
            ? isMacroOrFinale && currentProgress < HEARTH_CUT_T
              ? 0.05
              : 0.1
            : 0.18;
        const microY =
          currentZone === 'interior'
            ? isMacroOrFinale && currentProgress < HEARTH_CUT_T
              ? 0.03
              : 0.07
            : 0.12;
        const isDeskMacro = isMacroOrFinale && currentProgress < HEARTH_CUT_T;
        const breathAmp = prefersReducedMotion ? 0 : isDeskMacro ? 0.004 : 0.012;
        const breathX = breathAmp * Math.sin(elapsed * 0.55);
        const breathY = breathAmp * Math.sin(elapsed * 0.41 + 1.2);
        // Apply clamped [-1, 1] cursor parallax & gentle breathing strictly to lookTarget before lookAt()
        const px = pose.position.x + smoothMouseX * microX;
        const py = pose.position.y - smoothMouseY * microY;
        const pz = pose.position.z;
        const tx = pose.target.x + smoothMouseX * (microX * 0.6) + breathX;
        const ty = pose.target.y - smoothMouseY * (microY * 0.6) + breathY;
        const tz = pose.target.z;
        const roll = !prefersReducedMotion && Math.abs(pose.rollDeg) > 0.01 ? pose.rollDeg : 0;
        const changed =
          !lastScrollCamValid ||
          lastCamHasQuat ||
          Math.abs(px - lastCamPx) > 1e-6 ||
          Math.abs(py - lastCamPy) > 1e-6 ||
          Math.abs(pz - lastCamPz) > 1e-6 ||
          Math.abs(tx - lastCamTx) > 1e-6 ||
          Math.abs(ty - lastCamTy) > 1e-6 ||
          Math.abs(tz - lastCamTz) > 1e-6 ||
          Math.abs(roll - lastCamRoll) > 1e-5;
        if (changed) {
          camera.position.set(px, py, pz);
          lookTarget.set(tx, ty, tz);
          camera.lookAt(lookTarget);
          if (roll !== 0) {
            rollQuat.setFromAxisAngle(zAxis, (roll * Math.PI) / 180);
            camera.quaternion.multiply(rollQuat);
          }
          camera.updateMatrixWorld();
          lastCamPx = px;
          lastCamPy = py;
          lastCamPz = pz;
          lastCamTx = tx;
          lastCamTy = ty;
          lastCamTz = tz;
          lastCamRoll = roll;
          lastCamHasQuat = false;
          lastScrollCamValid = true;
        }
      }

      const velocityKick =
        prefersReducedMotion || pose.isFinale ? 0 : Math.min(2.0, Math.abs(scrollVelocity) * 0.02);
      const maxFov = pose.isFinale && aspect < 0.85 ? 72 : 75;
      const nextFov = Math.min(maxFov, pose.fov + velocityKick);
      if (!debugOverride && Math.abs(nextFov - camera.fov) > 0.01) {
        camera.fov = snapDamp(camera.fov, nextFov, pose.isFinale ? 10.0 : 12.0, dt, 1e-2);
        camera.updateProjectionMatrix();
      }
    }

    const telemetry = computeAxisReadout(currentProgress, pose);
    sceneRenderer.applyMood(currentMood, config.sceneOptions.fogDensityScale);

    if (currentZone === 'exterior') {
      // Strictly <= 2 active exterior PointLights at all times (clearing: campfire+lantern | watchtower: lantern+moonRim)
      const nearWatchtower = !exploreController.isExploring() && currentProgress >= 0.885;
      watchtower.setLightsActive(nearWatchtower);
      cabin.setLanternLightActive(!nearWatchtower);
      bonfire.setLightActive(!nearWatchtower);
      windField.update(elapsed);
      terrain.updateMood(currentMood);
      cabin.update(elapsed, currentMood, activeMoodId, 1.0);
      bonfire.update(elapsed, dt, currentFireIntensity);
      forest.update(elapsed);
      atmosphere.update(elapsed, dt, currentMood, renderer.getPixelRatio(), true);
    } else {
      watchtower.setLightsActive(false);
      cabin.setLanternLightActive(false);
      bonfire.setLightActive(false);
      interior.update(elapsed, dt, currentMood, activeMoodId, cb.getPlaybackState?.());
      atmosphere.update(elapsed, dt, currentMood, renderer.getPixelRatio(), false);
    }

    if (transitionT >= 1.0) {
      // Soft warm doorway glow pulse as the camera crosses the open threshold
      const pulse = telemetry.blendPulse < 0.001 ? 0 : telemetry.blendPulse;
      const doorwayBloomBoost =
        !exploreController.isExploring() && !prefersReducedMotion ? pulse * 0.22 : 0;
      sceneRenderer.setExposureScale(1.0 + doorwayBloomBoost);
    }

    if (blendVeil) {
      const nextBlend = exploreController.isExploring() || telemetry.blendPulse < 0.001
        ? '0'
        : (telemetry.blendPulse * 0.34).toFixed(3);
      if (nextBlend !== lastBlendVeil) {
        lastBlendVeil = nextBlend;
        blendVeil.style.opacity = nextBlend;
      }
    }
    if (cutVeil && !zoneFadeActive) {
      // Clean doorway-step dark breath (0.372 -> 0.382) & moonlit cross-fade breath (0.848 -> 0.865)
      let stepBreath = 0;
      if (currentProgress >= 0.372 && currentProgress <= 0.382) {
        stepBreath = Math.sin(((currentProgress - 0.372) / 0.01) * Math.PI) * 0.72;
      } else if (currentProgress >= 0.848 && currentProgress <= 0.865) {
        stepBreath = Math.sin(((currentProgress - 0.848) / 0.017) * Math.PI) * 0.94;
      }
      const rawCut = Math.max(cutFlashAlpha, stepBreath, telemetry.cutPulse * 0.42);
      const nextCut = exploreController.isExploring() || rawCut < 0.001 ? '0' : rawCut.toFixed(3);
      if (nextCut !== lastCutVeil) {
        lastCutVeil = nextCut;
        cutVeil.style.opacity = nextCut;
      }
    }

    if (stage2CompileActive) {
      return;
    }

    sceneRenderer.render(dt);
    const stats = sceneRenderer.getStats();

    if (isDebugMode) {
      (window as unknown as Record<string, unknown>).__CABIN_DEBUG__ = {
        mode: currentMode,
        zone: currentZone,
        mood: activeMoodId,
        moodsAvailable: MOOD_PRESET_ORDER,
        qualityTier: qualityController.getTier(),
        qualityPref: qualityController.getPreference(),
        progress: Number(currentProgress.toFixed(3)),
        fps: Math.round(smoothedFps),
        drawCalls: stats.drawCalls,
        triangles: stats.triangles,
        geometries: stats.geometries,
        textures: stats.textures,
        programs: renderer.info.programs?.length ?? 0,
        camera: {
          x: Number(camera.position.x.toFixed(2)),
          y: Number(camera.position.y.toFixed(2)),
          z: Number(camera.position.z.toFixed(2)),
        },
        cameraNear: camera.near,
        cameraFov: Number(camera.fov.toFixed(6)),
        cameraMatrix: Array.from(camera.matrixWorld.elements),
        setDebugCamera: (
          pos: [number, number, number],
          target: [number, number, number],
          fov = 50
        ) => {
          debugCamOverride = { pos, target, fov };
        },
        clearDebugCamera: () => {
          debugCamOverride = null;
        },
      };
    }

    onFrame({
      progress: currentProgress,
      mood: currentMood,
      moodId: activeMoodId,
      zone: currentZone,
      telemetry,
      mode: currentMode,
      qualityTier: qualityController.getTier(),
      qualityPref: qualityController.getPreference(),
      focusedWall,
      fps: smoothedFps,
      stats,
    });
  };

  const blendVeil = document.getElementById('blend-veil');
  const cutVeil = document.getElementById('cut-veil');

  // ── STAGE 1 Blocking Boot (01 Approach + 02 Porch ONLY; interior & watchtower stream in background!) ──
  const warmupStage1TimeSliced = async () => {
    markPerf('v53:stage1-warmup-start');
    interiorGroup.visible = false;
    watchtower.group.visible = false;
    exteriorGroup.visible = true;
    watchtower.setLightsActive(false);
    cabin.setLanternLightActive(true);
    bonfire.setLightActive(true);
    sceneRenderer.setZone('exterior', false);
    sceneRenderer.applyMood(currentMood, config.sceneOptions.fogDensityScale);

    // 3 textures/rAF behind pure-compositor preloader lantern (Stage 2 background stays strictly 1/rAF)
    await uploadTexturesSliced(exteriorGroup, 3, (d, tot) =>
      onLoadProgress(52 + Math.round((d / tot) * 20), 'WARMING EXTERIOR')
    );
    if (destroyed) return;
    await uploadTexturesSliced(atmosphere.skyGroup, 3, (d, tot) =>
      onLoadProgress(72 + Math.round((d / tot) * 4), 'WARMING SKY')
    );
    if (destroyed) return;
    markPerf('v53:stage1-tex-done');

    // 1 unique material compile per rAF with exact v52 layer-31 light masking (NUM_POINT_LIGHTS = 2)
    await sceneRenderer.precompile(
      exteriorGroup,
      scene,
      activeQualityConfig.useComposer,
      'exterior',
      (d, tot) => onLoadProgress(76 + Math.round((d / Math.max(1, tot)) * 16), 'COMPILING EXTERIOR'),
      { sliceSize: 1 }
    );
    if (destroyed) return;
    await sceneRenderer.precompile(
      atmosphere.skyGroup,
      scene,
      activeQualityConfig.useComposer,
      'exterior',
      (d, tot) => onLoadProgress(92 + Math.round((d / Math.max(1, tot)) * 5), 'COMPILING SKY'),
      { sliceSize: 1 }
    );
    if (destroyed) return;
    markPerf('v53:stage1-compile-done');

    sceneRenderer.bakeZoneShadows('exterior');
    document.body.dataset.zone = 'exterior';
    freezeStaticMatrices(exteriorGroup);
    freezeStaticMatrices(atmosphere.skyGroup);
    await yieldRaf();
    if (destroyed) return;
    warmUp(exteriorGroup, () => sceneRenderer.renderOffscreen(64, 64));
    markPerf('v53:stage1-warmup-done');
  };

  const bootstrapAssets = async () => {
    onLoadProgress(16, 'NIGHT HDRI');
    await sceneRenderer.loadEnvironmentHDRIs(activeMoodId);
    if (destroyed) return;
    markPerf('v53:stage1-hdri-done');
    await yieldRaf();
    if (destroyed) return;

    onLoadProgress(32, 'EXTERIOR & CABIN');
    const loads: Array<Promise<unknown>> = [
      terrain.ready,
      cabin.ready,
      bonfire.ready,
      forest.ready,
      atmosphere.ready,
      interior.ready, // shared PBR cache only — zero interior GLB downloads in Stage 1
    ];
    if (config.sceneOptions.cabinModelUrl) {
      loads.push(loadOptionalCabinGLB(config.sceneOptions.cabinModelUrl, cabin.anchorGroup));
    }
    await Promise.all(loads);
    if (destroyed) return;
    markPerf('v53:stage1-loads-done');
    await yieldRaf();
    if (destroyed) return;

    applyQualityToWorld(qualityController.getConfig());
    sceneRenderer.setEnvironmentPreset(activeMoodId, 1.0);
    terrain.updateMood(currentMood);
    cabin.update(0, currentMood, activeMoodId, 1.0);
    bonfire.update(0, 0.016, currentFireIntensity);
    atmosphere.update(0, 0.016, currentMood, renderer.getPixelRatio());
    watchtower.setLightsActive(false);
    cabin.setLanternLightActive(true);
    bonfire.setLightActive(true);

    const initialPose = sampleRailPose(0, window.innerWidth / Math.max(1, window.innerHeight));
    camera.position.set(initialPose.position.x, initialPose.position.y, initialPose.position.z);
    camera.lookAt(initialPose.target.x, initialPose.target.y, initialPose.target.z);
    camera.fov = initialPose.fov;
    camera.updateProjectionMatrix();

    onLoadProgress(52, 'WARMING TRAILHEAD');
    await warmupStage1TimeSliced();
    if (destroyed) return;

    lastTime = performance.now() / 1000;
    assetsBooted = true;
    gsap.ticker.add(tickerFn);
    gsap.ticker.lagSmoothing(0);
    tickerAttached = true;

    onLoadProgress(100, 'READY · TRAILHEAD');
    markPerf('cabin:stage1-ready');
    requestAnimationFrame(() => {
      if (destroyed) return;
      requestAnimationFrame(() => {
        if (destroyed) return;
        onReady();
        // Start silent Stage 2 background streaming ~300ms after #preloader dismisses
        stage2TimerId = window.setTimeout(() => {
          if (!destroyed) void streamRemainingZones();
        }, 300);
      });
    });
  };

  void bootstrapAssets();

  const doScrollToProgress = (progress: number) => {
    if (exploreController.isExploring()) {
      exploreController.setMode('story');
    }
    focusedWall = null;
    focusBlendPose = null;
    manualOverride = false;
    const clamped = Math.max(0, Math.min(1, progress));
    const maxScroll = Math.max(1, scrollTrack.offsetHeight - window.innerHeight);
    if (lenis) {
      lenis.scrollTo(clamped * maxScroll, {
        duration: prefersReducedMotion ? 0.2 : 2.0,
        easing: (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
        immediate: false,
      });
    } else {
      window.scrollTo({
        top: clamped * maxScroll,
        behavior: prefersReducedMotion ? 'auto' : 'smooth',
      });
    }
  };

  const scrollToProgress = (progress: number) => {
    const clamped = Math.max(0, Math.min(1, progress));
    const needsInt = clamped >= 0.35 && clamped < 0.84 && !stage2Ready;
    const needsWt = clamped >= 0.84 && !watchtowerReady;
    if (needsInt || needsWt) {
      void fadeWaitFor(async () => {
        if (needsInt) await ensureInteriorReady(true);
        if (needsWt) {
          await ensureWatchtowerReady();
          if (!stage2Ready) void ensureInteriorReady();
        }
      }).then(() => {
        if (!destroyed) doScrollToProgress(clamped);
      });
      return;
    }
    doScrollToProgress(clamped);
  };

  const setScrollLocked = (locked: boolean) => {
    if (locked) {
      lenis?.stop();
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
      if (!exploreController.isExploring()) lenis?.start();
    }
  };

  const focusWallFrame = (wall: 'craft' | 'gallery' | null, index = 0) => {
    if (!wall) {
      focusedWall = null;
      focusBlendPose = null;
      return;
    }
    if (exploreController.isExploring()) {
      exploreController.setMode('story');
    }
    focusedWall = { wall, index };
  };

  const setProgressManual = (progress: number) => {
    if (exploreController.isExploring()) {
      exploreController.setMode('story');
    }
    focusedWall = null;
    focusBlendPose = null;
    manualOverride = true;
    lastScrollCamValid = false;
    clearHover();
    const clamped = Math.max(0, Math.min(1, progress));
    currentProgress = clamped;
    targetProgress = clamped;
    prevProgressForCut = clamped;
    cutFlashAlpha = 0;
    cabin.setDoorOpenFactor(getDoorOpenFactor(clamped));
    const nextZone: ExploreZone = getZoneForProgress(clamped);
    if (nextZone === 'interior' && !stage2Ready) {
      kickOffStage2Background();
      scheduleStage2Warmup();
      // Keep exterior door frame visible until Stage 2 compiles asynchronously (zero blocking stall)
    } else if (nextZone !== currentZone) {
      applyZone(nextZone, false);
    }

    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    const pose = sampleRailPose(clamped, aspect);
    camera.position.set(pose.position.x, pose.position.y, pose.position.z);
    if (pose.quaternion) {
      camera.quaternion.set(pose.quaternion.x, pose.quaternion.y, pose.quaternion.z, pose.quaternion.w);
    } else {
      camera.lookAt(pose.target.x, pose.target.y, pose.target.z);
    }
    camera.fov = Math.min(aspect < 0.85 && pose.isFinale ? 72 : 75, pose.fov);
    camera.updateProjectionMatrix();
    sceneRenderer.applyMood(currentMood, config.sceneOptions.fogDensityScale);
    if (currentZone === 'exterior') {
      const nearWatchtower = !exploreController.isExploring() && clamped >= 0.885;
      watchtower.setLightsActive(nearWatchtower);
      cabin.setLanternLightActive(!nearWatchtower);
      bonfire.setLightActive(!nearWatchtower);
      windField.update(elapsed);
      terrain.updateMood(currentMood);
      cabin.update(elapsed, currentMood, activeMoodId, 1.0);
      bonfire.update(elapsed, 0.016, currentFireIntensity);
      atmosphere.update(elapsed, 0.016, currentMood, renderer.getPixelRatio(), true);
    } else {
      interior.update(elapsed, 0.016, currentMood, activeMoodId, cb.getPlaybackState?.());
      atmosphere.update(elapsed, 0.016, currentMood, renderer.getPixelRatio(), false);
    }
    sceneRenderer.render(0.016);
    onFrame({
      progress: clamped,
      mood: currentMood,
      moodId: activeMoodId,
      zone: currentZone,
      telemetry: computeAxisReadout(clamped, pose),
      mode: currentMode,
      qualityTier: qualityController.getTier(),
      qualityPref: qualityController.getPreference(),
      focusedWall,
      fps: smoothedFps,
      stats: sceneRenderer.getStats(),
    });
  };

  const destroy = () => {
    destroyed = true;
    if (stage2TimerId !== null) window.clearTimeout(stage2TimerId);
    if (hdriTimerId !== null) window.clearTimeout(hdriTimerId);
    if (resizeTimerId !== null) window.clearTimeout(resizeTimerId);
    if (tickerAttached) gsap.ticker.remove(tickerFn);
    unsubscribeQuality();
    canvas.removeEventListener('webglcontextlost', onContextLost);
    canvas.removeEventListener('webglcontextrestored', onContextRestored);
    window.removeEventListener('keydown', onMoodKeyDown);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerdown', onPointerDown);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('resize', onResize);
    if (isCoarseTouch) {
      window.removeEventListener('scroll', onNativeScroll);
    }
    exploreController.dispose();
    scrollTrigger.kill();
    lenis?.destroy();
    terrain.dispose();
    cabin.dispose();
    bonfire.dispose();
    forest.dispose();
    watchtower.dispose();
    interior.dispose();
    atmosphere.dispose();
    windField.dispose();
    textures.dispose();
    sceneRenderer.dispose();
  };

  void WINDOW_SWAP_T;

  return {
    scrollToProgress,
    setScrollLocked,
    setProgressManual,
    setMoodPreset,
    getMoodPreset: () => activeMoodId,
    setQualityPreference: (pref) => {
      qualityController.setPreference(pref);
    },
    getQualityTier: () => qualityController.getTier(),
    getQualityPreference: () => qualityController.getPreference(),
    focusWallFrame,
    setTouchMoveInput: (dir, active) => exploreController.setTouchMoveInput(dir, active),
    toggleLanternBoost: () => cabin.toggleLanternBoost(),
    stokeFireplace: () => interior.stokeFireplace(),
    triggerWishMeteor: () => atmosphere.triggerWishMeteor(),
    toggleZone,
    ensureInteriorReady,
    ensureWatchtowerReady,
    toggleExploreMode: () => exploreController.toggleMode(),
    getExploreMode: () => exploreController.getMode(),
    setPaused: (nextPaused: boolean) => {
      paused = nextPaused;
      if (nextPaused) {
        lenis?.stop();
        document.documentElement.classList.remove('lenis-stopped');
        document.body.style.overflow = '';
      } else {
        lastTime = performance.now() / 1000;
        if (!exploreController.isExploring()) lenis?.start();
      }
    },
    setPreloaderActive: (active: boolean) => {
      preloaderActive = active;
      if (!active) lastTime = performance.now() / 1000;
    },
    destroy,
  };
}
