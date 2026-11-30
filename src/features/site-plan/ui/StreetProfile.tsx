/**
 * Street profiles (2026-09-04): existing grade along each through-street's
 * centreline from the parcel topography — the plan-and-profile view a civil
 * sheet carries. Stations in feet, elevations in NAVD88 feet, the vertical
 * exaggeration stated.
 *
 * Audit 99ebcc9 (item 3): where the plan carries its street centre lines, the tab shows the designed profile the 3D view
 * and the section stand on (render3d/streetProfileReport over terrain gradeMassingSite): existing and finished grade
 * together, station by station, with the grade, curve, junction and tie-in checks and the assumptions it is drawn to.
 * It is an assumed design for feasibility, labelled so; the construction profile remains the civil's.
 */
import React from 'react';
import { designAssumptions, designedStreetsCsv, stationText, type DesignedStreetReport, type Earthwork } from '../render3d/streetProfileReport';
import type { Position } from 'geojson';
import type { Element } from '../../../engine/types';
import { TopoGrid, profileAlong, stationLabel, type ParcelTopo, type ProfilePoint } from '../api/parcelTopo';

export interface StreetProfileData {
  id: string;
  name: string;
  widthFt: number | null;
  lengthFt: number;
  points: ProfilePoint[];
  startZ: number;
  endZ: number;
  lowZ: number;
  highZ: number;
  /** end-to-end grade, % (signed: positive rises along the station) */
  overallGradePct: number;
  /** steepest grade between consecutive samples, % (absolute) */
  maxGradePct: number;
  hazardCrossingFt: number | null;
}

export function buildStreetProfiles(elements: Element[], grid: TopoGrid | null, stepFt = 25): StreetProfileData[] {
  if (!grid) return [];
  const out: StreetProfileData[] = [];
  for (const el of elements) {
    const p = el.properties as Record<string, unknown> | undefined;
    if (el.type !== 'circulation' || p?.kind !== 'through' || !Array.isArray(p.centerline2274)) continue;
    const pts = profileAlong(grid, p.centerline2274 as Position[], stepFt);
    if (pts.length < 2) continue;
    const zs = pts.map(q => q.zFt);
    const L = pts[pts.length - 1].stationFt;
    let maxG = 0;
    for (let i = 1; i < pts.length; i++) {
      const run = pts[i].stationFt - pts[i - 1].stationFt;
      if (run > 0) maxG = Math.max(maxG, Math.abs((pts[i].zFt - pts[i - 1].zFt) / run) * 100);
    }
    out.push({
      id: el.id,
      name: String(el.name ?? 'Street'),
      widthFt: typeof p.widthFt === 'number' ? p.widthFt : null,
      lengthFt: Math.round(L),
      points: pts,
      startZ: zs[0],
      endZ: zs[zs.length - 1],
      lowZ: Math.min(...zs),
      highZ: Math.max(...zs),
      overallGradePct: L > 0 ? Math.round(((zs[zs.length - 1] - zs[0]) / L) * 1000) / 10 : 0,
      maxGradePct: Math.round(maxG * 10) / 10,
      hazardCrossingFt: typeof p.hazardCrossingFt === 'number' && p.hazardCrossingFt > 0 ? p.hazardCrossingFt : null,
    });
  }
  return out;
}

const W = 760, H = 180, ML = 46, MR = 14, MT = 16, MB = 28;

const ProfileChart: React.FC<{ d: StreetProfileData }> = ({ d }) => {
  const plotW = W - ML - MR, plotH = H - MT - MB;
  const L = Math.max(1, d.lengthFt);
  const range = Math.max(4, d.highZ - d.lowZ);
  const pad = range * 0.15;
  const zLo = d.lowZ - pad, zHi = d.highZ + pad;
  const sx = (s: number) => ML + (s / L) * plotW;
  const sy = (z: number) => MT + plotH - ((z - zLo) / (zHi - zLo)) * plotH;
  const exag = (plotH / (zHi - zLo)) / (plotW / L);
  const path = d.points.map((p, i) => `${i === 0 ? 'M' : 'L'}${sx(p.stationFt).toFixed(1)},${sy(p.zFt).toFixed(1)}`).join(' ');
  const stationStep = L > 1500 ? 200 : 100;
  const stations: number[] = [];
  for (let s = 0; s <= L; s += stationStep) stations.push(s);
  const zStep = zHi - zLo > 30 ? 10 : zHi - zLo > 12 ? 5 : zHi - zLo > 4 ? 2 : 1;
  const zTicks: number[] = [];
  for (let z = Math.ceil(zLo / zStep) * zStep; z <= zHi; z += zStep) zTicks.push(z);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={`${d.name} existing grade profile`}>
      <rect x={ML} y={MT} width={plotW} height={plotH} fill="#FAFAF9" stroke="#E7E5E4" />
      {zTicks.map(z => (
        <g key={`z${z}`}>
          <line x1={ML} x2={ML + plotW} y1={sy(z)} y2={sy(z)} stroke="#E7E5E4" strokeWidth={0.6} />
          <text x={ML - 4} y={sy(z) + 3} fontSize={9} textAnchor="end" fill="#78716C">{z}</text>
        </g>
      ))}
      {stations.map(s => (
        <g key={`s${s}`}>
          <line x1={sx(s)} x2={sx(s)} y1={MT} y2={MT + plotH} stroke="#E7E5E4" strokeWidth={0.6} />
          <text x={sx(s)} y={MT + plotH + 12} fontSize={9} textAnchor="middle" fill="#78716C">{stationLabel(s)}</text>
        </g>
      ))}
      <path d={path} fill="none" stroke="#92400E" strokeWidth={1.6} />
      <circle cx={sx(0)} cy={sy(d.startZ)} r={2.4} fill="#92400E" />
      <circle cx={sx(L)} cy={sy(d.endZ)} r={2.4} fill="#92400E" />
      <text x={sx(0) + 4} y={sy(d.startZ) - 5} fontSize={9} fill="#57534E">EG {d.startZ.toFixed(1)}</text>
      <text x={sx(L) - 4} y={sy(d.endZ) - 5} fontSize={9} textAnchor="end" fill="#57534E">EG {d.endZ.toFixed(1)}</text>
      <text x={ML + plotW} y={MT + plotH + 24} fontSize={8.5} textAnchor="end" fill="#A8A29E">
        station (ft) · elevation NAVD88 (ft) · vertical exaggeration {exag >= 10 ? Math.round(exag) : exag.toFixed(1)}×
      </text>
    </svg>
  );
};

/** Existing and finished grade on one chart, cut and fill shaded between them. */
const DesignedChart: React.FC<{ d: DesignedStreetReport }> = ({ d }) => {
  const plotW = W - ML - MR, plotH = H - MT - MB;
  const L = Math.max(1, d.lengthFt);
  const zs = d.stations.flatMap(st => [st.egFt, st.fgFt]);
  const lo = Math.min(...zs), hi = Math.max(...zs);
  const range = Math.max(4, hi - lo), pad = range * 0.15;
  const zLo = lo - pad, zHi = hi + pad;
  const sx = (s: number) => ML + (s / L) * plotW;
  const sy = (z: number) => MT + plotH - ((z - zLo) / (zHi - zLo)) * plotH;
  const exag = (plotH / (zHi - zLo)) / (plotW / L);
  const line = (key: 'egFt' | 'fgFt') => d.stations.map((st, i) => `${i === 0 ? 'M' : 'L'}${sx(st.stationFt).toFixed(1)},${sy(st[key]).toFixed(1)}`).join(' ');
  const band = `${line('egFt')} ${[...d.stations].reverse().map(st => `L${sx(st.stationFt).toFixed(1)},${sy(st.fgFt).toFixed(1)}`).join(' ')} Z`;
  const stationStep = L > 1500 ? 200 : 100;
  const ticks: number[] = [];
  for (let s = 0; s <= L; s += stationStep) ticks.push(s);
  const zStep = zHi - zLo > 30 ? 10 : zHi - zLo > 12 ? 5 : zHi - zLo > 4 ? 2 : 1;
  const zTicks: number[] = [];
  for (let z = Math.ceil(zLo / zStep) * zStep; z <= zHi; z += zStep) zTicks.push(z);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={`${d.name} existing and designed profile`} data-testid={`designed-profile-chart-${d.id}`}>
      <rect x={ML} y={MT} width={plotW} height={plotH} fill="#FAFAF9" stroke="#E7E5E4" />
      {zTicks.map(z => (
        <g key={`z${z}`}>
          <line x1={ML} x2={ML + plotW} y1={sy(z)} y2={sy(z)} stroke="#E7E5E4" strokeWidth={0.6} />
          <text x={ML - 4} y={sy(z) + 3} fontSize={9} textAnchor="end" fill="#78716C">{z}</text>
        </g>
      ))}
      {ticks.map(s => (
        <g key={`s${s}`}>
          <line x1={sx(s)} x2={sx(s)} y1={MT} y2={MT + plotH} stroke="#E7E5E4" strokeWidth={0.6} />
          <text x={sx(s)} y={MT + plotH + 12} fontSize={9} textAnchor="middle" fill="#78716C">{stationText(s)}</text>
        </g>
      ))}
      <path d={band} fill="#A8A29E" fillOpacity={0.22} stroke="none" />
      <path d={line('egFt')} fill="none" stroke="#92400E" strokeWidth={1.4} strokeDasharray="4 3" />
      <path d={line('fgFt')} fill="none" stroke="#1D4ED8" strokeWidth={1.8} />
      {d.junctions.map(j => (
        <g key={`j${j.with}${j.stationFt}`}>
          <line x1={sx(j.stationFt)} x2={sx(j.stationFt)} y1={MT} y2={MT + plotH} stroke="#1D4ED8" strokeWidth={0.8} strokeDasharray="2 2" />
          <text x={sx(j.stationFt) + 3} y={MT + 9} fontSize={8.5} fill="#1D4ED8">{j.withName}</text>
        </g>
      ))}
      <text x={ML + 4} y={MT + plotH - 6} fontSize={8.5} fill="#57534E">— — existing (EG)   —— designed (FG)   shaded: cut / fill</text>
      <text x={ML + plotW} y={MT + plotH + 24} fontSize={8.5} textAnchor="end" fill="#A8A29E">
        station (ft) · elevation NAVD88 (ft) · vertical exaggeration {exag >= 10 ? Math.round(exag) : exag.toFixed(1)}×
      </text>
    </svg>
  );
};

const DesignedStreet: React.FC<{ d: DesignedStreetReport }> = ({ d }) => (
  <div data-testid={`designed-profile-${d.id}`} data-ok={d.checks.every(c => c.ok) ? 'true' : 'false'}>
    <div className="flex flex-wrap items-baseline gap-x-3 text-xs">
      <span className="font-semibold text-gray-800">{d.name}{d.privateLane ? ' (private lane)' : ''} · existing and designed</span>
      <span className="text-gray-600">
        {d.lengthFt.toLocaleString()} ft · steepest {d.maxGradePct}% of {d.limitPct}% · K crest {d.minKCrest ?? '—'} / sag {d.minKSag ?? '—'} · deepest cut {d.deepestCutFt} ft · deepest fill {d.deepestFillFt} ft
      </span>
    </div>
    <DesignedChart d={d} />
    <ul className="mt-1 grid grid-cols-1 gap-x-4 gap-y-0.5 text-[11px] sm:grid-cols-2" data-testid={`designed-profile-checks-${d.id}`}>
      {d.checks.map(c => (
        <li key={c.id} data-check={c.id} data-ok={c.ok ? 'true' : 'false'} className={c.ok ? 'text-gray-700' : 'text-amber-800'}>
          <span aria-hidden>{c.ok ? '✓' : '⚠'}</span> {c.label}: <span className="text-gray-500">{c.detail}</span>
        </li>
      ))}
    </ul>
    <details className="mt-1 text-[11px]">
      <summary className="cursor-pointer text-gray-600">Stations ({d.stations.length})</summary>
      <table className="mt-1 w-full text-right tabular-nums" data-testid={`designed-profile-stations-${d.id}`}>
        <thead className="text-gray-500"><tr><th className="text-left font-normal">Station</th><th className="font-normal">EG (ft)</th><th className="font-normal">FG (ft)</th><th className="font-normal">Cut (−) / fill (+)</th><th className="font-normal">Grade to next</th></tr></thead>
        <tbody>
          {d.stations.map(st => (
            <tr key={st.stationFt} className="border-t border-gray-100">
              <td className="text-left">{stationText(st.stationFt)}</td>
              <td>{st.egFt.toFixed(2)}</td>
              <td>{st.fgFt.toFixed(2)}</td>
              <td>{st.cutFillFt > 0 ? '+' : ''}{st.cutFillFt.toFixed(2)}</td>
              <td>{st.gradePct == null ? '—' : `${st.gradePct > 0 ? '+' : ''}${st.gradePct.toFixed(2)}%`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  </div>
);

export const StreetProfilePanel: React.FC<{
  profiles: StreetProfileData[]; topo: ParcelTopo | null;
  /** the designed streets the 3D view stands on, for this plan revision (null: not read yet) */
  designed?: { revision: string | null; reports: DesignedStreetReport[]; earthwork?: Earthwork | null } | null;
}> = ({ profiles, topo, designed }) => {
  const ew = designed?.earthwork && (designed.earthwork.cutCy || designed.earthwork.fillCy) ? designed.earthwork : null;
  const earthworkLine = ew && (
    <div data-testid="earthwork" className="rounded border border-gray-200 bg-gray-50 px-2 py-1 text-[11px] text-gray-700">
      <span className="font-medium text-gray-800">Earthwork (same grading as the 3D view):</span>{' '}
      cut {ew.cutCy.toLocaleString()} cy · fill {ew.fillCy.toLocaleString()} cy · net {ew.netCy > 0 ? `${ew.netCy.toLocaleString()} cy import` : ew.netCy < 0 ? `${(-ew.netCy).toLocaleString()} cy export` : 'balanced'}
      {' '}· in the streets: cut {ew.streetCutCy.toLocaleString()} / fill {ew.streetFillCy.toLocaleString()} cy · {ew.disturbedAcres} ac regraded
      <span className="text-gray-500"> · {ew.cellFt}-ft lattice; no topsoil strip, swell or shrink; feasibility quantity</span>
    </div>
  );
  if (topo && designed?.reports.length) {
    return (
      <div data-testid="street-profile" data-designed="true" className="p-3 space-y-4">
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-gray-600">
          <span>Designed street profiles: the same grading the 3D view and the section show{designed.revision ? `, plan revision ${designed.revision.slice(0, 8)}` : ''}. Assumed, for feasibility: not a construction drawing.</span>
          <button
            type="button" data-testid="designed-profile-csv"
            className="rounded border border-gray-300 bg-white px-2 py-0.5 text-[11px] text-gray-700 hover:bg-gray-50"
            onClick={() => {
              const url = URL.createObjectURL(new Blob([designedStreetsCsv(designed.reports, designed.revision, designed.earthwork ?? null)], { type: 'text/csv' }));
              const a = document.createElement('a');
              a.href = url; a.download = `street-profiles${designed.revision ? `-${designed.revision.slice(0, 8)}` : ''}.csv`; a.click();
              setTimeout(() => URL.revokeObjectURL(url), 1000);
            }}
          >Download stations (CSV)</button>
        </div>
        {earthworkLine}
        {designed.reports.map(d => <DesignedStreet key={d.id} d={d} />)}
        <div className="text-[10px] text-gray-500" data-testid="designed-profile-assumptions">
          <div className="font-medium text-gray-600">Drawn to</div>
          <ul className="list-disc pl-4">{designAssumptions().map(a => <li key={a}>{a}</li>)}</ul>
          <div className="mt-1 text-gray-400">{topo.source ?? 'USGS 3DEP 1 m DEM'} · {topo.spacing_ft}-ft sample grid · parcel {topo.z_min_ft}–{topo.z_max_ft} ft, mean slope {topo.mean_slope_pct}%, steepest {topo.max_slope_pct}%.</div>
        </div>
      </div>
    );
  }
  if (!topo) {
    return (
      <div data-testid="street-profile-empty" className="p-4 text-xs text-gray-500">
        Topography is not available for this parcel yet (USGS 3DEP fetch pending or unreachable) — no profile can be drawn.
      </div>
    );
  }
  if (profiles.length === 0) {
    return (
      <div data-testid="street-profile-empty" className="p-4 space-y-2 text-xs text-gray-500">
        <div>No through-street on this plan to profile. Topography: {topo.z_min_ft}–{topo.z_max_ft} ft, mean slope {topo.mean_slope_pct}%, steepest {topo.max_slope_pct}%.</div>
        {earthworkLine}
      </div>
    );
  }
  return (
    <div data-testid="street-profile" className="p-3 space-y-4">
      {earthworkLine}
      {profiles.map(d => (
        <div key={d.id} data-testid={`street-profile-${d.id}`}>
          <div className="flex flex-wrap items-baseline gap-x-3 text-xs">
            <span className="font-semibold text-gray-800">{d.name} · existing grade</span>
            <span className="text-gray-600">
              {d.lengthFt.toLocaleString()} ft{d.widthFt ? ` · ${d.widthFt}' R.O.W.` : ''} · EG {d.startZ.toFixed(1)} → {d.endZ.toFixed(1)} ·{' '}
              {d.overallGradePct > 0 ? '+' : ''}{d.overallGradePct}% overall · steepest {d.maxGradePct}% over 25 ft · low {d.lowZ.toFixed(1)} / high {d.highZ.toFixed(1)}
              {d.hazardCrossingFt ? ` · crosses ${d.hazardCrossingFt} ft of held-out land (culvert / bridge)` : ''}
            </span>
          </div>
          <ProfileChart d={d} />
        </div>
      ))}
      <div className="text-[10px] text-gray-400">
        {topo.source ?? 'USGS 3DEP 1 m DEM'} · {topo.spacing_ft}-ft sample grid · parcel {topo.z_min_ft}–{topo.z_max_ft} ft, mean slope {topo.mean_slope_pct}%, steepest {topo.max_slope_pct}%. Existing grade only — the design profile is the civil's.
      </div>
    </div>
  );
};

export default StreetProfilePanel;
