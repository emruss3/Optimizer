import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ExcelJS from 'exceljs';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { PRICED_553602 } from '../tieout/__fixtures__/pricedAnswer553602';
import { VANTAGE_FIN, VANTAGE_SOURCES } from './__fixtures__/vantage';
import { buildBasis, CASES } from './inputs';
import { selectedRentalScenario, publishRental } from './publishScenario';
import { FinancialsV5 } from './FinancialsV5';
import { BudgetDetail } from './BudgetDetail';
import { buildWorkbook } from './excelExport';
import { programAreaIssue } from './devModel';
import { rentalHeadline } from './detailedResult';

vi.mock('../../../lib/supabase', () => ({ supabase: null }));

const tower = { fin: PRICED_553602, drawnUnits: 310, gsf: 306033, stories: 6, stalls: 353 };
const podium = buildBasis({ ...tower, src: VANTAGE_SOURCES });
const garden = { fin: VANTAGE_FIN, drawnUnits: 272, gsf: 300000, stories: 4, stalls: 400 };
const vantage = buildBasis({ ...garden, src: VANTAGE_SOURCES });
const price = { purchasePrice: 27_253_000 };
const larger = { program: { gsf: 336636 }, ...price };
const garage = 15_118_718;
const expected = 60_232_356 * 336636 / 306033 + garage;

function edit(id: string, value: number) {
  const field = screen.getByTestId(id);
  fireEvent.change(field, { target: { value: String(value) } });
  fireEvent.blur(field);
}

describe('residential gross area, fixed-price decks and the area available for rent', () => {
  it('holds both 1023 garage levels at the quoted dollars while scaling only the residential building', () => {
    const before = selectedRentalScenario(podium, 'Base case', price);
    const after = selectedRentalScenario(podium, 'Base case', larger);
    expect(before.model.budget.hard).toBeCloseTo(75_351_074, 2);
    expect(after.model.budget.hard).toBeCloseTo(expected, 2);
    expect(after.model.budget.sitework).toBe(before.model.budget.sitework);
    for (const c of CASES) expect(after.cases[c].hard_cost_psf * 336636).toBeCloseTo(expected, 2);
    expect(after.basis.inputs.hard_cost_psf).toEqual(before.basis.inputs.hard_cost_psf);
    expect(selectedRentalScenario(podium, 'Base case', { ...price, program: {} }).model.budget).toEqual(before.model.budget);
  });

  it('refuses a Vantage deal with more rentable area than the building contains', async () => {
    const bad = selectedRentalScenario(vantage, 'Base case', { program: { gsf: 200000 }, purchasePrice: 19_747_033 });
    expect(bad.model.program.netSfTotal).toBe(255315);
    expect(bad.model.checks.every(c => c.ok)).toBe(false);
    expect(() => publishRental(VANTAGE_FIN, 'Base case', bad)).toThrow(/255,315.*200,000/);
    await expect(buildWorkbook({ ...bad, current: 'Base case', address: 'Vantage', zoning: null, planLine: null, fin: VANTAGE_FIN })).rejects.toThrow(/255,315.*200,000/);
  });

  it('respects case rate and line overrides and reverts to the fixed decks when those are reset', () => {
    const manual = selectedRentalScenario(podium, 'Downside', { ...larger, Downside: { hard_cost_psf: 215 } });
    expect(manual.model.budget.hard).toBe(215 * 336636);
    expect(manual.cases.Upside.hard_cost_psf * 336636).toBeCloseTo(expected, 2);
    const framing = { amount: 0.2 * 75_351_074 + 1000, share: 0.2 };
    const line = selectedRentalScenario(podium, 'Downside', { ...larger, budgetLinesByCase: { Downside: { 'hard:Building:Framing': framing } } });
    expect(line.model.budget.hard).toBeCloseTo(framing.amount + 0.8 * expected, 2);
    const reset = selectedRentalScenario(podium, 'Downside', larger);
    expect(reset.model.budget.hard).toBeCloseTo(expected, 2);
    expect(selectedRentalScenario(vantage, 'Base case', larger).model.budget.hard).toBe(336636 * 175);
  });

  it('reconciles the parking card to the current budget through a size edit and reset', () => {
    render(<FinancialsV5 {...tower} ogcFid={553602} address="1023 21st Ave N" initialSources={{ status: 'done', data: VANTAGE_SOURCES }} />);
    fireEvent.click(screen.getByTestId('fin5-tab-development-budget'));
    const card = () => screen.getByTestId('fin5-garage').textContent;
    const before = card();
    edit('fin5-gsf', 336636);
    expect(card()).toContain('Structured parking, all levels$15,118,718');
    expect(card()).toContain('$66,255,533');
    expect(card()).toContain('Building with structured parking$81,374,251');
    expect(screen.getByTestId('fin5-uses').textContent).toContain('$81,374,251');
    fireEvent.click(screen.getByTestId('fin5-gsf-reset'));
    expect(card()).toBe(before);
    edit('fin5-gsf', 100000);
    expect(card()).toContain('Structured parking, all levels$15,118,718');
    expect(card()).not.toContain('Building with structured parking');
    expect(screen.getByTestId('fin5')).toHaveTextContent('Source rate');
    expect(screen.queryByTestId('fin5-input-hard_cost_psf')).toBeNull();
  });

  it('retains invalid inputs so the user can correct them without publishing projections', () => {
    render(<FinancialsV5 {...garden} ogcFid={659493} address="Vantage" initialSources={{ status: 'done', data: VANTAGE_SOURCES }} />);
    fireEvent.click(screen.getByTestId('fin5-tab-development-budget'));
    edit('fin5-gsf', 200000);
    expect(screen.getByTestId('fin5-area-issue').textContent).toMatch(/255,315.*200,000/);
    expect(screen.queryByTestId('fin5-kpis')).toBeNull();
    expect((screen.getByTestId('fin5-export') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId('fin5-save') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByTestId('fin5-tab-summary'));
    expect(screen.queryByTestId('fin5-summary')).toBeNull();
    fireEvent.click(screen.getByText('Review gross area'));
    fireEvent.click(screen.getByTestId('fin5-gsf-reset'));
    expect(screen.getByTestId('fin5-kpis')).toBeTruthy();
    expect((screen.getByTestId('fin5-export') as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByTestId('fin5-tab-revenue-lease-up'));
    edit('fin5-netsf-1br', 2000);
    expect(screen.getByTestId('fin5-area-issue')).toBeTruthy();
    fireEvent.click(screen.getByTestId('fin5-netsf-1br-reset'));
    expect(screen.queryByTestId('fin5-area-issue')).toBeNull();
  });

  it('keeps sourced inputs available but pauses projected rents, expenses and uses until the mix fits', () => {
    render(<FinancialsV5 {...garden} ogcFid={659493} address="Vantage" initialSources={{ status: 'done', data: VANTAGE_SOURCES }} />);
    fireEvent.click(screen.getByTestId('fin5-tab-development-budget'));
    edit('fin5-gsf', 200000);
    expect(screen.getByTestId('fin5-area-issue')).toHaveTextContent(/255,315.*200,000/);
    expect(screen.getByTestId('fin5-uses')).not.toHaveTextContent('Total development cost');
    expect(screen.queryByTestId('fin5-input-land')).toBeNull();
    expect(screen.getByTestId('fin5-input-hard_cost_psf')).toBeEnabled();
    expect(screen.getByText('cost.assumption · mf_garden.hard_cost_psf')).toBeTruthy();

    fireEvent.click(screen.getByText('Review unit mix'));
    expect(screen.getByTestId('fin5-mix-table')).not.toHaveTextContent(/Gross annual rent|weighted avg/);
    expect(screen.getByTestId('fin5-units-1br')).toBeEnabled();
    expect(screen.getByTestId('fin5-netsf-1br')).toBeEnabled();
    expect(screen.getByTestId('fin5-input-rent_1br')).toBeEnabled();
    expect(screen.queryByTestId('fin5-rev-bridge')).toBeNull();
    expect(screen.queryByTestId('fin5-delivery')).toBeNull();
    expect(screen.getByTestId('fin5')).not.toHaveTextContent(/yr stabilized|month lease-up/);

    fireEvent.click(screen.getByTestId('fin5-tab-operating-expenses'));
    expect(screen.getByTestId('fin5')).not.toHaveTextContent(/Effective gross income|Net operating income|Operating expenses incl|Model result|\$[\d,]+ appraised/);
    expect(screen.getByTestId('fin5-staff')).not.toHaveTextContent('FTE here');
    expect(screen.getByTestId('fin5-input-mgmt_fee_pct')).toBeEnabled();
    expect(screen.getByTestId('fin5-input-tax_rate_per_100')).toBeEnabled();

    fireEvent.click(screen.getByText('Review gross area'));
    fireEvent.click(screen.getByTestId('fin5-gsf-reset'));
    fireEvent.click(screen.getByTestId('fin5-tab-operating-expenses'));
    expect(screen.getByTestId('fin5-opex')).toHaveTextContent('Net operating income');
    expect(screen.getByTestId('fin5-staff')).toHaveTextContent('FTE here');
    fireEvent.click(screen.getByTestId('fin5-tab-revenue-lease-up'));
    expect(screen.getByTestId('fin5-rev-bridge')).toHaveTextContent('Effective gross income');
    expect(screen.getByTestId('fin5-mix-table')).toHaveTextContent('Gross annual rent');
    edit('fin5-netsf-1br', 2000);
    expect(screen.queryByTestId('fin5-rev-bridge')).toBeNull();
    fireEvent.click(screen.getByTestId('fin5-netsf-1br-reset'));
    expect(screen.getByTestId('fin5-rev-bridge')).toBeTruthy();
  });

  it('shows fixed trade edits and their sources without publishing an infeasible allocation', () => {
    const props = {
      hardTotal: 35000000, softTotal: 3700000, contingency: 200000, devFee: 450000, units: 293, gsf: 200000,
      edits: { 'hard:Building:Framing': 650000 }, onEdit: vi.fn(),
      initial: {
        source: { project: 'Quoted trades', units: 100, gsf: 100000, document: 'Quote' },
        hard_total: 100, soft_total: 0, soft: [],
        hard: [{ group: 'Building', line: 'Framing', amount: 20, share: 0.2 },
          { group: 'Building', line: 'Doors', amount: 80, share: 0.8, source: 'Door schedule' }],
      },
    };
    const { rerender } = render(<BudgetDetail {...props} inputsOnly />);
    fireEvent.click(screen.getByTestId('fin5-bd-building-toggle'));
    expect(screen.getByLabelText('Framing')).toHaveValue('650,000');
    expect(screen.getByText('Door schedule')).toBeTruthy();
    expect(screen.queryByTestId('fin5-bd-total')).toBeNull();
    expect(screen.getByTestId('fin5-budget-detail')).not.toHaveTextContent(/35,000,000|34,350,000/);
    rerender(<BudgetDetail {...props} />);
    expect(screen.getByLabelText('Doors')).toHaveValue('34,350,000');
    expect(screen.getByTestId('fin5-bd-total')).toBeTruthy();
  });

  it('allows equality but withholds impossible or incomplete restored programs', () => {
    expect(programAreaIssue({ ...vantage.program, gsf: 255315 })).toBeNull();
    for (const program of [{ gsf: 0 }, { gsf: NaN }, { units: { studio: 1.5 } }, { units: { '2br': -1 } },
      { netSf: { '1br': 0 } }, { netSf: { '1br': 3000 } }, { netSf: { '2br': -1 } }]) {
      expect(() => rentalHeadline(vantage, 'Base case', { program })).toThrow();
    }
  });

  const workbook = () => buildWorkbook({ ...selectedRentalScenario(podium, 'Downside', larger), current: 'Downside',
    address: '1023 21st Ave N', zoning: 'MUN', planLine: null, fin: tower.fin });
  const grossCell = (wb: ExcelJS.Workbook) => {
    const sheet = wb.getWorksheet('07 Assumptions')!;
    const n = sheet.getColumn(2).values.findIndex(x => x === 'Gross building area (GSF)');
    return sheet.getCell(n, 3);
  };

  it('guards both workbook inputs to efficiency and links the residential area to the effective rate', async () => {
    const wb = await workbook();
    const gross = grossCell(wb);
    expect(gross.value).toBe(336636);
    expect(gross.dataValidation).toMatchObject({ type: 'custom', errorStyle: 'stop', showErrorMessage: true });
    const rent = wb.getWorksheet('08 Rent Roll Audit')!;
    for (const address of ['C8', 'E8', 'C11', 'E11']) expect(rent.getCell(address).dataValidation.formulae[0]).toContain('SUMPRODUCT');
    expect(rent.getCell('C5').formula).toContain(String(gross.row));
    expect(wb.getWorksheet('05 Capex & Basis')!.getCell('C8').formula).toContain('NA()');
  });

  it('keeps a manual all-in quote as the editable rate when exported', async () => {
    const selected = selectedRentalScenario(podium, 'Downside', { ...price, Downside: { hard_cost_psf: 215 } });
    const wb = await buildWorkbook({ ...selected, current: 'Downside', address: '1023', zoning: null, planLine: null, fin: tower.fin });
    const budget = wb.getWorksheet('05 Capex & Basis')!;
    expect(budget.getCell('D8').value).toBe(215);
    expect(budget.getCell('D8').dataValidation.operator).toBe('greaterThanOrEqual');
    expect(budget.getCell('E8').formula).toBe('C8*IF(AND(ISNUMBER(D8),D8>=0),D8,NA())');
  });

  const office = [process.env.TEST_SOFFICE, process.env.PP_SOFFICE_PATH, '/usr/bin/soffice'].find((p): p is string => !!p && existsSync(p));
  it.runIf(office)('recalculates the exported area, an Excel-only area change and an invalid paste', async () => {
    const wb = await workbook();
    const dir = mkdtempSync(join(tmpdir(), 'residential-area-'));
    const files = [];
    for (const area of [336636, 306033, 200000]) {
      const path = join(dir, area + '.xlsx');
      grossCell(wb).value = area;
      writeFileSync(path, Buffer.from(await wb.xlsx.writeBuffer()));
      files.push(path);
    }
    const edits = { ...price, budgetLinesByCase: { Downside: {
      'hard:Building:Framing': { share: 0.2, amount: 15_071_214.8 },
      'soft:Title': { share: 0.4, amount: 3_342_551 },
    } } };
    const selected = selectedRentalScenario(podium, 'Downside', edits);
    const budget = selected.model.budget;
    const fixed = await buildWorkbook({ ...selected, current: 'Downside', address: '1023', zoning: null, planLine: null, fin: tower.fin,
      budgetDetail: { source: 'Test', hard: [
        { line: 'Framing', group: 'Building', amount: 15_071_214.8, pinned: true, source: 'Edited in the app' },
        { line: 'Other trades', group: 'Building', amount: budget.hard - 15_071_214.8, source: 'Template' },
      ], soft: [
        { line: 'Title', amount: 3_342_551, pinned: true, source: 'Edited in the app' },
        { line: 'Other soft', amount: budget.soft - 3_342_551, source: 'Template' },
      ] } });
    grossCell(fixed).value = 336636;
    files.push(join(dir, 'edited.xlsx'));
    writeFileSync(join(dir, 'edited.xlsx'), Buffer.from(await fixed.xlsx.writeBuffer()));
    execFileSync(office!, [`-env:UserInstallation=file://${join(dir, 'profile')}`, '--headless', '--norestore', '--convert-to', 'xlsx:Calc MS Excel 2007 XML', '--outdir', join(dir, 'out'), ...files], { timeout: 210000, stdio: 'ignore' });
    const recalc = async (area: number | string) => {
      const out = new ExcelJS.Workbook();
      await out.xlsx.load(readFileSync(join(dir, 'out', area + '.xlsx')));
      return out;
    };
    for (const area of [336636, 306033]) {
      const out = await recalc(area);
      const capex = out.getWorksheet('05 Capex & Basis')!;
      expect(capex.getCell('E8').result).toBeCloseTo(60_232_356 * area / 306033 + garage, 2);
      const levels = capex.getColumn(2).values.findIndex(x => x === 'Structured parking, all levels (memo)');
      expect(capex.getCell(levels, 5).result).toBe(garage);
      if (area === 336636) expect(out.getWorksheet('12 Checks')!.getCell('G5').result).toBe('NO FAILS');
    }
    const edited = (await recalc('edited')).getWorksheet('05 Capex & Basis')!;
    const value = (name: string) => edited.getCell(edited.getColumn(2).values.findIndex(x => x === name), 5).result;
    const resized = selectedRentalScenario(podium, 'Downside', { ...edits, program: larger.program }).model.budget;
    expect(edited.getCell('E8').result).toBeCloseTo(resized.hard, 2);
    expect(value('Framing')).toBeCloseTo(15_071_214.8, 2);
    expect(value('Total soft costs')).toBeCloseTo(resized.soft, 2);
    expect(value('Title')).toBeCloseTo(3_342_551, 2);
    const invalid = await recalc(200000);
    expect(invalid.getWorksheet('08 Rent Roll Audit')!.getCell('E5').result).toBe('CHECK AREA');
    expect(invalid.getWorksheet('05 Capex & Basis')!.getCell('E8').result).toEqual({ error: '#N/A' });
  }, 240000);
});
