import type * as THREE from 'three';

/** Small, world-stable variation over the photographed materials. Coordinates
 * are in metres so the effect is continuous across street, apron and lawn pieces. */
const GROUND_LOOK = {
  grass: { tileBlend: 0.75, variation: 0.18, tone: [0.83, 0.97, 0.76] },
  asphalt: { tileBlend: 0.45, variation: 0.15, tone: [1.01, 1.00, 0.98] },
  'fresh-asphalt': { tileBlend: 0.57, variation: 0.17, tone: [1.01, 0.99, 0.96] },
  concrete: { tileBlend: 0.23, variation: 0.075, tone: [1.02, 1.00, 0.96] },
  // The photographed ground can blend two samples. A laid paver joint
  // cannot: keep the original joints and vary only the broad mineral tone.
  'pool-deck': { tileBlend: 0, variation: 0.085, tone: [1.01, 1.00, 0.98] },
} as const;

export type PhotoGround = keyof typeof GROUND_LOOK;

export function groundPhotoFinish(material: THREE.MeshStandardMaterial, kind: PhotoGround): void {
  const { tileBlend, variation, tone } = GROUND_LOOK[kind];
  material.customProgramCacheKey = () => 'pp-photo-ground-v4-' + kind;
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 ppGround;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        ppGround = (modelMatrix * vec4(transformed, 1.0)).xz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 ppGround;
        float ppHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float ppField(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f*f*(3.0-2.0*f);
          return mix(mix(ppHash(i), ppHash(i+vec2(1,0)), f.x),
                     mix(ppHash(i+vec2(0,1)), ppHash(i+1.0), f.x), f.y);
        }`)
      .replace('#include <map_fragment>', `
        #ifdef USE_MAP
          vec2 p = vMapUv;
          vec2 drift = vec2(ppField(ppGround * 0.075 + 48.3), ppField(ppGround * 0.075 - 16.1));
          vec2 patchPoint = ppGround + 3.4 * (drift - 0.5);
          float coarse = ppField(patchPoint * 0.19);
          float wear = mix(coarse, ppField(patchPoint * 0.68 + vec2(9.2, 3.7)), 0.37);
          vec2 q = mat2(0.86, -0.51, 0.51, 0.86) * p * 1.43 + vec2(0.41, 0.22);
          vec4 primary = texture2D(map, p);
          vec3 secondaryColor = texture2D(map, q).rgb;
          vec3 base = mix(primary.rgb, secondaryColor, ${tileBlend.toFixed(3)} * smoothstep(0.13, 0.84, wear));
          float brightness = 1.0 + (wear - 0.5) * ${(variation * 2).toFixed(3)};
          vec3 balance = vec3(${tone.map(v => v.toFixed(3)).join(', ')});
          ${kind === 'grass' ? `
            // A lawn is a mixture of fresh blades and shorter, dry thatch.
            float dry = smoothstep(0.29, 0.76, ppField(patchPoint * 0.095 + 22.4) * 0.74 + ppField(patchPoint * 1.7) * 0.26);
            balance *= mix(vec3(0.88, 1.025, 0.83), vec3(1.13, 0.97, 0.77), dry);
            brightness *= mix(0.92, 1.05, dry);
            float thatch = ppField(ppGround * 4.7 + 18.7);
            brightness *= 1.0 - 0.12 * dry * smoothstep(0.38, 0.73, thatch);
            float tufts = ppField(ppGround * 29.0);
            float turfFade = 1.0 - smoothstep(0.012, 0.051, length(fwidth(ppGround)));
            brightness *= 1.0 + turfFade * (tufts - 0.5) * 0.35;
          ` : kind === 'asphalt' || kind === 'fresh-asphalt' ? `
            // Binder and coarse stone show at different scales. Fade the
            // grain before it crosses the pixel footprint at low angles.
            float stone = ppField(ppGround * 66.0 + vec2(4.4, 11.0));
            float coarseEdge = ppField(ppGround * 13.0);
            float grain = smoothstep(0.43, 0.83, stone * 0.78 + coarseEdge * 0.22);
            float grainFade = 1.0 - smoothstep(0.007, 0.033, length(fwidth(ppGround)));
            brightness *= mix(0.86, 1.12, smoothstep(0.26, 0.77, ppField(patchPoint * 0.38 + 1.3)));
            brightness *= 1.0 + grainFade * (grain - 0.36) * 0.54;
          ` : ''}
          diffuseColor *= vec4(base * brightness * balance, primary.a);
        #endif`);
  };
}
