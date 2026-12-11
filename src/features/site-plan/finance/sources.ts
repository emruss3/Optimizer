/**
 * The database rows behind every Financials input (fn_proforma_sources_app, finance v5, 2026-12-01): the assumption
 * registry (cost.assumption, resolved through the cost library v_uw_input), market statistics, tax rates, the staffing
 * and ancillary-income library, metro rents and the rent comps around the parcel. Open to every visitor.
 */
import { publicPlannerDb } from '../../../lib/publicPlannerDb';
import { withRpcDeadline } from '../../../lib/rpcRetry';
import { shareCall } from '../../../lib/shareCall';

export interface AssumptionRow {
  product: string; key: string; value: number | null; unit?: string | null; proxy?: boolean | null;
  note?: string | null; caveat?: string | null; input_id?: string | null;
  input?: { label?: string; basis?: string; as_of?: string; n?: number; low?: number | null; high?: number | null } | null;
}
export interface MarketStat { market: string; stat: string; value: number; unit?: string | null; as_of?: string | null; source?: string | null; note?: string | null }
export interface MarketRent { market: string; area: string; unit_type: string; rent_month: number; net_sf?: number | null; source?: string | null; source_url?: string | null; as_of?: string | null }
export interface TaxRate { jurisdiction: string; district: string; tax_year: number; rate_per_100: number; ratio_commercial: number; ratio_residential: number; evidence?: string | null; source_url?: string | null }
export interface StaffLine { set_id: string; position: string; fte_per_100_units: number; min_fte: number; hourly: number; burden: number; source?: string | null }
export interface IncomeLine { set_id: string; line: string; grp: string; kind: string; amount?: number | null; share?: number | null; mult?: number | null; by_bed?: unknown; basis?: string | null; source?: string | null }
export interface CompUnit { unit_type: string; units?: number | null; rent_month?: number | null; net_sf?: number | null }
export interface RentComp {
  comp_id: number; property: string; submarket?: string | null; address?: string | null; units?: number | null; year_built?: number | null;
  occupancy?: number | null; status?: string | null; source?: string | null; as_of?: string | null; lat?: number | null; lon?: number | null;
  dist_mi?: number | null; unit_rows?: CompUnit[] | null;
}
export interface ParcelFacts {
  ogc_fid: number; lat?: number | null; lon?: number | null; address?: string | null; zoning?: string | null; taxdist?: string | null; county?: string | null;
  landval?: number | null; parval?: number | null; saleprice?: number | null; saledate?: string | null; validsale?: string | null; deeded_acres?: number | null; gisacre?: number | null;
}
export interface ProformaSources {
  version?: string;
  assumption_set?: string;
  parcel?: ParcelFacts | null;
  assumptions: AssumptionRow[];
  uw_inputs?: Array<{ input_id: string; label: string; unit: string; value: number; basis?: string; as_of?: string; n?: number }>;
  market: MarketStat[];
  market_rent: MarketRent[];
  tax: TaxRate[];
  staffing: StaffLine[];
  income: IncomeLine[];
  comp_radius_mi?: number | null;
  comps: RentComp[];
}

export type SourcesState = { status: 'idle' | 'loading' } | { status: 'done'; data: ProformaSources } | { status: 'error'; error: string };

/**
 * The detailed pro forma's database inputs. The planner's header keeps the one
 * pricing call (CAP-3). These rows load when a screen that shows that model is
 * open: Financials, Overview, Documents, or the Financials dock. The impact
 * card on the plan stays on the header pricing until then (CAP-4 step 4).
 */
export function proformaSourcesWanted(where: { projectTab: string; dockOpen: boolean; dockTab: string }): boolean {
  return where.projectTab === 'financials' || where.projectTab === 'overview' || where.projectTab === 'documents'
    || (where.dockOpen && where.dockTab === 'financials');
}

export async function fetchProformaSources(ogcFid: number): Promise<ProformaSources> {
  const client = publicPlannerDb;
  if (!client) throw new Error('the database is not configured');
  return shareCall(`fn_proforma_sources_app:${ogcFid}`, async () => {
    const { data, error } = await withRpcDeadline(async signal => {
      const response = await client.rpc('fn_proforma_sources_app', { p_ogc_fid: ogcFid }).abortSignal(signal);
      return { data: response.data as Partial<ProformaSources> | null, error: response.error };
    }, 24_000, 'the underwriting sources did not respond in 24 seconds');
    if (error) throw new Error(String(error.message ?? error));
    const d = data ?? {};
    return {
      ...d,
      assumptions: (d.assumptions ?? []).map(a => ({ ...a, value: a.value == null ? null : Number(a.value) })),
      market: (d.market ?? []).map(m => ({ ...m, value: Number(m.value) })),
      market_rent: (d.market_rent ?? []).map(r => ({ ...r, rent_month: Number(r.rent_month), net_sf: r.net_sf == null ? null : Number(r.net_sf) })),
      tax: (d.tax ?? []).map(t => ({ ...t, rate_per_100: Number(t.rate_per_100), ratio_commercial: Number(t.ratio_commercial), ratio_residential: Number(t.ratio_residential) })),
      staffing: (d.staffing ?? []).map(s => ({ ...s, fte_per_100_units: Number(s.fte_per_100_units), min_fte: Number(s.min_fte), hourly: Number(s.hourly), burden: Number(s.burden) })),
      income: d.income ?? [],
      comps: (d.comps ?? []).map(c => ({ ...c, dist_mi: c.dist_mi == null ? null : Number(c.dist_mi), occupancy: c.occupancy == null ? null : Number(c.occupancy) })),
    };
  });
}
