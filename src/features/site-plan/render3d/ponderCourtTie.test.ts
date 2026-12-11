import { expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';
import type { Element } from '../../../engine/types';
import { buildMassingData } from '../ui/massingData';
import { gradingReport } from './gradingReport';
import { gradeMassingSite } from './terrain';

// 468 Ponder Pl (parcel 659461) as the app drew it on 12-10 (the grade harness's capture): two apartment buildings round
// a parking court whose drive leaves across the parcel line onto a street with no centre line on record. The court stood
// on its plane right to the line, 4 ft 3 in over the street and the sidewalk beside it, with no ramp and no wall.
const capture = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'docs/audit/2026-12-10/grade-harness/plans/p659461.json'), 'utf8')) as {
  elements: Element[]; opts: NonNullable<Parameters<typeof buildMassingData>[1]>;
};
const IN = 39.3700787;

it('ties 468 Ponder Pl’s court to its street with no step over 6 in that is not a wall', () => {
  const data = buildMassingData(capture.elements, capture.opts);
  const grade = gradeMassingSite(data)!;
  const apron = data.polygons.find(p => p.id === 'illustration:street-connection')!;
  const [a, b] = apron.ramp!.mouth;
  const W = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / W, uy = (b[1] - a[1]) / W;
  // toward the street: the side of the mouth the apron lies on
  const ring = apron.polygon[0]!, cx = ring.reduce((t, v) => t + v[0]!, 0) / ring.length, cy = ring.reduce((t, v) => t + v[1]!, 0) / ring.length;
  const flip = (cx - a[0]) * -uy + (cy - a[1]) * ux < 0 ? -1 : 1, nx = -uy * flip, ny = ux * flip;
  const at = (s: number, d: number): [number, number] => [a[0] + ux * s + nx * d, a[1] + uy * s + ny * d];
  const tie = grade.parcelLineTies?.[0];
  expect(tie?.ramped).toBe(true);
  expect(tie!.maxGrade).toBeLessThanOrEqual(0.12);
  const segment = (x: number, y: number, p: [number, number], q: [number, number]) => {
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
  // the Grading tab lists the drive with the drives, within the limit, and prices the walls the tie draws
  const report = gradingReport({ existing: data.terrain!, grade, polygons: data.polygons, walks: data.walks, rates: { excavationCy: 12, wallFaceSf: 45 } });
  const drive = report.drives.find(d => d.basis === 'parcel-line')!;
  expect(drive.maxGradePct).toBeLessThanOrEqual(12.5);
  expect(report.wallGroups.every(w => w.cost != null && w.cost > 0)).toBe(true);
});
