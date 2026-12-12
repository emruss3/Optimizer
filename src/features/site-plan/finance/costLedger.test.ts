import { expect, it } from 'vitest';
import JSZip from 'jszip';
import { omDeckArrayBuffer } from '../om/buildOmDeck';
import { MEHARRY_INPUT } from '../om/__fixtures__/meharry';
import { buildBasis } from './inputs';
import { publishRental, selectedRentalScenario } from './publishScenario';
import { rentalCostLedger } from './costLedger';
import { VANTAGE_FIN, VANTAGE_SOURCES } from './__fixtures__/vantage';
import { buildWorkbook } from './excelExport';
import type { EngineBudgetLine, FinancialsResult } from '../api/planFinancials';
import capture from '../../../../scripts/visual-battery/fixtures/mt-view-dec08-publication.json';
import { PRICED_553602 } from '../tieout/__fixtures__/pricedAnswer553602';

const fees: Array<[string, number]> = [
  ['Water capacity fee', 34375], ['Sewer capacity fee', 57500], ['Water tap', 7500], ['Sewer connection', 360],
  ['Building permit', 18280], ['Zoning examination', 25], ['Plan review', 2267], ['Water and sewer availability study', 800],
  ['Grading permit', 3500], ['Codes technology fee', 1828], ['Metro Water technology fee', 430],
];
const site: Array<[string, number]> = [
  ['Asphalt paving', 44057], ['Stone base', 27462], ['Sidewalk', 111112], ['Water main', 37499],
  ['Sewer main', 29125], ['Sewer manholes', 19034], ['Storm pipe', 36449], ['Storm inlets', 28482],
  ['Electric conduit', 3262], ['Street light poles', 17248], ['Street light foundations', 10800],
  ['Street light luminaires', 5435], ['Retaining wall (CIP construction)', 100139],
  ['Sod (planted area)', 33500], ['Silt fence (erosion control)', 6665], ['Fencing (allowance)', 40864],
  ['Bioretention, water quality (allowance)', 39177], ['Earthwork excavation (cut, placed as fill on site)', 134805],
  ['Import fill (borrow)', 67738], ['Retaining wall (CIP construction)', 100139],
];
const split: EngineBudgetLine = { line: 'Building hard cost (vertical; sitework priced separately)', qty: 34560, amount: 5276880, rate: 152.69 };
// Captured Mt View line amounts only. The other underwriting assumptions are from a separate test fixture.
const mt: FinancialsResult = { ...VANTAGE_FIN,
  units: capture.apartment.program.units, unit_program: { ...VANTAGE_FIN.unit_program, units: capture.apartment.program.units },
  uses: { ...VANTAGE_FIN.uses, city_fees: 126865 }, budget: [
    { line: 'Hard cost (GC contract, all in)', qty: 34560, amount: 6048000, rate: 175 },
    split, ...[...fees, ...site].map(([line, amount]) => ({ line, amount })),
  ],
};

it('replays the 32 budget lines and holds the repeated parcel wall without double counting construction or fees', async () => {
  expect([split, ...(mt.budget ?? []).slice(2)].reduce((s, l) => s + (l.amount ?? 0), 0)).toBe(6296737);
  const basis = buildBasis({ fin: mt, src: VANTAGE_SOURCES, ...capture.apartment.program });
  const selected = selectedRentalScenario(basis, 'Base case', { purchasePrice: 0 });
  const { budget, months } = selected.model;
  expect(basis.costLedger.basis).toBe('vertical + separate sitework');
  expect(basis.costLedger.issues).toEqual([expect.stringMatching(/Repeated.*Retaining wall/)]);
  expect(budget.cityFees).toBe(126865);
  expect(budget.hard).toBeCloseTo(5276880, 2);
  expect(budget.sitework).toBe(792853);
  expect(months[0]?.spend).toBe(126865);
  expect(months.slice(1).reduce((s, m) => s + m.spend, 0)).toBeCloseTo(budget.direct - 126865, 2);
  const f = publishRental(mt, 'Base case', selected);
  expect(f.uses?.sitework).toBe(budget.sitework);
  expect((f.sources?.equity ?? NaN) + (f.sources?.senior_debt_peak ?? NaN)).toBeCloseTo(budget.total, 2);
  expect(f.budget?.reduce((s, row) => s + (row.amount ?? 0), 0)).toBeCloseTo(budget.total, 2);
  const wb = await buildWorkbook({ basis, cases: selected.cases, current: 'Base case', address: 'Mt View ledger replay', zoning: 'RM15', planLine: 'c2129126 · capture analysis', fin: mt });
  const rows = wb.getWorksheet('05 Capex & Basis')!.getRows(1, 130)!.map(row => [row.getCell('B').value, row.getCell('E').value]);
  expect(rows.find(r => r[0] === 'Separate site construction')?.[1]).toBe(792853);
  expect(rows.find(r => String(r[0]).includes('paid at closing (detail'))?.[1]).toBe(126865);
  expect(rows.filter(r => r[0] === 'Retaining wall (CIP construction)')).toHaveLength(1);
  const { buffer } = await omDeckArrayBuffer({ ...MEHARRY_INPUT, address: '5525 MT VIEW RD', revision: 'c2129126',
    pricingReceipt: 'fixture01', financials: f, internalDraft: true, program: { units: 32, gsf:34560, buildings:2 } });
  const pptx = await JSZip.loadAsync(buffer);
  const cover = await pptx.file('ppt/slides/slide1.xml')!.async('string');
  const overview = await pptx.file('ppt/slides/slide2.xml')!.async('string');
  const usd = (v: number) => '$' + Math.round(v).toLocaleString('en-US');
  expect(cover).toContain('Internal draft');
  expect(overview).toContain(usd(budget.total));
  // The deck allocates whole dollars so the displayed sources still add to the displayed uses.
  const equity = Math.round(budget.total) - Math.round(f.sources!.senior_debt_peak!);
  expect(Math.abs(equity - f.sources!.equity!)).toBeLessThan(1);
  expect(overview).toContain(usd(equity));
  expect(overview).toContain(usd(f.sources!.senior_debt_peak!));
});

it('honors typed rows, reports uncoded costs, and does not conflate distinct walls', () => {
  const ledger = rentalCostLedger({ available: true, budget: [split,
    { line: 'Same-size retaining element', category: 'sitework', cost_code: 'retaining_wall_sf', feature_id: 'wall-1', amount: 100 },
    { line: 'Same-size retaining element', category: 'sitework', cost_code: 'retaining_wall_sf', feature_id: 'wall-2', amount: 100 },
    { line: 'One-off charge', amount: 245 }, { line: 'Recorded city assessment', category: 'permit', amount: 20 },
  ] });
  expect(ledger.cityFees).toBe(20);
  expect(ledger.sitework).toBe(200);
  expect(ledger.issues.join(' ')).toContain('One-off charge');
});

it('does not add broad site quantities to a legacy all-in basis but carries explicitly priced grading extra', () => {
  const ledger = rentalCostLedger({ ...mt, budget: [mt.budget![0]!, { line: 'Sidewalk', amount: 300 },
    { line: 'Retaining wall', amount: 900 }] });
  expect(ledger.sitework).toBe(900);
  expect(ledger.cityFees).toBe(126865);
  expect(ledger.issues.join(' ')).toMatch(/overlapping scope/);
});

it('includes the Meharry capital landscape allowance in separate sitework but holds the repeated wall and unresolved engine control', () => {
  const wall = { line: 'Retaining wall (CIP construction)', qty: 73.3, qty_unit: 'SF face', rate: 85, amount: 6231 };
  const landscaping = { line: 'Landscaping and irrigation (allowance)', qty: 35, qty_unit: 'unit', rate: 1483, amount: 51905 };
  const fin: FinancialsResult = { available: true, uses: { city_fees: 141622, sitework: 529770 }, budget: [
    { ...split, qty: 52706, amount: 8047547 },
    { line: 'Sitework remainder', amount: 465403 }, wall, landscaping, { ...wall },
    { line: 'City fee subtotal', category: 'permit', amount: 141622 },
  ] };
  const ledger = rentalCostLedger(fin);
  expect(ledger.sitework).toBe(523539);
  expect(ledger.cityFees).toBe(141622);
  expect(ledger.siteLines.find(row => row.line === landscaping.line)?.phase).toBe('construction');
  expect(ledger.siteLines.filter(row => row.line === wall.line)).toHaveLength(1);
  expect(ledger.issues).toEqual([
    expect.stringMatching(/Repeated construction charge/),
    expect.stringMatching(/engine site subtotal/),
  ]);
  const typed = rentalCostLedger({ available: true, budget: [split,
    { ...landscaping, line: 'Installs planting and irrigation', cost_code: 'site:landscape_unit' },
    { line: 'Landscaping maintenance', category: 'soft', amount: 200 },
  ] });
  expect(typed.sitework).toBe(51905);
  const allIn = rentalCostLedger({ available: true, budget: [mt.budget![0]!, landscaping] });
  expect(allIn.sitework).toBe(0);
  expect(allIn.issues.join(' ')).toMatch(/overlapping scope/);
});

it('files the structured-parking levels as building cost, folds the garage credit into the building line, and adds the levels to the building rate', () => {
  const ledger = rentalCostLedger(PRICED_553602);
  expect(ledger.garageLines.map(l => [l.input, l.amount])).toEqual([['garage_above_psf', 7_152_837], ['garage_below_psf', 7_965_881]]);
  expect(ledger.garage).toBe(15_118_718);
  // one building line at the rate with DELUX's garage taken out, and nothing negative anywhere in the ledger
  expect(ledger.hardLine!.line).toBe('Building hard cost, garage priced by level below (vertical; sitework priced separately)');
  expect(ledger.hardLine!.amount).toBe(74_037_505 - 13_805_149);
  expect(ledger.buildingRate).toBeCloseTo((74_037_505 - 13_805_149) / 306_033, 9);
  expect(ledger.grossBuildingRate).toBe(241.93);
  expect(ledger.hardLine!.note).toMatch(/DELUX's garage \(\$45\.11 \/ GSF\) is taken out of the podium rate \(\$241\.93 \/ GSF\)/);
  expect(ledger.lines.filter(l => l.amount < 0)).toEqual([]);
  // the building plus the garage levels is the engine's building, garage and take-out lines to the cent
  expect(ledger.hardLine!.amount + ledger.garage).toBe(74_037_505 + 7_152_837 + 7_965_881 - 13_805_149);
  expect(ledger.hardRate! * 306_033).toBeCloseTo(75_351_074, 3);
  expect(ledger.issues).toEqual([]);
  // the basement dig is site work, and the site lines still reconcile to the engine's site uses
  expect(ledger.siteLines.some(l => l.line.startsWith('Earthwork excavation (basement'))).toBe(true);
  expect(ledger.sitework).toBe(PRICED_553602.uses!.sitework);
  // a negative amount that credits no line is shown as given and held for review
  const odd = rentalCostLedger({ available: true, budget: [split, { line: 'Sidewalk', amount: -5 }] });
  expect(odd.issues.join(' ')).toMatch(/negative budget line credits no line.*Sidewalk \(-\$5\)/);
  expect(odd.lines.some(l => l.line === 'Sidewalk' && l.amount === -5)).toBe(true);
});
