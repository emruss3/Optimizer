/**
 * The Grading tab: the cut/fill of the plan, measured on the same finished surface the 3D draws (render3d/gradingReport),
 * with the engine's own figures beside it (owner, 12-07: "Should we add an entire cut/fill module/view that shows this so
 * that we know what's happening and that it's actually working correctly?" ... "yes, build it").
 */
import { extent } from '../render3d/extent';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { DriveProfile, GradingReport } from '../render3d/gradingReport';
import { contourSegments, gradingOverlay } from '../render3d/gradingOverlay';
import { checkLine, sectionVerdict, type PlanChecks } from '../api/planChecks';
import { DRIVE_LIMIT_PCT, driveOverLimit } from '../render3d/driveLimit';

export { contourSegments };

export type GradingState = { status: 'idle' | 'loading' } | { status: 'error'; reason: string } | { status: 'done'; report: GradingReport };

/** The plan's failing checks, under a view's own checks header: a header that reads "all pass" of its own checks does
 *  not hide a failure of the plan (site audit, 12-10: "Design checks · all pass" beside "1 of 14 checks fail"). */
export function PlanFailingChecks({ checks, testid }: { checks: ReturnType<typeof sectionVerdict>['plan']; testid: string }) {
  if (!checks.length) return null;
  return (
    <p className="mb-2 rounded border border-red-200 bg-red-50 px-2 py-1.5 text-xs text-red-800" data-testid={testid}>
      <span className="font-semibold">Failing on this plan: </span>{checks.map(checkLine).join('; ')}.
    </p>
  );
}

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

/** The property line, dash-dot as a civil sheet draws it. */
export function propertyLine(ctx: CanvasRenderingContext2D, report: GradingReport, toPx: (p: [number, number]) => readonly [number, number]) {
  const ring = report.site?.ring;
  if (!ring || ring.length < 3) return;
  ctx.beginPath();
  ring.forEach((p, k) => { const [x, y] = toPx(p); if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
  ctx.closePath();
  ctx.setLineDash([10, 3, 2, 3]); ctx.strokeStyle = '#1e293b'; ctx.lineWidth = 1.4; ctx.stroke(); ctx.setLineDash([]);
}
/** North arrow and a scale bar in feet. */
export function northAndScale(ctx: CanvasRenderingContext2D, cv: HTMLCanvasElement, scale: number) {
  ctx.fillStyle = '#111827'; ctx.beginPath(); ctx.moveTo(cv.width - 22, 14); ctx.lineTo(cv.width - 28, 30); ctx.lineTo(cv.width - 16, 30); ctx.closePath(); ctx.fill();
  ctx.font = '10px ui-sans-serif, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('N', cv.width - 22, 40);
  const barFt = [50, 100, 200, 500].find(f => f * FT * scale > 60) ?? 500, barPx = barFt * FT * scale;
  ctx.fillRect(12, cv.height - 18, barPx, 3); ctx.textAlign = 'left'; ctx.fillText(`${barFt} ft`, 16 + barPx, cv.height - 16);
}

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
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, c.width, c.height);
    // the depth bands at the map's own resolution, drawn smoothed to the canvas (a grid of blocks reads as noise)
    const cells = document.createElement('canvas');
    cells.width = map.nx; cells.height = map.ny;
    const cctx = cells.getContext('2d');
    if (cctx) {
      const img = cctx.createImageData(map.nx, map.ny);
      for (let j = 0; j < map.ny; j++) for (let i = 0; i < map.nx; i++) {
        const col = colourFor(map.depthM[j * map.nx + i]!);
        const o = ((map.ny - 1 - j) * map.nx + i) * 4;
        if (!col) { img.data[o + 3] = 0; continue; }
        img.data[o] = parseInt(col.slice(1, 3), 16); img.data[o + 1] = parseInt(col.slice(3, 5), 16); img.data[o + 2] = parseInt(col.slice(5, 7), 16); img.data[o + 3] = 255;
      }
      cctx.putImageData(img, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(cells, 0, 0, map.nx * map.cellM * scale, map.ny * map.cellM * scale);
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
    propertyLine(ctx, report, toPx);
    northAndScale(ctx, c, scale);
  }, [report, map, scale, height]);
  return (
    <figure className="m-0" data-testid="grading-map">
      <canvas ref={ref} width={Math.round(width)} height={height} className="w-full rounded border border-slate-200" aria-label="Cut and fill map" />
      <figcaption className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
        <span>Cut</span>{BANDS.map(b => <span key={'c' + b.label} className="inline-block h-3 w-5 rounded-sm" style={{ background: b.cut }} title={`cut ${b.label}`} />)}
        <span className="ml-2">Fill</span>{BANDS.map(b => <span key={'f' + b.label} className="inline-block h-3 w-5 rounded-sm" style={{ background: b.fill }} title={`fill ${b.label}`} />)}
        <span className="ml-2">under 1 ft · 1–3 · 3–6 · 6–10 · over 10 ft</span>
        <span className="ml-2"><span className="inline-block h-1 w-5 align-middle" style={{ background: '#a16207' }} /> retaining wall</span>
        {report.site ? <span className="ml-2"><span className="mr-1 inline-block w-6 border-t-2 border-dashed border-slate-800 align-middle" />property line</span> : null}
        <span className="ml-2">white: unchanged (under 0.25 ft)</span>
      </figcaption>
    </figure>
  );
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
    // a loop street's island is a hole in its paving: drawn with the paving, filled even-odd, so it stays ground
    const shape = (o: { ring: Array<[number, number]>; holes?: Array<Array<[number, number]>> }) => { ring(o.ring); for (const hole of o.holes ?? []) hole.forEach((p, k) => { const [x, y] = toPx(p); if (k) ctx.lineTo(x, y); else { ctx.closePath(); ctx.moveTo(x, y); } }); ctx.closePath(); };
    for (const o of report.outlines) if (o.kind === 'paved' && o.ring.length >= 3) { shape(o); ctx.fillStyle = '#eceff3'; ctx.fill('evenodd'); ctx.strokeStyle = '#9ca3af'; ctx.lineWidth = 0.7; ctx.stroke(); }
    for (const o of report.outlines) if (o.kind === 'other' && o.ring.length >= 3) { ring(o.ring); ctx.strokeStyle = '#d1d5db'; ctx.lineWidth = 0.6; ctx.stroke(); }
    // one reading of the graded surface for this sheet and the 2D plan's Grading layer
    const overlay = gradingOverlay(report, p => { const [x, y] = toPx(p); return [x, y]; });
    const [e0, e1] = extent(map.existingFt), [f0, f1] = extent(map.finishedFt);
    const lo = Math.floor(Math.min(e0, f0)), hi = Math.ceil(Math.max(e1, f1));
    const step = overlay.stepFt, index = overlay.indexFt;
    const labels: Array<{ x: number; y: number; text: string; colour: string }> = [];
    const stroke = (segs: Array<[number, number, number, number]>, dashed: boolean, isIndex: boolean) => {
      ctx.beginPath();
      for (const [a, b, c, d] of segs) { ctx.moveTo(a, b); ctx.lineTo(c, d); }
      ctx.setLineDash(dashed ? [4, 3] : []);
      ctx.strokeStyle = dashed ? (isIndex ? '#8b9099' : '#bfc3c9') : (isIndex ? '#5b2a0c' : '#9a4a1c');
      ctx.lineWidth = dashed ? (isIndex ? 1 : 0.6) : (isIndex ? 1.6 : 0.8);
      ctx.stroke();
      ctx.setLineDash([]);
    };
    const labelAlong = (segs: Array<[number, number, number, number]>, text: string, colour: string) => {
      for (let k = Math.floor(segs.length / 3); k < segs.length; k += 140) { const [x1, y1, x2, y2] = segs[k]!; labels.push({ x: (x1 + x2) / 2, y: (y1 + y2) / 2, text, colour }); }
    };
    for (let L = Math.ceil(lo / step) * step; L <= hi; L += step) {
      const segs = contourSegments(map.existingFt, map.nx, map.ny, L).map(([x1, y1, x2, y2]) => { const [a, b] = gridPx(x1, y1), [c, d] = gridPx(x2, y2); return [a, b, c, d] as [number, number, number, number]; });
      if (!segs.length) continue;
      stroke(segs, true, L % index === 0);
      if (L % index === 0) labelAlong(segs, String(L), '#6b7280');
    }
    for (const c of overlay.contours) {
      const segs = c.lines.flatMap(l => l.slice(1).map((q, k) => [l[k]![0], l[k]![1], q[0], q[1]] as [number, number, number, number]));
      stroke(segs, false, c.index);
      if (c.index) labelAlong(segs, String(c.elevationFt), '#5b2a0c');
    }
    // houses with their finished floor
    for (const o of report.outlines) if (o.kind === 'building' && o.ring.length >= 3) { ring(o.ring); ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.strokeStyle = '#111827'; ctx.lineWidth = 1.4; ctx.stroke(); }
    for (const f of overlay.floors) labels.push({ x: f.at[0], y: f.at[1], text: f.text, colour: '#111827' });
    // retaining walls: heavy, with top and bottom of wall
    for (const wall of overlay.walls) { ctx.beginPath(); wall.forEach(([x, y], k) => { if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y); }); ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 2.6; ctx.stroke(); }
    for (const w of overlay.wallLabels) labels.push({ x: w.at[0], y: w.at[1] - 6, text: w.text, colour: '#1f2937' });
    // slope arrows, pointing downhill, with the grade
    for (const a of overlay.arrows) {
      const [x, y] = a.at, [dx, dy] = a.down, L = 16, ex = x + dx * L, ey = y + dy * L, colour = a.over ? '#b91c1c' : '#1d4ed8';
      ctx.beginPath(); ctx.moveTo(x - dx * L, y - dy * L); ctx.lineTo(ex, ey); ctx.strokeStyle = colour; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(ex, ey); ctx.lineTo(ex - dx * 6 - dy * 4, ey - dy * 6 + dx * 4); ctx.lineTo(ex - dx * 6 + dy * 4, ey - dy * 6 - dx * 4); ctx.closePath(); ctx.fillStyle = colour; ctx.fill();
      labels.push({ x: x + dy * 10, y: y - dx * 10, text: a.text, colour });
    }
    // labels on a white halo
    ctx.font = '10px ui-sans-serif, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const t of labels) { ctx.lineWidth = 3; ctx.strokeStyle = '#ffffff'; ctx.strokeText(t.text, t.x, t.y); ctx.fillStyle = t.colour; ctx.fillText(t.text, t.x, t.y); }
    propertyLine(ctx, report, toPx);
    northAndScale(ctx, cv, scale);
  }, [report, map, scale, height]);
  return (
    <figure className="m-0" data-testid="grading-plan">
      <canvas ref={ref} width={Math.round(width)} height={height} className="w-full rounded border border-slate-200" aria-label="Grading plan" />
      <figcaption className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
        <span><span className="mr-1 inline-block w-6 border-t border-dashed border-gray-400 align-middle" />existing contour</span>
        <span><span className="mr-1 inline-block w-6 border-t-2 align-middle" style={{ borderColor: '#9a4a1c' }} />proposed contour (index every 5)</span>
        {report.site ? <span><span className="mr-1 inline-block w-6 border-t-2 border-dashed border-slate-800 align-middle" />property line</span> : null}
        <span>FF finished floor · TW / BW top and bottom of wall · arrows point downhill</span>
      </figcaption>
    </figure>
  );
}

/** Match both ends of the measured axis to the service path, which runs from house to street.
 *  Reverse only the displayed stations. Never label an unverified axis as a complete approach. */
function displayDrive(d: DriveProfile, route: GradingSheet['driveRoute']) {
  if (d.basis === 'mapped-frontage') return { ...d, start: 'street', end: 'apron' };
  if (d.basis === 'parcel-line') return { ...d, start: 'parcel line', end: 'court' };
  if (route && route.path.length >= 2 && d.from && d.to) {
    const { path, start } = route;
    const home = path[0]!, street = path[path.length - 1]!;
    const same = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.05;
    if (same(d.from, street) && same(d.to, home)) return { ...d, start, end: 'house' };
    if (same(d.from, home) && same(d.to, street)) {
      const stations = d.stations.slice().reverse().map(s => ({ ...s, ft: Math.round((d.lengthFt - s.ft) * 10) / 10 }));
      return { ...d, from: d.to, to: d.from, start, end: 'house', riseFt: -d.riseFt, stations };
    }
  }
  return { ...d, start: 'start', end: 'end' };
}

function DriveProfileChart({ stations, start, end }: ReturnType<typeof displayDrive>) {
  if (stations.length < 2) return null;
  const W = 360, H = 120, L = 40, R = 8, T = 8, B = 22, len = stations[stations.length - 1]!.ft || 1;
  const zs = stations.flatMap(s => [s.existingFt, s.finishedFt]);
  const lo = Math.floor(Math.min(...zs) - 1), hi = Math.ceil(Math.max(...zs) + 1);
  const x = (ft: number) => L + (ft / len) * (W - L - R), y = (z: number) => T + (1 - (z - lo) / (hi - lo || 1)) * (H - T - B);
  const pts = (k: 'existingFt' | 'finishedFt') => stations.map(s => `${x(s.ft).toFixed(1)},${y(s[k]).toFixed(1)}`).join(' ');
  return (
    <svg width={W} height={H} role="img" aria-label="Driveway profile" className="block" data-testid="grading-drive-profile">
      <line x1={L} y1={H - B} x2={W - R} y2={H - B} stroke="#cbd5e1" />
      <line x1={L} y1={T} x2={L} y2={H - B} stroke="#cbd5e1" />
      <text x={L - 4} y={y(hi) + 4} textAnchor="end" fontSize="10" fill="#64748b">{hi}</text>
      <text x={L - 4} y={y(lo)} textAnchor="end" fontSize="10" fill="#64748b">{lo}</text>
      <text x={L} y={H - 6} fontSize="10" fill="#64748b">{start}</text>
      <text x={W - R} y={H - 6} textAnchor="end" fontSize="10" fill="#64748b">{end} · {Math.round(len)} ft</text>
      <polyline points={pts('existingFt')} fill="none" stroke="#94a3b8" strokeDasharray="4 3" strokeWidth={1.3} />
      <polyline points={pts('finishedFt')} fill="none" stroke="#1d4ed8" strokeWidth={1.8} />
    </svg>
  );
}

const num = (v: number) => Math.round(v).toLocaleString();
/** The lot a pad or drive belongs to: the number after pad-, drive- or lot- in its id (sfv1-pad-24, sfv1-drive-24, and a
 *  placed home's drive sfv1-pad-12-home-path-0-0), else the last number in it. */
export const lotOf = (id: string) => {
  const m = /(?:^|-)(?:pad|drive|lot)-(\d+)/.exec(id) ?? /(\d+)(?!.*\d)/.exec(id);
  return m ? Number(m[1]) : null;
};
const Section = ({ title, children, testid }: { title: string; children: ReactNode; testid?: string }) => (
  <section className="rounded-md border border-slate-200 bg-white" data-testid={testid}>
    <h4 className="border-b border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-600">{title}</h4>
    <div className="px-3 py-2">{children}</div>
  </section>
);
const th = 'py-1.5 pr-3 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500';
const td = 'py-1.5 pr-3 tabular-nums';

export interface GradingSheet {
  driveNote?: string | null;
  driveRoute?: { path: Array<[number, number]>; start: 'frontage' | 'street' } | undefined;
  address?: string | null;
  zoning?: string | null;
  /** the plan revision the 2D plan, the 3D model and the pro forma all read */
  revision?: string | null;
  pricingBasis?: string | null;
  /** the site's acreage as the header states it, with its name ("13.18 ac mapped"); the report's own parcel-ring
   *  area is used when it is not given */
  acres?: string | null;
}

export function GradingPanel({ state, wide = false, sheet, planChecks = null }: { state: GradingState; wide?: boolean; sheet?: GradingSheet;
  /** the plan's one list of checks (api/planChecks): what the header over these design checks may say */
  planChecks?: PlanChecks | null }) {
  const [drive, setDrive] = useState<string | null>(null);
  const [mode, setMode] = useState<'plan' | 'cutfill'>('plan');
  if (state.status === 'error') return <p className="p-3 text-sm text-amber-800" data-testid="grading-error">The grading could not be measured: {state.reason}</p>;
  if (state.status !== 'done') return <p className="p-3 text-sm text-slate-600" data-testid="grading-loading">Measuring the grading…</p>;
  const r = state.report;
  const ew = r.earthwork;
  // "all pass" is said of the grading checks alone, and not on a plan no street reaches (the header read "Design
  // checks · all pass" beside "1 of 14 checks fail" on 2400 W Heiman St: site audit, 12-10)
  const verdict = sectionVerdict(r.checks, 'grading', planChecks);
  const tallest = r.wallGroups.reduce((m, w) => Math.max(m, w.height_ft), 0);
  const net = ew.netCy === 0 ? 'Balanced' : ew.netCy > 0 ? `${num(ew.netCy)} CY import` : `${num(-ew.netCy)} CY export`;
  // one row per lot: its pad and its driveway
  const drives = r.drives.map(d => displayDrive(d, sheet?.driveRoute));
  const drivesByLot = new Map<number, DriveProfile>();
  for (const d of drives) { const n = lotOf(d.id); if (n != null) drivesByLot.set(n, d); }
  const lots = r.pads.map(p => ({ pad: p, lot: lotOf(p.id), drive: (() => { const n = lotOf(p.id); return n != null ? drivesByLot.get(n) : undefined; })() }))
    .sort((a, b) => (a.lot ?? 1e9) - (b.lot ?? 1e9));
  const unmatchedDrives = drives.filter(d => { const n = lotOf(d.id); return n == null || !r.pads.some(p => lotOf(p.id) === n); });
  const shownDrive = drives.find(d => d.id === drive) ?? drives.slice().sort((a, b) => b.maxGradePct - a.maxGradePct)[0];
  const siteAcresText = sheet?.acres ?? (r.site ? `${r.site.acres} ac` : '');
  const tiles: Array<[string, string, string | undefined]> = [
    ['Cut', `${num(ew.cutCy)} CY`, undefined],
    ['Fill', `${num(ew.fillCy)} CY`, undefined],
    ['Net', net, undefined],
    // on the property, never more than the site; what is graded past the line is said beside it, not added to it
    ['Disturbed', `${r.site ? r.site.onsiteAcres : ew.disturbedAcres} ac`, r.site ? [`on the property, of ${siteAcresText}`,
      r.site.rightOfWayAcres > 0 ? `${r.site.rightOfWayAcres} ac in the street right-of-way` : null,
      r.site.offsiteAcres > 0 ? `${r.site.offsiteAcres} ac off the property` : null].filter(Boolean).join(' · ') : undefined],
    ['Retaining walls', String(r.wallGroups.length), r.wallGroups.length ? `tallest ${tallest} ft` : undefined],
    ['Earthwork cost', money(r.costs.earthwork), r.costs.earthwork == null ? 'no quantity-based price applied' : ew.fillCy > ew.cutCy ? 'cut + imported fill' : ew.cutCy > ew.fillCy ? 'cut + export loads' : 'cut, balanced'],
  ];
  return (
    <div className="mx-auto max-w-[1500px] space-y-4 p-4 text-sm text-slate-800" data-testid="grading-panel">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-300 pb-3" data-testid="grading-title">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">Grading and earthwork</div>
          <h2 className="text-lg font-semibold text-slate-900">{sheet?.address ?? 'Current plan'}</h2>
          <div className="text-xs text-slate-500">{[sheet?.zoning, r.site || sheet?.acres ? siteAcresText : null, sheet?.revision ? `Revision ${sheet.revision}` : null].filter(Boolean).join(' · ')}</div>
        </div>
        <div className="text-right">
          <span className="inline-block rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-amber-800">Concept · not for construction</span>
          <div className="mt-1 text-[11px] text-slate-500">Elevations in feet, NAVD88 · existing ground modeled from USGS 3DEP</div>
        </div>
      </header>
      {r.pads.length === 0 && r.drives.length === 0 && ew.cutCy === 0 && ew.fillCy === 0 && (
        <p className="rounded-md border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-700" data-testid="grading-nothing">
          Nothing is graded on this plan: it places no homes, streets or buildings. The map shows existing ground from the terrain model.
        </p>
      )}
      <section className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6" data-testid="grading-totals">
        {tiles.map(([k, v, sub]) => (
          <div key={k} className="rounded-md border border-slate-200 bg-white px-3 py-2">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{k}</div>
            <div className="text-base font-semibold tabular-nums text-slate-900">{v}</div>
            {sub ? <div className="text-[11px] text-slate-500">{sub}</div> : null}
          </div>
        ))}
      </section>
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs text-emerald-900" data-testid="grading-ties">
        <span className="font-semibold">One graded surface{sheet?.revision ? `, revision ${sheet.revision}` : ''}:</span>
        {r.courtSlopePct != null && <span className="basis-full" data-testid="grading-court-evidence">Parking court: {r.courtSlopePct}% modeled drainage slope before any street transition. Accessible stalls and routes have not been checked for grade.</span>}
        <span>✓ 2D plan (Layers → Grading)</span><span>✓ 3D model</span>
        <span>Modeled earthwork: {num(ew.cutCy)} CY cut{ew.fillCy > ew.cutCy ? ` + ${num(ew.fillCy - ew.cutCy)} CY imported fill` : ew.cutCy > ew.fillCy ? ` + ${num(ew.cutCy - ew.fillCy)} CY exported by the truckload` : ', balanced'}</span>
        {r.pavingDatumShiftFt != null && Math.abs(r.pavingDatumShiftFt) >= 0.1 && <span className="basis-full">
          The public-street tie changes the concept paved court datum by {Math.abs(r.pavingDatumShiftFt)} ft {r.pavingDatumShiftFt < 0 ? 'down' : 'up'}. Building pads are unchanged. Review cut, walls and the route to the entry.
        </span>}
        <span className="basis-full">{sheet?.pricingBasis ?? 'Pricing from quantities is not confirmed for this case.'}</span>
        {r.wallGroups.length ? <span>✓ Retaining walls {num(r.wallGroups.reduce((t, w) => t + w.face_sf, 0))} SF of face</span> : null}
      </p>
      <div className={wide ? 'grid gap-4 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]' : 'space-y-4'}>
        <section className="rounded-md border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-3 py-1.5">
            <h4 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-600">{mode === 'plan' ? 'Grading plan' : 'Cut and fill depth'}</h4>
            <div className="inline-flex overflow-hidden rounded border border-slate-300 text-xs" role="group" aria-label="Map">
              <button type="button" data-testid="grading-mode-plan" aria-pressed={mode === 'plan'} onClick={() => setMode('plan')} className={`px-3 py-1 ${mode === 'plan' ? 'bg-slate-800 font-semibold text-white' : 'bg-white text-slate-700'}`}>Grading plan</button>
              <button type="button" data-testid="grading-mode-cutfill" aria-pressed={mode === 'cutfill'} onClick={() => setMode('cutfill')} className={`border-l border-slate-300 px-3 py-1 ${mode === 'cutfill' ? 'bg-slate-800 font-semibold text-white' : 'bg-white text-slate-700'}`}>Cut / fill</button>
            </div>
          </div>
          <div className="p-3">{mode === 'plan' ? <GradingPlanMap report={r} width={wide ? 860 : 520} /> : <CutFillMap report={r} width={wide ? 860 : 520} />}</div>
        </section>
        <div className="space-y-4">
          <Section title="Earthwork" testid="grading-earthwork">
            <table className="w-full text-xs"><thead><tr><th className={th} /><th className={th}>Cut</th><th className={th}>Fill</th><th className={th}>Net</th></tr></thead><tbody>
              <tr className="border-t border-slate-100"><td className="py-1.5 pr-3">Streets</td><td className={td}>{num(ew.streetCutCy)} CY</td><td className={td}>{num(ew.streetFillCy)} CY</td><td className={td}>{num(ew.streetFillCy - ew.streetCutCy)} CY</td></tr>
              <tr className="border-t border-slate-100"><td className="py-1.5 pr-3">Lots, pads and drives</td><td className={td}>{num(ew.cutCy - ew.streetCutCy)} CY</td><td className={td}>{num(ew.fillCy - ew.streetFillCy)} CY</td><td className={td}>{num(ew.netCy - (ew.streetFillCy - ew.streetCutCy))} CY</td></tr>
              <tr className="border-t-2 border-slate-300 font-semibold"><td className="py-1.5 pr-3">Total</td><td className={td}>{num(ew.cutCy)} CY</td><td className={td}>{num(ew.fillCy)} CY</td><td className={td}>{net}</td></tr>
            </tbody></table>
            {r.balance && (
              <p className="mt-2 text-xs text-slate-700" data-testid="grading-balance">
                To use the cut on the site first, the open yards were {r.balance.offsetFt < 0 ? 'lowered' : 'raised'} {Math.abs(r.balance.offsetFt)} ft
                (net {r.balance.netBeforeCy > 0 ? `${num(r.balance.netBeforeCy)} CY short of fill` : `${num(-r.balance.netBeforeCy)} CY of surplus cut`} before{r.balance.capped ? '; capped at 2 ft, the rest is hauled' : ''}).
              </p>
            )}
            <p className="mt-2 text-xs text-slate-700" data-testid="grading-haul">{ew.fillCy > ew.cutCy
              ? <>The site does not balance: <b>{num(ew.fillCy - ew.cutCy)} CY of fill is imported</b>, to be priced as borrow in a quantity-based budget.</>
              : ew.cutCy > ew.fillCy
                ? <>The site does not balance: <b>{num(ew.cutCy - ew.fillCy)} CY of surplus cut is exported</b> by dump truck. A quantity-based budget prices the haul by load separately from excavation.</>
                : <>The cut and fill balance on the site.</>}</p>
            <p className="mt-1 text-[11px] text-slate-500">Net is fill less cut: positive is soil brought in. Site cut and fill use a {ew.cellFt}-ft grid. The modeled frontage tie is not a surveyed right-of-way or permission to grade outside the parcel.</p>
          </Section>
          <Section title={`Design checks · ${verdict.text}`} testid="grading-checks-section">
            <PlanFailingChecks checks={verdict.plan} testid="grading-plan-fails" />
            <table className="w-full text-xs" data-testid="grading-checks"><thead><tr><th className={th}>Status</th><th className={th}>Check</th><th className={th}>Result</th><th className={th}>Standard</th></tr></thead><tbody>
              {r.checks.map(c => (
                <tr key={c.id} className="border-t border-slate-100 align-top" data-check={c.id} data-pass={c.notEvaluated ? undefined : c.pass ? 'true' : 'false'}>
                  <td className="py-1.5 pr-3"><span className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${c.notEvaluated ? 'bg-slate-100 text-slate-700' : c.pass ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}`}>{c.notEvaluated ? 'Not evaluated' : c.pass ? 'Pass (modeled)' : 'Review'}</span></td>
                  <td className="py-1.5 pr-3">{c.label}</td>
                  <td className="py-1.5 pr-3 tabular-nums">{c.value}{c.detail ? <div className="text-[11px] text-slate-500">{c.detail}</div> : null}</td>
                  <td className="py-1.5 text-slate-500">{c.limit}</td>
                </tr>
              ))}
            </tbody></table>
          </Section>
          {r.wallGroups.length > 0 && (
            <Section title="Retaining walls">
              <table className="w-full text-xs" data-testid="grading-walls"><thead><tr><th className={th}>Wall</th><th className={th}>Tallest</th><th className={th}>Length</th><th className={th}>Face</th><th className={th}>Cost</th></tr></thead><tbody>
                {r.wallGroups.map((w, i) => (
                  <tr key={w.id} className="border-t border-slate-100"><td className="py-1.5 pr-3">W-{i + 1}<span className="text-slate-500"> · {w.source === 'engine' ? 'engine' : 'grading'}</span>{w.engineering ? <span className="text-amber-700"> · engineered</span> : null}</td>
                    <td className={td}>{w.height_ft} ft</td><td className={td}>{w.length_ft} ft</td><td className={td}>{w.face_sf.toLocaleString()} SF</td><td className={td}>{money(w.cost)}</td></tr>
                ))}
              </tbody></table>
            </Section>
          )}
        </div>
      </div>
      {(lots.length > 0 || r.drives.length > 0) && (
        <Section title={`Lot schedule · ${lots.length} pads`}>
          {sheet?.driveNote && <p className="mb-2 text-xs text-slate-700" data-testid="grading-drive-note">{sheet.driveNote}</p>}
          <div className={wide ? 'grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px]' : 'space-y-3'}>
            <div className="overflow-x-auto">
              <table className="w-full text-xs" data-testid="grading-pads"><thead><tr><th className={th}>Lot</th><th className={th}>Home</th><th className={th}>Finished floor</th><th className={th}>Ground under pad</th><th className={th}>Cut</th><th className={th}>Fill</th><th className={th}>Driveway</th><th className={th}>Drive grade</th></tr></thead><tbody data-testid="grading-drives">
                {lots.map(({ pad: p, lot, drive: d }) => (
                  <tr key={p.id} className={`border-t border-slate-100 ${d ? 'cursor-pointer hover:bg-slate-50' : ''} ${d && shownDrive?.id === d.id ? 'bg-blue-50' : ''}`} onClick={d ? () => setDrive(d.id) : undefined}>
                    <td className={td}>{lot ?? '—'}</td><td className="py-1.5 pr-3">{p.label}</td><td className={td}>{p.modelFt} ft</td>
                    <td className={td}>{p.existingLowFt}–{p.existingHighFt} ft</td><td className={td}>{p.cutFt} ft</td><td className={td}>{p.fillFt} ft</td>
                    <td className={td}>{d ? `${d.lengthFt} ft · ${d.riseFt > 0 ? '+' : ''}${d.riseFt} ft` : sheet?.driveNote ? 'No profile' : '—'}</td>
                    <td className={`${td} ${d && driveOverLimit(d.maxGradePct) ? 'font-semibold text-red-700' : ''}`}>{d ? `${d.maxGradePct}%` : '—'}</td>
                  </tr>
                ))}
                {unmatchedDrives.map(d => (
                  <tr key={d.id} className={`cursor-pointer border-t border-slate-100 hover:bg-slate-50 ${shownDrive?.id === d.id ? 'bg-blue-50' : ''}`} onClick={() => setDrive(d.id)}>
                    <td className={td}>—</td><td className="py-1.5 pr-3">{d.label}</td><td className={td} colSpan={4}>—</td>
                    <td className={td}>{d.lengthFt} ft · {d.riseFt > 0 ? '+' : ''}{d.riseFt} ft</td><td className={`${td} ${driveOverLimit(d.maxGradePct) ? 'font-semibold text-red-700' : ''}`}>{d.maxGradePct}%</td>
                  </tr>
                ))}
              </tbody></table>
            </div>
            {shownDrive && (
              <div>
                <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Driveway profile{lotOf(shownDrive.id) != null ? ` · lot ${lotOf(shownDrive.id)}` : ''}</div>
                <DriveProfileChart {...shownDrive} />
                <div className="mt-1 text-[11px] text-slate-500">Existing ground dashed, finished solid · steepest {shownDrive.maxGradePct}% ({DRIVE_LIMIT_PCT}% limit).
                  {shownDrive.basis === 'mapped-frontage' && shownDrive.worstFromFt != null ? ` Steepest sampled centerline interval ${shownDrive.worstFromFt}–${shownDrive.worstToFt} ft from the street. Not a verified vehicle or pedestrian route.` : ' Interior axis only. The complete turn-by-turn approach is not traced.'}</div>
              </div>
            )}
          </div>
        </Section>
      )}
      <details className="rounded-md border border-slate-200 bg-white" data-testid="grading-reconciliation">
        <summary className="cursor-pointer px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-600">Engine reconciliation</summary>
        <div className="px-3 pb-3">
          <p className="mb-2 text-xs text-slate-600">The layout engine estimates its own grading when it places the lots. The figures above come from the 3D surface, with the streets designed to code; that surface is what the plan, the model and the pro forma use. Differences are expected where the street design moves the ground.</p>
          <table className="w-full text-xs"><thead><tr><th className={th}>Figure</th><th className={th}>Engine estimate</th><th className={th}>Design surface</th><th className={th} /></tr></thead><tbody>
            {r.reconciliation.map(x => (
              <tr key={x.label} className="border-t border-slate-100"><td className="py-1.5 pr-3">{x.label}</td><td className={td}>{x.engine}</td><td className={td}>{x.model}</td>
                <td className="py-1.5 text-slate-500">{x.agrees == null ? '' : x.agrees ? 'agrees' : 'differs'}</td></tr>
            ))}
          </tbody></table>
        </div>
      </details>
      <p className="text-[11px] text-slate-500">Feasibility quantities: no topsoil strip, swell or shrink; pads at finished floor; rough grading held to the property and off held-out land. An engineer's grading plan governs.</p>
    </div>
  );
}

export default GradingPanel;
