/**
 * One parcel selection for assembling a site (map-to-underwriting brief, 12-01, scope 3).
 *
 * Before: three separate selections. The rail's Single/Multi-Parcel switch fed an id list nothing read. The assemblage
 * dialog kept its own list. A click with a project open silently added the parcel to the project.
 *
 * Now: one tray. "Assemble parcels" starts it, with the parcel the user came from. While it is open, a map click
 * toggles that parcel in the tray and a search pick adds it, instead of opening its drawer. Cancel returns to the
 * parcel and the map view from before the tray started. Parcel ids are de-duplicated. The tray shows the
 * addresses and the combined mapped area, and supports removing one parcel, canceling or continuing. The assemblage
 * dialog reads and edits the same tray.
 */
import { create } from 'zustand';
import area from '@turf/area';
import { lastCamera, type Camera } from '../map/cameraMemory';

export interface TrayParcel {
  id: string;
  address: string;
  parcelnumb: string;
  deeded_acres: number;
  sqft: number;
  zoning: string;
  parval: number;
  geometry: unknown;
}

const SF_PER_SQM = 10.7639;
const SF_PER_ACRE = 43560;

export function toTrayParcel(row: Record<string, unknown>): TrayParcel | null {
  const id = String(row.ogc_fid ?? row.id ?? '').trim();
  if (!id || id === 'unknown') return null;
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0);
  return {
    id,
    address: (row.address as string) || 'Unknown address',
    parcelnumb: (row.parcelnumb as string) || '',
    deeded_acres: n(row.deeded_acres),
    sqft: n(row.sqft),
    zoning: (row.zoning as string) || '',
    parval: n(row.parval),
    geometry: row.geometry ?? null,
  };
}

/** The parcel's area as mapped (its outline), in SF; null without a usable outline */
export function mappedSqft(p: Pick<TrayParcel, 'geometry'>): number | null {
  const g = p.geometry as { type?: string; coordinates?: unknown } | null;
  if (!g || (g.type !== 'Polygon' && g.type !== 'MultiPolygon') || !Array.isArray(g.coordinates)) return null;
  try {
    const sqm = area({ type: 'Feature', properties: {}, geometry: g } as never);
    return Number.isFinite(sqm) && sqm > 0 ? sqm * SF_PER_SQM : null;
  } catch {
    return null;
  }
}

/** The combined area: mapped where an outline exists, else the record's SF, else deeded acres; says which it used */
export function combinedArea(parcels: TrayParcel[]): { sqft: number; acres: number; source: 'mapped' | 'mixed' | 'record' | null } {
  let sqft = 0, mapped = 0, other = 0;
  for (const p of parcels) {
    const m = mappedSqft(p);
    const v = m ?? (p.sqft > 0 ? p.sqft : p.deeded_acres > 0 ? p.deeded_acres * SF_PER_ACRE : 0);
    if (v <= 0) continue;
    sqft += v;
    if (m != null) mapped++; else other++;
  }
  const source = mapped && !other ? 'mapped' : mapped && other ? 'mixed' : other ? 'record' : null;
  return { sqft, acres: sqft / SF_PER_ACRE, source };
}

interface AssemblyState {
  /** true while the tray is collecting parcels: a map click adds instead of opening the drawer */
  active: boolean;
  parcels: TrayParcel[];
  /** the assemblage dialog (the tray's Continue) is open */
  reviewing: boolean;
  /** the parcel the tray started from, and the map view at that moment: Cancel returns to both */
  origin: Record<string, unknown> | null;
  startCamera: Camera | null;
  /** set by Cancel; the map and the drawer restore from it */
  restore: { origin: Record<string, unknown> | null; camera: Camera | null; at: number } | null;
  start: (seed?: Record<string, unknown> | null) => void;
  add: (row: Record<string, unknown>) => boolean;
  remove: (id: string) => void;
  /** discard the selection and go back to the parcel and view from before it */
  cancel: () => void;
  /** the selection was used (planned as one site, added to a project): clear it without going back */
  finish: () => void;
  review: (open: boolean) => void;
}

export const useAssembly = create<AssemblyState>((set, get) => ({
  active: false,
  parcels: [],
  reviewing: false,
  origin: null,
  startCamera: null,
  restore: null,
  start: (seed) => {
    const first = seed ? toTrayParcel(seed) : null;
    set(s => ({
      active: true,
      parcels: first && !s.parcels.some(p => p.id === first.id) ? [first, ...s.parcels] : s.parcels,
      // the first start remembers where the user was; a later start (from the dialog) keeps that
      origin: s.active ? s.origin : (seed ?? null),
      startCamera: s.active ? s.startCamera : lastCamera(),
    }));
  },
  add: (row) => {
    const p = toTrayParcel(row);
    if (!p || get().parcels.some(x => x.id === p.id)) return false;
    set(s => ({ parcels: [...s.parcels, p] }));
    return true;
  },
  remove: (id) => set(s => ({ parcels: s.parcels.filter(p => p.id !== id) })),
  cancel: () => set(s => ({
    active: false, parcels: [], reviewing: false, origin: null, startCamera: null,
    restore: s.active || s.reviewing ? { origin: s.origin, camera: s.startCamera, at: Date.now() } : null,
  })),
  finish: () => set({ active: false, parcels: [], reviewing: false, origin: null, startCamera: null, restore: null }),
  review: (open) => set({ reviewing: open }),
}));

/** The bounding box of the parcels' outlines, [[west, south], [east, north]]; null when none has one */
export function combinedBounds(geoms: unknown[]): [[number, number], [number, number]] | null {
  let w = Infinity, so = Infinity, e = -Infinity, n = -Infinity;
  const walk = (c: unknown): void => {
    if (!Array.isArray(c)) return;
    if (typeof c[0] === 'number' && typeof c[1] === 'number') {
      const [x, y] = c as [number, number];
      if (Number.isFinite(x) && Number.isFinite(y)) { w = Math.min(w, x); e = Math.max(e, x); so = Math.min(so, y); n = Math.max(n, y); }
      return;
    }
    c.forEach(walk);
  };
  for (const g of geoms) walk((g as { coordinates?: unknown } | null)?.coordinates);
  return Number.isFinite(w) ? [[w, so], [e, n]] : null;
}
