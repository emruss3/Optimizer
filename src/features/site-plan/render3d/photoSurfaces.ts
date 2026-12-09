import type * as THREE from 'three';

/** Small, world-stable variation over the photographed materials. Coordinates
 * are in metres so the effect is continuous across street, apron and lawn pieces. */
const GROUND_LOOK = {
  grass: { tileBlend: 0.84, variation: 0.08, tone: [0.93, 1.0, 0.89] },
  asphalt: { tileBlend: 0.45, variation: 0.15, tone: [1.01, 1.00, 0.98] },
  'fresh-asphalt': { tileBlend: 0.57, variation: 0.17, tone: [1.01, 0.99, 0.96] },
  concrete: { tileBlend: 0.23, variation: 0.075, tone: [1.02, 1.00, 0.96] },
  // The photographed ground can blend two samples. A laid paver joint
  // cannot: keep the original joints and vary only the broad mineral tone.
  'pool-deck': { tileBlend: 0, variation: 0.085, tone: [1.01, 1.00, 0.98] },
} as const;

export type PhotoGround = keyof typeof GROUND_LOOK;

export function groundPhotoFinish(material: THREE.MeshStandardMaterial, kind: PhotoGround, light = false): void {
  const { tileBlend, variation, tone } = GROUND_LOOK[kind];
  material.customProgramCacheKey = () => 'pp-photo-ground-v7-' + kind + (light ? '-light' : '');
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 ppGround;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        ppGround = (modelMatrix * vec4(transformed, 1.0)).xz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 ppGround;
        ${kind === 'grass' ? '#ifdef USE_MAP\nuniform mat3 mapTransform;\n#endif' : ''}
        float ppHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float ppField(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f*f*(3.0-2.0*f);
          return mix(mix(ppHash(i), ppHash(i+vec2(1,0)), f.x),
                     mix(ppHash(i+vec2(0,1)), ppHash(i+1.0), f.x), f.y);
        }`)
      .replace('#include <map_fragment>', `
        #ifdef USE_MAP
          vec2 p = ${kind === 'grass' ? 'ppGround * vec2(mapTransform[0][0], mapTransform[1][1])' : 'vMapUv'};
          ${light ? `
            vec4 shown = texture2D(map, p);
            float field = ppField(ppGround * 0.18) - 0.5;
            diffuseColor *= vec4(shown.rgb * (1.0 + field * ${(variation * 2).toFixed(3)})
              * vec3(${tone.map(v => v.toFixed(3)).join(', ')}), shown.a);
          ` : `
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
            // Keep the new short blade texture visible under muted, irregular
            // patches of growth and dry thatch, without a repeating tile seam.
            base = mix(vec3(0.49), base, 0.88);
            float growth = 0.62 * ppField(patchPoint * 0.27 + 22.4)
                           + 0.38 * ppField(ppGround * 1.65 + 8.1);
            float thatch = smoothstep(0.25, 0.72, growth);
            balance *= mix(vec3(0.81, 0.90, 0.76), vec3(1.12, 1.08, 0.94), thatch);
            float turfFade = 1.0 - smoothstep(0.014, 0.050, length(fwidth(ppGround)));
            float blades = ppField(ppGround * 44.0) - 0.5;
            brightness *= 1.0 + turfFade * blades * 0.26;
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
          `}
        #endif`);
  };
}
