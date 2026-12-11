import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
vi.mock('../../../lib/supabase', () => ({ supabase: null }));
import { FinancialsV5 } from './FinancialsV5';
import { FinancialsPanel } from '../ui/FinancialsPanel';
import { FinancialsPage } from '../ui/ProjectPages';
import { buildBasis, caseValues, CASES } from './inputs';
import { runModel, type ModelValues } from './devModel';
import { buildWorkbook } from './excelExport';
import { foldBudgetCredits } from './budgetCredits';
import { rentalCostLedger } from './costLedger';
import { buildOmDeckModel } from '../om/deckModel';
import type { OmTablePrim } from '../om/omPrims';
import { MEHARRY_INPUT } from '../om/__fixtures__/meharry';
import { PRICED_553602 } from '../tieout/__fixtures__/pricedAnswer553602';
import { VANTAGE_SOURCES } from './__fixtures__/vantage';

/**
 * Owner, 2026-12-11, on the budget line "Garage inside the building rate, taken out ... 306,033 GSF −$45.11
 * −$13,805,149": "Why would we ever have negative costs?" The engine (fn_plan_proforma, release
 * proforma_garage_delux_2026-12-11) still returns that credit; every page and export folds it into the building line
 * (foldBudgetCredits). On 1023 21st Ave N no budget line shown or exported is negative, and every total is what it was.
 */
const ENGINE = PRICED_553602.budget!;
const amount = (re: RegExp) => ENGINE.filter(l => re.test(l.line)).reduce((t, l) => t + (l.amount ?? 0), 0);
const BUILDING = amount(/^Building hard cost/), LEVELS = amount(/^Structured parking, level /), TAKE_OUT = amount(/^Garage inside the building rate/);
// a negative figure as the pages print one: a minus sign or a hyphen before a dollar sign, or an amount in accounting
// parentheses (not a rate quoted in a note, "($45.11 / GSF)")
const NEGATIVE = /−\$|-\$|\(\$[\d,.]+\)/;
// the model's total development cost before the fold (this fixture and sources at 6ff96a57)
const TOTAL_BEFORE = 114_744_591.4748959;
const sheet = { drawnUnits: 310, gsf: 306033, stories: 6, stalls: 353 };

describe('no budget line is a negative cost (1023 21st Ave N, the garage priced by level)', () => {
  it('the engine answer carries the negative garage credit this guards against', () => {
    expect(TAKE_OUT).toBe(-13_805_149);
    expect(ENGINE.filter(l => (l.amount ?? 0) < 0).map(l => l.input)).toEqual(['garage_in_building_rate']);
  });

  it('folds the credit into one building line at the garage-excluded rate; the lines add to the same total', () => {
    const fold = foldBudgetCredits(ENGINE);
    expect(fold.lines.filter(l => (l.amount ?? 0) < 0)).toEqual([]);
    expect(fold.unmatched).toEqual([]);
    expect(fold.issues).toEqual([]);
    expect(fold.lines).toHaveLength(ENGINE.length - 1);
    expect(fold.lines.reduce((t, l) => t + (l.amount ?? 0), 0)).toBe(ENGINE.reduce((t, l) => t + (l.amount ?? 0), 0));
    const building = fold.lines.find(l => l.gross)!;
    expect(building.line).toBe('Building hard cost, garage priced by level below (vertical; sitework priced separately)');
    expect(building.amount).toBe(BUILDING + TAKE_OUT);
    expect(building.rate).toBeCloseTo(241.93 - 45.11, 1);
    expect(building.note).toBe("DELUX's garage ($45.11 / GSF) is taken out of the podium rate ($241.93 / GSF) and priced level by level instead, so the garage is counted once.");
    // the garage levels stay as their own positive lines
    expect(fold.lines.filter(l => /^Structured parking, level /.test(l.line)).map(l => l.amount)).toEqual([7_152_837, 7_965_881]);
  });

  it('keeps the building, hard cost, site work and total development cost to the cent', () => {
    const basis = buildBasis({ fin: PRICED_553602, src: VANTAGE_SOURCES, ...sheet });
    const ledger = rentalCostLedger(PRICED_553602);
    // app building cost = the engine's building and garage lines (and its building uses)
    expect(ledger.hardLine!.amount + ledger.garage).toBe(BUILDING + LEVELS + TAKE_OUT);
    expect(Math.round(basis.program.gsf * basis.inputs.hard_cost_psf.value)).toBe(PRICED_553602.uses!.building);
    expect(basis.inputs.sitework.value).toBe(PRICED_553602.uses!.sitework);
    expect(basis.inputs.city_fees.value).toBe(PRICED_553602.uses!.city_fees);
    const r = runModel(basis.program, caseValues(basis, 'Base case'));
    // recorded before the fold (the same fixture and sources at 6ff96a57)
    expect(r.budget.hard).toBeCloseTo(75_351_074, 2);
    expect(r.budget.sitework).toBe(10_192_788);
    expect(r.budget.total).toBeCloseTo(TOTAL_BEFORE, 4);
    expect(r.budget.cityFees).toBe(1_265_220);
  });

  it('shows no negative amount on the Development Budget or the Structured parking card', () => {
    render(<FinancialsV5 fin={PRICED_553602} ogcFid={553602} address="1023 21ST AVE N" {...sheet}
      sources={{ status: 'done', data: VANTAGE_SOURCES }} current="Base case" onCurrent={() => {}} overrides={{}} onOverrides={() => {}} />);
    fireEvent.click(screen.getByTestId('fin5-tab-development-budget'));
    const garage = screen.getByTestId('fin5-garage').textContent!;
    for (const id of ['fin5-uses', 'fin5-garage', 'fin5-sitework', 'fin5-fees']) expect(screen.getByTestId(id).textContent, id).not.toMatch(NEGATIVE);
    expect(garage).not.toMatch(/Garage inside the building rate/);
    expect(garage).toContain('Building hard cost, garage priced by level below');
    expect(garage).toContain('$60,232,356');
    expect(garage).toContain('Structured parking, all levels$15,118,718');
    expect(garage).toContain('Building with structured parking$75,351,074');
    expect(screen.getByTestId('fin5-garage-note').textContent).toContain("DELUX's garage ($45.11 / GSF) is taken out of the podium rate");
    expect(screen.queryByTestId('fin5-budget-evidence')).toBeNull();
    cleanup();
  });

  it('lists no negative line on the Financials panel or the Financials page budget', () => {
    render(<FinancialsPanel state={{ status: 'done', data: PRICED_553602 }} drawnUnits={310} options={{}} onOptions={() => {}} onRun={() => {}} />);
    const panel = screen.getByTestId('financials-budget');
    expect(panel.textContent).not.toMatch(NEGATIVE);
    expect(panel.textContent).not.toMatch(/Garage inside the building rate/);
    cleanup();
    render(<FinancialsPage state={{ status: 'done', data: PRICED_553602 }} options={{}} onOptions={() => {}} onRun={() => {}} drawnUnits={310} drawnMix={null}
      planLine={null} openCheck={null} panel={null} frontier={null} onViewCheck={() => {}} designState="ready" />);
    fireEvent.click(screen.getByTestId('financials-tab-sources'));
    const page = screen.getByTestId('financials-page-budget');
    expect(page.textContent).not.toMatch(NEGATIVE);
    expect(page.textContent).toContain('Building hard cost, garage priced by level below');
    cleanup();
  });

  it('exports no negative budget row on sheet 05', async () => {
    const basis = buildBasis({ fin: PRICED_553602, src: VANTAGE_SOURCES, ...sheet });
    const cases = Object.fromEntries(CASES.map(c => [c, caseValues(basis, c)])) as Record<(typeof CASES)[number], ModelValues>;
    const wb = await buildWorkbook({ basis, cases, current: 'Base case', address: '1023 21st Ave N', zoning: 'MUG', planLine: 'Podium', fin: PRICED_553602 });
    const s = wb.getWorksheet('05 Capex & Basis')!;
    const names = new Set([...ENGINE, ...foldBudgetCredits(ENGINE).lines].map(l => l.line));
    const rows: Array<[string, number]> = [];
    s.eachRow(row => {
      const label = String(row.getCell(2).value ?? '').trim();
      const v = row.getCell(5).value as { formula?: string } | number | null;
      const n = typeof v === 'number' ? v : v && typeof v === 'object' && v.formula && /^-?[\d.]+$/.test(v.formula) ? Number(v.formula) : null;
      if (names.has(label) && n != null) rows.push([label, n]);
    });
    expect(rows.length).toBeGreaterThan(20);
    expect(rows.filter(([, n]) => n < 0)).toEqual([]);
    expect(rows.some(([l]) => /^Garage inside the building rate/.test(l))).toBe(false);
  });

  it('prints no negative budget line in the offering memorandum', () => {
    const deck = buildOmDeckModel({ ...MEHARRY_INPUT, financials: PRICED_553602 });
    const t = deck.slides.find(x => x.kind === 'budget')!.prims!.find(p => p.t === 'table') as OmTablePrim;
    const names = new Set([...ENGINE, ...foldBudgetCredits(ENGINE).lines].map(l => l.line));
    const listed = t.rows.slice(1).filter(r => names.has(r[0]!.text));
    expect(listed.length).toBeGreaterThan(5);
    expect(listed.filter(r => NEGATIVE.test(r[r.length - 1]!.text))).toEqual([]);
    expect(t.rows.some(r => /^Garage inside the building rate/.test(r[0]!.text))).toBe(false);
  });

  it('folds any credit into the line of its quantity; one it cannot match is shown as given and listed as evidence', () => {
    const fold = foldBudgetCredits([
      { line: 'Sidewalk', qty: 1000, qty_unit: 'SF', rate: 15, amount: 15000 },
      { line: 'Sidewalk credit (reused slab)', qty: 1000, qty_unit: 'SF', rate: -2, amount: -2000 },
      { line: 'Rebate', amount: -500 },
    ]);
    expect(fold.lines.map(l => [l.line, l.amount])).toEqual([['Sidewalk, net of sidewalk credit (reused slab)', 13000], ['Rebate', -500]]);
    expect(fold.issues).toEqual(['A negative budget line credits no line it could be netted into and is shown as given: Rebate (-$500).']);
    render(<FinancialsV5 fin={{ ...PRICED_553602, budget: [...ENGINE, { line: 'Rebate', amount: -500 }] }} ogcFid={553602} address="1023 21ST AVE N" {...sheet}
      sources={{ status: 'done', data: VANTAGE_SOURCES }} current="Base case" onCurrent={() => {}} overrides={{}} onOverrides={() => {}} />);
    fireEvent.click(screen.getByTestId('fin5-tab-development-budget'));
    expect(screen.getByTestId('fin5-budget-evidence').textContent).toContain('Rebate (-$500)');
    cleanup();
  });
});
