import { expect, it } from 'vitest';
import capture from './__fixtures__/garage-in-building-553602.json';
import type { Element } from '../../../engine/types';
import { buildMassingData } from '../ui/massingData';
import { gradingReport } from './gradingReport';
import { buildSiteModel } from './siteScene';
import { gradeMassingSite, within } from './terrain';

// 1023 21st Ave N (parcel 553602) as the app drew it on 12-10: six stories over a one-level garage, 353 stalls, no surface lot.
type Options = NonNullable<Parameters<typeof buildMassingData>[1]>;
const elements = capture.elements as unknown as Element[];
const options = capture.opts as unknown as Options;
const IN = 39.3700787;

/** Finished ground less the building's floor, inches, just inside the garage's outline: the paving at the building's wall. */
function pavingAtTheWall(data: ReturnType<typeof buildMassingData>, grade: NonNullable<ReturnType<typeof gradeMassingSite>>) {
  const ring = data.polygons.find(p => p.id === 'mfgen-garage')!.polygon[0]!.map(v => [v[0]!, v[1]!] as [number, number]);
  const floor = grade.pads.get('mfgen-bldg-1')!;
  const cx = ring.reduce((t, q) => t + q[0], 0) / ring.length, cy = ring.reduce((t, q) => t + q[1], 0) / ring.length;
  const steps: number[] = [];
  for (let i = 1; i < ring.length; i++) {
    const a = ring[i - 1]!, b = ring[i]!, n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]));
    for (let k = 0; k < n; k++) {
      const x = a[0] + ((b[0] - a[0]) * (k + 0.5)) / n, y = a[1] + ((b[1] - a[1]) * (k + 0.5)) / n;
      const at: [number, number] = [x + (cx - x) * 0.01, y + (cy - y) * 0.01];
      if (within(at[0], at[1], ring)) steps.push(Math.abs(grade.terrain.heightAt(at[0], at[1]) - floor) * IN);
    }
  }
  return steps;
}

it('grades a garage inside a building on its building’s pad, with no paved plane and no walls around it', () => {
  const data = buildMassingData(elements, options);
  expect(data.polygons.find(p => p.id === 'mfgen-garage')).toMatchObject({ kind: 'parking', structured: true });
  const grade = gradeMassingSite(data)!;
  expect(grade.padList.find(p => p.building === 'mfgen-garage')!.pad_elevation_ft).toBe(445.2);
  expect(grade.padList.find(p => p.building === 'mfgen-bldg-1')!.pad_elevation_ft).toBe(445.2);

  // the paving at the building's wall is at the floor: it stood a median 48 in above it along 315 ft of wall
  const steps = pavingAtTheWall(data, grade);
  expect(steps.length).toBeGreaterThan(300);
  expect(Math.max(...steps)).toBeLessThanOrEqual(2);

  // 20 pieces, 1,702 ft of retaining wall stood round the garage
  expect(grade.walls ?? []).toEqual([]);

  // the Grading tab reads the same grading: a structure, no parking court, no wall to price
  const report = gradingReport({ existing: data.terrain!, grade, polygons: data.polygons, walks: data.walks, rates: { excavationCy: 12, wallFaceSf: 45 } });
  expect(report.outlines.find(o => o.id === 'mfgen-garage')!.kind).toBe('building');
  expect(report.courtSlopePct).toBeUndefined();
  expect(report.wallGroups).toEqual([]);
  expect(report.costs.walls).toBe(0);
  expect(report.earthwork.cutCy).toBe(24212);
  expect(report.earthwork.fillCy).toBe(1189);

  // and the 3D lays no parking court on the paved plane over the garage's floor
  data.trees = [];
  const model = buildSiteModel(data, { keepParts: true, light: true, review: true, noContext: true });
  expect(model.parts.filter(p => p.owner.startsWith('court-pavement'))).toEqual([]);
}, 60_000);

it('still grades parking that is not in a structure as open paving', () => {
  // the same outline drawn as a surface lot: without the plan's marker it stays on the fitted plane, above the floor
  const surface = elements.map(el => el.id === 'mfgen-garage' ? { ...el, properties: { ...el.properties, structured: false } } : el);
  const data = buildMassingData(surface, options);
  expect(data.polygons.find(p => p.id === 'mfgen-garage')!.structured).toBeUndefined();
  const grade = gradeMassingSite(data)!;
  expect(grade.grading).toMatchObject({ existing_slope_pct: 3.6, graded_slope_pct: 3.6 });
  expect(grade.pavementHeightAt).toBeDefined();
  expect(Math.max(...pavingAtTheWall(data, grade))).toBeGreaterThan(48);
}, 60_000);
