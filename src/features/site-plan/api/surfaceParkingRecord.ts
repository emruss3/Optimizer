/**
 * The parking record of a surface-parked apartment plan (NUM-9 for surface plans; 1011 21st Ave N, fid 487850, where
 * the page said "95 drawn, 67 reachable from the street, 30 in the preliminary bay-fit estimate, 20 meet the modeled
 * surface screen" in the header and "20 / 108 modeled" in the KPI strip for one plan).
 *
 * The workspace reads a surface plan's parking in three steps, each on the stalls the one before it kept:
 *
 *   reachable   bays whose drive connects to the street (api/mfAccess), the drive's holes included
 *   fitted      the stalls each bay holds at 9 x 18 ft in rows opening onto a drive aisle (api/stallTakeoff)
 *   screened    each fitted stall with its own 24 ft clear aisle on drawn pavement that connects to the mapped street
 *               (api/surfaceParkingEvidence)
 *
 * The drawn count is the plan's parking; the others say how much of it is shown to work, and every drawn stall that
 * does not pass is named with why (`stallsScreenFailures`). Exported so the workspace and the tie-out run one reading.
 */
import type { Element, SiteMetrics } from '../../../engine/types';
import { collectDrives, mfAccessSummary, ringOf, type MfAccessSummary } from './mfAccess';
import { STALL, stallTakeoff, surfaceBayChecks, type StallTakeoff } from './stallTakeoff';
import { surfaceParkingEvidence } from './surfaceParkingEvidence';
import { requiredByCode } from './parkingRequired';

type Evidence = NonNullable<ReturnType<typeof surfaceParkingEvidence>>;

export interface SurfaceParkingReading {
  access: MfAccessSummary;
  takeoff: StallTakeoff | null;
  evidence: Evidence | null;
  /** stalls on bays a car reaches, when access cuts some drawn bays off; null when every bay is reached */
  usable: number | null;
}

/** Ground feet per plan unit (EPSG:3857 metres) at the parcel's latitude. */
export function ftPerPlanUnit(parcelRing: number[][]): number {
  const y = parcelRing.reduce((a, p) => a + (p[1] ?? 0), 0) / parcelRing.length;
  return Math.cos(2 * Math.atan(Math.exp(y / 6378137)) - Math.PI / 2) / 0.3048;
}

const isEnginePlan = (elements: Element[]) => elements.some(e => e.id.startsWith('mfgen-'));

/** A garage or schematic plate is on the sheet: its stalls are read level by level, not by the surface screen. */
export function facilityOnSheet(elements: Element[]): boolean {
  return elements.some(e => e.type === 'parking' && (e.properties?.structured === true || e.properties?.schematic === true));
}

/** The three readings of the plan's surface parking, as the workspace takes them. */
export function readSurfaceParking(elements: Element[], parcelRing: number[][] | null, streetEdge: number[][] | null): SurfaceParkingReading {
  const access = mfAccessSummary(elements, parcelRing, 3, streetEdge);
  let takeoff: StallTakeoff | null = null;
  if (access.evaluated && access.bayChecks?.length && parcelRing?.length) {
    const bays = surfaceBayChecks(access.bayChecks, elements);
    if (bays.length) {
      const buildings = elements.filter(e => e.type === 'building').map(ringOf).filter((r): r is number[][] => r != null);
      takeoff = stallTakeoff(bays, collectDrives(elements), buildings, parcelRing, ftPerPlanUnit(parcelRing), access.tracedDriveRings);
    }
  }
  const evidence = facilityOnSheet(elements) || !takeoff || !parcelRing?.length ? null
    : surfaceParkingEvidence({ takeoff, elements, parcel: parcelRing, mappedFrontage: streetEdge, ftPerUnit: ftPerPlanUnit(parcelRing) });
  const usable = !isEnginePlan(elements) || access.stallsServed == null || access.stallsStriped == null || access.served >= access.bays
    ? null : access.stallsServed;
  return { access, takeoff, evidence, usable };
}

const n = (v: number) => v.toLocaleString();
const stallWord = (v: number) => `${n(v)} stall${v === 1 ? '' : 's'}`;
/** a 9 ft stall's 24 ft clear aisle, sq ft: more than half of it unpaved is no aisle at all */
const PAD_SF = STALL.widthFt * 24;

/**
 * Every drawn surface stall that does not pass, grouped by why, each with the bays it is on ("the 12-stall bay").
 * Empty when every drawn stall passes; null when the screen did not run or the street connection is not established.
 */
export function surfaceScreenFailures(elements: Element[], reading: SurfaceParkingReading): Array<{ reason: string; stalls: number; bays: string[] }> | null {
  const { takeoff, evidence } = reading;
  if (!takeoff || !evidence || evidence.eligible == null) return null;
  const bayName = (id: string) => {
    const label = takeoff.bays.find(b => b.id === id)?.label ?? (elements.find(e => e.id === id)?.properties?.stalls as number | undefined);
    return label != null ? `the ${label}-stall bay` : 'a bay';
  };
  const groups = new Map<string, { stalls: number; bays: Set<string>; unpavedSf: number }>();
  const add = (reason: string, stalls: number, bay: string, unpavedSf = 0) => {
    if (stalls <= 0) return;
    const g = groups.get(reason) ?? { stalls: 0, bays: new Set<string>(), unpavedSf: 0 };
    g.stalls += stalls;
    g.bays.add(bayName(bay));
    g.unpavedSf = Math.max(g.unpavedSf, unpavedSf);
    groups.set(reason, g);
  };
  const SHORT_AISLE = 'have part of the 24 ft clear aisle in front of them unpaved';
  // stalls a bay is labelled with that do not fit it at 9 x 18 ft
  for (const b of takeoff.bays) if (b.label != null && b.label > b.fitted) add(`do not fit the bay at ${STALL.widthFt} × ${STALL.depthFt} ft`, b.label - b.fitted, b.id);
  for (const r of evidence.receipts) {
    if (r.eligible) continue;
    const why = r.reasons;
    const reason = why.includes('outside-envelope') ? 'stand past the property line'
      : why.includes('blocked') ? 'stand under a building or a closed area'
      : why.includes('overlapping-stall') ? 'overlap another stall'
      : why.includes('stall-size') ? `are smaller than ${STALL.widthFt} × ${STALL.depthFt} ft`
      : why.includes('aisle-clearance')
        ? (r.aisleShortSf ?? PAD_SF) > PAD_SF / 2 ? 'open onto no drive aisle' : SHORT_AISLE
      : why.includes('no-drawn-street-path') ? 'have no drawn drive from their aisle to the street'
      : 'are not shown to work';
    add(reason, 1, r.bayId, r.aisleShortSf ?? 0);
  }
  return [...groups.entries()].map(([reason, g]) => ({
    reason: reason === SHORT_AISLE ? `${reason}, up to ${g.unpavedSf.toLocaleString()} sq ft of its ${PAD_SF} sq ft` : reason,
    stalls: g.stalls, bays: [...g.bays],
  }));
}

/** "1 stall in the 12-stall bay opens onto no drive aisle; 1 stall in the 25-stall bay has part of ..." */
export function screenFailuresLine(failures: ReadonlyArray<{ reason: string; stalls: number; bays: string[] }>): string {
  return failures.map(f => {
    // "do not fit" → "does not fit", "open" → "opens", "have" → "has", "are" → "is", for one stall
    const verb = f.stalls === 1
      ? f.reason.replace(/^do not /, 'does not ').replace(/^open /, 'opens ').replace(/^have part of the 24 ft clear aisle in front of them/, 'has part of the 24 ft clear aisle in front of it').replace(/^have /, 'has ').replace(/^are /, 'is ')
        .replace(/^stand /, 'stands ').replace(/^overlap /, 'overlaps ')
      : f.reason;
    return `${stallWord(f.stalls)} in ${f.bays.join(' and ')} ${verb}`;
  }).join('; ');
}

/**
 * The plan's metrics with the surface reading added: reachable when every bay was traced (or the reachable count when
 * access cuts bays off), fitted, screened, and the stalls that do not pass named. A drawn stall that does not pass
 * leaves the parking needing verification, with the stalls and why in the reason.
 */
export function withSurfaceParking(metrics: SiteMetrics | null, elements: Element[], reading: SurfaceParkingReading): SiteMetrics | null {
  if (!metrics) return metrics;
  const { access, takeoff, evidence, usable } = reading;
  const structuredOrSchematic = elements.some(e => e.type === 'parking'
    && (e.properties?.structured === true || e.properties?.schematic === true || e.properties?.synthesized === true));
  const fitted = takeoff ? { stallsFitted: takeoff.usable } : {};
  const failures = surfaceScreenFailures(elements, reading);
  const screened = evidence ? { stallsEligibleSurface: evidence.eligible, ...(failures ? { stallsScreenFailures: failures } : {}) } : {};
  const short = failures?.reduce((t, f) => t + f.stalls, 0) ?? 0;
  const status = short > 0 && metrics.parkingStatus !== 'not_evaluated'
    ? {
        parkingStatus: 'needs_verification' as const,
        parkingStatusReason: [metrics.parkingStatus === 'needs_verification' ? metrics.parkingStatusReason : null,
          `${stallWord(short)} of the ${n(metrics.stallsDrawn ?? metrics.stallsProvided ?? short)} drawn do not pass the stall and aisle screen: ${screenFailuresLine(failures!)}`]
          .filter(Boolean).join('; '),
      }
    : {};
  if (usable == null) {
    // every drawn bay traced to the street: the reachable count is verified, not merely unknown. A structured garage is
    // not: touching the frontage says nothing of its ramps and aisles (audit 9379472: Main's 252 stalls cannot read
    // verified until routes prove them)
    const traced = !structuredOrSchematic && isEnginePlan(elements) && access.evaluated && access.stallsServed != null && access.served >= access.bays;
    return traced ? { ...metrics, stallsReachable: access.stallsServed as number, ...fitted, ...screened, ...status } : { ...metrics, ...fitted, ...screened, ...status };
  }
  // mfAccess traces the surface bays, not the garage. A partial surface result cannot stand in for the whole site's reachability.
  if (structuredOrSchematic) return metrics;
  // surface plans: adequacy stands on the reachable supply; the count keeps its own name
  return { ...metrics, stallsProvided: usable, stallsReachable: usable, ...fitted, ...screened, ...status };
}

/**
 * The engine's plan-basis line states its stalls as "110/108 stalls": the count its search reached against its target,
 * before the parking was trimmed and redrawn. Beside the plan's record that reads as a third count and a requirement
 * (1011 21st Ave N: "110/108 stalls" over 95 drawn, where the code requires none). The figure is kept and named.
 */
export function reconcileBasisStalls(basis: string, m: Pick<SiteMetrics, 'stallsDrawn' | 'stallsStructured' | 'stallsRequired' | 'parkingRequiredBasis' | 'parkingStatus'> | null | undefined): string {
  if (!m) return basis;
  const drawn = m.stallsDrawn != null || m.stallsStructured != null ? (m.stallsDrawn ?? 0) + (m.stallsStructured ?? 0) : null;
  if (drawn == null) return basis;
  const required = requiredByCode(m);
  return basis.replace(/\b(\d[\d,]*)\s*\/\s*(\d[\d,]*) stalls\b/, (whole, got: string, target: string) => {
    const t = Number(target.replace(/,/g, ''));
    const g = Number(got.replace(/,/g, ''));
    if (g === drawn && required === t) return whole;
    const against = required === 0 ? `a ${t.toLocaleString()}-stall market target; none required by code`
      : required === t ? `${t.toLocaleString()} required` : `a target of ${t.toLocaleString()}`;
    return `${drawn.toLocaleString()} stalls drawn (the engine's search reached ${g.toLocaleString()} against ${against})`;
  });
}
