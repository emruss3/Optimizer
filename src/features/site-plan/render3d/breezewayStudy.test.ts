/**
 * Single-loaded breezeway buildings (owner, 12-09: "Yes, allow breezeways"). 670533's engine plan draws a 33 ft deep
 * bar: too shallow for two rows of homes on an interior corridor (about 56 ft), deep enough for one row entered from an
 * open-air walkway along one side.
 */
import { expect, it } from 'vitest';
import type { Element } from '../../../engine/types';
import { buildDrawingScene } from '../scene/buildScene';
import { createGroundFrame, type Pt } from '../scene/frame';
import { makeUnitStudy } from './unitStudy';
import { computeFloorplate } from '../../../components/site-planner/unitLayout';
import { DEFAULT_INTERIOR_RULES } from '../../../components/site-planner/interiorRules';

const frame = createGroundFrame(-9679825, 4334090);
const bar = (depthFt: number): Element => ({
  id: `bar-${depthFt}`, type: 'building', name: 'Breezeway study',
  geometry: { type: 'Polygon', coordinates: [([[0, 0], [132, 0], [132, depthFt], [0, depthFt], [0, 0]] as Pt[]).map(p => frame.fromFeet(p))] },
  properties: { floors: 3, units: 12, unitMix: [{ type: '1br', count: 8, avgSqft: 700 }, { type: '2br', count: 4, avgSqft: 1000 }] },
  metadata: { createdAt: '', updatedAt: '', source: 'ai-generated' },
} as Element);
const study = (depthFt: number) => makeUnitStudy(buildDrawingScene({ parcelId: 'fixture', schemeId: `b${depthFt}`, elements: [bar(depthFt)] })!.buildings[0]!);

it('draws one row of homes off an open breezeway in a 33 ft deep bar, each home fitting its room template', () => {
  const plate = study(33)!;
  expect(plate.corridors).toHaveLength(1);
  const fitted = plate.units.filter(u => !!u.fit);
  expect(fitted.length).toBeGreaterThanOrEqual(3);
  expect(fitted.length).toBe(plate.units.length);
});

it('marks the walkway as an open-air breezeway, and an interior corridor as not', () => {
  const ft = 0.3048;
  const rect = (d: number) => [[0, 0], [132 * ft, 0], [132 * ft, d * ft], [0, d * ft], [0, 0]];
  const mix = [{ type: '1br', count: 8, avgSqft: 700 }];
  expect(computeFloorplate(rect(33), mix, 3).breezeways).toEqual([true]);
  expect(computeFloorplate(rect(67), mix, 3).breezeways).toEqual([false]);
  expect(computeFloorplate(rect(33), mix, 3, [], { corridorFt: 5.75, coreWidthFt: 12, coreLengthFt: 25, rules: { ...DEFAULT_INTERIOR_RULES, singleLoadedAllowed: false } }).breezeways).toEqual([]);
});

it('still holds no homes in a bar too shallow even for one row off a breezeway', () => {
  const plate = study(26);
  expect(plate?.units.filter(u => !!u.fit) ?? []).toHaveLength(0);
});
