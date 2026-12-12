import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type ExcelJS from 'exceljs';
import { FinancialsV5, type Overrides } from './FinancialsV5';
import { VANTAGE_SOURCES } from './__fixtures__/vantage';
import { PRICED_553602 } from '../tieout/__fixtures__/pricedAnswer553602';
import { buildBasis, type CaseName } from './inputs';
import { selectedRentalScenario } from './publishScenario';
import { residualLand } from './devModel';

// Audit 08. Recorded plan pricing, Vantage assumptions and a synthetic 60/40 split.
// The hard template includes sitework that must be excluded before normalizing the trade shares.
const template = vi.hoisted(() => ({
  source: { project: 'Reference', units: 100, gsf: 100000, document: 'Schedule' },
  hard_total: 100, soft_total: 100,
  hard: [{ group: 'Site work', line: 'Site', amount: 10, share: 0.1 },
    { group: 'Building', line: 'Framing', amount: 60, share: 0.6 },
    { group: 'GC fee and markups', line: 'Fee', amount: 30, share: 0.3 }],
  soft: [{ line: 'Drawings', amount: 60, share: 0.6 }, { line: 'Title', amount: 40, share: 0.4 }],
}));
vi.mock('../../../lib/supabase', () => ({ supabase: { rpc: async (name: string) => {
  if (name !== 'fn_mf_budget_template') throw Error(name);
  return { data: template, error: null };
} } }));
const downloads: ExcelJS.Workbook[] = [];
vi.mock('./excelExport', async actual => ({
  ...(await actual<typeof import('./excelExport')>()),
  downloadWorkbook: async (wb: ExcelJS.Workbook) => { downloads.push(wb); },
}));

const plan = { fin: PRICED_553602, drawnUnits: 349, gsf: 306033, stories: 6, stalls: 353 };
const basis = buildBasis({ ...plan, src: VANTAGE_SOURCES });
const read = (label: string) => Number((screen.getByLabelText(label) as HTMLInputElement).value.replace(/,/g, ''));
function edit(label: string, dollars: number) {
  const el = label.startsWith('fin5-') ? screen.getByTestId(label) : screen.getByLabelText(label);
  fireEvent.change(el, { target: { value: String(dollars) } });
  fireEvent.blur(el);
}
const reset = (label: string) => fireEvent.click(screen.getByLabelText('Reset ' + label));
const select = (c: CaseName) => fireEvent.change(screen.getByTestId('fin5-case'), { target: { value: c } });
const uses = (label: string) => within(screen.getByTestId('fin5-uses')).getByText(label).nextElementSibling?.textContent;

async function mount(initial: Overrides = {}, start: CaseName = 'Base case') {
  let state: { overrides: Overrides; selected: ReturnType<typeof selectedRentalScenario> };
  function Scenario() {
    const [current, setCurrent] = useState<CaseName>(start);
    const [overrides, setOverrides] = useState(initial);
    const selected = selectedRentalScenario(basis, current, overrides);
    state = { overrides, selected };
    return <FinancialsV5 {...plan} ogcFid={553602} address="Fixture" sources={{ status: 'done', data: VANTAGE_SOURCES }}
      current={current} onCurrent={setCurrent} overrides={overrides} onOverrides={setOverrides} selected={selected} />;
  }
  const view = render(<Scenario />);
  fireEvent.click(screen.getByTestId('fin5-tab-development-budget'));
  fireEvent.click(await screen.findByTestId('fin5-bd-soft-toggle'));
  fireEvent.click(screen.getByTestId('fin5-bd-building-toggle'));
  return { ...view, state: () => state, model: () => state.selected.model };
}

afterEach(() => { cleanup(); downloads.length = 0; });

describe('case-specific budget lines and the original construction basis', () => {
  it('adds exactly $1,000 to soft cost twice and resets every downstream amount and return each time', async () => {
    const { model, state } = await mount();
    const start = model();
    expect(uses('Soft costs and design')).toBe('$8,353,878');
    expect(uses('Total development cost')).toBe('$114,744,591');
    expect(screen.getByTestId('fin5-bd-soft').textContent).toContain('9.8% of construction');
    for (let i = 0; i < 2; i++) {
      expect(read('Title')).toBe(3_341_551);
      edit('Title', 3_342_551);
      expect(model().budget.soft - start.budget.soft).toBeCloseTo(1000, 6);
      expect(uses('Soft costs and design')).toBe('$8,354,878');
      expect(uses('Total development cost')).toBe('$114,745,702');
      expect(read('Drawings')).toBe(5_012_327);
      edit('Title', 3_343_551);
      expect(model().budget.soft - start.budget.soft).toBeCloseTo(2000, 6);
      reset('Title');
      expect(model()).toEqual(start);
      expect(state().overrides).toEqual({});
      expect(screen.queryByTestId('fin5-reset-soft_pct')).toBeNull();
    }
  });

  it('isolates cases through JSON reopen and exports the selected rate and exact line split', async () => {
    const first = await mount();
    const start = first.model();
    edit('Title', read('Title') + 1000);
    const base = first.model();
    select('Downside');
    expect(screen.queryByLabelText('Reset Title')).toBeNull();
    edit('Title', read('Title') + 2000);
    const saved = JSON.parse(JSON.stringify(first.state().overrides));
    first.unmount();
    const { model } = await mount(saved, 'Downside');
    expect(model().budget.soft - start.budget.soft).toBeCloseTo(2000, 6);
    select('Base case');
    expect(model()).toEqual(base);
    fireEvent.click(screen.getByTestId('fin5-export'));
    await waitFor(() => expect(downloads).toHaveLength(1), { timeout: 20000 });
    const sheet = downloads[0]!.getWorksheet('05 Capex & Basis')!;
    const labels = sheet.getColumn(2).values as unknown[];
    const row = (name: string) => labels.findIndex(x => typeof x === 'string' && x.trim().startsWith(name));
    // Check the actual formula operands. A cached share stays stale after changing area in Calc.
    const formula = (name: string) => sheet.getCell('G' + row(name)).formula;
    const [, rate, dollars] = /^IFERROR\(([\d.]+)\+([\d.]+)\/[^,]+,0\)$/.exec(formula('Soft cost rate'))!;
    const soft = (base.budget.hard + base.budget.sitework) * Number(rate) + Number(dollars);
    expect(soft).toBeCloseTo(base.budget.soft, 6);
    expect(Number(dollars)).toBeCloseTo(start.budget.soft * 0.4 + 1000, 6);
    expect(soft - Number(dollars)).toBeCloseTo(start.budget.soft * 0.6, 6);
    expect(formula('Title')).toContain(`MIN(1,${dollars}/(`);
    expect(formula('Drawings')).toContain(`MAX(0,1-${dollars}/(`);
    reset('Title');
    expect(model()).toEqual(start);
    select('Downside');
    expect(read('Title')).toBe(3_343_551);
  }, 30000);

  it('can reset all locked lines in either group, preserving the previous manual rate and separate sitework', async () => {
    const { model, state } = await mount({ 'Base case': { soft_pct: 0.12 } });
    const start = model();
    edit('Title', read('Title') + 1200);
    edit('Drawings', read('Drawings') + 3500);
    edit('Framing', read('Framing') + 2000);
    expect(model().budget.hard - start.budget.hard).toBeCloseTo(2000, 6);
    expect(model().budget.soft - start.budget.soft).toBeCloseTo(4700, 6);
    reset('Drawings');
    expect(model().budget.soft - start.budget.soft).toBeCloseTo(1200 + 0.6 * 0.12 * 2000, 6);
    reset('Framing');
    reset('Title');
    expect(model()).toEqual(start);
    expect(state().overrides).toEqual({ 'Base case': { soft_pct: 0.12 } });
    edit('Title', read('Title') + 300);
    edit('fin5-input-soft_pct', 15);
    expect(screen.queryByLabelText('Reset Title')).toBeNull();
    expect(model().budget.soft).toBeCloseTo((start.budget.hard + start.budget.sitework) * 0.15, 6);
    edit('Title', 0);
    fireEvent.click(screen.getByTestId('fin5-reset-soft_pct'));
    expect(state().overrides).toEqual({});
    expect(state().selected.cases['Base case'].soft_pct).toBe(basis.inputs.soft_pct.value);
  });

  it('uses zero sitework, updates free lines with construction, and suspends edits without a basis', async () => {
    const { model, state } = await mount({ 'Base case': { sitework: 0 } });
    const start = model();
    edit('Title', 0);
    expect(model().budget.soft).toBeCloseTo(start.budget.soft * 0.6, 6);
    reset('Title');
    edit('Title', read('Title') + 1000);
    expect(model().budget.soft - start.budget.soft).toBeCloseTo(1000, 6);
    const title = read('Title');
    edit('fin5-input-hard_cost_psf', 0);
    expect(model().budget.soft).toBe(0);
    expect(read('Title')).toBe(0);
    expect((screen.getByLabelText('Title') as HTMLInputElement).disabled).toBe(true);
    edit('fin5-input-sitework', 999999);
    expect(read('Title')).toBe(title);
    expect(read('Drawings')).toBe(Math.round(0.6 * basis.inputs.soft_pct.value * 999999));
    expect(model().budget.land).toBe(residualLand(basis.program, state().selected.cases['Base case']).land);
    fireEvent.click(screen.getByTestId('fin5-reset-hard_cost_psf'));
    edit('Framing', read('Framing') + 1234);
    const before = model().budget;
    edit('fin5-gsf', 0);
    expect(model().budget.hard).toBe(0);
    expect(read('Framing')).toBe(0);
    expect(read('Title')).toBe(title);
    fireEvent.click(screen.getByTestId('fin5-gsf-reset'));
    expect(model().budget).toEqual(before);
  });

  it('converts every visible amount when the saved split must be rescaled to its total', async () => {
    const { model } = await mount({ budgetLines: { 'soft:Title': 3_000_000, 'soft:Drawings': 4_500_000 } });
    const start = model(), title = read('Title'), drawings = read('Drawings');
    edit('Title', title + 1000);
    expect(model().budget.soft - start.budget.soft).toBeCloseTo(1000, 6);
    expect(read('Title')).toBe(title + 1000);
    expect(read('Drawings')).toBe(drawings);
    reset('Title');
    expect(model().budget.soft).toBeCloseTo(start.budget.soft, 6);
  });

  it('anchors successive edits to the actual allocation in a legacy save', async () => {
    const { model } = await mount({ budgetLines: { 'soft:Title': 875000 } });
    const start = model();
    expect(read('Title')).toBe(875000);
    edit('Title', 876000);
    expect(model().budget.soft - start.budget.soft).toBeCloseTo(1000, 6);
    edit('Drawings', read('Drawings') + 2000);
    expect(model().budget.soft - start.budget.soft).toBeCloseTo(3000, 6);
    expect(read('Title')).toBe(876000);
    reset('Drawings');
    reset('Title');
    expect(model()).toEqual(start);
  });
});
