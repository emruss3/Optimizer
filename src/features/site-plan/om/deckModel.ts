/**
 * Audience-aware OM / investment-deck content model.
 * Figures come only from the revision's plan + proforma (and optional compliance / still).
 * No verified-SP, G3/G4, or photoreal claims.
 */
import type { FinancialsResult } from '../api/planFinancials';
import type { OmAudience } from './audiences';
import { OM_AUDIENCE_LABEL } from './audiences';

export interface OmDeckInput {
  audience: OmAudience;
  address: string;
  schemeName: string;
  revision: string | null;
  zoning: string | null;
  acres: number | null;
  marketLabel?: string | null;
  /** SVG data URL or raw SVG for the plan plate (optional). */
  planSvg?: string | null;
  /** Massing / aerial still as a data URL (optional). */
  stillDataUrl?: string | null;
  financials: FinancialsResult | null;
  /** Open compliance / diligence labels for the IC deck. */
  openDiligence?: string[];
  /** Extra free-text notes (deal thesis) — optional. */
  thesis?: string | null;
}

export type OmSlideKind =
  | 'title'
  | 'overview'
  | 'program'
  | 'sources_uses'
  | 'cashflow'
  | 'returns'
  | 'bank_coverage'
  | 'mezz_pref_note'
  | 'ic_memo'
  | 'risks'
  | 'disclaimer';

export interface OmSlide {
  kind: OmSlideKind;
  title: string;
  subtitle?: string;
  bullets?: string[];
  rows?: Array<[string, string]>;
  tables?: Array<{ head: string[]; body: string[][] }>;
  callouts?: Array<{ label: string; value: string }>;
  note?: string;
  includePlan?: boolean;
  includeStill?: boolean;
}

export interface OmDeckModel {
  audience: OmAudience;
  audienceLabel: string;
  fileStem: string;
  slides: OmSlide[];
  gaps: string[];
}

const money = (n: number | null | undefined): string =>
  n == null || !Number.isFinite(n) ? '—' : n < 0
    ? `($${Math.round(Math.abs(n)).toLocaleString('en-US')})`
    : `$${Math.round(n).toLocaleString('en-US')}`;

const pct = (n: number | null | undefined, digits = 1): string =>
  n == null || !Number.isFinite(n) ? '—' : `${(n * 100).toFixed(digits)}%`;

const mult = (n: number | null | undefined): string =>
  n == null || !Number.isFinite(n) ? '—' : `${n.toFixed(2)}×`;

function flagLines(flags: string[] | undefined): string[] {
  if (!flags?.length) return [];
  return flags
    .map(f => f.replace(/^proxy:\s*/i, '').replace(/^caveat:\s*/i, '').trim())
    .filter(Boolean)
    .slice(0, 8);
}

function fileStem(address: string, audience: OmAudience): string {
  const place = address.replace(/[^\w ]+/g, '').trim().replace(/\s+/g, '-') || 'Parcel';
  return `${place}-${audience}-OM`;
}

function titleSlide(input: OmDeckInput): OmSlide {
  const units = input.financials?.units ?? input.financials?.unit_program?.units;
  const product = input.financials?.product ?? input.financials?.model ?? 'development';
  return {
    kind: 'title',
    title: input.address,
    subtitle: [
      input.marketLabel?.trim() || null,
      input.zoning ? `Zoning ${input.zoning}` : null,
      input.acres != null ? `${input.acres.toFixed(2)} ac` : null,
      units != null ? `${units} units` : null,
      input.schemeName,
    ].filter(Boolean).join(' · '),
    bullets: [
      input.thesis?.trim()
        || `Proposed ${product} underwriting package for ${OM_AUDIENCE_LABEL[input.audience]}.`,
      'All figures are model output from this revision and are preliminary.',
    ],
    includeStill: true,
  };
}

function overviewSlide(input: OmDeckInput, f: FinancialsResult | null): OmSlide {
  const callouts: OmSlide['callouts'] = [
    { label: 'Total uses', value: money(f?.uses?.total_uses) },
    { label: 'Equity', value: money(f?.sources?.equity) },
    { label: 'Senior debt (peak)', value: money(f?.sources?.senior_debt_peak) },
    { label: 'Stabilized NOI', value: money(f?.revenue?.stabilized_noi) },
    { label: 'Yield on cost', value: pct(f?.yield_and_coverage?.stabilized_yield_on_cost, 2) },
    { label: 'Deal IRR', value: pct(f?.returns?.irr_annual, 1) },
  ];
  return {
    kind: 'overview',
    title: 'Investment overview',
    subtitle: f ? `${f.model ?? 'proforma'} · ${f.version ?? 'engine'}` : 'Proforma not priced for this revision',
    callouts,
    bullets: [
      f?.revenue?.lease_up_months != null
        ? `Lease-up assumed at ${f.revenue.lease_up_months} months.`
        : 'Lease-up timing follows the proforma assumptions.',
      f?.revenue?.hold_years != null
        ? `Hold period ${f.revenue.hold_years} years.`
        : 'Hold period follows the Financials options on this revision.',
      'This is a ground-up / site-plan underwriting deck, not a survey or SP verification product.',
    ],
    includePlan: true,
  };
}

function programSlide(input: OmDeckInput, f: FinancialsResult | null): OmSlide {
  const byType = f?.unit_program?.by_type ?? [];
  const body = byType.map(t => [
    t.unit_type,
    t.units != null ? String(t.units) : '—',
    pct(t.share, 0),
    t.net_sf != null ? String(t.net_sf) : '—',
    money(t.rent_month),
  ]);
  return {
    kind: 'program',
    title: 'Property & unit program',
    subtitle: [
      f?.unit_program?.units != null ? `${f.unit_program.units} units financed` : null,
      f?.unit_program?.n_comps != null ? `rents from ${f.unit_program.n_comps} comps` : null,
      input.acres != null ? `${input.acres.toFixed(2)} ac` : null,
    ].filter(Boolean).join(' · ') || undefined,
    tables: body.length
      ? [{ head: ['Type', 'Units', 'Share', 'Net SF', 'Rent / mo'], body }]
      : undefined,
    rows: !body.length
      ? [
          ['Units', f?.units != null ? String(f.units) : '—'],
          ['Product', f?.product ?? f?.model ?? '—'],
          ['Zoning', input.zoning ?? '—'],
        ]
      : undefined,
    note: f?.unit_program?.n_comps
      ? 'Rents are from the proforma’s comp set for this parcel; not a full market study.'
      : 'Unit rents appear when the proforma returns a typed program.',
  };
}

function sourcesUsesSlide(f: FinancialsResult | null): OmSlide {
  const uses: Array<[string, string]> = [
    ['Land', money(f?.uses?.land)],
    ['Building', money(f?.uses?.building)],
    ['Soft costs', money(f?.uses?.soft_costs)],
    ['City fees', money(f?.uses?.city_fees)],
    ['Developer fee', money(f?.uses?.developer_fee)],
    ['Financing fee', money(f?.uses?.financing_fee)],
    ['Interest reserve', money(f?.uses?.interest_reserve)],
    ['Operating deficit', money(f?.uses?.operating_deficit)],
    ['Total uses', money(f?.uses?.total_uses)],
    ...(f?.uses?.per_unit != null ? [['Per unit', money(f.uses.per_unit)] as [string, string]] : []),
  ];
  const sources: Array<[string, string]> = [
    ['Equity', money(f?.sources?.equity)],
    ['Senior debt (peak)', money(f?.sources?.senior_debt_peak)],
    ['Debt share of cost', pct(f?.sources?.debt_share_of_cost, 1)],
    ['All-in rate', pct(f?.sources?.all_in_rate, 2)],
  ];
  return {
    kind: 'sources_uses',
    title: 'Sources & uses',
    tables: [
      { head: ['Uses', 'Amount'], body: uses },
      { head: ['Sources', 'Amount'], body: sources },
    ],
    note: 'Capital stack today is equity + senior peak from the engine. Mezz / pref layers are not separate modeled lines yet.',
  };
}

function cashflowSlide(f: FinancialsResult | null): OmSlide {
  const years = f?.by_year ?? [];
  return {
    kind: 'cashflow',
    title: 'Cash flow by year',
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
    rows: !years.length
      ? [['Cash flow', 'The proforma returned no year-by-year detail for this plan.']]
      : undefined,
    callouts: [
      { label: 'Exit NOI', value: money(f?.revenue?.exit_noi) },
      { label: 'Sale value', value: money(f?.revenue?.sale_value) },
      { label: 'Net proceeds', value: money(f?.revenue?.net_proceeds_and_income) },
    ],
  };
}

function returnsSlide(f: FinancialsResult | null): OmSlide {
  const scenarios = f?.scenarios ?? [];
  const lp = f?.waterfall?.lp;
  return {
    kind: 'returns',
    title: 'Projected returns & exit',
    callouts: [
      { label: 'Deal IRR', value: pct(f?.returns?.irr_annual, 1) },
      { label: 'Deal multiple', value: mult(f?.returns?.equity_multiple) },
      { label: 'LP IRR', value: pct(lp?.irr_annual, 1) },
      { label: 'LP multiple', value: mult(lp?.equity_multiple) },
      { label: 'Profit', value: money(f?.returns?.profit) },
      { label: 'Value / cost', value: mult(f?.yield_and_coverage?.value_to_cost) },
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
      ? 'LP figures are after the engine waterfall when returned. Deal figures are before promote.'
      : 'Waterfall / promote detail appears when the proforma returns it.',
  };
}

function bankCoverageSlide(f: FinancialsResult | null): OmSlide {
  return {
    kind: 'bank_coverage',
    title: 'Senior debt coverage',
    subtitle: 'Bank-facing coverage from the same revision proforma',
    callouts: [
      { label: 'Senior peak', value: money(f?.sources?.senior_debt_peak) },
      { label: 'LTC (debt share)', value: pct(f?.sources?.debt_share_of_cost, 1) },
      { label: 'All-in rate', value: pct(f?.sources?.all_in_rate, 2) },
      { label: 'Debt yield', value: pct(f?.yield_and_coverage?.debt_yield, 2) },
      { label: 'DSCR (IO)', value: f?.yield_and_coverage?.dscr_interest_only != null
        ? f.yield_and_coverage.dscr_interest_only.toFixed(2)
        : '—' },
      { label: 'Interest reserve', value: money(f?.uses?.interest_reserve) },
    ],
    rows: [
      ['Total development cost', money(f?.uses?.total_uses)],
      ['Stabilized NOI', money(f?.revenue?.stabilized_noi)],
      ['Operating deficit (uses)', money(f?.uses?.operating_deficit)],
      ['Refinance loan', money(f?.refinance?.loan)],
      ['Refinance DSCR', f?.refinance?.dscr != null ? f.refinance.dscr.toFixed(2) : '—'],
    ],
    note: 'Covenant schedules and lender term sheets are not generated; these are engine coverage metrics only.',
  };
}

function mezzPrefNote(audience: OmAudience): OmSlide {
  const isMezz = audience === 'mezz';
  return {
    kind: 'mezz_pref_note',
    title: isMezz ? 'Mezzanine layer' : 'Preferred equity layer',
    subtitle: 'Not yet a first-class capital-stack input in Parcel Proforma',
    bullets: isMezz
      ? [
          'Today’s model returns equity + senior peak only.',
          'Mezz size, attachment / detachment, current-pay vs PIK, and mezz IRR are not computed.',
          'Use this deck’s senior coverage and equity cushion slides as the starting point; overlay mezz terms outside the app until stack fields ship.',
        ]
      : [
          'Today’s model returns equity + senior peak only.',
          'Pref coupon, liquidation preference, and redemption are not computed.',
          'LP waterfall figures (when present) are common-equity style, not a preferred instrument.',
        ],
    note: 'Honest gap: do not treat missing mezz/pref lines as zero.',
  };
}

function icMemoSlide(input: OmDeckInput, f: FinancialsResult | null): OmSlide {
  const diligence = input.openDiligence?.filter(Boolean) ?? [];
  return {
    kind: 'ic_memo',
    title: 'Internal IC — recommendation frame',
    subtitle: 'Decision memo from this revision (not a marketed OM)',
    bullets: [
      f?.available
        ? `Model prices total uses at ${money(f.uses?.total_uses)} with yield on cost ${pct(f.yield_and_coverage?.stabilized_yield_on_cost, 2)}.`
        : 'Proforma is not available for this revision — do not approve on missing numbers.',
      `Scheme: ${input.schemeName}${input.revision ? ` · revision ${input.revision}` : ''}.`,
      diligence.length
        ? `Open diligence (${diligence.length}): ${diligence.slice(0, 5).join('; ')}${diligence.length > 5 ? '…' : ''}`
        : 'No open compliance labels were passed into this package.',
      'Does not assert Specific Plan compliance, G3/G4 readiness, or photoreal marketing images.',
    ],
    callouts: [
      { label: 'Deal IRR', value: pct(f?.returns?.irr_annual, 1) },
      { label: 'Equity', value: money(f?.sources?.equity) },
      { label: 'Senior peak', value: money(f?.sources?.senior_debt_peak) },
      { label: 'Value / cost', value: mult(f?.yield_and_coverage?.value_to_cost) },
    ],
  };
}

function risksSlide(f: FinancialsResult | null, openDiligence: string[]): OmSlide {
  const flags = flagLines(f?.flags);
  const bullets = [
    ...flags.map(x => `Model flag: ${x}`),
    ...openDiligence.slice(0, 6).map(x => `Diligence: ${x}`),
  ];
  if (!bullets.length) {
    bullets.push('No engine flags or open diligence labels were attached to this revision.');
    bullets.push('Re-run Financials and Code Compliance before circulating.');
  }
  return {
    kind: 'risks',
    title: 'Key risks & outstanding diligence',
    bullets,
    note: 'Each item should be paired with an underwriting assumption and owner mitigation before external circulation.',
  };
}

function disclaimerSlide(audience: OmAudience): OmSlide {
  return {
    kind: 'disclaimer',
    title: 'Confidentiality & disclaimer',
    bullets: [
      `This ${OM_AUDIENCE_LABEL[audience]} was generated by Parcel Proforma for discussion only.`,
      'It is not an offer to sell securities. Any offer will be made only by definitive offering materials.',
      'Projections (rents, NOI, IRR, multiples, exit values) are illustrative model output and may change.',
      'The deck does not claim survey accuracy, verified Specific Plan compliance, G3/G4 readiness, or photoreal imagery.',
      'Recipients should conduct their own investigation and consult their own advisors.',
    ],
  };
}

/** Build the ordered slide list for an audience from revision inputs. */
export function buildOmDeckModel(input: OmDeckInput): OmDeckModel {
  const f = input.financials?.available ? input.financials : null;
  const gaps: string[] = [];
  if (!f) gaps.push('Proforma not priced — numeric slides show dashes until Financials completes.');
  if (!input.planSvg) gaps.push('Site plan SVG not attached.');
  if (!input.stillDataUrl) gaps.push('Massing / aerial still not attached.');
  if (input.audience === 'mezz' || input.audience === 'pref') {
    gaps.push(`${OM_AUDIENCE_LABEL[input.audience]} is thin until capital-stack fields exist.`);
  }

  const slides: OmSlide[] = [titleSlide(input)];

  if (input.audience === 'ic') {
    slides.push(icMemoSlide(input, f));
    slides.push(overviewSlide(input, f));
    slides.push(sourcesUsesSlide(f));
    slides.push(returnsSlide(f));
    slides.push(risksSlide(f, input.openDiligence ?? []));
  } else if (input.audience === 'bank') {
    slides.push(overviewSlide(input, f));
    slides.push(bankCoverageSlide(f));
    slides.push(sourcesUsesSlide(f));
    slides.push(programSlide(input, f));
    slides.push(cashflowSlide(f));
    slides.push(risksSlide(f, input.openDiligence ?? []));
  } else if (input.audience === 'mezz' || input.audience === 'pref') {
    slides.push(overviewSlide(input, f));
    slides.push(mezzPrefNote(input.audience));
    slides.push(bankCoverageSlide(f));
    slides.push(sourcesUsesSlide(f));
    slides.push(returnsSlide(f));
    slides.push(risksSlide(f, input.openDiligence ?? []));
  } else {
    // LP (reference shape, data-driven subset)
    slides.push(overviewSlide(input, f));
    slides.push(programSlide(input, f));
    slides.push(sourcesUsesSlide(f));
    slides.push(cashflowSlide(f));
    slides.push(returnsSlide(f));
    slides.push(risksSlide(f, input.openDiligence ?? []));
  }

  slides.push(disclaimerSlide(input.audience));

  return {
    audience: input.audience,
    audienceLabel: OM_AUDIENCE_LABEL[input.audience],
    fileStem: fileStem(input.address, input.audience),
    slides,
    gaps,
  };
}
