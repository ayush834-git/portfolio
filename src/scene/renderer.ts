import {
  ACESFilmicToneMapping,
  DirectionalLight,
  FogExp2,
  HemisphereLight,
  PCFSoftShadowMap,
  PerspectiveCamera,
  Scene,
  Vector2,
  WebGLRenderer,
} from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { MoodState } from './mood.ts';

export interface SceneRenderer {
  renderer: WebGLRenderer;
  scene: Scene;
  camera: PerspectiveCamera;
  applyMood: (mood: MoodState, fogScale: number) => void;
  resize: (width: number, height: number) => void;
  render: () => void;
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
  const width = window.innerWidth;
  const height = window.innerHeight;

  const renderer = new WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
    stencil: false,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(width, height, false);
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFSoftShadowMap;

  const scene = new Scene();
  const fog = new FogExp2(0xc0cbd0, 0.02);
  scene.fog = fog;

  const camera = new PerspectiveCamera(46, width / Math.max(1, height), 0.15, 220);

  // Sun / Moon directional key light with tight crisp shadow frustum around cabin & clearing
  const sunLight = new DirectionalLight(0xf5e5c8, 1.5);
  sunLight.position.set(-18, 16, -24);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 2;
  sunLight.shadow.camera.far = 96;
  sunLight.shadow.camera.left = -34;
  sunLight.shadow.camera.right = 34;
  sunLight.shadow.camera.top = 30;
  sunLight.shadow.camera.bottom = -28;
  sunLight.shadow.bias = -0.0004;
  sunLight.shadow.normalBias = 0.04;
  scene.add(sunLight);

  const hemiLight = new HemisphereLight(0xbfd0da, 0x3c463d, 1.0);
  scene.add(hemiLight);

  // High-threshold subtle bloom so ONLY porch lantern, ajar door wedge, windows & fireflies glow!
  let composer: EffectComposer | null = null;
  let bloomPass: UnrealBloomPass | null = null;

  if (enableBloom) {
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    bloomPass = new UnrealBloomPass(new Vector2(width, height), 0.24, 0.44, 0.91);
    composer.addPass(bloomPass);
    composer.addPass(new OutputPass());
  }

  const applyMood = (mood: MoodState, fogScale: number) => {
    fog.color.setRGB(mood.fogColor.r, mood.fogColor.g, mood.fogColor.b);
    fog.density = mood.fogDensity * fogScale;
    scene.background = fog.color;

    sunLight.position.set(mood.sunDir[0] * 32, Math.max(4, mood.sunDir[1] * 34), mood.sunDir[2] * 32);
    sunLight.color.setRGB(mood.sunColor.r, mood.sunColor.g, mood.sunColor.b);
    sunLight.intensity = mood.sunIntensity;

    hemiLight.color.setRGB(mood.hemiSky.r, mood.hemiSky.g, mood.hemiSky.b);
    hemiLight.groundColor.setRGB(mood.hemiGround.r, mood.hemiGround.g, mood.hemiGround.b);
    hemiLight.intensity = mood.hemiIntensity;

    renderer.toneMappingExposure = mood.exposure;
    if (bloomPass) {
      bloomPass.strength = 0.2 + mood.lanternIntensity * 0.055;
    }
  };

  const resize = (w: number, h: number) => {
    const safeW = Math.max(1, w);
    const safeH = Math.max(1, h);
    camera.aspect = safeW / safeH;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(safeW, safeH, false);
    if (composer) composer.setSize(safeW, safeH);
    if (bloomPass) bloomPass.setSize(safeW, safeH);
  };

  const render = () => {
    if (composer) composer.render();
    else renderer.render(scene, camera);
  };

  const dispose = () => {
    if (composer) composer.dispose();
    renderer.dispose();
  };

  return { renderer, scene, camera, applyMood, resize, render, dispose };
}
