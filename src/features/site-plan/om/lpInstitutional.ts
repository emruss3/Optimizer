/**
 * Institutional LP investment-deck sequence.
 *
 * Matches the Callington & Carlyle LP reference *composition*:
 * narrative prose, a few large figures, photo/plan heroes, sparse tables —
 * not a pack of KPI cards and chart dumps dressed in Callington colors.
 *
 * Missing market photography / team / amenity appendix content is listed in
 * `OmDeckModel.gaps` rather than invented as fake chart slides.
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

const moneyK = (n: number | null | undefined): string => {
  if (n == null || !Number.isFinite(n)) return '—';
  if (Math.abs(n) >= 1000) return `$${Math.round(n / 1000).toLocaleString('en-US')}K`;
  return money(n);
};

const pct = (n: number | null | undefined, digits = 1): string =>
  n == null || !Number.isFinite(n) ? '—' : `${(n * 100).toFixed(digits)}%`;

const mult = (n: number | null | undefined): string =>
  n == null || !Number.isFinite(n) ? '—' : `${n.toFixed(2)}×`;

const perUnitNum = (f: FinancialsResult | null, total: number | null | undefined): number | null => {
  const u = f?.unit_program?.units ?? f?.units;
  if (total == null || u == null || u <= 0) return null;
  return total / u;
};

const perUnit = (f: FinancialsResult | null, total: number | null | undefined): string =>
  money(perUnitNum(f, total));

/** Sum known amounts; return null when every input is missing (never coerce to $0). */
function sumNullable(...vals: Array<number | null | undefined>): number | null {
  let sum = 0;
  let any = false;
  for (const v of vals) {
    if (v == null || !Number.isFinite(v)) continue;
    sum += v;
    any = true;
  }
  return any ? sum : null;
}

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
  const byType = f?.unit_program?.by_type ?? [];
  const lp = f?.waterfall?.lp;
  const ops = f?.operations;
  const slides: OmSlide[] = [];

  // ── 2. Investment overview (Callington slide 2) ──
  slides.push({
    kind: 'overview',
    title: 'Investment overview',
    narrative: input.thesis?.trim() || (f
      ? `Parcel Proforma is underwriting a proposed ${product} at ${input.address} for `
        + `${moneyM(f.uses?.total_uses)}. The capitalization includes ${moneyM(f.sources?.senior_debt_peak)} of senior financing `
        + `and ${moneyM(f.sources?.equity)} of equity`
        + (f.revenue?.stabilized_noi != null ? `, with stabilized NOI modeled at ${moneyM(f.revenue.stabilized_noi)}` : '')
        + (f.yield_and_coverage?.stabilized_yield_on_cost != null
          ? ` (${pct(f.yield_and_coverage.stabilized_yield_on_cost, 2)} yield on cost)`
          : '')
        + (f.revenue?.hold_years != null ? ` over a ${f.revenue.hold_years}-year hold.` : '.')
      : 'The proforma is not priced yet — figures below show dashes until underwriting completes.'),
    tables: [
      {
        head: ['Sources', 'Amount', 'Per unit'],
        body: [
          ['Equity', money(f?.sources?.equity), perUnit(f, f?.sources?.equity ?? null)],
          ['Senior debt (peak)', money(f?.sources?.senior_debt_peak), perUnit(f, f?.sources?.senior_debt_peak ?? null)],
          ['Total sources', money(
            f?.sources?.equity != null && f?.sources?.senior_debt_peak != null
              ? f.sources.equity + f.sources.senior_debt_peak
              : f?.uses?.total_uses ?? null,
          ), perUnit(f, f?.uses?.total_uses ?? null)],
        ],
      },
      {
        head: ['Uses', 'Amount', 'Per unit'],
        body: [
          ['Land', money(f?.uses?.land), perUnit(f, f?.uses?.land ?? null)],
          ['Building', money(f?.uses?.building), perUnit(f, f?.uses?.building ?? null)],
          ['Soft costs & fees', money(sumNullable(
            f?.uses?.soft_costs, f?.uses?.city_fees, f?.uses?.developer_fee, f?.uses?.financing_fee,
          )), '—'],
          ['Reserves', money(sumNullable(f?.uses?.interest_reserve, f?.uses?.operating_deficit)), '—'],
          ['Total uses', money(f?.uses?.total_uses), perUnit(f, f?.uses?.total_uses ?? null)],
        ],
      },
    ],
    steps: [
      { n: '01', title: 'Entitle', when: 'Pre-close', detail: input.zoning ? `Advance ${input.zoning} through site-plan approvals.` : 'Advance site plan through approvals.' },
      { n: '02', title: 'Build', when: 'Construction', detail: `Deliver the ${units != null ? `${units}-unit` : ''} ${product}.`.replace(/\s+/g, ' ').trim() },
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
          ['Status', 'Ground-up scheme'],
        ],
      },
      {
        title: 'The return',
        rows: [
          ['All-in basis', f?.uses?.per_unit != null ? `${money(f.uses.per_unit)} / unit` : `${perUnit(f, f?.uses?.total_uses ?? null)} / unit`],
          ['Stabilized NOI', money(f?.revenue?.stabilized_noi)],
          ['Yield on cost', pct(f?.yield_and_coverage?.stabilized_yield_on_cost, 2)],
          ['Deal IRR, before promote', pct(f?.returns?.irr_annual, 1)],
          ['Deal multiple', mult(f?.returns?.equity_multiple)],
          ['Projected LP net IRR', pct(lp?.irr_annual, 1)],
          ['Projected LP net multiple', mult(lp?.equity_multiple)],
        ],
      },
    ],
    note: 'All financials are preliminary model output and subject to change. Deal returns are before promote.',
    includePlan: true,
  });

  // ── 3. Development pricing band (Callington acquisition-pricing analog) ──
  // Three giant figures with arrows — not a budget spreadsheet + KPI cards.
  const landPu = perUnitNum(f, f?.uses?.land ?? null);
  const allInPu = f?.uses?.per_unit ?? perUnitNum(f, f?.uses?.total_uses ?? null);
  const exitPu = perUnitNum(f, f?.revenue?.sale_value ?? null);
  slides.push({
    kind: 'pricing_band',
    title: 'Development pricing',
    narrative: f
      ? `The proposed ${moneyM(f.uses?.total_uses)} total development cost`
        + (units != null ? ` (${money(allInPu)} a unit)` : '')
        + ` starts from a land basis of ${moneyM(f.uses?.land)}`
        + (landPu != null ? ` (${money(landPu)} a unit)` : '')
        + `. Modeled exit value of ${moneyM(f.revenue?.sale_value)}`
        + (exitPu != null ? ` (${money(exitPu)} a unit)` : '')
        + (f.yield_and_coverage?.value_to_cost != null
          ? ` implies value-to-cost of ${mult(f.yield_and_coverage.value_to_cost)}.`
          : '.')
      : 'Basis figures appear when the proforma is priced.',
    callouts: [
      { label: 'Land', value: moneyK(landPu) },
      { label: 'All-in', value: moneyK(allInPu) },
      { label: 'Exit', value: moneyK(exitPu) },
    ],
    bullets: [
      'a unit, land basis in the budget',
      'a unit, total development cost',
      f?.revenue?.hold_years != null
        ? `a unit, modeled Year ${f.revenue.hold_years} exit`
        : 'a unit, modeled exit value',
    ],
    note: 'Ground-up development basis from this underwriting — not an acquisition purchase price.',
  });

  // ── 4. Location — hero massing still + fact rows (Callington LOCATION) ──
  slides.push({
    kind: 'hero_media',
    title: 'Location',
    narrative: [
      input.marketLabel ? `The site is within ${input.marketLabel}.` : `${input.address}.`,
      input.zoning ? `Zoning ${input.zoning}.` : null,
      input.acres != null ? `${input.acres.toFixed(2)} acres.` : null,
      'Full demographic rings and third-party submarket tables are listed under package gaps when not attached.',
    ].filter(Boolean).join(' '),
    rows: [
      ['Address', input.address],
      ['Market', input.marketLabel?.trim() || '—'],
      ['Zoning', input.zoning ?? '—'],
      ['Acres', input.acres != null ? input.acres.toFixed(2) : '—'],
      ['Units financed', units != null ? String(units) : '—'],
    ],
    includeStill: true,
    includePlan: false,
    note: 'Massing still from the current scheme. Location narrative is parcel-level, not a full market study.',
  });

  // ── 5. Site plan plate (Callington site / plan page) ──
  if (input.planSvg) {
    slides.push({
      kind: 'hero_media',
      title: 'Site plan',
      narrative: 'The proposed site plan for this scheme, drawn from the current layout.',
      includePlan: true,
      includeStill: false,
      note: 'Preliminary plan plate — not a survey or stamped civil set.',
    });
  }

  // ── 6. Floor plans from assigned concept homes ──
  if (input.floorPlans?.length) {
    slides.push({
      kind: 'floor_plans',
      title: 'Floor plans',
      narrative: 'Schematic floor plans for the concept homes assigned on this scheme.',
      plates: input.floorPlans.slice(0, 6).map(p => ({ label: p.label, svg: p.svg })),
      note: 'Catalogue floor plates — schematic, not construction documents.',
    });
  }

  // ── 7. Elevations from catalogue packs ──
  if (input.elevations?.length) {
    slides.push({
      kind: 'elevations',
      title: 'Elevations',
      narrative: 'Front elevations for assigned concept homes with catalogue elevation packs.',
      plates: input.elevations.slice(0, 4).map(p => ({ label: p.label, image: p.src })),
      note: 'Catalogue elevation stills — not photoreal marketing photography or G3/G4 claims.',
    });
  }

  // ── 8. Property overview — mix table + still, no KPI card cluster ──
  slides.push({
    kind: 'program',
    title: 'Property overview',
    narrative: byType.length
      ? `The financed program is ${units} units`
        + (f?.unit_program?.n_comps != null ? ` with rents supported by ${f.unit_program.n_comps} nearby comps` : '')
        + `. The inventory mix and modeled rents by type are below.`
      : 'Unit program detail appears when underwriting returns a unit mix.',
    tables: byType.length
      ? [{
          head: ['Unit type', 'Units', 'Share', 'Net SF', 'Rent / mo'],
          body: byType.map(t => [
            t.unit_type,
            t.units != null ? String(t.units) : '—',
            pct(t.share, 0),
            t.net_sf != null ? String(Math.round(t.net_sf)) : '—',
            money(t.rent_month),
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
    includeStill: true,
    note: 'Rents are from the parcel’s comp set; not a full brokerage market study.',
  });

  // ── 9. Rent assumptions — prose + simple table ──
  slides.push({
    kind: 'program',
    title: 'Rent assumptions',
    narrative: f?.unit_program?.n_comps != null
      ? `Rent assumptions are based on ${f.unit_program.n_comps} nearby comps for this parcel. `
        + `The stabilized model follows the underwriting concession and bad-debt allowances. `
        + `Sale-comp photography and third-party market rings are not attached — see package gaps.`
      : 'Rent comps appear when underwriting returns a typed unit program.',
    tables: byType.length
      ? [{
          head: ['Type', 'Units', 'Net SF', 'Modeled rent / mo', 'Rent / SF'],
          body: byType.map(t => [
            t.unit_type,
            t.units != null ? String(t.units) : '—',
            t.net_sf != null ? String(Math.round(t.net_sf)) : '—',
            money(t.rent_month),
            t.net_sf && t.rent_month ? `$${(t.rent_month / t.net_sf).toFixed(2)}` : '—',
          ]),
        }]
      : undefined,
    includeStill: true,
    note: 'Institutional rent-comp photography requires a separate market pack.',
  });

  // ── 10. Lease-up / operating — narrative + bottom KPI strip ──
  slides.push({
    kind: 'kpi_band',
    title: 'Lease-up',
    titleLine2: 'and operating forecast',
    narrative: f
      ? `Stabilized NOI is projected at ${moneyM(f.revenue?.stabilized_noi)}`
        + (ops?.egi != null ? ` on EGI of ${moneyM(ops.egi)}` : '')
        + (ops?.noi_margin != null ? ` (${pct(ops.noi_margin, 0)} NOI margin)` : '')
        + (f.revenue?.lease_up_months != null
          ? `. Physical occupancy is modeled to stabilize over ${f.revenue.lease_up_months} months`
          : '')
        + (f.revenue?.hold_years != null ? ` within a ${f.revenue.hold_years}-year hold.` : '.')
      : 'Operating forecast appears when the proforma is priced.',
    callouts: [
      { label: 'Stabilized NOI', value: money(f?.revenue?.stabilized_noi) },
      { label: 'EGI', value: money(ops?.egi) },
      { label: 'OpEx', value: money(ops?.total_expenses) },
      { label: 'NOI margin', value: pct(ops?.noi_margin, 0) },
      { label: 'Lease-up', value: f?.revenue?.lease_up_months != null ? `${f.revenue.lease_up_months} mo` : '—' },
    ],
    includeStill: true,
    note: 'Year-average cash flows are on the Five-year cash flow slide.',
  });

  // ── 11. Capital budget — one table, no KPI cards ──
  const budget = f?.budget ?? [];
  slides.push({
    kind: 'budget',
    title: 'Capital',
    titleLine2: 'improvement budget',
    narrative: f
      ? `The ${moneyM(f.uses?.total_uses)} program covers land, vertical construction, soft costs, fees and reserves for this ground-up scheme.`
      : 'Budget lines appear when underwriting returns a detailed budget.',
    tables: budget.length
      ? [{
          head: ['Line', 'Qty', 'Unit', 'Rate', 'Amount'],
          body: budget.slice(0, 12).map(b => [
            b.line,
            b.qty != null ? String(b.qty) : '—',
            b.qty_unit ?? '—',
            b.rate != null ? money(b.rate) : '—',
            money(b.amount),
          ]),
        }]
      : [{
          head: ['Line', 'Amount', 'Per unit'],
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
        }],
    note: 'Initial spending prioritizes vertical delivery; reserves cover interest and lease-up deficit.',
  });

  // ── 12. Sources & uses ──
  slides.push({
    kind: 'sources_uses',
    title: 'Sources',
    titleLine2: '& uses',
    narrative: f
      ? `The proposed capitalization includes ${moneyM(f.sources?.senior_debt_peak)} of senior financing and ${moneyM(f.sources?.equity)} of equity.`
        + ` Reserves total ${moneyM(sumNullable(f.uses?.interest_reserve, f.uses?.operating_deficit))}. Financing terms are underwriting assumptions.`
      : 'Sources and uses appear when the proforma is priced.',
    tables: [
      {
        head: ['Uses', 'Amount', 'Per unit'],
        body: [
          ['Land', money(f?.uses?.land), perUnit(f, f?.uses?.land ?? null)],
          ['Building', money(f?.uses?.building), perUnit(f, f?.uses?.building ?? null)],
          ['Soft costs', money(f?.uses?.soft_costs), perUnit(f, f?.uses?.soft_costs ?? null)],
          ['Fees', money(sumNullable(f?.uses?.city_fees, f?.uses?.developer_fee, f?.uses?.financing_fee)), '—'],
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

  // ── 13. Section break: cash flow ──
  slides.push({
    kind: 'section_break',
    title: 'Five-year',
    titleLine2: 'cash flow forecast',
    includeStill: true,
  });

  // ── 14. Cash flow table only ──
  const years = f?.by_year ?? [];
  slides.push({
    kind: 'cashflow',
    title: 'Cash flow',
    titleLine2: 'by year',
    narrative: years.length
      ? 'Costs, revenue and equity cash flow for the modeled hold period.'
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
    note: f?.revenue?.hold_years != null
      ? `${f.revenue.hold_years}-year hold. Figures are preliminary model output.`
      : 'Figures are preliminary model output.',
  });

  // ── 15. Returns — giant KPIs + sensitivity (no separate waterfall chart) ──
  const scenarios = f?.scenarios ?? [];
  slides.push({
    kind: 'returns',
    title: 'Projected returns',
    titleLine2: '& exit',
    subtitle: 'Deal returns are before promote; LP net returns are after the modeled waterfall when available.',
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
    narrative: lp
      ? `LP equity of ${moneyM(lp.equity)} is modeled to ${pct(lp.irr_annual, 1)} IRR / ${mult(lp.equity_multiple)} after promote`
        + (f?.waterfall?.gp_promote != null ? ` (GP promote ${moneyM(f.waterfall.gp_promote)}).` : '.')
      : 'Waterfall and promote detail appear when underwriting returns them.',
    note: 'Sponsor projections, not a guarantee. All financials preliminary and subject to change.',
  });

  // ── 16. Risks ──
  const flags = flagLines(f?.flags);
  const riskTable: Array<[string, string, string]> = [
    ...flags.slice(0, 5).map((x): [string, string, string] => [
      x.slice(0, 90),
      'Underwriting flag on this scheme',
      'Confirm basis with sponsor before circulating externally',
    ]),
    ...diligence.slice(0, 5).map((x): [string, string, string] => [
      x.slice(0, 90),
      'Open diligence item',
      'Close or waive in Code Compliance before LP marketing',
    ]),
    [
      'Market / sale-comp photography not attached',
      'Rent support limited to parcel comps',
      'Attach a market pack or third-party study before external LP circulation',
    ],
    [
      'Sponsor track record / team bios not attached',
      'Firm-library content not included in this deck',
      'Insert from the firm library before marketing',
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

  // ── 17. Investment terms + timeline ──
  slides.push({
    kind: 'investment_terms',
    title: 'Investment terms',
    titleLine2: 'and timeline',
    narrative: f
      ? `The total equity requirement is approximately ${moneyM(f.sources?.equity)}`
        + (lp?.equity != null ? `, including modeled LP equity of ${moneyM(lp.equity)}` : '')
        + `. Senior peak is ${moneyM(f.sources?.senior_debt_peak)}`
        + (f.sources?.all_in_rate != null ? ` at about ${pct(f.sources.all_in_rate, 2)} all-in` : '')
        + '.'
      : 'Terms summarize the priced capital stack for this scheme.',
    steps: [
      { n: '01', title: 'Diligence', when: 'Before commitment', detail: 'Title, survey, environmental, plan & code compliance.' },
      { n: '02', title: 'Capitalize', when: 'Close', detail: `Fund ${moneyM(f?.sources?.equity)}; close senior facility.` },
      { n: '03', title: 'Build & lease', when: f?.revenue?.lease_up_months != null ? `Through month ${f.revenue.lease_up_months}` : 'Construction / lease-up', detail: 'Deliver units; stabilize NOI.' },
      { n: '04', title: 'Stabilize', when: f?.revenue?.lease_up_months != null ? `Month ${f.revenue.lease_up_months}` : 'Stabilization', detail: 'Hold at modeled occupancy and NOI.' },
      { n: '05', title: 'Exit', when: f?.revenue?.hold_years != null ? `Year ${f.revenue.hold_years}` : 'Hold exit', detail: 'Refinance or sale per the modeled exit.' },
    ],
    callouts: [
      { label: 'Total equity', value: money(f?.sources?.equity) },
      { label: 'Bridge / senior to cost', value: pct(f?.sources?.debt_share_of_cost, 0) },
      { label: 'To stabilize', value: f?.revenue?.lease_up_months != null ? `${f.revenue.lease_up_months} mo` : '—' },
      { label: 'Projected hold', value: f?.revenue?.hold_years != null ? `${f.revenue.hold_years} yrs` : '—' },
    ],
    rows: [
      ['Preferred return / promote', 'Confirm in LPA'],
      ['LP net IRR (modeled)', pct(lp?.irr_annual, 1)],
      ['LP net multiple (modeled)', mult(lp?.equity_multiple)],
      ['GP promote (modeled)', money(f?.waterfall?.gp_promote)],
      ['All-in rate', pct(f?.sources?.all_in_rate, 2)],
    ],
    note: 'Not an offer to sell securities. Pref, promote tiers and fees are confirmed in the LPA / PPM.',
  });

  return slides;
}
