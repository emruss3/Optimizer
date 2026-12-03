import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { buildOmDeckModel } from './deckModel';
import { createOmPresentation } from './buildOmDeck';
import { MEHARRY_FIN, MEHARRY_INPUT } from './__fixtures__/meharry';
import type { OmHeroPack, OmShot } from './omHero';
import { OM_SHOT_PX } from './omHero';
import type { OmPrim, OmTablePrim, OmTextPrim } from './omPrims';

const OM_SLIDE_W = 13.333, OM_SLIDE_H = 7.5;

// a 1x1 JPEG stand-in at each slot's own size: the layout reads the size, not the pixels
const PX = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
// each picture is its own picture: the deck never shows one twice on a page
let taken = 0;
const shot = (slot: keyof typeof OM_SHOT_PX, caption?: string): OmShot => ({ src: PX.replace(';base64', `;n=${++taken};base64`), ...OM_SHOT_PX[slot], ...(caption ? { caption } : {}) });
const PACK: OmHeroPack = {
  cover: shot('cover'), portrait: shot('portrait'), strip: shot('strip'),
  street: shot('wide', 'Proposed, from the street'), approach: shot('wide', 'Proposed, at the entrance'),
  views: ['north-west', 'north-east', 'south-east', 'south-west'].map(s => shot('view', `From the ${s}`)),
  concept: shot('concept'), today: shot('today'), locator: shot('locator'), compMap: shot('compMap'),
};
const PLAN = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 800" width="1200" height="800"><rect width="1200" height="800" fill="#f4f1e8"/></svg>';

const textOf = (p: OmPrim): string => (p.t === 'text' ? p.runs.map(r => r.text).join('') : '');
const allText = (prims: OmPrim[] | undefined): string => (prims ?? []).map(p => (
  p.t === 'table' ? p.rows.map(r => r.map(c => c.text).join(' ')).join(' ') : textOf(p)
)).join(' ');
const money = (s: string): number => {
  const n = Number(s.replace(/[^0-9.-]/g, '')) * (/^\(.*\)$/.test(s.trim()) ? -1 : 1);
  return /M$/.test(s.trim()) ? n * 1e6 : /K$/.test(s.trim()) ? n * 1e3 : n;
};

describe('the institutional LP deck, 1710 Meharry Blvd', () => {
  const full = buildOmDeckModel({ ...MEHARRY_INPUT, media: PACK, planSvg: PLAN });

  it("follows the reference deck's page order, one page per subject", () => {
    expect(full.slides.map(s => s.kind)).toEqual([
      'title', 'overview', 'pricing_band', 'location', 'property', 'unit_mix', 'site_today', 'design',
      'development_plan', 'rental_market', 'rent_comps', 'basis', 'lease_up', 'budget', 'sources_uses', 'cashflow',
      'returns', 'risks', 'investment_terms', 'disclaimer',
    ]);
    expect(full.slides.every(s => (s.prims?.length ?? 0) > 0)).toBe(true);
  });

  it('keeps every element on the sheet', () => {
    for (const s of full.slides) {
      for (const p of s.prims!) {
        const h = p.t === 'table' ? p.rowH * p.rows.length : p.h;
        const w = p.t === 'table' ? p.colW.reduce((a, b) => a + b, 0) : p.w;
        expect(p.x, `${s.kind} x`).toBeGreaterThanOrEqual(-0.01);
        expect(p.y, `${s.kind} y`).toBeGreaterThanOrEqual(-0.01);
        expect(p.x + w, `${s.kind} right edge`).toBeLessThanOrEqual(OM_SLIDE_W + 0.01);
        expect(p.y + h, `${s.kind} bottom edge: ${p.t === 'text' ? textOf(p).slice(0, 40) : p.t}`).toBeLessThanOrEqual(OM_SLIDE_H + 0.01);
      }
    }
  });

  it('sets the cover the way the reference does: full-bleed picture, tight display title, tracked small caps', () => {
    const cover = full.slides[0]!;
    const img = cover.prims!.find(p => p.t === 'img')!;
    expect(img.t === 'img' && img.src).toBe(PACK.cover!.src);
    expect([img.x, img.y, img.w, img.h]).toEqual([0, 0, OM_SLIDE_W, OM_SLIDE_H]);
    const title = cover.prims!.find(p => p.t === 'text' && p.face === 'display' && p.size >= 40) as OmTextPrim;
    expect(textOf(title)).toMatch(/1710/);
    expect(title.size).toBeLessThanOrEqual(80);
    expect(title.track).toBeLessThan(0);
    expect(title.leading).toBeCloseTo(0.92, 2);
    expect(allText(cover.prims)).toMatch(/Nashville/i);
  });

  it('justifies the long paragraphs, as the reference does', () => {
    const disclaimer = full.slides[full.slides.length - 1]!;
    const paras = disclaimer.prims!.filter(p => p.t === 'text' && p.align === 'justify');
    expect(paras.length).toBeGreaterThanOrEqual(1);
    const overview = full.slides.find(s => s.kind === 'overview')!;
    expect(overview.prims!.some(p => p.t === 'text' && p.align === 'justify')).toBe(true);
  });

  it('prints a capital budget that adds up to the total it states', () => {
    const budget = full.slides.find(s => s.kind === 'budget')!;
    const t = budget.prims!.find(p => p.t === 'table') as OmTablePrim;
    const body = t.rows.slice(1);
    const total = body.find(r => /^total/i.test(r[0]!.text))!;
    const lines = body.filter(r => r !== total);
    const amount = (r: typeof total) => money(r[r.length - 1]!.text);
    const sum = lines.reduce((a, r) => a + amount(r), 0);
    expect(Math.abs(sum - amount(total))).toBeLessThanOrEqual(lines.length); // rounding, a dollar a line
    expect(amount(total)).toBe(MEHARRY_FIN.uses!.total_uses);
    expect(lines.filter(r => /^land/i.test(r[0]!.text)).length).toBe(1);
  });

  it('prints sources and uses that each add up, and that match each other', () => {
    const su = full.slides.find(s => s.kind === 'sources_uses')!;
    const tables = su.prims!.filter(p => p.t === 'table') as OmTablePrim[];
    expect(tables.length).toBeGreaterThanOrEqual(2);
    const totals = tables.slice(0, 2).map(t => {
      const body = t.rows.slice(1);
      const total = body.find(r => /^total/i.test(r[0]!.text))!;
      // the per-unit column is printed to the dollar: it must add up to the total's, a dollar a line
      const sum = body.filter(r => r !== total).reduce((a, r) => a + money(r[2]!.text), 0);
      expect(Math.abs(sum - money(total[2]!.text))).toBeLessThanOrEqual(body.length);
      // and the rounded amounts agree with it within their rounding
      const short = body.filter(r => r !== total).reduce((a, r) => a + money(r[1]!.text), 0);
      expect(Math.abs(short - money(total[1]!.text))).toBeLessThanOrEqual(10_000 * body.length);
      return money(total[2]!.text);
    });
    expect(totals[0]).toBe(totals[1]);
  });

  it('says where the rents come from in plain words, and numbers the comps as the map does', () => {
    const comps = full.slides.find(s => s.kind === 'rent_comps')!;
    expect(comps.narrative).not.toMatch(/rents_from_rent_comps|_/);
    expect(comps.narrative).toMatch(/asking rents of \d+ properties within \d+ miles/);
    const chips = comps.prims!.filter(p => p.t === 'text' && /^[1-5]$/.test(textOf(p))).map(textOf);
    expect(chips).toEqual(chips.map((_, i) => String(i + 1)));
    expect(comps.prims!.some(p => p.t === 'img' && p.src === PACK.compMap!.src)).toBe(true);
  });

  it('never prints a field name, a zero-dollar figure or a claim it cannot support', () => {
    const blob = full.slides.map(s => allText(s.prims)).join(' ');
    expect(blob).not.toMatch(/\b[a-z]+_[a-z_]+\b/);
    expect(blob).not.toMatch(/\$0(?![.,\d])/);
    expect(blob).not.toMatch(/\bG3\b|\bG4\b|photoreal|verified site plan|\bNaN\b|\bundefined\b|\bnull\b/i);
  });

  it('uses each picture in its own slot, and falls back without them', () => {
    const src = (kind: string) => full.slides.find(s => s.kind === kind)!.prims!.filter(p => p.t === 'img').length;
    expect(src('location')).toBe(1);
    expect(src('property')).toBe(1);
    expect(src('design')).toBe(4);
    expect(src('site_today')).toBe(2);
    const bare = buildOmDeckModel({ ...MEHARRY_INPUT, media: null, planSvg: null });
    const kinds = bare.slides.map(s => s.kind);
    expect(kinds).not.toContain('design');
    expect(kinds).not.toContain('site_today');
    expect(kinds).toContain('rent_comps'); // the table stands without its map
    expect(bare.gaps.some(g => /location map/i.test(g))).toBe(true);
    expect(bare.slides.every(s => (s.prims?.length ?? 0) > 0)).toBe(true);
  });

  it('names every AI impression where it is placed, and says what one is on the disclaimer', () => {
    const paint = (s: OmShot): OmShot => ({ ...s, ai: true });
    const painted: OmHeroPack = {
      ...PACK, cover: paint(PACK.cover!), portrait: paint(PACK.portrait!), strip: paint(PACK.strip!), street: paint(PACK.street!),
      concept: paint(PACK.concept!), views: PACK.views!.map(paint),
    };
    const deck = buildOmDeckModel({ ...MEHARRY_INPUT, media: painted, planSvg: PLAN });
    const page = (kind: string) => allText(deck.slides.find(s => s.kind === kind)?.prims);
    expect(deck.slides.map(s => s.kind)).toEqual(full.slides.map(s => s.kind));
    expect(page('title')).toContain('Cover: AI impression');
    // a picture with no caption of its own carries the plate on the picture
    for (const kind of ['property', 'budget']) expect(page(kind), kind).toContain('AI impression');
    expect(page('site_today')).toContain('An AI impression of the current plan, not a photograph');
    expect(page('site_today')).not.toContain('A view of the massing model');
    expect(page('design')).toContain('AI impressions of the current plan, from four sides');
    expect(page('design')).toContain('AI impressions, with invented finishes and surroundings. Not photographs or final design.');
    expect(page('development_plan')).toContain('PROPOSED, AI IMPRESSION');
    expect(page('development_plan')).toContain('The proposed view is an AI impression, not a photograph.');
    expect(page('disclaimer')).toContain('Views marked AI impression were painted by an image model');
    // the maps and the imagery are what they were: only model views are ever repainted
    expect(page('location')).not.toContain('AI impression');
    expect(page('rent_comps')).not.toContain('AI impression');
    // a picture with the label painted into it is not given a second plate by the slide; the cover line and the disclaimer stay
    const stamped = buildOmDeckModel({ ...MEHARRY_INPUT, media: { ...PACK, cover: { ...paint(PACK.cover!), stamped: true }, portrait: { ...paint(PACK.portrait!), stamped: true } }, planSvg: PLAN });
    const stampedPage = (kind: string) => allText(stamped.slides.find(s => s.kind === kind)?.prims);
    expect(stampedPage('property')).not.toContain('AI impression');
    expect(stampedPage('title')).toContain('Cover: AI impression');
    expect(stampedPage('disclaimer')).toContain('Views marked AI impression');
    // some painted, some not: the page says so rather than calling them all one thing
    const mixed = buildOmDeckModel({ ...MEHARRY_INPUT, media: { ...PACK, views: PACK.views!.map((v, i) => (i < 2 ? paint(v) : v)) }, planSvg: PLAN });
    expect(allText(mixed.slides.find(s => s.kind === 'design')?.prims)).toContain('some repainted as AI impressions');
    // without any, the deck says nothing about them
    expect(full.slides.map(s => allText(s.prims)).join(' ')).not.toMatch(/AI impression/);
    // still on the sheet, and still no claim of a photograph of something built
    for (const s of deck.slides) for (const p of s.prims!) {
      const h = p.t === 'table' ? p.rowH * p.rows.length : p.h;
      expect(p.y + h, s.kind).toBeLessThanOrEqual(OM_SLIDE_H + 0.01);
      expect(p.x + (p.t === 'table' ? 0 : p.w), s.kind).toBeLessThanOrEqual(OM_SLIDE_W + 0.01);
    }
    expect(deck.slides.map(s => allText(s.prims)).join(' ')).not.toMatch(/photoreal|photograph of the (building|property)/i);
  });

  it('writes the same layout into the PPTX: tracking, justification, exact line spacing, no text insets', async () => {
    const pptx = createOmPresentation(full, { planSvg: PLAN });
    const buf = await pptx.write({ outputType: 'nodebuffer' }) as Buffer;
    const zip = await JSZip.loadAsync(buf);
    const slide = async (n: number) => zip.file(`ppt/slides/slide${n}.xml`)!.async('string');
    const cover = await slide(1);
    expect(cover).toMatch(/spc="-\d+"/);
    expect(cover).toMatch(/<a:spcPts val="\d+"\/>/);
    expect(cover).toContain('lIns="0"');
    expect(cover).toContain('Inter Tight');
    expect(await slide(full.slides.length)).toContain('algn="just"');
    expect(await slide(2)).toContain('algn="just"');
    expect(Object.keys(zip.files).filter(f => /^ppt\/slides\/slide\d+\.xml$/.test(f)).length).toBe(full.slides.length);
  });

  it('writes for-sale homes as homes, not apartments', () => {
    const th = buildOmDeckModel({ ...MEHARRY_INPUT, financials: { ...MEHARRY_FIN, product: 'townhome', model: 'th_for_sale' } });
    const blob = th.slides.map(s => allText(s.prims)).join(' ');
    expect(blob).toMatch(/\bhomes?\b/);
    expect(blob).not.toMatch(/\bapartments?\b/);
  });
});
