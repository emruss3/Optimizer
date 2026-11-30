// The Lanes Phase 1 reference block (photoreal environment order, step 1): the 20 recorded unit envelopes
// (qa/sites/the-lanes/phase1-envelopes.json) turned into a plan the product draws through its normal path.
// Every home is placed with commitConcept, exactly as the Home Studio places one.
//
// Evidence, by layer (kept on each element as `evidence`):
//  - recorded: the envelopes (house pads), the common element and the alley between the rows (parcel layer).
//  - catalogue: West Heiman B2, E2 and F2 from the architect's unit sheets; types A, C, D, G and H from the architect's
//    06/17/2025 presentation plans and elevations (program and street face; room positions schematic).
//  - inferred: the street sections (yard, sidewalk, strip, pavement). The parcel layer bounds them, the curb lines
//    are not surveyed: Edith Circle inside the 60 ft common-element band and the east turning circle, Hudson Way in
//    the master parcel north of the 10 ft yard.
import polygonClipping from 'polygon-clipping';
import type { Element } from '../../../engine/types';
import { geom2274To4326 } from '../../../utils/tnStatePlane';
import { feature4326To3857 } from '../../../utils/reproject';
import { commitConcept } from './carry';
import { WEST_HEIMAN_IDS, WEST_HEIMAN_TYPE_IDS } from './westHeimanDesigns';
import { LANES_GOVERNING } from './theLanesRoute';

type P = [number, number];
export interface LanesUnit { index: number; address: string; type: string; hand: string; parcelNumber: string; ring2274: P[] }
export interface LanesBlockData { commonElement: { outer2274: P[] }; masterParcel?: { outer2274: P[] }; units: LanesUnit[] }

/** The inferred street section, feet out from the row's front line. */
export const STREET_SECTION = { yardFt: 10, sidewalkFt: 5, stripFt: 5, pavementFt: 24 };
/** Catalogue design for each recorded type; the rest are stand-ins. */
const BY_TYPE: Record<string, string> = { B: WEST_HEIMAN_IDS[0], E: WEST_HEIMAN_IDS[1], F: WEST_HEIMAN_IDS[2], ...WEST_HEIMAN_TYPE_IDS };
/** Types whose design carries its own program and street face from the 06/17/2025 presentation set, with room positions
 *  after the nearest catalogue plan (housing/westHeimanDesigns): schematic plans, not stand-ins. */
const SCHEMATIC_PLAN = new Set(Object.keys(WEST_HEIMAN_TYPE_IDS));
const STAND_IN = WEST_HEIMAN_IDS[0];

export interface LanesBlock {
  elements: Element[];
  /** The site boundary placement checks against, EPSG:3857: the project, the common element and the master parcel. */
  site: Element['geometry'];
  homes: Array<{ index: number; address: string; type: string; designId: string; standIn: boolean; schematicPlan: boolean; placed: boolean; reason?: string }>;
}

const sub = (a: P, b: P): P => [a[0] - b[0], a[1] - b[1]];
const dot = (a: P, b: P) => a[0] * b[0] + a[1] * b[1];

function to3857(ring: P[]): number[][] {
  const closed = ring[0]![0] === ring[ring.length - 1]![0] && ring[0]![1] === ring[ring.length - 1]![1] ? ring : [...ring, ring[0]!];
  const g = feature4326To3857(geom2274To4326({ type: 'Polygon', coordinates: [closed] } as never) as never) as { coordinates: number[][][] };
  return g.coordinates[0]!;
}

/** Least-squares circle through points (Kasa): the east turning circle from the common element's arc. */
function fitCircle(pts: P[]): { c: P; r: number } {
  const n = pts.length, mx = pts.reduce((s, p) => s + p[0], 0) / n, my = pts.reduce((s, p) => s + p[1], 0) / n;
  let suu = 0, suv = 0, svv = 0, suuu = 0, svvv = 0, suvv = 0, svuu = 0;
  for (const [x, y] of pts) {
    const u = x - mx, v = y - my;
    suu += u * u; suv += u * v; svv += v * v; suuu += u * u * u; svvv += v * v * v; suvv += u * v * v; svuu += v * u * u;
  }
  const a = (suuu + suvv) / 2, b = (svvv + svuu) / 2, det = suu * svv - suv * suv;
  const uc = (a * svv - b * suv) / det, vc = (b * suu - a * suv) / det;
  return { c: [mx + uc, my + vc], r: Math.sqrt(uc * uc + vc * vc + (suu + svv) / n) };
}

export function buildLanesBlock(data: LanesBlockData): LanesBlock {
  const units = [...data.units].sort((a, b) => a.index - b.index);
  // the rows' frame: u along the rows (west to east), n across them (south to north), from a south-row envelope
  const ref = units.find(u => u.ring2274.length === 5)!.ring2274;
  const e0 = sub(ref[1]!, ref[0]!), len0 = Math.hypot(...e0);
  let uAx: P = [e0[0] / len0, e0[1] / len0];
  if (Math.abs(uAx[0]) < Math.abs(uAx[1])) uAx = [uAx[1], -uAx[0]];
  if (uAx[0] < 0) uAx = [-uAx[0], -uAx[1]];
  const nAx: P = [-uAx[1], uAx[0]];
  const O = ref[0]!;
  const toUN = (p: P): P => [dot(sub(p, O), uAx), dot(sub(p, O), nAx)];
  const fromUN = (u: number, n: number): P => [O[0] + uAx[0] * u + nAx[0] * n, O[1] + uAx[1] * u + nAx[1] * n];
  const rectUN = (u0: number, u1: number, n0: number, n1: number): P[] => [fromUN(u0, n0), fromUN(u1, n0), fromUN(u1, n1), fromUN(u0, n1), fromUN(u0, n0)];

  const ext = units.map(u => {
    const q = u.ring2274.map(toUN);
    return { u, u0: Math.min(...q.map(p => p[0])), u1: Math.max(...q.map(p => p[0])), n0: Math.min(...q.map(p => p[1])), n1: Math.max(...q.map(p => p[1])) };
  });
  const midN = (Math.min(...ext.map(e => e.n0)) + Math.max(...ext.map(e => e.n1))) / 2;
  const south = ext.filter(e => (e.n0 + e.n1) / 2 < midN).sort((a, b) => a.u0 - b.u0);
  const north = ext.filter(e => (e.n0 + e.n1) / 2 >= midN).sort((a, b) => a.u0 - b.u0);
  const sFront = Math.min(...south.map(e => e.n0)), sBack = Math.max(...south.map(e => e.n1));
  const nBack = Math.min(...north.map(e => e.n0)), nFront = Math.max(...north.map(e => e.n1));
  const west = Math.min(...ext.map(e => e.u0)), east = Math.max(...ext.map(e => e.u1));

  // the east turning circle, from the common element's arc (its points east of the rows)
  const arc = data.commonElement.outer2274.filter(p => toUN(p)[0] > east + 40);
  const circle = fitCircle(arc);
  const cUN = toUN(circle.c), paveR = circle.r - 8;
  const disc: P[] = Array.from({ length: 33 }, (_, i) => {
    const t = (i / 32) * Math.PI * 2;
    return fromUN(cUN[0] + Math.cos(t) * paveR, cUN[1] + Math.sin(t) * paveR);
  });

  const S = STREET_SECTION, kerb = S.yardFt + S.sidewalkFt + S.stripFt;
  const union = (first: P[], ...rest: P[][]): P[] => {
    const out = polygonClipping.union([first], ...rest.map(r => [r] as polygonClipping.Polygon));
    return (out[0]![0] as P[]);
  };
  const edith = union(rectUN(west - 30, cUN[0], sFront - kerb - S.pavementFt, sFront - kerb), disc);
  const alley = union(rectUN(west - 6, cUN[0], sBack, nBack), disc);
  const hudson = rectUN(west - 30, east + 30, nFront + kerb, nFront + kerb + S.pavementFt);

  const el = (id: string, name: string, type: Element['type'], ring: P[], properties: Record<string, unknown>): Element => ({
    id, name, type, geometry: { type: 'Polygon', coordinates: [to3857(ring)] }, properties: properties as Element['properties'],
    metadata: { createdAt: '', updatedAt: '', source: 'reference' },
  } as unknown as Element);

  const elements: Element[] = [
    el('lanes-edith-circle', 'Edith Circle', 'road', edith, { evidence: 'inferred: inside the 60 ft common-element band and its east turning circle' }),
    el('lanes-alley', 'Private alley', 'road', alley, { kind: 'alley', surface: 'pervious pavers', evidence: 'recorded: the 24.4 ft between the rows (A1.01 legend: pervious paver / private alley); joins the turning circle' }),
    el('lanes-hudson-way', 'Hudson Way', 'road', hudson, { evidence: 'inferred: in the master parcel north of the 10 ft yard (not yet recorded)' }),
    el('lanes-sidewalk-edith', 'Sidewalk (Edith Circle)', 'circulation', rectUN(west - 30, east + 6, sFront - S.yardFt - S.sidewalkFt, sFront - S.yardFt), { evidence: 'inferred' }),
    el('lanes-sidewalk-hudson', 'Sidewalk (Hudson Way)', 'circulation', rectUN(west - 30, east + 30, nFront + S.yardFt, nFront + S.yardFt + S.sidewalkFt), { evidence: 'inferred' }),
    // the street right-of-way from the yard line to the far curb: the front walks cross it to the street
    el('lanes-row-edith', 'Right-of-way', 'other', rectUN(west - 30, east + 6, sFront - kerb - S.pavementFt, sFront - S.yardFt), { kind: 'row', street: 'Edith Circle', evidence: 'inferred' }),
    el('lanes-row-hudson', 'Right-of-way', 'other', rectUN(west - 30, east + 30, nFront + S.yardFt, nFront + kerb + S.pavementFt), { kind: 'row', street: 'Hudson Way', evidence: 'inferred' }),
  ];
  // each lot runs to the midpoints with its neighbours, and from its yard edge to the alley line
  for (const row of [south, north]) {
    const isSouth = row === south;
    row.forEach((e, i) => {
      const prev = row[i - 1], next = row[i + 1];
      const u0 = prev ? (prev.u1 + e.u0) / 2 : e.u0 - 3, u1 = next ? (e.u1 + next.u0) / 2 : e.u1 + 3;
      // to the alley line, so the garage apron is on the lot all the way to the alley
      const lot = isSouth ? rectUN(u0, u1, sFront - S.yardFt, sBack) : rectUN(u0, u1, nBack, nFront + S.yardFt);
      const props = { address: e.u.address, unitIndex: e.u.index, parcelNumber: e.u.parcelNumber, recordedType: e.u.type, hand: e.u.hand };
      elements.push(el(`lanes-lot-${e.u.index}`, `Lot ${e.u.index}`, 'other', lot, { ...props, homeSetbacksFt: { front: 0, rear: 0, side: 0 }, evidence: 'recorded envelope with its front yard' }));
      elements.push(el(`lanes-house-${e.u.index}`, `House ${e.u.index}`, 'building', e.u.ring2274, { ...props, house: true, lotId: `lanes-lot-${e.u.index}`, heightFt: 38, evidence: 'recorded envelope (081140E… unit parcel)' }));
    });
  }

  // the project boundary: the common element alone stops 10 ft past the north row, where Hudson Way's land begins
  const boundary = data.masterParcel ? union(data.commonElement.outer2274, data.masterParcel.outer2274) : data.commonElement.outer2274;
  const site: Element['geometry'] = { type: 'Polygon', coordinates: [to3857(boundary)] } as Element['geometry'];
  let plan = elements;
  const homes: LanesBlock['homes'] = [];
  for (const u of units) {
    const designId = BY_TYPE[u.type] ?? STAND_IN, standIn = !BY_TYPE[u.type];
    const houseId = `lanes-house-${u.index}`;
    const r = commitConcept(designId, houseId, plan, site);
    if (r.ok) {
      // Mark as-recorded / illustrative placement (not a verified SP fit). Stable lotId already on the pad.
      plan = r.elements.map((el) => {
        if (el.id !== houseId) return el;
        return {
          ...el,
          properties: {
            ...el.properties,
            housingAssignmentSource: 'recorded',
            housingPlacementKind: 'recorded',
            housingPlacementStatus: 'schematic',
            housingStandIn: standIn,
            recordedType: u.type,
            unitIndex: u.index,
            parcelNumber: u.parcelNumber,
            housingFitReason: standIn
              ? `As-recorded type ${u.type}: no catalogue sheet — stand-in ${designId} (illustrative; SP ${LANES_GOVERNING.sp} not loaded)`
              : `As-recorded type ${u.type} → catalogue study ${designId} (illustrative placement; SP ${LANES_GOVERNING.sp} not loaded)`,
          },
        };
      });
    }
    homes.push({
      index: u.index,
      address: u.address,
      type: u.type,
      designId,
      standIn,
      schematicPlan: SCHEMATIC_PLAN.has(u.type),
      placed: r.ok,
      ...(r.ok ? {} : { reason: r.reason }),
    });
  }
  return { elements: plan, site, homes };
}
