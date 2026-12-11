import { expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';
import type { Element } from '../../../engine/types';
import { buildMassingData } from '../ui/massingData';
import { gradingReport } from './gradingReport';
import { gradeMassingSite, within } from './terrain';

// Plans as the app drew them on 12-10 (the grade harness's captures). 468 Ponder Pl (parcel 659461): two apartment
// buildings round a parking court whose drive leaves across the parcel line onto a street with no centre line on record.
// The court stood on its plane right to the line, 4 ft 3 in over the street and the sidewalk beside it, with no ramp and
// no wall.
const load = (id: string) => JSON.parse(fs.readFileSync(path.resolve(process.cwd(), `docs/audit/2026-12-10/grade-harness/plans/${id}.json`), 'utf8')) as {
  elements: Element[]; opts: NonNullable<Parameters<typeof buildMassingData>[1]>;
};
const IN = 39.3700787;
type Pt = [number, number];
const ringOf = (p: { polygon: number[][][] }) => (p.polygon[0] ?? []).map(v => [v[0] ?? 0, v[1] ?? 0] as Pt);

it('ties 468 Ponder Pl’s court to its street with no step over 6 in that is not a wall, its stalls at the court’s grade', () => {
  const data = buildMassingData(load('p659461').elements, load('p659461').opts);
  const grade = gradeMassingSite(data)!;
  const apron = data.polygons.find(p => p.id === 'illustration:street-connection')!;
  const [a, b] = apron.ramp!.mouth;
  const W = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / W, uy = (b[1] - a[1]) / W;
  // toward the street: the side of the mouth the apron lies on
  const ring = apron.polygon[0]!, cx = ring.reduce((t, v) => t + v[0]!, 0) / ring.length, cy = ring.reduce((t, v) => t + v[1]!, 0) / ring.length;
  const flip = (cx - a[0]) * -uy + (cy - a[1]) * ux < 0 ? -1 : 1, nx = -uy * flip, ny = ux * flip;
  const at = (s: number, d: number): Pt => [a[0] + ux * s + nx * d, a[1] + uy * s + ny * d];
  const tie = grade.parcelLineTies?.[0];
  expect(tie?.ramped).toBe(true);
  expect(tie!.maxGrade).toBeLessThanOrEqual(0.12);
  const segment = (x: number, y: number, p: Pt, q: Pt) => {
    const dx = q[0] - p[0], dy = q[1] - p[1], t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (y - p[1]) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(x - p[0] - dx * t, y - p[1] - dy * t);
  };
  const walled = (x: number, y: number) => (grade.walls ?? []).some(w => w.path.some((q, i) => i > 0 && segment(x, y, w.path[i - 1]!, q) < 0.6));
  // every step between points 0.1 m apart over the tie: the apron, the mouth, and the drive and the paving round it as far
  // in as the tie reaches, 1 m either side of the mouth. Beside the mouth the parcel line itself is left out: the ground
  // off the property is not graded, and the frontage sidewalk sits up to 6.5 in below it along the whole frontage (the
  // walk's own seat, the same with or without the tie)
  const bare: Array<[number, number, number]> = [];
  for (let s = -1; s <= W + 1; s += 0.1) for (let d = -tie!.onSiteM - 1; d <= apron.ramp!.lengthM; d += 0.1) {
    const p = at(s, d), z = grade.terrain.heightAt(...p);
    for (const [q, crossesLine] of [[at(s + 0.1, d), false], [at(s, d + 0.1), d < 0 && d + 0.1 >= 0 && (s < 0 || s > W)]] as const) {
      if (crossesLine) continue;
      const step = Math.abs(grade.terrain.heightAt(...q) - z) * IN;
      if (step > 6 && !walled((p[0] + q[0]) / 2, (p[1] + q[1]) / 2)) bare.push([+s.toFixed(1), +d.toFixed(1), +step.toFixed(1)]);
    }
  }
  expect(bare).toEqual([]);
  // the drive at the parcel line is the ground the street and the sidewalk stand on
  expect(Math.abs(grade.terrain.heightAt(...at(W / 2, -0.2)) - data.terrain!.heightAt(...at(W / 2, -0.2))) * IN).toBeLessThan(0.5);
  // every parking stall is no steeper than the court's own limit (4%) anywhere: the tie may lower the stalls by the mouth,
  // never tilt them with the drive (before, a tie that held everything to the drive's 12% left stalls at 9 to 12%)
  let steepestStall = 0;
  for (const p of data.polygons.filter(q => q.kind === 'parking' && !q.building)) {
    const r = ringOf(p), xs = r.map(v => v[0]), ys = r.map(v => v[1]), h = 0.25;
    for (let x = Math.min(...xs); x <= Math.max(...xs); x += 0.5) for (let y = Math.min(...ys); y <= Math.max(...ys); y += 0.5) {
      if (!within(x, y, r)) continue;
      for (const [dx, dy] of [[h, 0], [0, h], [h, h], [h, -h]] as const) {
        if (!within(x + dx, y + dy, r)) continue;
        steepestStall = Math.max(steepestStall, Math.abs(grade.pavementHeightAt!(x + dx, y + dy) - grade.pavementHeightAt!(x, y)) / Math.hypot(dx, dy));
      }
    }
  }
  expect(steepestStall).toBeLessThanOrEqual(0.0405);
  // the Grading tab lists the drive with the drives, within the limit, and prices the walls the tie draws
  const report = gradingReport({ existing: data.terrain!, grade, polygons: data.polygons, walks: data.walks, rates: { excavationCy: 12, wallFaceSf: 45 } });
  const drive = report.drives.find(d => d.basis === 'parcel-line')!;
  expect(drive.maxGradePct).toBeLessThanOrEqual(12.5);
  expect(report.wallGroups.every(w => w.cost != null && w.cost > 0)).toBe(true);
}, 120_000);

it('leaves 451 Ponder Pl’s curb-height lip as it is, and draws no wall across 5525 Mt View Rd’s only drive', () => {
  // 451 Ponder Pl: the court 5.7 to 6.2 in under the ground at the mouth, a curb's face: no tie, nothing changed
  const ponder = buildMassingData(load('p659512').elements, load('p659512').opts);
  expect(gradeMassingSite(ponder)!.parcelLineTies).toBeUndefined();
  // 5525 Mt View Rd: the court 13 ft over the street at the line, too high to meet within the limit inside the reach. The
  // court is not regraded and no wall stands on the mouth; the Grading tab lists the drive as not reaching the street
  const mtView = buildMassingData(load('mf660125').elements, load('mf660125').opts);
  const grade = gradeMassingSite(mtView)!;
  const tie = grade.parcelLineTies?.[0];
  expect(tie?.ramped).toBe(false);
  expect(tie!.stepM).toBeGreaterThan(3.5);
  const [a, b] = mtView.polygons.find(p => p.id === 'illustration:street-connection')!.ramp!.mouth;
  const onMouth = (q: Pt) => { const t = ((q[0] - a[0]) * (b[0] - a[0]) + (q[1] - a[1]) * (b[1] - a[1])) / ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2); const px = a[0] + (b[0] - a[0]) * t, py = a[1] + (b[1] - a[1]) * t; return t > -0.05 && t < 1.05 && Math.hypot(q[0] - px, q[1] - py) < 0.5; };
  expect((grade.walls ?? []).filter(w => w.path.every(onMouth))).toEqual([]);
  const report = gradingReport({ existing: mtView.terrain!, grade, polygons: mtView.polygons, walks: mtView.walks, rates: { excavationCy: 12, wallFaceSf: 45 } });
  const drive = report.drives.find(d => d.basis === 'parcel-line')!;
  expect(drive.label).toMatch(/does not reach the street within the drive limit/);
  expect(drive.maxGradePct).toBeGreaterThan(12);
}, 120_000);
