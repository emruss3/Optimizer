import { mark } from '../../../lib/timeline';
/**
 * Takes the pictures a deck is laid out around (om/omHero) for the project on the sheet: the model views from the
 * plan's own 3D model, and the maps from the parcel's own location and its own rent comps. Each picture is taken on
 * its own; one that fails is simply absent and its slide falls back.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ProformaSources } from '../finance/sources';
import type { MassingData } from '../ui/massingData';
import { MAPBOX_TOKEN } from '../../../lib/mapboxToken';
import { heroPackHasAny, OM_SHOT_PX, type OmHeroPack, type OmShot } from './omHero';
import { omCompSet } from './lpInstitutional';
import { mercatorToLonLat } from './omMaps';

export interface OmSiteLocation {
  lat: number;
  lon: number;
  /** The street address, as the map's label reads it. */
  label: string;
  /** The parcel line in Web Mercator metres. */
  ring: number[][] | null;
}

/** Where the site is: the parcel record's point where it has one, otherwise the middle of the parcel line. */
export function omSiteLocation(
  address: string | null | undefined, ring: number[][] | null | undefined, parcel?: { lat?: number | null; lon?: number | null } | null,
): OmSiteLocation | null {
  const label = (address ?? '').split(',')[0]!.trim() || 'Site';
  const clean = (ring ?? []).filter(p => Number.isFinite(p[0]) && Number.isFinite(p[1]));
  if (parcel?.lat != null && parcel.lon != null && Number.isFinite(parcel.lat) && Number.isFinite(parcel.lon)) {
    return { lat: parcel.lat, lon: parcel.lon, label, ring: clean.length >= 3 ? clean : null };
  }
  if (clean.length < 3) return null;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const p of clean) { x0 = Math.min(x0, p[0]!); x1 = Math.max(x1, p[0]!); y0 = Math.min(y0, p[1]!); y1 = Math.max(y1, p[1]!); }
  const { lat, lon } = mercatorToLonLat((x0 + x1) / 2, (y0 + y1) / 2);
  return { lat, lon, label, ring: clean };
}

/** The comps the map marks, numbered as the comparables table numbers them; those without a position are left off. */
export function omCompPins(sources: ProformaSources | null | undefined): Array<{ n: number; lat: number; lon: number }> {
  return omCompSet(sources).flatMap((c, i) => (
    c.lat != null && c.lon != null && Number.isFinite(c.lat) && Number.isFinite(c.lon) ? [{ n: i + 1, lat: c.lat, lon: c.lon }] : []
  ));
}

type MapShots = Pick<OmHeroPack, 'locator' | 'compMap' | 'today'>;

async function quiet<T>(run: () => Promise<T>): Promise<T | null> {
  try { return await run(); } catch { return null; }
}

/** The location maps: where the site is in the city, the comps around it, and the ground as it is today. */
export async function captureOmMaps(site: OmSiteLocation, sources: ProformaSources | null | undefined, onProgress?: (done: number, total: number) => void): Promise<MapShots> {
  const { renderLocatorMap, renderCompMap, renderSiteToday } = await import('./omMaps');
  const pins = omCompPins(sources);
  let done = 0;
  onProgress?.(0, 3);
  const step = <T,>(p: Promise<T>): Promise<T> => p.finally(() => onProgress?.(++done, 3));
  const [locator, compMap, today] = await Promise.all([
    step(quiet<OmShot>(() => renderLocatorMap({ lat: site.lat, lon: site.lon, label: site.label, ...OM_SHOT_PX.locator }))),
    step(pins.length
      ? quiet<OmShot>(() => renderCompMap({ lat: site.lat, lon: site.lon, comps: pins, radiusMi: sources?.comp_radius_mi ?? null, ...OM_SHOT_PX.compMap }))
      : Promise.resolve(null)),
    step(site.ring
      ? quiet<OmShot>(() => renderSiteToday({ ring: site.ring!.map(p => [p[0]!, p[1]!] as [number, number]), mapboxToken: MAPBOX_TOKEN || null, ...OM_SHOT_PX.today }))
      : Promise.resolve(null)),
  ]);
  return { locator, compMap, today };
}

const inJsdom = () => typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);

function within<T>(p: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([p, new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), ms); })])
    .finally(() => { if (timer != null) clearTimeout(timer); });
}

export interface OmHeroPackState {
  /** What has been taken so far for this plan and parcel. */
  pack: OmHeroPack;
  /** True while pictures are still being taken. */
  busy: boolean;
  /** Pictures taken so far out of those being taken (model views and maps together); null when nothing is running. */
  progress: { done: number; total: number } | null;
  /** No model view could be produced for the active revision. */
  modelUnavailable: boolean;
  modelPartial: boolean;
  retryModel(): void;
  /** Start whatever has not been taken, wait for it up to `ms`, and return what there is. */
  ensure(ms: number): Promise<OmHeroPack>;
}

/**
 * The hero pack for the plan on the sheet. The model views are taken once per plan revision and the maps once per
 * parcel and comp set, in the background while `active`; a download waits for them through `ensure`.
 */
export function useOmHeroPack(opts: {
  active: boolean;
  /** The plan revision the model views belong to; null when there is nothing built to picture. */
  revision: string | null;
  modelData: () => Promise<MassingData>;
  site: OmSiteLocation | null;
  sources: ProformaSources | null | undefined;
}): OmHeroPackState {
  const { active, revision, modelData, site, sources } = opts;
  const pins = useMemo(() => omCompPins(sources), [sources]);
  const mapKey = site ? `${site.lat.toFixed(5)},${site.lon.toFixed(5)}|${JSON.stringify(site.ring)}|${pins.map(p => `${p.n},${p.lat},${p.lon}`).join('|')}` : null;

  const [model, setModel] = useState<{ key: string; shots: OmHeroPack; partial: boolean } | null>(null);
  const captured = useRef<typeof model>(null);
  const [maps, setMaps] = useState<{ key: string; shots: MapShots } | null>(null);
  const [running, setRunning] = useState(0);
  const [failedModelKey, setFailedModelKey] = useState<string | null>(null);
  const [modelProgress, setModelProgress] = useState<{ done: number; total: number } | null>(null);
  const [mapProgress, setMapProgress] = useState<{ done: number; total: number } | null>(null);
  const modelRun = useRef<{ key: string; done: Promise<OmHeroPack>; controller: AbortController; settled: boolean } | null>(null);
  const mapRun = useRef<{ key: string; done: Promise<MapShots> } | null>(null);
  const latest = useRef({ revision, mapKey, modelData, site, sources });
  latest.current = { revision, mapKey, modelData, site, sources };

  const startModel = useCallback((): Promise<OmHeroPack> => {
    const { revision: key, modelData: data } = latest.current;
    if (!key || inJsdom()) return Promise.resolve({});
    if (modelRun.current?.key === key) return modelRun.current.done;
    modelRun.current?.controller.abort();
    const controller = new AbortController();
    const started = performance.now();
    const existing = captured.current?.key === key ? captured.current.shots : undefined;
    let outcome = 'cancelled';
    setFailedModelKey(null);
    setRunning(n => n + 1);
    const done = (async () => {
      try {
        const [{ renderHeroShots }, massing] = await Promise.all([import('../render3d/heroShots'), data()]);
        if (controller.signal.aborted) return {};
        let partial = false;
        const shots: OmHeroPack = await renderHeroShots(massing, { signal: controller.signal, existing,
          onProgress: (done, total) => {
            if (!controller.signal.aborted && latest.current.revision === key) setModelProgress({ done, total });
          },
          onShots: (shots, incomplete) => {
            partial = incomplete;
            if (!controller.signal.aborted && latest.current.revision === key) {
              captured.current = { key, shots, partial: incomplete };
              setModel(captured.current);
            }
          },
        });
        if (controller.signal.aborted || latest.current.revision !== key) return {};
        outcome = heroPackHasAny(shots) ? partial ? 'partial' : 'ready' : 'unavailable';
        if (outcome === 'unavailable') setFailedModelKey(key);
        return shots;
      } catch (error) {
        if (!controller.signal.aborted && latest.current.revision === key) {
          console.warn('Deck model capture could not finish', error);
          outcome = heroPackHasAny(captured.current?.key === key ? captured.current.shots : existing) ? 'partial' : 'unavailable';
          if (outcome === 'unavailable') setFailedModelKey(key);
        }
        if (modelRun.current?.controller === controller) modelRun.current = null;
        return {};
      } finally {
        mark('deck-model-capture-settled',{ revision:key, outcome, ms:Math.round(performance.now()-started) });
        setRunning(n => n - 1);
        if (modelRun.current?.controller === controller) modelRun.current.settled = true;
        if (latest.current.revision === key && (!modelRun.current || modelRun.current.controller === controller)) setModelProgress(null);
      }
    })();
    modelRun.current = { key, done, controller, settled:false };
    return done;
  }, []);

  const startMaps = useCallback((): Promise<MapShots> => {
    const { mapKey: key, site: where, sources: src } = latest.current;
    if (!key || !where || inJsdom()) return Promise.resolve({});
    if (mapRun.current?.key === key) return mapRun.current.done;
    setRunning(n => n + 1);
    const done = (async () => {
      try {
        const shots = await captureOmMaps(where, src, (done, total) => {
          if (latest.current.mapKey === key) setMapProgress({ done, total });
        });
        if (latest.current.mapKey !== key) return {};
        setMaps(prev => (latest.current.mapKey === key ? { key, shots } : prev));
        if (!heroPackHasAny(shots) && mapRun.current?.key === key) mapRun.current = null;
        return shots;
      } catch {
        if (mapRun.current?.key === key) mapRun.current = null;
        return {};
      } finally {
        setRunning(n => n - 1);
        if (latest.current.mapKey === key) setMapProgress(null);
      }
    })();
    mapRun.current = { key, done };
    return done;
  }, []);

  useEffect(() => {
    if (!active || !mapKey) return;
    void startMaps();
  }, [active, mapKey, startMaps]);
  // a moment after the page opens, so the page's own still is drawn first and edits in a row are pictured once
  useEffect(() => {
    if (!active || !revision) return;
    const t = window.setTimeout(() => { void startModel(); }, 900);
    return () => {
      window.clearTimeout(t);
      if (modelRun.current?.key === revision && !modelRun.current.settled && !modelRun.current.controller.signal.aborted) {
        modelRun.current.controller.abort();
        modelRun.current = null;
        setModelProgress(null);
      }
    };
  }, [active, revision, startModel]);

  const pack = useMemo<OmHeroPack>(() => ({
    ...(model && model.key === revision ? model.shots : {}),
    ...(maps && maps.key === mapKey ? maps.shots : {}),
  }), [model, maps, revision, mapKey]);

  const taken = useRef(pack);
  taken.current = pack;
  const ensure = useCallback(async (ms: number): Promise<OmHeroPack> => {
    const requested = latest.current;
    const [m, g] = await Promise.all([within(startModel(), ms), within(startMaps(), ms)]);
    if (latest.current.revision !== requested.revision || latest.current.mapKey !== requested.mapKey)
      throw new Error('The selected revision changed while its views were taken. Download the current plan again.');
    const capturedHere = captured.current?.key === requested.revision ? captured.current?.shots : null;
    return { ...taken.current, ...(capturedHere ?? {}), ...(m ?? {}), ...(g ?? {}) };
  }, [startModel, startMaps]);

  const progress = modelProgress || mapProgress
    ? { done: (modelProgress?.done ?? 0) + (mapProgress?.done ?? 0), total: (modelProgress?.total ?? 0) + (mapProgress?.total ?? 0) }
    : null;
  return { pack, busy: running > 0, progress, ensure, modelUnavailable: !!revision && failedModelKey === revision,
    modelPartial: !running && !!model && model.key === revision && model.partial && heroPackHasAny(model.shots),
    retryModel: () => {
      if (modelRun.current?.settled) modelRun.current = null;
      void startModel();
    } };
}
