import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { N8AOPass, type N8AOQualityMode } from 'n8ao';

export interface CinematicComposerConfig {
  qualityMode: N8AOQualityMode;
  aoSamples: number;
  denoiseSamples: number;
  denoiseRadius: number;
  halfRes: boolean;
  transparencyAware: boolean;
  gammaCorrection: boolean;
  aoRadius: number;
  distanceFalloff: number;
  aoIntensity: number;
  bloomThreshold: number;
  bloomStrength: number;
  bloomRadius: number;
  bloomResolutionScale: number;
}

export const DEFAULT_CINEMATIC_CONFIG: CinematicComposerConfig = {
  qualityMode: 'Medium',
  aoSamples: 16,
  denoiseSamples: 8,
  denoiseRadius: 12,
  // Half-res N8AO paired with increased denoiseSamples/radius keeps borders crisp without fizz at 60-120 FPS.
  halfRes: true,
  // Disabled so N8AOPass skips extra full-scene transparent passes over god rays, mist, and smoke.
  transparencyAware: false,
  // Disabled on N8AOPass so OutputPass handles ACES Filmic + sRGB conversion once.
  gammaCorrection: false,
  aoRadius: 1.5,
  distanceFalloff: 1.0,
  aoIntensity: 1.65,
  // Cozy warm multi-mip bloom (UnrealBloomPass 5-mip separable Gaussian) for flames, sconces, brass & fireflies.
  bloomThreshold: 0.85,
  bloomStrength: 0.48,
  bloomRadius: 0.52,
  // Half-res bloom preserves soft golden halo at ~75% lower GPU cost.
  bloomResolutionScale: 0.5,
};

export interface CinematicComposerHandle {
  composer: EffectComposer;
  renderPass: RenderPass;
  n8aoPass: N8AOPass;
  bloomPass: UnrealBloomPass;
  outputPass: OutputPass;
  setN8aoEnabled: (enabled: boolean) => void;
  setBloomEnabled: (enabled: boolean) => void;
  render: (delta?: number) => void;
  resize: (width: number, height: number) => void;
  dispose: () => void;
}

export function createCinematicComposer(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  width: number,
  height: number,
  overrides: Partial<CinematicComposerConfig> = {},
): CinematicComposerHandle {
  const cfg: CinematicComposerConfig = {
    ...DEFAULT_CINEMATIC_CONFIG,
    ...overrides,
  };

  // WebGL2 MSAA render target (multisampling: 4) keeps frame edges, papers & silhouettes crisp without crawl.
  const composerTarget = new THREE.WebGLRenderTarget(
    Math.max(1, width),
    Math.max(1, height),
    {
      type: THREE.HalfFloatType,
      samples: renderer.capabilities.isWebGL2 ? 4 : 0,
    },
  );
  const composer = new EffectComposer(renderer, composerTarget);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(width, height);

  // Fallback plain RenderPass used cleanly when N8AOPass is bypassed in Balanced tier.
  const renderPass = new RenderPass(scene, camera);
  renderPass.enabled = false;
  composer.addPass(renderPass);

  // Replace RenderPass with N8AOPass for contact shadows + scene render in one pass on High tier.
  const n8aoPass = new N8AOPass(scene, camera, width, height);
  n8aoPass.setQualityMode(cfg.qualityMode);
  n8aoPass.configuration.aoSamples = cfg.aoSamples;
  n8aoPass.configuration.denoiseSamples = cfg.denoiseSamples;
  n8aoPass.configuration.denoiseRadius = cfg.denoiseRadius;
  n8aoPass.configuration.halfRes = cfg.halfRes;
  n8aoPass.configuration.transparencyAware = cfg.transparencyAware;
  n8aoPass.configuration.gammaCorrection = cfg.gammaCorrection;
  n8aoPass.configuration.aoRadius = cfg.aoRadius;
  n8aoPass.configuration.distanceFalloff = cfg.distanceFalloff;
  n8aoPass.configuration.intensity = cfg.aoIntensity;
  composer.addPass(n8aoPass);

  const bloomWidth = Math.max(1, Math.floor(width * cfg.bloomResolutionScale));
  const bloomHeight = Math.max(1, Math.floor(height * cfg.bloomResolutionScale));
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(bloomWidth, bloomHeight),
    cfg.bloomStrength,
    cfg.bloomRadius,
    cfg.bloomThreshold,
  );
  composer.addPass(bloomPass);

  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  const setN8aoEnabled = (enabled: boolean) => {
    n8aoPass.enabled = enabled;
    renderPass.enabled = !enabled;
  };

  const setBloomEnabled = (enabled: boolean) => {
    bloomPass.enabled = enabled;
  };

  const render = (delta?: number) => {
    composer.render(delta);
  };

  const resize = (nextWidth: number, nextHeight: number) => {
    const safeW = Math.max(1, nextWidth);
    const safeH = Math.max(1, nextHeight);
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(safeW, safeH);
    n8aoPass.setSize(safeW, safeH);
    const bw = Math.max(1, Math.floor(safeW * cfg.bloomResolutionScale));
    const bh = Math.max(1, Math.floor(safeH * cfg.bloomResolutionScale));
    // setSize rebuilds all 5 internal mip targets (resolution.set alone does not).
    bloomPass.setSize(bw, bh);
  };

  const dispose = () => {
    n8aoPass.dispose();
    bloomPass.dispose();
    outputPass.dispose();
    composer.dispose();
  };

  return {
    composer,
    renderPass,
    n8aoPass,
    bloomPass,
    outputPass,
    setN8aoEnabled,
    setBloomEnabled,
    render,
    resize,
    dispose,
  };
}
