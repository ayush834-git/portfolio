import {
  ACESFilmicToneMapping,
  AgXToneMapping,
  BackSide,
  Color,
  DirectionalLight,
  FogExp2,
  HalfFloatType,
  HemisphereLight,
  Mesh,
  Object3D,
  PCFSoftShadowMap,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import {
  DEFAULT_MOOD_PRESET_ID,
  MOOD_PRESET_ORDER,
  MOOD_PRESETS,
  type MoodPresetId,
  type MoodState,
} from './mood.ts';
import {
  createCinematicComposer,
  type CinematicComposerHandle,
} from './post/cinematicComposer.ts';
import type { QualityTierConfig } from './qualityTier.ts';

export interface RenderStats {
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
}

export interface SceneRenderer {
  renderer: WebGLRenderer;
  scene: Scene;
  camera: PerspectiveCamera;
  loadEnvironmentHDRIs: (onlyId?: MoodPresetId) => Promise<number>;
  loadRemainingEnvironmentHDRIs: () => Promise<number>;
  setEnvironmentPreset: (id: MoodPresetId, envIntensityScale?: number) => void;
  setExposureScale: (scale: number) => void;
  setZone: (zone: 'exterior' | 'interior', rebuildShadow?: boolean) => void;
  setQuality: (cfg: QualityTierConfig) => void;
  bakeZoneShadows: (zone: 'exterior' | 'interior') => void;
  requestShadowUpdate: () => void;
  applyMood: (mood: MoodState, fogScale: number) => void;
  precompile: (
    root: Object3D,
    targetScene?: Scene,
    usesComposer?: boolean,
    zoneOverride?: 'exterior' | 'interior',
    onSlice?: (done: number, total: number) => void,
    options?: {
      sliceSize?: number;
      beforeSlice?: () => void;
      afterSlice?: () => void;
    }
  ) => Promise<void>;
  renderOffscreen: (width?: number, height?: number) => void;
  resize: (width: number, height: number) => void;
  render: (dt?: number) => void;
  getStats: () => RenderStats;
  dispose: () => void;
}

export function isWebGLAvailable(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return !!(
      window.WebGLRenderingContext &&
      (canvas.getContext('webgl2') || canvas.getContext('webgl'))
    );
  } catch {
    return false;
  }
}

export function createSceneRenderer(
  canvas: HTMLCanvasElement,
  enableBloom: boolean,
  initialQuality: QualityTierConfig
): SceneRenderer {
  const width = Math.max(1, window.innerWidth);
  const height = Math.max(1, window.innerHeight);
  let activeQuality: QualityTierConfig = initialQuality;

  const renderer = new WebGLRenderer({
    canvas,
    // Keep antialiasing clean when rendering directly without composer on Lite/mobile.
    antialias: !initialQuality.useComposer,
    powerPreference: 'high-performance',
    stencil: false,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, activeQuality.maxDpr));
  renderer.setSize(width, height, false);
  renderer.toneMapping = activeQuality.tier === 'low' ? AgXToneMapping : ACESFilmicToneMapping;
  renderer.toneMappingExposure =
    (activeQuality.tier === 'low' ? 1.04 : 1.12) * activeQuality.exposureBoost;
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.shadowMap.enabled = activeQuality.shadowMapEnabled;
  renderer.shadowMap.type = PCFSoftShadowMap;
  // Static golden-hour clearing: bake shadows once after assets load instead of every frame.
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = activeQuality.shadowMapEnabled;

  const scene = new Scene();
  const fog = new FogExp2(0x111829, 0.0185);
  scene.fog = fog;

  const camera = new PerspectiveCamera(46, width / height, 0.15, 220);

  // Dedicated pre-baked static directional lights (exterior + interior) so zone crossing
  // toggles visibility cleanly with ZERO shadow-map rebuild / hitch!
  const sunLight = new DirectionalLight(0xffb46a, 2.8);
  sunLight.position.set(22, 11.5, -22);
  sunLight.castShadow = activeQuality.shadowMapEnabled;
  const initShadowSize = Math.max(512, activeQuality.shadowMapSize || 1024);
  sunLight.shadow.mapSize.set(initShadowSize, initShadowSize);
  sunLight.shadow.camera.near = 2;
  sunLight.shadow.camera.far = 92;
  sunLight.shadow.camera.left = -28;
  sunLight.shadow.camera.right = 28;
  sunLight.shadow.camera.top = 24;
  sunLight.shadow.camera.bottom = -20;
  sunLight.shadow.bias = -0.0004;
  sunLight.shadow.normalBias = 0.02;
  scene.add(sunLight);

  const interiorSunLight = new DirectionalLight(0xffd7b0, 0.72);
  interiorSunLight.position.set(11.5, 4.4, 1.4);
  interiorSunLight.castShadow = activeQuality.shadowMapEnabled;
  interiorSunLight.shadow.mapSize.set(initShadowSize, initShadowSize);
  interiorSunLight.shadow.camera.near = 1;
  interiorSunLight.shadow.camera.far = 26;
  interiorSunLight.shadow.camera.left = -7.5;
  interiorSunLight.shadow.camera.right = 7.5;
  interiorSunLight.shadow.camera.top = 6;
  interiorSunLight.shadow.camera.bottom = -6;
  interiorSunLight.shadow.bias = -0.0004;
  interiorSunLight.shadow.normalBias = 0.02;
  interiorSunLight.visible = false;
  scene.add(interiorSunLight);

  // Soft ambient bounce before HDRI finishes loading (toned down once IBL attaches).
  const hemiLight = new HemisphereLight(0xc8ad94, 0x2d241d, 0.68);
  scene.add(hemiLight);

  // Lazily allocate EffectComposer + N8AOPass only when a tier requires post-processing.
  let composerHandle: CinematicComposerHandle | null = null;
  const ensureComposer = (): CinematicComposerHandle => {
    if (composerHandle) return composerHandle;
    const cw = Math.max(1, window.innerWidth);
    const ch = Math.max(1, window.innerHeight);
    composerHandle = createCinematicComposer(renderer, scene, camera, cw, ch, {
      qualityMode: 'Medium',
      aoSamples: 16,
      denoiseSamples: 8,
      denoiseRadius: 12,
      halfRes: true,
      transparencyAware: false,
      gammaCorrection: false,
      aoRadius: 1.5,
      distanceFalloff: 1.0,
      aoIntensity: 1.65,
      bloomThreshold: 1.0,
      bloomStrength: enableBloom ? 0.22 : 0.0,
      bloomRadius: 0.65,
      bloomResolutionScale: 0.5,
    });
    return composerHandle;
  };
  if (activeQuality.useComposer) {
    const ch = ensureComposer();
    ch.setN8aoEnabled(activeQuality.useN8ao);
    ch.setBloomEnabled(enableBloom && activeQuality.useBloom);
  }

  const envRenderTargets = new Map<MoodPresetId, WebGLRenderTarget>();
  let hdriActive = false;
  let activeEnvId: MoodPresetId | null = null;
  let envIntensityScale = 1.0;
  let exposureScale = 1.0;

  // Procedural smooth gradient sky dome baked via PMREM (zero studio boxes, zero lamp squares, <5ms!).
  const buildSmoothGradientPmrem = (id: MoodPresetId, pmrem: PMREMGenerator): WebGLRenderTarget => {
    const preset = MOOD_PRESETS[id];
    const m = preset.mood;
    const envScene = new Scene();
    const envGeo = new SphereGeometry(12, 24, 16);
    const envMat = new ShaderMaterial({
      precision: 'highp',
      side: BackSide,
      uniforms: {
        uZenith: { value: new Color(m.skyZenith.r, m.skyZenith.g, m.skyZenith.b) },
        uHorizon: { value: new Color(m.skyHorizon.r, m.skyHorizon.g, m.skyHorizon.b) },
        uGround: { value: new Color(m.hemiGround.r * 0.55, m.hemiGround.g * 0.55, m.hemiGround.b * 0.6) },
        uSoftGlow: { value: id === 'night' ? 0.14 : id === 'dusk' ? 0.35 : 0.28 },
        uGlowColor: { value: new Color(m.sunColor.r, m.sunColor.g, m.sunColor.b) },
        uGlowDir: { value: new Vector3(m.sunDir[0], Math.max(0.25, m.sunDir[1]), m.sunDir[2]).normalize() },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform vec3 uZenith;
        uniform vec3 uHorizon;
        uniform vec3 uGround;
        uniform float uSoftGlow;
        uniform vec3 uGlowColor;
        uniform vec3 uGlowDir;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          vec3 col = d.y >= 0.0
            ? mix(uHorizon, uZenith, smoothstep(0.0, 0.78, d.y))
            : mix(uHorizon * 0.55, uGround, smoothstep(0.0, -0.45, d.y));
          float moonWash = pow(max(dot(d, normalize(uGlowDir)), 0.0), 4.0) * uSoftGlow * smoothstep(-0.05, 0.28, d.y);
          col += uGlowColor * moonWash;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const envMesh = new Mesh(envGeo, envMat);
    envScene.add(envMesh);
    const rt = pmrem.fromScene(envScene, 0.04);
    envGeo.dispose();
    envMat.dispose();
    return rt;
  };

  const loadHdriSubset = async (ids: readonly MoodPresetId[]): Promise<number> => {
    const missing = ids.filter((id) => !envRenderTargets.has(id));
    if (missing.length === 0) return envRenderTargets.size;
    const pmrem = new PMREMGenerator(renderer);

    try {
      for (const id of missing) {
        await new Promise<void>((r) => requestAnimationFrame(() => r()));
        const rt = buildSmoothGradientPmrem(id, pmrem);
        const prev = envRenderTargets.get(id);
        if (prev) prev.dispose();
        envRenderTargets.set(id, rt);
        await new Promise<void>((r) => requestAnimationFrame(() => r()));
      }

      hdriActive = envRenderTargets.size > 0;
      if (hdriActive && !activeEnvId) {
        const initial: MoodPresetId = envRenderTargets.has(DEFAULT_MOOD_PRESET_ID)
          ? DEFAULT_MOOD_PRESET_ID
          : (envRenderTargets.keys().next().value as MoodPresetId);
        setEnvironmentPreset(initial, 1.0);
        hemiLight.intensity = 0.26;
      }
      return envRenderTargets.size;
    } finally {
      pmrem.dispose();
    }
  };

  const loadEnvironmentHDRIs = async (onlyId?: MoodPresetId): Promise<number> =>
    loadHdriSubset(onlyId ? [onlyId] : MOOD_PRESET_ORDER);

  const loadRemainingEnvironmentHDRIs = async (): Promise<number> =>
    loadHdriSubset(MOOD_PRESET_ORDER);

  const setEnvironmentPreset = (id: MoodPresetId, scale = 1.0) => {
    envIntensityScale = scale;
    const rt = envRenderTargets.get(id);
    if (rt) {
      if (activeEnvId !== id || scene.environment !== rt.texture) {
        scene.environment = rt.texture;
        activeEnvId = id;
      }
      const preset = MOOD_PRESETS[id];
      scene.environmentRotation.set(0, preset.envRotationY, 0);
      scene.environmentIntensity = preset.envIntensity * envIntensityScale;
      hdriActive = true;
    }
  };

  const setExposureScale = (scale: number) => {
    exposureScale = scale;
  };

  let lastSunKey = '';
  let activeZone: 'exterior' | 'interior' = 'exterior';

  const syncAoConfigForZone = () => {
    if (!composerHandle) return;
    // Keep N8AO disabled across ALL tiers and zones for crisp, zero-shimmer 60-120 FPS performance.
    composerHandle.setN8aoEnabled(false);
  };

  const applyTextureAnisotropy = (maxAniso: number) => {
    const cap = Math.max(1, Math.min(maxAniso, renderer.capabilities.getMaxAnisotropy()));
    const seen = new Set<object>();
    scene.traverse((obj) => {
      const mesh = obj as { material?: unknown };
      const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
      for (const m of mats) {
        if (!m || typeof m !== 'object') continue;
        const rec = m as Record<string, unknown>;
        for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'bumpMap']) {
          const tex = rec[key] as { isTexture?: boolean; anisotropy?: number; needsUpdate?: boolean } | null | undefined;
          if (tex && tex.isTexture && !seen.has(tex)) {
            seen.add(tex);
            if (tex.anisotropy !== cap) {
              tex.anisotropy = cap;
              tex.needsUpdate = true;
            }
          }
        }
      }
    });
  };

  const setZone = (zone: 'exterior' | 'interior', rebuildShadow = false) => {
    if (activeZone === zone && !rebuildShadow) return;
    activeZone = zone;
    syncAoConfigForZone();
    sunLight.visible = zone === 'exterior';
    interiorSunLight.visible = zone === 'interior';
    interiorSunLight.castShadow = false;
    renderer.shadowMap.autoUpdate = false;
    if (rebuildShadow && zone === 'exterior' && activeQuality.shadowMapEnabled) {
      renderer.shadowMap.needsUpdate = true;
    }
  };

  const bakeZoneShadows = (zone: 'exterior' | 'interior') => {
    activeZone = zone;
    syncAoConfigForZone();
    sunLight.visible = zone === 'exterior';
    interiorSunLight.visible = zone === 'interior';
    interiorSunLight.castShadow = false;
    // Mark shadow map dirty for the matching composer/warmUp pass instead of rendering to null framebuffer
    // (avoids compiling a duplicate non-MSAA/non-HalfFloat shader variant on boot!).
    if (zone === 'exterior' && activeQuality.shadowMapEnabled) {
      renderer.shadowMap.autoUpdate = false;
      renderer.shadowMap.needsUpdate = true;
    }
  };

  const setQuality = (cfg: QualityTierConfig) => {
    activeQuality = cfg;
    const dpr = Math.min(window.devicePixelRatio || 1, cfg.maxDpr);
    renderer.setPixelRatio(dpr);
    renderer.setSize(Math.max(1, window.innerWidth), Math.max(1, window.innerHeight), false);
    renderer.toneMapping = cfg.tier === 'low' ? AgXToneMapping : ACESFilmicToneMapping;

    if (cfg.useComposer) {
      const ch = ensureComposer();
      ch.setN8aoEnabled(false);
      ch.setBloomEnabled(enableBloom && cfg.useBloom);
      syncAoConfigForZone();
      ch.resize(window.innerWidth, window.innerHeight);
    }

    renderer.shadowMap.enabled = cfg.shadowMapEnabled;
    sunLight.castShadow = cfg.shadowMapEnabled;
    interiorSunLight.castShadow = false;
    if (cfg.shadowMapEnabled && cfg.shadowMapSize > 0) {
      if (sunLight.shadow.mapSize.x !== cfg.shadowMapSize) {
        sunLight.shadow.map?.dispose();
        sunLight.shadow.map = null;
        sunLight.shadow.mapSize.set(cfg.shadowMapSize, cfg.shadowMapSize);
      }
      if (interiorSunLight.shadow.mapSize.x !== cfg.shadowMapSize) {
        interiorSunLight.shadow.map?.dispose();
        interiorSunLight.shadow.map = null;
        interiorSunLight.shadow.mapSize.set(cfg.shadowMapSize, cfg.shadowMapSize);
      }
      renderer.shadowMap.needsUpdate = true;
    }
    applyTextureAnisotropy(cfg.maxAnisotropy);
  };

  const requestShadowUpdate = () => {
    if (activeQuality.shadowMapEnabled) {
      renderer.shadowMap.needsUpdate = true;
    }
  };

  const applyMood = (mood: MoodState, fogScale: number) => {
    if (activeZone === 'interior') {
      // Warm soft studio ambient haze indoors (never washes out timber walls)
      fog.color.setRGB(
        mood.fogColor.r * 0.25 + 0.05,
        mood.fogColor.g * 0.22 + 0.04,
        mood.fogColor.b * 0.24 + 0.05
      );
      fog.density = 0.008;
      scene.background = fog.color;
      // Gentle non-shadow-casting accent key on live furniture & brass phonograph (Cycles lightMap owns room GI)
      interiorSunLight.position.set(11.5, 4.4, 1.4);
      interiorSunLight.castShadow = false;
      interiorSunLight.color.setRGB(
        mood.sunColor.r * 0.9 + 0.1,
        mood.sunColor.g * 0.88 + 0.1,
        mood.sunColor.b * 0.85 + 0.1
      );
      interiorSunLight.intensity = 0.18;
      hemiLight.intensity = 0.12;
      if (activeEnvId) {
        scene.environmentIntensity = Math.min(0.32, MOOD_PRESETS[activeEnvId].envIntensity * 0.4) * envIntensityScale;
      }
      renderer.toneMappingExposure =
        (activeQuality.tier !== 'low'
          ? Math.max(1.08, Math.min(1.15, mood.exposure * 1.06))
          : Math.max(1.0, Math.min(1.12, mood.exposure * 1.02))) *
        exposureScale *
        activeQuality.exposureBoost;
      if (enableBloom && composerHandle && activeQuality.useBloom) {
        composerHandle.bloomPass.strength = 0.22;
      }
      return;
    }

    fog.color.setRGB(mood.fogColor.r, mood.fogColor.g, mood.fogColor.b);
    fog.density = mood.fogDensity * fogScale;
    scene.background = fog.color;

    const sx = mood.sunDir[0] * 32;
    const sy = Math.max(8, mood.sunDir[1] * 36);
    const sz = mood.sunDir[2] * 32;
    sunLight.position.set(sx, sy, sz);
    sunLight.color.setRGB(mood.sunColor.r, mood.sunColor.g, mood.sunColor.b);
    sunLight.intensity = hdriActive ? mood.sunIntensity * 1.18 : mood.sunIntensity;

    hemiLight.color.setRGB(mood.hemiSky.r, mood.hemiSky.g, mood.hemiSky.b);
    hemiLight.groundColor.setRGB(mood.hemiGround.r, mood.hemiGround.g, mood.hemiGround.b);
    hemiLight.intensity = hdriActive ? mood.hemiIntensity * 0.34 : mood.hemiIntensity;

    if (activeEnvId) {
      scene.environmentIntensity = MOOD_PRESETS[activeEnvId].envIntensity * envIntensityScale;
    }

    renderer.toneMappingExposure =
      (activeQuality.tier !== 'low'
        ? Math.max(1.08, Math.min(1.15, mood.exposure * 1.06))
        : Math.max(1.0, Math.min(1.12, mood.exposure * 1.02))) *
      exposureScale *
      activeQuality.exposureBoost;
    if (enableBloom && composerHandle && activeQuality.useBloom) {
      composerHandle.bloomPass.strength = 0.22;
    }

    const sunKey = `${sx.toFixed(1)},${sy.toFixed(1)},${sz.toFixed(1)}`;
    if (!lastSunKey) lastSunKey = sunKey;
  };

  const resize = (w: number, h: number) => {
    const safeW = Math.max(1, w);
    const safeH = Math.max(1, h);
    camera.aspect = safeW / safeH;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, activeQuality.maxDpr));
    renderer.setSize(safeW, safeH, false);
    composerHandle?.resize(safeW, safeH);
  };

  let lastSceneDrawCalls = 0;
  let lastSceneTriangles = 0;
  let frameMaxCalls = 0;
  let frameMaxTriangles = 0;

  // Track peak draw calls & triangles across scene renders (ignoring fullscreen post passes).
  const origRender = renderer.render.bind(renderer);
  renderer.render = ((s, c) => {
    origRender(s, c);
    if (s === scene) {
      if (renderer.info.render.triangles > frameMaxTriangles) {
        frameMaxTriangles = renderer.info.render.triangles;
        frameMaxCalls = renderer.info.render.calls;
      }
    }
  }) as typeof renderer.render;

  const render = (dt = 0.016) => {
    frameMaxCalls = 0;
    frameMaxTriangles = 0;
    if (activeQuality.useComposer && composerHandle) {
      composerHandle.render(dt);
    } else {
      origRender(scene, camera);
      frameMaxCalls = renderer.info.render.calls;
      frameMaxTriangles = renderer.info.render.triangles;
    }
    if (frameMaxTriangles > 0) {
      lastSceneDrawCalls = frameMaxCalls;
      lastSceneTriangles = frameMaxTriangles;
    }
  };

  const precompile = async (
    root: Object3D,
    targetScene: Scene = scene,
    usesComposer = activeQuality.useComposer,
    zoneOverride?: 'exterior' | 'interior',
    onSlice?: (done: number, total: number) => void,
    options?: {
      sliceSize?: number;
      beforeSlice?: () => void;
      afterSlice?: () => void;
    }
  ): Promise<void> => {
    let scratchRt: WebGLRenderTarget | null = null;
    const prevRt = renderer.getRenderTarget();
    const prevSunVis = sunLight.visible;
    const prevIntVis = interiorSunLight.visible;
    const prevZone = activeZone;
    const hiddenLightsForCompile: Array<{ obj: Object3D; prevMask: number }> = [];
    const isEffectivelyVisible = (obj: Object3D): boolean => {
      let cur: Object3D | null = obj;
      while (cur) {
        if (!cur.visible) return false;
        cur = cur.parent;
      }
      return true;
    };
    const hideInactiveLights = () => {
      if (hiddenLightsForCompile.length > 0) return;
      // Three.js WebGLRenderer.compile() ignores light.visible & parent.visible when collecting lights,
      // compiling every shader with ALL scene lights unless excluded via camera layers (layer 31 != layer 0).
      targetScene.traverse((obj) => {
        if (!(obj as { isLight?: boolean }).isLight) return;
        if (!isEffectivelyVisible(obj)) {
          hiddenLightsForCompile.push({ obj, prevMask: obj.layers.mask });
          obj.layers.set(31);
        }
      });
    };
    const restoreInactiveLights = () => {
      for (const entry of hiddenLightsForCompile) {
        entry.obj.layers.mask = entry.prevMask;
      }
      hiddenLightsForCompile.length = 0;
    };
    const applyZoneLights = () => {
      if (zoneOverride) {
        sunLight.visible = zoneOverride === 'exterior';
        interiorSunLight.visible = zoneOverride === 'interior';
        interiorSunLight.castShadow = false;
      }
      hideInactiveLights();
    };
    const restoreZoneLights = () => {
      restoreInactiveLights();
      if (!zoneOverride) return;
      sunLight.visible = prevSunVis;
      interiorSunLight.visible = prevIntVis;
      activeZone = prevZone;
    };
    const yieldFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
    try {
      if (usesComposer) {
        // samples is excluded from Three.js program cache keys, so 0 avoids a needless 4x MSAA buffer on 1x1 precompile.
        scratchRt = new WebGLRenderTarget(1, 1, {
          type: HalfFloatType,
          samples: 0,
        });
      }
      // Collect one representative object per unique material so shader compiles trickle across rAF ticks
      // instead of blocking the preloader thread for several seconds in one compile() burst.
      const seenMatKeys = new Set<string>();
      const targets: Object3D[] = [];
      root.traverse((obj) => {
        const anyObj = obj as {
          isMesh?: boolean;
          isPoints?: boolean;
          isLine?: boolean;
          isSprite?: boolean;
          isInstancedMesh?: boolean;
          material?: unknown;
        };
        if (!(anyObj.isMesh || anyObj.isPoints || anyObj.isLine || anyObj.isSprite) || !anyObj.material) return;
        const mats = Array.isArray(anyObj.material) ? anyObj.material : [anyObj.material];
        const instTag = anyObj.isInstancedMesh ? '1' : '0';
        let hasNew = false;
        for (const m of mats) {
          if (m && typeof m === 'object') {
            const key = `${(m as { uuid?: string }).uuid ?? ''}:${instTag}`;
            if (!seenMatKeys.has(key)) {
              seenMatKeys.add(key);
              hasNew = true;
            }
          }
        }
        if (hasNew) targets.push(obj);
      });

      const compiledMaterials = new Set<object>();
      const SLICE_SIZE = Math.max(1, options?.sliceSize ?? 2);
      for (let i = 0; i < targets.length; i += SLICE_SIZE) {
        await yieldFrame();
        options?.beforeSlice?.();
        if (scratchRt) renderer.setRenderTarget(scratchRt);
        applyZoneLights();
        const end = Math.min(targets.length, i + SLICE_SIZE);
        for (let j = i; j < end; j++) {
          const batch = renderer.compile(targets[j]!, camera, targetScene);
          batch.forEach((m) => compiledMaterials.add(m));
        }
        restoreZoneLights();
        renderer.setRenderTarget(prevRt ?? null);
        options?.afterSlice?.();
        onSlice?.(end, targets.length);
      }

      const ext = renderer.extensions.get('KHR_parallel_shader_compile');
      const props = renderer.properties;
      await new Promise<void>((resolve) => {
        const poll = () => {
          let pending = false;
          compiledMaterials.forEach((mat) => {
            const p = props.get(mat) as { currentProgram?: { isReady?: () => boolean } } | undefined;
            if (!p?.currentProgram || typeof p.currentProgram.isReady !== 'function') {
              // Material program was evicted/recompiled or not yet attached — drop safely instead of throwing.
              compiledMaterials.delete(mat);
              return;
            }
            if (p.currentProgram.isReady()) {
              compiledMaterials.delete(mat);
            } else {
              pending = true;
            }
          });
          if (!pending || compiledMaterials.size === 0) {
            resolve();
            return;
          }
          window.setTimeout(poll, 10);
        };
        if (ext !== null) poll();
        else window.setTimeout(poll, 10);
      });
    } catch {
      restoreZoneLights();
      renderer.setRenderTarget(prevRt ?? null);
    } finally {
      scratchRt?.dispose();
    }
  };

  /** Single off-screen pass used by warmUp() so newly shown groups upload VBOs/textures with zero flash. */
  const renderOffscreen = (w = 128, h = 128) => {
    const rt = new WebGLRenderTarget(Math.max(1, w), Math.max(1, h), {
      type: HalfFloatType,
      samples: 0,
    });
    const prevRt = renderer.getRenderTarget();
    try {
      renderer.setRenderTarget(rt);
      origRender(scene, camera);
    } finally {
      renderer.setRenderTarget(prevRt ?? null);
      rt.dispose();
    }
  };

  const getStats = (): RenderStats => ({
    drawCalls: lastSceneDrawCalls,
    triangles: lastSceneTriangles,
    geometries: renderer.info.memory.geometries,
    textures: renderer.info.memory.textures,
  });

  const dispose = () => {
    renderer.render = origRender;
    composerHandle?.dispose();
    for (const rt of envRenderTargets.values()) rt.dispose();
    envRenderTargets.clear();
    renderer.dispose();
  };

  return {
    renderer,
    scene,
    camera,
    loadEnvironmentHDRIs,
    loadRemainingEnvironmentHDRIs,
    setEnvironmentPreset,
    setExposureScale,
    setZone,
    setQuality,
    bakeZoneShadows,
    requestShadowUpdate,
    applyMood,
    precompile,
    renderOffscreen,
    resize,
    render,
    getStats,
    dispose,
  };
}
