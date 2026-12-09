/** The utilities plan (owner, 12-08: "We should add a utilities plan next to grading / cut/fill. For electric, water
 *  and sewer."). */
import { describe, expect, it } from 'vitest';
import { utilitiesPlan, utilityCosts, SEWER_DEPTH_FT, SEWER_MIN_SLOPE, type UtilityHome } from './utilitiesPlan';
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
    expect(p.water.services[0]!.lengthFt).toBeCloseTo(10 / FT, 0);
    expect(p.quantities.sewerMainLf).toBe(0);
    expect(p.checks.find(c => c.id === 'water.hydrants')!.pass).toBe(true);
    expect(p.checks.find(c => c.id === 'sewer.existing')!.value).toBe('1 of 1');
    // the public street it ties into is on the sheet: with no new street there was nothing else to draw (2622 W Heiman)
    expect(p.existingMains).toEqual([[[-20, -50], [-20, 50]]]);
    expect(plan.existingMains).toEqual([]);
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
