import type { PlacedExterior } from '../render3d/portfolioExteriorMesh';
import polygonClipping from 'polygon-clipping';
import { isProvisionalPad } from '../housing/starterHomes';
import { OFFERED_HOME_IDS } from '../housing/originalDesigns';
import { placedArchitecture } from '../housing/architecture';
import { GRADED_KINDS, makeTerrain } from '../render3d/terrain';
import { planCurbLines, type CurbLine } from '../render3d/curbLines';
import {
  chooseEntryFace, clearAlongNormal, ENTRY_FACE_CLEAR_OVERRIDE_M, ENTRY_FACE_SEAL_MIN_M, type EntrySite,
} from '../render3d/entryWalk';
import { entryStepSlabs } from '../render3d/entrySteps';
import { isEntryRouteKind } from '../scene/entryRoute';
import { on, wallsOf, type ModeledEntry } from './architecture/kit';
import type { XY } from '../render3d/walkGrading';
import { point2274To3857 } from '../api/parcelTopo';
import type { ParkingTerrace } from '../render3d/terrain';
import type { Element } from '../../../engine/types';
import { isConstraintSource, type ConstraintSource } from '../api/sfV1Plan';
import { METERS_PER_FOOT } from '../../../engine/units';
import { pointsAlongSegment, type Segment } from '../../../components/site-planner/planRendering';
import { pointInPolygon, polygonArea } from '../scene/frame';
import { buildingHeight } from '../scene/heights';
import { residentialStreetTie } from './residentialStreetTie';
import { buildingUse, pavementKind } from '../scene/buildScene';
import { resolveHomeRender } from '../scene/homeRenderIdentity';
import { assessPools, massingDrawable, massingFrame } from './architecture/poolPlanning';
import { courtAmenities } from './architecture/courtAmenities';
import { isMappedAlley } from '../scene/mappedAlley';
import { outdoorAmenityKind, OUTDOOR_DECK_HEIGHT_FT } from '../scene/outdoorAmenity';
import { clearestAzimuth, MAX_WINDOWS, type RenderSlab, type RenderWindow } from './renderModel';
import { buildArchitecture, DEFAULT_STYLE, type ArchStyle } from './architecture';
import type { HouseAccess } from './architecture/fittedHouse';
import { buildTownCourtWalks } from './architecture/townCourtWalk';
import { houseAccessFromProperties } from '../housing/handoff';
import { stallStripes } from '../scene/sheetSvg';
import { seeded } from '../scene/landscape';

/** Selection→drawing handoff: design identity, garage flag, porch/entry anchors. */
function houseAccessFor(el: Element, driveways: Array<Array<[number, number]>>): HouseAccess | undefined {
  const properties = (el.properties ?? {}) as Record<string, unknown>;
  const access = houseAccessFromProperties(properties, driveways);
  if (access) return access;
  const catalogued = typeof properties.floorplanId === 'string' || typeof properties.housePlan === 'string';
  if (!catalogued && driveways.length === 0) return undefined;
  return {
    driveways,
    garage: typeof properties.houseGarage === 'boolean' ? properties.houseGarage : null,
    catalogued,
  };
}

export interface MassingPolygon {
  /** The plan element's id: the same id the plan and the sheets use. Absent on context. */
  id?: string;
  /** An open podium's courtyard at grade: graded level with its building's ground floor (owner, 12-09). */
  atGradeCourt?: true;
  /** True for a plan building: the only solids that can be selected. */
  building?: boolean;
  /** A parking garage inside a building (the plan's own `structured` marker): a level floor on its building's pad, not
   *  open paving on the site's sloped plane. */
  structured?: true;
  detached?: boolean;
  siteSurface?: boolean;
  /** One townhome: a home with its own services, whether or not a design is chosen for it. */
  townhome?: true;
  /** A street or alley taken from the map (a `road` element): it is there already, not part of the plan's site work. */
  mappedRoad?: true;
  /** The plan element's type, for a view that chooses its own materials. */
  kind?: string;
  /** An allocated stormwater surface, not a surveyed basin section or waterline. */
  stormwaterRole?: 'reservation' | 'basin-footprint';
  hazard?: 'wetland' | 'floodplain' | 'floodway' | 'slope';
  /** what the held land is (wetland, its buffer, a fill hold, a hillside), apart from its hatch */
  source?: ConstraintSource;
  privateDrive?: boolean;
  mappedAlley?: boolean;
  /** A mapped alley recorded as paved with pavers (a plan's own surface note, e.g. The Lanes A1.01 legend). */
  alleyPavers?: boolean;
  /** A drawn apron from a drive's mouth out to the street: the mouth's edge and how far the apron runs from it. The
   *  scene ramps its top from the site's pavement at the mouth down to the street's at the far end. */
  ramp?: { mouth: [[number, number], [number, number]]; lengthM: number; toward?: [number, number] };
  /** Polygon rings in local metres, centred on the plan's bbox centre */
  polygon: number[][][];
  /** Extrusion height in metres */
  elevation: number;
  color: [number, number, number, number];
  label: string;
}

const TYPE_COLORS: Record<string, [number, number, number, number]> = {
  building: [59, 130, 246, 230],
  'parking-bay': [226, 232, 240, 210],
  parking: [226, 232, 240, 210],
  'parking-aisle': [203, 213, 225, 190],
  circulation: [148, 163, 184, 190],
  road: [148, 163, 184, 190],
  greenspace: [134, 239, 172, 170],
};

/** Everything the 3D views draw, in local metres. */
export type MassingData = ReturnType<typeof buildMassingData>;

/** Site materials of the rendered view: pavement, parking and planted
 *  ground. A building's own materials are in renderModel. */
export const SITE_MATERIALS: Record<string, [number, number, number, number]> = {
  street: [128, 128, 126, 255],
  drive: [150, 150, 146, 255],
  driveway: [208, 204, 194, 255],
  walk: [196, 190, 176, 255],
  'parking-bay': [212, 212, 207, 255],
  parking: [212, 212, 207, 255],
  'parking-aisle': [158, 158, 154, 255],
  circulation: [158, 158, 154, 255],
  greenspace: [170, 202, 144, 255],
};

/** Height of an existing neighborhood building from its story count, in
 *  metres: an estimate, from the one table of story heights (scene/heights). */
export function buildingHeightM(floors: number): number {
  return buildingHeight('existing', floors).aboveGradeFt * METERS_PER_FOOT;
}

// The render path must distinguish an authored sidewalk from a vehicle
// circulation polygon. A named sidewalk takes its existing footprint, not a
// second inferred path or an asphalt edge curb.
function isModeledWalk(el: Element): boolean {
  if (el.type !== 'circulation') return false;
  const kind = el.properties?.kind;
  if (kind === 'walk' || kind === 'sidewalk' || kind === 'walkway' || kind === 'footpath') return true;
  const name = (el.name ?? '').trim();
  return /^walk$/i.test(name) || /(?:^|\s)(?:sidewalk|walkway|footpath)(?:\s*\([^)]*\))?$/i.test(name);
}

/**
 * Convert plan elements (EPSG:3857) into centred, true-ground-metre massing
 * polygons for the 3D view. Applies the Mercator scale factor cos(lat) so
 * horizontal distances match the extrusion heights (which are real metres) —
 * otherwise buildings at Nashville's latitude would look ~24% too squat.
 */
export function buildMassingData(
  elements: Element[],
  ground?: {
    /** The parcel's surveyed elevations (api/parcelTopo): the scene stands on them. */
    topo?: import('../api/parcelTopo').ParcelTopo | null;
    parcelRing?: number[][];
    pedestrianFrontage?: number[][];
    suppressIllustrativeGarageRamps?: boolean;
    envelopeRing?: number[][];
    /** Where the route to the street breaks: the end of the drive and the street edge it does not reach (EPSG:3857). */
    accessBreak?: { from: number[]; to: number[] } | null;
    /** Existing neighborhood buildings (3857) — extruded white context */
    contextBuildings?: Array<{ polygon: { coordinates: number[][][] }; stories: number }>;
    /** Neighbor parcel outlines (3857) — flat ground plates */
    contextParcels?: Array<{ coordinates: number[][][] }>;
    /** Front property edges (3857) — street trees plant along these, exactly
     *  like the 2D landscape pass (10 m spacing, 4 m end inset, drive skip) */
    frontEdges?: Segment[];
    /** Trees (3857, canopy radius in metres) from the drawing scene. When
     *  given they are used as they are, so the model and the sheet plant the
     *  same trees. */
    treePoints?: Array<{ at: number[]; radiusM: number }>;
    /** Street centre lines of the block (3857). */
    contextRoads?: Array<{ line: { coordinates: number[][] } }>;
    /** The architectural style the buildings are drawn in. It changes how they look and nothing else. */
    style?: ArchStyle;
    /** Named design studies for offline catalog QA only. The site planner never supplies these. */
    reviewHomeIds?: ReadonlySet<string>;
  }
): {
  polygons: MassingPolygon[];
  extent: number;
  groundPaths: Array<{ path: number[][]; color: [number, number, number, number]; widthM: number; envelope?: true; parcelLine?: true }>;
  contextPolygons: MassingPolygon[];
  /** Street-tree positions in the same centred local frame */
  trees: Array<{ position: [number, number]; radiusM?: number }>;
  /** Foundation planting from the rendered buildings: x, y, radius. */
  shrubs: Array<[number, number, number]>;
  /** Building IDs with a resolved authored, placed home. */
  authoredHomes?: string[];
  portfolioExteriors?: PlacedExterior[];
  /** Any assigned design drawn as a schematic rather than its selected model. */
  homeModelIssues?: Array<{ id: string; reason: string; kind?: 'study' | 'unassigned'; designId?: string }>;
  /** Walks, as lines to be drawn wide under what they follow: the plan's own
   *  streets (with a planted strip inside the walk) and the larger buildings. */
  walks: Array<{ id?: string; path: number[][]; widthM: number; strip: boolean }>;
  /** Curb and gutter: the free edges of the plan's streets, drives and parking courts (render3d/curbLines). */
  curbs: CurbLine[];
  /** The block's streets, centre lines in local metres. */
  roads: Array<{ id?: string; path: number[][] }>;
  /** The plan's own streets, centre lines in local metres (from the engine's street lines): what the grading profiles
   *  each street along (render3d/streetDesign). */
  streetLines?: Array<{ id: string; path: number[][]; privateLane?: boolean }>;
  /** The engine's finished pad elevation for each building, feet (its grading pass). */
  padElevationFt?: Record<string, number>;
  /** The engine's parking court (fn_mf_entry_grading court_plane_pts_2274): three points on its plane, local metres with the
   *  elevation in feet. The 3D paves this plane rather than fitting its own, so it matches the engine's floors and entries. */
  courtPlane?: Array<[number, number, number]>;
  /** The engine's parking terraces (fn_mf_terrace_plan entry_grading.parking_terraces), local metres. */
  parkingTerraces?: ParkingTerrace[];
  conceptDriveTie?: import('../render3d/conceptDriveTie').ConceptDriveTie;
  /** The engine's retaining walls: the line in local metres and the exposed height. */
  retainingWalls?: Array<{ id: string; path: number[][]; heightM: number }>;
  /** Stall stripes, where a bay's reported count divides into whole stalls. */
  stripes: Array<{ path: number[][] }>;
  /** Parked cars in some of those stalls. Illustration. */
  cars: RenderSlab[];
  /** The plan explicitly reports a disconnected approach to the street. */
  vehicleAccessBreak?: boolean;
  /** Where to look from for an aerial view: degrees clockwise from south,
   *  the diagonal least blocked by the existing buildings. */
  aerialAzimuth: number;
  /** A projected point (EPSG:3857) in this model's local metres. */
  toLocal: (p: number[]) => number[];
  /** Local metres back to the plan's frame (EPSG:3857): where the 2D canvas draws what this model positioned. */
  fromLocal?: (p: number[]) => [number, number];
  /** The property line in local metres: the grading's limit (no rough grading off the property). */
  parcelRing?: number[][];
  /** Spandrel rings at every floor line + parapet — the massing reads as a
   *  building with real floors, not an extruded slab. */
  floorLines: Array<{ id: string; path: number[][] }>;
  /** The rendered buildings: stacked stories in their materials. */
  slabs: RenderSlab[];
  /** Window bays on their walls. Illustration: the plan carries no elevations. */
  windows: RenderWindow[];
  /** Pitched roofs of houses and townhomes. Illustration above the eaves. */
  roofs: RenderWindow[];
  /** The site itself as a planted plate, when the parcel is known. */
  lawn: MassingPolygon[];
  /** Roof-line ring of each building, for the selection outline. */
  roofLines: Array<{ id: string; path: number[][] }>;
  /** The lots of a subdivision, as rings in local metres. */
  lots: number[][][];
  /** Scene origin (derived from the plan's own Mercator frame) — feeds the
   *  sun-study light; never a hardcoded city. */
  origin: { latDeg: number; lonDeg: number };
  /** The surveyed ground under the plan, in this model's frame; null or absent where the parcel has no survey. */
  /** Buildings that are one structure and so stand on one floor level, by id. */
  structures?: string[][];
  entrySite?: EntrySite;
  terrain?: import('../render3d/terrain').Terrain | null;
  /** Explicit proposed surface and controls for a reference render. Never a solver input. */
  referenceGrade?: import('../render3d/terrain').ReferenceGradeControls;
  referenceLawnRing?: number[][];
  /** Explicit design runs in local metres. Profiles are never applied to an entire road polygon. */
  referenceCurbRuns?: { id: string; back: [[number, number], [number, number]]; outside: 'left' | 'right' }[];
} {
  // retaining walls are drawn as walls by the grading (render3d/terrain), not as flat bands
  const drawable = elements.filter(e => massingDrawable(e) && e.properties?.kind !== 'retaining-wall');
  if (drawable.length === 0)
    return {
      polygons: [], extent: 100, groundPaths: [], contextPolygons: [], trees: [],
      floorLines: [], slabs: [], windows: [], roofs: [], lawn: [], roofLines: [], lots: [], shrubs: [], walks: [], curbs: [], roads: [], stripes: [], cars: [], aerialAzimuth: -38, toLocal: p => p, origin: { latDeg: 0, lonDeg: 0 },
    };

  const { minX, minY, maxX, maxY, frame } = massingFrame(drawable);
  const m = (p: number[]): number[] => frame.toMeters(p);
  const poolById = new Map(assessPools(drawable, m).map(p => [p.id, p]));
  // A building's height comes from the one place a story count becomes a
  // height (scene/heights), so the model, the plan and the sheets agree.
  // Outdoor amenity pads (pool decks) are a paved surface, not a story.
  const propertiesOutdoor = (el: Element) =>
    buildingUse(el) === 'amenity' ? outdoorAmenityKind(el.name, el.properties?.outdoor, el.properties?.outdoorUse) : undefined;
  const heightOf = (el: Element) => {
    const outdoor = propertiesOutdoor(el);
    if (buildingUse(el) === 'amenity' && outdoor) {
      return {
        aboveGradeFt: OUTDOOR_DECK_HEIGHT_FT,
        basis: 'estimated' as const,
        label: 'Estimated height' as const,
        levelsFt: [OUTDOOR_DECK_HEIGHT_FT],
        assumption: null,
        note: 'Outdoor amenity pad: paved deck surface, not an enclosed story.',
      };
    }
    return buildingHeight(buildingUse(el), (el.properties?.floors as number) ?? (el.properties?.stories as number) ?? 1, el.properties?.heightFt);
  };

  const homeRenderById = new Map(drawable.filter(el => el.type === 'building').map(el => [el.id, resolveHomeRender(el.properties)]));
  const canRenderHome = (id: string) => OFFERED_HOME_IDS.has(id) || ground?.reviewHomeIds?.has(id) === true;
  const planPolygons: MassingPolygon[] = drawable
    .filter(el => poolById.get(el.id)?.support !== 'unresolved')
    .map(el => {
    const hazard = el.properties?.hazardKind;
    const properties = (el.properties ?? {}) as Record<string, unknown>;
    // Saved SF v1 drafts predate the role. Only the separate pond_wkt ID
    // identifies a basin footprint. A generic pond designation is a hold.
    const plantingKind = String(properties.kind ?? '').toLowerCase().replace(/[\s_-]/g, '');
    const namedBiogarden = /^(?:bioretention|bioswale|biogarden|raingarden)(?:bed|basin)?$/.test(plantingKind);
    const stormwaterRole = el.type === 'greenspace' && (plantingKind === 'pond' || namedBiogarden)
      ? properties.stormwaterRole === 'reservation' ? 'reservation'
        : properties.stormwaterRole === 'basin-footprint' || namedBiogarden ||
          (properties.stormwaterRole == null && /^sfv1-pond-\d+$/.test(el.id))
          ? 'basin-footprint' : 'reservation'
      : undefined;
    const detached = el.type === 'building' && buildingUse(el) === 'house';
    const identity = detached ? homeRenderById.get(el.id) : null;
    const outlineOnly = detached && (identity?.status !== 'plan-model' || !canRenderHome(identity.design.id));
    return {
      id: el.id,
      building: el.type === 'building',
      ...(outlineOnly || isProvisionalPad(el) || (el.type === 'building' && buildingUse(el) === 'amenity' && propertiesOutdoor(el)) ? { siteSurface: true } : {}),
      ...(detached ? { detached: true } : {}),
      ...(el.type === 'building' && buildingUse(el) === 'townhome' ? { townhome: true as const } : {}),
      ...(el.type === 'road' ? { mappedRoad: true as const } : {}),
      kind: isModeledWalk(el) ? 'walk' : (stormwaterRole || properties.kind === 'pond') ? 'pond' : pavementKind(el) ?? el.type,
      ...(isMappedAlley(el) ? { mappedAlley: true, ...(/paver/i.test(String((el.properties as { surface?: unknown }).surface ?? '')) ? { alleyPavers: true } : {}) } : {}),
      ...(stormwaterRole ? { stormwaterRole } : {}),
      ...(hazard === 'wetland' || hazard === 'floodplain' || hazard === 'floodway' || hazard === 'slope' ? { hazard } : {}),
      ...(isConstraintSource(el.properties?.constraintSource) ? { source: el.properties.constraintSource } : {}),
      ...(el.properties?.privateDrive === true || /private drive/i.test(el.name ?? '') ? { privateDrive: true } : {}),
      ...(el.type === 'greenspace' && el.properties?.atGrade === true ? { atGradeCourt: true as const } : {}),
      ...(el.type === 'parking' && el.properties?.structured === true ? { structured: true as const } : {}),
      polygon: el.geometry.coordinates.map(ring => ring.map(m)),
      elevation: el.type === 'building' ? heightOf(el).aboveGradeFt * METERS_PER_FOOT : 0.15,
      color: TYPE_COLORS[el.type]!,
      label: el.type === 'building'
        ? (propertiesOutdoor(el)
          ? (poolById.get(el.id)?.status === 'does-not-fit' ? 'Outdoor terrace · pool does not fit' : `${el.name ?? el.id} · outdoor deck`)
          : `${el.name ?? el.id} · ${Math.max(1, Math.floor((el.properties?.floors as number) ?? 1))} floors`)
        : el.name ?? el.id,
    };
  });
  // Paving wins over a green it overlaps. The parking-field redraw can lay bays and aisles over ground the drafter left as
  // common green without trimming the green (468 Ponder Pl, 12-09: 21,856 of 31,866 SF of green on pavement), and the
  // model drew grass over the asphalt (owner: "you have asphalt ontop of grass areas"). The green keeps what the paving leaves.
  const polygons: MassingPolygon[] = (() => {
    const paving = planPolygons.filter(q => !q.building && q.kind != null && ['drive', 'parking', 'parking-bay', 'parking-aisle', 'circulation'].includes(q.kind));
    if (!paving.length) return planPolygons;
    const flat = (rings: number[][][]) => rings.map(r => r.map(v => [v[0] ?? 0, v[1] ?? 0] as [number, number]));
    const bbox = (rings: number[][][]) => { const r = rings[0] ?? []; const xs = r.map(v => v[0] ?? 0), ys = r.map(v => v[1] ?? 0); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };
    const boxes = paving.map(q => ({ q, b: bbox(q.polygon) }));
    return planPolygons.flatMap(q => {
      if (q.kind !== 'greenspace' || q.stormwaterRole) return [q];
      const b = bbox(q.polygon);
      const over = boxes.filter(o => o.b[0]! < b[2]! && o.b[2]! > b[0]! && o.b[1]! < b[3]! && o.b[3]! > b[1]!).map(o => flat(o.q.polygon));
      if (!over.length) return [q];
      let left: polygonClipping.MultiPolygon;
      try { left = polygonClipping.difference(flat(q.polygon) as polygonClipping.Polygon, ...(over as polygonClipping.Polygon[])); } catch { return [q]; }
      const before = polygonArea(q.polygon), after = left.reduce((t, piece) => t + polygonArea(piece), 0);
      if (before - after < 0.5) return [q];
      // pieces under about 15 SF are slivers along the paving edge
      return left.filter(piece => polygonArea(piece) >= 1.4).map((piece, i) => ({ ...q, id: i ? `${q.id}:${i}` : q.id, polygon: piece as number[][][] }));
    });
  })();

  // Parcel + envelope outlines on the ground plane, in the SAME centred frame
  const groundPaths: Array<{ path: number[][]; color: [number, number, number, number]; widthM: number; envelope?: true; parcelLine?: true }> = [];
  const toLocal = (ring: number[][]) => ring.map(p => [...m(p), 0.05]);
  if (ground?.parcelRing && ground.parcelRing.length >= 4) {
    // a thin dark line, drawn only with Plan lines on: at 3 ft wide in slate it read as a blue band beside the sidewalk
    // (live 3D audit, 12-10; owner, 12-09: "We don't need the orange or blue in the 3d view")
    groundPaths.push({ path: toLocal(ground.parcelRing), color: [58, 58, 58, 255], widthM: 0.3, parcelLine: true });
  }
  if (ground?.envelopeRing && ground.envelopeRing.length >= 4) {
    groundPaths.push({ path: toLocal(ground.envelopeRing), color: [37, 99, 235, 200], widthM: 0.5, envelope: true });
  }
  // the unresolved connection sits at the same place the plan marks it
  if (ground?.accessBreak) {
    groundPaths.push({ path: toLocal([ground.accessBreak.from, ground.accessBreak.to]), color: [220, 38, 38, 255], widthM: 1.4 });
    // a ring round the end of the drive, so a short break still reads from across the site
    const [bx, by] = m(ground.accessBreak.from);
    const ring: number[][] = [];
    for (let i = 0; i <= 24; i++) ring.push([(bx ?? 0) + 6 * Math.cos((i / 24) * Math.PI * 2), (by ?? 0) + 6 * Math.sin((i / 24) * Math.PI * 2), 0.05]);
    groundPaths.push({ path: ring, color: [220, 38, 38, 255], widthM: 1.1 });
  }

  // Neighborhood context in the SAME centred frame: existing buildings as
  // white massing (ed_stories × 10 ft), neighbor parcels as ground plates.
  const contextPolygons: MassingPolygon[] = [];
  for (const p of ground?.contextParcels ?? []) {
    const ring = p.coordinates?.[0];
    if (!ring || ring.length < 4) continue;
    contextPolygons.push({
      polygon: [ring.map(m)],
      elevation: 0.05,
      color: [241, 245, 249, 160],
      label: 'Neighboring parcel',
    });
  }
  for (const b of ground?.contextBuildings ?? []) {
    const ring = b.polygon?.coordinates?.[0];
    if (!ring || ring.length < 4) continue;
    contextPolygons.push({
      polygon: [ring.map(m)],
      elevation: buildingHeightM(b.stories),
      color: [255, 255, 255, 235],
      label: `Existing · ${Math.max(1, Math.round(b.stories))} floors`,
    });
  }

  // Street trees mirror the 2D landscape pass: planted along FRONT property
  // edges at 10 m spacing (4 m end inset), skipping points near a drive so
  // the curb cut stays clear. Same rules, same trees — only the projection
  // into the centred frame differs.
  const trees: Array<{ position: [number, number]; radiusM?: number }> = [];
  if (ground?.treePoints) {
    for (const t of ground.treePoints) trees.push({ position: m(t.at) as [number, number], radiusM: t.radiusM });
  } else if (ground?.frontEdges?.length) {
    const driveRings = elements
      .filter(e => e.type === 'circulation')
      .map(e => e.geometry?.coordinates?.[0])
      .filter((r): r is number[][] => Array.isArray(r));
    const nearDrive = (x: number, y: number): boolean =>
      driveRings.some(ring => ring.some(([dx, dy]) => Math.hypot(dx - x, dy - y) < 8));
    for (const edge of ground.frontEdges) {
      for (const [tx, ty] of pointsAlongSegment(edge, 10, 4)) {
        if (nearDrive(tx, ty)) continue;
        trees.push({ position: m([tx, ty]) as [number, number] });
      }
    }
  }

  // Floor banding: a spandrel ring at the top of every story, the last at the
  // roof line. The levels are the scene's (scene/heights).
  const floorLines: Array<{ id: string; path: number[][] }> = [];
  for (const el of drawable) {
    if (el.type !== 'building' || poolById.has(el.id)) continue;
    const ring = el.geometry.coordinates[0];
    if (!ring || ring.length < 4) continue;
    const local = ring.map(m);
    for (const zFt of heightOf(el).levelsFt.slice(0, 30)) {
      const z = zFt * METERS_PER_FOOT;
      floorLines.push({ id: el.id, path: local.map(p => [p[0] ?? 0, p[1] ?? 0, z]) });
    }
  }

  // The rendered buildings (architecture.ts). A house turns its front to the
  // nearest pavement; bays widen on a very large plan so the model stays light.
  const roofLines: Array<{ id: string; path: number[][] }> = [];
  const buildings = drawable.filter(el => el.type === 'building');
  const vehiclePavement: Array<[number, number]> = drawable
    .filter(el => el.type === 'circulation' || el.type === 'parking-aisle')
    .flatMap(el => densify((el.geometry.coordinates[0] ?? []).map(m)));
  // Walks and the graded frontage sidewalk are stoop targets too (GRD-6): without them a
  // townhome door that faces a sidewalk stops short in the lawn, and a mews door has nothing to reach.
  const modeledWalkTargets: Array<[number, number]> = drawable
    .filter(el => isModeledWalk(el))
    .flatMap(el => densify((el.geometry.coordinates[0] ?? []).map(m)));
  const streetWalkTargets: Array<[number, number]> = [];
  const streetWalkPaths: Array<{ id: string; path: number[][]; widthM: number; strip: boolean }> = [];
  for (const el of drawable) {
    const kind = isModeledWalk(el) ? null : pavementKind(el);
    const guideOnly = el.type === 'road' || isMappedAlley(el);
    if (guideOnly || kind !== 'street' || el.properties?.privateDrive === true || /private drive/i.test(el.name ?? '')) continue;
    const ringsM = el.geometry.coordinates.map(r => r.map(p => [...m(p)]));
    const strip = 6 * METERS_PER_FOOT, walk = 5 * METERS_PER_FOOT;
    for (const [index] of el.geometry.coordinates.entries()) {
      const path = offsetRingAway(ringsM[index]!, ringsM, strip + walk / 2);
      streetWalkPaths.push({ id: `${el.id}:${index}`, path, widthM: walk, strip: false });
      streetWalkTargets.push(...densify(path));
    }
  }
  const driveways = drawable.filter(el => pavementKind(el) === 'driveway')
    .map(el => (el.geometry.coordinates[0] ?? []).map(v => m(v) as [number, number]));
  const style = ground?.style ?? DEFAULT_STYLE;
  const roadFrontage = (ground?.contextRoads ?? []).flatMap(road => densify((road.line?.coordinates ?? []).map(m)));
  const frontage = roadFrontage.length ? roadFrontage : (ground?.frontEdges ?? []).flatMap(edge => densify(edge.map(m)));
  const outlines = buildings.map(el => (el.geometry.coordinates[0] ?? []).map(m));
  const townHomes = buildings
    .filter(el => buildingUse(el) === 'townhome' && !propertiesOutdoor(el))
    .map(el => ({ id: el.id, ring: (el.geometry.coordinates[0] ?? []).map(p => m(p) as [number, number]) }))
    .filter(h => h.ring.length >= 4);
  const hardForCourt = [...vehiclePavement, ...modeledWalkTargets, ...streetWalkTargets, ...frontage];
  const court = buildTownCourtWalks(townHomes, hardForCourt, townHomes.map(h => h.ring));
  const pavement: Array<[number, number]> = [...vehiclePavement, ...modeledWalkTargets, ...streetWalkTargets, ...frontage, ...court.targets];
  const outlinePoints = (el: Element) => densify((el.geometry.coordinates[0] ?? []).map(m));
  const pools = buildings.filter(el => poolById.get(el.id)?.status === 'included').flatMap(outlinePoints);
  const clubhouses = buildings.filter(el => buildingUse(el) === 'amenity' && !propertiesOutdoor(el)).flatMap(outlinePoints);
  // A parking structure under the plan (a wrap's garage): its footprint, the height of its deck,
  // and where the engine puts its entries. The deck is as high as the parking levels of the
  // buildings that stand on it, read from the same story heights as everything else.
  const inside = (p: number[], ring: number[][]) => pointInPolygon(p[0] ?? 0, p[1] ?? 0, [ring]);
  const middleOf = (ring: number[][]) => [ring.reduce((t, q) => t + (q[0] ?? 0), 0) / Math.max(1, ring.length), ring.reduce((t, q) => t + (q[1] ?? 0), 0) / Math.max(1, ring.length)];
  // a point inside the ring itself: the vertex average of a C- or L-shaped court can fall outside it (1023 21st Ave N:
  // the deck courtyard's average landed in the open pocket, so the court was drawn at grade under the garage deck)
  const pointWithin = (ring: number[][]) => {
    const c = middleOf(ring);
    if (inside(c, ring)) return c;
    const n = ring.length - 1;
    for (let k = 2; k < n; k++) for (let i = 0; i < n; i++) {
      const a = ring[i]!, b = ring[(i + k) % n]!;
      const q = [((a[0] ?? 0) + (b[0] ?? 0)) / 2, ((a[1] ?? 0) + (b[1] ?? 0)) / 2];
      if (inside(q, ring)) return q;
    }
    return c;
  };
  const garages = drawable
    .filter(el => el.type === 'parking' && el.properties?.structured === true)
    .map(el => {
      const garageRings = el.geometry.coordinates.map(r => r.map(m));
      const ring = garageRings[0] ?? [];
      const levels = Math.max(1, Math.round(Number(el.properties?.levels) || 1));
      const deckM = (buildingHeight('apartments', levels).aboveGradeFt) * METERS_PER_FOOT;
      const entries = (Array.isArray(el.properties?.garageEntries) ? el.properties.garageEntries as number[][] : []).map(p => m(p));
      // Shared ParkingFacility ramps (both landings) when the adapter attached them —
      // schematic plates never carry facilityRamps (P0→G3).
      const facilityRamps = !ground?.suppressIllustrativeGarageRamps && Array.isArray(el.properties?.facilityRamps)
        ? (el.properties!.facilityRamps as Array<{
            id: string; gradePct: number | null;
            lower: { x: number; y: number; zFt?: number | null } | null;
            upper: { x: number; y: number; zFt?: number | null } | null;
          }>).filter(r => r.lower && r.upper)
        : [];
      const schematic = el.properties?.schematic === true
        || el.properties?.parkingFacilitySchematic === true
        || (el.properties?.synthesized === true && el.properties?.operable !== true);
      // the buildings of this structure: the bars the engine says stand over it, and any that touch it
      const bars = buildings.filter(b => b.properties?.overGarage === true || b.properties?.wrapBar != null).map(b => b.id);
      // what stands on the deck: a building wholly inside the garage's footprint that is not one of its bars
      const onDeck = buildings.filter(b => {
        if (bars.includes(b.id) || b.properties?.atGrade === true) return false;
        const pool = poolById.get(b.id);
        if (pool) return pool.garageId === el.id && pool.support === 'garage-deck';
        const outline = (b.geometry.coordinates[0] ?? []).map(m);
        // A site-surface deck touching a garage's edge is not a rooftop pool.
        if (propertiesOutdoor(b)) {
          try {
            const pad = b.geometry.coordinates.map(r => r.map(m)) as polygonClipping.Polygon;
            const overlap = polygonClipping.difference(pad, [ring] as polygonClipping.Polygon);
            return overlap.length === 0;
          } catch { return false; }
        }
        return inside(middleOf(outline), ring);
      }).map(b => b.id);
      return { id: el.id, label: el.name ?? 'Garage', ring, garageRings, levels, deckM, entries, bars, onDeck, facilityRamps, schematic };
    })
    .filter(g => g.ring.length >= 4);
  const garageOf = (el: Element) => garages.find(g => g.bars.includes(el.id)) ?? null;
  const deckUnder = (el: Element) => garages.find(g => g.onDeck.includes(el.id)) ?? null;
  const hostedPoolFaces = buildings.filter(b => b.properties?.groundFloorUse === 'amenity')
    .map(b => ({ deck: deckUnder(b)?.id ?? null, points: outlinePoints(b) }));
  // One structure stands on one floor level. A garage and everything on it is one structure; so
  // are larger buildings that stand against each other (the legs of an L, bars joined at a corner).
  // Houses and row homes are left out: a row steps down a slope home by home.
  const structures: string[][] = garages.map(g => [g.id, ...g.bars, ...g.onDeck]);
  const big = buildings.filter(b => { const u = buildingUse(b); return u === 'apartments' || (u === 'amenity' && !propertiesOutdoor(b)) || u === 'other'; });
  const ringOfBig = big.map(b => (b.geometry.coordinates[0] ?? []).map(m));
  const near = (A: number[][], B: number[][]) => A.some(q => inside(q, B) || B.some(r => Math.hypot((q[0] ?? 0) - (r[0] ?? 0), (q[1] ?? 0) - (r[1] ?? 0)) < 1.5));
  big.forEach((b, i) => {
    for (let j = i + 1; j < big.length; j++) {
      if (!near(ringOfBig[i]!, ringOfBig[j]!) && !near(ringOfBig[j]!, ringOfBig[i]!)) continue;
      const a = structures.find(s => s.includes(b.id)), c = structures.find(s => s.includes(big[j]!.id));
      if (a && c) { if (a !== c) { a.push(...c); structures.splice(structures.indexOf(c), 1); } }
      else if (a) a.push(big[j]!.id);
      else if (c) c.push(b.id);
      else structures.push([b.id, big[j]!.id]);
    }
  });
  const asXY=(p:number[]):XY=>[p[0]!,p[1]!];
  const parcelLocal = (ground?.parcelRing??[]).map(p=>asXY(m(p)));
  const mappedFrontage = (ground?.pedestrianFrontage??[]).map(p=>asXY(m(p)));
  const inPolygons = (ps:MassingPolygon[])=>ps.map(p=>({polygon:p.polygon.map(r=>r.map(asXY)),...(p.kind?{kind:p.kind}:{})}));
  const builtPolys=inPolygons(polygons.filter(p=>p.building&&!p.siteSurface));
  const hazardPolys=inPolygons(polygons.filter(p=>p.hazard||p.stormwaterRole));
  const vehiclePolys=inPolygons(polygons.filter(p=>!p.building&&!p.hazard&&GRADED_KINDS.includes(p.kind??'')));
  const wantsEntry = !!ground?.topo && mappedFrontage.length>=2 && parcelLocal.length>=3;
  const entryFaces = new Map(wantsEntry?buildings.flatMap(el=>{
    if(buildingUse(el)!=='apartments'||garageOf(el)||deckUnder(el))return [];
    const r=el.geometry.coordinates[0]?.map(m);
    if(!r)return [];
    const faces=wallsOf([r]).map((w,index)=>({index,at:on(w,w.len/2),normal:w.n,length:w.len}));
    const face=chooseEntryFace(faces,parcelLocal,mappedFrontage,[...builtPolys,...hazardPolys,...vehiclePolys]);
    return face==null?[]:[[el.id,face] as const];
  }):[]);
  // The engine's door (fn_mf_entry_grading_core: first point of the entrance route) usually wins so the 3D door,
  // entry walk, sheet marker and engine ramp/stairs share one place (owner, 12-09: work in tangent). Exception:
  // when chooseEntryFace found a long clear corridor (≥ ENTRY_FACE_CLEAR_OVERRIDE_M) and the engine wall is
  // shorter — live 451 Ponder Bldg 3: engine ~8 m then a parking seal, face 2 has 24 m clear and connects —
  // keep that face instead of pinning the sealed engine door. Shorter facade wins stay engine (Bldg 1/2 soft-drive).
  const entryAlong = new Map<string, number>();
  const entryObstacles = [...builtPolys, ...hazardPolys, ...vehiclePolys];
  for (const el of buildings) {
    const route = el.properties?.entryRoute3857;
    if (buildingUse(el)!=='apartments'||garageOf(el)||deckUnder(el)||!Array.isArray(route)||!Array.isArray(route[0])) continue;
    const r=el.geometry.coordinates[0]?.map(m);
    if(!r)continue;
    const wallList = wallsOf([r]);
    const hit=engineDoorWall(wallList, asXY(m(route[0] as number[])));
    if(!hit)continue;
    const chosen = entryFaces.get(el.id);
    const openOf = (index: number) => {
      const w = wallList[index];
      if (!w) return 0;
      return clearAlongNormal(on(w, w.len / 2), w.n, parcelLocal, entryObstacles);
    };
    const openHit = openOf(hit.index);
    const openChosen = chosen != null ? openOf(chosen) : 0;
    // Only when the engine wall clears the landing but is still short of a long corridor
    // (parking-sealed), and chooseEntryFace found a ≥20 m clear face — 451 Bldg 3 face 2.
    const keepClearerFace = chosen != null && chosen !== hit.index
      && openChosen >= ENTRY_FACE_CLEAR_OVERRIDE_M
      && openHit >= ENTRY_FACE_SEAL_MIN_M
      && openHit < ENTRY_FACE_CLEAR_OVERRIDE_M
      && openChosen > openHit;
    if (!keepClearerFace) {
      entryFaces.set(el.id, hit.index);
      entryAlong.set(el.id, hit.along);
    }
  }
  const draw = (scale: number) => {
    const slabs: RenderSlab[] = [], windows: RenderWindow[] = [], roofs: RenderWindow[] = [];
    const entries: { id:string;door:ModeledEntry }[]=[];
    const shrubs: Array<[number, number, number]> = [];
    const authoredHomes: string[] = [];
    const portfolioExteriors: PlacedExterior[] = [];
    const homeModelIssues: NonNullable<MassingData['homeModelIssues']> = [];
    buildings.forEach((el, i) => {
      const rings = el.geometry.coordinates.map(r => r.map(m));
      // A provisional pad (no home plan chosen) is still drawn as a house: its footprint, the engine's
      // storeys and a generic roof, in the context style (owner, 11-27: "why aren't we rendering houses",
      // 73 flat slabs on 6031 E Bend Dr). Its name says it is a provisional pad, and the schedule and the
      // house-plans line count it as one, so the massing is never read as a chosen design.
      const outdoor = propertiesOutdoor(el);
      const pool = poolById.get(el.id);
      // An unsupported reservation is not a buildable surface. Do not put any of it at grade.
      if (pool?.support === 'unresolved') return;
      const label = outdoor
        ? (pool?.status === 'does-not-fit' ? 'Outdoor terrace · pool does not fit' : `${el.name ?? el.id} · outdoor deck`)
        : `${el.name ?? el.id} · ${Math.max(1, Math.floor((el.properties?.floors as number) ?? 1))} floors`;
      const use = buildingUse(el), properties = el.properties;
      const garage = garageOf(el), deck = deckUnder(el);
      const neighbours = outlines.filter((_, j) => j !== i && !propertiesOutdoor(buildings[j]!));
      const identity = homeRenderById.get(el.id);
      const authoredIdentity = identity?.status === 'plan-model' && (use !== 'house' || canRenderHome(identity.design.id)) ? identity : null;
      const asset = authoredIdentity?.design.exteriorAsset;
      const homeFootprint = (label: string): RenderSlab => ({
        id: el.id, polygon: rings, building: true, elevation: 0.05, homeFootprint: true, part: 'body', color: [196, 155, 80, 255], label,
      });
      if (asset && authoredIdentity) portfolioExteriors.push({
        id: el.id, slug: asset.slug, revision: authoredIdentity.revision, origin: frame.toMeters(authoredIdentity.origin), axis: frame.toMeters(authoredIdentity.axis),
      });
      const authored = asset
        ? { slabs: [{ ...homeFootprint(label), elevation: asset.heightFt * METERS_PER_FOOT }],
            glass: [], flats: [], shrubs: [] }
        : authoredIdentity
        ? placedArchitecture(authoredIdentity.design, el.id, label, m(authoredIdentity.origin), m(authoredIdentity.axis), scale > 1.6, neighbours, authoredIdentity.mirror) : null;
      if (authored) authoredHomes.push(el.id);
      const designId = typeof properties?.housingDesignId === 'string' ? properties.housingDesignId
        : typeof properties?.housePlan === 'string' ? properties.housePlan : undefined;
      if (authored && identity?.status === 'plan-model' && identity.studyReason)
        homeModelIssues.push({ id: el.id, reason: identity.studyReason, kind: 'study', ...(designId ? { designId } : {}) });
      const outlineOnly = use === 'house' && !authored;
      if ((identity || outlineOnly) && !authored) homeModelIssues.push({
        id: el.id,
        ...(isProvisionalPad(el) ? { kind: 'unassigned' as const } : {}),
        reason: identity?.status === 'schematic' && !isProvisionalPad(el) ? identity.reason
          : isProvisionalPad(el) ? 'No catalog design is assigned to this pad.'
          : 'The design is outside the active Middle Tennessee and West Heiman catalog.',
        ...(designId ? { designId } : {}),
      });
      const a = authored ?? buildArchitecture(el.id, identity ? label + ' · schematic only' : label, rings, use, heightOf(el), pavement, scale, style, neighbours, frontage,
        use === 'house' ? houseAccessFor(el, driveways) : undefined,
        garage ? { ring: garage.ring, deckM: garage.deckM, over: properties?.overGarage === true } : null,
        { ...(outdoor ? { outdoor } : {}), pools,
          ...(pool ? { poolFit: pool.fit } : {}),
          clubhouses: pool ? [
            ...buildings.filter(b => buildingUse(b) === 'amenity' && !propertiesOutdoor(b) &&
              (deckUnder(b)?.id ?? null) === pool.garageId).flatMap(outlinePoints),
            ...hostedPoolFaces.filter(b => b.deck === pool.garageId).flatMap(b => b.points)] : clubhouses,
          ...(entryFaces.has(el.id) ? { siteEntryFace: entryFaces.get(el.id)! } : {}),
          ...(entryAlong.has(el.id) ? { siteEntryAlong: entryAlong.get(el.id)! } : {}),
          hosted: properties?.groundFloorUse === 'amenity' });
      if (use==='apartments'&&!garage&&!deck&&'entry' in a&&a.entry) entries.push({id:el.id,door:a.entry});
      if (deck) {
        // it stands on the garage's deck, not on the ground under it
        for (const sl of a.slabs) for (const r of sl.polygon) for (const q of r) q[2] = (q[2] ?? 0) + deck.deckM;
        for (const f of [...a.glass, ...a.flats]) for (const q of f.polygon) q[2] = (q[2] ?? 0) + deck.deckM;
        a.shrubs.length = 0;
      }
      if (outlineOnly) {
        // Keep the engine's pad and the graded paving interfaces. Do not show
        // invented walls, windows, roof or foundation planting on this lot.
        slabs.push(homeFootprint(`${el.name ?? el.id} · pad only`), ...a.slabs.filter(s => s.approach));
      } else slabs.push(...a.slabs);
      // the engine's entry ramp or stairs, door to court, the same route the plan and sheet draw
      const route = use === 'apartments' && !garage && !deck ? properties?.entryRoute3857 : undefined;
      if (Array.isArray(route) && route.length >= 2 && isEntryRouteKind(properties?.entryRouteKind) && typeof properties?.entryRiseFt === 'number')
        slabs.push(...entryStepSlabs(el.id, (route as number[][]).map(q => asXY(m(q))), properties.entryRouteKind, properties.entryRiseFt * METERS_PER_FOOT,
          typeof properties.entryRisers === 'number' ? properties.entryRisers : null, typeof properties.entryRampRuns === 'number' ? properties.entryRampRuns : null));
      if (!outlineOnly) {
        windows.push(...a.glass);
        roofs.push(...a.flats);
        shrubs.push(...a.shrubs);
      }
    });
    for (const g of garages) {
      // the garage itself: a concrete structure as high as its parking levels, with the deck on top
      const garagePolygon = g.garageRings as polygonClipping.Polygon;
      slabs.push({ id: g.id, building: true, polygon: g.garageRings.map(r => r.map(q => [q[0] ?? 0, q[1] ?? 0, 0])), elevation: g.deckM - 0.25, color: [176, 174, 168, 255], surface: 'concrete', part: 'base', label: g.label });
      // The raised landscape must not pave over the recessed water surface.
      const poolsOnDeck = buildings.filter(b => g.onDeck.includes(b.id) && !!poolById.get(b.id)?.fit)
        .map(b => b.geometry.coordinates.map(r => r.map(m)) as polygonClipping.Polygon);
      // the deck's concrete top, without the planted courts: a court laid a few centimetres over the same concrete
      // fought it for depth, and from any distance the court read as bands of grass and concrete (owner, 12-02:
      // "fix the parking stripes in the courtyard"). Courts take their own outline out of the deck.
      const deckCourts = drawable.filter(el => el.type === 'greenspace' && el.properties?.atGrade !== true)
        .map(el => el.geometry.coordinates.map(r => r.map(m)) as polygonClipping.Polygon)
        .filter(c => (c[0]?.length ?? 0) >= 4 && inside(pointWithin(c[0]!), g.ring));
      let deckTop: polygonClipping.MultiPolygon = [garagePolygon];
      if (deckCourts.length) {
        try { deckTop = polygonClipping.difference(garagePolygon, ...deckCourts); }
        catch { deckTop = [garagePolygon]; }
      }
      for (const piece of deckTop) slabs.push({ id: g.id, building: true, polygon: piece.map(r => r.map(q => [q[0] ?? 0, q[1] ?? 0, g.deckM - 0.25])), elevation: 0.25, color: [198, 196, 190, 255], surface: 'concrete', part: 'detail', label: g.label });
      // planted courts on the deck are drawn on the deck
      for (const el of drawable) {
        if (el.type !== 'greenspace') continue;
        const ring = (el.geometry.coordinates[0] ?? []).map(m);
        if (ring.length < 4 || !inside(pointWithin(ring), g.ring)) continue;
        // a courtyard at grade stays on the ground even where its outline reaches into the garage's bounds
        if (el.properties?.atGrade === true) continue;
        const court = el.geometry.coordinates.map(r => r.map(m)) as polygonClipping.Polygon;
        let courtPieces = [court];
        if (poolsOnDeck.length) {
          try { courtPieces = polygonClipping.difference(court, ...poolsOnDeck); }
          catch { continue; } // do not draw an opaque landscape above the pool on invalid input
        }
        for (const piece of courtPieces) slabs.push({
          // planting soil over the structural deck, about 18 in: it sits on the slab, never level with it
          id: g.id, building: true, polygon: piece.map(r => r.map(([x, y]) => [x, y, g.deckM - 0.25])),
          elevation: 0.7, color: [118, 142, 92, 255], surface: 'grass', part: 'detail', label: el.name ?? 'Court',
        });
      }
      // Prefer ParkingFacility ramps (both landings) when the adapter attached them.
      for (const fr of g.facilityRamps) {
        const lo = fr.lower!, up = fr.upper!;
        const lx = lo.x, ly = lo.y, ux = up.x, uy = up.y;
        const dx = ux - lx, dy = uy - ly, len = Math.hypot(dx, dy) || 1;
        const ix = dx / len, iy = dy / len, tx = -iy, ty = ix;
        const rise = Math.max(0.5, ((up.zFt ?? 0) - (lo.zFt ?? 0)) * METERS_PER_FOOT || g.deckM);
        const rampHalf = 2.0;
        const steps = Math.max(5, Math.min(24, Math.ceil(rise / 0.4)));
        const part = (ring: number[][], z0: number, elev: number, color: number[], surface: 'concrete', label: string) => {
          slabs.push({
            id: g.id, building: true,
            polygon: [ring.map(q => [q[0] ?? 0, q[1] ?? 0, z0])],
            elevation: elev, color: color as [number, number, number, number], surface, part: 'detail', label,
          });
        };
        for (let i = 0; i < steps; i++) {
          const a0 = (i / steps) * len, a1 = ((i + 1) / steps) * len;
          const z0 = (i / steps) * rise, z1 = ((i + 1) / steps) * rise;
          part([
            [lx + ix * a0 + tx * -rampHalf, ly + iy * a0 + ty * -rampHalf],
            [lx + ix * a0 + tx * rampHalf, ly + iy * a0 + ty * rampHalf],
            [lx + ix * a1 + tx * rampHalf, ly + iy * a1 + ty * rampHalf],
            [lx + ix * a1 + tx * -rampHalf, ly + iy * a1 + ty * -rampHalf],
          ], z0, Math.max(0.12, z1 - z0 + 0.05), [92, 90, 86, 255], 'concrete', `Garage ramp · ${fr.gradePct ?? 12}%`);
        }
      }
      // each entry: a dark portal in a concrete frame, standing where the engine puts the way in, always (owner,
      // 12-01, 1011 21st Ave N: "no garage door or driveway shown"; the portal used to be skipped whenever the
      // facility supplied its own ramps, which sit inside the plate where nobody sees them); then a car ramp into the
      // plate, only when the facility supplied none.
      for (const e of g.entries) {
        let best: { a: number[]; b: number[]; d: number } | null = null;
        for (let i = 1; i < g.ring.length; i++) {
          const a = g.ring[i - 1]!, b = g.ring[i]!;
          const ex = (b[0] ?? 0) - (a[0] ?? 0), ey = (b[1] ?? 0) - (a[1] ?? 0), l2 = ex * ex + ey * ey || 1;
          const t = Math.max(0, Math.min(1, (((e[0] ?? 0) - (a[0] ?? 0)) * ex + ((e[1] ?? 0) - (a[1] ?? 0)) * ey) / l2));
          const d = Math.hypot((e[0] ?? 0) - ((a[0] ?? 0) + ex * t), (e[1] ?? 0) - ((a[1] ?? 0) + ey * t));
          if (!best || d < best.d) best = { a: [(a[0] ?? 0) + ex * t, (a[1] ?? 0) + ey * t], b: [ex / Math.sqrt(l2), ey / Math.sqrt(l2)], d };
        }
        if (!best) continue;
        const [px, py] = best.a as [number, number], [tx, ty] = best.b as [number, number];
        // outward is the side of the wall the entry point lies on; inward runs into the garage
        const side = ((e[0] ?? 0) - px) * -ty + ((e[1] ?? 0) - py) * tx >= 0 ? 1 : -1;
        const nx = -ty * side, ny = tx * side;
        const ix = -nx, iy = -ny;
        const half = 3.6, high = Math.min(3.2, Math.max(2.4, g.deckM - 0.6));
        const quad = (s0: number, s1: number, d0: number, d1: number) => [[px + tx * s0 + nx * d0, py + ty * s0 + ny * d0], [px + tx * s1 + nx * d0, py + ty * s1 + ny * d0], [px + tx * s1 + nx * d1, py + ty * s1 + ny * d1], [px + tx * s0 + nx * d1, py + ty * s0 + ny * d1]];
        const part = (ring: number[][], z: number, h: number, color: [number, number, number, number], surface: NonNullable<RenderSlab['surface']>, label: string) =>
          slabs.push({ id: g.id, building: true, polygon: [ring.map(q => [q[0] ?? 0, q[1] ?? 0, z])], elevation: h, color, surface, part: 'detail', label });
        part(quad(-half, half, -0.05, 0.12), 0, high, [30, 32, 36, 255], 'plain', 'Garage entry');
        part(quad(-half - 0.45, -half, -0.05, 0.4), 0, high + 0.45, [150, 148, 142, 255], 'concrete', 'Garage entry');
        part(quad(half, half + 0.45, -0.05, 0.4), 0, high + 0.45, [150, 148, 142, 255], 'concrete', 'Garage entry');
        part(quad(-half - 0.45, half + 0.45, -0.05, 0.4), high, 0.45, [150, 148, 142, 255], 'concrete', 'Garage entry');
        if (g.facilityRamps.length || ground?.suppressIllustrativeGarageRamps) continue;
        // Ramp well: ~12% grade, one-way aisle (~13 ft). Length reaches the deck (and any
        // below-grade rise carried on the levels count) without leaving the plate.
        const rise = Math.max(g.deckM, 2.8);
        const wantLen = Math.max(14, rise / 0.12);
        let rampLen = 0;
        for (let step = 1; step <= 80; step++) {
          const t = step * 0.5;
          if (!inside([px + ix * t, py + iy * t], g.ring)) break;
          rampLen = t;
          if (t >= wantLen) break;
        }
        if (rampLen < 6) continue;
        const rampHalf = 2.0;
        const steps = Math.max(5, Math.min(24, Math.ceil(rise / 0.4)));
        for (let i = 0; i < steps; i++) {
          const a0 = (i / steps) * rampLen, a1 = ((i + 1) / steps) * rampLen;
          const z0 = (i / steps) * rise * (rampLen / wantLen);
          const z1 = ((i + 1) / steps) * rise * (rampLen / wantLen);
          const ring = [
            [px + ix * a0 + tx * -rampHalf, py + iy * a0 + ty * -rampHalf],
            [px + ix * a0 + tx * rampHalf, py + iy * a0 + ty * rampHalf],
            [px + ix * a1 + tx * rampHalf, py + iy * a1 + ty * rampHalf],
            [px + ix * a1 + tx * -rampHalf, py + iy * a1 + ty * -rampHalf],
          ];
          part(ring, z0, Math.max(0.12, z1 - z0 + 0.05), [92, 90, 86, 255], 'concrete', 'Garage ramp');
        }
        // low walls along the ramp so the circulation bay reads in the model
        for (const s of [-rampHalf - 0.2, rampHalf + 0.2] as const) {
          const wall = [
            [px + ix * 0.4 + tx * s, py + iy * 0.4 + ty * s],
            [px + ix * rampLen + tx * s, py + iy * rampLen + ty * s],
            [px + ix * rampLen + tx * (s + Math.sign(s) * 0.25), py + iy * rampLen + ty * (s + Math.sign(s) * 0.25)],
            [px + ix * 0.4 + tx * (s + Math.sign(s) * 0.25), py + iy * 0.4 + ty * (s + Math.sign(s) * 0.25)],
          ];
          part(wall, 0, Math.min(1.1, rise * 0.35), [150, 148, 142, 255], 'concrete', 'Garage ramp');
        }
      }
      // No authored entry / facility ramp: still reserve a ramp bay on the longest edge so
      // multi-level parking is not a sealed box — but never invent one for a schematic plate
      // that the facility marked as non-deliverable (535 Main P0).
      if (!g.facilityRamps.length && !g.entries.length && !g.schematic && g.levels >= 1 && g.deckM > 2) {
        let edge: { a: number[]; b: number[]; len: number } | null = null;
        for (let i = 1; i < g.ring.length; i++) {
          const a = g.ring[i - 1]!, b = g.ring[i]!;
          const len = Math.hypot((b[0] ?? 0) - (a[0] ?? 0), (b[1] ?? 0) - (a[1] ?? 0));
          if (!edge || len > edge.len) edge = { a, b, len };
        }
        if (edge && edge.len > 8) {
          const mx = ((edge.a[0] ?? 0) + (edge.b[0] ?? 0)) / 2, my = ((edge.a[1] ?? 0) + (edge.b[1] ?? 0)) / 2;
          const ex = (edge.b[0] ?? 0) - (edge.a[0] ?? 0), ey = (edge.b[1] ?? 0) - (edge.a[1] ?? 0);
          const el = Math.hypot(ex, ey) || 1, tx = ex / el, ty = ey / el;
          const mid = middleOf(g.ring);
          const toMidX = (mid[0] ?? 0) - mx, toMidY = (mid[1] ?? 0) - my;
          const inward = toMidX * -ty + toMidY * tx >= 0 ? 1 : -1;
          const ix = -ty * inward, iy = tx * inward;
          const rise = g.deckM, wantLen = Math.max(14, rise / 0.12);
          let rampLen = 0;
          for (let step = 1; step <= 80; step++) {
            const t = step * 0.5;
            if (!inside([mx + ix * t, my + iy * t], g.ring)) break;
            rampLen = t;
            if (t >= wantLen) break;
          }
          const rampHalf = 2.0, steps = Math.max(5, Math.min(24, Math.ceil(rise / 0.4)));
          for (let i = 0; i < steps && rampLen >= 6; i++) {
            const a0 = (i / steps) * rampLen, a1 = ((i + 1) / steps) * rampLen;
            const z0 = (i / steps) * rise * (rampLen / wantLen);
            const z1 = ((i + 1) / steps) * rise * (rampLen / wantLen);
            slabs.push({
              id: g.id, building: true,
              polygon: [[
                [mx + ix * a0 + tx * -rampHalf, my + iy * a0 + ty * -rampHalf, z0],
                [mx + ix * a0 + tx * rampHalf, my + iy * a0 + ty * rampHalf, z0],
                [mx + ix * a1 + tx * rampHalf, my + iy * a1 + ty * rampHalf, z0],
                [mx + ix * a1 + tx * -rampHalf, my + iy * a1 + ty * -rampHalf, z0],
              ]],
              elevation: Math.max(0.12, z1 - z0 + 0.05), color: [92, 90, 86, 255], surface: 'concrete', part: 'detail', label: 'Garage ramp',
            });
          }
        }
      }
    }
    return { slabs, windows, roofs, shrubs, authoredHomes, portfolioExteriors, homeModelIssues, entries };
  };
  const debug = typeof window !== 'undefined' && !!(window as unknown as { __renderDebug?: boolean }).__renderDebug;
  const t0 = debug ? performance.now() : 0;
  let model = draw(1);
  if (debug) console.info(`[time] buildings drawn once in ${Math.round(performance.now() - t0)} ms: ${model.slabs.length} solids, ${model.roofs.length} flats, ${model.windows.length} panes, ${buildings.length} buildings`);
  for (let scale = 1.5; model.windows.length + model.roofs.length + model.slabs.length > MAX_WINDOWS * 4 && scale <= 6; scale *= 1.5) model = draw(scale);
  const { slabs, windows, roofs, shrubs, authoredHomes, portfolioExteriors, homeModelIssues, entries: apartmentEntries } = model;
  if (debug) console.info(`[time] buildings settled at ${Math.round(performance.now() - t0)} ms: ${slabs.length} solids, ${roofs.length} flats, ${windows.length} panes`);
  // walks follow the plan's own shapes, plus townhome court walks along door rows (GRD-6)
  const walks: Array<{ id: string; path: number[][]; widthM: number; strip: boolean }> = [...streetWalkPaths, ...court.walks];
  for (const el of drawable) {
    const use = el.type === 'building' ? buildingUse(el) : null;
    for (const [index, ring] of el.geometry.coordinates.entries()) {
      const path = ring.map(p => [...m(p)]);
      const id = `${el.id}:${index}`;
      if ((use === 'apartments' || use === 'amenity' || use === 'other') && !propertiesOutdoor(el)) {
        walks.push({ id, path, widthM: 12 * METERS_PER_FOOT, strip: false });
      }
    }
  }
  // stalls: stripes only where they show exactly the count the plan reports
  // (scene/sheetSvg stallStripes), and a car in about half of them
  const stripes: Array<{ path: number[][] }> = [];
  const cars: RenderSlab[] = [];
  const CAR_COLORS: Array<[number, number, number, number]> = [[236, 236, 234, 255], [52, 56, 62, 255], [150, 154, 160, 255], [122, 36, 36, 255], [40, 66, 104, 255], [196, 198, 200, 255]];
  const vehicleSeed = (id: string) => Array.from(id).reduce((hash, c) => Math.imul(hash ^ c.charCodeAt(0), 16777619), 2166136261) >>> 0;
  for (const el of drawable) {
    if (el.type !== 'parking' && el.type !== 'parking-bay') continue;
    // a garage in a structure is enclosed: its stalls are on its own floors, never painted on the ground, where they
    // showed through an open courtyard (owner, 12-02: "fix the parking stripes in the courtyard")
    if (el.properties?.structured === true) continue;
    const count = (el.properties?.parkingSpaces as number | undefined) ?? null;
    const ringM = (el.geometry.coordinates[0] ?? []).map(m);
    const FT = METERS_PER_FOOT;
    const layout = stallStripes(ringM.map(p => [(p[0] ?? 0) / FT, (p[1] ?? 0) / FT] as [number, number]), count);
    if (!layout) continue;
    for (const [u, v] of layout.lines) stripes.push({ path: [[u[0] * FT, u[1] * FT, 0.17], [v[0] * FT, v[1] * FT, 0.17]] });
    if (ground?.accessBreak) continue;
    const rnd = seeded(vehicleSeed(el.id));
    layout.stalls.forEach((q, n) => {
      if (rnd() > 0.55) return;
      const [a, b, c, d] = q.map(p => [p[0] * FT, p[1] * FT] as [number, number]) as [[number, number], [number, number], [number, number], [number, number]];
      // the stall's own frame: w across it, l down its depth
      const mid = (p: [number, number], r: [number, number], t: number): [number, number] => [p[0] + (r[0] - p[0]) * t, p[1] + (r[1] - p[1]) * t];
      const box = (w0: number, w1: number, l0: number, l1: number): number[][] => {
        const p = (w: number, l: number) => mid(mid(a, b, w), mid(d, c, w), l);
        return [p(w0, l0), p(w1, l0), p(w1, l1), p(w0, l1), p(w0, l0)];
      };
      const color = CAR_COLORS[Math.floor(rnd() * CAR_COLORS.length)] ?? [200, 200, 200, 255];
      // Clearance inside the drawn stall, not a pre-sized toy car body.
      const body = box(0.04, 0.96, 0.05, 0.95);
      cars.push({ id: `car-${el.id}-${n}`, building: true, polygon: [body.map(p => [p[0], p[1], 0.3])], elevation: 0, color, part: 'detail', label: 'Illustrative parked vehicle' });
    });
  }
  // a car on about half of the driveways, along the drive
  for (const el of drawable) {
    if (pavementKind(el) !== 'driveway' || el.properties?.homeManeuveringCourt === true) continue;
    const r = (el.geometry.coordinates[0] ?? []).map(m);
    if (r.length !== 5) continue;
    const [a, b, c, d] = r.slice(0, 4).map(p => [p[0] ?? 0, p[1] ?? 0] as [number, number]) as [[number, number], [number, number], [number, number], [number, number]];
    const lab = Math.hypot(b[0] - a[0], b[1] - a[1]), lbc = Math.hypot(c[0] - b[0], c[1] - b[1]);
    // p0 to p1 and q0 to q1 are the long sides
    const [p0, p1, q0, q1, long, wide] = lab >= lbc ? [a, b, d, c, lab, lbc] : [b, c, a, d, lbc, lab];
    const rnd = seeded(vehicleSeed(el.id));
    if (long < 6.5 || wide < 2.6 || rnd() > 0.55) continue;
    const mid = (u: [number, number], v: [number, number], t: number): [number, number] => [u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t];
    const at = (l: number, w: number) => mid(mid(p0, p1, l), mid(q0, q1, l), w);
    const l0 = 0.5 - 2.6 / long, l1 = 0.5 + 2.6 / long, w0 = 0.5 - 1.23 / wide, w1 = 0.5 + 1.23 / wide;
    const body = [at(l0, w0), at(l1, w0), at(l1, w1), at(l0, w1), at(l0, w0)];
    const color = CAR_COLORS[Math.floor(rnd() * CAR_COLORS.length)] ?? [200, 200, 200, 255];
    cars.push({ id: `car-${el.id}`, building: true, polygon: [body.map(p => [p[0], p[1], 0.3])], elevation: 0, color, part: 'detail', label: 'Illustrative parked vehicle' });
  }
  const roads = (ground?.contextRoads ?? [])
    .filter(r => (r.line?.coordinates?.length ?? 0) >= 2)
    .map((r, i) => ({ id: `road-${i + 1}`, path: r.line.coordinates.map(p => [...m(p)]) }));
  // The plan's drives and lanes stop at the right-of-way line; the street's pavement is drawn from its
  // centre line and is narrower than the right-of-way. The apron across that strip is drawn here, so
  // the scheme's pavement meets the street. Illustration: the plan gives the mouth, not the apron.
  const mappedRoads = new Set(drawable.filter(el => el.type === 'road').map(el => el.id));
  // every garage entry meets the street on its own (owner, 12-02: "That needs to be fixed on all garage entries"); a
  // garage inside a building is not a mouth to the street, so it never competes with the entry for the one site apron
  // and so does every house's driveway (owner notes 12-02: "The driveways and sidewalks don't align correctly"): one
  // apron per driveway across the verge and walk, not one for the whole site
  const garageEntryIds = new Set(drawable.filter(el => el.properties?.garageEntry === true || el.properties?.kind === 'garage_entry' || pavementKind(el) === 'driveway').map(el => el.id));
  const structuredGarages = new Set(drawable.filter(el => el.type === 'parking' && el.properties?.structured === true).map(el => el.id));
  const ringOf = (q: MassingPolygon) => (q.polygon[0] ?? []).map(v => [v[0] ?? 0, v[1] ?? 0] as [number, number]);
  const roadLines = roads.map(r => r.path.map(v => [v[0] ?? 0, v[1] ?? 0] as [number, number]));
  // Where the record has no centre line for the street, the parcel line stands for it: a lane that
  // leaves the site leaves it across the line, and the mouth nearest the line is the way out.
  const fronts = ground?.parcelRing && ground.parcelRing.length >= 3 ? [[...ground.parcelRing, ground.parcelRing[0]!].map(q => { const v = m(q); return [v[0] ?? 0, v[1] ?? 0] as [number, number]; })] : [];
  const entries = polygons.filter(q => garageEntryIds.has(q.id ?? ''));
  const mouths = [
    ...entries.map(q => q.kind === 'driveway' && authoredHomes.length
      ? (ground?.accessBreak ? null : residentialStreetTie(straightened(ringOf(q)), roadLines))
      : streetConnection([ringOf(q)], roadLines, fronts)),
    entries.length || authoredHomes.length ? null : streetConnection(
      polygons.filter(q => !q.building && !q.mappedAlley && !mappedRoads.has(q.id ?? '') && !structuredGarages.has(q.id ?? '') && PAVED.has(q.kind ?? '')).map(ringOf),
      roadLines, fronts),
  ].filter((x): x is Array<[number, number]> => !!x);
  // the front walk runs on to the street the same way (owner, 12-04: "The sidewalk is the same way. You have the flat
  // piece stopping short"): a walk end, a walk's width across, carried straight out to the street's pavement
  if (authoredHomes.length && roadLines.length && !ground?.accessBreak) {
    const walksDrawn = polygons.filter(q => q.kind === 'walk' && !q.building && /-home-/.test(q.id ?? ''));
    walksDrawn.forEach((q, i) => {
      const tie = residentialStreetTie(straightened(ringOf(q)), roadLines, { min: 0.8, max: 2.5 });
      if (!tie) return;
      const drawn = polygons.filter(p => !p.building && PAVED.has(p.kind ?? '')).map(p => p.polygon);
      for (const polygon of exposedApron(tie, drawn)) {
        polygons.push({ id: `illustration:walk-connection:${i}`, kind: 'walk', polygon, elevation: 0.15,
          color: q.color, label: 'Walk (illustration)' });
      }
    });
  }
  let apronN = 0;
  for (const mouth of mouths) {
    const drawn = polygons.filter(p => !p.building && PAVED.has(p.kind ?? '')).map(p => p.polygon);
    const parts = exposedApron(mouth, drawn);
    // A display tie-in cannot cross a known hold, a building footprint or a stormwater pond, on any plan (owner, 12-09,
    // 451 Ponder Pl: "You have a random road going into the bio pond"); it was checked only where catalogue homes stood.
    const keepOut = polygons.filter(p => p.building || !!p.hazard || p.kind === 'pond').map(p => p.polygon);
    const cleared = exposedApron(mouth, [...drawn, ...keepOut]);
    if (parts.reduce((a,p) => a + polygonArea(p), 0) - cleared.reduce((a,p) => a + polygonArea(p), 0) > 0.01) continue;
    for (const polygon of parts) {
      polygons.push({ id: apronN ? `illustration:street-connection:${apronN}` : 'illustration:street-connection', kind: authoredHomes.length ? 'driveway' : 'drive', polygon,
        ...(!authoredHomes.length && mouth.length >= 4 ? { ramp: { mouth: [mouth[0]!, mouth[1]!] as [[number, number], [number, number]], lengthM: Math.hypot(mouth[3]![0] - mouth[0]![0], mouth[3]![1] - mouth[0]![1]),
          ...(roadLines.length ? { toward: [(mouth[3]![0] - mouth[0]![0]) / Math.hypot(mouth[3]![0] - mouth[0]![0], mouth[3]![1] - mouth[0]![1]), (mouth[3]![1] - mouth[0]![1]) / Math.hypot(mouth[3]![0] - mouth[0]![0], mouth[3]![1] - mouth[0]![1])] as [number, number] } : {}) } } : {}),
        elevation: 0.15, color: TYPE_COLORS.circulation ?? [150, 150, 150, 255], label: 'Drive apron (illustration)' });
      apronN++;
    }
  }
  // curb and gutter on every free paved edge: streets, drives, parking courts and their islands, a townhome plan's drives
  // (owner, 12-10: "The streets need to have curbs/gutters"); a street or alley taken from the map keeps the record's edge
  const curbs = planCurbLines({ polygons, uncurbed: new Set([...mappedRoads, ...structuredGarages]), roads, ...(fronts[0] ? { site: fronts[0] } : {}),
    approaches: slabs.flatMap(s => s.approach && !s.approach.privateLanding ? [s.approach] : []) });
  for (const el of buildings) {
    const pool = poolById.get(el.id);
    if (pool?.support === 'unresolved') continue;
    const top = (heightOf(el).aboveGradeFt + (pool?.deckElevationFt ?? 0)) * METERS_PER_FOOT + 0.05;
    for (const ring of el.geometry.coordinates) roofLines.push({ id: el.id, path: ring.map(p => [...m(p), top]) });
  }

  const lawn: MassingPolygon[] = ground?.parcelRing && ground.parcelRing.length >= 4
    ? [{ polygon: [ground.parcelRing.map(m)], elevation: 0.06, color: [206, 222, 188, 255], label: 'Site' }]
    : [];

  const lots = elements
    .filter(e => /^Lot \d+$/.test(e.name ?? '') && (e.geometry?.coordinates?.[0]?.length ?? 0) >= 4)
    .map(e => (e.geometry.coordinates[0] ?? []).map(m));

  const { lonDeg, latDeg } = frame;

  const extent = Math.max((maxX - minX) * frame.kx, (maxY - minY) * frame.ky, 10);
  const toLocal2274 = (q: [number, number]): [number, number] => {
    const v = m(point2274To3857(q)); return [v[0] ?? 0, v[1] ?? 0];
  };
  const terrain = ground?.topo ? makeTerrain(ground.topo, toLocal2274) : null;
  const civil = drawable.find(e => e.type === 'road' && e.id.startsWith('lanes-final-sp-road-') &&
    e.metadata?.source === 'imported' && e.properties?.referenceTopography)?.properties;
  const reference = civil?.referenceTopography as import('../housing/theLanesCivil').LanesApprovedGrade | undefined;
  const referenceCurbRuns: NonNullable<MassingData['referenceCurbRuns']> = [];
  if (Array.isArray(civil?.referenceCurbRuns)) {
    for (const run of civil.referenceCurbRuns.slice(0, 64)) {
      if (!run || typeof run.id !== 'string' || (run.outside !== 'left' && run.outside !== 'right') ||
        !Array.isArray(run.back) || run.back.length !== 2 || !run.back.every((p: unknown) =>
          Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))) continue;
      const back: [[number, number], [number, number]] = [toLocal2274(run.back[0]), toLocal2274(run.back[1])];
      const length = Math.hypot(back[1][0] - back[0][0], back[1][1] - back[0][1]);
      if (!Number.isFinite(length) || length <= 0.4 || length > 100) continue;
      referenceCurbRuns.push({ id: run.id, back, outside: run.outside });
    }
  }
  let referenceGrade: import('../render3d/terrain').ReferenceGradeControls | undefined;
  if (reference && reference.grid && Array.isArray(reference.heightsFt)) {
    const { cols, rows, spacing_ft, origin_x, origin_y } = reference.grid;
    if (Number.isInteger(cols) && Number.isInteger(rows) && cols > 1 && rows > 1 && cols * rows <= 10000 &&
      [spacing_ft, origin_x, origin_y].every(Number.isFinite) && spacing_ft > 0 &&
      reference.heightsFt.length === cols * rows && reference.heightsFt.every(Number.isFinite)) {
      const samples: import('../api/parcelTopo').ParcelTopo['samples'] = reference.heightsFt.map((ft, i) => [i % cols, Math.floor(i / cols), ft]);
      const surface = makeTerrain({ parcel_ogc_fid: 661807, grid: reference.grid, samples, source: reference.source ?? 'interpolated design grade', spacing_ft, contours: [] }, toLocal2274);
      if (surface) referenceGrade = { terrain: surface, garageFloorFt: {} };
    }
  }
  const lawnRing = civil?.referenceLawnRing;
  const referenceLawnRing = referenceGrade && Array.isArray(lawnRing) && lawnRing.length >= 4 && lawnRing.length <= 5000 &&
    lawnRing.every((p: unknown) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))
    ? lawnRing.map(m) : undefined;
  // the plan's street centre lines (EPSG:2274 on the street elements) in local metres, for the street profiles
  const streetLines: Array<{ id: string; path: number[][]; privateLane?: boolean }> = [];
  for (const el of drawable) {
    const p = el.properties as { centerline2274?: unknown; extraCenterlines2274?: unknown } | undefined;
    const lines = [p?.centerline2274, ...(Array.isArray(p?.extraCenterlines2274) ? p!.extraCenterlines2274 as unknown[] : [])];
    lines.forEach((line, k) => {
      if (!Array.isArray(line) || line.length < 2 || !line.every(q => Array.isArray(q) && typeof q[0] === 'number')) return;
      // a private lane or shared drive is held to its own grade limit, not a public street's
      const privateLane = el.properties?.privateDrive === true || /private (drive|lane)|shared drive/i.test(el.name ?? '');
      streetLines.push({ id: `${el.id}:cl${k}`, path: (line as number[][]).map(q => m(point2274To3857(q))), ...(privateLane ? { privateLane: true } : {}) });
    });
  }
  // the engine's grading: each pad's finished elevation and its retaining walls (owner, 12-07: "I thought we had a
  // cut/fill and retaining wall model")
  const padElevationFt: Record<string, number> = {};
  for (const el of elements) {
    const e = el.properties?.padElevationFt;
    if (el.type === 'building' && typeof e === 'number' && Number.isFinite(e)) padElevationFt[el.id] = e;
  }
  let courtPlane: Array<[number, number, number]> | undefined;
  for (const el of elements) {
    const c = el.type === 'building' ? el.properties?.courtPlanePts2274 : undefined;
    if (!Array.isArray(c) || c.length !== 3) continue;
    const pts = (c as number[][]).map(q => { const l = m(point2274To3857([q[0]!, q[1]!])); return [l[0] ?? 0, l[1] ?? 0, q[2]!] as [number, number, number]; });
    if (pts.every(q => q.every(Number.isFinite))) { courtPlane = pts; break; }
  }
  // the engine's parking terraces (fn_mf_terrace_plan), in local metres: centre, level (ft), level radius and ramp length (m)
  let parkingTerraces: ParkingTerrace[] | undefined;
  for (const el of elements) {
    const list = el.type === 'building' ? el.properties?.parkingTerraces2274 : undefined;
    if (!Array.isArray(list) || !list.length) continue;
    const loc = (q: number[]): [number, number] => { const l = m(point2274To3857([q[0]!, q[1]!])); return [l[0] ?? 0, l[1] ?? 0]; };
    parkingTerraces = (list as Array<{ x: number; y: number; zFt: number; rFt: number; rampFt: number; ramp2274?: number[][] }>).map(t => {
      const c = loc([t.x, t.y]);
      // local metres per foot, measured on the projection here rather than assumed
      const e = loc([t.x + 100, t.y]); const perFt = Math.hypot(e[0] - c[0], e[1] - c[1]) / 100;
      return { center: c, zFt: t.zFt, radiusM: t.rFt * perFt, rampM: t.rampFt * perFt, ...(t.ramp2274 ? { ramp: t.ramp2274.map(loc) } : {}) };
    });
    break;
  }
  const retainingWalls: Array<{ id: string; path: number[][]; heightM: number }> = [];
  for (const el of elements) {
    const p = el.properties as { kind?: unknown; wallPath2274?: unknown; wallHeightFt?: unknown } | undefined;
    if (p?.kind !== 'retaining-wall' || !Array.isArray(p.wallPath2274) || typeof p.wallHeightFt !== 'number') continue;
    const line = p.wallPath2274 as number[][];
    if (line.length < 2 || !line.every(q => Array.isArray(q) && typeof q[0] === 'number')) continue;
    retainingWalls.push({ id: el.id, path: line.map(q => m(point2274To3857(q))), heightM: p.wallHeightFt * 0.3048 });
  }
  const authoredDrive = drawable.find(e => e.type==='circulation' && Array.isArray(e.properties?.conceptDriveTie));
  const tie = authoredDrive?.properties?.conceptDriveTie as XY[]|undefined;
  const tieRing = authoredDrive?.geometry.coordinates[0];
  const conceptDriveTie = tie?.length===2 && tie.every(q=>Array.isArray(q)&&q.length===2&&q.every(Number.isFinite)) && (tieRing?.length??0)>=4 ?
    { from:m(tie[0]!) as XY,to:m(tie[1]!) as XY,ring:tieRing!.map(q=>m(q) as XY) } : undefined;
  // an open podium's at-grade courtyard: a dog run and grill stations on its level terrace, clear of the pool deck
  // (owner, 12-09: "You would program that with dog park, grill areas, etc."); id court:<green> stands them on its pad
  for (const el of drawable) {
    if (el.type !== 'greenspace' || el.properties?.atGrade !== true) continue;
    const court = (el.geometry.coordinates[0] ?? []).map(p => { const q = m(p); return [q[0] ?? 0, q[1] ?? 0] as [number, number]; });
    const inCourt = (r: Array<[number, number]>) => { const c = r.reduce((a, q) => [a[0] + q[0] / r.length, a[1] + q[1] / r.length], [0, 0]); return pointInPolygon(c[0]!, c[1]!, [court]); };
    const decks = drawable.filter(b => b.type === 'building' && propertiesOutdoor(b))
      .map(b => (b.geometry.coordinates[0] ?? []).map(p => { const q = m(p); return [q[0] ?? 0, q[1] ?? 0] as [number, number]; }))
      .filter(r => r.length >= 3 && inCourt(r));
    // the podium deck's own courts (the raised band) cover part of the ground the at-grade court's outline reaches
    const deckBands = drawable.filter(g => g.type === 'greenspace' && g.properties?.atGrade !== true)
      .map(g => g.geometry.coordinates.map(r => r.map(p => { const q = m(p); return [q[0] ?? 0, q[1] ?? 0] as [number, number]; })));
    slabs.push(...courtAmenities(`court:${el.id}`, court, decks, deckBands));
  }
  return { polygons, extent, groundPaths, contextPolygons, trees, floorLines, slabs, windows, roofs, lawn, roofLines, lots, shrubs, authoredHomes, portfolioExteriors, homeModelIssues, walks, curbs, roads, streetLines, stripes, cars, vehicleAccessBreak: !!ground?.accessBreak, toLocal: m, fromLocal: (p: number[]) => frame.fromFeet([p[0]! / 0.3048, p[1]! / 0.3048]), ...(ground?.parcelRing && ground.parcelRing.length >= 3 ? { parcelRing: ground.parcelRing.map(m) } : {}), origin: { latDeg, lonDeg }, structures, terrain,
    ...(terrain && parcelLocal.length>=3 && (mappedFrontage.length>=2||apartmentEntries.length) ? { entrySite: {
      parcel:parcelLocal,frontage:mappedFrontage,entries:apartmentEntries,buildings:builtPolys,hazards:hazardPolys,
      vehicles:inPolygons(polygons.filter(p=>!p.building&&!p.hazard&&GRADED_KINDS.includes(p.kind??'')
        &&(!p.id?.startsWith('illustration:street-connection')||p.ramp?.toward))),
    }} : {}), ...(referenceGrade ? { referenceGrade } : {}), ...(conceptDriveTie ? { conceptDriveTie } : {}),
    ...(Object.keys(padElevationFt).length ? { padElevationFt } : {}), ...(retainingWalls.length ? { retainingWalls } : {}), ...(courtPlane ? { courtPlane } : {}), ...(parkingTerraces ? { parkingTerraces } : {}),
    ...(referenceCurbRuns.length ? { referenceCurbRuns } : {}),
    ...(referenceLawnRing ? { referenceLawnRing } : {}),
    aerialAzimuth: clearestAzimuth(
      contextPolygons.filter(c => c.elevation > 1).map(c => {
        const r = c.polygon[0] ?? [];
        const n = Math.max(1, r.length);
        return [r.reduce((a, p) => a + (p[0] ?? 0), 0) / n, r.reduce((a, p) => a + (p[1] ?? 0), 0) / n, c.elevation] as [number, number, number];
      }),
      extent / 2,
    ),
  };
}

/** Points along a ring no more than 4 m apart: a long drive has few corners,
 *  and a house looks for the pavement nearest its door. */
function densify(ring: number[][]): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let i = 0; i < ring.length - 1; i++) {
    const a = ring[i], b = ring[i + 1];
    if (!a || !b) continue;
    const ax = a[0] ?? 0, ay = a[1] ?? 0, bx = b[0] ?? 0, by = b[1] ?? 0;
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 4));
    for (let k = 0; k < n; k++) out.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n]);
  }
  return out;
}

/** The plan's paved kinds: what a car drives or parks on. */
const PAVED = new Set(['drive', 'parking-aisle', 'circulation', 'parking', 'parking-bay', 'driveway', 'street', 'alley', 'road']);
/** An illustrative tie-in can fill missing display area, never cover drawn pavement.
 * A same-height duplicate face appears black in Cycles, even when web raster depth hides it. */
export function exposedApron(apron: Array<[number, number]>, drawn: number[][][][]): polygonClipping.MultiPolygon {
  const xs = apron.map(p => p[0]), ys = apron.map(p => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const nearby = drawn.filter(p => {
    const xs = (p[0] ?? []).map(q => q[0]!), ys = (p[0] ?? []).map(q => q[1]!);
    return Math.max(...xs) > x0 && Math.min(...xs) < x1 && Math.max(...ys) > y0 && Math.min(...ys) < y1;
  }).map(p => p.map(r => r.map(q => [q[0]!, q[1]!] as [number, number])));
  try {
    return polygonClipping.difference([apron], ...nearby)
      .filter(p => polygonArea(p) > 0.01);
  } catch {
    // Invalid imports cannot justify adding a new pavement surface.
    return [];
  }
}

/** The ring without vertices that lie on a straight line between their neighbours (within 0.15 m), open (no repeated end). */
export function straightened(ring: Array<[number, number]>): Array<[number, number]> {
  const pts = ring.length > 1 && ring[0]![0] === ring[ring.length - 1]![0] && ring[0]![1] === ring[ring.length - 1]![1] ? ring.slice(0, -1) : ring.slice();
  let changed = true;
  while (changed && pts.length > 3) {
    changed = false;
    for (let i = 0; i < pts.length && pts.length > 3; i++) {
      const a = pts[(i - 1 + pts.length) % pts.length]!, p = pts[i]!, b = pts[(i + 1) % pts.length]!;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const off = len > 0 ? Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / len : Math.hypot(p[0] - a[0], p[1] - a[1]);
      // on the line, and between its neighbours (not a spike doubling back)
      const along = len > 0 ? ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / (len * len) : 0;
      if (off < 0.15 && along > 0 && along < 1) { pts.splice(i, 1); changed = true; break; }
    }
  }
  return pts;
}

/** Half the width the street's pavement is drawn at, metres (render3d/siteScene lays a 7.3 m ribbon). */
const STREET_HALF_M = 3.65;

/**
 * The apron that joins the scheme's pavement to the street: from the edge of the plan's pavement that
 * faces the nearest street and lies closest to it, straight out to the street's pavement. Null when
 * the pavement already reaches the street, when no street is near, or when no edge is a drive's mouth.
 */
export function streetConnection(paved: Array<Array<[number, number]>>, roads: Array<Array<[number, number]>>, fronts: Array<Array<[number, number]>> = []): Array<[number, number]> | null {
  // With a centre line the apron runs to the street's pavement. Without one it runs to the parcel
  // line and a lane's width past it, onto the street the scene draws beyond the parcel.
  const byLine = roads.length > 0;
  const targets = byLine ? roads : fronts;
  if (!targets.length) return null;
  const reaches = (x: number, y: number): { d: number; q: [number, number] } => {
    let d = Infinity, q: [number, number] = [x, y];
    for (const line of targets) for (let i = 0; i + 1 < line.length; i++) {
      const p0 = line[i]!, p1 = line[i + 1]!;
      const dx = p1[0] - p0[0], dy = p1[1] - p0[1], l2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - p0[0]) * dx + (y - p0[1]) * dy) / l2));
      const fx = p0[0] + dx * t, fy = p0[1] + dy * t, dist = Math.hypot(x - fx, y - fy);
      if (dist < d) { d = dist; q = [fx, fy]; }
    }
    return { d, q };
  };
  const inside = (x: number, y: number, ring: Array<[number, number]>): boolean => {
    let hit = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i]!, b = ring[j]!;
      if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit;
    }
    return hit;
  };
  let best: { a: [number, number]; b: [number, number]; n: [number, number]; d: number } | null = null;
  for (const raw of paved) {
    // a straight edge with a vertex part way along it is one edge: an entry's 24 ft mouth sent as two 12 ft halves
    // otherwise gets an apron half its width (owner, 12-02: the garage entry looked choppy)
    const ring = straightened(raw);
    // pavement that already lies on the street's pavement needs no apron; another piece still may
    if (byLine && ring.some(p => reaches(p[0], p[1]).d < STREET_HALF_M + 0.3)) continue;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      // a drive's mouth: about a lane to two lanes wide
      if (len < 3 || len > 11) continue;
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      // the way out of the pavement across this edge
      let n: [number, number] = [(b[1] - a[1]) / len, -(b[0] - a[0]) / len];
      if (inside(mx + n[0] * 0.3, my + n[1] * 0.3, ring)) n = [-n[0], -n[1]];
      const r = reaches(mx, my);
      if (r.d > (byLine ? 45 : 12)) continue;
      // the street lies ahead of the mouth, not off to one side of it
      if (r.d > 0.5 && ((r.q[0] - mx) * n[0] + (r.q[1] - my) * n[1]) / r.d < 0.6) continue;
      if (!best || r.d < best.d) best = { a, b, n, d: r.d };
    }
  }
  if (!best) return null;
  const reach = byLine ? best.d - STREET_HALF_M + 0.6 : best.d + 6;
  if (reach < 0.9) return null;
  return [best.a, best.b, [best.b[0] + best.n[0] * reach, best.b[1] + best.n[1] * reach], [best.a[0] + best.n[0] * reach, best.a[1] + best.n[1] * reach]];
}

/**
 * A ring moved `d` metres away from the polygon it bounds (outward for the outer ring, into the hole for a hole), with
 * mitred corners (capped at 3 d): the centre line of a band that starts at the polygon's edge and runs `2 d` away from it.
 */
export function offsetRingAway(ring: number[][], rings: number[][][], d: number): number[][] {
  const pts = ring.length > 1 && ring[0]![0] === ring[ring.length - 1]![0] && ring[0]![1] === ring[ring.length - 1]![1] ? ring.slice(0, -1) : ring.slice();
  const n = pts.length;
  if (n < 3 || !(d > 0)) return ring;
  const inside = (x: number, y: number) => {
    let hit = false;
    for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const a = r[i]!, b = r[j]!;
      if (((a[1] ?? 0) > y) !== ((b[1] ?? 0) > y) && x < (((b[0] ?? 0) - (a[0] ?? 0)) * (y - (a[1] ?? 0))) / (((b[1] ?? 0) - (a[1] ?? 0)) || 1e-12) + (a[0] ?? 0)) hit = !hit;
    }
    return hit;
  };
  // left normals of each edge
  const normals = pts.map((a, i) => {
    const b = pts[(i + 1) % n]!;
    const dx = (b[0] ?? 0) - (a[0] ?? 0), dy = (b[1] ?? 0) - (a[1] ?? 0), len = Math.hypot(dx, dy) || 1;
    return [-dy / len, dx / len] as const;
  });
  // which side is away from the pavement: test the middle of the longest edge
  let k = 0, best = -1;
  pts.forEach((a, i) => { const b = pts[(i + 1) % n]!; const l = Math.hypot((b[0] ?? 0) - (a[0] ?? 0), (b[1] ?? 0) - (a[1] ?? 0)); if (l > best) { best = l; k = i; } });
  const a0 = pts[k]!, b0 = pts[(k + 1) % n]!, probe = Math.min(0.5, d / 4);
  const mx = ((a0[0] ?? 0) + (b0[0] ?? 0)) / 2, my = ((a0[1] ?? 0) + (b0[1] ?? 0)) / 2;
  const sign = inside(mx + normals[k]![0] * probe, my + normals[k]![1] * probe) ? -1 : 1;
  const out = pts.map((p, i) => {
    const n1 = normals[(i - 1 + n) % n]!, n2 = normals[i]!;
    let bx = n1[0] + n2[0], by = n1[1] + n2[1];
    const bl = Math.hypot(bx, by);
    if (bl < 1e-9) { bx = n2[0]; by = n2[1]; } else { bx /= bl; by /= bl; }
    const cos = Math.max(1 / 3, bx * n2[0] + by * n2[1]);
    const r = (sign * d) / cos;
    return [(p[0] ?? 0) + bx * r, (p[1] ?? 0) + by * r, ...p.slice(2)];
  });
  return [...out, out[0]!];
}

/** The wall a door point stands on (the nearest wall at least 3 m long, within 2 m) and how far along it, metres. */
export function engineDoorWall(walls: ReadonlyArray<{ a: number[] | readonly number[]; t: number[] | readonly number[]; len: number }>, door: XY): { index: number; along: number } | null {
  let best: { index: number; along: number } | null = null, bestD = 2;
  walls.forEach((w, index) => {
    if (w.len < 3) return;
    const vx = door[0] - (w.a[0] ?? 0), vy = door[1] - (w.a[1] ?? 0);
    const s = Math.max(0, Math.min(w.len, vx * (w.t[0] ?? 0) + vy * (w.t[1] ?? 0)));
    const d = Math.hypot(vx - (w.t[0] ?? 0) * s, vy - (w.t[1] ?? 0) * s);
    if (d < bestD) { bestD = d; best = { index, along: s }; }
  });
  return best;
}
