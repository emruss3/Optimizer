import { describe, expect, it } from 'vitest';
import type { FinancialsResult } from '../api/planFinancials';
import { omDeckArrayBuffer } from './buildOmDeck';

const FIN: FinancialsResult = {
  available: true,
  model: 'mf_rental',
  units: 80,
  uses: { total_uses: 25_000_000, land: 5_000_000, building: 15_000_000 },
  sources: { equity: 8_000_000, senior_debt_peak: 17_000_000, debt_share_of_cost: 0.68, all_in_rate: 0.07 },
  revenue: { stabilized_noi: 1_500_000, sale_value: 22_000_000, hold_years: 5 },
  returns: { irr_annual: 0.15, equity_multiple: 1.6 },
  yield_and_coverage: { stabilized_yield_on_cost: 0.06, dscr_interest_only: 1.25, debt_yield: 0.09 },
  by_year: [{ year: 1, costs: 10_000_000, revenue: 200_000, equity_cash_flow: -3_000_000 }],
  scenarios: [{ case: 'Base', exit_cap: 0.055, sale_value: 22_000_000, irr_annual: 0.15, equity_multiple: 1.6 }],
};

describe('omDeckArrayBuffer', () => {
  it('writes a non-empty PPTX for the LP audience', async () => {
    const { model, buffer } = await omDeckArrayBuffer({
      audience: 'lp',
      address: '1200 H Davis St',
      schemeName: 'Base plan',
      revision: 'rev1',
      zoning: 'RM20',
      acres: 3.1,
      financials: FIN,
      planSvg: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="#ccc"/></svg>',
    });
    expect(model.slides.length).toBeGreaterThan(5);
    expect(buffer.byteLength).toBeGreaterThan(5_000);
    // PPTX is a zip
    const bytes = new Uint8Array(buffer);
    expect(bytes[0]).toBe(0x50); // P
    expect(bytes[1]).toBe(0x4b); // K
  });

  it('carries the surface design and conditional status onto the actual West Heiman PPTX cover',async()=>{
    const revision='507eacbc';
    const {buffer}=await omDeckArrayBuffer({audience:'lp',address:'2600 W Heiman St',
      schemeName:'Current draft',revision,zoning:'RM40',acres:2.77,
      financials:{...FIN,units:64,product:'mf_podium'},designProductLabel:'multifamily with surface parking',
      feasibility:{revision,fingerprint:'west-heiman-audit',state:'conditional',reasons:['Public-street access is not resolved.']}});
    const zip=await (await import('jszip')).default.loadAsync(buffer);
    const xml=await zip.file('ppt/slides/slide1.xml')!.async('string');
    expect(xml).toMatch(/multifamily with surface parking/);
    expect(xml).not.toMatch(/podium multifamily/);
    expect(xml).toMatch(/Conditional pricing/);
    expect(xml).toMatch(/507eacbc/);
  });

  it('uses Callington typefaces and accent colors in the PPTX XML', async () => {
    const { buffer } = await omDeckArrayBuffer({
      audience: 'lp',
      address: '1710 Meharry',
      schemeName: 'Option 1',
      revision: 'abc',
      zoning: 'RM20',
      acres: 1.7,
      financials: FIN,
    });
    const JSZip = (await import('jszip')).default;
    const zip = await JSZip.loadAsync(buffer);
    const slide2 = await zip.file('ppt/slides/slide2.xml')!.async('string');
    expect(slide2).toMatch(/typeface="Inter Tight"/);
    expect(slide2).toMatch(/typeface="Inter"/);
    expect(slide2).toMatch(/srgbClr val="AF8D6E"/i);
    expect(slide2).toMatch(/srgbClr val="524927"/i);
    expect(slide2).toMatch(/srgbClr val="FFFDF8"/i);
    const pres = await zip.file('ppt/presentation.xml')!.async('string');
    expect(pres).toMatch(/sldSz[^>]*cx="12191/);
  });

  it('still writes when financials are absent', async () => {
    const { model, buffer } = await omDeckArrayBuffer({
      audience: 'ic',
      address: 'Parcel 1',
      schemeName: 'Draft',
      revision: null,
      zoning: null,
      acres: null,
      financials: null,
      openDiligence: ['Missing SP ordinance'],
    });
    expect(model.gaps.some(g => /Proforma is not priced.*underwriting/i.test(g))).toBe(true);
    expect(buffer.byteLength).toBeGreaterThan(3_000);
  });

  it('does not append an Outstanding items / Package gaps slide to the PPTX', async () => {
    const { model, buffer } = await omDeckArrayBuffer({
      audience: 'lp',
      address: '1710 Meharry',
      schemeName: 'Option 1',
      revision: 'x',
      zoning: 'RM20',
      acres: 1.7,
      financials: FIN,
    });
    expect(model.gaps.length).toBeGreaterThan(0);
    const JSZip = (await import('jszip')).default;
    const zip = await JSZip.loadAsync(buffer);
    const slideNames = Object.keys(zip.files).filter(n => /^ppt\/slides\/slide\d+\.xml$/.test(n));
    const texts = await Promise.all(slideNames.map(async n => (await zip.file(n)!.async('string'))));
    expect(texts.some(t => /Outstanding items|Package gaps/i.test(t))).toBe(false);
  });
});
