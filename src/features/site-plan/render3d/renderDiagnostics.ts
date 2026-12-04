// What the live 3D view is actually drawing, for diagnosis (rendering brief 11-29, PR 1: "log CSS size, actual drawing
// buffer, post-process attachment dimensions and samples, real device ratio, motion mode, color/exposure path, texture
// readiness and frame metrics"). Read under ?debug=render; nothing here changes what is drawn.

export interface RenderDiagnostics {
  css: { width: number; height: number };
  devicePixelRatio: number;
  rendererPixelRatio: number;
  drawingBuffer: { width: number; height: number };
  /** The settled pass's attachment: what the post-process chain reads and writes. Null until it is built. */
  composer: { width: number; height: number; samples: number; type: string; passes: string[] } | null;
  /** The moving pass: 'direct' (the renderer straight to the canvas) or 'composer' (the same output chain, no occlusion). */
  movingPath: 'direct' | 'composer';
  movingBuffer?: { width: number; height: number; samples: number } | null;
  lastMode: 'moving' | 'settled' | null;
  color: { toneMapping: string; exposure: number; outputColorSpace: string; gradeAmount: number | null; vignette: number | null };
  frames: { moving: FrameStats; settled: FrameStats };
  /** What the last frame drew and what is held on the GPU (owner, 12-04: "The 3D viewer is incredibly slow and choppy"). */
  scene?: { drawCalls: number; triangles: number; shadowTriangles: number; geometries: number; textures: number; meshes: number; instanced: number; shadowCasters: number; heaviest?: Array<{ name: string; triangles: number; shadow: boolean }> };
}

export interface FrameStats { count: number; p50: number | null; p95: number | null; max: number | null }

/** Percentile of a list of numbers (nearest rank). Null for an empty list. */
export function percentile(values: readonly number[], p: number): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[rank]!;
}

/** A bounded record of frame times, ms. */
export class FrameLog {
  private values: number[] = [];
  constructor(private readonly size = 600) {}
  add(ms: number): void {
    if (!Number.isFinite(ms) || ms < 0) return;
    this.values.push(ms);
    if (this.values.length > this.size) this.values.shift();
  }
  stats(): FrameStats {
    const v = this.values;
    return { count: v.length, p50: round(percentile(v, 50)), p95: round(percentile(v, 95)), max: round(v.length ? Math.max(...v) : null) };
  }
  clear(): void { this.values = []; }
}

const round = (n: number | null) => (n == null ? null : Math.round(n * 10) / 10);

/** Mean luminance (Rec. 709, 0–255) and per-channel means of RGBA pixels: for same-pose comparisons of two passes. */
export function pixelMeans(rgba: Uint8ClampedArray | Uint8Array): { luma: number; r: number; g: number; b: number } {
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i + 3 < rgba.length; i += 4) { r += rgba[i]!; g += rgba[i + 1]!; b += rgba[i + 2]!; n++; }
  if (!n) return { luma: 0, r: 0, g: 0, b: 0 };
  r /= n; g /= n; b /= n;
  return { luma: Math.round((0.2126 * r + 0.7152 * g + 0.0722 * b) * 100) / 100, r: Math.round(r * 100) / 100, g: Math.round(g * 100) / 100, b: Math.round(b * 100) / 100 };
}

/** Mean absolute difference per channel (0–255) between two same-size RGBA images, and the share of pixels that differ by
 *  more than `threshold` on any channel. */
export function pixelDiff(a: Uint8ClampedArray | Uint8Array, b: Uint8ClampedArray | Uint8Array, threshold = 12): { mean: number; changedShare: number } {
  const n = Math.min(a.length, b.length);
  let sum = 0, changed = 0, px = 0;
  for (let i = 0; i + 3 < n; i += 4) {
    const dr = Math.abs(a[i]! - b[i]!), dg = Math.abs(a[i + 1]! - b[i + 1]!), db = Math.abs(a[i + 2]! - b[i + 2]!);
    sum += (dr + dg + db) / 3;
    if (Math.max(dr, dg, db) > threshold) changed++;
    px++;
  }
  return { mean: px ? Math.round((sum / px) * 100) / 100 : 0, changedShare: px ? Math.round((changed / px) * 1000) / 1000 : 0 };
}
