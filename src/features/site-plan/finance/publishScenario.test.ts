import { describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { omDeckArrayBuffer } from '../om/buildOmDeck';
import { forSaleCase, forSaleSpecs } from './ForSaleFinancials';
import { rentalBasis, rentalHeadline } from './detailedResult';
import { buildWorkbook } from './excelExport';
import { runForSale } from './forSaleModel';
import { createPublicationReceipt, publishForSale, publishRental, publishingReceipt, selectedRentalScenario } from './publishScenario';
import { VANTAGE_FIN, VANTAGE_SOURCES } from './__fixtures__/vantage';
import { HEIMAN_FIN, HEIMAN_SRC } from './__fixtures__/heimanForSale';
import capture from '../../../../scripts/visual-battery/fixtures/mt-view-dec08-publication.json';

vi.mock('../../../lib/supabase', () => ({ supabase: null }));

// Latest observed live quantities. Public market fixture inputs are used for reproducible math;
// this test does not claim to replay the live pricing response or overwrite the older layout fixture.
const parcel = { address: capture.parcel.address, zoning: capture.parcel.zoning, acres: capture.parcel.mappedAcres,
  schemeName: 'Current draft', audience: 'lp' as const };
const apartment = capture.apartment.program;

describe('Mt View publication regression', () => {
  it('publishes a selected rental case into the actual PPTX and matching XLSX controls', async () => {
    const fin = { ...VANTAGE_FIN, units: 32, unit_program: { ...VANTAGE_FIN.unit_program, units: 32 }, uses: { ...VANTAGE_FIN.uses, total_uses: 7_853_376 },
      returns: { irr_annual: -0.137, equity_multiple: 0.44 }, sources: { equity: 5_360_000, senior_debt_peak: 4_810_000 } };
    const basis = rentalBasis(fin, VANTAGE_SOURCES, apartment, parcel.acres);
    const overrides = { Downside: { hard_cost_psf: 195, exit_cap: 0.061 } };
    const selected = selectedRentalScenario(basis, 'Downside', overrides);
    const f = publishRental(fin, 'Downside', selected);
    const h = rentalHeadline(basis, 'Downside', overrides);
    const r = selected.model;
    const revision = capture.apartment.revision;
    const receipt = publishingReceipt(revision, 'rental/test', 'Downside', selected.cases);
    expect([f.uses?.total_uses, f.revenue?.stabilized_noi, f.returns?.irr_annual, f.returns?.equity_multiple])
      .toEqual([h.total, h.noi, h.irr, r.returns.multiple]);
    expect(f.units).toBe(32);
    expect(f.scenarios?.find(s => s.case === f.active_case)?.exit_cap).toBe(0.061);
    expect(f.sources!.senior_debt_peak! + f.sources!.equity!).toBeCloseTo(r.budget.total, 6);
    expect(f.sources!.equity).not.toBe(r.returns.equity);
    expect(f.capital?.investedEquity).toBe(r.returns.equity);
    expect(f.by_year?.reduce((n, y) => n + (y.equity_cash_flow ?? 0), 0)).toBeCloseTo(r.returns.profit, 5);
    const { buffer, model } = await omDeckArrayBuffer({ ...parcel, program: apartment, revision, financials: f, pricingReceipt: receipt });
    expect(model.fileStem).toContain(`-rev-${revision}-case-${receipt}`);
    const pptx = await JSZip.loadAsync(buffer);
    const cover = await pptx.file('ppt/slides/slide1.xml')!.async('string');
    const overview = await pptx.file('ppt/slides/slide2.xml')!.async('string');
    expect(cover).toContain(revision);
    expect(cover).toContain(receipt);
    expect(cover).toContain('Downside');
    expect(overview).toContain(`${(h.irr * 100).toFixed(1)}%`);
    expect(overview).toContain(`$${Math.round(h.total).toLocaleString('en-US')}`);
    expect(overview).not.toMatch(/\$10\.17M|-13\.7%/);
    const workbook = await buildWorkbook({ ...parcel, basis: selected.basis, cases: selected.cases, current: 'Downside',
      planLine: `Rev ${revision} · Pricing ${receipt}`, fin });
    const xlsx = await JSZip.loadAsync(await workbook.xlsx.writeBuffer());
    expect(await xlsx.file('xl/worksheets/sheet1.xml')!.async('string')).toContain(receipt);
    for (const [label, value] of [['Total development cost', h.total], ['Levered IRR, before promote', h.irr]] as const) {
      const rows = workbook.getWorksheet('12 Checks')!.getRows(1, 60)!;
      const row = rows.find(r => r.getCell('C').value === label);
      expect(row?.getCell('E').value).toBe(value);
      expect(row?.getCell('D').formula).toBeTruthy();
    }
  }, 15000);

  it('publishes the rolling townhome case without making up a rental hold or a sources total', async () => {
    const { revision, program } = capture.townhome;
    const specs = forSaleSpecs(HEIMAN_FIN, HEIMAN_SRC, program.units, 'th');
    const { values, limit } = forSaleCase(specs, { price_per_home: 355_000 });
    const result = runForSale(values);
    const f = publishForSale(HEIMAN_FIN, values, result);
    expect(f.units).toBe(30);
    expect(f.revenue?.net_sales).toBe(result.totals.netSales);
    expect(f.sources).toBeUndefined();
    expect(f.by_year?.reduce((n, y) => n + (y.closings ?? 0), 0)).toBe(30);
    const { buffer, model } = await omDeckArrayBuffer({ ...parcel, program, revision, financials: f, productKind: 'th',
      saleCase: { values, result, supportedLand: limit, askingPrice: null, landBasis: 'Modeled basis',
        resaleSource: 'Edited sale assumption.' } });
    expect(model.fileStem).toContain(`-rev-${revision}`);
    const pptx = await JSZip.loadAsync(buffer);
    const overview = await pptx.file('ppt/slides/slide2.xml')!.async('string');
    expect(overview).toContain('Net sales');
    expect(overview).not.toMatch(/Lease-up|Stabilized NOI|Total sources/);
  });

  it('changes the receipt for changed scenario assumptions, not key order', () => {
    const key = (v: unknown) => publishingReceipt('c2129126', 'rental/test', 'Base case', v);
    expect(key({ a: 1, b: 2 })).toBe(key({ b: 2, a: 1 }));
    expect(key({ a: 1, b: 2 })).not.toBe(key({ a: 1, b: 3 }));
  });

  it('freezes the original takeoff and binds the run to the option, model and assumptions', () => {
    const takeoff = { units: 32, parking: { drawn: 48, accessible: null } };
    const identity = { parcelId: '660125', optionId: null, revision: 'c2129126', product: 'mf',
      modelVersion: 'rental/test', engineVersion: 'engine/test', scenario: 'Base case', takeoff };
    const one = createPublicationReceipt(identity, { cap: 0.055 });
    expect(one.runId).toBe(createPublicationReceipt(identity, { cap: 0.055 }).runId);
    expect(one.runId).not.toBe(createPublicationReceipt({ ...identity, optionId: 'later-save' }, { cap: 0.055 }).runId);
    expect(one.runId).not.toBe(createPublicationReceipt(identity, { cap: 0.06 }).runId);
    takeoff.parking.drawn = 31;
    expect(one.takeoff).toEqual({ units: 32, parking: { drawn: 48, accessible: null } });
    expect(Object.isFrozen(one)).toBe(true);
    expect(Object.isFrozen((one.takeoff as typeof takeoff).parking)).toBe(true);
  });
});
