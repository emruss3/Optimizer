/**
 * What limits the home count, and what it costs (owner, 2026-12-10). Apartments read the engine's `limits` object
 * (MAX-2); lots name the land the by-right generator held out (MAX-5).
 */
import { describe, expect, it } from 'vitest';
import podium from '../render3d/__fixtures__/21st-ave-n-553602-podium.json';
import recorded from './fixtures/mf-limits-553602.json';
import { heldLandLimit, mfBindingClause, mfCountLimitLine, mfCountLimitNote, mfCountLimitsOf, parseMfCountLimits, type MfCountLimitsRaw } from './countLimits';
import { mfPlanToElements, seedFamilyPlanToElements, type MfPlanResponse, type SeedFamilyResponse } from './generateMfPlan';
import { sfV1FillScenarioOn, sfV1HeldLand, sfV1ToElements, withoutFlood, type SfV1Response } from './sfV1Plan';
import { buildBasis } from '../finance/inputs';
import { VANTAGE_FIN, VANTAGE_SOURCES } from '../finance/__fixtures__/vantage';
import { apartmentMaxima } from '../ui/overviewLimits';
import { stallsAgainstMarketTarget } from '../ui/parkingCounts';
import { removePlanParking } from './manualParkingEdit';
import { captureBasisParts } from './maxBuildout';

type Plan = { metrics: Record<string, unknown> & { unit_program: Record<string, unknown> }; unit_program_feedback: Record<string, unknown> };
const captured = podium.plan as unknown as Plan;
/** The 12-10 audit capture of 1023 21st Ave N (310 homes, parking binding, no `limits`) with the unit program as the
 *  engine returns it since the parking switch went on: 349 homes, building area, and the recorded `limits` object. */
const afterSwitch = {
  ...captured,
  metrics: { ...captured.metrics, units: 349, unit_program: { ...captured.metrics.unit_program, units: 349, binding: 'building area', limits: recorded.limits } },
  unit_program_feedback: { ...captured.unit_program_feedback, units: 349, binding: 'building area' },
};

describe('apartments: the engine says what limits the count (MAX-2)', () => {
  // a multifamily plan is parked (owner, 2026-12-11): the line no longer says parking does not limit the homes, nor that
  // the code's zero keeps homes a market target would not (it read "Parking does not limit homes here ... 39 more homes")
  it('1023 21st Ave N: the line reads 349 homes and building area, and says nothing frees homes from parking', () => {
    const mapped = seedFamilyPlanToElements(afterSwitch as unknown as SeedFamilyResponse);
    expect(mapped.limits?.homes).toBe(349);
    expect(mapped.limits?.binding).toBe('building area');
    expect(mapped.metrics?.totalUnits).toBe(349);
    // round 2: the engine's limits say parking every home at the market ratio holds the plan to 310: the line says so
    expect(mfCountLimitLine(mapped.limits!, mapped.metrics?.totalUnits)).toBe(
      '349 homes, limited by building area. The plan is short of parking for its 349 homes: parking every home at the market ratio would hold it to 310 homes, 39 fewer (the engine\'s count).');
  });

  it('a plan from before the switch carries no limits, and no line is made up for it', () => {
    expect(seedFamilyPlanToElements(captured as unknown as SeedFamilyResponse).limits).toBeNull();
    expect(mfCountLimitsOf({ metrics: { unit_program: { units: 310, binding: 'parking' } } })).toBeNull();
    expect(parseMfCountLimits({ binding: 'building area' })).toBeNull();
    expect(parseMfCountLimits(null)).toBeNull();
  });

  it('NUM-8: removing the 1023 garage retires its 310-home estimate without inventing a surface lot', () => {
    const mapped = seedFamilyPlanToElements(afterSwitch as unknown as SeedFamilyResponse);
    const ids = mapped.elements.filter(e => e.type === 'parking').map(e => e.id);
    const edited = removePlanParking(mapped.elements, mapped.metrics!, ids)!;
    const read = (metrics: typeof edited.metrics) => {
      const stalls = stallsAgainstMarketTarget(metrics);
      return apartmentMaxima({
        units: metrics.totalUnits!, planGsf: 306033, countLimits: mapped.limits, zoning: 'MUG', acres: null,
        parkingStrategy: metrics.parkingStrategy, parkingEdited: metrics.parkingEdited,
        stallsDrawn: stalls.drawn, marketTarget: stalls.target, targetHomes: stalls.targetHomes,
        // A surface bound below the building area triggers the normal surface-lot inference without a garage.
        maxBuildout: { max_gsf: 300000, at_stories: 5, units_at_max: 200, binding_constraint: 'parking',
          structured_parking_ceiling: { gsf: 376329 } },
      });
    };
    const before = read(mapped.metrics!);
    expect(before.facts.units.limit?.text).toContain('hold it to 310 homes');
    const after = read(edited.metrics);
    expect(after.facts.units).toMatchObject({ value: '349', max: '429' });
    const line = after.facts.units.limit!.text;
    expect(line).toContain('0 stalls against a 389-stall market target');
    expect(line).toContain('389 short');
    expect(after.shortfall).toBeNull();
    const fin = { ...VANTAGE_FIN, unit_program: { ...VANTAGE_FIN.unit_program, units: 349, limits: recorded.limits } };
    const note = buildBasis({ fin, src: VANTAGE_SOURCES, drawnUnits: 349, limitLine: line }).programNote;
    expect(note).toContain(line);
    expect([note, ...captureBasisParts(after.capture!), after.statement?.comparison].join(' '))
      .not.toMatch(/310 homes|39 fewer|limited by surface|surface lot|parks in a structure|this plan's limit/);
  });

  it('the legacy plan family and the pro forma carry the same object', () => {
    const legacy: MfPlanResponse = { metrics: { unit_program: { limits: recorded.limits } } as never, buildings: [] };
    expect(mfPlanToElements(legacy).limits?.homes).toBe(349);
    expect(mfCountLimitsOf({ unit_program: { units: 349, limits: recorded.limits } })?.binding).toBe('building area');
  });

  // the cases the engine proposal ran on this parcel (eng-parking-cap/proposal.md sections 3 and 5)
  it('a legal cap that binds says how many homes it costs', () => {
    const cap: MfCountLimitsRaw = { homes: 300, binding: 'legal unit cap', homes_on_building_area_alone: 349, homes_legal_unit_cap: 300, homes_without_legal_unit_cap: 349, binding_limit_costs_homes: 49,
      parking: { limits_homes: false, code_requires_parking: false, code: { overlay: 'Urban Zoning Overlay', district: 'MUG' } } };
    const l = parseMfCountLimits(cap)!;
    expect(mfCountLimitLine(l)).toBe('300 homes, limited by the legal unit cap. The legal unit cap costs 49 homes.');
    expect(mfBindingClause(l)).toBe('the legal unit cap, which costs 49 homes');
  });

  it('parking that binds is called required only where the code requires it', () => {
    const required = parseMfCountLimits({ homes: 459, binding: 'parking', homes_without_parking_limit: 476, binding_limit_costs_homes: 17,
      parking: { limits_homes: true, code_requires_parking: true, basis: 'the code requires parking; counted at the market ratio by home type' } })!;
    expect(mfCountLimitLine(required)).toBe('459 homes, limited by required parking. Required parking costs 17 homes (counted at the market ratio by home type).');
    // the switch off: a market target capping homes where the code requires none is named as that
    const market = parseMfCountLimits({ homes: 310, binding: 'parking', homes_without_parking_limit: 349, binding_limit_costs_homes: 39,
      parking: { limits_homes: true, code_requires_parking: false, basis: 'market parking target; the code requires no parking here' } })!;
    // where the code requires none, parking at the market ratio still limits a multifamily plan: never called a preference
    expect(mfCountLimitLine(market)).toBe('310 homes, limited by parking at the market ratio. Parking every home at the market ratio costs 39 homes; a garage would allow more (see Compare options).');
    const unknown = parseMfCountLimits({ homes: 46, binding: 'parking', binding_limit_costs_homes: 1, parking: { limits_homes: true, code_requires_parking: null } })!;
    expect(mfCountLimitLine(unknown)).toBe('46 homes, limited by parking. Parking costs 1 home (a market ratio by home type; no parking code entry for this parcel).');
  });

  it('says whose count it words when the page shows another', () => {
    expect(mfCountLimitLine(parseMfCountLimits(recorded.limits)!, 310)).toMatch(/^The engine counts 349 homes, limited by building area\./);
  });

  it('the pro forma note names the limit and its cost beside the financed count', () => {
    const plain = buildBasis({ fin: VANTAGE_FIN, src: VANTAGE_SOURCES, drawnUnits: 293 });
    expect(plain.programNote).toBe('293 units from the plan, mix sized by the engine from the local rent comps.');
    const fin = { ...VANTAGE_FIN, unit_program: { ...VANTAGE_FIN.unit_program, limits: { homes: 293, binding: 'legal unit cap', binding_limit_costs_homes: 12 } } };
    expect(buildBasis({ fin, src: VANTAGE_SOURCES, drawnUnits: 293 }).programNote)
      .toBe('293 units from the plan, mix sized by the engine from the local rent comps. Limited by the legal unit cap. The legal unit cap costs 12 homes.');
    expect(buildBasis({ fin, src: VANTAGE_SOURCES, drawnUnits: 272 }).programNote)
      .toBe('The plan draws 272 units; the proforma finances 293. Limited by the legal unit cap. The legal unit cap costs 12 homes.');
    const noted = buildBasis({ fin: VANTAGE_FIN, src: VANTAGE_SOURCES, drawnUnits: 293, plateNote: '293 homes. The plates draw 280. The count stays at 293.' });
    expect(noted.program.units).toEqual(plain.program.units);
    expect(noted.programNote).toBe(`${plain.programNote} 293 homes. The plates draw 280. The count stays at 293.`);
    expect(mfCountLimitNote(parseMfCountLimits(recorded.limits)!)).toBe('Limited by building area. The plan is short of parking for its 349 homes: parking every home at the market ratio would hold it to 310 homes, 39 fewer (the engine\'s count).');
  });
});

describe('lots: the land held out is named under the count (MAX-5)', () => {
  // 0 Martingale Dr (fid 680719, R10): 1 lot by right on 70.73 acres, 97.7% held out as flood hazard, "307 max"
  // (docs/audit/2026-12-10/live_sf.md 1.3 and finding 13a)
  const martingale = { lots: 1, max: 307, parcelAcres: 70.73, basis: 'by_right' as const, fillScenario: false, canOverride: true,
    held: [{ kind: 'flood' as const, acres: 69.1 }] };

  it('0 Martingale Dr: 1 lot by right, the acres in the flood hazard area, what they cost, and the fill scenario beside it', () => {
    const line = heldLandLimit(martingale)!;
    expect(line.text).toBe('1 lot by right: 69.1 of 70.7 acres are in the flood hazard area. That land accounts for about 300 of the 307 max.');
    expect(line.binding).toBe('flood');
    expect(line.action).toBe('fill-scenario');
  });

  it('says nothing when the plan draws half the maximum or more, when no land is held, or when the hold costs no lot', () => {
    expect(heldLandLimit({ ...martingale, lots: 154 })).toBeNull();
    expect(heldLandLimit({ ...martingale, held: [] })).toBeNull();
    expect(heldLandLimit({ ...martingale, max: null })).toBeNull();
    expect(heldLandLimit({ ...martingale, lots: 43, max: 120, parcelAcres: 16.5, held: [{ kind: 'wetland', acres: 0.06 }] })).toBeNull();
  });

  it('names hillside and wetland the same way, and lists them when more than one holds land out', () => {
    expect(heldLandLimit({ ...martingale, lots: 2, max: 67, parcelAcres: 31.19, held: [{ kind: 'hillside', acres: 25.03 }] })).toEqual({
      text: '2 lots by right: 25.0 of 31.2 acres are hillside steeper than 25%, held out. That land accounts for about 54 of the 67 max.', binding: 'hillside', action: null });
    const many = heldLandLimit({ ...martingale, lots: 3, max: 100, parcelAcres: 40, held: [{ kind: 'flood', acres: 20 }, { kind: 'hillside', acres: 10 }, { kind: 'wetland', acres: 15 }] })!;
    // the holds can overlap: the cost is never more than the lots the plan is short of the maximum
    expect(many.text).toBe('3 lots by right. Held out of 40.0 acres: 20.0 ac in the flood hazard area, 10.0 ac of hillside steeper than 25%, 15.0 ac of wetland and water buffer. Together that land accounts for up to about 97 of the 100 max.');
    expect(many.binding).toBe('held land');
    expect(many.action).toBe('fill-scenario');
  });

  it('with the fill scenario on the sheet the line calls it an override and offers the way back', () => {
    const fill = heldLandLimit({ ...martingale, lots: 147, basis: 'override', fillScenario: true, held: [{ kind: 'floodway', acres: 12.4 }] })!;
    expect(fill.text).toBe('147 lots under the fill scenario, an override, not by right: 12.4 of 70.7 acres are in the regulatory floodway and stay held out; the rest of the flood hazard area is filled.');
    expect(fill.action).toBe('by-right');
    // on multifamily land no override re-runs: the line stays, with no action
    expect(heldLandLimit({ ...martingale, canOverride: false })!.action).toBeNull();
  });

  it('reads the held land from the answer\'s own acres, the hillside once', () => {
    const X = 1727000; const Y = 670000;
    const rect = (x: number, y: number, w: number, h: number) => `((${x} ${y},${x + w} ${y},${x + w} ${y + h},${x} ${y + h},${x} ${y}))`;
    const base: SfV1Response = { status: 'done', basis: 'by_right', flood_hold: 'sfha', site_acres: 1.63, held_acres: 69.1, lots: 1,
      lots_wkt: `MULTIPOLYGON(${rect(X, Y, 200, 300)})` };
    const { summary } = sfV1ToElements(base);
    expect(sfV1HeldLand(summary)).toEqual([{ kind: 'flood', acres: 69.1 }]);
    expect(sfV1FillScenarioOn(summary)).toBe(false);
    const fill = sfV1ToElements({ ...base, flood_hold: 'floodway', held_acres: 12.4 }, { overrideRequested: true }).summary;
    expect(sfV1HeldLand(fill)).toEqual([{ kind: 'floodway', acres: 12.4 }]);
    expect(sfV1FillScenarioOn(fill)).toBe(true);
    const mixed = sfV1ToElements({ ...base, held_acres: null, hillside_ac: 25.03,
      open_pieces: [{ kind: 'natural: hillside held out (over 25% slope)', acres: 25.03 }, { kind: 'natural: wetland / water buffer', acres: 2.5 }, { kind: 'amenity: pond and its edge', acres: 0.2 }] }).summary;
    // a plan with no flood figure of its own takes the site's
    expect(sfV1HeldLand(mixed, 4)).toEqual([{ kind: 'flood', acres: 4 }, { kind: 'hillside', acres: 25.03 }, { kind: 'wetland', acres: 2.5 }]);
    expect(withoutFlood({ flood: 'floodway', lot_w_ft: 60 })).toEqual({ lot_w_ft: 60 });
  });
});
