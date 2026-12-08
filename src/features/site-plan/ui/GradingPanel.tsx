/**
 * The Grading tab: the cut/fill of the plan, measured on the same finished surface the 3D draws (render3d/gradingReport),
 * with the engine's own figures beside it (owner, 12-07: "Should we add an entire cut/fill module/view that shows this so
 * that we know what's happening and that it's actually working correctly?" ... "yes, build it").
 */
import { useEffect, useRef, useState } from 'react';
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

/** Contour segments of `level` through a grid of values at cell centres (marching squares), in grid units. */
export function contourSegments(v: Float32Array, nx: number, ny: number, level: number, keep?: (i: number, j: number) => boolean): Array<[number, number, number, number]> {
  const out: Array<[number, number, number, number]> = [];
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    if (keep && !keep(i, j)) continue;
    const a = v[j * nx + i]!, b = v[j * nx + i + 1]!, c = v[(j + 1) * nx + i + 1]!, d = v[(j + 1) * nx + i]!;
    const pts: Array<[number, number]> = [];
    const edge = (p: number, q: number, x1: number, y1: number, x2: number, y2: number) => {
      if ((p - level) * (q - level) < 0) { const t = (level - p) / (q - p); pts.push([x1 + (x2 - x1) * t, y1 + (y2 - y1) * t]); }
    };
    edge(a, b, i, j, i + 1, j); edge(b, c, i + 1, j, i + 1, j + 1); edge(c, d, i + 1, j + 1, i, j + 1); edge(d, a, i, j + 1, i, j);
    if (pts.length >= 2) out.push([pts[0]![0], pts[0]![1], pts[1]![0], pts[1]![1]]);
    if (pts.length === 4) out.push([pts[2]![0], pts[2]![1], pts[3]![0], pts[3]![1]]);
  }
  return out;
}

/**
 * The grading plan, drawn the way a civil grading sheet is (owner, 12-08: "What do professional service firms use for
 * this? Let's mimic that view"): existing contours dashed and screened, proposed contours solid where the ground changes,
 * 5-ft index contours heavier and labelled, finished-floor elevations in the houses, top and bottom of wall elevations,
 * slope arrows with the grade on the driveways and streets, a north arrow and a scale bar.
 */
export function GradingPlanMap({ report, width = 520 }: { report: GradingReport; width?: number }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const { map } = report;
  const w = map.nx * map.cellM, h = map.ny * map.cellM;
  const scale = width / Math.max(1, w);
  const height = Math.max(1, Math.round(h * scale));
  useEffect(() => {
    const cv = ref.current, ctx = cv?.getContext('2d');
    if (!cv || !ctx) return;
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, cv.width, cv.height);
    const toPx = (p: [number, number]) => [(p[0] - map.x0) * scale, height - (p[1] - map.y0) * scale] as const;
    const gridPx = (gi: number, gj: number) => [(gi + 0.5) * map.cellM * scale, height - (gj + 0.5) * map.cellM * scale] as const;
    const ring = (r: Array<[number, number]>) => { ctx.beginPath(); r.forEach((p, k) => { const [x, y] = toPx(p); if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y); }); ctx.closePath(); };
    for (const o of report.outlines) if (o.kind === 'paved' && o.ring.length >= 3) { ring(o.ring); ctx.fillStyle = '#eceff3'; ctx.fill(); ctx.strokeStyle = '#9ca3af'; ctx.lineWidth = 0.7; ctx.stroke(); }
    for (const o of report.outlines) if (o.kind === 'other' && o.ring.length >= 3) { ring(o.ring); ctx.strokeStyle = '#d1d5db'; ctx.lineWidth = 0.6; ctx.stroke(); }
    const all = [...map.existingFt, ...map.finishedFt].filter(Number.isFinite);
    const lo = Math.floor(Math.min(...all)), hi = Math.ceil(Math.max(...all));
    const step = hi - lo > 80 ? 2 : 1, index = step * 5;
    const graded = (i: number, j: number) => [[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]].some(([a, b]) => Math.abs(map.depthM[b! * map.nx + a!]!) >= 0.05);
    const labels: Array<{ x: number; y: number; text: string; colour: string }> = [];
    const draw = (grid: Float32Array, proposed: boolean) => {
      for (let L = Math.ceil(lo / step) * step; L <= hi; L += step) {
        const segs = contourSegments(grid, map.nx, map.ny, L, proposed ? graded : undefined);
        if (!segs.length) continue;
        const isIndex = L % index === 0;
        ctx.beginPath();
        for (const [x1, y1, x2, y2] of segs) { const [a, b] = gridPx(x1, y1), [c, d] = gridPx(x2, y2); ctx.moveTo(a, b); ctx.lineTo(c, d); }
        ctx.setLineDash(proposed ? [] : [4, 3]);
        ctx.strokeStyle = proposed ? (isIndex ? '#5b2a0c' : '#9a4a1c') : (isIndex ? '#8b9099' : '#bfc3c9');
        ctx.lineWidth = proposed ? (isIndex ? 1.6 : 0.8) : (isIndex ? 1 : 0.6);
        ctx.stroke();
        if (isIndex) for (let k = Math.floor(segs.length / 3); k < segs.length; k += 140) {
          const [x1, y1, x2, y2] = segs[k]!; const [a, b] = gridPx((x1 + x2) / 2, (y1 + y2) / 2);
          labels.push({ x: a, y: b, text: String(L), colour: proposed ? '#5b2a0c' : '#6b7280' });
        }
      }
      ctx.setLineDash([]);
    };
    draw(map.existingFt, false);
    draw(map.finishedFt, true);
    // houses with their finished floor
    const ffe = new Map(report.pads.map(p => [p.id, p.modelFt]));
    for (const o of report.outlines) if (o.kind === 'building' && o.ring.length >= 3) {
      ring(o.ring); ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.strokeStyle = '#111827'; ctx.lineWidth = 1.4; ctx.stroke();
      const f = o.id ? ffe.get(o.id) : undefined;
      if (f != null) { const c = o.ring.reduce((t, p) => [t[0] + p[0] / o.ring.length, t[1] + p[1] / o.ring.length], [0, 0]); const [x, y] = toPx(c as [number, number]); labels.push({ x, y, text: `FF ${f.toFixed(1)}`, colour: '#111827' }); }
    }
    // retaining walls: heavy, with top and bottom of wall
    for (const wall of report.walls) { ctx.beginPath(); wall.path.forEach((p, k) => { const [x, y] = toPx(p); if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y); }); ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 2.6; ctx.stroke(); }
    for (const g of report.wallGroups) if (g.at && g.topFt != null && g.bottomFt != null && g.height_ft >= 1.5 && g.length_ft >= 10) {
      const [x, y] = toPx(g.at); labels.push({ x, y: y - 6, text: `TW ${g.topFt.toFixed(1)} / BW ${g.bottomFt.toFixed(1)}`, colour: '#1f2937' });
    }
    // slope arrows, pointing downhill, with the grade
    const arrow = (x: number, y: number, dx: number, dy: number, text: string, colour: string) => {
      const L = 16, ex = x + dx * L, ey = y + dy * L;
      ctx.beginPath(); ctx.moveTo(x - dx * L, y - dy * L); ctx.lineTo(ex, ey); ctx.strokeStyle = colour; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(ex, ey); ctx.lineTo(ex - dx * 6 - dy * 4, ey - dy * 6 + dx * 4); ctx.lineTo(ex - dx * 6 + dy * 4, ey - dy * 6 - dx * 4); ctx.closePath(); ctx.fillStyle = colour; ctx.fill();
      labels.push({ x: x + dy * 10, y: y - dx * 10, text, colour });
    };
    for (const d of report.drives) if (d.from && d.to && d.stations.length >= 2) {
      const [ax, ay] = toPx(d.from), [bx, by] = toPx(d.to); const up = d.stations[d.stations.length - 1]!.finishedFt >= d.stations[0]!.finishedFt;
      const l = Math.hypot(bx - ax, by - ay) || 1; const dx = (up ? ax - bx : bx - ax) / l, dy = (up ? ay - by : by - ay) / l;
      arrow((ax + bx) / 2, (ay + by) / 2, dx, dy, `${d.maxGradePct}%`, d.maxGradePct > 12.5 ? '#b91c1c' : '#1d4ed8');
    }
    for (const a of report.streetArrows) { const [x, y] = toPx(a.at); arrow(x, y, a.down[0], -a.down[1], `${a.pct}%`, a.pct > 10.05 ? '#b91c1c' : '#374151'); }
    // labels on a white halo
    ctx.font = '10px ui-sans-serif, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const t of labels) { ctx.lineWidth = 3; ctx.strokeStyle = '#ffffff'; ctx.strokeText(t.text, t.x, t.y); ctx.fillStyle = t.colour; ctx.fillText(t.text, t.x, t.y); }
    // north arrow and scale bar
    ctx.fillStyle = '#111827'; ctx.beginPath(); ctx.moveTo(cv.width - 22, 14); ctx.lineTo(cv.width - 28, 30); ctx.lineTo(cv.width - 16, 30); ctx.closePath(); ctx.fill(); ctx.fillText('N', cv.width - 22, 40);
    const barFt = [50, 100, 200, 500].find(f => f * 0.3048 * scale > 60) ?? 500, barPx = barFt * 0.3048 * scale;
    ctx.fillRect(12, cv.height - 18, barPx, 3); ctx.textAlign = 'left'; ctx.fillText(`${barFt} ft`, 16 + barPx, cv.height - 16);
  }, [report, map, scale, height]);
  return (
    <figure className="m-0" data-testid="grading-plan">
      <canvas ref={ref} width={Math.round(width)} height={height} className="w-full rounded border border-slate-200" aria-label="Grading plan" />
      <figcaption className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
        <span><span className="mr-1 inline-block w-6 border-t border-dashed border-gray-400 align-middle" />existing contour</span>
        <span><span className="mr-1 inline-block w-6 border-t-2 align-middle" style={{ borderColor: '#9a4a1c' }} />proposed contour (index every 5)</span>
        <span>FF finished floor · TW / BW top and bottom of wall · arrows point downhill</span>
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
  const [mode, setMode] = useState<'plan' | 'cutfill'>('plan');
  if (state.status === 'error') return <p className="p-3 text-sm text-amber-800" data-testid="grading-error">The grading could not be measured: {state.reason}</p>;
  if (state.status !== 'done') return <p className="p-3 text-sm text-slate-600" data-testid="grading-loading">Measuring the grading…</p>;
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
      <div className="inline-flex rounded border border-slate-300 text-xs" role="group" aria-label="Map">
        <button type="button" data-testid="grading-mode-plan" aria-pressed={mode === 'plan'} onClick={() => setMode('plan')} className={`px-3 py-1 ${mode === 'plan' ? 'bg-blue-50 font-semibold text-blue-700' : 'bg-white'}`}>Grading plan</button>
        <button type="button" data-testid="grading-mode-cutfill" aria-pressed={mode === 'cutfill'} onClick={() => setMode('cutfill')} className={`border-l border-slate-300 px-3 py-1 ${mode === 'cutfill' ? 'bg-blue-50 font-semibold text-blue-700' : 'bg-white'}`}>Cut / fill</button>
      </div>
      {mode === 'plan' ? <GradingPlanMap report={r} width={wide ? 900 : 520} /> : <CutFillMap report={r} width={wide ? 900 : 520} />}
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
