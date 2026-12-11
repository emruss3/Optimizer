// The designed street profiles as a civil sheet reads them (audit 99ebcc9, item 3: "show existing and proposed station
// lines together, revisions and design assumptions, tie-in/junction checks and cut/fill limits. Match 3D and civil
// profile on the same accepted geometry"). Read from the Grade the 3D view stands on (terrain gradeMassingSite), so the
// Profile tab, the section and the 3D view are one design. Feet and NAVD88 feet; stations along each centre line.
import { extent } from './extent';
import { STREET_STANDARDS, type StreetProfile } from './streetDesign';
import type { Terrain } from './terrain';

const FT = 0.3048;

export interface ProfileStation {
  /** distance along the centre line, ft */
  stationFt: number;
  /** existing and finished grade on the centre line, NAVD88 ft */
  egFt: number;
  fgFt: number;
  /** finished minus existing: positive is fill, negative is cut, ft */
  cutFillFt: number;
  /** design grade from this station to the next, % (signed: positive rises along the station) */
  gradePct: number | null;
}

export interface ProfileCheck {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
}

export interface DesignedStreetReport {
  id: string;
  /** the plan element the centre line belongs to */
  elementId: string;
  name: string;
  privateLane: boolean;
  lengthFt: number;
  stations: ProfileStation[];
  maxGradePct: number;
  limitPct: number;
  minKCrest: number | null;
  minKSag: number | null;
  flatFt: number;
  deepestCutFt: number;
  deepestFillFt: number;
  junctions: Array<{ stationFt: number; with: string; withName: string; dzFt: number }>;
  checks: ProfileCheck[];
}

const r1 = (v: number) => Math.round(v * 10) / 10;
const r2 = (v: number) => Math.round(v * 100) / 100;

/** The tightest crest and sag curves along a profile, as K (ft of curve per % of grade change). */
export function curveK(design: number[], ds: number): { crest: number | null; sag: number | null } {
  let crest: number | null = null, sag: number | null = null;
  for (let i = 1; i < design.length - 1; i++) {
    const a = ((design[i + 1]! - design[i]!) - (design[i]! - design[i - 1]!)) / ds * 100;
    if (Math.abs(a) <= 0.05) continue;
    const k = (ds / FT) / Math.abs(a);
    if (a < 0) crest = crest == null ? k : Math.min(crest, k); else sag = sag == null ? k : Math.min(sag, k);
  }
  return { crest, sag };
}

/**
 * Each designed street, station by station, with the checks a reviewer runs: the grade limit (10% public, 15% lane),
 * the vertical curves (AASHTO K 19 crest / 37 sag at 30 mph), the drainage minimum (1%), the junctions (the side
 * street holds the through street's elevation), and the cut and fill on the centre line against what a 3:1 tie-in can
 * reach within 60 ft.
 */
export function designedStreetReports(
  profiles: StreetProfile[], zeroFt: number,
  names: (elementId: string) => string, privateLanes: ReadonlySet<string> = new Set(),
  std = STREET_STANDARDS, everyFt = 50,
): DesignedStreetReport[] {
  // an element drawn as several centre lines (a loop and its legs) names each one: "Street · line 2"
  const lines = new Map<string, number>();
  for (const p of profiles) { const el = p.id.replace(/:cl\d+$/, ''); lines.set(el, (lines.get(el) ?? 0) + 1); }
  const nameOf = (id: string) => {
    const el = id.replace(/:cl\d+$/, ''), k = Number(/:cl(\d+)$/.exec(id)?.[1] ?? 0);
    return (lines.get(el) ?? 0) > 1 ? `${names(el)} · line ${k + 1}` : names(el);
  };
  return profiles.map(p => {
    const ds = p.s.length > 1 ? p.s[1]! - p.s[0]! : std.stationM;
    const elev = (v: number) => zeroFt + v / FT;
    const lane = privateLanes.has(p.id);
    const limitPct = (lane ? std.laneMaxGrade : std.maxGrade) * 100;
    const all: ProfileStation[] = p.s.map((s, i) => ({
      stationFt: r1((s - p.s[0]!) / FT),
      egFt: r2(elev(p.ground[i]!)),
      fgFt: r2(elev(p.design[i]!)),
      cutFillFt: r2((p.design[i]! - p.ground[i]!) / FT),
      gradePct: i + 1 < p.s.length ? r2(((p.design[i + 1]! - p.design[i]!) / ds) * 100) : null,
    }));
    // stations a sheet lists: every 50 ft (read between the design's 5 m stations), the ends, and the deepest cut and fill
    const cutAt = all.reduce((b, st, i) => (st.cutFillFt < all[b]!.cutFillFt ? i : b), 0);
    const fillAt = all.reduce((b, st, i) => (st.cutFillFt > all[b]!.cutFillFt ? i : b), 0);
    const lenFt = all[all.length - 1]!.stationFt;
    const at = (ft: number): ProfileStation => {
      const t = (ft * FT) / ds, i = Math.min(all.length - 2, Math.max(0, Math.floor(t))), f = t - i;
      const lerp = (a: number[]) => a[i]! + (a[i + 1]! - a[i]!) * f;
      const eg = lerp(p.ground), fg = lerp(p.design);
      return { stationFt: r1(ft), egFt: r2(elev(eg)), fgFt: r2(elev(fg)), cutFillFt: r2((fg - eg) / FT), gradePct: all[i]!.gradePct };
    };
    const listed: ProfileStation[] = [];
    for (let ft = 0; ft < lenFt - 0.5; ft += everyFt) listed.push(at(ft));
    listed.push(all[all.length - 1]!);
    // the deepest cut and fill are listed as they are; a 50 ft station within a foot of one gives way to it
    for (const extreme of [all[cutAt]!, all[fillAt]!]) {
      const near = listed.findIndex(st => Math.abs(st.stationFt - extreme.stationFt) < 1);
      if (near >= 0) listed[near] = extreme; else listed.push(extreme);
    }
    const stations = listed.sort((a, b) => a.stationFt - b.stationFt);
    const k = curveK(p.design, ds);
    const deepestCutFt = r1(Math.max(0, -Math.min(...all.map(st => st.cutFillFt))));
    const deepestFillFt = r1(Math.max(0, ...all.map(st => st.cutFillFt)));
    const maxGradePct = r2(p.maxGrade * 100);
    const flatFt = Math.round(p.flatM / FT);
    // the longest continuous run flatter than the drainage minimum: a vertical curve's level point is flat for 2·K·min%
    // feet (74 ft at K 37, 1%), which drains along the gutter; a longer level run holds water
    let runFt = 0, longestFt = 0, longestAt = 0;
    for (let i = 1; i < p.design.length; i++) {
      if (Math.abs(p.design[i]! - p.design[i - 1]!) / ds < std.minGrade) { runFt += ds / FT; if (runFt > longestFt) { longestFt = runFt; longestAt = (p.s[i]! - p.s[0]!) / FT - runFt; } }
      else runFt = 0;
    }
    const levelPointFt = 2 * Math.max(std.kSagFt, std.kCrestFt) * std.minGrade * 100 + ds / FT;
    const reachFt = std.tieInReachM / FT;
    const tieDepthFt = reachFt / std.tieInRun;
    const junctions = p.junctions.map(j => ({ stationFt: all[j.at]?.stationFt ?? 0, with: j.with, withName: nameOf(j.with), dzFt: r2(j.dz / FT) }));
    const checks: ProfileCheck[] = [
      { id: 'grade', label: `Grade ≤ ${limitPct}%${lane ? ' (private lane)' : ''}`, ok: maxGradePct <= limitPct + 0.05, detail: `steepest ${maxGradePct}%` },
      { id: 'k_crest', label: `Crest curves K ≥ ${std.kCrestFt}`, ok: k.crest == null || k.crest >= std.kCrestFt - 0.5, detail: k.crest == null ? 'no crest' : `tightest K ${r1(k.crest)}` },
      { id: 'k_sag', label: `Sag curves K ≥ ${std.kSagFt}`, ok: k.sag == null || k.sag >= std.kSagFt - 0.5, detail: k.sag == null ? 'no sag' : `tightest K ${r1(k.sag)}` },
      { id: 'drainage', label: `Grade ≥ ${std.minGrade * 100}% for drainage, beyond a curve's level point`, ok: longestFt <= levelPointFt,
        detail: flatFt === 0 ? 'none flatter' : `${flatFt} ft flatter in all; the longest run ${Math.round(longestFt)} ft from ${stationText(longestAt)} (a level point allows about ${Math.round(levelPointFt)} ft)${longestFt > levelPointFt ? ': reported, not forced, the civil\'s to resolve with inlets or regrading' : ''}` },
      { id: 'junctions', label: 'Junctions hold the through street', ok: junctions.every(j => Math.abs(j.dzFt) <= 0.05), detail: junctions.length ? junctions.map(j => `${j.withName} at ${stationText(j.stationFt)} (Δ ${j.dzFt.toFixed(2)} ft)`).join('; ') : 'no junction on this street' },
      { id: 'tie_in', label: `Cut and fill tie in at ${std.tieInRun}:1 within ${Math.round(reachFt)} ft`, ok: Math.max(deepestCutFt, deepestFillFt) <= tieDepthFt, detail: `deepest cut ${deepestCutFt} ft at ${stationText(all[cutAt]!.stationFt)}, deepest fill ${deepestFillFt} ft at ${stationText(all[fillAt]!.stationFt)}; a 3:1 slope reaches ${r1(tieDepthFt)} ft of depth in ${Math.round(reachFt)} ft` },
    ];
    return {
      id: p.id, elementId: p.id.replace(/:cl\d+$/, ''), name: nameOf(p.id), privateLane: lane,
      lengthFt: Math.round((p.s[p.s.length - 1]! - p.s[0]!) / FT), stations, maxGradePct, limitPct,
      minKCrest: k.crest == null ? null : r1(k.crest), minKSag: k.sag == null ? null : r1(k.sag),
      flatFt, deepestCutFt, deepestFillFt, junctions, checks,
    };
  });
}

/** A station as a civil sheet writes it: 12+50. */
export function stationText(ft: number): string {
  const h = Math.floor(Math.round(ft) / 100), rest = Math.round(ft) - h * 100;
  return `${h}+${String(rest).padStart(2, '0')}`;
}

/** The design assumptions the profile is drawn to, for the sheet's notes. */
export function designAssumptions(std = STREET_STANDARDS): string[] {
  return [
    `Steepest grade ${std.maxGrade * 100}% public street, ${std.laneMaxGrade * 100}% private lane; flattest ${std.minGrade * 100}% (reported, not forced)`,
    `Vertical curves K ${std.kCrestFt} at crests, ${std.kSagFt} at sags (AASHTO, 30 mph local street)`,
    `Crown ${Math.round(std.crownM / 0.0254)} in; ${Math.round(std.curbM / 0.0254)} in curb; walk and strip at ${std.verge.slope * 100}% to the curb`,
    `Profile follows the ground's ${Math.round(std.trendM / FT)} ft trend; the longest street first, side streets hold its elevation at the junction`,
    `Pads ${Math.round(std.padRiseM / 0.0254)} in + ${std.padRisePct * 100}% above the street at the frontage; drives ≤ ${std.driveMaxGrade * 100}%`,
    `Tie-ins ${std.tieInRun}:1 to existing ground within ${Math.round(std.tieInReachM / FT)} ft`,
    'Assumed design for feasibility, from the parcel DEM: not a construction drawing; values to confirm against the current Metro standards',
  ];
}

/** The designed stations and checks as CSV, for a civil to open beside the plan: one row per listed station. */
export function designedStreetsCsv(reports: DesignedStreetReport[], revision: string | null, earthwork: Earthwork | null = null): string {
  const q = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const rows = [['street', 'line_id', 'station', 'station_ft', 'eg_ft', 'fg_ft', 'cut_fill_ft', 'grade_to_next_pct'].join(',')];
  for (const r of reports) for (const st of r.stations) {
    rows.push([q(r.name), q(r.id), stationText(st.stationFt), st.stationFt, st.egFt.toFixed(2), st.fgFt.toFixed(2), st.cutFillFt.toFixed(2), st.gradePct == null ? '' : st.gradePct.toFixed(2)].join(','));
  }
  rows.push('', ['street', 'check', 'ok', 'detail'].join(','));
  for (const r of reports) for (const c of r.checks) rows.push([q(r.name), q(c.label), c.ok ? 'yes' : 'no', q(c.detail)].join(','));
  if (earthwork) {
    rows.push('', ['earthwork', 'cut_cy', 'fill_cy', 'net_cy', 'street_cut_cy', 'street_fill_cy', 'regraded_acres', 'lattice_ft'].join(','));
    rows.push(['site', earthwork.cutCy, earthwork.fillCy, earthwork.netCy, earthwork.streetCutCy, earthwork.streetFillCy, earthwork.disturbedAcres, earthwork.cellFt].join(','));
  }
  rows.push('', `# plan revision ${revision ?? 'unknown'}; assumed design for feasibility from the parcel DEM, not a construction drawing`);
  for (const a of designAssumptions()) rows.push(`# ${q(a)}`);
  return rows.join('\n') + '\n';
}

export interface Earthwork {
  /** cut and fill, cubic yards, over the graded area; net positive is import (more fill than cut) */
  cutCy: number;
  fillCy: number;
  netCy: number;
  /** the part inside the plan's streets */
  streetCutCy: number;
  streetFillCy: number;
  /** ground changed by more than the threshold, acres */
  disturbedAcres: number;
  /** with a property line: that disturbed ground by where it lies, sq ft. The three add up to the whole of it. */
  disturbedSf?: { property: number; rightOfWay: number; offProperty: number };
  cellFt: number;
}

/** Where the plan may disturb ground: its property, and the street right-of-way it builds in. */
export interface EarthworkSite {
  /** the property line */
  ring: Array<[number, number]>;
  /** true for a point off the property that lies in a street right-of-way the plan builds in */
  rightOfWay?: (x: number, y: number) => boolean;
}

const CY = 0.764554857984; // m³ per cubic yard
const SQFT_PER_M2 = 10.7639104167;

/**
 * Earthwork from the grading itself (audit 99ebcc9, item 3: "prove matching sections/export and quantities"): the
 * finished surface the 3D view and the section stand on, minus the existing ground, summed on a square lattice over
 * the plan's extent and the tie-in reach beyond it. Cells changed by less than `minM` (2 cm, the lattice's own noise)
 * are left out. A feasibility quantity: no topsoil strip, swell or shrink, and pads at their finished level.
 */
export function earthworkTakeoff(
  existing: Pick<Terrain, 'heightAt'>, graded: Pick<Terrain, 'heightAt'>,
  rings: Array<Array<[number, number]>>, streets: Array<Array<[number, number]>> = [],
  reachM = STREET_STANDARDS.tieInReachM, cellM = 2, minM = 0.02,
  /** paved areas built on a structural section: the earth is measured to the bottom of it (the subgrade) */
  sections: Array<{ ring: Array<[number, number]>; depthM: number; holes?: Array<Array<[number, number]>> }> = [],
  /** each street's holes, by index (the island inside a loop is not street) */
  streetHoles: Array<Array<Array<[number, number]>>> = [],
  /** the property line: the disturbed ground is then also reported by where it lies (site audit 12-10: 4.65 acres
   *  disturbed on a 2.88-acre site, the sod and the grading permit priced on all of it). Cut and fill are unchanged. */
  site?: EarthworkSite,
): Earthwork {
  const pts = rings.flat();
  if (!pts.length) return { cutCy: 0, fillCy: 0, netCy: 0, streetCutCy: 0, streetFillCy: 0, disturbedAcres: 0, cellFt: Math.round(cellM / FT) };
  const [ex0, ex1] = extent(pts.map(p => p[0])), [ey0, ey1] = extent(pts.map(p => p[1]));
  const x0 = ex0 - reachM, x1 = ex1 + reachM;
  const y0 = ey0 - reachM, y1 = ey1 + reachM;
  const inside = (x: number, y: number, r: Array<[number, number]>) => {
    let c = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i]!, [xj, yj] = r[j]!;
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  };
  const sbox = streets.map(r => [Math.min(...r.map(p => p[0])), Math.max(...r.map(p => p[0])), Math.min(...r.map(p => p[1])), Math.max(...r.map(p => p[1]))] as const);
  let cut = 0, fill = 0, sCut = 0, sFill = 0, changed = 0, onProperty = 0, inRightOfWay = 0;
  const a = cellM * cellM;
  const [bx0, bx1] = site ? extent(site.ring.map(p => p[0])) : [0, 0], [by0, by1] = site ? extent(site.ring.map(p => p[1])) : [0, 0];
  const secBox = sections.map(s => { const [a, b] = extent(s.ring.map(p => p[0])), [c, e] = extent(s.ring.map(p => p[1])); return [a, b, c, e] as const; });
  for (let x = x0 + cellM / 2; x < x1; x += cellM) for (let y = y0 + cellM / 2; y < y1; y += cellM) {
    // under paving the ground is cut to the subgrade, the pavement section below the finished surface
    const k = sections.findIndex((s, i) => { const b = secBox[i]!; return x >= b[0] && x <= b[1] && y >= b[2] && y <= b[3] && inside(x, y, s.ring) && !(s.holes ?? []).some(h => inside(x, y, h)); });
    const d = graded.heightAt(x, y) - existing.heightAt(x, y) - (k >= 0 ? sections[k]!.depthM : 0);
    if (Math.abs(d) < minM) continue;
    changed++;
    if (site) {
      if (x >= bx0 && x <= bx1 && y >= by0 && y <= by1 && inside(x, y, site.ring)) onProperty++;
      else if (site.rightOfWay?.(x, y)) inRightOfWay++;
    }
    const inStreet = streets.some((r, i) => { const b = sbox[i]!; return x >= b[0] && x <= b[1] && y >= b[2] && y <= b[3] && inside(x, y, r) && !(streetHoles[i] ?? []).some(h => inside(x, y, h)); });
    if (d > 0) { fill += d * a; if (inStreet) sFill += d * a; } else { cut -= d * a; if (inStreet) sCut -= d * a; }
  }
  const cy = (m3: number) => Math.round(m3 / CY);
  const sf = (cells: number) => Math.round(cells * a * SQFT_PER_M2);
  return { cutCy: cy(cut), fillCy: cy(fill), netCy: cy(fill) - cy(cut), streetCutCy: cy(sCut), streetFillCy: cy(sFill),
    disturbedAcres: Math.round(((changed * a) / 4046.8564224) * 100) / 100,
    ...(site ? { disturbedSf: { property: sf(onProperty), rightOfWay: sf(inRightOfWay), offProperty: sf(changed - onProperty - inRightOfWay) } } : {}),
    cellFt: Math.round(cellM / FT) };
}
