import type { HomeAssignment } from './carry';

export const recoveryLifetime = 24 * 60 * 60 * 1000;
const prefix = 'optimizer.home-choices.v1:';
export type Draft = { at: number; list: HomeAssignment[] };

export function recoveryKey(actor: string, parcel: string, revision: string) {
  return prefix + JSON.stringify([actor, parcel, revision]);
}

const text = (v: unknown) => typeof v === 'string' && !!v.trim();
const point = (v: unknown) => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite);

function valid(a: HomeAssignment) {
  if (!a || !text(a.designId) || !text(a.lotLabel) || !point(a.lotCentre) ||
    !Number.isFinite(a.lotAreaSf) || a.lotAreaSf <= 0 ||
    ![undefined, 'stock', 'concept'].includes(a.kind) ||
    ![undefined, 'verified', 'study'].includes(a.intent) ||
    ![undefined, 'attached', 'detached'].includes(a.scope) ||
    (a.lock !== undefined && typeof a.lock !== 'boolean')) return false;
  const id = a.identity;
  if (id === undefined) return !a.lock;
  if (!id || !text(id.assetVersion) || !text(id.elevation) ||
      (id.modelFingerprint !== undefined && !text(id.modelFingerprint)) ||
      !['none', 'left-right'].includes(id.mirror)) return false;
  return id.placement === 'frame'
    ? point(id.origin3857) && point(id.axis3857)
    : id.placement === 'stock-footprint' && Number.isFinite(id.rotationDeg) &&
      Array.isArray(id.footprint3857) && id.footprint3857.length >= 3 && id.footprint3857.every(point);
}

export function readChoices(key: string): Draft | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const draft: Draft = JSON.parse(raw);
    const age = Date.now() - draft.at;
    if (Number.isFinite(draft.at) && age >= 0 && age < recoveryLifetime &&
      Array.isArray(draft.list) && draft.list.length && draft.list.every(valid)) return draft;
    localStorage.removeItem(key);
  } catch { /* Invalid JSON or unavailable browser storage. */ }
  return null;
}

export function pruneChoices() {
  // Include old revisions that may never be reopened. Only inspect our namespace.
  try {
    Object.keys(localStorage).filter(key => key.startsWith(prefix)).forEach(readChoices);
  } catch { /* Storage is optional. */ }
}

export function writeChoices(key: string, list: HomeAssignment[]): boolean {
  try {
    if (!list.length) localStorage.removeItem(key);
    else if (list.every(valid)) localStorage.setItem(key, JSON.stringify({ at: Date.now(), list }));
    else return false;
    return true;
  } catch {
    return false;
  }
}

export function sameLot(a: HomeAssignment, b: HomeAssignment) {
  return (a.scope ?? 'detached') === (b.scope ?? 'detached') &&
    Math.hypot(a.lotCentre[0] - b.lotCentre[0], a.lotCentre[1] - b.lotCentre[1]) < 0.5;
}
