import type { Element, SiteMetrics } from '../../../engine/types';
import { parkingSupplyTruth } from '../api/parkingFacility';
import type { FloorScheduleCheck } from '../render3d/floorSchedule';
import type { DrawingScene } from '../scene/types';
import { parkingCounts, parkingDrawnTotal } from './parkingCounts';

const known = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const n = (v: unknown) => known(v) ? Math.round(v).toLocaleString('en-US') : '—';
const area = (v: unknown) => known(v) && v > 0 ? `${n(v)} sq ft` : '—';
const pct = (v: unknown) => known(v) && v > 0 ? `${n(v * 100)}%` : '—';
const ratio = (a: unknown, b: unknown) => known(a) && known(b) && b > 0 && Number.isFinite(a / b) ? (a / b).toFixed(2) : '—';

// Omitted building quantities are unknown. A partial sum could assign the missing wing’s area to another building.
function total(values: unknown[]) {
  return values.length && values.every(known) ? values.reduce((sum, v) => sum + v, 0) : null;
}
const bedrooms: Record<string, number> = { studio: 0, '1br': 1, '2br': 2, '3br': 3 };

export interface BuildingSummaryProps {
  elements: Element[];
  buildings: Element[];
  metrics: SiteMetrics;
  averageMixSqFt: number | null;
  scene?: DrawingScene | null;
  floorSchedule?: FloorScheduleCheck | null;
}

/** One structure can span several bars. Its code program is repeated on each bar, not additive. */
function structures(buildings: Element[], scene?: DrawingScene | null) {
  const groups = new Map<string, Element[]>();
  for (const b of buildings) {
    const group = b.properties.engineStructureGroup;
    const key = group == null || group === '' ? b.id : `group-${group}`;
    const bars = groups.get(key) ?? [];
    bars.push(b);
    groups.set(key, bars);
  }
  return [...groups.values()].map(bars => {
    const first = bars[0]!;
    const drawn = bars.map(b => scene?.buildings.find(d => d.id === b.id));
    const code = drawn[0]?.buildingCode;
    const p = first.properties;
    const gross = total(bars.map(b => b.properties.engineGrossSqFt));
    const units = total(bars.map(b => b.properties.planUnits));
    const excluded = total(bars.map(b => b.properties.nonunitSf ?? 0));
    const basis = gross && excluded != null && gross > excluded ? gross - excluded : null;
    return {
      id: first.id,
      name: bars.map((b, i) => drawn[i]?.tag || b.name.split(' · ')[0]).join(' + '),
      gross, units, basis,
      construction: code?.source === 'rulebook' ? 'See code checks' : p.engineConstruction as string | undefined,
      stairs: code ? code.exitStairs : p.engineExitStairs as number | undefined,
      cars: code ? code.elevatorCars : p.engineElevatorCars as number | undefined,
    };
  });
}

export function BuildingSummary({ elements, buildings, metrics, averageMixSqFt, scene, floorSchedule }: BuildingSummaryProps) {
  const program = metrics.apartmentProgram;
  const homes = known(metrics.totalUnits) ? metrics.totalUnits : total(buildings.map(b => b.properties.planUnits));
  const net = program?.netSqFt;
  const gross = metrics.totalBuiltSF;
  const groups = structures(buildings, scene);
  const totalBasis = total(groups.map(b => b.basis));
  const allocate = groups.length > 1 && known(net) && net > 0 && totalBasis != null && totalBasis > 0;
  const mix = buildings.flatMap(b => b.properties.unitMix ?? []);
  const completeMix = homes != null && total(mix.map(m => m.count)) === homes;
  // Reuse the schedule's weighted average only when every size matches a reported net area.
  // A fallback size from the standard mix cannot establish a project's net average.
  const measuredMix = completeMix && mix.every(m => m.avgSqft > 0 && m.avgSqft === program?.netSqFtByType?.[m.type]);
  const beds = completeMix ? total(mix.map(m => {
    const perHome = bedrooms[m.type];
    return perHome == null ? null : perHome * m.count;
  })) : null;
  const counts = parkingCounts(metrics);
  // On a mixed plan, the garage can have a count while a surface bay is still unknown, or vice versa.
  const hasTotal = metrics.stallsProvided != null || parkingSupplyTruth(elements, metrics).provided != null;
  const parking = [
    ['Provided', hasTotal ? parkingDrawnTotal(counts) : null],
    ['Required by code', counts.required],
    ['Market target', metrics.parkingMarketTarget ?? null],
  ] as const;
  const targetHomes = metrics.engineParking?.ratioHomes;
  const levels = counts.garageLevels;
  const garageArea = levels ? total(levels.map(l => l.sqFt)) : null;
  const shared = elements.flatMap(e => {
    const p = e.properties;
    if (p.use === 'amenity' || e.type === 'greenspace') return [{ id: e.id, name: e.name, sf: p.areaSqFt }];
    if (p.groundFloorUse === 'amenity') return [{ id: e.id, name: p.groundFloorAmenityName ?? 'Ground-floor amenity', sf: p.groundFloorAmenitySqFt }];
    return [];
  });
  const summary = [
    { id: 'project', name: 'Project', units: homes, gross, net, efficiency: program?.efficiency },
    ...groups.map(b => {
      const buildingNet = groups.length === 1 ? net : allocate && b.basis ? net * b.basis / totalBasis : null;
      return { ...b, net: buildingNet, efficiency: buildingNet && b.gross ? buildingNet / b.gross : null };
    }),
  ];
  return (
    <section className="mb-3 space-y-2 text-xs text-gray-800 tabular-nums" data-testid="building-summary">
      <h3 className="font-semibold text-gray-900">Building summary</h3>
      <div className="overflow-x-auto">
        <table aria-label="Building summary" className="w-full text-right [&_td]:py-1 [&_th]:font-medium">
          <thead className="text-gray-600"><tr>
            <th className="text-left">Building</th><th>Homes</th><th>Gross</th><th>Net rentable</th><th>Efficiency</th>
          </tr></thead>
          <tbody>
            {summary.map(b => <tr key={b.id} className={b.id === 'project' ? 'bg-slate-50 font-semibold' : ''}>
              <th scope="row" className="text-left">{b.name}</th><td>{n(b.units)}</td><td>{area(b.gross)}</td>
              <td>{area(b.net)}</td><td>{pct(b.efficiency)}</td>
            </tr>)}
          </tbody>
        </table>
      </div>
      {allocate && <p className="text-gray-600">Building estimates split the project’s net area by gross floor area after nonresidential space.</p>}
      <p>Per home · {area(homes ? gross / homes : null)} gross · {area(measuredMix ? averageMixSqFt : null)} average net in the unit mix</p>
      {groups.map(b => <p key={b.id}>
        <b>{b.name}</b> · {b.construction || 'Construction type not reported'}
        {known(b.stairs) && ` · ${b.stairs} exit stair${b.stairs === 1 ? '' : 's'}`}
        {known(b.cars) && ` · ${b.cars} elevator car${b.cars === 1 ? '' : 's'}`}
      </p>)}
      <table aria-label="Parking ratios" className="w-full text-right [&_th]:font-medium">
        <thead className="text-gray-600"><tr>
          <th className="text-left">Parking</th><th>Stalls</th><th>Per home</th><th>Per bedroom</th>
        </tr></thead>
        <tbody>{parking.map(([label, stalls]) => <tr key={label}>
          <th scope="row" className="text-left">{label}</th>
          <td>{stalls == null ? '—' : n(stalls)}</td><td>{ratio(stalls, homes)}</td><td>{ratio(stalls, beds)}</td>
        </tr>)}</tbody>
      </table>
      {metrics.parkingMarketTarget != null && known(targetHomes) && homes != null && targetHomes > 0 && targetHomes !== homes &&
        <p className="text-gray-600">The target was set for {n(targetHomes)} homes. These ratios use the current {n(homes)} homes.</p>}
      {levels && <p>Garage · {levels.map(l => `${l.label} ${n(l.drawn)} stalls`).join(' · ')}
        {garageArea != null && !!counts.structured && ` · ${area(garageArea / counts.structured)} per stall`}
      </p>}
      {floorSchedule && <details>
        <summary className="cursor-pointer font-medium">Floor drawings · {n(floorSchedule.drawn)} drawn for {n(homes)} planned homes</summary>
        <table aria-label="Homes drawn by floor" className="mt-1 w-full text-right">
          <thead><tr><th className="text-left">Building · floor</th><th>Studio</th><th>1 bed</th><th>2 bed</th><th>3 bed</th><th>Drawn</th></tr></thead>
          <tbody>{floorSchedule.floors.map(f => <tr key={f.building + '-' + f.story}>
            <th scope="row" className="text-left font-normal">{f.building} · {n(f.story)}</th>
            {Object.keys(bedrooms).map(t => <td key={t}>{n(f.drawnMix[t] ?? 0)}</td>)}<td>{n(f.drawn)}</td>
          </tr>)}</tbody>
        </table>
        <p className="text-gray-600">Upper floors repeat the typical floor plan.</p>
      </details>}
      {shared.length > 0 && <details>
        <summary className="cursor-pointer font-medium">Amenities and open space</summary>
        {shared.map(e => <p key={e.id}>{e.name} · {area(e.sf)}
          {homes != null && homes > 0 && known(e.sf) && e.sf > 0 && ` · ${area(e.sf / homes)} per home`}</p>)}
      </details>}
    </section>
  );
}
