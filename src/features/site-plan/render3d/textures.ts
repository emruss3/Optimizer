// Surface textures, drawn once on a canvas: lap siding, board and batten,
// brick, shingles, standing-seam metal, cedar boards, stucco, cladding panels,
// concrete with scored joints, asphalt and turf. Each is a light, near-white
// pattern: the colour of a wall or a roof comes from the geometry's own vertex
// colour, so one material serves every house on the street.
import * as THREE from 'three';
import siteAssets from './siteAssets.json';
import { groundPhotoFinish } from './photoSurfaces';
import { RESIDENTIAL_ROOF_SLOT, ROOF_TILE_M, shingleTexel } from './residentialRoofFinish';
import { claddingTexel, isResidentialCladding, RESIDENTIAL_CLADDING, type ResidentialCladding } from './residentialCladding';
import { poolWaterTexel } from './poolWaterFinish';
import { attachPoolOptics } from './poolSurface';
import type { Surface } from '../ui/renderModel';

export type { Surface };
type Drawn = 'siding' | 'batten' | 'brick' | 'shingle' | 'metal' | 'membrane' | 'wood' | 'plaster' | 'panel' | 'concrete' | 'asphalt' | 'grass' | 'mulch' | 'soil';

interface Tile { map: THREE.Texture; bump: THREE.Texture; bumpScale: number; roughness: number; metalness?: number }

/** A repeatable generator, so a texture is the same on every run. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas is not available');
  return [c, ctx];
}

function speckle(ctx: CanvasRenderingContext2D, size: number, n: number, lo: number, hi: number, r: () => number, alpha = 0.5): void {
  for (let i = 0; i < n; i++) {
    const v = Math.round(lo + r() * (hi - lo));
    ctx.fillStyle = `rgba(${v},${v},${v},${alpha})`;
    ctx.fillRect(r() * size, r() * size, 1 + r() * 2, 1 + r() * 2);
  }
}

/** A texture laid in metres: `w` by `h` metres to a tile. */
function finish(c: HTMLCanvasElement, w: number, h: number, colour: boolean): THREE.Texture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / w, 1 / h);
  t.anisotropy = 8;
  if (colour) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

let roofTilePixels: { color: Uint8ClampedArray; normal: Uint8ClampedArray } | undefined;
function roofPixels() {
  if (roofTilePixels) return roofTilePixels;
  const s = 1024, mask = s - 1, count = s * s;
  const color = new Uint8ClampedArray(count * 4), normal = new Uint8ClampedArray(count * 4);
  const relief = new Float32Array(count);
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const i = y * s + x, k = i * 4, q = shingleTexel((x + 0.5) / s, (y + 0.5) / s);
    color[k] = q.shade; color[k + 1] = q.shade - 2; color[k + 2] = q.shade - 3; color[k + 3] = 255;
    relief[i] = q.relief;
  }
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const k = (y * s + x) * 4;
    const nx = (relief[y * s + ((x - 1) & mask)]! - relief[y * s + ((x + 1) & mask)]!) * 0.38;
    const ny = (relief[((y + 1) & mask) * s + x]! - relief[((y - 1) & mask) * s + x]!) * 0.52;
    const z = 1 / Math.hypot(nx, ny, 1);
    normal[k] = 127.5 + nx * z * 127.5; normal[k + 1] = 127.5 + ny * z * 127.5;
    normal[k + 2] = 127.5 + z * 127.5; normal[k + 3] = 255;
  }
  return roofTilePixels = { color, normal };
}

const DRAW: Record<Drawn, () => Tile> = {
  membrane: () => {
    const S = 256, r = rng(91);
    const [colour, paint] = canvas(S), [relief, height] = canvas(S);
    paint.fillStyle = '#e9e8e5';
    paint.fillRect(0, 0, S, S);
    height.fillStyle = '#808080';
    height.fillRect(0, 0, S, S);
    for (let y = 0; y < S; y += 64) {
      paint.fillStyle = y % 128 === 0 ? '#c6c6c4' : '#d7d6d3';
      paint.fillRect(0, y, S, 2);
      height.fillStyle = '#b0b0b0';
      height.fillRect(0, y, S, 2);
    }
    speckle(paint, S, 4096, 200, 244, r, 0.18);
    return { map: finish(colour, 8, 4.8, true), bump: finish(relief, 8, 4.8, false), bumpScale: 0.009, roughness: 0.83 };
  },
  // lap siding: six boards to a 0.9 m tile, a shadow under each lap
  siding: () => {
    const S = 256, r = rng(11);
    const [c, x] = canvas(S), [b, y] = canvas(S);
    x.fillStyle = '#f4f4f2'; x.fillRect(0, 0, S, S);
    y.fillStyle = '#808080'; y.fillRect(0, 0, S, S);
    const laps = 6, hgt = S / laps;
    for (let i = 0; i < laps; i++) {
      const g = x.createLinearGradient(0, i * hgt, 0, (i + 1) * hgt);
      g.addColorStop(0, 'rgba(255,255,255,0.5)'); g.addColorStop(0.82, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.3)');
      x.fillStyle = g; x.fillRect(0, i * hgt, S, hgt);
      const bg = y.createLinearGradient(0, i * hgt, 0, (i + 1) * hgt);
      bg.addColorStop(0, '#a8a8a8'); bg.addColorStop(0.85, '#7a7a7a'); bg.addColorStop(1, '#2a2a2a');
      y.fillStyle = bg; y.fillRect(0, i * hgt, S, hgt);
    }
    speckle(x, S, 500, 200, 250, r, 0.18);
    return { map: finish(c, 2.4, 0.9, true), bump: finish(b, 2.4, 0.9, false), bumpScale: 1.2, roughness: 0.82 };
  },
  // board and batten: two boards to a 0.8 m tile, a raised batten over each joint
  batten: () => {
    const S = 256, r = rng(13);
    const [c, x] = canvas(S), [b, y] = canvas(S);
    x.fillStyle = '#f2f2f0'; x.fillRect(0, 0, S, S);
    y.fillStyle = '#707070'; y.fillRect(0, 0, S, S);
    for (const cx of [64, 192]) {
      x.fillStyle = 'rgba(255,255,255,0.75)'; x.fillRect(cx - 9, 0, 18, S);
      x.fillStyle = 'rgba(0,0,0,0.34)'; x.fillRect(cx + 9, 0, 5, S);
      x.fillStyle = 'rgba(0,0,0,0.12)'; x.fillRect(cx - 12, 0, 3, S);
      y.fillStyle = '#d8d8d8'; y.fillRect(cx - 9, 0, 18, S);
      y.fillStyle = '#303030'; y.fillRect(cx + 9, 0, 4, S);
    }
    speckle(x, S, 500, 205, 250, r, 0.16);
    return { map: finish(c, 0.8, 2.4, true), bump: finish(b, 0.8, 2.4, false), bumpScale: 1.5, roughness: 0.84 };
  },
  // standing seam: a rib every 0.42 m, running with the fall of the roof
  metal: () => {
    const S = 128, r = rng(17);
    const [c, x] = canvas(S), [b, y] = canvas(S);
    x.fillStyle = '#eeeeee'; x.fillRect(0, 0, S, S);
    y.fillStyle = '#606060'; y.fillRect(0, 0, S, S);
    x.fillStyle = 'rgba(255,255,255,0.9)'; x.fillRect(58, 0, 6, S);
    x.fillStyle = 'rgba(0,0,0,0.42)'; x.fillRect(64, 0, 7, S);
    y.fillStyle = '#f0f0f0'; y.fillRect(57, 0, 8, S);
    y.fillStyle = '#202020'; y.fillRect(65, 0, 4, S);
    speckle(x, S, 160, 215, 250, r, 0.12);
    return { map: finish(c, 0.42, 2, true), bump: finish(b, 0.42, 2, false), bumpScale: 1.4, roughness: 0.5, metalness: 0.22 };
  },
  // cedar boards laid flat: six to a 0.84 m tile, each its own tone, a dark joint between
  wood: () => {
    const S = 256, r = rng(19);
    const [c, x] = canvas(S), [b, y] = canvas(S);
    y.fillStyle = '#9a9a9a'; y.fillRect(0, 0, S, S);
    const rows = 6, hgt = S / rows;
    for (let i = 0; i < rows; i++) {
      // two boards to a row, the joint staggered
      const cut = Math.round(S * (0.2 + r() * 0.6));
      for (const [x0, x1] of [[0, cut], [cut, S]] as Array<[number, number]>) {
        const v = 196 + Math.round(r() * 58);
        x.fillStyle = `rgb(${v},${v - 5},${v - 12})`;
        x.fillRect(x0, i * hgt, x1 - x0, hgt);
      }
      for (let g = 0; g < 26; g++) {
        x.fillStyle = `rgba(90,70,50,${0.05 + r() * 0.09})`;
        x.fillRect(r() * S, i * hgt + r() * hgt, 20 + r() * 90, 1);
      }
      x.fillStyle = 'rgba(0,0,0,0.5)'; x.fillRect(0, (i + 1) * hgt - 2, S, 2); x.fillRect(cut, i * hgt, 2, hgt);
      y.fillStyle = '#1c1c1c'; y.fillRect(0, (i + 1) * hgt - 2, S, 2);
    }
    return { map: finish(c, 2.4, 0.84, true), bump: finish(b, 2.4, 0.84, false), bumpScale: 0.9, roughness: 0.78 };
  },
  // cladding panels, 1.2 m square, an open joint between them
  panel: () => {
    const S = 256, r = rng(29);
    const [c, x] = canvas(S), [b, y] = canvas(S);
    x.fillStyle = '#f1f1ef'; x.fillRect(0, 0, S, S);
    y.fillStyle = '#909090'; y.fillRect(0, 0, S, S);
    speckle(x, S, 1400, 222, 252, r, 0.2);
    x.fillStyle = 'rgba(0,0,0,0.5)'; x.fillRect(0, 0, 3, S); x.fillRect(0, 0, S, 3);
    x.fillStyle = 'rgba(255,255,255,0.5)'; x.fillRect(3, 3, 2, S); x.fillRect(3, 3, S, 2);
    y.fillStyle = '#181818'; y.fillRect(0, 0, 3, S); y.fillRect(0, 0, S, 3);
    return { map: finish(c, 1.2, 1.2, true), bump: finish(b, 1.2, 1.2, false), bumpScale: 0.8, roughness: 0.7 };
  },
  // running bond: eight courses and four bricks to a tile
  brick: () => {
    const S = 256, r = rng(23);
    const [c, x] = canvas(S), [b, y] = canvas(S);
    x.fillStyle = '#cfc8c0'; x.fillRect(0, 0, S, S);
    y.fillStyle = '#303030'; y.fillRect(0, 0, S, S);
    const rows = 8, cols = 4, bh = S / rows, bw = S / cols, m = 3;
    for (let i = 0; i < rows; i++) {
      for (let j = -1; j <= cols; j++) {
        const ox = (i % 2 ? bw / 2 : 0) + j * bw;
        const v = 205 + Math.round(r() * 45);
        x.fillStyle = `rgb(${v},${v - 6},${v - 10})`;
        x.fillRect(ox + m / 2, i * bh + m / 2, bw - m, bh - m);
        y.fillStyle = '#b0b0b0'; y.fillRect(ox + m / 2, i * bh + m / 2, bw - m, bh - m);
      }
    }
    speckle(x, S, 900, 170, 240, r, 0.2);
    return { map: finish(c, 0.92, 0.6, true), bump: finish(b, 0.92, 0.6, false), bumpScale: 1.6, roughness: 0.9 };
  },
  // three-tab shingles: courses with staggered tabs and a butt shadow
  shingle: () => {
    const S = 256, r = rng(37);
    const [c, x] = canvas(S), [b, y] = canvas(S);
    x.fillStyle = '#e4e4e4'; x.fillRect(0, 0, S, S);
    y.fillStyle = '#808080'; y.fillRect(0, 0, S, S);
    const rows = 6, cols = 5, sh = S / rows, sw = S / cols;
    for (let i = 0; i < rows; i++) {
      for (let j = -1; j <= cols; j++) {
        const ox = (i % 2 ? sw / 2 : 0) + j * sw;
        const v = 196 + Math.round(r() * 56);
        x.fillStyle = `rgb(${v},${v},${v})`;
        x.fillRect(ox + 1, i * sh, sw - 2, sh);
      }
      x.fillStyle = 'rgba(0,0,0,0.24)'; x.fillRect(0, (i + 1) * sh - 3, S, 3);
      const bg = y.createLinearGradient(0, i * sh, 0, (i + 1) * sh);
      bg.addColorStop(0, '#6a6a6a'); bg.addColorStop(0.9, '#b4b4b4'); bg.addColorStop(1, '#202020');
      y.fillStyle = bg; y.fillRect(0, i * sh, S, sh);
    }
    speckle(x, S, 2600, 170, 255, r, 0.22);
    return { map: finish(c, 1.5, 0.9, true), bump: finish(b, 1.5, 0.9, false), bumpScale: 1.4, roughness: 0.95 };
  },
  plaster: () => {
    const S = 256, r = rng(41);
    const [c, x] = canvas(S), [b, y] = canvas(S);
    x.fillStyle = '#f3f3f1'; x.fillRect(0, 0, S, S);
    y.fillStyle = '#808080'; y.fillRect(0, 0, S, S);
    speckle(x, S, 3200, 215, 255, r, 0.3);
    speckle(y, S, 3200, 90, 170, r, 0.6);
    return { map: finish(c, 2, 2, true), bump: finish(b, 2, 2, false), bumpScale: 0.35, roughness: 0.88 };
  },
  // broom-finished concrete, scored every 1.5 m
  concrete: () => {
    const S = 256, r = rng(53);
    const [c, x] = canvas(S), [b, y] = canvas(S);
    x.fillStyle = '#efefec'; x.fillRect(0, 0, S, S);
    y.fillStyle = '#909090'; y.fillRect(0, 0, S, S);
    speckle(x, S, 4200, 195, 250, r, 0.35);
    speckle(y, S, 2600, 110, 170, r, 0.5);
    for (const [cx, cy] of [[x, y]] as Array<[CanvasRenderingContext2D, CanvasRenderingContext2D]>) {
      cx.fillStyle = 'rgba(70,70,70,0.5)'; cx.fillRect(0, 0, 3, S); cx.fillRect(0, 0, S, 3);
      cy.fillStyle = '#1c1c1c'; cy.fillRect(0, 0, 3, S); cy.fillRect(0, 0, S, 3);
    }
    return { map: finish(c, 1.5, 1.5, true), bump: finish(b, 1.5, 1.5, false), bumpScale: 0.5, roughness: 0.92 };
  },
  asphalt: () => {
    const S = 256, r = rng(67);
    const [c, x] = canvas(S), [b, y] = canvas(S);
    x.fillStyle = '#e2e2e2'; x.fillRect(0, 0, S, S);
    y.fillStyle = '#808080'; y.fillRect(0, 0, S, S);
    speckle(x, S, 9000, 195, 255, r, 0.3);
    speckle(y, S, 7000, 90, 170, r, 0.5);
    return { map: finish(c, 3, 3, true), bump: finish(b, 3, 3, false), bumpScale: 0.4, roughness: 0.96 };
  },
  // turf: soft blotches and a fine blade grain
  grass: () => {
    const S = 512, r = rng(79);
    const [c, x] = canvas(S), [b, y] = canvas(S);
    x.fillStyle = '#e9ece2'; x.fillRect(0, 0, S, S);
    y.fillStyle = '#808080'; y.fillRect(0, 0, S, S);
    for (let i = 0; i < 260; i++) {
      const px = r() * S, py = r() * S, rad = 14 + r() * 46, dark = r() < 0.5;
      // drawn again across each edge so the tile repeats without a seam
      for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) {
        const g = x.createRadialGradient(px + dx, py + dy, 0, px + dx, py + dy, rad);
        g.addColorStop(0, dark ? 'rgba(150,164,134,0.075)' : 'rgba(255,255,240,0.07)'); g.addColorStop(1, 'rgba(0,0,0,0)');
        x.fillStyle = g; x.fillRect(px + dx - rad, py + dy - rad, rad * 2, rad * 2);
      }
    }
    speckle(x, S, 16000, 205, 255, r, 0.16);
    speckle(y, S, 16000, 100, 160, r, 0.4);
    return { map: finish(c, 23, 23, true), bump: finish(b, 23, 23, false), bumpScale: 0.12, roughness: 1 };
  },
  soil: () => {
    const S = 256, r = rng(4949);
    const [c, x] = canvas(S), [b, y] = canvas(S);
    x.fillStyle = '#cebcaa'; x.fillRect(0, 0, S, S);
    y.fillStyle = '#808080'; y.fillRect(0, 0, S, S);
    speckle(x, S, 12700, 105, 240, r, 0.6);
    speckle(y, S, 11000, 52, 201, r, 0.73);
    // Fine pale grains, sized in metres by the tile, not inch-sized stones.
    for (let j = 0; j < 560; j++) {
      x.fillStyle = r() > 0.72 ? '#e8dcc8' : '#897865';
      x.fillRect(r() * S, r() * S, 0.5 + r() * 1.1, 0.5 + r() * 0.9);
    }
    return { map: finish(c, 0.68, 0.68, true), bump: finish(b, 0.68, 0.68, false), bumpScale: 0.008, roughness: 0.97 };
  },
  // shredded bark until the photographed mulch arrives: brown flakes on dark soil, about 2 m to a tile
  mulch: () => {
    const S = 256, r = rng(53);
    const [c, x] = canvas(S), [b, y] = canvas(S);
    x.fillStyle = '#4a3324'; x.fillRect(0, 0, S, S);
    y.fillStyle = '#606060'; y.fillRect(0, 0, S, S);
    for (let i = 0; i < 2600; i++) {
      const px = r() * S, py = r() * S, w = 2 + r() * 6, h = 1 + r() * 2, a = r() * Math.PI;
      const tone = 70 + Math.round(r() * 70);
      for (const ctx of [x, y]) {
        ctx.save(); ctx.translate(px, py); ctx.rotate(a);
        ctx.fillStyle = ctx === x ? `rgb(${tone + 30},${Math.round(tone * 0.72) + 10},${Math.round(tone * 0.5)})` : `rgb(${tone + 60},${tone + 60},${tone + 60})`;
        ctx.fillRect(-w / 2, -h / 2, w, h); ctx.restore();
      }
    }
    return { map: finish(c, 2, 2, true), bump: finish(b, 2, 2, false), bumpScale: 0.6, roughness: 1 };
  },
};

// The review keeps the original finishes for familiar, stable plan legibility.
type Photo = { tile_m: number[]; normal_strength: number; roughness: number; color: string; normal: string; roughness_map?: string };
const PHOTOS: Partial<Record<string, Photo>> = siteAssets.textures;
const REVIEW_PHOTOS: Partial<Record<string, Photo>> = {
  ...siteAssets.textures, ...siteAssets.review_textures, siding: undefined, pavers: undefined,
};

type PhotoGlassKind = 'clear' | 'backed' | 'vehicle' | 'architecture' | 'residential';

/** Angle-dependent env reflection (and opacity for clear panes) used by building and vehicle glass. */
export function attachPhotoGlass(m: THREE.MeshPhysicalMaterial, kind: PhotoGlassKind): void {
  if (kind === 'vehicle') {
    // Keep the calibrated automotive tint and reflections independent.
    m.roughness = 0.08; m.clearcoat = 0.85; m.clearcoatRoughness = 0.065;
    m.customProgramCacheKey = () => 'pp-vehicle-photo-glass';
    m.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
        float ppAngle = pow(1.0 - saturate(dot(normal, geometryViewDir)), 4.0);
        #ifdef USE_ENVMAP
          vec3 ppSceneReflection = getIBLRadiance(geometryViewDir, normal, 0.09) * vec3(0.83, 0.92, 1.0);
          outgoingLight = mix(outgoingLight, ppSceneReflection, mix(0.10, 0.44, ppAngle));
        #endif
        diffuseColor.a = mix(0.48, 0.86, ppAngle);
        #include <opaque_fragment>
      `);
    };
    return;
  }

  const residential = kind === 'residential';
  const clear = kind === 'clear' || kind === 'architecture' || residential;
  const arch = kind === 'architecture' || residential;
  m.roughness = arch ? 0.045 : clear ? 0.09 : 0.14;
  m.metalness = 0;
  m.ior = 1.5;
  m.clearcoat = 0;
  m.customProgramCacheKey = () => `pp-${kind}-photo-glass`;
  m.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      float ppAngle = pow(1.0 - saturate(dot(normal, geometryViewDir)), 5.0);
      #ifdef USE_ENVMAP
        vec3 ppSceneReflection = getIBLRadiance(geometryViewDir, normal, ${arch ? '0.045' : clear ? '0.09' : '0.14'});
        float ppReflection = mix(${residential ? '0.043' : arch ? '0.21' : '0.075'}, ${residential ? '0.88' : '0.68'}, ppAngle);
        ${clear ? `
          // Three blends the final fragment again by alpha. Divide the reflected
          // term by that alpha so that clear glass doesn't lose its reflection.
          float ppAbsorption = ${residential ? '0.018' : '0.085'} * (1.0 - ppReflection);
          diffuseColor.a = ppReflection + ppAbsorption;
          outgoingLight = (ppSceneReflection * ppReflection + outgoingLight * ppAbsorption) / diffuseColor.a;
        ` : 'outgoingLight = mix(outgoingLight, ppSceneReflection, ppReflection);'}
      #else
        ${clear ? `diffuseColor.a = ${residential ? '0.06' : '0.16'};` : ''}
      #endif
      #include <opaque_fragment>
    `);
  };
}

function attachFresnelOpacity(m: THREE.MeshPhysicalMaterial, headOn: number, grazing: number): void {
  // Three's default key sees the callback source but misses the two constants captured by the closure.
  const alpha = headOn.toFixed(2), edge = grazing.toFixed(2);
  m.customProgramCacheKey = () => `pp-review-glass-${alpha}-${edge}`;
  m.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      float edgeReflection = pow(1.0 - saturate(dot(normal, geometryViewDir)), 4.0);
      diffuseColor.a = mix(${alpha}, ${edge}, edgeReflection);
      #include <opaque_fragment>
    `);
  };
}

let fleetGlass: THREE.MeshPhysicalMaterial | null = null;

/**
 * Automotive cabin glass for the parked fleet: the same Fresnel / HDR reflection
 * treatment as clear building glazing (Surfaces.glass(true)), with a darker tint so
 * interiors read through without the pane looking like opaque dark paint.
 */
export function vehicleGlass(): THREE.MeshPhysicalMaterial {
  if (fleetGlass) return fleetGlass;
  const m = new THREE.MeshPhysicalMaterial({
    color: 0x34414e,
    roughness: 0.08,
    metalness: 0,
    ior: 1.5,
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
    envMapIntensity: 1.55,
    side: THREE.DoubleSide,
  });
  attachPhotoGlass(m, 'vehicle');
  fleetGlass = m;
  return m;
}

/** The materials of one render. Made once, shared by every mesh, disposed together. */
export class Surfaces {
  constructor(private readonly photographic = false, private readonly light = false) {}
  private made = new Map<string, THREE.Material>();
  private tiles = new Map<string, Tile>();
  private photos: THREE.Texture[] = [];
  /** Settles as each photographed surface arrives and replaces the drawn one: a still waits for all of them. */
  pending: Array<Promise<void>> = [];

  /** Put the photograph of a surface, and its normal map, in place of the drawn pattern once they have loaded. */
  private photograph(kind: string, m: THREE.MeshStandardMaterial, normalGain = 1): void {
    const entry = (this.photographic ? PHOTOS : REVIEW_PHOTOS)[kind];
    if (!entry || typeof document === 'undefined') return;
    const { tile_m: size, normal_strength: relief } = entry;
    const loader = new THREE.TextureLoader();
    const one = (file: string, colour: boolean) => new Promise<THREE.Texture | null>(resolve => {
      loader.load(`/textures/site/${file}`, t => {
        t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping;
        t.repeat.set(1 / size[0]!, 1 / size[1]!);
        t.anisotropy = 8;
        if (colour) t.colorSpace = THREE.SRGBColorSpace;
        this.photos.push(t);
        resolve(t);
      }, undefined, () => resolve(null));
    });
    const roughnessMap = entry.roughness_map ? one(entry.roughness_map, false) : null;
    this.pending.push(Promise.all([one(entry.color, true), one(entry.normal, false), roughnessMap]).then(([map, normal, roughness]) => {
      if (!map || !normal) return;       // the drawn pattern stays
      m.map = map;
      m.bumpMap = null;
      m.normalMap = normal;
      const strength = relief * normalGain * (this.photographic && kind === 'grass' ? 0.72 : 1);
      m.normalScale.set(strength, strength);
      m.roughnessMap = roughness;
      m.roughness = roughness ? 1 : entry.roughness;
      m.needsUpdate = true;
    }));
  }

  private cladding(kind: ResidentialCladding): THREE.MeshStandardMaterial {
    const { tile: [w, h], roughness, metalness } = RESIDENTIAL_CLADDING[kind];
    const S = 512, mask = S - 1;
    const [c, paint] = canvas(S), [n, relief] = canvas(S);
    const image = paint.createImageData(S, S), normal = relief.createImageData(S, S);
    const heights = new Float32Array(S * S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const i = y * S + x, k = i * 4, q = claddingTexel(kind, (x+.5)/S, 1-(y+.5)/S);
      image.data[k] = image.data[k+1] = image.data[k+2] = q.shade;
      image.data[k+3] = 255;
      heights[i] = q.height;
    }
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const k = (y * S + x) * 4;
      const nx = (heights[y*S+((x-1)&mask)]! - heights[y*S+((x+1)&mask)]!) * S / (2*w);
      const ny = (heights[((y+1)&mask)*S+x]! - heights[((y-1)&mask)*S+x]!) * S / (2*h);
      const z = 127.5 / Math.hypot(nx, ny, 1);
      normal.data[k] = 127.5 + nx*z; normal.data[k+1] = 127.5 + ny*z;
      normal.data[k+2] = 127.5 + z; normal.data[k+3] = 255;
    }
    paint.putImageData(image, 0, 0); relief.putImageData(normal, 0, 0);
    const map = finish(c, w, h, true), normalMap = finish(n, w, h, false);
    this.photos.push(map, normalMap);
    return new THREE.MeshStandardMaterial({ vertexColors: true, map, normalMap, roughness, metalness });
  }

  /** A matte, textured surface whose colour comes from the mesh's vertex colours. */
  get(kind: Surface): THREE.Material {
    const hit = this.made.get(kind);
    if (hit) return hit;
    let m: THREE.Material;
    if (isResidentialCladding(kind)) {
      const material = this.cladding(kind);
      // Preserve photographed fired-brick variation, not the overly clean
      // fallback pattern. The registered normal follows its actual joints.
      if (kind === 'residential-brick') this.photograph('brick', material, 1.32);
      m = material;
    } else if (kind === 'residential-ashlar') {
      const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84 });
      this.photograph('ashlar', material, 1.36);
      m = material;
    } else if (kind === 'railing') {
      // thin bars with air between them: one bar to a 0.11 m tile
      const [c, x] = canvas(32);
      x.clearRect(0, 0, 32, 32);
      x.fillStyle = '#ffffff'; x.fillRect(13, 0, 6, 32);
      const map = finish(c, 0.11, 1, true);
      this.tiles.set(kind, { map, bump: map, bumpScale: 0, roughness: 0.6 });
      m = new THREE.MeshStandardMaterial({ vertexColors: true, map, alphaTest: 0.5, roughness: 0.55, metalness: 0.24, side: THREE.DoubleSide });
    } else if (kind === 'glassrail') {
      m = new THREE.MeshPhysicalMaterial({ color: 0xcfe2e0, transparent: true, opacity: 0.3, depthWrite: false, roughness: 0.04, metalness: 0, envMapIntensity: 1.3, side: THREE.DoubleSide });
    } else if (kind === 'pool-deck') {
      const S = 384, random = rng(172);
      const [c, colour] = canvas(S), [b, relief] = canvas(S);
      colour.fillStyle = '#b3ada0'; colour.fillRect(0, 0, S, S);
      relief.fillStyle = '#8f8f8f'; relief.fillRect(0, 0, S, S);
      for (let row = 0; row < 6; row++) for (let col = -1; col < 6; col++) {
        const x = col * 64 + (row % 2) * 32;
        const y = row * 64;
        const shade = 222 + Math.floor(random() * 17);
        colour.fillStyle = `rgb(${shade},${shade - 2},${shade - 7})`;
        colour.fillRect(x + 1, row * 64 + 1, 62, 62);
        relief.fillStyle = '#b6b6b6'; relief.fillRect(x + 1, row * 64 + 1, 62, 62);
        // Fine mineral pits and diffuse bands in each stone, clipped to the
        // laid piece so its joint stays crisp without a heavy black outline.
        for (let i = 0; i < 75; i++) {
          const px = x + 2 + random() * 58, py = y + 2 + random() * 59;
          const stain = i < 12;
          colour.fillStyle = stain ? 'rgba(115,92,66,0.08)' : 'rgba(120,106,84,0.12)';
          colour.fillRect(px, py, stain ? Math.min(8 + random() * 17, x + 62 - px) : 1.2, stain ? 1.2 : 1);
        }
      }
      speckle(colour, S, 3300, 170, 250, random, 0.08);
      const map = finish(c, 3.6, 3.6, true), bump = finish(b, 3.6, 3.6, false);
      this.tiles.set(kind, { map, bump, bumpScale: 0.005, roughness: 0.83 });
      const deck = new THREE.MeshStandardMaterial({ vertexColors: true, map, bumpMap: bump, bumpScale: 0.005, roughness: 0.83 });
      if (this.photographic) groundPhotoFinish(deck, 'pool-deck', this.light);
      m = deck;
    } else if (kind === 'pool-tile') {
      const size = 128, random = rng(441);
      const [c, color] = canvas(size), [h, relief] = canvas(size);
      color.fillStyle = '#c6d3ce'; color.fillRect(0, 0, size, size);
      relief.fillStyle = '#828282'; relief.fillRect(0, 0, size, size);
      for (let y = 0; y < size; y += 32) for (let x = 0; x < size; x += 32) {
        const t = 185 + Math.floor(random() * 48);
        color.fillStyle = `rgb(${t - 13},${t},${t + 5})`;
        color.fillRect(x + 1, y + 1, 30, 30);
        relief.fillStyle = '#c2c2c2'; relief.fillRect(x + 1, y + 1, 30, 30);
      }
      const map = finish(c, .29, .29, true), bump = finish(h, .29, .29, false);
      this.tiles.set(kind, { map, bump, bumpScale: .001, roughness: .30 });
      m = new THREE.MeshStandardMaterial({ vertexColors: true, map, bumpMap: bump, bumpScale: .001, roughness: .30 });
    } else if (kind === 'pool-water') {
      const size = 192;
      const [c, color] = canvas(size), [h, relief] = canvas(size);
      const colorData = color.createImageData(size, size), heightData = relief.createImageData(size, size);
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const q = poolWaterTexel((x + .5) / size, (y + .5) / size);
        const i = (y * size + x) * 4;
        colorData.data[i] = colorData.data[i + 1] = colorData.data[i + 2] = q.color;
        heightData.data[i] = heightData.data[i + 1] = heightData.data[i + 2] = q.height;
        colorData.data[i + 3] = heightData.data[i + 3] = 255;
      }
      color.putImageData(colorData, 0, 0); relief.putImageData(heightData, 0, 0);
      const map = finish(c, 4.2, 4.2, true), bump = finish(h, 4.2, 4.2, false);
      this.tiles.set(kind, { map, bump, bumpScale: 0.021, roughness: 0.24 });
      const water = new THREE.MeshPhysicalMaterial({ vertexColors: true, map, bumpMap: bump, bumpScale: 0.016,
        roughness: 0.15, ior: 1.333, envMapIntensity: 0.85, clearcoat: 0.58, clearcoatRoughness: 0.12 });
      attachPoolOptics(water);
      m = water;
    } else if (kind === 'water') {
      m = new THREE.MeshPhysicalMaterial({ color: 0x3f8fa8, roughness: 0.06, metalness: 0.1, envMapIntensity: 1.2, clearcoat: 1, clearcoatRoughness: 0.05 });
    } else if (kind === 'site-hatch' || kind === 'site-hatch-ground') {
      const [c, x] = canvas(64);
      x.fillStyle = '#e0edec';
      x.fillRect(0, 0, 64, 64);
      x.strokeStyle = '#5c9797';
      x.lineWidth = 7;
      x.beginPath();
      x.moveTo(-4, 4); x.lineTo(4, -4);
      x.moveTo(0, 64); x.lineTo(64, 0);
      x.moveTo(60, 68); x.lineTo(68, 60);
      x.stroke();
      const map = finish(c, 2.7, 2.7, true);
      this.tiles.set(kind, { map, bump: map, bumpScale: 0, roughness: 1 });
      // (on the ground mesh the hatch is the ground itself, opaque, its colour already mixed with the lawn's: siteScene hatchOnLawn)
      m = kind === 'site-hatch-ground' ? new THREE.MeshBasicMaterial({ vertexColors: true, map })
        : new THREE.MeshBasicMaterial({ vertexColors: true, map, transparent: true, opacity: 0.69, depthWrite: false });
    } else if (kind === RESIDENTIAL_ROOF_SLOT) {
      const [c, paint] = canvas(1024), [n, relief] = canvas(1024);
      paint.putImageData(new ImageData(roofPixels().color.slice(), c.width), 0, 0);
      relief.putImageData(new ImageData(roofPixels().normal.slice(), n.width), 0, 0);
      const [w, h] = ROOF_TILE_M;
      const map = finish(c, w, h, true), normalMap = finish(n, w, h, false);
      this.photos.push(map, normalMap);
      m = new THREE.MeshStandardMaterial({ vertexColors: true, map, normalMap, roughness: 0.87 });
    } else if (kind === 'interior-light') {
      m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.60, emissive: 0xffd8a8, emissiveIntensity: this.photographic ? 0.62 : 0 });
    } else if (kind === 'ashlar' || kind === 'shake-cladding') {
      const stone = new THREE.MeshStandardMaterial({ vertexColors: true, color: 0xffffff, roughness: 0.82 });
      this.photograph(kind, stone);
      m = stone;
    } else if (kind === 'plain') {
      m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0 });
    } else if (kind === 'metalwork') {
      m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.47, metalness: 0.38 });
    } else {
      const t = DRAW[kind === 'pavers' || kind === 'fresh-asphalt' ? 'asphalt' : kind]();
      this.tiles.set(kind, t);
      const bump = this.photographic && (kind === 'siding' || kind === 'batten' || kind === 'panel') ? t.bumpScale * 0.46 : this.photographic && kind === 'grass' ? 0.0035 : t.bumpScale;
      const drawn = new THREE.MeshStandardMaterial({ vertexColors: true, map: t.map, bumpMap: t.bump, bumpScale: bump, roughness: t.roughness, metalness: t.metalness ?? 0 });
      // Lawn sheets share elevations with paved walks on topo; bias grass into the depth buffer
      // so sidewalks stay readable when draping leaves them nearly coplanar.
      if (kind === 'grass') {
        drawn.polygonOffset = true;
        drawn.polygonOffsetFactor = 1;
        drawn.polygonOffsetUnits = 1;
      }
      if (this.photographic && (kind === 'grass' || kind === 'asphalt' || kind === 'fresh-asphalt' || kind === 'concrete')) groundPhotoFinish(drawn, kind, this.light);
      else if (kind === 'grass') drawn.onBeforeCompile = shader => {
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>
            float lawnHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
            float lawnNoise(vec2 p) {
              vec2 i = floor(p), f = smoothstep(0.0, 1.0, fract(p));
              return mix(mix(lawnHash(i), lawnHash(i + vec2(1,0)), f.x),
                         mix(lawnHash(i + vec2(0,1)), lawnHash(i + 1.0), f.x), f.y);
            }`)
          .replace('#include <map_fragment>', `#include <map_fragment>
            #ifdef USE_MAP
              vec2 p = vMapUv;
              float growth = lawnNoise(p * 0.2) * 0.7 + lawnNoise(p * 1.1) * 0.3;
              vec2 rotated = mat2(0.72, -0.69, 0.69, 0.72) * p * 0.74 + vec2(0.47, 0.21);
              diffuseColor.rgb *= mix(texture2D(map, p).rgb, texture2D(map, rotated).rgb, smoothstep(0.23, 0.77, growth));
              diffuseColor.rgb *= mix(vec3(0.70, 0.77, 0.64), vec3(1.17, 1.09, 0.95), growth);
            #endif`);
      };
      this.photograph(kind, drawn);
      m = drawn;
    }
    this.made.set(kind, m);
    return m;
  }

  /** Thin glazing reflects more at grazing angles while letting the room read head-on. */
  glass(clear = false, architecture = false, residential = false): THREE.Material {
    const slot = residential ? 'residential-glazing' : architecture ? 'glazing-photo' : clear ? 'glazing' : 'glass';
    const hit = this.made.get(slot);
    if (hit) return hit;
    const m = new THREE.MeshPhysicalMaterial(clear
      ? { color: 0x6e7a79, roughness: 0.12, metalness: 0, ior: 1.5, transparent: true, opacity: residential ? 0.06 : 0.28, depthWrite: false, envMapIntensity: 1.6 }
      : { vertexColors: true, color: 0xffffff, roughness: 0.07, metalness: 0.82, envMapIntensity: 1.5, clearcoat: 1, clearcoatRoughness: 0.05 });
    if (this.photographic) attachPhotoGlass(m, residential ? 'residential' : architecture ? 'architecture' : clear ? 'clear' : 'backed');
    else if (clear) attachFresnelOpacity(m, residential ? 0.06 : architecture ? 0.32 : 0.26, 0.8);
    this.made.set(slot, m);
    return m;
  }

  /** Car paint: the vertex colour under a clear coat. */
  paint(): THREE.Material {
    const hit = this.made.get('paint');
    if (hit) return hit;
    const m = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.2, envMapIntensity: 1.1 });
    this.made.set('paint', m);
    return m;
  }

  /** A tree's crown seen from the air: clumps of leaf, light and dark, over the instance's own green. */
  canopy(): THREE.Material {
    const hit = this.made.get('canopy');
    if (hit) return hit;
    const S = 256, r = rng(97);
    const [c, x] = canvas(S), [b, y] = canvas(S);
    x.fillStyle = '#c9c9c9'; x.fillRect(0, 0, S, S);
    y.fillStyle = '#707070'; y.fillRect(0, 0, S, S);
    for (let i = 0; i < 520; i++) {
      const px = r() * S, py = r() * S, rad = 5 + r() * 13, light = r() < 0.55;
      for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) {
        const g = x.createRadialGradient(px + dx, py + dy, 0, px + dx, py + dy, rad);
        g.addColorStop(0, light ? 'rgba(255,255,244,0.5)' : 'rgba(40,52,36,0.5)'); g.addColorStop(1, 'rgba(0,0,0,0)');
        x.fillStyle = g; x.fillRect(px + dx - rad, py + dy - rad, rad * 2, rad * 2);
        const h = y.createRadialGradient(px + dx, py + dy, 0, px + dx, py + dy, rad);
        h.addColorStop(0, light ? 'rgba(235,235,235,0.7)' : 'rgba(20,20,20,0.7)'); h.addColorStop(1, 'rgba(0,0,0,0)');
        y.fillStyle = h; y.fillRect(px + dx - rad, py + dy - rad, rad * 2, rad * 2);
      }
    }
    const map = new THREE.CanvasTexture(c), bump = new THREE.CanvasTexture(b);
    for (const t of [map, bump]) { t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 2); }
    map.colorSpace = THREE.SRGBColorSpace;
    this.tiles.set('canopy', { map, bump, bumpScale: 2.2, roughness: 1 });
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, map, bumpMap: bump, bumpScale: 2.2, roughness: 1, metalness: 0 });
    this.made.set('canopy', m);
    return m;
  }

  /** Leaves: soft and matte, lit a little from behind. */
  foliage(opacity = 1): THREE.Material {
    const key = `foliage:${opacity}`;
    const hit = this.made.get(key);
    if (hit) return hit;
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, transparent: opacity < 1, opacity });
    this.made.set(key, m);
    return m;
  }

  dispose(): void {
    for (const m of this.made.values()) m.dispose();
    for (const t of this.tiles.values()) { t.map.dispose(); if (t.bump !== t.map) t.bump.dispose(); }
    for (const t of this.photos) t.dispose();
    this.photos = [];
    this.made.clear();
    this.tiles.clear();
  }
}
