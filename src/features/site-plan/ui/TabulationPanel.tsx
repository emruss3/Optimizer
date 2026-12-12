import React, { useMemo } from 'react';
import type { Element, SiteMetrics } from '../../../engine/types';
import { corridorEfficiency } from '../../../engine/model';
import type { PlannerContextResponse } from '../api/plannerContext';
import { BuildingSummary, type BuildingSummaryProps } from './BuildingSummary';
import { lotSchedule, lotScheduleCells } from './lotSchedule';
import { parkingCounts, parkingCountsDisagree, parkingCountsLine } from './parkingCounts';
import { parkingReceipt, tabulationRatio, tabulationRows, tabulationStalls } from './tabulationRows';

/** Short side of an element's bbox in metres — plate depth for efficiency. */
function plateDepthM(el: Element): number {
  const ring = el.geometry?.coordinates?.[0];
  if (!ring || ring.length < 4) return 0;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of ring) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return Math.min(maxX - minX, maxY - minY);
}

/**
 * The Image-3 tabulation: unit mix with per-type parking requirements, then
 * the computed plan facts (efficiency from corridor geometry — never a
 * hardcoded 85%), with a receipts line that says where the numbers came from.
 */
const TabulationPanel: React.FC<Pick<BuildingSummaryProps, 'scene' | 'floorSchedule'> & {
  elements: Element[];
  metrics: SiteMetrics | null;
  plannerCtx: PlannerContextResponse | null;
  /** Parcel acres for DU/ac (backend value) */
  acres?: number | null;
  /** For-sale price per heated sq ft when Financials has priced the plan (lot schedule price column). */
  pricePerHeatedSf?: number | null;
}> = ({ elements, metrics, plannerCtx, acres, pricePerHeatedSf, scene, floorSchedule }) => {
  const buildings = useMemo(
    () => elements.filter(e => e.type === 'building' && (e.properties?.use ?? 'residential') === 'residential'),
    [elements]
  );

  const { rows, mixOverNote } = useMemo(() => tabulationRows(buildings, metrics), [buildings, metrics]);
  // LIVE-10: subdivision / townhome plans have no apartment unit mix — show a lot schedule instead of an empty tab
  const lots = useMemo(
    () => lotSchedule(elements, {
      ...(pricePerHeatedSf != null ? { pricePerHeatedSf } : {}),
      units: metrics?.totalUnits ?? null,
    }),
    [elements, pricePerHeatedSf, metrics?.totalUnits],
  );

  const totals = useMemo(() => {
    const units = rows.reduce((s, r) => s + r.units, 0);
    // A partial area cannot be divided by the full home count.
    const sf = rows.reduce<number | null>((s, r) => s == null || r.avgSqft == null ? null : s + r.avgSqft * r.units, 0);
    const pkg = rows.reduce((s, r) => s + r.pkgReq, 0);
    return { units, avgSqft: units && sf != null ? sf / units : null, pkg };
  }, [rows]);

  // Computed efficiency from the deepest plate on the sheet — the same
  // corridor model the engine uses, displayed, not asserted.
  const efficiency = useMemo(() => {
    const depths = buildings.map(plateDepthM).filter(d => d > 0);
    if (!depths.length) return null;
    const maxDepth = Math.max(...depths);
    return corridorEfficiency(maxDepth) * 100;
  }, [buildings]);

  const duAc = acres && acres > 0 && metrics?.totalUnits
    ? metrics.totalUnits / acres
    : null;

  // Receipts: the compiled context's provenance, always visible.
  const receipts = useMemo(() => {
    const parkingBasis = parkingReceipt(metrics);
    if (!plannerCtx) return `Context not compiled — plan uses standard defaults · ${parkingBasis}`;
    const c = plannerCtx.context;
    const n = (c.precedent as { n_comps?: number } | undefined)?.n_comps;
    const conf = (c.precedent as { confidence?: string } | undefined)?.confidence;
    const zone = (c.legal as { zoning_base?: string } | undefined)?.zoning_base;
    const farSource = (c.legal as { max_far?: { source?: string } } | undefined)?.max_far?.source;
    const envelope =
      farSource === 'ordinance' || farSource === 'zoning'
        ? '§17.12.020'
        : 'typology defaults';
    const parts = [
      n != null ? `Mix prior: ${n} local ${zone ?? ''} precedents`.replace('  ', ' ') : null,
      `Envelope: ${envelope}`,
      conf ? `Confidence: ${conf}` : null,
      parkingBasis,
    ].filter(Boolean);
    return parts.join(' · ');
  }, [plannerCtx, metrics]);

  const num = (v: number | null, d = 0) => v == null ? '—' : v.toLocaleString(undefined, { maximumFractionDigits: d });
  // an unknown requirement is shown as unknown, never as a typology guess (1289 Currey Rd)
  const notEvaluated = metrics?.parkingStatus === 'not_evaluated';
  const apartments = metrics && buildings.length > 0 && buildings.every(b => (metrics.apartmentProgram || b.properties.planUnits != null)
    && b.properties.unitMix?.some(m => m.type !== 'townhome'));
  const counts = parkingCounts(metrics);
  const parkingDetails = parkingCountsDisagree(counts);
  const showRent = rows.some(row => Number.isFinite(row.monthlyRentPerSqFt));
  const unverified = metrics?.parkingStatus === 'needs_verification';

  if (rows.length === 0 && lots.length === 0) return null;

  if (rows.length === 0) {
    return (
      <div className="bg-white border border-gray-200 rounded-lg px-3 py-2" data-testid="lot-schedule">
        <table className="w-full text-xs tabular-nums">
          <thead>
            <tr className="text-[10px] uppercase tracking-wide text-gray-500">
              <th className="text-left font-medium py-0.5">Lot</th>
              <th className="text-right font-medium">Width × depth</th>
              <th className="text-right font-medium">Area</th>
              <th className="text-left font-medium pl-2">Home plan</th>
              <th className="text-right font-medium">Heated</th>
              <th className="text-right font-medium">Price</th>
            </tr>
          </thead>
          <tbody>
            {lots.map(row => {
              const c = lotScheduleCells(row);
              return (
                <tr key={row.lotId} className="text-gray-800" data-testid="lot-schedule-row">
                  <td className="py-0.5">{c.lot}</td>
                  <td className="text-right">{c.size}</td>
                  <td className="text-right">{c.area}</td>
                  <td className="pl-2 text-left truncate max-w-[10rem]" title={c.home}>{c.home}</td>
                  <td className="text-right">{c.heated}</td>
                  <td className="text-right">{c.price}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="mt-1.5 pt-1.5 border-t border-gray-100 text-[10px] text-gray-500">
          {lots.length} lot{lots.length === 1 ? '' : 's'} on the sheet
          {duAc != null ? ` · ${duAc.toFixed(1)} DU/ac` : ''}
        </p>
      </div>
    );
  }

  return (
    <div className="bg-white border border-gray-200 rounded-lg px-3 py-2">
      {apartments && <BuildingSummary elements={elements} buildings={buildings} metrics={metrics} averageMixSqFt={totals.avgSqft}
        scene={scene ?? null} floorSchedule={floorSchedule ?? null} />}
      <table className="w-full text-xs tabular-nums">
        <thead>
          <tr className="text-[10px] uppercase tracking-wide text-gray-500">
            <th className="text-left font-medium py-0.5">Type</th>
            <th className="text-right font-medium">Units</th>
            <th className="text-right font-medium">%</th>
            <th className="text-right font-medium">Avg sq ft</th>
            {showRent && <th className="text-right font-medium">Rent/sq ft/mo</th>}
            <th className="text-right font-medium" title="Per-type parking requirement">Pkg req</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.label} className={r.untyped ? 'text-amber-800' : 'text-gray-800'} data-testid={r.untyped ? 'tab-untyped' : undefined}
              title={r.untyped ? 'The plan counts these homes, but the unit mix its buildings carry does not give them a type.' : undefined}>
              <td className="py-0.5">{r.label}</td>
              <td className="text-right">{num(r.units)}</td>
              <td className="text-right">{num(r.pct)}%</td>
              <td className="text-right">{r.untyped ? '—' : num(r.avgSqft)}</td>
              {showRent && <td className="text-right">{r.monthlyRentPerSqFt == null || !Number.isFinite(r.monthlyRentPerSqFt) ? '—' : `$${r.monthlyRentPerSqFt.toFixed(2)}`}</td>}
              <td className="text-right">{notEvaluated ? '—' : num(r.pkgReq)}</td>
            </tr>
          ))}
          <tr className="font-semibold text-gray-900 border-t border-gray-200">
            <td className="py-0.5">Total</td>
            <td className="text-right">{num(totals.units)}</td>
            <td className="text-right">100%</td>
            <td className="text-right">{num(totals.avgSqft)}</td>
            {showRent && <td />}
            <td className="text-right" data-testid="tab-pkg-total">{notEvaluated ? '—' : num(totals.pkg)}</td>
          </tr>
        </tbody>
      </table>
      {mixOverNote && <p data-testid="tab-mix-over" className="mt-1 text-[11px] text-amber-800">{mixOverNote}</p>}
      <div className="mt-1.5 grid grid-cols-3 gap-x-3 gap-y-0.5 text-[11px] text-gray-700 tabular-nums">
        {!apartments && efficiency != null && (
          <span title="Corridor-only geometry estimate. Does not represent the weighted rent roll or a full net-to-gross takeoff.">
            Corridor-only ratio <b>{efficiency.toFixed(0)}%</b>
          </span>
        )}
        {/* A zero here is a figure the engine did not report, not a measured zero: a plan
            with floor area cannot have no floor area ratio (1710 Meharry Blvd: "FAR 0.00"
            and "Coverage 0%" beside 54,244 sf). The app does not measure them itself. */}
        <span data-testid="tab-far" title={(metrics?.achievedFAR ?? 0) > 0 ? undefined : 'The engine that drew this plan did not report a floor area ratio.'}>
          FAR <b>{(metrics?.achievedFAR ?? 0) > 0 ? (metrics?.achievedFAR ?? 0).toFixed(2) : 'not reported'}</b>
        </span>
        <span data-testid="tab-coverage" title={(metrics?.siteCoveragePct ?? 0) > 0 ? undefined : 'The engine that drew this plan did not report building coverage.'}>
          Coverage <b>{(metrics?.siteCoveragePct ?? 0) > 0 ? `${num(metrics?.siteCoveragePct ?? 0, 1)}%` : 'not reported'}</b>
        </span>
        {duAc != null && <span>Density <b>{duAc.toFixed(1)} DU/ac</b></span>}
        {(!apartments || parkingDetails) && <div className={parkingDetails ? 'col-span-3' : undefined}
          title={
            typeof metrics?.stallsDrawn === 'number' && typeof metrics?.stallsReported === 'number' && metrics.stallsDrawn !== metrics.stallsReported
              ? `The drawn bays hold ${metrics.stallsDrawn} stalls; the engine's summary said ${metrics.stallsReported}. The sheet counts the drawn bays.${metrics.parkingCountNote ? ` Accounted for: ${metrics.parkingCountNote}.` : ''}`
              : undefined
          }
        >
          {parkingDetails ? (
            <details>
              <summary className="cursor-pointer">Parking details</summary>
              Stalls <b data-testid="tab-stalls-line">{parkingCountsLine(counts)}</b>
              <span data-testid="tab-stalls-reported" className="ml-1 text-[10px] text-amber-700">({metrics?.parkingCountNote ? 'difference accounted for · ' : ''}{unverified ? 'needs verification' : 'counts differ'})</span>
            </details>
          ) : (
            <>Stalls <b data-testid="tab-stalls-line">{tabulationStalls(metrics)}</b></>
          )}
        </div>}
        {!apartments && metrics?.totalUnits ? (
          <span>
            Ratio <b data-testid="tab-ratio">{tabulationRatio(metrics)}/u</b>
          </span>
        ) : null}
      </div>
      <div className="mt-1.5 pt-1.5 border-t border-gray-100 text-[10px] text-gray-500">
        {receipts}
      </div>
    </div>
  );
};

export default TabulationPanel;
