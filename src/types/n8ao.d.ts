declare module 'n8ao' {
  import type * as THREE from 'three';
  import type { Pass } from 'three/examples/jsm/postprocessing/Pass.js';

  export interface N8AOConfiguration {
    aoRadius: number;
    distanceFalloff: number;
    intensity: number;
    aoSamples: number;
    denoiseSamples: number;
    denoiseRadius: number;
    halfRes: boolean;
    gammaCorrection: boolean;
    screenSpaceRadius: boolean;
    color: THREE.Color;
    [key: string]: unknown;
  }

  export type N8AOQualityMode = 'Performance' | 'Low' | 'Medium' | 'High' | 'Ultra';

  export class N8AOPass extends Pass {
    constructor(
      scene: THREE.Scene,
      camera: THREE.Camera,
      width?: number,
      height?: number,
    );
    configuration: N8AOConfiguration;
    setQualityMode(mode: N8AOQualityMode): void;
    setDisplayMode(mode: string): void;
    setSize(width: number, height: number): void;
    dispose(): void;
  }
}
