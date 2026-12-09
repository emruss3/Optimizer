import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchPlanFinancials, fetchPlanLandValue, financialsPlan, PRICING_TIMEOUT_MS, type PricingFetcher } from './planFinancials';

const { rpc, abortSignal } = vi.hoisted(() => ({ rpc: vi.fn(), abortSignal: vi.fn() }));
vi.mock('../../../lib/publicPlannerDb', () => ({ publicPlannerDb: { rpc } }));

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

  it('retries a statement timeout with exactly the same takeoff and pricing options', async () => {
    const data = { available: true, units: 1, program: 'sfd' };
    abortSignal.mockResolvedValueOnce(unavailable).mockResolvedValueOnce({ data, error: null });
    const confirmed = expect(fetchPlanFinancials(100, plan, opt)).resolves.toEqual(data);
    await vi.advanceTimersByTimeAsync(500);
    await confirmed;
    expect(rpc.mock.calls).toEqual(Array(2).fill(['fn_plan_financials_app', { p_ogc_fid: 100, p_plan: plan, p_opt: opt }]));
  });

  it('fails closed if pricing still times out and does not retry invalid land inputs', async () => {
    abortSignal.mockResolvedValue(unavailable);
    const result = expect(fetchPlanFinancials(100, plan)).resolves.toMatchObject({ available: false, reason: expect.stringMatching(/timed out/) });
    await vi.advanceTimersByTimeAsync(500);
    await result;
    abortSignal.mockResolvedValue({ data: null, error: { code: '22023', message: 'invalid plan' } });
    await expect(fetchPlanLandValue(100, plan)).resolves.toEqual({ available: false, reason: 'invalid plan' });
    expect(rpc.mock.calls.map(([name]) => name)).toEqual(['fn_plan_financials_app', 'fn_plan_financials_app', 'fn_plan_land_value_app']);
  });

  it('bounds a stalled read and passes cancellation to the HTTP request', async () => {
    abortSignal.mockReturnValue(new Promise(() => {}));
    const result = expect(fetchPlanFinancials(100, plan)).rejects.toThrow('did not respond');
    await vi.advanceTimersByTimeAsync(PRICING_TIMEOUT_MS);
    await result;
    expect(abortSignal.mock.calls[0]?.[0].aborted).toBe(true);
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('does not start a retry for a superseded revision', async () => {
    abortSignal.mockResolvedValue(unavailable);
    const controller = new AbortController();
    const result = expect(fetchPlanFinancials(100, plan, opt, undefined, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    await vi.advanceTimersByTimeAsync(100);
    controller.abort();
    await result;
    await vi.advanceTimersByTimeAsync(500);
    expect(abortSignal.mock.calls[0]?.[0].aborted).toBe(true);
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
