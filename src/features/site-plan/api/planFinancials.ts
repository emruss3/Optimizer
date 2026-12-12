/**
 * The proforma for the plan on the sheet (platform financials, 2026-11-30): one model for multifamily rental
 * development, one for residential for-sale development, priced by the engine (fn_plan_financials_app, fin_v3) from
 * the data around the parcel. Every figure carries its basis on the server; chosen values come back flagged `proxy:`
 * and caveats as `caveat:`. Owner rulings, 11-30: yield on cost decides the best-return plan; the drawing keeps the
 * generator's unit count and the panel shows the financed count beside it; any signed-in user may see it.
 */
import { rankApartmentRecovery, type ApartmentRecoveryCandidate, type UnitMix } from '../code/apartmentRecovery';
import { supabase } from '../../../lib/supabase';
import { withRpcDeadline } from '../../../lib/rpcRetry';
import type { HousePricingTakeoff } from '../housing/pricingTakeoff';
import type { MfCountLimitsRaw } from './countLimits';
import { GARAGE_LEVEL_FT } from '../scene/garageLevels';

export interface HousePricingBasis extends HousePricingTakeoff {
  homeSf: number;
  allowanceHomeSf: number | null;
}

/** One house plan as the engine prices it (fn_plan_proforma `p_plan.home_mix`): its heated area and its homes. */
export interface HomeMixRow { design: string; heated_sf: number; homes: number }

/** The row for lots with no home on them yet, priced at the engine's size allowance. */
export const ALLOWANCE_DESIGN = 'Lots without a home design';

/**
 * The homes on the plan by house plan, so each is priced from recorded sales of its own product near its own size
 * (site audit LIVE-3: detached homes were priced from townhome sales at one blended size). Lots without a home go in
 * as one row at the size allowance, so the homes add up to the plan. The engine reads the mix only when its switch
 * `sale_price_by_product.on` is on, only when every value is a JSON number, and only when the homes add up; a mix
 * that would fail that is not sent, and the plan is priced at its one blended size.
 */
export function homeMix(inventory: HousePricingTakeoff, allowanceHomeSf: number | null): HomeMixRow[] | null {
  const rows: HomeMixRow[] = inventory.byDesign.map(g => ({ design: g.design, heated_sf: g.heatedSf, homes: g.homes }));
  if (inventory.unassignedHomes > 0) rows.push({ design: ALLOWANCE_DESIGN, heated_sf: allowanceHomeSf ?? NaN, homes: inventory.unassignedHomes });
  const whole = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v > 0;
  const size = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0;
  const homes = rows.reduce((n, r) => n + r.homes, 0);
  return rows.length && rows.every(r => whole(r.homes) && size(r.heated_sf)) && homes === inventory.assignedHomes + inventory.unassignedHomes ? rows : null;
}

/** One house plan's sale price as the engine returned it (`revenue.price_by_plan`, switch on). */
export interface SalePriceByPlan {
  design: string; homes: number; heatedSf: number; price: number; pricePsf: number | null; salesUsed: number | null;
  /** 'size band': sales within the band of this size; 'nearest sizes': too few in the band, so the nearest in size */
  basis: string | null; compSfMin: number | null; compSfMax: number | null;
  /** the plan is smaller or larger than every sale in the search */
  outsideCompSizes: boolean;
  /** the price is above the highest recorded sale in the search */
  aboveHighestSale: boolean;
}
/** The search behind those prices (`revenue.price_search`). */
export interface SalePriceSearch {
  product: 'sfd' | 'th' | null; n: number | null; minN: number | null; search: string | null;
  bandPct: number | null; sizeElasticity: number | null; sfMin: number | null; sfMax: number | null; priceMax: number | null;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** The engine's price per house plan, or null when it priced the plan at one price per sq ft (its switch off, an
 *  apartment plan, a caller price, or too few sales of the product). */
export function salePricesByPlan(fin: FinancialsResult | null | undefined): SalePriceByPlan[] | null {
  const raw = (fin?.revenue as { price_by_plan?: unknown } | undefined)?.price_by_plan;
  if (!Array.isArray(raw) || !raw.length) return null;
  const rows: SalePriceByPlan[] = [];
  for (const r of raw as Array<Record<string, unknown>>) {
    const homes = num(r?.homes), heatedSf = num(r?.heated_sf), price = num(r?.price);
    if (homes == null || heatedSf == null || price == null) return null;
    rows.push({
      design: typeof r.design === 'string' && r.design ? r.design : 'All homes', homes, heatedSf, price,
      pricePsf: num(r.price_psf), salesUsed: num(r.n_used), basis: typeof r.basis === 'string' ? r.basis : null,
      compSfMin: num(r.comp_sf_min), compSfMax: num(r.comp_sf_max),
      outsideCompSizes: r.outside_comp_sizes === true, aboveHighestSale: r.above_highest_sale === true,
    });
  }
  return rows;
}

export function salePriceSearch(fin: FinancialsResult | null | undefined): SalePriceSearch | null {
  const s = (fin?.revenue as { price_search?: unknown } | undefined)?.price_search as Record<string, unknown> | null | undefined;
  if (!s || typeof s !== 'object') return null;
  const range = (k: string) => (s[k] && typeof s[k] === 'object' ? s[k] as Record<string, unknown> : {});
  return {
    product: s.product === 'sfd' || s.product === 'th' ? s.product : null, n: num(s.n), minN: num(s.min_n),
    search: typeof s.search === 'string' ? s.search : null, bandPct: num(s.band_pct), sizeElasticity: num(s.size_elasticity),
    sfMin: num(range('finished_sf').min), sfMax: num(range('finished_sf').max), priceMax: num(range('price').max),
  };
}

export interface FinancialsUses {
  land?: number; building?: number; soft_costs?: number; city_fees?: number; developer_fee?: number; financing_fee?: number;
  interest_reserve?: number; operating_deficit?: number; interest_paid_from_operations?: number; total_uses?: number; per_unit?: number;
  [k: string]: number | undefined;
}
export interface EngineBudgetLine {
  line: string;
  qty?: number;
  qty_unit?: string;
  rate?: number;
  amount?: number;
  input?: string;
  category?: string;
  cost_code?: string;
  feature_id?: string;
  source?: string;
  basis?: string;
  proxy?: boolean;
}
export interface FinancialsResult {
  available: true;
  version?: string;
  model?: string;
  product?: string;
  units?: number;
  months?: number;
  active_case?: string;
  capital?: { peakDebt: number; peakEquity: number; investedEquity: number };
  uses?: FinancialsUses;
  sources?: { equity?: number; senior_debt_peak?: number; debt_share_of_cost?: number; all_in_rate?: number };
  revenue?: { stabilized_noi?: number; exit_noi?: number; sale_value?: number; hold_years?: number; lease_up_months?: number; concessions?: number; net_proceeds_and_income?: number; gdv?: number; [k: string]: number | undefined };
  returns?: { profit?: number; margin_on_cost?: number; irr_annual?: number; equity_multiple?: number };
  scenarios?: Array<{ case: string; exit_cap?: number; sale_value?: number; profit?: number; irr_annual?: number; equity_multiple?: number; value_per_unit?: number }>;
  yield_and_coverage?: { stabilized_yield_on_cost?: number; development_spread?: number; value_to_cost?: number; target_value_to_cost?: number; debt_yield?: number; dscr_interest_only?: number };
  refinance?: { month?: number; value?: number; loan?: number; rate?: number; dscr?: number; cash_out?: number; annual_debt_service?: number };
  waterfall?: { lp?: { equity?: number; profit?: number; irr_annual?: number; equity_multiple?: number }; gp_promote?: number; total_to_gp?: number; developer_fee_in_budget?: number };
  by_year?: Array<{ year: number; costs?: number; revenue?: number; equity_cash_flow?: number; [k: string]: number | undefined }>;
  unit_program?: {
    units?: number; units_engine?: number; unit_mix?: Record<string, number>; avg_net_sf?: number; binding?: string;
    by_type?: Array<{ unit_type: string; units?: number; share?: number; net_sf?: number; rent_month?: number; share_cap?: number; share_floor?: number }>;
    n_comps?: number;
    /** what limits the financed count and what it costs (fn_mf_unit_mix `limits`; api/countLimits) */
    limits?: MfCountLimitsRaw | null;
  };
  operations?: {
    revenue?: Array<{ line: string; amount?: number; units?: number; rent_month?: number }>;
    expenses?: Array<{ line: string; amount?: number; per_unit?: number; appraised_value?: number; assessment_ratio?: number; rate_per_100?: number }>;
    gross_potential_rent?: number; egi?: number; total_expenses?: number; noi?: number; noi_margin?: number; rent_basis?: string;
  };
  budget?: EngineBudgetLine[];
  options?: { hold_years?: number; refinance?: boolean };
  flags?: string[];
  house_pricing?: HousePricingBasis;
}
export type Financials = FinancialsResult | { available: false; reason: string };

export interface FinancialsOptions {
  /** 5 years by default; longer holds by choice (owner ruling), 1 to 15 */
  hold_years?: number;
  /** false: no refinance (the engine sets the refinance loan to 0) */
  refinance?: boolean;
  /** false: the model's own inputs instead of the market figures */
  use_market_stats?: boolean;
  /** Engine sizing input derived from the committed drawing. */
  home_sf?: number;
}

/**
 * Whether the drawn mix may be priced (NUM-1). Sent only when the mix accounts for every drawn home and that count
 * is at least the maximum the engine reports for the plan. A smaller mix is not priced: the count stays at the
 * maximum, and the reason says how many homes the gap costs. The floor-plate fit is not an input.
 */
export function drawnMixToPrice(i: {
  drawnUnits: number | null | undefined;
  drawnMix: Record<string, number> | null | undefined;
  /** Homes the engine says this plan holds. Null when that figure is not on the plan. */
  maximumHomes: number | null | undefined;
  /** What sets the maximum, in the engine's words ("building area"). */
  limitedBy?: string | null;
}): { mix: Record<string, number> | null; gap: string | null } {
  const drawn = i.drawnUnits != null && Number.isFinite(i.drawnUnits) ? Math.round(i.drawnUnits) : 0;
  const mix: Record<string, number> = {};
  let mixHomes = 0;
  for (const [type, n] of Object.entries(i.drawnMix ?? {})) {
    if (!Number.isFinite(n) || n <= 0) continue;
    const homes = Math.round(n);
    mix[type] = homes;
    mixHomes += homes;
  }
  const max = i.maximumHomes != null && Number.isFinite(i.maximumHomes) ? Math.round(i.maximumHomes) : null;
  const n = (v: number) => v.toLocaleString('en-US');
  if (max != null && drawn > 0 && mixHomes > 0 && mixHomes !== drawn) {
    const kept = Math.max(drawn, max);
    return { mix: null, gap: `The building mix accounts for ${n(mixHomes)} of ${n(drawn)} homes. That mix is not priced, and the count stays at ${n(kept)}.` };
  }
  if (max != null && drawn > 0 && mixHomes === drawn && drawn < max) {
    const why = i.limitedBy ? `, limited by ${i.limitedBy}` : '';
    return { mix: null, gap: `${n(max)} homes fit${why}. The plan draws ${n(drawn)}. That is ${n(max - drawn)} fewer. The count stays at ${n(max)}; the smaller mix is not priced.` };
  }
  if (drawn <= 0 || mixHomes !== drawn || max == null || drawn < max) return { mix: null, gap: null };
  return { mix, gap: null };
}

/**
 * The sheet the pro forma is priced on. The drawn mix is added only when it will be sent, so a plan that draws
 * under the maximum keeps the request it has today.
 */
export function pricingSheetWithDrawnMix<S extends { kind: 'mf' | 'sf' | 'th'; units?: number | null }>(
  sheet: S | null,
  drawnMix: Record<string, number> | null,
  maximumHomes: number | null,
  limitedBy: string | null,
): S | (S & { drawnMix: Record<string, number>; maximumHomes: number; limitedBy?: string }) | null {
  if (!sheet || sheet.kind !== 'mf' || maximumHomes == null) return sheet;
  const decision = drawnMixToPrice({ drawnUnits: sheet.units, drawnMix, maximumHomes, ...(limitedBy ? { limitedBy } : {}) });
  if (!decision.mix) return sheet;
  return { ...sheet, drawnMix: decision.mix, maximumHomes, ...(limitedBy ? { limitedBy } : {}) };
}

/** The plan the engine is sent. A screen-only note on the request (`drawnMixGap`) is not a pricing input. */
function enginePlan(plan: Record<string, unknown>): Record<string, unknown> {
  const sent = { ...plan };
  delete sent.drawnMixGap;
  return sent;
}

/** The plan as the engine reads it (fn_plan_takeoff): the product, homes or units, area, stories, stalls. */
export function financialsPlan(sheet: {
  kind: 'mf' | 'sf' | 'th';
  units?: number | null; gsf?: number | null; stories?: number | null; stalls?: number | null;
  /** Apartments: the mix the buildings carry. Sent as `metrics.unit_mix_drawn` only when the plan draws the maximum. */
  drawnMix?: Record<string, number> | null;
  /** Apartments: the most homes the engine says this plan holds. */
  maximumHomes?: number | null;
  /** What sets maximumHomes, in the engine's words. */
  limitedBy?: string | null;
  /** the levels of a garage the app lays out under a podium, P1 … then B1 …, with the stalls and floor area each draws
   *  (api/parkingRecord). Sent as the garage quantities the pro forma's garage lines read (LIVE-4), not as `stalls`. */
  garageLevels?: ReadonlyArray<{ label: string; drawn: number; sqFt?: number | null }> | null;
  generatorVersion?: string | null; planPattern?: string | null;
  siteAcres?: number | null; homeSf?: number | null; streetFt?: number | null; unitWidthFt?: number | null;
  houseInventory?: HousePricingTakeoff | null;
  /** Retaining-wall exposed face SF from gradeSite (length × height) — construction, not cut/fill. */
  retainingWallSf?: number | null;
  /** Retaining-wall length LF from gradeSite wall polylines. */
  retainingWallLf?: number | null;
  /** The engine grading's earth moved, CY (priced as its own sitework line). */
  earthworkCy?: number | null;
  /** The graded surface's cut and fill, CY: priced as excavation of the cut plus borrow for the net import. */
  earthworkCutCy?: number | null;
  earthworkFillCy?: number | null;
  /** The plan's own site quantities (render3d/siteTakeoff): sitework itemized from the plan instead of a per-lot allowance. */
  siteTakeoff?: Record<string, number> | null;
}): Record<string, unknown> | null {
  const metrics: Record<string, number> = {};
  const put = (k: string, v: number | null | undefined) => { if (v != null && Number.isFinite(v) && v > 0) metrics[k] = v; };
  put('retaining_wall_sf', sheet.retainingWallSf);
  put('retaining_wall_lf', sheet.retainingWallLf);
  put('earthwork_cy', sheet.earthworkCy);
  // cut and borrow (owner, 12-08: a site that does not balance imports or exports, and the pro forma pays for it)
  const cutAndBorrow = sheet.earthworkCutCy != null && sheet.earthworkFillCy != null && Number.isFinite(sheet.earthworkCutCy) && Number.isFinite(sheet.earthworkFillCy);
  if (cutAndBorrow) { metrics.earthwork_cut_cy = Math.max(0, sheet.earthworkCutCy!); metrics.earthwork_fill_cy = Math.max(0, sheet.earthworkFillCy!); }
  // sitework itemized from the plan's own quantities (owner, 12-08: "Itemize from the plan"); an apartment plan too, its
  // building then priced at the vertical share of the all-in GC rate (owner, 12-09: "Sitework and hard costs should be
  // priced separately"; engine release mf_sitework_priced_separately). A zero is sent as a zero: a quantity left out falls
  // back to the per-lot service rule, which priced 124 apartments as 124 house laterals
  const site = sheet.siteTakeoff ?? null;
  // (footprint and perimeter only feed the planting takeoff: not priced themselves; sod and silt fence are the apartment
  // plan's landscaping and erosion-control allowances, which a subdivision's builder carries with each home for now)
  const apartmentOnly = new Set(['sod_sy', 'silt_fence_lf', 'bioretention_cy', 'pools']);
  if (site) for (const [k, v] of Object.entries(site)) if (Number.isFinite(v) && v >= 0 && k !== 'footprint_sf' && k !== 'perimeter_ft' && (sheet.kind === 'mf' || !apartmentOnly.has(k))) metrics[k] = v;
  // the hard surface the plan draws, for the stormwater capacity fee: roofs, paving and walks from the one takeoff, which
  // counts each piece of ground once (a garage under its building is the building). Every priced plan answered "fees
  // not priced, missing quantity: mws_sw_capacity (impervious_sf)" because this was never sent (site audit 12-10, NUM-10c)
  if (site && [site.footprint_sf, site.pave_sf, site.sidewalk_sf].every(v => Number.isFinite(v) && v! >= 0))
    metrics.impervious_sf = Math.round(site.footprint_sf! + site.pave_sf! + site.sidewalk_sf!);
  const pricing = { ...(cutAndBorrow ? { earthwork_pricing: 'cut_and_borrow' } : {}), ...(site ? { site_takeoff: 'plan' } : {}) };
  if (sheet.kind === 'mf') {
    if (!sheet.units || !sheet.gsf) return null;
    put('units', sheet.units); put('gsf', sheet.gsf); put('stories', sheet.stories);
    // the stalls the plan draws. A garage the app lays out goes as its levels, by the names the pro forma's garage lines
    // read (fn_plan_proforma, release proforma_garage_levels: a line per level, SF of garage x $ / SF; the levels the
    // podium contract rate already built shown inside it; a below-grade level's excavation and export when the site is
    // priced from the plan). Those lines are live behind training.ai_config mf_garage_cost, which is off and has no garage
    // rate loaded, so until LIVE-4 switches it on the garage below the first level has no cost (NUM-9 says so).
    // Not as `stalls`: the engine's mix step (fn_mf_unit_mix) caps the homes it finances at the larger of stalls and homes
    // x the default ratio, over the mix's market parking ratio; on 1023 21st Ave N, where the Urban Zoning Overlay
    // requires no parking, that would price fewer homes than the plan holds. A market ratio never caps homes (CLAUDE.md).
    const garage = sheet.garageLevels?.length ? sheet.garageLevels : null;
    if (garage) {
      const above = garage.filter(l => !l.label.startsWith('B')), below = garage.filter(l => l.label.startsWith('B'));
      type Level = NonNullable<typeof sheet.garageLevels>[number];
      const sum = (ls: ReadonlyArray<Level>, f: (l: Level) => number | null | undefined) =>
        ls.every(l => f(l) != null && Number.isFinite(f(l)!)) ? ls.reduce((t, l) => t + f(l)!, 0) : null;
      put('garage_levels_above', above.length); put('garage_levels_below', below.length);
      put('garage_stalls_above', sum(above, l => l.drawn)); put('garage_stalls_below', sum(below, l => l.drawn));
      put('garage_sf_above', sum(above, l => l.sqFt)); put('garage_sf_below', sum(below, l => l.sqFt));
      if (below.length) put('garage_level_height_ft', GARAGE_LEVEL_FT);
    } else if (sheet.stalls === 0) {
      // A deleted last garage or bay is a measured zero, not an omitted parking input.
      metrics.stalls = 0;
    } else put('stalls', sheet.stalls);
    // the dwellings the landscaping and fencing allowances are priced on, with the plan's own sitework
    if (site) put('site_units', sheet.units);
    const drawn = drawnMixToPrice({ drawnUnits: sheet.units, drawnMix: sheet.drawnMix, maximumHomes: sheet.maximumHomes ?? null, ...(sheet.limitedBy ? { limitedBy: sheet.limitedBy } : {}) });
    if (drawn.mix) (metrics as Record<string, unknown>).unit_mix_drawn = drawn.mix;
    return { metrics, ...pricing, ...(sheet.generatorVersion ? { generator_version: sheet.generatorVersion } : {}), ...(sheet.planPattern ? { plan_pattern: sheet.planPattern } : {}), ...(drawn.gap ? { drawnMixGap: drawn.gap } : {}) };
  }
  if (!sheet.units) return null;
  const housing = {
    ...(sheet.homeSf ? { home_sf: sheet.homeSf } : {}),
    ...(sheet.houseInventory ? { house_inventory: sheet.houseInventory } : {}),
  };
  if (sheet.kind === 'th') {
    put('units', sheet.units); put('unit_w_ft', sheet.unitWidthFt ?? 24); put('street_ft', sheet.streetFt);
    return { product: 'th', metrics, ...pricing, ...(sheet.siteAcres ? { site_acres: sheet.siteAcres } : {}), ...housing };
  }
  put('street_ft', sheet.streetFt);
  return { product: 'sfd', n_homes: sheet.units, metrics, ...pricing, ...(sheet.siteAcres ? { site_acres: sheet.siteAcres } : {}), ...housing };
}

/** Said when no session can be had. */
export const FINANCIALS_NO_SESSION = 'The proforma goes with your account: sign in to see it.';

export const PRICING_TIMEOUT_MS = 24_000;

async function pricingRpc<T extends Financials | PlanLandValue>(
  name: 'fn_plan_financials_app' | 'fn_plan_land_value_app',
  ogcFid: number, plan: Record<string, unknown>, opt: FinancialsOptions, signal: AbortSignal,
): Promise<T | { available: false; reason: string }> {
  if (!supabase) return { available: false, reason: 'the plan service is not configured' };
  const client = supabase;
  // open to every visitor, signed in or not (owner, 2026-12-01: "Don't have them behind a sign in right now")
  // A timeout is not tried again here (CAP-4 step 5). A second pricing call is the heaviest
  // thing on the database, and it used to go out exactly when the database was already full.
  // The screen says to retry pricing; that is the second try.
  signal.throwIfAborted();
  const response = await client.rpc(name, { p_ogc_fid: ogcFid, p_plan: plan, p_opt: opt }).abortSignal(signal);
  const data = response.data;
  const error = response.error && { ...response.error, status: response.status };
  if (error) return {
    available: false,
    reason: /statement timeout/i.test(error.message ?? '') || error.code === '57014'
      ? 'The pricing database timed out. Retry pricing for this plan.'
      : String(error.message ?? error),
  };
  const d = data as T | null;
  return d && typeof d === 'object' ? d : { available: false, reason: 'the engine returned nothing' };
}

export type PricingFetcher = (fid: number, plan: Record<string, unknown>, opts: FinancialsOptions) => Promise<Financials>;

export async function fetchPlanFinancials(
  ogcFid: number, plan: Record<string, unknown>, opt: FinancialsOptions = {}, fetcher?: PricingFetcher, signal?: AbortSignal,
): Promise<Financials> {
  return withRpcDeadline(requestSignal => priceInventory(ogcFid, enginePlan(plan), opt, async (fid, takeoff, options) => {
    requestSignal.throwIfAborted();
    return fetcher ? fetcher(fid, takeoff, options) : pricingRpc<Financials>('fn_plan_financials_app', fid, takeoff, options, requestSignal);
  }), PRICING_TIMEOUT_MS, 'The pricing service did not respond in 24 seconds. Retry pricing for this plan.', signal);
}

async function priceInventory(
  ogcFid: number, plan: Record<string, unknown>, opt: FinancialsOptions, fetcher: PricingFetcher,
): Promise<Financials> {
  const { house_inventory: raw, ...rpcPlan } = plan;
  const inventory = raw as HousePricingTakeoff | null | undefined;
  if (!inventory) return fetcher(ogcFid, rpcPlan, opt);

  let allowanceHomeSf: number | null = null;
  if (inventory.unassignedHomes > 0) {
    const baseline = await fetcher(ogcFid, rpcPlan, opt);
    if (!baseline.available) return baseline;
    const qty = baseline.budget?.find(b => /^Vertical construction/i.test(b.line))?.qty;
    if (!qty || !baseline.units || !Number.isFinite(qty / baseline.units)) {
      return { available: false, reason: 'No size allowance is available for homes without a selected plan.' };
    }
    allowanceHomeSf = qty / baseline.units;
  }
  const units = inventory.assignedHomes + inventory.unassignedHomes;
  const homeSf = (inventory.assignedHeatedSf + inventory.unassignedHomes * (allowanceHomeSf ?? 0)) / units;
  // Pass both to the established engine sizing inputs. The plan field is available to takeoff, and
  // fn_plan_proforma accepts the explicit option so that market comps cannot overwrite design sizing.
  const mix = homeMix(inventory, allowanceHomeSf);
  const result = await fetcher(ogcFid, { ...rpcPlan, home_sf: homeSf, ...(mix ? { home_mix: mix } : {}) }, { ...opt, home_sf: homeSf });
  if (!result.available) return result;
  const pricedQty = result.budget?.find(b => /^Vertical construction/i.test(b.line))?.qty;
  if (result.units !== units || pricedQty == null || Math.abs(pricedQty - homeSf * units) > 1) {
    return { available: false, reason: 'The pricing engine did not reconcile the selected house sizes and lot allowances with its vertical construction takeoff.' };
  }
  return { ...result, house_pricing: { ...inventory, homeSf, allowanceHomeSf } };
}

export interface FitBackedPricingRequest {
  fid:number;
  /** Must be a separate saved candidate, not the base option or a transient room count. */
  candidate:ApartmentRecoveryCandidate;
  sourceRevision:string;
  candidateRevision:string;
  activeRevision:string;
  preferred:UnitMix;
  currentGrossSf:number;
  allowedFarAreaSf:number|null;
}

export async function fetchFitBackedApartmentFinancials(
  request:FitBackedPricingRequest, options:FinancialsOptions={}, fetcher?:PricingFetcher,
):Promise<Financials>{
  const {fid,candidate,sourceRevision,candidateRevision,activeRevision,preferred,currentGrossSf,allowedFarAreaSf}=request;
  if(!candidateRevision||candidateRevision===sourceRevision||candidateRevision!==activeRevision||candidate.id!==candidateRevision)
    return {available:false,reason:'Fit-backed option does not match the active separate revision.'};
  const report=rankApartmentRecovery(preferred,currentGrossSf,allowedFarAreaSf,[candidate])[0]!;
  if(!report.viable){
    return {available:false,reason:[...report.problems,...report.pending].join(' · ')||'Fit-backed evidence is incomplete.'};
  }
  const plan=financialsPlan({kind:'mf',units:Object.values(candidate.mix).reduce((a,b)=>a+b,0),
    gsf:candidate.grossSf,stories:candidate.core.storiesAboveGrade,stalls:candidate.reachableStalls});
  if(!plan)return {available:false,reason:'Fit-backed pricing quantities are unavailable.'};
  return fetchPlanFinancials(fid,{...plan, plan_revision:candidateRevision},options,fetcher);
}

/** One residual land solve (fn_plan_land_residual): the land price at which the plan meets the proforma's target. */
export interface LandResidual {
  solved?: boolean;
  /** false: even with free land the plan misses the target; `shortfall` says by how much */
  supported?: boolean;
  land_price?: number;
  value_to_cost?: number;
  value_to_cost_at_zero_land?: number;
  shortfall?: number;
  exit_cap?: number;
  reason?: string;
}
/** Supported land price, downside land value and the parcel's last recorded sale (fn_plan_land_value_app). */
export type PlanLandValue =
  | { available: true; target_value_to_cost?: number; basis?: string; land_in_proforma?: number; supported?: LandResidual; downside?: LandResidual; last_sale?: { price: number; date?: string; valid?: string } }
  | { available: false; reason: string };

/** The land values for the plan, priced under the same options as its proforma. Open to every visitor. */
export async function fetchPlanLandValue(ogcFid: number, plan: Record<string, unknown>, opt: FinancialsOptions = {}, basis?: HousePricingBasis, signal?: AbortSignal): Promise<PlanLandValue> {
  const { house_inventory, ...rpcPlan } = enginePlan(plan);
  if (house_inventory && !basis) return { available: false, reason: 'Price the design before calculating residual land value.' };
  // the same mix the pro forma was priced on, so the land solve reads the same sale prices
  const mix = basis ? homeMix(basis, basis.allowanceHomeSf) : null;
  return withRpcDeadline(requestSignal => pricingRpc<PlanLandValue>('fn_plan_land_value_app', ogcFid,
    basis ? { ...rpcPlan, home_sf: basis.homeSf, ...(mix ? { home_mix: mix } : {}) } : rpcPlan,
    basis ? { ...opt, home_sf: basis.homeSf } : opt, requestSignal),
  PRICING_TIMEOUT_MS, 'The land value service did not respond in 24 seconds. Retry pricing for this plan.', signal);
}

/** A land solve in words: the price, $0 with the shortfall when the plan cannot carry land, or a dash. */
export function landText(r: LandResidual | null | undefined): { value: string; note: string | null } {
  if (!r || r.land_price == null) return { value: '—', note: null };
  if (r.supported === false) return { value: '$0', note: r.shortfall != null ? `short ${usd(r.shortfall, true)} even with free land` : 'the plan cannot carry land at the target' };
  return { value: usd(r.land_price, true), note: null };
}

/** Why the engine has no proforma, in words. */
export function financialsReasonText(reason: string): string {
  if (reason === 'sign_in_required') return 'The proforma needs a session.';
  if (reason === 'plan_required') return 'There is no plan on the sheet to price.';
  if (/missing cost inputs/.test(reason)) return `No cost basis for this product here: ${reason.replace(/^missing cost inputs: /, 'missing ')}.`;
  if (/no assumptions for product/.test(reason)) return `No assumptions for this product in this jurisdiction (${reason}).`;
  if (/no building area/.test(reason)) return 'The plan carries no building area to price.';
  return reason;
}

/** A flag as a reader takes it: what kind of statement it is, and the statement. */
export function readFlag(flag: string): { kind: 'proxy' | 'caveat' | 'market' | 'basis' | 'gap'; text: string } {
  if (flag.startsWith('proxy:')) return { kind: 'proxy', text: `Chosen value (proxy): ${flag.slice(6)}` };
  if (flag.startsWith('caveat:')) return { kind: 'caveat', text: flag.slice(7) };
  if (flag.startsWith('market_figure_used:')) return { kind: 'market', text: `Market figure: ${flag.slice(19).trim()}` };
  if (/^(rents_from|expenses_from|land_is|pricing_confidence|capacity_flow)/.test(flag)) return { kind: 'basis', text: flag.replace(/_/g, ' ') };
  return { kind: 'gap', text: flag.replace(/_/g, ' ') };
}

export const usd = (v: number | null | undefined, compact = false) => {
  if (v == null || !Number.isFinite(v)) return '—';
  const a = Math.abs(v), s = v < 0 ? '−' : '';
  if (compact && a >= 1e6) return `${s}$${(a / 1e6).toFixed(a >= 1e8 ? 0 : 1)}M`;
  if (compact && a >= 1e3) return `${s}$${Math.round(a / 1e3)}K`;
  return `${s}$${Math.round(a).toLocaleString()}`;
};
export const pct = (v: number | null | undefined, digits = 1) => (v == null || !Number.isFinite(v) ? '—' : `${v < 0 ? '−' : ''}${Math.abs(v * 100).toFixed(digits)}%`);

/** One generated alternative and its proforma (fn_plan_optimize, plan_optimize_v2). */
export interface PlanAlternative {
  alt: string; product?: string; generator?: string; units?: number; units_drawn?: number; gsf?: number; stories?: number; stalls?: number;
  binding?: string; available: boolean; reason?: string; total_cost?: number; cost_per_unit?: number; stabilized_noi?: number;
  yield_on_cost?: number; profit?: number; margin_on_cost?: number; irr?: number; equity_multiple?: number; ms?: number; basis_flags?: string[];
}
export interface PlanFrontier {
  available: boolean; reason?: string; run_id?: string; objective?: string; version?: string;
  alternatives_tried?: number; alternatives_priced?: number;
  most_homes?: PlanAlternative; best_return?: PlanAlternative; same_plan?: boolean;
  frontier?: PlanAlternative[]; trade_offs?: Array<{ from: string; to: string; homes_given_up: number; [gained: string]: number | string }>;
  alternatives?: PlanAlternative[]; for_sale?: PlanAlternative[]; for_sale_note?: string; basis?: string;
}

/** What each alternative is, in words. */
export const ALTERNATIVE_LABEL: Record<string, string> = {
  mf_garden: 'Garden apartments',
  mf_garden_fewer_stories: 'Garden apartments, one story fewer',
  mf_seed: 'Apartments (seed engine)',
  mf_podium: 'Podium apartments (structured parking)',
  mf_wrap: 'Wrap apartments (garage inside)',
  townhomes: 'Townhomes for sale',
  single_family: 'Single-family homes for sale',
};

/**
 * The plan types the parcel allows, each generated fresh and priced, and the frontier between most homes and best
 * yield on cost (joint optimization, 2026-11-30). It takes about half a minute, so it runs through engine-long. Open to
 * every visitor, as the proforma is (owner, 2026-12-01).
 */
export async function fetchPlanFrontier(ogcFid: number, opt: { hold_years?: number } = {}): Promise<PlanFrontier> {
  if (!supabase) return { available: false, reason: 'the plan service is not configured' };
  const { engineLong } = await import('./engineLong');
  const r = await engineLong<PlanFrontier>('fn_plan_optimize', { p_ogc_fid: ogcFid, p_opt: { objective: 'yield_on_cost', ...(opt.hold_years ? { hold_years: opt.hold_years } : {}) } });
  if (r.error) return { available: false, reason: r.error.message === 'sign_in_required' ? FINANCIALS_NO_SESSION : r.error.message };
  return r.data ?? { available: false, reason: 'the engine returned nothing' };
}
