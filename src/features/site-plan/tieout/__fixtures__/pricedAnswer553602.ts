import type { FinancialsResult } from '../../api/planFinancials';

/**
 * The pricing engine's answer for 1023 21st Ave N (fid 553602), for the pricing request this fixture's plan sends
 * (`financialsPlan(sheet)`, replayed by ./replay): recorded 2026-12-11 from the live site's browser path
 * (PostgREST `fn_plan_financials_app` as anon) after release proforma_garage_delux_2026-12-11 switched the garage lines
 * on. The plan draws 310 homes and the pro forma finances 349 (MAX-2), mix 70 / 210 / 66 / 3 (docs/audit/2026-12-10/
 * tieout.md). The budget and the garage flags are as returned; the operating and return blocks were not kept.
 * The same request with the garage lines off (one transaction, owner channel): hard cost 77,689,159, budget lines
 * 123,785,774, total uses 130,419,592. With them on: 85,543,864, 133,444,877 and 140,299,393 (below).
 */
export const PRICED_553602: FinancialsResult = {
  available: true,
  product: 'mf_podium',
  units: 349,
  unit_program: {
    units: 349,
    by_type: [
      { unit_type: 'studio', units: 70 },
      { unit_type: '1br', units: 210 },
      { unit_type: '2br', units: 66 },
      { unit_type: '3br', units: 3 },
    ],
  },
  uses: {
    land: 27253000, building: 75351074, per_unit: 402004, sitework: 10192788, city_fees: 1265220, soft_costs: 8353878,
    total_uses: 140299393, developer_fee: 3852991, financing_fee: 761283, interest_reserve: 12233216, operating_deficit: 1035943,
    interest_paid_from_operations: 18982287,
  },
  budget: [
    { line: 'Building hard cost (vertical; sitework priced separately)', qty: 306033, qty_unit: 'GSF', rate: 241.93, amount: 74037505, input: 'hard_cost_psf x vertical_share' },
    { line: 'Asphalt paving', qty: 15.4, qty_unit: 'ton', rate: 119.79, amount: 1849, input: 'site:asphalt_ton' },
    { line: 'Stone base', qty: 39.5, qty_unit: 'ton', rate: 29.18, amount: 1153, input: 'site:base_ton' },
    { line: 'Curb and gutter', qty: 2.5, qty_unit: 'CY', rate: 724.75, amount: 1776, input: 'site:curb_cy' },
    { line: 'Sidewalk', qty: 30453, qty_unit: 'SF', rate: 15.14, amount: 461058, input: 'site:sidewalk_sf' },
    { line: 'Water main', qty: 32, qty_unit: 'LF', rate: 160.94, amount: 5150, input: 'site:water_main_lf' },
    { line: 'Sewer main', qty: 16, qty_unit: 'LF', rate: 125, amount: 2000, input: 'site:sewer_main_lf' },
    { line: 'Storm pipe', qty: 837, qty_unit: 'LF', rate: 139.12, amount: 116443, input: 'site:storm_pipe_lf' },
    { line: 'Storm inlets', qty: 9, qty_unit: 'each', rate: 5696.48, amount: 51268, input: 'site:catch_basin_ea' },
    { line: 'Street light poles', qty: 11, qty_unit: 'each', rate: 2874.64, amount: 31621, input: 'site:light_pole_ea' },
    { line: 'Street light foundations', qty: 11, qty_unit: 'each', rate: 1800, amount: 19800, input: 'site:light_found_ea' },
    { line: 'Street light luminaires', qty: 11, qty_unit: 'each', rate: 905.77, amount: 9963, input: 'site:luminaire_ea' },
    { line: 'Sod (planted area)', qty: 1680, qty_unit: 'SY', rate: 6.43, amount: 10802, input: 'site:sod_sy' },
    { line: 'Silt fence (erosion control)', qty: 1458, qty_unit: 'LF', rate: 5.29, amount: 7713, input: 'site:silt_fence_lf' },
    { line: 'Landscaping and irrigation (allowance)', qty: 310, qty_unit: 'dwelling', rate: 1483, amount: 459730, input: 'site:landscape_unit' },
    { line: 'Fencing (allowance)', qty: 310, qty_unit: 'dwelling', rate: 1277, amount: 395870, input: 'site:fence_unit' },
    { line: 'Pool and equipment (allowance)', qty: 1, qty_unit: 'each', rate: 226295, amount: 226295, input: 'site:pool_ea' },
    { line: 'Bioretention, water quality (allowance)', qty: 400, qty_unit: 'CY media', rate: 272.06, amount: 108824, input: 'site:biopond_media_cy' },
    { line: 'Earthwork excavation (cut, surplus loaded for export)', qty: 24212, qty_unit: 'CY', rate: 32.25, amount: 780837, input: 'site:excavation_cy' },
    { line: 'Export surplus (haul off, 23,023 CY)', qty: 1919, qty_unit: 'load', rate: 500, amount: 959500, input: 'site:haul_off_load' },
    { line: 'Structured parking, level P1, above grade (157 stalls)', qty: 74797, qty_unit: 'SF garage', rate: 95.63, amount: 7152837, input: 'garage_above_psf' },
    { line: 'Structured parking, level B1, below grade (196 stalls)', qty: 74797, qty_unit: 'SF garage', rate: 106.5, amount: 7965881, input: 'garage_below_psf' },
    { line: 'Garage inside the building rate, taken out (each garage level is priced by its area)', qty: 306033, qty_unit: 'GSF', rate: -45.11, amount: -13805149, input: 'garage_in_building_rate' },
    { line: 'Earthwork excavation (basement: 1 garage level(s) below grade, 74,797 SF; rock, shoring and haul-off included)', qty: 27703, qty_unit: 'CY', rate: 236.12, amount: 6541136, input: 'site:excavation_cy' },
    { line: 'Developer fee', qty: 85543864, qty_unit: '$ hard cost', rate: 0.045, amount: 3852991, input: 'dev_fee_pct' },
    { line: 'Soft costs and design', qty: 85543864, qty_unit: '$ hard cost', rate: 0.0977, amount: 8353878, input: 'soft_pct' },
    { line: 'Financing', qty: 85543864, qty_unit: '$ hard cost', rate: 0.0839, amount: 7175926, input: 'financing_pct' },
    { line: 'Water capacity fee', qty: 267, qty_unit: 'units of flow', rate: 1375, amount: 367125, input: 'fee:mws_water_capacity' },
    { line: 'Sewer capacity fee', qty: 267, qty_unit: 'units of flow', rate: 2300, amount: 614100, input: 'fee:mws_sewer_capacity' },
    { line: 'Water tap', qty: 1, qty_unit: 'project', rate: 7500, amount: 7500, input: 'fee:mws_water_tap_mf' },
    { line: 'Sewer connection', qty: 1, qty_unit: 'project', rate: 360, amount: 360, input: 'fee:mws_sewer_conn_mf' },
    { line: 'Building permit', qty: 1, qty_unit: 'permit', rate: 239599.6, amount: 239600, input: 'fee:codes_com_permit' },
    { line: 'Zoning examination', qty: 1, qty_unit: 'permit', rate: 25, amount: 25, input: 'fee:codes_zoning_exam' },
    { line: 'Plan review', qty: 1, qty_unit: 'permit', rate: 7819.9, amount: 7820, input: 'fee:codes_plan_review' },
    { line: 'Water and sewer availability study', qty: 1, qty_unit: 'project', rate: 800, amount: 800, input: 'fee:mws_availability_study' },
    { line: 'Grading permit', qty: 123010, qty_unit: 'disturbed_sf', rate: 0.0285, amount: 3500, input: 'fee:mws_grading_permit' },
    { line: 'Codes technology fee', qty: 239599.6, qty_unit: '$ of fee', rate: 0.1, amount: 23960, input: 'fee:codes_tech_fee' },
    { line: 'Metro Water technology fee', qty: 4300, qty_unit: '$ of fee', rate: 0.1, amount: 430, input: 'fee:mws_tech_fee' },
    { line: 'Land', input: 'recorded land sales', amount: 27253000 },
  ],
  flags: [
    'mf_sitework_from_plan: building at 87.3% of the all-in GC rate, site from the plan quantities',
    'structured_parking_out_of_building_rate: 306033 GSF x 45.11 per GSF of garage taken out of the podium rate; the garage is priced by level',
    'structured_parking: 1 level(s) above grade (74797 SF, 157 stalls), 1 below (74797 SF, 196 stalls); the building rate carries the first 0',
    'basement_excavation_from_garage_levels: 27703 CY at 236.12 per CY (DELUX WeHo actual: garage excavation with rock and haul-off, and shoring); dewatering and wall waterproofing not priced',
  ],
};
