/**
 * A built 3D model is kept when its view goes away, and taken back when the same plan is shown the same way again (3D
 * audit, 12-10; owner, 12-10: "make the 3d model faster"). Leaving 3D for the 2D plan and coming back graded the site and
 * built every surface again: 10 to 12 s on the live site, 28 s on a 147-lot plan, with the page frozen meanwhile. Review
 * to Rendering and back, and Plan lines on and off, did the same. Now the second time is the cost of handing the model to
 * the graphics card.
 *
 * A model belongs to the data it was built from (the same object, so nothing stale can be shown) and to the options that
 * shape it. Only models of the newest data are kept, at most PARK_MAX of them, for PARK_TTL_MS after they were last on
 * screen; a parked model holds no graphics memory (SiteModel.releaseGpu).
 */
export interface Parkable { dispose(): void }

export const PARK_TTL_MS = 180_000;
/** Two looks of one plan (Review and Rendering). One where the device reports little memory. */
export const parkMax = (): number => {
  const gb = typeof navigator !== 'undefined' ? (navigator as { deviceMemory?: number }).deviceMemory : undefined;
  return gb != null && gb < 4 ? 1 : 2;
};

interface Slot<M extends Parkable> { data: object; key: string; model: M; timer: ReturnType<typeof setTimeout> | null }

export function createModelPark<M extends Parkable>(opts: { max?: () => number; ttlMs?: number } = {}) {
  const slots: Array<Slot<M>> = [];
  const drop = (s: Slot<M>) => {
    const i = slots.indexOf(s);
    if (i < 0) return;
    slots.splice(i, 1);
    if (s.timer != null) clearTimeout(s.timer);
    s.model.dispose();
  };
  return {
    /** The parked model built from this data with these options, or null. Models of any other data are let go: the plan changed. */
    take(data: object, key: string): M | null {
      for (const s of [...slots]) if (s.data !== data) drop(s);
      const s = slots.find(x => x.key === key);
      if (!s) return null;
      slots.splice(slots.indexOf(s), 1);
      if (s.timer != null) clearTimeout(s.timer);
      return s.model;
    },
    /** Keeps a model that left the screen. The caller has already released its graphics memory. */
    park(data: object, key: string, model: M): void {
      for (const s of [...slots]) if (s.data !== data || s.key === key) drop(s);
      const slot: Slot<M> = { data, key, model, timer: null };
      const ttl = opts.ttlMs ?? PARK_TTL_MS;
      if (ttl > 0 && Number.isFinite(ttl)) slot.timer = setTimeout(() => drop(slot), ttl);
      slots.push(slot);
      const max = Math.max(1, (opts.max ?? parkMax)());
      while (slots.length > max) drop(slots[0]!);
    },
    clear(): void { for (const s of [...slots]) drop(s); },
    size: (): number => slots.length,
  };
}

/**
 * A value remembered past the component that made it: the same inputs (by identity, in order) give back the same object.
 * The 3D view's model data is made from the plan's elements, terrain and surroundings; made again on every mount it was a
 * new object each time, and everything keyed on it (the grading, the parked model) missed.
 */
export const KEPT_MAX = 3;
/** (the last KEPT_MAX sets of inputs per slot are kept: a plan shown again after another is found again, its grading and its
 *  ground mesh with it, which are kept on the data object; terrain gradeMassingSite, builtFromGrade) */
export function createKeptMemo(max = KEPT_MAX) {
  const kept = new Map<string, Array<{ deps: readonly unknown[]; value: unknown }>>();
  return function keptMemo<T>(slot: string, deps: readonly unknown[], make: () => T): T {
    const list = kept.get(slot) ?? [];
    const at = list.findIndex(hit => hit.deps.length === deps.length && hit.deps.every((d, i) => Object.is(d, deps[i])));
    if (at >= 0) {
      const hit = list[at]!;
      list.splice(at, 1);
      list.unshift(hit);
      return hit.value as T;
    }
    const value = make();
    list.unshift({ deps, value });
    list.length = Math.min(list.length, Math.max(1, max));
    kept.set(slot, list);
    return value;
  };
}
