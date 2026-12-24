import {
  ACESFilmicToneMapping,
  DirectionalLight,
  EquirectangularReflectionMapping,
  FogExp2,
  HemisphereLight,
  PCFSoftShadowMap,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  SRGBColorSpace,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import type { MoodState } from './mood.ts';
import {
  createCinematicComposer,
  type CinematicComposerHandle,
} from './post/cinematicComposer.ts';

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
  loadEnvironmentHDRI: (url?: string) => Promise<boolean>;
  requestShadowUpdate: () => void;
  applyMood: (mood: MoodState, fogScale: number) => void;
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
  enableBloom: boolean
): SceneRenderer {
  const width = Math.max(1, window.innerWidth);
  const height = Math.max(1, window.innerHeight);

  const renderer = new WebGLRenderer({
    canvas,
    // EffectComposer + N8AOPass renders into an offscreen target cleanly at 1080p.
    antialias: false,
    powerPreference: 'high-performance',
    stencil: false,
  });
  const MAX_PIXEL_RATIO = 1.25;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO));
  renderer.setSize(width, height, false);
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.04;
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFSoftShadowMap;
  // Static golden-hour clearing: bake shadows once after assets load instead of every frame.
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;

  const scene = new Scene();
  const fog = new FogExp2(0x8d7f74, 0.0132);
  scene.fog = fog;

  const camera = new PerspectiveCamera(46, width / height, 0.15, 220);

  // Single golden-hour directional sun with crisp 2048x2048 PCFSoft shadows covering the clearing.
  const sunLight = new DirectionalLight(0xffb46a, 2.8);
  sunLight.position.set(22, 11.5, -22);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 2;
  sunLight.shadow.camera.far = 92;
  sunLight.shadow.camera.left = -28;
  sunLight.shadow.camera.right = 28;
  sunLight.shadow.camera.top = 24;
  sunLight.shadow.camera.bottom = -20;
  sunLight.shadow.bias = -0.0004;
  sunLight.shadow.normalBias = 0.032;
  scene.add(sunLight);

  // Soft ambient bounce before HDRI finishes loading (toned down once IBL attaches).
  const hemiLight = new HemisphereLight(0xc8ad94, 0x2d241d, 0.68);
  scene.add(hemiLight);

  let envRenderTarget: WebGLRenderTarget | null = null;
  let hdriActive = false;

  const composerHandle: CinematicComposerHandle = createCinematicComposer(
    renderer,
    scene,
    camera,
    width,
    height,
    {
      qualityMode: 'Low',
      aoSamples: 8,
      denoiseSamples: 4,
      denoiseRadius: 12,
      halfRes: true,
      transparencyAware: false,
      gammaCorrection: false,
      aoRadius: 1.5,
      distanceFalloff: 1.15,
      aoIntensity: 1.75,
      bloomThreshold: 0.96,
      bloomStrength: enableBloom ? 0.22 : 0.0,
      bloomRadius: 0.42,
      bloomResolutionScale: 0.5,
    }
  );

  const loadEnvironmentHDRI = async (url = './env/sunset_forest_2k.hdr'): Promise<boolean> => {
    const pmrem = new PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();

    try {
      const rgbeLoader = new RGBELoader();
      const hdrTexture = await rgbeLoader.loadAsync(url);
      hdrTexture.mapping = EquirectangularReflectionMapping;

      const nextTarget = pmrem.fromEquirectangular(hdrTexture);
      hdrTexture.dispose();

      if (envRenderTarget) envRenderTarget.dispose();
      envRenderTarget = nextTarget;
      scene.environment = envRenderTarget.texture;
      scene.environmentIntensity = 0.88;
      // Rotate sunset_forest HDRI so its brightest warm disc sits right-rear (+X, -Z), matching sunDir.
      scene.environmentRotation.set(0, -0.78, 0);
      hdriActive = true;
      hemiLight.intensity = 0.26;
      return true;
    } catch (err) {
      console.warn('[renderer] Failed to load HDRI environment; keeping hemisphere fallback.', err);
      hdriActive = false;
      return false;
    } finally {
      pmrem.dispose();
    }
  };

  let lastSunKey = '';

  const requestShadowUpdate = () => {
    renderer.shadowMap.needsUpdate = true;
  };

  const applyMood = (mood: MoodState, fogScale: number) => {
    fog.color.setRGB(mood.fogColor.r, mood.fogColor.g, mood.fogColor.b);
    fog.density = mood.fogDensity * fogScale;
    scene.background = fog.color;

    const sx = mood.sunDir[0] * 32;
    const sy = Math.max(8, mood.sunDir[1] * 36);
    const sz = mood.sunDir[2] * 32;
    const sunKey = `${sx.toFixed(2)},${sy.toFixed(2)},${sz.toFixed(2)}`;
    if (lastSunKey && sunKey !== lastSunKey) {
      renderer.shadowMap.needsUpdate = true;
    }
    lastSunKey = sunKey;

    sunLight.position.set(sx, sy, sz);
    sunLight.color.setRGB(mood.sunColor.r, mood.sunColor.g, mood.sunColor.b);
    sunLight.intensity = hdriActive ? mood.sunIntensity * 1.18 : mood.sunIntensity;

    hemiLight.color.setRGB(mood.hemiSky.r, mood.hemiSky.g, mood.hemiSky.b);
    hemiLight.groundColor.setRGB(mood.hemiGround.r, mood.hemiGround.g, mood.hemiGround.b);
    hemiLight.intensity = hdriActive ? mood.hemiIntensity * 0.34 : mood.hemiIntensity;

    renderer.toneMappingExposure = mood.exposure;
    if (enableBloom) {
      composerHandle.bloomPass.strength = 0.18 + mood.lanternIntensity * 0.04;
    }
  };

  const resize = (w: number, h: number) => {
    const safeW = Math.max(1, w);
    const safeH = Math.max(1, h);
    camera.aspect = safeW / safeH;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO));
    renderer.setSize(safeW, safeH, false);
    composerHandle.resize(safeW, safeH);
  };

  let lastSceneDrawCalls = 0;
  let lastSceneTriangles = 0;
  let frameMaxCalls = 0;
  let frameMaxTriangles = 0;

  // Track peak draw calls & triangles across N8AOPass scene renders (ignoring transparency/fullscreen passes).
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
    composerHandle.render(dt);
    if (frameMaxTriangles > 0) {
      lastSceneDrawCalls = frameMaxCalls;
      lastSceneTriangles = frameMaxTriangles;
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
    composerHandle.dispose();
    envRenderTarget?.dispose();
    renderer.dispose();
  };

  return {
    renderer,
    scene,
    camera,
    loadEnvironmentHDRI,
    requestShadowUpdate,
    applyMood,
    resize,
    render,
    getStats,
    dispose,
  };
}
