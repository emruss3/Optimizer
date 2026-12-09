import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { buildOmDeckModel, type OmDeckInput } from './deckModel';
import { omDeckArrayBuffer } from './buildOmDeck';
import { collectOmHomeMedia } from './omMedia';
import { tableHeight } from './omPrims';
import { OM_H, OM_W } from './omTheme';
import { usd, usdM, pct } from './omFormat';
import { MEHARRY_INPUT } from './__fixtures__/meharry';
import { HEIMAN_FIN, HEIMAN_SRC } from '../finance/__fixtures__/heimanForSale';
import { forSaleCase, forSaleSpecs, type ForSaleEdits } from '../finance/ForSaleFinancials';
import { forSaleByYear, runForSale } from '../finance/forSaleModel';
import { publishForSale } from '../finance/publishScenario';
import { saleBudget } from '../finance/forSalePresentation';

const mockMedia = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 10"><rect width="20" height="10" fill="green"/></svg>';
function fixture(edits: ForSaleEdits = {}, homes = 148, productKind: 'th' | 'sf' = 'sf'): OmDeckInput {
  const fin = { ...HEIMAN_FIN, house_pricing: {
    assignedHomes: 1, unassignedHomes: homes - 1, assignedHeatedSf: 1800, homeSf: 2196, allowanceHomeSf: 2200,
    byDesign: [{ designId: 'qa', design: 'Fixture design', version: null, homes: 1, beds: 3, heatedSf: 1800 }],
  } };
  const specs = forSaleSpecs(fin, HEIMAN_SRC, homes, productKind);
  const { values, limit } = forSaleCase(specs, { land: 879900, ...edits });
  const result = runForSale(values);
  return { audience: 'lp', address: '2700 W HEIMAN ST', revision: 'abcd1234', pricingReceipt: '9012abcd',
    acres: 12, zoning: 'R6', schemeName: 'For-sale study', productKind,
    program: { units: homes }, financials: publishForSale(fin, values, result),
    saleCase: { values, result, supportedLand: limit, askingPrice: null, landBasis: 'Locked purchase price',
      resaleSource: 'Modeled from recorded new-home sales.' },
    planSvg: mockMedia, openDiligence: ['Verify feasibility of the proposed public sidewalk.'],
  };
}

const words = (i: OmDeckInput) => buildOmDeckModel(i).slides.flatMap(s => s.prims ?? []).flatMap(p =>
  p.t === 'text' ? p.runs.map(r => r.text) : p.t === 'table' ? p.rows.flat().map(c => c.text) : []).join('\n');

describe('product-native OM and scenario parity', () => {
  it('gives W Heiman a for-sale narrative, retains the rental narrative on Meharry', () => {
    const f = fixture();
    const m = buildOmDeckModel(f);
    expect(m.slides.map(s => s.title)).toEqual(expect.arrayContaining(['Investment snapshot', 'The site and proposed plan',
      'Home mix', 'Sales assumptions and proceeds', 'Development budget', 'Build pace and funding peaks',
      'Annual cash flow and closings', 'Investor returns and waterfall', 'Open diligence']));
    expect(m.slides.every(s => (s.prims?.length ?? 0) > 0)).toBe(true);
    expect(words(f)).toContain('Lots without a home design');
    expect(words(f)).not.toMatch(/rent comparables|lease-up|net operating income|DSCR|exit cap/i);
    expect(buildOmDeckModel(MEHARRY_INPUT).slides.map(s => s.kind)).toContain('rent_comps');
  });

  it.each(['lp', 'bank', 'mezz', 'pref', 'ic'] as const)('displays a design package only for an unpriced townhome case (%s)', audience => {
    const i = { ...fixture({}, 12, 'th'), audience, saleCase: null, financials: null, pricingReceipt: null,
      planSvg: null, saleBlockReason: 'Enter a sale price to estimate land.' };
    const w = words(i);
    expect(w).toContain('12 proposed townhomes');
    expect(w).toContain(i.saleBlockReason);
    expect(w).not.toMatch(/rent|net sales|LP IRR|debt yield/i);
    expect(buildOmDeckModel(i).gaps).toContain(i.saleBlockReason);
  });

  it.each([148, 1, 18])('ties the site and selected financials to the %i-home export', homes => {
    const i = fixture({ starts_per_month: 4.5, sales_per_month: 2.25, price_growth: 0.03 }, homes, homes === 18 ? 'th' : 'sf');
    const { result: r, values: v } = i.saleCase!;
    const years = forSaleByYear(r);
    const sum = (key: keyof (typeof years)[number]) => years.reduce((a, y) => a + y[key], 0);
    expect(sum('closings')).toBe(homes);
    expect(sum('draw')).toBeCloseTo(sum('repay'), 5);
    expect(r.months[r.timeline.lastClosing]?.balance).toBe(0);
    expect(sum('distribution') - sum('contribution')).toBeCloseTo(sum('cf'), 5);
    expect(sum('cf')).toBeCloseTo(r.totals.netSales - r.totals.totalCost, 5);
    expect(saleBudget(v, r).reduce((a, [, cost]) => a + cost, 0)).toBeCloseTo(r.totals.totalCost, 5);
    expect(r.waterfall.lp.distributed + r.waterfall.gp.distributed).toBeCloseTo(r.capital.equityOut, 5);
    const rendered = words(i);
    for (const datum of [usd(r.totals.netSales), usd(r.totals.totalCost), usd(r.totals.profit), usdM(r.capital.peakDebt),
      usd(r.waterfall.lp.distributed), pct(r.waterfall.lp.irr), 'Pricing 9012abcd']) expect(rendered).toContain(datum);
  });

  it('fits pagination and embeds the same plan and annual table in PPTX', async () => {
    const i = fixture({ starts_per_month: 2, sales_per_month: 1 });
    const floorPlans = collectOmHomeMedia({ designIds: ['tn-crossfield-v1', 'tn-alley-row-v1'] }).floorPlans;
    expect(floorPlans.length).toBeGreaterThan(2);
    const i2 = { ...i, floorPlans };
    const { model, buffer } = await omDeckArrayBuffer(i2);
    expect(model.slides.filter(s => s.kind === 'cashflow').length).toBeGreaterThan(1);
    expect(model.slides.filter(s => s.kind === 'floor_plans').flatMap(s => s.plates ?? [])).toHaveLength(i2.floorPlans.length);
    for (const p of model.slides.flatMap(s => s.prims ?? [])) {
      expect(p.x + p.w).toBeLessThanOrEqual(OM_W + 0.001);
      expect(p.y + (p.t === 'table' ? tableHeight(p) : p.h)).toBeLessThanOrEqual(OM_H + 0.001);
    }
    const zip = await JSZip.loadAsync(buffer);
    const pages = Object.values(zip.files).filter(f => /^ppt\/slides\/slide\d+\.xml$/.test(f.name));
    expect(pages).toHaveLength(model.slides.length);
    const xml = (await Promise.all(pages.map(f => f.async('string')))).join('');
    expect(xml).toContain('Equity CF');
    expect(xml).toContain('Investment snapshot');
    expect(Object.keys(zip.files).some(k => k.startsWith('ppt/media/') && k.endsWith('.svg'))).toBe(true);
  });
});

it('publishes only selected sale evidence and shows facility maturity risk without rental metrics', async () => {
  const i = fixture({ facility: { cap: 550000, advance: .65, interestReserve: 35000, maturityMonth: 14,
    extensionMonths: 1, extensionFee: 1500, basis: 'quoted', reference: 'Fixture lender quote' } }, 4);
  const sale = i.saleCase!;
  sale.saleEvidence = { source: 'Fixture closing registry', medianPsf: 302, heatedSf: 2100, price: 634000, sales: [
    { address: '1 Fixture Lane', sale_date: '2026-10-15', sale_price: 634000, finished_sf: 2100,
      price_psf: 302, lat: 36, lon: -86, dist_mi: 1.2, year_built: 2024 },
  ] };
  const { model, buffer } = await omDeckArrayBuffer(i);
  const joined = words(i);
  expect(joined).toContain('1 Fixture Lane');
  expect(joined).toContain('Fixture lender quote');
  expect(joined).toContain('Yes · requires resolution');
  expect(joined).not.toMatch(/NOI|rent comparables|permanent loan/);
  const zip = await JSZip.loadAsync(buffer);
  for (const title of ['Selected recorded sales', 'Construction facility terms']) {
    const index = model.slides.findIndex(s => s.title === title);
    expect(index).toBeGreaterThan(0);
    const xml = await zip.file(`ppt/slides/slide${index + 1}.xml`)!.async('string');
    expect(xml).toContain(title);
  }
});
