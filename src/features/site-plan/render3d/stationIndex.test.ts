import { describe, expect, it } from 'vitest';
import { nearestStation, stationIndex, type StreetProfile } from './streetDesign';

/** The station lookup as it was before it skipped cells (bd0a0e66): every cell of each ring searched in order, every
 *  segment in each cell measured, the first of equals kept; past six rings, the full scan. */
function reference(profiles: StreetProfile[], cell = 16): (x: number, y: number) => { z: number; d: number } | null {
  type Seg = { ax: number; ay: number; bx: number; by: number; za: number; zb: number };
  const segs: Seg[] = [];
  for (const pr of profiles) for (let i = 0; i < pr.pts.length - 1; i++) {
    const a = pr.pts[i]!, b = pr.pts[i + 1]!;
    segs.push({ ax: a[0], ay: a[1], bx: b[0], by: b[1], za: pr.design[i]!, zb: pr.design[i + 1]! });
  }
  if (!segs.length) return () => null;
  const buckets = new Map<number, Seg[]>();
  const key = (i: number, j: number) => i * 1_000_003 + j;
  for (const s of segs) {
    const i0 = Math.floor(Math.min(s.ax, s.bx) / cell), i1 = Math.floor(Math.max(s.ax, s.bx) / cell);
    const j0 = Math.floor(Math.min(s.ay, s.by) / cell), j1 = Math.floor(Math.max(s.ay, s.by) / cell);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const k = key(i, j); const l = buckets.get(k); if (l) l.push(s); else buckets.set(k, [s]); }
  }
  return (x: number, y: number) => {
    const ci = Math.floor(x / cell), cj = Math.floor(y / cell);
    let best = Infinity, z = 0;
    for (let r = 0; r <= 6; r++) {
      for (let i = ci - r; i <= ci + r; i++) for (let j = cj - r; j <= cj + r; j++) {
        if (r > 0 && i > ci - r && i < ci + r && j > cj - r && j < cj + r) continue;
        const l = buckets.get(key(i, j));
        if (!l) continue;
        for (const s of l) {
          const dx = s.bx - s.ax, dy = s.by - s.ay, l2 = dx * dx + dy * dy || 1;
          const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (y - s.ay) * dy) / l2));
          const d = Math.hypot(x - (s.ax + dx * t), y - (s.ay + dy * t));
          if (d < best) { best = d; z = s.za + (s.zb - s.za) * t; }
        }
      }
      if (best <= r * cell) return { z, d: best };
    }
    return nearestStation(profiles, x, y);
  };
}

describe('stationIndex', () => {
  it('answers as the full cell search did, the same street level where two profiles meet at a shared end point', () => {
    // (profiles that share end points are exactly as near at and around those points: the level kept is the one the full
    // search measured first. Skipping a far cell measured another first: 296 of the 240,000 queries here kept the other.)
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    let differ = 0, total = 0;
    for (let trial = 0; trial < 600; trial++) {
      const nodes = Array.from({ length: 6 }, () => [Math.round(rnd() * 200 - 100), Math.round(rnd() * 200 - 100)] as [number, number]);
      const profiles: StreetProfile[] = [];
      for (let p = 0; p < 4; p++) {
        const a = nodes[Math.floor(rnd() * 6)]!, b = nodes[Math.floor(rnd() * 6)]!;
        const mid: [number, number] = [Math.round((a[0] + b[0]) / 2 + rnd() * 40 - 20), Math.round((a[1] + b[1]) / 2 + rnd() * 40 - 20)];
        profiles.push({ pts: [a, mid, b], design: [rnd() * 10, rnd() * 10, rnd() * 10] } as unknown as StreetProfile);
      }
      const old = reference(profiles), now = stationIndex(profiles);
      for (let q = 0; q < 400; q++) {
        const near = q < 100;
        const x = near ? nodes[q % 6]![0] + Math.round(rnd() * 20 - 10) : rnd() * 300 - 150;
        const y = near ? nodes[q % 6]![1] + Math.round(rnd() * 20 - 10) : rnd() * 300 - 150;
        const a = old(x, y), b = now(x, y);
        total++;
        if (a?.z !== b?.z || a?.d !== b?.d) differ++;
      }
    }
    expect(total).toBe(240_000);
    expect(differ).toBe(0);
  });
  it('takes each 4 m square\'s segments from its 16 m square: the same level and distance as the full cell search, on long winding profiles', () => {
    // (profiles of hundreds of short segments, as a designed street's are: a 4 m square near them can be nearest to many,
    // and its list is taken from the 16 m square's list, not from every segment)
    let seed = 19;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    let differ = 0, total = 0;
    for (let trial = 0; trial < 20; trial++) {
      const profiles: StreetProfile[] = [];
      for (let p = 0; p < 5; p++) {
        let x = rnd() * 200 - 100, y = rnd() * 200 - 100, h = rnd() * Math.PI * 2;
        const pts: Array<[number, number]> = [[x, y]], design = [rnd() * 10];
        for (let k = 0; k < 120; k++) { h += (rnd() - 0.5) * 0.5; x += Math.cos(h) * (1 + rnd() * 2); y += Math.sin(h) * (1 + rnd() * 2); pts.push([x, y]); design.push(design[k]! + rnd() - 0.5); }
        profiles.push({ pts, design } as unknown as StreetProfile);
      }
      const old = reference(profiles), now = stationIndex(profiles);
      for (let q = 0; q < 3000; q++) {
        const x = rnd() * 360 - 180, y = rnd() * 360 - 180, a = old(x, y), b = now(x, y);
        total++;
        if (a?.z !== b?.z || a?.d !== b?.d) differ++;
      }
    }
    expect(total).toBe(60_000);
    expect(differ).toBe(0);
  });
});
