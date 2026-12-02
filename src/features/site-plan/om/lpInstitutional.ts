/**
 * Institutional LP investment-deck slide sequence.
 * Mirrors the Callington & Carlyle LP reference outline with Parcel Proforma data.
 * Missing market / sponsor / amenity modules get designed gap slides — not omitted.
 */
import type { FinancialsResult } from '../api/planFinancials';
import type { OmDeckInput, OmSlide } from './deckModel';

const money = (n: number | null | undefined): string =>
  n == null || !Number.isFinite(n) ? '—' : n < 0
    ? `($${Math.round(Math.abs(n)).toLocaleString('en-US')})`
    : `$${Math.round(n).toLocaleString('en-US')}`;

const moneyM = (n: number | null | undefined): string => {
  if (n == null || !Number.isFinite(n)) return '—';
  const a = Math.abs(n);
  if (a >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)} million`;
  if (a >= 1_000) return `$${Math.round(n).toLocaleString('en-US')}`;
  return money(n);
};

const pct = (n: number | null | undefined, digits = 1): string =>
  n == null || !Number.isFinite(n) ? '—' : `${(n * 100).toFixed(digits)}%`;

const mult = (n: number | null | undefined): string =>
  n == null || !Number.isFinite(n) ? '—' : `${n.toFixed(2)}×`;

const perUnit = (f: FinancialsResult | null, total: number | null | undefined): string => {
  const u = f?.unit_program?.units ?? f?.units;
  if (total == null || u == null || u <= 0) return '—';
  return money(total / u);
};

function flagLines(flags: string[] | undefined): string[] {
  if (!flags?.length) return [];
  return flags
    .map(x => x.replace(/^proxy:\s*/i, '').replace(/^caveat:\s*/i, '').trim())
    .filter(Boolean)
    .slice(0, 10);
}

/** Full institutional LP slide list after the shared title slide. */
export function buildLpInstitutionalSlides(
  input: OmDeckInput,
  f: FinancialsResult | null,
  diligence: string[],
): OmSlide[] {
  const units = f?.unit_program?.units ?? f?.units ?? null;
  const product = f?.product ?? f?.model ?? 'multifamily development';
  const slides: OmSlide[] = [];

  // ── 2. Investment overview (Callington slide 2 shape) ──
  slides.push({
    kind: 'overview',
    title: 'Investment overview',
    narrative: input.thesis?.trim() || (f
      ? `Parcel Proforma is underwriting a proposed ${product} at ${input.address} with total development cost of ${moneyM(f.uses?.total_uses)}, `
        + `an equity requirement of ${moneyM(f.sources?.equity)}, and senior peak financing of ${moneyM(f.sources?.senior_debt_peak)}. `
        + `Stabilized NOI is modeled at ${moneyM(f.revenue?.stabilized_noi)}`
        + (f.yield_and_coverage?.stabilized_yield_on_cost != null
          ? ` (${pct(f.yield_and_coverage.stabilized_yield_on_cost, 2)} yield on cost)`
          : '')
        + (f.revenue?.lease_up_months != null ? `, with lease-up over ${f.revenue.lease_up_months} months` : '')
        + (f.revenue?.hold_years != null ? ` and a ${f.revenue.hold_years}-year hold to exit.` : '.')
      : 'Proforma is not priced for this revision — figures below show dashes until Financials completes.'),
    tables: [
      {
        head: ['Sources', 'Amount', 'Per unit'],
        body: [
          ['Equity', money(f?.sources?.equity), perUnit(f, f?.sources?.equity ?? null)],
          ['Senior debt (peak)', money(f?.sources?.senior_debt_peak), perUnit(f, f?.sources?.senior_debt_peak ?? null)],
          ['Debt share of cost', pct(f?.sources?.debt_share_of_cost, 1), '—'],
          ['All-in rate', pct(f?.sources?.all_in_rate, 2), '—'],
        ],
      },
      {
        head: ['Uses', 'Amount', 'Per unit'],
        body: [
          ['Land', money(f?.uses?.land), perUnit(f, f?.uses?.land ?? null)],
          ['Building', money(f?.uses?.building), perUnit(f, f?.uses?.building ?? null)],
          ['Soft costs', money(f?.uses?.soft_costs), perUnit(f, f?.uses?.soft_costs ?? null)],
          ['Fees & reserves', money(
            f?.uses
              ? (f.uses.city_fees ?? 0) + (f.uses.developer_fee ?? 0) + (f.uses.financing_fee ?? 0)
                + (f.uses.interest_reserve ?? 0) + (f.uses.operating_deficit ?? 0)
              : null,
          ), '—'],
          ['Total uses', money(f?.uses?.total_uses), perUnit(f, f?.uses?.total_uses ?? null)],
        ],
      },
    ],
    steps: [
      { n: '01', title: 'Entitle', when: 'Pre-close', detail: input.zoning ? `Advance ${input.zoning} through site-plan approvals.` : 'Advance site plan through approvals.' },
      { n: '02', title: 'Build', when: 'Construction', detail: `Deliver the ${units != null ? `${units}-unit` : ''} ${product} against budgeted uses.`.replace(/\s+/g, ' ').trim() },
      { n: '03', title: 'Lease', when: f?.revenue?.lease_up_months != null ? `Months 1 – ${f.revenue.lease_up_months}` : 'Lease-up', detail: 'Stabilize occupancy and NOI to the modeled rent roll.' },
      { n: '04', title: 'Exit', when: f?.revenue?.hold_years != null ? `Year ${f.revenue.hold_years}` : 'Hold exit', detail: f?.revenue?.sale_value != null ? `Sale at modeled ${moneyM(f.revenue.sale_value)}.` : 'Sale on modeled exit NOI / cap.' },
    ],
    rails: [
      {
        title: 'The asset',
        rows: [
          ['Units', units != null ? String(units) : '—'],
          ['Land', input.acres != null ? `${input.acres.toFixed(2)} acres` : '—'],
          ['Zoning', input.zoning ?? '—'],
          ['Scheme', input.schemeName],
          ['Product', product],
          ['Revision', input.revision ?? 'draft'],
        ],
      },
      {
        title: 'The return',
        rows: [
          ['All-in basis', f?.uses?.per_unit != null ? `${money(f.uses.per_unit)} / unit` : perUnit(f, f?.uses?.total_uses ?? null) + ' / unit'],
          ['Stabilized NOI', money(f?.revenue?.stabilized_noi)],
          ['Yield on cost', pct(f?.yield_and_coverage?.stabilized_yield_on_cost, 2)],
          ['Deal IRR (pre-promote)', pct(f?.returns?.irr_annual, 1)],
          ['Deal multiple', mult(f?.returns?.equity_multiple)],
          ['LP net IRR', pct(f?.waterfall?.lp?.irr_annual, 1)],
          ['LP net multiple', mult(f?.waterfall?.lp?.equity_multiple)],
        ],
      },
    ],
    note: 'All financials are preliminary model output and subject to change. Deal returns are before promote.',
    includePlan: true,
  });

  // ── 3. Development basis (acquisition-pricing analog for ground-up) ──
  slides.push({
    kind: 'basis',
    title: 'Development',
    titleLine2: 'basis',
    narrative: f
      ? `Total development cost is ${moneyM(f.uses?.total_uses)}`
        + (units != null ? ` (${money(f.uses?.per_unit ?? (f.uses?.total_uses && units ? f.uses.total_uses / units : null))} per unit)` : '')
        + `. Land is ${moneyM(f.uses?.land)}; vertical / building is ${moneyM(f.uses?.building)}. `
        + `Modeled exit value of ${moneyM(f.revenue?.sale_value)} implies value-to-cost of ${mult(f.yield_and_coverage?.value_to_cost)}.`
      : 'Basis figures appear when the proforma is priced.',
    callouts: [
      { label: 'Total cost', value: money(f?.uses?.total_uses) },
      { label: 'Cost / unit', value: f?.uses?.per_unit != null ? money(f.uses.per_unit) : perUnit(f, f?.uses?.total_uses ?? null) },
      { label: 'Exit / unit', value: perUnit(f, f?.revenue?.sale_value ?? null) },
      { label: 'Value / cost', value: mult(f?.yield_and_coverage?.value_to_cost) },
    ],
    rows: [
      ['Land', money(f?.uses?.land)],
      ['Building', money(f?.uses?.building)],
      ['Soft costs', money(f?.uses?.soft_costs)],
      ['City fees', money(f?.uses?.city_fees)],
      ['Developer fee', money(f?.uses?.developer_fee)],
      ['Financing fee', money(f?.uses?.financing_fee)],
      ['Interest reserve', money(f?.uses?.interest_reserve)],
      ['Operating deficit', money(f?.uses?.operating_deficit)],
      ['Total uses', money(f?.uses?.total_uses)],
    ],
    note: 'Ground-up basis from this revision’s engine — not an acquisition / receiver purchase price.',
  });

  // ── 4. Site / location context ──
  slides.push({
    kind: 'site_context',
    title: 'Site',
    titleLine2: '& location',
    narrative: [
      input.marketLabel ? `${input.address} is underwritten in ${input.marketLabel}.` : `${input.address}.`,
      input.zoning ? `Zoning ${input.zoning}.` : null,
      input.acres != null ? `${input.acres.toFixed(2)} acres on the parcel ring.` : null,
      'Demographics rings and CoStar submarket tables are not yet first-class OM inputs — see Module gaps.',
    ].filter(Boolean).join(' '),
    rows: [
      ['Address', input.address],
      ['Market', input.marketLabel?.trim() || '—'],
      ['Zoning', input.zoning ?? '—'],
      ['Acres', input.acres != null ? input.acres.toFixed(2) : '—'],
      ['Scheme', input.schemeName],
      ['Units financed', units != null ? String(units) : '—'],
    ],
    includePlan: true,
    includeStill: true,
    note: 'Site plate from this revision. Location narrative is parcel-level, not a full market study.',
  });

  // ── 5. Property / unit program ──
  const byType = f?.unit_program?.by_type ?? [];
  slides.push({
    kind: 'program',
    title: 'Property',
    titleLine2: '& unit mix',
    narrative: byType.length
      ? `The financed program is ${units} units`
        + (f?.unit_program?.n_comps != null ? ` with rents supported by ${f.unit_program.n_comps} comps` : '')
        + `. Mix and in-place modeled rents by type are below.`
      : 'Unit program detail appears when the proforma returns a typed mix.',
    tables: byType.length
      ? [{
          head: ['Unit type', 'Units', 'Share', 'Net SF', 'Rent / mo', 'Rent / SF'],
          body: byType.map(t => [
            t.unit_type,
            t.units != null ? String(t.units) : '—',
            pct(t.share, 0),
            t.net_sf != null ? String(t.net_sf) : '—',
            money(t.rent_month),
            t.net_sf && t.rent_month ? `$${(t.rent_month / t.net_sf).toFixed(2)}` : '—',
          ]),
        }]
      : undefined,
    rows: !byType.length
      ? [
          ['Units', units != null ? String(units) : '—'],
          ['Product', product],
          ['Zoning', input.zoning ?? '—'],
        ]
      : undefined,
    callouts: [
      { label: 'Units', value: units != null ? String(units) : '—' },
      { label: 'Stabilized NOI', value: money(f?.revenue?.stabilized_noi) },
      { label: 'Avg rent support', value: f?.unit_program?.n_comps != null ? `${f.unit_program.n_comps} comps` : '—' },
    ],
    note: 'Rents are from the proforma’s comp set for this parcel; not a full brokerage market study.',
  });

  // ── 6. Rent comps strip (from unit program) ──
  slides.push({
    kind: 'program',
    title: 'Rent',
    titleLine2: 'assumptions',
    narrative: f?.unit_program?.n_comps != null
      ? `Rent assumptions are based on ${f.unit_program.n_comps} nearby comps returned by the engine for this parcel. Concessions and bad-debt allowances follow the proforma, not a separate renovation premium.`
      : 'Typed rent comps appear when the engine returns a unit program with n_comps.',
    tables: byType.length
      ? [{
          head: ['Type', 'Units', 'Net SF', 'Modeled rent / mo'],
          body: byType.map(t => [
            t.unit_type,
            t.units != null ? String(t.units) : '—',
            t.net_sf != null ? String(t.net_sf) : '—',
            money(t.rent_month),
          ]),
        }]
      : undefined,
    bullets: [
      'No separate renovation rent premium is layered on in this ground-up model.',
      'Sale comps / basis-against-comps module is not yet wired — listed under Module gaps.',
    ],
    note: 'Institutional rent-comp photography and property cards require a market pack input.',
  });

  // ── 7. Operations ──
  const ops = f?.operations;
  const opRows: string[][] = [];
  if (ops?.revenue?.length) {
    for (const r of ops.revenue.slice(0, 8)) {
      opRows.push([r.line, money(r.amount), r.units != null ? String(r.units) : '—', money(r.rent_month)]);
    }
  }
  slides.push({
    kind: 'operations',
    title: 'Lease-up',
    titleLine2: '& operating forecast',
    narrative: f
      ? `Stabilized NOI is ${moneyM(f.revenue?.stabilized_noi)}`
        + (ops?.egi != null ? ` on EGI of ${moneyM(ops.egi)}` : '')
        + (ops?.noi_margin != null ? ` (${pct(ops.noi_margin, 0)} NOI margin)` : '')
        + (f.revenue?.lease_up_months != null
          ? `. Physical lease-up is modeled over ${f.revenue.lease_up_months} months.`
          : '.')
      : 'Operating forecast appears when the proforma is priced.',
    callouts: [
      { label: 'Stabilized NOI', value: money(f?.revenue?.stabilized_noi) },
      { label: 'EGI', value: money(ops?.egi) },
      { label: 'OpEx', value: money(ops?.total_expenses) },
      { label: 'NOI margin', value: pct(ops?.noi_margin, 0) },
      { label: 'Lease-up', value: f?.revenue?.lease_up_months != null ? `${f.revenue.lease_up_months} mo` : '—' },
      { label: 'Hold', value: f?.revenue?.hold_years != null ? `${f.revenue.hold_years} yr` : '—' },
    ],
    tables: opRows.length
      ? [{ head: ['Revenue line', 'Amount', 'Units', 'Rent / mo'], body: opRows }]
      : ops?.expenses?.length
        ? [{
            head: ['Expense line', 'Amount', 'Per unit'],
            body: ops.expenses.slice(0, 10).map(e => [
              e.line,
              money(e.amount),
              money(e.per_unit),
            ]),
          }]
        : undefined,
    note: 'Year-average cash flows are on the Five-year cash flow slide.',
  });

  // ── 8. Module gap: market / sale comps (designed, not omitted) ──
  slides.push({
    kind: 'module_gap',
    title: 'Market',
    titleLine2: '& sale comps',
    narrative: 'Callington-class market pages (submarket vacancy, absorption, rent comps with photography, sale-comp basis) are not yet first-class OM inputs in Parcel Proforma.',
    bullets: [
      'Rent support today comes only from the engine’s n_comps / unit-program rents.',
      'No CoStar-style ring demographics or under-construction pipeline is attached to this revision.',
      'Sale-comp basis (buy vs all-in vs exit $/unit) requires a market pack or org library module.',
    ],
    rows: [
      ['Rent comps (engine)', f?.unit_program?.n_comps != null ? `${f.unit_program.n_comps} comps` : 'Not returned'],
      ['Submarket essay', 'Not attached'],
      ['Sale comps table', 'Not attached'],
      ['Demographics rings', 'Not attached'],
    ],
    note: 'This page is intentional — institutional decks show the gap rather than inventing market copy.',
  });

  // ── 9. Capital / development budget ──
  const budget = f?.budget ?? [];
  slides.push({
    kind: 'budget',
    title: 'Capital',
    titleLine2: 'improvement budget',
    narrative: f
      ? `The ${moneyM(f.uses?.total_uses)} development budget covers land, vertical construction, soft costs, fees and reserves for this ground-up scheme.`
      : 'Budget lines appear when the proforma returns a budget array.',
    tables: budget.length
      ? [{
          head: ['Line', 'Qty', 'Unit', 'Rate', 'Amount'],
          body: budget.slice(0, 14).map(b => [
            b.line,
            b.qty != null ? String(b.qty) : '—',
            b.qty_unit ?? '—',
            b.rate != null ? money(b.rate) : '—',
            money(b.amount),
          ]),
        }]
      : undefined,
    rows: !budget.length
      ? [
          ['Land', money(f?.uses?.land)],
          ['Building', money(f?.uses?.building)],
          ['Soft costs', money(f?.uses?.soft_costs)],
          ['City fees', money(f?.uses?.city_fees)],
          ['Developer fee', money(f?.uses?.developer_fee)],
          ['Interest reserve', money(f?.uses?.interest_reserve)],
          ['Operating deficit', money(f?.uses?.operating_deficit)],
          ['Total uses', money(f?.uses?.total_uses)],
        ]
      : undefined,
    callouts: [
      { label: 'Total budget', value: money(f?.uses?.total_uses) },
      { label: 'Building', value: money(f?.uses?.building) },
      { label: 'Reserves', value: money(
        f?.uses ? (f.uses.interest_reserve ?? 0) + (f.uses.operating_deficit ?? 0) : null,
      ) },
    ],
    note: 'Initial spending prioritizes vertical delivery; reserves cover interest and lease-up deficit.',
  });

  // ── 10. Sources & uses ──
  slides.push({
    kind: 'sources_uses',
    title: 'Sources',
    titleLine2: '& uses',
    narrative: f
      ? `The proposed capitalization includes ${moneyM(f.sources?.senior_debt_peak)} of senior financing and ${moneyM(f.sources?.equity)} of equity.`
        + ` Reserves total ${moneyM((f.uses?.interest_reserve ?? 0) + (f.uses?.operating_deficit ?? 0))}. Financing terms are underwriting assumptions.`
      : 'Sources and uses appear when the proforma is priced.',
    tables: [
      {
        head: ['Uses', 'Amount', 'Per unit'],
        body: [
          ['Land', money(f?.uses?.land), perUnit(f, f?.uses?.land ?? null)],
          ['Building', money(f?.uses?.building), perUnit(f, f?.uses?.building ?? null)],
          ['Soft costs', money(f?.uses?.soft_costs), perUnit(f, f?.uses?.soft_costs ?? null)],
          ['City fees', money(f?.uses?.city_fees), perUnit(f, f?.uses?.city_fees ?? null)],
          ['Developer fee', money(f?.uses?.developer_fee), perUnit(f, f?.uses?.developer_fee ?? null)],
          ['Financing fee', money(f?.uses?.financing_fee), perUnit(f, f?.uses?.financing_fee ?? null)],
          ['Interest reserve', money(f?.uses?.interest_reserve), perUnit(f, f?.uses?.interest_reserve ?? null)],
          ['Operating deficit', money(f?.uses?.operating_deficit), perUnit(f, f?.uses?.operating_deficit ?? null)],
          ['Total uses', money(f?.uses?.total_uses), perUnit(f, f?.uses?.total_uses ?? null)],
        ],
      },
      {
        head: ['Sources', 'Amount', 'Share'],
        body: [
          ['Equity', money(f?.sources?.equity), pct(
            f?.sources?.equity != null && f?.uses?.total_uses ? f.sources.equity / f.uses.total_uses : null, 1,
          )],
          ['Senior debt (peak)', money(f?.sources?.senior_debt_peak), pct(f?.sources?.debt_share_of_cost, 1)],
          ['All-in rate', pct(f?.sources?.all_in_rate, 2), '—'],
        ],
      },
    ],
    note: 'Returns in this deck are deal-level before promote unless labeled LP net. All financials are preliminary.',
  });

  // ── 11. Section break: cash flow ──
  slides.push({
    kind: 'section_break',
    title: 'Five-year',
    titleLine2: 'cash flow forecast',
    narrative: 'Equity cash flow by year from the revision proforma.',
    includeStill: true,
  });

  // ── 12. Cash flow table ──
  const years = f?.by_year ?? [];
  slides.push({
    kind: 'cashflow',
    title: 'Cash flow',
    titleLine2: 'by year',
    narrative: years.length
      ? 'Costs, revenue and equity cash flow as returned by the engine for this hold.'
      : 'Year-by-year detail was not returned for this plan.',
    tables: years.length
      ? [{
          head: ['Year', 'Costs', 'Revenue', 'Equity CF'],
          body: years.map(y => [
            String(y.year),
            money(y.costs),
            money(y.revenue),
            money(y.equity_cash_flow),
          ]),
        }]
      : undefined,
    callouts: [
      { label: 'Exit NOI', value: money(f?.revenue?.exit_noi) },
      { label: 'Sale value', value: money(f?.revenue?.sale_value) },
      { label: 'Net proceeds', value: money(f?.revenue?.net_proceeds_and_income) },
    ],
    note: f?.revenue?.hold_years != null
      ? `${f.revenue.hold_years}-year hold. Figures are model output.`
      : 'Figures are model output.',
  });

  // ── 13. Returns & exit ──
  const lp = f?.waterfall?.lp;
  const scenarios = f?.scenarios ?? [];
  slides.push({
    kind: 'returns',
    title: 'Projected returns',
    titleLine2: '& exit',
    subtitle: 'Deal returns before promote; LP net returns after the engine waterfall when returned.',
    callouts: [
      { label: 'Year-N NOI', value: money(f?.revenue?.exit_noi) },
      { label: 'Exit value', value: money(f?.revenue?.sale_value) },
      { label: 'Deal IRR', value: pct(f?.returns?.irr_annual, 1) },
      { label: 'Deal multiple', value: mult(f?.returns?.equity_multiple) },
      { label: 'LP net IRR', value: pct(lp?.irr_annual, 1) },
      { label: 'LP net multiple', value: mult(lp?.equity_multiple) },
    ],
    tables: scenarios.length
      ? [{
          head: ['Case', 'Exit cap', 'Sale', 'Per unit', 'IRR', 'Multiple'],
          body: scenarios.map(s => [
            s.case,
            pct(s.exit_cap, 2),
            money(s.sale_value),
            money(s.value_per_unit),
            pct(s.irr_annual, 1),
            mult(s.equity_multiple),
          ]),
        }]
      : undefined,
    note: lp
      ? 'LP figures are after promote when the engine returns a waterfall. Deal figures are before promote.'
      : 'Waterfall / promote detail appears when the proforma returns it.',
  });

  // ── 14. Waterfall / promote detail ──
  slides.push({
    kind: 'waterfall',
    title: 'Waterfall',
    titleLine2: '& promote',
    narrative: 'LP economics after the engine waterfall when returned — institutional equity terms live on the Investment terms slide.',
    callouts: [
      { label: 'LP equity', value: money(lp?.equity) },
      { label: 'LP profit', value: money(lp?.profit) },
      { label: 'LP IRR', value: pct(lp?.irr_annual, 1) },
      { label: 'LP multiple', value: mult(lp?.equity_multiple) },
      { label: 'GP promote', value: money(f?.waterfall?.gp_promote) },
      { label: 'To GP (incl. fee)', value: money(f?.waterfall?.total_to_gp) },
    ],
    rows: [
      ['Developer fee in budget', money(f?.waterfall?.developer_fee_in_budget)],
      ['Deal IRR (pre-promote)', pct(f?.returns?.irr_annual, 1)],
      ['Deal multiple', mult(f?.returns?.equity_multiple)],
      ['Deal profit', money(f?.returns?.profit)],
    ],
    note: 'Closing prefs, hurdles and catch-up belong in the LPA — this page is engine output only.',
  });

  // ── 15. Equity ask ──
  slides.push({
    kind: 'equity_ask',
    title: 'Equity ask',
    titleLine2: '& use of proceeds',
    narrative: f
      ? `Limited partners are asked to fund approximately ${moneyM(f.sources?.equity)} of project equity against ${moneyM(f.uses?.total_uses)} of total uses.`
      : 'Equity ask appears when the proforma is priced.',
    callouts: [
      { label: 'Equity ask', value: money(f?.sources?.equity) },
      { label: 'LP equity (WF)', value: money(lp?.equity) },
      { label: 'Total uses', value: money(f?.uses?.total_uses) },
      { label: 'Senior peak', value: money(f?.sources?.senior_debt_peak) },
    ],
    rows: [
      ['Land', money(f?.uses?.land)],
      ['Building', money(f?.uses?.building)],
      ['Soft costs', money(f?.uses?.soft_costs)],
      ['Interest reserve', money(f?.uses?.interest_reserve)],
      ['Operating deficit', money(f?.uses?.operating_deficit)],
      ['Developer fee', money(f?.uses?.developer_fee)],
    ],
    note: 'Capital calls, preferred return and promote hurdles are documented in definitive offering materials.',
  });

  // ── 16. Investment terms & timeline ──
  slides.push({
    kind: 'investment_terms',
    title: 'Investment terms',
    titleLine2: 'and timeline',
    narrative: f
      ? `Total equity requirement is approximately ${moneyM(f.sources?.equity)}`
        + (lp?.equity != null ? `, with modeled LP equity of ${moneyM(lp.equity)}` : '')
        + `. Senior peak is ${moneyM(f.sources?.senior_debt_peak)} at ${pct(f.sources?.all_in_rate, 2)} all-in.`
      : 'Terms summarize the priced capital stack for this revision.',
    steps: [
      { n: '01', title: 'Diligence', when: 'Before commitment', detail: 'Title, survey, environmental, plan & code compliance.' },
      { n: '02', title: 'Capitalize', when: 'Close', detail: 'Fund equity; close senior construction facility.' },
      { n: '03', title: 'Build & lease', when: f?.revenue?.lease_up_months != null ? `Through month ${f.revenue.lease_up_months}` : 'Construction / lease-up', detail: 'Deliver units; stabilize NOI.' },
      { n: '04', title: 'Exit', when: f?.revenue?.hold_years != null ? `Year ${f.revenue.hold_years}` : 'Hold exit', detail: 'Refinance or sale per the modeled exit.' },
    ],
    rows: [
      ['LP equity ask', money(f?.sources?.equity)],
      ['Senior peak', money(f?.sources?.senior_debt_peak)],
      ['All-in rate', pct(f?.sources?.all_in_rate, 2)],
      ['Hold period', f?.revenue?.hold_years != null ? `${f.revenue.hold_years} years` : '—'],
      ['LP net IRR (model)', pct(lp?.irr_annual, 1)],
      ['LP net multiple (model)', mult(lp?.equity_multiple)],
      ['GP promote (model)', money(f?.waterfall?.gp_promote)],
    ],
    note: 'Not an offer to sell securities. Pref, promote tiers and fees are confirmed in the LPA / PPM.',
  });

  // ── 17. Risks (3-col) ──
  const flags = flagLines(f?.flags);
  const riskTable: Array<[string, string, string]> = [
    ...flags.slice(0, 6).map((x): [string, string, string] => [
      x.slice(0, 90),
      'Proforma engine flag on this revision',
      'Confirm basis with owner ruling before circulating externally',
    ]),
    ...diligence.slice(0, 6).map((x): [string, string, string] => [
      x.slice(0, 90),
      'Open compliance / diligence label',
      'Close or waive in Code Compliance before LP marketing',
    ]),
    [
      'Market / sale-comp pack not attached',
      'Rent support limited to engine comps',
      'Attach market module or third-party study before external LP circulation',
    ],
    [
      'Sponsor track record / team bios not in app',
      'Org-level content not loaded into this deck',
      'Insert from firm library before marketing',
    ],
  ];
  slides.push({
    kind: 'risks',
    title: 'Key risks',
    titleLine2: 'and outstanding diligence',
    narrative: 'Each risk is paired with the underwriting assumption it tests and the mitigation or diligence item that addresses it.',
    riskTable,
    note: 'Pair every item with an owner mitigation before external circulation.',
  });

  // ── 18. Module gaps: team / amenity (designed) ──
  slides.push({
    kind: 'module_gap',
    title: 'Sponsor',
    titleLine2: '& appendix',
    narrative: 'Institutional LP decks include selected track record, team bios and amenity / design appendices. Those modules are org- or render-library content and are not auto-authored from the site plan.',
    bullets: [
      'Selected real estate projects — insert from firm library.',
      'Team bios — insert from firm library.',
      'Amenity / design before-after appendix — attach from Renders when final images are selected.',
      'This revision’s plan SVG and massing still (when present) appear on the Site and overview slides only.',
    ],
    rows: [
      ['Track record pages', 'Not attached'],
      ['Team pages', 'Not attached'],
      ['Amenity appendix', input.stillDataUrl ? 'Still attached elsewhere; no amenity pack' : 'Not attached'],
      ['Plan plate', input.planSvg ? 'Attached on Site / overview' : 'Not attached'],
    ],
    note: 'Honest packaging: do not circulate without sponsor materials if the audience expects them.',
  });

  return slides;
}
