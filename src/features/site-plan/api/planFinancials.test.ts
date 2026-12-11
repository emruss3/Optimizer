import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ALLOWANCE_DESIGN, drawnMixToPrice, fetchPlanFinancials, fetchPlanLandValue, financialsPlan, homeMix, pricingSheetWithDrawnMix, PRICING_TIMEOUT_MS, salePricesByPlan, salePriceSearch,
  type FinancialsResult, type HomeMixRow, type PricingFetcher,
} from './planFinancials';

const { rpc, abortSignal } = vi.hoisted(() => ({ rpc: vi.fn(), abortSignal: vi.fn() }));
vi.mock('../../../lib/supabase', () => ({ supabase: { rpc } }));

describe('reader recovery on unchanged parcel and design inputs', () => {
  const plan = { product: 'sfd', n_homes: 1 };
  const opt = { hold_years: 5 };
  const unavailable = { data: null, error: { code: '57014', message: 'statement timeout' } };
  beforeEach(() => {
    rpc.mockReset().mockReturnValue({ abortSignal });
    abortSignal.mockReset();
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it('does not retry a statement timeout (CAP-4 step 5: a heavy pricing call is not doubled)', async () => {
    abortSignal.mockResolvedValueOnce(unavailable);
    await expect(fetchPlanFinancials(100, plan, opt)).resolves.toMatchObject({ available: false, reason: expect.stringMatching(/timed out/) });
    expect(rpc.mock.calls).toEqual([['fn_plan_financials_app', { p_ogc_fid: 100, p_plan: plan, p_opt: opt }]]);
  });

  it('fails closed if pricing times out and does not retry invalid land inputs', async () => {
    abortSignal.mockResolvedValueOnce(unavailable);
    await expect(fetchPlanFinancials(100, plan)).resolves.toMatchObject({ available: false, reason: expect.stringMatching(/timed out/) });
    abortSignal.mockResolvedValue({ data: null, error: { code: '22023', message: 'invalid plan' } });
    await expect(fetchPlanLandValue(100, plan)).resolves.toEqual({ available: false, reason: 'invalid plan' });
    expect(rpc.mock.calls.map(([name]) => name)).toEqual(['fn_plan_financials_app', 'fn_plan_land_value_app']);
  });

  it('bounds a stalled read and passes cancellation to the HTTP request', async () => {
    abortSignal.mockReturnValue(new Promise(() => {}));
    const result = expect(fetchPlanFinancials(100, plan)).rejects.toThrow('did not respond');
    await vi.advanceTimersByTimeAsync(PRICING_TIMEOUT_MS);
    await result;
    expect(abortSignal.mock.calls[0]?.[0].aborted).toBe(true);
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('does not start a second pricing call when the revision is superseded', async () => {
    abortSignal.mockReturnValue(new Promise(() => {}));
    const controller = new AbortController();
    const result = expect(fetchPlanFinancials(100, plan, opt, undefined, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    controller.abort();
    await result;
    expect(rpc).toHaveBeenCalledTimes(1);
  });
});

describe('financialsPlan retaining-wall metrics', () => {
  it('carries gradeSite wall face SF into metrics for MF sitework construction', () => {
    const plan = financialsPlan({
      kind: 'mf',
      units: 40,
      gsf: 52_000,
      stories: 3,
      stalls: 60,
      retainingWallSf: 1_850,
      retainingWallLf: 120,
    });
    expect(plan).toMatchObject({
      metrics: {
        units: 40,
        gsf: 52_000,
        retaining_wall_sf: 1_850,
        retaining_wall_lf: 120,
      },
    });
  });

  it('omits wall metrics when gradeSite reported no walls', () => {
    const plan = financialsPlan({ kind: 'sf', units: 12, streetFt: 400, retainingWallSf: 0, retainingWallLf: 0 });
    expect(plan?.metrics).not.toHaveProperty('retaining_wall_sf');
    expect(plan?.metrics).not.toHaveProperty('retaining_wall_lf');
  });
});

describe('earthwork that does not balance (owner, 12-08)', () => {
  it('sends the cut and fill with the cut-and-borrow switch, so the import or export is priced', () => {
    const plan = financialsPlan({ kind: 'sf', units: 24, streetFt: 1683, earthworkCy: 15766, earthworkCutCy: 9052, earthworkFillCy: 15766 })!;
    expect(plan.earthwork_pricing).toBe('cut_and_borrow');
    expect(plan.metrics).toMatchObject({ earthwork_cy: 15766, earthwork_cut_cy: 9052, earthwork_fill_cy: 15766 });
  });
  it('leaves a plan without cut and fill priced as before', () => {
    const plan = financialsPlan({ kind: 'sf', units: 24, earthworkCy: 15766 })!;
    expect(plan.earthwork_pricing).toBeUndefined();
    expect(plan.metrics).not.toHaveProperty('earthwork_cut_cy');
  });
});

describe('sitework itemized from the plan (owner, 12-08: "Itemize from the plan")', () => {
  it('sends the plan site quantities with the itemize switch', () => {
    const plan = financialsPlan({ kind: 'sf', units: 24, streetFt: 1683, siteTakeoff: { pave_sf: 117307, curb_lf: 3365, sidewalk_sf: 16381, water_main_lf: 1697, water_service_lf: 1112, hydrants: 6, sewer_main_lf: 1675, sewer_lateral_lf: 1173, manholes: 10, conduit_lf: 1647 } })!;
    expect(plan.site_takeoff).toBe('plan');
    expect(plan.metrics).toMatchObject({ pave_sf: 117307, water_main_lf: 1697, manholes: 10, street_ft: 1683 });
  });
  it('sends a townhome plan the same way: its alley mains, services, paving and walks, and the disturbed area the grading permit is priced on (site audit 12-10, NUM-6)', () => {
    const sent = { pave_sf: 27473, curb_lf: 1378, sidewalk_sf: 2654, water_main_lf: 978, water_service_lf: 532, hydrants: 2, sewer_main_lf: 978, sewer_lateral_lf: 570, manholes: 11, conduit_lf: 978,
      storm_pipe_lf: 364, inlets: 2, light_poles: 5, disturbed_sf: 96703 };
    const plan = financialsPlan({ kind: 'th', units: 32, unitWidthFt: 20, siteAcres: 3.25,
      siteTakeoff: { ...sent, footprint_sf: 25602, perimeter_ft: 1656, sod_sy: 4800, silt_fence_lf: 1656, bioretention_cy: 0, pools: 0 } })!;
    expect(plan.product).toBe('th');
    expect(plan.site_takeoff).toBe('plan');
    expect(plan.metrics).toMatchObject({ units: 32, ...sent });
    const metrics = plan.metrics as Record<string, number>;
    // an apartment plan's allowances and the planting takeoff's inputs are not a townhome plan's
    expect(metrics.sod_sy ?? metrics.silt_fence_lf ?? metrics.pools ?? metrics.site_units ?? metrics.footprint_sf ?? metrics.perimeter_ft).toBeUndefined();
  });
  it('keeps a plan without site quantities on the per-lot allowance', () => {
    expect(financialsPlan({ kind: 'sf', units: 24 })!.site_takeoff).toBeUndefined();
  });
  it('itemizes an apartment plan\'s sitework too, sending its zeros so no per-lot rule fills them (owner, 12-09)', () => {
    const plan = financialsPlan({ kind: 'mf', units: 124, gsf: 120345, siteTakeoff: { pave_sf: 60000, water_main_lf: 341, water_service_lf: 0, sewer_lateral_lf: 0 } })!;
    expect(plan.site_takeoff).toBe('plan');
    expect(plan.metrics).toMatchObject({ units: 124, gsf: 120345, pave_sf: 60000, water_main_lf: 341, water_service_lf: 0, sewer_lateral_lf: 0 });
  });
  it('sends sod and silt fence for an apartment plan only, and never the planting takeoff\'s inputs', () => {
    const takeoff = { pave_sf: 1000, sod_sy: 200, silt_fence_lf: 900, footprint_sf: 5000, perimeter_ft: 900 };
    const mf = financialsPlan({ kind: 'mf', units: 10, gsf: 9000, siteTakeoff: takeoff })!.metrics as Record<string, number>;
    const sf = financialsPlan({ kind: 'sf', units: 10, siteTakeoff: takeoff })!.metrics as Record<string, number>;
    expect(mf).toMatchObject({ sod_sy: 200, silt_fence_lf: 900 });
    expect(sf.sod_sy).toBeUndefined();
    expect(mf.footprint_sf ?? sf.footprint_sf ?? mf.perimeter_ft).toBeUndefined();
  });
  // site audit 12-10, NUM-10c: "fees not priced, missing quantity: mws_sw_capacity (impervious_sf)" on every plan
  it('sends the hard surface the plan draws, for the stormwater capacity fee', () => {
    const takeoff = { pave_sf: 41250, sidewalk_sf: 6120, footprint_sf: 38400, perimeter_ft: 1410, curb_lf: 900 };
    const mf = financialsPlan({ kind: 'mf', units: 124, gsf: 120345, siteTakeoff: takeoff })!.metrics as Record<string, number>;
    const sf = financialsPlan({ kind: 'sf', units: 24, siteTakeoff: takeoff })!.metrics as Record<string, number>;
    expect(mf.impervious_sf).toBe(38400 + 41250 + 6120);
    expect(sf.impervious_sf).toBe(85770);
    // the roofs are part of it, and are still not sent as a quantity of their own
    expect(mf.footprint_sf).toBeUndefined();
    // a plan with no hard surface drawn sends a zero, not nothing
    expect((financialsPlan({ kind: 'sf', units: 2, siteTakeoff: { pave_sf: 0, sidewalk_sf: 0, footprint_sf: 0 } })!.metrics as Record<string, number>).impervious_sf).toBe(0);
    // not guessed from part of the takeoff, and not sent with no takeoff
    expect((financialsPlan({ kind: 'sf', units: 24, siteTakeoff: { pave_sf: 1000 } })!.metrics as Record<string, number>).impervious_sf).toBeUndefined();
    expect((financialsPlan({ kind: 'sf', units: 24 })!.metrics as Record<string, number>).impervious_sf).toBeUndefined();
  });
  it('sends an apartment plan\'s allowance quantities: its dwellings, pools and bioretention media', () => {
    const takeoff = { pave_sf: 1000, bioretention_cy: 400, pools: 1 };
    const mf = financialsPlan({ kind: 'mf', units: 129, gsf: 120345, siteTakeoff: takeoff })!.metrics as Record<string, number>;
    const sf = financialsPlan({ kind: 'sf', units: 24, siteTakeoff: takeoff })!.metrics as Record<string, number>;
    expect(mf).toMatchObject({ site_units: 129, pools: 1, bioretention_cy: 400 });
    expect(sf.site_units ?? sf.pools ?? sf.bioretention_cy).toBeUndefined();
  });
});

describe('selected-house pricing', () => {
  const makePlan = (area: number, unassignedHomes = 4) => financialsPlan({
    kind: 'sf', units: 1 + unassignedHomes,
    houseInventory: {
      assignedHomes: 1, assignedHeatedSf: area, unassignedHomes,
      byDesign: [{ designId: 'plan', version: '1', design: 'House', beds: 3, heatedSf: area, homes: 1 }],
    },
  })!;
  const engine = (units: number) => vi.fn<PricingFetcher>(async (_id, plan) => ({
    available: true, units,
    budget: [{ line: 'Vertical construction', qty: units * (Number(plan.home_sf) || 2110) }],
  }));

  it('prices a small-to-large swap on the same lot while keeping the other lot allowances fixed', async () => {
    const rpc = engine(5);
    const small = await fetchPlanFinancials(675423, makePlan(720), {}, rpc);
    const large = await fetchPlanFinancials(675423, makePlan(1141), {}, rpc);
    expect(small).toMatchObject({ available: true, house_pricing: { homeSf: 1832, allowanceHomeSf: 2110 }, budget: [{ qty: 9160 }] });
    expect(large).toMatchObject({ available: true, house_pricing: { homeSf: 1916.2, allowanceHomeSf: 2110 }, budget: [{ qty: 9581 }] });
    expect(rpc.mock.calls.every(([, p]) => !('house_inventory' in p))).toBe(true);
    expect(rpc.mock.calls[3]?.[2]).toMatchObject({ home_sf: 1916.2 });
  });

  it('prices a fully assigned scheme without a market-size request', async () => {
    const rpc = engine(1);
    await expect(fetchPlanFinancials(675423, makePlan(1141, 0), {}, rpc)).resolves.toMatchObject({
      house_pricing: { homeSf: 1141, allowanceHomeSf: null },
    });
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('does not present a successful price when the engine ignored design sizing', async () => {
    const rpc = vi.fn<PricingFetcher>().mockResolvedValue({ available: true, units: 5, budget: [{ line: 'Vertical construction', qty: 10550 }] });
    await expect(fetchPlanFinancials(675423, makePlan(720), {}, rpc)).resolves.toMatchObject({ available: false });
  });
});

describe('the home mix sent for sale prices by product and size (site audit LIVE-3)', () => {
  // 4701 Bowfield Dr as the audit drew it: five house plans on 33 lots and one lot on the size allowance
  const BOWFIELD = [['Compact Terrace', 1364, 2], ['Station Creek', 2291, 8], ['Dogwood Craftsman', 2884, 8], ['Gladeview Colonial', 3309, 9], ['Belmont Terrace', 4683, 6]] as const;
  const inventory = (unassignedHomes: number) => ({
    assignedHomes: 33, assignedHeatedSf: BOWFIELD.reduce((sf, [, each, homes]) => sf + each * homes, 0), unassignedHomes,
    byDesign: BOWFIELD.map(([design, heatedSf, homes]) => ({ designId: design, version: '1', design, beds: 3, heatedSf, homes })),
  });
  const plan = (unassignedHomes = 1) => financialsPlan({ kind: 'sf', units: 33 + unassignedHomes, houseInventory: inventory(unassignedHomes) })!;
  // the engine with its switch off: the mix is ignored and the vertical quantity follows the one blended size
  const engineOff = (units: number, allowance = 1670) => vi.fn<PricingFetcher>(async (_id, p) => ({
    available: true, units, revenue: { gross_sales: 22187434 },
    budget: [{ line: 'Vertical construction', qty: units * (Number(p.home_sf) || allowance) }],
  }));
  const sentMix = (call: unknown[] | undefined) => (call?.[1] as { home_mix?: HomeMixRow[] }).home_mix;

  it('the pricing request carries a home mix that adds up to the homes on the plan', async () => {
    const rpc = engineOff(34);
    const fin = await fetchPlanFinancials(682644, plan(), {}, rpc);
    // the first call asks only for the size allowance; the priced call carries the mix
    expect(sentMix(rpc.mock.calls[0])).toBeUndefined();
    const mix = sentMix(rpc.mock.calls[1])!;
    expect(mix).toEqual([
      { design: 'Compact Terrace', heated_sf: 1364, homes: 2 }, { design: 'Station Creek', heated_sf: 2291, homes: 8 },
      { design: 'Dogwood Craftsman', heated_sf: 2884, homes: 8 }, { design: 'Gladeview Colonial', heated_sf: 3309, homes: 9 },
      { design: 'Belmont Terrace', heated_sf: 4683, homes: 6 }, { design: ALLOWANCE_DESIGN, heated_sf: 1670, homes: 1 },
    ]);
    expect(mix.reduce((n, r) => n + r.homes, 0)).toBe(34);
    expect(fin).toMatchObject({ available: true, units: 34 });
    // the engine reads numbers only: text where a number belongs prices one size (home_mix_not_used)
    const wire = JSON.parse(JSON.stringify(mix)) as HomeMixRow[];
    expect(wire.every(r => typeof r.heated_sf === 'number' && typeof r.homes === 'number')).toBe(true);
    // the blended size still goes with it, so the engine's answer with its switch off is the one it gives today
    expect(rpc.mock.calls[1]?.[1]).toMatchObject({ home_sf: (inventory(1).assignedHeatedSf + 1670) / 34 });
  });

  it('with the engine switch off the result is what it was: one blended size, no price by plan', async () => {
    const fin = await fetchPlanFinancials(682644, plan(), {}, engineOff(34));
    expect(fin).toMatchObject({ available: true, revenue: { gross_sales: 22187434 }, house_pricing: { allowanceHomeSf: 1670, unassignedHomes: 1 } });
    expect(salePricesByPlan(fin.available ? fin : null)).toBeNull();
    expect(salePriceSearch(fin.available ? fin : null)).toBeNull();
  });

  it('a plan with a home on every lot sends its designs alone; a plan with no homes placed sends no mix', async () => {
    const rpc = engineOff(33);
    await fetchPlanFinancials(682644, plan(0), {}, rpc);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(sentMix(rpc.mock.calls[0])!.map(r => r.homes)).toEqual([2, 8, 8, 9, 6]);
    const bare = engineOff(34);
    await fetchPlanFinancials(682644, financialsPlan({ kind: 'sf', units: 34 })!, {}, bare);
    expect(bare.mock.calls[0]?.[1]).not.toHaveProperty('home_mix');
  });

  it('does not send a mix the engine would refuse: a size that is not a number above zero, or homes that do not add up', () => {
    expect(homeMix({ ...inventory(1), byDesign: [{ ...inventory(1).byDesign[0]!, heatedSf: Number.NaN }] }, 1670)).toBeNull();
    expect(homeMix(inventory(1), null)).toBeNull();
    expect(homeMix({ ...inventory(1), assignedHomes: 32 }, 1670)).toBeNull();
    expect(homeMix(inventory(0), null)!.reduce((n, r) => n + r.homes, 0)).toBe(33);
  });

  it('the land solve is asked with the same mix as the pro forma', async () => {
    rpc.mockReset().mockReturnValue({ abortSignal });
    abortSignal.mockReset().mockResolvedValue({ data: { available: true }, error: null });
    const priced = await fetchPlanFinancials(682644, plan(), {}, engineOff(34));
    await fetchPlanLandValue(682644, plan(), {}, priced.available ? priced.house_pricing : undefined);
    const sent = rpc.mock.calls[0]?.[1] as { p_plan: { home_mix: HomeMixRow[]; home_sf: number } };
    expect(rpc.mock.calls[0]?.[0]).toBe('fn_plan_land_value_app');
    expect(sent.p_plan.home_mix.reduce((n, r) => n + r.homes, 0)).toBe(34);
    expect(sent.p_plan.home_mix).toEqual(homeMix(inventory(1), 1670));
  });

  it('reads the price per house plan the engine returns when its switch is on, adding up to gross sales', () => {
    // the engine's own figures for Bowfield with the switch on for one transaction (engine/eng-sale-comps/proposal.md, 5)
    const row = (design: string, homes: number, heated_sf: number, price: number, price_psf: number, n_used: number, basis: string, more = {}) =>
      ({ design, homes, heated_sf, price, price_psf, n_used, basis, outside_comp_sizes: false, above_highest_sale: false, ...more });
    const fin = { available: true as const, units: 34, revenue: { gross_sales: 18342243, price_by_plan: [
      row('Compact Terrace', 2, 1364, 340452, 250, 10, 'nearest sizes', { outside_comp_sizes: true }),
      row(ALLOWANCE_DESIGN, 1, 1670, 402555, 241, 45, 'size band'), row('Station Creek', 8, 2291, 469058, 205, 86, 'size band'),
      row('Dogwood Craftsman', 8, 2884, 516094, 179, 51, 'size band'), row('Gladeview Colonial', 9, 3309, 549758, 166, 31, 'size band'),
      row('Belmont Terrace', 6, 4683, 738291, 158, 10, 'nearest sizes', { outside_comp_sizes: true, comp_sf_min: 2710, comp_sf_max: 3417 }),
    ], price_search: { product: 'sfd', n: 99, min_n: 10, search: '4 mi, 12 months, new detached homes only (less dense area)', band_pct: 0.25, size_elasticity: 0.75, finished_sf: { min: 1440, p50: 2195, max: 3417 }, price: { p50: 450975, max: 749000 } } } } as unknown as FinancialsResult;
    const byPlan = salePricesByPlan(fin)!;
    expect(byPlan).toHaveLength(6);
    expect(byPlan.reduce((n, p) => n + p.homes, 0)).toBe(34);
    expect(byPlan.reduce((sum, p) => sum + p.homes * p.price, 0)).toBe(18342243);
    expect(byPlan[5]).toMatchObject({ design: 'Belmont Terrace', price: 738291, basis: 'nearest sizes', outsideCompSizes: true, compSfMax: 3417 });
    expect(salePriceSearch(fin)).toEqual({ product: 'sfd', n: 99, minN: 10, search: '4 mi, 12 months, new detached homes only (less dense area)', bandPct: 0.25, sizeElasticity: 0.75, sfMin: 1440, sfMax: 3417, priceMax: 749000 });
    // a row without a price is not a price by plan
    expect(salePricesByPlan({ available: true, revenue: { price_by_plan: [{ design: 'x', homes: 34 }] } } as unknown as FinancialsResult)).toBeNull();
  });
});

describe('price the homes the plan draws (NUM-1)', () => {
  const drawn349 = { studio: 70, '1br': 210, '2br': 66, '3br': 3 };
  const drawn310 = { studio: 65, '1br': 180, '2br': 62, '3br': 3 };
  const base = { kind: 'mf' as const, gsf: 306033, stories: 6 };

  it('sends the drawn mix when the plan draws at least the maximum', () => {
    const plan = financialsPlan({ ...base, units: 349, drawnMix: drawn349, maximumHomes: 349, limitedBy: 'building area' });
    expect(plan?.metrics).toMatchObject({ units: 349, unit_mix_drawn: drawn349 });
    expect(plan).not.toHaveProperty('drawnMixGap');
    // a plan that draws more than the reported maximum is priced as drawn
    const higher = financialsPlan({ ...base, units: 360, drawnMix: { studio: 360 }, maximumHomes: 349 });
    expect(higher?.metrics).toMatchObject({ units: 360, unit_mix_drawn: { studio: 360 } });
  });

  it('leaves the mix out when the plan draws fewer than the maximum, and says what that costs', () => {
    const plan = financialsPlan({ ...base, units: 310, drawnMix: drawn310, maximumHomes: 349, limitedBy: 'building area' });
    expect(plan?.metrics).toMatchObject({ units: 310 });
    expect(plan?.metrics).not.toHaveProperty('unit_mix_drawn');
    expect(plan?.drawnMixGap).toBe('349 homes fit, limited by building area. The plan draws 310. That is 39 fewer. The count stays at 349; the smaller mix is not priced.');
    // the floor-plate fit is not a count this prices: 305 of 349 is withheld the same way
    const fit = financialsPlan({ ...base, units: 305, drawnMix: { studio: 305 }, maximumHomes: 349, limitedBy: 'building area' });
    expect(fit?.metrics).not.toHaveProperty('unit_mix_drawn');
    expect(String(fit?.drawnMixGap)).toContain('44 fewer');
  });

  it('does not send a mix when the maximum is unknown, or when the mix does not account for every home', () => {
    const unknown = financialsPlan({ ...base, units: 310, drawnMix: drawn310 });
    expect(unknown?.metrics).not.toHaveProperty('unit_mix_drawn');
    expect(unknown).not.toHaveProperty('drawnMixGap');
    const short = drawnMixToPrice({ drawnUnits: 349, drawnMix: { studio: 305 }, maximumHomes: 349 });
    expect(short.mix).toBeNull();
    expect(short.gap).toContain('305 of 349');
    expect(short.gap).toContain('count stays at 349');
  });

  it('keeps the sheet unchanged when the mix will not be sent, so the request is not priced again', () => {
    const sheet = { kind: 'mf' as const, units: 310, gsf: 280000 };
    expect(pricingSheetWithDrawnMix(sheet, drawn310, 349, 'building area')).toBe(sheet);
    expect(pricingSheetWithDrawnMix(sheet, drawn310, null, null)).toBe(sheet);
    const sent = pricingSheetWithDrawnMix({ ...sheet, units: 349 }, drawn349, 349, 'building area');
    expect(sent).toMatchObject({ drawnMix: drawn349, maximumHomes: 349, limitedBy: 'building area' });
  });

  it('does not send the screen note to the pricing engine', async () => {
    const fetcher = vi.fn<PricingFetcher>(async () => ({ available: true, units: 349 }));
    const plan = financialsPlan({ ...base, units: 310, drawnMix: drawn310, maximumHomes: 349, limitedBy: 'building area' })!;
    await fetchPlanFinancials(553602, plan, {}, fetcher);
    const sent = fetcher.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(sent).not.toHaveProperty('drawnMixGap');
    expect(sent.metrics).not.toHaveProperty('unit_mix_drawn');
  });
});
