import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../lib/supabase', () => ({ supabase: { auth: { getSession: async () => ({ data: { session: null } }) } } }));

import { applyImpressions, impressionJobs, packHasImpressions, paintImpressions, selectImpressionJobs, stampBox, type Impression, type ImpressionJob } from './omImpressions';
import { OM_SHOT_PX, type OmHeroPack, type OmShot } from './omHero';
import { PHOTOREAL_SHAPES, PhotorealError } from '../render3d/photoreal';

let n = 0;
const shot = (slot: keyof typeof OM_SHOT_PX, extra: Partial<OmShot> = {}): OmShot => ({ src: `data:image/jpeg;base64,view${++n}`, ...OM_SHOT_PX[slot], ...extra });
const pack = (): OmHeroPack => ({
  cover: shot('cover'), portrait: shot('portrait'), strip: shot('strip'),
  street: shot('wide', { caption: 'Proposed, from the street', eyeLevel: true }),
  approach: shot('wide', { caption: 'Proposed, from the air' }),
  views: [0, 1, 2, 3].map(() => shot('view')),
  concept: shot('concept'), today: shot('today'), locator: shot('locator'), compMap: shot('compMap'),
});
const painted = (job: ImpressionJob): Omit<Impression, 'from'> => ({ src: `data:image/jpeg;base64,painted-${job.id}`, ...PHOTOREAL_SHAPES[job.shape] });

describe('the AI impressions of the deck', () => {
  it('repaints the model views the deck places, each once, and never a map, the imagery or the plan', () => {
    const p = pack();
    const jobs = impressionJobs(p);
    expect(jobs.map(j => j.id)).toEqual(['cover', 'street', 'view0', 'view1', 'view2', 'view3', 'concept', 'portrait', 'strip']);
    const sent = new Set(jobs.map(j => j.shot.src));
    for (const map of [p.today, p.locator, p.compMap]) expect(sent.has(map!.src)).toBe(false);
    // the second wide view is the first one's stand-in: painted only when there is no first
    expect(sent.has(p.approach!.src)).toBe(false);
    expect(impressionJobs({ ...p, street: null }).map(j => j.id)).toContain('approach');
    expect(impressionJobs(null)).toEqual([]);
    expect(impressionJobs({ today: p.today! })).toEqual([]);
  });

  it('asks for only the cover first, then unlocks the remaining views of this revision', () => {
    const p = pack();
    const [first, ...rest] = impressionJobs(p);
    const made = { cover: { from: first!.shot.src, ...painted(first!) } };
    expect(selectImpressionJobs(p, {}, 'one')).toEqual([first]);
    expect(selectImpressionJobs(p, {}, 'remaining')).toEqual([first]);
    expect(selectImpressionJobs(p, made, 'remaining')).toEqual(rest);
    expect(selectImpressionJobs(pack(), made, 'remaining')).toHaveLength(1);
  });

  it.each([502, 503, 504])('stops dispatching further views on a shared %s failure', async status => {
    const send = vi.fn(async () => { throw new PhotorealError('Image service unavailable.', status); });
    const jobs = impressionJobs(pack());
    const run = await paintImpressions(jobs, send, { concurrency: 1 });
    expect(send).toHaveBeenCalledTimes(1);
    expect(run.failed).toHaveLength(jobs.length);
    expect(run.stopped).toBe('Image service unavailable.');
  });

  it('asks for each picture at its slot\'s own proportions, and says which are taken from the ground', () => {
    const jobs = impressionJobs(pack());
    for (const j of jobs) {
      const slot = j.shot.w / j.shot.h, shape = PHOTOREAL_SHAPES[j.shape].w / PHOTOREAL_SHAPES[j.shape].h;
      // within 3% of the slot: nothing of the view is cut away to fit the model's sheet
      expect(Math.abs(shape / slot - 1), j.id).toBeLessThan(0.03);
    }
    expect(jobs.find(j => j.id === 'street')?.view).toBe('street');
    expect(jobs.filter(j => j.id !== 'street').every(j => j.view === 'aerial')).toBe(true);
  });

  it('puts an impression only over the view it was painted from, and marks it', () => {
    const p = pack();
    const made = Object.fromEntries(impressionJobs(p).slice(0, 3).map(j => [j.id, { from: j.shot.src, ...painted(j) }]));
    const out = applyImpressions(p, made);
    expect(out.cover).toMatchObject({ src: 'data:image/jpeg;base64,painted-cover', ai: true, w: 1536, h: 864 });
    expect(out.street).toMatchObject({ ai: true, caption: 'Proposed, from the street' });
    expect(out.views![0]!.ai).toBe(true);
    // the rest are the model views they were, and the maps are untouched
    expect(out.views![1]).toBe(p.views![1]);
    expect(out.portrait).toBe(p.portrait);
    expect(out.locator).toBe(p.locator);
    expect(packHasImpressions(out)).toBe(true);
    expect(packHasImpressions(p)).toBe(false);
    // a plan redrawn since has new views: the old impressions are not placed over them
    const redrawn = pack();
    expect(packHasImpressions(applyImpressions(redrawn, made))).toBe(false);
    // a painted view is not sent again
    expect(impressionJobs(out).map(j => j.id)).not.toContain('cover');
    expect(applyImpressions(p, {})).toBe(p);
  });

  it('keeps the pictures that worked when one fails', async () => {
    const jobs = impressionJobs(pack());
    const progress: number[] = [];
    const run = await paintImpressions(jobs, async job => {
      if (job.id === 'view1') throw new PhotorealError('The image service declined this view.', 422);
      return painted(job);
    }, { onProgress: (_r, finished) => progress.push(finished) });
    expect(run.failed).toEqual(['view1']);
    expect(run.stopped).toBeNull();
    expect(Object.keys(run.made)).toHaveLength(jobs.length - 1);
    expect(run.made.cover?.from).toBe(jobs[0]!.shot.src);
    expect(progress[progress.length - 1]).toBe(jobs.length);
  });

  it('stops at the image service\'s rate limit, keeping what was made', async () => {
    const jobs = impressionJobs(pack());
    let asked = 0;
    const run = await paintImpressions(jobs, async job => {
      asked += 1;
      if (asked > 2) throw new PhotorealError('The image service is busy. Try again in a few minutes.', 429);
      return painted(job);
    }, { concurrency: 1 });
    expect(asked).toBe(3);
    expect(run.stopped).toBe('The image service is busy. Try again in a few minutes.');
    expect(Object.keys(run.made)).toEqual(['cover', 'street']);
    expect(run.failed).toHaveLength(jobs.length - 2);
  });

  it('paints the label inside every picture, clear of the slide\'s crop and sized to read on its slot', () => {
    for (const j of impressionJobs(pack())) {
      const { w, h } = PHOTOREAL_SHAPES[j.shape];
      const b = stampBox(w, h, j.slotIn);
      // the slide fills the slot from the picture's middle: at most 3% is cut from a side
      expect(b.x, j.id).toBeGreaterThan(w * 0.03);
      expect(b.x + b.w, j.id).toBeLessThan(w * 0.97);
      expect(b.y + b.h, j.id).toBeLessThan(h * 0.97);
      expect(b.y, j.id).toBeGreaterThan(h * 0.5);
      // on the left: the design page's caption plate ("From the south-west", 2.2 in) covers its picture's lower right
      expect(b.x, j.id).toBeLessThan(w * 0.1);
      if (j.id.startsWith('view')) expect(((b.x + b.w) / w) * j.slotIn, j.id).toBeLessThan(j.slotIn - 2.2);
      // about 10 pt on the slide, and never too small to read in the picture alone
      const pt = (b.font / (w / j.slotIn)) * 72;
      expect(pt, j.id).toBeGreaterThan(8);
      expect(pt, j.id).toBeLessThan(12);
      expect(b.font, j.id).toBeGreaterThanOrEqual(9);
    }
    // a picture that carries its label is not given a second one by the slide
    const p = pack();
    const made = { cover: { from: p.cover!.src, ...painted(impressionJobs(p)[0]!), stamped: true } };
    expect(applyImpressions(p, made).cover).toMatchObject({ ai: true, stamped: true });
  });

  it('stops sending pictures once the account is refused, and never more than a few at a time', async () => {
    const jobs = impressionJobs(pack());
    let asked = 0, open = 0, most = 0;
    const run = await paintImpressions(jobs, async () => {
      asked += 1; open += 1; most = Math.max(most, open);
      await new Promise(r => setTimeout(r, 1));
      open -= 1;
      throw new PhotorealError('Photoreal pictures are not turned on for this account.', 403);
    });
    expect(run.stopped).toBe('Photoreal pictures are not turned on for this account.');
    expect(asked).toBeLessThanOrEqual(3);
    expect(most).toBeLessThanOrEqual(3);
    expect(run.failed).toHaveLength(jobs.length);
    expect(run.made).toEqual({});
  });
});
