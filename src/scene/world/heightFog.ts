import { Material } from 'three';

const PATCHED_MATERIALS = new WeakSet<Material>();

/**
 * Patches a Three.js PBR material with height-based exponential valley fog (`onBeforeCompile`).
 * Safely chains onto any existing `onBeforeCompile` hook (e.g. terrain trail blending or wind sway)
 * and handles both regular Meshes and InstancedMeshes (`USE_INSTANCING`).
 */
export function applyHeightFog(material: Material, fogHeight = 9.5): void {
  if (PATCHED_MATERIALS.has(material)) return;
  PATCHED_MATERIALS.add(material);

  const prevCompile = material.onBeforeCompile;
  const prevCacheKey = material.customProgramCacheKey?.bind(material);
  const hadCustomCompile = prevCompile && prevCompile !== Material.prototype.onBeforeCompile;

  material.customProgramCacheKey = () => {
    const base = prevCacheKey ? prevCacheKey() : '';
    const safeBase = base || (hadCustomCompile ? material.uuid : material.type);
    return `${safeBase}-hfog-${fogHeight.toFixed(1)}`;
  };

  material.onBeforeCompile = (shader, renderer) => {
    prevCompile?.call(material, shader, renderer);
    shader.uniforms.uFogHeight = { value: fogHeight };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vHfWorldPos;'
      )
      .replace(
        '#include <project_vertex>',
        /* glsl */ `
        #include <project_vertex>
        vec4 hfLocalPos = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          hfLocalPos = instanceMatrix * hfLocalPos;
        #endif
        vHfWorldPos = (modelMatrix * hfLocalPos).xyz;
        `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform float uFogHeight;\nvarying vec3 vHfWorldPos;'
      )
      .replace(
        '#include <fog_fragment>',
        /* glsl */ `
        #ifdef USE_FOG
          #ifdef FOG_EXP2
            float hfDistFog = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
          #else
            float hfDistFog = smoothstep(fogNear, fogFar, vFogDepth);
          #endif
          float hfHeightFog = 1.0 - smoothstep(0.0, uFogHeight, vHfWorldPos.y);
          // Blend baseline aerial-perspective distance fog (0.72) with denser low valley mist (1.0)
          // so high distant hillsides & pine crowns never pop darkly above the valley fog band (07c fix!)
          float hfCombined = clamp(hfDistFog * mix(0.72, 1.0, hfHeightFog), 0.0, 1.0);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, hfCombined);
        #endif
        `
      );
  };

  material.needsUpdate = true;
}
