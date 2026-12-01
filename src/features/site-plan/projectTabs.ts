/**
 * The project's six tabs (proforma workspace reorganization, 2026-12-01). The Site Planner stays the working
 * product and stays mounted; the other tabs read the same plan, checks and proforma state the planner owns.
 *
 * The tab is part of the address (`?projectTab=`), so a link can open a project on a given tab, and the
 * planner deep link (`?projectTab=planner`) still opens the planner. With no tab in the address a project
 * opens on Overview (owner decision).
 */
export type ProjectTab = 'overview' | 'planner' | 'compliance' | 'renders' | 'financials' | 'documents';

export const PROJECT_TABS: ReadonlyArray<{ key: ProjectTab; label: string }> = [
  { key: 'overview', label: 'Overview' },
  { key: 'planner', label: 'Site Planner' },
  { key: 'compliance', label: 'Code Compliance' },
  { key: 'renders', label: 'Renders' },
  { key: 'financials', label: 'Financials' },
  { key: 'documents', label: 'Documents' },
];

const PARAM = 'projectTab';
const KEYS = new Set<string>(PROJECT_TABS.map(t => t.key));
/** older names a link may carry: the dock's own tab names land on the tab that now holds them */
const ALIASES: Record<string, ProjectTab> = {
  siteplanner: 'planner', 'site-planner': 'planner', plan: 'planner',
  checks: 'compliance', flags: 'compliance', compliance: 'compliance',
  proforma: 'financials', financials: 'financials',
  exports: 'documents', export: 'documents',
  render: 'renders',
};

export function parseProjectTab(search: string | URLSearchParams = typeof window !== 'undefined' ? window.location.search : ''): ProjectTab | null {
  const q = typeof search === 'string' ? new URLSearchParams(search) : search;
  const raw = (q.get(PARAM) ?? '').trim().toLowerCase();
  if (!raw) return null;
  if (KEYS.has(raw)) return raw as ProjectTab;
  return ALIASES[raw] ?? null;
}

/** The tab a project opens on: the address's tab when it names one, else Overview. */
export function initialProjectTab(search?: string | URLSearchParams): ProjectTab {
  return parseProjectTab(search) ?? 'overview';
}

export function serializeProjectTab(tab: ProjectTab, search: string | URLSearchParams = typeof window !== 'undefined' ? window.location.search : ''): string {
  const q = typeof search === 'string' ? new URLSearchParams(search) : new URLSearchParams(search.toString());
  q.set(PARAM, tab);
  return `?${q.toString()}`;
}

/** Write the tab to the address bar without a navigation (the same convention as the Buildable Plans route). */
export function writeProjectTab(tab: ProjectTab): void {
  if (typeof window === 'undefined' || !window.history?.replaceState) return;
  const url = `${window.location.pathname}${serializeProjectTab(tab, window.location.search)}${window.location.hash}`;
  window.history.replaceState(window.history.state, '', url);
}

/** Arrow-key movement along the tab strip (WAI-ARIA tabs): wraps at both ends; Home and End jump. */
export function nextProjectTab(current: ProjectTab, key: string): ProjectTab | null {
  const i = PROJECT_TABS.findIndex(t => t.key === current);
  const n = PROJECT_TABS.length;
  if (key === 'ArrowRight') return PROJECT_TABS[(i + 1) % n]!.key;
  if (key === 'ArrowLeft') return PROJECT_TABS[(i - 1 + n) % n]!.key;
  if (key === 'Home') return PROJECT_TABS[0]!.key;
  if (key === 'End') return PROJECT_TABS[n - 1]!.key;
  return null;
}
