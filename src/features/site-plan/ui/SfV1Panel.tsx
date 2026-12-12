/**
 * By-right subdivision panel (sf_v1, 2026-10-27): what the generator drew
 * from the district's own standards, graded by its own tests. The tests, the
 * fails and the notes are shown with the current driveway measurement on one-lot plans.
 * An override — a lot module, the floodway-only fill scenario — is a second
 * answer the user asks for here, and the result is labelled as one.
 */
import { useState } from 'react';
import { engineCheck } from '../api/planChecks';
import type { HoleOverlap, SfV1AutoBest, SfV1DeepProgress, SfV1Options, SfV1Summary, SfV1Test } from '../api/sfV1Plan';
import { densityText, siteAcres } from '../api/siteAcres';
import { driveNotes } from './driveLength';
import { FILL_BANDS, withoutFlood, checkCounts, deepSearchLine, autoBestSentence, edgeClassSentence, isOverride, isRemainderNote, parseEdgeClasses, passesOverLimit, privateDriveSentence, remainderSentence, steepGroundNote } from '../api/sfV1Plan';

/** What the by-right generator does not evaluate, named beside its passing checks (the scope's P0.2). */
export const CIVIL_DILIGENCE = 'survey and legal access, utility service and capacity, stormwater detention sizing, geotechnical, street and driveway permits';
import { SfV1CompetitionBlock, type SfV1CompetitionState } from './SfV1Competition';
import { HousingDesignPicker } from './HousingDesignPicker';
import { BY_RIGHT_LABEL, FILL_SCENARIO_LABEL, FILL_SCENARIO_TITLE, type CountLimitLine } from '../api/countLimits';
import type { HouseLotEligibility } from '../housing/eligibility';
import type { HomeRow, DesignTotal, HomesTotals } from '../housing/schedule';
import { homeStateSummary } from '../housing/planStates';

/** Keep the source and its qualifiers in the inspector without printing database field names. */
function inspectorText(text: string): string {
  return text
    .replace(/\bfn_sf_v1_params(?:\(\))? street_grade_max_pct\b/gi, 'maximum public street grade')
    .replace(/\bfn_sf_v1_params(?:\(\))? private_drive_grade_max_pct\b/gi, 'maximum private drive grade')
    .replace(/\bfn_sf_v1_params(?:\(\))?/gi, 'subdivision standards')
    .replace(/\bfn_([a-z0-9_]+)/gi, (_, name: string) => name.replace(/_/g, ' '))
    .replace(/\blot_held_sf\b/g, 'held area in square feet')
    .replace(/\blot_buildable_sf\b/g, 'buildable area in square feet');
}

/** The open pieces grouped by kind with their count and acres — nineteen
 *  pieces on Martingale Dr read as one line per kind, not a wall of text. */
export function openSpaceByKind(pieces: Array<{ kind: string; acres: number | null }>): string {
  const groups = new Map<string, { n: number; acres: number; known: boolean }>();
  for (const p of pieces) {
    const g = groups.get(p.kind) ?? { n: 0, acres: 0, known: false };
    g.n += 1;
    if (p.acres != null) { g.acres += p.acres; g.known = true; }
    groups.set(p.kind, g);
  }
  return [...groups.entries()]
    .map(([kind, g]) => `${kind}${g.n > 1 ? ` × ${g.n}` : ''}${g.known ? ` · ${Math.round(g.acres * 100) / 100} ac` : ''}`)
    .join(' · ');
}

function fmtVal(v: unknown): string {
  if (v == null) return '';
  if (typeof v === 'number') return Number.isInteger(v) ? v.toLocaleString() : (Math.round(v * 100) / 100).toLocaleString();
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

function fmtCy(v: unknown): string {
  return typeof v === 'number' ? `${Math.round(v).toLocaleString()} cy` : fmtVal(v);
}

const TEST_META = new Set(['id', 'pass', 'ok', 'test', 'name', 'note', 'rule', 'figure']);

/** Keep every figure, using the check list’s units for the result and limit, e.g. `26.8% (limit 10%)`,
 *  `acres 0.23`, `area sf 6,848 · needed sf 6,013`, `pad fill ft: min 3.5, median 9.8, max 16`. */
export function testDetails(t: SfV1Test): string {
  const parts: string[] = [];
  const compared = typeof t.value === 'number' && (typeof t.limit === 'number' || typeof t.needed === 'number');
  if (compared) {
    const check = engineCheck(t, t.pass === false);
    parts.push(`${check.result} (${check.standard})`);
  }
  for (const [k, v] of Object.entries(t)) {
    if (compared && (k === 'value' || k === 'limit' || (k === 'needed' && typeof t.limit !== 'number'))) continue;
    if (TEST_META.has(k) || v == null) continue;
    const key = k.replace(/_/g, ' ');
    // the drive section switches a test off with a 1e9 limit (block.length on a shared private drive)
    if (k === 'limit' && typeof v === 'number' && v >= 1e8) { parts.push('no limit here'); continue; }
    if (typeof v === 'object' && !Array.isArray(v)) {
      const inner = Object.entries(v as Record<string, unknown>)
        .filter(([, x]) => x != null)
        .map(([kk, x]) => `${kk.replace(/_/g, ' ')} ${fmtVal(x)}`)
        .join(', ');
      parts.push(`${key}: ${inner}`);
    } else {
      parts.push(`${key} ${fmtVal(v)}`);
    }
  }
  return inspectorText(parts.join(' · '));
}

/** yield.vs_arithmetic is a ratio, not a verdict: "7 lots; a 62% net-to-gross estimate would say 16 (ratio 0.44)". */
function yieldSentence(t: SfV1Test): string | null {
  if (t.id !== 'yield.vs_arithmetic') return null;
  const lots = typeof t.lots === 'number' ? t.lots : null;
  const ar = typeof t.arithmetic_at_62pct === 'number' ? t.arithmetic_at_62pct : null;
  if (lots == null || ar == null) return null;
  const ratio = typeof t.ratio === 'number' ? ` (ratio ${Math.round(t.ratio * 100) / 100})` : '';
  return `${lots} lot${lots === 1 ? '' : 's'}; a 62% net-to-gross estimate would say ${ar}${ratio}`;
}

/** The scope of the count beside the tests: graded checks, and measurements that carry no verdict. */
export function checksLine(tests: ReadonlyArray<{ pass: boolean | null }>): string {
  const c = checkCounts(tests);
  const graded = `${c.graded} check${c.graded === 1 ? '' : 's'} from the district's standards.`;
  return c.measured > 0 ? `${graded} ${c.measured} more ${c.measured === 1 ? 'is a measurement' : 'are measurements'} with no pass or fail.` : graded;
}

function TestRow({ t }: { t: SfV1Test }) {
  // a figure over its limit (engine g18: access.lane_on_held_land) is a flag, not a failed check
  const figure = t.figure === true;
  const failed = t.pass === false && !figure;
  const details = yieldSentence(t) ?? testDetails(t);
  const note = typeof t.rule === 'string' ? t.rule : typeof t.note === 'string' ? t.note : null;
  // A pass with the value over the limit (street.grade_max 12% against 10%,
  // 100 ft over): the engine allows some length over the limit. A plain tick
  // beside a number over the limit reads as a test passing on its own failure.
  const allowance = passesOverLimit(t);
  // amber for either: a pass over its limit, or a figure over its limit
  const flagged = allowance != null || figure;
  return (
    <li
      data-testid={`sfv1-test-${t.id}`}
      data-pass={t.pass == null ? 'unknown' : String(t.pass)}
      data-over-limit={flagged ? 'true' : undefined}
      data-figure={figure ? 'true' : undefined}
      className={'flex items-start gap-1.5 ' + (failed ? 'text-red-700' : flagged ? 'text-amber-800' : t.pass ? 'text-slate-700' : 'text-slate-500')}
    >
      <span aria-hidden className={'mt-px shrink-0 font-bold ' + (failed ? 'text-red-600' : flagged ? 'text-amber-600' : t.pass ? 'text-emerald-600' : 'text-slate-400')}>
        {failed ? '✗' : flagged ? '!' : t.pass ? '✓' : '·'}
      </span>
      <span className="leading-snug">
        <span className="font-medium">{engineCheck(t, failed).label}</span>
        {details && <span className="text-slate-500"> · {details}</span>}
        {note ? <span className="text-slate-500"> — {inspectorText(note)}</span> : null}
        {figure && <span className="text-amber-800"> — a figure over its limit: a flag, not a failed check</span>}
        {allowance && (
          <span className="text-amber-800">
            {' '}— passes over the limit{allowance.ftOver != null && allowance.ftOver > 0 ? ` for ${Math.round(allowance.ftOver).toLocaleString()} ft` : ''}, within the engine's allowance
          </span>
        )}
      </span>
    </li>
  );
}

export function SfV1Panel({
  summary, override, onOverride, busy, onDrawHouse, houseDrawn, houseError,
  competition, shownRequested, onViewCandidate, onRetryCompetition, terrain, site,
  autoBest, holeOverlap, frontageLandlocked, deepSearch, onShowOffered,
  housing,
  imperviousNow = null,
  countLimit = null,
  singleDriveFt,
}: {
  singleDriveFt?: number | null | undefined;
  /** why the plan draws far fewer lots than the district's maximum (the land held out), the same line the project
   *  header shows under the lot count; its action runs through `onOverride` */
  countLimit?: CountLimitLine | null;
  /** the deep search that keeps looking after the quick plan is drawn (fn_sf_v1_deep_search) */
  deepSearch?: SfV1DeepProgress | null;
  /** Put the search's held plan on the sheet (offered after the user made the plan their own). */
  onShowOffered?: () => void;
  summary: SfV1Summary;
  override: SfV1Options;
  /** absent on multifamily land (the layout choice): the overrides re-run the by-right lot fit, which routes there to the townhome engine */
  onOverride?: ((opt: SfV1Options) => void) | undefined;
  busy?: boolean;
  /** 0 new lots (or skipped): the parcel is itself a lot — draw the one house it carries (the single-family seed) */
  onDrawHouse?: () => void;
  houseDrawn?: boolean;
  /** the seed was asked and could not draw the house: say why, in place, and stop offering the button */
  houseError?: string | null;
  /** the pattern competition (fn_sf_v1_candidates) */
  competition?: SfV1CompetitionState | null;
  /** the grammar whose plan is on the sheet */
  shownRequested?: string | null;
  onViewCandidate?: (requested: string) => void;
  onRetryCompetition?: () => void;
  /** the parcel's ground from its DEM, for an answer that drew nothing */
  terrain?: { meanSlopePct: number | null; maxSlopePct: number | null; fallFt: number | null } | null;
  /** the site the generator worked on: what the flood hold took out, and the mapped parcel */
  site?: { heldAcres: number | null; siteAcres: number | null; parcelAcres?: number | null } | null;
  /** the competition's best is on the sheet in place of the default answer, and why */
  autoBest?: SfV1AutoBest | null;
  /** drawn lots lying in the parcel's holes — other owners' lots inside it */
  holeOverlap?: HoleOverlap | null;
  /** the frontage layer finds no street on the parcel */
  frontageLandlocked?: boolean;
  /** Impervious as the plan stands after home changes: the solver's figure moved by the change in roof and paving */
  imperviousNow?: { pct: number; deltaSf: number } | null;
  /** Preliminary listing outline screens by lot. Open the designer for actual plan options. */
  housing?: {
    parcelId: string;
    rows: HouseLotEligibility[] | null;
    onScreen?: (() => void) | null;
    screening?: boolean;
    onOpen: (() => void) | null;
    schedule?: { rows: HomeRow[]; totals: DesignTotal[]; all?: HomesTotals } | null;
    /** why each lot did or did not get a suggested home on the last fresh solve */
    starters?: { report: Array<{ houseId: string; lot: string; placed: string | null; reason: string | null }>; skipped: string | null; pending?: boolean } | null;
  } | null;
}) {
  const [lotW, setLotW] = useState<string>(override.lot_w_ft != null ? String(override.lot_w_ft) : '');
  const [lotD, setLotD] = useState<string>(override.lot_d_ft != null ? String(override.lot_d_ft) : '');
  const [minSf, setMinSf] = useState<string>(override.min_lot_sf != null ? String(override.min_lot_sf) : '');
  const overridden = isOverride(override);
  const fillScenario = override.flood === 'floodway';
  const ew = summary.earthwork;
  const fillByComponent = ew && ew.fill_cy && typeof ew.fill_cy === 'object' ? Object.entries(ew.fill_cy) : null;
  const errored = summary.status === 'error';
  const noNewLots = !errored && (summary.status === 'skipped' || summary.lots === 0);
  const landlocked = summary.status === 'skipped' && /landlocked/i.test(summary.reason ?? '');
  const edges = parseEdgeClasses(summary.reason);
  const edgeSentence = edgeClassSentence(edges);
  const openEdge = edges.find(e => e.kind === 'open_edge');
  // "floodplain leaves no buildable piece" (0 Temple Rd, 0 River Landing Way):
  // the one skip a control can answer — the fill scenario holds out only the
  // regulatory floodway (River Landing Way: 10 lots, with the fill it costs).
  const floodSkip = summary.status === 'skipped' && /flood/i.test(summary.reason ?? '');
  // The engine's steep-ground caveat leads the panel: it measures terrain but
  // does not lay out by it yet, so the lot module is not the whole story.
  const steep = steepGroundNote(summary.notes);
  // Engine g20 says the unplanned land in a note of its own ("6.10 ac is carried inside 3 oversized lot(s)
  // and is not planned…"); the panel already says it once from remainder_ac, so the note is not repeated.
  const remainderShown = summary.remainder != null && summary.lots > 0;
  const deadEndText = `${summary.deadEnds != null ? ` · ${summary.deadEnds} dead end${summary.deadEnds === 1 ? '' : 's'}` : ''}${summary.deadEndMaxFt != null && summary.deadEndMaxFt > 0 ? ` (max ${Math.round(summary.deadEndMaxFt)} ft)` : ''}`;
  const otherNotes = driveNotes(summary.notes.filter(n => n !== steep && !(remainderShown && isRemainderNote(n))), singleDriveFt);
  // An answer that drew nothing on steep ground the engine did not remark on
  // (930 Morton Mill Rd: 28.5% mean slope, "no lot of 20000 sf fits"): the
  // DEM's figures, so the lot module is not blamed alone.
  const steepFromDem = !steep && noNewLots && summary.status !== 'skipped' && terrain?.meanSlopePct != null && terrain.meanSlopePct > 15;
  // Engine g13: land steeper than 25% is held out as hillside before the
  // layout (0 Dry Fork Rd: 25 of 31 ac), so "does not lay out by terrain" is
  // no longer the whole truth; streets are still not laid out by grade.
  const hillsideHeld = summary.notes.some(n => /held out as hillside/i.test(n));
  // Nothing held for flood and no BFE: the fill scenario cannot change the answer.
  const heldAcres = summary.heldAcres ?? site?.heldAcres ?? null;
  const noFloodLand = heldAcres === 0 && ew?.bfe_ft == null && !summary.hasFlood;
  // The generator does not always use the module it is given (0 Harding Pl:
  // 100 × 400 came back as 135 × 300) — say so instead of labelling the old
  // module an override.
  const askedW = override.lot_w_ft ?? null;
  const askedD = override.lot_d_ft ?? null;
  const moduleIgnored =
    askedW != null && askedD != null && summary.lotWFt != null && summary.lotDFt != null &&
    (Math.round(askedW) !== Math.round(summary.lotWFt) || Math.round(askedD) !== Math.round(summary.lotDFt));

  const applyModule = () => {
    const next: SfV1Options = { ...override };
    const w = Number(lotW); const d = Number(lotD); const s = Number(minSf);
    if (lotW && Number.isFinite(w) && w > 0) next.lot_w_ft = w; else delete next.lot_w_ft;
    if (lotD && Number.isFinite(d) && d > 0) next.lot_d_ft = d; else delete next.lot_d_ft;
    if (minSf && Number.isFinite(s) && s > 0) next.min_lot_sf = s; else delete next.min_lot_sf;
    onOverride?.(next);
  };

  return (
    <section
      data-testid="sfv1-panel"
      data-basis={summary.basis}
      className="rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-700 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-800">By-right subdivision</h3>
        <div className="flex flex-wrap items-center gap-1">
          <span data-testid="sfv1-lots" className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
            {summary.lots} lot{summary.lots === 1 ? '' : 's'}
          </span>
          <span
            data-testid="sfv1-basis"
            className={
              'rounded-full px-2 py-0.5 text-[11px] font-semibold ' +
              (summary.basis === 'override' ? 'bg-amber-100 text-amber-800' : 'bg-sky-50 text-sky-700')
            }
          >
            {summary.basis === 'override' ? 'Override' : 'By right'}
          </span>
          {summary.floodHold && (
            <span data-testid="sfv1-flood-hold" className="rounded-full bg-teal-50 px-2 py-0.5 text-[11px] font-semibold text-teal-700">
              flood hold: {summary.floodHold}
            </span>
          )}
        </div>
      </div>

      {countLimit && !errored && (
        // the reason leads the panel, with the fill scenario beside it: the control used to be the last item of a long
        // Inspector (0 Martingale Dr: 1 lot against "307 max", audit 12-10, 13a)
        <p data-testid="sfv1-count-limit" data-binding={countLimit.binding} className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-1.5 leading-snug text-amber-900">
          <span>{countLimit.text}</span>
          {countLimit.action && onOverride && (
            <button
              type="button"
              data-testid="sfv1-count-limit-action"
              data-action={countLimit.action}
              disabled={busy}
              title={countLimit.action === 'fill-scenario' ? FILL_SCENARIO_TITLE : 'Draw the by-right plan again'}
              onClick={() => onOverride(countLimit.action === 'fill-scenario' ? { ...override, flood: 'floodway' } : withoutFlood(override))}
              className="rounded-md border border-amber-500 bg-white px-2 py-0.5 text-[11px] font-medium text-amber-800 hover:bg-amber-50 disabled:opacity-60"
            >
              {countLimit.action === 'fill-scenario' ? FILL_SCENARIO_LABEL : BY_RIGHT_LABEL}
            </button>
          )}
        </p>
      )}

      {summary.status === 'error' ? (
        // the generator raised instead of answering: an engine defect, not a
        // finding about the land, and never a reason to draw something else
        <p data-testid="sfv1-error" className="mt-2 rounded-md border border-red-200 bg-red-50 px-2 py-1.5 leading-snug text-red-800">
          The by-right generator failed on this parcel{summary.reason ? `: ${inspectorText(summary.reason)}` : ''}. This is an engine error, not a finding about the land. No plan is drawn; nothing was substituted for it.
        </p>
      ) : summary.status === 'skipped' ? (
        <>
          <p data-testid="sfv1-skipped" className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-2 py-1.5 leading-snug text-amber-800">
            Skipped — {inspectorText(summary.reason ?? 'no reason given')}
          </p>
          {edgeSentence && (
            // the typed edges, so an open edge is never read as street frontage (0 Ivey Point Rd)
            <p data-testid="sfv1-edges" className="mt-1 leading-snug text-slate-700">
              Edges by class: {edgeSentence}.
            </p>
          )}
          {site && site.heldAcres != null && site.heldAcres > 0 && (
            // engine g13: the hold comes back with the skip (0 Hickory Bend Dr: 5.24 ac, all of it)
            <p data-testid="sfv1-held" className="mt-1 leading-snug text-slate-600">
              The flood hold takes {site.heldAcres} ac out
              {site.siteAcres === 0 ? ', the whole site' : site.siteAcres != null ? `; ${site.siteAcres} ac are left` : ''} (hatched blue on the sheet).
            </p>
          )}
        </>
      ) : (
        <>
          <p data-testid="sfv1-summary" className="mt-1 leading-snug text-slate-600">{inspectorText(summary.basisLine)}</p>
          {autoBest && (
            // 1019 Hitt Ln: "0 lots by right" while the grid drew 19 — the
            // sheet now leads with the plan, and says it is the competition's.
            // Engine g13: also at equal lots (a better plan) and at more lots (buildable).
            <p data-testid="sfv1-auto-best" data-why={autoBest.why} className="mt-1 rounded-md border border-indigo-200 bg-indigo-50 px-2 py-1 leading-snug text-indigo-900">
              {autoBestSentence(autoBest)}{' '}
              {onViewCandidate && (
                <button type="button" data-testid="sfv1-auto-best-back" disabled={busy} onClick={() => onViewCandidate('loop')}
                  className="font-semibold underline disabled:opacity-60">
                  Show the default answer ({autoBest.defaultLots} lot{autoBest.defaultLots === 1 ? '' : 's'})
                </button>
              )}
            </p>
          )}
          {summary.privateDrive && summary.lots > 0 && (
            // engine g13, the estate grammar's first form: no public street
            <p data-testid="sfv1-private-drive" className="mt-1 leading-snug text-slate-600">
              {privateDriveSentence(summary.privateDrive)}
            </p>
          )}
          {summary.remainder && summary.lots > 0 && (
            // engine g18: land the plan does not reach, carried inside oversized lots. "13 lots, all tests
            // pass" on 29 ac (0 Brittany Park Dr) is a holding answer for 11.7 of them, and the sheet says so.
            <p data-testid="sfv1-remainder" className="mt-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-1 leading-snug text-amber-900">
              ⚠ {remainderSentence(summary.remainder)}
            </p>
          )}
          {holeOverlap && holeOverlap.lotsOnHoles > 0 && (
            // 0 Longwood Pl: a cooperative's land around 31 house lots of
            // other owners; the generator planned on the outer ring.
            <p data-testid="sfv1-holes" className="mt-1 rounded-md border border-red-300 bg-red-50 px-2 py-1 leading-snug text-red-800">
              ✗ {holeOverlap.lotsOnHoles} of {holeOverlap.lots} lots lie partly on land that is not this parcel ({holeOverlap.overlapSf.toLocaleString()} SF). The parcel has {holeOverlap.holes} hole{holeOverlap.holes === 1 ? '' : 's'} ({holeOverlap.holesAcres} ac: other owners' lots inside it), and the generator planned on its outer boundary. This plan cannot be built as drawn.
            </p>
          )}
          {frontageLandlocked && summary.lots > 0 && /^frontage lots/i.test(summary.pattern ?? '') && (
            // 7963 Charlotte Pike: twelve "frontage lots" on a parcel no street
            // touches — the nearest road 1,159 ft away; they front a neighbour.
            <p data-testid="sfv1-frontage-landlocked" className="mt-1 rounded-md border border-red-300 bg-red-50 px-2 py-1 leading-snug text-red-800">
              ✗ These are drawn as frontage lots with no new street, but the frontage layer finds no street on this parcel: the lots front a property line. Each would need an access easement across a neighbour.
            </p>
          )}
          {steep && (
            <p data-testid="sfv1-steep" className="mt-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-1 leading-snug text-amber-900">
              ⚠ {inspectorText(steep)}
            </p>
          )}
          {steepFromDem && terrain && (
            <p data-testid="sfv1-steep" className="mt-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-1 leading-snug text-amber-900">
              ⚠ The ground averages {Math.round(terrain.meanSlopePct ?? 0)}% slope
              {terrain.maxSlopePct != null ? ` (max ${Math.round(terrain.maxSlopePct)}%)` : ''}
              {terrain.fallFt != null ? ` with ${Math.round(terrain.fallFt)} ft of fall` : ''} (USGS 3DEP).{' '}
              {hillsideHeld
                ? 'The engine holds the land steeper than 25% out as hillside and finds no lot on the rest; it does not yet lay streets out by grade.'
                : 'The engine measures terrain but does not lay out by it yet, so the lot module may not be what stops this plan.'}
            </p>
          )}
          {noNewLots && summary.status !== 'skipped' && site?.parcelAcres != null && summary.minLotSf != null && site.parcelAcres * 43560 < summary.minLotSf && (
            // 0 Couchville Pike (RS80, 1.43 ac): the reason said "no lot of
            // 80000 sf fits" — the parcel itself is smaller than one lot.
            <p data-testid="sfv1-undersized" className="mt-1 leading-snug text-slate-600">
              The parcel ({Math.round(site.parcelAcres * 43560).toLocaleString()} SF) is smaller than the district's minimum lot ({summary.minLotSf.toLocaleString()} SF): no new lot can be made. As a lot of record it may still carry one house.
            </p>
          )}
          {noNewLots && site && site.heldAcres != null && site.heldAcres > 0 && (
            <p data-testid="sfv1-held" className="mt-1 leading-snug text-slate-600">
              The flood hold takes {site.heldAcres} ac out{site.siteAcres != null ? ` before the layout; ${site.siteAcres} ac are left to plan` : ''} (hatched blue on the sheet).
            </p>
          )}
          {summary.hillsideAcres != null && summary.hillsideAcres > 0 && (
            // engine g14: the land steeper than 25% is held out as geometry (0 Dry Fork Rd: 25 of 31 ac)
            <p data-testid="sfv1-hillside" className="mt-1 leading-snug text-slate-600">
              The hillside hold takes {summary.hillsideAcres} ac out (steeper than 25%, hatched tan on the sheet)
              {summary.buildableAfterHoldsAc != null ? `; ${summary.buildableAfterHoldsAc} ac are left after every hold` : ''}.
            </p>
          )}
          {moduleIgnored && (
            <p data-testid="sfv1-module-ignored" className="mt-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-1 leading-snug text-amber-800">
              You asked for {askedW} × {askedD} ft lots; the generator used {summary.lotWFt} × {summary.lotDFt} ft.
            </p>
          )}
          <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1">
            <dt className="text-slate-500">Pattern</dt>
            <dd data-testid="sfv1-pattern">
              {summary.pattern ?? '—'}
              {[
                summary.counts.rings ? `${summary.counts.rings} ring${summary.counts.rings === 1 ? '' : 's'}` : null,
                summary.counts.crossStreets ? `${summary.counts.crossStreets} cross street${summary.counts.crossStreets === 1 ? '' : 's'}` : null,
                summary.counts.culDeSacs ? `${summary.counts.culDeSacs} cul-de-sac${summary.counts.culDeSacs === 1 ? '' : 's'}` : null,
                summary.counts.connections != null ? `${summary.counts.connections} connection${summary.counts.connections === 1 ? '' : 's'}` : null,
              ].filter(Boolean).map(s => ` · ${s}`).join('')}
            </dd>
            <dt className="text-slate-500">Lot module</dt>
            <dd>
              {summary.lotWFt != null && summary.lotDFt != null ? `${summary.lotWFt} × ${summary.lotDFt} ft` : '—'}
              {summary.minLotSf != null ? ` · min ${summary.minLotSf.toLocaleString()} SF` : ''}
              {summary.avgLotSf != null ? ` · avg ${Math.round(summary.avgLotSf).toLocaleString()} SF` : ''}
            </dd>
            {Object.keys(summary.lotKinds).length > 0 && (
              <>
                <dt className="text-slate-500">Lots by kind</dt>
                <dd>{Object.entries(summary.lotKinds).map(([k, n]) => `${n} ${k}`).join(' · ')}</dd>
              </>
            )}
            {(() => {
              // One basis with the schedule (audit eb378b1): a lot carries a home plan only when a stock plan
              // or a concept is placed on it; the engine's own footprint is a provisional pad, not a plan.
              const rows = housing?.schedule?.rows;
              if (!rows?.length) return null;
              // the four words every screen uses for a lot's home (owner, 12-10: "The single family UI/UX needs to be clean and
              // clear"); it read "38 of 43 lots carry a home plan · 5 provisional pads (engine footprint, no home plan)"
              const empty = rows.filter(r => r.state === 'empty').length;
              const unplaced = housing?.starters?.report.filter(r => !r.placed && r.reason) ?? [];
              return (
                <>
                  <dt className="text-slate-500">Homes</dt>
                  <dd data-testid="sfv1-houses">
                    {homeStateSummary(rows.map(r => r.state))}
                    {empty > 0 && (
                      <span className="block text-slate-500" data-testid="sfv1-catalogue-matches">
                        {empty} lot{empty === 1 ? ' has' : 's have'} no home yet: choose one in Homes
                      </span>
                    )}
                    {empty > 0 && housing?.onOpen && (
                      <button
                        type="button"
                        data-testid="sfv1-propose-matches"
                        className="mt-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-800 hover:border-slate-500"
                        onClick={housing.onOpen}
                      >
                        Choose homes…
                      </button>
                    )}
                    {housing?.starters?.pending && <span className="block text-slate-500" data-testid="sfv1-starters-pending">Screening each lot for a suggested home…</span>}
                    {housing?.starters?.skipped && <span className="block text-slate-500" data-testid="sfv1-starters-skipped">No home was suggested: {housing.starters.skipped}.</span>}
                    {unplaced.length > 0 && (
                      <span className="block text-slate-500" data-testid="sfv1-starters-reasons">
                        {unplaced.slice(0, 4).map(r => `${r.lot}: ${r.reason}`).join(' · ')}{unplaced.length > 4 ? ` · and ${unplaced.length - 4} more` : ''}
                      </span>
                    )}
                  </dd>
                </>
              );
            })()}
            {housing && ((housing.rows?.length ?? 0) > 0 || housing.onScreen || housing.schedule?.rows.length) && (
              <div className="col-span-2">
                <HousingDesignPicker
                  parcelId={housing.parcelId}
                  rows={housing.rows}
                  onOpen={housing.onOpen}
                  onScreen={housing.onScreen ?? null}
                  screening={housing.screening === true}
                  schedule={housing.schedule ?? null}
                />
              </div>
            )}
            <dt className="text-slate-500">Land</dt>
            <dd>
              {[
                summary.rowPct != null ? `${summary.rowPct}% ${summary.privateDrive ? 'easement' : 'ROW'}` : null,
                summary.lotPct != null ? `${summary.lotPct}% lots` : null,
                summary.openPct != null ? `${summary.openPct}% open` : null,
                imperviousNow && Math.abs(imperviousNow.deltaSf) >= 1
                  ? `${imperviousNow.pct}% impervious (solver ${summary.imperviousPct}%, ${imperviousNow.deltaSf > 0 ? '+' : ''}${imperviousNow.deltaSf.toLocaleString()} sf of roof and paving since the home changes)`
                  : summary.imperviousPct != null ? `${summary.imperviousPct}% impervious` : null,
              ].filter(Boolean).join(' · ') || '—'}
            </dd>
            {summary.privateDrive && (
              // a shared private drive and a new public street are different quantities (0 Delk Ave:
              // a 300 ft lane was listed as "Private drive 0 ft", the public street length)
              <>
                <dt className="text-slate-500">Private drive</dt>
                <dd data-testid="sfv1-private-drive-length">
                  {summary.privateDrive.lengthFt != null ? `${Math.round(summary.privateDrive.lengthFt).toLocaleString()} ft` : '—'}
                  {summary.privateDrive.laneFt != null && summary.privateDrive.easementFt != null
                    ? ` · ${Math.round(summary.privateDrive.laneFt)} ft of pavement in a ${Math.round(summary.privateDrive.easementFt)} ft easement` : ''}
                  {deadEndText}
                </dd>
              </>
            )}
            <dt className="text-slate-500">{summary.privateDrive ? 'New public street' : 'Street'}</dt>
            <dd data-testid="sfv1-street-length">
              {summary.streetFt != null ? `${Math.round(summary.streetFt).toLocaleString()} ft` : '—'}
              {/* the dead end is the drive's when the plan has no new public street (0 Delk Ave) */}
              {summary.privateDrive ? '' : deadEndText}
            </dd>
            {summary.densityDuAc != null && (
              <>
                <dt className="text-slate-500">Density</dt>
                <dd data-testid="sfv1-density">{densityText(summary.lots, siteAcres({ mapped: site?.parcelAcres, planning: summary.siteAcres ?? site?.siteAcres, held: summary.heldAcres ?? site?.heldAcres }), summary.densityDuAc) ?? `${summary.densityDuAc} du/ac gross`}</dd>
              </>
            )}
            {(summary.pondSf != null || summary.lowPointFt != null) && (
              <>
                <dt className="text-slate-500">Storm</dt>
                <dd>
                  {summary.pondSf != null ? `pond ${Math.round(summary.pondSf).toLocaleString()} SF` : 'no pond'}
                  {summary.lowPointFt != null ? ` · low point ${summary.lowPointFt} ft` : ''}
                </dd>
              </>
            )}
            {((summary.floodplainBuiltOnAc ?? 0) > 0 || (summary.streetInWetlandFt ?? 0) > 0) && (
              <>
                <dt className="text-slate-500">Hazard</dt>
                <dd className="text-amber-700">
                  {[
                    (summary.floodplainBuiltOnAc ?? 0) > 0 ? `${summary.floodplainBuiltOnAc} ac built in the floodplain` : null,
                    (summary.streetInWetlandFt ?? 0) > 0 ? `${Math.round(summary.streetInWetlandFt ?? 0)} ft of street in wetland` : null,
                  ].filter(Boolean).join(' · ')}
                </dd>
              </>
            )}
            {summary.openPieces.length > 0 && (
              <>
                <dt className="text-slate-500">Open space</dt>
                <dd data-testid="sfv1-open-space">{openSpaceByKind(summary.openPieces)}</dd>
              </>
            )}
          </dl>
        </>
      )}

      {summary.tests.length > 0 && (
        <div className="mt-2">
          <h4 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Tests · {summary.fails.length === 0 ? 'all pass' : <span className="text-red-700">{summary.fails.length} fail</span>}
          </h4>
          <ul data-testid="sfv1-tests" className="mt-1 space-y-0.5">
            {summary.tests.map(t => <TestRow key={t.id} t={t} />)}
          </ul>
          {summary.lots > 0 && (
            // "All tests pass" names its scope: these checks, and not the civil work still ahead (4727 Post Rd)
            <p data-testid="sfv1-diligence" className="mt-1 text-[10.5px] leading-snug text-slate-500">
              {checksLine(summary.tests)} Not evaluated here: {CIVIL_DILIGENCE}.
            </p>
          )}
        </div>
      )}
      {summary.fails.length > 0 && (
        <p data-testid="sfv1-fails" className="mt-1 text-[11px] font-medium text-red-700">
          Fails: {summary.fails.map(id => engineCheck({ id }, true).label).join(', ')}
        </p>
      )}
      {otherNotes.length > 0 && (
        <ul data-testid="sfv1-notes" className="mt-2 space-y-0.5 text-[11px] text-amber-800">
          {otherNotes.map((n, i) => <li key={i}>⚠ {inspectorText(n)}</li>)}
        </ul>
      )}

      {deepSearch && (
        <p className="mt-2 text-xs text-slate-600" data-testid="sfv1-deep-search" aria-live="polite">
          {deepSearchLine(deepSearch, summary.status === 'error')}
        </p>
      )}
      {deepSearch?.offered && onShowOffered && (
        <p className="mt-1 text-xs text-sky-900" data-testid="sfv1-deep-offer">
          The search found a plan with {deepSearch.offered.lots} lots. It is kept aside because you have worked on this plan.{' '}
          <button type="button" className="underline font-medium" onClick={onShowOffered}>Show it</button>
        </p>
      )}

      {competition && (
        <SfV1CompetitionBlock
          competition={competition}
          shownRequested={shownRequested ?? null}
          // the default can be a plan the engine put in place of the loop grammar's, or an engine error
          sheet={summary.status === 'error' ? { pattern: null, lots: -1 } : summary.defaultReplaced ? { pattern: summary.pattern, lots: summary.lots } : null}
          {...(onViewCandidate ? { onView: onViewCandidate } : {})}
          {...(onRetryCompetition ? { onRetry: onRetryCompetition } : {})}
          busy={busy ?? false}
        />
      )}

      {/* 0 new lots is not "nothing can be built": the parcel is itself a lot
          of record (0 Harding Pl, R40, 2.9 ac: the sheet was empty). */}
      {noNewLots && onDrawHouse && (
        <div data-testid="sfv1-one-house" className="mt-2 rounded-md border border-sky-200 bg-sky-50 px-2 py-1.5 text-[11px] leading-snug text-sky-900">
          {houseDrawn ? (
            <span>No new lots by right. The parcel itself is one lot: the house it carries is drawn (single-family seed).</span>
          ) : houseError ? (
            // 1083 B Lakewalk Dr (2026-11-04): the seed answered with no footprint;
            // the click drew nothing and only a flag counter moved.
            <span data-testid="sfv1-house-error" className="text-amber-900">
              No new lots by right, and the single-family seed could not place the house: {houseError}
            </span>
          ) : (
            <>
              <span>No new lots by right — but the parcel itself is one lot. </span>
              <button
                type="button"
                data-testid="sfv1-draw-house"
                disabled={busy}
                onClick={onDrawHouse}
                className="font-semibold text-sky-800 underline hover:text-sky-950 disabled:opacity-60"
              >
                Draw the one house it carries
              </button>
            </>
          )}
          {landlocked && !houseError && (
            <div data-testid="sfv1-house-access" className="mt-1 text-sky-900/80">
              {openEdge
                ? `No mapped street contact (the ${openEdge.ft.toLocaleString()}-ft open edge is not a street): a house here assumes an access easement across a neighbour, which is not by right. The sketch is conditional on that easement.`
                : 'No street touches this parcel: a house here assumes an access easement across a neighbour, which is not by right. The sketch is conditional on that easement.'}
            </div>
          )}
          {floodSkip && !houseError && (
            <div data-testid="sfv1-house-flood" className="mt-1 text-sky-900/80">
              The flood hazard area leaves no buildable piece: a house here stands in the floodplain, on fill to the base flood elevation and with a floodplain permit.
            </div>
          )}
        </div>
      )}

      {ew && (summary.streetGrade || summary.hasFlood || ew.ground_min_ft != null) && (
        <div data-testid="sfv1-earthwork" data-flood={String(summary.hasFlood)} className="mt-2 rounded-md border border-orange-200 bg-orange-50 p-2">
          <h4 className="text-[11px] font-semibold uppercase tracking-wide text-orange-800">Earthwork</h4>
          <dl className="mt-1 grid grid-cols-2 gap-x-3 gap-y-0.5 text-[11px]">
            {ew.ground_min_ft != null && ew.ground_max_ft != null && (
              <>
                <dt className="text-orange-700">Ground</dt>
                <dd>{fmtVal(ew.ground_min_ft)}–{fmtVal(ew.ground_max_ft)} ft · {fmtVal((ew.ground_max_ft ?? 0) - (ew.ground_min_ft ?? 0))} ft of fall</dd>
              </>
            )}
            {summary.streetGrade && (
              <>
                <dt className="text-orange-700">Street grade</dt>
                <dd
                  data-testid="sfv1-street-grade"
                  className={summary.streetGrade.maxPct != null && summary.streetGrade.limitPct != null && summary.streetGrade.maxPct > summary.streetGrade.limitPct ? 'font-medium text-red-700' : ''}
                >
                  {summary.streetGrade.maxPct != null ? `max ${fmtVal(summary.streetGrade.maxPct)}%` : '—'}
                  {summary.streetGrade.limitPct != null ? ` · limit ${fmtVal(summary.streetGrade.limitPct)}%` : ''}
                  {summary.streetGrade.ftOverLimit != null && summary.streetGrade.ftOverLimit > 0 ? ` · ${fmtVal(summary.streetGrade.ftOverLimit)} ft of street over the limit` : ''}
                </dd>
              </>
            )}
            {summary.hasFlood && (
              <>
                {(ew.sfha_ac != null || ew.lots_in_sfha != null) && (
                  <>
                    <dt className="text-orange-700">Flood hazard area</dt>
                    <dd>
                      {ew.sfha_ac != null ? `${fmtVal(ew.sfha_ac)} ac` : ''}
                      {ew.lots_in_sfha != null ? `${ew.sfha_ac != null ? ' · ' : ''}${ew.lots_in_sfha} lots in it` : ''}
                    </dd>
                  </>
                )}
                {ew.bfe_ft != null && (
                  <>
                    <dt className="text-orange-700">BFE</dt>
                    <dd>
                      {fmtVal(ew.bfe_ft)} ft
                      {ew.freeboard_ft != null ? ` + ${fmtVal(ew.freeboard_ft)} ft freeboard` : ''}
                      {ew.pad_target_ft != null ? ` → pads at ${fmtVal(ew.pad_target_ft)} ft` : ''}
                    </dd>
                  </>
                )}
                {fillByComponent && fillByComponent.some(([, v]) => typeof v === 'number' && v > 0) && (
                  <>
                    <dt className="text-orange-700">Fill</dt>
                    <dd>{fillByComponent.filter(([, v]) => typeof v === 'number' && v > 0).map(([k, v]) => `${k.replace(/_/g, ' ')} ${fmtCy(v)}`).join(' · ')}</dd>
                  </>
                )}
                {typeof ew.fill_cy === 'number' && ew.fill_cy > 0 && (<><dt className="text-orange-700">Fill</dt><dd>{fmtCy(ew.fill_cy)}</dd></>)}
                {ew.pad_fill_ft && (ew.pad_fill_ft.min != null || ew.pad_fill_ft.median != null || ew.pad_fill_ft.max != null) && (
                  <>
                    <dt className="text-orange-700">Pad fill</dt>
                    <dd>
                      {[
                        ew.pad_fill_ft.min != null ? `min ${fmtVal(ew.pad_fill_ft.min)}` : null,
                        ew.pad_fill_ft.median != null ? `median ${fmtVal(ew.pad_fill_ft.median)}` : null,
                        ew.pad_fill_ft.max != null ? `max ${fmtVal(ew.pad_fill_ft.max)}` : null,
                      ].filter(Boolean).join(' · ')} ft
                      {ew.lots_with_pad_fill_over_10ft != null ? ` · ${ew.lots_with_pad_fill_over_10ft} lots over 10 ft` : ''}
                    </dd>
                  </>
                )}
                {ew.cut && (ew.cut.required_cy ?? 0) > 0 && (
                  <>
                    <dt className="text-orange-700">Cut</dt>
                    <dd className={ew.cut.closes_on_site === false ? 'font-medium text-red-700' : ''}>
                      {[
                        ew.cut.required_cy != null ? `needs ${fmtCy(ew.cut.required_cy)}` : null,
                        ew.cut.pond_cy != null ? `pond gives ${fmtCy(ew.cut.pond_cy)}` : null,
                        ew.cut.open_floodplain_ac_available != null ? `${fmtVal(ew.cut.open_floodplain_ac_available)} ac of open floodplain to cut` : null,
                        ew.cut.avg_depth_ft_needed != null ? `avg ${fmtVal(ew.cut.avg_depth_ft_needed)} ft deep` : null,
                        ew.cut.closes_on_site != null ? (ew.cut.closes_on_site ? 'closes on site' : 'does not close on site') : null,
                      ].filter(Boolean).join(' · ')}
                    </dd>
                  </>
                )}
              </>
            )}
          </dl>
          {summary.hasFlood && !summary.fillView && (ew?.lots_in_sfha ?? 0) === 0 ? (
            // 0 Neelys Bend Rd: 20 cy of fill for a street crossing the flood
            // hazard area, no lot in it — a pad-fill legend there is noise.
            <p data-testid="sfv1-street-only-fill" className="mt-1 text-[10px] text-orange-900/80">No lot stands in the flood hazard area: the fill is for the street that crosses it.</p>
          ) : summary.hasFlood ? (
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10px] text-orange-900">
              <span className="font-semibold">Pads by fill:</span>
              {summary.fillView ? FILL_BANDS.map(b => (
                <span key={b.key} className="inline-flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-sm border border-orange-900/30" style={{ backgroundColor: b.color }} />
                  {b.label}
                </span>
              )) : <span className="italic">per-pad fill unavailable — pads keep their plan colour</span>}
            </div>
          ) : noFloodLand ? (
            <p className="mt-1 text-[10px] text-orange-900/80">No FEMA flood hazard area on the site: nothing held out, no fill, no compensating cut.</p>
          ) : (
            <p className="mt-1 text-[10px] text-orange-900/80">The plan stays out of the flood hazard area: no fill to a base flood elevation, no compensating cut.</p>
          )}
        </div>
      )}

      {/* A skipped parcel (landlocked) is not fixed by a lot module or a fill
          scenario: no controls that cannot help, only the way back. */}
      {!onOverride || errored ? null : summary.status === 'skipped' ? ((overridden || floodSkip) ? (
        <div className="mt-2 flex flex-wrap gap-1.5 border-t border-slate-100 pt-2">
          {floodSkip && !fillScenario && (
            <button
              type="button"
              data-testid="sfv1-override-floodway"
              aria-pressed={false}
              disabled={busy}
              title={FILL_SCENARIO_TITLE}
              onClick={() => onOverride?.({ ...override, flood: 'floodway' })}
              className="rounded-md border border-amber-500 bg-white px-2 py-1 text-[11px] font-medium text-amber-800 hover:bg-amber-50 disabled:opacity-60"
            >
              Try the fill scenario (floodway only) — an override
            </button>
          )}
          {overridden && (
            <button
              type="button"
              data-testid="sfv1-override-reset"
              disabled={busy}
              onClick={() => { setLotW(''); setLotD(''); setMinSf(''); onOverride?.({}); }}
              className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              By right
            </button>
          )}
        </div>
      ) : null) : (
      <div className="mt-2 border-t border-slate-100 pt-2">
        <h4 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          Override {overridden ? <span className="text-amber-700">· active</span> : <span className="text-slate-400">· none (by right)</span>}
        </h4>
        <div className="mt-1 flex flex-wrap items-end gap-1.5">
          <label className="flex flex-col text-[10px] text-slate-500">
            lot width ft
            <input data-testid="sfv1-override-lot-w" type="number" min={20} value={lotW} onChange={e => setLotW(e.target.value)} disabled={busy}
              placeholder={summary.lotWFt != null ? String(summary.lotWFt) : ''} className="w-16 rounded border border-slate-300 px-1 py-0.5 text-[11px] text-slate-800" />
          </label>
          <label className="flex flex-col text-[10px] text-slate-500">
            lot depth ft
            <input data-testid="sfv1-override-lot-d" type="number" min={50} value={lotD} onChange={e => setLotD(e.target.value)} disabled={busy}
              placeholder={summary.lotDFt != null ? String(summary.lotDFt) : ''} className="w-16 rounded border border-slate-300 px-1 py-0.5 text-[11px] text-slate-800" />
          </label>
          <label className="flex flex-col text-[10px] text-slate-500">
            min lot SF
            <input data-testid="sfv1-override-min-sf" type="number" min={1000} step={100} value={minSf} onChange={e => setMinSf(e.target.value)} disabled={busy}
              placeholder={summary.minLotSf != null ? String(summary.minLotSf) : ''} className="w-20 rounded border border-slate-300 px-1 py-0.5 text-[11px] text-slate-800" />
          </label>
          <button
            type="button"
            data-testid="sfv1-override-apply"
            disabled={busy}
            onClick={applyModule}
            className="rounded-md border border-amber-500 bg-amber-500 px-2 py-1 text-[11px] font-medium text-white hover:bg-amber-600 disabled:opacity-60"
          >
            Re-run with this lot module
          </button>
        </div>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {/* Nothing held for flood, no BFE (3736 Old Clarksville Pike, 0 Sullivan
              Hollow Rd): the fill scenario would return the same plan — no control
              that cannot change the answer. */}
          {noFloodLand && !fillScenario ? (
            <span data-testid="sfv1-no-fill-scenario" className="self-center text-[10px] text-slate-500">No flood land held out — no fill scenario to run.</span>
          ) : (
          <button
            type="button"
            data-testid="sfv1-override-floodway"
            aria-pressed={fillScenario}
            disabled={busy}
            title={FILL_SCENARIO_TITLE}
            onClick={() => {
              const next: SfV1Options = { ...override };
              if (fillScenario) delete next.flood; else next.flood = 'floodway';
              onOverride?.(next);
            }}
            className={
              'rounded-md border px-2 py-1 text-[11px] font-medium disabled:opacity-60 ' +
              (fillScenario ? 'border-amber-600 bg-amber-600 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50')
            }
          >
            Fill scenario (floodway only)
          </button>
          )}
          <button
            type="button"
            data-testid="sfv1-override-reset"
            disabled={busy || !overridden}
            onClick={() => { setLotW(''); setLotD(''); setMinSf(''); onOverride?.({}); }}
            className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            By right
          </button>
        </div>
      </div>
      )}
    </section>
  );
}
