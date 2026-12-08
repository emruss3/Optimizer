/**
 * Design-first underwriting (owner, 2026-12-01): no designed site, no parcel underwriting.
 *
 * Underwriting prices the completed design the engine drew, or a saved design revision the user opened. A result
 * belongs to one parcel, one design revision, one takeoff and one set of options: two designs with the same units and
 * GSF but different geometry are different revisions and never share a result. While the planner is drawing, or with
 * no completed design, nothing is priced and nothing is shown.
 */
export type DesignState = 'none' | 'drawing' | 'incomplete' | 'ready';

export function designStateOf(i: { hasTakeoff: boolean; drawing: boolean; revision: string | null | undefined; gaps?: string[] }): DesignState {
  if (i.drawing) return 'drawing';
  if (!i.hasTakeoff || !i.revision) return 'none';
  return i.gaps && i.gaps.length ? 'incomplete' : 'ready';
}

export interface TakeoffSheet {
  kind: 'mf' | 'sf' | 'th';
  units?: number | null; gsf?: number | null; siteAcres?: number | null; streetFt?: number | null; unitWidthFt?: number | null;
}
const pos = (v: number | null | undefined) => typeof v === 'number' && Number.isFinite(v) && v > 0;
const known = (v: number | null | undefined) => typeof v === 'number' && Number.isFinite(v) && v >= 0;

/**
 * What the design's takeoff lacks for its product (owner, 12-01: "validate the takeoff for the product type… do not
 * price missing quantities as zero or substitute a fictitious GSF or unit count"). Empty: it can be priced.
 * Multifamily needs units and gross floor area; a subdivision needs its lots, site area and street length (zero is a
 * length: lots on an existing street); townhomes need their homes and site area.
 */
export function takeoffGaps(t: TakeoffSheet | null | undefined): string[] {
  if (!t) return [];
  const gaps: string[] = [];
  if (t.kind === 'mf') {
    if (!pos(t.units)) gaps.push('units');
    if (!pos(t.gsf)) gaps.push('gross floor area');
  } else if (t.kind === 'sf') {
    if (!pos(t.units)) gaps.push('lots');
    if (!pos(t.siteAcres)) gaps.push('site area');
    if (!known(t.streetFt)) gaps.push('street length');
  } else {
    if (!pos(t.units)) gaps.push('homes');
    if (!pos(t.siteAcres)) gaps.push('site area');
  }
  return gaps;
}

/** The identity a priced result must carry to be shown */
export function pricingIdentity(i: { ogcFid: number | null | undefined; revision: string | null | undefined; takeoff: unknown; options: unknown }): string {
  return `${i.ogcFid ?? ''}|${i.revision ?? ''}|${JSON.stringify(i.takeoff ?? null)}|${JSON.stringify(i.options ?? null)}`;
}

export type PricedState<T> = { status: 'idle' | 'loading' | 'done' | 'error'; data: T | null; error?: string | null; key?: string };

/** What any surface may show: the result priced for exactly this identity on a completed design, else nothing */
export function currentResult<T>(state: PricedState<T>, identity: string, design: DesignState, wanted: boolean): PricedState<T> {
  if (design !== 'ready') return { status: 'idle', data: null };
  if (state.key === identity && (state.status === 'done' || state.status === 'error')) return state;
  if ((state.status === 'loading' && state.key === identity) || wanted) return { status: 'loading', data: null };
  return { status: 'idle', data: null };
}
