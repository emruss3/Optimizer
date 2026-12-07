/**
 * AI impressions for the deck: the deck's model views (om/omHero) repainted as photographs by the app's own image
 * function (render3d/photoreal, api/photoreal.js). Never automatic: each picture costs money and about a minute, so
 * the user asks for them. The layout in each picture is the plan's; materials, planting, sky and surroundings are the
 * image model's. Every repainted picture is marked `ai`, and the deck says so wherever it places one.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PHOTOREAL_SHAPES, type PhotorealRequest, type PhotorealShape } from '../render3d/photoreal';
import type { OmHeroPack, OmShot } from './omHero';

export { packHasImpressions } from './omHero';

export interface ImpressionJob {
  /** The slot in the pack: `cover`, `street`, `view2`. */
  id: string;
  shot: OmShot;
  /** The proportions the picture is sent and returned at: the nearest the image function offers to the slot's. */
  shape: PhotorealShape;
  view: PhotorealRequest['view'];
  /** How wide the picture's slot is on the slide, in inches: the label painted into it is sized to read at 10 pt there. */
  slotIn: number;
}

export interface Impression {
  /** The model view this was painted from: an impression is only placed over that same view. */
  from: string;
  src: string;
  w: number;
  h: number;
  /** "AI impression" is painted into the picture. */
  stamped?: boolean;
}

/** The model views the investor deck places, each once: maps, imagery and the site plan are never repainted. */
export function impressionJobs(pack: OmHeroPack | null | undefined): ImpressionJob[] {
  const jobs: ImpressionJob[] = [];
  const add = (id: string, shot: OmShot | null | undefined, shape: PhotorealShape, slotIn: number) => {
    if (shot?.src && !shot.ai) jobs.push({ id, shot, shape, view: shot.eyeLevel ? 'street' : 'aerial', slotIn });
  };
  if (!pack) return jobs;
  add('cover', pack.cover, 'widescreen', 13.333);
  // the deck shows one wide view: the second is only its stand-in
  if (pack.street?.src) add('street', pack.street, 'panorama', 6.11);
  else add('approach', pack.approach, 'panorama', 6.11);
  (pack.views ?? []).slice(0, 4).forEach((v, i) => add(`view${i}`, v, 'landscape', 3.89));
  add('concept', pack.concept, 'widescreen', 4.21);
  add('portrait', pack.portrait, 'portrait', 4.72);
  add('strip', pack.strip, 'tall', 3.61);
  return jobs;
}

/** A new revision starts with one view. A successful view unlocks the rest of that same revision. */
export function selectImpressionJobs(pack: OmHeroPack, made: Record<string, Impression>, mode: 'one' | 'remaining'): ImpressionJob[] {
  const all = impressionJobs(pack);
  const waiting = all.filter(j => made[j.id]?.from !== j.shot.src);
  return mode === 'remaining' && waiting.length < all.length ? waiting : waiting.slice(0, 1);
}

/** The pack with each impression in place of the model view it was painted from. A view retaken since keeps itself. */
export function applyImpressions(pack: OmHeroPack, made: Record<string, Impression>): OmHeroPack {
  const swap = (id: string, shot: OmShot | null | undefined): OmShot | null => {
    const m = made[id];
    return shot && m && m.from === shot.src
      ? { ...shot, src: m.src, w: m.w, h: m.h, ai: true, ...(m.stamped ? { stamped: true } : {}) }
      : shot ?? null;
  };
  if (!Object.keys(made).length) return pack;
  return {
    ...pack,
    cover: swap('cover', pack.cover),
    street: swap('street', pack.street),
    approach: swap('approach', pack.approach),
    concept: swap('concept', pack.concept),
    portrait: swap('portrait', pack.portrait),
    strip: swap('strip', pack.strip),
    ...(pack.views ? { views: pack.views.map((v, i) => swap(`view${i}`, v) ?? v) } : {}),
  };
}

/**
 * Refusals that a second picture would meet too: not signed in, not allowed, no function, no image service, or the
 * service's rate limit or outage. The run stops; the pictures not made keep their model views and can be asked for again.
 */
const FINAL = new Set([0, 401, 403, 404, 429, 500, 502, 503, 504]);

export interface ImpressionRun {
  made: Record<string, Impression>;
  /** The slots whose picture could not be made this time. */
  failed: string[];
  /** Why the run stopped before trying every picture, in a sentence for the user. */
  stopped: string | null;
}

/**
 * Paint the jobs, a few at a time. One picture failing leaves the others; a refusal that would meet every picture
 * stops the run, so nothing more is sent.
 */
export async function paintImpressions(
  jobs: ImpressionJob[],
  paint: (job: ImpressionJob) => Promise<Omit<Impression, 'from'>>,
  opts: { concurrency?: number; onProgress?: (run: ImpressionRun, finished: number) => void } = {},
): Promise<ImpressionRun> {
  const run: ImpressionRun = { made: {}, failed: [], stopped: null };
  let next = 0, finished = 0;
  const worker = async () => {
    while (next < jobs.length && !run.stopped) {
      const job = jobs[next++]!;
      try {
        const out = await paint(job);
        run.made[job.id] = { from: job.shot.src, ...out };
      } catch (err) {
        run.failed.push(job.id);
        const status = (err as { status?: unknown } | null)?.status;
        if (typeof status === 'number' && FINAL.has(status)) {
          run.stopped ??= err instanceof Error ? err.message : 'AI impressions are not available.';
        }
      }
      finished += 1;
      opts.onProgress?.({ made: { ...run.made }, failed: [...run.failed], stopped: run.stopped }, finished);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(opts.concurrency ?? 3, jobs.length)) }, worker));
  // the pictures never tried after a stop are failures too: the count the user sees is of the whole set
  if (run.stopped) for (const j of jobs) if (!run.made[j.id] && !run.failed.includes(j.id)) run.failed.push(j.id);
  return run;
}

const loadPicture = (src: string): Promise<HTMLImageElement> => new Promise((resolve, reject) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = () => reject(new Error('the picture could not be read'));
  img.src = src;
});

/**
 * The view at exactly the proportions it will come back at, filled from its middle: the image model then has
 * nothing to crop and nothing to invent at the edges.
 */
export async function fitToShape(src: string, shape: PhotorealShape): Promise<string> {
  const { w, h } = PHOTOREAL_SHAPES[shape];
  const img = await loadPicture(src);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('the picture could not be prepared');
  const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
  const dw = img.naturalWidth * scale, dh = img.naturalHeight * scale;
  ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
  return c.toDataURL('image/jpeg', 0.9);
}

/**
 * Where the label goes in a picture `w` by `h` pixels shown `slotIn` inches wide: the lower left corner, sized as a
 * 10 pt plate on the slide, and far enough in that the slide's crop to its slot (a few percent) cannot cut it off.
 */
export function stampBox(w: number, h: number, slotIn: number): { x: number; y: number; w: number; h: number; font: number } {
  const perIn = w / Math.max(0.5, slotIn);
  const bw = Math.min(w * 0.6, 1.22 * perIn), bh = Math.min(h * 0.2, 0.26 * perIn);
  const margin = Math.max(0.12 * perIn, 0.045 * Math.max(w, h));
  // the lower left: the design page sets its own caption plate over each picture's lower right
  return { x: Math.round(margin), y: Math.round(h - bh - margin), w: Math.round(bw), h: Math.round(bh), font: Math.max(9, (bh * 10) / 18.7) };
}

/** The picture with "AI impression" painted into its corner: the label then goes wherever the picture is copied. */
export async function stampImpression(src: string, slotIn: number): Promise<{ src: string; w: number; h: number }> {
  const img = await loadPicture(src);
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('the picture could not be labelled');
  ctx.drawImage(img, 0, 0);
  const b = stampBox(c.width, c.height, slotIn);
  ctx.fillStyle = 'rgba(82, 73, 39, 0.88)';
  ctx.fillRect(b.x, b.y, b.w, b.h);
  ctx.fillStyle = '#ffffff';
  ctx.font = `600 ${b.font}px Inter, "Helvetica Neue", Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('AI impression', b.x + b.w / 2, b.y + b.h / 2 + b.font * 0.04, b.w * 0.92);
  return { src: c.toDataURL('image/jpeg', 0.9), w: c.width, h: c.height };
}

export interface OmImpressionState {
  status: 'idle' | 'working' | 'done';
  /** Model views in the deck that have no impression yet. */
  waiting: number;
  /** Impressions made for the views now in the deck. */
  made: number;
  /** While working: pictures finished, and how many were asked for. */
  finished: number;
  asked: number;
  /** What went wrong on the last run, in a sentence for the user. */
  message: string | null;
}

export interface OmImpressions {
  state: OmImpressionState;
  /** Whether the deck uses the impressions that have been made. */
  use: boolean;
  setUse(on: boolean): void;
  /** Paint the views that have no impression yet. */
  make(mode: 'one' | 'remaining'): void;
  /** The pack as the deck should have it: impressions in place when `use` is on. */
  apply(pack: OmHeroPack): OmHeroPack;
}

/**
 * The deck's AI impressions for the plan on the sheet. Kept for the session and per model view: a plan redrawn or
 * restyled has new views, and their old impressions are dropped.
 */
export function useOmImpressions(opts: {
  pack: OmHeroPack;
  /** What stands on the site, in the image function's words; null when nothing is built. */
  subject: Pick<PhotorealRequest, 'product' | 'stories'> | null;
  style: PhotorealRequest['style'];
}): OmImpressions {
  const { pack, subject, style } = opts;
  const [made, setMade] = useState<Record<string, Impression>>({});
  const [use, setUse] = useState(true);
  const [work, setWork] = useState<{ finished: number; asked: number } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const running = useRef(false);
  const latest = useRef({ pack, subject, style, made });
  latest.current = { pack, subject, style, made };

  // an impression belongs to the model view it was painted from: drop those whose view is gone
  const current = useMemo(() => {
    const srcs = new Set([pack.cover, pack.street, pack.approach, pack.concept, pack.portrait, pack.strip, ...(pack.views ?? [])]
      .flatMap(s => (s?.src ? [s.src] : [])));
    const keep = Object.entries(made).filter(([, m]) => srcs.has(m.from));
    return keep.length === Object.keys(made).length ? made : Object.fromEntries(keep);
  }, [pack, made]);
  useEffect(() => { if (current !== made && !running.current) setMade(current); }, [current, made]);

  const waiting = useMemo(() => impressionJobs(pack).filter(j => current[j.id]?.from !== j.shot.src).length, [pack, current]);

  const make = useCallback((mode: 'one' | 'remaining') => {
    const { pack: p, subject: what, style: look, made: have } = latest.current;
    const jobs = selectImpressionJobs(p, have, mode);
    if (running.current || !jobs.length || !what) return;
    running.current = true;
    setMessage(null);
    setWork({ finished: 0, asked: jobs.length });
    // like every export, asking for pictures of the plan makes the plan on the sheet the user's
    window.dispatchEvent(new Event('pp:plan-exported'));
    void (async () => {
      try {
        const { requestPhotoreal } = await import('../render3d/photoreal');
        const run = await paintImpressions(jobs, async job => {
          const image = await fitToShape(job.shot.src, job.shape);
          const out = await requestPhotoreal({ image, view: job.view, shape: job.shape, ...what, ...(look ? { style: look } : {}) });
          // the label is painted into the picture; should that fail, the slide draws it over the picture instead
          try {
            return { ...(await stampImpression(out.image, job.slotIn)), stamped: true };
          } catch {
            const size = await loadPicture(out.image).then(i => ({ w: i.naturalWidth, h: i.naturalHeight }), () => PHOTOREAL_SHAPES[job.shape]);
            return { src: out.image, ...size };
          }
        }, {
          onProgress: (r, finished) => {
            setMade(prev => ({ ...prev, ...r.made }));
            setWork({ finished, asked: jobs.length });
          },
        });
        setMade(prev => ({ ...prev, ...run.made }));
        setMessage(run.stopped ?? (run.failed.length
          ? `${run.failed.length} of ${jobs.length} ${jobs.length === 1 ? 'picture' : 'pictures'} could not be made. The deck keeps the model view for ${run.failed.length === 1 ? 'it' : 'them'}.`
          : null));
      } catch (err) {
        setMessage(err instanceof Error ? err.message : 'The AI impressions could not be made.');
      } finally {
        running.current = false;
        setWork(null);
      }
    })();
  }, []);

  const apply = useCallback((p: OmHeroPack) => (use ? applyImpressions(p, current) : p), [use, current]);
  const count = Object.keys(current).length;
  return {
    state: {
      status: work ? 'working' : count ? 'done' : 'idle',
      waiting,
      made: count,
      finished: work?.finished ?? 0,
      asked: work?.asked ?? 0,
      message,
    },
    use, setUse, make, apply,
  };
}
