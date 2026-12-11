import React from 'react';
import type { MaxBuildout } from '../api/maxBuildout';
import { bindingLabel } from '../api/maxBuildout';
import { surfaceMaxStatement, type MaxStatement } from './overviewLimits';
import { constructionTypeWords, plainSource } from './plainWords';

const fmt = (n: number | null | undefined, d = 0): string =>
  n == null ? '—' : n.toLocaleString(undefined, { maximumFractionDigits: d });

/**
 * SF-first headline, with optimization honesty: the algebraic envelope is a
 * THEORETICAL upper bound until the constructive solver actually reproduces
 * it — "achievable" is reserved for solver-proven numbers. Below 85% capture
 * the gap is stated as an unresolved optimization, never blended into a
 * single number that reads as done.
 *
 * `statement` is the maximum the page's header states (overviewLimits apartmentMaxima): the panel prints that floor
 * area and that homes maximum, never a second one (1011 21st Ave N, 12-11: the header read 274 homes and 240,240 GSF
 * while this panel read "113,150 GSF theoretical upper bound · 73u @ 1,550 SF", the surface-parking ladder at the
 * largest home size, where the code requires no parking). Without one, it states the surface-parking bound and the
 * most homes that bound fits.
 */
const MaxBuildoutHeadline: React.FC<{
  buildout: MaxBuildout | null;
  /** Achieved GSF of the current scheme (backend metrics) */
  achievedGsf?: number | null;
  /** Stories of the current scheme, to highlight the active ladder rung */
  currentStories?: number | null;
  /** Solver's own verdict + proof — displayed verbatim when present. */
  optimizationStatus?: string | null;
  optimizationProof?: Record<string, unknown> | null;
  /** WO3-1b: massing program's construction type (V-A, podium, …). The chip
   *  sits with stories; ladder rungs past its max_stories get the boundary
   *  hint ("⇒ III-A/podium"). */
  constructionType?: {
    type?: string | null;
    max_stories?: number | null;
    description?: string | null;
  } | null;
  /** the maximum the header states, on its basis */
  statement?: MaxStatement | null;
}> = ({ buildout, achievedGsf, currentStories, optimizationStatus, optimizationProof, constructionType, statement }) => {
  if (!buildout || buildout.max_gsf <= 0) return null;
  const st = statement ?? surfaceMaxStatement(buildout);

  const capture =
    achievedGsf != null && achievedGsf > 0
      ? Math.min(999, (achievedGsf / st.gsf) * 100)
      : null;
  const gap = achievedGsf != null && achievedGsf > 0 ? Math.max(0, st.gsf - achievedGsf) : null;
  // The server's verdict wins; capture-inference is only the fallback for
  // plans generated before the classification contract existed.
  const solved = optimizationStatus
    ? optimizationStatus === 'feasible'
    : capture != null && capture >= 85;
  const proven = optimizationStatus === 'feasible_demonstrably_constrained';
  const proofBasis =
    typeof optimizationProof?.proof_basis === 'string'
      ? (optimizationProof.proof_basis as string).replace(/_/g, ' ')
      : null;
  // the construction type in words, joined to the stories ("6 stories, 5 over 1 podium"), never the engine's id glued
  // to a stories label ("6 stpodium_5_over_1", live build 32daa61)
  const typeWords = constructionTypeWords(constructionType?.type);

  return (
    <div className="bg-white border border-gray-200 rounded-lg px-3 py-2" data-testid="max-buildout-headline">
      <div className="text-sm text-gray-900">
        <span className="font-semibold tabular-nums" data-testid="max-buildout-gsf">
          {fmt(st.gsf)} GSF {st.label}{st.surfaceLimits || st.surfaceParks ? ' with parking in a garage' : ''}
        </span>
        <span className="text-gray-600">
          {st.homes != null && <span data-testid="max-buildout-homes">{' '}· {fmt(st.homes)} homes max{st.homesBasis ? ` (${st.homesBasis})` : ''}</span>}
          {st.stories != null ? ` · ${st.stories} ${st.stories === 1 ? 'story' : 'stories'}` : ''}
          {typeWords && (
            <>
              {st.stories != null ? ', ' : ' · '}
              <span
                className="inline-block align-middle text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200"
                title={constructionType?.description ?? `Construction type ${typeWords}`}
                data-testid="construction-type-chip"
                data-type={constructionType?.type ?? undefined}
              >
                {typeWords}
              </span>
            </>
          )}
          {' '}· binding: {bindingLabel(st.binding)}
        </span>
      </div>
      {st.comparison && <div className="text-[11px] text-gray-500" data-testid="max-buildout-comparison">{st.comparison}</div>}
      {capture != null && gap != null && (
        <div className="text-[12px] tabular-nums mt-0.5">
          <span className="text-gray-700">
            Best feasible plan found: <span className="font-semibold">{fmt(achievedGsf)} GSF</span>
          </span>
          {' · '}
          <span className={`font-semibold ${solved ? 'text-green-700' : proven ? 'text-slate-600' : capture >= 60 ? 'text-amber-600' : 'text-red-600'}`}>
            {capture.toFixed(0)}% capture
          </span>
          {proven && ' · '}
          {proven && (
            <span className="text-slate-600" title="The solver quantified the remaining capacity and proved the gap belongs to the lot, not the search.">
              proven constrained{proofBasis ? ` — ${proofBasis}` : ''}
            </span>
          )}
          {!solved && !proven && ' · '}
          {!solved && !proven && (
            <span className="text-amber-700">
              gap {fmt(gap)} GSF · optimization incomplete — additional search warranted
            </span>
          )}
        </div>
      )}

      {buildout.stories_ladder.length > 1 && (
        <table className="mt-1.5 text-[11px] tabular-nums text-gray-700" data-testid="max-buildout-ladder">
          {!st.surfaceIsBasis && <caption className="text-left text-[10px] text-gray-400">{st.surfaceLimits ? 'With surface parking: this plan\'s limit' : st.surfaceParks ? 'With surface parking: the plan stops below it, where its layout stops' : 'With surface parking, for comparison: not a limit here'}</caption>}
          <thead>
            <tr className="text-[10px] uppercase tracking-wide text-gray-400">
              <th className="text-left font-medium pr-3">Stories</th>
              {buildout.stories_ladder.map(r => {
                const overType =
                  constructionType?.max_stories != null && r.stories > constructionType.max_stories;
                return (
                  <th
                    key={r.stories}
                    title={overType ? `Above the ${typeWords ?? 'construction type'} limit: needs III-A or podium construction` : undefined}
                    className={`text-right font-semibold px-2 ${r.stories === (currentStories ?? -1) ? 'text-blue-700' : ''} ${overType ? 'text-purple-700' : ''}`}
                  >
                    {r.stories}
                    {overType ? '†' : ''}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {/* the ladder's homes are at its largest average home, not a maximum: named so, and left out where the
                surface-parking ladder is only the comparison */}
            {st.surfaceIsBasis && (
            <tr>
              <td className="pr-3 text-gray-500">Homes at {fmt(buildout.at_unit_gsf)} SF</td>
              {buildout.stories_ladder.map(r => (
                <td key={r.stories} className={`text-right px-2 ${r.stories === (currentStories ?? -1) ? 'font-semibold text-blue-700' : ''}`}>
                  {fmt(r.units)}
                </td>
              ))}
            </tr>
            )}
            <tr>
              <td className="pr-3 text-gray-500">GSF</td>
              {buildout.stories_ladder.map(r => (
                <td key={r.stories} className={`text-right px-2 ${r.stories === (currentStories ?? -1) ? 'font-semibold text-blue-700' : ''}`}>
                  {fmt(Math.round(r.max_gsf / 1000))}k
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      )}
      {constructionType?.max_stories != null &&
        buildout.stories_ladder.some(r => r.stories > (constructionType.max_stories as number)) && (
          <div className="text-[10px] text-purple-700 mt-0.5">
            † above the {typeWords ?? 'construction type'} limit: needs III-A or podium construction
          </div>
        )}

      {buildout.entitlement_capacity?.max_units != null && (
        <div className="mt-1 text-[10px] text-gray-400">
          Entitled: {fmt(buildout.entitlement_capacity.max_units)} units max
          ({plainSource(buildout.entitlement_capacity.max_units_source ?? 'zoning')})
          {buildout.entitlement_capacity.far_uncapped_for_mf ? ' · FAR uncapped for MF' : ''}
        </div>
      )}
      {/* Order-8 audit honesty: the upper bound above is a SURFACE-parking
          frontier (every stall costs ground). Where the engine's advisory
          podium ceiling is materially higher, say so — a developer on an ORI
          lot is otherwise told "100% capture" of a number 2.5× too low. */}
      {st.surfaceIsBasis && buildout.structured_parking_ceiling &&
        buildout.structured_parking_ceiling.gsf > buildout.max_gsf * 1.15 && (
          <div
            data-testid="structured-ceiling-chip"
            title={buildout.structured_parking_ceiling.basis ?? 'Advisory ceiling with no parking land consumed'}
            className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200"
          >
            surface-parking bound · podium ceiling {fmt(buildout.structured_parking_ceiling.gsf)} GSF
            {buildout.structured_parking_ceiling.binding
              ? ` (${bindingLabel(buildout.structured_parking_ceiling.binding)})`
              : ''}
            {' '}· structured parking not yet modeled
          </div>
        )}
      {buildout.assumptions?.height_source === 'default_3_stories_height_missing' && (
        <div
          data-testid="height-missing-chip"
          title="No height cap is on file for this district, so the frontier assumed 33 ft (3 stories). The real ceiling may be far higher."
          className="mt-1 ml-1 inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-red-50 text-red-800 border border-red-200"
        >
          height cap missing for this district — 3-story default applied
        </div>
      )}
    </div>
  );
};

export default MaxBuildoutHeadline;
