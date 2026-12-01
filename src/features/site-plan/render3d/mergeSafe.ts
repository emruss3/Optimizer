/**
 * Merge geometries that may not share the same attributes or indexing (live console, 12-01: "mergeGeometries() failed
 * with geometry at index 250. Make sure all geometries have the same number of attributes" — three.js then returns
 * null and the whole group of parts, a material's worth of the model, is not drawn).
 *
 * Keeps the attributes every piece has (position always), and makes every piece non-indexed when the pieces disagree
 * on indexing, so the merge cannot fail on shape alone.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export function mergeSafe(list: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  const parts = list.filter(g => g && g.getAttribute('position'));
  if (!parts.length) return null;
  if (parts.length === 1) return parts[0]!.clone();
  const names = Object.keys(parts[0]!.attributes).filter(n => parts.every(g => !!g.getAttribute(n) && g.getAttribute(n).itemSize === parts[0]!.getAttribute(n).itemSize));
  const indexed = parts.map(g => !!g.index);
  const mixedIndex = indexed.some(Boolean) && !indexed.every(Boolean);
  const ready = parts.map(g => {
    let h = mixedIndex && g.index ? g.toNonIndexed() : g.clone();
    for (const n of Object.keys(h.attributes)) if (!names.includes(n)) h.deleteAttribute(n);
    // morph attributes must match too; none of the scene's parts rely on them
    h.morphAttributes = {};
    if (h.groups.length) h.clearGroups();
    return h;
  });
  const merged = mergeGeometries(ready, false);
  ready.forEach(g => g.dispose());
  return merged;
}
