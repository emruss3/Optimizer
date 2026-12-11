import { floorBase, roofHeight } from '../housing/drawings';
import type { Polygon, MultiPolygon } from 'geojson';
import type { Element } from '../../../engine/types';
import { feature4326To3857 } from '../../../utils/reproject';
import type { Segment } from '../../../components/site-planner/planRendering';
import { plantLandscape, referenceLandscape } from './landscape';
import { frameForRings, interiorPoint, polygonArea, type GroundFrame, type Pt } from './frame';
import { buildingHeight, cleanFloors, type BuildingUse } from './heights';
import { outdoorAmenityKind, OUTDOOR_DECK_HEIGHT_FT } from './outdoorAmenity';
import { isEntryRouteKind } from './entryRoute';
import { garageLevelCounts } from './garageLevels';
import { guardedCodeProgram } from './buildingCodeGuard';
import { poolSeating } from '../ui/architecture/pool';
import { assessPools, poolReserved, poolWaterSf } from '../ui/architecture/poolPlanning';
import { homeMirrorValue, placedHome, resolveHomeRender, resolvePlacedPortfolioMeasurement } from './homeRenderIdentity';
import { homeStateText } from '../housing/planStates';
import type {
  BuildingDisplay, DrawingScene, FeatureRole, FrameCheck, SceneBuilding, SceneFeature, SceneIdentity,
  ScenePolygons, Sourced, StyleRole,
} from './types';

export interface SceneInput {
  parcelId: string | number;
  /** The scheme on the sheet (a candidate id, or generator and pattern). */
  schemeId: string;
  /** The accepted scheme's elements, EPSG:3857. Read, never changed. */
  elements: Element[];
  /** The parcel as the record gives it: EPSG:3857 or longitude and latitude. */
  parcelGeometry?: Polygon | MultiPolygon | null;
  envelope?: Polygon | null;
  context?: {
    buildings?: Array<{ polygon: Polygon; stories?: number }>;
    parcels?: Polygon[];
    roads?: Array<{ line: { coordinates: number[][] }; name?: string | null }>;
  } | null;
  /** Units and stalls of the accepted scheme's schedule. */
  schedule?: { units?: number | null; stalls?: number | null; status?: string | null } | null;
  /** Front property edges, EPSG:3857. Not used for planting: trees follow the
   *  plan's streets and the property line (scene/landscape). */
  frontEdges?: Segment[] | null;
  generator?: string | null;
  apartmentBrief?: SceneBuilding['apartmentBrief'] | null;
  /** Session-chosen housing design id for this scheme (not yet a saved-candidate field). */
  housingDesignId?: string | null;
}

const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

function housingFromProps(p: Record<string, unknown>, frame: GroundFrame): NonNullable<SceneBuilding['housing']> | null {
  const designId = typeof p.housingDesignId === 'string' ? p.housingDesignId
    : typeof p.housePlan === 'string' ? `legacy:${p.housePlan}` : null;
  if (!designId) return null;
  const recovered = typeof p.housingDesignId === 'string' && typeof p.housingAssetVersion === 'string';
  const status = p.housingPlacementStatus === 'placed' || p.housingPlacementStatus === 'unplaced' || p.housingPlacementStatus === 'schematic'
    ? p.housingPlacementStatus
    : recovered ? 'placed' : 'schematic';
  const anchor = (v: unknown): [number, number] | null =>
    Array.isArray(v) && v.length >= 2 && typeof v[0] === 'number' && typeof v[1] === 'number' ? [v[0], v[1]] : null;
  const entry = anchor(p.homeEntry3857), vehicle = anchor(p.homeVehicle3857);
  const render = resolveHomeRender(p);
  return {
    designId,
    assetVersion: typeof p.housingAssetVersion === 'string' ? p.housingAssetVersion : 'unrecovered',
    elevation: render?.status === 'plan-model' ? 'Original' : typeof p.housingElevation === 'string' ? p.housingElevation : 'front',
    mirror: render?.status === 'plan-model' ? render.mirror : String(homeMirrorValue(p)),
    rotationDeg: typeof p.housingRotationDeg === 'number' ? p.housingRotationDeg : 0,
    parking: typeof p.housingParking === 'string' ? p.housingParking : 'unknown',
    status,
    state: homeStateText(p),
    fitReason: typeof p.housingFitReason === 'string' ? p.housingFitReason : (recovered ? null : 'legacy catalogue plan — design unrecovered; schematic massing'),
    entryAnchorFt: entry ? frame.toFeet(entry) : anchor(p.housingEntryAnchorFt),
    vehicleAnchorFt: vehicle ? frame.toFeet(vehicle) : anchor(p.housingVehicleAnchorFt),
    ...(render ? { model: render.status === 'plan-model'
      ? { status: render.status, fingerprint: render.modelFingerprint, ...(render.studyReason ? { studyReason: render.studyReason } : {}) }
      : { status: render.status, reason: render.reason } } : {}),
  };
}

/** The scheme's one housing design, or null when its houses carry a mix (a masterplan is not
 *  one house: each building keeps its own design in `housing`; PR 221 audit). */
export function housingDesignFromElements(elements: Element[]): string | null {
  const ids = new Set<string>();
  for (const el of elements) {
    const id = (el.properties as Record<string, unknown> | undefined)?.housingDesignId;
    if (typeof id === 'string' && id.length) ids.add(id);
  }
  return ids.size === 1 ? [...ids][0]! : null;
}

const ROLE: Record<string, [FeatureRole, StyleRole]> = {
  building: ['building', 'building'],
  parking: ['parking', 'parking'],
  'parking-bay': ['parking', 'parking'],
  'parking-aisle': ['drive', 'drive'],
  circulation: ['drive', 'drive'],
  road: ['street', 'street'],
  greenspace: ['open-space', 'open-space'],
};

/** A plan's own street, a house's driveway, or any other drive. */
export function pavementKind(el: Pick<Element, 'type' | 'name'>): 'street' | 'driveway' | 'drive' | null {
  if (el.type === 'road') return 'street';
  if (el.type === 'circulation' && el.name === 'Walk') return null;
  if (el.type !== 'circulation' && el.type !== 'parking-aisle') return null;
  if (el.name === 'Driveway') return 'driveway';
  if (/^(Street|Private drive|Shared private drive)$/.test(el.name ?? '')) return 'street';
  return 'drive';
}

function roleOf(el: Element): [FeatureRole, StyleRole] {
  const pave = pavementKind(el);
  if (pave === 'street') return ['street', 'street'];
  if (pave === 'driveway') return ['drive', 'driveway'];
  // a parking structure reads differently from a surface lot
  if (el.type === 'parking' && (el.properties as Record<string, unknown> | undefined)?.structured === true) return ['parking', 'garage'];
  // a walk is pavement for people: its own style, not a drive
  if (el.type === 'circulation' && el.name === 'Walk') return ['other', 'walk'];
  const r = ROLE[el.type];
  if (r) return r;
  if (/^Lot \d+$/.test(el.name ?? '')) return ['lot', 'lot'];
  return ['other', 'other'];
}

export function buildingUse(el: Element): BuildingUse {
  const p = (el.properties ?? {}) as Record<string, unknown>;
  if (p.use === 'amenity') return 'amenity';
  if (p.townhome) return 'townhome';
  if (p.house || p.singleFamilyHouse) return 'house';
  if (p.use == null || p.use === 'residential') return 'apartments';
  return 'other';
}

const USE_LABEL: Record<BuildingUse, string> = {
  apartments: 'Apartments',
  amenity: 'Amenity',
  townhome: 'Townhome',
  house: 'House',
  existing: 'Existing building',
  other: 'Building',
};

/** A, B, … Z, AA, AB, … */
export function letterTag(i: number): string {
  let s = '';
  for (let n = i; n >= 0; n = Math.floor(n / 26) - 1) s = String.fromCharCode(65 + (n % 26)) + s;
  return s;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** FNV-1a over the scheme's ids, types, stories and geometry to the centimetre. */
const QUANTITY_KEYS = ['units', 'parkingSpaces', 'stalls', 'areaSqFt', 'gsf', 'grossSqFt', 'floors', 'stories', 'use', 'unitMix',
  'housingDesignId', 'housingAssignmentSource', 'homeMirror', 'mirrored', 'housePlan', 'pinned'] as const;

/** A hash of every element's quantities, in element order: what sceneRevision leaves out. */
export function sceneQuantityRevision(elements: Element[]): string {
  let h = 0x811c9dc5;
  for (const el of elements) {
    const p = (el.properties ?? {}) as Record<string, unknown>;
    const authoredGarage = p.structured === true && [p.garageRamps, p.garageReservations, p.garageResidentRoutes, p.garageDeckZones].some(Array.isArray)
      ? JSON.stringify([p.garageEntries??null,p.garageRamps??null,p.garageReservations??null,p.garageResidentRoutes??null,p.garageDeckZones??null]) : '';
    const s = `${el.id}|${JSON.stringify(QUANTITY_KEYS.map(k => p[k] ?? null))};${authoredGarage}`;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** The schedule the scheme reports, normalized for an identity: units and stalls, or null. */
export type ScheduleKey = { units?: number | null; stalls?: number | null; status?: string | null } | null | undefined;
const scheduleKey = (s: ScheduleKey) => (s ? `${s.units ?? '-'}|${s.stalls ?? '-'}|${s.status ?? '-'}` : '-');

/** The plan's revision as a deal: geometry, every element's quantities and the reported schedule (SceneIdentity.planRevision).
 *  Audit 22f25e7: a schedule-only change (30 units / 47 stalls → 35 / 65 on the same elements) kept the same revision. */
export function planRevision(elements: Element[], schedule?: ScheduleKey): string {
  const s = `${sceneRevision(elements)}:${sceneQuantityRevision(elements)}:${scheduleKey(schedule)}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** What the scheme looks like, apart from what it is (SceneIdentity.appearanceRevision): each home's design and asset
 *  version and the scheme's chosen design. A finish or asset change is a new appearance, not a new plan. */
export function appearanceRevision(elements: Element[], housingDesignId?: string | null): string {
  let h = 0x811c9dc5;
  const eat = (s: string) => { for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } };
  eat(`design:${housingDesignId ?? '-'};`);
  for (const el of elements) {
    const p = (el.properties ?? {}) as Record<string, unknown>;
    if (el.id.startsWith('lanes-final-sp-road-')) {
      if (Array.isArray(p.referenceTrees)) eat(JSON.stringify(p.referenceTrees));
      if (p.referenceTopography) eat(JSON.stringify(p.referenceTopography));
      if (p.referenceCurbRuns) eat(JSON.stringify(p.referenceCurbRuns));
    }
    if (p.housingDesignId == null && p.housingAssetVersion == null && p.housePlan == null) continue;
    const render = resolveHomeRender(p);
    eat(JSON.stringify([el.id, p.housingDesignId ?? p.housePlan ?? null, p.housingAssetVersion ?? null,
      p.housingElevation ?? null, homeMirrorValue(p),
      render?.status === 'plan-model' ? [render.modelFingerprint, render.studyReason ?? null] : render?.reason ?? null]));
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function sceneRevision(elements: Element[]): string {
  let h = 0x811c9dc5;
  const eat = (s: string) => {
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
  };
  for (const el of elements) {
    eat(`${el.id}|${el.type}|${(el.properties as Record<string, unknown> | undefined)?.floors ?? ''}|`);
    if (poolReserved(el)) eat(JSON.stringify([el.name, el.properties.poolLevel, el.properties.poolGarageId, el.properties.atGrade]));
    if (el.properties?.homeOrigin && el.properties?.homeAxis) eat(JSON.stringify([el.properties.housingDesignId,el.properties.homeOrigin,el.properties.homeAxis]));
    for (const ring of el.geometry?.coordinates ?? []) {
      for (const p of ring) eat(`${Math.round((p[0] ?? 0) * 100)},${Math.round((p[1] ?? 0) * 100)};`);
      eat('/');
    }
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** The parcel record can arrive in degrees; everything else here is EPSG:3857. */
function in3857(geom: Polygon | MultiPolygon | null | undefined): Polygon | MultiPolygon | null {
  if (!geom) return null;
  try {
    const first = geom.type === 'Polygon' ? geom.coordinates?.[0]?.[0] : geom.coordinates?.[0]?.[0]?.[0];
    if (!first) return null;
    const projected = Math.abs(first[0] ?? 0) > 1000 || Math.abs(first[1] ?? 0) > 1000;
    return projected ? geom : (feature4326To3857(geom) as Polygon | MultiPolygon);
  } catch {
    return null;
  }
}

function toPolygons(geom: Polygon | MultiPolygon | null | undefined, frame: GroundFrame): ScenePolygons {
  if (!geom) return [];
  const polys = geom.type === 'MultiPolygon' ? geom.coordinates : geom.type === 'Polygon' ? [geom.coordinates] : [];
  const out: ScenePolygons = [];
  for (const poly of polys) {
    const rings = (poly ?? [])
      .filter(r => Array.isArray(r) && r.length >= 4)
      .map(r => r.map(p => frame.toFeet(p)));
    if (rings.length) out.push(rings);
  }
  return out;
}

function describe(b: Omit<SceneBuilding, 'display'>): BuildingDisplay {
  // an amenity says what it is when the plan names it (a pool, a clubhouse)
  const amenityName = b.use === 'amenity' ? (b.label ?? b.name) : null;
  const named = amenityName
    || (b.provenance.generator === 'Original home design' && b.label ? b.label : null);
  const outdoor = b.use === 'amenity' && b.height.note.startsWith('Outdoor amenity');
  const floors = outdoor ? 'outdoor deck' : `${b.floors.value} ${b.floors.value === 1 ? 'story' : 'stories'}`;
  const footprint = b.footprintSqFt ? `${fmt(b.footprintSqFt.value)} sf` : 'not reported';
  const gross = b.grossSqFt ? `${fmt(b.grossSqFt.value)} sf` : 'not reported';
  const units = b.units ? fmt(b.units.value) : 'not reported';
  const height = `${fmt(b.height.aboveGradeFt)} ft`;
  const heightShort = b.height.basis === 'estimated' ? `est. ${height}` : height;
  const use = named ?? USE_LABEL[b.use];
  return {
    title: outdoor ? use : `Building ${b.tag}`,
    use,
    floors,
    footprint,
    gross,
    units,
    heightLabel: b.height.label,
    height,
    heightShort,
    planLines: [
      b.units ? `${use} · ${floors} · ${units} ${b.units.value === 1 ? 'unit' : 'units'}` : `${use} · ${floors}`,
      b.footprintSqFt ? `${footprint} footprint · ${heightShort}` : heightShort,
    ],
    oneLine: `${b.tag} · ${b.id} · ${use} · ${floors} · ${b.footprintSqFt ? `${footprint} footprint` : 'footprint not reported'} · ${b.height.label.toLowerCase()} ${height}`,
  };
}

/**
 * Build the scene from the accepted scheme. Positions are converted to ground
 * feet here and nowhere else. Counts and areas are carried from the plan as
 * reported: nothing here measures an area for display or counts a stall.
 */
export function buildDrawingScene(input: SceneInput): DrawingScene | null {
  const elements = (input.elements ?? []).filter(e => (e?.geometry?.coordinates?.[0]?.length ?? 0) >= 4);
  const parcelRings: number[][][] = [];
  const pg = in3857(input.parcelGeometry);
  if (pg?.type === 'Polygon') parcelRings.push(...pg.coordinates);
  else if (pg?.type === 'MultiPolygon') for (const poly of pg.coordinates) parcelRings.push(...poly);
  const frame = frameForRings(parcelRings.length ? parcelRings : elements.flatMap(e => e.geometry.coordinates.slice(0, 1)));
  if (!frame) return null;

  const pools = assessPools(input.elements ?? []).map(p => {
    const waterSqFt = p.fit ? poolWaterSf(p.fit) : null;
    const seats = p.fit ? poolSeating(p.fit) : [];
    return {
      id: p.id, status: p.status, support: p.support, deckElevationFt: p.deckElevationFt,
      waterSqFt, deckOutsideWaterSqFt: p.reservationSqFt != null && waterSqFt != null
        ? Math.max(0, p.reservationSqFt - waterSqFt) : null,
      loungers: seats.reduce((sum, side) => sum + side.centers.length, 0),
      umbrellas: seats.reduce((sum, side) => sum + Math.floor(side.centers.length / 2), 0),
      furnished: seats.some(side => side.centers.length > 0), reason: p.reason,
    };
  });
  const poolById = new Map(pools.map(p => [p.id, p]));
  const features: SceneFeature[] = [];
  const buildings: SceneBuilding[] = [];
  let letters = 0, houses = 0, towns = 0;
  for (const el of elements) {
    const [role, styleRole] = roleOf(el);
    const p = (el.properties ?? {}) as Record<string, unknown>;
    const polygons = toPolygons(el.geometry, frame);
    if (!polygons.length) continue;
    const pool = poolById.get(el.id);
    const failedPool = pool?.status === 'does-not-fit';
    const base: SceneFeature = {
      id: el.id,
      role,
      styleRole,
      name: failedPool ? 'Pool reservation · does not fit' : el.name ?? el.id,
      label: failedPool ? 'Pool does not fit' : typeof p.label === 'string' && p.label.trim() ? p.label.trim() : null,
      polygons,
      stalls: role === 'parking' ? num(p.parkingSpaces) ?? num(p.stalls) : null,
      ...(styleRole === 'garage' && garageLevelCounts(p).belowGrade > 0 ? { belowGradeLevels: garageLevelCounts(p).belowGrade } : {}),
      reportedAreaSqFt: num(p.areaSqFt),
      provenance: { elementType: el.type, generator: input.generator ?? null },
    };
    if (role !== 'building') {
      features.push(base);
      continue;
    }
    const use = buildingUse(el);
    // the release on the lot, by id and revision (placedHome)
    const authored = placedHome(p)?.design;
    if (authored) base.provenance = { ...base.provenance, generator: 'Original home design' };
    const small = use === 'house' || use === 'townhome';
    const tag = use === 'house' ? `H${++houses}` : use === 'townhome' ? `T${++towns}` : letterTag(letters++);
    const outdoor = use === 'amenity' && outdoorAmenityKind(el.name, p.outdoor, p.outdoorUse) != null;
    const floorsN = outdoor ? 1 : cleanFloors(num(p.floors) ?? num(p.stories) ?? 1);
    const floors: Sourced<number> = { value: floorsN, authority: authored || p.storiesAssumed ? 'estimated' : 'engine' };
    const fp = num(p.areaSqFt);
    const footprintSqFt: Sourced<number> | null = fp != null && fp > 0 ? { value: fp, authority: authored ? 'estimated' : 'engine' } : null;
    // Outdoor decks: pad area only. Placed stock: heated sf. Else footprint × floors.
    const portfolio = authored?.exteriorAsset ? resolvePlacedPortfolioMeasurement(p) : null;
    const stockHeated = !authored && p.housingPlacementStatus === 'placed' ? num(p.housingHeatedSf) : null;
    const grossSqFt: Sourced<number> | null = authored?.exteriorAsset
      ? (portfolio ? { value: portfolio.enclosedHouseSf, authority: 'estimated' } : null)
      : footprintSqFt
      ? {
          value:
            (authored ? num(p.homeGrossSf) : null) ??
            (outdoor ? footprintSqFt.value : stockHeated ?? footprintSqFt.value * floorsN),
          authority: 'derived',
        }
      : null;
    const mix = Array.isArray(p.unitMix) ? (p.unitMix as Array<{ count?: number }>) : null;
    const mixUnits = mix ? mix.reduce((s, m) => s + (num(m.count) ?? 0), 0) : null;
    // the count the plan's own caption states, then the element's, then its mix
    const unitsN = num(p.planUnits) ?? num(p.units) ?? (mixUnits != null && mixUnits > 0 ? mixUnits : null);
    const units: Sourced<number> | null = use === 'amenity' || unitsN == null ? null : { value: unitsN, authority: 'engine' };
    const height = outdoor
      ? {
          aboveGradeFt: OUTDOOR_DECK_HEIGHT_FT,
          basis: 'estimated' as const,
          label: 'Estimated height' as const,
          levelsFt: [OUTDOOR_DECK_HEIGHT_FT],
          assumption: null,
          note: 'Outdoor amenity pad: paved deck surface, not an enclosed story.',
        }
      : authored ? { ...buildingHeight(use, floorsN, roofHeight(authored)),
      levelsFt: authored.heights.map((_,i)=>floorBase(authored,i+1)), note: 'Original schematic design, from grade to the highest ridge or parapet.' }
      : buildingHeight(use, floorsN, p.heightFt);
    // a building that stands over a garage: its lower stories are parking, by the engine's own count of residential levels
    const resLevels = num(p.residentialLevels);
    const parkingLevels = p.overGarage === true && resLevels != null && resLevels > 0 && resLevels < floorsN ? floorsN - Math.round(resLevels) : 0;
    const outline = polygons[0] ?? [];
    const labelPoint: Pt = interiorPoint(outline) ?? outline[0]?.[0] ?? [0, 0];
    const housing = housingFromProps(p, frame);
    const b: Omit<SceneBuilding, 'display'> = {
      ...base, role: 'building', styleRole: use === 'amenity' ? 'amenity' : small ? 'house' : 'building',
      tag, tagOnPlan: !small, use, floors, footprintSqFt, grossSqFt, units, height, parkingLevels, labelPoint,
      unitMix: mix ? mix.filter((m): m is { type: string; count: number; avgSqft: number } => typeof (m as { type?: unknown }).type === 'string' && num(m.count) != null && num((m as { avgSqft?: unknown }).avgSqft) != null) : null,
      housing,
      ...(use==='apartments'&&input.apartmentBrief?{apartmentBrief:input.apartmentBrief}:{}),
      // the engine's code program where it describes this building, else the rulebook's for the plan's own stories
      // (scene/buildingCodeGuard): every floor above the first has its stairs, and a 4-story building its elevator
      ...(()=>{
        if(use!=='apartments'||typeof p.engineExitStairs!=='number'||!Number.isFinite(p.engineExitStairs))return {};
        const guarded=guardedCodeProgram({ exitStairs:p.engineExitStairs as number, elevator:p.engineElevator===true,
          elevatorCars:num(p.engineElevatorCars), stories:num(p.engineCodeStories), homesPerFloor:num(p.engineCodeHomesPerFloor), homes:num(p.engineCodeHomes) },
          Math.max(1,floorsN-parkingLevels), unitsN ?? 0, input.apartmentBrief?.rules);
        return guarded?{buildingCode:guarded.code}:{};
      })(),
      ...(use==='apartments'&&Array.isArray(p.buriedWall3857)&&p.buriedWall3857.length?{buriedWallFt:(p.buriedWall3857 as number[][][]).map(l=>l.map(q=>frame.toFeet(q)))}:{}),
      ...(use==='apartments'&&Array.isArray(p.entryRoute3857)&&p.entryRoute3857.length>=2&&isEntryRouteKind(p.entryRouteKind)?{entryRoute:{
        path:(p.entryRoute3857 as number[][]).map(q=>frame.toFeet(q)), kind:p.entryRouteKind,
        riseFt:num(p.entryRiseFt), risers:num(p.entryRisers), rampRuns:num(p.entryRampRuns)}}:{}),
    };
    const full: SceneBuilding = { ...b, display: describe(b), ...(pool ? { pool } : {}) };
    // the engine's clubhouse on this building's ground floor (amenity_program_ground_floor_v1) is part of the building
    if (p.groundFloorUse === 'amenity') {
      const sf = num(p.groundFloorAmenitySqFt);
      full.display = { ...full.display, use: `${full.display.use} · ${typeof p.groundFloorAmenityName === 'string' ? p.groundFloorAmenityName : 'Clubhouse'} on the ground floor${sf ? ` (${fmt(sf)} sf)` : ''}` };
    }
    features.push(full);
    buildings.push(full);
  }

  // The frame is checked against the plan itself: a shape's area in this frame
  // must equal the area the engine reports for it. Apartment and amenity
  // footprints and lots only: a house pad's reported area is a program figure.
  let worst = 0, samples = 0;
  for (const f of features) {
    const checked = f.role === 'lot' || (f.role === 'building' && (f as SceneBuilding).tagOnPlan);
    if (!checked || f.reportedAreaSqFt == null || f.reportedAreaSqFt <= 0) continue;
    const a = f.polygons.reduce((s, poly) => s + polygonArea(poly), 0);
    if (a <= 0) continue;
    samples++;
    worst = Math.max(worst, Math.abs(a / f.reportedAreaSqFt - 1) * 100);
  }
  const frameCheck: FrameCheck = samples === 0
    ? { status: 'unverified', samples: 0, worstPct: null, note: 'No footprint or lot with an engine-reported area to check the frame against.' }
    : worst <= 1.5
      ? { status: 'verified', samples, worstPct: Math.round(worst * 100) / 100, note: `Areas in the drawing frame match the engine's within ${Math.max(0.1, Math.round(worst * 10) / 10)}%.` }
      : { status: 'mismatch', samples, worstPct: Math.round(worst * 100) / 100, note: `An area in the drawing frame differs from the engine's by ${Math.round(worst * 10) / 10}%.` };

  const parcel = parcelRings.length ? { polygons: toPolygons(pg, frame) } : null;
  const envelope = input.envelope ? { polygons: toPolygons(input.envelope, frame) } : null;

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const grow = (polys: ScenePolygons) => {
    for (const poly of polys) for (const p of poly[0] ?? []) {
      if (p[0] < minX) minX = p[0];
      if (p[0] > maxX) maxX = p[0];
      if (p[1] < minY) minY = p[1];
      if (p[1] > maxY) maxY = p[1];
    }
  };
  if (parcel) grow(parcel.polygons);
  for (const f of features) grow(f.polygons);

  const scheduleUnits = num(input.schedule?.units);
  const scheduleStalls = num(input.schedule?.stalls);
  const dwellings = buildings.filter(b => b.use !== 'amenity');
  const buildingUnits = dwellings.length && dwellings.every(b => b.units) ? dwellings.reduce((s, b) => s + (b.units?.value ?? 0), 0) : null;
  const parking = features.filter(f => f.role === 'parking');
  const featureStalls = parking.length && parking.every(f => f.stalls != null) ? parking.reduce((s, f) => s + (f.stalls ?? 0), 0) : null;
  const consistent =
    (scheduleUnits == null || buildingUnits == null || scheduleUnits === buildingUnits) &&
    (scheduleStalls == null || featureStalls == null || scheduleStalls === featureStalls);

  const landscape = referenceLandscape(elements, frame) ?? plantLandscape(features, parcel?.polygons ?? null);

  const parcelId = String(input.parcelId);
  const identity: SceneIdentity = {
    parcelId,
    schemeId: input.schemeId,
    revision: sceneRevision(elements),
    planRevision: planRevision(elements, input.schedule),
    appearanceRevision: appearanceRevision(elements, input.housingDesignId ?? housingDesignFromElements(elements)),
    key: `${parcelId}|${input.schemeId}`,
    housingDesignId: input.housingDesignId ?? housingDesignFromElements(elements),
  };

  return {
    identity,
    frame,
    units: { horizontal: 'ft', vertical: 'ft' },
    vertical: { heights: 'above-grade', groundElevations: 'unavailable', datum: null },
    parcel,
    envelope,
    features,
    buildings,
    ...(pools.length ? { pools } : {}),
    context: {
      buildings: (input.context?.buildings ?? [])
        .map(b => ({ polygons: toPolygons(b.polygon, frame), stories: cleanFloors(b.stories) }))
        .filter(b => b.polygons.length > 0),
      parcels: (input.context?.parcels ?? []).flatMap(p => toPolygons(p, frame)),
      roads: (input.context?.roads ?? [])
        .filter(r => (r.line?.coordinates?.length ?? 0) >= 2)
        .map(r => ({ path: r.line.coordinates.map(p => frame.toFeet(p)), name: r.name ?? null })),
    },
    landscape,
    schedule: { units: scheduleUnits, stalls: scheduleStalls, buildingUnits, featureStalls, consistent },
    extentFt: Number.isFinite(minX) ? { minX, minY, maxX, maxY } : { minX: -50, minY: -50, maxX: 50, maxY: 50 },
    frameCheck,
  };
}

/** What a selection is remembered for: the parcel and the scheme, not the revision. */
export interface SelectionCache {
  key: string;
  ids: string[];
}

/** The remembered selection, if it belongs to this scene and its features still exist. */
export function selectionFor(scene: DrawingScene | null, cache: SelectionCache | null): string[] {
  if (!scene || !cache || cache.key !== scene.identity.key) return [];
  const known = new Set(scene.features.map(f => f.id));
  return cache.ids.filter(id => known.has(id));
}

/** A small, serialisable account of the scene for tests and evidence. */
export function sceneEvidence(scene: DrawingScene | null) {
  if (!scene) return null;
  return {
    identity: scene.identity,
    frame: { crs: scene.frame.crs, groundScale: Math.round(scene.frame.groundScale * 1e5) / 1e5, check: scene.frameCheck },
    buildings: scene.buildings.map(b => ({
      id: b.id,
      tag: b.tag,
      use: b.use,
      floors: b.floors.value,
      footprintSqFt: b.footprintSqFt?.value ?? null,
      heightFt: b.height.aboveGradeFt,
      heightBasis: b.height.basis,
      oneLine: b.display.oneLine,
    })),
    features: scene.features.length,
    schedule: scene.schedule,
  };
}

/** The stalls a drawing states (the render job's quantities): the scheme's schedule, else the parking features drawn.
 *  Exported so the tie-out reads the same figure the render job sends (NUM-9). */
export function drawingStalls(schedule: Pick<DrawingScene['schedule'], 'stalls' | 'featureStalls'>): number | null {
  return schedule.stalls ?? schedule.featureStalls ?? null;
}
