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
    expect(by['stand-in']!.layer).toMatch(/A, C, D, G, H/);
    expect(by['stand-in']!.detail).toMatch(/^12 homes/);
    expect(by.inferred!.detail).toMatch(/curb lines are not surveyed/);
    expect(by['not loaded']!.layer).toContain(LANES_GOVERNING.sp);
    expect(r.basis).toMatch(/not checked against SP 2022SP-062-001 \(BL2023-1712\), which is not loaded/);
  });
  it('marks as-recorded placements and keeps My Plans linked for Lot 37', async () => {
    const r = await lanesReferenceBlock();
    const lot37 = r.elements.find(e => e.id === 'lanes-house-37');
    expect(lot37).toBeTruthy();
    expect(placementStateFromHouse(lot37!.properties)).toBe('recorded');
    expect(lot37!.properties.housingStandIn).toBe(true);
    expect(lot37!.properties.recordedType).toBe('D');
    expect(lot37!.properties.lotId).toBe('lanes-lot-37');
    const unit = LANES_PHASE1_UNITS.find(u => u.unitIndex === 37)!;
    expect(projectPlansFor(unit.ogcFid)?.designIds.length).toBe(3);
  });
});
