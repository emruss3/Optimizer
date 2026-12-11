import { describe, expect, it } from 'vitest';
import { BufferGeometry, Float32BufferAttribute } from 'three';
import type { RenderSlab } from '../ui/renderModel';
import { approachGeometry, curbOnGround, curbTopOnMesh, CURB_STATION_TOL_M, cutGround, keptStations, planCurb, poolBasinCut, seatDriveApron, streetDetails, vergeFringe, vergeSoil, walkScoring } from './streetDetails';

describe('street geometry', () => {
  it('meets the building threshold and the pavement on a slope', () => {
    const { anchor, concrete, joints } = approachGeometry('walk', 'A', {
      start: [0, 0], end: [9, 0], width: 1.4, threshold: 0.17, pavement: 0.3, kind: 'walk',
    }, 0.7, x => -x / 6);
    expect(anchor.threshold[2]).toBeCloseTo(0.87);
    expect(anchor.connection[2]).toBeCloseTo(-1.2);
    expect(concrete!.getAttribute('position').count).toBeGreaterThan(90);
    expect(joints).toBeNull(); // step risers are geometry
    const tint = concrete!.getAttribute('groundTint');
    expect(tint.count).toBe(concrete!.getAttribute('position').count);
    expect(Math.min(...tint.array)).toBeLessThan(0.8);
  });

  it('lays a long apron\'s joints level in gaps of its top on the single mesh, so no top lies over another (no flicker)', () => {
    const apron = { start: [0, 0] as [number, number], end: [6, 0] as [number, number], width: 3, threshold: 0.1, pavement: 0, kind: 'apron' as const };
    // the area of every top facing up, by the plan's square foot, and how many of them lie over another within 1/4 in
    const tops = (g: BufferGeometry | null) => {
      const out: number[][] = [];
      if (!g) return out;
      const p = g.getAttribute('position'), idx = g.getIndex();
      const n = idx ? idx.count : p.count, at = (k: number) => (idx ? idx.getX(k) : k);
      for (let t = 0; t < n; t += 3) {
        const a = at(t), b = at(t + 1), c = at(t + 2);
        const ux = p.getX(b) - p.getX(a), uy = p.getY(b) - p.getY(a), vx = p.getX(c) - p.getX(a), vy = p.getY(c) - p.getY(a), area = (ux * vy - uy * vx) / 2;
        if (Math.abs(area) > 1e-9 && Math.abs(p.getZ(a) - p.getZ(b)) < 0.1 && Math.abs(p.getZ(a) - p.getZ(c)) < 0.1) out.push([Math.abs(area), (p.getX(a) + p.getX(b) + p.getX(c)) / 3, (p.getZ(a) + p.getZ(b) + p.getZ(c)) / 3]);
      }
      return out;
    };
    const overlap = (flush: boolean) => {
      const m = approachGeometry('apron', 'A', apron, 0, () => 0, undefined, undefined, 0, flush);
      const slab = tops(m.concrete), joint = tops(m.joints);
      const area = [...slab, ...joint].reduce((s, t) => s + t[0]!, 0);
      return { joints: joint.length, extra: area - 6 * 3 };
    };
    // laid 1/16 in over the top, the joints doubled the slab under them; level in its gaps, the tops add up to the slab
    expect(overlap(false).extra).toBeGreaterThan(0.05);
    const flush = overlap(true);
    expect(flush.joints).toBeGreaterThan(0);
    expect(Math.abs(flush.extra)).toBeLessThan(1e-6);
  });

  it('backs a short house stoop with one real riser and leaves a flush grass edge', () => {
    const { anchor, concrete, joints } = approachGeometry('entry', 'A', {
      start: [0, 0], end: [.73, 0], width: 1.07, threshold: .30, pavement: .169, kind: 'walk',
    }, 0, () => 0, { lawnOffset: .14 });
    expect(anchor.connection[2]).toBeCloseTo(.169);
    expect(anchor.threshold[2]).toBeCloseTo(.30);
    expect(joints).toBeNull();
    const p = concrete!.getAttribute('position'), mid: number[] = [];
    for (let i = 0; i < p.count; i++) if (Math.abs(p.getX(i) - .365) < 1e-4) mid.push(p.getZ(i));
    expect(mid.some(z => Math.abs(z - .30) < 1e-4)).toBe(true);
    expect(mid.some(z => Math.abs(z - .169) < 1e-4)).toBe(true);
  });

  it('does not generate a pavement lip from a nonexistent raised lawn in a catalog scene', () => {
    const { concrete, anchor } = approachGeometry('garage', 'A', {
      start: [0, 0], end: [.28, 0], width: 2.8, threshold: .10, pavement: .052, kind: 'apron',
    }, 0, () => 0, { lawnOffset: 0 });
    const p = concrete!.getAttribute('position');
    expect(Math.max(...Array.from({ length:p.count }, (_, i) => p.getZ(i)))).toBeCloseTo(.10);
    expect(anchor.connection[2]).toBeCloseTo(.052);
  });

  it('breaks the raised curb and sidewalk where a driveway crosses it', () => {
    const pieces = streetDetails([[0, 0], [18, 0]], (x, y) => x > 6 && x < 12 && y > 0);
    expect(pieces.map(p => p.part)).toEqual(['asphalt', 'curb', 'walk', 'joint']);
    for (const piece of pieces.filter(p => p.part !== 'asphalt')) {
      const p = piece.geometry.getAttribute('position');
      for (let i = 0; i < p.count; i++) {
        if (p.getY(i) > 0) expect(p.getX(i) > 7 && p.getX(i) < 11).toBe(false);
      }
    }
  });

  it('keeps one crossfall on a flush crossing but does not run a curb across the drive', () => {
    const opening = (x: number, y: number) => x > 6 && x < 12 && y > 0;
    const pieces = streetDetails([[0, 0], [18, 0]], opening, opening);
    const walk = pieces.find(p => p.part === 'walk')!.geometry.getAttribute('position');
    let near = -Infinity, far = -Infinity;
    for (let i = 0; i < walk.count; i++) {
      if (walk.getX(i) < 7 || walk.getX(i) > 11) continue;
      if (Math.abs(walk.getY(i) - 5.25) < 1e-4) near = Math.max(near, walk.getZ(i));
      if (Math.abs(walk.getY(i) - 6.6) < 1e-4) far = Math.max(far, walk.getZ(i));
    }
    expect(near).toBeCloseTo(.22,5);
    expect(far).toBeCloseTo(.24,5);
    const curb = pieces.find(p => p.part === 'curb')!.geometry.getAttribute('position');
    for (let i = 0; i < curb.count; i++) expect(opening(curb.getX(i),curb.getY(i)) && curb.getX(i) > 6.02 && curb.getX(i) < 11.98).toBe(false);
  });

  it('ends the sidewalk at the driveway footprint, not at the next full concrete panel', () => {
    const lo = 3.83, hi = 6.16;
    const parts = streetDetails([[0, 0], [11, 0]], (x, y) => x >= lo && x <= hi && y > 0 && y < 7);
    const p = parts.find(m => m.part === 'walk')!.geometry.getAttribute('position');
    let before = -Infinity, after = Infinity;
    for (let i = 0; i < p.count; i++) {
      if (p.getY(i) < 0) continue;
      const x = p.getX(i);
      expect(x < lo || x > hi).toBe(true);
      if (x < lo) before = Math.max(before, x);
      if (x > hi) after = Math.min(after, x);
    }
    expect(lo - before).toBeLessThan(0.01);
    expect(after - hi).toBeLessThan(0.01);
  });

  it('keeps the crown and gutter inside the modeled cross section with continuous material UVs', () => {
    const road = streetDetails([[0, 0], [7, 0], [14, 0]], () => false).find(p => p.part === 'asphalt')!.geometry;
    const p = road.getAttribute('position'), uv = road.getAttribute('uv'), color = road.getAttribute('groundTint');
    let atCenter = 0, atEdge = 0;
    for (let i = 0; i < p.count; i++) {
      const d = Math.abs(p.getY(i));
      expect(d).toBeLessThanOrEqual(3.56);
      expect(uv.getX(i)).toBeCloseTo(p.getX(i));
      if (d < 0.01) atCenter = Math.max(p.getZ(i), atCenter);
      if (d > 3.5) atEdge = Math.max(p.getZ(i), atEdge);
    }
    expect(atCenter - atEdge).toBeCloseTo(0.041, 4);
    expect(new Set(Array.from(color.array)).size).toBeGreaterThan(4);
  });

  it('scores only unobstructed sidewalks and limits verge detail to the near view', () => {
    const line = [[-20, 0], [20, 0]];
    const apron = (x: number) => x > -2 && x < 2;
    const scores = walkScoring(line, 1.5, 0.26, apron)!.getAttribute('position');
    for (let i = 0; i < scores.count; i++) expect(apron(scores.getX(i))).toBe(false);
    const blades = vergeFringe(line, apron, 64)!.getAttribute('position');
    expect(blades.count).toBeLessThanOrEqual(64 * 3);
    for (let i = 0; i < blades.count; i++) {
      expect(Math.abs(blades.getY(i))).toBeGreaterThan(4.0);
      expect(Math.abs(blades.getY(i))).toBeLessThan(5.23);
    }
    expect(vergeFringe([[250, 0], [420, 0]], () => false, 64)).toBeNull();
    expect(vergeFringe(line, () => true, 64)).toBeNull();
    expect(vergeFringe(line, () => false, 0)).toBeNull();
  });

  it('gives exposed soil a taper, limits its mesh, and leaves a driveway opening clear', () => {
    const path = [[-16, 0], [16, 0]];
    const covered = (x: number) => x > -3 && x < 3;
    const g = vergeSoil(path, covered, 108)!;
    const a = g.getAttribute('position');
    expect(a.count).toBeGreaterThan(0);
    expect(a.count).toBeLessThanOrEqual(324);
    for (let i = 0; i < a.count; i++) {
      const y = Math.abs(a.getY(i));
      expect(y).toBeGreaterThan(4.01);
      expect(y).toBeLessThan(5.22);
      expect(covered(a.getX(i))).toBe(false);
      expect(a.getZ(i)).toBeLessThan(0.10);
    }
    expect(vergeSoil(path, () => true, 108)).toBeNull();
    expect(vergeSoil([[130,30],[330,30]], () => false, 108)).toBeNull();
  });

  it('seats only the public-street end of a driveway without moving its footprint', () => {
    const g = new BufferGeometry().setAttribute('position', new Float32BufferAttribute([
      0, 3.55, .32, 2, 3.55, .32, 1, 10, .32,
    ], 3));
    const vertices = seatDriveApron(g, (_, y) => y)!.getAttribute('position');
    expect(vertices.getY(0)).toBeCloseTo(3.55);
    expect(vertices.getZ(0)).toBeCloseTo(0.134);
    expect(vertices.getZ(1)).toBeCloseTo(0.134);
    expect(vertices.getZ(2)).toBeCloseTo(.32);
  });

  it('leaves the seam between connected pieces of pavement open', () => {
    expect(planCurb([[0, 0], [8, 0]], () => true)).toBeNull();
    const curb = planCurb([[0, 0], [8, 0]], (_x, y) => y < 0);
    expect(curb?.getAttribute('position').count).toBeGreaterThan(0);
  });
});

it('cuts turf over a recessed basin but leaves an elevated pool alone', () => {
  const pool: RenderSlab = {
    id: 'pool', building: true, part: 'base', label: 'Pool deck', surface: 'pool-water', color: [64, 164, 184, 255],
    elevation: 0.063, polygon: [[[0, 0, 0], [4, 3, 0], [1, 7, 0], [-3, 4, 0], [0, 0, 0]]],
  };
  const sheet = new BufferGeometry().setAttribute('position', new Float32BufferAttribute([
    -10, -10, 0.12, 10, -10, 0.12, 10, 10, 0.12,
    -10, -10, 0.12, 10, 10, 0.12, -10, 10, 0.12,
  ], 3));
  const cut = poolBasinCut(pool)!;
  const coords = cutGround(sheet, [cut]).getAttribute('position');
  let area = 0;
  for (let i = 0; i < coords.count; i += 3) {
    const x = (coords.getX(i) + coords.getX(i + 1) + coords.getX(i + 2)) / 3;
    const y = (coords.getY(i) + coords.getY(i + 1) + coords.getY(i + 2)) / 3;
    expect(cut.edges.every(edge => edge(x, y) > 1e-5)).toBe(false);
    area += Math.abs((coords.getX(i + 1) - coords.getX(i)) * (coords.getY(i + 2) - coords.getY(i))
      - (coords.getY(i + 1) - coords.getY(i)) * (coords.getX(i + 2) - coords.getX(i))) / 2;
  }
  expect(area).toBeCloseTo(375, 4);
  expect(poolBasinCut({ ...pool, polygon: pool.polygon.map(r => r.map(([x, y]) => [x!, y!, 4])) })).toBeNull();
});

describe('a curb on the single ground mesh', () => {
  const IN = 0.0254;
  it('stands 6 in over a court or a drive whatever the ground behind it, and is a street\'s own curb step where the plan has one', () => {
    // a court's curb: the tie-in behind it stands 7 in or 4 in over the paving, and the curb is 6 in all the same
    for (const behind of [7, 4, 6.5, 0]) expect((curbTopOnMesh(1, 1 + behind * IN, false) - 1) / IN).toBeCloseTo(6, 6);
    // a designed street's curb is the plan's step where that is a curb's (6 1/2 in, 7 3/4 in)
    expect((curbTopOnMesh(1, 1 + 6.5 * IN, true) - 1) / IN).toBeCloseTo(6.5, 6);
    expect((curbTopOnMesh(1, 1 + 7.75 * IN, true) - 1) / IN).toBeCloseTo(7.75, 6);
    // and wherever the plan steps up from the street by 1 in or more, its step (the walk graded 10 in or 4 in over the
    // street: 4701 Bowfield Dr's plan does both), but 6 in where it does not step up (none, 1/2 in, a drop)
    for (const behind of [10, 4, 1]) expect((curbTopOnMesh(1, 1 + behind * IN, true) - 1) / IN).toBeCloseTo(behind, 6);
    for (const behind of [0, 0.5, -3]) expect((curbTopOnMesh(1, 1 + behind * IN, true) - 1) / IN).toBeCloseTo(6, 6);
  });
});

describe('the stations a curb on the single ground mesh is built at', () => {
  const IN = 0.0254;
  // the curb's top read at every station: the line straight 20 ft along a road graded on one plane, then a 2 in hump
  const heights = (x: number) => 1 + 0.02 * x + (x > 6 && x < 8 ? 0.05 * Math.sin(Math.PI * (x - 6) / 2) : 0);
  const at = (x: number) => ({ road: heights(x), top: heights(x) + 6 * IN, back: heights(x) + 6.5 * IN });
  const tops = (g: ReturnType<typeof curbOnGround>) => {
    // (the points of the rounded top, 1 3/4 in to 6 in behind the line)
    const a = g!.getAttribute('position'), out: Array<[number, number]> = [];
    for (let i = 0; i < a.count; i++) if (Math.abs(a.getY(i)) > 0.04 && Math.abs(a.getY(i)) < 0.155) out.push([a.getX(i), a.getZ(i)]);
    return out;
  };
  it('leaves out the stations a straight run between its neighbours draws within 1/16 in, and keeps the rest', () => {
    const line = [[0, 0], [12, 0]];
    const every = curbOnGround(line, x => at(x), undefined, 0.5, 0)!, kept = curbOnGround(line, x => at(x))!;
    const n = (g: typeof every) => g.getAttribute('position').count / 3;
    // (24 stations read: on the plane the run is one piece, over the hump it keeps its stations)
    expect(n(kept)).toBeLessThan(n(every) / 2);
    // every station read lies within the tolerance of the curb as built: the top at x is read off the built top
    const topAt = (pts: Array<[number, number]>, x: number) => {
      // (the highest point of the built top in a thin slice at x)
      let best = -Infinity;
      for (const [px, pz] of pts) if (Math.abs(px - x) < 1e-6) best = Math.max(best, pz);
      return best;
    };
    const built = tops(kept);
    const xs = [...new Set(built.map(([x]) => +x.toFixed(6)))].sort((a, b) => a - b);
    for (let j = 0; j <= 24; j++) {
      const x = j * 0.5, i = xs.findIndex(v => v >= x - 1e-6), x0 = xs[Math.max(0, i - (xs[i]! > x + 1e-6 ? 1 : 0))]!, x1 = xs[Math.min(xs.length - 1, i)]!;
      const z = x1 > x0 ? topAt(built, x0) + (topAt(built, x1) - topAt(built, x0)) * (x - x0) / (x1 - x0) : topAt(built, x0);
      expect(Math.abs(z - (heights(x) + 6 * IN))).toBeLessThanOrEqual(CURB_STATION_TOL_M + 1e-9);
    }
  });
  it('keeps the first and last station and a station where any point of the section bends', () => {
    const flat = Array.from({ length: 10 }, (_, j) => [[0, j * 0.01, 0], [0.2, j * 0.01 + 0.15, 0]] as Array<[number, number, number]>);
    expect(keptStations(flat, 1e-4)).toEqual([0, 9]);
    // (the back alone bends at station 5)
    const bent = flat.map((s, j) => [s[0]!, [0.2, s[1]![1] + (j === 5 ? 0.01 : 0), 0]] as Array<[number, number, number]>);
    expect(keptStations(bent, 1e-4)).toEqual([0, 4, 5, 6, 9]);
  });
});
