import React from 'react';
import type { apartmentFitTakeoff } from '../render3d/apartmentFitTakeoff';
import type { FloorScheduleCheck } from '../render3d/floorSchedule';

type Fit = NonNullable<ReturnType<typeof apartmentFitTakeoff>>;
const unitLabel: Record<string, string> = { studio: 'Studio', '1br': '1 bed', '2br': '2 beds', '3br': '3 beds' };
const n = (v: number) => Math.round(v).toLocaleString('en-US');

type LedgerFloor = Fit['ledger'][number];

/** A ground floor gives homes to its rooms only where it draws fewer outlines than the building's typical floor. */
const groundGivesHomes = (fit: Fit, floor: LedgerFloor): boolean => {
  const typical = fit.ledger.find(x => x.building === floor.building && x.basis === 'typical-floor-repeat');
  return !typical || floor.outlines < typical.outlines;
};

/**
 * One floor's line. Where the floor schedule is given (the check the home-count sentence reads), the floor's homes are
 * stated as that sentence states them, "draws 10 of 11", and the room fit as how many of those pass it; a floor shared
 * by two buildings ("A + B") or one the fit read differently says so in the same words, never "N room fits of M
 * outlines": one source for the text and the evidence (live build 32daa61: the text read "10 of 11", this list "10 room fits of 10 outlines").
 */
function fitFloorLine(floor: LedgerFloor, schedule: FloorScheduleCheck | null | undefined, givesHomes: boolean): string {
  const n2 = (v: number) => Math.round(v).toLocaleString('en-US');
  if (floor.basis === 'unavailable') return 'No study plate';
  const f = schedule?.floors.find(x => x.story === floor.story && (x.building === floor.building || x.building.split(' + ').includes(floor.building)));
  // the floor's homes as the sentence states them: its own schedule row, a shared row named as shared, or (no schedule)
  // the outlines this plate draws, in the same "draws" words
  const own = !f || f.building === floor.building;
  const drawn = f ? f.drawn : floor.outlines;
  const said = !f ? `draws ${n2(floor.outlines)}`
    : `${own ? 'draws' : `${f.building} draw`} ${n2(f.drawn)}${f.drawn === f.engine ? '' : ` of ${n2(f.engine)}`}${own ? '' : ' together'}`;
  // the room fit as how many of those homes pass it; where the fit read other outlines than the schedule counts, both
  // counts are named, so the line never reads one count as the other
  const fitWords = own && drawn === floor.outlines
    ? (floor.fitted === floor.outlines ? `all ${n2(floor.fitted)} pass the room fit` : `${n2(floor.fitted)} of them pass the room fit`)
    : `the room fit reads ${n2(floor.outlines)} home${floor.outlines === 1 ? '' : 's'} on ${own ? 'this floor' : `${floor.building}'s part`}, ${n2(floor.fitted)} pass`;
  const homes = `${said} · ${fitWords}`;
  // Read the rooms assigned by the plate. A walk-up can have a leasing office without an elevator lobby.
  const rooms = floor.basis === 'ground-floor' && givesHomes
    ? schedule?.buildings.find(b => b.building === floor.building)?.groundRooms : undefined;
  const names = Object.keys(rooms ?? {}).filter(name => (rooms?.[name] ?? 0) > 0);
  const ground = names.length ? ` · ${names.join(' and ')} in place of the homes on the typical floor` : '';
  return `${homes} · ${n(floor.fittedModuleSf)} sq ft of modules on a ${n(floor.footprintSf)} sq ft floor${ground}`;
}

interface FloorNavigation {
  buildings: ReadonlyMap<string, string>;
  destination: 'planner' | 'financials';
  selectedId: string | null;
  open: (id: string) => void;
}

export const ApartmentFitLedger: React.FC<{
  fit: Fit; countSaid?: boolean; schedule?: FloorScheduleCheck | null; navigation?: FloorNavigation | null;
}> = ({ fit, countSaid = false, schedule = null, navigation }) => {
  const active = React.useRef<HTMLLIElement>(null);
  React.useEffect(() => {
    const row = active.current;
    const disclosure = row?.closest('details');
    if (!row || !disclosure) return;
    disclosure.open = true;
    row.focus({ preventScroll: true });
    row.scrollIntoView?.({ block: 'nearest' });
  }, [navigation?.selectedId]);
  const plan = navigation?.destination === 'planner';
  return (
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
          {fit.ledger.map(floor => {
            const building = navigation?.buildings.get(floor.id);
            const selected = !!building && navigation?.selectedId === floor.id;
            return (
              <li key={floor.id} ref={selected ? active : null} tabIndex={selected ? -1 : undefined}
                aria-current={selected || undefined} data-story={floor.story} data-building-id={building}
                className={selected ? 'rounded bg-blue-50 p-2 ring-1 ring-blue-300' : undefined}>
                <span className="font-semibold">{floor.building} · Floor {floor.story}</span>
                {` · ${fitFloorLine(floor, schedule, groundGivesHomes(fit, floor))}`}
                {Object.entries(floor.rejected).map(([reason, count]) => <p key={reason} className="pl-2">{count} × {reason}</p>)}
                {selected && <p className="mt-1" data-testid="floor-evidence-selection">
                  The 2D plan locates the building footprint. Pricing is project-wide when available. Resident access by floor is unverified.
                </p>}
                {building && navigation && <button type="button" className="ml-1 font-medium text-blue-700 underline"
                  data-testid={plan ? 'floor-open-plan' : 'floor-open-financials'} data-story={floor.story} data-building-id={building}
                  aria-label={`${plan ? 'Show on plan' : 'View in Financials'} · Building ${floor.building}, floor ${floor.story}`}
                  onClick={() => navigation.open(floor.id)}>{plan ? 'Show on plan' : 'View in Financials'}</button>}
              </li>
            );
          })}
        </ul>
        {!!fit.unavailableBuildings.length && <p className="mt-1">No fitted residential plan for {fit.unavailableBuildings.join(', ')}.</p>}
      </details>
    </>
  );
};
