import { describe, it, expect } from 'vitest';
import { validatePlanElements } from '../../../engine/validatePlan';
import { isSfPlanElement } from './generateSfPlan';
import {
  sfV1Route, normalizeTests, fillBand, fillColor, padFillByLot, earthworkHasFlood, openStyle,
  sfV1ToElements, sfV1SummaryLine, isOverride, isSfV1Element, parseEdgeClasses, edgeClassSentence, houseLabel, bestRequestedOf,
  type SfV1Response, type SfV1CandidatesResponse, parseAccess, isNoStreetAccess, accessBanner, summarizeCandidates as summarizeComp, competitionRowOnSheet,
} from './sfV1Plan';

// A small by-right plan in EPSG:2274 feet, shaped like the live payload for
// 4701 Bowfield Dr (682644): a street across the site with two lots and their
// pads above it, the pond and its edge, a street island, an unassigned piece.
const X = 1727000; const Y = 670000;
const rect = (x: number, y: number, w: number, h: number) => `((${x} ${y},${x + w} ${y},${x + w} ${y + h},${x} ${y + h},${x} ${y}))`;

const PLAN: SfV1Response = {
  ms: 1753,
  status: 'done',
  basis: 'by_right',
  flood_hold: 'sfha',
  ogc_fid: 682644,
  address: '4701 BOWFIELD DR',
  zoning: 'R8',
  site_acres: 10.73,
  lots: 2,
  pattern: 'loop',
  rings: 1, cross_streets: 0, cul_de_sacs: 0, corner_lots: 0, edge_lots: 1, stubs: 2, connections: 3,
  lot_w_ft: 65, lot_d_ft: 125, min_lot_sf: 8000,
  setbacks: { front: 20, side: 5, rear: 20 },
  metrics: { gross_du_per_ac: 3.17, street_ft: 2073, row_pct: 20.7, lot_pct: 73.1, open_pct: 6.2, avg_lot_sf: 10047, dead_ends: 0, dead_end_max_ft: 0, impervious_pct: 25.7, pond_sf: 6848, low_point_ft: 559.9, lots_per_100ft_street: 1.64 },
  open_pieces: [
    { kind: 'amenity: pond and its edge', acres: 0.21 },
    { kind: 'amenity: street island / green (too shallow for a lot)', acres: 0.04 },
    { kind: 'unassigned: buildable land without a street or a lot', acres: 0.23 },
  ],
  lot_kinds: ['standard', 'edge'],
  lot_areas_sf: [10327, 8231],
  // the live shape: an object keyed by id, each test with its own figures
  tests: {
    'block.length': { pass: true, limit: 1200, value: 970 },
    'open.unassigned': { pass: false, rule: 'every open piece is a lot, an amenity or natural land', acres: 0.23 },
    'storm.low_point': { pass: true, area_sf: 6848, needed_sf: 6013 },
    'street.grade_max': { pass: false, limit: 10, value: 26.8, ft_over_limit: 440 },
    'street.dead_end_max': { pass: true, limit: 750, value: 0 },
    'yield.vs_arithmetic': { lots: 34, ratio: 0.94, arithmetic_at_62pct: 36 },
    'access.second_connection': { pass: true, value: 3, needed: 2 },
  },
  fails: ['open.unassigned', 'street.grade_max'],
  notes: [],
  earthwork: {
    cut: { pond_cy: 0, required_cy: 0, closes_on_site: false, avg_depth_ft_needed: null, open_floodplain_ac_available: 0 },
    notes: [], bfe_ft: null, fill_cy: { total: 0, streets: 0, graded_aprons: 0, pads_and_drives: 0 },
    sfha_ac: 0, fill_max_ft: 0, pad_fill_ft: { max: null, min: null, median: null }, freeboard_ft: 4, lots_in_sfha: 0,
    street_grade: { max_pct: 26.8, limit_pct: 10, ft_over_limit: 440 }, cells_in_sfha: 0,
    ground_max_ft: 628.8, ground_min_ft: 559.9, pad_target_ft: null, lots_with_pad_fill_over_10ft: 0,
  },
  street_lines_wkt: `MULTILINESTRING((${X} ${Y + 200},${X + 300} ${Y + 200}))`,
  row_wkt: `POLYGON${rect(X, Y + 175, 300, 50)}`,
  pave_wkt: `POLYGON${rect(X, Y + 187, 300, 26)}`,
  bulbs_wkt: `MULTIPOLYGON(${rect(X + 300, Y + 165, 60, 70)})`,
  lots_wkt: `MULTIPOLYGON(${rect(X, Y + 225, 65, 125)},${rect(X + 65, Y + 225, 80, 125)})`,
  pads_wkt: `MULTIPOLYGON(${rect(X + 10, Y + 255, 40, 40)},${rect(X + 80, Y + 255, 40, 40)})`,
  // the second driveway laps 6 ft into the pavement, as the generator's do
  drives_wkt: `MULTIPOLYGON(${rect(X + 20, Y + 225, 12, 30)},${rect(X + 90, Y + 207, 12, 48)})`,
  open_wkt: `MULTIPOLYGON(${rect(X + 150, Y + 225, 70, 60)},${rect(X + 230, Y + 225, 30, 30)},${rect(X + 230, Y + 270, 70, 80)})`,
  pond_wkt: `POLYGON${rect(X + 160, Y + 235, 50, 40)}`,
  park_wkt: null,
  reserve_wkt: null,
  deep_fill_hold_wkt: null,
  low_point_wkt: `POINT(${X + 185} ${Y + 255})`,
};

describe('the owner\'s routing rule, from the base district', () => {
  it('R / RS → the by-right subdivision; RM / MUL / SP → attached homes; the rest → not this path', () => {
    expect(sfV1Route('R8')).toBe('sf_v1');
    expect(sfV1Route('RS20')).toBe('sf_v1');
    expect(sfV1Route('rs7.5')).toBe('sf_v1');
    expect(sfV1Route('R80')).toBe('sf_v1');
    expect(sfV1Route('RM20')).toBe('th');
    expect(sfV1Route('RM40-A')).toBe('th');
    expect(sfV1Route('MUL')).toBe('th');
    expect(sfV1Route('SP')).toBe('th');
    expect(sfV1Route('MUG-A')).toBeNull();
    expect(sfV1Route('CS')).toBeNull();
    expect(sfV1Route(null)).toBeNull();
    expect(sfV1Route('')).toBeNull();
  });

  it('an override is anything the user set; an empty option set is by right', () => {
    expect(isOverride({})).toBe(false);
    expect(isOverride(JSON.parse('{"lot_w_ft":null}'))).toBe(false);
    expect(isOverride({ lot_w_ft: 50 })).toBe(true);
    expect(isOverride({ flood: 'floodway' })).toBe(true);
  });
});

describe('tests, fill bands, flood', () => {
  it('normalizes the live object shape (each test with its own figures) and a list', () => {
    const t = normalizeTests(PLAN.tests);
    expect(t.map(x => x.id)).toEqual(['block.length', 'open.unassigned', 'storm.low_point', 'street.grade_max', 'street.dead_end_max', 'yield.vs_arithmetic', 'access.second_connection']);
    expect(t.find(x => x.id === 'street.grade_max')).toMatchObject({ pass: false, limit: 10, value: 26.8, ft_over_limit: 440 });
    expect(t.find(x => x.id === 'yield.vs_arithmetic')?.pass).toBeNull(); // a ratio, not a verdict
    expect(normalizeTests([{ id: 'a', pass: true, value: 1 }, { test: 'b', ok: false }, { nope: 1 }]))
      .toEqual([{ id: 'a', pass: true, value: 1 }, { test: 'b', ok: false, id: 'b', pass: false }]);
    expect(normalizeTests({ 'storm.low_point': true })).toEqual([{ id: 'storm.low_point', pass: true }]);
    expect(normalizeTests(null)).toEqual([]);
  });

  it('bands pad fill at 4 / 8 / 12 ft and reads per-pad fill under any of its keys', () => {
    expect(fillBand(0)).toBe('under4');
    expect(fillBand(3.9)).toBe('under4');
    expect(fillBand(4)).toBe('4to8');
    expect(fillBand(8)).toBe('8to12');
    expect(fillBand(12)).toBe('over12');
    expect(fillColor(13)).toBe('#DC2626');
    expect(padFillByLot({ pad_fill_ft_by_lot: [1, 2] })).toEqual([1, 2]);
    expect(padFillByLot({ pads: [{ fill_ft: 3 }, { fill_ft: null }] })).toEqual([3, null]);
    expect(padFillByLot({ pad_fill_ft: { min: 1 } })).toBeNull();
  });

  it('a plan is in the flood hazard area when the SFHA acres, the lots in it or the fill say so — a BFE alone does not', () => {
    expect(earthworkHasFlood(PLAN.earthwork)).toBe(false);
    expect(earthworkHasFlood({ sfha_ac: 65.77 })).toBe(true);
    expect(earthworkHasFlood({ lots_in_sfha: 10 })).toBe(true);
    expect(earthworkHasFlood({ fill_cy: { total: 361859 } })).toBe(true);
    // 0 Pennington Bend Rd by right: the parcel has a BFE (421) but the plan holds the SFHA out
    expect(earthworkHasFlood({ bfe_ft: 421, pad_target_ft: 425, sfha_ac: 0, lots_in_sfha: 0, fill_cy: { total: 0 } })).toBe(false);
    expect(earthworkHasFlood(null)).toBe(false);
  });

  it('names the open pieces by their prefix: amenity green, natural hatched, unassigned as such', () => {
    expect(openStyle('amenity: neighborhood park')).toMatchObject({ name: 'Neighborhood park', kind: 'amenity', greenway: false });
    expect(openStyle('natural: wetland / water buffer')).toMatchObject({ name: 'Wetland / water buffer', kind: 'greenway', greenway: true });
    expect(openStyle('unassigned: buildable land without a street or a lot')).toMatchObject({ name: 'Unassigned', kind: 'reserve' });
  });
});

describe('sfV1ToElements — the plan on the sheet', () => {
  it('draws lots with the server\'s areas, pads, the street, driveways, open space by kind, the pond on top and the low point', () => {
    const { elements, summary } = sfV1ToElements(PLAN);
    const byType = (t: string) => elements.filter(e => e.type === t);
    const lots = elements.filter(e => /^Lot \d+$/.test(e.name ?? ''));
    expect(lots).toHaveLength(2);
    expect(lots[0]!.properties?.lotKind).toBe('standard');
    expect(lots[0]!.properties?.areaSqFt).toBe(10327); // the server's area, never re-measured
    expect(lots[0]!.properties?.widthFt).toBe(65); // the module, on a standard lot only
    expect(lots[1]!.properties?.lotKind).toBe('edge');
    expect(lots[1]!.properties?.widthFt).toBeUndefined();

    const pads = byType('building');
    expect(pads).toHaveLength(2);
    expect(pads.every(p => p.properties?.house === true)).toBe(true);
    expect(pads[0]!.properties?.color).toBe('#3B82F6'); // out of the floodplain: the plan colour
    expect(summary.fillView).toBe(false);
    expect(summary.hasFlood).toBe(false);

    const circ = byType('circulation');
    expect(circ.filter(c => c.name === 'Street')).toHaveLength(1); // pavement + bulb merge into ONE street piece
    expect(circ.filter(c => c.name === 'Driveway')).toHaveLength(2);
    // the driveway that lapped the street is cut back to the pavement edge (the gate below proves it)
    expect(Array.isArray(circ.find(c => c.name === 'Street')!.properties?.centerline2274)).toBe(true);
    expect(elements.filter(e => e.name === 'Right-of-way')).toHaveLength(1);

    const greens = byType('greenspace');
    expect(greens.map(g => g.name)).toEqual(['Pond and its edge', 'Street island / green (too shallow for a lot)', 'Unassigned', 'Pond']);
    expect(greens.find(g => g.name === 'Unassigned')!.properties?.kind).toBe('reserve');
    // the pond is drawn last, water-blue over the open piece that holds it
    expect(greens[greens.length - 1]!.properties?.kind).toBe('pond');
    expect(elements.find(e => e.name === 'Low point')).toBeTruthy();

    // every element carries the sfv1- prefix so a regenerate REPLACES
    expect(elements.every(isSfV1Element)).toBe(true);
    expect(elements.every(isSfPlanElement)).toBe(true);
    // and the generator's own clean plan passes the zero-overlap gate
    expect(validatePlanElements(elements).ok).toBe(true);
  });

  it('carries the numbers, the tests, the fails and the street grade verbatim', () => {
    const { summary } = sfV1ToElements(PLAN);
    expect(summary.status).toBe('done');
    expect(summary.basis).toBe('by_right');
    expect(summary.floodHold).toBe('sfha');
    expect(summary.address).toBe('4701 BOWFIELD DR');
    expect(summary.zoning).toBe('R8');
    expect(summary.siteAcres).toBe(10.73);
    expect(summary.lots).toBe(2);
    expect(summary.pattern).toBe('loop');
    expect(summary.densityDuAc).toBe(3.17);
    expect(summary.lotWFt).toBe(65);
    expect(summary.counts.connections).toBe(3);
    expect(summary.tests).toHaveLength(7);
    expect(summary.fails).toEqual(['open.unassigned', 'street.grade_max']);
    expect(summary.lotKinds).toEqual({ standard: 1, edge: 1 });
    expect(summary.openPieces).toHaveLength(3);
    expect(summary.streetGrade).toEqual({ maxPct: 26.8, limitPct: 10, ftOverLimit: 440 });
    expect(summary.ms).toBe(1753);
    expect(summary.basisLine).toBe('2 lots @ 65 × 125 ft by right on a loop · 3.17 du/ac gross · 20.7% ROW / 73.1% lots / 6.2% open · flood hold: sfha · fails open.unassigned, street.grade_max · generator: sf_v1');
  });

  it('the floodplain fill scenario: pads coloured by the DEM fill, the override named by what was asked', () => {
    const flood: SfV1Response = {
      ...PLAN,
      basis: 'by_right', // the live function keeps by_right under the fill scenario
      flood_hold: 'floodway',
      earthwork: {
        ...PLAN.earthwork, bfe_ft: 429, pad_target_ft: 433, sfha_ac: 65.77, lots_in_sfha: 2,
        fill_cy: { total: 361859, streets: 118740, graded_aprons: 130272, pads_and_drives: 112848 },
        pad_fill_ft: { min: 3.5, median: 9.8, max: 16 }, lots_with_pad_fill_over_10ft: 1,
        cut: { required_cy: 361859, pond_cy: 4304, open_floodplain_ac_available: 4.8, avg_depth_ft_needed: 46.2, closes_on_site: false },
      },
    };
    const { elements, summary } = sfV1ToElements(flood, { overrideRequested: true, padFillFt: [3.5, 13.2] });
    expect(summary.basis).toBe('override');
    expect(summary.hasFlood).toBe(true);
    expect(summary.fillView).toBe(true);
    const pads = elements.filter(e => e.type === 'building');
    expect(pads[0]!.properties?.fillBand).toBe('under4');
    expect(pads[1]!.properties?.fillBand).toBe('over12');
    expect(pads[1]!.properties?.color).toBe('#DC2626');
    expect(summary.basisLine).toContain('as an OVERRIDE on a loop');
    expect(summary.basisLine).toContain('flood hold: floodway');
    // without per-pad fill there is no fill view, and the panel says so
    expect(sfV1ToElements(flood, { overrideRequested: true }).summary.fillView).toBe(false);
  });

  it('a skipped parcel, a 0-lot parcel and a missing fails list are named honestly', () => {
    const skipped = sfV1ToElements({ status: 'skipped', reason: 'no single-family standard for district MUG' });
    expect(skipped.elements).toHaveLength(0);
    expect(skipped.summary.status).toBe('skipped');
    expect(sfV1SummaryLine(skipped.summary)).toBe('By-right subdivision skipped — no single-family standard for district MUG');

    const none = sfV1ToElements({ status: 'done', basis: 'by_right', lots: 0, reason: 'no lot of 10000 sf (70 x 145 ft) fits on the frontage or beside a new street: 1.59 ac buildable', notes: ['no new street fits with 70 x 145 ft lots'] });
    expect(none.elements).toHaveLength(0);
    expect(none.summary.basisLine).toBe('0 lots by right — no lot of 10000 sf (70 x 145 ft) fits on the frontage or beside a new street: 1.59 ac buildable · generator: sf_v1');

    const { fails: _omitted, ...planWithoutFails } = PLAN;
    void _omitted;
    expect(sfV1ToElements(planWithoutFails).summary.fails).toEqual(['open.unassigned', 'street.grade_max']);

    // one lot reads as one lot (0 River Road Pike, R80, 26 ac)
    expect(sfV1ToElements({ ...PLAN, lots: 1 }).summary.basisLine.startsWith('1 lot @ 65 × 125 ft by right')).toBe(true);
  });
});

describe('2026-11-04: the competition, the new layers, the options that are not overrides', () => {
  it('a pattern choice and module_by_right are by-right choices, not overrides', async () => {
    const { withoutPattern } = await import('./sfV1Plan');
    expect(isOverride({ pattern: 'grid' })).toBe(false);
    expect(isOverride({ pattern: 'neighborhood', module_by_right: true })).toBe(false);
    expect(isOverride({ module_by_right: false })).toBe(false);
    expect(isOverride({ pattern: 'grid', lot_w_ft: 50 })).toBe(true);
    expect(isOverride({ flood: 'floodway' })).toBe(true);
    expect(withoutPattern({ pattern: 'grid', flood: 'floodway' })).toEqual({ flood: 'floodway' });
  });

  it('a test that passes over its limit is reported as such; the steep-ground note is found', async () => {
    const { passesOverLimit, steepGroundNote } = await import('./sfV1Plan');
    expect(passesOverLimit({ id: 'street.grade_max', pass: true, value: 12, limit: 10, ft_over_limit: 100 })).toEqual({ over: 2, ftOver: 100 });
    expect(passesOverLimit({ id: 'street.grade_max', pass: true, value: 8, limit: 10 })).toBeNull();
    expect(passesOverLimit({ id: 'street.grade_max', pass: false, value: 26.8, limit: 10 })).toBeNull();
    expect(steepGroundNote(['1 lots added', 'ground averages 36% slope with 325 ft of fall across the parcel: …'])).toContain('36% slope');
    expect(steepGroundNote(['no new street fits with 100 x 200 ft lots'])).toBeNull();
  });

  it('the pattern reads as a phrase in the basis line', async () => {
    const { patternPhrase } = await import('./sfV1Plan');
    expect(patternPhrase('loop')).toBe(' on a loop');
    expect(patternPhrase('2 loops')).toBe(' on two loops');
    expect(patternPhrase('frontage lots, no new street')).toBe(' as frontage lots (no new street)');
    expect(patternPhrase('grid')).toBe(' on a street grid');
    expect(patternPhrase('neighborhood')).toBe(' as a neighborhood plan');
    expect(patternPhrase(null)).toBe('');
  });

  it('draws the flood hold first, the trail as a band, the green strip and a reserve piece', async () => {
    const { trailStrips3857 } = await import('./sfV1Plan');
    const strips = trailStrips3857(`LINESTRING(${X} ${Y},${X + 300} ${Y},${X + 300} ${Y + 200})`);
    expect(strips.length).toBe(1);
    const { elements } = sfV1ToElements(
      {
        ...PLAN,
        trail_wkt: `LINESTRING(${X} ${Y + 600},${X + 400} ${Y + 600})`,
        green_strip_wkt: `POLYGON${rect(X, Y + 580, 400, 40)}`,
        open_pieces: [{ kind: 'reserve', acres: 1.2 }],
        open_wkt: `MULTIPOLYGON(${rect(X + 600, Y, 100, 100)})`,
      },
      { holdWkt: `POLYGON${rect(X - 500, Y, 400, 400)}` }
    );
    expect(elements[0]!.id).toBe('sfv1-hold-1');
    expect(elements[0]!.name).toBe('Flood hazard area · held out');
    expect(elements.some(e => e.id === 'sfv1-trail-1')).toBe(true);
    expect(elements.some(e => e.id === 'sfv1-green-strip-1')).toBe(true);
    expect(elements.find(e => e.id === 'sfv1-open-1')!.name).toBe('Reserve');
    expect(openStyle('reserve: commercial').name).toBe('Reserve — commercial');
    // the new layers are greenspace: the zero-overlap gate is untouched by them
    expect(validatePlanElements(elements).ok).toBe(true);
  });

  it('summarizes the competition: rows by the drawn pattern, best, structured and the price of the structure', async () => {
    const { summarizeCandidates } = await import('./sfV1Plan');
    const cand = (requested: string, pattern: string | null, lots: number, fails: string[], total: number) => ({
      requested, pattern, status: 'done', lots, fails, notes: [], street_ft: 2000, lots_per_100ft: 1.2, open_pct: 8, connections: 3,
      score: { total, yield: { score: 6 }, geometry: { score: 7.6 } },
    });
    // 4701 Bowfield Dr: the loop is best (35, no fails), the neighborhood plan forgoes 10
    const bowfield = summarizeCandidates({
      status: 'done', best_requested: 'loop', best_by_score: 'loop', best_lots: 35, structured_lots: 25, lots_forgone_for_structure: 10, arithmetic: 36, ms: 4436,
      candidates: [cand('grid', 'grid', 25, ['street.grade_max'], 5.7), cand('neighborhood', 'neighborhood', 25, ['street.grade_max'], 5.7), cand('loop', 'loop', 35, [], 5.9)],
    })!;
    expect(bowfield.rows.map(r => r.label)).toEqual(['grid', 'neighborhood', 'loop']);
    expect(bowfield.rows.find(r => r.isBest)!.requested).toBe('loop');
    expect(bowfield.rows.find(r => r.isStructured)!.requested).toBe('neighborhood');
    expect(bowfield.sentence).toBe('The structured plan gives up 10 lots (35 → 25): the price of the structure. The owner decides.');
    expect(bowfield.rows[0]!.criteria.map(c => c.name)).toEqual(['yield', 'geometry']);
    // 3736 Old Clarksville Pike: the fewest-fails rule picks 7 lots on a single street over 16 that fail three tests
    const clarksville = summarizeCandidates({
      status: 'done', best_requested: 'loop', best_lots: 7, structured_lots: 16, lots_forgone_for_structure: -9,
      candidates: [cand('grid', 'grid', 16, ['a', 'b', 'c'], 4.1), cand('neighborhood', 'neighborhood', 16, ['a', 'b', 'c'], 4.4), cand('loop', 'single street', 7, ['open.unassigned'], 4.3)],
    })!;
    expect(clarksville.rows[2]!.label).toBe('single street');
    expect(clarksville.rows[2]!.fellBack).toBe(false); // the loop grammar drawing a single street is not a fallback
    // open.unassigned is a quality flag, not a code fail (third audit): the single street fails no code test
    expect(clarksville.sentence).toContain('draws 9 lots more (16 against 7) but fails 3 tests of the code to the best plan\'s 0');
    // a neighborhood request that drew a grid says so; nothing drawn anywhere is one line
    const fell = summarizeCandidates({ status: 'done', best_requested: 'grid', candidates: [cand('neighborhood', 'grid', 10, [], 5), cand('grid', 'grid', 10, [], 5)] })!;
    expect(fell.rows[0]!.fellBack).toBe(true);
    const none = summarizeCandidates({ status: 'done', best_lots: 0, candidates: [cand('grid', null, 0, [], 0), cand('neighborhood', null, 0, [], 0), cand('loop', null, 0, [], 0)] })!;
    expect(none.allZero).toBe(true);
    expect(none.rows[0]!.label).toBe('grid grammar: nothing drawn');
    expect(none.sentence).toContain('all draw 0');
    // 1083 B Lakewalk Dr: the grid draws 1 lot, the neighborhood nothing — not "gives up 1 lot"
    const lake = summarizeCandidates({ status: 'done', best_requested: 'grid', lots_forgone_for_structure: 1, candidates: [cand('grid', 'grid', 1, [], 3.1), cand('neighborhood', null, 0, [], 0), cand('loop', null, 0, [], 0)] })!;
    expect(lake.sentence).toBe('Only the grid draws lots here (1); the neighborhood grammar draws none, so there is no structured plan to weigh against it.');
    // 0 Sullivan Hollow Rd: every pattern fails the street grade — said before the ranking
    const g = ['street.dead_end_max', 'open.unassigned', 'street.grade_max'];
    const hollow = summarizeCandidates({ status: 'done', best_requested: 'grid', lots_forgone_for_structure: 2, candidates: [cand('grid', 'grid', 15, g, 4.1), cand('neighborhood', 'neighborhood', 13, g, 4.2), cand('loop', 'T street', 5, g, 3)] })!;
    expect(hollow.sentence.startsWith("Every pattern's streets fail the grade limit here, so none is buildable as drawn")).toBe(true);
    expect(hollow.sentence).toContain('gives up 2 lots (15 → 13)');
    // 0 Neelys Bend Rd: only one pattern draws lots, and its streets fail the grade
    const neely = summarizeCandidates({ status: 'done', best_requested: 'neighborhood', lots_forgone_for_structure: 0, candidates: [cand('grid', null, 0, [], 0), cand('neighborhood', 'neighborhood', 2, g, 2.1), cand('loop', null, 0, [], 0)] })!;
    expect(neely.sentence.startsWith('The only pattern that draws lots here fails the street grade')).toBe(true);
  });

  it('names the anon timeout in words a user can act on', async () => {
    const { competitionErrorText } = await import('./sfV1Plan');
    expect(competitionErrorText('canceling statement due to statement timeout')).toContain('20 s the server allows the app');
    expect(competitionErrorText('permission denied')).toBe('permission denied');
  });
});

describe('lots on a parcel\'s holes (0 Longwood Pl, 2026-11-04)', () => {
  it('finds the lots that lie in the holes and how much', async () => {
    const { parcelHoles3857, lotsOnParcelHoles } = await import('./sfV1Plan');
    const { intersection, polygons } = await import('../../../engine/geometry');
    const sq = (x: number, y: number, d: number) => [[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]];
    // a 200 x 200 m parcel near Nashville's latitude with a 60 x 60 m hole
    const X = -9650000, Y = 4310000;
    const parcel = { type: 'Polygon', coordinates: [sq(X, Y, 200), sq(X + 20, Y + 20, 60)] };
    const holes = parcelHoles3857(parcel);
    expect(holes.length).toBe(1);
    const lotIn = { type: 'Polygon', coordinates: [sq(X + 30, Y + 30, 30)] } as never;
    const lotOut = { type: 'Polygon', coordinates: [sq(X + 120, Y + 120, 30)] } as never;
    const r = lotsOnParcelHoles([lotIn, lotOut], holes, (a, b) => polygons(intersection(a, b)))!;
    expect(r.lotsOnHoles).toBe(1);
    expect(r.lots).toBe(2);
    expect(r.overlapSf).toBeGreaterThan(5000); // 900 m² less the Mercator scale ≈ 6,300 SF
    expect(lotsOnParcelHoles([lotIn], [], () => [])).toBeNull();
  });
});

describe('two driveways that share pavement are one apron (0 Brittany Park Dr, engine g18)', () => {
  it('the second driveway is cut to the first, and the plan passes the overlap gate', async () => {
    const { validatePlanElements } = await import('../../../engine/validatePlan');
    // two 12-ft driveways whose first 30 ft coincide over 8 ft of width
    const doubled = { ...PLAN, drives_wkt: `MULTIPOLYGON(${rect(X + 20, Y + 225, 12, 30)},${rect(X + 24, Y + 225, 12, 30)})` };
    const { elements } = sfV1ToElements(doubled);
    const drives = elements.filter(e => e.id.startsWith('sfv1-drive-'));
    expect(drives.length).toBe(2);
    const overlaps = validatePlanElements(elements as never).overlaps.filter(o => o.aId.startsWith('sfv1-drive-') && o.bId.startsWith('sfv1-drive-'));
    expect(overlaps).toEqual([]);
  });
});

describe('engine g18: the fail list is the engine\'s, and the holding answer is read', () => {
  const LANE = { pass: false, value: 1535, share: 0.55, limit_share: 0.5, rule: 'a figure, not a code test' };

  it('a figure row with pass: false is not a fail when the engine lists none', () => {
    // 0 Swiss Ave: fails [] and access.lane_on_held_land pass: false read "1 of 16 checks fail"
    const { summary } = sfV1ToElements({ ...PLAN, fails: [], tests: { 'access.lane_on_held_land': LANE, 'lot.min_area': { pass: true, limit: 10000, value: 10171, lots_under: 0 } } });
    expect(summary.fails).toEqual([]);
    expect(summary.tests.find(t => t.id === 'access.lane_on_held_land')).toMatchObject({ pass: false, figure: true });
    expect(summary.tests.find(t => t.id === 'lot.min_area')!.figure).toBeUndefined();
    expect(summary.basisLine).toContain('1 checks pass');
  });

  it('a listed fail is kept; a row the list leaves out is a figure', () => {
    const { summary } = sfV1ToElements({ ...PLAN, fails: ['access.private_drive_length'], tests: { 'access.lane_on_held_land': LANE, 'access.private_drive_length': { pass: false, limit: 750, value: 2810 } } });
    expect(summary.fails).toEqual(['access.private_drive_length']);
    expect(summary.tests.find(t => t.id === 'access.private_drive_length')!.figure).toBeUndefined();
    expect(summary.tests.find(t => t.id === 'access.lane_on_held_land')!.figure).toBe(true);
  });

  it('with no list at all the rows are read, the figure left out', () => {
    const noList = { ...PLAN, tests: { 'access.lane_on_held_land': LANE, 'street.grade_max': { pass: false, limit: 10, value: 14 } } } as SfV1Response;
    delete (noList as Record<string, unknown>).fails;
    expect(sfV1ToElements(noList).summary.fails).toEqual(['street.grade_max']);
  });

  it('a lot under the district minimum is a code fail', async () => {
    const { codeFails, qualityFlags } = await import('./sfV1Plan');
    expect(codeFails(['lot.min_area', 'access.lane_on_held_land', 'open.unassigned'])).toEqual(['lot.min_area']);
    expect(qualityFlags(['lot.min_area', 'access.lane_on_held_land'])).toEqual(['access.lane_on_held_land']);
  });

  it('the land a plan does not reach is on the summary, from an acre up', async () => {
    const { remainderSentence } = await import('./sfV1Plan');
    const held = sfV1ToElements({ ...PLAN, remainder_ac: 11.7, remainder_lots: 7 }).summary;
    expect(held.remainder).toEqual({ acres: 11.7, lots: 7 });
    expect(remainderSentence(held.remainder!)).toBe('11.7 ac inside 7 oversized lots is not planned: no street, terrace or lane drawn here reaches it. The lot count is a holding answer for that land, not a subdivision of it.');
    expect(remainderSentence({ acres: 2.41, lots: 1 })).toContain('2.4 ac inside 1 oversized lot is not planned');
    expect(sfV1ToElements({ ...PLAN, remainder_ac: 0.6, remainder_lots: 1 }).summary.remainder).toBeNull();
    expect(sfV1ToElements(PLAN).summary.remainder).toBeNull();
  });

  it('overlapping holds never read as more than the whole parcel', () => {
    // 1055 Old Dickerson Pike: flood, hillside and wetland buffer overlap and summed to "119.8% held out"
    const { summary } = sfV1ToElements({ ...PLAN, site_acres: 10, held_acres: 0, hillside_ac: 9,
      open_pieces: [{ kind: 'natural: wetland / water buffer', acres: 8 }], open_wkt: `MULTIPOLYGON(${rect(X, Y, 10, 10)})` });
    expect(summary.heldPct).not.toBeNull();
    expect(summary.heldPct!).toBeLessThanOrEqual(100);
  });

  it('the lane and easement widths the engine reports are used', () => {
    const lane = `MULTILINESTRING((${X} ${Y},${X + 400} ${Y}))`;
    const { summary } = sfV1ToElements({ ...PLAN, pattern: 'shared private drive', lots: 4, street_lines_wkt: lane,
      row_wkt: `POLYGON${rect(X, Y - 20, 400, 40)}`, pave_wkt: `POLYGON${rect(X, Y - 15, 400, 30)}`,
      metrics: { ...(PLAN.metrics ?? {}), street_ft: 0, drive_ft: 400, lane_w_ft: 16, easement_w_ft: 24 }, fails: [] });
    expect(summary.privateDrive).toMatchObject({ laneFt: 16, easementFt: 24, lengthFt: 400 });
  });

  it('the same lots with an empty fail list do not lose to a figure row', async () => {
    const { chooseAutoBest } = await import('./sfV1Plan');
    const def = { status: 'done', lots: 4, pattern: 'single street', metrics: { street_ft: 300 }, fails: ['cost.street_ft_per_lot'] };
    const best = { lots: 4, pattern: 'shared private drive', metrics: { street_ft: 0, drive_ft: 400 }, fails: [], tests: { 'access.lane_on_held_land': LANE } };
    // longer, but it fails nothing where the default carries a flag: the figure row is not counted against it
    expect(chooseAutoBest({ best_requested: 'drive', best_buildable: true, best }, def)).toMatchObject({ why: 'same_lots', bestFails: 0, defaultFails: 1 });
  });
});

describe('a shared drive is measured as what it builds (engine g17)', () => {
  it('a turnaround at the end of a drive is not lane width', async () => {
    const { bandWidthFt2274 } = await import('./sfV1Plan');
    // a 16-ft lane 207 ft long ending in a 100-ft turnaround, one outline (0 Stewarts Ferry Pike read "44-ft lane")
    const pave = `POLYGON((${X} ${Y - 8},${X + 157} ${Y - 8},${X + 157} ${Y - 50},${X + 257} ${Y - 50},${X + 257} ${Y + 50},${X + 157} ${Y + 50},${X + 157} ${Y + 8},${X} ${Y + 8},${X} ${Y - 8}))`;
    const row = `POLYGON((${X} ${Y - 12},${X + 153} ${Y - 12},${X + 153} ${Y - 54},${X + 261} ${Y - 54},${X + 261} ${Y + 54},${X + 153} ${Y + 54},${X + 153} ${Y + 12},${X} ${Y + 12},${X} ${Y - 12}))`;
    const line = `MULTILINESTRING((${X} ${Y},${X + 207} ${Y}))`;
    expect(bandWidthFt2274(pave, line)).toBe(16);
    expect(bandWidthFt2274(row, line)).toBe(24);
    expect(bandWidthFt2274(null, line)).toBeNull();
    expect(bandWidthFt2274(pave, null)).toBeNull();
    const { summary } = sfV1ToElements({ ...PLAN, pattern: 'shared private drive', lots: 4, street_lines_wkt: line, row_wkt: row, pave_wkt: pave, metrics: { ...(PLAN.metrics ?? {}), street_ft: 0, drive_ft: 207 }, fails: [] });
    expect(summary.privateDrive).toMatchObject({ easementFt: 24, laneFt: 16, lengthFt: 207 });
  });

  it('the same lots on a longer drive do not take the sheet from a shorter street', async () => {
    const { chooseAutoBest, autoBestSentence } = await import('./sfV1Plan');
    const street = { status: 'done', lots: 10, pattern: 'single street', metrics: { street_ft: 520 }, fails: [] };
    // 0 Longwood Pl: the drive reports street_ft 0 and drive_ft 536
    expect(chooseAutoBest({ best_requested: 'drive', best_buildable: true, best: { lots: 10, pattern: 'shared private drive', metrics: { street_ft: 0, drive_ft: 536 }, fails: [] } }, street)).toBeNull();
    const shorter = chooseAutoBest({ best_requested: 'drive', best_buildable: true, best: { lots: 10, pattern: 'shared private drive', metrics: { street_ft: 0, drive_ft: 300 }, fails: [] } }, street)!;
    expect(shorter).toMatchObject({ why: 'same_lots', bestStreetFt: 300, defaultStreetFt: 520 });
    expect(autoBestSentence(shorter)).toBe('The shared private drive draws the same 10 lots as the default (loop) grammar on 300 ft of new private drive against 520 ft, so the sheet shows it. It is still by right.');
    // and a default that is itself a drive is measured the same way
    const drive = { status: 'done', lots: 4, pattern: 'shared private drive', metrics: { street_ft: 0, drive_ft: 636 }, fails: [] };
    expect(chooseAutoBest({ best_requested: 'grid', best_buildable: true, best: { lots: 4, pattern: 'grid', metrics: { street_ft: 700 }, fails: [] } }, drive)).toBeNull();
  });
});

describe('chooseAutoBest with plan notes (the competition reads them; the default plan does not)', () => {
  const def = { status: 'done', lots: 12, pattern: 'loop', metrics: { street_ft: 600 }, fails: [] };
  it('puts the plan shaped by the parcel\'s own note on the sheet, even with fewer lots and even on the loop', async () => {
    const { chooseAutoBest, autoBestSentence } = await import('./sfV1Plan');
    const loop = chooseAutoBest({ best_requested: 'loop', best_buildable: true, best: { lots: 9, pattern: 'loop', metrics: { street_ft: 560 }, fails: [] }, feedback: { own_ids: ['n1'], own_params: { lot_w_ft: 70 } } }, def as never)!;
    expect(loop).toMatchObject({ requested: 'loop', why: 'your_note', bestLots: 9, defaultLots: 12 });
    expect(autoBestSentence(loop)).toBe("Your note on this parcel shapes the plan, so the sheet shows the engine's plan with it applied: 9 lots (the plan without it drew 12).");
    const pinned = chooseAutoBest({ best_requested: 'yours', best: { lots: 10, pattern: 'grid', fails: [] }, feedback: { own_ids: ['n1'], own_pattern: 'grid', pinned: true } }, def as never)!;
    expect(pinned).toMatchObject({ requested: 'yours', why: 'your_note' });
  });
  it('takes a lesson only when it won the competition', async () => {
    const { chooseAutoBest, autoBestSentence } = await import('./sfV1Plan');
    const won = chooseAutoBest({ best_requested: 'guided', best_buildable: true, best: { lots: 13, pattern: 'grid', fails: [] }, feedback: { guidance_ids: ['g1'], guidance: 'won' } }, def as never)!;
    expect(won).toMatchObject({ requested: 'guided', why: 'lesson', bestLots: 13 });
    expect(autoBestSentence(won)).toBe("A lesson from your notes on other parcels competed here and won, so the sheet shows that plan: 13 lots to the default's 12.");
    // lost: the ordinary rules apply, and a loop best stays off the sheet
    expect(chooseAutoBest({ best_requested: 'loop', best: { lots: 12, pattern: 'loop', fails: [] }, feedback: { guidance_ids: ['g1'], guidance: 'lost' } }, def as never)).toBeNull();
    // no lots: nothing to show
    expect(chooseAutoBest({ best_requested: 'yours', best: { lots: 0, fails: [] }, feedback: { own_ids: ['n1'] } }, def as never)).toBeNull();
  });
});

describe('chooseAutoBest (third audit; engine g13)', () => {
  const ZERO: SfV1Response = { status: 'done', lots: 0, fails: [] };
  it('a default that draws nothing: only a buildable best with two lots or more that the client can draw', async () => {
    const { chooseAutoBest } = await import('./sfV1Plan');
    expect(chooseAutoBest({ best_requested: 'neighborhood', best_buildable: true, best: { lots: 2, fails: [] } }, ZERO)?.why).toBe('default_empty');
    expect(chooseAutoBest({ best_requested: 'grid', best_buildable: false, best: { lots: 19, fails: ['street.grade_max'] } }, ZERO)).toBeNull();
    expect(chooseAutoBest({ best_requested: 'grid', best_buildable: true, best: { lots: 1, fails: [] } }, ZERO)).toBeNull();
    expect(chooseAutoBest({ best_requested: 'townhome', best_buildable: true, best: { lots: 32, product: 'attached', full_plan_call: 'fn_generate_th_site_plan_v3' } as never }, ZERO)).toBeNull();
    expect(chooseAutoBest({ best_requested: 'loop', best_buildable: true, best: { lots: 35, fails: [] } }, ZERO)).toBeNull();
    // no verdict fields (an older engine): code fails decide
    expect(chooseAutoBest({ best_requested: 'grid', best: { lots: 5, fails: ['open.unassigned'] } }, ZERO)?.requested).toBe('grid');
    // no default answer on hand, or the default skipped: nothing to replace
    expect(chooseAutoBest({ best_requested: 'grid', best_buildable: true, best: { lots: 5, fails: [] } }, null)).toBeNull();
    expect(chooseAutoBest({ best_requested: 'grid', best_buildable: true, best: { lots: 5, fails: [] } }, { status: 'skipped', reason: 'landlocked' })).toBeNull();
  });

  it('0 Union Hill Rd: the same 3 lots on 384 ft of street against the loop\'s 699 ft take the sheet', async () => {
    const { chooseAutoBest, autoBestSentence } = await import('./sfV1Plan');
    const loop: SfV1Response = { status: 'done', lots: 3, metrics: { street_ft: 699 }, fails: ['cost.street_ft_per_lot'] };
    const a = chooseAutoBest({ best_requested: 'neighborhood', best_buildable: true, best: { lots: 3, metrics: { street_ft: 384 }, fails: [] } }, loop)!;
    expect(a).toMatchObject({ requested: 'neighborhood', why: 'same_lots', defaultLots: 3, bestLots: 3, defaultStreetFt: 699, bestStreetFt: 384, defaultFails: 1, bestFails: 0 });
    expect(autoBestSentence(a)).toBe('The neighborhood grammar draws the same 3 lots as the default (loop) grammar on 384 ft of new street against 699 ft, failing no test to its 1, so the sheet shows it. It is still by right.');
    // equal lots go on the sheet even when the best is not buildable: the engine ranked it no worse
    expect(chooseAutoBest({ best_requested: 'grid', best_buildable: false, best: { lots: 3, fails: ['street.grade_max'] } }, { ...loop, fails: ['street.grade_max', 'street.dead_end_max'] })?.why).toBe('same_lots');
    // engine g15 (0 Hillwood Blvd): the grid request fell back to the very estate plan the default drew —
    // the same 3 lots, no street, no fails either way — so nothing takes the sheet from the default
    const estate: SfV1Response = { status: 'done', lots: 3, pattern: 'estate lots (flag lots behind the frontage)', metrics: { street_ft: 0 }, fails: [] };
    expect(chooseAutoBest({ best_requested: 'grid', best_buildable: true, best: { ...estate } }, estate)).toBeNull();
    // and the same lots on the same street with the same fails is no reason to switch either
    expect(chooseAutoBest({ best_requested: 'grid', best_buildable: true, best: { lots: 3, metrics: { street_ft: 699 }, fails: ['cost.street_ft_per_lot'] } }, loop)).toBeNull();
  });

  it('more lots go on the sheet only when buildable; the default stays whenever it draws strictly more', async () => {
    const { chooseAutoBest, autoBestSentence } = await import('./sfV1Plan');
    const def: SfV1Response = { status: 'done', lots: 4, metrics: { street_ft: 900 }, fails: [] };
    const more = chooseAutoBest({ best_requested: 'drive', best_buildable: true, best: { lots: 5, pattern: 'shared private drive', metrics: { street_ft: 857 }, fails: [] } }, def)!;
    expect(more.why).toBe('more_lots');
    expect(autoBestSentence(more)).toBe("The shared private drive draws 5 lots to the default (loop) grammar's 4 and fails no code test, so the sheet shows it. It is still by right.");
    expect(chooseAutoBest({ best_requested: 'grid', best_buildable: false, best: { lots: 9, fails: ['street.grade_max'] } }, def)).toBeNull();
    // the engine ranks code fails first, so a buildable best can draw fewer lots than a failing default: the default stays
    expect(chooseAutoBest({ best_requested: 'grid', best_buildable: true, best: { lots: 3, fails: [] } }, { ...def, fails: ['street.grade_max'] })).toBeNull();
  });
});

describe('the shared private drive (engine g13)', () => {
  it('draws the drive in an access easement, not a public right-of-way, measured off the drawing', async () => {
    const { sfV1ToElements, candidateOpt, patternPhrase, isOverride: isOv } = await import('./sfV1Plan');
    // an 857-ft drive: a 24-ft easement and a 16-ft lane along one centreline
    const drive: SfV1Response = {
      ...PLAN,
      pattern: 'shared private drive',
      lots: 2,
      bulbs_wkt: null,
      street_lines_wkt: `MULTILINESTRING((${X} ${Y + 200},${X + 857} ${Y + 200}))`,
      row_wkt: `POLYGON${rect(X, Y + 188, 857, 24)}`,
      pave_wkt: `POLYGON${rect(X, Y + 192, 857, 16)}`,
      tests: { 'access.private_drive_max_lots': { pass: true, limit: 6, value: 2, rule: 'a shared private drive serves a few lots' } },
      fails: [],
    };
    const { elements, summary } = sfV1ToElements(drive);
    expect(elements.find(e => e.id === 'sfv1-row-1')!.name).toBe('Access easement');
    const street = elements.find(e => e.id === 'sfv1-street-1')!;
    expect(street.name).toBe('Shared private drive');
    expect(street.properties).toMatchObject({ privateDrive: true, easementFt: 24, laneFt: 16 });
    expect(summary.privateDrive).toEqual({ easementFt: 24, laneFt: 16, lengthFt: 857, maxLots: 6 });
    expect(summary.basisLine).toContain('2 lots @ 65 × 125 ft by right on a shared private drive (no new public street)');
    expect(summary.basisLine).toContain('% easement /');
    expect(patternPhrase('shared private drive')).toBe(' on a shared private drive (no new public street)');
    // engine g15: flag lots behind the frontage, and the competition's 'single' row
    expect(patternPhrase('estate lots (flag lots behind the frontage)')).toBe(' as estate lots (flag lots behind the frontage, no new street)');
    const { grammarName } = await import('./sfV1Plan');
    expect(grammarName('single')).toBe('single-street grammar');
    expect(grammarName('estate')).toBe('estate lots');
    // a street plan has no private drive
    expect(sfV1ToElements(PLAN).summary.privateDrive).toBeNull();
    // "View this plan" on a drive row asks for the drive by name (self-contained since engine g14); the user's own options carry
    expect(candidateOpt('drive', { lot_w_ft: 140, pattern: 'grid' })).toEqual({ lot_w_ft: 140, pattern: 'drive' });
    expect(candidateOpt('grid', { flood: 'floodway' })).toEqual({ flood: 'floodway', pattern: 'grid' });
    expect(candidateOpt('loop', { pattern: 'grid' })).toEqual({});
    // the townhome budget is a competition setting, not an override
    expect(isOv({ th_budget_ms: 8000 })).toBe(false);
  });

  it('reads a drive row that found no lot as a reason, and the engine\'s why as lines', async () => {
    const { summarizeCandidates, whyLines } = await import('./sfV1Plan');
    const zero = (requested: string) => ({ requested, pattern: null, status: 'done', lots: 0, fails: null });
    // 0 Dry Fork Rd (679540, RS40, 37% mean slope), the live answer of 2026-11-06
    const why = 'no lot of 40000 sf (140 x 290 ft) fits on the frontage or beside a new street: 31.19 ac buildable | 25.0 ac steeper than 25% held out as hillside (no lots or pads on it; a street may still cross it and is graded against the limit); grid: 2 local streets 920 ft apart, connectors every 700 ft';
    const dry = summarizeCandidates({
      status: 'done', best_requested: 'grid', best_lots: 0, verdict: 'no pattern draws a lot here', best_buildable: false, why,
      candidates: [zero('grid'), zero('neighborhood'), zero('loop'),
        { requested: 'drive', pattern: null, status: 'failed', lots: 0, error: 'no lot of 40000 sf (140 x 290 ft) fits on the frontage or beside a new street: 31.19 ac buildable' }] as never,
    })!;
    expect(dry.allZero).toBe(true);
    expect(dry.sentence).toBe('No pattern fits a lot here: the grid, the neighborhood, the loop grammar and the shared private drive all draw 0.');
    const driveRow = dry.rows.find(r => r.requested === 'drive')!;
    expect(driveRow.error).toBeNull();
    expect(driveRow.nothingDrawn).toContain('no lot of 40000 sf');
    expect(driveRow.label).toBe('shared private drive: nothing drawn');
    // the grammar's own settings are not a reason
    expect(dry.why).toEqual([
      'no lot of 40000 sf (140 x 290 ft) fits on the frontage or beside a new street: 31.19 ac buildable',
      '25.0 ac steeper than 25% held out as hillside (no lots or pads on it; a street may still cross it and is graded against the limit)',
    ]);
    expect(whyLines(null)).toEqual([]);
    // a real failure stays an error
    const failed = summarizeCandidates({ status: 'done', candidates: [{ requested: 'drive', status: 'failed', lots: 0, error: 'statement timeout' }] as never })!;
    expect(failed.rows[0]!.error).toBe('statement timeout');
    expect(failed.rows[0]!.nothingDrawn).toBeNull();
  });
});

describe('engine g21 and g22: the access reading, rows not drawn for time, rows that raised', () => {
  it('reads the access object and says what the sheet should carry', () => {
    expect(parseAccess(null)).toBeNull();
    expect(parseAccess({ message: 'no type' })).toBeNull();
    const none = parseAccess({ type: 'none', message: 'no boundary on a mapped street', street_ft: 0 });
    expect(none).toEqual({ type: 'none', message: 'no boundary on a mapped street' });
    expect(isNoStreetAccess(none)).toBe(true);
    expect(isNoStreetAccess(parseAccess({ type: 'private_lane' }))).toBe(true);
    expect(isNoStreetAccess(parseAccess({ type: 'narrow_touch' }))).toBe(false);
    expect(isNoStreetAccess(parseAccess({ type: 'public_street' }))).toBe(false);
    expect(isNoStreetAccess(null)).toBe(false);
    // the engine's reading decides once an answer carries it
    expect(accessBanner(none, false)).toEqual({ text: 'No street access on record — no street, right-of-way or mapped lane on the boundary.', detail: 'no boundary on a mapped street' });
    expect(accessBanner(parseAccess({ type: 'private_lane', message: 'a lane is mapped along the boundary' }), false)?.text).toBe('No public street frontage — reached by a private lane; an access easement to confirm.');
    // where the two disagree the engine's reading wins: an unparcelled right-of-way is frontage
    expect(accessBanner(parseAccess({ type: 'unmapped_row' }), true)).toBeNull();
    expect(accessBanner(parseAccess({ type: 'public_street' }), true)).toBeNull();
    // the engine reads none where the parcel map shows frontage a street on the plan meets: the line says the two readings
    // disagree, not that there is no access (live finding 12-10, NEW-2)
    expect(accessBanner(none, false, { frontageFt: 400.4 })).toEqual({
      text: 'The engine reads no street access, but the parcel map shows 400 ft of street frontage and the plan draws a street to it. The access reading needs checking.',
      detail: 'no boundary on a mapped street',
    });
    // only a reading of none can be in conflict this way
    expect(accessBanner(parseAccess({ type: 'private_lane' }), false, { frontageFt: 400 })?.text).toMatch(/^No public street frontage/);
    expect(accessBanner(parseAccess({ type: 'public_street' }), false, { frontageFt: 400 })).toBeNull();
    // before an answer is in, the frontage layer stands in
    expect(accessBanner(null, true)).toEqual({ text: 'No street frontage — access via easement assumed.', detail: null });
    expect(accessBanner(null, false)).toBeNull();
  });

  it('a plan summary and a competition carry the reading', () => {
    const { summary } = sfV1ToElements({ status: 'done', lots: 0, access: { type: 'private_lane', message: 'reached by a private lane' } } as never);
    expect(summary.access).toEqual({ type: 'private_lane', message: 'reached by a private lane' });
    expect(sfV1ToElements({ status: 'done', lots: 0 } as never).summary.access).toBeNull();
    const comp = summarizeComp({ status: 'skipped', reason: 'landlocked: no boundary on a mapped street', access: { type: 'none', message: 'no boundary on a mapped street' } } as never)!;
    expect(comp.access).toEqual({ type: 'none', message: 'no boundary on a mapped street' });
    expect(summarizeComp({ status: 'done', candidates: [] } as never)!.access).toBeNull();
  });

  it('a row the time budget did not reach is not drawn, a reason is not an error, and what raised says so', () => {
    const comp = summarizeComp({
      status: 'done', best_requested: 'grid', best_lots: 12, best_buildable: true, verdict: 'buildable as drawn',
      candidates: [
        { requested: 'grid', pattern: 'grid', status: 'done', lots: 12, fails: [] },
        { requested: 'neighborhood', pattern: 'neighborhood', status: 'done', lots: 10, fails: [] },
        { requested: 'terrace', status: 'failed', lots: 0, error: "not drawn: the competition's time budget was spent on the patterns before it" },
        { requested: 'drive', status: 'failed', lots: 0, error: 'landlocked: no boundary on a mapped street, no unparcelled right-of-way beside it' },
        { requested: 'single', status: 'failed', lots: 0, error: 'no hillside street could be laid at the grade on this parcel' },
        { requested: 'loop', status: 'error', lots: 0, error: 'record "best" is not assigned yet' },
      ] as never,
    })!;
    const byName = Object.fromEntries(comp.rows.map(r => [r.requested, r]));
    // 0 Hart Ln, g22: the terrace is the default plan and the competition had no time left to draw it
    expect(byName.terrace!.label).toBe('terrace grammar (a hillside street with arms): not drawn');
    expect(byName.terrace!.notDrawn).toBe(true);
    expect(byName.terrace!.error).toBeNull();
    expect(byName.terrace!.nothingDrawn).toContain('time budget');
    // the engine's reason for drawing nothing is the row's grey line
    expect(byName.drive!.label).toBe('shared private drive: nothing drawn');
    expect(byName.drive!.error).toBeNull();
    expect(byName.drive!.nothingDrawn).toContain('landlocked');
    expect(byName.single!.error).toBeNull();
    expect(byName.single!.nothingDrawn).toBe('no hillside street could be laid at the grade on this parcel');
    // 4775 Drakes Branch Rd, g22: the loop row raised
    expect(byName.loop!.error).toBe('record "best" is not assigned yet');
    expect(byName.loop!.nothingDrawn).toBeNull();
    expect(byName.loop!.label).toBe('loop grammar: error');
    expect(comp.errored).toEqual(['loop']);
    expect(comp.notDrawn).toEqual(['terrace']);
    expect(comp.sentence).toContain('The loop grammar raised an engine error, so the comparison is incomplete.');
    expect(comp.sentence).toContain("The terrace grammar (a hillside street with arms) was not drawn: the competition's time budget was spent on the patterns before it.");
    // a clean competition says neither
    const clean = summarizeComp({ status: 'done', best_requested: 'grid', best_lots: 12, candidates: [{ requested: 'grid', pattern: 'grid', status: 'done', lots: 12, fails: [] }, { requested: 'neighborhood', pattern: 'neighborhood', status: 'done', lots: 12, fails: [] }] } as never)!;
    expect(clean.errored).toEqual([]);
    expect(clean.notDrawn).toEqual([]);
    expect(clean.sentence).not.toContain('engine error');
    expect(clean.sentence).not.toContain('not drawn');
  });
});

describe('which competition row is on the sheet (engine g19: the default can be replaced)', () => {
  const rows = [
    { requested: 'grid', status: 'done', pattern: 'grid', lots: 73 },
    { requested: 'loop', status: 'done', pattern: 'loop', lots: 75 },
    { requested: 'neighborhood', status: 'done', pattern: 'neighborhood', lots: 17 },
    { requested: 'terrace', status: 'failed', pattern: null, lots: 0 },
  ];
  it('is the asked grammar when the sheet is that grammar\'s plan', () => {
    expect(competitionRowOnSheet(rows, 'loop')).toBe('loop');
    expect(competitionRowOnSheet(rows, 'grid', null)).toBe('grid');
    expect(competitionRowOnSheet(rows, null)).toBeNull();
    expect(competitionRowOnSheet(rows, 'loop', { pattern: 'loop', lots: 75 })).toBe('loop');
  });
  it('0 Hart Ln: the default is the 57-lot terrace the competition did not draw, so no row is on the sheet', () => {
    expect(competitionRowOnSheet(rows, 'loop', { pattern: 'terrace (hillside street with arms)', lots: 57 })).toBeNull();
  });
  it('0 Old Clarksville Pike: the default is the 17-lot neighborhood, so that row is', () => {
    expect(competitionRowOnSheet(rows, 'loop', { pattern: 'neighborhood', lots: 17 })).toBe('neighborhood');
  });
  it('an engine error on the default puts no row on the sheet', () => {
    expect(competitionRowOnSheet(rows, 'loop', { pattern: null, lots: -1 })).toBeNull();
  });
  it('a plan summary says what the default replaced', () => {
    const { summary } = sfV1ToElements({ status: 'done', lots: 10, pattern: 'frontage lots, no new street', default_replaced: { why: 'withdrawn: the street plan fails a code test', pattern: 'loop', lots: 17, fails: ['street.grade_max'] } } as never);
    expect(summary.defaultReplaced).toEqual({ pattern: 'loop', lots: 17, why: 'withdrawn: the street plan fails a code test' });
    expect(sfV1ToElements({ status: 'done', lots: 4 } as never).summary.defaultReplaced).toBeNull();
  });
});

describe('the hillside hold (engine g14)', () => {
  it('draws hillside_wkt like the flood hold on a 0-lot answer, counts it as held land, and not twice on a drawn plan', async () => {
    const { sfV1ToElements, codeFails, qualityFlags } = await import('./sfV1Plan');
    const hill = `POLYGON${rect(X + 400, Y, 300, 300)}`;
    // 0 Dry Fork Rd: 25 of 31 ac held as hillside, no lot on the rest
    const zero: SfV1Response = {
      status: 'done', lots: 0, basis: 'by_right', site_acres: 31.19, hillside_wkt: hill, hillside_ac: 25.03, buildable_after_holds_ac: 5.64,
      reason: 'no lot of 40000 sf (140 x 290 ft) fits on the frontage or beside a new street: 5.64 ac buildable after the holds (site 31.19 ac, of which 25.0 ac held as hillside)',
    };
    const { elements, summary } = sfV1ToElements(zero);
    const hs = elements.find(e => e.id === 'sfv1-hillside-1')!;
    expect(hs.type).toBe('greenspace');
    expect(hs.name).toBe('Hillside · held out (over 25% slope)');
    expect(summary.hillsideAcres).toBe(25.03);
    expect(summary.buildableAfterHoldsAc).toBe(5.64);
    expect(summary.heldPct).toBe(80.3); // 25.03 / 31.19
    // a drawn plan already carries the hillside among its natural pieces: the same land is not drawn twice
    const drawn: SfV1Response = { ...PLAN, hillside_wkt: hill, hillside_ac: 0.3, open_pieces: [...(PLAN.open_pieces ?? []), { kind: 'natural: hillside held out (over 25% slope)', acres: 0.3 }], open_wkt: `MULTIPOLYGON(${rect(X, Y + 300, 100, 60)},${rect(X + 120, Y + 300, 60, 60)},${rect(X + 200, Y + 300, 60, 60)},${rect(X + 400, Y, 300, 300)})` };
    const d = sfV1ToElements(drawn);
    expect(d.elements.some(e => e.id.startsWith('sfv1-hillside-'))).toBe(false);
    expect(d.summary.hillsideAcres).toBe(0.3);
    // the new length test on a private drive is a quality flag, as the engine files it
    expect(codeFails(['access.private_drive_length', 'street.grade_max'])).toEqual(['street.grade_max']);
    expect(qualityFlags(['access.private_drive_length'])).toEqual(['access.private_drive_length']);
  });
});

describe('typed frontage edges (0 Ivey Point Rd, 2026-11-09)', () => {
  it('reads the engine\'s edge classes out of the skip reason and never calls an open edge a street', () => {
    const reason = 'landlocked: the longest touch on a street is 2069 ft (a street run needs 40 ft, a terminus gap 30 ft); no vacant neighbour to connect through (neighbours by edge length: open_edge 2069 ft, residential 945 ft)';
    const edges = parseEdgeClasses(reason);
    expect(edges).toEqual([
      { kind: 'open_edge', label: 'open edge (no street, no parcel)', ft: 2069 },
      { kind: 'residential', label: 'residential neighbour', ft: 945 },
    ]);
    expect(edgeClassSentence(edges)).toBe('2,069 ft open edge (no street, no parcel) · 945 ft residential neighbour · no mapped street contact');
    expect(parseEdgeClasses('floodplain leaves no buildable piece')).toEqual([]);
    expect(edgeClassSentence([])).toBeNull();
  });
});

describe('the engine\'s house plans on the lots (2026-11-09)', () => {
  it('labels each lot and pad with its catalogue plan, counts the placed ones, and leaves generic pads plain', () => {
    const house = (beds: number, sf: number) => ({ plan: '12500', floorplan_id: 'fp-1', footprint_sf: sf, w_ft: 62.8, d_ft: 66.7, beds, baths: 3, floors: 1, garage: true, turned: false, source: 'public.floorplans (CubiCasa5k)' });
    const lots = sfV1ToElements(PLAN).elements.filter(e => e.id.startsWith('sfv1-lot-')).length;
    const houses = Array.from({ length: lots }, (_, i) => (i === 0 ? null : house(i % 2 ? 4 : 3, 2068 + i)));
    const { elements, summary } = sfV1ToElements({ ...PLAN, houses, houses_placed: lots - 1 });
    const lot1 = elements.find(e => e.id === 'sfv1-lot-1')!;
    const lot2 = elements.find(e => e.id === 'sfv1-lot-2')!;
    expect(lot1.properties?.houseLabel).toBeUndefined();
    expect(lot2.properties?.houseLabel).toBe('4 bed · 2,069 sf');
    expect(lot2.properties?.houseBeds).toBe(4);
    const pad1 = elements.find(e => e.id === 'sfv1-pad-1')!;
    const pad2 = elements.find(e => e.id === 'sfv1-pad-2')!;
    expect(pad1.name).toBe('House 1');
    expect(pad2.name).toBe('House 2 · provisional pad · 2,069 sf footprint');
    expect(pad2.properties?.floorplanId).toBe('fp-1');
    expect(pad2.properties?.areaSqFt).toBe(2069);
    expect(summary.housesPlaced).toBe(lots - 1);
    // without the key the summary says nothing rather than zero
    expect(sfV1ToElements(PLAN).summary.housesPlaced).toBeNull();
    expect(houseLabel(null)).toBeNull();
    expect(houseLabel({ beds: 3 })).toBe('3 bed');
  });
});

describe('a flag lot is one member: body and pole (6404 Eatons Creek Rd, 4727 Post Rd, 2026-11-10)', () => {
  const sq = (x: number, y: number, w: number, h: number) => `((${x} ${y},${x + w} ${y},${x + w} ${y + h},${x} ${y + h},${x} ${y}))`;
  // the engine's shape: three lots, the last two flag lots (pole first on one, body first on the other)
  const resp: SfV1Response = {
    status: 'done', lots: 3, basis: 'by_right', fails: [],
    lot_kinds: ['estate', 'flag', 'flag'], lot_areas_sf: [40600, 123757, 123826],
    lots_wkt: `GEOMETRYCOLLECTION(POLYGON${sq(1715500, 652600, 140, 290)},MULTIPOLYGON(${sq(1715640, 652600, 300, 400)},${sq(1715640, 653000, 20, 200)}),MULTIPOLYGON(${sq(1715960, 653000, 20, 200)},${sq(1715960, 652600, 300, 400)}))`,
    pads_wkt: `GEOMETRYCOLLECTION(MULTIPOLYGON(${sq(1715520, 652700, 40, 50)}),MULTIPOLYGON(${sq(1715700, 652700, 40, 50)}),MULTIPOLYGON(${sq(1716000, 652700, 40, 50)}))`,
    houses: [{ beds: 3, footprint_sf: 2000 }, { beds: 4, footprint_sf: 3184 }, { beds: 6, footprint_sf: 3040 }],
    houses_placed: 3,
  };

  it('numbers three lots, each with its own area and house, and names each pole for its lot', () => {
    const { elements, summary } = sfV1ToElements(resp);
    const lots = elements.filter(e => /^Lot \d+$/.test(e.name ?? ''));
    expect(lots.map(e => e.name)).toEqual(['Lot 1', 'Lot 2', 'Lot 3']);
    expect(lots.map(e => e.properties?.areaSqFt)).toEqual([40600, 123757, 123826]);
    expect(lots.map(e => e.properties?.houseLabel)).toEqual(['3 bed · 2,000 sf', '4 bed · 3,184 sf', '6 bed · 3,040 sf']);
    expect(lots.map(e => e.properties?.lotKind)).toEqual(['estate', 'flag', 'flag']);
    const strips = elements.filter(e => e.id.startsWith('sfv1-access-strip-'));
    expect(strips.map(e => e.name)).toEqual(['Access strip · lot 2', 'Access strip · lot 3']);
    expect(strips.every(e => e.properties?.accessStrip === true)).toBe(true);
    // the body is the big part whichever order the engine wrote the member in
    const ring = (e: (typeof lots)[number]) => e.geometry.coordinates[0]!;
    const span = (e: (typeof lots)[number]) => Math.max(...ring(e).map(p => p[0]!)) - Math.min(...ring(e).map(p => p[0]!));
    expect(span(lots[2]!)).toBeGreaterThan(span(strips[1]!) * 5);
    expect(elements.filter(e => e.id.startsWith('sfv1-pad-')).map(e => e.name)).toEqual(['House 1 · provisional pad · 2,000 sf footprint', 'House 2 · provisional pad · 3,184 sf footprint', 'House 3 · provisional pad · 3,040 sf footprint']);
    expect(summary.lots).toBe(3);
  });

  it('a bare MULTIPOLYGON is one lot per polygon, with no strips', () => {
    const { elements } = sfV1ToElements({ status: 'done', lots: 2, fails: [], lots_wkt: `MULTIPOLYGON(${sq(0, 0, 100, 100)},${sq(100, 0, 100, 100)})` });
    expect(elements.filter(e => /^Lot \d+$/.test(e.name ?? ''))).toHaveLength(2);
    expect(elements.filter(e => e.id.startsWith('sfv1-access-strip-'))).toHaveLength(0);
  });
});

describe('the best plan\'s grammar without best_requested (engine release of 2026-11-09)', () => {
  const HILLS: SfV1CandidatesResponse = {
    status: 'done', best_requested: null, best_pattern: 'grid', best_lots: 17, best_buildable: true,
    best: { status: 'done', lots: 17, pattern: 'grid', fails: [], metrics: { street_ft: 1188 } } as never,
    candidates: [
      { requested: 'grid', pattern: 'grid', lots: 17, fails: [], status: 'done' },
      { requested: 'neighborhood', pattern: 'neighborhood', lots: 11, fails: [], status: 'done' },
      { requested: 'loop', pattern: 'frontage lots, no new street', lots: 14, fails: [], status: 'done' },
    ] as never,
  };
  const DEFAULT14: SfV1Response = { status: 'done', lots: 14, pattern: 'frontage lots, no new street', fails: [], metrics: { street_ft: 0 } as never };

  it('reads it off the candidate row that drew the best plan, so the best takes the sheet again (0 Hills Ln)', async () => {
    const { chooseAutoBest, summarizeCandidates } = await import('./sfV1Plan');
    expect(bestRequestedOf(HILLS)).toBe('grid');
    expect(chooseAutoBest(HILLS, DEFAULT14)).toMatchObject({ requested: 'grid', why: 'more_lots', defaultLots: 14, bestLots: 17 });
    expect(summarizeCandidates(HILLS)?.bestRequested).toBe('grid');
    // the engine's own field still wins when it is sent
    expect(bestRequestedOf({ ...HILLS, best_requested: 'neighborhood' })).toBe('neighborhood');
  });

  it('is the default when the loop row drew the best plan: nothing replaces it (0 Homeland Dr)', async () => {
    const { chooseAutoBest } = await import('./sfV1Plan');
    const same: SfV1CandidatesResponse = {
      status: 'done', best_requested: null, best_pattern: 'single street', best_lots: 5, best_buildable: true,
      best: { status: 'done', lots: 5, pattern: 'single street', fails: ['cost.street_ft_per_lot'] } as never,
      candidates: [
        { requested: 'loop', pattern: 'single street', lots: 5, fails: ['cost.street_ft_per_lot'], status: 'done' },
        { requested: 'single', pattern: 'single street', lots: 5, fails: ['cost.street_ft_per_lot'], status: 'done' },
      ] as never,
    };
    expect(bestRequestedOf(same)).toBe('loop');
    expect(chooseAutoBest(same, { status: 'done', lots: 5, pattern: 'single street', fails: ['cost.street_ft_per_lot'] })).toBeNull();
    expect(bestRequestedOf(null)).toBeNull();
    expect(bestRequestedOf({ status: 'done', best_pattern: 'grid', best_lots: 9, candidates: [] })).toBeNull();
  });

  it('the earlier rule stands: a failing default with more lots keeps the sheet from a buildable best with fewer (0 Hart Ln)', async () => {
    const { chooseAutoBest } = await import('./sfV1Plan');
    const hart: SfV1CandidatesResponse = {
      status: 'done', best_requested: null, best_pattern: 'terrace (hillside street with arms)', best_lots: 50, best_buildable: true,
      best: { status: 'done', lots: 50, pattern: 'terrace (hillside street with arms)', fails: ['open.unassigned'] } as never,
      candidates: [
        { requested: 'loop', pattern: 'loop', lots: 76, fails: ['street.grade_max'], status: 'done' },
        { requested: 'terrace', pattern: 'terrace (hillside street with arms)', lots: 50, fails: ['open.unassigned'], status: 'done' },
      ] as never,
    };
    expect(bestRequestedOf(hart)).toBe('terrace');
    expect(chooseAutoBest(hart, { status: 'done', lots: 76, pattern: 'loop', fails: ['street.grade_max'] })).toBeNull();
  });
});

// ── a failed run is not a yield (0 Osage St, production audit 2026-11-23) ─────
import { deepSearchLine as searchLine, sfV1SummaryLine as summaryLine, sfV1ToElements as toElements } from './sfV1Plan';

describe('a generator failure is worded as a failure', () => {
  const failed = toElements({ status: 'error', error: 'engine error: DELETE requires a WHERE clause', ogc_fid: 675671 } as never).summary;

  it('the basis line states no yield', () => {
    expect(failed.status).toBe('error');
    const line = summaryLine(failed);
    expect(line).toMatch(/^No by-right result — the generator failed/);
    expect(line).toContain('DELETE requires a WHERE clause');
    expect(line).not.toMatch(/\b0 lots\b/);
    expect(line).not.toMatch(/lots by right/);
  });

  it('a search over a failed sheet does not call the sheet the best', () => {
    const done = { done: true, stopped: false, triesDone: 15, triesTotal: 15, bestLots: 2, baselineLots: 0, onSheet: false, precedentFrom: null };
    expect(searchLine(done as never, true)).toBe('Checked 15 layouts. The best placed 2 lots, but no plan is on the sheet: the generator failed when it was asked to draw one.');
    expect(searchLine({ ...done, bestLots: null } as never, true)).toBe('Checked 15 layouts. No plan is on the sheet: the generator failed.');
    // a drawn sheet keeps its sentence
    expect(searchLine(done as never, false)).toBe('Checked 15 layouts. The plan on the sheet was the best.');
  });
});

describe('the engine\'s catalogue note (audit 51faeab, Delk)', () => {
  it('says catalogue matches, not placed homes', async () => {
    const { catalogueMatchNote } = await import('./sfV1Plan');
    const out = catalogueMatchNote('3 of 3 lots carry a house plan from the catalogue (sized to the lot, three bedrooms preferred, placed between the setbacks with the garage to the street; the rest keep a generic pad)');
    expect(out).toMatch(/^3 of 3 lots have a matching catalogue plan/);
    expect(out).toMatch(/not a placed home/);
    expect(catalogueMatchNote('Something else')).toBe('Something else');
  });
});
