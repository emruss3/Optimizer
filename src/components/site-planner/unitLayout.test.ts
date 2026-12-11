import { describe, it, expect } from 'vitest';
import { computeFloorplate, UNIT_COLORS } from './unitLayout';

// 61×18m bar (200×60ft), axis-aligned, closed ring
const bar = (w = 61, d = 18, x0 = 0, y0 = 0) => [
  [x0, y0],
  [x0 + w, y0],
  [x0 + w, y0 + d],
  [x0, y0 + d],
  [x0, y0],
];

const mix = [
  { type: 'studio', count: 6, avgSqft: 550 },
  { type: '1br', count: 24, avgSqft: 700 },
  { type: '2br', count: 21, avgSqft: 1100 },
  { type: '3br', count: 9, avgSqft: 1600 },
];

const SQFT_PER_SQM = 10.7639;

describe('computeFloorplate', () => {
  it('turns a link between two parallel bars across them, homes on its outside walls, not a block of back-of-house rooms', () => {
    // 2622 W Heiman, Building A (owner, 12-08: "You designed way too many stairs or whatever those grey boxes"): two
    // wings joined by a link 20 m along them and 12 m deep, both its long sides against the wings
    const z = [[0, 0], [87, 0], [87, 20], [55, 20], [55, 32], [110, 32], [110, 52], [30, 52], [30, 32], [35, 32], [35, 20], [0, 20], [0, 0]];
    const fp = computeFloorplate(z, mix, 5);
    // back-of-house is the windowless junction pockets only: under a tenth of the floor (it was 17%)
    const area = (r: number[][]) => Math.abs(r.reduce((t, p, i) => { const q = r[(i + 1) % r.length]!; return t + p[0]! * q[1]! - q[0]! * p[1]!; }, 0)) / 2;
    const boh = fp.services.reduce((t, r) => t + area(r.ring), 0);
    expect(boh / area(z)).toBeLessThan(0.1);
    // homes in the link, on its outside walls
    expect(fp.units.some(u => u.center[1] > 20.5 && u.center[1] < 31.5)).toBe(true);
  });

  it('sets the elevators against a stair, with no room jammed between, and stacks no amenity on every floor', () => {
    // owner, 12-08 (2622 W Heiman, Building C): "You would also probably put the stairs next to the elevator, not try
    // and jam a room between" and "You wouldn't carry an amenity stack all the way through a building"
    for (const len of [40, 61, 80, 100]) {
      const fp = computeFloorplate(bar(len), mix, 5);
      const bank = fp.cores.find(c => c.kind === 'elevator-bank')!;
      const xs = (c: { ring: number[][] }) => [Math.min(...c.ring.map(p => p[0]!)), Math.max(...c.ring.map(p => p[0]!))];
      const [b0, b1] = xs(bank);
      const touching = fp.cores.filter(c => c.kind === 'stair').some(c => { const [s0, s1] = xs(c); return Math.abs(s1! - b0!) < 1e-6 || Math.abs(s0! - b1!) < 1e-6; });
      // beside a stair, or at the middle where that holds more homes: never with a leftover room jammed between
      expect(touching || fp.services.length === 0).toBe(true);
      expect(fp.services.some(r => r.name === 'Resident amenity')).toBe(false);
    }
  });

  it('slices a bar into typed units on two banks with two inboard cores', () => {
    const fp = computeFloorplate(bar(), mix, 4);
    expect(fp.cores.every(c=>c.location==='inboard')).toBe(true);
    expect(fp.cores.map(c=>c.kind).sort()).toEqual(['elevator-bank','stair','stair']);
    // a three-story walk-up has its stairs and no elevator (owner, 12-09)
    expect(computeFloorplate(bar(), mix, 3).cores.map(c=>c.kind)).toEqual(['stair','stair']);
    expect(fp.cores.every(c=>c.ring.every(([x])=>x>7&&x<54))).toBe(true);
    expect(fp.units.length).toBeGreaterThan(6);
    // Only known types, each with a color + label
    for (const u of fp.units) {
      expect(UNIT_COLORS[u.type]).toBeDefined();
      expect(['Studio', '1 Bed', '2 Bed', '3 Bed']).toContain(u.label);
    }
    // All unit geometry stays inside the footprint bbox
    for (const u of fp.units) {
      for (const [x, y] of u.ring) {
        expect(x).toBeGreaterThanOrEqual(-1e-6);
        expect(x).toBeLessThanOrEqual(61 + 1e-6);
        expect(y).toBeGreaterThanOrEqual(-1e-6);
        expect(y).toBeLessThanOrEqual(18 + 1e-6);
      }
    }
  });

  it('draws each unit at its fixed per-type area (proportional sizing)', () => {
    const fp = computeFloorplate(bar(), mix, 3);
    const bySqft: Record<string, number> = { studio: 550, '1br': 700, '2br': 1100, '3br': 1600 };
    for (const u of fp.units) {
      const xs = u.ring.map(p => p[0]);
      const ys = u.ring.map(p => p[1]);
      const areaSqft =
        (Math.max(...xs) - Math.min(...xs)) *
        (Math.max(...ys) - Math.min(...ys)) *
        SQFT_PER_SQM;
      // Near the type's nominal size. Homes in a stretch widen to meet the
      // next core so no window wall is left over; a short corner stretch that
      // fits only one studio can make it up to a quarter larger.
      expect(areaSqft).toBeGreaterThan(bySqft[u.type] * 0.9);
      expect(areaSqft).toBeLessThan(bySqft[u.type] * 1.25);
    }
  });

  it('re-fills dynamically: a longer bar yields more units, a shorter bar fewer', () => {
    const base = computeFloorplate(bar(61), mix, 3).units.length;
    const longer = computeFloorplate(bar(100), mix, 3).units.length;
    const shorter = computeFloorplate(bar(35), mix, 3).units.length;
    expect(longer).toBeGreaterThan(base);
    expect(shorter).toBeLessThan(base);
  });

  it('keeps roughly the mix proportions when filling a long bar', () => {
    const fp = computeFloorplate(bar(160), mix, 3);
    const byType: Record<string, number> = {};
    for (const u of fp.units) byType[u.type] = (byType[u.type] ?? 0) + 1;
    // 1br has the largest share of the mix (24 of 60) — it should dominate
    expect(byType['1br'] ?? 0).toBeGreaterThanOrEqual(byType['studio'] ?? 0);
    expect(byType['1br'] ?? 0).toBeGreaterThanOrEqual(byType['3br'] ?? 0);
    // Every type in the mix shows up on a bar this long
    for (const t of ['studio', '1br', '2br', '3br']) {
      expect(byType[t] ?? 0).toBeGreaterThan(0);
    }
  });

  it('units within a bank never overlap (disjoint x-ranges)', () => {
    const fp = computeFloorplate(bar(), mix, 3);
    // Group by bank via y of first corner (top bank y >= 9, bottom < 9)
    const banks: Record<string, Array<[number, number]>> = { top: [], bottom: [] };
    for (const u of fp.units) {
      const xs = u.ring.map(p => p[0]);
      const ys = u.ring.map(p => p[1]);
      const key = Math.min(...ys) >= 9 ? 'top' : 'bottom';
      banks[key].push([Math.min(...xs), Math.max(...xs)]);
    }
    for (const spans of Object.values(banks)) {
      spans.sort((a, b) => a[0] - b[0]);
      for (let i = 1; i < spans.length; i++) {
        expect(spans[i][0]).toBeGreaterThanOrEqual(spans[i - 1][1] - 1e-6);
      }
    }
  });

  it('handles rotation: unit rings follow the bar angle', () => {
    const rot = (deg: number) => ([x, y]: number[]) => {
      const r = (deg * Math.PI) / 180;
      return [x * Math.cos(r) - y * Math.sin(r), x * Math.sin(r) + y * Math.cos(r)];
    };
    const fp = computeFloorplate(bar().map(rot(35)), mix, 3);
    expect(fp.units.length).toBeGreaterThan(4);
    // A unit's long edge should be perpendicular-ish to the 35° axis — just
    // sanity-check geometry is finite and closed.
    for (const u of fp.units) {
      expect(u.ring[0]).toEqual(u.ring[u.ring.length - 1]);
      for (const [x, y] of u.ring) {
        expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
      }
    }
  });

  it('fails soft on degenerate input', () => {
    expect(computeFloorplate([], mix, 3).units).toHaveLength(0);
    expect(computeFloorplate(bar(), undefined, 3).units).toHaveLength(0);
    expect(computeFloorplate(bar(4, 3), mix, 3).units).toHaveLength(0); // too small
    expect(computeFloorplate(bar(), [], 3).units).toHaveLength(0);
  });
});


// Owner, 2026-12-08: "You wouldn't have unused room on a floorplate." Every
// point of the plate is a home, a core, a named room or the corridor.
describe('computeFloorplate — no unused room', () => {
  const inRing = (x: number, y: number, ring: number[][]) => {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i]!, [xj, yj] = ring[j]!;
      if ((yi! > y) !== (yj! > y) && x < (xj! - xi!) * (y - yi!) / (yj! - yi!) + xi!) inside = !inside;
    }
    return inside;
  };
  const nearSegment = (x: number, y: number, [a, b]: [number[], number[]], r: number) => {
    const dx = b[0]! - a[0]!, dy = b[1]! - a[1]!, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((x - a[0]!) * dx + (y - a[1]!) * dy) / l2)) : 0;
    return Math.hypot(x - a[0]! - t * dx, y - a[1]! - t * dy) <= r + 1e-6;
  };
  const shapes: Record<string, number[][]> = {
    slab: bar(),
    L: [[0, 0], [80, 0], [80, 20], [20, 20], [20, 70], [0, 70], [0, 0]],
    E: [[0, 0], [100, 0], [100, 20], [20, 20], [20, 40], [80, 40], [80, 60], [20, 60], [20, 80], [90, 80], [90, 100], [0, 100], [0, 0]],
    U: [[0, 0], [90, 0], [90, 70], [70, 70], [70, 20], [20, 20], [20, 70], [0, 70], [0, 0]],
  };
  for (const [name, ring] of Object.entries(shapes)) {
    it(`leaves no blank floor in a ${name} plate`, () => {
      const fp = computeFloorplate(ring, mix, 4);
      const rooms = [...fp.units.map(u => u.ring), ...fp.cores.map(c => c.ring), ...fp.services.map(s => s.ring)];
      let total = 0, blank = 0;
      const xs = ring.map(p => p[0]!), ys = ring.map(p => p[1]!);
      for (let x = Math.min(...xs) + .25; x < Math.max(...xs); x += .5) for (let y = Math.min(...ys) + .25; y < Math.max(...ys); y += .5) {
        if (!inRing(x, y, ring)) continue;
        total++;
        if (rooms.some(r => inRing(x, y, r)) || fp.corridors.some(c => nearSegment(x, y, c, .85))) continue;
        blank++;
      }
      expect(total).toBeGreaterThan(1000);
      expect(blank / total).toBeLessThan(.002);
    });
  }
});

// 2026-09-04 (Eric, 2622 W Heiman): the plate is the BARS of the footprint,
// not the bounding box of the whole shape.
describe('computeFloorplate — bars of an L, E, or slab', () => {
  const dims = (u: { ring: number[][] }): [number, number] => {
    const xs = u.ring.map(p => p[0]);
    const ys = u.ring.map(p => p[1]);
    return [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
  };
  // a 20 m bar: (20 − 1.7 m corridor) / 2 = 9.15 m banks
  const BANK = (20 - 1.7) / 2;
  // an E: a 20 m spine 100 m tall with three 20 m arms
  const E = [[0, 0], [100, 0], [100, 20], [20, 20], [20, 40], [80, 40], [80, 60], [20, 60], [20, 80], [90, 80], [90, 100], [0, 100], [0, 0]];
  // an L: a 20 × 70 spine with an 80 m arm
  const L = [[0, 0], [80, 0], [80, 20], [20, 20], [20, 70], [0, 70], [0, 0]];

  it('reads an E as a spine and three arms, each with its own corridor', () => {
    const fp = computeFloorplate(E, mix, 4);
    expect(fp.bars).toHaveLength(4);
    expect(fp.corridors).toHaveLength(4);
    // Junction stairs at the wing meetings, plus any inboard stairs MF-6 adds for travel.
    expect(fp.cores.filter(c=>c.location==='junction').length).toBeGreaterThanOrEqual(3);
    expect(fp.cores.some(c=>c.kind==='elevator-bank')).toBe(true);
    expect(fp.cores.filter(c=>c.kind==='stair').length).toBeGreaterThanOrEqual(2);
    const stairs=fp.cores.filter(c=>c.kind==='stair').map(c=>c.center[1]);
    expect(Math.max(...stairs)-Math.min(...stairs)).toBeGreaterThan(60);
    // The inside pockets beside the cores are named back-of-house rooms, each
    // full bank deep with a door on the corridor.
    expect(fp.services.length).toBeGreaterThan(0);
    expect(fp.services.every(r=>!!r.name)).toBe(true);
    // the typical floor keeps only tenant storage in its windowless pockets: the trash and mechanical rooms are the ground
    // floor's (owner, 12-09)
    expect(fp.services.every(r=>r.name==='Resident storage')).toBe(true);
    const bounds=(ring:number[][])=>[0,1].map(i=>[Math.min(...ring.map(p=>p[i]!)),Math.max(...ring.map(p=>p[i]!))] as const);
    for(const room of fp.services){
      // one room a pocket (it used to be split into a row of rooms no building would give up)
      const a=bounds(room.ring);
      for(const other of [...fp.units.map(u=>u.ring),...fp.cores.map(c=>c.ring),...fp.services.filter(o=>o!==room).map(c=>c.ring)]){
        const c=bounds(other);
        expect(a.every(([lo,hi],i)=>Math.min(hi,c[i]![1])-Math.max(lo,c[i]![0])>1e-6)).toBe(false);
      }
    }
    // every unit is exactly a bank deep (across its bar) and a type wide along
    // it — never a 100 m sliver across the whole shape
    for (const u of fp.units) {
      const [w, h] = dims(u);
      const deep = Math.abs(w - BANK) < 0.05 ? h : Math.abs(h - BANK) < 0.05 ? w : null;
      expect(deep).not.toBeNull();
      expect(deep as number).toBeGreaterThanOrEqual(3);
      expect(deep as number).toBeLessThan(20);
    }
    expect(fp.units.length).toBeGreaterThan(20);
  });

  it('reads an L as two bars and uses the buried corner by the junction', () => {
    const fp = computeFloorplate(L, mix, 4);
    expect(fp.bars).toHaveLength(2);
    expect(fp.corridors).toHaveLength(2);
    expect(fp.cores.filter(c=>c.kind==='stair').map(c=>c.location).sort()).toEqual(['inboard','junction']);
    expect(fp.cores.find(c=>c.kind==='elevator-bank')?.location).toBe('junction');
  });

  it('a corridor runs along each bar, not across the courtyard', () => {
    const fp = computeFloorplate(E, mix, 3);
    // the spine's corridor is vertical at x = 10; the arms' are horizontal at y = 10 / 50 / 90
    const vertical = fp.corridors.filter(([a, b]) => Math.abs(a[0] - b[0]) < 1e-6);
    const horizontal = fp.corridors.filter(([a, b]) => Math.abs(a[1] - b[1]) < 1e-6);
    expect(vertical).toHaveLength(1);
    expect(Math.abs(vertical[0][0][0] - 10)).toBeLessThan(1e-6);
    expect(horizontal.map(([a]) => Math.round(a[1])).sort((p, q) => p - q)).toEqual([10, 50, 90]);
  });

  it('units of a plain bar are bank-deep and type-wide', () => {
    const fp = computeFloorplate(bar(61, 20), mix, 3);
    expect(fp.bars).toHaveLength(1);
    for (const u of fp.units) {
      const [w, h] = dims(u);
      expect(h).toBeCloseTo(BANK, 1);
      expect(w).toBeGreaterThanOrEqual(3);
    }
  });

  it('a slanted footprint still yields one bar of units', () => {
    const para = [[0, 0], [61, 0], [71, 18], [10, 18], [0, 0]];
    const fp = computeFloorplate(para, mix, 3);
    expect(fp.bars).toHaveLength(1);
    expect(fp.units.length).toBeGreaterThan(4);
  });
});

describe('a courtyard is open space, not rooms (owner note on 488614, 2026-12-01)', () => {
  // a 100 m x 70 m ring around a 60 m x 30 m courtyard: bars 20 m deep on every side
  const outer = [[0, 0], [100, 0], [100, 70], [0, 70], [0, 0]];
  const court = [[20, 20], [80, 20], [80, 50], [20, 50], [20, 20]];
  const mix = [{ type: '1br', count: 300, avgSqft: 750 }, { type: '2br', count: 150, avgSqft: 1100 }];
  const inCourt = (p: ArrayLike<number>) => { const x = p[0] ?? 0, y = p[1] ?? 0; return x > 20.5 && x < 79.5 && y > 20.5 && y < 49.5; };
  // a unit outline that reaches more than a metre into the courtyard on both axes
  const overlapsCourt = (ring: number[][]) => {
    const xs = ring.map(p => p[0] ?? 0), ys = ring.map(p => p[1] ?? 0);
    return Math.min(Math.max(...xs), 80) - Math.max(Math.min(...xs), 20) > 1 && Math.min(Math.max(...ys), 50) - Math.max(Math.min(...ys), 20) > 1;
  };

  it('places no unit, core or corridor inside the courtyard', () => {
    const plate = computeFloorplate(outer, mix, 5, [court]);
    expect(plate.units.length).toBeGreaterThan(20);
    expect(plate.units.filter(u => overlapsCourt(u.ring))).toHaveLength(0);
    expect(plate.cores.filter(c => inCourt(c.center))).toHaveLength(0);
    expect(plate.corridors.filter(([a, b]) => inCourt([((a?.[0] ?? 0) + (b?.[0] ?? 0)) / 2, ((a?.[1] ?? 0) + (b?.[1] ?? 0)) / 2]))).toHaveLength(0);
  });
  it('turns a nearly square courtyard endcap toward both hall junctions and fits window-side units',()=>{
    const outline=[[0,0],[100,0],[100,59],[0,59],[0,0]];
    const hole=[[20,20],[80,20],[80,39],[20,39],[20,20]];
    const plate=computeFloorplate(outline,mix,5,[hole]);
    expect(plate.corridors.some(([a,b])=>Math.abs(a[0]!-90)<.05&&Math.abs(b[0]!-90)<.05&&Math.abs(b[1]!-a[1]!)>30)).toBe(true);
    expect(plate.units.filter(u=>u.center[0]>80&&u.center[1]>20&&u.center[1]<39).length).toBeGreaterThan(1);
    expect(plate.units.filter(u=>overlapsCourt(u.ring)&&u.center[0]>80)).toHaveLength(0);
  });

  it('without the hole the same outline fills the middle, which is what the 2D view used to draw', () => {
    const plate = computeFloorplate(outer, mix, 5);
    expect(plate.units.some(u => overlapsCourt(u.ring))).toBe(true);
  });
});

describe('one corridor system, a window wall for every unit (owner, 12-04)', () => {
  // an L: a 60 x 20 m spine along x and a 20 x 40 m arm rising from its west end
  const L = [[0, 0], [60, 0], [60, 20], [20, 20], [20, 60], [0, 60], [0, 0]];
  const mix = [{ type: 'studio', count: 10, avgSqft: 550 }, { type: '1br', count: 30, avgSqft: 700 }, { type: '2br', count: 20, avgSqft: 1100 }, { type: '3br', count: 5, avgSqft: 1600 }];
  const plate = computeFloorplate(L, mix, 1);
  const bbox = (ring: number[][]) => ({ x1: Math.min(...ring.map(p => p[0])), x2: Math.max(...ring.map(p => p[0])), y1: Math.min(...ring.map(p => p[1])), y2: Math.max(...ring.map(p => p[1])) });

  it('runs the arm corridor on to the spine corridor', () => {
    expect(plate.corridors.length).toBeGreaterThanOrEqual(2);
    const spine = plate.corridors.find(([a, b]) => Math.abs(a[1] - b[1]) < 0.01 && Math.abs(a[0] - b[0]) > 30)!;
    const arm = plate.corridors.find(c => c !== spine)!;
    const spineY = spine[0][1];
    // one end of the arm's corridor lies on the spine's corridor line
    expect(Math.min(Math.abs(arm[0][1] - spineY), Math.abs(arm[1][1] - spineY))).toBeLessThan(0.05);
  });

  it('puts no unit where the arm meets the spine (its window wall would face inside the building)', () => {
    const buried = plate.units.filter(u => { const b = bbox(u.ring); return b.y1 >= 10 && b.y2 <= 20.01 && b.x1 < 19.5; });
    expect(buried).toHaveLength(0);
  });

  it('reserves the two inside pockets without blocking the connecting hallway',()=>{
    const core=plate.cores.find(c=>c.location==='junction')!;
    expect(core).toBeDefined();
    const spaces=[...plate.cores.filter(c=>c.location==='junction'),...plate.services];
    const arm=plate.corridors.find(([a,b])=>Math.abs(a[0]-b[0])<.01)!;
    const halfWidth=.85, x=arm[0][0];
    for(const space of spaces){
      const b=bbox(space.ring);
      expect(b.x1).toBeGreaterThanOrEqual(-1e-6);
      expect(b.x2).toBeLessThanOrEqual(20+1e-6);
      expect(b.y1).toBeCloseTo(10.85,6);
      expect(b.y2).toBeCloseTo(20,6);
      expect(b.x2<=x-halfWidth+1e-6 || b.x1>=x+halfWidth-1e-6).toBe(true);
      for(const unit of plate.units){
        const u=bbox(unit.ring);
        expect(Math.min(b.x2,u.x2)-Math.max(b.x1,u.x1)>1e-6 && Math.min(b.y2,u.y2)-Math.max(b.y1,u.y1)>1e-6).toBe(false);
      }
    }
  });

  it('gives each unit the frontage for its living room and bedrooms on the outside wall', () => {
    const need: Record<string, number> = { studio: 14, '1br': 24, '2br': 34, '3br': 44 };
    const spineUnits = plate.units.filter(u => bbox(u.ring).y2 <= 20.01);
    expect(spineUnits.length).toBeGreaterThan(0);
    for (const u of spineUnits) { const b = bbox(u.ring); expect((b.x2 - b.x1) / 0.3048).toBeGreaterThanOrEqual(need[u.type]! - 0.01); }
  });
});

describe('engine building code', () => {
  const ring = (w: number, d: number) => [[0, 0], [w, 0], [w, d], [0, d], [0, 0]];
  const mix = [{ type: '1br', count: 60, avgSqft: 700 }, { type: '2br', count: 30, avgSqft: 1000 }];
  it('draws the engine\'s exit stairs and no elevator on a 3-story walk-up', () => {
    const plate = computeFloorplate(ring(60, 20), mix, 3, [], null, { exitStairs: 2, elevator: false });
    expect(plate.cores.filter(c => c.kind === 'stair')).toHaveLength(2);
    expect(plate.cores.some(c => c.kind === 'elevator-bank')).toBe(false);
  });
  it('keeps one stair where the engine allows a single exit', () => {
    const plate = computeFloorplate(ring(60, 20), mix, 3, [], null, { exitStairs: 1, elevator: false });
    expect(plate.cores.filter(c => c.kind === 'stair').length).toBeLessThanOrEqual(1);
  });
  it('follows the engine on the elevator, not the story count', () => {
    const plate = computeFloorplate(ring(60, 20), mix, 4, [], null, { exitStairs: 2, elevator: false });
    expect(plate.cores.some(c => c.kind === 'elevator-bank')).toBe(false);
  });
});

// Site audit 12-10, MF-6: exit-access travel (IBC Table 1017.2, 250 ft sprinklered R-2).
describe('computeFloorplate: exit travel distance (MF-6)', () => {
  const ring = (w: number, d: number) => [[0, 0], [w, 0], [w, d], [0, d], [0, 0]];
  const mix = [{ type: '1br', count: 200, avgSqft: 700 }, { type: '2br', count: 100, avgSqft: 1000 }];

  it('uses the 250 ft sprinklered Group R limit, not the 125 ft single-exit figure', () => {
    const plate = computeFloorplate(ring(60, 20), mix, 5, [], null, { exitStairs: 2, elevator: true });
    expect(plate.exitTravel?.limits.exitTravelFt).toBe(250);
    expect(plate.exitTravel?.limits.deadEndFt).toBe(50);
  });

  it('adds stairs on a ~900 ft bar so worst travel is at or under 250 ft', () => {
    // 280 m ≈ 919 ft centreline; two end stairs leave the middle ~460 ft out.
    const plate = computeFloorplate(ring(280, 20), mix, 5, [], null, { exitStairs: 2, elevator: true });
    const stairs = plate.cores.filter(c => c.kind === 'stair').length;
    expect(stairs).toBeGreaterThan(2);
    expect(plate.exitTravel?.measure?.worstTravelFt).not.toBeNull();
    expect(plate.exitTravel!.measure!.worstTravelFt!).toBeLessThanOrEqual(250);
    expect(plate.exitTravel!.stairsPlaced).toBe(stairs);
    expect(plate.exitTravel!.stairsPlaced).toBeGreaterThan(plate.exitTravel!.minExitStairs);
    // Stairs take corridor frontage; the plate may still hold the same home count by widening.
    expect(plate.exitTravel!.homesCostOnPlate).toBe(plate.exitTravel!.homesAtMinExits - plate.units.length);
    expect(plate.exitTravel!.homesCostOnPlate).toBeGreaterThanOrEqual(0);
  });

  it('on a U the size of 1023 21st Ave N, brings travel within 250 ft and counts the homes stairs cost', () => {
    // Simplified U in metres (~ matching the 61k SF podium arms).
    const U = [
      [0, 0], [90, 0], [90, 18], [18, 18], [18, 70], [90, 70], [90, 88], [0, 88], [0, 0],
    ];
    const plate = computeFloorplate(U, mix, 5, [], null, { exitStairs: 2, elevator: true });
    expect(plate.corridors.length).toBeGreaterThan(1);
    expect(plate.exitTravel?.limits.exitTravelFt).toBe(250);
    if (plate.exitTravel?.measure?.worstTravelFt != null) {
      expect(plate.exitTravel.measure.worstTravelFt).toBeLessThanOrEqual(250);
    }
    expect(plate.exitTravel!.stairsPlaced).toBeGreaterThanOrEqual(2);
  });
});

// Site audit 12-10, MF-1 (1023 21st Ave N): the engine's podium ring has walls a degree or two off square, two wall
// families 91.3 degrees apart and edges a few inches long. Laid out in one frame taken from one wall, most homes of the
// other arms poked through the facade or stood off it.
describe('computeFloorplate: a plate a degree or two off square', () => {
  const lean = Math.tan((1.3 * Math.PI) / 180);
  // the L of the suite above, its upright walls leaning 1.3 degrees, a 4 in jog in its long wall, and that wall
  // turning half a degree part way along
  const skew = ([x, y]: number[]): number[] => [x! - y! * lean, y!];
  const L = [[0, 0], [40, 0], [40.1, 0.02], [80, 0.37], [80, 20], [20, 20], [20, 70], [0, 70], [0, 0]].map(skew);
  const within = (ring: number[][], [x, y]: number[]): boolean => {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i]!, [xj, yj] = ring[j]!;
      if (yi! > y! !== yj! > y! && x! < ((xj! - xi!) * (y! - yi!)) / (yj! - yi!) + xi!) inside = !inside;
    }
    return inside;
  };
  const corners = (ring: number[][]) => ring.slice(0, 4);
  // a corner counts as inside when the point 2 in toward the cell's middle is
  const inset = (ring: number[][]): number[][] => {
    const cx = corners(ring).reduce((t, p) => t + p[0]!, 0) / 4, cy = corners(ring).reduce((t, p) => t + p[1]!, 0) / 4;
    return corners(ring).map(([x, y]) => { const d = Math.hypot(cx - x!, cy - y!); return [x! + ((cx - x!) * 0.05) / d, y! + ((cy - y!) * 0.05) / d]; });
  };
  const direction = (ring: number[][]): number => {
    // the cell's long or short side nearest upright or level, as an angle from level in degrees, folded to (-45, 45]
    const [a, b] = [ring[0]!, ring[1]!];
    const t = (Math.atan2(b[1]! - a[1]!, b[0]! - a[0]!) * 180) / Math.PI;
    return ((((t + 45) % 90) + 90) % 90) - 45;
  };

  it('sets each arm on its own long walls and keeps every home, core and room inside the footprint', () => {
    const fp = computeFloorplate(L, mix, 4);
    expect(fp.bars).toHaveLength(2);
    expect(fp.corridors).toHaveLength(2);
    const cells = [...fp.units, ...fp.cores, ...fp.services];
    for (const c of cells) for (const p of inset(c.ring)) expect(within(L, p)).toBe(true);
    // the arm along the bottom follows its level walls; the upright arm leans with its own walls, 1.3 degrees
    const turns = fp.units.map(u => direction(u.ring));
    const level = turns.filter(t => Math.abs(t) < 0.5), leaning = turns.filter(t => Math.abs(t - 1.3) < 0.2);
    expect(level.length).toBeGreaterThan(4);
    expect(leaning.length).toBeGreaterThan(4);
    expect(level.length + leaning.length).toBe(fp.units.length);
    // as many homes as the same L holds when it is drawn square
    const square = computeFloorplate([[0, 0], [80, 0], [80, 20], [20, 20], [20, 70], [0, 70], [0, 0]], mix, 4);
    expect(fp.units.length).toBeGreaterThanOrEqual(square.units.length);
  });

  it('leaves a plate that is square already exactly as it was', () => {
    const turn = (deg: number) => ([x, y]: number[]): number[] => {
      const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
      return [x! * c - y! * s, x! * s + y! * c];
    };
    const square = [[0, 0], [80, 0], [80, 20], [20, 20], [20, 70], [0, 70], [0, 0]];
    const flat = computeFloorplate(square, mix, 4), turned = computeFloorplate(square.map(turn(17)), mix, 4);
    expect(turned.units).toHaveLength(flat.units.length);
    // the same homes in the same places once turned back
    turned.units.forEach((u, k) => u.ring.forEach((corner, i) => {
      const p = turn(-17)(corner), q = flat.units[k]!.ring[i]!;
      expect(p[0]).toBeCloseTo(q[0]!, 6);
      expect(p[1]).toBeCloseTo(q[1]!, 6);
    }));
  });
});
