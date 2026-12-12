/**
 * The Utilities view (owner, 12-08: "We should add a utilities plan next to grading / cut/fill. For electric, water and
 * sewer."): the water, sanitary sewer and electric layout of the plan (render3d/utilitiesPlan) on the same graded
 * surface as the Grading view, drawn as a utility plan sheet, with its checks, quantities and costs at the cost set's
 * unit prices, and each home's sewer lateral.
 */
import { useEffect, useRef, type ReactNode } from 'react';
import type { GradingReport } from '../render3d/gradingReport';
import { gravitySummary, serviceCoverage, utilityCosts, SEWER_DEPTH_FT, HOUSE_DRAIN_FT, type SiteRates, type UtilitiesPlan } from '../render3d/utilitiesPlan';
import { PlanFailingChecks, northAndScale, propertyLine, type GradingSheet } from './GradingPanel';
import { sectionVerdict, type PlanChecks } from '../api/planChecks';

export type UtilitiesState = { status: 'idle' | 'loading' } | { status: 'error'; reason: string }
  | { status: 'done'; report: GradingReport; plan: UtilitiesPlan; rates: SiteRates | null; sitework?: { perLot: number; lots: number } | null;
      /** an apartment plan's all-in hard cost, sitework included: the quantities here check it, they are not added to it */
      allInHardCost?: { perGsf: number; gsf: number } | null;
      /** what the pro forma priced: its water and sewer main lengths, when it itemizes sitework from the plan */
      priced?: { waterMainLf: number | null; sewerMainLf: number | null; total: number | null } | null };

const num = (v: number) => Math.round(v).toLocaleString();
const money = (v: number | null | undefined) => v == null ? '—' : `$${Math.round(v).toLocaleString()}`;
const COLOURS = { sewer: '#15803d', water: '#1d4ed8', electric: '#dc2626', storm: '#92400e' };
const lotOf = (id: string) => { const m = /(?:^|-)(?:pad|drive|lot)-(\d+)/.exec(id) ?? /(\d+)(?!.*\d)/.exec(id); return m ? Number(m[1]) : null; };

/** The utility plan sheet: the plan's outlines and property line, sewer (green) with manholes, water (blue) with
 *  hydrants, electric conduit (red, dashed), and each home's services. */
export function UtilitiesMap({ report, plan, width = 860 }: { report: GradingReport; plan: UtilitiesPlan; width?: number }) {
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
    const path = (pts: Array<[number, number]>, close = false) => { ctx.beginPath(); pts.forEach((p, k) => { const [x, y] = toPx(p); if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y); }); if (close) ctx.closePath(); };
    for (const o of report.outlines) if (o.ring.length >= 3) {
      path(o.ring, true);
      // a loop street's island is a hole in its paving (filled even-odd, so it stays ground)
      for (const hole of o.holes ?? []) { hole.forEach((p, k) => { const [x, y] = toPx(p); if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y); }); ctx.closePath(); }
      if (o.kind === 'paved') { ctx.fillStyle = '#f1f5f9'; ctx.fill('evenodd'); ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 0.7; ctx.stroke(); }
      else if (o.kind === 'building') { ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.strokeStyle = '#475569'; ctx.lineWidth = 1.1; ctx.stroke(); }
      else { ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 0.6; ctx.stroke(); }
    }
    propertyLine(ctx, report, toPx);
    // the public mains in the existing street the homes tie into (2622 W Heiman, owner 12-08: "The utilities aren't
    // showing up": with no new street the sheet had no mains, only services hidden under one another)
    for (const l of plan.existingMains ?? []) {
      ctx.lineCap = 'round'; ctx.strokeStyle = 'rgba(148,163,184,0.35)'; ctx.lineWidth = 14; path(l); ctx.stroke(); ctx.lineCap = 'butt';
      for (const [colour, off] of [[COLOURS.sewer, -3], [COLOURS.water, 3]] as const) {
        ctx.setLineDash([8, 4]); ctx.strokeStyle = colour; ctx.lineWidth = 2;
        ctx.beginPath(); l.forEach((p, k) => { const [x, y] = toPx(p), q = l[Math.min(l.length - 1, k + 1)]!, o = l[Math.max(0, k - 1)]!, [ax, ay] = toPx(o), [bx, by] = toPx(q), n = Math.hypot(bx - ax, by - ay) || 1;
          const px = x - ((by - ay) / n) * off, py = y + ((bx - ax) / n) * off; if (k) ctx.lineTo(px, py); else ctx.moveTo(px, py); });
        ctx.stroke(); ctx.setLineDash([]);
      }
    }
    // services under the mains, side by side (one path each would hide the sewer and water under the electric), with
    // the tap at the main
    const services = (ls: Array<{ path: Array<[number, number]> }>, colour: string, off: number, dash: number[] = []) => {
      ctx.setLineDash(dash); ctx.strokeStyle = colour; ctx.lineWidth = 1.6;
      for (const s of ls) {
        const [x0, y0] = toPx(s.path[0]!), [x1, y1] = toPx(s.path[s.path.length - 1]!), n = Math.hypot(x1 - x0, y1 - y0) || 1, ox = (-(y1 - y0) / n) * off, oy = ((x1 - x0) / n) * off;
        ctx.beginPath(); ctx.moveTo(x0 + ox, y0 + oy);
        for (const point of s.path.slice(1)) {
          const [x, y] = toPx(point);
          ctx.lineTo(x + ox, y + oy);
        }
        ctx.stroke();
        ctx.setLineDash([]); ctx.beginPath(); ctx.arc(x1 + ox, y1 + oy, 2.2, 0, Math.PI * 2); ctx.fillStyle = colour; ctx.fill(); ctx.setLineDash(dash);
      }
      ctx.setLineDash([]);
    };
    services(plan.sewer.laterals, COLOURS.sewer, 0); services(plan.water.services, COLOURS.water, 3.5); services(plan.electric.services, COLOURS.electric, -3.5, [3, 2]);
    const mains = (ls: Array<Array<[number, number]>>, colour: string, dash: number[] = []) => {
      ctx.setLineDash(dash); ctx.strokeStyle = colour; ctx.lineWidth = 2.4;
      for (const l of ls) { path(l); ctx.stroke(); }
      ctx.setLineDash([]);
    };
    mains(plan.storm.trunks, COLOURS.storm, [2, 3]); ctx.lineWidth = 1.2;
    for (const c of [...plan.storm.crossings, ...(plan.storm.outfall ? [plan.storm.outfall] : [])]) { ctx.setLineDash([2, 3]); ctx.strokeStyle = COLOURS.storm; path(c); ctx.stroke(); ctx.setLineDash([]); }
    for (const p of plan.storm.inlets) { const [x, y] = toPx(p); ctx.fillStyle = COLOURS.storm; ctx.fillRect(x - 3, y - 3, 6, 6); }
    mains(plan.electric.conduit, COLOURS.electric, [7, 4]); mains(plan.water.mains, COLOURS.water); mains(plan.sewer.mains, COLOURS.sewer);
    for (const m of plan.sewer.manholes) { const [x, y] = toPx(m); ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.strokeStyle = COLOURS.sewer; ctx.lineWidth = 1.6; ctx.stroke(); }
    for (const li of plan.electric.lights) { const [x, y] = toPx(li); ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fillStyle = '#facc15'; ctx.fill(); ctx.strokeStyle = '#a16207'; ctx.lineWidth = 1; ctx.stroke(); }
    for (const hy of plan.water.hydrants) { const [x, y] = toPx(hy); ctx.beginPath(); ctx.moveTo(x, y - 5); ctx.lineTo(x + 4.5, y + 3.5); ctx.lineTo(x - 4.5, y + 3.5); ctx.closePath(); ctx.fillStyle = '#b91c1c'; ctx.fill(); }
    // homes that cannot drain by gravity, ringed
    const ids = new Set(plan.sewer.laterals.filter(l => l.gravity === false).map(l => l.home));
    for (const o of report.outlines) if (o.kind === 'building' && o.id && ids.has(o.id)) { path(o.ring, true); ctx.strokeStyle = '#b45309'; ctx.lineWidth = 2.6; ctx.stroke(); }
    northAndScale(ctx, cv, scale);
  }, [report, plan, map, scale, height]);
  return (
    <figure className="m-0" data-testid="utilities-map">
      <canvas ref={ref} width={Math.round(width)} height={height} className="w-full rounded border border-slate-200" aria-label="Utilities plan" />
      <figcaption className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
        <span><span className="mr-1 inline-block w-6 border-t-[3px] align-middle" style={{ borderColor: COLOURS.sewer }} />sanitary sewer · ○ manhole</span>
        <span><span className="mr-1 inline-block w-6 border-t-[3px] align-middle" style={{ borderColor: COLOURS.water }} />water · <span style={{ color: '#b91c1c' }}>▲</span> hydrant</span>
        <span><span className="mr-1 inline-block w-6 border-t-[3px] border-dashed align-middle" style={{ borderColor: COLOURS.electric }} />electric conduit · <span style={{ color: '#ca8a04' }}>●</span> street light</span>
        <span><span className="mr-1 inline-block w-6 border-t-[3px] border-dotted align-middle" style={{ borderColor: COLOURS.storm }} />storm · <span style={{ color: COLOURS.storm }}>■</span> inlet</span>
        <span>thin lines: services to each home, ● modeled tie-in · grey band: street or frontage, assumed public mains dashed · amber outline: insufficient fall for gravity drainage</span>
      </figcaption>
    </figure>
  );
}

const Section = ({ title, children, testid }: { title: string; children: ReactNode; testid?: string }) => (
  <section className="rounded-md border border-slate-200 bg-white" data-testid={testid}>
    <h4 className="border-b border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-600">{title}</h4>
    <div className="px-3 py-2">{children}</div>
  </section>
);
const th = 'py-1.5 pr-3 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500';
const td = 'py-1.5 pr-3 tabular-nums';

export function UtilitiesPanel({ state, wide = false, sheet, planChecks = null }: { state: UtilitiesState; wide?: boolean; sheet?: GradingSheet;
  /** the plan's one list of checks (api/planChecks): what the header over these checks may say */
  planChecks?: PlanChecks | null }) {
  if (state.status === 'error') return <p className="p-3 text-sm text-amber-800" data-testid="utilities-error">The utilities could not be laid out: {state.reason}</p>;
  if (state.status !== 'done') return <p className="p-3 text-sm text-slate-600" data-testid="utilities-loading">Laying out the utilities…</p>;
  const { report: r, plan, rates, sitework, priced, allInHardCost } = state;
  if (plan.singleDriveFt === null) return (
    <section data-testid="utilities-panel" className="space-y-3 p-4 text-sm text-slate-800">
      <h3 className="font-semibold">Utilities · {sheet?.address}{sheet?.revision && ` · Revision ${sheet.revision}`}</h3>
      <p data-testid="utilities-drive-note">{sheet?.driveNote ?? 'No continuous driveway could be traced from the house to the street. Service lengths are unknown.'}</p>
      <p>One building needs confirmed water, sewer and electric routes. No measured service quantities were sent for pricing.</p>
      {sitework && sitework.perLot > 0 && sitework.lots > 0 && (
        <p data-testid="utilities-ties">The pro forma carries a sitework allowance of {money(sitework.perLot)} per lot for streets, grading and utilities together.</p>
      )}
      <PlanFailingChecks checks={planChecks?.failed ?? []} testid="utilities-plan-fails" />
    </section>
  );
  const q = plan.quantities;
  const costs = utilityCosts(q, rates);
  const missingRates = costs.lines.some(l => l.key && l.qty > 0 && l.rate == null);
  const subtotal = costs.lines.some(l => l.qty > 0 && l.rate != null) ? costs.total : null;
  const coverage = serviceCoverage(plan);
  const gravity = gravitySummary(plan.sewer.laterals, coverage.buildings);
  const gaps = Object.entries(coverage.missing).filter(([, count]) => count > 0)
    .map(([service, count]) => `${service} for ${count} building${count === 1 ? '' : 's'}`);
  // "all pass" is said of the utilities checks alone, and never on a plan no street reaches (5525 Mt View Rd read
  // "Checks · all pass" with 44 stalls and no drive to the street: site audit, 12-10)
  const verdict = sectionVerdict(plan.checks, 'utilities', planChecks);
  const tiles: Array<[string, string, string | undefined]> = [
    ['Sewer main', `${num(q.sewerMainLf)} LF`, `${q.manholes} manholes`],
    ['Water main', `${num(q.waterMainLf)} LF`, `${q.hydrants} hydrants`],
    ['Electric conduit', `${num(q.conduitLf)} LF`, 'street primary'],
    ['Water and sewer', coverage.buildings ? `${coverage.served} of ${coverage.buildings} building${coverage.buildings === 1 ? '' : 's'}` : 'No buildings',
      coverage.assumedPrivate ? `${coverage.assumedPrivate} on modeled private mains · public tap assumed` : `${num(q.sewerLateralLf + q.waterServiceLf)} LF of services`],
    ['Gravity sewer', gravity.value, gravity.failed.length ? `${gravity.failed.length} below the minimum slope`
      : gravity.notEvaluated ? 'Not evaluated' : 'meets the modeled minimum slope'],
    ['Utilities cost', money(subtotal), subtotal == null ? 'prices unavailable' : missingRates ? 'partial cost · rates missing' : 'at the cost set prices'],
  ];
  const lats = plan.sewer.laterals.slice().sort((a, b) => (lotOf(a.home) ?? 1e9) - (lotOf(b.home) ?? 1e9));
  return (
    <div className="mx-auto max-w-[1500px] space-y-4 p-4 text-sm text-slate-800" data-testid="utilities-panel">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-300 pb-3">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">Utilities: water, sewer, storm, electric</div>
          <h2 className="text-lg font-semibold text-slate-900">{sheet?.address ?? 'Current plan'}</h2>
          <div className="text-xs text-slate-500">{[sheet?.zoning, sheet?.acres ?? (r.site ? `${r.site.acres} ac` : null), sheet?.revision ? `Revision ${sheet.revision}` : null].filter(Boolean).join(' · ')}</div>
        </div>
        <div className="text-right">
          <span className="inline-block rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-amber-800">Concept · not for construction</span>
          <div className="mt-1 text-[11px] text-slate-500">Utility providers and an engineer set the real alignments</div>
        </div>
      </header>
      {sheet?.driveNote && <p data-testid="utilities-drive-note">{sheet.driveNote}</p>}
      {gaps.length > 0 && <p data-testid="utilities-service-gaps">Missing routes for {gaps.join(', ')}. Their lengths and costs are unknown.</p>}
      <section className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6" data-testid="utilities-totals">
        {tiles.map(([k, v, sub]) => (
          <div key={k} className="rounded-md border border-slate-200 bg-white px-3 py-2">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{k}</div>
            <div className="text-base font-semibold tabular-nums text-slate-900">{v}</div>
            {sub ? <div className="text-[11px] text-slate-500">{sub}</div> : null}
          </div>
        ))}
      </section>
      {priced && priced.waterMainLf != null && priced.waterMainLf > 0 && q.waterMainLf > 0 && Math.abs(priced.waterMainLf - q.waterMainLf) <= 1
        && priced.sewerMainLf != null && priced.sewerMainLf > 0 && q.sewerMainLf > 0 && Math.abs(priced.sewerMainLf - q.sewerMainLf) <= 1 ? (
        <p className="flex flex-wrap gap-x-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs text-emerald-900" data-testid="utilities-ties">
          <span className="font-semibold">One plan{sheet?.revision ? `, revision ${sheet.revision}` : ''}:</span>
          <span>✓ Pro forma matches the main lengths within 1 LF. Water main {num(priced.waterMainLf)} LF, sewer main {num(priced.sewerMainLf)} LF.</span>
        </p>
      ) : (
        <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-900" data-testid="utilities-ties">
          Same plan and graded surface as the 2D, 3D and Grading view{sheet?.revision ? ` (revision ${sheet.revision})` : ''}.
          {' '}{allInHardCost ? <>On an apartment plan the pro forma prices one all-in hard cost, <b>{money(allInHardCost.perGsf)} per GSF</b> on {num(allInHardCost.gsf)} GSF, sitework included: these quantities are a check on that allowance, not added to it.</> : sitework ? <>The pro forma prices sitework as <b>{money(sitework.perLot)} per lot</b> ({money(sitework.perLot * sitework.lots)} for {sitework.lots} lots), streets, grading and utilities together.</> : <>Check these quantities against the pro forma.</>}
        </p>
      )}
      <div className={wide ? 'grid gap-4 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]' : 'space-y-4'}>
        <section className="rounded-md border border-slate-200 bg-white">
          <h4 className="border-b border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-600">Utility plan</h4>
          <div className="p-3"><UtilitiesMap report={r} plan={plan} width={wide ? 860 : 520} /></div>
        </section>
        <div className="space-y-4">
          <Section title={`Checks · ${verdict.text}`} testid="utilities-checks-section">
            <PlanFailingChecks checks={verdict.plan} testid="utilities-plan-fails" />
            <table className="w-full text-xs" data-testid="utilities-checks"><thead><tr><th className={th}>Status</th><th className={th}>Check</th><th className={th}>Result</th><th className={th}>Standard</th></tr></thead><tbody>
              {plan.checks.map(c => (
                <tr key={c.id} className="border-t border-slate-100 align-top" data-check={c.id} data-pass={c.notEvaluated ? undefined : c.pass ? 'true' : 'false'}>
                  <td className="py-1.5 pr-3"><span className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${c.notEvaluated ? 'bg-slate-100 text-slate-700' : c.pass ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}`}>{c.notEvaluated ? 'Not evaluated' : c.pass ? 'Pass' : 'Review'}</span></td>
                  <td className="py-1.5 pr-3">{c.label}</td>
                  <td className="py-1.5 pr-3 tabular-nums">{c.value}{c.detail ? <div className="text-[11px] text-slate-500">{c.detail}</div> : null}</td>
                  <td className="py-1.5 text-slate-500">{c.limit}</td>
                </tr>
              ))}
            </tbody></table>
          </Section>
          <Section title="Quantities and cost" testid="utilities-costs">
            <table className="w-full text-xs"><thead><tr><th className={th}>Item</th><th className={th}>Quantity</th><th className={th}>Unit price</th><th className={th}>Cost</th></tr></thead><tbody>
              {costs.lines.map(l => (
                <tr key={l.item} className="border-t border-slate-100"><td className="py-1.5 pr-3">{l.item}</td><td className={td}>{num(l.qty)} {l.unit}</td>
                  <td className={td}>{l.rate == null ? (l.key ? '—' : 'utility provider') : `$${l.rate.toLocaleString(undefined, { maximumFractionDigits: 2 })}`}</td><td className={td}>{money(l.amount)}</td></tr>
              ))}
              <tr className="border-t-2 border-slate-300 font-semibold"><td className="py-1.5 pr-3">{missingRates ? 'Priced items only' : 'Total'}</td><td /><td /><td className={td}>{money(subtotal)}</td></tr>
            </tbody></table>
            <p className="mt-1 text-[11px] text-slate-500">Unit prices: public works bid averages in the cost set. Electric is conduit only: conductors, transformers and the utility's charges are not included.</p>
          </Section>
        </div>
      </div>
      {(plan.sizing ?? []).some(z => z.units > 1) && (
        // apartment buildings take larger services than a house (owner, 12-09); the sizes behind the takeoff
        <Section title="Service sizes">
          <div className="overflow-x-auto">
            <table className="w-full text-xs" data-testid="utilities-sizing"><thead><tr><th className={th}>Building</th><th className={th}>Dwellings</th><th className={th}>Building sewer</th><th className={th}>Domestic water</th><th className={th}>Fire line</th><th className={th}>Electric</th></tr></thead><tbody>
              {(plan.sizing ?? []).filter(z => z.units > 1).map(z => (
                <tr key={z.home} className="border-t border-slate-100">
                  <td className="py-1.5 pr-3">{z.label}</td><td className={td}>{z.units}</td><td className={td}>{z.sewerIn} in</td><td className={td}>{z.waterIn} in</td>
                  <td className={td}>{z.fireIn == null ? '—' : `${z.fireIn} in (sprinklered)`}</td><td className="py-1.5 pr-3">{z.electric}</td>
                </tr>
              ))}
            </tbody></table>
          </div>
          <p className="mt-2 text-[11px] text-slate-500">Concept sizing for the engineer to confirm: the building sewer on about 12 drainage fixture units a dwelling (IPC 709.1, 710.1), domestic water on fixture units and peak demand (IPC Appendix E, AWWA M22), a separate fire line where the building is sprinklered (IBC 903.2.8, three or more dwellings). Building sewers of 6 in and over, domestic services of 2 in and over and fire lines are priced at the main rates; the cost set has no rate for those sizes.</p>
        </Section>
      )}
      {lats.length > 0 && (
        <Section title={`Sewer laterals · ${lats.length} homes`}>
          <div className="overflow-x-auto">
            <table className="w-full text-xs" data-testid="utilities-laterals"><thead><tr><th className={th}>Lot</th><th className={th}>Home</th><th className={th}>Lateral</th><th className={th}>House drain</th><th className={th}>Main invert</th><th className={th}>Margin</th><th className={th}>Sewer</th></tr></thead><tbody>
              {lats.map(l => (
                <tr key={l.home} className="border-t border-slate-100">
                  <td className={td}>{lotOf(l.home) ?? '—'}</td><td className="py-1.5 pr-3">{l.label}</td><td className={td}>{l.lengthFt} ft</td>
                  <td className={td}>{l.houseDrainFt == null ? '—' : `${l.houseDrainFt} ft`}</td><td className={td}>{Number.isFinite(l.mainInvertFt) ? `${l.mainInvertFt} ft` : '—'}</td>
                  <td className={`${td} ${l.gravity === false ? 'font-semibold text-red-700' : ''}`}>{l.marginFt == null ? '—' : `${l.marginFt > 0 ? '+' : ''}${l.marginFt} ft`}</td>
                  <td className={td}>{l.privateMain ? 'modeled private main' : l.existing ? 'assumed public main' : l.gravity == null ? '—' : l.gravity ? 'gravity' : 'insufficient fall'}</td>
                </tr>
              ))}
            </tbody></table>
          </div>
          <p className="mt-1 text-[11px] text-slate-500">House drain {HOUSE_DRAIN_FT} ft below the finished floor, falling at 1/4 in per ft to the main, {SEWER_DEPTH_FT} ft below the finished street. Margin is the fall to spare.</p>
        </Section>
      )}
      <p className="text-[11px] text-slate-500">Concept layout: sewer in the street centreline, water under one side of the pavement, storm under the far gutter with curb inlets in pairs at low points and every 300 ft, electric conduit in the planting strip; manholes at every end, bend and 300 ft, hydrants every 500 ft (the cost set's takeoff rules). Pipe sizes and detention volumes are an engineer's design.</p>
    </div>
  );
}

export default UtilitiesPanel;
