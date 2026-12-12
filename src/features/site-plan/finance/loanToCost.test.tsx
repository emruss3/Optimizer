import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { FinancialsV5 } from './FinancialsV5';
import { ForSaleFinancials, forSaleCase, forSaleSpecs } from './ForSaleFinancials';
import { PRICED_553602 } from '../tieout/__fixtures__/pricedAnswer553602';
import { HEIMAN_FIN, HEIMAN_SRC } from './__fixtures__/heimanForSale';
import { VANTAGE_FIN, VANTAGE_SOURCES } from './__fixtures__/vantage';
import { forSaleLand, runForSale, type ForSaleValues } from './forSaleModel';
import { salePublicationBlock } from './forSalePresentation';
import { buildBasis, rentalInputIssue } from './inputs';
import { residualLand, runModel } from './devModel';
import { publishForSale, publishRental, selectedRentalScenario } from './publishScenario';
import { buildWorkbook } from './excelExport';
import { buildForSaleWorkbook } from './forSaleExcel';
import { exportForSaleWorkbook } from './exportWorkbook';

vi.mock('../../../lib/supabase', () => ({ supabase: null }));

const specs = forSaleSpecs(HEIMAN_FIN, HEIMAN_SRC, 148, 'sf');
const base = forSaleCase(specs, { land: 879900 }).values;
const basis = buildBasis({ fin: VANTAGE_FIN, src: VANTAGE_SOURCES, drawnUnits: 272, gsf: 300000, stories: 4, stalls: 400 });
const saleWorkbook = (values: ForSaleValues) => buildForSaleWorkbook({
  specs, values, result: runForSale(values), address: '2700 W Heiman', zoning: 'R6', planLine: null,
});
const rentalWorkbook = (cases: ReturnType<typeof selectedRentalScenario>['cases']) => buildWorkbook({
  basis, cases, current: 'Base case', address: '45 Vantage', zoning: 'MUG', planLine: null, fin: VANTAGE_FIN,
});
const facility = { basis: 'signed' as const, reference: 'Test', cap: 30e6, advance: .7, interestReserve: 0, maturityMonth: 60, extensionMonths: 0, extensionFee: 0 };

const phase = { label: 'All homes', homes: 148, heatedSf: 2196, price: 600000, verticalPsf: 175,
  startMonth: 13, buildMonths: 7, closingLag: 1, startsPerMonth: 4, closesPerMonth: 4 };

describe('Facility and phase publication', () => {
  it.each<[string, Partial<ForSaleValues>, RegExp]>([
    ['zero cap', { facility: { ...facility, cap: 0 } }, /borrowing cap/],
    ['fractional term', { facility: { ...facility, maturityMonth: 12.5 } }, /whole maturity month/],
    ['fee without extension', { facility: { ...facility, extensionFee: 1 } }, /extension fee requires/],
    ['invalid reserve', { facility: { ...facility, interestReserve: -1 } }, /nonnegative interest reserve/],
    ['unidentified signed terms', { facility: { ...facility, reference: '' } }, /document reference/],
    ['mismatched phase', { phases: [{ ...phase, homes: 147 }] }, /Phase homes/],
    ['impossible phase', { phases: [{ ...phase, startMonth: 901 }] }, /900-month/],
    ['phase beyond workbook horizon', { phases: [{ ...phase, startMonth: 601 }] }, /600-month/],
  ])('blocks %s on the app, direct publication and both Excel paths', async (_, edits, error) => {
    const values: ForSaleValues = { ...base, ...edits };
    const result = runForSale(values);
    expect(salePublicationBlock(values, result)).toMatch(error);
    expect(() => publishForSale(HEIMAN_FIN, values, result)).toThrow(error);
    await expect(saleWorkbook(values)).rejects.toThrow(error);
    await expect(exportForSaleWorkbook({ specs, values, edits: {}, result, address: 'Heiman', planLine: null })).rejects.toThrow(error);
  });

  it.each<[string, typeof facility, string]>([
    ['zero cap', { ...facility, cap: 0 }, 'Borrowing cap ($)'],
    ['fractional term', { ...facility, maturityMonth: 12.5 }, 'Initial maturity month'],
  ])('prevents saving a %s and points to the editable financing field', (_, invalid, label) => {
    render(<ForSaleFinancials fin={HEIMAN_FIN} homes={148} kind="sf" ogcFid={554126} address="Heiman"
      initialSources={{ status: 'done', data: HEIMAN_SRC }} overrides={{ facility: invalid }} />);
    expect(screen.getByRole('button', { name: 'Save scenario' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByTestId('fs-export').hasAttribute('disabled')).toBe(true);
    expect(screen.queryByTestId('fs-kpis')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open financing assumptions' }));
    expect(screen.getByLabelText(label)).toBeTruthy();
  });

  it('keeps an impossible phase out of saved scenarios and points to the phase editor', async () => {
    render(<ForSaleFinancials fin={HEIMAN_FIN} homes={148} kind="sf" ogcFid={554126} address="Heiman"
      initialSources={{ status: 'done', data: HEIMAN_SRC }} overrides={{ phases: [{ ...phase, startMonth: 901 }] }} />);
    expect(screen.getByRole('button', { name: 'Save scenario' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByTestId('fs-basis-blocked').textContent).toContain('900-month');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Open sale assumptions' })); });
    expect(screen.getByLabelText('Start month')).toBeTruthy();
  });
});

describe('Funding inputs', () => {
  it.each([-.01, 1.25, NaN, Infinity])('blocks %s for the rolling loan and even a non-selected rental case', async loan_ltc => {
    const values = { ...base, loan_ltc };
    const r = runForSale(values);
    expect(salePublicationBlock(values, r)).toMatch(/loan-to-cost/);
    expect(forSaleLand(values)).toBeNull();
    expect(() => publishForSale(HEIMAN_FIN, values, r)).toThrow(/loan-to-cost/);
    await expect(saleWorkbook(values)).rejects.toThrow(/loan-to-cost/);

    const rental = selectedRentalScenario(basis, 'Base case', { Downside: { loan_ltc } });
    expect(rentalInputIssue(rental.cases)).toMatch(/Downside.*loan-to-cost/);
    expect(runModel(basis.program, rental.cases.Downside).checks.some(c => !c.ok && /loan-to-cost/.test(c.detail))).toBe(true);
    expect(residualLand(basis.program, rental.cases.Downside).supported).toBe(false);
    expect(() => publishRental(VANTAGE_FIN, 'Base case', rental)).toThrow(/Downside/);
    await expect(rentalWorkbook(rental.cases)).rejects.toThrow(/Downside/);
  });

  it('rejects the recorded combined 125% case and an unsupported documented advance', async () => {
    const original = { ...base, loan_ltc: 1.25, land: -1e6, sitework: -1e6 };
    expect(salePublicationBlock(original, runForSale(original))).toMatch(/loan-to-cost/);
    const values = { ...base, facility: { ...facility, advance: 1.25 } };
    expect(salePublicationBlock(values, runForSale(values))).toMatch(/advance/);
    await expect(saleWorkbook(values)).rejects.toThrow(/advance/);
  });

  it.each([0, .7, 1])('allows %s and preserves the requested debt share', loan_ltc => {
    const values = { ...base, loan_ltc };
    const sale = runForSale(values);
    expect(salePublicationBlock(values, sale)).toBeNull();
    expect(sale.months[0]!.draw).toBeCloseTo(sale.months[0]!.spend * loan_ltc, 4);
    const rental = selectedRentalScenario(basis, 'Base case', { 'Base case': { loan_ltc } });
    expect(rentalInputIssue(rental.cases)).toBeNull();
    expect(rental.model.budget.loanCommitment).toBeCloseTo(rental.model.budget.direct * loan_ltc, 4);
  });

  it('blocks the edited rental case until reset and restores the selected tab', () => {
    render(<FinancialsV5 fin={VANTAGE_FIN} ogcFid={659493} address="45 Vantage" drawnUnits={272} gsf={300000} stories={4} stalls={400} initialSources={{ status: 'done', data: VANTAGE_SOURCES }} />);
    fireEvent.click(screen.getByTestId('fin5-tab-financing-carry'));
    const field = screen.getByTestId('fin5-input-loan_ltc');
    fireEvent.change(field, { target: { value: '125' } });
    fireEvent.blur(field);
    expect(screen.getByTestId('fin5-funding-issue').textContent).toMatch(/Base case.*0% to 100%/);
    for (const id of ['fin5-kpis', 'fin5-save', 'fin5-export']) expect(screen.queryByTestId(id)).toBeNull();
    fireEvent.click(screen.getByTestId('fin5-reset-loan_ltc'));
    expect(screen.getByTestId('fin5-kpis')).toBeTruthy();
    expect(screen.getByTestId('fin5-tab-financing-carry').getAttribute('aria-selected')).toBe('true');
  });

  it('blocks the rolling loan, directs the user to financing and allows correction', () => {
    render(<ForSaleFinancials fin={HEIMAN_FIN} homes={148} kind="sf" ogcFid={554126} address="2700 W Heiman" initialSources={{ status: 'done', data: HEIMAN_SRC }} />);
    const go = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
    go('Financing & Cadence');
    const field = screen.getByTestId('fs-input-loan_ltc');
    fireEvent.change(field, { target: { value: '125' } });
    fireEvent.blur(field);
    go('Summary');
    expect(screen.getByTestId('fs-basis-blocked').textContent).toMatch(/loan-to-cost/);
    expect(screen.queryByTestId('fs-kpis')).toBeNull();
    expect(screen.getByTestId('fs-export').hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('button', { name: 'Save scenario' }).hasAttribute('disabled')).toBe(true);
    go('Open financing assumptions');
    fireEvent.click(screen.getByTestId('fs-reset-loan_ltc'));
    go('Summary');
    expect(screen.getByTestId('fs-kpis')).toBeTruthy();
    expect(screen.getByTestId('fs-export').hasAttribute('disabled')).toBe(false);
  });

  it('allows a restored single-home facility with an invalid advance to be removed', async () => {
    const onOverrides = vi.fn();
    await act(async () => {
      render(<ForSaleFinancials fin={HEIMAN_FIN} homes={1} kind="sf" ogcFid={1} address="House" initialSources={{ status: 'done', data: HEIMAN_SRC }}
        overrides={{ facility: { ...facility, advance: 1.25 } }} onOverrides={onOverrides} />);
    });
    expect(screen.getByTestId('fs-basis-blocked').textContent).toMatch(/facility advance/);
    expect(screen.queryByTestId('fs-house-decision')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Return to modeled LTC' }));
    expect(onOverrides).toHaveBeenCalledOnce();
  });

  it.each(['land', 'sitework'] as const)('blocks negative %s by itself on both models and exports', async key => {
    const edit = { [key]: -1e6 };
    const values = { ...base, ...edit };
    const error = key === 'land' ? /land purchase price/ : /sitework budget/;
    const r = runForSale(values);
    expect(salePublicationBlock(values, r)).toMatch(error);
    expect(() => publishForSale(HEIMAN_FIN, values, r)).toThrow(error);
    await expect(saleWorkbook(values)).rejects.toThrow(error);
    const rental = selectedRentalScenario(basis, 'Base case', { Upside: edit });
    expect(rentalInputIssue(rental.cases)).toMatch(error);
    expect(() => publishRental(VANTAGE_FIN, 'Base case', rental)).toThrow(error);
    await expect(rentalWorkbook(rental.cases)).rejects.toThrow(error);
  });

  it('preserves a zero purchase, no supported bid, zero site work and legitimate garage credits', () => {
    const { limit, values } = forSaleCase(specs, { price_per_home: 1, sitework: 0 });
    expect(limit).toBeNull();
    expect(values.land).toBe(0);
    expect(salePublicationBlock(values, runForSale(values))).toBeNull();
    const zero = selectedRentalScenario(basis, 'Base case', { purchasePrice: 0, 'Base case': { sitework: 0 } });
    expect(rentalInputIssue(zero.cases)).toBeNull();
    expect(zero.model.budget.land).toBe(0);
    const recorded = buildBasis({ fin: PRICED_553602, src: VANTAGE_SOURCES, drawnUnits: 310, gsf: 306033, stories: 6, stalls: 353 });
    const garage = selectedRentalScenario(recorded, 'Base case', {});
    expect(rentalInputIssue(garage.cases)).toBeNull();
    expect(garage.model.budget.hard).toBeCloseTo(75_351_074, 2);
    expect(garage.model.budget.sitework).toBe(10_192_788);
  });

  it('repairs a restored deal price without removing another case’s purchase', () => {
    const onOverrides = vi.fn();
    const overrides = { purchasePrice: -1e6, 'Base case': { land: 1000 } };
    render(<FinancialsV5 fin={VANTAGE_FIN} ogcFid={659493} address="45 Vantage" drawnUnits={272} gsf={300000} stories={4}
      initialSources={{ status: 'done', data: VANTAGE_SOURCES }} overrides={overrides} onOverrides={onOverrides} />);
    expect(screen.getByTestId('fin5-funding-issue').textContent).toMatch(/Downside.*land purchase price/);
    fireEvent.click(screen.getByTestId('fin5-reset-land'));
    const corrected = onOverrides.mock.calls[0]![0](overrides);
    expect(corrected.purchasePrice).toBeUndefined();
    expect(corrected['Base case'].land).toBe(1000);
    expect(rentalInputIssue(selectedRentalScenario(basis, 'Base case', corrected).cases)).toBeNull();
  });

  it('directs the sale user to a restored invalid site budget for correction', () => {
    render(<ForSaleFinancials fin={HEIMAN_FIN} homes={148} kind="sf" ogcFid={554126} address="2700 W Heiman"
      initialSources={{ status: 'done', data: HEIMAN_SRC }} overrides={{ sitework: -1 }} />);
    expect(screen.getByTestId('fs-basis-blocked').textContent).toMatch(/sitework budget/);
    fireEvent.click(screen.getByRole('button', { name: 'Open sitework assumptions' }));
    expect(screen.getByTestId('fs-reset-sitework')).toBeTruthy();
    expect(screen.queryByTestId('fs-budget')).toBeNull();
  });

  it('guards typed entries and pasted funding inputs in both workbook formats', async () => {
    const cost = { type: 'decimal', operator: 'greaterThanOrEqual', formulae: [0], showErrorMessage: true, errorStyle: 'stop' };
    const validation = { type: 'decimal', operator: 'between', formulae: [0, 1], showErrorMessage: true, errorStyle: 'stop' };
    const rental = await rentalWorkbook(selectedRentalScenario(basis, 'Base case', {}).cases);
    const inputs = rental.getWorksheet('07 Assumptions')!;
    const land = inputs.getColumn('B').values.findIndex(value => typeof value === 'string' && value.startsWith('Purchase price — land'));
    expect(inputs.getCell(land, 3).dataValidation).toMatchObject(cost);
    const capex = rental.getWorksheet('05 Capex & Basis')!;
    const site = capex.getColumn('B').values.findIndex(value => value === 'Separate site construction');
    expect(capex.getCell(site, 5).dataValidation).toMatchObject(cost);
    const subtotal = capex.getColumn('B').values.findIndex(value => value === 'Building and site construction subtotal');
    expect(capex.getCell(subtotal, 5).formula).toContain('ISNUMBER(');
    const row = inputs.getColumn('B').values.findIndex(value => value === 'Loan, % of direct cost');
    expect(inputs.getCell(row, 3).dataValidation).toMatchObject(validation);
    expect(rental.getWorksheet('01 Deal Summary')!.getCell('B2').formula).toContain('NA()');
    const sale = await saleWorkbook(base);
    const assumptions = sale.getWorksheet('07 Assumptions')!;
    for (const key of ['land', 'sitework']) {
      const idx = assumptions.getColumn('A').values.findIndex(value => value === key);
      expect(assumptions.getCell(idx, 3).dataValidation).toMatchObject(cost);
      const calc = assumptions.getColumn('A').values.findIndex(value => value === (key === 'land' ? 'calc_closing' : 'calc_site_soft'));
      expect(assumptions.getCell(calc, 3).formula).toContain(`ISNUMBER(in_${key})`);
    }
    const index = assumptions.getColumn('A').values.findIndex(value => value === 'loan_ltc');
    expect(assumptions.getCell(index, 3).dataValidation).toMatchObject(validation);
    expect(sale.getWorksheet('03 Proforma')!.getCell('D22').formula).toContain('ISNUMBER(in_loan_ltc)');
    await expect(saleWorkbook({ ...base, facility, loan_ltc: 1.25 })).rejects.toThrow(/loan-to-cost/);
    const capped = await saleWorkbook({ ...base, facility });
    const terms = capped.getWorksheet('08 Facility')!;
    expect(terms.getCell('B5').dataValidation).toMatchObject(validation);
    expect(terms.getCell('B4').dataValidation).toMatchObject({ ...cost, formulae: [1] });
    for (const ref of ['B6', 'B9']) expect(terms.getCell(ref).dataValidation).toMatchObject(cost);
    for (const rule of ['in_debt_cap>=1', 'in_interest_reserve>=0', 'in_extension_fee>=0', 'OR(in_extend>0,in_extension_fee=0)'])
      expect(terms.getCell('B11').formula).toContain(rule);
    const draw = capped.getWorksheet('03 Proforma')!.getCell('D22').formula;
    expect(draw).toContain('ISNUMBER(in_advance)');
    expect(draw).toContain('ISNUMBER(in_loan_ltc)');
  }, 30000);
});
