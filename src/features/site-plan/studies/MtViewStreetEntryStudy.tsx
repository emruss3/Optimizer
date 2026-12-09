import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import type { MultiPolygon, Polygon } from 'geojson';
import { ErrorBoundary } from '../../../components/ErrorBoundary';
import type { Element } from '../../../engine/types';
import { point2274To3857, type ParcelTopo } from '../api/parcelTopo';
import type { RenderReferenceView } from '../render3d/RenderView';
import { gradeMassingSite } from '../render3d/terrain';
import { distance, type FinishedWalk } from '../render3d/walkGrading';
import { buildDrawingScene } from '../scene/buildScene';
import { buildMassingData } from '../ui/massingData';
import { ringIn3857 } from '../ui/parcelRing';
import baseline from '../render3d/__fixtures__/mt-view-dec08-court.json';
import draft from './mtViewStreetEntryDraft.json';

const StudyRenderer = lazy(() => import('../render3d/RenderView').then(module => ({ default: module.RenderView })));
const FOOT = .3048;
const elements = draft.elements as Element[];
const parcelGeometry = baseline.parcelGeometry as Polygon | MultiPolygon;
const topo: ParcelTopo = {
  ...baseline.topo, contours: [],
  samples: baseline.topo.samples.map(([column, row, elevation]) => [column!, row!, elevation!]),
};
const pedestrianFrontage = ([
  [1780059.563092983, 622694.188626284], [1780020.440155, 622701.906113016],
  [1779981.768990169, 622710.894820882], [1779943.551975478, 622721.518764544],
  [1779905.641299976, 622733.778905748], [1779869.73792015, 622746.798818305],
] as Array<[number, number]>).map(point2274To3857);

function prepareReview() {
  const scene = buildDrawingScene({
    parcelId: draft.sourceParcel, schemeId: `street-entry-study:${draft.localRevision}`,
    elements, parcelGeometry, schedule: { units: 32, stalls: 48, status: 'Concept target' },
  });
  const parcelRing = ringIn3857(parcelGeometry);
  const model = buildMassingData(elements, { ...(parcelRing ? { parcelRing } : {}), topo, pedestrianFrontage, style: 'infill' });
  const grade = gradeMassingSite(model);
  const views: RenderReferenceView[] = [];
  const [a, b] = model.entrySite?.entries.map(e => e.door) ?? [];
  if (a && b && model.fromLocal) {
    const center = [(a.at[0] + b.at[0]) / 2, (a.at[1] + b.at[1]) / 2] as const;
    const [nx, ny] = a.normal;
    views.push({ label: 'Both entries',
      position: model.fromLocal([center[0] + 35 * nx - 9 * ny, center[1] + 35 * ny + 9 * nx]),
      target: model.fromLocal([center[0] - 2 * nx, center[1] - 2 * ny]),
      eyeFt: 56, targetFt: 7, fov: 43 });
  }
  return { scene, model, grade, referenceStudy: { decorate: () => model, views } };
}
let review: ReturnType<typeof prepareReview> | undefined;

type Station = { runFt: number; existingFt: number; finishedFt: number };
function walkStations(walk: FinishedWalk, existing: (x: number, y: number) => number, zeroFt: number): Station[] {
  let runFt = 0;
  return walk.stations.map(({ at, z }, i) => {
    if (i) runFt += distance(walk.stations[i - 1]!.at, at) / FOOT;
    return { runFt, existingFt: zeroFt + existing(...at) / FOOT, finishedFt: zeroFt + z / FOOT };
  });
}

function Profile({ label, stations }: { label: string; stations: Station[] }) {
  const first = stations[0];
  const last = stations[stations.length - 1];
  if (!first || !last || last.runFt <= 0) return null;
  const min = Math.min(...stations.flatMap(s => [s.finishedFt, s.existingFt])) - .5;
  const max = Math.max(...stations.flatMap(s => [s.finishedFt, s.existingFt])) + .5;
  const sx = (ft: number) => 45 + 425 * ft / last.runFt;
  const sy = (ft: number) => 92 - 66 * (ft - min) / (max - min);
  const ticks = [min, (min + max) / 2, max];
  return (
    <svg role="img" aria-label={label} viewBox="0 0 490 118" className="w-full">
      {ticks.map(y => <g key={y}>
        <line x1="45" x2="470" y1={sy(y)} y2={sy(y)} stroke="#dce3e5" />
        <text x="38" y={sy(y) + 3} textAnchor="end" fontSize="10" fill="#475569">{y.toFixed(1)}′</text>
      </g>)}
      <polyline fill="none" stroke="#64748b" strokeDasharray="5 4" strokeWidth="1.5" points={stations.map(s => `${sx(s.runFt)},${sy(s.existingFt)}`).join(' ')} />
      <polyline fill="none" stroke="#b45309" strokeWidth="3" points={stations.map(s => `${sx(s.runFt)},${sy(s.finishedFt)}`).join(' ')} />
      <text x="45" y="111" fontSize="10" fill="#475569">0 ft</text>
      <text x="470" y="111" fontSize="10" fill="#475569" textAnchor="end">{last.runFt.toFixed(1)} ft</text>
    </svg>
  );
}

function StudyPlan({ model, grade }: Pick<ReturnType<typeof prepareReview>, 'model' | 'grade'>) {
  const ring = model.parcelRing ?? [];
  if (ring.length < 3) return null;
  const x = Math.min(...ring.map(p => p[0]!)) - 5;
  const y = Math.max(...ring.map(p => p[1]!)) + 5;
  const w = Math.max(...ring.map(p => p[0]!)) - x + 5;
  const h = y - Math.min(...ring.map(p => p[1]!)) + 5;
  const points = (r: number[][]) => r.map(p => `${p[0]},${-p[1]!}`).join(' ');
  const parts = model.polygons.filter(p => p.building || (['drive', 'parking'].includes(p.kind ?? '') && !p.id?.startsWith('illustration:')));
  return (
    <figure className="rounded-lg border bg-white p-3">
      <svg role="img" aria-label="Draft plan of two protected entries, modeled sidewalk, and separate vehicle drive"
        viewBox={`${x} ${-y} ${w} ${h}`} className="mx-auto h-auto max-h-[28rem] w-full">
        <polygon points={points(ring)} fill="#e6efe3" stroke="#64748b" strokeWidth=".4" strokeDasharray="1.5 1" />
        {parts.map(p => <polygon key={p.id} points={points(p.polygon[0] ?? [])} fill={p.building ? '#bacbd0' : '#94a3b8'} stroke="#475569" strokeWidth=".35" />)}
        {grade?.finishedWalks?.map(walk => <polygon key={walk.id}
          points={points([...walk.sections.map(s => s[0]), ...walk.sections.map(s => s[1]).reverse()])}
          fill={walk.kind === 'entry' ? '#d3933d' : '#0f766e'} />)}
        {model.entrySite?.entries.map(({ id, door }, i) => (
          <g key={id}>
            <circle cx={door.at[0]} cy={-door.at[1]} r="1.1" fill="#172554" />
            <text x={door.at[0]} y={-door.at[1] - 3} fontSize="3.7" fontWeight="bold" textAnchor="middle" fill="#172554">{i === 0 ? 'A' : 'B'}</text>
          </g>
        ))}
      </svg>
      <figcaption className="mt-1 text-xs text-slate-700">Gold: entry walks. Teal: modeled frontage sidewalk. Gray: building and vehicle surfaces.</figcaption>
    </figure>
  );
}

export default function MtViewStreetEntryStudy({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [view, setView] = useState<'section' | '3d'>('section');
  const [modelUnavailable, setModelUnavailable] = useState(false);
  const handleRenderFail = useCallback(() => setModelUnavailable(true), []);
  const { scene, model, grade, referenceStudy } = (review ??= prepareReview());
  useEffect(() => {
    const el = dialog.current;
    if (el && typeof el.showModal === 'function' && !el.open) el.showModal();
    return () => { if (el?.open && typeof el.close === 'function') el.close(); };
  }, []);
  const zeroFt = model.terrain?.zeroFt ?? 0;
  const connected = grade?.entries?.filter(e => e.state === 'connected' && e.walk).length ?? 0;

  return (
    <dialog ref={dialog} aria-labelledby="mt-view-draft-title" onCancel={e => { e.preventDefault(); onClose(); }}
      data-testid="mt-view-draft-dialog" data-draft={draft.localRevision}
      className="m-auto max-h-[94vh] w-[calc(100%_-_1rem)] max-w-[68rem] overflow-auto rounded-xl border bg-slate-50 p-0 text-slate-900 shadow-2xl backdrop:bg-slate-900/55">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b bg-white px-5 py-4">
        <div>
          <p className="text-xs font-semibold text-teal-800">5525 Mt View Road · Independent draft {draft.localRevision}</p>
          <h2 id="mt-view-draft-title" className="text-xl font-semibold">Street-entry draft</h2>
          <p className="text-sm text-slate-700">Read-only and unpriced. Opening this draft does not change the current option.</p>
        </div>
        <button type="button" data-testid="mt-view-draft-close" onClick={onClose} className="rounded-md border px-3 py-1.5 text-sm hover:bg-slate-100">Return to current option</button>
      </header>
      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div role="group" aria-label="Draft views" className="flex rounded-md border bg-white">
            <button type="button" className="px-3 py-1.5 text-sm aria-pressed:bg-teal-100" aria-pressed={view === 'section'}
              data-testid="mt-view-draft-section" onClick={() => setView('section')}>Plan &amp; sections</button>
            <button type="button" className="border-l px-3 py-1.5 text-sm aria-pressed:bg-teal-100" aria-pressed={view === '3d'}
              data-testid="mt-view-draft-3d" onClick={() => { setModelUnavailable(false); setView('3d'); }}>3D Massing</button>
          </div>
          <span className="text-sm" data-testid="mt-view-draft-count">{connected} of 2 entrances connect to the modeled frontage sidewalk.</span>
        </div>
        <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
          Existing public sidewalk and driveway crossing are unverified. Metro&rsquo;s sidewalk inventory returned no segments near this parcel on Dec 9, 2026.
          The draft shows a proposed frontage walk, not an off-site connection. Existing grades come from the captured DEM, not a survey.{' '}
          <a className="font-semibold underline" href="https://services2.arcgis.com/HdTo6HJqh92wn4D8/arcgis/rest/services/Sidewalks_View/FeatureServer/0"
            target="_blank" rel="noreferrer">Metro sidewalk inventory</a>
        </p>
        {view === '3d' ? (
          <div className="relative h-[min(29rem,60vh)] min-h-72 overflow-hidden rounded-lg border bg-white">
            <ErrorBoundary fallback={<p role="status" className="p-4 text-sm">Draft 3D could not load. The plan and sections are still available.</p>}>
              {modelUnavailable || !scene ? (
                <div role="status" data-testid="mt-view-draft-no-3d" className="p-4 text-sm">
                  3D graphics are unavailable. <button type="button" className="font-semibold underline" onClick={() => setView('section')}>Back to plan &amp; sections</button>
                </div>
              ) : (
                <Suspense fallback={<p role="status" className="p-4 text-sm">Loading draft 3D…</p>}>
                  <StudyRenderer studyData={model} referenceStudy={referenceStudy} elements={elements} scene={scene} onFail={handleRenderFail} />
                </Suspense>
              )}
            </ErrorBoundary>
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <StudyPlan model={model} grade={grade} />
            <section aria-label="Entry sections" className="space-y-2">
              <p className="text-xs text-slate-700">Dashed gray: existing ground. Solid gold: finished walk. Vertical scale exaggerated. Elevations in feet.</p>
              {grade?.entries?.map((entry, i) => {
                const walk = entry.walk;
                const name = `Entry ${i === 0 ? 'A' : 'B'}`;
                const stations = walk && model.terrain ? walkStations(walk, model.terrain.heightAt, zeroFt) : [];
                const first = stations[0];
                const last = stations[stations.length - 1];
                return <article key={entry.id} data-testid="mt-view-draft-entry-section" className="rounded-lg border bg-white px-3 py-2">
                  <h3 className="text-sm font-semibold">{name}</h3>
                  {walk && first && last ? <>
                    <p className="text-xs text-slate-800">{(walk.widthM / FOOT).toFixed(0)} ft wide · {walk.maxRunningPct.toFixed(2)}% running · {walk.maxCrossPct.toFixed(2)}% cross</p>
                    <p className="text-xs text-slate-700">Threshold {first.finishedFt.toFixed(2)} ft → frontage {last.finishedFt.toFixed(2)} ft</p>
                    <Profile label={`${name} section from the threshold to the modeled sidewalk`} stations={stations} />
                  </> : <p className="text-xs text-amber-950">{entry.reason}</p>}
                </article>;
              })}
              {grade?.conceptDrive && <p className="text-xs text-slate-700">Separate on-site driveway: {grade.conceptDrive.maxGradePct.toFixed(1)}% max modeled grade. No approved street tie.</p>}
            </section>
          </div>
        )}
        <footer className="border-t pt-2 text-xs text-slate-700">
          32 proposed homes · 34,560 gross SF · 48 drawn stalls · {grade?.grading?.deepest_cut_ft.toFixed(1) ?? '—'} ft maximum modeled cut.
          Parking eligibility and residential fit are not verified. Based on captured option {draft.sourceRevision}.
        </footer>
      </div>
    </dialog>
  );
}
