/**
 * The Grading tab: the cut/fill of the plan, measured on the same finished surface the 3D draws (render3d/gradingReport),
 * with the engine's own figures beside it (owner, 12-07: "Should we add an entire cut/fill module/view that shows this so
 * that we know what's happening and that it's actually working correctly?" ... "yes, build it").
 */
import React, { useEffect, useRef, useState } from 'react';
import type { GradingReport } from '../render3d/gradingReport';

export type GradingState = { status: 'idle' | 'loading' } | { status: 'error'; reason: string } | { status: 'done'; report: GradingReport };

const FT = 0.3048;
// cut in reds, fill in blues, by depth in feet
const BANDS: Array<{ upTo: number; cut: string; fill: string; label: string }> = [
  { upTo: 1, cut: '#fde2e2', fill: '#dbeafe', label: 'under 1 ft' },
  { upTo: 3, cut: '#f8a5a5', fill: '#93c5fd', label: '1–3 ft' },
  { upTo: 6, cut: '#ef4444', fill: '#3b82f6', label: '3–6 ft' },
  { upTo: 10, cut: '#b91c1c', fill: '#1d4ed8', label: '6–10 ft' },
  { upTo: Infinity, cut: '#7f1d1d', fill: '#1e3a8a', label: 'over 10 ft' },
];
const colourFor = (dM: number) => {
  const ft = Math.abs(dM) / FT;
  if (ft < 0.25) return null;
  const b = BANDS.find(x => ft < x.upTo)!;
  return dM < 0 ? b.cut : b.fill;
};
const money = (v: number | null | undefined) => v == null ? '—' : `$${Math.round(v).toLocaleString()}`;

/** The cut/fill map: the plan drawn over the depth of cut and fill, north up. */
export function CutFillMap({ report, width = 520 }: { report: GradingReport; width?: number }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const { map } = report;
  const w = map.nx * map.cellM, h = map.ny * map.cellM;
  const scale = width / Math.max(1, w);
  const height = Math.max(1, Math.round(h * scale));
  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.fillStyle = '#f8fafc'; ctx.fillRect(0, 0, c.width, c.height);
    const px = map.cellM * scale;
    for (let j = 0; j < map.ny; j++) for (let i = 0; i < map.nx; i++) {
      const col = colourFor(map.depthM[j * map.nx + i]!);
      if (!col) continue;
      ctx.fillStyle = col;
      ctx.fillRect(i * px, height - (j + 1) * px, Math.ceil(px), Math.ceil(px));
    }
    const toPx = (p: [number, number]) => [(p[0] - map.x0) * scale, height - (p[1] - map.y0) * scale] as const;
    for (const o of report.outlines) {
      if (o.ring.length < 3) continue;
      ctx.beginPath();
      o.ring.forEach((p, k) => { const [x, y] = toPx(p); if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
      ctx.closePath();
      ctx.strokeStyle = o.kind === 'building' ? '#111827' : o.kind === 'paved' ? '#6b7280' : '#cbd5e1';
      ctx.lineWidth = o.kind === 'building' ? 1.4 : 0.8;
      ctx.stroke();
    }
    for (const wall of report.walls) {
      ctx.beginPath();
      wall.path.forEach((p, k) => { const [x, y] = toPx(p); if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
      ctx.strokeStyle = wall.engineering ? '#7c2d12' : '#a16207'; ctx.lineWidth = 3; ctx.stroke();
    }
  }, [report, map, scale, height]);
  return (
    <figure className="m-0" data-testid="grading-map">
      <canvas ref={ref} width={Math.round(width)} height={height} className="w-full rounded border border-slate-200" aria-label="Cut and fill map" />
      <figcaption className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
        <span>Cut</span>{BANDS.map(b => <span key={'c' + b.label} className="inline-block h-3 w-5 rounded-sm" style={{ background: b.cut }} title={`cut ${b.label}`} />)}
        <span className="ml-2">Fill</span>{BANDS.map(b => <span key={'f' + b.label} className="inline-block h-3 w-5 rounded-sm" style={{ background: b.fill }} title={`fill ${b.label}`} />)}
        <span className="ml-2">under 1 ft · 1–3 · 3–6 · 6–10 · over 10 ft</span>
        <span className="ml-2"><span className="inline-block h-1 w-5 align-middle" style={{ background: '#a16207' }} /> retaining wall</span>
      </figcaption>
    </figure>
  );
}

/** A driveway's profile: existing and finished ground from the street to the house. */
function DriveProfileChart({ stations }: { stations: GradingReport['drives'][number]['stations'] }) {
  if (stations.length < 2) return null;
  const W = 240, H = 70, len = stations[stations.length - 1]!.ft || 1;
  const zs = stations.flatMap(s => [s.existingFt, s.finishedFt]);
  const lo = Math.min(...zs) - 1, hi = Math.max(...zs) + 1;
  const xy = (ft: number, z: number) => `${((ft / len) * (W - 8) + 4).toFixed(1)},${(H - 4 - ((z - lo) / (hi - lo)) * (H - 8)).toFixed(1)}`;
  return (
    <svg width={W} height={H} role="img" aria-label="Driveway profile" className="block">
      <polyline points={stations.map(s => xy(s.ft, s.existingFt)).join(' ')} fill="none" stroke="#a8a29e" strokeDasharray="3 2" strokeWidth={1.2} />
      <polyline points={stations.map(s => xy(s.ft, s.finishedFt)).join(' ')} fill="none" stroke="#1d4ed8" strokeWidth={1.6} />
    </svg>
  );
}

export function GradingPanel({ state, wide = false }: { state: GradingState; wide?: boolean }) {
  const [drive, setDrive] = useState<string | null>(null);
  if (state.status === 'idle' || state.status === 'loading') return <p className="p-3 text-sm text-slate-600" data-testid="grading-loading">Measuring the grading…</p>;
  if (state.status === 'error') return <p className="p-3 text-sm text-amber-800" data-testid="grading-error">The grading could not be measured: {state.reason}</p>;
  const r = state.report;
  const failed = r.checks.filter(c => !c.pass);
  const shownDrive = r.drives.find(d => d.id === drive) ?? r.drives.slice().sort((a, b) => b.maxGradePct - a.maxGradePct)[0];
  return (
    <div className={`p-3 text-sm ${wide ? 'grid gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]' : 'space-y-4'}`} data-testid="grading-panel">
      <div className="space-y-4">
      <p className="text-xs text-slate-600">Finished ground against the survey, measured on the same surface the 3D draws. Assumed for the picture, not a grading plan: an engineer's grading plan governs.</p>
      <section className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="grading-totals">
        {([
          ['Cut', `${r.earthwork.cutCy.toLocaleString()} CY`],
          ['Fill', `${r.earthwork.fillCy.toLocaleString()} CY`],
          ['Net', r.earthwork.netCy === 0 ? 'balanced' : r.earthwork.netCy > 0 ? `${r.earthwork.netCy.toLocaleString()} CY import` : `${(-r.earthwork.netCy).toLocaleString()} CY export`],
          ['Disturbed', `${r.earthwork.disturbedAcres} ac`],
          ['Earthwork cost', money(r.costs.earthwork)],
          ['Retaining walls', `${r.wallGroups.length} · ${money(r.costs.walls)}`],
          ['Streets (cut / fill)', `${r.earthwork.streetCutCy.toLocaleString()} / ${r.earthwork.streetFillCy.toLocaleString()} CY`],
          ['Checks', failed.length ? `${failed.length} fail` : 'all pass'],
        ] as const).map(([k, v]) => (
          <div key={k} className="rounded border border-slate-200 px-2 py-1.5"><div className="text-[11px] text-slate-500">{k}</div><div className="font-semibold tabular-nums text-slate-900">{v}</div></div>
        ))}
      </section>
      <CutFillMap report={r} width={wide ? 900 : 520} />
      </div>
      <div className="space-y-4">
      <section>
        <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Checks</h4>
        <table className="w-full text-xs" data-testid="grading-checks"><tbody>
          {r.checks.map(c => (
            <tr key={c.id} className="border-t border-slate-100" data-check={c.id} data-pass={c.pass ? 'true' : 'false'}>
              <td className="py-1 pr-2">{c.pass ? <span className="text-emerald-700">✓</span> : <span className="text-red-700">✗</span>} {c.label}</td>
              <td className="py-1 pr-2 tabular-nums">{c.value}{c.detail ? <span className="text-slate-500"> · {c.detail}</span> : null}</td>
              <td className="py-1 text-slate-500">{c.limit}</td>
            </tr>
          ))}
        </tbody></table>
      </section>
      <section>
        <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Engine and 3D, side by side</h4>
        <table className="w-full text-xs" data-testid="grading-reconciliation"><thead><tr className="text-left text-slate-500"><th className="py-1">Figure</th><th>Engine</th><th>3D surface</th><th /></tr></thead><tbody>
          {r.reconciliation.map(x => (
            <tr key={x.label} className="border-t border-slate-100"><td className="py-1">{x.label}</td><td className="tabular-nums">{x.engine}</td><td className="tabular-nums">{x.model}</td>
              <td>{x.agrees == null ? '' : x.agrees ? <span className="text-emerald-700">agrees</span> : <span className="text-amber-700">differs</span>}</td></tr>
          ))}
        </tbody></table>
      </section>
      {r.drives.length > 0 && (
        <section>
          <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Driveways</h4>
          <div className="flex flex-wrap gap-4">
            <table className="text-xs" data-testid="grading-drives"><thead><tr className="text-left text-slate-500"><th className="py-1 pr-2">Home</th><th className="pr-2">Length</th><th className="pr-2">Rise</th><th>Steepest</th></tr></thead><tbody>
              {r.drives.map(d => (
                <tr key={d.id} className={`cursor-pointer border-t border-slate-100 ${shownDrive?.id === d.id ? 'bg-blue-50' : ''}`} onClick={() => setDrive(d.id)}>
                  <td className="py-1 pr-2">{d.label}</td><td className="pr-2 tabular-nums">{d.lengthFt} ft</td><td className="pr-2 tabular-nums">{d.riseFt} ft</td>
                  <td className={`tabular-nums ${d.maxGradePct > 12.5 ? 'text-red-700' : ''}`}>{d.maxGradePct}%</td></tr>
              ))}
            </tbody></table>
            {shownDrive && <div><div className="text-[11px] text-slate-500">{shownDrive.label}: existing (dashed) and finished, street to garage</div><DriveProfileChart stations={shownDrive.stations} /></div>}
          </div>
        </section>
      )}
      {r.pads.length > 0 && (
        <section>
          <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Pads</h4>
          <table className="w-full text-xs" data-testid="grading-pads"><thead><tr className="text-left text-slate-500"><th className="py-1">Home</th><th>Engine</th><th>3D</th><th>Ground under it</th><th>Cut</th><th>Fill</th></tr></thead><tbody>
            {r.pads.map(p => (
              <tr key={p.id} className="border-t border-slate-100"><td className="py-1">{p.label}</td><td className="tabular-nums">{p.engineFt == null ? '—' : `${p.engineFt} ft`}</td><td className="tabular-nums">{p.modelFt} ft</td>
                <td className="tabular-nums">{p.existingLowFt}–{p.existingHighFt} ft</td><td className="tabular-nums">{p.cutFt} ft</td><td className="tabular-nums">{p.fillFt} ft</td></tr>
            ))}
          </tbody></table>
        </section>
      )}
      {r.wallGroups.length > 0 && (
        <section>
          <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Retaining walls</h4>
          <table className="w-full text-xs" data-testid="grading-walls"><thead><tr className="text-left text-slate-500"><th className="py-1">Wall</th><th>Tallest</th><th>Length</th><th>Face</th><th>Cost</th></tr></thead><tbody>
            {r.wallGroups.map((w, i) => (
              <tr key={w.id} className="border-t border-slate-100"><td className="py-1">Wall {i + 1}<span className="text-slate-500"> · {w.source === 'engine' ? "engine's" : 'step in the grade'}</span>{w.engineering ? <span className="text-amber-700"> · engineered</span> : null}</td>
                <td className="tabular-nums">{w.height_ft} ft</td><td className="tabular-nums">{w.length_ft} ft</td><td className="tabular-nums">{w.face_sf.toLocaleString()} SF</td><td className="tabular-nums">{money(w.cost)}</td></tr>
            ))}
          </tbody></table>
        </section>
      )}
      </div>
    </div>
  );
}

export default GradingPanel;
