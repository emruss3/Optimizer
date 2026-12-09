import { conditionalPricing, type PlanFeasibility } from '../api/planFeasibility';
/**
 * Audience-aware OM / investment-deck content model.
 * Each audience gets its own slide map and framing — not a relabeled shared pack.
 * Figures come only from the revision's plan + proforma (and optional compliance / still).
 * No verified-SP, G3/G4, or photoreal claims.
 */
import type { FinancialsResult } from '../api/planFinancials';
import type { OmAudience } from './audiences';
import { OM_AUDIENCE_LABEL, OM_SALE_AUDIENCE_DETAIL } from './audiences';
import { buildNeighborhoodSlides, type OmSaleCase } from './neighborhoodDeck';
import { apartmentFloorViewSlide, buildLpInstitutionalSlides, omDisclaimerPrims, omTitlePrims } from './lpInstitutional';
import {
  formatOmAddress,
  formatOmSchemeName,
  humanizeProduct,
  omFilePlace,
} from './omCopy';
import type { ProformaSources } from '../finance/sources';
import { omMediaManifest, packHasImpressions, type OmHeroPack } from './omHero';
import type { OmElevationPlate, OmFloorPlanPlate } from './omMedia';
import type { OmApartmentFloorView } from './apartmentFloorView';
import type { OmPrim } from './omPrims';

/** What the plan on the sheet holds, for the property pages: every figure is the drawing's own. */
export interface OmProgramFacts {
  units?: number | null;
  /** Gross building area, square feet. */
  gsf?: number | null;
  stories?: number | null;
  /** Parking spaces drawn. */
  stalls?: number | null;
  buildings?: number | null;
}

export interface OmDeckInput {
  productKind?: 'sf' | 'th' | 'mf' | null;
  saleCase?: OmSaleCase | null;
  saleBlockReason?: string | null;
  designProductLabel?: string | null;
  feasibility?: PlanFeasibility;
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
  /** Schematic floor-plan plates from assigned concept homes (optional). */
  floorPlans?: OmFloorPlanPlate[] | null;
  homeAppendixLimited?: boolean;
  apartmentFloorView?: OmApartmentFloorView | null;
  /** Catalogue elevation stills for assigned concept homes (optional). */
  elevations?: OmElevationPlate[] | null;
  financials: FinancialsResult | null;
  pricingReceipt?: string | null;
  pricingBasis?: string | null;
  internalDraft?: boolean;
  /** Open compliance / diligence labels for the IC deck. */
  openDiligence?: string[];
  siteAccess?: { drawn: number | null; modeled: number | null; required: number | null;
    driveway: { maxPct: number; limitPct: number } | null; continuousRouteVerified: boolean };
  /** Extra free-text notes (deal thesis) — optional. */
  thesis?: string | null;
  /** The pictures taken for this project (om/omHero): model views and location maps. */
  media?: OmHeroPack | null;
  /** The database rows behind the proforma: market statistics, metro rents, the rent comps around the parcel. */
  sources?: ProformaSources | null;
  /** The plan's own counts. */
  program?: OmProgramFacts | null;
}

export type OmSlideKind =
  | 'title'
  | 'overview'
  | 'program'
  | 'sources_uses'
  | 'cashflow'
  | 'returns'
  | 'equity_ask'
  | 'waterfall'
  | 'loan_request'
  | 'bank_coverage'
  | 'construction_reserves'
  | 'mezz_position'
  | 'pref_position'
  | 'refinance_path'
  | 'ic_memo'
  | 'sensitivity'
  | 'basis'
  | 'site_context'
  | 'operations'
  | 'budget'
  | 'section_break'
  | 'investment_terms'
  | 'module_gap'
  | 'pricing_band'
  | 'kpi_band'
  | 'hero_media'
  | 'floor_plans'
  | 'elevations'
  | 'location'
  | 'property'
  | 'unit_mix'
  | 'site_today'
  | 'design'
  | 'development_plan'
  | 'rental_market'
  | 'rent_comps'
  | 'lease_up'
  | 'risks'
  | 'disclaimer';

export interface OmMediaPlate {
  label: string;
  /** Raw SVG markup or data URL. */
  svg?: string;
  /** Image data URL or public path. */
  image?: string;
}

export interface OmSlide {
  kind: OmSlideKind;
  title: string;
  /** Optional second title line (Callington split headline). */
  titleLine2?: string;
  subtitle?: string;
  /** Lead paragraph under the headline (investment-memo prose). */
  narrative?: string;
  bullets?: string[];
  rows?: Array<[string, string]>;
  tables?: Array<{ head: string[]; body: string[][] }>;
  callouts?: Array<{ label: string; value: string }>;
  /** Right-rail panels on overview-style slides. */
  rails?: Array<{ title: string; rows: Array<[string, string]>; bullets?: string[] }>;
  /** Numbered business-plan steps (Acquire → Reset → Lease → Exit). */
  steps?: Array<{ n: string; title: string; when: string; detail: string }>;
  /** Risk | assumption | mitigation rows. */
  riskTable?: Array<[string, string, string]>;
  /** Floor-plan / elevation plates for media slides. */
  plates?: OmMediaPlate[];
  note?: string;
  includePlan?: boolean;
  includeStill?: boolean;
  /**
   * The slide laid out in primitives (om/omPrims). When present, the PPTX writer and the preview both draw exactly
   * this and nothing else; the fields above remain as the slide's content in words.
   */
  prims?: OmPrim[];
  /** Sheet colour behind the primitives, hex without '#'; cream when absent. */
  bg?: string;
}

export interface OmDeckModel {
  audience: OmAudience;
  audienceLabel: string;
  fileStem: string;
  slides: OmSlide[];
  gaps: string[];
  mediaManifest?: string;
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

function fileStem(address: string, audience: OmAudience, revision?: string | null, receipt?: string | null): string {
  const rev = revision?.replace(/[^A-Za-z0-9_-]/g, '');
  const hash = receipt?.replace(/[^A-Za-z0-9_-]/g, '');
  return [`${omFilePlace(address)}-${audience}-OM`, rev && `rev-${rev}`, hash && `case-${hash}`].filter(Boolean).join('-');
}

/** Residual equity after senior peak — used as mezz/pref cushion proxy until stack fields exist. */
function equityCushion(f: FinancialsResult | null): number | null {
  const equity = f?.sources?.equity;
  return equity != null && Number.isFinite(equity) ? equity : null;
}

function seniorAttach(f: FinancialsResult | null): number | null {
  const share = f?.sources?.debt_share_of_cost;
  if (share != null && Number.isFinite(share)) return share;
  const senior = f?.sources?.senior_debt_peak;
  const total = f?.uses?.total_uses;
  if (senior != null && total != null && total > 0) return senior / total;
  return null;
}

export function isForSaleOm(input: OmDeckInput) {
  return input.productKind === 'sf' || input.productKind === 'th' || input.financials?.model === 'detailed rolling for-sale';
}

function titleSlide(input: OmDeckInput): OmSlide {
  const forSale = isForSaleOm(input);
  const pricedUnits = input.financials?.units ?? input.financials?.unit_program?.units;
  const units = input.program?.units ?? pricedUnits;
  const product = input.designProductLabel ?? humanizeProduct(input.financials?.product ?? input.financials?.model);
  const scheme = formatOmSchemeName(input.schemeName);
  // Callington title is full-bleed photography + display address — still rides along when present.
  const placeBits = [
    input.zoning ? `Zoning ${input.zoning}` : null,
    input.acres != null ? `${input.acres.toFixed(2)} ac` : null,
    units != null ? `${units} proposed ${forSale ? (input.productKind === 'th' ? 'townhomes' : 'homes') : 'units'}` : null,
    pricedUnits != null && pricedUnits !== units ? `${pricedUnits} priced` : null,
    scheme,
    input.revision ? `Rev ${input.revision}` : null,
    input.financials?.active_case ?? null,
    input.pricingReceipt ? `Pricing ${input.pricingReceipt}` : null,
    input.feasibility ? conditionalPricing(input.feasibility) : null,
  ].filter(Boolean).join(' · ');

  // Stack the street address Callington-style when possible ("1710" / "Meharry Blvd").
  const addr = formatOmAddress(input.address);
  const addrParts = addr.split(/\s+/);
  let title = addr;
  let titleLine2: string | undefined;
  if (addrParts.length >= 2 && addrParts[0] && /^\d/.test(addrParts[0])) {
    title = addrParts[0];
    titleLine2 = addrParts.slice(1).join(' ');
  }

  const unitPhrase = units != null ? `${units}-unit ` : '';
  const framing: Record<OmAudience, { eyebrow: string; thesis: string }> = {
    lp: {
      eyebrow: 'Limited Partner investment package',
      thesis: input.thesis?.trim()
        || `A proposed ${unitPhrase}${product} development: the equity required, the capital plan and the projected investor returns.`,
    },
    bank: {
      eyebrow: 'Senior construction / permanent loan package',
      thesis: input.thesis?.trim()
        || `Senior debt request against a proposed ${unitPhrase}${product} — LTC, DSCR, debt yield and reserves.`,
    },
    mezz: {
      eyebrow: 'Mezzanine / junior debt package',
      thesis: input.thesis?.trim()
        || `Junior capital between senior debt and common equity — attachment, cushion and refinance path.`,
    },
    pref: {
      eyebrow: 'Preferred equity package',
      thesis: input.thesis?.trim()
        || `Preferred equity ahead of common — NOI / exit coverage and redemption framing.`,
    },
    ic: {
      eyebrow: 'Internal investment committee memo',
      thesis: input.thesis?.trim()
        || `IC decision frame for ${scheme} — recommendation inputs, sensitivities and open diligence.`,
    },
  };

  const f = forSale ? {
    eyebrow: `${units === 1 ? 'For-sale home' : 'For-sale neighborhood'} / ${OM_AUDIENCE_LABEL[input.audience]}`,
    thesis: input.thesis?.trim() || (input.saleCase ? OM_SALE_AUDIENCE_DETAIL[input.audience] : 'Proposed for-sale plan. Underwriting is not included.'),
  } : framing[input.audience];
  const slide: OmSlide = {
    kind: 'title',
    title,
    ...(titleLine2 ? { titleLine2 } : {}),
    subtitle: [input.marketLabel?.trim() || null, placeBits].filter(Boolean).join(' · ') || placeBits,
    narrative: [f.thesis, input.pricingBasis].filter(Boolean).join(' '),
    bullets: [f.eyebrow, 'All figures are preliminary and subject to change.'],
    includeStill: true,
  };
  return { ...slide, ...omTitlePrims(slide, input) };
}

function overviewSlide(input: OmDeckInput, f: FinancialsResult | null): OmSlide {
  if (input.audience === 'bank') {
    return {
      kind: 'overview',
      title: 'Borrower & collateral snapshot',
      subtitle: f ? `${f.model ?? 'proforma'} · ${f.version ?? 'engine'}` : 'Proforma not priced for this revision',
      callouts: [
        { label: 'Loan request (senior peak)', value: money(f?.sources?.senior_debt_peak) },
        { label: 'Total cost', value: money(f?.uses?.total_uses) },
        { label: 'LTC', value: pct(f?.sources?.debt_share_of_cost, 1) },
        { label: 'Stabilized NOI', value: money(f?.revenue?.stabilized_noi) },
        { label: 'Debt yield', value: pct(f?.yield_and_coverage?.debt_yield, 2) },
        { label: 'DSCR (IO)', value: f?.yield_and_coverage?.dscr_interest_only != null
          ? f.yield_and_coverage.dscr_interest_only.toFixed(2)
          : '—' },
      ],
      bullets: [
        f?.revenue?.lease_up_months != null
          ? `Lease-up assumed at ${f.revenue.lease_up_months} months (stress for construction interest).`
          : 'Lease-up timing follows the proforma assumptions.',
        'Collateral is the proposed site plan and improvements — not a surveyed as-built package.',
      ],
      includePlan: true,
    };
  }

  if (input.audience === 'mezz') {
    return {
      kind: 'overview',
      title: 'Capital stack context (mezz)',
      subtitle: 'Senior above · residual equity below · mezz size not yet a modeled line',
      callouts: [
        { label: 'Senior peak', value: money(f?.sources?.senior_debt_peak) },
        { label: 'Senior attach', value: pct(seniorAttach(f), 1) },
        { label: 'Equity cushion', value: money(equityCushion(f)) },
        { label: 'Total uses', value: money(f?.uses?.total_uses) },
        { label: 'Stabilized NOI', value: money(f?.revenue?.stabilized_noi) },
        { label: 'Deal IRR', value: pct(f?.returns?.irr_annual, 1) },
      ],
      bullets: [
        'Mezz sits between senior peak and common equity once sized outside the engine.',
        'Figures below are proxies from today’s equity + senior model — not a priced mezz tranche.',
      ],
      includePlan: true,
    };
  }

  if (input.audience === 'pref') {
    return {
      kind: 'overview',
      title: 'Capital stack context (preferred)',
      subtitle: 'Preference ahead of common · coupon / redemption not yet modeled',
      callouts: [
        { label: 'Common equity (proxy)', value: money(f?.sources?.equity) },
        { label: 'Senior peak', value: money(f?.sources?.senior_debt_peak) },
        { label: 'Stabilized NOI', value: money(f?.revenue?.stabilized_noi) },
        { label: 'Sale value', value: money(f?.revenue?.sale_value) },
        { label: 'Value / cost', value: mult(f?.yield_and_coverage?.value_to_cost) },
        { label: 'Deal IRR', value: pct(f?.returns?.irr_annual, 1) },
      ],
      bullets: [
        'Preferred sits senior to common equity and junior to (or alongside) hard debt depending on structure.',
        'LP waterfall figures in this revision are common-equity style, not a preferred instrument.',
      ],
      includePlan: true,
    };
  }

  if (input.audience === 'ic') {
    return {
      kind: 'overview',
      title: 'Deal snapshot for IC',
      subtitle: f ? `${f.model ?? 'proforma'} · ${f.version ?? 'engine'}` : 'Proforma not priced',
      callouts: [
        { label: 'Total uses', value: money(f?.uses?.total_uses) },
        { label: 'Equity', value: money(f?.sources?.equity) },
        { label: 'Senior peak', value: money(f?.sources?.senior_debt_peak) },
        { label: 'Yield on cost', value: pct(f?.yield_and_coverage?.stabilized_yield_on_cost, 2) },
        { label: 'Deal IRR', value: pct(f?.returns?.irr_annual, 1) },
        { label: 'Value / cost', value: mult(f?.yield_and_coverage?.value_to_cost) },
      ],
      bullets: [
        `Scheme ${input.schemeName}${input.revision ? ` · rev ${input.revision}` : ''}.`,
        'Use the memo and sensitivity slides for the recommendation — this page is context only.',
      ],
      includePlan: true,
    };
  }

  // LP — Callington overview shape: narrative + S&U + business plan + right rail
  const units = f?.unit_program?.units ?? f?.units;
  const perUnit = f?.uses?.per_unit
    ?? (f?.uses?.total_uses != null && units ? f.uses.total_uses / units : null);
  const narrative = input.thesis?.trim()
    || (f
      ? `Parcel Proforma is underwriting a proposed ${f.product ?? f.model ?? 'development'} at ${input.address}`
        + ` with total uses of ${money(f.uses?.total_uses)}, equity of ${money(f.sources?.equity)}`
        + ` and senior peak of ${money(f.sources?.senior_debt_peak)}.`
        + (f.revenue?.lease_up_months != null
          ? ` The business plan assumes lease-up over ${f.revenue.lease_up_months} months`
          : '')
        + (f.revenue?.hold_years != null
          ? ` and a ${f.revenue.hold_years}-year hold to exit.`
          : '.')
      : `Proforma is not priced for this revision — figures below show dashes until Financials completes.`);

  return {
    kind: 'overview',
    title: 'Investment overview',
    narrative,
    tables: [
      {
        head: ['Sources', 'Amount'],
        body: [
          ['Equity', money(f?.sources?.equity)],
          ['Senior debt (peak)', money(f?.sources?.senior_debt_peak)],
          ['Debt share of cost', pct(f?.sources?.debt_share_of_cost, 1)],
          ['All-in rate', pct(f?.sources?.all_in_rate, 2)],
        ],
      },
      {
        head: ['Uses', 'Amount'],
        body: [
          ['Land', money(f?.uses?.land)],
          ['Building', money(f?.uses?.building)],
    ...(f?.uses?.sitework != null ? [['Separate site construction', money(f.uses.sitework)] as [string, string]] : []),
          ['Soft + fees', money(
            f?.uses
              ? (f.uses.soft_costs ?? 0) + (f.uses.city_fees ?? 0) + (f.uses.developer_fee ?? 0) + (f.uses.financing_fee ?? 0)
              : null,
          )],
          ['Reserves', money(
            f?.uses
              ? (f.uses.interest_reserve ?? 0) + (f.uses.operating_deficit ?? 0)
              : null,
          )],
          ['Total uses', money(f?.uses?.total_uses)],
        ],
      },
    ],
    steps: [
      {
        n: '01', title: 'Entitle', when: 'Pre-close',
        detail: input.zoning ? `Advance ${input.zoning} site plan through approvals.` : 'Advance site plan through approvals.',
      },
      {
        n: '02', title: 'Build', when: 'Construction',
        detail: `Evaluate delivery of ${units != null ? `the proposed ${units}-unit` : 'the proposed'} program against the budgeted uses.`,
      },
      {
        n: '03', title: 'Lease',
        when: f?.revenue?.lease_up_months != null ? `Months 1 – ${f.revenue.lease_up_months}` : 'Lease-up',
        detail: 'Stabilize occupancy and NOI per the proforma.',
      },
      {
        n: '04', title: 'Exit',
        when: f?.revenue?.hold_years != null ? `Year ${f.revenue.hold_years}` : 'Hold exit',
        detail: f?.revenue?.sale_value != null
          ? `Sale at ${money(f.revenue.sale_value)} model value.`
          : 'Sale on modeled exit NOI / cap.',
      },
    ],
    rails: [
      {
        title: 'The asset',
        rows: [
          ['Units', units != null ? String(units) : '—'],
          ['Land', input.acres != null ? `${input.acres.toFixed(2)} acres` : '—'],
          ['Zoning', input.zoning ?? '—'],
          ['Scheme', input.schemeName],
          ['Product', f?.product ?? f?.model ?? '—'],
        ],
      },
      {
        title: 'The return',
        rows: [
          ['All-in basis', perUnit != null ? `${money(perUnit)} / unit` : '—'],
          ['Stabilized NOI', money(f?.revenue?.stabilized_noi)],
          ['Yield on cost', pct(f?.yield_and_coverage?.stabilized_yield_on_cost, 2)],
          ['Deal IRR', pct(f?.returns?.irr_annual, 1)],
          ['Deal multiple', mult(f?.returns?.equity_multiple)],
          ['LP IRR', pct(f?.waterfall?.lp?.irr_annual, 1)],
          ['LP multiple', mult(f?.waterfall?.lp?.equity_multiple)],
        ],
      },
    ],
    note: 'All financials are preliminary model output and subject to change.',
    includePlan: true,
  };
}

function equityAskSlide(f: FinancialsResult | null): OmSlide {
  const lp = f?.waterfall?.lp;
  return {
    kind: 'equity_ask',
    title: 'Equity ask & use of proceeds',
    subtitle: 'What LPs are being asked to fund in this revision',
    callouts: [
      { label: 'Equity ask', value: money(f?.sources?.equity) },
      { label: 'LP equity (waterfall)', value: money(lp?.equity) },
      { label: 'Total uses', value: money(f?.uses?.total_uses) },
      { label: 'Senior peak', value: money(f?.sources?.senior_debt_peak) },
    ],
    rows: [
      ['Land', money(f?.uses?.land)],
      ['Building', money(f?.uses?.building)],
    ...(f?.uses?.sitework != null ? [['Separate site construction', money(f.uses.sitework)] as [string, string]] : []),
      ['Soft costs', money(f?.uses?.soft_costs)],
      ['Interest reserve', money(f?.uses?.interest_reserve)],
      ['Operating deficit', money(f?.uses?.operating_deficit)],
      ['Developer fee', money(f?.uses?.developer_fee)],
    ],
    note: 'Closing mechanics, capital calls, and preferred return hurdles belong in the PPM / LPA — not this model deck.',
  };
}

function waterfallSlide(f: FinancialsResult | null): OmSlide {
  const lp = f?.waterfall?.lp;
  return {
    kind: 'waterfall',
    title: 'Waterfall & promote',
    subtitle: 'LP economics after the engine waterfall (when returned)',
    callouts: [
      { label: 'LP IRR', value: pct(lp?.irr_annual, 1) },
      { label: 'LP multiple', value: mult(lp?.equity_multiple) },
      { label: 'LP profit', value: money(lp?.profit) },
      { label: 'GP promote', value: money(f?.waterfall?.gp_promote) },
      { label: 'To GP (incl. fee)', value: money(f?.waterfall?.total_to_gp) },
      { label: 'Dev fee in budget', value: money(f?.waterfall?.developer_fee_in_budget) },
    ],
    bullets: [
      lp
        ? 'LP figures are after promote when the engine returns a waterfall.'
        : 'Waterfall / promote detail appears when the proforma returns it — deal IRR is shown on the returns slide.',
      'Deal-level IRR / multiple on the next slide are before promote.',
    ],
  };
}

function loanRequestSlide(f: FinancialsResult | null): OmSlide {
  return {
    kind: 'loan_request',
    title: 'Loan request',
    subtitle: 'Senior facility sizing from this revision’s peak debt',
    callouts: [
      { label: 'Requested senior', value: money(f?.sources?.senior_debt_peak) },
      { label: 'LTC', value: pct(f?.sources?.debt_share_of_cost, 1) },
      { label: 'All-in rate', value: pct(f?.sources?.all_in_rate, 2) },
      { label: 'Interest reserve', value: money(f?.uses?.interest_reserve) },
    ],
    rows: [
      ['Total development cost', money(f?.uses?.total_uses)],
      ['Borrower equity', money(f?.sources?.equity)],
      ['Stabilized NOI', money(f?.revenue?.stabilized_noi)],
      ['Debt yield', pct(f?.yield_and_coverage?.debt_yield, 2)],
      ['DSCR (IO)', f?.yield_and_coverage?.dscr_interest_only != null
        ? f.yield_and_coverage.dscr_interest_only.toFixed(2)
        : '—'],
    ],
    note: 'This is an engine peak-debt figure, not a credit-approved commitment or term sheet.',
  };
}

function constructionReservesSlide(f: FinancialsResult | null): OmSlide {
  return {
    kind: 'construction_reserves',
    title: 'Construction draws & reserves',
    subtitle: 'Lender-facing cost and reserve lines from the proforma',
    callouts: [
      { label: 'Building', value: money(f?.uses?.building) },
      { label: 'Soft costs', value: money(f?.uses?.soft_costs) },
      { label: 'Interest reserve', value: money(f?.uses?.interest_reserve) },
      { label: 'Op. deficit reserve', value: money(f?.uses?.operating_deficit) },
    ],
    rows: [
      ['Land', money(f?.uses?.land)],
      ['City fees', money(f?.uses?.city_fees)],
      ['Financing fee', money(f?.uses?.financing_fee)],
      ['Developer fee', money(f?.uses?.developer_fee)],
      ['Interest paid from ops', money(f?.uses?.interest_paid_from_operations)],
      ['Total uses', money(f?.uses?.total_uses)],
    ],
    note: 'Monthly draw schedules and retainage are not generated; these are budget aggregates.',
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
  const bankish = input.audience === 'bank';
  return {
    kind: 'program',
    title: bankish ? 'Collateral — unit program' : 'Property & unit program',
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
    note: bankish
      ? 'Rent roll support is from the proforma’s comps; appraisal and lease-up stress are separate.'
      : f?.unit_program?.n_comps
        ? 'Rents are from the proforma’s comp set for this parcel; not a full market study.'
        : 'Unit rents appear when the proforma returns a typed program.',
  };
}

function sourcesUsesSlide(audience: OmAudience, f: FinancialsResult | null): OmSlide {
  const uses: Array<[string, string]> = [
    ['Land', money(f?.uses?.land)],
    ['Building', money(f?.uses?.building)],
    ...(f?.uses?.sitework != null ? [['Separate site construction', money(f.uses.sitework)] as [string, string]] : []),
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
  const noteByAudience: Record<OmAudience, string> = {
    lp: 'Equity + senior peak fund the plan today. LP promote lives on the waterfall slide.',
    bank: 'Sources shown for credit context. Promote / LP splits are omitted from this pack.',
    mezz: 'Mezz is not a separate modeled source yet — treat equity as the residual below senior.',
    pref: 'Pref is not a separate modeled source yet — treat equity as common until pref fields ship.',
    ic: 'Capital stack as priced this revision (equity + senior peak).',
  };
  return {
    kind: 'sources_uses',
    title: audience === 'bank' ? 'Sources & uses' : 'Sources',
    titleLine2: audience === 'bank' ? '(credit view)' : '& uses',
    narrative: f
      ? `The proposed capitalization includes ${money(f.sources?.senior_debt_peak)} of senior financing and ${money(f.sources?.equity)} of equity.`
        + (f.uses?.interest_reserve != null || f.uses?.operating_deficit != null
          ? ` The budget includes ${money((f.uses?.interest_reserve ?? 0) + (f.uses?.operating_deficit ?? 0))} for operating and interest reserves.`
          : '')
      : 'Proforma not priced — sources and uses show dashes until Financials completes.',
    tables: [
      { head: ['Uses', 'Amount'], body: uses },
      { head: ['Sources', 'Amount'], body: sources },
    ],
    note: noteByAudience[audience],
  };
}

function cashflowSlide(audience: OmAudience, f: FinancialsResult | null): OmSlide {
  const years = f?.by_year ?? [];
  return {
    kind: 'cashflow',
    title: audience === 'bank' ? 'Operations & lease-up cash flow' : 'Cash flow by year',
    subtitle: audience === 'lp' ? 'Equity cash flow path through hold' : undefined,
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

function returnsSlide(audience: OmAudience, f: FinancialsResult | null): OmSlide {
  const scenarios = f?.scenarios ?? [];
  const lp = f?.waterfall?.lp;
  const isLp = audience === 'lp';
  return {
    kind: 'returns',
    title: isLp ? 'Projected returns' : 'Residual equity returns',
    titleLine2: isLp ? '& exit' : '(context)',
    subtitle: isLp
      ? 'Deal returns before promote; LP net returns after the engine waterfall when returned.'
      : 'Shown for junior / preferred context — not a mezz or pref IRR',
    callouts: isLp
      ? [
          { label: 'Exit NOI', value: money(f?.revenue?.exit_noi) },
          { label: 'Exit value', value: money(f?.revenue?.sale_value) },
          { label: 'Deal IRR', value: pct(f?.returns?.irr_annual, 1) },
          { label: 'Deal multiple', value: mult(f?.returns?.equity_multiple) },
          { label: 'LP net IRR', value: pct(lp?.irr_annual, 1) },
          { label: 'LP net multiple', value: mult(lp?.equity_multiple) },
        ]
      : [
          { label: 'Deal IRR', value: pct(f?.returns?.irr_annual, 1) },
          { label: 'Deal multiple', value: mult(f?.returns?.equity_multiple) },
          { label: 'Equity (residual)', value: money(f?.sources?.equity) },
          { label: 'Profit', value: money(f?.returns?.profit) },
          { label: 'Value / cost', value: mult(f?.yield_and_coverage?.value_to_cost) },
          { label: 'Sale value', value: money(f?.revenue?.sale_value) },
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
    note: isLp
      ? (lp
          ? 'LP figures are after the engine waterfall when returned. Deal figures are before promote.'
          : 'Waterfall / promote detail appears when the proforma returns it.')
      : 'Do not read deal IRR as a mezz or preferred coupon / IRR.',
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

function mezzPositionSlide(f: FinancialsResult | null): OmSlide {
  const attach = seniorAttach(f);
  const cushion = equityCushion(f);
  return {
    kind: 'mezz_position',
    title: 'Mezzanine position',
    subtitle: 'Attachment above senior · residual equity cushion (proxies until mezz fields exist)',
    callouts: [
      { label: 'Senior peak', value: money(f?.sources?.senior_debt_peak) },
      { label: 'Senior attach', value: pct(attach, 1) },
      { label: 'Equity cushion', value: money(cushion) },
      { label: 'Total uses', value: money(f?.uses?.total_uses) },
      { label: 'Debt yield (senior)', value: pct(f?.yield_and_coverage?.debt_yield, 2) },
      { label: 'DSCR IO (senior)', value: f?.yield_and_coverage?.dscr_interest_only != null
        ? f.yield_and_coverage.dscr_interest_only.toFixed(2)
        : '—' },
    ],
    bullets: [
      'Today’s engine returns equity + senior peak only — mezz size, current-pay vs PIK, and mezz IRR are not computed.',
      'Use senior attach as the floor of a mezz tranche and equity cushion as the first-loss buffer below it.',
      'Overlay mezz terms outside the app until capital-stack fields ship; do not treat missing mezz as zero.',
    ],
    note: 'This slide is a positioning frame, not a priced mezz commitment.',
  };
}

function prefPositionSlide(f: FinancialsResult | null): OmSlide {
  const noi = f?.revenue?.stabilized_noi;
  const equity = f?.sources?.equity;
  const sale = f?.revenue?.sale_value;
  const noiOnEquity = noi != null && equity != null && equity > 0 ? noi / equity : null;
  const saleOnEquity = sale != null && equity != null && equity > 0 ? sale / equity : null;
  return {
    kind: 'pref_position',
    title: 'Preferred equity position',
    subtitle: 'Seniority vs common · coverage proxies from NOI and exit (coupon not modeled)',
    callouts: [
      { label: 'Common equity (proxy)', value: money(equity) },
      { label: 'Stabilized NOI', value: money(noi) },
      { label: 'NOI / equity', value: pct(noiOnEquity, 1) },
      { label: 'Sale value', value: money(sale) },
      { label: 'Sale / equity', value: mult(saleOnEquity) },
      { label: 'Value / cost', value: mult(f?.yield_and_coverage?.value_to_cost) },
    ],
    bullets: [
      'Preferred coupon, liquidation preference multiple, and redemption schedule are not computed in this revision.',
      'NOI / equity and sale / equity are coverage proxies for a preferred ask sized against today’s common equity line.',
      'LP waterfall figures (if any) remain common-equity style — not a preferred instrument.',
    ],
    note: 'Honest gap: do not treat missing pref terms as a 0% coupon.',
  };
}

function refinancePathSlide(f: FinancialsResult | null): OmSlide {
  return {
    kind: 'refinance_path',
    title: 'Refinance & takeout path',
    subtitle: 'Relevant for mezz detachment / pref redemption timing',
    callouts: [
      { label: 'Refi loan', value: money(f?.refinance?.loan) },
      { label: 'Refi value', value: money(f?.refinance?.value) },
      { label: 'Refi DSCR', value: f?.refinance?.dscr != null ? f.refinance.dscr.toFixed(2) : '—' },
      { label: 'Cash out', value: money(f?.refinance?.cash_out) },
    ],
    rows: [
      ['Refi month', f?.refinance?.month != null ? String(f.refinance.month) : '—'],
      ['Refi rate', pct(f?.refinance?.rate, 2)],
      ['Annual debt service', money(f?.refinance?.annual_debt_service)],
      ['Exit NOI', money(f?.revenue?.exit_noi)],
      ['Sale value', money(f?.revenue?.sale_value)],
    ],
    note: f?.refinance
      ? 'Refinance is on in this run — use it when sizing junior takeout or pref redemption.'
      : 'No refinance returned for this run; junior exit relies on sale / other takeout.',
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
      'Does not assert Specific Plan compliance or photoreal marketing imagery.',
    ],
    callouts: [
      { label: 'Deal IRR', value: pct(f?.returns?.irr_annual, 1) },
      { label: 'Equity', value: money(f?.sources?.equity) },
      { label: 'Senior peak', value: money(f?.sources?.senior_debt_peak) },
      { label: 'Value / cost', value: mult(f?.yield_and_coverage?.value_to_cost) },
    ],
  };
}

function sensitivitySlide(f: FinancialsResult | null): OmSlide {
  const scenarios = f?.scenarios ?? [];
  return {
    kind: 'sensitivity',
    title: 'Exit sensitivity',
    subtitle: 'IC stress cases from the proforma scenario table',
    tables: scenarios.length
      ? [{
          head: ['Case', 'Exit cap', 'Sale', 'Profit', 'IRR', 'Multiple'],
          body: scenarios.map(s => [
            s.case,
            pct(s.exit_cap, 2),
            money(s.sale_value),
            money(s.profit),
            pct(s.irr_annual, 1),
            mult(s.equity_multiple),
          ]),
        }]
      : undefined,
    rows: !scenarios.length
      ? [['Scenarios', 'No bear/base/bull cases returned for this revision.']]
      : undefined,
    callouts: [
      { label: 'Yield on cost', value: pct(f?.yield_and_coverage?.stabilized_yield_on_cost, 2) },
      { label: 'Dev. spread', value: pct(f?.yield_and_coverage?.development_spread, 2) },
      { label: 'Value / cost', value: mult(f?.yield_and_coverage?.value_to_cost) },
    ],
    note: 'Recommendation should state which case IC is underwriting and why.',
  };
}

function risksSlide(audience: OmAudience, f: FinancialsResult | null, openDiligence: string[]): OmSlide {
  const flags = flagLines(f?.flags);
  const riskTable: Array<[string, string, string]> = [
    ...flags.slice(0, 5).map((x): [string, string, string] => [
      x.slice(0, 80),
      'Proforma engine flag on this revision',
      'Confirm basis with owner ruling before circulating externally',
    ]),
    ...openDiligence.slice(0, 5).map((x): [string, string, string] => [
      x.slice(0, 80),
      'Open compliance / diligence label',
      'Close or waive in Code Compliance before LP marketing',
    ]),
  ];
  if (!riskTable.length) {
    riskTable.push([
      'No engine flags or open diligence labels',
      'Re-run Financials and Code Compliance',
      'Do not circulate an empty risk page as clean diligence',
    ]);
  }
  const titles: Record<OmAudience, string> = {
    lp: 'Key risks and outstanding diligence',
    bank: 'Credit risks and outstanding diligence',
    mezz: 'Junior capital risks',
    pref: 'Preferred equity risks',
    ic: 'Open risks before IC approval',
  };
  return {
    kind: 'risks',
    title: titles[audience],
    narrative: 'Each risk is paired with the underwriting assumption it tests and the mitigation or diligence item that addresses it.',
    riskTable,
    note: 'Pair every item with an owner mitigation before external circulation.',
  };
}

function disclaimerSlide(audience: OmAudience, impressions = false, mediaManifest?: string, forSale = false): OmSlide {
  const slide: OmSlide = {
    kind: 'disclaimer',
    title: 'Confidentiality and disclaimer',
    ...(mediaManifest ? { note: mediaManifest } : {}),
    bullets: [
      `This ${OM_AUDIENCE_LABEL[audience]} was prepared by Parcel Proforma for discussion with the recipient only. It is confidential and may not be reproduced or passed on without the sponsor's consent.`,
      'It is not an offer to sell or a solicitation of an offer to buy any security. Any offer will be made only by definitive offering documents, which will govern in the event of any difference from this presentation.',
      forSale
        ? 'Sales prices, closings, costs, funding and returns shown here are projections. They depend on assumptions that may not be realized, and actual results may differ materially.'
        : 'Rents, net operating income, values, internal rates of return and multiples shown here are projections. They rest on assumptions that may not be realised, and actual results may differ materially.',
      impressions
        ? 'Site plans, building views and maps illustrate a proposed development that has not been surveyed, approved or built. This deck includes AI-assisted renderings of the proposed plan. Materials, planting, sky and surroundings are illustrative. The renderings are not photographs or final architecture.'
        : 'Site plans, building views and maps illustrate a proposed development that has not been surveyed, approved or built. The building views are drawn from a massing model; they are not photographs or final architecture.',
      'Recipients should make their own investigation of the property and the market and consult their own legal, tax and financial advisers before making any investment decision.',
    ],
  };
  return { ...slide, prims: omDisclaimerPrims(slide) };
}

export function buildOmDeckModel(input: OmDeckInput): OmDeckModel {
  const f = input.financials?.available ? input.financials : null;
  const gaps: string[] = [];
  if (isForSaleOm(input)) {
    if (!input.saleCase) gaps.push(input.saleBlockReason ?? 'No selected for-sale proforma. The design package excludes projections.');
    if (!input.planSvg) gaps.push('No site-plan plate for this revision.');
    if (input.homeAppendixLimited) gaps.push('Floor-plan appendix is limited to four representative assigned designs.');
    if (!input.media?.cover && !input.stillDataUrl) gaps.push('No cover render. The deck uses a text cover.');
    const pages = buildNeighborhoodSlides(input);
    // Describe only pictures actually published. In particular this is never the rental comp map.
    const used = new Set(pages.flatMap(page => (page.prims ?? []).flatMap(p => p.t === 'img' ? [p.src] : [])));
    const shown = {
      cover: input.media?.cover ?? null,
      street: input.media?.street && used.has(input.media.street.src) ? input.media.street : null,
      approach: input.media?.approach && used.has(input.media.approach.src) ? input.media.approach : null,
      locator: input.media?.locator && used.has(input.media.locator.src) ? input.media.locator : null,
    };
    const mediaManifest = omMediaManifest(shown, !!input.stillDataUrl);
    return {
      audience: input.audience, audienceLabel: OM_AUDIENCE_LABEL[input.audience],
      fileStem: fileStem(input.address, input.audience, input.revision, input.pricingReceipt),
      slides: [
        titleSlide(input), ...pages,
        disclaimerSlide(input.audience, packHasImpressions(shown), mediaManifest, true),
      ],
      gaps, mediaManifest,
    };
  }
  if (!f) gaps.push('Proforma is not priced — figures show dashes until underwriting is complete.');
  if (!input.planSvg) gaps.push('Site plan drawing is not yet included.');
  if (!input.stillDataUrl && !input.media?.cover) gaps.push('Aerial massing still is not yet included.');
  if (!input.floorPlans?.length) {
    gaps.push('Home floor plans are included when home designs are placed on the lots.');
  }
  if (!input.elevations?.length) {
    gaps.push('Elevation studies are included when home designs with elevation packs are placed.');
  }
  if (input.audience === 'mezz') {
    gaps.push('Mezz size / pay structure not modeled — position framed from senior + equity proxies.');
  }
  if (input.audience === 'pref') {
    gaps.push('Pref coupon / preference not modeled — coverage framed from NOI and exit vs equity.');
  }
  if (input.audience === 'lp') {
    if (!input.media?.locator) gaps.push('Location map is not yet included.');
    if (!input.sources?.comps?.length) gaps.push('Rent comparables are not yet included — no comp set is on file for this parcel.');
    gaps.push('Market demographics and sale-comp photography are not yet included — rent support is from nearby comps only.');
    gaps.push('Sponsor track record and team bios can be inserted from the firm library before external marketing.');
    gaps.push('Amenity photography appendix can be added once selected renders are available.');
  }

  const diligence = input.openDiligence ?? [];
  const slides: OmSlide[] = [titleSlide(input)];

  if (input.audience === 'ic') {
    slides.push(icMemoSlide(input, f));
    slides.push(overviewSlide(input, f));
    slides.push(sensitivitySlide(f));
    slides.push(sourcesUsesSlide('ic', f));
    slides.push(risksSlide('ic', f, diligence));
  } else if (input.audience === 'bank') {
    slides.push(loanRequestSlide(f));
    slides.push(overviewSlide(input, f));
    slides.push(bankCoverageSlide(f));
    slides.push(constructionReservesSlide(f));
    slides.push(programSlide(input, f));
    slides.push(sourcesUsesSlide('bank', f));
    slides.push(cashflowSlide('bank', f));
    slides.push(risksSlide('bank', f, diligence));
  } else if (input.audience === 'mezz') {
    slides.push(mezzPositionSlide(f));
    slides.push(overviewSlide(input, f));
    slides.push(bankCoverageSlide(f));
    slides.push(refinancePathSlide(f));
    slides.push(sourcesUsesSlide('mezz', f));
    slides.push(returnsSlide('mezz', f));
    slides.push(risksSlide('mezz', f, diligence));
  } else if (input.audience === 'pref') {
    slides.push(prefPositionSlide(f));
    slides.push(overviewSlide(input, f));
    slides.push(refinancePathSlide(f));
    slides.push(sourcesUsesSlide('pref', f));
    slides.push(returnsSlide('pref', f));
    slides.push(programSlide(input, f));
    slides.push(risksSlide('pref', f, diligence));
  } else {
    // LP — institutional Callington-class sequence (data-driven + designed gaps)
    slides.push(...buildLpInstitutionalSlides(input, f, diligence));
  }

  if (input.apartmentFloorView) {
    const nextAppendix = slides.filter(s=>s.kind==='floor_plans'||s.kind==='elevations').length+1;
    slides.push(apartmentFloorViewSlide(nextAppendix,input.apartmentFloorView));
  }
  const mediaManifest = omMediaManifest(input.media, !!input.stillDataUrl);
  slides.push(disclaimerSlide(input.audience, packHasImpressions(input.media), mediaManifest));

  return {
    audience: input.audience,
    audienceLabel: OM_AUDIENCE_LABEL[input.audience],
    fileStem: fileStem(input.address, input.audience, input.revision, input.pricingReceipt),
    slides,
    gaps,
    mediaManifest,
  };
}
