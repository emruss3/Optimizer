import type { FinancialsResult } from '../../api/planFinancials';
import type { ProformaSources } from '../sources';

// 2700 W Heiman St (R6, 148 lots): fn_plan_financials_app and the registry rows fn_proforma_sources_app returns, 2026-12-01
export const HEIMAN_FIN = {
  available: true, units: 148, model: 'residential for-sale development',
  uses: { land: 879900, sitework: 5786413, vertical: 61617121, city_fees: 1055044, soft_costs: 6582365, total_uses: 76452289 },
  revenue: { gross_sales: 93602304, net_proceeds_and_income: 87986166 },
  budget: [{ line: 'Sitework', qty: 148, amount: 5786413 }, { line: 'Vertical construction', qty: 325008, rate: 175.93, amount: 57177121 }, { line: 'GC fee', qty: 148, rate: 30000, amount: 4440000 }],
  flags: ['home_size_from_local_homes: median finished area of 121 detached single-family homes built 2021-2023 within 1 mile (public assessor building records)', 'sitework_priced_per_lot_not_from_takeoff', 'price_from_new_home_sales: 50 recorded new-home sales within 1 miles, latest 2024-12-30. Untrended'],
} as unknown as FinancialsResult;
const A = (product: string, key: string, value: number, note = 'registry', proxy = true) => ({ product, key, value, note, proxy });
export const HEIMAN_SRC: ProformaSources = {
  assumptions: [A('fin_res', 'build_months', 7), A('fin_res', 'site_months', 12), A('fin_res', 'starts_per_month', 4, 'The Lanes delivery pace as stated by the owner to Metro Water, August 2025', false),
    A('fin_res', 'sale_lag_months', 1), A('fin_res', 'selling_cost_pct', 0.06), A('fin_res', 'loan_ltc', 0.7), A('fin_res', 'sofr', 0.0398), A('fin_res', 'loan_spread', 0.035),
    A('fin_res', 'loan_fee_pct', 0.01), A('fin_res', 'gp_coinvest_pct', 0.1), A('fin_res', 'pref_rate', 0.08), A('fin_res', 'tier2_hurdle_irr', 0.15), A('fin_res', 'tier2_lp_share', 0.8),
    A('fin_res', 'tier3_lp_share', 0.7), A('fin_mf', 'closing_pct', 0.0037), A('sfd', 'vertical_psf', 175.93), A('sfd', 'gc_fee_per_home', 30000), A('sfd', 'soft_pct', 0.0977)],
  market: [], market_rent: [], tax: [], staffing: [], income: [], comps: [],
};
