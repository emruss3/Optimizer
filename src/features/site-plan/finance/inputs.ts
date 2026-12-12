import { rentalCostLedger, type CostLine } from './costLedger';
/**
 * Where each Financials input comes from (finance v5, 2026-12-01). Every model input is built from a database row,
 * the plan, or the engine's proforma for the plan, and keeps that source: the table and key, the note and caveat
 * written with it, its date, and whether it is a chosen figure (proxy) rather than a measured one. A user's edit
 * overrides the value for that case only and can be reset to the source.
 */
import { apartmentPriceEvidence } from '../api/apartmentReconciliation';
import type { FinancialsResult } from '../api/planFinancials';
import { mfCountLimitNote, parseMfCountLimits } from '../api/countLimits';
import type { ProformaSources, AssumptionRow, RentComp } from './sources';
import type { LandTerms } from './supportedLand';
import { activeBudgetLines, budgetRates, type BudgetEdits } from './budgetEdits';
import { rentalCaseIssue, residualLand, UNIT_TYPES, type ModelKey, type ModelValues, type Program, type UnitType } from './devModel';

export type SourceKind = 'Database' | 'Plan' | 'Market data' | 'Engine' | 'Rent comps';
export interface Source {
  kind: SourceKind;
  /** where it lives, e.g. "cost.assumption · fin_mf.exit_cap" */
  ref: string;
  /** the basis in words */
  text: string;
  asOf?: string | null;
  caveat?: string | null;
  /** a chosen figure, not measured */
  proxy?: boolean;
  /** other sourced values the user can switch to */
  alternatives?: Array<{ label: string; value: number; ref: string }>;
}
export type InputUnit = 'usd' | 'usd_month' | 'usd_unit_yr' | 'pct' | 'psf' | 'months' | 'years' | 'units_month' | 'multiple' | 'per100';
export type InputGroup = 'Revenue' | 'Budget' | 'Operating' | 'Financing' | 'Exit' | 'Waterfall';
export interface InputSpec { key: ModelKey; label: string; group: InputGroup; unit: InputUnit; value: number; source: Source }
/** a sourced input the workbook's scenario and lender tabs use that the monthly model does not (exit cap spreads, the permanent loan, lender tests) */
export interface WorkbookSpec { key: string; label: string; group: InputGroup; unit: InputUnit | 'ratio'; value: number; source: Source }

export interface CompRecommendation { unitType: UnitType; rent: number | null; n: number; properties: string[] }
export interface FinanceBasis {
  program: Program;
  programNote: string;
  planStudyNote?: string;
  inputs: Record<ModelKey, InputSpec>;
  feeLines: CostLine[];
  costLedger: ReturnType<typeof rentalCostLedger>;
  comps: RentComp[];
  compRadius: number;
  recommendations: CompRecommendation[];
  sources: ProformaSources;
  cases: Record<CaseName, Partial<ModelValues>>;
  /** inputs only the workbook uses, each from the registry */
  workbook: WorkbookSpec[];
  flags: string[];
}
export const CASES = ['Base case', 'Downside', 'Upside'] as const;
export type CaseName = (typeof CASES)[number];

/** The comparison table and workbook carry all three cases, including the ones not selected. */
export function rentalInputIssue(cases: Record<CaseName, ModelValues>): string | null {
  for (const name of CASES) {
    const issue = rentalCaseIssue(cases[name])?.message;
    if (issue) return `${name} · ${issue}`;
  }
  return null;
}

function median(xs: number[]): number | null {
  const a = xs.filter(Number.isFinite).sort((x, y) => x - y);
  if (!a.length) return null;
  const mid = (a.length - 1) / 2;
  return (a[Math.floor(mid)]! + a[Math.ceil(mid)]!) / 2;
}

/** The median asking rent of the comps within the radius, by unit type (no concession data is loaded, so asking = effective) */
export function compRecommendations(comps: RentComp[], radius: number, excluded: ReadonlySet<number> = new Set()): CompRecommendation[] {
  const near = comps.filter(c => (c.dist_mi ?? Infinity) <= radius && !excluded.has(c.comp_id));
  return UNIT_TYPES.map(t => {
    const rows = near.map(c => ({ c, u: (c.unit_rows ?? []).find(u => u.unit_type === t) })).filter(x => x.u && (x.u.rent_month ?? 0) > 0);
    return { unitType: t, rent: median(rows.map(x => Number(x.u!.rent_month))), n: rows.length, properties: rows.map(x => x.c.property) };
  });
}

export function buildBasis(i: { fin: FinancialsResult; src: ProformaSources; drawnUnits?: number | null; gsf?: number | null; stories?: number | null; stalls?: number | null; siteAcres?: number | null; fittedMix?: Record<string,number> | undefined; plateNote?: string | null | undefined;
  /** the page's own line on what limits the homes (overviewLimits apartmentMaxima): where it is given, the units note
   *  says what the header says, not the unit program's narrower reading (a multifamily plan is parked, 2026-12-11) */
  limitLine?: string | null | undefined }): FinanceBasis {
  const { fin, src } = i;
  const costLedger = rentalCostLedger(fin);
  const { hardLine, hardRate, feeLines, sitework, cityFees, garageLines, garage } = costLedger;
  // the garage levels ride on the building line (costLedger): its source says so, level by level. The building line is
  // the engine's with the garage DELUX's rate carries taken out (foldBudgetCredits), so nothing listed is negative.
  const dollars = (n: number) => `${n < 0 ? '-' : ''}$${Math.round(Math.abs(n)).toLocaleString('en-US')}`;
  const garageText = garageLines.length
    ? ` · plus structured parking priced by level, ${dollars(garage)}: ${garageLines.map(l => `${l.line} ${dollars(l.amount)}`).join('; ')}`
    : '';
  const buildingText = hardLine
    ? `${hardLine.line}${hardLine.qty && hardLine.qty > 0 ? `, ${dollars(hardLine.amount)} (${Math.round(hardLine.qty).toLocaleString('en-US')} GSF at $${(hardLine.amount / hardLine.qty).toFixed(2)})` : ''}${hardLine.note ? `. ${hardLine.note}` : ''}`
    : '';
  const flags = [...(fin.flags ?? []), ...costLedger.issues.map(issue => `caveat: budget · ${issue}`)];
  const A = (product: string, key: string): AssumptionRow | undefined => src.assumptions.find(a => a.product === product && a.key === key);
  const fromA = (product: string, key: string): Source => {
    const a = A(product, key);
    return {
      kind: 'Database', ref: `cost.assumption · ${product}.${key}${a?.input_id ? ` → ${a.input_id}` : ''}`,
      text: a?.input ? `${a.input.label ?? key}${a.input.basis ? ` · ${a.input.basis}` : ''}${a.note ? ` · ${a.note}` : ''}` : (a?.note ?? 'Assumption registry'),
      asOf: a?.input?.as_of ?? null, caveat: a?.caveat ?? null, proxy: !!a?.proxy,
    };
  };
  const val = (product: string, key: string, fallback: number) => { const v = A(product, key)?.value; return v == null || !Number.isFinite(v) ? fallback : v; };
  const stat = (s: string) => src.market.find(m => m.stat === s);
  const statSource = (s: string): Source | null => { const m = stat(s); return m ? { kind: 'Market data', ref: `cost.market_stat · ${m.market}.${m.stat}`, text: m.source ?? m.stat, asOf: m.as_of ?? null } : null; };
  const marketUsed = (key: string) => flags.some(f => f.startsWith(`market_figure_used: ${key}`));

  // the program the proforma financed: the engine sizes the unit mix to the building area from the local comps
  const byType = new Map((fin.unit_program?.by_type ?? []).map(b => [b.unit_type as UnitType, b]));
  const metro = (t: UnitType) => src.market_rent.find(r => r.area === 'metro' && r.unit_type === t);
  // Keep the same sized case and use actual fitted unit types when the
  // pricing engine accepted the full test-fit count. Never override a lower
  // engine cap or its priced fees with a larger client-side program.
  const useFittedMix = !!i.fittedMix && UNIT_TYPES.reduce((n,t)=>n+(i.fittedMix?.[t]??0),0)===fin.unit_program?.units;
  const financed = fin.unit_program?.units ?? fin.units ?? null;
  const { recovered } = apartmentPriceEvidence(fin);
  const program: Program = {
    units: Object.fromEntries(UNIT_TYPES.map(t => [t, useFittedMix ? i.fittedMix?.[t] ?? 0 : recovered?.[t] ?? byType.get(t)?.units ?? 0])) as Record<UnitType, number>,
    netSf: Object.fromEntries(UNIT_TYPES.map(t => [t, byType.get(t)?.net_sf ?? metro(t)?.net_sf ?? 0])) as Record<UnitType, number>,
    gsf: i.gsf ?? hardLine?.qty ?? 0,
    stories: i.stories ?? null, stalls: i.stalls ?? null, siteAcres: i.siteAcres ?? null,
  };
  // what limits the financed count and what it costs, when the engine says (owner, 12-10)
  const limits = parseMfCountLimits(fin.unit_program?.limits);
  const limitNote = i.limitLine ?? (limits ? mfCountLimitNote(limits) : null);
  const modeled = UNIT_TYPES.reduce((sum, type) => sum + program.units[type], 0);
  const programNoteBase = useFittedMix ? `${financed} units from the selected typical-floor test fit. Rents remain based on market evidence.`
    : recovered ? `${financed} homes from the price summary. Pricing detail is incomplete. Verify area and rent for missing types.${limitNote ? ' ' + limitNote : ''}`
    : financed == null ? 'The priced apartment count is unavailable.'
    : modeled !== financed ? `The price reports ${financed} homes but the monthly model covers ${modeled}. Check the bedroom breakdown.${limitNote ? ' ' + limitNote : ''}`
    : i.drawnUnits != null && financed !== i.drawnUnits
    ? (limitNote
      ? `The plan draws ${i.drawnUnits} units; the proforma finances ${financed}. ${limitNote}`
      : `The plan draws ${i.drawnUnits} units; the proforma finances ${financed}, the mix the building area holds (${fin.unit_program?.binding ?? 'engine'}).`)
    : `${financed} units from the plan, mix sized by the engine from the local rent comps.${limitNote ? ` ${limitNote}` : ''}`;
  const planStudyNote = recovered || (financed != null && modeled !== financed)
    ? [programNoteBase, i.plateNote].filter(Boolean).join(' ') : i.plateNote;
  const programNote = `${programNoteBase}${i.plateNote ? ` ${i.plateNote}` : ''}`;

  const compFlag = flags.find(f => f.startsWith('rents_from_rent_comps:'));
  const rentSource = (t: UnitType): Source => byType.get(t)?.rent_month
    ? { kind: 'Rent comps', ref: 'cost.rent_comp · fn_plan_financials unit program', text: compFlag ? compFlag.replace(/^rents_from_rent_comps:\s*/, '') : 'Local rent comps, unit-weighted asking rents', asOf: src.comps[0]?.as_of ?? null }
    : { kind: 'Market data', ref: `cost.market_rent · metro.${t}`, text: metro(t)?.source ?? 'Metro average rent', asOf: metro(t)?.as_of ?? null, proxy: true };
  const rentValue = (t: UnitType) => byType.get(t)?.rent_month ?? metro(t)?.rent_month ?? 0;

  const hardProduct = ['mf_podium', 'mf_garden'].find(p => Math.abs((A(p, 'hard_cost_psf')?.value ?? -1) - (costLedger.grossBuildingRate ?? -2)) < 0.01) ?? 'mf_garden';
  const pctProduct = (key: string) => ['mf_podium', 'mf_garden'].find(p => { const r = (fin.budget ?? []).find(b => (key === 'soft_pct' ? /^Soft/i : /^Developer fee/i).test(b.line))?.rate; return r != null && Math.abs((A(p, key)?.value ?? -1) - r) < 0.001; }) ?? hardProduct;
  const tax = src.tax.find(t => t.district === (src.parcel?.taxdist ?? '')) ?? src.tax[0];
  const taxSource: Source = tax
    ? { kind: 'Database', ref: `cost.tax_rate · ${tax.district} ${tax.tax_year}`, text: `${tax.district} district, $${tax.rate_per_100} per $100 of assessed value${src.parcel?.taxdist === tax.district ? ' (the parcel\'s district)' : ''}. ${tax.evidence ?? ''}`.trim(), asOf: String(tax.tax_year) }
    : { kind: 'Database', ref: 'cost.tax_rate', text: 'No tax rate loaded for this jurisdiction', proxy: true };
  const payrollLine = (fin.operations?.expenses ?? []).find(e => /^Payroll/i.test(e.line));
  const landSource: Source = {
    kind: 'Engine', ref: 'Monthly development model · target value-to-cost',
    text: 'Acquisition uses the seller ask when entered, otherwise the price supported by the case target. The assessed value and last sale are reference figures.',
    proxy: true,
    alternatives: [
      ...(src.parcel?.saleprice ? [{ label: `Last recorded sale${src.parcel.saledate ? ` (${src.parcel.saledate})` : ''}`, value: src.parcel.saleprice, ref: 'public.parcels.saleprice' }] : []),
      ...(src.parcel?.landval ? [{ label: 'Assessed land value only', value: src.parcel.landval, ref: 'public.parcels.landval' }] : []),
      ...(src.parcel?.parval ? [{ label: 'Assessed total value', value: src.parcel.parval, ref: 'public.parcels.parval' }] : []),
    ],
  };

  const vacSrc = marketUsed('stabilized_occupancy') ? statSource('stabilized_occupancy') : null;
  const capSrc = marketUsed('exit_cap') ? statSource('cap_rate_avg') : null;
  const growthAlt = stat('rent_growth_yoy');

  const spec = (key: ModelKey, label: string, group: InputGroup, unit: InputUnit, value: number, source: Source): InputSpec => ({ key, label, group, unit, value, source });
  const list: InputSpec[] = [
    ...UNIT_TYPES.map(t => spec(`rent_${t}` as ModelKey, `${t === 'studio' ? 'Studio' : t.replace('br', ' bed')} monthly rent`, 'Revenue', 'usd_month', rentValue(t), rentSource(t))),
    spec('vacancy', 'Stabilized vacancy', 'Revenue', 'pct', vacSrc ? 1 - (stat('stabilized_occupancy')?.value ?? 0.95) : 1 - val('fin_mf', 'stabilized_occupancy', 0.95),
      vacSrc ? { ...vacSrc, text: `1 − stabilized occupancy · ${vacSrc.text}`, alternatives: [{ label: 'Underwriting occupancy (Delux)', value: 1 - val('fin_mf', 'stabilized_occupancy', 0.95), ref: 'cost.assumption · fin_mf.stabilized_occupancy' }] } : fromA('fin_mf', 'stabilized_occupancy')),
    spec('credit_loss_pct', 'Credit loss', 'Revenue', 'pct', val('op_mf', 'credit_loss_pct', 0.02), fromA('op_mf', 'credit_loss_pct')),
    spec('bad_debt_pct', 'Bad debt', 'Revenue', 'pct', val('op_mf', 'bad_debt_pct', 0.005), fromA('op_mf', 'bad_debt_pct')),
    spec('concession_months', 'Concessions on first leases', 'Revenue', 'months', val('fin_mf', 'concession_months', 2), fromA('fin_mf', 'concession_months')),
    spec('absorption_units_per_month', 'Absorption', 'Revenue', 'units_month', val('fin_mf', 'absorption_units_per_month', 20), fromA('fin_mf', 'absorption_units_per_month')),
    spec('other_income_per_occupied_unit', 'Other income per occupied unit', 'Revenue', 'usd_unit_yr', val('op_mf', 'other_income_per_occupied_unit', 0), fromA('op_mf', 'other_income_per_occupied_unit')),
    spec('rent_growth', 'Annual rent growth', 'Revenue', 'pct', val('fin_mf', 'rent_growth', 0.03),
      { ...fromA('fin_mf', 'rent_growth'), ...(growthAlt ? { alternatives: [{ label: `Market rent growth (${growthAlt.source ?? 'market'})`, value: growthAlt.value, ref: 'cost.market_stat · rent_growth_yoy' }] } : {}) }),
    spec('land', 'Land acquisition', 'Budget', 'usd', fin.uses?.land ?? 0, landSource),
    spec('closing_pct', 'Closing costs', 'Budget', 'pct', val('fin_mf', 'closing_pct', 0.0037), fromA('fin_mf', 'closing_pct')),
    spec('acq_fee_pct', 'Acquisition fee', 'Budget', 'pct', val('fin_mf', 'acq_fee_pct', 0.01), fromA('fin_mf', 'acq_fee_pct')),
    spec('city_fees', 'Permits, capacity and taps', 'Budget', 'usd', cityFees, { kind: 'Database', ref: 'cost.fee_schedule · fn_dev_fees', text: `${feeLines.length} Metro fee lines priced on the plan (detail on the Development Budget tab)`, caveat: flags.filter(f => /^fees_/.test(f)).join('; ') || null }),
    spec('hard_cost_psf', costLedger.basis === 'vertical + separate sitework' ? 'Vertical construction' : 'Building allowance', 'Budget', 'psf', hardRate ?? val(hardProduct, 'hard_cost_psf', 175),
      costLedger.basis === 'vertical + separate sitework' && hardLine
        ? { kind: 'Engine', ref: hardLine.input ?? 'fn_plan_financials_app · budget', text: `${buildingText}${garageText}`, proxy: hardLine.proxy ?? false }
        : garageText ? { ...fromA(hardProduct, 'hard_cost_psf'), text: `${fromA(hardProduct, 'hard_cost_psf').text}${garageText}` } : fromA(hardProduct, 'hard_cost_psf')),
    spec('sitework', 'Separate site construction', 'Budget', 'usd', sitework, {
      kind: 'Engine', ref: 'fn_plan_financials_app · construction ledger', text: costLedger.basis,
      caveat: costLedger.issues.join(' ') || null,
    }),
    spec('hard_contingency_pct', 'Hard cost contingency', 'Budget', 'pct', val('fin_mf', 'hard_contingency_pct', 0.05), fromA('fin_mf', 'hard_contingency_pct')),
    spec('soft_pct', 'Soft costs and design', 'Budget', 'pct', val(pctProduct('soft_pct'), 'soft_pct', 0.1), fromA(pctProduct('soft_pct'), 'soft_pct')),
    spec('dev_fee_pct', 'Developer fee', 'Budget', 'pct', val(pctProduct('dev_fee_pct'), 'dev_fee_pct', 0.045), fromA(pctProduct('dev_fee_pct'), 'dev_fee_pct')),
    spec('construction_months', 'Construction period', 'Budget', 'months', val('fin_mf', 'construction_months', 24), fromA('fin_mf', 'construction_months')),
    spec('utilities_per_unit', 'Utilities', 'Operating', 'usd_unit_yr', val('op_mf', 'utilities_per_unit', 0), fromA('op_mf', 'utilities_per_unit')),
    spec('repairs_per_unit', 'Repairs, maintenance and turns', 'Operating', 'usd_unit_yr', val('op_mf', 'repairs_per_unit', 0), fromA('op_mf', 'repairs_per_unit')),
    spec('contract_services_per_unit', 'Contract services', 'Operating', 'usd_unit_yr', val('op_mf', 'contract_services_per_unit', 0), fromA('op_mf', 'contract_services_per_unit')),
    spec('marketing_per_unit', 'Marketing and leasing', 'Operating', 'usd_unit_yr', val('op_mf', 'marketing_per_unit', 0), fromA('op_mf', 'marketing_per_unit')),
    spec('ga_per_unit', 'General and administrative', 'Operating', 'usd_unit_yr', val('op_mf', 'ga_per_unit', 0), fromA('op_mf', 'ga_per_unit')),
    spec('insurance_per_unit', 'Insurance', 'Operating', 'usd_unit_yr', val('op_mf', 'insurance_per_unit', 0), fromA('op_mf', 'insurance_per_unit')),
    spec('replacement_reserve_per_unit', 'Replacement reserves', 'Operating', 'usd_unit_yr', val('op_mf', 'replacement_reserve_per_unit', 0), fromA('op_mf', 'replacement_reserve_per_unit')),
    spec('payroll_per_unit', 'Payroll', 'Operating', 'usd_unit_yr', payrollLine?.per_unit ?? val('op_mf', 'payroll_per_unit', 0),
      payrollLine?.per_unit ? { kind: 'Database', ref: 'cost.mf_staffing · library_v1', text: 'Staffing table: FTE per 100 units × hourly wage × 2,080 hours, with payroll taxes, fees and bonus (detail on Operating Expenses)' } : fromA('op_mf', 'payroll_per_unit')),
    spec('mgmt_fee_pct', 'Management fee', 'Operating', 'pct', val('op_mf', 'mgmt_fee_pct', 0.03), fromA('op_mf', 'mgmt_fee_pct')),
    spec('expense_growth', 'Annual expense growth', 'Operating', 'pct', val('fin_mf', 'expense_growth', 0.03), fromA('fin_mf', 'expense_growth')),
    spec('tax_appraisal_share_of_cost', 'Assessor appraisal, share of cost', 'Operating', 'pct', val('op_mf', 'tax_appraisal_share_of_cost', 0.75), fromA('op_mf', 'tax_appraisal_share_of_cost')),
    spec('assessment_ratio', 'Assessment ratio (commercial)', 'Operating', 'pct', tax?.ratio_commercial ?? 0.4, taxSource),
    spec('tax_rate_per_100', 'Tax rate per $100 assessed', 'Operating', 'per100', tax?.rate_per_100 ?? 0, taxSource),
    spec('loan_ltc', 'Construction loan-to-cost', 'Financing', 'pct', val('fin_mf', 'loan_ltc', 0.6), fromA('fin_mf', 'loan_ltc')),
    spec('sofr', 'SOFR', 'Financing', 'pct', val('fin_mf', 'sofr', 0.04), fromA('fin_mf', 'sofr')),
    spec('loan_spread', 'Spread over SOFR', 'Financing', 'pct', val('fin_mf', 'loan_spread', 0.03), fromA('fin_mf', 'loan_spread')),
    spec('loan_fee_pct', 'Origination fee', 'Financing', 'pct', val('fin_mf', 'loan_fee_pct', 0.01), fromA('fin_mf', 'loan_fee_pct')),
    spec('exit_cap', 'Exit cap rate', 'Exit', 'pct', capSrc ? (stat('cap_rate_avg')?.value ?? 0.055) : val('fin_mf', 'exit_cap', 0.05),
      capSrc ? { ...capSrc, alternatives: [{ label: 'Underwriting exit cap (Delux)', value: val('fin_mf', 'exit_cap', 0.05), ref: 'cost.assumption · fin_mf.exit_cap' }] } : fromA('fin_mf', 'exit_cap')),
    spec('sale_cost_pct', 'Selling costs', 'Exit', 'pct', val('fin_mf', 'sale_cost_pct', 0.02), fromA('fin_mf', 'sale_cost_pct')),
    spec('hold_years', 'Hold after construction', 'Exit', 'years', fin.options?.hold_years ?? val('fin_mf', 'hold_years', 5), fromA('fin_mf', 'hold_years')),
    spec('target_value_to_cost', 'Target value-to-cost', 'Exit', 'multiple', val('fin_mf', 'target_value_to_cost', 1.35), fromA('fin_mf', 'target_value_to_cost')),
    spec('gp_coinvest_pct', 'GP co-invest share of equity', 'Waterfall', 'pct', val('fin_mf', 'gp_coinvest_pct', 0.1), fromA('fin_mf', 'gp_coinvest_pct')),
    spec('pref_rate', 'Preferred return', 'Waterfall', 'pct', val('fin_mf', 'pref_rate', 0.08), fromA('fin_mf', 'pref_rate')),
    spec('tier2_hurdle_irr', 'Tier 2 IRR hurdle', 'Waterfall', 'pct', val('fin_mf', 'tier2_hurdle_irr', 0.15), fromA('fin_mf', 'tier2_hurdle_irr')),
    spec('tier2_lp_share', 'Tier 2 share to investors', 'Waterfall', 'pct', val('fin_mf', 'tier2_lp_share', 0.8), fromA('fin_mf', 'tier2_lp_share')),
    spec('tier3_lp_share', 'Tier 3 share to investors', 'Waterfall', 'pct', val('fin_mf', 'tier3_lp_share', 0.7), fromA('fin_mf', 'tier3_lp_share')),
    spec('am_fee_pct', 'Asset-management fee', 'Waterfall', 'pct', val('fin_mf', 'am_fee_pct', 0.01), fromA('fin_mf', 'am_fee_pct')),
  ];
  const inputs = Object.fromEntries(list.map(s => [s.key, s])) as Record<ModelKey, InputSpec>;
  const exitCap = inputs.exit_cap.value;
  const radius = src.comp_radius_mi ?? 3;
  return {
    program, programNote, ...(planStudyNote ? { planStudyNote } : {}), inputs, feeLines, costLedger, comps: src.comps, compRadius: radius,
    recommendations: compRecommendations(src.comps, radius),
    sources: src,
    // the downside and upside move the exit cap by the registry's spreads; other changes are the user's, per case
    cases: {
      'Base case': {},
      Downside: { exit_cap: exitCap + val('fin_mf', 'exit_cap_bear_spread', 0.0125) },
      Upside: { exit_cap: exitCap + val('fin_mf', 'exit_cap_bull_spread', -0.005) },
    },
    workbook: [
      { key: 'exit_cap_bear_spread', label: 'Bear case exit cap spread', group: 'Exit', unit: 'pct', value: val('fin_mf', 'exit_cap_bear_spread', 0.0125), source: fromA('fin_mf', 'exit_cap_bear_spread') },
      { key: 'exit_cap_bull_spread', label: 'Bull case exit cap spread', group: 'Exit', unit: 'pct', value: val('fin_mf', 'exit_cap_bull_spread', -0.005), source: fromA('fin_mf', 'exit_cap_bull_spread') },
      { key: 'perm_rate', label: 'Permanent loan rate', group: 'Financing', unit: 'pct', value: val('fin_mf', 'perm_rate', 0.0669), source: fromA('fin_mf', 'perm_rate') },
      { key: 'perm_amort_years', label: 'Permanent loan amortization', group: 'Financing', unit: 'years', value: val('fin_mf', 'perm_amort_years', 30), source: fromA('fin_mf', 'perm_amort_years') },
      { key: 'min_dscr', label: 'Lender test · minimum DSCR', group: 'Financing', unit: 'ratio', value: val('fin_mf', 'min_dscr', 1.25), source: fromA('fin_mf', 'min_dscr') },
      { key: 'min_debt_yield', label: 'Lender test · minimum debt yield', group: 'Financing', unit: 'pct', value: val('fin_mf', 'min_debt_yield', 0.09), source: fromA('fin_mf', 'min_debt_yield') },
    ],
    flags,
  };
}

/** The values a case runs on: the sourced value, the case's registry shift, then the user's overrides */
export function caseValues(basis: FinanceBasis, c: CaseName, overrides: Partial<Record<CaseName, Partial<ModelValues>>> & LandTerms & BudgetEdits = {}): ModelValues {
  const base = Object.fromEntries(Object.values(basis.inputs).map(s => [s.key, s.value])) as unknown as ModelValues;
  // The sourced $/GSF includes the quoted decks at the original area. Keep their dollars
  // fixed at a different area, then apply explicit all-in rate or line-item edits as usual.
  const { garage, buildingRate, hardLine } = basis.costLedger;
  const area = basis.program.gsf;
  if (garage > 0 && buildingRate != null && hardLine?.qty && hardLine.qty > 0 && area > 0 && area !== hardLine.qty) {
    base.hard_cost_psf = buildingRate + garage / area;
  }
  const values = budgetRates({ ...base, ...basis.cases[c], ...overrides[c] }, basis.program.gsf, activeBudgetLines(overrides, c, basis.costLedger));
  values.land = overrides[c]?.land ?? overrides.purchasePrice ?? overrides['Base case']?.land ?? overrides.askingPrice ?? residualLand(basis.program, { ...values, land: 0 }).land;
  return values;
}

/**
 * The building program as the user edited it (owner, 12-02: "Every input should be editable in the financial section").
 * Homes and average net SF by unit type, and the gross building area, start from the plan; an edit replaces that one
 * figure for every case, the plan's figure stays the source and a reset returns to it.
 */
export interface ProgramEdits {
  units?: Partial<Record<UnitType, number>>;
  netSf?: Partial<Record<UnitType, number>>;
  gsf?: number;
}

export function editedBasis(basis: FinanceBasis, edits: ProgramEdits | undefined): FinanceBasis {
  if (!edits || (edits.gsf == null && !Object.keys(edits.units ?? {}).length && !Object.keys(edits.netSf ?? {}).length)) return basis;
  const p = basis.program;
  const units = { ...p.units, ...(edits.units ?? {}) } as Record<UnitType, number>;
  const netSf = { ...p.netSf, ...(edits.netSf ?? {}) } as Record<UnitType, number>;
  const n = UNIT_TYPES.reduce((a, t) => a + (units[t] ?? 0), 0);
  return {
    ...basis,
    program: { ...p, units, netSf, gsf: edits.gsf ?? p.gsf },
    programNote: `Edited scenario · ${n} homes${edits.gsf != null ? `, ${Math.round(edits.gsf).toLocaleString('en-US')} GSF` : ''}. Reset to return to the plan.`
      + (basis.planStudyNote ? ` Original plan · ${basis.planStudyNote}` : ''),
  };
}

/** How many program figures differ from the plan */
export const programEditCount = (e: ProgramEdits | undefined): number =>
  Object.keys(e?.units ?? {}).length + Object.keys(e?.netSf ?? {}).length + (e?.gsf != null ? 1 : 0);
