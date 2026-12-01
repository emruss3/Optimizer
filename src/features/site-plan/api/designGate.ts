/**
 * Design-first underwriting (owner, 2026-12-01): no designed site, no parcel underwriting.
 *
 * Underwriting prices the completed design the engine drew, or a saved design revision the user opened. A result
 * belongs to one parcel, one design revision, one takeoff and one set of options: two designs with the same units and
 * GSF but different geometry are different revisions and never share a result. While the planner is drawing, or with
 * no completed design, nothing is priced and nothing is shown.
 */
export type DesignState = 'none' | 'drawing' | 'ready';

export function designStateOf(i: { hasTakeoff: boolean; drawing: boolean; revision: string | null | undefined }): DesignState {
  if (i.drawing) return 'drawing';
  return i.hasTakeoff && !!i.revision ? 'ready' : 'none';
}

/** The identity a priced result must carry to be shown */
export function pricingIdentity(i: { ogcFid: number | null | undefined; revision: string | null | undefined; takeoff: unknown; options: unknown }): string {
  return `${i.ogcFid ?? ''}|${i.revision ?? ''}|${JSON.stringify(i.takeoff ?? null)}|${JSON.stringify(i.options ?? null)}`;
}

export type PricedState<T> = { status: 'idle' | 'loading' | 'done' | 'error'; data: T | null; error?: string | null; key?: string };

/** What any surface may show: the result priced for exactly this identity on a completed design, else nothing */
export function currentResult<T>(state: PricedState<T>, identity: string, design: DesignState, wanted: boolean): PricedState<T> {
  if (design !== 'ready') return { status: 'idle', data: null };
  if (state.status === 'done' && state.key === identity) return state;
  if (state.status === 'loading' || wanted) return { status: 'loading', data: null };
  return { status: 'idle', data: null };
}
