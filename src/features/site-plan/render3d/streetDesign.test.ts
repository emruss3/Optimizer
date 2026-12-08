import { describe, expect, it } from 'vitest';
import { designProfile, designStreets, STREET_STANDARDS as S } from './streetDesign';
import { gradeDesigned, type Terrain } from './terrain';

const FT = 0.3048;
/** the steepest grade, and the sharpest grade change per foot as a K value (feet per percent) */
function measure(z: number[], ds: number) {
  let maxGrade = 0, minKCrest = Infinity, minKSag = Infinity;
  for (let i = 1; i < z.length; i++) maxGrade = Math.max(maxGrade, Math.abs(z[i]! - z[i - 1]!) / ds);
  for (let i = 1; i < z.length - 1; i++) {
    const a = ((z[i + 1]! - z[i]!) - (z[i]! - z[i - 1]!)) / ds * 100;
    if (Math.abs(a) < 1e-9) continue;
    const k = (ds / FT) / Math.abs(a);
    if (a < 0) minKCrest = Math.min(minKCrest, k); else minKSag = Math.min(minKSag, k);
  }
  return { maxGrade, minKCrest, minKSag };
}

describe('street profile, designed to code (owner, 11-30)', () => {
  const ds = S.stationM;
  // 600 m of street on a 6% fall with 1.5 m humps every 40 m: the land may slope, the street may not bump
  const ground = Array.from({ length: 121 }, (_, i) => -0.06 * i * ds + 1.5 * Math.sin((i * ds) / 40 * Math.PI * 2));
  const pins = new Map([[0, ground[0]!], [120, ground[120]!]]);
  const z = designProfile(ground, ds, pins);

  it('keeps the slope of the land but grades out the humps', () => {
    const fall = (z[0]! - z[120]!) / (120 * ds);
    expect(fall).toBeCloseTo(0.06, 2);
    // the 1.5 m swells are gone: the design stays within a few centimetres of a steady fall
    const mid = z.slice(20, 100).map((v, i) => v - (z[20]! - 0.06 * i * ds));
    expect(Math.max(...mid.map(Math.abs))).toBeLessThan(0.35);
  });
  it('holds the grade limit and rounds every grade change within AASHTO K (crest 19, sag 37)', () => {
    const m = measure(z, ds);
    expect(m.maxGrade).toBeLessThanOrEqual(S.maxGrade + 1e-6);
    expect(m.minKCrest).toBeGreaterThanOrEqual(S.kCrestFt - 0.5);
    expect(m.minKSag).toBeGreaterThanOrEqual(S.kSagFt - 0.5);
  });
  it('holds a street on steep land to 10%, as close to the ground as that allows', () => {
    const steep = Array.from({ length: 41 }, (_, i) => -0.16 * i * ds);
    const zz = designProfile(steep, ds, new Map([[0, 0]]));
    expect(measure(zz, ds).maxGrade).toBeLessThanOrEqual(S.maxGrade + 1e-6);
    expect(zz[40]!).toBeCloseTo(-0.10 * 40 * ds, 1);
  });
  it('holds a private lane to 15%, a public street to 10%', () => {
    const steep = { heightAt: (x: number) => -0.2 * x };
    const [lane, street] = [designStreets(steep, [{ id: 'l', line: [[0, 0], [200, 0]], privateLane: true }])[0]!, designStreets(steep, [{ id: 's', line: [[0, 50], [200, 50]] }])[0]!];
    expect(lane.maxGrade).toBeLessThanOrEqual(S.laneMaxGrade + 1e-6);
    expect(lane.maxGrade).toBeGreaterThan(S.maxGrade + 0.02);
    expect(street.maxGrade).toBeLessThanOrEqual(S.maxGrade + 1e-6);
  });
  it('a street meeting another takes its elevation at the junction', () => {
    const tilted = { heightAt: (x: number, y: number) => 0.04 * x + 0.02 * y + 0.8 * Math.sin(x / 15) };
    const profiles = designStreets(tilted, [
      { id: 'through', line: [[0, 0], [300, 0]] },
      { id: 'side', line: [[150, 0], [150, 120]] },
    ]);
    const through = profiles.find(p => p.id === 'through')!, side = profiles.find(p => p.id === 'side')!;
    const i = through.pts.findIndex(p => Math.abs(p[0] - 150) < S.stationM / 2);
    expect(side.design[0]!).toBeCloseTo(through.design[i]!, 1);
  });
});

describe('the site graded to the designed streets', () => {
  const hills: Terrain = {
    heightAt: (x: number, y: number) => 0.05 * x + 1.2 * Math.sin(x / 25) + 0.4 * Math.cos(y / 20), outside: () => 0, zeroFt: 500,
    elevationFt: (x: number) => 500 + (0.05 * x) / FT, source: 'test', samples: 1, rangeFt: [490, 520],
  };
  // a 30 ft street along y = 0, a house set back 30 ft on its south side
  const street = [[[0, -4.6], [200, -4.6], [200, 4.6], [0, 4.6]] as Array<[number, number]>];
  const house = { id: 'h1', ring: [[90, -24], [104, -24], [104, -14], [90, -14]] as Array<[number, number]> };
  const g = gradeDesigned(hills, [house], street, [], [{ id: 's', line: [[0, 0], [200, 0]] }]);
  it('crowns the pavement: the centre stands 4 in above the edge', () => {
    const centre = g.terrain.heightAt(100, 0), edge = g.terrain.heightAt(100, 4.4);
    expect(centre - edge).toBeGreaterThan(S.crownM * 0.7);
    expect(centre - edge).toBeLessThan(S.crownM * 1.3);
  });
  it('the street has no hump: the centreline follows the designed profile, not the ground', () => {
    const z = Array.from({ length: 31 }, (_, i) => g.terrain.heightAt(25 + i * 5, 0));
    const m = measure(z, 5);
    expect(m.maxGrade).toBeLessThanOrEqual(S.maxGrade + 0.005);
    expect(m.minKCrest).toBeGreaterThan(S.kCrestFt * 0.8);
  });
  it('sets the pad from the street (12 in plus 2% above it at the frontage) and ties the ground back at 3:1', () => {
    // on ground that follows the street, the pad takes the rule
    const even: Terrain = { ...hills, heightAt: (x: number, y: number) => 0.05 * x + 0.004 * y };
    const ge = gradeDesigned(even, [house], street, [], [{ id: 's', line: [[0, 0], [200, 0]] }]);
    const zs = ge.profiles![0]!.design[Math.round(97 / S.stationM)]!;
    const rule = zs + S.padRiseM + S.padRisePct * 14;
    expect(ge.pads.get('h1')!).toBeGreaterThanOrEqual(rule - 0.08);
    expect(ge.pads.get('h1')!).toBeLessThan(rule + 0.6);
    // a pad lying far below the street rule is set below the street, not filled up to it, but no lower than its
    // driveway allows at 12% from the back of the sidewalk (owner-confirmed limit, 12-07: 3 m below on a 5 m run
    // would have been a 60% drive)
    const low: Terrain = { ...hills, heightAt: (x: number, y: number) => 0.05 * x + (y < -10 ? -3 : 0) };
    const gl = gradeDesigned(low, [house], street, [], [{ id: 's', line: [[0, 0], [200, 0]] }]);
    const zl = gl.profiles![0]!.design[Math.round(97 / S.stationM)]!;
    const vergeTop = zl + S.curbM + S.verge.slope * S.verge.widthM, run = (24 - 14) / 2 + 14 - 4.6 - S.verge.widthM;
    expect(gl.pads.get('h1')!).toBeLessThan(zl);
    expect(gl.pads.get('h1')!).toBeGreaterThanOrEqual(vergeTop - S.driveMaxGrade * (14 - 4.6 - S.verge.widthM) - 0.05);
    expect(run).toBeGreaterThan(0);
    // between the walk and the pad the ground changes no faster than 1 in 3
    for (let y = -13; y > -24; y -= 1) expect(Math.abs(g.terrain.heightAt(97, y + 1) - g.terrain.heightAt(97, y))).toBeLessThanOrEqual(1 / 3 + 0.15);
    expect(g.grading!.streets![0]!.max_grade_pct).toBeLessThanOrEqual(10.05);
    expect(g.grading!.rule).toMatch(/K 19 at crests and 37 at sags/);
  });
});

describe('every limit at once, on hard ground (audit 99ebcc9: Bowfield\'s longest street left a sag at K 21)', async () => {
  const { curveK } = await import('./streetProfileReport');
  it('holds the grade and both curve limits on 40 rolling, stepped profiles, both ends at the ground', () => {
    const ds = S.stationM;
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let t = 0; t < 40; t++) {
      const n = 40 + Math.floor(rnd() * 40);
      const base = (rnd() - 0.5) * 0.16, amp = rnd() * 4, wl = 20 + rnd() * 80, steep = rnd() * 0.12;
      const ground = Array.from({ length: n }, (_, i) => base * i * ds + amp * Math.sin((i * ds) / wl * 6.28) + (i > n / 2 ? steep * (i - n / 2) * ds : 0));
      const pins = new Map([[0, ground[0]!], [n - 1, ground[n - 1]!]]);
      if (Math.abs(ground[n - 1]! - ground[0]!) > S.maxGrade * (n - 1) * ds) pins.delete(n - 1);
      const z = designProfile(ground, ds, pins);
      const k = curveK(z, ds);
      expect(measure(z, ds).maxGrade).toBeLessThanOrEqual(S.maxGrade + 1e-6);
      if (k.crest != null) expect(k.crest).toBeGreaterThanOrEqual(S.kCrestFt - 0.5);
      if (k.sag != null) expect(k.sag).toBeGreaterThanOrEqual(S.kSagFt - 0.5);
      for (const [i, v] of pins) expect(z[i]!).toBeCloseTo(v, 6);
    }
  });
});
