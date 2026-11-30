// The map's colour legend, defined once (owner, 2026-11-30: "filter parcels using the side colour legend"). One
// classifier puts each parcel in a class. The fill colour is matched from that class and the legend's filter keeps
// or drops it, so the legend, the colours and the filter cannot drift apart. They had: the old legend listed
// two-family and industrial classes the map never coloured, and a "large" blue the map did not paint.
//
// Zoning classes are coarse families of code prefixes. The parcel layer carries codes from more than one
// jurisdiction, and a code no family claims falls in "Other codes" rather than being guessed into one.

export type LegendMode = 'size' | 'zoning';
export interface LegendClass { id: string; label: string; color: string }
type Expr = unknown[];

const zone = (): Expr => ['upcase', ['to-string', ['coalesce', ['get', 'zoning'], '']]];
const pre = (n: number): Expr => ['slice', zone(), 0, n];
const DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];

/** Zoning families, in the order the classifier tests them: the first that matches wins. */
const ZONING: Array<LegendClass & { test: Expr }> = [
  { id: 'rs', label: 'Single-family (RS)', color: '#22c55e', test: ['==', pre(2), 'RS'] },
  { id: 'rm', label: 'Multi-family (RM)', color: '#6366f1', test: ['==', pre(2), 'RM'] },
  { id: 'r', label: 'One- and two-family (R6, R8, R10…)', color: '#84cc16', test: ['all', ['==', pre(1), 'R'], ['match', ['slice', zone(), 1, 2], DIGITS, true, false]] },
  { id: 'mu', label: 'Mixed-use and downtown (MU, DTC)', color: '#ef4444', test: ['match', pre(2), ['MU', 'DT'], true, false] },
  { id: 'ag', label: 'Agricultural and open space (AG, AR, OS)', color: '#10b981', test: ['any', ['match', pre(2), ['AG', 'AR', 'OS'], true, false], ['==', zone(), 'A']] },
  { id: 'c', label: 'Commercial (CS, CL, CN, CF…)', color: '#f59e0b', test: ['==', pre(1), 'C'] },
  { id: 'o', label: 'Office (OR, ORI, OL, OG…)', color: '#0ea5e9', test: ['==', pre(1), 'O'] },
  { id: 'i', label: 'Industrial (IWD, IR, IG)', color: '#6b7280', test: ['==', pre(1), 'I'] },
  { id: 'sp', label: 'Specific plan (SP)', color: '#a855f7', test: ['==', pre(2), 'SP'] },
];
const ZONING_OTHER: LegendClass = { id: 'other', label: 'Other codes', color: '#cbd5e1' };

const sqft = (): Expr => ['to-number', ['get', 'sqft'], 0];
const SIZE: Array<LegendClass & { below: number | null }> = [
  { id: 'tiny', label: 'Tiny (under 1,000 sq ft)', color: '#f87171', below: 1000 },
  { id: 'small', label: 'Small (1,000–2,000 sq ft)', color: '#fb923c', below: 2000 },
  { id: 'medium', label: 'Medium (2,000–5,000 sq ft)', color: '#60a5fa', below: 5000 },
  { id: 'large', label: 'Large (5,000–20,000 sq ft)', color: '#3b82f6', below: 20000 },
  { id: 'huge', label: 'Huge (20,000 sq ft and up)', color: '#1e3a8a', below: null },
];

/** The legend's entries for a mode, in the order they are listed. */
export function legendClasses(mode: LegendMode): LegendClass[] {
  return mode === 'size'
    ? SIZE.map(({ id, label, color }) => ({ id, label, color }))
    : [...ZONING.map(({ id, label, color }) => ({ id, label, color })), ZONING_OTHER];
}

/** The class id of a parcel, as a map expression. */
export function legendClassExpr(mode: LegendMode): Expr {
  if (mode === 'size') {
    const out: unknown[] = ['case'];
    for (const c of SIZE) if (c.below != null) out.push(['<', sqft(), c.below], c.id);
    out.push(SIZE[SIZE.length - 1]!.id);
    return out;
  }
  const out: unknown[] = ['case'];
  for (const c of ZONING) out.push(c.test, c.id);
  out.push(ZONING_OTHER.id);
  return out;
}

/** The fill colour of a parcel, from its class. */
export function legendColorExpr(mode: LegendMode): Expr {
  const out: unknown[] = ['match', legendClassExpr(mode)];
  for (const c of legendClasses(mode)) out.push(c.id, c.color);
  out.push(mode === 'size' ? SIZE[SIZE.length - 1]!.color : ZONING_OTHER.color);
  return out;
}

/** The filter the legend sets: true when nothing is hidden, otherwise only the classes still shown. */
export function legendFilterExpr(mode: LegendMode, hidden: readonly string[]): Expr | true {
  const ids = legendClasses(mode).map(c => c.id);
  const shown = ids.filter(id => !hidden.includes(id));
  if (shown.length === ids.length) return true;
  if (!shown.length) return ['==', 1, 0];
  return ['match', legendClassExpr(mode), shown, true, false];
}

/** The class a parcel falls in, read in code with the same rules as the map: for tests and counts. */
export function legendClassOf(mode: LegendMode, p: { zoning?: unknown; sqft?: unknown }): string {
  if (mode === 'size') {
    const v = Number(p.sqft) || 0;
    return SIZE.find(c => c.below != null && v < c.below)?.id ?? SIZE[SIZE.length - 1]!.id;
  }
  const z = String(p.zoning ?? '').toUpperCase();
  const p1 = z.slice(0, 1), p2 = z.slice(0, 2);
  if (p2 === 'RS') return 'rs';
  if (p2 === 'RM') return 'rm';
  if (p1 === 'R' && DIGITS.includes(z.slice(1, 2))) return 'r';
  if (p2 === 'MU' || p2 === 'DT') return 'mu';
  if (p2 === 'AG' || p2 === 'AR' || p2 === 'OS' || z === 'A') return 'ag';
  if (p1 === 'C') return 'c';
  if (p1 === 'O') return 'o';
  if (p1 === 'I') return 'i';
  if (p2 === 'SP') return 'sp';
  return 'other';
}
