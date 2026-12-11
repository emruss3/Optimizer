/**
 * "What's being built" — one plain sentence above the plan (Eric, 2026-09-03,
 * on 2600 W Heiman: "There is a ton of stuff happening on this page; it's hard
 * to follow, and I have no clue what's actually being built").
 *
 * Everything here is read off the plan the engine returned — the building
 * elements (stories, footprint, unit mix, composition note) and the metrics
 * (GSF, stalls, parking strategy). Nothing is re-measured or invented; when a
 * number is missing the sentence leaves it out.
 */
import React from 'react';
import type { Element, SiteMetrics } from '../../../engine/types';
import { reconcileUnitMix, residualWords } from './unitMixReconcile';
import { parkingCounts, parkingCountsDisagree, parkingDrawnTotal, parkingSupplyForAdequacy, parkingSupplyParts } from './parkingCounts';

export interface BuiltSummary {
  units: number;
  buildings: number;
  /** Stories when every building has the same count; null when they differ */
  stories: number | null;
  gsf: number | null;
  stalls: number | null;
  stallsPerUnit: number | null;
  /** Homes the unit mix lists, and the plan's count minus that (0 when they agree). */
  mixUnits: number;
  unitResidual: number;
  mix: Array<{ type: string; label: string; count: number }>;
  /** e.g. "one connected S-form bar" */
  composition: string;
  /** e.g. "a parking field behind it" */
  parking: string;
  /** "76 apartments in one 5-story building · 133,595 GSF · 118 stalls (1.55 per home)" */
  headline: string;
  /** "One connected S-form bar with a parking field behind it · 8 studios, 30 one-beds, …" */
  detail: string;
}

const MIX_WORDS: Record<string, [string, string]> = {
  studio: ['studio', 'studios'],
  '1br': ['one-bed', 'one-beds'],
  '2br': ['two-bed', 'two-beds'],
  '3br': ['three-bed', 'three-beds'],
  townhome: ['townhome', 'townhomes'],
};
const MIX_ORDER = ['studio', '1br', '2br', '3br', 'townhome'];

const COUNT_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const countWord = (n: number) => (n >= 0 && n < COUNT_WORDS.length ? COUNT_WORDS[n] : String(n));

/** The generator's composition note ("bars_connected_S_form") in words. */
export function compositionWords(note: string | null | undefined, buildings: number): string {
  const n = (note ?? '').toLowerCase();
  const form = /bars?_connected_([a-z])_form/.exec(n);
  if (form) return `one connected ${form[1].toUpperCase()}-form bar`;
  if (/single_connected_structure/.test(n)) return 'one connected building';
  if (/^l_form|_l_form/.test(n)) return 'one L-form bar';
  if (/single_bar|^bar$|frontage_bar/.test(n)) return 'one bar on the frontage';
  if (n) return n.replace(/_/g, ' ');
  return buildings === 1 ? 'one building' : `${countWord(buildings)} buildings`;
}

/**
 * How many physical buildings the elements are: footprints that touch or overlap (within `tolM`, plan metres) are one
 * building (owner, 12-03, 2700 Charlotte Ave: "This is one building, not 4" — a wrap's wings are drawn as separate
 * elements around its garage).
 */
export function physicalBuildingCount(buildings: Element[], tolM = 1.5): number {
  const rings = buildings.map(b => (b.geometry?.coordinates?.[0] ?? []) as number[][]);
  const boxes = rings.map(r => {
    const xs = r.map(p => p[0] ?? 0), ys = r.map(p => p[1] ?? 0);
    return [Math.min(...xs) - tolM, Math.min(...ys) - tolM, Math.max(...xs) + tolM, Math.max(...ys) + tolM];
  });
  const segDist = (px: number, py: number, ax: number, ay: number, bx: number, by: number) => {
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  };
  const inside = (x: number, y: number, r: number[][]) => {
    let c = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = [r[i]![0] ?? 0, r[i]![1] ?? 0], [xj, yj] = [r[j]![0] ?? 0, r[j]![1] ?? 0];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi || 1e-12) + xi) c = !c;
    }
    return c;
  };
  const near = (a: number[][], b: number[][]) => a.some(p => {
    const x = p[0] ?? 0, y = p[1] ?? 0;
    if (inside(x, y, b)) return true;
    for (let i = 1; i < b.length; i++) if (segDist(x, y, b[i - 1]![0] ?? 0, b[i - 1]![1] ?? 0, b[i]![0] ?? 0, b[i]![1] ?? 0) <= tolM) return true;
    return false;
  });
  const parent = rings.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  for (let i = 0; i < rings.length; i++) for (let j = i + 1; j < rings.length; j++) {
    const a = boxes[i]!, b = boxes[j]!;
    if (a[0]! > b[2]! || b[0]! > a[2]! || a[1]! > b[3]! || b[1]! > a[3]!) continue;
    if (near(rings[i]!, rings[j]!) || near(rings[j]!, rings[i]!)) parent[find(i)] = find(j);
  }
  return new Set(rings.map((_, i) => find(i))).size;
}

/** The parking strategy / regime in words. */
export function parkingWords(metrics: SiteMetrics | null, stalls: number | null): string {
  const regime = (metrics?.parkingRegime ?? '').toLowerCase();
  const strategy = (metrics?.parkingStrategy ?? '').toLowerCase();
  if (regime === 'tuck_under') return 'parking tucked under it';
  if (/rear_field/.test(strategy)) return 'a parking field behind it';
  if (/side_rows/.test(strategy)) return 'parking rows beside it';
  if (/end_rows/.test(strategy)) return 'parking rows at its ends';
  if (/front/.test(strategy)) return 'a parking field in front of it';
  if (strategy) return `${strategy.replace(/_/g, ' ')} parking`;
  if (stalls != null && stalls > 0) return 'surface parking';
  return '';
}

/** Read the summary off the plan; null when there is no building to describe. */
export function builtSummary(metrics: SiteMetrics | null, elements: Element[]): BuiltSummary | null {
  const buildings = elements.filter(e => e.type === 'building' && e.properties?.use !== 'amenity');
  if (buildings.length === 0) return null;
  // A single-family seed (one house + driveway) has its own basis line; the
  // apartment sentence would misdescribe it.
  // a house is what it is, not what it is called: a concept study on a lot is named "Court Cottage ·
  // concept" and the sentence called five homes apartments (audit 9379472 F1)
  if (buildings.every(b => b.properties?.house === true || b.properties?.singleFamilyHouse === true || /^House\b/.test(b.name ?? ''))) return null;
  // The townhome engine's plan (th_v3) plans footprints, not floor area or
  // a unit mix: the layout panel and the KPI strip carry its homes.
  if (buildings.every(b => b.properties?.townhomeEngine === 'th_v3')) return null;
  // The legacy lot generator's pads (gen-bldg-N, one per lot, no mix): lots,
  // not apartments. The strip carries them as a provisional lot count; the
  // apartment sentence read "0 apartments in six buildings" over them.
  if (buildings.every(b => b.id.startsWith('gen-bldg-'))) return null;

  const storiesOf = (b: Element) =>
    Math.max(1, Math.floor(((b.properties?.floors as number) || (b.properties?.stories as number) || 1)));
  const storySet = new Set(buildings.map(storiesOf));
  const stories = storySet.size === 1 ? [...storySet][0] : null;

  // Unit mix as the buildings carry it, and the plan's count beside it: a
  // difference is named, never folded into the largest type (audit 11-26,
  // 535 Main St: 131 over a mix of 129).
  const recon = reconcileUnitMix(buildings, metrics?.totalUnits);
  const byType = new Map(recon.rows.map(r => [r.type, r.units] as const));
  const mix = [...byType.entries()]
    .filter(([, count]) => count > 0)
    .sort((a, b) => MIX_ORDER.indexOf(a[0]) - MIX_ORDER.indexOf(b[0]))
    .map(([type, count]) => {
      const words = MIX_WORDS[type] ?? [type, type];
      return { type, count, label: `${count} ${count === 1 ? words[0] : words[1]}` };
    });
  const mixUnits = mix.reduce((s, m) => s + m.count, 0);
  const units = Math.round(metrics?.totalUnits ?? mixUnits);
  const townhomes = mix.length > 0 && mix.every(m => m.type === 'townhome');
  const noun = townhomes ? (units === 1 ? 'townhome' : 'townhomes') : (units === 1 ? 'apartment' : 'apartments');

  const gsf = metrics?.totalBuiltSF && metrics.totalBuiltSF > 0 ? Math.round(metrics.totalBuiltSF) : null;
  // parking: every count with its name when they differ (audit 11-26, 6420 Holt Rd: "0 stalls" was
  // the street-reachable count over 150 drawn); one figure and a per-unit ratio when they agree
  const counts = parkingCounts(metrics);
  const split = parkingCountsDisagree(counts);
  // surface bays and garage levels together: a podium's garage stalls are the plan's parking (NUM-9)
  // a surface plan's screen names its stalls in the line; the plan's stalls are still the ones drawn
  const stalls = split ? (counts.eligibleSurface !== undefined ? parkingDrawnTotal(counts) : parkingSupplyForAdequacy(counts)) : parkingDrawnTotal(counts);
  // two places, as the Schedule, Results, Concept fit and sheet A-01 state it (NUM-9: 1.14, not 1.1)
  const stallsPerUnit = !split && stalls != null && units > 0 ? Math.round((stalls / units) * 100) / 100 : null;

  const physical = physicalBuildingCount(buildings);
  const composition = compositionWords(buildings[0].properties?.compositionNote as string | undefined, physical);
  const parking = parkingWords(metrics, stalls);

  const where = `${physical === 1 ? 'one' : countWord(physical)} ${stories != null ? `${stories}-story ` : ''}building${physical === 1 ? '' : 's'}`;
  const headline = [
    `${units} ${noun} in ${where}`,
    gsf != null ? `${gsf.toLocaleString()} GSF` : null,
    split
      ? `stalls: ${parkingSupplyParts(counts).join(', ')}`
      : stalls != null ? `${stalls} stall${stalls === 1 ? '' : 's'}${stallsPerUnit != null ? ` (${stallsPerUnit.toFixed(2)} per home)` : ''}` : null,
  ].filter(Boolean).join(' · ');

  const first = composition.charAt(0).toUpperCase() + composition.slice(1);
  const residual = residualWords(recon);
  const detail = [
    parking ? `${first} with ${parking}` : first,
    mix.length > 0 ? mix.map(m => m.label).join(', ') : null,
    residual,
  ].filter(Boolean).join(' · ');

  return { units, buildings: physical, stories, gsf, stalls, stallsPerUnit, mix, mixUnits: recon.mixUnits, unitResidual: recon.residual, composition, parking, headline, detail };
}

export const BuiltHeadline: React.FC<{ metrics: SiteMetrics | null; elements: Element[] }> = ({ metrics, elements }) => {
  const s = builtSummary(metrics, elements);
  if (!s) return null;
  return (
    <div data-testid="built-headline" className="px-4 py-1.5 bg-white border-b border-gray-100 flex-shrink-0 lg:flex lg:items-baseline lg:gap-3 min-w-0">
      <div data-testid="built-headline-title" className="text-sm font-semibold text-gray-900 lg:flex-shrink-0">{s.headline}</div>
      <div data-testid="built-headline-detail" className="text-xs text-gray-600 lg:truncate lg:min-w-0" title={s.detail}>{s.detail}</div>
    </div>
  );
};

export default BuiltHeadline;
