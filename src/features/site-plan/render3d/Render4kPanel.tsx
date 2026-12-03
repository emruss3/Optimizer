import { useEffect, useRef, useState } from 'react';
import { supabase } from '../../../lib/supabase';
import type { DrawingScene } from '../scene/types';
import type { MassingData } from '../ui/massingData';
import type { JobCamera, RenderCameraId, RenderJob } from './exportJob';
import { availableLaunchRecipes, recipeForCamera, sceneProvenance } from './sceneRecipes';

const service = (import.meta.env.VITE_RENDER_SERVICE_URL as string | undefined)?.replace(/\/+$/, '');
const CAMERAS: Record<RenderCameraId, string> = {
  street: 'Street', drone: 'Aerial', approach: 'Entry', garage: 'Garage / lot',
};
const pickerCamera = (id: JobCamera['id']): id is RenderCameraId => Object.prototype.hasOwnProperty.call(CAMERAS, id);
type Package = { glb: ArrayBuffer; job: RenderJob };
type JobStatus = {
  id: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  revision: string;
  appearance: RenderJob['appearance'];
  cameras: RenderCameraId[];
  files: string[];
  error: string | null;
  reused?: boolean;
  created_at?: string;
  updated_at?: string;
};
type Props = {
  data: MassingData;
  scene: DrawingScene;
  style: string;
  sunKey: string;
  sunHour: number;
  grossSf?: number | null | undefined;
  savedPlanId?: string | undefined;
  camera: RenderCameraId;
  alleyPavers?: boolean | undefined;
  captureNativeStill?: () => Promise<Blob>;
  captureComparison?: () => Promise<{ camera: JobCamera; image: Uint8Array }>;
  comparisonBlocked?: string | undefined;
  onClose: () => void;
};

async function request(path: string, signal: AbortSignal, init: RequestInit = {}) {
  const { data } = await supabase?.auth.getSession() ?? {};
  const token = data?.session?.access_token;
  if (!token) throw new Error('Sign in to send this scene to the render service.');
  const response = await fetch(`${service}/v1/jobs${path}`, {
    ...init, mode: 'cors', signal, credentials: 'omit', headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    const failure = await response.json().catch(() => null);
    throw new Error(failure?.error ?? 'The render service could not complete the request.');
  }
  return response;
}

function save(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const shortHash = (value: string) => value.slice(0, 8);
const action = 'rounded-md bg-slate-900 px-3 py-1.5 font-semibold text-white hover:bg-slate-700 disabled:opacity-50';
const secondary = 'rounded-md border border-slate-300 px-2 py-1 hover:bg-slate-50 disabled:opacity-50';
const pending = (status?: JobStatus['status']) => status === 'queued' || status === 'running';
const describeError = (error: unknown) => error instanceof Error ? error.message : 'The render request could not be completed.';

function elapsedLabel(iso?: string): string | null {
  if (!iso) return null;
  const started = Date.parse(iso);
  if (!Number.isFinite(started)) return null;
  const seconds = Math.max(0, Math.round((Date.now() - started) / 1000));
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

export function Render4kPanel({ data, scene, style, sunKey, sunHour, grossSf, savedPlanId, camera, alleyPavers, captureNativeStill, captureComparison, comparisonBlocked, onClose }: Props) {
  const [bundle, setBundle] = useState<Package | null>(null);
  const [choice, setChoice] = useState<RenderCameraId>(camera);
  const [job, setJob] = useState<JobStatus | null>(null);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [prepareBundle, setPrepareBundle] = useState(() => !!service || !captureNativeStill);
  const [refresh, setRefresh] = useState(0);
  const [tick, setTick] = useState(0);
  const life = useRef<AbortController>();
  const fileName = `parcel-${scene.identity.parcelId}-${scene.identity.planRevision}`.replace(/[^a-z0-9_-]/gi, '-');

  useEffect(() => {
    const controller = new AbortController();
    life.current = controller;
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!prepareBundle) return;
    let active = true;
    setBundle(null);
    setJob(null);
    setError(undefined);
    void import('./exportJob').then(({ buildRenderJob }) =>
      buildRenderJob(data, scene, { style, sunKey, sunHour, grossSf, alleyPavers, poolCameras: !service }),
    ).then(result => {
      if (!active) return;
      setBundle(result);
      const ids = result.job.cameras.map(c => c.id).filter(pickerCamera);
      setChoice(ids.includes(camera) ? camera : ids.includes('drone') ? 'drone' : ids[0]!);
    }).catch(e => { if (active) setError(describeError(e)); });
    return () => { active = false; };
  }, [data, scene, style, sunKey, sunHour, grossSf, camera, alleyPavers, refresh, prepareBundle]);

  const jobId = job?.id, jobStatus = job?.status;
  useEffect(() => {
    if (!jobId || !pending(jobStatus) || error) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const response = await request(`/${jobId}`, controller.signal);
        const next: JobStatus = await response.json();
        if (controller.signal.aborted) return;
        setJob(next);
        if (pending(next.status)) timer = setTimeout(poll, 2500);
      } catch (e) {
        if (!controller.signal.aborted) setError(describeError(e));
      }
    };
    timer = setTimeout(poll, 1200);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [jobId, jobStatus, error]);

  useEffect(() => {
    if (!pending(jobStatus)) return;
    const timer = setInterval(() => setTick(n => n + 1), 1000);
    return () => clearInterval(timer);
  }, [jobStatus]);

  async function run(task: (signal: AbortSignal) => Promise<void>) {
    // an export makes the plan on the sheet the user's: a later, larger search result is offered, not swapped in
    window.dispatchEvent(new Event('pp:plan-exported'));
    const signal = life.current?.signal;
    if (!signal || signal.aborted) return;
    setBusy(true);
    setError(undefined);
    try {
      await task(signal);
    } catch (e) {
      if (!signal.aborted) setError(describeError(e));
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }

  function queue() {
    if (!bundle) return;
    void run(async signal => {
      const form = new FormData();
      form.set('manifest', JSON.stringify(bundle.job));
      form.set('cameras', JSON.stringify([choice]));
      if (savedPlanId) form.set('saved_plan_id', savedPlanId);
      const sceneBlob = new Blob([bundle.glb], { type: 'model/gltf-binary' });
      if (typeof CompressionStream !== 'undefined') {
        const packed = await new Response(sceneBlob.stream().pipeThrough(new CompressionStream('gzip'))).blob();
        form.set('scene', packed, 'scene.glb.gz');
        form.set('encoding', 'gzip');
      } else {
        form.set('scene', sceneBlob, 'scene.glb');
      }
      const response = await request('', signal, { method: 'POST', body: form });
      setJob(await response.json());
    });
  }

  function localExport(compare = false) {
    if (!bundle) return;
    void run(async signal => {
      const capture = compare && captureComparison ? await captureComparison() : null;
      const job = capture ? (await import('./exportJob')).withLiveViewCamera(bundle.job, capture.camera) : bundle.job;
      const { zip, strToU8 } = await import('three/examples/jsm/libs/fflate.module.js');
      const provenance = sceneProvenance(job);
      const recipes = availableLaunchRecipes(job);
      const contents = {
        'scene.glb': new Uint8Array(bundle.glb),
        'render-job.json': strToU8(JSON.stringify(job, null, 2)),
        'scene-provenance.json': strToU8(JSON.stringify({
          ...provenance,
          recipes: recipes.map(r => ({ id: r.id, camera: r.camera, label: r.label })),
          selected_camera: capture ? 'live-view' : choice,
          resolution: [3840, 2160],
          note: 'scheme_sha256, appearance_sha256 and glb_sha256 identify the immutable scene shared by every recipe camera.',
        }, null, 2)),
        ...(capture ? { 'browser-live.png': capture.image } : {}),
        'render.txt': strToU8(`Parcel ${scene.identity.parcelId} · Revision ${scene.identity.planRevision}
` +
          `Scene ${shortHash(provenance.scheme_sha256)} · Appearance ${shortHash(provenance.appearance_sha256)} · GLB ${shortHash(provenance.glb_sha256)}\n` +
          `Open this package in Parcel Proforma's scripts/render4k renderer.\n\n` +
          (capture ? 'Compare browser-live.png with live-view.png. Camera and plan revision match. Lighting implementation, shader behavior and distant foliage can differ.\n\n' : '') +
          `blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/render4k/render_job.py -- render-job.json --cameras ${capture ? 'live-view' : choice}\n`),
      };
      const bytes = await new Promise<Uint8Array>((resolve, reject) =>
        zip(contents, { level: 4 }, (err, result) => err ? reject(err) : resolve(result)));
      if (!signal.aborted) save(new Blob([new Uint8Array(bytes)], { type: 'application/zip' }), `${fileName}-render.zip`);
    });
  }

  const provenance = bundle ? sceneProvenance(bundle.job) : null;
  const recipe = recipeForCamera(choice);
  const wait = pending(jobStatus) ? elapsedLabel(job?.created_at) : null;
  void tick;

  return (
    <section className="absolute right-2 top-16 z-20 w-80 max-w-[calc(100%-1rem)] rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-800 shadow-lg"
      aria-label="4K render" data-testid="render-4k-panel">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold">{service ? '4K render' : '4K still or scene pack'}</h2>
        <button type="button" aria-label="Close 4K render" className="px-2 py-1 text-lg leading-none text-slate-500 hover:text-slate-900" onClick={onClose}>×</button>
      </div>
      <p className="mt-1 text-slate-600">3840 × 2160 · revision {scene.identity.planRevision}</p>
      {captureNativeStill && <button type="button" className={action + ' mt-3'} disabled={busy}
        onClick={() => void run(async signal => {
          const png = await captureNativeStill();
          if (signal.aborted) return;
          save(png, `${fileName}-native-4k.png`);
        })} data-testid="render-native-4k">
        Download current view · native 4K
      </button>}
      {!prepareBundle && <div className="mt-3">
        <p className="text-slate-600">The still uses real-time lighting. Prepare the scene pack for a path-traced render in Blender.</p>
        <button type="button" className={secondary + ' mt-2'} disabled={busy}
          onClick={() => setPrepareBundle(true)} data-testid="render-4k-prepare-pack">
          Prepare Blender scene pack
        </button>
      </div>}
      {prepareBundle && !bundle && !error && <p className="mt-3" role="status" data-testid="render-4k-preparing">Preparing the scene and its cameras…</p>}
      {bundle && provenance && <>
        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-2 gap-y-1 text-[11px] text-slate-600" data-testid="render-4k-provenance">
          <dt>Scene</dt><dd className="font-mono">{shortHash(provenance.scheme_sha256)}</dd>
          <dt>Appearance</dt><dd className="font-mono">{shortHash(provenance.appearance_sha256)}</dd>
          <dt>GLB</dt><dd className="font-mono">{shortHash(provenance.glb_sha256)}</dd>
          <dt>Recipes</dt>
          <dd>{availableLaunchRecipes(bundle.job).map(r => r.label).join(' · ') || 'None of the launch cameras are available on this plan.'}</dd>
        </dl>
        <label className="mt-3 flex items-center justify-between gap-3">
          <span>View</span>
          <select value={choice} className="rounded border border-slate-300 bg-white px-2 py-1"
            disabled={busy || pending(jobStatus)} onChange={e => { setChoice(e.target.value as RenderCameraId); setJob(null); setError(undefined); }}
            data-testid="render-4k-camera">
            {bundle.job.cameras.map(c => pickerCamera(c.id) && <option key={c.id} value={c.id}>{CAMERAS[c.id]}</option>)}
          </select>
        </label>
        {recipe && <p className="mt-1 text-[11px] text-slate-500" data-testid="render-4k-recipe">{recipe.intent}</p>}
        {job && <p className="mt-3" role="status" data-testid="render-4k-status">
          {job.status === 'queued' && `Queued${wait ? ` · ${wait}` : ''}`}
          {job.status === 'running' && `Rendering in Cycles…${wait ? ` · ${wait}` : ''}`}
          {job.status === 'completed' && (job.reused ? 'Existing render ready' : 'Render ready')}
          {job.status === 'failed' && (job.error ?? 'The render failed.')}
        </p>}
        {job?.status === 'completed' && (
          <div className="mt-2 flex flex-wrap gap-2">
            {job.files.map(file => <button key={file} type="button" className={secondary} disabled={busy}
              onClick={() => void run(async signal => {
                const response = await request(`/${job.id}/files/${file}`, signal);
                save(await response.blob(), `${fileName}-${file}`);
              })}>{file.endsWith('.png') ? 'Download PNG' : file.endsWith('.exr') ? 'Download EXR' : file === 'render-job.json' ? 'Manifest' : 'Report'}</button>)}
          </div>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          {service && !job && <button className={action} type="button" disabled={busy} onClick={queue}>{busy ? 'Preparing upload…' : 'Request render'}</button>}
          {service && job?.status === 'failed' && <button className={action} type="button" disabled={busy} onClick={() =>
            void run(async signal => {
              const response = await request(`/${job.id}/retry`, signal, { method: 'POST' });
              setJob(await response.json());
            })}>Retry render</button>}
          <button type="button" className={service ? secondary : action} disabled={busy} onClick={() => localExport()} data-testid="render-4k-export">
            Export scene ZIP
          </button>
          {captureComparison && <button type="button" className={secondary} disabled={busy || !!comparisonBlocked}
            onClick={() => localExport(true)} data-testid="render-live-comparison-export">
            Export live comparison
          </button>}
        </div>
        {!!comparisonBlocked && <p className="mt-2 text-slate-600">{comparisonBlocked}</p>}
        {!service && <p className="mt-2 text-slate-600" data-testid="render-4k-offline">The browser can draw a native 4K still from this model. That uses real-time lighting. No hosted Cycles service is connected. Export the scene ZIP for an offline path-traced render in Blender.</p>}
      </>}
      {error && <div className="mt-3 space-y-2">
        <p role="alert" className="text-amber-800">{error}</p>
        {prepareBundle && !bundle && <button type="button" className={secondary} onClick={() => setRefresh(n => n + 1)}>Prepare scene again</button>}
        {pending(jobStatus) && <button type="button" className={secondary} onClick={() => setError(undefined)}>Resume checking</button>}
      </div>}
    </section>
  );
}
