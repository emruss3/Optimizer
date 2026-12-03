import polygonClipping from 'polygon-clipping';
import type { Element } from '../../../engine/types';
import { createGroundFrame, polygonArea } from '../scene/frame';
import { outdoorAmenityKind } from '../scene/outdoorAmenity';
import { fitPool } from '../ui/architecture/pool';

/** Expand small pool reservations only inside a named, modeled garage court.
 * Reclassify that part of the court as deck on the shared plan, not just in 3D. */
export function expandLargePoolDeck(elements: Element[], units: number | null, parcelRing?: number[][] | null): boolean {
  if (units == null || units < 120) return false;
  const pools = elements.filter(e => e.properties?.poolLevel === 'garage-deck' &&
    outdoorAmenityKind(e.name, e.properties?.outdoor, e.properties?.outdoorUse) === 'pool');
  const courts = elements.filter(e => e.type === 'greenspace' && !e.properties?.atGrade &&
    e.properties?.role !== 'at_grade_courtyard' && (e.properties?.role === 'podium_deck_courtyard' || /court.*(deck|garage)|podium.*court/i.test(e.name)));
  if (pools.length !== 1 || !courts.length) return false;
  const pool = pools[0]!;
  const originalSf = Number(pool.properties?.areaSqFt);
  const ring = pool.geometry.coordinates[0];
  if (!(originalSf > 0 && originalSf < 3200) || !ring || ring.length !== 5 || pool.geometry.coordinates.length !== 1) return false;
  const corners = ring.slice(0, 4);
  const ox = corners.reduce((sum, v) => sum + v[0]!, 0) / 4;
  const oy = corners.reduce((sum, v) => sum + v[1]!, 0) / 4;
  const project = (rings: number[][][]) => rings.map(r => r.map(([x, y]) => [x! - ox, y! - oy])) as polygonClipping.Polygon;
  const place = (rings: polygonClipping.Polygon) => rings.map(r => r.map(([x,y]) => [x + ox,y + oy]));
  const measure = (parts: polygonClipping.MultiPolygon) => parts.reduce((s, r) => s + polygonArea(r), 0);
  const old = project(pool.geometry.coordinates);
  const oldArea = polygonArea(old);
  if (!(oldArea > 1)) return false;
  const targetSf = Math.min(4800, Math.max(3600, 28 * units));
  const scaled = (s: number, dx: number, dy: number) =>
    [old[0]!.map(([x,y]) => [s * x + dx, s * y + dy])] as polygonClipping.Polygon;
  // A corner-set pool may need to extend toward the middle of its court.
  // Only try small shifts, and keep every bit of the original reservation.
  const [a,b,,d] = old[0]!;
  const frame = createGroundFrame(ox, oy);
  const toLocal = (rings: polygonClipping.Polygon) => place(rings).map(r => r.map(frame.toMeters));
  const priorBasin = fitPool(toLocal(old));
  const aligned = (() => {
    const x = b![0] - a![0], y = b![1] - a![1], u = d![0] - a![0], v = d![1] - a![1];
    const w = Math.hypot(x, y), h = Math.hypot(u, v);
    return w > 1 && h > 1 && Math.abs(x * u + y * v) / (w * h) < .025
      && Math.abs(w * h / oldArea - 1) < .025 ? { x, y, u, v, w, h } : null;
  })();
  const shifts = [0, .15, -.15, .23, -.23].flatMap(u => [0, .15, -.15].map(v =>
    [u * (b![0] - a![0]) + v * (d![0] - a![0]), u * (b![1] - a![1]) + v * (d![1] - a![1])] as const));
  try {
    const garages = elements.filter(e => e.type === 'parking' && e.properties?.structured === true)
      .filter(e => measure(polygonClipping.difference(old, project(e.geometry.coordinates))) < 0.1);
    if (garages.length !== 1) return false;
    const support = project(garages[0]!.geometry.coordinates);
    const parcel = parcelRing ? project([parcelRing]) : null;
    const blockers = elements.filter(e => e !== pool && e !== garages[0] &&
      (e.type === 'building' || e.type === 'parking' || e.type === 'parking-bay' || e.type === 'parking-aisle' ||
        e.type === 'road' || e.type === 'circulation' ||
        (e.type === 'greenspace' && (e.properties?.hazardKind || e.properties?.constraintSource)))).map(e => project(e.geometry.coordinates));
    for (const court of courts) {
      const green = project(court.geometry.coordinates);
      const courtFootprint = [green[0]!] as polygonClipping.Polygon;
      if (measure(polygonClipping.difference(old, courtFootprint)) > 0.1) continue;
      const [xmin, xmax, ymin, ymax] = [0, 1].flatMap(i => {
        const range = green[0]!.map(q => q[i]!);
        return [Math.min(...range), Math.max(...range)];
      });
      const courtBoundsFit = (outline: polygonClipping.Polygon) => outline[0]!.every(([x,y]) =>
        x >= xmin! - .4 && x <= xmax! + .4 && y >= ymin! - .4 && y <= ymax! + .4);
      const podium = court.properties?.role === 'podium_deck_courtyard';
      // Stretch each axis independently. A courtyard often has room for the
      // second chair aisle without room to grow equally in both directions.
      function* podiumCandidates() {
        if (!aligned) return;
        const { x, y, u, v, w, h } = aligned;
        for (const sf of [targetSf, targetSf * .9, targetSf * .8, targetSf * .7, targetSf * .6, targetSf * .5, targetSf * .4]) {
          if (sf < Math.max(2300, originalSf * 1.2)) continue;
          const ratio = sf / originalSf;
          const equal = Math.sqrt(ratio);
          const widths = [...new Set([equal, 1.0, 1.12, 1.25, 1.45, 1.7, 2, ratio])];
          for (const sx of widths) {
            if (sx > ratio) continue;
            const sy = ratio / sx;
            for (const ax of [0, -.88, .88, -.44, .44]) for (const ay of [0, -.88, .88, -.44, .44]) {
              const mx = ax * (sx - 1) / 2, my = ay * (sy - 1) / 2;
              const shape = (extra: number): polygonClipping.Polygon => {
                const rx = sx / 2 + extra / w, ry = sy / 2 + extra / h;
                return [[[-rx,-ry],[rx,-ry],[rx,ry],[-rx,ry],[-rx,-ry]]
                  .map(([a,b]) => [(a! + mx) * x + (b! + my) * u, (a! + mx) * y + (b! + my) * v])];
              };
              yield { deck: shape(0), clear: shape(Math.min(w, h) * .065) };
            }
          }
        }
      }
      function* wrapCandidates() {
        for (const ratio of [1, .9, .8, .7]) for (const [dx,dy] of shifts) {
          const desired = targetSf * ratio;
          if (desired < 3000 || desired < originalSf * 1.35) continue;
          const scale = Math.sqrt(desired / originalSf);
          yield { deck: scaled(scale, dx, dy), clear: scaled(scale * 1.10, dx, dy) };
        }
      }
      for (const {deck, clear} of podium ? podiumCandidates() : wrapCandidates()) {
        if ((podium && !courtBoundsFit(clear)) || measure(polygonClipping.difference(old, deck)) > 0.1) continue;
        if (measure(polygonClipping.difference(clear, courtFootprint)) > 0.1 ||
          measure(polygonClipping.difference(clear, support)) > 0.1 ||
          (parcel && measure(polygonClipping.difference(clear, parcel)) > 0.1) ||
          blockers.some(b => measure(polygonClipping.intersection(clear, b)) > 0.1)) continue;
        const added = polygonClipping.difference(deck, old);
        // Do not fill any other opening in the courtyard or sever its remaining greenspace.
        if (measure(polygonClipping.difference(added, green)) > 0.1) continue;
        const rest = polygonClipping.difference(green, deck);
        if (rest.length !== 1 || measure(rest) < polygonArea(green) * .65) continue;
        // Do not enlarge a reservation just to draw the same compact kit.
        // Preserve at least the existing water area while adding the second row.
        if (podium) {
          const fit = fitPool(toLocal(deck), true);
          if (!fit || (priorBasin && fit.w * fit.d + 0.01 < priorBasin.w * priorBasin.d)) continue;
        }
        const areaSqFt = Math.round(polygonArea(deck) / oldArea * originalSf);
        const taken = Math.round((polygonArea(green) - measure(rest)) / oldArea * originalSf);
        const greenSf = Number(court.properties?.areaSqFt);
        pool.geometry = { type: 'Polygon', coordinates: place(deck) };
        pool.properties = { ...pool.properties, areaSqFt, poolDeckSizing: podium ? 'podium-furnished-fit' : 'large-courtyard-fit' };
        court.geometry = { type: 'Polygon', coordinates: place(rest[0]!) };
        if (Number.isFinite(greenSf)) court.properties = { ...court.properties, areaSqFt: Math.max(0, greenSf - taken) };
        return true;
      }
    }
  } catch { /* a malformed or ambiguous reservation is left unchanged */ }
  return false;
}
