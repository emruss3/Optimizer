/**
 * Preliminary stock listing outline screens, not verified placement options.
 */
import type { HouseLotEligibility } from '../housing/eligibility';
import type { HomeRow, DesignTotal, HomesTotals } from '../housing/schedule';
import { designsWithLots } from '../housing/eligibility';

export function HousingDesignPicker({
  parcelId,
  rows,
  onOpen,
  onScreen,
  screening,
  schedule,
}: {
  parcelId: string;
  rows: HouseLotEligibility[] | null;
  onOpen: (() => void) | null;
  onScreen?: (() => void) | null;
  screening?: boolean;
  /** the homes on the plan, by lot and by design (housing/schedule.ts) */
  schedule?: { rows: HomeRow[]; totals: DesignTotal[]; all?: HomesTotals } | null;
}) {
  if (!rows?.length && !onScreen && !schedule?.rows.length) return null;
  const union = rows ? designsWithLots(rows) : [];
  const lotsWithClearOutline = rows?.filter(r => r.eligible.length > 0).length ?? 0;
  return (
    <section
      data-testid="housing-design-picker"
      data-parcel={parcelId}
      className="mt-3 rounded border border-slate-200 bg-slate-50/80 px-3 py-2 text-xs text-slate-700"
    >
      {(rows || onScreen) && (
        <header className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Stock outline screening</h3>
          <span data-testid="housing-fit-summary" className="text-slate-500" aria-live="polite">
            {rows ? `${lotsWithClearOutline} of ${rows.length} lot${rows.length === 1 ? '' : 's'} clear an outline screen`
              : screening ? 'Screening lots…' : 'Not screened on this plan'}
          </span>
        </header>
      )}
      {!rows && onScreen && (
        <button type="button" data-testid="housing-screen-stock" onClick={onScreen} disabled={screening}
          className="mt-2 rounded border border-slate-300 bg-white px-2 py-1 font-medium hover:border-slate-500 disabled:opacity-50">
          Screen stock outlines
        </button>
      )}
      {rows && <ul className="mt-2 space-y-1" data-testid="housing-lot-counts">
        {rows.map(r => (
          <li key={r.houseId} data-lot={r.lotId ?? ''} data-eligible={r.eligible.length}>
            <span className="font-medium text-slate-900">{r.lotLabel}</span>
            {': '}
            {r.eligible.length > 0
              ? `${r.eligible.length} outline${r.eligible.length === 1 ? ' clears' : 's clear'}`
              : <span className="text-amber-800">no outline cleared — {r.lotProblem ?? r.rejected[0]?.reason ?? 'not checked'}</span>}
          </li>
        ))}
      </ul>}
      {union.length > 0 && (
        <details className="mt-2">
          <summary className="cursor-pointer text-slate-600">{union.length} outline{union.length === 1 ? ' clears' : 's clear'} an initial screen on at least one lot</summary>
          <ul className="mt-1 space-y-0.5 text-[11px] text-slate-600">
            {union.map(u => (
              <li key={u.design.id}>
                {u.design.planNumber} · {u.design.beds} bed · {u.design.heatedSf.toLocaleString()} sf — {u.lots.join(', ')}
              </li>
            ))}
          </ul>
        </details>
      )}
      {schedule && schedule.rows.length > 0 && (
        <div className="mt-2 border-t border-slate-200 pt-2" data-testid="homes-schedule">
          <h4 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Homes on this plan</h4>
          <table className="mt-1 w-full text-[11px] tabular-nums">
            <tbody>
              {schedule.totals.map(t => (
                <tr key={t.design} data-kind={t.kind}>
                  <td className="py-0.5 pr-2">{t.design}</td>
                  <td className="text-right">{t.homes}</td>
                  <td className="pl-2 text-slate-500">{t.lots.join(', ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {schedule.all && (
            <p data-testid="homes-totals" className="mt-1 text-[11px] text-slate-600">
              {schedule.all.homes} lots · {Math.round(schedule.all.footprintSf).toLocaleString()} sq ft of footprint
              {schedule.all.heatedSf > 0 ? ` · ${Math.round(schedule.all.heatedSf).toLocaleString()} heated sq ft` : ''}
              {schedule.all.heatedUnknown > 0 ? ` (${schedule.all.heatedUnknown} lot${schedule.all.heatedUnknown === 1 ? '' : 's'} with no home yet, so no heated area)` : ''}
              . Read off the plan on the sheet, so it follows every change.
            </p>
          )}
        </div>
      )}
      {onOpen && (
        <button
          type="button"
          data-testid="housing-change-home"
          onClick={onOpen}
          className="mt-2 rounded border border-slate-300 bg-white px-2 py-1 font-medium text-slate-800 hover:border-slate-500"
        >
          Open Homes…
        </button>
      )}
    </section>
  );
}
