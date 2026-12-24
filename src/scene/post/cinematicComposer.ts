import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { N8AOPass, type N8AOQualityMode } from 'n8ao';

export interface CinematicComposerConfig {
  qualityMode: N8AOQualityMode;
  gammaCorrection: boolean;
  aoRadius: number;
  distanceFalloff: number;
  aoIntensity: number;
  bloomThreshold: number;
  bloomStrength: number;
  bloomRadius: number;
}

export const DEFAULT_CINEMATIC_CONFIG: CinematicComposerConfig = {
  qualityMode: 'Medium',
  // Disabled on N8AOPass so OutputPass handles ACES Filmic + sRGB conversion once.
  gammaCorrection: false,
  aoRadius: 1.6,
  distanceFalloff: 1.15,
  aoIntensity: 1.9,
  // Restrained HDR bloom so only sunlit highlights, windows, and the porch lantern glow.
  bloomThreshold: 0.96,
  bloomStrength: 0.24,
  bloomRadius: 0.42,
};

export interface CinematicComposerHandle {
  composer: EffectComposer;
  n8aoPass: N8AOPass;
  bloomPass: UnrealBloomPass;
  outputPass: OutputPass;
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

  const composer = new EffectComposer(renderer);
  composer.setSize(width, height);
  composer.setPixelRatio(renderer.getPixelRatio());

  // Replace RenderPass with N8AOPass for contact shadows + scene render in one pass.
  const n8aoPass = new N8AOPass(scene, camera, width, height);
  n8aoPass.setQualityMode(cfg.qualityMode);
  n8aoPass.configuration.gammaCorrection = cfg.gammaCorrection;
  n8aoPass.configuration.aoRadius = cfg.aoRadius;
  n8aoPass.configuration.distanceFalloff = cfg.distanceFalloff;
  n8aoPass.configuration.intensity = cfg.aoIntensity;
  composer.addPass(n8aoPass);

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(width, height),
    cfg.bloomStrength,
    cfg.bloomRadius,
    cfg.bloomThreshold,
  );
  composer.addPass(bloomPass);

  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  const render = (delta?: number) => {
    composer.render(delta);
  };

  const resize = (nextWidth: number, nextHeight: number) => {
    composer.setSize(nextWidth, nextHeight);
    n8aoPass.setSize(nextWidth, nextHeight);
    bloomPass.resolution.set(nextWidth, nextHeight);
  };

  const dispose = () => {
    n8aoPass.dispose();
    bloomPass.dispose();
    outputPass.dispose();
    composer.dispose();
  };

  return {
    composer,
    n8aoPass,
    bloomPass,
    outputPass,
    render,
    resize,
    dispose,
  };
}
