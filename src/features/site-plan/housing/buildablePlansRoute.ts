/**
 * Shareable Buildable Plans workspace state (P1).
 * Modes: library (browse without a site), project designer, review/compare.
 * Entry: project, selected lot Choose/replace, or library-only.
 */
import { projectPlansFor } from './projectPlans';

export type BuildablePlansMode = 'library' | 'designer' | 'review';

export interface BuildablePlansState {
  open: boolean;
  mode: BuildablePlansMode;
  /** Project id from PROJECT_PLAN_LINKS, when known. */
  projectId: string | null;
  /** App parcel ogc_fid when opened from a site. */
  parcelId: string | null;
  /** Stable lot key (lotId / lanes-lot-N), never pad array index. */
  lotKey: string | null;
  /** Design id under review / selected in library. */
  designId: string | null;
}

export const BUILDABLE_PLANS_DEFAULT: BuildablePlansState = {
  open: false,
  mode: 'library',
  projectId: null,
  parcelId: null,
  lotKey: null,
  designId: null,
};

const PARAM = 'buildablePlans';

export function parseBuildablePlansState(
  search: string | URLSearchParams = typeof window !== 'undefined' ? window.location.search : '',
): BuildablePlansState {
  const q = typeof search === 'string' ? new URLSearchParams(search) : search;
  if (q.get(PARAM) !== '1' && q.get(PARAM) !== 'true') {
    return { ...BUILDABLE_PLANS_DEFAULT };
  }
  const modeRaw = q.get('plansMode') ?? 'designer';
  const mode: BuildablePlansMode =
    modeRaw === 'library' || modeRaw === 'review' || modeRaw === 'designer' ? modeRaw : 'designer';
  return {
    open: true,
    mode,
    projectId: q.get('plansProject'),
    parcelId: q.get('plansParcel'),
    lotKey: q.get('plansLot'),
    designId: q.get('plansDesign'),
  };
}

/** Merge state into the current query string (shareable URL). */
export function serializeBuildablePlansState(
  state: BuildablePlansState,
  search: string | URLSearchParams = typeof window !== 'undefined' ? window.location.search : '',
): string {
  const q = typeof search === 'string' ? new URLSearchParams(search) : new URLSearchParams(search.toString());
  if (!state.open) {
    q.delete(PARAM);
    q.delete('plansMode');
    q.delete('plansProject');
    q.delete('plansParcel');
    q.delete('plansLot');
    q.delete('plansDesign');
    const s = q.toString();
    return s ? `?${s}` : '';
  }
  q.set(PARAM, '1');
  q.set('plansMode', state.mode);
  setOrDelete(q, 'plansProject', state.projectId);
  setOrDelete(q, 'plansParcel', state.parcelId);
  setOrDelete(q, 'plansLot', state.lotKey);
  setOrDelete(q, 'plansDesign', state.designId);
  return `?${q.toString()}`;
}

function setOrDelete(q: URLSearchParams, key: string, value: string | null) {
  if (value) q.set(key, value);
  else q.delete(key);
}

/** Write shareable state to the address bar without a navigation. */
export function pushBuildablePlansState(state: BuildablePlansState): void {
  if (typeof window === 'undefined' || !window.history?.replaceState) return;
  const next = serializeBuildablePlansState(state, window.location.search);
  const url = `${window.location.pathname}${next}${window.location.hash}`;
  window.history.replaceState(window.history.state, '', url);
}

export const BUILDABLE_PLANS_EVENT = 'pp:buildable-plans';

export function openBuildablePlans(partial: Partial<BuildablePlansState> = {}): void {
  const state: BuildablePlansState = {
    ...BUILDABLE_PLANS_DEFAULT,
    ...partial,
    open: true,
    mode: partial.mode ?? (partial.parcelId ? 'designer' : 'library'),
  };
  pushBuildablePlansState(state);
  if (typeof document !== 'undefined') {
    document.dispatchEvent(new CustomEvent(BUILDABLE_PLANS_EVENT, { detail: state }));
  }
}

export function closeBuildablePlans(): void {
  pushBuildablePlansState({ ...BUILDABLE_PLANS_DEFAULT, open: false });
  if (typeof document !== 'undefined') {
    document.dispatchEvent(
      new CustomEvent(BUILDABLE_PLANS_EVENT, { detail: { ...BUILDABLE_PLANS_DEFAULT, open: false } }),
    );
  }
}

/** Toolbar helper: open workspace in a given mode for the current parcel. */
export function openBuildablePlansForParcel(
  parcelId: string,
  mode: BuildablePlansMode = 'designer',
  lotKey?: string | null,
): void {
  const link = projectPlansFor(parcelId);
  openBuildablePlans({
    mode,
    parcelId,
    projectId: link?.project.projectId ?? null,
    lotKey: lotKey ?? null,
  });
}
