import React from 'react';
import type { apartmentFitTakeoff } from '../render3d/apartmentFitTakeoff';

type Fit = NonNullable<ReturnType<typeof apartmentFitTakeoff>>;
const unitLabel: Record<string, string> = { studio: 'Studio', '1br': '1 bed', '2br': '2 beds', '3br': '3 beds' };
const n = (v: number) => Math.round(v).toLocaleString('en-US');

export const ApartmentFitLedger: React.FC<{ fit: Fit; countSaid?: boolean }> = ({ fit, countSaid = false }) => (
  <>
    {!countSaid && fit.programGap !== 0 && (
      <p className="mt-1 text-xs font-medium text-amber-800" data-testid="apartment-fit-program-gap">
        {fit.programGap > 0
          ? `${n(fit.programGap)} scheduled units are not demonstrated by this study.`
          : `The study shows ${n(-fit.programGap)} more fits than the site program allows.`}
      </p>
    )}
    {fit.scheduledTotal !== fit.planUnits && <p className="text-xs text-amber-800">The building mix accounts for {n(fit.scheduledTotal)} of {n(fit.planUnits)} site-program units.</p>}
    <details className="mt-2 text-xs text-slate-600">
      <summary className="cursor-pointer font-semibold text-blue-700">Compare the mix and see floor-by-floor evidence</summary>
      <p className="my-1">The same study plate repeats on residential floors. These are footprint and fitted module areas, not a measured rentable-area takeoff or separate floor designs.</p>
      <table className="w-full text-left tabular-nums" data-testid="apartment-fit-mix">
        <thead><tr><th scope="col">Unit type</th><th scope="col">Scheduled</th><th scope="col">Room fits</th></tr></thead>
        <tbody>{fit.counts.map(row => <tr key={row.type}><th scope="row" className="font-normal">{unitLabel[row.type] ?? row.type}</th><td>{row.scheduled}</td><td>{row.fitted}</td></tr>)}</tbody>
      </table>
      <ul className="mt-2 space-y-1" data-testid="apartment-fit-floor-ledger">
        {fit.ledger.map(floor => (
          <li key={floor.id}>
            <span className="font-semibold">{floor.building} · Floor {floor.story}</span>
            {floor.basis === 'unavailable' ? ' · No study plate' : ` · ${floor.fitted} room fits of ${floor.outlines} outlines · ${n(floor.fittedModuleSf)} SF modules of ${n(floor.footprintSf)} SF floor`}
            {floor.basis === 'ground-floor' ? ' · ground floor: lobby and resident spaces in place of the homes nearest the elevators' : ''}
            {Object.entries(floor.rejected).map(([reason, count]) => <p key={reason} className="pl-2">{count} × {reason}</p>)}
          </li>
        ))}
      </ul>
      {!!fit.unavailableBuildings.length && <p className="mt-1">No fitted residential plan for {fit.unavailableBuildings.join(', ')}.</p>}
    </details>
  </>
);
