import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ForSaleFinancials, forSaleCase, forSaleSpecs, type ForSaleEdits } from './ForSaleFinancials';
import { HEIMAN_FIN, HEIMAN_SRC } from './__fixtures__/heimanForSale';
import { runForSale, saleProgramIssue } from './forSaleModel';
import { salePublicationBlock } from './forSalePresentation';
import { publishForSale } from './publishScenario';
import { buildForSaleWorkbook } from './forSaleExcel';
import { exportForSaleWorkbook } from './exportWorkbook';

vi.mock('../../../lib/supabase', () => ({ supabase: null }));

const specs = forSaleSpecs(HEIMAN_FIN, HEIMAN_SRC, 148, 'sf');
const base = forSaleCase(specs, { land: 879900 }).values;
const result = runForSale(base);
function Scenario({ edits }: { edits: ForSaleEdits }) {
  const [overrides, onOverrides] = useState(edits);
  return <ForSaleFinancials fin={HEIMAN_FIN} homes={148} kind="sf" ogcFid={554126} address="Heiman"
    initialSources={{ status: 'done', data: HEIMAN_SRC }} overrides={overrides} onOverrides={onOverrides} />;
}

describe('For-sale partner shares', () => {
  it.each([
    ['gp_coinvest_pct', /GP co-invest/],
    ['tier2_lp_share', /Tier 2 investor/],
    ['tier3_lp_share', /Tier 3 investor/],
  ] as const)('rejects invalid %s even with an earlier valid result', async (key, match) => {
    for (const value of [-.25, 1.25, NaN, Infinity]) {
      const values = { ...base, [key]: value };
      expect(saleProgramIssue(values)).toMatch(match);
      expect(salePublicationBlock(values, result)).toMatch(match);
      expect(() => publishForSale(HEIMAN_FIN, values, result)).toThrow(match);
      const ask = { specs, values, result, address: 'Heiman', planLine: null };
      await expect(buildForSaleWorkbook({ ...ask, zoning: null })).rejects.toThrow(match);
      await expect(exportForSaleWorkbook({ ...ask, edits: {} })).rejects.toThrow(match);
    }
  });

  it('accepts the endpoints except a zero Tier 2 divisor and retains the existing 1% floor', () => {
    for (const pct of [0, 1]) {
      expect(saleProgramIssue({ ...base, gp_coinvest_pct: pct, tier2_lp_share: 1, tier3_lp_share: pct })).toBeNull();
    }
    expect(saleProgramIssue({ ...base, tier2_lp_share: 0 })).toMatch(/Tier 2 investor/);
    expect(saleProgramIssue({ ...base, tier2_lp_share: .005 })).toBeNull();
    expect(runForSale({ ...base, tier2_lp_share: .005 }).waterfall)
      .toEqual(runForSale({ ...base, tier2_lp_share: .01 }).waterfall);
  });

  it('links a restored invalid share to its editor and keeps typed violations out of Save and Excel', () => {
    render(<Scenario edits={{ gp_coinvest_pct: 1.25 }} />);
    const save = () => screen.getByRole('button', { name: 'Save scenario' });
    expect(save()).toBeDisabled();
    expect(screen.getByTestId('fs-export')).toBeDisabled();
    expect(screen.queryByTestId('fs-kpis')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open waterfall assumptions' }));
    expect(screen.getByTestId('fs-input-gp_coinvest_pct')).toHaveValue('125');
    fireEvent.click(screen.getByTestId('fs-reset-gp_coinvest_pct'));
    expect(screen.getByTestId('fs-input-gp_coinvest_pct')).toHaveValue('10');
    expect(screen.getByTestId('fs-waterfall')).toBeTruthy();
    const input = screen.getByTestId('fs-input-tier2_lp_share');
    const edit = (value: string) => {
      fireEvent.change(input, { target: { value } });
      fireEvent.blur(input);
    };
    edit('0');
    expect(screen.getByTestId('fs-basis-blocked')).toHaveTextContent('Tier 2 investor');
    expect(screen.queryByTestId('fs-waterfall')).toBeNull();
    expect(save()).toBeDisabled();
    expect(screen.getByTestId('fs-export')).toBeDisabled();
    edit('0.5');
    expect(input).toHaveValue('0.5');
    expect(screen.getByTestId('fs-inputs')).toHaveTextContent('1% minimum');
    expect(save()).toBeEnabled();
    expect(screen.getByTestId('fs-export')).toBeEnabled();
    expect(screen.getByTestId('fs-waterfall')).toBeTruthy();
  });

  it('repairs a restored over-limit share and a negative share by entering the exact boundaries', () => {
    render(<Scenario edits={{ gp_coinvest_pct: 1.0000001 }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open waterfall assumptions' }));
    const edit = (key: string, value: string) => {
      const field = screen.getByTestId('fs-input-' + key);
      fireEvent.change(field, { target: { value } });
      fireEvent.blur(field);
    };
    expect(screen.getByTestId('fs-input-gp_coinvest_pct')).toHaveValue('100.00001');
    edit('gp_coinvest_pct', '100');
    expect(screen.getByTestId('fs-export')).toBeEnabled();
    edit('gp_coinvest_pct', '-0.00001');
    expect(screen.getByTestId('fs-input-gp_coinvest_pct')).toHaveValue('-0.00001');
    expect(screen.getByTestId('fs-export')).toBeDisabled();
    edit('gp_coinvest_pct', '0');
    expect(screen.getByTestId('fs-export')).toBeEnabled();
    expect(screen.getByTestId('fs-input-gp_coinvest_pct')).toHaveValue('0');
    edit('tier2_lp_share', '0.00001');
    expect(screen.getByTestId('fs-input-tier2_lp_share')).toHaveValue('0.00001');
    edit('tier3_lp_share', '73.123456');
    expect(screen.getByTestId('fs-input-tier3_lp_share')).toHaveValue('73.123');
  });

  it('points an invalid construction price to its editor on Development Budget', () => {
    render(<Scenario edits={{ vertical_psf: -175 }} />);
    expect(screen.getByTestId('fs-export')).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Open construction assumptions' }));
    expect(screen.getByTestId('fs-input-vertical_psf')).toHaveValue('-175');
    fireEvent.click(screen.getByTestId('fs-reset-vertical_psf'));
    expect(screen.getByTestId('fs-export')).toBeEnabled();
  });

  it('checks typing and pasting before the workbook allocates funds', async () => {
    const wb = await buildForSaleWorkbook({ specs, values: base, result, address: 'Heiman', zoning: null, planLine: null });
    const terms = wb.getWorksheet('07 Assumptions')!;
    const row = (key: string) => terms.getColumn('A').values.findIndex(value => value === key);
    for (const key of ['gp_coinvest_pct', 'tier2_lp_share', 'tier3_lp_share']) {
      const cell = terms.getCell(row(key), 3);
      const lower = key === 'tier2_lp_share' ? '>0' : '>=0';
      expect(cell.dataValidation).toMatchObject({ type: 'custom', allowBlank: false, errorStyle: 'stop',
        formulae: [`AND(ISNUMBER(${cell.address}),${cell.address}${lower},${cell.address}<=1)`] });
      const formula = terms.getCell(row('calc_' + key), 3).formula;
      expect(formula).toContain(`IF(AND(ISNUMBER(in_${key}),in_${key}${lower},in_${key}<=1),in_${key},NA())`);
    }
    const tier2 = row('calc_tier2_lp_share');
    expect(terms.getCell(tier2, 2).text).toContain('1% minimum');
    expect(terms.getCell(tier2, 3).formula).toContain('MAX(0.01,');
    const monthly = wb.getWorksheet('03 Proforma')!;
    for (const r of [46, 48, 49]) expect(monthly.getCell(r, 4).formula).toContain('calc_tier2_lp_share');
    for (const r of [48, 49]) expect(monthly.getCell(r, 4).formula).toContain('calc_tier3_lp_share');
    for (const r of [53, 54, 55, 56]) expect(monthly.getCell(r, 4).formula).toContain('calc_gp_coinvest_pct');
  });
});
