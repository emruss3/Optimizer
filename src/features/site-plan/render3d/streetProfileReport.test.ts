import { describe, expect, it } from 'vitest';
import { gradeDesigned, type Terrain } from './terrain';
import { designAssumptions, designedStreetReports, designedStreetsCsv, stationText } from './streetProfileReport';

const FT = 0.3048;
// rolling ground rising to the east, a through street along y = 0 and a side street meeting it at x = 150
const hills: Terrain = {
  heightAt: (x: number, y: number) => 0.05 * x + 0.02 * y + 1.2 * Math.sin(x / 25), outside: () => 0, zeroFt: 500,
  elevationFt: (x: number) => 500 + (0.05 * x) / FT, source: 'test', samples: 1, rangeFt: [490, 540],
};
const lines = [
  { id: 'st1:cl0', line: [[0, 0], [300, 0]] as Array<[number, number]> },
  { id: 'st2:cl0', line: [[150, 0], [150, 120]] as Array<[number, number]> },
];
const g = gradeDesigned(hills, [], [], [], lines);
const reports = designedStreetReports(g.profiles!, hills.zeroFt, id => (id === 'st1' ? 'Main Street' : 'Side Street'));

describe('the designed street profiles, as the Profile tab lists them (audit 99ebcc9)', () => {
  it('reads the same design the 3D view stands on: every station is the grade\'s own profile', () => {
    const through = g.profiles!.find(p => p.id === 'st1:cl0')!, rep = reports.find(r => r.id === 'st1:cl0')!;
    const ds = through.s[1]! - through.s[0]!;
    for (const st of rep.stations) {
      // read between the design's own 5 m stations, as the report does
      const t = (st.stationFt * FT) / ds, i = Math.min(through.s.length - 2, Math.floor(t)), f = t - i;
      const lerp = (a: number[]) => a[i]! + (a[i + 1]! - a[i]!) * f;
      expect(st.fgFt).toBeCloseTo(hills.zeroFt + lerp(through.design) / FT, 1);
      expect(st.egFt).toBeCloseTo(hills.zeroFt + lerp(through.ground) / FT, 1);
      expect(st.cutFillFt).toBeCloseTo(st.fgFt - st.egFt, 1);
    }
    // and the finished grade on the centre line is what the graded terrain carries there (crown included)
    const mid = rep.stations[Math.floor(rep.stations.length / 2)]!;
    const x = mid.stationFt * FT;
    expect(hills.zeroFt + g.terrain.heightAt(x, 0) / FT).toBeCloseTo(mid.fgFt, 0);
  });
  it('lists a station every 50 ft, the ends, and the deepest cut and fill', () => {
    const rep = reports[0]!;
    expect(rep.stations[0]!.stationFt).toBe(0);
    expect(rep.stations[rep.stations.length - 1]!.stationFt).toBeCloseTo(rep.lengthFt, -1);
    const fifty = rep.stations.filter(st => Math.abs(st.stationFt / 50 - Math.round(st.stationFt / 50)) < 0.02);
    expect(fifty.length).toBeGreaterThan(rep.lengthFt / 50 - 2);
    if (rep.deepestCutFt > 0) expect(rep.stations.some(st => Math.abs(-st.cutFillFt - rep.deepestCutFt) < 0.06)).toBe(true);
    if (rep.deepestFillFt > 0) expect(rep.stations.some(st => Math.abs(st.cutFillFt - rep.deepestFillFt) < 0.06)).toBe(true);
  });
  it('checks the grade limit, the curves, the junction and the tie-in reach', () => {
    const through = reports.find(r => r.id === 'st1:cl0')!, side = reports.find(r => r.id === 'st2:cl0')!;
    expect(through.checks.map(c => c.id)).toEqual(['grade', 'k_crest', 'k_sag', 'drainage', 'junctions', 'tie_in']);
    expect(through.checks.find(c => c.id === 'grade')!.ok).toBe(true);
    expect(through.maxGradePct).toBeLessThanOrEqual(10.05);
    // the side street was pinned to the through street at its start, and holds it
    expect(side.junctions[0]).toMatchObject({ stationFt: 0, with: 'st1:cl0', withName: 'Main Street' });
    expect(Math.abs(side.junctions[0]!.dzFt)).toBeLessThanOrEqual(0.05);
    expect(side.checks.find(c => c.id === 'junctions')!.ok).toBe(true);
    expect(side.checks.find(c => c.id === 'junctions')!.detail).toMatch(/Main Street at 0\+00/);
    expect(through.checks.find(c => c.id === 'tie_in')!.detail).toMatch(/deepest cut [\d.]+ ft at \d+\+\d\d, deepest fill/);
  });
  it('fails the tie-in check where the centre line is cut deeper than a 3:1 slope reaches in 60 ft', () => {
    const cliff: Terrain = { ...hills, heightAt: (x: number) => (x > 100 && x < 140 ? 12 : 0) };
    const rep = designedStreetReports(gradeDesigned(cliff, [], [], [], [lines[0]!]).profiles!, 500, () => 'Main Street')[0]!;
    expect(rep.deepestCutFt).toBeGreaterThan(20);
    expect(rep.checks.find(c => c.id === 'tie_in')!.ok).toBe(false);
  });
  it('writes stations as a civil sheet does, and states its assumptions', () => {
    expect(stationText(0)).toBe('0+00');
    expect(stationText(1250)).toBe('12+50');
    expect(stationText(1207.6)).toBe('12+08');
    expect(designAssumptions().join(' ')).toMatch(/K 19 at crests, 37 at sags/);
    expect(designAssumptions().join(' ')).toMatch(/not a construction drawing/);
  });
  it('exports the stations and checks as CSV for the civil, with the revision and assumptions', () => {
    const csv = designedStreetsCsv(reports, 'abc123');
    const lines = csv.trim().split('\n');
    expect(lines[0]).toBe('street,line_id,station,station_ft,eg_ft,fg_ft,cut_fill_ft,grade_to_next_pct');
    expect(lines.filter(l => l.startsWith('Main Street,st1:cl0,')).length).toBe(reports[0]!.stations.length);
    expect(csv).toMatch(/Side Street,Junctions hold the through street,yes/);
    expect(csv).toMatch(/# plan revision abc123; assumed design/);
    const withEw = designedStreetsCsv(reports, 'abc123', { cutCy: 120, fillCy: 80, netCy: -40, streetCutCy: 60, streetFillCy: 10, disturbedAcres: 0.4, cellFt: 7 });
    expect(withEw).toMatch(/earthwork,cut_cy,fill_cy,net_cy,street_cut_cy,street_fill_cy,regraded_acres,lattice_ft\nsite,120,80,-40,60,10,0.4,7/);
  });
});

describe('earthwork from the grading itself (audit 99ebcc9: quantities)', async () => {
  const { earthworkTakeoff } = await import('./streetProfileReport');
  const flat = { heightAt: () => 0 };
  it('sums cut and fill in cubic yards, and the part inside the streets', () => {
    // a 20 x 10 m box raised 1 m (fill 200 m³) and a 10 x 10 m box lowered 0.5 m (cut 50 m³), the box being a street
    const graded = { heightAt: (x: number, y: number) => (x >= 0 && x < 20 && y >= 0 && y < 10 ? 1 : x >= 30 && x < 40 && y >= 0 && y < 10 ? -0.5 : 0) };
    const street: Array<[number, number]> = [[30, 0], [40, 0], [40, 10], [30, 10]];
    const e = earthworkTakeoff(flat, graded, [[[0, 0], [40, 0], [40, 10], [0, 10]]], [street], 5, 1);
    expect(e.fillCy).toBe(Math.round(200 / 0.764554857984));
    expect(e.cutCy).toBe(Math.round(50 / 0.764554857984));
    expect(e.netCy).toBe(e.fillCy - e.cutCy);
    expect(e.streetCutCy).toBe(e.cutCy);
    expect(e.streetFillCy).toBe(0);
    expect(e.disturbedAcres).toBeCloseTo(300 / 4046.86, 2);
  });
  // site audit 12-10, GP-3: 4.65 acres disturbed on a 2.88-acre site
  it('splits the disturbed ground by the property line: on it, in the street right-of-way, and past it', () => {
    // 20 x 10 m raised 1 m, 10 x 10 m lowered 0.5 m; the property line is x <= 16, the right-of-way x in [16, 36)
    const graded = { heightAt: (x: number, y: number) => (x >= 0 && x < 20 && y >= 0 && y < 10 ? 1 : x >= 30 && x < 40 && y >= 0 && y < 10 ? -0.5 : 0) };
    const rings: Array<Array<[number, number]>> = [[[0, 0], [40, 0], [40, 10], [0, 10]]];
    const whole = earthworkTakeoff(flat, graded, rings, [], 5, 1);
    const site = { ring: [[-5, -5], [16, -5], [16, 15], [-5, 15]] as Array<[number, number]>, rightOfWay: (x: number) => x >= 16 && x < 36 };
    const split = earthworkTakeoff(flat, graded, rings, [], 5, 1, 0.02, [], [], site);
    // the property line moves no earth
    expect(split.cutCy).toBe(whole.cutCy);
    expect(split.fillCy).toBe(whole.fillCy);
    expect(split.disturbedAcres).toBe(whole.disturbedAcres);
    expect(whole.disturbedSf).toBeUndefined();
    const d = split.disturbedSf!;
    // 16 x 10 m on the property, 4 + 6 = 10 x 10 m in the right-of-way, 4 x 10 m past both
    expect(d.property).toBe(Math.round(160 * 10.7639104167));
    expect(d.rightOfWay).toBe(Math.round(100 * 10.7639104167));
    expect(d.offProperty).toBe(Math.round(40 * 10.7639104167));
    // the three parts are the old total
    expect((d.property + d.rightOfWay + d.offProperty) / 43560).toBeCloseTo(whole.disturbedAcres, 2);
    expect(Math.abs(d.property + d.rightOfWay + d.offProperty - Math.round(300 * 10.7639104167))).toBeLessThanOrEqual(1);
    // with no right-of-way given, everything past the line is off the property
    const plain = earthworkTakeoff(flat, graded, rings, [], 5, 1, 0.02, [], [], { ring: site.ring }).disturbedSf!;
    expect(plain).toEqual({ property: d.property, rightOfWay: 0, offProperty: d.rightOfWay + d.offProperty });
  });
  it('reads the designed streets of the test site as the 3D grading carries them', () => {
    // the through street's pavement, 30 ft wide, graded to its design
    const pave: Array<[number, number]> = [[0, -4.6], [300, -4.6], [300, 4.6], [0, 4.6]];
    const gs = gradeDesigned(hills, [], [pave], [], [lines[0]!]);
    const e = earthworkTakeoff(hills, gs.terrain, [pave], [pave]);
    expect(e.cutCy + e.fillCy).toBeGreaterThan(0);
    expect(e.streetCutCy + e.streetFillCy).toBeGreaterThan(0);
    expect(e.streetCutCy).toBeLessThanOrEqual(e.cutCy);
    expect(e.cellFt).toBe(7);
  });
});
