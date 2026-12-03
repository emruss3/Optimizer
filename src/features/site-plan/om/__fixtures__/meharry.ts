/**
 * 1710 Meharry Blvd, as production priced it on 2026-12-02: the figures the LP deck printed for a 35-unit garden
 * multifamily plan on 1.77 acres under RM20. Trimmed to the fields the deck reads; values unchanged. The split of the
 * fee total between city fees and the loan fee is not printed by the deck and is set here so the total holds.
 *
 * The market rows are the Nashville rows of the Vantage Way fixture (same metro, about two miles away): the deck did
 * not print the Meharry comp set, so this one stands in for layout tests only. The storey, parking and building
 * counts in the program are likewise stand-ins for layout: the deck did not print them.
 */
import type { FinancialsResult } from '../../api/planFinancials';
import type { ProformaSources } from '../../finance/sources';
import { VANTAGE_SOURCES } from '../../finance/__fixtures__/vantage';
import type { OmDeckInput } from '../deckModel';

export const MEHARRY_FIN: FinancialsResult = {
  available: true, version: 'fin_v3', model: 'mf_garden', product: 'mf_garden', units: 35, months: 96,
  uses: {
    land: 1_575_000, building: 5_665_625, soft_costs: 555_196, city_fees: 125_336, developer_fee: 256_069,
    financing_fee: 52_952, interest_reserve: 306_288, operating_deficit: 92_869, total_uses: 8_648_929, per_unit: 247_112,
  },
  sources: { equity: 3_353_742, senior_debt_peak: 5_295_187, debt_share_of_cost: 0.612, all_in_rate: 0.0698 },
  revenue: { stabilized_noi: 585_366, exit_noi: 691_515, sale_value: 12_573_005, hold_years: 5, lease_up_months: 2 },
  returns: { profit: 3_987_049, irr_annual: 0.156, equity_multiple: 2.19 },
  yield_and_coverage: { stabilized_yield_on_cost: 0.0677, value_to_cost: 1.45 },
  waterfall: { lp: { equity: 3_018_368, irr_annual: 0.142, equity_multiple: 2.04 }, gp_promote: 507_655 },
  by_year: [
    { year: 1, costs: 4_661_133, revenue: 0, equity_cash_flow: -3_353_742 },
    { year: 2, costs: 3_312_590, revenue: 0, equity_cash_flow: 0 },
    { year: 3, costs: 368_919, revenue: 439_025, equity_cash_flow: 1_722_875 },
    { year: 4, costs: 0, revenue: 603_619, equity_cash_flow: 32_693 },
    { year: 5, costs: 0, revenue: 624_116, equity_cash_flow: 53_190 },
    { year: 6, costs: 0, revenue: 645_270, equity_cash_flow: 74_344 },
    { year: 7, costs: 0, revenue: 667_102, equity_cash_flow: 96_177 },
    { year: 8, costs: 0, revenue: 12_377_288, equity_cash_flow: 5_361_512 },
  ],
  scenarios: [
    { case: 'Bear', exit_cap: 0.0675, sale_value: 10_244_670, value_per_unit: 292_705, irr_annual: 0.086, equity_multiple: 1.51 },
    { case: 'Base', exit_cap: 0.055, sale_value: 12_573_005, value_per_unit: 359_229, irr_annual: 0.156, equity_multiple: 2.19 },
    { case: 'Bull', exit_cap: 0.05, sale_value: 13_830_305, value_per_unit: 395_152, irr_annual: 0.184, equity_multiple: 2.56 },
  ],
  unit_program: {
    units: 35, n_comps: 8,
    by_type: [
      { unit_type: 'studio', units: 5, share: 0.14, net_sf: 524, rent_month: 1602 },
      { unit_type: '1br', units: 21, share: 0.6, net_sf: 695, rent_month: 2032 },
      { unit_type: '2br', units: 8, share: 0.23, net_sf: 1097, rent_month: 3107 },
      { unit_type: '3br', units: 1, share: 0.03, net_sf: 1501, rent_month: 4905 },
    ],
  },
  operations: { egi: 981_782, total_expenses: 396_415, noi: 585_366, noi_margin: 0.596 },
  budget: [
    { line: 'Hard cost (GC contract, all in)', qty: 32_375, qty_unit: 'GSF', rate: 175, amount: 5_665_625 },
    { line: 'Retaining wall (CIP construction)', qty: 230.5, qty_unit: 'SF face', rate: 85, amount: 19_593 },
    { line: 'Developer fee', qty: 5_685_218, qty_unit: '$ hard cost', rate: 0.045, amount: 256_069 },
    { line: 'Soft costs and design', qty: 5_685_218, qty_unit: '$ hard cost', rate: 0.0977, amount: 555_196 },
    { line: 'Financing', qty: 5_685_218, qty_unit: '$ hard cost', rate: 0.0839, amount: 476_910 },
    { line: 'Water capacity fee', qty: 27, qty_unit: 'units of flow', rate: 1375, amount: 37_125 },
    { line: 'Sewer capacity fee', qty: 27, qty_unit: 'units of flow', rate: 2300, amount: 62_100 },
    { line: 'Water tap', qty: 1, qty_unit: 'project', rate: 7500, amount: 7_500 },
    { line: 'Sewer connection', qty: 1, qty_unit: 'project', rate: 360, amount: 360 },
    { line: 'Building permit', qty: 1, qty_unit: 'permit', rate: 16_796, amount: 16_796 },
    { line: 'Zoning examination', qty: 1, qty_unit: 'permit', rate: 25, amount: 25 },
    { line: 'Plan review', qty: 1, qty_unit: 'permit', rate: 2_230, amount: 2_230 },
    { line: 'Land', amount: 1_575_000 },
  ],
  options: { hold_years: 5 },
  flags: [
    'proxy: soft_pct',
    'proxy: soft_pct - High side: stick over podium on a tight site, bought at the peak of construction pricing',
    'proxy: efficiency',
    'proxy: dev_fee_pct',
    'proxy: dev_fee_pct - High side: stick over podium on a tight site, bought at the peak of construction pricing',
    'rents_from_rent_comps: 8 properties, unit-weighted asking rents as of 2026-03-04. Within 3 miles of the parcel. Untrended',
    'fees_not_modeled: trade_permits, electric_utility, impact_fees, local_taxes',
  ],
};

export const MEHARRY_SOURCES: ProformaSources = {
  ...VANTAGE_SOURCES,
  parcel: { ogc_fid: 0, lat: 36.1665, lon: -86.8062, address: '1710 MEHARRY BLVD', zoning: 'RM20', gisacre: 1.77 },
};

export const MEHARRY_INPUT: OmDeckInput = {
  audience: 'lp',
  address: '1710 MEHARRY BLVD',
  schemeName: 'Proposed layout',
  revision: 'meharry',
  zoning: 'RM20',
  acres: 1.77,
  marketLabel: 'Nashville, TN',
  financials: MEHARRY_FIN,
  sources: MEHARRY_SOURCES,
  program: { units: 35, gsf: 32_375, stories: 3, stalls: 42, buildings: 2 },
  openDiligence: ['Zoning context', 'Terrain & grading'],
};
