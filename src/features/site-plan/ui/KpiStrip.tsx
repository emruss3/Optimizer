import React from 'react';
import { AlertTriangle, CheckCircle, XCircle } from 'lucide-react';
import type { SiteMetrics } from '../../../engine/types';
import type { InvestmentAnalysis } from '../../../types/parcel';
import type { MfMoney } from '../api/generateMfPlan';
import { parkingCounts, parkingCountsDisagree, parkingCountsLine, parkingDrawnTotal, parkingSupplyParts, requiredText, stallsAgainstMarketTarget } from './parkingCounts';
import { checkLine, checksCount, type PlanChecks } from '../api/planChecks';

/** Financial UI parked by directive — computation dormant, not deleted. */
const SHOW_YIELD_CHIP = false;

const Stat: React.FC<{ label: string; value: string; alert?: boolean }> = ({ label, value, alert }) => (
  <div className="flex flex-col items-start min-w-[64px] flex-shrink-0 whitespace-nowrap">
    <span className="text-[10px] uppercase tracking-wide text-gray-500">{label}</span>
    <span className={`text-sm font-semibold tabular-nums ${alert ? 'text-red-600' : 'text-gray-900'}`}>
      {value}
    </span>
  </div>
);

/**
 * Always-visible KPI strip over the canvas. These values come straight from
 * the deterministic engine and update live during drags/slider moves — the
 * TestFit-style "numbers tick while you design" readout.
 */
/** Hard-constraint clamps the generators emit: any of these present means the
 *  plan hit a legal/parking wall — the badge must not read green. */
const HARD_CLAMP_FLAGS: Record<string, string> = {
  parking_below_ratio: 'parking short',
  parking_limited: 'parking-limited: units trimmed',
  floors_clamped_by_far: 'FAR-clamped',
  density_clamped_units: 'density-clamped',
  coverage_cap_reached: 'coverage-capped',
  unit_cap_reached_min_lot_or_density: 'unit-capped',
  // Pinned best-effort (dynamic edits): softened caps read as constraints…
  parking_caps_units_below_program_min: 'units capped by parking',
  unit_gsf_out_of_band_pinned: 'unit size out of band',
  // …while EXCEEDED caps become red violations via the workspace mapping.
};


/**
 * The KPI strip's Stalls figure and its hover line, from the plan's one parking record (ui/parkingCounts; NUM-9):
 * drawn (surface and garage levels together) over required, with a 0 the code requires shown as 0, never as
 * "not evaluated". Exported for the tie-out tests.
 */
export function stallsStat(metrics: SiteMetrics) {
  const counts = parkingCounts(metrics);
  // Unknown provided is not zero: schematic/modeled claims must not read as 0/N.
  const stallsProvided = metrics.stallsProvided
    ?? (counts.structured != null ? counts.structured + (counts.drawn ?? 0) : null)
    ?? counts.drawn
    ?? 0;
  const stallsRequired = metrics.stallsRequired ?? 0;
  const hasAuthoritativeSupply = metrics.stallsProvided != null
    || counts.structured != null
    || counts.drawn != null;
  const parkingShort = hasAuthoritativeSupply && stallsRequired > 0 && stallsProvided < stallsRequired;
  const parkingUnverified = metrics.parkingStatus === 'needs_verification';
  const parkingNotEvaluated = metrics.parkingStatus === 'not_evaluated';
  const title = parkingUnverified
    ? `Parking needs verification: ${metrics.parkingStatusReason ?? 'the drawn bays and the engine\'s summary disagree'}.`
    : parkingNotEvaluated
      ? `Parking requirement not evaluated: ${metrics.parkingStatusReason ?? 'no requirement was computed for this sketch'}.`
      : parkingCountsLine(counts) ?? undefined;
  // drawn over required by code; how many of the drawn pass the surface screen is in the counts line, never the figure
  // (1011 21st Ave N: "STALLS 0 / 108 modeled" over 145 drawn stalls, the 108 a market target)
  const value = parkingCountsDisagree(counts)
      ? parkingDrawnTotal(counts) == null ? `— / ${counts.required ?? 'not evaluated'}` : `${parkingDrawnTotal(counts)} drawn · ${counts.required ?? '—'} req.`
      : parkingNotEvaluated
        ? `${hasAuthoritativeSupply ? stallsProvided : '—'} / not evaluated`
        // Modeled/schematic-only (or unknown) supply must not coerce to "0 / N"
        // when parking is evaluated (535 Main P0 follow-up).
        : hasAuthoritativeSupply
          ? `${stallsProvided} / ${stallsRequired}`
          : (parkingSupplyParts(counts).length > 0
              ? (parkingCountsLine(counts) ?? `— / ${stallsRequired}`)
              : `— / ${stallsRequired}`);
  // A multifamily plan is parked (owner, 2026-12-11: "For multifamily, the reality is that you need parking"): where the
  // code requires none, the market target is the parking the plan provides for, so the figure is drawn against it as
  // well as against the code's 0, and its tone is whether the drawn stalls meet the target, not 95 against 0 (1011
  // 21st Ave N: "95 drawn · 0 req." in red over a header that said parking did not limit the homes).
  // the one reading the header's limit line also states (ui/parkingCounts stallsAgainstMarketTarget)
  const { drawn: drawnTotal, target, targetHomes } = stallsAgainstMarketTarget(metrics);
  if (target != null && drawnTotal != null) {
    const short = target - drawnTotal;
    // a target the engine set for its first layout's homes is said as such: it is not the parking this plan's homes need
    // at the market ratio (1011 21st Ave N: 108 stalls for the 72 homes first laid out, where the plan has 127)
    const forHomes = targetHomes != null && metrics.totalUnits != null && targetHomes !== Math.round(metrics.totalUnits)
      ? ` (set for the ${targetHomes.toLocaleString()} homes the engine first laid out; this plan has ${Math.round(metrics.totalUnits).toLocaleString()})` : '';
    const targetLine = `${drawnTotal.toLocaleString()} stalls drawn against a ${target.toLocaleString()}-stall market target${forHomes}, ${short > 0 ? `${short.toLocaleString()} short of it` : 'which they meet'}; ${requiredText(counts)}.`;
    return {
      counts, stallsProvided, stallsRequired, hasAuthoritativeSupply, parkingShort, parkingUnverified, parkingNotEvaluated,
      value: `${drawnTotal.toLocaleString()} drawn · ${target.toLocaleString()} market target · 0 required by code`,
      title: parkingUnverified ? `${targetLine} ${title}` : `${targetLine}${title ? ` ${title}` : ''}`,
      marketTarget: target, alert: short > 0,
    };
  }
  return { counts, stallsProvided, stallsRequired, hasAuthoritativeSupply, parkingShort, parkingUnverified, parkingNotEvaluated, value, title, marketTarget: null, alert: parkingShort || parkingUnverified };
}

/**
 * The KPI strip's "Parking" adequacy figure (seed_v2: the generator's own shares of the placed and max-target need),
 * with the stalls named the same as the Stalls figure: drawn, against the count the code requires, and the max-target
 * need named as a target, not a requirement (NUM-9). Null when the generator gives no share. Exported for the tie-out.
 */
export function adequacyStat(metrics: SiteMetrics) {
  const pctPlaced = metrics.parkingPctOfPlacedNeed;
  if (typeof pctPlaced !== 'number') return null;
  const pctMax = metrics.parkingPctOfMaxNeed;
  const { stallsProvided, counts } = stallsStat(metrics);
  const required = counts.required;
  const target = metrics.parkingStallsTargetAtMax;
  const title = `Adequacy vs ambition: ${stallsProvided.toLocaleString()} stalls drawn cover ${pctPlaced}% of the placed program's need (${
    required != null ? `${required.toLocaleString()} required by code` : 'requirement not evaluated'})${
    typeof pctMax === 'number' ? ` and ${pctMax}% of the max-target need (${typeof target === 'number' ? `${target.toLocaleString()} stalls, a target, not required` : 'not stated'})` : ''
  }${metrics.parkingStrategy ? ` · strategy: ${metrics.parkingStrategy.replace(/_/g, ' ')}` : ''}`;
  const value = `${Math.round(pctPlaced)}% placed${typeof pctMax === 'number' ? ` · ${Math.round(pctMax)}% max` : ''}`;
  return { title, value, alert: pctPlaced < 100 };
}

const KpiStrip: React.FC<{
  metrics: SiteMetrics | null;
  investment: InvestmentAnalysis | null;
  /** A3: local-sales valuation of the current scheme (server-computed) */
  money?: MfMoney | null;
  /** The plan's proforma, once priced (Financials tab): its yield on cost takes the place of the for-sale margin,
   *  because yield on cost decides the best-return plan (owner, 11-30) and the two models would otherwise disagree. */
  proforma?: { yieldOnCost: number | null; model: string | null; landBasis?: string | null } | null;
  /** Generator flags for the active plan — the badge consumes hard clamps */
  planFlags?: string[];
  /** Achieved GSF / max-buildout GSF, 0–100+ (SF-first objective) */
  utilizationPct?: number | null;
  /** A by-right subdivision is on the sheet: its numbers are lots and du/ac and
   *  its verdict is its own tests — not stalls, not "0 issues" over a plan that
   *  admits a failed test (three audit rounds, 2026-11-03/04). */
  subdivision?: {
    lots: number; densityDuAc: number | null; fails: string[]; status: string;
    /** what the count is ('Lots' by default; 'Townhomes' for the townhome engine's plan) */
    label?: string; densityLabel?: string;
    /** the density on the land the layout is planned on, when land is held out of the site: `densityDuAc` is then
     *  the gross figure and both are shown, each named (2400 W Heiman St: 3.91 read as gross; site audit 12-10) */
    netDensityDuAc?: number | null;
    /** the ids of the checks the verdict covers, so "all pass" names its scope (4727 Post Rd, 2026-11-09) */
    tests?: string[];
    /** how many of `tests` are measurements with no pass or fail verdict: listed, not counted as passing */
    measuredOnly?: number | null;
    /** a plan from a legacy generator: provisional, its inputs unverified */
    legacy?: boolean;
    /** lots drawn partly on land inside the outline that is not this parcel (other owners' lots in its holes):
     *  the panel says the plan cannot be built as drawn, so the chip cannot say every check passes
     *  (1716 Red Jacket Dr, 2026-11-10: "All 13 checks pass" over "7 of 9 lots lie partly on land that is not this parcel") */
    offParcelLots?: number | null;
    /** acres inside oversized lots that the plan does not reach (engine g18 `remainder_ac`, an acre or more):
     *  every check can pass on a plan that is only a holding answer for most of the land */
    unplannedAcres?: number | null;
  } | null;
  /**
   * Why there are no metrics: a solve in flight, a solve that failed, a
   * blocked one, or simply no plan. "Generating plan…" used to be the only
   * empty state, so a failed solve left the header generating forever (1360
   * Brick Church Pike, 2026-11-09: "Server plan failed" under "Generating plan…").
   */
  empty?: { state: 'context' | 'generating' | 'failed' | 'blocked' | 'reference' | 'none'; reason?: string | null };
  /** the strategy the design is priced as: a rental design leads with rental economics, never a for-sale margin (audit db04c14) */
  strategy?: 'rental' | 'for_sale' | null;
  /** the rental design is being priced: its yield on cost is on the way */
  pricing?: boolean;
  pricingStatus?: string | null;
  /** In the workspace, the project header owns the verdict and the link to checks. */
  statusInHeader?: boolean;
  /** The plan's home count, the same number as Units. `gap` names a plate shortfall and is not a second count. */
  demonstratedFit?: { homes: number; gap: string | null } | null;
  /**
   * What the plan's basis has not established, in a few words ("context not
   * verified"), or null when it stands. A plan whose own checks pass still
   * needs verification while this is set: the badge says so and is not green
   * (1710 Meharry Blvd: "Code compliant" beside "context not verified").
   */
  unverified?: string | null;
  /** What the plan's own checks do not cover and the plan does not meet (audit 11-26): a GSF
   *  over the program's upper bound, a drive that does not reach the street. A pass on the
   *  checks never stands in for these. */
  openItems?: string[];
  /** Opens the checks behind the status: the status is a door, not a verdict to take on trust. */
  onOpenChecks?: () => void;
  /**
   * The plan's one list of checks (api/planChecks): the engine's tests and the app's own (street access, parking a
   * car can reach, grading, utilities). With it the badge counts and names the failing checks of that list, the same
   * ones Code Compliance and the Checks tab show, and a plan with no street access cannot read as passing (site audit,
   * 12-10: "1 of 14 checks fail" here beside "No failing check reported" on Code Compliance).
   */
  checks?: PlanChecks | null;
}> = ({ metrics, investment, money, proforma = null, planFlags = [], utilizationPct = null, subdivision = null, empty, unverified = null, openItems = [], onOpenChecks, strategy = null, pricing = false, pricingStatus, statusInHeader, demonstratedFit, checks = null }) => {
  // the failing checks by name ("2 of 16 checks fail: Street access, Block length"); their numbers are in the title
  const failing = checks && checks.failed.length > 0 ? checks.failed : null;
  const failText = failing ? `${checksCount(checks!)}: ${failing.slice(0, 2).map(c => c.label).join(', ')}${failing.length > 2 ? ` +${failing.length - 2}` : ''}` : null;
  const failTitle = failing ? `Fails: ${failing.map(checkLine).join('; ')}` : undefined;
  const door = onOpenChecks ? {
    role: 'button', tabIndex: 0,
    onClick: onOpenChecks,
    onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpenChecks(); } },
  } : {};
  if (!metrics) {
    const state = empty?.state ?? 'generating';
    const text = state === 'context'
      ? `Loading the zoning context…${empty?.reason ? ` ${empty.reason}` : ''}`
      : state === 'generating'
      ? 'Drawing the plan…'
      : state === 'failed'
        ? `No plan: the solve failed${empty?.reason ? ` — ${empty.reason}` : ''}`
        : state === 'blocked'
          ? `No plan: generation is blocked${empty?.reason ? ` — ${empty.reason}` : ''}`
          : state === 'reference'
            ? (empty?.reason ?? 'A reference plan from the record is on the sheet (not generated)')
            : 'No plan on the sheet';
    return (
      <div data-testid="kpi-empty" data-state={state} className={`text-sm ${state === 'generating' || state === 'none' || state === 'context' ? 'text-gray-500' : state === 'reference' ? 'text-sky-900' : 'text-red-700'}`}>{text}</div>
    );
  }

  if (subdivision) {
    const testIds = subdivision.tests ?? [];
    // the list's count when the list is given: the engine's fails and the app's own failing checks
    const n = checks ? checks.failed.length : subdivision.fails.length;
    // a measurement with no verdict is not a passing check (0 Delk Ave: 16 listed, 15 graded)
    const graded = checks ? checks.graded : Math.max(0, testIds.length - Math.max(0, subdivision.measuredOnly ?? 0));
    const offParcel = subdivision.offParcelLots ?? 0;
    const unplanned = subdivision.unplannedAcres != null && subdivision.unplannedAcres >= 1 ? Math.round(subdivision.unplannedAcres * 10) / 10 : null;
    const chip =
      // a legacy plan ran no code tests; the app's own checks still stand against it (no street access)
      subdivision.legacy ? { tone: 'bg-amber-50 text-amber-700', text: `Legacy generator · provisional${failText ? ` · ${failText}` : ''}`, ok: false }
      : subdivision.status === 'error' ? { tone: 'bg-red-50 text-red-700', text: 'Generator error · no plan', ok: false }
      : subdivision.status === 'skipped' ? { tone: 'bg-amber-50 text-amber-700', text: 'Skipped by the generator', ok: false }
      : subdivision.lots === 0 ? { tone: 'bg-slate-100 text-slate-700', text: 'No new lots by right', ok: false }
      : offParcel > 0 ? { tone: 'bg-red-50 text-red-700', text: `Cannot be built as drawn · ${offParcel} lot${offParcel === 1 ? '' : 's'} off the parcel`, ok: false }
      : n > 0 ? { tone: 'bg-red-50 text-red-700', text: failText ?? (graded > 0 ? `${n} of ${graded} check${graded === 1 ? '' : 's'} fail` : `${n} test${n === 1 ? '' : 's'} fail`), ok: false }
      // "All tests pass" named no scope (4727 Post Rd): the count and the list travel with it
      // every check passes and most of the land is not planned: say both (0 Brittany Park Dr, 13 lots on 29 ac)
      : unplanned != null ? { tone: 'bg-amber-50 text-amber-700', text: `${graded > 0 ? `All ${graded} checks pass` : 'All tests pass'} · ${unplanned} ac not planned`, ok: false }
      : { tone: 'bg-green-50 text-green-700', text: graded > 0 ? `All ${graded} checks pass` : 'All tests pass', ok: true };
    // the amber "passes, and part of the land is not planned" chip carries a warning, not a cross
    const passesUnplanned = unplanned != null && !chip.ok && chip.text.endsWith('not planned');
    const title = offParcel > 0
      ? `${offParcel} of ${subdivision.lots} lots lie partly on land inside the outline that is not this parcel (other owners' lots). The generator planned on the outer boundary.${n > 0 ? ` Also fails: ${failing ? failing.map(checkLine).join('; ') : subdivision.fails.join(', ')}.` : ''}`
      : n > 0
      ? failTitle ?? `Fails: ${subdivision.fails.join(', ')}`
      : subdivision.legacy
        ? 'Drawn by the legacy generator while the by-right generator was unreachable: no code tests ran on this plan.'
        : checks && checks.graded > 0
          ? `Checks covered: ${checks.checks.filter(c => c.status === 'pass').map(c => c.label).join(', ')}. Not evaluated: survey and legal access, utility capacity, stormwater detention sizing, geotechnical, street and driveway permits.`
        : testIds.length > 0
          ? `Checks covered: ${testIds.join(', ')}. Not evaluated: survey and legal access, utility capacity, stormwater detention sizing, geotechnical, street and driveway permits.`
          : undefined;
    return (
      <div data-testid="kpi-subdivision" className="flex flex-wrap items-center gap-x-5 gap-y-1">
        <Stat label={subdivision.label ?? 'Lots'} value={`${subdivision.lots}`} />
        {subdivision.densityDuAc != null && subdivision.lots > 0 && <Stat label={subdivision.densityLabel ?? 'du / ac'} value={`${subdivision.densityDuAc}`} />}
        {subdivision.netDensityDuAc != null && subdivision.lots > 0 && <Stat label="du / ac net" value={`${subdivision.netDensityDuAc}`} />}
        {(metrics.openSpacePct ?? 0) > 0 && <Stat label="Open" value={`${metrics.openSpacePct.toFixed(0)}%`} />}
        {pricingStatus && <Stat label="Price basis" value={pricingStatus.replace(/ pricing$/i, '')} />}
        {!statusInHeader && <div
          data-testid="kpi-subdivision-verdict"
          title={title}
          {...door}
          className={`flex items-center gap-1 text-xs font-medium px-2 py-1 rounded-full ${chip.tone}${onOpenChecks ? ' cursor-pointer focus-ring' : ''}`}
        >
          {chip.ok ? <CheckCircle className="w-3.5 h-3.5" /> : passesUnplanned ? <AlertTriangle className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
          {chip.text}
        </div>}
      </div>
    );
  }

  const { counts, stallsProvided, stallsRequired, parkingShort, parkingUnverified, parkingNotEvaluated, value: stallsValue, title: stallsTitle, alert: stallsAlert } = stallsStat(metrics);
  // Metrics arrive from more than one engine (client solver, server
  // generator) — tolerate missing fields instead of crashing the planner.
  const violations = metrics.violations ?? [];
  const compliant = metrics.zoningCompliant ?? violations.length === 0;
  // The badge consumes the clamp flags the system already emits: a green
  // "Compliant" next to a red stall count or an FAR clamp is a contradiction.
  const clampReasons = [
    ...new Set([
      ...planFlags.filter(f => HARD_CLAMP_FLAGS[f]).map(f => HARD_CLAMP_FLAGS[f]),
      ...(parkingShort ? ['parking short'] : []),
    ]),
  ];
  const constrained = clampReasons.length > 0;

  // Dual parking ratios (seed_v2): adequacy (placed need — the honest
  // number) beside ambition (max-target need), from the generator's own
  // structured fields, never re-derived.
  const adequacy = adequacyStat(metrics);

  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-1 min-w-0 max-w-full">
      <Stat label="Units" value={`${metrics.totalUnits ?? 0}`} />
      {metrics.totalBuiltSF > 0 && <Stat label="Gross SF" value={Math.round(metrics.totalBuiltSF).toLocaleString()} />}
      {demonstratedFit && (
        <span data-testid="concept-fit" data-homes={demonstratedFit.homes} title={demonstratedFit.gap ?? 'Concept room geometry with repeated typical floors. Not an approved schedule.'}>
          <Stat label="Concept fit" value={`${demonstratedFit.homes}`} />
        </span>
      )}
      {pricingStatus && <Stat label="Price basis" value={pricingStatus.replace(/ pricing$/i, '')} />}
      {/* FAR/Coverage/Open at exactly 0 mean "not reported by this engine"
          (the seed payload carries none and the client never re-measures) —
          hide them rather than display fabricated zeros. */}
      {(metrics.achievedFAR ?? 0) > 0 && (
        <Stat label="FAR" value={metrics.achievedFAR.toFixed(2)} />
      )}
      {(metrics.siteCoveragePct ?? 0) > 0 && (
        <Stat label="Coverage" value={`${metrics.siteCoveragePct.toFixed(0)}%`} />
      )}
      <span
        title={stallsTitle}
        className="flex items-center"
      >
        <Stat
          label="Stalls"
          value={stallsValue}
          alert={stallsAlert}
        />
      </span>
      {adequacy && (
        <span title={adequacy.title} className="flex items-center">
          <Stat label="Parking" value={adequacy.value} alert={adequacy.alert} />
        </span>
      )}
      {(metrics.openSpacePct ?? 0) > 0 && (
        <Stat label="Open" value={`${metrics.openSpacePct.toFixed(0)}%`} />
      )}
      {/* Financial UI is parked by directive: the Yield-on-Cost chip is hidden
          but the computation stays live (SHOW_YIELD_CHIP flips it back on). */}
      {SHOW_YIELD_CHIP && investment && (
        <Stat label="Yield on Cost" value={`${(investment.yieldOnCost * 100).toFixed(2)}%`} />
      )}
      {proforma && proforma.yieldOnCost != null && (
        <span title={`Stabilized yield on cost from the ${proforma.model ?? 'proforma'} (Financials tab)`} className="flex items-center" data-testid="kpi-proforma-yoc">
          <Stat label={`Yield on cost · proforma${proforma.landBasis ? ` · ${proforma.landBasis}` : ''}`} value={`${(proforma.yieldOnCost * 100).toFixed(2)}%`} />
        </span>
      )}
      {strategy === 'rental' && !(proforma && proforma.yieldOnCost != null) && pricing && (
        <span className="flex items-center" data-testid="kpi-proforma-pricing"><Stat label="Yield on cost" value="Pricing…" /></span>
      )}
      {strategy !== 'rental' && !(proforma && proforma.yieldOnCost != null) && money?.available && typeof money.margin_on_cost === 'number' && (
        <span title={`${money.basis ?? 'Local-sales valuation'}. A for-sale estimate, not the proforma: the Financials tab prices the plan.`} className="flex items-center">
          <Stat
            label={`For-sale margin${money.n_sales != null ? ` · ${money.n_sales} local sales` : ''}`}
            value={`${(money.margin_on_cost * 100).toFixed(1)}%`}
            alert={money.margin_on_cost < 0}
          />
        </span>
      )}
      {utilizationPct != null && (
        <Stat
          label="Utilization"
          value={`${utilizationPct.toFixed(0)}%`}
          alert={utilizationPct < 50}
        />
      )}
      {/* Compliance and optimization are SEPARATE verdicts: a code-compliant
          plan at 78% of the theoretical envelope is not "done" — the capture
          chip says so instead of letting the green chip imply optimality. */}
      {!statusInHeader && <div
        data-testid="kpi-status"
        {...(onOpenChecks ? { ...door, title: 'Open the checks behind this status', className: 'cursor-pointer rounded-full focus-ring min-w-0' } : {})}
      >
      {failText ? (
        // A failing check leads the badge, whatever else is open: "Plan checks pass · open: the drive does not reach
        // the street" read as a pass on a plan no car can enter (site audit, 12-10: 5525 Mt View Rd).
        <div
          data-testid="kpi-verdict"
          data-failing={failing!.length}
          title={failTitle}
          className="flex items-center gap-1 text-xs font-medium px-2 py-1 rounded-full bg-red-50 text-red-700 whitespace-nowrap min-w-0 max-w-[26rem]"
        >
          <XCircle className="w-3.5 h-3.5" />
          <span className="truncate">{failText}</span>
        </div>
      ) : parkingUnverified && !metrics.conditional ? (
        // Two parking counts the evidence cannot choose between: neither a pass
        // nor a shortfall (0 Whites Creek Pike: 292 drawn, 85 reported, 92
        // required read "Code compliant" in production, 2026-11-09).
        <div
          data-testid="kpi-parking-verify"
          title={`Parking needs verification: ${metrics.parkingStatusReason ?? ''}`}
          className="flex items-center gap-1 text-xs font-medium px-2 py-1 rounded-full bg-amber-50 text-amber-800 whitespace-nowrap min-w-0 max-w-[26rem]"
        >
          <XCircle className="w-3.5 h-3.5" />
          <span className="truncate">Parking needs verification · {parkingCountsLine(counts) ?? `${stallsProvided} provided · ${stallsRequired} required`}</span>
        </div>
      ) : metrics.conditional ? (
        // A sketch that depends on an assumed easement or a flood scenario is
        // Conditional, whatever its arithmetic says (1289 Currey Rd, 2026-11-09:
        // "Code compliant" on a house that assumes an easement across a neighbour).
        <div
          data-testid="kpi-conditional"
          title={`Conditional: ${metrics.conditional}. Zoning eligibility is separate from site feasibility.${openItems.length ? ` The plan's checks do not cover: ${openItems.join('; ')}.` : ''}`}
          className="flex items-center gap-1 text-xs font-medium px-2 py-1 rounded-full bg-amber-50 text-amber-800 whitespace-nowrap min-w-0 max-w-[26rem]"
        >
          <XCircle className="w-3.5 h-3.5" />
          <span className="truncate">Conditional · {metrics.conditional}</span>
        </div>
      ) : unverified && compliant && !parkingShort ? (
        <div
          data-testid="kpi-needs-verification"
          title={`The plan's own checks pass${constrained ? ` (constrained: ${clampReasons.join(', ')})` : ''}, and its basis is not established: ${unverified}.${openItems.length ? ` They do not cover: ${openItems.join('; ')}.` : ''} Not a finding of code compliance.`}
          className="flex items-center gap-1 text-xs font-medium px-2 py-1 rounded-full bg-amber-50 text-amber-800 whitespace-nowrap min-w-0 max-w-[26rem]"
        >
          <AlertTriangle className="w-3.5 h-3.5" />
          <span className="truncate">Needs verification · {unverified}{openItems.length ? ` · open: ${openItems[0]}${openItems.length > 1 ? ` +${openItems.length - 1}` : ''}` : ''}</span>
        </div>
      ) : (
      <div
        data-testid="kpi-verdict"
        title={openItems.length > 0
          ? `The plan's own checks pass. They do not cover: ${openItems.join('; ')}.`
          : constrained ? `Constrained: ${clampReasons.join(', ')}` : undefined}
        className={`flex items-center gap-1 text-xs font-medium px-2 py-1 rounded-full whitespace-nowrap min-w-0 max-w-[26rem] ${
          !compliant
            ? 'bg-red-50 text-red-700'
            : constrained || openItems.length > 0
              ? 'bg-amber-50 text-amber-700'
              : 'bg-green-50 text-green-700'
        }`}
      >
        {compliant && !constrained && openItems.length === 0 ? <CheckCircle className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
        {/* A parking shortfall leads the badge: "Code compliant · constrained:
            coverage-capped +1" hid 85 of 92 stalls behind the "+1" on 0 Whites
            Creek Pike (2026-11-09). */}
        <span className="truncate">{!compliant
          ? `${violations.length} issue${violations.length === 1 ? '' : 's'}`
          : parkingShort
            ? `Parking shortfall · ${stallsProvided} of ${stallsRequired} stalls${clampReasons.filter(r => r !== 'parking short').length > 0 ? ` · ${clampReasons.filter(r => r !== 'parking short')[0]}` : ''}`
            : openItems.length > 0
              ? `Plan checks pass · open: ${openItems[0]}${openItems.length > 1 ? ` +${openItems.length - 1}` : ''}`
            : constrained
              ? `Checks passed · constrained: ${clampReasons[0]}${clampReasons.length > 1 ? ` +${clampReasons.length - 1}` : ''}`
              : parkingNotEvaluated
                ? 'Checks passed · parking not evaluated'
                : 'Checks passed'}</span>
      </div>
      )}
      </div>}
      {utilizationPct != null && utilizationPct < 85 && (
        <div
          title="The constructive solver has not reproduced the theoretical envelope — additional optimization search is warranted."
          className="flex items-center gap-1 text-xs font-medium px-2 py-1 rounded-full bg-amber-50 text-amber-700 whitespace-nowrap"
        >
          ⚠ {utilizationPct.toFixed(0)}% of theoretical envelope
        </div>
      )}
      {metrics.parkingLimited === true && (
        <div
          data-testid="parking-limited-chip"
          title="Parking capacity capped the program: the generator trimmed units below the target to keep the plan parked. The dual ratios say how far."
          className="flex items-center gap-1 text-xs font-medium px-2 py-1 rounded-full bg-amber-50 text-amber-700 whitespace-nowrap"
        >
          parking-limited: units trimmed
        </div>
      )}
      {metrics.parkingRegime === 'tuck_under' && (
        <div
          title="This scheme parks under the buildings (ground floor is a parking level). Chosen by comparing two complete solves — receipts in the Flags tab."
          className="flex items-center gap-1 text-xs font-medium px-2 py-1 rounded-full bg-sky-50 text-sky-700 whitespace-nowrap"
        >
          Tuck-under parking
        </div>
      )}
    </div>
  );
};

export default KpiStrip;
