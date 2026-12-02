import polygonClipping, { type Polygon } from 'polygon-clipping';
import { buildLanesBlock, type LanesBlockData } from './theLanesBlock';
import unitData from '../../../../qa/sites/the-lanes/phase1-envelopes.json';
import { buildDrawingScene } from '../scene/buildScene';
import { polygonArea } from '../scene/frame';
import { buildMassingData } from '../ui/massingData';
import { describe, expect, it } from 'vitest';
import { isLanesParcel, lanesReferenceBlock, LANES_GOVERNING, LANES_PHASE1_UNITS } from './theLanesRoute';
import { placementStateFromHouse } from './planStates';
import { projectPlansFor } from './projectPlans';

describe('The Lanes in the product (audit 99ebcc9: a real route, sourced, with what is missing labelled)', () => {
  it('knows the project\'s parcels by their verified IDs, and not its numbered neighbours', () => {
    expect(isLanesParcel({ ogc_fid: 661807 })).toBe(true);
    expect(isLanesParcel({ ogc_fid: 550729 })).toBe(true);
    expect(isLanesParcel({ ogc_fid: 1, parcelnumb: '081140E00100CO' })).toBe(true);
    expect(isLanesParcel({ ogc_fid: 1, parcelnumb_no_formatting: '081140E02000CO' })).toBe(true);
    expect(isLanesParcel({ ogc_fid: 1, parcelnumb: '081140E02100CO' })).toBe(false);
    // 2501-2517 and 2521-2531 W Heiman St are numbered nearby and are not the project
    expect(isLanesParcel({ ogc_fid: 661806, parcelnumb: '08100003200' })).toBe(false);
  });
  it('builds the Phase 1 block through the product\'s placement and says what each part rests on', async () => {
    const r = await lanesReferenceBlock();
    expect(r.homes).toHaveLength(20);
    expect(r.homes.every(h => h.placed)).toBe(true);
    expect(r.elements.filter(e => e.type === 'building').length).toBeGreaterThanOrEqual(20);
    const by = Object.fromEntries(r.evidence.map(e => [e.basis, e]));
    expect(r.evidence.find(e => e.layer.startsWith('Unit envelopes'))).toMatchObject({ basis: 'recorded', detail: expect.stringMatching(/20 Phase 1 units/) });
    expect(by['stand-in']).toBeUndefined();
    const schematic = r.evidence.find(e => /A, C, D, G, H/.test(e.layer))!;
    expect(schematic.basis).toBe('catalogue');
    expect(schematic.detail).toMatch(/^12 homes: program and street face from the architect's 06\/17\/2025 presentation plans and elevations; room positions schematic/);
    expect(by.inferred!.detail).toMatch(/curb lines are not surveyed/);
    expect(by['not loaded']!.layer).toContain(LANES_GOVERNING.sp);
    expect(r.basis).toMatch(/20 architect designs, 12 with schematic room positions/);
    expect(r.basis).toMatch(/not checked against SP 2022SP-062-001 \(BL2023-1712\), which is not loaded/);
  });
  it('places the approved civil layers without moving homes or stacking circulation', async () => {
    const base = buildLanesBlock(unitData as LanesBlockData);
    const r = await lanesReferenceBlock();
    const handoff = JSON.parse(JSON.stringify(r.elements)) as typeof r.elements;
    const unchanged = (e: typeof r.elements[number]) => e.type === 'building' || e.name === 'Driveway' || e.id === 'lanes-alley';
    expect(handoff.filter(unchanged)).toEqual(base.elements.filter(unchanged));
    expect(handoff.some(e => e.id === 'lanes-edith-circle' || e.id === 'lanes-sidewalk-hudson')).toBe(false);
    const newRoads = handoff.filter(e => e.id.startsWith('lanes-final-sp-road-'));
    const newWalks = handoff.filter(e => e.id.startsWith('lanes-final-sp-walk-'));
    expect(newRoads).toHaveLength(3);
    expect(newWalks.length).toBeGreaterThanOrEqual(12);
    const overlap = (a: typeof r.elements[number], b: typeof r.elements[number]) =>
      polygonClipping.intersection(a.geometry.coordinates as Polygon, b.geometry.coordinates as Polygon)
        .reduce((sum, poly) => sum + polygonArea(poly), 0);
    for (const walk of handoff.filter(e => e.type === 'circulation' && e.name === 'Walk')) for (const road of newRoads) expect(overlap(walk, road)).toBeLessThan(0.02);
    for (const paved of [...newRoads, ...newWalks]) {
      for (const house of handoff.filter(e => e.type === 'building')) expect(overlap(paved, house)).toBeLessThan(0.02);
    }
    const scene = buildDrawingScene({ parcelId: '661807', schemeId: 'reference', elements: handoff, parcelGeometry: base.site })!;
    expect(scene.buildings).toHaveLength(20);
    expect(scene.landscape.kit.version).toBe('lanes-final-sp-l2-v1');
    expect(scene.landscape.trees.length).toBeGreaterThanOrEqual(35);
    expect(scene.landscape.trees.length).toBeLessThanOrEqual(45);
    expect(r.evidence.find(e => e.layer === 'Tree locations')?.detail).toContain(String(scene.landscape.trees.length));
    const model = buildMassingData(handoff, { parcelRing: base.site.coordinates[0],
      treePoints: scene.landscape.trees.map(t => ({ at: scene.frame.fromFeet(t.at), radiusM: t.radiusFt * 0.3048 })),
    });
    expect(model.trees).toHaveLength(scene.landscape.trees.length);
    expect(model.referenceGrade?.terrain.samples).toBe(3510);
    expect(model.referenceGrade?.terrain.rangeFt).toEqual([434, 438]);
    const runs = model.referenceCurbRuns!;
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ id: 'road-b-north-44-47', outside: 'right' });
    const [a, b] = runs[0]!.back;
    expect(Math.hypot(b[0] - a[0], b[1] - a[1])).toBeCloseTo(32, 0);

    expect(model.polygons.find(p => p.id === newWalks[0]!.id)?.kind).toBe('walk');
    expect(model.polygons.find(p => p.id === newRoads[0]!.id)?.kind).toBe('street');
  });
  it('marks as-recorded placements and keeps My Plans linked for Lot 37', async () => {
    const r = await lanesReferenceBlock();
    const lot37 = r.elements.find(e => e.id === 'lanes-house-37');
    expect(lot37).toBeTruthy();
    expect(placementStateFromHouse(lot37!.properties)).toBe('recorded');
    // Type D is a 06/17/2025 presentation schematic (catalogue), not a stand-in.
    expect(lot37!.properties.housingStandIn).toBe(false);
    expect(lot37!.properties.recordedType).toBe('D');
    expect(lot37!.properties.lotId).toBe('lanes-lot-37');
    const home37 = r.homes.find(h => h.index === 37)!;
    expect(home37.schematicPlan).toBe(true);
    expect(home37.standIn).toBe(false);
    const unit = LANES_PHASE1_UNITS.find(u => u.unitIndex === 37)!;
    const linked = projectPlansFor(unit.ogcFid)?.designIds;
    expect(linked).toHaveLength(8);
    expect(linked).toContain('tn-west-heiman-d-presentation-v1');
  });
});
