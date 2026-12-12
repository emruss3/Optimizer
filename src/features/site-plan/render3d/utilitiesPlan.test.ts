/** The utilities plan (owner, 12-08: "We should add a utilities plan next to grading / cut/fill. For electric, water
 *  and sewer."). */
import { describe, expect, it } from 'vitest';
import { serviceSizes, utilitiesPlan, utilityCosts, SEWER_DEPTH_FT, SEWER_MIN_SLOPE, type UtilityHome } from './utilitiesPlan';
import type { ServiceCorridor } from './serviceCorridor';
import type { StreetProfile } from './streetDesign';

const FT = 0.3048;
// a 200 m street running east, falling 4 m (2%), in a 10 m pavement
const pts: Array<[number, number]> = Array.from({ length: 21 }, (_, i) => [i * 10, 0]);
const street: StreetProfile = { id: 's1', pts, s: pts.map(p => p[0]), ground: pts.map(p => 4 - p[0] * 0.02), design: pts.map(p => 4 - p[0] * 0.02), maxGrade: 0.02, minK: null, flatM: 0, junctions: [] };
const pavement: Array<[number, number]> = [[0, -5], [200, -5], [200, 5], [0, 5]];
const house = (id: string, x: number, y: number, floorM: number | null): UtilityHome => ({ id, label: id, floorM, ring: [[x, y], [x + 10, y], [x + 10, y + 12], [x, y + 12]] });

describe('the utilities plan', () => {
  const plan = utilitiesPlan({ profiles: [street], streets: [pavement], zeroFt: 500,
    homes: [house('above', 40, 15, 4.5), house('below', 120, 15, -6.0)] });

  it('runs the mains along the street and takes off their lengths in feet', () => {
    expect(plan.quantities.sewerMainLf).toBe(Math.round(200 / FT));
    expect(plan.quantities.waterMainLf).toBe(Math.round(200 / FT));
    expect(plan.quantities.conduitLf).toBe(Math.round(200 / FT));
    // the water main runs under the pavement, off the centreline; the conduit beyond the curb
    expect(plan.water.mains[0]![0]![1]).toBeCloseTo(2.5, 1);
    expect(plan.electric.conduit[0]![0]![1]).toBeLessThan(-5);
  });

  it('sets manholes at both ends and at most every 300 ft, and hydrants every 500 ft', () => {
    expect(plan.sewer.manholes.length).toBe(Math.ceil(200 / FT / 300) + 1);
    expect(plan.water.hydrants.length).toBe(Math.ceil(200 / FT / 500));
  });

  it('gives each home a lateral, a water service and an electric service', () => {
    expect(plan.sewer.laterals).toHaveLength(2);
    expect(plan.water.services).toHaveLength(2);
    expect(plan.electric.services).toHaveLength(2);
    expect(plan.sewer.laterals[0]!.lengthFt).toBeCloseTo(15 / FT, 0);
  });

  it('finds the home whose floor sits too low to drain to the main by gravity', () => {
    const above = plan.sewer.laterals.find(l => l.home === 'above')!, below = plan.sewer.laterals.find(l => l.home === 'below')!;
    // the main under the street at x = 40 m: (4 − 0.8) m above zero, then 8 ft deep
    expect(above.mainInvertFt).toBeCloseTo(500 + 3.2 / FT - SEWER_DEPTH_FT, 0);
    expect(above.gravity).toBe(true);
    expect(below.gravity).toBe(false);
    expect(plan.checks.find(c => c.id === 'sewer.gravity')!.pass).toBe(false);
  });

  it('lowers the main for a home a little too low, while it stays within 20 ft, instead of pumping it', () => {
    // a floor 2 m below zero at x = 120 m, where the street is 1.6 m up: the main at 8 ft is too high for its drain
    const low = utilitiesPlan({ profiles: [street], streets: [pavement], zeroFt: 500, homes: [house('low', 120, 15, -2.0)] });
    const l = low.sewer.laterals[0]!;
    expect(l.gravity).toBe(true);
    expect(l.mainInvertFt).toBeLessThan(500 + 1.6 / FT - SEWER_DEPTH_FT - 5);
    expect(low.checks.find(c => c.id === 'sewer.gravity')!.pass).toBe(true);
  });

  it('prices the takeoff at the cost set rates, leaving the electric services unpriced', () => {
    const costs = utilityCosts(plan.quantities, { sewer_main_lf: { value: 125 }, water_main_lf: { value: 160.94 }, manhole_ea: { value: 6344.54 } });
    expect(costs.lines.find(l => l.item === 'Sewer main')!.amount).toBe(Math.round(plan.quantities.sewerMainLf * 125));
    expect(costs.lines.find(l => l.item === 'Electric services')!.amount).toBeNull();
    expect(costs.total).toBe(costs.lines.reduce((t, l) => t + (l.amount ?? 0), 0));
  });

  it('drains the street to curb inlets in pairs, at the low end and every 300 ft, and to the pond when there is one', () => {
    // the street falls east: inlets at the low (east) end and at the 300 ft breaks, on both curbs
    expect(plan.quantities.inlets).toBe(2 * Math.ceil(200 / FT / 300));
    expect(plan.storm.inlets.some(p => p[0] > 195)).toBe(true);
    expect(plan.checks.find(c => c.id === 'storm.outfall')!.pass).toBe(false);
    const pond: Array<[number, number]> = [[220, -20], [260, -20], [260, 20], [220, 20]];
    const withPond = utilitiesPlan({ profiles: [street], streets: [pavement], zeroFt: 500, homes: [], ponds: [pond] });
    expect(withPond.storm.outfall).not.toBeNull();
    expect(withPond.checks.find(c => c.id === 'storm.outfall')!.pass).toBe(true);
    expect(withPond.quantities.stormPipeLf).toBeGreaterThan(plan.quantities.stormPipeLf);
    // the outfall leaves the trunk at its point nearest the pond and stops at the pond's edge (x = 220)
    const [from, to] = withPond.storm.outfall!;
    expect(from![0]).toBeCloseTo(200, 0);
    expect(to![0]).toBeCloseTo(220, 6);
  });

  it('lights the street at both ends and at most every 150 ft, alternating sides', () => {
    expect(plan.quantities.lights).toBe(Math.ceil(200 / FT / 150) + 1);
    const sides = plan.electric.lights.map(p => Math.sign(p[1]));
    expect(sides.some(v => v > 0) && sides.some(v => v < 0)).toBe(true);
  });

  it('ties a home on an existing public street into the mains already in it', () => {
    // one infill house beside an existing street running north at x = -20, and no new streets
    const p = utilitiesPlan({ profiles: [], streets: [], zeroFt: 500, homes: [house('infill', -10, 0, 1)], existingStreets: [[[-20, -50], [-20, 50]]] });
    expect(p.sewer.laterals).toHaveLength(1);
    expect(p.sewer.laterals[0]!.existing).toBe(true);
    expect(p.sewer.laterals[0]!.gravity).toBeNull();
    expect(p.checks.find(c => c.id === 'sewer.gravity')).toMatchObject({
      value: '0 of 1 · 1 unknown', pass: false, notEvaluated: true,
    });
    expect(p.checks.find(c => c.id === 'sewer.sags')).toMatchObject({ pass: false, notEvaluated: true });
    expect(p.water.services[0]!.lengthFt).toBeCloseTo(10 / FT, 0);
    expect(p.quantities.sewerMainLf).toBe(0);
    expect(p.checks.find(c => c.id === 'water.hydrants')).toMatchObject({ notEvaluated: true, pass: false });
    expect(p.checks.find(c => c.id === 'sewer.existing')!.value).toBe('1 of 1');
    // the public street it ties into is on the sheet: with no new street there was nothing else to draw (2622 W Heiman)
    expect(p.existingMains).toEqual([[[-20, -50], [-20, 50]]]);
    expect(plan.existingMains).toEqual([]);
  });

  it('keeps unknown public service coverage visible next to a measured new main', () => {
    const p = utilitiesPlan({ profiles: [street], streets: [pavement], zeroFt: 500,
      homes: [house('new', 5, 10, 4.5), house('public', 25, 200, 1)], existingStreets: [[[0, 195], [100, 195]]] });
    expect(p.checks.find(c => c.id === 'sewer.gravity')).toMatchObject({ value: '1 of 2 · 1 unknown', pass: false, notEvaluated: true });
    expect(p.checks.find(c => c.id === 'water.hydrants')).toMatchObject({ value: expect.stringContaining('ft · 1 unknown'), pass: false, notEvaluated: true });
  });

  it('keeps an unknown floor separate from gravity passes and known failures', () => {
    const homes = [house('above', 40, 15, 4.5), house('unknown', 80, 15, null)];
    const check = (rows: UtilityHome[]) => utilitiesPlan({ profiles: [street], streets: [pavement], zeroFt: 500, homes: rows })
      .checks.find(c => c.id === 'sewer.gravity')!;
    expect(check(homes)).toMatchObject({ value: '1 of 2 · 1 unknown', pass: false, notEvaluated: true });
    const mixed = check([...homes, house('below', 120, 15, -6)]);
    expect(mixed).toMatchObject({ value: '1 of 3 · 1 unknown', pass: false });
    expect(mixed.notEvaluated).toBeFalsy();
    expect(mixed.detail).toContain('below');
  });

  it('gives buildings on the public street one private line per utility from a single tap, not a long service each', () => {
    // three buildings stacked north of a public street along y = 0 (2622 W Heiman: 285, 158 and 31 ft services)
    const homes = [house('b1', 0, 70, 1), house('b2', 0, 40, 1), house('b3', 0, 10, 1)];
    const p = utilitiesPlan({ profiles: [], streets: [], zeroFt: 500, homes, existingStreets: [[[-100, 0], [100, 0]]] });
    // every building's services are at the building: the private line reaches it
    expect(p.sewer.laterals.every(l => l.lengthFt === 0 && l.existing)).toBe(true);
    expect(p.water.services.every(l => l.lengthFt === 0)).toBe(true);
    // one tree of runs from the tap: as many runs as buildings, shorter than three separate services
    const separate = homes.reduce((t, h) => t + Math.min(...h.ring.map(q => q[1])), 0) / FT;
    expect(p.sewer.mains).toHaveLength(3);
    expect(p.quantities.sewerMainLf).toBeLessThan(separate);
    expect(p.quantities.sewerLateralLf).toBe(0);
    // the water line runs beside the sewer, a little longer or shorter round the turns
    expect(Math.abs(p.quantities.waterMainLf - p.quantities.sewerMainLf) / p.quantities.sewerMainLf).toBeLessThan(0.05);
    // the public street it taps is still drawn, and the check says what was laid
    expect(p.existingMains).toHaveLength(1);
    expect(p.checks.find(c => c.id === 'site.private')).toMatchObject({ pass: false, notEvaluated: true });
    expect(p.sewer.manholes.length).toBeGreaterThanOrEqual(4);
  });

  it('keeps the earlier tap for the second home and breaks equal distances in drawing order', () => {
    const west = house('west', -20, 10, 1), east = house('east', 10, 10, 1);
    const mains = (homes: UtilityHome[]) => utilitiesPlan({
      profiles: [], streets: [], zeroFt: 500, homes, existingStreets: [[[-100, 0], [100, 0]]],
    }).sewer.mains;
    const left = [[0, 0], [-10, 10]], right = [[0, 0], [10, 10]];
    expect(mains([west, east])).toEqual([left, right]);
    expect(mains([east, west])).toEqual([right, left]);
  });

  it('keeps the clear detour, its branch off the prior run and the priced quantities', () => {
    const homes = [house('far', 0, 70, 1), house('middle', 0, 40, 1), house('near', 0, 10, 1)];
    const plan = utilitiesPlan({ profiles: [], streets: [], zeroFt: 500, homes, existingStreets: [[[-100, 0], [100, 0]]] });
    // The shorter straight connection crosses the near home. The bend is off its southwest corner.
    const diagonal = Math.hypot(5, 6);
    expect(plan.sewer.mains).toEqual([
      [[5, 0], [5, 10]],
      [[5, 8], [-5 / diagonal * 2.8, 10 - 6 / diagonal * 2.8], [0, 40]],
      [[0, 40], [0, 70]],
    ]);
    expect(plan.quantities).toMatchObject({ sewerMainLf: 259, waterMainLf: 265, conduitLf: 254, manholes: 5 });
    expect(utilityCosts(plan.quantities, {
      sewer_main_lf: { value: 125 }, water_main_lf: { value: 160.94 }, manhole_ea: { value: 6344.54 },
    }).total).toBe(106747);
  });

  it('sizes an apartment building\'s services larger than a house\'s (owner, 12-09)', () => {
    expect(serviceSizes(null)).toMatchObject({ units: 1, sewerIn: 4, waterIn: 1, fireIn: null });
    // 40 dwellings: 480 fixture units, past a 4 in building drain's 216: 6 in; 3 in water; sprinklered, a 6 in fire line
    expect(serviceSizes(40)).toMatchObject({ sewerIn: 6, waterIn: 3, fireIn: 6 });
    expect(serviceSizes(124)).toMatchObject({ sewerIn: 8, waterIn: 4, fireIn: 6 });
    expect(serviceSizes(2).fireIn).toBeNull();
  });

  it('prices a large building\'s sewer, water service and fire line at the main rates, keeping the sheet and the takeoff together', () => {
    const apt = { ...house('apt', 40, 15, 4.5), units: 40 };
    const p = utilitiesPlan({ profiles: [street], streets: [pavement], zeroFt: 500, homes: [apt, house('h', 120, 15, 4.5)] });
    const aptLf = p.sewer.laterals.find(l => l.home === 'apt')!.lengthFt, houseLf = p.sewer.laterals.find(l => l.home === 'h')!.lengthFt;
    expect(p.quantities.buildingSewerLf).toBe(Math.round(aptLf));
    expect(p.quantities.sewerLateralLf).toBe(Math.round(aptLf + houseLf) - Math.round(aptLf));
    // the apartment's 3 in domestic service and its fire line both count with the water main
    const aptWater = p.water.services.find(l => l.home === 'apt')!.lengthFt;
    expect(p.quantities.fireLineLf).toBe(Math.round(aptWater));
    expect(p.quantities.largeWaterServiceLf).toBe(Math.round(aptWater));
    expect(p.sizing.find(z => z.home === 'apt')).toMatchObject({ sewerIn: 6, waterIn: 3, fireIn: 6 });
    const costs = utilityCosts(p.quantities, { sewer_main_lf: { value: 125 }, sewer_lateral_lf: { value: 87.71 } });
    expect(costs.lines.find(l => l.key === 'sewer_main_lf')!.item).toMatch(/building sewers/);
  });

  it('drains and lights a parking lot: a basin per 10,000 SF piped to the public street, a pole per 6,400 SF', () => {
    // a 60 by 40 m lot (about 25,800 SF) north of a public street along y = 0
    const lot: Array<[number, number]> = [[0, 10], [60, 10], [60, 50], [0, 50]];
    const p = utilitiesPlan({ profiles: [], streets: [], zeroFt: 500, homes: [house('b', 70, 10, 1)], existingStreets: [[[-100, 0], [200, 0]]], parking: [lot] });
    const check = p.checks.find(c => c.id === 'storm.parking')!;
    expect(check.pass).toBe(true);
    expect(p.quantities.inlets).toBeGreaterThanOrEqual(2);
    expect(p.quantities.inlets).toBeLessThanOrEqual(4);
    expect(p.quantities.stormPipeLf).toBeGreaterThan(30);
    expect(p.quantities.lights).toBeGreaterThanOrEqual(3);
    expect(check.value).toMatch(/to the public street/);
  });

  it('keeps a subdivision lot on its new street even when its back is nearer the public street', () => {
    // the home's back corner is 5 m from a public street behind it; its front is 15 m from the new main
    const p = utilitiesPlan({ profiles: [street], streets: [pavement], zeroFt: 500, homes: [house('lot', 40, 15, 4.5)], existingStreets: [[[0, 32], [200, 32]]] });
    expect(p.sewer.laterals[0]!.existing).toBeUndefined();
    expect(p.checks.find(c => c.id === 'sewer.existing')).toBeUndefined();
  });

  it('runs the main deeper through a dip in the street, falling all the way to its outlet', () => {
    // the street falls 3% to x = 100 and climbs 3% back: the main keeps falling 0.40% toward the far end
    const dip: StreetProfile = { ...street, id: 'dip', design: pts.map(p => Math.abs(p[0] - 100) * 0.03) };
    const home = house('h', 160, 15, 1.5);
    const p = utilitiesPlan({ profiles: [dip], streets: [pavement], zeroFt: 500, homes: [home] });
    expect(p.sags).toHaveLength(1);
    const check = p.checks.find(c => c.id === 'sewer.sags')!;
    expect(check.pass).toBe(true);
    // at x = 160 the street is 1.8 m up; the main is 8 ft under the bottom of the dip (x = 100) and 0.4% lower for 60 m,
    // 13.9 ft under the street there instead of running uphill out of the dip at 8 ft
    const invert = 500 + (0 - SEWER_DEPTH_FT * FT - SEWER_MIN_SLOPE * 60) / FT;
    expect(500 + 1.8 / FT - invert).toBeGreaterThan(13);
    expect(p.sewer.laterals[0]!.mainInvertFt).toBeCloseTo(invert, 0);
    // a dip too deep to cross by gravity: a pump station or another route
    const deep: StreetProfile = { ...street, id: 'deep', design: pts.map(p => Math.abs(p[0] - 100) * 0.1) };
    const q = utilitiesPlan({ profiles: [deep], streets: [pavement], zeroFt: 500, homes: [] });
    expect(q.checks.find(c => c.id === 'sewer.sags')!.pass).toBe(false);
  });
});

describe('mains along an alley, on a plan with no designed street (site audit 12-10, NUM-6)', () => {
  // a 120 m alley running east at y = 20, falling 1%, 7 m wide; the public street runs along y = 0
  const run = (id: string, from: number, to: number, extra: Partial<ServiceCorridor> = {}): ServiceCorridor => {
    const xs = Array.from({ length: Math.round(Math.abs(to - from) / 5) + 1 }, (_, i) => from + Math.sign(to - from) * i * 5);
    return { id, pts: xs.map(x => [x, 20] as [number, number]), z: xs.map(x => 3 - x * 0.01), halfM: 3.5, court: true, ...extra };
  };
  const tie: ServiceCorridor = { id: 'alley:tie', pts: [[0, 20], [0, 10], [0, 0]], z: [3, 3, 3], halfM: 1.5, court: true, tie: true };
  const alleyRing: Array<[number, number]> = [[0, 16.5], [120, 16.5], [120, 23.5], [0, 23.5]];
  const homes = [house('t1', 20, 24, 3.4), house('t2', 60, 24, 3.0), house('t3', 100, 24, 2.6)];
  const plan = utilitiesPlan({ profiles: [], streets: [], zeroFt: 500, homes, parking: [alleyRing], existingStreets: [[[-50, 0], [200, 0]]],
    corridors: [run('alley:run0', 0, 60), run('alley:run1', 60, 120), tie] });

  it('lays sewer, water and conduit down the alley and out to the public street, in feet', () => {
    const ft = Math.round((120 + 20) / FT);
    expect(plan.quantities.sewerMainLf).toBe(ft);
    expect(plan.quantities.waterMainLf).toBe(ft);
    expect(plan.quantities.conduitLf).toBe(ft);
    expect(plan.existingMains).toHaveLength(1);
    const check = plan.checks.find(c => c.id === 'mains.connection')!;
    expect(check.value).toMatch(new RegExp(`^${Math.round(20 / FT)} ft of sewer, water and electric`));
    expect(check.pass).toBe(true);
  });

  it('serves every home from the alley main, by gravity at the grading plan\'s heights', () => {
    expect(plan.sewer.laterals.map(l => l.home)).toEqual(['t1', 't2', 't3']);
    expect(plan.sewer.laterals.every(l => l.gravity === true && !l.existing)).toBe(true);
    expect(plan.water.services).toHaveLength(3);
    expect(plan.electric.services).toHaveLength(3);
    expect(plan.checks.find(c => c.id === 'sewer.existing')).toBeUndefined();
    // the main under t2 (x = 65, where the alley is 2.35 m up) is the standard depth under the alley or deeper
    const t2 = plan.sewer.laterals.find(l => l.home === 't2')!;
    expect(t2.mainInvertFt).toBeLessThanOrEqual(500 + 2.4 / FT - SEWER_DEPTH_FT + 0.5);
  });

  it('keeps the hydrant spacing over the alley network as a whole, not one hydrant a run', () => {
    // 394 ft of alley in two runs: one hydrant at 500 ft spacing
    expect(plan.water.hydrants).toHaveLength(1);
    expect(plan.checks.find(c => c.id === 'water.hydrants')!.pass).toBe(true);
    const long = utilitiesPlan({ profiles: [], streets: [], zeroFt: 500, homes, corridors: [run('a:run0', 0, 150), run('a:run1', 150, 320)] });
    expect(long.water.hydrants).toHaveLength(3);
  });

  it('drains and lights the alley as a paved court, with no street trunk, curb inlets or street lights of its own', () => {
    const bare = utilitiesPlan({ profiles: [], streets: [], zeroFt: 500, homes, corridors: [run('alley:run0', 0, 120), tie] });
    expect(bare.storm.trunks).toHaveLength(0);
    expect(bare.quantities.inlets).toBe(0);
    expect(bare.quantities.lights).toBe(0);
    expect(bare.checks.find(c => c.id === 'storm.outfall')).toMatchObject({ notEvaluated: true, pass: false, value: 'no streets' });
    // the alley's own basins and poles come from the paved-court rule, once
    expect(plan.quantities.inlets).toBeGreaterThan(0);
    expect(plan.quantities.lights).toBeGreaterThan(0);
  });

  it('says so when there is no public street on record to connect the alley mains to', () => {
    const alone = utilitiesPlan({ profiles: [], streets: [], zeroFt: 500, homes, corridors: [run('alley:run0', 0, 120)] });
    const check = alone.checks.find(c => c.id === 'mains.connection')!;
    expect(check.value).toBe('no public street on record to connect to');
    expect(check.pass).toBe(false);
    expect(check.detail).toMatch(/follow the plan's alleys, at the grading plan's heights/);
  });

  it('drains and lights a street drawn without a profile as a street', () => {
    const street = utilitiesPlan({ profiles: [], streets: [], zeroFt: 500, homes, corridors: [run('st:run0', 0, 120, { court: false, halfM: 4 })] });
    expect(street.storm.trunks).toHaveLength(1);
    expect(street.quantities.inlets).toBeGreaterThanOrEqual(2);
    expect(street.quantities.lights).toBeGreaterThanOrEqual(2);
  });

  it('leaves a plan with designed streets exactly as it was: the alleys are read only where no street is designed', () => {
    const base = utilitiesPlan({ profiles: [street], streets: [pavement], zeroFt: 500, homes: [house('above', 40, 15, 4.5)] });
    const withRuns = utilitiesPlan({ profiles: [street], streets: [pavement], zeroFt: 500, homes: [house('above', 40, 15, 4.5)], corridors: [run('alley:run0', 0, 120), tie] });
    expect(withRuns).toEqual(base);
  });

  // site audit 12-10, LIVE-5: "0 of 0" / no homes must not read as a pass
  it('marks gravity and hydrant checks not evaluated when there are no homes to measure', () => {
    const empty = utilitiesPlan({ profiles: [street], streets: [pavement], zeroFt: 500, homes: [] });
    expect(empty.checks.find(c => c.id === 'sewer.gravity')).toMatchObject({
      notEvaluated: true, pass: false, value: 'No laterals measured',
    });
    expect(empty.checks.find(c => c.id === 'water.hydrants')).toMatchObject({
      notEvaluated: true, pass: false, value: 'no homes',
    });
  });

  it('marks storm outfall not evaluated when the plan has no street drainage', () => {
    const none = utilitiesPlan({ profiles: [], streets: [], zeroFt: 500, homes: [] });
    expect(none.checks.find(c => c.id === 'storm.outfall')).toMatchObject({
      notEvaluated: true, pass: false, value: 'no streets',
    });
  });
});
