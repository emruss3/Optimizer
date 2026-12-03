import * as THREE from 'three';

/** Basin-relative metre coordinates. A quarter-turned pool shades the same
 * way as one aligned to the map. No pool-placement data is changed. */
export function poolCoordinates(ring: number[][]) {
  const [a, b, , d] = ring;
  if (!a || !b || !d) return null;
  const [x, y] = a;
  if (x == null || y == null) return null;
  const ux = (b[0] ?? x) - x, uy = (b[1] ?? y) - y;
  const vx = (d[0] ?? x) - x, vy = (d[1] ?? y) - y;
  const w = Math.hypot(ux, uy), h = Math.hypot(vx, vy);
  if (!(w > .01 && h > .01) || ![w, h, x, y].every(Number.isFinite)) return null;
  return (px: number, py: number): [number, number, number, number] => [
    ((px - x) * ux + (py - y) * uy) / w, ((px - x) * vx + (py - y) * vy) / h, w, h,
  ];
}

export function placePoolCoordinates(geometry: THREE.BufferGeometry, ring: number[][]): void {
  const local = poolCoordinates(ring);
  const position = geometry.getAttribute('position');
  const uv = new Float32Array(4 * position.count);
  for (let i = 0; i < position.count; i++) {
    uv.set(local?.(position.getX(i), position.getY(i)) ?? [5, 5, 10, 10], i * 4);
  }
  geometry.setAttribute('poolLocal', new THREE.BufferAttribute(uv, 4));
}

/** An optical finish over the existing waterline, not a survey of the pool
 * floor. Uses the stage's sky probe, no second scene render or screen buffer. */
export function attachPoolOptics(material: THREE.MeshPhysicalMaterial): void {
  material.customProgramCacheKey = () => 'pp-pool-optical-finish-v2';
  material.onBeforeCompile = shader => {
    shader.vertexShader = 'attribute vec4 poolLocal; varying vec4 vPoolLocal;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vPoolLocal = poolLocal;');
    shader.fragmentShader = 'varying vec4 vPoolLocal;\n' + shader.fragmentShader
      .replace('#include <map_fragment>', `
        #ifdef USE_MAP
          vec2 ppOtherUV = mat2(0.78, -0.63, 0.63, 0.78) * vMapUv * 0.73 + vec2(0.31, 0.67);
          float ppPhase = dot(vPoolLocal.xy, vec2(0.91, -0.52));
          float ppMix = 0.44 + 0.22 * sin(ppPhase + sin(vPoolLocal.y * 0.48));
          vec3 ppRipples = mix(texture2D(map, vMapUv).rgb, texture2D(map, ppOtherUV).rgb, ppMix);
          // The highlights should mostly come from the light and probe, not
          // an always-on white painted web. No extra map or render pass.
          diffuseColor.rgb *= mix(vec3(0.72), ppRipples, 0.60);
        #endif
      `)
      .replace('#include <opaque_fragment>', `
      vec2 ppPoolXY = vPoolLocal.xy;
      vec2 ppEdges = min(ppPoolXY, vPoolLocal.zw - ppPoolXY);
      float ppFromWall = max(0.0, min(ppEdges.x, ppEdges.y));
      float ppNearWall = 1.0 - smoothstep(0.05, 0.95, ppFromWall);
      // Less dye in the optical path close to the lining. Preserve shadows
      // from the real scene, rather than tinting the whole basin uniformly.
      vec3 ppWater = outgoingLight * mix(vec3(0.68, 0.88, 0.92), vec3(1.28, 1.15, 1.02), ppNearWall);
      float ppAngle = saturate(dot(normal, geometryViewDir));
      float ppFresnel = 0.0204 + 0.9796 * pow(1.0 - ppAngle, 5.0);
      #if defined(USE_ENVMAP) && defined(ENVMAP_TYPE_CUBE_UV)
        vec3 ppReflection = getIBLRadiance(geometryViewDir, normal, 0.105);
        ppReflection /= 1.0 + 0.56 * ppReflection;
        outgoingLight = mix(ppWater, ppReflection, min(0.68, ppFresnel * 0.82));
      #else
        outgoingLight = ppWater;
      #endif
      #include <opaque_fragment>
    `);
  };
}
