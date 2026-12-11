/**
 * Institutional LP investment deck, laid out to the Callington & Carlyle LP reference: the same sheet, type sizes,
 * boxes and page order, slide for slide. Every page is a list of primitives (om/omPrims) at the reference's own
 * coordinates, so the download and the preview are one drawing.
 *
 * The words and figures are this project's: the proforma, the plan's own counts, the market rows behind the
 * proforma, and the pictures taken for the project (om/omHero). What the reference shows and this project does not
 * have (demographics, sale comps, firm projects, team) is listed in `OmDeckModel.gaps`, never invented.
 */
import type { FinancialsResult } from '../api/planFinancials';
import type { ProformaSources, RentComp } from '../finance/sources';
import { foldBudgetCredits } from '../finance/budgetCredits';
import type { OmDeckInput, OmSlide } from './deckModel';
import type { OmApartmentFloorView } from './apartmentFloorView';
import {
  formatOmAddress, humanizeProduct, humanizeUnitType, marketShortName,
} from './omCopy';
import {
  fieldWords, isFieldName, mult, num, pct, plural, sumKnown, usd, usdK, usdM, usdWords,
} from './omFormat';
import type { OmShot } from './omHero';
import {
  estLines, footnote, headline, image, railRow, rect, sectionLabel, table, tableHeight, text, tile, timelineStep,
  type OmPrim, type OmRun, type TileTone,
} from './omPrims';
import {
  OM_ACCENT, OM_GOLD, OM_GRID, OM_H, OM_INK, OM_M, OM_MUTED, OM_MUTED_TEXT, OM_TABLE_HEAD,
  OM_TILE_WASH, OM_W, OM_WHITE,
} from './omTheme';

const M = OM_M;
const W = OM_W;
const H = OM_H;
/** Right edge of the type area. */
const R = 12.89;
const FIRM = 'Parcel Proforma';

type Pic = { src: string; w?: number; h?: number; caption?: string; credit?: string; ai?: boolean };

const firstPic = (...c: Array<Pic | null | undefined>): Pic | null => c.find((p): p is Pic => !!p?.src) ?? null;

/** Text runs with the figures that matter set in the accent colour: plain strings and `{ a: '...' }` parts. */
function prose(parts: Array<string | { a: string } | { b: string }>): OmRun[] {
  return parts.map(p => (typeof p === 'string' ? { text: p }
    : 'a' in p ? { text: p.a, color: OM_ACCENT } : { text: p.b, bold: true }));
}

const runsText = (runs: OmRun[]): string => runs.map(r => r.text).join('');

const cap = (s: string): string => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

/** Compact money for a figure tile: one decimal from $10M up so six characters fit the tile. */
const usdTile = (n: number | null | undefined): string => usdM(n, n != null && Math.abs(n) >= 10_000_000 ? 1 : 2);

/** The firm line the reference sets at the foot of its statement pages. */
const firmLine = (y = 6.96): OmPrim => text(9.97, y, R - 9.97, 0.3, `${FIRM} | Confidential`, 12, { color: OM_MUTED_TEXT, align: 'right' });

const hair = (x: number, y: number, w: number, color: string = OM_GRID): OmPrim => rect(x, y, w, 0.012, color);

/** A dark or light card: capitals heading over body copy. */
function card(
  x: number, y: number, w: number, h: number, tone: 'dark' | 'wash', heading: string, body: string | OmRun[],
  headSize = 16, bodySize = 13,
): OmPrim[] {
  const ink = tone === 'dark' ? OM_WHITE : OM_INK;
  const head = heading.toUpperCase();
  const lines = Math.min(2, estLines(head, headSize, w - 0.5, { face: 'display' }));
  const headH = headSize / 72 * 1.15 * lines;
  return [
    rect(x, y, w, h, tone === 'dark' ? OM_INK : OM_TILE_WASH),
    text(x + 0.25, y + 0.2, w - 0.5, headH, head, headSize, { face: 'display', bold: true, color: ink, leading: 1.15 }),
    text(x + 0.25, y + 0.2 + headH + 0.1, w - 0.5, Math.max(0.2, h - headH - 0.4), body, bodySize, { color: ink, leading: 1.3 }),
  ];
}

interface TypeRow { label: string; units: number | null; share: number | null; sf: number | null; rent: number | null }

interface Timeline {
  /** First and last year that carries development cost. */
  build: [number, number] | null;
  /** First year with operating income. */
  firstIncome: number | null;
  /** The year of the sale. */
  exit: number | null;
}

interface Facts {
  input: OmDeckInput;
  f: FinancialsResult | null;
  src: ProformaSources | null;
  units: number | null;
  product: string;
  /** What one unit of this product is called: an apartment, or a home for townhomes and houses. */
  noun: 'apartment' | 'home';
  address: string;
  acres: number | null;
  zoning: string | null;
  gsf: number | null;
  stories: number | null;
  stalls: number | null;
  buildings: number | null;
  density: number | null;
  byType: TypeRow[];
  avgSf: number | null;
  avgRent: number | null;
  landPu: number | null;
  allInPu: number | null;
  exitPu: number | null;
  hardPu: number | null;
  softFees: number | null;
  reserves: number | null;
  /** What the budget total holds beyond the lines above (site work priced as its own line), so tables add up. */
  otherUses: number | null;
  baseCap: number | null;
  timeline: Timeline;
  holdYears: number | null;
  leaseUp: number | null;
  comps: RentComp[];
  rentFlag: string | null;
  pics: {
    cover: Pic | null; portrait: Pic | null; strip: Pic | null; street: Pic | null; approach: Pic | null;
    views: OmShot[]; concept: Pic | null; today: Pic | null; locator: Pic | null; compMap: Pic | null; plan: Pic | null;
  };
}

/** The rent comps the deck lists and maps, nearest first: at most five, the same order on the table and the map. */
export function omCompSet(src: ProformaSources | null | undefined): RentComp[] {
  return [...(src?.comps ?? [])]
    .filter(c => !!c.property?.trim())
    .sort((a, b) => (a.dist_mi ?? Infinity) - (b.dist_mi ?? Infinity))
    .slice(0, 5);
}

function perUnit(units: number | null, total: number | null | undefined): number | null {
  return total != null && Number.isFinite(total) && units != null && units > 0 ? total / units : null;
}

function buildTimeline(f: FinancialsResult | null): Timeline {
  const years = [...(f?.by_year ?? [])].sort((a, b) => a.year - b.year);
  const cost = years.filter(y => (y.costs ?? 0) > 0).map(y => y.year);
  return {
    build: cost.length ? [cost[0]!, cost[cost.length - 1]!] : null,
    firstIncome: years.find(y => (y.revenue ?? 0) > 0)?.year ?? null,
    exit: years.length ? years[years.length - 1]!.year : null,
  };
}

function gatherFacts(input: OmDeckInput, f: FinancialsResult | null): Facts {
  const src = input.sources ?? null;
  const units = input.program?.units ?? f?.unit_program?.units ?? f?.units ?? null;
  const finUnits = f?.unit_program?.units ?? f?.units ?? units;
  const byType: TypeRow[] = (f?.unit_program?.by_type ?? []).map(t => ({
    label: humanizeUnitType(t.unit_type), units: t.units ?? null, share: t.share ?? null,
    sf: t.net_sf ?? null, rent: t.rent_month ?? null,
  }));
  const typed = byType.reduce((a, t) => a + (t.units ?? 0), 0);
  for (const t of byType) if (t.share == null && t.units != null && typed > 0) t.share = t.units / typed;
  const weighted = (pick: (t: TypeRow) => number | null): number | null => {
    let sum = 0, n = 0;
    for (const t of byType) {
      const v = pick(t);
      if (v == null || t.units == null) continue;
      sum += v * t.units;
      n += t.units;
    }
    return n > 0 ? sum / n : null;
  };
  const hardLine = foldBudgetCredits(f?.budget).lines.find(b => /gsf/i.test(b.qty_unit ?? ''));
  const gsf = input.program?.gsf ?? hardLine?.qty ?? null;
  const acres = input.acres;
  const base = f?.scenarios?.find(s => f.active_case ? s.case === f.active_case : /base/i.test(s.case));
  const m = input.media ?? {};
  const still: Pic | null = input.stillDataUrl ? { src: input.stillDataUrl } : null;
  const flags = f?.flags ?? [];
  const softFees = sumKnown(f?.uses?.soft_costs, f?.uses?.city_fees, f?.uses?.developer_fee, f?.uses?.financing_fee);
  const reserves = sumKnown(f?.uses?.interest_reserve, f?.uses?.operating_deficit);
  const totalUses = f?.uses?.total_uses;
  const named = sumKnown(f?.uses?.land, f?.uses?.building, f?.uses?.sitework, softFees, reserves);
  const rest = totalUses != null && named != null && (softFees != null || reserves != null) ? totalUses - named : null;
  const otherUses = rest != null && rest > Math.max(1, totalUses! * 0.0005) ? rest : null;
  const rentFlag = flags.find(x => /^rents_from_rent_comps:/i.test(x))?.replace(/^rents_from_rent_comps:\s*/i, '').trim() ?? null;
  return {
    input, f, src, units,
    product: input.designProductLabel ?? humanizeProduct(f?.product ?? f?.model),
    noun: /town|single|detached|attached|house|\bsf\b|\bth\b/i.test(`${f?.product ?? ''} ${f?.model ?? ''}`) ? 'home' : 'apartment',
    address: formatOmAddress(input.address),
    acres, zoning: input.zoning,
    gsf, stories: input.program?.stories ?? null, stalls: input.program?.stalls ?? null,
    buildings: input.program?.buildings ?? null,
    density: units != null && acres != null && acres > 0 ? units / acres : null,
    byType,
    avgSf: f?.unit_program?.avg_net_sf ?? weighted(t => t.sf),
    avgRent: weighted(t => t.rent),
    landPu: perUnit(finUnits, f?.uses?.land),
    allInPu: f?.uses?.per_unit ?? perUnit(finUnits, f?.uses?.total_uses),
    exitPu: base?.value_per_unit ?? perUnit(finUnits, f?.revenue?.sale_value),
    hardPu: perUnit(finUnits, f?.uses?.building),
    softFees, reserves, otherUses,
    baseCap: base?.exit_cap ?? null,
    timeline: buildTimeline(f),
    holdYears: f?.revenue?.hold_years ?? f?.options?.hold_years ?? null,
    leaseUp: f?.revenue?.lease_up_months ?? null,
    comps: omCompSet(src),
    rentFlag,
    pics: {
      cover: firstPic(m.cover, still),
      portrait: m.portrait ?? null, strip: m.strip ?? null, street: m.street ?? null, approach: m.approach ?? null,
      views: m.views ?? [], concept: m.concept ?? null, today: m.today ?? null,
      locator: m.locator ?? null, compMap: m.compMap ?? null,
      plan: input.planSvg ? { src: input.planSvg } : null,
    },
  };
}

const yearLabel = (y: number | null): string => (y != null ? `Year ${y}` : 'Exit');

const BED_WORDS = ['', 'one', 'two', 'three', 'four', 'five'];

/** A unit type in running prose: "1 bed" -> "one-bedroom apartments", "Studio" -> "studios". */
function typeWords(label: string, n: number, noun = 'apartment'): string {
  if (/^studio/i.test(label)) return n === 1 ? 'studio' : 'studios';
  const bed = /^(\d)\s*bed$/i.exec(label);
  const word = bed ? `${BED_WORDS[Number(bed[1])] ?? bed[1]}-bedroom` : label.toLowerCase();
  return `${word} ${n === 1 ? noun : `${noun}s`}`;
}

/** "5 studios, 21 one-bedroom, 8 two-bedroom and 1 three-bedroom apartments". */
function inventoryWords(rows: TypeRow[], noun = 'apartment'): string {
  const live = rows.filter(t => t.units);
  // the closing noun covers the whole list, so it is plural whenever the list is
  const parts = live.map((t, i) => `${t.units} ${typeWords(t.label, i === live.length - 1 && live.length > 1 ? 2 : t.units!, noun)}`);
  if (!parts.length) return 'the priced unit program';
  // drop the repeated noun from all but the last bedroom count
  const tail = new RegExp(` ${noun}s?$`);
  const lastBed = parts.map(x => /bedroom/.test(x) && tail.test(x)).lastIndexOf(true);
  const short = parts.map((x, i) => (i !== lastBed && /bedroom/.test(x) ? x.replace(tail, '') : x));
  return short.length > 1 ? `${short.slice(0, -1).join(', ')} and ${short[short.length - 1]}` : short[0]!;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "2026-03-04" as "March 4, 2026"; anything else as given. */
function dateWords(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  const month = m ? MONTHS[Number(m[2]) - 1] : null;
  return m && month ? `${month} ${Number(m[3])}, ${m[1]}` : iso;
}

/**
 * How many properties the underwritten rents rest on: the count the engine states, so every page says the same
 * number, and otherwise the comps on file.
 */
function compCount(k: Facts): number | null {
  const n = k.rentFlag ? /(\d+)\s+propert/i.exec(k.rentFlag)?.[1] : null;
  return (n ? Number(n) : null) || k.f?.unit_program?.n_comps || k.src?.comps.length || null;
}

/**
 * Where the underwritten rents come from, in a sentence: the engine's own statement ("8 properties, unit-weighted
 * asking rents as of 2026-03-04. Within 3 miles of the parcel. Untrended") read into prose, or the comp count on file.
 */
function rentBasisWords(k: Facts): string | null {
  const flag = k.rentFlag;
  const count = compCount(k);
  if (!count) return null;
  const asOf = flag ? /as of (\d{4}-\d{2}-\d{2})/i.exec(flag)?.[1] : k.comps.find(c => c.as_of)?.as_of;
  const miles = (flag ? /within ([\d.]+) miles?/i.exec(flag)?.[1] : null) ?? (k.src?.comp_radius_mi ? String(k.src.comp_radius_mi) : null);
  const weighted = !flag || /unit-weighted/i.test(flag);
  return `Rents are the ${weighted ? 'unit-weighted ' : ''}asking rents of ${plural(count, 'property', 'properties')}`
    + (miles ? ` within ${miles} miles of the site` : ' near the site')
    + (asOf ? `, as of ${dateWords(asOf)}` : '') + '.'
    + (flag && /untrended/i.test(flag) ? ' They are not trended forward.' : '');
}

/** A picture in its slot, or a plain panel that says what belongs there. */
function slot(x: number, y: number, w: number, h: number, pic: Pic | null, missing: string, fit: 'cover' | 'contain' = 'cover'): OmPrim[] {
  if (pic) {
    return fit === 'contain'
      ? [{ t: 'rect', x, y, w, h, fill: OM_WHITE, line: OM_GRID, linePt: 0.75 }, image(x + 0.08, y + 0.08, w - 0.16, h - 0.16, pic, 'contain')]
      : [image(x, y, w, h, pic, 'cover')];
  }
  return [
    rect(x, y, w, h, OM_TILE_WASH),
    text(x + 0.2, y + h / 2 - 0.2, w - 0.4, 0.4, missing, 12, { color: OM_MUTED_TEXT, align: 'center', valign: 'middle' }),
  ];
}

// ── 1. Title ────────────────────────────────────────────────────────────────

/** The reference's cover: the picture full bleed under the ink, everything centred on it. */
export function omTitlePrims(s: OmSlide, input: OmDeckInput): { prims: OmPrim[]; bg: string } {
  const cover = firstPic(input.media?.cover, input.stillDataUrl ? { src: input.stillDataUrl } : null);
  const prims: OmPrim[] = [];
  if (cover) {
    prims.push(image(0, 0, W, H, cover, 'cover'));
    // our model views are daylight where the reference's cover is dusk: the ink over it carries the white type
    prims.push(rect(0, 0, W, H, OM_INK, 0.66));
  }
  const lines = [s.title, s.titleLine2].filter((l): l is string => !!l);
  const longest = Math.max(1, ...lines.map(l => l.length));
  const size = Math.max(40, Math.min(80, Math.floor((11.8 * 72) / (0.52 * longest))));
  const white = { color: OM_WHITE, align: 'center' as const };
  prims.push(text(1.0, 1.22, W - 2, 0.32, s.bullets?.[0] ?? '', 15, { ...white, track: 3 }));
  prims.push(text(0.6, 1.82, W - 1.2, 2.07,
    lines.map((l, i) => ({ text: l, br: i < lines.length - 1 })), size,
    { ...white, face: 'display', bold: true, valign: lines.length > 1 ? 'top' : 'middle', leading: 0.92, track: -size / 20 }));
  prims.push(rect(6.25, 3.92, 0.83, 0.03, OM_GOLD));
  const market = input.marketLabel?.trim();
  if (market) prims.push(text(1.0, 4.13, W - 2, 0.32, market, 15, { ...white, track: 3 }));
  // the thesis runs to a second line for a long product name: what follows it moves down with it
  const thesisLines = s.narrative ? Math.min(3, Math.ceil(s.narrative.length / 92)) : 0;
  const drop = Math.max(0, thesisLines - 1) * 0.28;
  if (s.narrative) prims.push(text(1.49, 4.6, 10.36, 0.15 + thesisLines * 0.25, s.narrative, 13, { ...white, track: 1, leading: 1.35 }));
  prims.push(text(1.0, 5.03 + drop, W - 2, 0.28, 'Presented by', 12, { color: OM_GOLD, align: 'center', track: 2 }));
  prims.push(text(1.0, 5.45 + drop, W - 2, 0.5, FIRM.toUpperCase(), 24, { ...white, face: 'display', bold: true, valign: 'middle', track: 2 }));
  const place = (s.subtitle ?? '').split(' · ').filter(p => p && p !== market).join('  ·  ');
  prims.push(text(1.0, 6.86, W - 2, 0.24, [place, input.internalDraft ? 'Internal draft · do not distribute' : 'Preliminary', 'Confidential'].filter(Boolean).join('  ·  '), 10.5,
    { color: OM_MUTED, align: 'center' }));
  return { prims, bg: OM_INK };
}

// ── 27. Disclaimer ──────────────────────────────────────────────────────────

export function omDisclaimerPrims(s: OmSlide): OmPrim[] {
  const paras = (s.bullets ?? []).slice(0, 5);
  const prims: OmPrim[] = [
    text(0.87, 0.94, 11.59, 0.5, s.title.toUpperCase(), 28, { face: 'display', bold: true, align: 'center', leading: 1.15 }),
  ];
  // paragraphs follow one another at the reference's spacing: each as tall as its lines, a blank line between
  const line = (13.5 * 1.42) / 72;
  let y = 1.62;
  paras.forEach(p => {
    const h = estLines(p, 13.5, 11.59) * line;
    prims.push(text(1.04, y, 11.59, h + 0.05, p, 13.5, { leading: 1.42, align: 'justify' }));
    y += h + line * 0.95;
  });
  if (s.note) prims.push(text(1.04, 6.4, 11.2, 0.34, s.note, 9, { italic: true, leading: 1.18 }));
  return prims;
}

// ── 2. Investment overview ──────────────────────────────────────────────────

function additiveRows(values: Array<number | null | undefined>, total: number | null) {
  if (total == null || !(total > 0) || values.some(v => v == null || !Number.isFinite(v) || v < 0)
    || Math.abs(values.reduce<number>((s, v) => s + (v ?? 0), 0) - total) > .01) return null;
  const apportion = (v: number[], sum: number) => {
    const floors = v.map(Math.floor);
    const rank = v.map((x,i) => [i,x-floors[i]!] as const).sort((a,b)=>b[1]-a[1]);
    const remaining = sum - floors.reduce((a,b)=>a+b,0);
    for (let i = 0; i < remaining; i++) { const j = rank[i]![0]; floors[j] = floors[j]! + 1; }
    return floors;
  };
  const parts = values as number[];
  return { dollars: apportion(parts, Math.round(total)), shares: apportion(parts.map(v => v * 100 / total), 100) };
}

function accessEvidence(input: OmDeckInput): string[] {
  const a = input.siteAccess;
  if (!a) return [];
  return [
    a.required != null && a.modeled != null
      ? `${a.modeled} of ${a.required} stalls meet modeled fit and access${a.modeled < a.required ? ` (${a.required-a.modeled} short)` : ''}.`
      : a.drawn != null ? `${a.drawn} drawn stalls, modeled eligibility not established.` : null,
    a.driveway ? `Concept driveway ${a.driveway.maxPct}% vs ${a.driveway.limitPct}% benchmark.` : null,
    !a.continuousRouteVerified ? 'Continuous pedestrian and emergency access not verified.' : null,
  ].filter((x): x is string => !!x);
}

function overviewSlide(k: Facts): OmSlide {
  const { f, input, units, product } = k;
  const lp = f?.waterfall?.lp;
  const total = f?.uses?.total_uses ?? null;
  const share = (v: number | null | undefined): string => (v != null && total ? pct(v / total, 0) : '—');
  const unitPhrase = units != null ? `${units}-unit ` : '';
  const narrative: OmRun[] = input.thesis?.trim()
    ? [{ text: input.thesis.trim() }]
    : f
      ? prose([
          `Underwriting a proposed ${unitPhrase}${product} at ${k.address} for `, { a: usdWords(total) },
          '. The business plan delivers the building',
          f.revenue?.stabilized_noi != null ? `, leases to stabilized net operating income of ${usdWords(f.revenue.stabilized_noi)}` : '',
          k.timeline.exit != null ? ` and exits in Year ${k.timeline.exit}` : '',
          `. Total projected capitalization is ${usdWords(total)}, including `, { a: `${usdWords(f.sources?.equity)} of equity` }, '.',
        ])
      : [{ text: 'The proforma is not priced yet. Figures below show dashes until underwriting completes.' }];

  const sourceParts = [f?.sources?.senior_debt_peak, f?.sources?.equity];
  const totalSources = sumKnown(...sourceParts);
  const displaySources = additiveRows(sourceParts, total);
  const sources = [
    ...['Senior loan', 'LP & sponsor equity'].map((name, i) =>
      [name, usd(displaySources?.dollars[i] ?? sourceParts[i]), displaySources ? `${displaySources.shares[i]}%` : share(sourceParts[i])]),
    ['Total sources', usd(totalSources), displaySources ? '100%' : share(totalSources)],
  ];
  const softAndReserves = sumKnown(k.softFees, k.reserves, k.otherUses);
  const useParts = [f?.uses?.land, sumKnown(f?.uses?.building, f?.uses?.sitework), softAndReserves];
  const displayUses = additiveRows(useParts, total);
  const uses = [
    ...['Land', 'Construction', 'Soft costs, fees & reserves'].map((name, i) =>
      [name, usd(displayUses?.dollars[i] ?? useParts[i]), displayUses ? `${displayUses.shares[i]}%` : share(useParts[i])]),
    ['Total budget', usd(total), f ? '100%' : '—'],
  ];
  const t = k.timeline;
  const steps = [
    { n: '01', title: 'Entitle', when: 'Before closing', detail: k.zoning ? `Site plan approvals under ${k.zoning}` : 'Site plan approvals' },
    { n: '02', title: 'Build', when: t.build ? (t.build[0] === t.build[1] ? `Year ${t.build[0]}` : `Years ${t.build[0]} – ${t.build[1]}`) : 'Construction',
      detail: units != null ? `Deliver ${plural(units, k.noun)}` : 'Deliver the building' },
    { n: '03', title: 'Lease', when: t.firstIncome != null ? `From Year ${t.firstIncome}` : 'Lease-up',
      detail: f?.revenue?.stabilized_noi != null ? `Lease to ${usdM(f.revenue.stabilized_noi)} stabilized NOI` : 'Lease to stabilized NOI' },
    { n: '04', title: 'Exit', when: yearLabel(t.exit),
      detail: k.exitPu != null ? `Sale at ${usdK(k.exitPu)} a unit${k.baseCap != null ? `, ${pct(k.baseCap, 2)} cap` : ''}` : 'Sale at the projected exit value' },
  ];
  const asset: Array<[string, string]> = [
    ['Units', units != null ? num(units) : '—'],
    ['Land', k.acres != null ? `${k.acres.toFixed(2)} acres` : '—'],
    ['Zoning', k.zoning ?? '—'],
    ['Status', 'Ground-up development'],
  ];
  const mixLine = k.byType.length ? cap(inventoryWords(k.byType, k.noun)) : null;
  const summary = [
    cap(product) + (k.stories != null ? `, ${k.stories} ${k.stories === 1 ? 'story' : 'stories'}` : ''),
    mixLine,
    k.gsf != null ? `${num(k.gsf)} gross square feet` : null,
    k.stalls != null ? `${plural(k.stalls, 'drawn stall')}; ${accessEvidence(input)[0] ?? 'Not verified'}` : null,
    f?.unit_program?.n_comps != null ? `Rents from ${plural(f.unit_program.n_comps, 'nearby comp')}` : null,
  ].filter((x): x is string => !!x).slice(0, 4);
  const ret: Array<[string, string]> = [
    ['All-in basis', k.allInPu != null ? `${usd(k.allInPu)} / unit` : '—'],
    ['Stabilized NOI', usd(f?.revenue?.stabilized_noi)],
    ['Yield on cost', pct(f?.yield_and_coverage?.stabilized_yield_on_cost, 2)],
    ['Deal IRR, before promote', pct(f?.returns?.irr_annual, 1)],
    ['Deal multiple', mult(f?.returns?.equity_multiple)],
    ['Projected LP net IRR', pct(lp?.irr_annual, 1)],
    ['Projected LP net multiple', mult(lp?.equity_multiple)],
  ];

  const p: OmPrim[] = [
    headline(M, 0.18, 8.84, 0.77, 48, 'Investment overview'),
    text(M, 1.09, 8.58, 1.15, narrative, 15.5, { leading: 1.3, align: 'justify' }),
    rect(M, 2.42, 8.58, 0.03, OM_INK),
    sectionLabel(M, 2.65, 3, 'Sources'),
    table({ x: 0.45, y: 3.0, w: 4.15, colW: [2.12, 1.39, 0.64], rowH: 0.4, size: 13, body: sources, accentCells: [[2, 1]] }),
    sectionLabel(4.87, 2.65, 3, 'Uses'),
    table({ x: 4.88, y: 3.0, w: 4.15, colW: [2.12, 1.39, 0.64], rowH: 0.4, size: 13, body: uses, accentCells: [[3, 1]] }),
    rect(M, 4.82, 8.58, 0.03, OM_INK),
    sectionLabel(M, 5.05, 4, 'Business plan'),
  ];
  steps.forEach((s, i) => p.push(...timelineStep(M + i * 2.147, 5.56, 2.147, s)));
  p.push(footnote(M, 7.01, 8.58, accessEvidence(input).slice(1).join(' ') || 'All financials are preliminary and subject to change.'));

  // right rail
  const rx = 9.61, rw = 3.34;
  p.push(rect(9.33, 0.11, 3.89, 7.28, OM_INK));
  p.push(text(rx, 0.36, rw, 0.36, 'THE ASSET', 19, { face: 'display', bold: true, color: OM_WHITE }));
  asset.forEach(([a, b], i) => p.push(...railRow(rx, 0.75 + i * 0.32, rw, a, b, 13)));
  p.push(text(rx, 2.3, rw, 0.4, 'DEVELOPMENT SUMMARY', 19, { face: 'display', bold: true, color: OM_WHITE }));
  p.push(text(rx, 2.78, rw, 1.55, summary.map(x => ({ text: x, br: true })), 12, { color: OM_WHITE, bullet: true, leading: 1.3 }));
  p.push(text(rx, 4.61, rw, 0.36, 'THE RETURN', 19, { face: 'display', bold: true, color: OM_WHITE }));
  ret.forEach(([a, b], i) => p.push(...railRow(rx, 4.99 + i * 0.32, rw, a, b, i >= 5 ? 12.5 : 13, i >= 5)));

  return {
    kind: 'overview',
    title: 'Investment overview',
    narrative: runsText(narrative),
    tables: [
      { head: ['Sources', 'Amount', 'Share'], body: sources },
      { head: ['Uses', 'Amount', 'Share'], body: uses },
    ],
    steps,
    rails: [
      { title: 'The asset', rows: asset },
      { title: 'Development summary', rows: [], bullets: summary },
      { title: 'The return', rows: ret },
    ],
    note: 'All financials are preliminary and subject to change.',
    prims: p,
  };
}

// ── 3. Development pricing ──────────────────────────────────────────────────

function pricingSlide(k: Facts): OmSlide {
  const { f } = k;
  const total = f?.uses?.total_uses ?? null;
  const sale = f?.revenue?.sale_value ?? null;
  const ratio = total != null && sale ? total / sale : null;
  const statement = f
    ? ratio != null
      ? `The proposed ${usdWords(total)} all-in cost is approximately ${pct(ratio, 0)} of the ${usdWords(sale)} projected exit value.`
      : `The proposed all-in cost is ${usdWords(total)}${k.allInPu != null ? `, ${usdK(k.allInPu)} a unit` : ''}. An exit value is not yet projected.`
    : 'Basis figures appear once the proforma is priced.';
  const cols = [
    { label: 'Land', value: usdK(k.landPu), caption: 'a unit, land basis in the budget' },
    { label: 'All-in', value: usdK(k.allInPu), caption: 'a unit, total development cost' },
    { label: 'Exit', value: usdK(k.exitPu), caption: `a unit, projected ${yearLabel(k.timeline.exit)} sale${k.baseCap != null ? ` at a ${pct(k.baseCap, 2)} cap` : ''}` },
  ];
  const yoc = f?.yield_and_coverage?.stabilized_yield_on_cost;
  const vtc = f?.yield_and_coverage?.value_to_cost;
  const para: OmRun[] = f
    ? prose([
        `Stabilized net operating income of ${usdWords(f.revenue?.stabilized_noi)} is a `,
        { b: `${pct(yoc, 2)} yield on cost` },
        k.baseCap != null ? `, against a ${pct(k.baseCap, 2)} exit cap` : '',
        vtc != null ? `: value to cost of ${mult(vtc)}.` : '.',
      ])
    : [{ text: 'Yield on cost and value to cost appear once the proforma is priced.' }];
  const note = 'Ground-up development basis, not an acquisition price. All financials are preliminary.';
  const xs = [0.67, 5.06, 9.44];
  // the reference sets "$51K" at 84 pt; a longer figure steps down so it stays on one line beside its arrow
  const figSize = Math.min(84, Math.floor((3.3 * 72) / (0.6 * Math.max(4, ...cols.map(c => c.value.length)))));
  const p: OmPrim[] = [
    text(0.67, 0.44, 8, 0.25, 'DEVELOPMENT PRICING', 12, { bold: true, color: OM_ACCENT, track: 1 }),
    text(0.67, 0.79, 12.0, 1.1, statement, 30, { face: 'display', bold: true, leading: 1.15 }),
    rect(0.67, 2.11, 12.0, 0.025, OM_INK),
  ];
  cols.forEach((c, i) => {
    const x = xs[i]!;
    const ink = i === 2 ? OM_ACCENT : OM_INK;
    p.push(text(x, 2.52, 3.32, 0.3, c.label, 15, { bold: true, color: i === 2 ? OM_ACCENT : OM_MUTED_TEXT }));
    p.push(text(x, 2.8, 3.45, 1.37, c.value, figSize, { face: 'display', bold: true, color: ink, leading: 1.1, valign: 'middle' }));
    p.push(text(x, 4.2, 3.32, 0.6, c.caption, 15, { color: OM_MUTED_TEXT, leading: 1.25 }));
    if (i < 2) p.push(text(x + 3.47, 2.95, 0.7, 0.9, '→', 48, { face: 'display', color: OM_MUTED, align: 'center' }));
  });
  p.push(rect(0.67, 5.05, 12.0, 0.012, OM_GRID));
  p.push(text(0.67, 5.46, 12.0, 1.04, para, 18, { leading: 1.35 }));
  p.push(rect(0.67, 6.87, 12.0, 0.012, OM_GRID));
  p.push(text(0.67, 6.96, 9.2, 0.3, note, 12, { color: OM_MUTED_TEXT }));
  p.push(firmLine());
  return {
    kind: 'pricing_band',
    title: 'Development pricing',
    narrative: `${statement} ${runsText(para)}`,
    callouts: cols.map(c => ({ label: c.label, value: c.value })),
    bullets: cols.map(c => c.caption),
    note,
    prims: p,
  };
}

// ── 4. Location ─────────────────────────────────────────────────────────────

const STAT_LABEL: Record<string, { label: string; digits: number }> = {
  stabilized_occupancy: { label: 'Metro stabilized occupancy', digits: 1 },
  rent_growth_yoy: { label: 'Metro rent growth, past year', digits: 1 },
  cap_rate_avg: { label: 'Metro average cap rate', digits: 1 },
  vacancy: { label: 'Metro vacancy', digits: 1 },
};

function marketTiles(k: Facts): Array<{ value: string; label: string }> {
  const out: Array<{ value: string; label: string }> = [];
  for (const s of k.src?.market ?? []) {
    const known = STAT_LABEL[s.stat];
    if (!known || !Number.isFinite(s.value)) continue;
    out.push({ value: pct(s.value, known.digits), label: known.label });
  }
  return out;
}

function sourceLine(k: Facts, extra: string[] = []): string {
  const names = [...new Set([
    ...(k.src?.market ?? []).map(s => s.source?.trim()),
    ...(k.src?.market_rent ?? []).map(s => s.source?.trim()),
  ].filter((x): x is string => !!x))].slice(0, 2);
  return [names.length ? `Source: ${names.join('; ')}.` : null, ...extra].filter(Boolean).join(' ');
}

function locationSlide(k: Facts): OmSlide {
  const { input, units } = k;
  const parcel = k.src?.parcel ?? null;
  const market = input.marketLabel?.trim() || null;
  const narrative = [
    `The site is at ${k.address}${market ? ` in ${market}` : ''}`,
    k.acres != null ? `, on ${k.acres.toFixed(2)} acres` : '',
    k.zoning ? ` zoned ${k.zoning}` : '',
    '.',
  ].join('');
  const facts: Array<[string, string]> = ([
    ['Address', k.address],
    ['Market', market],
    ['Zoning', k.zoning],
    ['Land area', k.acres != null ? `${k.acres.toFixed(2)} acres` : null],
    ['County', parcel?.county ? (/county$/i.test(parcel.county) ? parcel.county : `${cap(parcel.county.toLowerCase())} County`) : null],
    ['Last recorded sale', parcel?.saleprice && parcel.saleprice > 0
      ? `${usd(parcel.saleprice)}${parcel.saledate ? `, ${String(parcel.saledate).slice(0, 4)}` : ''}` : null],
    ['County appraisal', parcel?.parval && parcel.parval > 0 ? usd(parcel.parval) : null],
  ] as Array<[string, string | null]>).filter((r): r is [string, string] => !!r[1]).slice(0, 6);
  const radius = k.src?.comp_radius_mi;
  const tiles = [
    ...(k.comps.length ? [{ value: num(compCount(k) ?? k.comps.length), label: radius ? `Rent comps within ${num(radius)} miles` : 'Rent comps near the site' }] : []),
    ...marketTiles(k),
    ...(k.density != null ? [{ value: num(k.density, 1), label: 'Units per acre' }] : []),
    ...(units != null ? [{ value: num(units), label: 'Apartments proposed' }] : []),
    ...(k.acres != null ? [{ value: k.acres.toFixed(2), label: 'Acres' }] : []),
  ].slice(0, 3);
  const note = sourceLine(k, [k.pics.locator ? 'Rings at 2 and 5 miles from the site. Basemap: Esri.' : '']);
  const p: OmPrim[] = [
    headline(M, 0.31, 5.95, 0.92, 58, 'Location'),
    text(M, 1.32, 5.95, 0.9, narrative, 15, { bold: true, leading: 1.3 }),
    sectionLabel(M, 2.27, 5, 'Site and market'),
    table({ x: 0.45, y: 2.73, w: 5.77, colW: [2.31, 3.46], rowH: 0.42, size: 14, body: facts, leftCols: [0] }),
  ];
  const tones: TileTone[] = ['dark', 'dark', 'wash'];
  tiles.forEach((t, i) => p.push(...tile(M + i * 1.975, 5.39, 1.83, 1.09, tones[i]!, t.value, t.label, 30, 10.5)));
  if (note) p.push(footnote(M, 6.64, 5.8, note));
  p.push(...slot(6.67, 0, W - 6.67, H, firstPic(k.pics.locator, k.pics.today, k.pics.cover), 'Locator map'));
  return {
    kind: 'location',
    title: 'Location',
    narrative,
    rows: facts,
    callouts: tiles.map(t => ({ label: t.label, value: t.value })),
    ...(note ? { note } : {}),
    includeStill: true,
    prims: p,
  };
}

// ── 5. Property overview ────────────────────────────────────────────────────

function propertySlide(k: Facts): OmSlide {
  const { units, product, f } = k;
  const narrative = `The plan is a ${units != null ? `${units}-unit ` : ''}${product}`
    + (k.acres != null ? ` on ${k.acres.toFixed(2)} acres` : '')
    + (k.zoning ? ` under ${k.zoning} zoning` : '')
    + (f?.unit_program?.n_comps != null ? `. Projected rents are supported by ${plural(f.unit_program.n_comps, 'nearby comp')}.` : '.');
  const rows = ([
    ['Units', units != null ? num(units) : null],
    ['Product', cap(product)],
    ['Land, acres', k.acres != null ? k.acres.toFixed(2) : null],
    ['Density, units per acre', k.density != null ? num(k.density, 1) : null],
    ['Buildings', k.buildings != null ? num(k.buildings) : null],
    ['Stories', k.stories != null ? num(k.stories) : null],
    ['Gross building area, sq ft', k.gsf != null ? num(k.gsf) : null],
    ['Avg unit sq ft', k.avgSf != null ? num(k.avgSf) : null],
    ['Drawn parking stalls', k.stalls != null
      ? `${num(k.stalls)}${units ? ` (${(k.stalls / units).toFixed(2)} per unit)` : ''}` : null],
    ['Zoning', k.zoning],
  ] as Array<[string, string | null]>).filter((r): r is [string, string] => !!r[1]).slice(0, 9);
  const tbl = table({ x: 0.45, y: 2.02, w: 7.71, colW: [4.2, 3.51], rowH: 0.39, size: 13, head: ['The plan', 'Proposed'], body: rows });
  const cardY = Math.max(5.2, 2.02 + tableHeight(tbl) + 0.2);
  const mix = k.byType.length ? `${cap(inventoryWords(k.byType, k.noun))}.` : '';
  const p: OmPrim[] = [
    headline(M, 0.23, 7.95, 0.7, 42, 'Property overview'),
    text(M, 1.0, 7.75, 0.9, narrative, 15, { bold: true, leading: 1.3 }),
    tbl,
    ...card(M, cardY, 3.79, 1.17, 'dark', 'Unit mix', mix || 'The unit mix follows the priced program.', 12, 11.5),
    ...card(4.38, cardY, 3.79, 1.17, 'wash', 'Product',
      `${cap(product)}${k.stories != null ? `, ${k.stories} ${k.stories === 1 ? 'story' : 'stories'}` : ''}${k.stalls != null ? `, ${plural(k.stalls, 'drawn parking stall')}` : ''}.`, 16, 13),
    ...slot(8.61, 0, W - 8.61, H, firstPic(k.pics.portrait, k.pics.cover), 'Aerial view of the plan'),
  ];
  return {
    kind: 'property',
    title: 'Property overview',
    narrative,
    rows,
    callouts: [
      { label: 'Units', value: units != null ? num(units) : '—' },
      { label: 'Product', value: cap(product) },
      { label: 'Zoning', value: k.zoning ?? '—' },
      { label: 'Acres', value: k.acres != null ? k.acres.toFixed(2) : '—' },
    ],
    includeStill: true,
    prims: p,
  };
}

// ── 6. Unit mix ─────────────────────────────────────────────────────────────

function unitMixSlide(k: Facts): OmSlide {
  const rows = k.byType;
  const total = rows.reduce((a, t) => a + (t.units ?? 0), 0);
  const lead = [...rows].sort((a, b) => (b.share ?? 0) - (a.share ?? 0))[0]!;
  const leadIdx = rows.indexOf(lead);
  const narrative = `The inventory includes ${inventoryWords(rows, k.noun)}. ${cap(typeWords(lead.label, 2, k.noun))} are ${pct(lead.share, 0)} of the program.`;
  const body = rows.map(t => [
    t.label, num(t.sf), num(t.units), pct(t.share, 0), usd(t.rent),
    t.rent != null && t.sf ? `$${(t.rent / t.sf).toFixed(2)}` : '—',
  ]);
  body.push([
    'Total', k.avgSf != null ? `${num(k.avgSf)} avg` : '—', total ? num(total) : '—', total ? '100%' : '—',
    k.avgRent != null ? `${usd(k.avgRent)} avg` : '—',
    k.avgRent != null && k.avgSf ? `$${(k.avgRent / k.avgSf).toFixed(2)}` : '—',
  ]);
  const tbl = table({
    x: 0.45, y: 2.83, w: 12.44, colW: [3.74, 1.74, 1.74, 1.74, 1.74, 1.74], rowH: 0.44, size: 15,
    head: ['Unit type', 'Sq ft', 'Units', 'Share', 'Rent / month', 'Rent / sq ft'], body, washRows: [leadIdx],
  });
  const p: OmPrim[] = [
    headline(M, 0.31, 12, 0.92, 58, 'Unit mix'),
    text(M, 1.32, 12.3, 0.62, narrative, 15, { bold: true, leading: 1.3 }),
  ];
  // the share bar: one segment per unit type, as wide as its share of the program
  const fills = ['D9D4C7', OM_INK, '716B63', OM_TILE_WASH, OM_ACCENT, OM_TABLE_HEAD];
  const barW = R - M;
  const shares = rows.map(t => Math.max(0, t.share ?? 0));
  const sum = shares.reduce((a, b) => a + b, 0) || 1;
  let bx = M;
  rows.forEach((t, i) => {
    const w = barW * (shares[i]! / sum);
    if (w <= 0) return;
    const fill = fills[i % fills.length]!;
    const dark = fill === OM_INK || fill === '716B63' || fill === OM_ACCENT || fill === OM_TABLE_HEAD;
    p.push(rect(bx, 2.07, w, 0.58, fill));
    if (w >= 1.25) {
      p.push(text(bx, 2.07, w, 0.58, `${t.label} ${pct(t.share, 0)}`, 13, { bold: true, color: dark ? OM_WHITE : OM_INK, align: 'center', valign: 'middle' }));
    }
    bx += w;
  });
  p.push(tbl);
  const cardY = Math.max(5.2, 2.83 + tableHeight(tbl) + 0.2);
  const cardH = Math.min(1.45, 7.1 - cardY);
  const leadHead = `${typeWords(lead.label, 2, k.noun)} are ${pct(lead.share, 0)} of the program`;
  const leadBody = [
    lead.sf != null ? `At ${num(lead.sf)} square feet` : null,
    lead.rent != null ? `underwritten at ${usd(lead.rent)} a month` : null,
  ].filter(Boolean).join(', ') + '.';
  const compHead = k.f?.unit_program?.n_comps != null ? `Rents from ${plural(k.f.unit_program.n_comps, 'nearby comp')}` : 'Rent basis';
  const compBody = rentBasisWords(k) ?? 'Rents follow the priced unit program for this parcel.';
  p.push(...card(M, cardY, 6.15, cardH, 'dark', leadHead, cap(leadBody)));
  p.push(...card(6.74, cardY, 6.15, cardH, 'dark', compHead, compBody));
  return {
    kind: 'unit_mix',
    title: 'Unit mix',
    narrative,
    callouts: rows.slice(0, 6).map(t => ({ label: t.label, value: pct(t.share, 0) })),
    bullets: rows.map(t => [
      t.units != null ? plural(t.units, 'unit') : null,
      t.sf != null ? `${num(t.sf)} sq ft` : null,
      t.rent != null ? `${usd(t.rent)} / month` : null,
    ].filter(Boolean).join(' · ')),
    tables: [{ head: ['Unit type', 'Sq ft', 'Units', 'Share', 'Rent / month', 'Rent / sq ft'], body }],
    prims: p,
  };
}

// ── 7. Site today and proposed ──────────────────────────────────────────────

function siteTodaySlide(k: Facts): OmSlide | null {
  const left = firstPic(k.pics.today, k.pics.plan);
  const right = firstPic(k.pics.street, k.pics.approach, k.pics.concept, k.pics.cover);
  if (!left && !right) return null;
  const { units } = k;
  const narrative = [
    k.acres != null ? `The ${k.acres.toFixed(2)}-acre site at ${k.address}` : `The site at ${k.address}`,
    k.zoning ? ` is zoned ${k.zoning}.` : ' is shown as it is today.',
    units != null ? ` The plan delivers ${plural(units, k.noun)}` : '',
    units != null && k.buildings != null ? ` in ${plural(k.buildings, 'building')}` : '',
    units != null && k.stalls != null ? ` with ${plural(k.stalls, 'drawn parking stall')}` : '',
    units != null ? '.' : '',
  ].join('');
  const tiles = ([
    [`${cap(k.noun)}s proposed`, units != null ? num(units) : null],
    ['Acres of land', k.acres != null ? k.acres.toFixed(2) : null],
    ['Units per acre', k.density != null ? num(k.density, 1) : null],
    ['Drawn parking stalls', k.stalls != null ? num(k.stalls) : null],
    ['Gross square feet', k.gsf != null ? num(k.gsf) : null],
    ['Stories', k.stories != null ? num(k.stories) : null],
    ['Zoning', k.zoning],
  ] as Array<[string, string | null]>).filter((r): r is [string, string] => !!r[1]).slice(0, 5);
  const leftIsToday = !!k.pics.today;
  const p: OmPrim[] = [
    headline(M, 0.27, 12.2, 0.62, 36, 'Site today and proposed', 'Site today'),
    text(M, 1.14, 12.3, 0.7, narrative, 13.5, { bold: true, leading: 1.3 }),
    ...slot(M, 1.98, 6.11, 2.78, left, 'The site today', leftIsToday ? 'cover' : 'contain'),
    ...slot(6.78, 1.98, 6.11, 2.78, right, 'The proposed plan'),
    text(M, 4.83, 6.11, 0.55, prose([
      { b: leftIsToday ? 'The site today. ' : 'The site plan. ' },
      leftIsToday ? 'Aerial imagery with the parcel outlined.' : 'The proposed layout, drawn to scale.',
    ]), 12, { leading: 1.3 }),
    text(6.78, 4.83, 6.11, 0.55, prose([
      { b: `${right?.caption ?? (k.pics.street || k.pics.approach ? 'Proposed, at eye level' : 'Proposed, from the air')}. ` },
      right?.ai ? 'An illustrative rendering of the current plan, not a photograph.' : 'A view of the massing model of the current plan, not a photograph.',
    ]), 12, { leading: 1.3 }),
  ];
  const n = Math.max(1, tiles.length);
  const tw = (R - M - 0.12 * (n - 1)) / n;
  tiles.forEach(([label, value], i) => {
    p.push(...tile(M + i * (tw + 0.12), 5.6, tw, 1.07, i === n - 1 ? 'wash' : 'white', value, label, 28, 12, 'left'));
  });
  const note = `${leftIsToday ? `Aerial imagery: ${k.pics.today?.credit ?? 'Esri World Imagery'}. ` : ''}Views of the proposed plan are preliminary.`;
  p.push(text(M, 7.02, 12.3, 0.3, note, 12, { color: OM_MUTED_TEXT }));
  return {
    kind: 'site_today',
    title: 'Site today and proposed',
    narrative,
    callouts: tiles.map(([label, value]) => ({ label, value })),
    note,
    includeStill: true,
    prims: p,
  };
}

// ── 8. Proposed design ──────────────────────────────────────────────────────

function designSlide(k: Facts): OmSlide | null {
  const seen = new Set<string>();
  const pics: Pic[] = [];
  for (const c of [...k.pics.views, k.pics.concept, k.pics.portrait, k.pics.street, k.pics.approach]) {
    if (!c?.src || seen.has(c.src)) continue;
    seen.add(c.src);
    pics.push(c);
  }
  if (pics.length < 2) return null;
  const shown = pics.slice(0, 4);
  const { units } = k;
  const hasRendering = shown.some(s => s.ai);
  const narrative = `${hasRendering ? 'Illustrative views of the current plan' : 'The massing model of the current plan'}, from ${shown.length === 4 ? 'four sides' : `${shown.length} views`}.`
    + (units != null ? ` It holds ${plural(units, k.noun)}${k.gsf != null ? ` in ${num(k.gsf)} gross square feet` : ''}.` : '');
  const p: OmPrim[] = [
    headline(M, 0.31, 12, 0.92, 58, 'Proposed design'),
    text(M, 1.32, 12.3, 0.62, narrative, 15, { bold: true, leading: 1.3 }),
  ];
  const grid: Array<[number, number]> = [[0.44, 2.04], [4.47, 2.04], [0.44, 4.77], [4.47, 4.77]];
  shown.forEach((pic, i) => {
    const [x, y] = grid[i]!;
    p.push(image(x, y, 3.89, 2.58, pic, 'cover'));
    if (pic.caption) {
      const w = Math.min(3.2, 0.5 + pic.caption.length * 0.085);
      p.push(rect(x + 3.89 - w, y + 2.58 - 0.34, w, 0.34, OM_INK));
      p.push(text(x + 3.89 - w, y + 2.58 - 0.34, w, 0.34, pic.caption, 12, { bold: true, color: OM_WHITE, align: 'center', valign: 'middle' }));
    }
  });
  // the dark panel: two figures and the caveat
  const px = 8.58, pw = 4.31;
  const stats: Array<{ figure: string; label: string; detail: string }> = [];
  if (units != null) {
    stats.push({ figure: num(units), label: `${cap(k.noun)}s in the plan`,
      detail: k.byType.length ? `${cap(inventoryWords(k.byType, k.noun))}.` : cap(k.product) });
  }
  if (k.gsf != null) {
    stats.push({ figure: num(k.gsf), label: 'Gross square feet',
      detail: [k.stories != null ? `${k.stories} ${k.stories === 1 ? 'story' : 'stories'}` : null,
        k.avgSf != null ? `${num(k.avgSf)} sq ft average ${k.noun}` : null].filter(Boolean).join(', ') || 'From the plan on the sheet.' });
  } else if (k.stalls != null) {
    stats.push({ figure: num(k.stalls), label: 'Drawn parking stalls', detail: units ? `${(k.stalls / units).toFixed(2)} per ${k.noun}.` : 'Drawn on the plan.' });
  }
  p.push(rect(px, 2.04, pw, 5.07, OM_INK));
  let y = 2.3;
  stats.slice(0, 2).forEach(s => {
    p.push(text(px + 0.25, y, pw - 0.5, 0.8, s.figure, 48, { face: 'display', bold: true, color: OM_GOLD, leading: 1.05 }));
    p.push(text(px + 0.25, y + 0.84, pw - 0.5, 0.28, s.label, 14, { bold: true, color: OM_WHITE }));
    p.push(text(px + 0.25, y + 1.14, pw - 0.5, 0.55, s.detail, 13, { color: OM_WHITE, leading: 1.3 }));
    p.push(rect(px + 0.25, y + 1.78, pw - 0.5, 0.012, OM_WHITE));
    y += 1.98;
  });
  p.push(text(px + 0.25, Math.min(y + 0.02, 6.2), pw - 0.5, 0.8, [
    { text: 'The pictures: ', color: OM_GOLD, bold: true },
    { text: hasRendering
      ? 'illustrative views, not photographs or final architecture.'
      : 'views of the massing model, not photographs or final architecture.' },
  ], 13, { color: OM_WHITE, leading: 1.3 }));
  return {
    kind: 'design',
    title: 'Proposed design',
    narrative,
    callouts: stats.map(s => ({ label: s.label, value: s.figure })),
    plates: shown.map(s => ({ label: s.caption ?? (s.ai ? 'Illustrative view' : 'Model view'), image: s.src })),
    includeStill: true,
    prims: p,
  };
}

// ── 9. The development plan ─────────────────────────────────────────────────

function developmentPlanSlide(k: Facts): OmSlide | null {
  const big = firstPic(k.pics.plan, k.pics.concept, k.pics.cover);
  if (!big) return null;
  const bigIsPlan = big === k.pics.plan;
  const side = firstPic(bigIsPlan ? k.pics.concept : null, k.pics.today, bigIsPlan ? k.pics.cover : null);
  const sideIsToday = !!side && side === k.pics.today;
  const { units } = k;
  const statement = [
    units != null ? `${plural(units, k.noun)}` : cap(k.product),
    k.acres != null ? ` on ${k.acres.toFixed(2)} acres` : '',
    k.buildings != null || k.stalls != null ? ': ' : '',
    [k.buildings != null ? plural(k.buildings, 'building') : null, k.stalls != null ? plural(k.stalls, 'drawn parking stall') : null].filter(Boolean).join(' and '),
    k.zoning ? `, under ${k.zoning} zoning` : '',
    '.',
  ].join('');
  const scope = [
    k.zoning ? `Advance site plan approvals under ${k.zoning}` : 'Advance site plan approvals',
    units != null ? `Deliver ${plural(units, k.noun)}${k.gsf != null ? `, ${num(k.gsf)} gross square feet` : ''}` : null,
    k.stalls != null ? `Build ${plural(k.stalls, 'drawn parking stall')} on site` : null,
  ].filter((x): x is string => !!x);
  const note = 'Preliminary site plan, not a survey or a stamped civil set. Scope is subject to verification.';
  const p: OmPrim[] = [
    text(0.61, 0.42, 8, 0.25, 'THE DEVELOPMENT PLAN', 12, { bold: true, color: OM_ACCENT, track: 1 }),
    text(0.61, 0.75, 12.11, 0.95, statement, 25, { face: 'display', bold: true, leading: 1.18 }),
    rect(0.61, 1.81, 12.11, 0.025, OM_INK),
    text(0.61, 2.11, 6, 0.22, bigIsPlan ? 'PROPOSED SITE PLAN' : 'PROPOSED CONCEPT', 11, { bold: true, color: OM_ACCENT }),
    ...slot(0.61, 2.42, 7.57, 4.17, big, 'Site plan', bigIsPlan ? 'contain' : 'cover'),
    text(8.51, 2.11, 4.21, 0.22, sideIsToday ? 'TODAY' : side?.ai ? 'PROPOSED RENDERING' : 'PROPOSED MASSING', 11, { bold: true, color: OM_ACCENT }),
    ...slot(8.51, 2.42, 4.21, 2.29, side, sideIsToday ? 'The site today' : 'Model view'),
    text(8.51, 4.78, 4.21, 0.5, sideIsToday ? 'The site as it is today, the parcel outlined. Aerial imagery.'
      : side?.ai ? 'An illustrative rendering of the current plan, from the air.'
        : 'The massing model of the current plan, from the air.', 12.5, { color: OM_MUTED_TEXT, leading: 1.3 }),
    text(8.51, 5.37, 4, 0.22, 'SCOPE', 11, { bold: true, color: OM_ACCENT }),
    text(8.51, 5.67, 4.21, 1.1, scope.map(x => ({ text: x, br: true })), 13, { bullet: true, leading: 1.3 }),
    rect(0.61, 6.87, 12.11, 0.012, OM_GRID),
    text(0.61, 6.96, 9.2, 0.3, note, 12, { color: OM_MUTED_TEXT }),
    firmLine(),
  ];
  return {
    kind: 'development_plan',
    title: 'The development plan',
    narrative: statement,
    bullets: scope,
    note,
    includePlan: true,
    prims: p,
  };
}

// ── 10. Rental market ───────────────────────────────────────────────────────

/** Unit-weighted asking rent across the comp set for one unit type. */
function compRent(comps: RentComp[], label: string): number | null {
  let sum = 0, n = 0;
  for (const c of comps) {
    for (const u of c.unit_rows ?? []) {
      if (humanizeUnitType(u.unit_type) !== label || u.rent_month == null) continue;
      const w = u.units && u.units > 0 ? u.units : 1;
      sum += u.rent_month * w;
      n += w;
    }
  }
  return n > 0 ? sum / n : null;
}

function rentalMarketSlide(k: Facts): OmSlide | null {
  const src = k.src;
  if (!k.f || !src || !(src.market.length || src.market_rent.length || src.comps.length)) return null;
  const all = src.comps;
  const place = marketShortName(k.input.marketLabel);
  const title = place ? `${place} rental market` : 'Rental market';
  const stat = (name: string): number | null => src.market.find(s => s.stat === name)?.value ?? null;
  const occ = stat('stabilized_occupancy'), growth = stat('rent_growth_yoy');
  const radius = src.comp_radius_mi;
  const narrative = [
    occ != null ? `Metro stabilized occupancy is ${pct(occ, 1)}` : null,
    growth != null ? `${occ != null ? 'and' : 'Metro'} rents moved ${growth >= 0 ? '+' : ''}${pct(growth, 1)} over the past year` : null,
  ].filter(Boolean).join(' ')
    + (occ != null || growth != null ? '. ' : '')
    + (all.length ? `The plan underwrites rents from ${plural(compCount(k) ?? all.length, 'property', 'properties')}${radius ? ` within ${num(radius)} miles` : ' near the site'}.` : 'Rents follow metro asking rents by unit type.');
  const occs = all.map(c => c.occupancy).filter((v): v is number => v != null);
  const tiles = [
    ...marketTiles(k),
    ...(all.length ? [{ value: num(compCount(k) ?? all.length), label: radius ? `Rent comps within ${num(radius)} miles` : 'Rent comps near the site' }] : []),
    ...(occs.length ? [{ value: pct(occs.reduce((a, b) => a + b, 0) / occs.length, 0), label: 'Average occupancy, comp set' }] : []),
    ...(k.avgRent != null ? [{ value: usd(k.avgRent), label: 'Average underwritten rent' }] : []),
  ].slice(0, 4);
  const metro = (label: string): number | null =>
    src.market_rent.find(r => humanizeUnitType(r.unit_type) === label)?.rent_month ?? null;
  const body = k.byType.slice(0, 5).map(t => [t.label, usd(t.rent), usd(compRent(all, t.label)), usd(metro(t.label))]);
  const lead = [...k.byType].sort((a, b) => (b.share ?? 0) - (a.share ?? 0))[0];
  const leadComp = lead ? compRent(all, lead.label) : null;
  const leadMetro = lead ? metro(lead.label) : null;
  const meaning = lead
    ? [
        `${cap(typeWords(lead.label, 2, k.noun))} are ${pct(lead.share, 0)} of the program, underwritten at ${usd(lead.rent)} a month`,
        leadComp != null ? `, against ${usd(leadComp)} across the comp set` : '',
        leadMetro != null ? ` and ${usd(leadMetro)} for the metro` : '',
        '.',
      ].join('')
    : 'Underwritten rents follow the comp set by unit type.';
  const p: OmPrim[] = [
    headline(M, 0.31, 12.4, 0.92, title.length > 26 ? 44 : 58, title),
    text(M, 1.32, 12.3, 0.62, narrative, 15, { bold: true, leading: 1.3 }),
  ];
  const tones: TileTone[] = ['dark', 'dark', 'dark', 'wash'];
  tiles.forEach((t, i) => p.push(...tile(M + i * 3.15, 2.07, 3.01, 1.59, i === tiles.length - 1 ? 'wash' : tones[i]!, t.value, t.label, 52, 13)));
  p.push(sectionLabel(M, 3.82, 6, 'Rent by unit type'));
  p.push(table({
    x: 0.45, y: 4.18, w: 6.08, colW: [1.88, 1.4, 1.4, 1.4], rowH: 0.42, size: 14,
    head: ['Unit type', 'The plan', 'Comp set', 'Metro'], body,
    washRows: lead ? [k.byType.indexOf(lead)] : [],
  }));
  p.push(sectionLabel(6.81, 3.82, 6, 'What it means for the plan'));
  p.push(rect(6.81, 4.18, 6.08, 2.54, OM_INK));
  p.push(text(7.06, 4.4, 5.58, 0.62, 'UNDERWRITTEN RENTS AGAINST THE COMP SET', 17, { face: 'display', bold: true, color: OM_WHITE, leading: 1.15 }));
  p.push(text(7.06, 5.08, 5.58, 0.9, meaning, 13, { color: OM_WHITE, leading: 1.3 }));
  const basis = rentBasisWords(k);
  if (basis) p.push(text(7.06, 6.0, 5.58, 0.62, basis, 12.7, { color: OM_GOLD, leading: 1.3 }));
  const note = sourceLine(k, ['Comp rents are unit-weighted asking rents.']);
  p.push(footnote(M, 6.88, 12.3, note));
  return {
    kind: 'rental_market',
    title,
    narrative,
    callouts: tiles.map(t => ({ label: t.label, value: t.value })),
    tables: [{ head: ['Unit type', 'The plan', 'Comp set', 'Metro'], body }],
    note,
    prims: p,
  };
}

// ── 11. Rent comparables ────────────────────────────────────────────────────

function rentCompsSlide(k: Facts): OmSlide | null {
  if (!k.f || !k.comps.length) return null;
  const cols = [...k.byType].sort((a, b) => (b.share ?? 0) - (a.share ?? 0)).slice(0, 2)
    .sort((a, b) => k.byType.indexOf(a) - k.byType.indexOf(b));
  const radius = k.src?.comp_radius_mi;
  const narrative = (rentBasisWords(k)
    ?? `Rent assumptions are based on ${plural(k.comps.length, 'property', 'properties')}${radius ? ` within ${num(radius)} miles of the site` : ' near the site'}.`)
    + ` The table lists the ${k.comps.length === 1 ? 'nearest' : `${k.comps.length} nearest`}.`;
  const rentOf = (c: RentComp, label: string): number | null =>
    c.unit_rows?.find(u => humanizeUnitType(u.unit_type) === label)?.rent_month ?? null;
  const hasMap = !!k.pics.compMap;
  const tx = hasMap ? 5.64 : M;
  const tw = R - tx;
  const valueX = [tx + tw - 3.45, tx + tw - 2.59, tx + tw - 1.73, tx + tw - 0.87];
  const heads = [...cols.map(c => c.label), 'Occ.', 'Built'];
  while (heads.length < 4) heads.unshift('');
  const p: OmPrim[] = [
    headline(M, 0.31, 12, 0.92, 58, 'Rent comparables', undefined, OM_ACCENT),
    text(M, 1.32, 12.3, 0.62, narrative, 15, { bold: true, leading: 1.3 }),
  ];
  if (hasMap) p.push(image(M, 2.04, 5.0, 5.0, k.pics.compMap!, 'cover'));
  p.push(rect(tx, 2.04, tw, 0.38, OM_TABLE_HEAD));
  p.push(text(tx + 0.62, 2.04, 3, 0.38, 'Property', 12.5, { bold: true, color: OM_WHITE, valign: 'middle' }));
  heads.forEach((h, i) => p.push(text(valueX[i]!, 2.04, 0.8, 0.38, h, 12.5, { bold: true, color: OM_WHITE, align: 'center', valign: 'middle' })));
  const row = (y: number, n: string | null, name: string, meta: string, vals: string[], subject = false) => {
    if (subject) p.push(rect(tx, y, tw, 0.69, OM_TILE_WASH));
    if (n) {
      p.push({ t: 'rect', x: tx + 0.14, y: y + 0.17, w: 0.34, h: 0.34, fill: OM_GOLD, ellipse: true });
      p.push(text(tx + 0.14, y + 0.17, 0.34, 0.34, n, 12, { bold: true, color: OM_INK, align: 'center', valign: 'middle' }));
    } else {
      p.push(rect(tx + 0.19, y + 0.22, 0.24, 0.24, OM_GOLD));
    }
    p.push(text(tx + 0.62, y + 0.1, valueX[0]! - tx - 0.7, 0.26, name, 13, { bold: true }));
    p.push(text(tx + 0.62, y + 0.37, valueX[0]! - tx - 0.7, 0.24, meta, 12, { color: subject ? OM_ACCENT : OM_INK }));
    vals.forEach((v, i) => p.push(text(valueX[i]!, y, 0.8, 0.69, v, 14, { bold: subject, align: 'center', valign: 'middle' })));
    p.push(hair(tx, y + 0.69, tw));
  };
  const pad = (vals: string[]): string[] => { const out = [...vals]; while (out.length < 4) out.unshift(''); return out; };
  row(2.42, null, 'Subject, underwritten', `Proposed${k.units != null ? ` | ${plural(k.units, 'unit')}` : ''}`,
    pad([...cols.map(c => usd(c.rent)), '—', 'New']), true);
  k.comps.forEach((c, i) => {
    const meta = [c.year_built ? String(c.year_built) : null, c.units ? plural(c.units, 'unit') : null,
      c.dist_mi != null ? `${c.dist_mi.toFixed(1)} mi` : null].filter(Boolean).join(' | ');
    row(3.13 + i * 0.7, String(i + 1), c.property, meta || (c.status ?? ''),
      pad([...cols.map(col => usd(rentOf(c, col.label))), pct(c.occupancy, 0), c.year_built ? String(c.year_built) : '—']));
  });
  const closing = cols.map(c => {
    const avg = compRent(k.comps, c.label);
    return avg != null && c.rent != null ? `${c.label} ${usd(c.rent)} vs. ${usd(avg)}` : null;
  }).filter(Boolean).join(' | ');
  if (closing) {
    p.push(text(tx, 3.13 + k.comps.length * 0.7 + 0.1, tw, 0.5, `Underwritten against the comp average: ${closing}.`, 12, { bold: true, leading: 1.3 }));
  }
  return {
    kind: 'rent_comps',
    title: 'Rent comparables',
    narrative,
    tables: [{
      head: ['Property', ...heads.filter(Boolean)],
      body: k.comps.map(c => [c.property, ...cols.map(col => usd(rentOf(c, col.label))), pct(c.occupancy, 0), c.year_built ? String(c.year_built) : '—']),
    }],
    ...(closing ? { note: `Underwritten against the comp average: ${closing}.` } : {}),
    prims: p,
  };
}

// ── 12. Basis against value ─────────────────────────────────────────────────

function basisSlide(k: Facts): OmSlide | null {
  const { f, units } = k;
  if (!f) return null;
  const finUnits = f.unit_program?.units ?? f.units ?? units;
  type Row = { group: string } | { label: string; meta: string; value: number; tone: 'accent' | 'ink' | 'grey'; bold?: boolean };
  const rows: Row[] = [];
  const inv: Row[] = [];
  if (k.landPu != null) inv.push({ label: 'Land basis', meta: 'In the budget', value: k.landPu, tone: 'accent', bold: true });
  if (k.hardPu != null) inv.push({ label: 'Construction cost', meta: 'Vertical, in the budget', value: k.hardPu, tone: 'accent', bold: true });
  if (k.allInPu != null) inv.push({ label: 'All-in basis', meta: 'Total development cost', value: k.allInPu, tone: 'accent', bold: true });
  if (inv.length) rows.push({ group: 'This investment' }, ...inv);
  const scen = [...(f.scenarios ?? [])].filter(s => s.value_per_unit != null || s.sale_value != null)
    .sort((a, b) => (b.exit_cap ?? 0) - (a.exit_cap ?? 0)).slice(0, 3);
  if (scen.length) {
    rows.push({ group: `Projected exit, ${yearLabel(k.timeline.exit)}` });
    for (const s of scen) {
      const v = s.value_per_unit ?? perUnit(finUnits, s.sale_value);
      if (v == null) continue;
      rows.push({ label: `${cap(s.case)} case`, meta: s.exit_cap != null ? `${pct(s.exit_cap, 2)} exit cap` : 'Projected sale', value: v, tone: 'ink' });
    }
  }
  const parcel = k.src?.parcel;
  const rec: Row[] = [];
  const sale = perUnit(finUnits, parcel?.saleprice && parcel.saleprice > 0 ? parcel.saleprice : null);
  if (sale != null) rec.push({ label: 'Last recorded sale of the parcel', meta: parcel?.saledate ? String(parcel.saledate).slice(0, 7) : 'Recorded', value: sale, tone: 'grey' });
  const appraisal = perUnit(finUnits, parcel?.parval && parcel.parval > 0 ? parcel.parval : null);
  if (appraisal != null) rec.push({ label: 'County appraisal of the parcel', meta: 'Per planned unit', value: appraisal, tone: 'grey' });
  if (rec.length) rows.push({ group: 'The parcel on record, per planned unit' }, ...rec);
  const values = rows.filter((r): r is Exclude<Row, { group: string }> => 'value' in r);
  if (!values.length) return null;
  const max = Math.max(...values.map(r => r.value));
  const vtc = f.yield_and_coverage?.value_to_cost;
  const narrative = `We build at ${usd(k.allInPu)} a unit all-in.`
    + (k.exitPu != null ? ` The ${yearLabel(k.timeline.exit)} exit at ${usd(k.exitPu)} a unit${k.baseCap != null ? `, a ${pct(k.baseCap, 2)} cap on projected NOI,` : ''}`
      + (vtc != null ? ` is ${mult(vtc)} cost.` : ' sits above the all-in basis.') : '');
  const p: OmPrim[] = [
    headline(M, 0.3, 12.4, 0.68, 40, 'Basis against value', 'Basis'),
    text(M, 1.1, 12.3, 0.62, narrative, 14.5, { bold: true, leading: 1.3 }),
    text(M, 1.92, 3, 0.2, 'MEASURE', 10, { bold: true }),
    text(3.95, 1.92, 2.2, 0.2, 'BASIS', 10, { bold: true }),
    text(6.35, 1.92, 3, 0.2, '$ PER UNIT', 10, { bold: true }),
    rect(M, 2.14, R - M, 0.02, OM_INK),
  ];
  const fill = { accent: OM_ACCENT, ink: OM_INK, grey: OM_MUTED };
  let y = 2.28;
  for (const r of rows) {
    if ('group' in r) {
      p.push(text(M, y + 0.04, 8, 0.2, r.group.toUpperCase(), 10, { bold: true, color: OM_ACCENT }));
      y += 0.3;
      continue;
    }
    const w = Math.max(0.12, 5.0 * (r.value / max));
    p.push(text(M, y + 0.03, 3.45, 0.26, r.label, 13, { bold: !!r.bold }));
    p.push(text(3.95, y + 0.04, 2.3, 0.24, r.meta, 12, { color: OM_MUTED_TEXT }));
    p.push(rect(6.35, y + 0.05, w, 0.21, fill[r.tone]));
    p.push(text(6.35 + w + 0.1, y + 0.02, 1.5, 0.27, usd(r.value), 13.5, { bold: true, color: r.tone === 'accent' ? OM_ACCENT : OM_INK }));
    p.push(hair(M, y + 0.345, R - M));
    y += 0.39;
  }
  const note = 'Per-unit figures divide by the units the proforma finances. Exit cases are projections, not appraisals. All financials are preliminary.';
  p.push(text(M, 7.01, 12.3, 0.3, note, 11, { color: OM_MUTED_TEXT }));
  return {
    kind: 'basis',
    title: 'Basis against value',
    narrative,
    rows: values.map(r => [r.label, usd(r.value)]),
    note,
    prims: p,
  };
}

// ── 13. Lease-up and operating forecast ─────────────────────────────────────

function leaseUpSlide(k: Facts): OmSlide | null {
  const { f } = k;
  if (!f) return null;
  const ops = f.operations;
  const years = [...(f.by_year ?? [])].sort((a, b) => a.year - b.year);
  // the sale year's revenue carries the proceeds: the chart is of operating income, so that year is left off
  const operating = years.filter((y, i) => (y.revenue ?? 0) > 0 && i < years.length - 1).slice(0, 5);
  const narrative = `Stabilized net operating income is projected at ${usdM(f.revenue?.stabilized_noi)}`
    + (ops?.noi_margin != null ? `, a ${pct(ops.noi_margin, 0)} margin` : '')
    + (k.leaseUp != null ? `. Lease-up is modeled over ${plural(k.leaseUp, 'month')} from delivery.` : '.');
  const p: OmPrim[] = [
    headline(M, 0.35, 12.4, 0.7, 42, 'Lease-up and operating forecast', 'Lease-up'),
    text(M, 1.12, 12.3, 0.4, narrative, 14, { bold: true, leading: 1.3 }),
    rect(M, 1.55, 6.08, 0.3, OM_TABLE_HEAD),
    text(M + 0.1, 1.55, 5.8, 0.3, 'Operating income by year', 12, { bold: true, color: OM_WHITE, valign: 'middle' }),
    rect(M, 6.38, 6.08, 0.02, OM_INK),
  ];
  if (operating.length) {
    const n = operating.length;
    const pitch = 5.76 / n;
    const bw = Math.min(1.11, pitch * 0.75);
    const x0 = M + (6.08 - pitch * n) / 2 + (pitch - bw) / 2;
    const max = Math.max(...operating.map(y => y.revenue ?? 0));
    operating.forEach((y, i) => {
      const h = Math.max(0.1, 3.75 * ((y.revenue ?? 0) / max));
      const x = x0 + i * pitch;
      const fill = i === 0 && n > 1 ? 'D9D4C7' : i === n - 1 && n > 2 ? OM_TILE_WASH : OM_INK;
      p.push(rect(x, 6.38 - h, bw, h, fill));
      p.push(text(x - 0.3, 6.38 - h - 0.42, bw + 0.6, 0.38, usdM(y.revenue), 20, { bold: true, align: 'center' }));
      p.push(text(x - 0.3, 6.47, bw + 0.6, 0.26, `Year ${y.year}`, 13, { bold: true, align: 'center' }));
    });
  } else {
    p.push(text(M, 3.8, 6.08, 0.4, 'Operating income by year appears with the priced cash flow.', 12, { color: OM_MUTED_TEXT, align: 'center' }));
  }
  // the table: the first two operating years and the last before the sale
  const pick = operating.length > 3 ? [operating[0]!, operating[1]!, operating[operating.length - 1]!] : operating;
  const k1 = (v: number | null | undefined): string =>
    v == null || !Number.isFinite(v) ? '—' : Math.abs(v) < 500 ? '–' : v < 0 ? `(${num(Math.abs(v) / 1000)})` : num(v / 1000);
  const body = pick.length
    ? [
        ['Operating income', ...pick.map(y => k1(y.revenue))],
        ['Development cost', ...pick.map(y => k1(y.costs))],
        ['Equity cash flow', ...pick.map(y => k1(y.equity_cash_flow))],
      ]
    : [['Operating income', '—'], ['Development cost', '—'], ['Equity cash flow', '—']];
  const cols = Math.max(1, pick.length);
  const cw = (6.08 - 2.6) / cols;
  p.push(table({
    x: 6.81, y: 1.56, w: 6.08, colW: [2.6, ...Array.from({ length: cols }, () => cw)], rowH: 0.42, size: 14,
    head: ['$ thousands', ...(pick.length ? pick.map(y => `Year ${y.year}`) : [''])], body,
  }));
  const reserveHead = k.reserves != null ? `The ${usdM(k.reserves)} reserve` : 'Reserves';
  const reserveBody = k.reserves != null
    ? `The budget carries ${[
        f.uses?.interest_reserve != null ? `${usdM(f.uses.interest_reserve)} of interest reserve` : null,
        f.uses?.operating_deficit != null ? `${usdM(f.uses.operating_deficit)} of operating deficit` : null,
      ].filter(Boolean).join(' and ')} through construction and lease-up.`
    : 'Interest and operating reserves appear with the priced budget.';
  p.push(...card(6.81, 3.45, 6.08, 1.53, 'dark', reserveHead, reserveBody, 17, 13));
  const paceBody = [
    k.leaseUp != null ? `Lease-up is modeled over ${plural(k.leaseUp, 'month')} from delivery` : 'Lease-up follows the priced absorption',
    k.units != null ? `, across ${plural(k.units, k.noun)}` : '',
    '. ',
    ops?.egi != null && ops.total_expenses != null
      ? `At stabilization, effective gross income of ${usdM(ops.egi)} carries ${usdM(ops.total_expenses)} of operating expenses.` : '',
  ].join('');
  p.push(...card(6.81, 5.1, 6.08, 1.63, 'wash', 'Leasing pace', paceBody, 17, 13));
  const note = `Projections only. ${operating.length ? `Year ${years[years.length - 1]!.year} is the sale year and is on the cash flow page.` : ''}`.trim();
  p.push(footnote(M, 6.88, 12.3, note));
  return {
    kind: 'lease_up',
    title: 'Lease-up',
    titleLine2: 'and operating forecast',
    narrative,
    callouts: [
      { label: 'Stabilized NOI', value: usdM(f.revenue?.stabilized_noi) },
      { label: 'Effective gross income', value: usdM(ops?.egi) },
      { label: 'Operating expenses', value: usdM(ops?.total_expenses) },
      { label: 'NOI margin', value: pct(ops?.noi_margin, 0) },
      { label: 'Lease-up', value: k.leaseUp != null ? `${k.leaseUp} mo` : '—' },
    ],
    note,
    prims: p,
  };
}

// ── 14. Capital budget ──────────────────────────────────────────────────────

interface BudgetRow { scope: string; basis: string; qty: string; rate: string; amount: number | null }

/** One budget line as the reader sees it: a percentage of a dollar base reads as such, not as "$0". */
function budgetRow(b: NonNullable<FinancialsResult['budget']>[number]): BudgetRow {
  const unit = (b.qty_unit ?? '').trim();
  if (unit.startsWith('$')) {
    const of = unit.replace(/^\$\s*/, '');
    return {
      scope: b.line, basis: b.rate != null ? `${pct(b.rate, b.rate < 0.1 ? 2 : 1)} of ${of}` : `Of ${of}`,
      qty: usdM(b.qty), rate: b.rate != null ? pct(b.rate, 2) : '—', amount: b.amount ?? null,
    };
  }
  const one = b.qty === 1;
  return {
    scope: b.line,
    basis: unit ? (one ? `Per ${unit}` : cap(unit)) : '—',
    qty: b.qty != null ? num(b.qty, Number.isInteger(b.qty) ? 0 : 1) : '—',
    rate: b.rate != null ? (b.rate < 1 && b.rate > 0 ? pct(b.rate, 2) : usd(b.rate)) : '—',
    amount: b.amount ?? null,
  };
}

function budgetSlide(k: Facts): OmSlide | null {
  const { f } = k;
  if (!f) return null;
  const total = f.uses?.total_uses ?? null;
  // the engine lists land among its lines; it leads the table from the uses, so it is not listed twice. A credit (the
  // garage DELUX's rate carries) is folded into the line it credits, so the table lists no negative cost.
  const lines = foldBudgetCredits(f.budget).lines.filter(b => !(f.uses?.land != null && /^land$/i.test(b.line.trim()))).map(budgetRow);
  const head = lines.slice(0, 8);
  const tail = lines.slice(8);
  const rows: BudgetRow[] = [];
  if (f.uses?.land != null) {
    rows.push({ scope: 'Land', basis: k.acres != null ? `${k.acres.toFixed(2)} acres` : 'Purchase', qty: k.units != null ? num(k.units) : '—',
      rate: k.landPu != null ? usd(k.landPu) : '—', amount: f.uses.land });
  }
  rows.push(...head);
  if (tail.length) {
    rows.push({ scope: `Other fees and permits (${tail.length} lines)`, basis: 'As scheduled', qty: '—', rate: '—',
      amount: sumKnown(...tail.map(t => t.amount)) });
  }
  const listed = sumKnown(...rows.map(r => r.amount)) ?? 0;
  const rest = total != null ? total - listed : null;
  if (rest != null && Math.abs(rest) > Math.max(1, (total ?? 0) * 0.0005)) {
    const isReserve = k.reserves != null && Math.abs(rest - k.reserves) <= Math.max(1, Math.abs(rest) * 0.02);
    const fromOps = f.uses?.interest_paid_from_operations;
    const isOps = rest < 0 && fromOps != null && Math.abs(-rest - fromOps) <= Math.max(1, fromOps * 0.02);
    rows.push(rest > 0
      ? { scope: isReserve ? 'Interest and operating reserve' : 'Reserves and other uses', basis: 'Through lease-up', qty: '—', rate: '—', amount: rest }
      // the schedule's lines can exceed the proforma total (interest the operations pay); say so, do not hide it
      : { scope: isOps ? 'Less: interest paid from operations' : 'Less: schedule lines outside the total', basis: 'Reconciles to the proforma', qty: '—', rate: '—', amount: rest });
  }
  const body = rows.map(r => [r.scope, r.basis, r.qty, r.rate, r.amount != null && r.amount < 0 ? `(${usd(-r.amount)})` : usd(r.amount)]);
  body.push(['Total development budget', '', k.units != null ? num(k.units) : '—', k.allInPu != null ? usd(k.allInPu) : '—', usd(total)]);
  const narrative = `The ${usdWords(total)} budget covers land, vertical construction, soft costs, fees and reserves for this ground-up development.`
    + (f.uses?.building != null && total ? ` Building and contingency are ${pct(f.uses.building / total, 0)} of the budget.` : '');
  const tbl = table({
    x: 4.06, y: 1.76, w: 8.83, colW: [3.0, 2.2, 1.0, 1.13, 1.5], rowH: 0.31, size: 10.3,
    head: ['Scope', 'Basis', 'Quantity', 'Rate', 'Amount'], body, leftCols: [0, 1], washRows: [body.length - 1],
  });
  const tiles = [
    { tone: 'dark' as TileTone, value: usdTile(f.uses?.building), label: `Building and contingency${k.hardPu != null ? `, ${usdK(k.hardPu)} a unit` : ''}` },
    { tone: 'dark' as TileTone, value: usdTile(k.softFees), label: 'Soft costs, fees and financing' },
    { tone: 'wash' as TileTone, value: f.uses?.land != null && total ? pct(f.uses.land / total, 0) : '—', label: 'Of the budget is land' },
  ];
  const tileY = Math.max(5.6, 1.76 + tableHeight(tbl) + 0.14);
  const p: OmPrim[] = [
    ...slot(0, 0, 3.61, H, firstPic(k.pics.strip, k.pics.portrait, k.pics.cover), 'Model view'),
    headline(4.06, 0.19, 8.83, 0.58, 34.67, 'Capital budget', 'Capital'),
    text(4.06, 0.82, 8.83, 0.85, narrative, 13.74, { bold: true, leading: 1.3 }),
    tbl,
  ];
  tiles.forEach((t, i) => p.push(...tile(4.06 + i * 2.99, tileY, 2.85, 0.89, t.tone, t.value, t.label, 21.7, 11.5, 'left')));
  const note = 'Reserves cover interest and operating deficit through lease-up. All figures are preliminary.';
  p.push(text(4.06, Math.min(7.1, tileY + 0.99), 8.83, 0.3, note, 11.9, { color: OM_INK }));
  return {
    kind: 'budget',
    title: 'Capital',
    titleLine2: 'budget',
    narrative,
    tables: [{ head: ['Scope', 'Basis', 'Quantity', 'Rate', 'Amount'], body }],
    callouts: tiles.map(t => ({ label: t.label, value: t.value })),
    note,
    includeStill: true,
    prims: p,
  };
}

// ── 15. Sources & uses ──────────────────────────────────────────────────────

function sourcesUsesSlide(k: Facts): OmSlide {
  const { f } = k;
  const lp = f?.waterfall?.lp;
  const finUnits = f?.unit_program?.units ?? f?.units ?? k.units;
  const total = f?.uses?.total_uses ?? null;
  const pu = (v: number | null | undefined): string => usd(perUnit(finUnits, v));
  const psf = (v: number | null | undefined): string => (v != null && k.gsf ? `$${(v / k.gsf).toFixed(2)}` : '—');
  const fees = sumKnown(f?.uses?.city_fees, f?.uses?.developer_fee, f?.uses?.financing_fee);
  const line = (label: string, v: number | null | undefined): string[] => [label, usdM(v), pu(v), psf(v)];
  const uses = [
    line('Land', f?.uses?.land),
    line('Building and contingency', f?.uses?.building),
    ...(f?.uses?.sitework != null ? [line('Separate site construction', f.uses.sitework)] : []),
    line('Soft costs & design', f?.uses?.soft_costs),
    line('Fees: city, developer, financing', fees),
    line('Interest & operating reserve', k.reserves),
    ...(k.otherUses != null ? [line('Site work & other', k.otherUses)] : []),
    line('Total uses', total),
  ];
  const debtShare = f?.sources?.debt_share_of_cost;
  const sources = [
    line(`Senior loan${debtShare != null ? `, ${pct(debtShare, 0)} of cost` : ''}`, f?.sources?.senior_debt_peak),
    line('LP & sponsor equity', f?.sources?.equity),
    line('Total sources', sumKnown(f?.sources?.equity, f?.sources?.senior_debt_peak) ?? total),
  ];
  const narrative = f
    ? `The proposed capitalization includes ${usdWords(f.sources?.senior_debt_peak)} of senior financing and ${usdWords(f.sources?.equity)} of equity.`
      + (k.reserves != null ? ` The budget includes ${usdWords(k.reserves)} for operating and interest reserves.` : '')
      + ' Financing terms are underwriting assumptions.'
    : 'Sources and uses appear when the proforma is priced.';
  const overview = ([
    ['Instrument', 'LP equity'],
    ['Commitment', usdM(f?.sources?.equity)],
    ['Senior', f?.sources?.senior_debt_peak != null ? `${usdM(f.sources.senior_debt_peak)}${debtShare != null ? `, ${pct(debtShare, 0)} of cost` : ''}` : '—'],
    ['Rate', f?.sources?.all_in_rate != null ? `${pct(f.sources.all_in_rate, 2)} all-in` : '—'],
    ['Reserve', k.reserves != null ? `${usdM(k.reserves)} in the budget` : '—'],
    ['Lease-up', k.leaseUp != null ? plural(k.leaseUp, 'month') : '—'],
    ['Hold', k.holdYears != null ? plural(k.holdYears, 'year') : '—'],
    ['GP promote', usdM(f?.waterfall?.gp_promote)],
    ['LP net', lp ? `${pct(lp.irr_annual, 1)} IRR | ${mult(lp.equity_multiple)}` : '—'],
  ] as Array<[string, string]>);
  const head = ['Amount', 'Per unit', 'Per SF'];
  const suRowH = uses.length > 6 ? 0.38 : 0.42;
  const p: OmPrim[] = [
    headline(M, 0.35, 12.4, 0.7, 42, 'Sources & uses', 'Sources'),
    text(M, 1.12, 12.3, 0.62, narrative, 14, { bold: true, leading: 1.3 }),
    table({ x: 0.45, y: 1.83, w: 7.91, colW: [3.96, 1.42, 1.34, 1.19], rowH: suRowH, size: 14, head: ['Uses', ...head], body: uses, boldRows: [uses.length - 1] }),
    table({ x: 0.45, y: Math.max(5.06, 1.83 + (uses.length + 1) * suRowH + 0.19), w: 7.91, colW: [3.96, 1.42, 1.34, 1.19], rowH: suRowH, size: 14, head: ['Sources', ...head], body: sources, washRows: [1], boldRows: [2] }),
    rect(8.58, 1.82, 4.31, 4.92, OM_INK),
    text(8.83, 2.05, 3.8, 0.36, 'OVERVIEW', 18, { face: 'display', bold: true, color: OM_WHITE }),
  ];
  overview.forEach(([a, b], i) => {
    const last = i === overview.length - 1;
    const y = 2.58 + i * 0.455;
    const color = last ? OM_GOLD : OM_WHITE;
    p.push(text(8.83, y, 2.2, 0.3, a, 13, { bold: true, color }));
    p.push(text(9.9, y, 2.74, 0.3, b, 13, { color, align: 'right' }));
  });
  const note = 'Returns in this deck are deal-level, before promote, unless labeled LP net. All financials are preliminary and subject to change.';
  p.push(footnote(M, 6.88, 12.3, note));
  return {
    kind: 'sources_uses',
    title: 'Sources',
    titleLine2: '& uses',
    narrative,
    tables: [
      { head: ['Uses', ...head], body: uses },
      { head: ['Sources', ...head], body: sources },
    ],
    rows: overview,
    note,
    prims: p,
  };
}

// ── 16. Cash flow ───────────────────────────────────────────────────────────

function cashflowSlide(k: Facts): OmSlide | null {
  const { f } = k;
  const years = [...(f?.by_year ?? [])].sort((a, b) => a.year - b.year).slice(0, 12);
  if (!f || !years.length) return null;
  const n = years.length;
  const k1 = (v: number | null | undefined): string =>
    v == null || !Number.isFinite(v) ? '—' : Math.abs(v) < 500 ? '–' : v < 0 ? `(${num(Math.abs(v) / 1000)})` : num(v / 1000);
  const total = (pick: (y: (typeof years)[number]) => number | undefined): number | null => sumKnown(...years.map(pick));
  let run = 0;
  const cumulative = years.map(y => { run += y.equity_cash_flow ?? 0; return run; });
  const body = [
    ['Development cost', ...years.map(y => k1(y.costs != null ? -y.costs : null)), k1(total(y => (y.costs != null ? -y.costs : undefined)))],
    ['Operating income and sale proceeds', ...years.map(y => k1(y.revenue)), k1(total(y => y.revenue))],
    ['Equity cash flow', ...years.map(y => k1(y.equity_cash_flow)), k1(total(y => y.equity_cash_flow))],
    ['Cumulative equity cash flow', ...cumulative.map(k1), ''],
  ];
  const labelW = 3.1, totalW = 1.2;
  const cw = (12.47 - labelW - totalW) / n;
  const size = n > 9 ? 10.5 : 12;
  const tbl = table({
    x: 0.43, y: 0.82, w: 12.47, colW: [labelW, ...Array.from({ length: n }, () => cw), totalW], rowH: 0.36, size,
    head: ['$ thousands', ...years.map(y => `Year ${y.year}`), 'Total'], body, boldRows: [2],
  });
  const lp = f.waterfall?.lp;
  const narrative = `${plural(n, 'year')} of project cash flow`
    + (k.holdYears != null ? `: construction, lease-up and a ${k.holdYears}-year hold` : '')
    + `. ${yearLabel(k.timeline.exit)} carries the sale.`;
  const p: OmPrim[] = [
    headline(0.43, 0.14, 12.4, 0.48, 28, 'Project cash flow forecast', 'Project'),
    tbl,
  ];
  // equity cash flow by year, drawn under its own column
  const top = 0.82 + tableHeight(tbl) + 0.62;
  const bottom = 6.05;
  const flows = years.map(y => y.equity_cash_flow ?? 0);
  const pos = Math.max(0, ...flows), neg = Math.max(0, ...flows.map(v => -v));
  const span = pos + neg || 1;
  const scale = (bottom - top - 0.6) / span;
  const zero = top + 0.3 + pos * scale;
  p.push(text(0.43, top - 0.42, 6, 0.24, 'EQUITY CASH FLOW BY YEAR', 11, { bold: true, color: OM_ACCENT }));
  p.push(rect(0.43 + labelW, zero, 12.47 - labelW - totalW, 0.015, OM_INK));
  flows.forEach((v, i) => {
    const x = 0.43 + labelW + i * cw + cw * 0.18;
    const w = cw * 0.64;
    const h = Math.max(0.03, Math.abs(v) * scale);
    if (Math.abs(v) >= 500) {
      p.push(rect(x, v >= 0 ? zero - h : zero, w, h, v >= 0 ? OM_INK : OM_ACCENT));
      p.push(text(x - cw * 0.18, v >= 0 ? zero - h - 0.27 : zero + h + 0.04, cw, 0.24, usdM(v, 1), n > 9 ? 9.5 : 11, { bold: true, align: 'center' }));
    }
  });
  p.push(text(0.43, zero - 0.34, labelW - 0.2, 0.7, [
    { text: 'Distributions', br: true, color: OM_INK, bold: true },
    { text: 'Contributions', color: OM_ACCENT, bold: true },
  ], 11, { leading: 2.4 }));
  // the result line
  const result: Array<[string, string]> = [
    ['Profit', usdM(f.returns?.profit)],
    ['Deal IRR', pct(f.returns?.irr_annual, 1)],
    ['Deal multiple', mult(f.returns?.equity_multiple)],
    ['LP net IRR', pct(lp?.irr_annual, 1)],
    ['LP net multiple', mult(lp?.equity_multiple)],
  ];
  p.push(rect(0.43, 6.22, 12.47, 0.52, OM_INK));
  const rw = 12.47 / result.length;
  result.forEach(([a, b], i) => {
    const gold = i >= 3;
    p.push(text(0.43 + i * rw + 0.2, 6.22, rw - 0.3, 0.52, [
      { text: `${a}  `, color: gold ? OM_GOLD : OM_WHITE },
      { text: b, bold: true, color: gold ? OM_GOLD : OM_WHITE },
    ], 13, { valign: 'middle' }));
  });
  const note = 'Sponsor projections, not a guarantee. Deal figures are before promote; LP net is after it. All financials are preliminary.';
  p.push(footnote(0.43, 6.9, 12.4, note));
  return {
    kind: 'cashflow',
    title: 'Project cash flow',
    titleLine2: 'forecast',
    narrative,
    tables: [{ head: ['$ thousands', ...years.map(y => `Year ${y.year}`), 'Total'], body }],
    rows: result,
    note,
    prims: p,
  };
}

// ── 17. Projected returns & exit ────────────────────────────────────────────

function returnsSlide(k: Facts): OmSlide {
  const { f } = k;
  const lp = f?.waterfall?.lp;
  const total = f?.uses?.total_uses ?? null;
  const tiles = [
    { label: 'Exit-year NOI', value: usdTile(f?.revenue?.exit_noi) },
    { label: k.baseCap != null ? `Exit value at ${pct(k.baseCap, 2)}` : 'Exit value', value: usdTile(f?.revenue?.sale_value) },
    { label: 'Deal IRR', value: pct(f?.returns?.irr_annual, 1) },
    { label: 'Deal multiple', value: mult(f?.returns?.equity_multiple) },
    { label: 'LP net IRR', value: pct(lp?.irr_annual, 1) },
    { label: 'LP net multiple', value: mult(lp?.equity_multiple) },
  ];
  const scen = [...(f?.scenarios ?? [])].sort((a, b) => (a.exit_cap ?? 0) - (b.exit_cap ?? 0)).slice(0, 4);
  const active = (c: string) => f?.active_case ? c === f.active_case : /base/i.test(c);
  const baseIdx = scen.findIndex(s => active(s.case));
  const body = scen.map(s => [
    `${pct(s.exit_cap, 2)}${active(s.case) ? ' selected' : ''}`,
    usdM(s.sale_value, 1),
    usd(s.value_per_unit),
    s.sale_value != null && total ? mult(s.sale_value / total) : '—',
    pct(s.irr_annual, 1),
    mult(s.equity_multiple),
  ]);
  const caps = (k.src?.market ?? []).filter(s => /cap_rate/i.test(s.stat) && Number.isFinite(s.value));
  const list: Array<[string, string]> = caps.length
    ? caps.slice(0, 4).map(s => [`${cap(s.market)} ${s.stat.replace(/cap_rate_?/i, '').replace(/_/g, ' ') || 'market'} cap rate`.replace(/\s+/g, ' ').replace(' avg ', ' average '), pct(s.value, 2)])
    : ([
        ['Total equity', usdM(f?.sources?.equity)],
        ['Profit', usdM(f?.returns?.profit)],
        ['Stabilized yield on cost', pct(f?.yield_and_coverage?.stabilized_yield_on_cost, 2)],
        ['Value to cost', mult(f?.yield_and_coverage?.value_to_cost)],
      ] as Array<[string, string]>);
  list.push(['Underwritten exit', pct(k.baseCap, 2)]);
  const listHead = caps.length ? 'Market cap rates' : 'Return build';
  const narrative = lp
    ? `LP equity of ${usdWords(lp.equity)} is projected to a ${pct(lp.irr_annual, 1)} IRR and a ${mult(lp.equity_multiple)} multiple after promote`
      + (f?.waterfall?.gp_promote != null ? `, with a projected GP promote of ${usdWords(f.waterfall.gp_promote)}.` : '.')
    : 'Waterfall and promote detail appear once underwriting is complete.';
  const sensNote = [
    k.holdYears != null ? `${cap(plural(k.holdYears, 'year').replace(/^(\d+) years?$/, (_m, d) => `${d}-year`))} hold, exit on ${yearLabel(k.timeline.exit)} NOI.` : null,
    'Deal returns are before promote; LP net returns are after the promote waterfall.',
  ].filter(Boolean).join(' ');
  const xs = [0.44, 2.54, 4.63, 6.72, 8.81, 10.91];
  const tones: TileTone[] = ['dark', 'dark', 'wash', 'wash', 'accent', 'accent'];
  const p: OmPrim[] = [
    headline(M, 0.32, 12.4, 0.62, 36, 'Projected returns & exit', 'Projected returns'),
  ];
  tiles.forEach((t, i) => p.push(...tile(xs[i]!, 1.49, 1.98, 1.29, tones[i]!, t.value, t.label, 33, 11.5)));
  p.push(text(M, 3.4, 6, 0.22, 'EXIT CAP RATE SENSITIVITY', 12, { bold: true, color: OM_ACCENT, track: 1 }));
  const tbl = table({
    x: 0.45, y: 3.74, w: 6.92, colW: [1.42, 1.1, 1.2, 1.1, 1.05, 1.05], rowH: 0.44, size: 13,
    head: ['Exit cap', 'Sale', 'Per unit', 'Value/cost', 'Deal IRR', 'Multiple'],
    body: body.length ? body : [['—', '—', '—', '—', '—', '—']], washRows: baseIdx >= 0 ? [baseIdx] : [],
  });
  p.push(tbl);
  p.push(text(M, 3.74 + tableHeight(tbl) + 0.18, 6.92, 0.8, sensNote, 12, { color: OM_MUTED_TEXT, leading: 1.3 }));
  p.push(text(7.76, 3.4, 5, 0.22, listHead.toUpperCase(), 12, { bold: true, color: OM_ACCENT, track: 1 }));
  list.forEach(([a, b], i) => {
    const last = i === list.length - 1;
    const y = 3.8 + i * 0.455;
    p.push(text(7.76, y, 3.6, 0.3, a, 13, { color: last ? OM_ACCENT : OM_INK, bold: last }));
    p.push(text(11.2, y, R - 11.2, 0.3, b, 13, { bold: true, color: last ? OM_ACCENT : OM_INK, align: 'right' }));
    if (!last) p.push(hair(7.76, y + 0.37, R - 7.76, i === list.length - 2 ? OM_INK : OM_GRID));
  });
  const note = `Sponsor projections, not a guarantee. ${sourceLine(k)} All financials are preliminary and subject to change.`.replace(/\s+/g, ' ');
  p.push(text(M, 7.01, 12.3, 0.3, note, 11, { color: OM_MUTED_TEXT }));
  return {
    kind: 'returns',
    title: 'Projected returns',
    titleLine2: '& exit',
    subtitle: sensNote,
    narrative,
    callouts: tiles,
    ...(body.length ? { tables: [{ head: ['Exit cap', 'Sale', 'Per unit', 'Value/cost', 'Deal IRR', 'Multiple'], body }] } : {}),
    rows: list,
    note,
    prims: p,
  };
}

// ── 18. Key risks ───────────────────────────────────────────────────────────

/** The engine's flags, as risks a reader can act on: field names become words, repeats collapse. */
function riskRows(k: Facts, diligence: string[]): { rows: Array<[string, string, string]>; alsoOpen: string[] } {
  const { f } = k;
  const rows: Array<[string, string, string]> = [];
  const siteAccess = accessEvidence(k.input);
  if (siteAccess.length) rows.push(['Parking and access', siteAccess.join(' '),
    'Verify the built route, usable stalls and street tie before commitment.']);
  if (f) {
    rows.push([
      'Leasing pace',
      `${k.leaseUp != null ? `Lease-up over ${plural(k.leaseUp, 'month')}` : 'Lease-up'} to stabilized NOI of ${usdM(f.revenue?.stabilized_noi)}`,
      k.reserves != null ? `${usdM(k.reserves)} of interest and operating reserve is in the budget` : 'Size an interest and operating reserve before commitment',
    ]);
    rows.push([
      'Rent levels',
      f.unit_program?.n_comps != null
        ? `Rents from ${plural(f.unit_program.n_comps, 'nearby comp')}${k.avgRent != null ? `, ${usd(k.avgRent)} average` : ''}`
        : 'Rents follow the priced unit program',
      'Comp set is on the rent comparables page; commission a market study before closing',
    ]);
    const shown = foldBudgetCredits(f.budget).lines;
    const hard = shown.find(b => /gsf/i.test(b.qty_unit ?? ''));
    const garage = hard?.credits?.length ? sumKnown(...shown.filter(b => /^Structured parking, level /.test(b.line)).map(b => b.amount)) : null;
    rows.push([
      'Construction cost',
      hard?.rate != null && hard.qty != null
        ? `Hard cost of ${usd(hard.rate)} a square foot across ${num(hard.qty)} gross square feet${garage ? `, plus ${usdM(garage)} of structured parking priced level by level` : ''}`
        : `Building and contingency of ${usdM(f.uses?.building)}`,
      'Model allowance, not a bid: confirm with a contractor price before commitment',
    ]);
    const bear = [...(f.scenarios ?? [])].sort((a, b) => (b.exit_cap ?? 0) - (a.exit_cap ?? 0))[0];
    rows.push([
      'Exit value',
      `${k.baseCap != null ? `${pct(k.baseCap, 2)} exit cap` : 'Projected exit'} in ${yearLabel(k.timeline.exit)}`,
      bear && bear.exit_cap != null && bear.exit_cap !== k.baseCap
        ? `Downside case uses a ${pct(bear.exit_cap, 2)} cap and its own land basis. Deal IRR ${pct(bear.irr_annual, 1)}.`
        : 'See the exit cap sensitivity on the returns page',
    ]);
    rows.push([
      'Financing',
      `Senior loan at ${pct(f.sources?.debt_share_of_cost, 0)} of cost, ${pct(f.sources?.all_in_rate, 2)} all-in`,
      'Underwriting assumptions until a lender quotes terms',
    ]);
  }
  const flags = (f?.flags ?? []).map(x => x.trim()).filter(Boolean);
  const proxyKeys = new Set<string>();
  const unmodeled: string[] = [];
  for (const raw of flags) {
    const notModeled = /^fees_not_modeled:\s*(.+)$/i.exec(raw);
    if (notModeled) {
      unmodeled.push(...notModeled[1]!.split(',').map(x => fieldWords(x)).filter(Boolean));
      continue;
    }
    if (/^rents_from_rent_comps:/i.test(raw)) continue;
    const body = raw.replace(/^(proxy|caveat):\s*/i, '');
    const key = body.split(/\s+-\s+|:\s+/)[0]!.trim();
    if (isFieldName(key)) proxyKeys.add(fieldWords(key));
  }
  if (proxyKeys.size) {
    const names = [...proxyKeys].slice(0, 4);
    rows.push([
      'Model inputs',
      `${names.join(', ')} ${names.length === 1 ? 'uses a market proxy' : 'use market proxies'}, not deal quotes`,
      'Replace with deal-specific figures before external circulation',
    ]);
  }
  if (unmodeled.length) {
    rows.push([
      'Fees outside the budget',
      `${cap(unmodeled.slice(0, 4).join(', '))} are not in the budget`,
      'Add once quoted by the jurisdiction and utilities',
    ]);
  }
  const open = diligence.map(d => d.trim()).filter(Boolean);
  if (open.length) {
    rows.push([
      'Entitlement and site',
      `Open on the plan: ${open.slice(0, 3).join(', ')}`,
      'Close each item before commitment',
    ]);
  }
  if (!rows.length) {
    rows.push(['Underwriting', 'The proforma is not priced for this revision', 'Price the plan before circulation']);
  }
  return { rows: rows.slice(0, 6), alsoOpen: open.slice(3, 9) };
}

function risksSlide(k: Facts, diligence: string[]): OmSlide {
  const { rows, alsoOpen } = riskRows(k, diligence);
  const narrative = 'Each risk is paired with the underwriting assumption it tests and the mitigation or diligence item that addresses it.';
  const note = alsoOpen.length
    ? `Also open: ${alsoOpen.join(', ')}.`
    : 'Market study, title, survey and environmental reports are outstanding until commissioned.';
  const p: OmPrim[] = [
    text(M, 0.47, 12.4, 1.55, 'KEY RISKS AND OUTSTANDING DILIGENCE', 57.6, { face: 'display', bold: true, leading: 0.95 }),
    text(M, 2.05, 12.3, 0.32, narrative, 15, { bold: true }),
    table({
      x: 0.45, y: 2.49, w: 12.44, colW: [2.36, 4.86, 5.22], rowH: 0.64, size: 13.5,
      head: ['Risk', 'Underwriting assumption', 'Mitigation / outstanding diligence'],
      body: rows, leftCols: [0, 1, 2], firstColColor: OM_ACCENT,
    }),
    footnote(M, 2.49 + 0.64 * (rows.length + 1) + 0.1, 12.3, note),
  ];
  return {
    kind: 'risks',
    title: 'Key risks',
    titleLine2: 'and outstanding diligence',
    narrative,
    riskTable: rows,
    note,
    prims: p,
  };
}

// ── 21. Investment terms and timeline ───────────────────────────────────────

function termsSlide(k: Facts): OmSlide {
  const { f } = k;
  const lp = f?.waterfall?.lp;
  const t = k.timeline;
  const narrative = f
    ? `Budget equity: ${usdWords(f.sources?.equity)}. Modeled peak funded equity: ${usdWords(f.capital?.peakEquity)}.`
    : 'Terms summarize the capital stack once underwriting is complete.';
  const steps = [
    { n: '01', title: 'Diligence', when: 'Before commitment', detail: 'Title, survey, environmental, zoning' },
    { n: '02', title: 'Close', when: 'At closing', detail: 'Close senior loan and fund the initial equity call' },
    { n: '03', title: 'Build', when: t.build ? (t.build[0] === t.build[1] ? `Year ${t.build[0]}` : `Years ${t.build[0]} – ${t.build[1]}`) : 'Construction',
      detail: k.units != null ? `Deliver ${plural(k.units, k.noun)}` : 'Deliver the building' },
    { n: '04', title: 'Stabilize', when: t.firstIncome != null ? `From Year ${t.firstIncome}` : 'Lease-up',
      detail: `Lease to ${usdM(f?.revenue?.stabilized_noi)} NOI` },
    { n: '05', title: 'Exit', when: yearLabel(t.exit), detail: 'Sale or refinance' },
  ];
  const tiles = [
    { label: 'Budget equity', value: usdTile(f?.sources?.equity) },
    { label: 'Senior loan to cost', value: pct(f?.sources?.debt_share_of_cost, 0) },
    { label: 'Lease-up from delivery', value: k.leaseUp != null ? `${k.leaseUp} mo` : '—' },
    { label: 'Projected hold', value: k.holdYears != null ? `${k.holdYears} yrs` : '—' },
  ];
  const terms: Array<[string, string]> = [
    ['LP equity', usdM(lp?.equity)],
    ['Senior rate, all-in', pct(f?.sources?.all_in_rate, 2)],
    ['GP promote, projected', usdM(f?.waterfall?.gp_promote)],
    ['Preferred return and splits', 'Per the LPA'],
    ['Projected LP net', lp ? `${pct(lp.irr_annual, 1)} IRR | ${mult(lp.equity_multiple)}` : '—'],
  ];
  const note = 'Projections only. Deal-level figures are before promote; LP net is after the waterfall. Not an offer to sell securities; terms are confirmed in the LPA.';
  const p: OmPrim[] = [
    headline(M, 0.26, 12.4, 0.7, 42, 'Investment terms and timeline', 'Investment terms'),
    text(M, 1.14, 12.3, 0.62, narrative, 14, { bold: true, leading: 1.3 }),
  ];
  steps.forEach((s, i) => p.push(...timelineStep(M + i * 2.49, 1.95, 2.49, s, { title: 16, body: 13 })));
  const tones: TileTone[] = ['wash', 'dark', 'dark', 'dark'];
  tiles.forEach((x, i) => p.push(...tile(M + i * 3.15, 3.61, 3.01, 1.35, tones[i]!, x.value, x.label, 46, 13)));
  p.push(rect(M, 5.22, R - M, 1.27, OM_INK));
  p.push(text(0.69, 5.4, 6, 0.32, 'INVESTOR TERMS', 17, { face: 'display', bold: true, color: OM_WHITE }));
  terms.forEach(([a, b], i) => {
    const x = 0.69 + i * 2.39;
    p.push(text(x, 5.78, 2.3, 0.22, a, 12, { bold: true, color: OM_GOLD }));
    p.push(text(x, 6.01, 2.3, 0.3, b, 14, { color: OM_WHITE }));
  });
  p.push(footnote(M, 6.76, 10.1, note));
  p.push(text(10.7, 6.76, R - 10.7, 0.5, FIRM, 12, { bold: true, align: 'right' }));
  return {
    kind: 'investment_terms',
    title: 'Investment terms',
    titleLine2: 'and timeline',
    narrative,
    steps,
    callouts: tiles,
    rows: terms,
    note,
    prims: p,
  };
}

// ── Appendix: floor plans and elevations ────────────────────────────────────

function platesSlide(
  kind: 'floor_plans' | 'elevations', index: number, statement: string,
  plates: Array<{ label: string; pic: Pic }>, note: string, singleRow = false,
): OmSlide {
  const n = plates.length;
  const cols = singleRow ? n : n <= 2 ? n : n <= 4 ? 2 : 3;
  const rowsN = Math.ceil(n / cols);
  const x0 = 0.61, y0 = 2.16, areaW = 12.11, areaH = 4.5, gap = 0.2;
  const cw = (areaW - gap * (cols - 1)) / cols;
  const ch = (areaH - gap * (rowsN - 1)) / rowsN;
  const p: OmPrim[] = [
    text(0.61, 0.42, 10, 0.25, `APPENDIX A${index} | ${kind === 'floor_plans' ? 'FLOOR PLANS' : 'ELEVATIONS'}`, 12, { bold: true, color: OM_ACCENT, track: 1 }),
    text(0.61, 0.75, 12.11, 0.95, statement, 25, { face: 'display', bold: true, leading: 1.18 }),
    rect(0.61, 1.81, 12.11, 0.025, OM_INK),
  ];
  plates.forEach((pl, i) => {
    const x = x0 + (i % cols) * (cw + gap), y = y0 + Math.floor(i / cols) * (ch + gap);
    p.push(text(x, y, cw, 0.22, pl.label.toUpperCase(), 11, { bold: true, color: OM_ACCENT }));
    p.push(...slot(x, y + 0.28, cw, ch - 0.28, pl.pic, pl.label, 'contain'));
  });
  p.push(rect(0.61, 6.87, 12.11, 0.012, OM_GRID));
  p.push(text(0.61, 6.96, 9.2, 0.3, note, 12, { color: OM_MUTED_TEXT }));
  p.push(firmLine());
  return {
    kind,
    title: kind === 'floor_plans' ? 'Floor plans' : 'Elevations',
    narrative: statement,
    plates: plates.map(pl => (kind === 'floor_plans' ? { label: pl.label, svg: pl.pic.src } : { label: pl.label, image: pl.pic.src })),
    note,
    prims: p,
  };
}

export function apartmentFloorViewSlide(index: number, floor: OmApartmentFloorView): OmSlide {
  const narrative = `Building ${floor.building}, shown floor by floor from the current site plan.`;
  const note = floor.hasTestFit ? 'Typical apartment layouts repeat. Separation is illustrative.' : 'Floor plates only. Separation is illustrative.';
  const x=9.15,w=3.57,l=x+.24,inner=w-.48;
  const p:OmPrim[]=[
    text(.61,.42,10,.25,`APPENDIX A${index} | FLOOR PLANS`,12,{bold:true,color:OM_ACCENT,track:1}),
    headline(.61,.70,12.10,.86,48,'Exploded floor views'),
    text(.61,1.58,12.10,.26,narrative,15,{bold:true}),
    rect(.61,1.96,12.11,.025,OM_INK),
    image(.61,2.10,8.35,4.60,{src:floor.svg},'contain'),
    rect(x,2.14,w,4.48,OM_INK),
    text(l,2.39,inner,.22,'THE BUILDING STACK',11,{bold:true,color:OM_GOLD,track:1}),
    text(l,2.75,inner,.80,num(floor.residential),46,{face:'display',bold:true,color:OM_GOLD}),
    text(l,3.54,inner,.32,'Residential levels',15,{bold:true,color:OM_WHITE}),
    rect(l,4.02,inner,.012,OM_WHITE,.35),
    ...((floor.parking||floor.separateParking) ? [
      text(l,4.18,inner,.61,num(floor.parking||floor.separateParking),33,{face:'display',bold:true,color:OM_GOLD}),
      text(l,4.80,inner,.31,floor.parking?'Parking levels in stack':'Parking levels in separate garage',13,{bold:true,color:OM_WHITE}),
    ]:[]),
    rect(l,5.36,.16,.16,'E9D9B8'),text(l+.26,5.31,inner-.26,.25,'Residential floor',12,{color:OM_WHITE}),
    ...(floor.hasTestFit ? [rect(l,5.68,.16,.16,'AE8D75'),text(l+.26,5.63,inner-.26,.25,'Stair core',12,{color:OM_WHITE}),
      rect(l,6.00,.16,.16,'768679'),text(l+.26,5.95,inner-.26,.25,'Elevator core',12,{color:OM_WHITE})]:[]),
    ...(floor.parking ? [rect(l,6.29,.16,.16,'DBE5DE'),text(l+.26,6.24,inner-.26,.25,'Modeled parking slab',12,{color:OM_WHITE})]:[]),
    rect(.61,6.87,12.11,.012,OM_GRID),
    text(.61,6.96,9.2,.30,note,12,{color:OM_MUTED_TEXT}),
    firmLine(),
  ];
  return {kind:'floor_plans',title:'Apartment floor views',narrative,plates:[floor],note,prims:p};
}

/** Full institutional LP slide list after the shared title slide. */
export function buildLpInstitutionalSlides(
  input: OmDeckInput,
  f: FinancialsResult | null,
  diligence: string[],
): OmSlide[] {
  const k = gatherFacts(input, f);
  const slides: Array<OmSlide | null> = [
    overviewSlide(k),
    pricingSlide(k),
    locationSlide(k),
    propertySlide(k),
    k.byType.length ? unitMixSlide(k) : null,
    siteTodaySlide(k),
    designSlide(k),
    developmentPlanSlide(k),
    rentalMarketSlide(k),
    rentCompsSlide(k),
    basisSlide(k),
    leaseUpSlide(k),
    budgetSlide(k),
    sourcesUsesSlide(k),
    cashflowSlide(k),
    returnsSlide(k),
    risksSlide(k, diligence),
    termsSlide(k),
  ];
  let appendix = 0;
  if (input.floorPlans?.length) {
    const groups = new Map<string, NonNullable<OmDeckInput['floorPlans']>>();
    for (const pl of input.floorPlans) {
      const key=pl.home?.id ?? '';
      const group=groups.get(key);
      if(group)group.push(pl); else groups.set(key,[pl]);
    }
    for(const group of groups.values()) {
      const name=group[0]?.home?.name;
      const perSlide=name?3:6;
      for(let i=0;i<group.length;i+=perSlide) {
        slides.push(platesSlide('floor_plans', ++appendix,
          name ? `${name} | Floor plans` : 'Representative floor plans for the homes proposed on this site.',
          group.slice(i,i+perSlide).map(pl => ({ label: pl.home ? `Level ${pl.home.level+1} · ${pl.home.levelName}` : pl.label, pic: { src: pl.svg } })),
          name ? 'Illustrative furnishings and cabinetry. Schematic plans only.' : 'Schematic floor plans, not construction documents.',!!name));
      }
    }
  }
  if (input.elevations?.length) {
    slides.push(platesSlide('elevations', ++appendix,
      'Front elevations for the proposed home designs.',
      input.elevations.slice(0, 4).map(pl => ({ label: pl.label, pic: { src: pl.src } })),
      'Elevation studies for the proposed product.'));
  }
  return slides.filter((s): s is OmSlide => !!s);
}
