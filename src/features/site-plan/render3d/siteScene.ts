import { FRONTAGE_GRID_M } from './frontageGrade';
import { portfolioGradeContact } from './portfolioGradeContact';
import { turfContact, turfPatch } from './turfContact';
// The site as a lit, textured model: the same data the massing view draws
// (ui/massingData), turned into meshes with real materials. Buildings keep
// the footprints and heights of the plan; nothing here adds or moves one.
//
// The model is built with z up, in local metres, and stood up for the
// renderer (y up) by the root group.
import { biogardenPlanting, rainGardenProfile, rainGardenStones } from './biogarden';
import * as THREE from 'three';
import polygonClipping, { type Polygon as ClipPolygon } from 'polygon-clipping';
import { isResidentialCladding } from './residentialCladding';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mergeSafe } from './mergeSafe';
import { addContextStem } from './contextTree';
import type { MassingData } from '../ui/massingData';
import { convexHull, type RenderSlab, type RGBA, type Surface } from '../ui/renderModel';
import type { ForegroundObstacle, Subject } from './shots';
import { buildArchitecture, hashId, type ArchStyle } from '../ui/architecture';
import { buildingHeight } from '../scene/heights';
import { pointInPolygon } from '../scene/frame';
import { gradeContactTriangles } from './gradeContact';
import { foundationBeds, layeredFrontGarden } from './frontGarden';
import { CROWN_DRAWN } from '../scene/landscape';
import { builtFocus, type Focus } from '../scene/builtFocus';
import { METERS_PER_FOOT } from '../../../engine/units';
import { Surfaces } from './textures';
import { placePoolCoordinates } from './poolSurface';
import { carSpot } from './cars';
import { foregroundVehicles, seatVehicle, vehicleWheelPoints } from './vehiclePlacement';
import { builtFromGrade, COURT_PAVEMENT, drape, gradeMassingSite, latticeHeight, lift, type Grade, type Terrain } from './terrain';
import { GROUND, GROUND_DATUM_M, PAINT_OVER_GROUND_M } from './groundLayers';
import { buildGroundMesh, type GroundLine, type GroundMesh, type GroundRegion } from './groundMesh';
import { groundRegions, groundShapeKey, mappedRoadOutline, refinish, relook, type GroundFinish, type GroundPlan, type GroundRegions } from './groundRegions';
import { CURB_BACK_M, curbJoins, curbStrip, GUTTER_M } from './curbLines';
import { satellitePlate, type SatelliteGround } from './satelliteGround';
import { approachCut, approachGeometry, civilCurbScoring, civilCurbSection, curbAndGutter, curbOnGround, curbSeat, curbTopOnMesh, CURB_HEIGHT_M, extendApproachOnPaving, cutGround, planCurb, polygonWalkJoints, poolBasinCut, seatDriveApron, streetDetails, vergeFringe, vergeSoil, walkScoring, type ApproachAnchor } from './streetDetails';
import type { Tree as EzTree } from '@dgreenheck/ez-tree';

// ez-tree carries its bark and leaf pictures inside it (about 4 MB): it is fetched only when a model
// is planted (the Rendering look, the stills, the 4K pack), never for Review, which plants nothing.
let TreeKit: typeof EzTree | null = null;
let treeKitLoad: Promise<boolean> | null = null;
/** Whether the tree grower is here; until it is, a model is planted with the lobed crowns. */
/** Curbs along the streets the scene infers between parcels; off until those streets are clipped to mapped streets. */
export const INFERRED_STREET_CURBS = false;

export const treeKitLoaded = (): boolean => !!TreeKit;
/** Fetch the tree grower once; resolves false (lobed crowns) if it cannot be fetched. */
export function loadTreeKit(): Promise<boolean> {
  if (TreeKit) return Promise.resolve(true);
  return (treeKitLoad ??= import('@dgreenheck/ez-tree')
    .then(m => { TreeKit = m.Tree; return true; })
    .catch(err => { console.warn('[render] the tree grower could not load; lobed crowns stand in.', err); treeKitLoad = null; return false; }));
}

/** One part of the model as it is handed to an exporter: local metres, z up. */
export interface ModelPart { owner: string; slot: string; geometry: THREE.BufferGeometry }
export interface ModelPlant { id: string; form: TreeForm; matrix: THREE.Matrix4 }
export const plantId = (x: number, y: number, kind = 'tree') => `${kind}-${Math.round(x * 100)}-${Math.round(y * 100)}`;

/** What building the ground cost, counted where every part passes (`put` in buildSiteModel): the numbers each step of
 *  the one-ground-mesh rebuild is judged by (owner, 12-10: "the grading plane and the 3d model need ot match").
 *  Counting changes nothing that is drawn. */
export interface GroundStats {
  /** Time spent laying parts on the ground (drape and lift), ms. */
  layMs: number;
  /** Time spent cutting the ground open under stoops, aprons, pools and walks (cutGround), ms. */
  cutMs: number;
  /** Triangles kept, by the first word of the owner and the material slot: `site|grass`, `pavement|asphalt`. */
  triangles: Record<string, number>;
  /** Polygon cuts that fell back to cutting triangle by triangle. None are made yet. */
  fallbacks: number;
  /** The single ground mesh's own account, once it is in the scene. Absent until then. */
  mesh?: { triangles: number; planReads: number; readsBy?: Record<string, number>; wallChecks?: { points: number; off: number }; cells: number; openEdges: number; unexplainedSteps: number; unexplainedAt: Array<[number, number, number]>;
    steps: Array<{ between: [string, string]; lengthFt: number; maxIn: number }>; ms: Record<string, number> };
}

/** On the single ground mesh a planting bed is laid this far under its rim's own 5 mm, so the rim stands 1/2 in over the
 *  lawn, clear of the 1/4 in at which two surfaces flicker even where the ground bends between the rim's points (at
 *  3/8 in, as paint stands, it came within 1/4 in of the lawn there: 3 sq ft at 2400 W Heiman St). Exported for its test. */
export const BED_RIM_OVER_MESH_M = 0.0127 - 0.005;

/** Each ground mesh part's unindexed arrays, by the part's index array: two looks of one plan share the mesh's parts. */
const unindexedGround = new WeakMap<object, { position: Float32Array; normal: Float32Array; uv: Float32Array }>();

/**
 * The pitch, m, a part is cut at to be laid on the single ground mesh point for point: the plate past the mesh at the far
 * ground's 26 ft, a street's details every 10 ft, a planting bed's mound under 20 ft across every 10 in, any other thin
 * sheet every 3.3 ft, and a solid (a curb, a fence: already made in short lengths) on the lattice it was cut on before.
 * Exported for its test.
 */
export function meshLayPitch(owner: string, g: THREE.BufferGeometry, lattice: number): number {
  if (owner === 'ground') return 8;
  if (owner.startsWith('street:')) return 3;
  g.computeBoundingBox();
  const b = g.boundingBox;
  // (a planting bed's mound, a few feet across, every 10 in: laid on the mesh only at a coarser pitch its rim's
  // straight edges cut across the bends of the ground under it, and on a steep bank the rim dipped to within 1/4 in
  // of the lawn, 3 sq ft at 2400 W Heiman St)
  if (b && /^(front-island|foundation-bed|entry-bed)/.test(owner) && Math.max(b.max.x - b.min.x, b.max.y - b.min.y) < 6) return 0.25;
  return b && b.max.z - b.min.z < 0.02 ? 1 : lattice;
}
/** The switch for the single ground mesh: 'on' and 'off' force it, 'by-plan' (the default) draws it for the plans whose
 *  grading it has been checked on. Set by the option, else by GROUND_MESH=1 or =0 where the model is built outside a
 *  browser (tests, the measuring harness), else in a browser by `groundMesh=1` or `groundMesh=0` in the page's address
 *  or VITE_GROUND_MESH=1 or =0 in the build, so the owner can turn it back without a release. The 3D view keys its
 *  parked models by it so that a model built one way is never handed to a view that wants the other. */
export type GroundMeshSwitch = 'on' | 'off' | 'by-plan';
export const groundMeshSwitch = (opts: SiteModelOptions): GroundMeshSwitch => {
  if (opts.groundMesh != null) return opts.groundMesh ? 'on' : 'off';
  const word = (v: string | null | undefined): GroundMeshSwitch | null => v === '1' ? 'on' : v === '0' ? 'off' : null;
  const node = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.GROUND_MESH;
  const page = (globalThis as { location?: { search?: string } }).location?.search;
  const web = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_GROUND_MESH;
  return word(node) ?? (page ? word(new URLSearchParams(page).get('groundMesh')) : null) ?? word(web) ?? 'by-plan';
};
/** Whether the ground of a plan is drawn as one mesh cut from its grading plan. By default it is for every graded plan:
 *  one graded on its pads and paved planes (court, townhome and apartment plans: terrain gradeSite) and one with designed
 *  streets (a subdivision: gradeDesigned) alike (owner, 12-11: "The grading plan should be the ground for all project
 *  types"). Either way it is acted on only where the ground is the grading plan's own: not under an approved civil grade, a
 *  display yard, the existing ground, or satellite or photographed surroundings, which keep the ground they had. */
export const groundMeshOn = (opts: SiteModelOptions, grade?: Grade | null): boolean => {
  const at = groundMeshSwitch(opts);
  return at === 'on' || (at === 'by-plan' && (grade?.gradedBy === 'site' || grade?.gradedBy === 'designed'));
};

export interface SiteModel {
  root: THREE.Group;
  /** One unseen solid a building, for picking: `userData.id` is the plan element's id. */
  pick: THREE.Mesh[];
  /** Half the size of the plan, metres: what the lights and cameras frame. */
  extent: number;
  /** The parcel a camera should centre on and fit: its middle (x east, y north) and the radius that holds all of it, metres. */
  focus: { x: number; y: number; radius: number };
  /** The built part of the plan, where it is much smaller than the parcel; otherwise the parcel. */
  built: Focus;
  /** What a street camera needs (render3d/shots): the scheme's buildings, the neighbours that can stand in the way, and the street lines. */
  ground: { roadKind: 'street' | 'drive'; subjects: Subject[]; obstacles: number[][][]; roads: number[][][]; streetRoads: number[][][]; driveRoads: number[][][]; trees: Array<[number, number, number]>; foreground: ForegroundObstacle[]; approaches: ApproachAnchor[]; garagePavementAt: (x: number, y: number) => boolean };
  plants: ModelPlant[];
  /** The height of the ground the model is drawn on at a point, metres: 0 everywhere on flat ground. */
  groundAt(x: number, y: number): number;
  /** The ground the model stands on, where the parcel has a survey (render3d/terrain): the graded surface, each building's pad, what was assumed. */
  grade: Grade | null;
  /** With `keepParts`: every part before merging, with the feature it belongs to and its material slot. Empty otherwise. */
  parts: ModelPart[];
  /** What the ground took to build: triangles by kind, time laying and cutting. */
  groundStats: GroundStats;
  /** The single ground mesh and the finishes it was cut from, where the ground was drawn that way; null otherwise.
   *  `mesh.finishAt` gives an index into `regions`: which finish a point is drawn in. */
  groundMesh: { mesh: GroundMesh; regions: GroundRegion[]; lines: GroundLine[]; window: [number, number, number, number]; fine: (x: number, y: number) => boolean } | null;
  surfaces: Surfaces;
  /** Settles when the pictures the trees are made of have arrived (or after a few seconds without them): a still waits for it. */
  ready: Promise<void>;
  portfolioReady: Promise<void>;
  portfolioMeshFailures: string[];
  /** Refine only the planting after the detailed tree assets arrive. */
  refreshVegetation(mayApply?: () => Promise<boolean>): Promise<boolean>;
  hasDetailedVegetation(): boolean;
  /** Frees what the graphics card holds of the model and keeps the model: it is drawn again by handing it to a stage
   *  (modelPark.ts). Call it while the stage that drew it still exists. */
  releaseGpu(): void;
  dispose(): void;
}

/** A texture's picture arrives some time after the texture is made. Settles when it has, or after six seconds. */
function arrived(texture: THREE.Texture | null | undefined): Promise<boolean> {
  return new Promise(resolve => {
    if (!texture) { resolve(false); return; }
    const t0 = Date.now();
    const look = () => {
      const img = texture.image as { complete?: boolean; naturalWidth?: number; width?: number } | undefined;
      if (img && img.complete !== false && (img.naturalWidth ?? img.width ?? 0) > 0) resolve(true);
      else if (Date.now() - t0 > 6000) resolve(false);
      else setTimeout(look, 40);
    };
    look();
  });
}

/** One grown tree, stood up for the model (z up), ready to be placed many times. */
interface TreeForm {
  wood: THREE.BufferGeometry;
  leaves: THREE.BufferGeometry;
  bark: THREE.Material;
  leaf: THREE.Material;
  leafDepth: THREE.Material;
  /** Its height and the radius of its crown, in its own units. */
  height: number;
  radius: number;
}

/**
 * Grow a tree with ez-tree: real branching and textured leaves. One of each
 * kind is grown for a model and placed many times, turned and sized. A shrub
 * is grown with few limbs: it is seen small, and there are many of them.
 */
/**
 * The crown's own shade, baked into the leaves: darker toward the trunk and the underside, brighter on the outer, upper
 * leaves the sky reaches. A canopy reads as a volume rather than a flat green mass, at no cost when drawn.
 */
export function shadeCrown(leaves: THREE.BufferGeometry, box: THREE.Box3, radius: number): void {
  const pos = leaves.getAttribute('position');
  if (!pos) return;
  const z0 = box.min.z, dz = Math.max(1e-6, box.max.z - box.min.z);
  const cz = z0 + dz * 0.55;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    // how far out in the crown (0 at the trunk, 1 at the rim, measured on an ellipsoid) and how high (0 bottom, 1 top)
    const out = Math.min(1, Math.hypot(x / radius, y / radius, (z - cz) / (dz * 0.55)));
    const up = (z - z0) / dz;
    const s = Math.max(0.42, Math.min(1.08, 0.4 + 0.45 * out + 0.25 * up));
    col[i * 3] = s; col[i * 3 + 1] = s; col[i * 3 + 2] = s * 0.97;
  }
  leaves.setAttribute('color', new THREE.BufferAttribute(col, 3));
}

function grow(preset: string, seed: number, opacity: number, shrub = false): TreeForm | null {
  if (!TreeKit) return null;
  try {
    const tree = new TreeKit();
    tree.loadPreset(preset);
    tree.options.seed = seed;
    const o = tree.options;
    const cap = (sections: number[], segments: number[]) => {
      for (const k of [0, 1, 2, 3] as const) {
        o.branch.sections[k] = Math.min(o.branch.sections[k], sections[k] ?? 3);
        o.branch.segments[k] = Math.min(o.branch.segments[k], segments[k] ?? 3);
      }
    };
    if (shrub) {
      o.branch.levels = Math.min(o.branch.levels, 2);
      cap([3, 2, 2, 2], [3, 3, 3, 3]);
      o.leaves.count = Math.max(3, Math.round(o.leaves.count * 0.7));
      o.leaves.size = o.leaves.size * 1.7;
    } else {
      // a tree in full leaf: larger leaves than the preset's, and limbs no finer than the eye can see. The limbs inside
      // the crown are mostly hidden, and a leaf drawn as one card (not two crossed) covers as much seen from above:
      // about 40% fewer triangles a tree, for the same canopy (owner, 12-04: "continue making the trees better / lower
      // stress on the system")
      cap([6, 4, 3, 2], [5, 4, 3, 3]);
      o.leaves.billboard = 'single';
      o.leaves.count = Math.round(o.leaves.count * 1.35);
      o.leaves.size = o.leaves.size * 2.25;
    }
    o.leaves.sizeVariance = Math.max(o.leaves.sizeVariance, 0.6);
    tree.generate();
    const wood = tree.branchesMesh.geometry.clone().rotateX(Math.PI / 2);
    const leaves = tree.leavesMesh.geometry.clone().rotateX(Math.PI / 2);
    leaves.computeBoundingBox();
    wood.computeBoundingBox();
    const lb = leaves.boundingBox as THREE.Box3, wb = wood.boundingBox as THREE.Box3;
    const height = Math.max(lb.max.z, wb.max.z);
    const radius = Math.max(lb.max.x, -lb.min.x, lb.max.y, -lb.min.y);
    shadeCrown(leaves, lb, Math.max(radius, 0.01));
    const barkOf = tree.branchesMesh.material as THREE.MeshPhongMaterial;
    const leafOf = tree.leavesMesh.material as THREE.MeshPhongMaterial;
    const bark = new THREE.MeshStandardMaterial({ map: barkOf.map ?? null, color: barkOf.color, roughness: 1, metalness: 0 });
    const leaf = new THREE.MeshStandardMaterial({ map: leafOf.map ?? null, color: leafOf.color, vertexColors: true, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9, metalness: 0, transparent: opacity < 1, opacity });
    // a leaf casts the shadow of its own outline, not of its card
    const leafDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: leafOf.map ?? null, alphaTest: 0.5 });
    if (typeof window !== 'undefined' && (window as unknown as { __renderDebug?: boolean }).__renderDebug) {
      console.info(`[render] ${preset}${shrub ? ' (shrub)' : ''}: ${((wood.index?.count ?? wood.getAttribute('position').count) / 3) | 0} wood, ${((leaves.index?.count ?? leaves.getAttribute('position').count) / 3) | 0} leaf triangles`);
    }
    return { wood, leaves, bark, leaf, leafDepth, height, radius: Math.max(radius, 0.01) };
  } catch (err) {
    console.warn(`[render] tree "${preset}" could not be grown`, err);
    return null;
  }
}

/**
 * A grown tree's portrait, painted from its own leaves: the tree from the side
 * in the left half of the picture and from above in the right. Far off, a tree
 * is drawn as a few crossed cards carrying this picture, which costs almost
 * nothing, so the surroundings can be as wooded as a real neighbourhood. The
 * leaves' picture arrives a moment after the tree is grown; the portrait is
 * painted when it has.
 */
function portrait(form: TreeForm): { picture: THREE.DataTexture; painted: Promise<void> } | null {
  if (typeof document === 'undefined') return null;
  const leafOf = form.leaf as THREE.MeshStandardMaterial;
  if (!leafOf.map) return null;
  const S = 256;
  const canvas = document.createElement('canvas');
  canvas.width = S * 2;
  canvas.height = S;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  const pixels = new Uint8Array(S * 2 * S * 4);
  const texture = new THREE.DataTexture(pixels, S * 2, S, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  const paint = () => {
    const img = leafOf.map?.image as HTMLImageElement | undefined;
    if (!img) return;
    const started = performance.now();
    // the leaf picture in four strengths of light, in the tree's own green
    const tint = leafOf.color;
    const shades = [0.62, 0.86, 1.1, 1.36].map(k => {
      const c = document.createElement('canvas');
      c.width = 48; c.height = 48;
      const x = c.getContext('2d');
      if (!x) return c;
      x.drawImage(img, 0, 0, 48, 48);
      x.globalCompositeOperation = 'multiply';
      x.fillStyle = `rgb(${Math.min(255, Math.round(tint.r * 255 * k * 1.25))},${Math.min(255, Math.round(tint.g * 255 * k * 1.25))},${Math.min(255, Math.round(tint.b * 255 * k * 1.25))})`;
      x.fillRect(0, 0, 48, 48);
      x.globalCompositeOperation = 'destination-in';
      x.drawImage(img, 0, 0, 48, 48);
      return c;
    });
    // one card to a leaf: its middle and its size
    const p = form.leaves.getAttribute('position') as THREE.BufferAttribute;
    const leaves: Array<[number, number, number, number]> = [];
    for (let i = 0; i + 7 < p.count; i += 8) {
      const x = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2) + p.getX(i + 3)) / 4, y = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2) + p.getY(i + 3)) / 4, z = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2) + p.getZ(i + 3)) / 4;
      leaves.push([x, y, z, Math.hypot(p.getX(i + 2) - p.getX(i), p.getY(i + 2) - p.getY(i), p.getZ(i + 2) - p.getZ(i)) / 1.41]);
    }
    ctx.clearRect(0, 0, S * 2, S);
    const M = Math.max(form.height, form.radius * 2), k = (S - 6) / M;
    // the trunk, then the leaves from the back to the front; lower and further ones are in shade
    ctx.strokeStyle = '#4a3a2c';
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(2, form.radius * k * 0.09);
    ctx.beginPath(); ctx.moveTo(S / 2, S - 2); ctx.lineTo(S / 2, S - 2 - form.height * k * 0.5); ctx.stroke();
    const put = (u: number, v: number, size: number, light: number, turn: number) => {
      const shade = shades[Math.max(0, Math.min(3, Math.round(light * 3)))] as HTMLCanvasElement;
      ctx.save();
      ctx.translate(u, v);
      ctx.rotate(turn);
      ctx.drawImage(shade, -size / 2, -size / 2, size, size);
      ctx.restore();
    };
    leaves.sort((a, b) => b[1] - a[1]).forEach(([x, y, z, size], i) => {
      const light = 0.2 + 0.55 * (z / form.height) + 0.1 * (-x / form.radius) + 0.25 * (0.5 - y / (2 * form.radius)) + ((i * 37) % 10) / 60;
      put(S / 2 + x * k, S - 3 - z * k, size * k * 1.2, light, (i * 2.4) % 6.28);
    });
    // from above the crown is lit much as its sides are, so the card that lies in it does not stand out
    const kt = (S - 6) / (form.radius * 2);
    leaves.sort((a, b) => a[2] - b[2]).forEach(([x, y, z, size], i) => {
      put(S + S / 2 + x * kt, S / 2 - y * kt, size * kt * 1.2, 0.15 + 0.6 * (z / form.height) + ((i * 37) % 10) / 60, (i * 2.4) % 6.28);
    });
    // into the texture, bottom row first; where nothing is painted the colour is the leaves' own,
    // so the picture has no dark edge when it is seen small
    const data = ctx.getImageData(0, 0, S * 2, S).data;
    let r = 0, g = 0, b = 0, n = 0;
    for (let i = 0; i < data.length; i += 4) if ((data[i + 3] ?? 0) > 200) { r += data[i] ?? 0; g += data[i + 1] ?? 0; b += data[i + 2] ?? 0; n++; }
    const mean = n ? [r / n, g / n, b / n] : [70, 100, 50];
    for (let row = 0; row < S; row++) {
      for (let col = 0; col < S * 2; col++) {
        const from = ((S - 1 - row) * S * 2 + col) * 4, to = (row * S * 2 + col) * 4;
        const a = data[from + 3] ?? 0;
        pixels[to] = a < 12 ? (mean[0] ?? 0) : (data[from] ?? 0);
        pixels[to + 1] = a < 12 ? (mean[1] ?? 0) : (data[from + 1] ?? 0);
        pixels[to + 2] = a < 12 ? (mean[2] ?? 0) : (data[from + 2] ?? 0);
        pixels[to + 3] = a;
      }
    }
    texture.needsUpdate = true;
    if ((window as unknown as { __renderDebug?: boolean }).__renderDebug) console.info(`[time] portrait of ${leaves.length} leaves painted in ${Math.round(performance.now() - started)} ms`);
  };
  return { picture: texture, painted: arrived(leafOf.map).then(ok => { if (ok) paint(); }) };
}

/**
 * The cards a portrait is carried on: three upright ones crossed at the trunk
 * and one lying in the crown. Each is drawn from both sides and lit as the
 * ground is, whichever way it faces.
 */
function cards(form: TreeForm): THREE.BufferGeometry {
  const M = Math.max(form.height, form.radius * 2), R = form.radius * 0.86;
  const pos: number[] = [], uv: number[] = [], nor: number[] = [];
  const quad = (a: number[], b: number[], c: number[], d: number[], u0: number, u1: number) => {
    const corners: Array<[number[], number, number]> = [[a, u0, 0], [b, u1, 0], [c, u1, 1], [d, u0, 1]];
    for (const order of [[0, 1, 2, 0, 2, 3], [0, 2, 1, 0, 3, 2]]) {
      for (const i of order) {
        const [q, u, v] = corners[i] as [number[], number, number];
        pos.push(q[0] ?? 0, q[1] ?? 0, q[2] ?? 0);
        uv.push(u, v);
        nor.push(0, 0, 1);
      }
    }
  };
  for (const deg of [0, 60, 120]) {
    const a = (deg * Math.PI) / 180, cx = (Math.cos(a) * M) / 2, cy = (Math.sin(a) * M) / 2;
    quad([-cx, -cy, 0], [cx, cy, 0], [cx, cy, M], [-cx, -cy, M], 0, 0.5);
  }
  const z = form.height * 0.52;
  quad([-R, -R, z], [R, -R, z], [R, R, z], [-R, R, z], 0.5, 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
}

/** Trees modelled in full in the live viewer; the rest are picture cards (SiteModelOptions.interactive). */
export const INTERACTIVE_TREES = 64;

export interface SiteModelOptions {
  /** Canopies let the ground show through a little: for a plan seen from above. */
  canopyOpacity?: number;
  /** Leave the existing neighbourhood out. */
  noContext?: boolean;
  /** Turn off inferred privacy fences in catalog display scenes. */
  decorativeFences?: boolean;
  /** Clean presentation fixture. Does not remove parking or alter site quantities. */
  omitParkedCars?: boolean;
  /** Single continuous synthetic yard in an off-site catalog view; never use on a parcel. */
  flatDisplayGround?: boolean;
  /** Comparison only. Retain the concept footprints and pad datums over the existing DEM. */
  existingGround?: boolean;
  /** Staged catalog finishes, in local metres. Not applied to real-parcel or Review views. */
  displayStreetFinish?: { curbs: number[][][]; joints: number[][][] };
  /** Show the existing buildings as plain white solids on a bare ground: for
   *  a plan seen from above, where the surroundings must not compete. */
  clayContext?: boolean;
  /** The plan for review, not for show: the proposal in its materials, the neighbours as plain
   *  white solids, no trees to hide it, and the parcel line, the buildable envelope and the
   *  access drawn on the ground. */
  review?: boolean;
  /** A finish-only illustration on mapped alleys. Never changes the review, layout or grade. */
  alleyPavers?: boolean;
  /** A lighter model of the same plan, for a device that draws on its processor
   *  (render3d/quality): the site's trees as painted cards, no shrubs, plain neighbours. */
  light?: boolean;
  /** The live viewer: the trees nearest the site are modelled in full and the rest are drawn as pictures of the same
   *  trees on crossed cards, so a large plan stays smooth to orbit (owner, 12-04: "The 3D viewer is incredibly slow and
   *  choppy"; a 125-lot plan drew 5.2 M triangles, 4 M of them trees, each also drawn into the shadow map). Stills,
   *  exports and the deck keep every tree modelled. */
  interactive?: boolean;
  /** Keep each part with its feature and material slot, for an export (render3d/exportJob). */
  keepParts?: boolean;
  /** Draw the ground as one mesh cut from the grading plan (see groundMeshOn). */
  groundMesh?: boolean;
  /** A picture for a sheet, where the reader must see at once which land is the scheme's: the
   *  parcel line drawn on the ground, and the existing buildings as quiet pale solids. */
  markSite?: boolean;
  /** The plan's lines over the rendered model (owner, 11-27: the 3D view is the rendering): the
   *  parcel line, the buildable envelope, the access in amber and the hazard areas, drawn on the
   *  ground of the full model with its trees and neighbours. */
  planLines?: boolean;
  /** Real Mapbox satellite under the scheme for the surrounding parcels. Neighbour lawns,
   *  illustrated context buildings, street-gap asphalt and scattered woods step back so the
   *  photo can read. The scheme's own lawn, pavement and buildings stay. */
  satelliteSurroundings?: SatelliteGround | null;
  /** A separate 3D tile layer supplies off-site scenery. */
  photoSurroundings?: boolean;
}

/** The style the existing houses round a site are drawn in: ordinary, and not the scheme's own. */
const NEIGHBOUR_STYLE: ArchStyle = 'heritage';

const linear = (c: readonly number[]): THREE.Color => new THREE.Color().setRGB((c[0] ?? 0) / 255, (c[1] ?? 0) / 255, (c[2] ?? 0) / 255, THREE.SRGBColorSpace);
/** A tint that may be brighter than white: a plain multiplier on what it colours. */

function paint(g: THREE.BufferGeometry, color: THREE.Color): THREE.BufferGeometry {
  const n = g.getAttribute('position').count;
  const a = new Float32Array(n * 3);
  const tone = g.getAttribute('groundTint');
  for (let i = 0; i < n; i++) {
    a[i * 3] = color.r * (tone?.getX(i) ?? 1);
    a[i * 3 + 1] = color.g * (tone?.getY(i) ?? 1);
    a[i * 3 + 2] = color.b * (tone?.getZ(i) ?? 1);
  }
  g.deleteAttribute('groundTint');
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

/** A four-cornered solid, built directly: most parts of a building are one. */
function box(q: Array<[number, number]>, z0: number, h: number): THREE.BufferGeometry {
  let area = 0;
  for (let i = 0; i < 4; i++) { const a = q[i] as [number, number], b = q[(i + 1) % 4] as [number, number]; area += a[0] * b[1] - b[0] * a[1]; }
  const r = area < 0 ? [q[3], q[2], q[1], q[0]] as Array<[number, number]> : q;
  const z1 = z0 + h;
  const pos = new Float32Array(108), nor = new Float32Array(108), uv = new Float32Array(72);
  let v = 0;
  const vert = (x: number, y: number, z: number, nx: number, ny: number, nz: number, s: number, t: number) => {
    pos[v * 3] = x; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z;
    nor[v * 3] = nx; nor[v * 3 + 1] = ny; nor[v * 3 + 2] = nz;
    uv[v * 2] = s; uv[v * 2 + 1] = t;
    v++;
  };
  for (let i = 0; i < 4; i++) {
    const a = r[i] as [number, number], b = r[(i + 1) % 4] as [number, number];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-6;
    const nx = (b[1] - a[1]) / len, ny = -(b[0] - a[0]) / len;
    // Project onto the wall direction so brick courses run through adjacent facade pieces.
    const run = -ny * a[0] + nx * a[1];
    vert(a[0], a[1], z0, nx, ny, 0, run, z0); vert(b[0], b[1], z0, nx, ny, 0, run + len, z0); vert(b[0], b[1], z1, nx, ny, 0, run + len, z1);
    vert(a[0], a[1], z0, nx, ny, 0, run, z0); vert(b[0], b[1], z1, nx, ny, 0, run + len, z1); vert(a[0], a[1], z1, nx, ny, 0, run, z1);
  }
  const [a, b, c, d] = r as [[number, number], [number, number], [number, number], [number, number]];
  for (const [p0, p1, p2] of [[a, b, c], [a, c, d]] as Array<Array<[number, number]>>) {
    for (const p of [p0, p1, p2] as Array<[number, number]>) vert(p[0], p[1], z1, 0, 0, 1, p[0], p[1]);
    for (const p of [p0, p2, p1] as Array<[number, number]>) vert(p[0], p[1], z0, 0, 0, -1, p[0], p[1]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

const signed = (pts: THREE.Vector2[]): number => {
  let a = 0;
  for (let i = 0; i < pts.length; i++) { const p = pts[i] as THREE.Vector2, q = pts[(i + 1) % pts.length] as THREE.Vector2; a += p.x * q.y - q.x * p.y; }
  return a;
};

/** A thin vertical retaining-wall face along `path`, from `bottom` to `top` (metres, absolute z). */
function retainingWallFace(path: Array<[number, number]>, bottom: number, top: number, thickness = 0.18): THREE.BufferGeometry | null {
  if (path.length < 2 || !(top > bottom)) return null;
  const positions: number[] = [];
  const pushQuad = (ax: number, ay: number, bx: number, by: number, nx: number, ny: number) => {
    const t = thickness / 2;
    const x0 = ax + nx * t, y0 = ay + ny * t, x1 = bx + nx * t, y1 = by + ny * t;
    const x2 = bx - nx * t, y2 = by - ny * t, x3 = ax - nx * t, y3 = ay - ny * t;
    // outer face
    positions.push(x0, y0, bottom, x1, y1, bottom, x1, y1, top, x0, y0, bottom, x1, y1, top, x0, y0, top);
    // inner face
    positions.push(x2, y2, bottom, x3, y3, bottom, x3, y3, top, x2, y2, bottom, x3, y3, top, x2, y2, top);
    // top cap
    positions.push(x0, y0, top, x1, y1, top, x2, y2, top, x0, y0, top, x2, y2, top, x3, y3, top);
  };
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!, b = path[i]!;
    const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
    if (!(len > 1e-6)) continue;
    pushQuad(a[0], a[1], b[0], b[1], -dy / len, dx / len);
  }
  if (!positions.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.computeVertexNormals();
  return g;
}

/** A footprint (rings of [x, y, z], courts kept) raised by `h` from its own z. */
function prism(rings: number[][][], h: number): THREE.BufferGeometry | null {
  const ring = (r: number[][]) => {
    const pts = r.map(p => new THREE.Vector2(p[0] ?? 0, p[1] ?? 0));
    const a = pts[0], b = pts[pts.length - 1];
    if (a && b && pts.length > 3 && a.distanceTo(b) < 1e-6) pts.pop();
    return pts;
  };
  const outer = rings[0];
  if (!outer || outer.length < 3 || h <= 0) return null;
  const first = ring(outer);
  if (rings.length === 1 && first.length === 4) return box(first.map(p => [p.x, p.y] as [number, number]), outer[0]?.[2] ?? 0, h);
  const shape = new THREE.Shape(first);
  const turn = Math.sign(signed(first));
  for (const hole of rings.slice(1)) {
    if (hole.length < 3) continue;
    // a court must run the other way round from the outline, or its walls face into the solid
    const pts = ring(hole);
    shape.holes.push(new THREE.Path(Math.sign(signed(pts)) === turn ? pts.reverse() : pts));
  }
  const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false });
  g.translate(0, 0, outer[0]?.[2] ?? 0);
  g.clearGroups();
  return g;
}

/**
 * The gaps between parcels that are streets: for each parcel edge, a strip
 * reaching out to the parcel that faces it, where one does within `maxM`.
 * Edges that share a line with a neighbour, or face open land, get none.
 */
export function streetGaps(rings: number[][][], maxM = 32): number[][][] {
  const parcels = rings
    .filter(r => r.length >= 3)
    .map(r => {
      const xs = r.map(p => p[0] ?? 0), ys = r.map(p => p[1] ?? 0);
      return { ring: r, minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
    });
  const owner = (x: number, y: number, skip: number): number =>
    parcels.findIndex((q, j) => j !== skip && x >= q.minX && x <= q.maxX && y >= q.minY && y <= q.maxY && pointInPolygon(x, y, [q.ring as never]));
  const out: number[][][] = [];
  parcels.forEach((q, i) => {
    const r = q.ring;
    let area = 0;
    for (let k = 0; k < r.length; k++) { const a = r[k]!, b = r[(k + 1) % r.length]!; area += (a[0] ?? 0) * (b[1] ?? 0) - (b[0] ?? 0) * (a[1] ?? 0); }
    const sign = area > 0 ? 1 : -1;
    for (let k = 0; k < r.length; k++) {
      const a = r[k]!, b = r[(k + 1) % r.length]!;
      const ax = a[0] ?? 0, ay = a[1] ?? 0, bx = b[0] ?? 0, by = b[1] ?? 0;
      const len = Math.hypot(bx - ax, by - ay);
      if (len < 3) continue;
      // outward normal of the edge
      const nx = (sign * (by - ay)) / len, ny = (-sign * (bx - ax)) / len;
      let reach = 0;
      for (const t of [0.25, 0.5, 0.75]) {
        const mx = ax + (bx - ax) * t, my = ay + (by - ay) * t;
        // a neighbour right against the edge: a lot line, not a street
        if (owner(mx + nx * 2, my + ny * 2, i) >= 0) continue;
        for (let d = 6; d <= maxM; d += 2) {
          const facing = owner(mx + nx * d, my + ny * d, i);
          // each gap is paved once, from the parcel listed first
          if (facing >= 0) { if (facing > i) reach = Math.max(reach, d); break; }
        }
      }
      if (reach > 0) {
        // run on past both ends by the street's width, so crossings are paved too; parcels are drawn over it
        const ux = ((bx - ax) / len) * reach, uy = ((by - ay) / len) * reach;
        out.push([[ax - ux, ay - uy], [bx + ux, by + uy], [bx + ux + nx * reach, by + uy + ny * reach], [ax - ux + nx * reach, ay - uy + ny * reach]]);
      }
    }
  });
  return out;
}

/** A flat, convex polygon in space, with texture coordinates in metres along its first edge. */
function plane(points: number[][]): THREE.BufferGeometry | null {
  if (points.length < 3) return null;
  const v = points.map(p => new THREE.Vector3(p[0] ?? 0, p[1] ?? 0, p[2] ?? 0));
  const o = v[0] as THREE.Vector3;
  const u = (v[1] as THREE.Vector3).clone().sub(o).normalize();
  const n = new THREE.Vector3().crossVectors(u, (v[2] as THREE.Vector3).clone().sub(o)).normalize();
  const w = new THREE.Vector3().crossVectors(n, u);
  const pos: number[] = [], uv: number[] = [];
  for (let i = 1; i < v.length - 1; i++) {
    for (const p of [o, v[i] as THREE.Vector3, v[i + 1] as THREE.Vector3]) {
      pos.push(p.x, p.y, p.z);
      const d = p.clone().sub(o);
      uv.push(d.dot(u), d.dot(w));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

/** Turf is a surface draped over the terrain, not an extruded green platform. */
function turfSheet(ring: number[][], z: number): THREE.BufferGeometry | null {
  if (ring.length < 3) return null;
  const points = ring.map(p => new THREE.Vector2(p[0] ?? 0, p[1] ?? 0));
  if (points.length > 3 && points[0]!.distanceToSquared(points[points.length - 1]!) < 1e-9) points.pop();
  const indexed = new THREE.ShapeGeometry(new THREE.Shape(points));
  const sheet = indexed.toNonIndexed();
  indexed.dispose();
  sheet.translate(0, 0, z);
  return sheet;
}

/** Flat triangles (x, y of each corner, counter-clockwise) at height z, as one sheet. UVs are metres, as a turf patch's are. */
function flatSheet(xy: number[], z: number): THREE.BufferGeometry | null {
  if (xy.length < 6) return null;
  const n = xy.length / 2, pos = new Float32Array(n * 3), normal = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { pos[i * 3] = xy[i * 2]!; pos[i * 3 + 1] = xy[i * 2 + 1]!; pos[i * 3 + 2] = z; normal[i * 3 + 2] = 1; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(xy), 2));
  return g;
}

/** A flat region (outer ring and holes) at height z, any shape: the merged street surface. UVs are metres. */
function flatRegion(poly: number[][][], z: number): THREE.BufferGeometry | null {
  const ring = (r: number[][]) => {
    const pts = r.map(p => new THREE.Vector2(p[0] ?? 0, p[1] ?? 0));
    if (pts.length > 3 && pts[0]!.distanceToSquared(pts[pts.length - 1]!) < 1e-9) pts.pop();
    return pts;
  };
  if (!poly[0] || poly[0].length < 3) return null;
  const shape = new THREE.Shape(ring(poly[0]));
  for (const hole of poly.slice(1)) if (hole.length >= 3) shape.holes.push(new THREE.Path(ring(hole)));
  const indexed = new THREE.ShapeGeometry(shape);
  const sheet = indexed.toNonIndexed();
  indexed.dispose();
  sheet.translate(0, 0, z);
  return sheet;
}

/**
 * The streets between parcels as one surface: the strips merged, then cut back to every parcel. A strip is found by
 * stepping out from a parcel edge in 2 m steps, so it ran up to 2 m into the lot across the street, and its curb was
 * drawn there: through the lawn and across the driveway (owner, 12-07: "The curbs are missing/messed up on the road").
 */
export function streetSurface(strips: number[][][], parcels: number[][][]): number[][][][] {
  const close = (r: number[][]) => {
    const a = r[0]!, b = r[r.length - 1]!;
    return (a[0] === b[0] && a[1] === b[1] ? r : [...r, a]).map(p => [p[0] ?? 0, p[1] ?? 0] as [number, number]);
  };
  const raw: ClipPolygon[] = strips.filter(q => q.length >= 3).map(q => [close(q)]);
  if (!raw.length) return [];
  try {
    const merged = polygonClipping.union(raw[0]!, ...raw.slice(1));
    const cut = parcels.filter(r => r.length >= 3).map(r => [close(r)] as ClipPolygon);
    const road = cut.length ? polygonClipping.difference(merged, ...cut) : merged;
    // slivers left between a parcel and the strip's edge are not streets
    return road.filter(poly => Math.abs(ringArea2(poly[0]!)) > 4).map(poly => poly.map(r => r.map(p => [p[0], p[1]])));
  } catch {
    return raw.map(poly => poly.map(r => r.map(p => [p[0], p[1]])));
  }
}
const ringArea2 = (r: number[][]) => r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]!; return s + ((p[0] ?? 0) * (q[1] ?? 0) - (q[0] ?? 0) * (p[1] ?? 0)) / 2; }, 0);

/** The lawn's level on a lot, metres above the ground it drapes on (the lot turf sheets). */
const LOT_LAWN_Z = GROUND.lotLawn;

/**
 * A planting bed as it is laid: an irregular outline about `w` across that meets the lawn (5 mm above it), rising to a
 * mound of mulch 6 cm higher at the plant. UVs are metres, so the photographed mulch tiles at its real size.
 */
export function mulchMound(x: number, y: number, w: number, seed: number, lawnZ: number = LOT_LAWN_Z, bearing?: number): THREE.BufferGeometry {
  const n = 24;
  const wobble = (i: number) => {
    const a = Math.sin(seed * 0.013 + i * 1.7) * 0.5 + Math.sin(seed * 0.007 + i * 0.9) * 0.5;
    return 1 + a * 0.16;
  };
  const edge = Array.from({ length: n }, (_, i) => {
    const t = (i / n) * Math.PI * 2, r = w * wobble(i);
    const u = Math.cos(t)*r, v = Math.sin(t)*r*(bearing == null ? .86 : .65);
    const a = bearing == null ? 0 : (bearing+90)*Math.PI/180;
    return [x + u*Math.cos(a)-v*Math.sin(a), y+u*Math.sin(a)+v*Math.cos(a)] as [number,number];
  });
  const rings: Array<{ k: number; z: number }> = [{ k: 1, z: lawnZ + 0.005 }, { k: 0.82, z: lawnZ + 0.03 }, { k: 0.45, z: lawnZ + 0.055 }];
  const at = (i: number, k: number): [number, number] => [x + (edge[i]![0] - x) * k, y + (edge[i]![1] - y) * k];
  const pos: number[] = [], uv: number[] = [];
  const v = (p: [number, number], z: number) => { pos.push(p[0], p[1], z); uv.push(p[0], p[1]); };
  for (let r = 0; r + 1 < rings.length; r++) {
    const a = rings[r]!, b = rings[r + 1]!;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      v(at(i, a.k), a.z); v(at(j, a.k), a.z); v(at(j, b.k), b.z);
      v(at(i, a.k), a.z); v(at(j, b.k), b.z); v(at(i, b.k), b.z);
    }
  }
  const top = rings[rings.length - 1]!, peak = lawnZ + 0.065;
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; v(at(i, top.k), top.z); v(at(j, top.k), top.z); v([x, y], peak); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

// Tufts supply a different silhouette from the woody shrubs. Their tips and footings
// remain inside the radius screened by the same lot, building and paving masks.
function entryGrass(x: number, y: number, z: number, radius: number, seed: number, colorPass: number) {
  const pos: number[] = [], uv: number[] = [];
  for (let i = colorPass; i < 26; i += 2) {
    const angle = i * 2.39996 + seed * 0.031;
    const u = Math.cos(angle), v = Math.sin(angle);
    const base = radius * (0.07 + ((i*37+seed)%11)*0.018);
    const bend = radius * (0.37 + ((i*31+seed)%11)*0.047);
    const h = radius * (1.06 + ((i*19+seed)%17)*0.113);
    const width = 0.009 + ((i+seed)%3)*0.003;
    pos.push(x+base*u-width*v,y+base*v+width*u,z, x+base*u+width*v,y+base*v-width*u,z,
      x+bend*u,y+bend*v,z+h);
    uv.push(0,0,1,0,.5,1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.computeVertexNormals();
  return g;
}

/** A line drawn `width` wide on the ground at height `z`, joints rounded. */
function ribbon(path: number[][], width: number, z: number): THREE.BufferGeometry | null {
  const pos: number[] = [], uv: number[] = [];
  const hw = width / 2;
  let run = 0;
  const tri = (a: number[], b: number[], c: number[]) => { for (const p of [a, b, c]) { pos.push(p[0] ?? 0, p[1] ?? 0, z); uv.push(p[2] ?? 0, p[3] ?? 0); } };
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i], b = path[i + 1];
    if (!a || !b) continue;
    const ax = a[0] ?? 0, ay = a[1] ?? 0, bx = b[0] ?? 0, by = b[1] ?? 0;
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 1e-4) continue;
    const nx = (-(by - ay) / len) * hw, ny = ((bx - ax) / len) * hw;
    const p0 = [ax + nx, ay + ny, run, width], p1 = [ax - nx, ay - ny, run, 0];
    const p2 = [bx - nx, by - ny, run + len, 0], p3 = [bx + nx, by + ny, run + len, width];
    tri(p0, p1, p2); tri(p0, p2, p3);
    // a disc at the joint closes the gap on the outside of a bend
    for (let k = 0; k < 10; k++) {
      const t0 = (k * Math.PI) / 5, t1 = ((k + 1) * Math.PI) / 5;
      tri([bx, by, run + len, hw], [bx + Math.cos(t0) * hw, by + Math.sin(t0) * hw, run + len + Math.cos(t0) * hw, hw + Math.sin(t0) * hw], [bx + Math.cos(t1) * hw, by + Math.sin(t1) * hw, run + len + Math.cos(t1) * hw, hw + Math.sin(t1) * hw]);
    }
    run += len;
  }
  if (!pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

/** A crown of leaves: five lobes, each a lumpy ball, shaded darker underneath. */
function crown(): THREE.BufferGeometry {
  const lobes: Array<[number, number, number, number]> = [[0, 0, 0, 1], [0.56, 0.18, 0.1, 0.66], [-0.5, 0.3, -0.04, 0.64], [0.12, -0.56, 0.16, 0.62], [-0.16, 0.1, 0.56, 0.66], [0.2, 0.46, -0.3, 0.5]];
  const parts = lobes.map(([x, y, z, r], k) => {
    const g = new THREE.IcosahedronGeometry(r, 2);
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const vx = p.getX(i), vy = p.getY(i), vz = p.getZ(i);
      const f = 1 + 0.11 * Math.sin(vx * 9.1 + k) * Math.cos(vy * 7.3 + k * 2) + 0.07 * Math.sin(vz * 11.7 + k * 3);
      p.setXYZ(i, vx * f + x, vy * f + y, vz * f * 0.86 + z);
    }
    return g;
  });
  // welded, so each lobe is lit as a round form and not as flat facets
  const welded = parts.map(p => { const w = mergeVertices(p.deleteAttribute('normal').deleteAttribute('uv'), 1e-3); w.computeVertexNormals(); return w; });
  const g = mergeGeometries(welded, false) as THREE.BufferGeometry;
  parts.forEach(p => p.dispose());
  welded.forEach(p => p.dispose());
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  const c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const t = Math.max(0, Math.min(1, (p.getZ(i) + 0.9) / 1.9));
    const v = 0.42 + 0.58 * t * t;           // the underside of a crown is in its own shade
    c[i * 3] = v; c[i * 3 + 1] = v; c[i * 3 + 2] = v;
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

const SITE: Record<string, { surface: Surface; color: RGBA }> = {
  street: { surface: 'asphalt', color: [118, 118, 120, 255] },
  drive: { surface: 'asphalt', color: [128, 128, 130, 255] },
  'parking-aisle': { surface: 'asphalt', color: [128, 128, 130, 255] },
  circulation: { surface: 'asphalt', color: [128, 128, 130, 255] },
  parking: { surface: 'asphalt', color: [140, 140, 142, 255] },
  'parking-bay': { surface: 'asphalt', color: [140, 140, 142, 255] },
  driveway: { surface: 'concrete', color: [206, 202, 192, 255] },
  walk: { surface: 'concrete', color: [196, 190, 176, 255] },
  greenspace: { surface: 'grass', color: [122, 142, 94, 255] },
  pond: { surface: 'water', color: [87, 134, 142, 255] },
};
const ALLEY_PAVERS: { surface: Surface; color: RGBA } = { surface: 'pavers', color: [238, 236, 232, 255] };
const LAWN: RGBA = [146, 154, 111, 255];
const REFERENCE_TURF: RGBA = [123, 137, 88, 255];
const WETLAND_TURF: RGBA = [100, 111, 71, 255];
const STORMWATER_TURF: RGBA = [113, 124, 80, 255];
const WALK: RGBA = [214, 210, 200, 255];
const CURB_CONCRETE: RGBA = [206, 198, 183, 255];
const WALL_CONCRETE: RGBA = [148, 146, 140, 255];
const PLINTH_CONCRETE: RGBA = [150, 148, 142, 255];
const HAZARD_COLORS: Record<NonNullable<MassingData['polygons'][number]['hazard']>, RGBA> = {
  wetland: [140, 235, 218, 255], floodplain: [156, 199, 247, 255], floodway: [120, 175, 239, 255], slope: [236, 194, 123, 255],
};

/** The colour of a hazard's opaque hatch on the single mesh: the see-through hatch (69%, textures 'site-hatch') over the
 *  lawn it lay on, as one colour under the hatch's own picture. Exported for its test. */
export function hatchOnLawn(hazard: RGBA, lawn: RGBA): RGBA {
  return [0, 1, 2].map(i => Math.round(0.69 * hazard[i]! + 0.31 * Math.min(255, lawn[i]! / 0.9))).concat(255) as RGBA;
}

/** Low crowns of sedges and rushes mark the recorded wetland edge in presentation views. */
function wetlandPlants(polygon: number[][][], heightAt: (x: number, y: number) => number, id: string, base = 0.25): THREE.BufferGeometry | null {
  const ring = polygon[0] ?? [];
  const xs = ring.map(p => p[0] ?? 0), ys = ring.map(p => p[1] ?? 0);
  if (xs.length < 4) return null;
  const x0 = Math.min(...xs), y0 = Math.min(...ys), width = Math.max(...xs) - x0, depth = Math.max(...ys) - y0;
  let seed = hashId(id);
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const positions: number[] = [], uv: number[] = [], tint: number[] = [];
  const count = Math.min(390, Math.ceil(width * depth / 2.45));
  const phase = seed * 0.000000015;
  for (let i = 0; i < count; i++) {
    const x = x0 + random() * width, y = y0 + random() * depth;
    if (!pointInPolygon(x, y, polygon)) continue;
    // Low and dense patches interrupt the grid-like scattering without moving
    // the mapped footprints or implying a surveyed planting schedule.
    const density = .53 + .21 * Math.sin(x * .42 + y * .19 + phase) + .24 * Math.cos(y * .54 - x * .22);
    if (random() > density) continue;
    const z = heightAt(x, y) + base, age = random();
    for (let blade = 0; blade < 8; blade++) {
      const theta = random() * Math.PI * 2, dx = Math.cos(theta), dy = Math.sin(theta);
      const w = 0.012 + random() * 0.019, h = .18 + age * .33 + random() * .27, bend = 0.045 + random() * 0.15;
      const a = [x - dy * w, y + dx * w, z], b = [x + dy * w, y - dx * w, z], c = [x + dx * bend, y + dy * bend, z + h];
      if (![a,b,c].every(p => pointInPolygon(p[0]!,p[1]!,polygon))) continue;
      positions.push(...a, ...b, ...c, ...b, ...a, ...c);
      uv.push(0, 0, 1, 0, 0.5, 1, 1, 0, 0, 0, 0.5, 1);
      const root = [.60,.67,.51], tip = [.87 + age * .17,.94 + age * .04,.63 + age * .17];
      tint.push(...root,...root,...tip,...root,...root,...tip);
    }
  }
  if (!positions.length) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('groundTint', new THREE.Float32BufferAttribute(tint, 3));
  geometry.computeVertexNormals();
  return geometry;
}

/** Build the model. `data` is what the massing view already computes. */
export function buildSiteModel(data: MassingData, opts: SiteModelOptions = {}): SiteModel {
  const debug = typeof window !== 'undefined' && !!(window as unknown as { __renderDebug?: boolean }).__renderDebug;
  const t0 = debug ? performance.now() : 0;
  const lap = (what: string) => { if (debug) console.info(`[time] model: ${what} at ${Math.round(performance.now() - t0)} ms`); };
  const real = !opts.clayContext && !opts.review;
  const surfaces = new Surfaces(real, !!opts.light);
  const root = new THREE.Group();
  root.rotation.x = -Math.PI / 2;          // z up in the model, y up on the stage
  const bins = new Map<string, THREE.BufferGeometry[]>();
  // For an export (render3d/exportJob) each part is also kept with the feature it belongs to and
  // the material slot it takes, before the parts of a slot are merged for drawing.
  let owner = 'ground';
  const parts: ModelPart[] = [];
  const groundStats: GroundStats = { layMs: 0, cutMs: 0, triangles: {}, fallbacks: 0 };
  const plants: ModelPlant[] = [];
  // The ground. Where the parcel has a survey the model stands on it: graded where the work is
  // (render3d/terrain), each building level on its pad. A building, a neighbour's building and a
  // car are raised whole; every other part is laid over the ground point by point.
  const grade = gradeMassingSite(data);
  const walks = !opts.existingGround && !opts.flatDisplayGround ? grade?.finishedWalks ?? [] : [];
  const onGradedWalk = (x:number,y:number,clearance=0) => walks.some(w=>{
    const [a,b,c,d]=w.bounds;
    if(x<a-clearance||x>b+clearance||y<c-clearance||y>d+clearance)return false;
    return w.heightAt(x,y)!=null||(w.near(x,y)?.distanceM??Infinity)<w.widthM/2+clearance;
  });
  const builtWalks = new Set(walks.filter(w=>w.kind==='public').map(w=>w.id));
  const managedEntries = new Set(grade?.entries?.map(e=>e.id)??[]);
  /** A plan walk that a graded walk has taken the place of: not drawn as a ribbon. */
  const skippedWalk = (w: MassingData['walks'][number]) => builtWalks.has(w.id??'') || (managedEntries.has(String(w.id).replace(/:\d+$/, '')) && walks.length > 0);
  const frontage = !opts.existingGround && !opts.flatDisplayGround ? grade?.frontage : undefined;
  const courtAt = !opts.existingGround && !opts.flatDisplayGround &&
    data.polygons.some(p => !p.building && !p.structured && (p.kind === 'parking' || p.kind === 'parking-bay')) ? grade?.pavementHeightAt : undefined;
  // The proposed contours describe finished elevation, not the bottom of
  // the display pavement prism. Remove the display offset from the drape
  // surface so a 0.32 m skin never raises a designed road or apron a foot.
  const laid = opts.existingGround ? data.terrain : grade && data.referenceGrade ? {
    ...grade.terrain,
    heightAt: (x: number, y: number) => grade.terrain.heightAt(x, y) - GROUND.pavement,
  } : grade?.terrain;
  // the live view lays its parts on a coarser lattice than a still does: the survey is sampled every
  // 6 m, so nothing of the ground is lost, and the view opens sooner
  const lattice = data.referenceGrade ? 3 : 6;
  // The ground the lifted parts stand on (lawns, paving slabs, curbs, verges: everything that carries a height from
  // groundLayers.ts) is the grading plan lowered by GROUND_DATUM_M, so the lot lawn lies an inch under the plan and paving a
  // quarter inch over it. Pads, graded walks and courts are drawn at the plan's own height; with the lifts standing on the
  // plan itself the lawn lay 5 in above every floor and graded walk and paving 6 to 12 in above them (grading audit, 12-10:
  // ground above the floor on most of the perimeter at 111 of 122 houses, driveways 6 to 11 in over the sidewalk they
  // cross; owner, 12-10: "the grading plane and the 3d model need ot match"). Every lifted part still reads the same
  // lattice, so two sheets that overlap keep their order everywhere.
  //
  // With the single ground mesh (`meshed`) none of that applies: the ground is drawn once, at the plan's own heights, and
  // nothing ground-like is lifted. Every lift below is 0, whatever still rides on the ground (a curb, a fence, a mulch
  // bed, paint) is laid on the mesh's own top, and what trees, cars and cameras stand on is that top.
  const meshed = groundMeshOn(opts, grade) && !!grade && !data.referenceGrade && !opts.flatDisplayGround && !opts.existingGround
    && !opts.photoSurroundings && !opts.satelliteSurroundings;
  let groundMesh: SiteModel['groundMesh'] = null;
  /** the mesh's top as a ground to lay parts on, once it is built */
  let onMesh: Terrain | null = null;
  const lifted = laid && !meshed && !data.referenceGrade && !opts.flatDisplayGround && !opts.existingGround
    ? { ...laid, heightAt: (x: number, y: number) => laid.heightAt(x, y) - GROUND_DATUM_M } : laid;
  const lowered = lifted !== laid;
  const groundAt = (x: number, y: number) => (onMesh ? onMesh.heightAt(x, y) : lifted ? latticeHeight(lifted, x, y, lattice) : 0);
  const reliefHomes = new Set(data.slabs.flatMap(s => s.surface && isResidentialCladding(s.surface) ? [s.id] : []));
  const fitSurfaceJoins = reliefHomes.size > 0 && real;
  const fittedResidentialPaving = !!data.authoredHomes?.length && real && !data.referenceGrade;
  const referenceLawn = real && !!data.referenceGrade && !opts.flatDisplayGround;
  const yardZ = meshed ? 0 : referenceLawn ? GROUND.referenceLotLawn : LOT_LAWN_Z;
  const parcelLawnZ = meshed ? 0 : referenceLawn ? GROUND.referenceParcelLawn : GROUND.parcelLawn;
  const housePavement = meshed ? 0 : opts.flatDisplayGround ? GROUND.homeDisplayPavement : GROUND.homePavement;
  // every paved top stands a quarter inch over the grading plan where the lifted ground is the plan lowered (above); the
  // 12.6 in slab is kept only where the ground is not (an approved grade, a display yard, the existing ground)
  const slabTop = meshed ? 0 : lowered ? GROUND.homePavement : GROUND.pavement;
  const referenceCurbs = real && data.referenceGrade ? (data.referenceCurbRuns ?? []).flatMap(run => {
    const [a, b] = run.back;
    const dx = b[0] - a[0], dy = b[1] - a[1], length = Math.hypot(dx, dy);
    if (length < .4) return [];
    const sign = run.outside === 'left' ? 1 : -1;
    const outward: [number, number] = [-sign * dy / length, sign * dx / length];
    const width = .762;
    const offset = (t: number, d: number): [number, number] =>
      [a[0] + t * dx + d * outward[0], a[1] + t * dy + d * outward[1]];
    const streetAt = (t: number, d: number) => {
      const [x, y] = offset(t, d);
      return data.polygons.some(p => p.kind === 'street' && !p.building && !p.mappedAlley && pointInPolygon(x, y, p.polygon));
    };
    // Stored reference roads may be edited. Skip rather than cut the asphalt
    // if the author-supplied trace no longer follows a consistent road edge.
    if (![.02, .25, .5, .75, .98].every(t => streetAt(t, -.25) && !streetAt(t, .15))) return [];
    const segments = Math.ceil(length / 0.75);
    const stations = Array.from({ length: segments + 1 }, (_, i) => {
      const at = offset(i / segments, -width);
      return { at, elevation: groundAt(...at) + slabTop, outward };
    });
    const cut = approachCut({ start: offset(0, -width / 2), end: offset(1, -width / 2), width: width + .008,
      threshold: 0, pavement: 0, kind: 'apron' });
    return [{ id: run.id, stations, cut }];
  }) : [];
  const curbCuts = referenceCurbs.flatMap(run => run.cut ? [run.cut] : []);
  const approaches: ApproachAnchor[] = [];
  const joinedWalks = new Set<RenderSlab>();
  const joinedAprons = new Set<RenderSlab>();
  const referenceSidewalks = data.referenceGrade
    ? data.polygons.filter(p => p.kind === 'walk' && p.id?.startsWith('lanes-final-sp-walk-'))
    : [];
  const slabs = data.slabs.map(s => {
    if (!s.approach) return s;
    if (!data.referenceGrade) {
      // Every house's garage apron and front walk ends at the height its driveway is drawn at, the generic fitted
      // houses as well as the catalogue homes: they kept a 0.3 m slab over a 0.169 m drive, a 5 in ledge at the garage
      // and the stoop (owner, 12-09, 2400 W Heiman: "The stoops and garage aprons need to meet the driveway correctly").
      // (where the ground is lowered every drive is drawn at that height, with or without a catalogue home)
      // (on the single mesh a slab ends on the paving's own top; a landing that ends on lawn stands an inch proud of it)
      if (!fittedResidentialPaving && !lowered && !meshed) return s;
      const pavement = s.approach.privateLanding
        ? (opts.flatDisplayGround ? 0.052 : yardZ + 0.025)
        : housePavement;
      return { ...s, approach: { ...s.approach, pavement } };
    }
    if (s.approach.privateLanding) return reliefHomes.has(s.id)
      ? { ...s, approach: { ...s.approach, pavement: GROUND.lotLawn + 0.014 } }
      : s;
    const part = s.approach.kind === 'walk' ? 'walk' : 'driveway';
    const onOwnPaving = data.polygons.filter(p => p.kind === part && p.id?.startsWith(`${s.id}-home-path-`));
    if (!onOwnPaving.length) return s;
    const covered = (x: number, y: number) => onOwnPaving.some(p => pointInPolygon(x, y, p.polygon));
    const approach = extendApproachOnPaving(s.approach, covered, part === 'walk' ? 2.2 : 3);
    const dx = approach.end[0] - approach.start[0], dy = approach.end[1] - approach.start[1];
    const length = Math.hypot(dx, dy);
    if (part === 'walk' && laid && !opts.flatDisplayGround && length >= 0.18) {
      const ux = dx / length, uy = dy / length;
      // The civil walk has already been clipped to the private path. Detect
      // it on both sides of that path. Finish the stoop on the near side,
      // so no sloping tread or riser interrupts the through sidewalk.
      const onSidewalk = (t: number, d: number) => referenceSidewalks.some(p => pointInPolygon(
        approach.start[0] + ux * t - uy * d, approach.start[1] + uy * t + ux * d, p.polygon));
      const side = approach.width / 2 + .10;
      let run = length;
      for (let t = .30; t <= length; t += .025) {
        if (onSidewalk(t, -side) && onSidewalk(t, side)) { run = t - .045; break; }
      }
      // Back off a skewed clipped edge or short break to where the tread
      // lands on its own walk. Don't bridge a void with the stoop.
      for (let back = 0; back <= .64 && run - back >= .18; back += .04) {
        const end: [number, number] = [approach.start[0] + ux * (run - back), approach.start[1] + uy * (run - back)];
        // Allow a small lateral tolerance for the reconstructed route
        // (nominal 3.5 ft) and the model's 1.07 m threshold.
        const fits = Array.from({ length: 11 }, (_, i) => (i / 10 - .5) * (approach.width - .04)).every(d =>
          covered(end[0] + ux * .01 - uy * d, end[1] + uy * .01 + ux * d));
        if (!fits) continue;
        const fitted = { ...s, approach: { ...approach, end, pavement: slabTop } };
        joinedWalks.add(fitted);
        return fitted;
      }
    }
    if (part === 'driveway' && laid && !opts.flatDisplayGround && length >= .18) {
      const ux = dx / length, uy = dy / length;
      // Keep the connection on its own concrete, before the asphalt alley.
      // A skewed driveway edge may meet one side of the apron sooner, so
      // test the receiving line across the drive rather than at its center.
      for (let back = 0; back <= .35 && length - back >= .18; back += .025) {
        const end: [number, number] = [approach.end[0] - ux * back, approach.end[1] - uy * back];
        const fits = Array.from({ length: 17 }, (_, i) => (i / 16 - .5) * (approach.width - .04)).every(d =>
          covered(end[0] + ux * .014 - uy * d, end[1] + uy * .014 + ux * d));
        if (!fits) continue;
        const fitted = { ...s, approach: { ...approach, end, pavement: slabTop } };
        joinedAprons.add(fitted);
        return fitted;
      }
    }
    // Reference-grade paving is already on the finished surface. Match its
    // exact datum only when the end lands on the house's own accepted path.
    if (reliefHomes.has(s.id) && onOwnPaving.some(p => pointInPolygon(...approach.end, p.polygon)))
      return { ...s, approach: { ...approach, pavement: slabTop } };
    return approach === s.approach ? s : { ...s, approach };
  });
  const walkCuts = walks.flatMap(w => w.triangles.map(t => {
    const [x0,x1,y0,y1]=t.bounds;
    return {x0,x1,y0,y1,edges:t.pts.map((a,i)=>{
      const b=t.pts[(i+1)%3]!;
      return (x:number,y:number)=>(b[0]-a[0])*(y-a[1])-(b[1]-a[1])*(x-a[0]);
    })};
  }));
  const cuts = slabs.flatMap(s => {
    const cut = s.approach && approachCut(s.approach, joinedWalks.has(s) || joinedAprons.has(s) ? 0 : undefined);
    return cut ? [cut] : [];
  });
  const poolCuts = data.slabs.flatMap(s => {
    const cut = poolBasinCut(s);
    return cut ? [cut] : [];
  });
  const apronCuts = slabs.flatMap(s => {
    const cut = s.approach?.kind === 'apron' && approachCut(s.approach, joinedAprons.has(s) ? 0 : undefined);
    return cut ? [cut] : [];
  });
  // The same three sets of cuts as closed rings: every stoop walk and garage apron, every pool basin, and each graded walk
  // as the strip its cross sections bound. A lawn is cut open by them as a polygon before it is triangulated (openSheet,
  // below) instead of triangle by triangle afterwards: at 2400 W Heiman that second way was half the build, spent copying
  // 450,000 lawn triangles through cutGround to remove a few hundred. A walk is taken eight cross sections at a time, so
  // each ring is small and a lawn is only cut by the stretch of walk that reaches it. Where two cross sections cross each
  // other (the inside of a sharp bend) the strip between them is not a plain four-sided shape and its outline would not
  // cover what the walk's two triangles cover: there the triangles themselves are the cut.
  /** What each of those rings is drawn as by its own code: the single ground mesh leaves it out under that name. */
  const cutOwner = new Map<ClipPolygon, string>();
  const owned = (polygon: ClipPolygon, by: string) => { cutOwner.set(polygon, by); return polygon; };
  const hardCuts: ClipPolygon[] = [
    ...cuts.flatMap(cut => cut.ring ? [owned([cut.ring], 'approach')] : []),
    ...poolCuts.flatMap(cut => cut.ring ? [owned([cut.ring], 'pool')] : []),
    ...walks.flatMap(w => {
      const out: ClipPolygon[] = [];
      const at = (k: number, side: 0 | 1): [number, number] => [w.sections[k]![side][0], w.sections[k]![side][1]];
      const turn = (a: [number, number], b: [number, number], c: [number, number]) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      /** Which way round the strip from section k to k + 1 runs: 0 where it is not a plain convex four-sided shape. */
      const way = (k: number) => {
        const q = [at(k, 0), at(k, 1), at(k + 1, 1), at(k + 1, 0)];
        const turns = q.map((p, n) => turn(p, q[(n + 1) % 4]!, q[(n + 2) % 4]!));
        return turns.every(t => t > 1e-9) ? 1 : turns.every(t => t < -1e-9) ? -1 : 0;
      };
      const strip = (from: number, to: number) => {
        const left: Array<[number, number]> = [], right: Array<[number, number]> = [];
        for (let k = from; k <= to; k++) { left.push(at(k, 0)); right.push(at(k, 1)); }
        out.push([[...left, ...right.reverse(), left[0]!]]);
      };
      let from = 0, sense = 0;
      for (let k = 0; k + 1 < w.sections.length; k++) {
        const s = way(k);
        if (k > from && (s !== sense || k - from >= 8)) { if (sense) strip(from, k); from = k; }
        sense = s;
        if (!s) {
          // the two triangles the walk is drawn with here (walkGrading sectionWalk), each on its own
          for (const t of [[at(k, 0), at(k, 1), at(k + 1, 1)], [at(k, 0), at(k + 1, 1), at(k + 1, 0)]]) {
            if (Math.abs(turn(t[0]!, t[1]!, t[2]!)) >= 1e-10) out.push([[...t, t[0]!]]);
          }
          from = k + 1;
        }
      }
      if (sense && w.sections.length - 1 > from) strip(from, w.sections.length - 1);
      for (const polygon of out) owned(polygon, `graded-walk:${w.id}`);
      return out;
    }),
  ];
  /** What a whole piece is raised by, keyed by its owner. */
  const seat = new Map<string, number>();
  if (grade) for (const [id, z] of grade.pads) seat.set(`building:${id}`, z);
  const put = (key: string, g: THREE.BufferGeometry | null, color: readonly number[], worldZ = false, poolRing?: number[][], walkSurface = false,
    finishedAt?: (x: number, y: number) => number,
    /** A curb: the extent of the paving it edges, so it is laid over the ground the way that paving is, and the height
     *  it stands on, read at that paving's edge instead of from the ground beside it (streetDetails curbSeat). */
    laidWith?: { box?: { x0: number; x1: number; y0: number; y1: number } | undefined; seat: (heightAt: (x: number, y: number) => number) => (x: number, y: number) => number }) => {
    if (!g) return;
    // the mark is read here and taken off, so it never travels with a part into an export
    const alreadyCut = g.userData.cutOpen === true;
    if (alreadyCut) delete g.userData.cutOpen;
    let painted = paint(g.index ? g.toNonIndexed() : g, linear(color));
    if (laid && !worldZ) {
      const dz = seat.get(owner);
      const street = owner.match(/^street:([^:]+)/)?.[1];
      const tie = frontage;
      let contact = false;
      if (tie && /^(pavement:|walk:|walk-joints:|driveway:|curb:|stripe)/.test(owner)) {
        painted.computeBoundingBox();
        const box = painted.boundingBox;
        const b = laidWith?.box ?? (box && { x0: box.min.x, x1: box.max.x, y0: box.min.y, y1: box.max.y });
        contact = !!b && tie.drives.some(d => b.x1 >= Math.min(d.from[0], d.to[0])-6 && b.x0 <= Math.max(d.from[0], d.to[0])+6
          && b.y1 >= Math.min(d.from[1], d.to[1])-6 && b.y0 <= Math.max(d.from[1], d.to[1])+6);
      }
      const road = street && tie?.roadIds.has(street) ? {
        ...laid,
        // All drawn street details, including the unbroken sidewalk across the
        // mouth, use the same concept road profile and finished surface datum.
        heightAt: (x: number, y: number) => {
          const z = tie.roadAt(street, x, y);
          return z == null ? laid.heightAt(x, y) : z - .13;
        },
      } : null;
      // only where a piece takes the ground's exact height: the shared lattice has no step at a paved edge to read past
      const seated = (heightAt: (x: number, y: number) => number) => laidWith ? laidWith.seat(heightAt) : heightAt;
      const layStart = performance.now();
      const placed = finishedAt ? drape(painted, { ...laid, heightAt: seated(finishedAt) }, contact ? FRONTAGE_GRID_M : 3, true)
        : dz != null ? lift(painted, dz)
        // on the single mesh a part is laid on the drawn top itself, point for point, cut fine enough to follow it: paint
        // and other thin sheets every 3.3 ft, a solid (a curb, a fence: already made in short lengths) on the lattice it
        // was cut on before, the plate past the mesh at the far ground's 26 ft. A public street is the mesh's own ground
        // there, so nothing is laid on the frontage's road profile (ground mesh step 8).
        : onMesh ? drape(painted, laidWith ? { ...onMesh, heightAt: seated(onMesh.heightAt) } : onMesh, meshPitch(painted), true)
        : road ? drape(painted, road, 1.5, true)
        : contact ? drape(painted, laidWith ? { ...lifted!, heightAt: seated((x, y) => lifted!.heightAt(x, y)) } : lifted!, FRONTAGE_GRID_M, true)
        : drape(painted, lifted!, lattice);
      groundStats.layMs += performance.now() - layStart;
      painted.dispose();
      painted = placed;
    }
    // under an approach slab nothing else is drawn: the lawn, a driveway, or the plan's own walk at the same height
    // (two coincident surfaces shadow each other black in Cycles: The Lanes front entry, 11-30)
    // (a sheet that was cut open as a polygon already has those shapes taken out of it: openSheet)
    const groundSheet = owner === 'ground' || key === 'grass|flat' || key === 'soil|flat' || (key === 'mulch|flat' && owner.startsWith('stormwater:')) || key.endsWith('|fringe');
    if (!alreadyCut && (cuts.length || poolCuts.length || walkCuts.length) && (groundSheet || owner.startsWith('driveway:') || walkSurface || /^pavement:.*(path|walk)/i.test(owner))) {
      const cutStart = performance.now();
      const clipped = cutGround(painted, groundSheet ? [...cuts, ...poolCuts, ...walkCuts] : owner.startsWith('driveway:') ? (lowered ? [...apronCuts, ...walkCuts] : apronCuts) : cuts);
      groundStats.cutMs += performance.now() - cutStart;
      if (clipped !== painted) painted.dispose();
      painted = clipped;
      if (!painted.getAttribute('position').count) { painted.dispose(); return; }
    }
    keep(key, painted, poolRing);
  };
  /** A finished part, counted and kept: with its owner for an export, otherwise with the parts of its material. */
  const keep = (key: string, painted: THREE.BufferGeometry, poolRing?: number[][]) => {
    const slot = key.split('|')[0] ?? 'plain';
    const kind = `${owner.split(':')[0]}|${slot}`;
    groundStats.triangles[kind] = (groundStats.triangles[kind] ?? 0) + (painted.index ?? painted.getAttribute('position')).count / 3;
    if (opts.keepParts) {
      parts.push({ owner, slot, geometry: painted });
    } else {
      if (poolRing) placePoolCoordinates(painted, poolRing);
      const list = bins.get(key) ?? [];
      list.push(painted);
      bins.set(key, list);
    }
  };
  const meshPitch = (g: THREE.BufferGeometry): number => meshLayPitch(owner, g, lattice);

  // ground: a wide plate that runs out into the haze, then the neighbourhood on it
  const paved = real ? data.polygons.flatMap(p => {
    if (p.building || p.stormwaterRole || !p.kind || !SITE[p.kind] || p.kind === 'greenspace') return [];
    const ring = p.polygon[0] ?? [];
    if (ring.length < 3) return [];
    const xs = ring.map(q => q[0] ?? 0), ys = ring.map(q => q[1] ?? 0);
    return [{ kind: p.kind, mappedAlley: p.mappedAlley, rings: p.polygon, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }];
  }) : [];
  const contains = (p: typeof paved[number], x: number, y: number) =>
    x >= p.x0 && x <= p.x1 && y >= p.y0 && y <= p.y1 && pointInPolygon(x, y, p.rings);
  const clipPoly = (rings: number[][][]): ClipPolygon => rings.map(r => r.map(q => [q[0]!, q[1]!]));
  // Engineering hatches and polygon areas stay intact in Review. Presentation
  // illustrates unverified basin cross sections only in the rendering, without setting a waterline.
  // the bioretention pond is drawn as it would be built (mulch, river-stone channel, planting) in every rendered view; Plan
  // lines no longer swaps it for a flat plan fill (owner, 12-10: "I thought we previously made the bio pond look photoreal?")
  const depictStormwater = real;
  const waterHolds = depictStormwater ? data.polygons.filter(p => p.stormwaterRole && !p.hazard) : [];
  const stormwaterClips = depictStormwater ? [
    ...paved.map(p => clipPoly(p.rings)),
    ...data.polygons.filter(p => p.hazard || (p.building && !p.siteSurface)).map(p => clipPoly(p.polygon)),
  ] : [];
  // (a polygon's box is worked out once: every lawn asks about every cutter)
  const boxOf = new WeakMap<ClipPolygon, readonly [number, number, number, number]>();
  const overlapsBbox = (a: ClipPolygon, b: ClipPolygon) => {
    const bounds = (polygon: ClipPolygon) => {
      let box = boxOf.get(polygon);
      if (!box) {
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const [x, y] of polygon[0] ?? []) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
        boxOf.set(polygon, box = [x0, y0, x1, y1]);
      }
      return box;
    };
    const [ax0, ay0, ax1, ay1] = bounds(a), [bx0, by0, bx1, by1] = bounds(b);
    return ax0 < bx1 && ax1 > bx0 && ay0 < by1 && ay1 > by0;
  };
  const courtPolygons = courtAt ? data.polygons.filter(p => !p.building && !p.structured && !p.hazard && !p.stormwaterRole && !p.mappedAlley && !p.ramp && !p.id?.startsWith('illustration:street-connection') &&
    COURT_PAVEMENT.has(p.kind ?? '') && (p.polygon[0]?.length ?? 0) >= 3) : [];
  const courtPieces = courtPolygons.map(p => clipPoly(p.polygon));
  // A parking field and its circulation are one paving surface. Keep the
  // original plan polygons for counting, stripes and access, not as slabs.
  const court = courtPieces.length ? polygonClipping.union(courtPieces[0]!, ...courtPieces.slice(1)) : [];
  const supportedCourt = (x: number,y: number) => court.some(p => pointInPolygon(x,y,p));
  const basins = new Map(waterHolds.filter(p => p.stormwaterRole === 'basin-footprint').map(p => {
    const shape = clipPoly(p.polygon);
    const clips = stormwaterClips.filter(clip => overlapsBbox(shape, clip));
    return [p, clips.length ? polygonClipping.difference(shape, ...clips) : [shape]] as const;
  }));
  // On the single mesh a basin's footprint is cut out of the ground in every look, so Review and the rendering cut one
  // mesh: the rendering lays the rain garden in it, Review the plan's own fill (below, in the paving loop). Cut only in
  // the rendering, Review drew it as paving and the second look built a mesh of its own (4701 Bowfield Dr).
  const meshBasins = depictStormwater || !meshed ? basins : new Map(data.polygons.filter(p => p.stormwaterRole === 'basin-footprint' && !p.hazard).map(p => {
    const shape = clipPoly(p.polygon);
    // (the rendering's clips: what `paved` holds there)
    const clips = [...data.polygons.filter(q => !q.building && !q.stormwaterRole && q.kind && SITE[q.kind] && q.kind !== 'greenspace' && (q.polygon[0]?.length ?? 0) >= 3).map(q => clipPoly(q.polygon)), ...data.polygons.filter(q => q.hazard || (q.building && !q.siteSurface)).map(q => clipPoly(q.polygon))]
      .filter(clip => overlapsBbox(shape, clip));
    return [p, clips.length ? polygonClipping.difference(shape, ...clips) : [shape]] as const;
  }));
  const bedCuts = [...basins.values()].flat();
  const openAroundBeds = (outline: ClipPolygon) => {
    const cuts = bedCuts.filter(cut => overlapsBbox(outline, cut));
    return cuts.length ? polygonClipping.difference(outline, ...cuts) : [outline];
  };
  const openAroundPavementAndBeds = (outline: ClipPolygon) => {
    const cuts = [...bedCuts, ...court].filter(cut => overlapsBbox(outline, cut));
    return cuts.length ? polygonClipping.difference(outline, ...cuts) : [outline];
  };
  // Every piece of paving the loop below draws as a solid standing on the ground, holes kept: a lawn is not drawn under
  // it. The list must hold nothing that is not drawn over the whole of its outline, or the ground has a hole there: a
  // hazard overlay, a basin, the street connection a court plan skips and a ramp (a frontage apron is drawn as bands
  // only, a garage ramp runs down under the ground) keep the lawn they had.
  const pavedCuts: ClipPolygon[] = data.polygons.filter(p => !p.building && !!SITE[p.kind ?? ''] && SITE[p.kind ?? '']!.surface !== 'grass'
    && !p.stormwaterRole && !p.hazard && !p.ramp && !(courtAt && p.id?.startsWith('illustration:street-connection'))
    && (p.polygon[0]?.length ?? 0) >= 3).map(p => clipPoly(p.polygon));
  // each yard has its own lawn (below), so the parcel's lawn is not drawn under it
  const lotCuts: ClipPolygon[] = data.lots.length && !opts.review && !opts.flatDisplayGround
    ? data.lots.filter(lot => lot.length >= 3).map(lot => clipPoly([lot])) : [];
  /** A geometry that was cut open as a polygon: put() does not cut it again. */
  const cutOpen = (g: THREE.BufferGeometry | null) => { if (g) g.userData.cutOpen = true; return g; };
  /** Lay a ground sheet with everything drawn over it taken out of its outline first. Where the polygons cannot be
   *  subtracted the sheet is laid `asBefore` (cut triangle by triangle in put()), and the fallback is counted. */
  const openSheet = (outline: ClipPolygon, cutters: ClipPolygon[], lay: (patch: ClipPolygon) => void, asBefore: () => void) => {
    let patches: ClipPolygon[];
    try {
      const over = cutters.filter(cut => overlapsBbox(outline, cut));
      patches = over.length ? polygonClipping.difference(outline, ...over) : [outline];
    } catch {
      groundStats.fallbacks++;
      asBefore();
      return;
    }
    for (const patch of patches) lay(patch);
  };
  const openTurf = (ring: number[][], z: number, color: RGBA) => {
    openSheet(clipPoly([ring]), [...bedCuts, ...court, ...pavedCuts, ...hardCuts, ...(owner === 'site' ? lotCuts : [])],
      patch => put('grass|flat', cutOpen(turfPatch(patch, z)), color),
      () => {
        if (!bedCuts.length && !court.length) { put('grass|flat', turfSheet(ring, z), color); return; }
        for (const patch of openAroundPavementAndBeds(clipPoly([ring]))) put('grass|flat', turfPatch(patch, z), color);
      });
  };
  const walkCrossings = real ? paved.filter(p => p.kind === 'driveway' || p.kind === 'drive').map(p => ({ ...p, clip: clipPoly(p.rings) })) : [];
  // Keep planting off pedestrian pavement too, but only vehicle pavement
  // can open a driveway crossing in street curbs and verge details.
  const drives = paved.filter(p => p.kind !== 'walk');
  const pavedAt = (x: number, y: number) => drives.some(p => contains(p, x, y));
  const homePavement = data.vehicleAccessBreak ? [] : paved.filter(p => p.kind === 'driveway' || p.mappedAlley);
  // the street surfaces laid between parcels, so no tree is planted on a road (owner, 11-27: trees in the middle of a road)
  const streetPavement: ClipPolygon[] = [];
  const mappedFrontageMasks: ClipPolygon[] = frontage?.inferredRoadMasks.map(r => [r]) ?? [];
  const inMappedFrontage = (x: number, y: number) => mappedFrontageMasks.some(q => pointInPolygon(x, y, q));
  const inInferredStreet = (x: number, y: number) => streetPavement.some(q => pointInPolygon(x, y, q));
  const onPavement = (x: number, y: number) => paved.some(p => contains(p, x, y)) || inInferredStreet(x, y);
  const reach = Math.max(1600, data.extent * 16);
  const satellite = opts.photoSurroundings ? null : opts.satelliteSurroundings ?? null;
  const photo = !!opts.photoSurroundings;
  const parcel = data.lawn[0]?.polygon;
  const onSite = (x: number, y: number) => !photo || (!!parcel && pointInPolygon(x, y, parcel));
  const groundZ = opts.flatDisplayGround ? 0 : GROUND.underlay;
  // Public streets. The record gives the neighbouring parcels, and often no street lines: a gap
  // between two parcels is right of way. A road-coloured strip is laid across each such gap, so
  // the streets read even where no line was sent. Open land beside a parcel is not a street: a
  // strip is laid only where another parcel faces the edge within a street's width.
  // When satellite ground is on, the photo already shows those streets: no asphalt strip.
  const streetColor = opts.review || opts.clayContext ? [176, 178, 180, 255] : [120, 120, 122, 255];
  const streetKey = opts.review || opts.clayContext ? 'plain|flat' : 'asphalt|flat';
  const inferredStreets: ClipPolygon[] = [];
  if (!opts.noContext && !satellite && !photo) {
    const parcelRings = [
      ...data.contextPolygons.filter(c => c.elevation < 1).map(c => c.polygon[0] ?? []),
      ...(data.lawn[0]?.polygon[0] ? [data.lawn[0].polygon[0]] : []),
    ];
    for (const surface of streetSurface(streetGaps(parcelRings), parcelRings)) {
      const poly = clipPoly(surface);
      const masks = mappedFrontageMasks.filter(mask => overlapsBbox(poly, mask));
      inferredStreets.push(...(masks.length ? polygonClipping.difference(poly, ...masks) : [poly]));
    }
  }
  // On the single mesh the curb of each street laid between parcels is a line of the mesh, as the plan's own curbs are:
  // its gutter a concrete finish of the street, its top and back cut out of the ground and closed by the curb's section
  // at the mesh's heights (ground mesh step 8). Laid over the ground instead, its gutter and back bent away from the
  // lawn between the points they were laid on and flickered against it: 46 sq ft at 4701 Bowfield Dr, 27 at 451 Ponder
  // Pl. The runs are worked out from the plan alone, the same in every look, so Review and the rendering cut one mesh.
  // (a stretch of the street's edge under the parcel's lawn or a neighbour's, which are drawn over it, is no edge of the
  // street as drawn: at 1023 21st Ave N a street laid between parcels runs under the parcel, and a curb along it stood
  // in the lawn, 70 in off the plan)
  // Off until the planner gets the mapped street lines (engine change B, docs/handoff/2026-12-11/engine/eng-street-lines):
  // a gap between parcels is not always a street (at 1011 21st Ave N it is a rail corridor on a 20 ft embankment), and a
  // curb along it makes it read as one. The streets themselves are clipped to a mapped right-of-way with that change.
  const gapCurbs = INFERRED_STREET_CURBS && meshed && inferredStreets.length ? inferredStreetCurbs(data, inferredStreets, frontage?.inferredRoadMasks ?? [],
    [...data.lawn.map(l => l.polygon), ...(opts.noContext ? [] : data.contextPolygons.filter(c => c.elevation < 1).map(c => c.polygon))]) : [];
  // The mapped public streets are the plan's ground too (ground mesh step 8): carriageway, walks and verges are regions of
  // the mesh at the plan's heights, and each carriageway's curb is a line of it, open where a drive, another street or
  // the plan's paving meets it, as a street's between parcels is. Laid as ribbons over the old ground on the frontage's
  // own road profile, road-5 at 1023 21st Ave N ran at 19.9% where the plan has 10.6%, 6.5 in over the plan.
  const meshRoads = meshed ? data.roads.flatMap((r, i) => r.path.length >= 2 ? [{ owner: `street:${r.id ?? i}`, path: r.path }] : []) : [];
  const roadCarriageways = meshRoads.flatMap(r => mappedRoadOutline(r.path, 'asphalt').map(polygon => ({ owner: r.owner, polygon })));
  const roadCurbs = roadCarriageways.length ? inferredStreetCurbs(data, roadCarriageways.map(c => c.polygon), frontage?.inferredRoadMasks ?? [],
    [...data.lawn.map(l => l.polygon), ...data.lots.map(l => [l])], inferredStreets, k => `${roadCarriageways[k]!.owner}:${k}`) : [];
  const streetCurbs = [...gapCurbs, ...roadCurbs];
  const plateColor: RGBA = real ? opts.flatDisplayGround ? LAWN : [118, 134, 94, 255] : [176, 186, 152, 255];
  const neighbourLawn: RGBA = real ? [126, 144, 98, 255] : [170, 184, 142, 255];
  const parcelLawn: RGBA = opts.review ? [214, 224, 170, 255] : LAWN;
  const lotLawn = (i: number): RGBA => { const t = 0.985 + ((i * 37) % 7) / 180; return referenceLawn ? REFERENCE_TURF : [LAWN[0] * t, LAWN[1] * t, LAWN[2] * t, 255]; };
  const COURT_ASPHALT: RGBA = [121, 118, 113, 255];
  /** The street asphalt a plan polygon is finished in, and its colour: the scene's own table. */
  const pavingFinish = (p: MassingData['polygons'][number], m: { surface: Surface; color: RGBA }, displayStreet = false) => {
    const finish = real && p.kind === 'street' && !p.mappedAlley && !displayStreet && m.surface === 'asphalt' ? 'fresh-asphalt' : m.surface;
    const color: RGBA = finish === 'fresh-asphalt' ? [99,96,93,255] : real && p.kind === 'street' && !p.mappedAlley && finish === 'asphalt' ? [105,102,99,255] : m.color;
    return { finish, color };
  };
  /** The plan polygons the single ground mesh draws: the paving loop below draws no solid for them. */
  let meshPolygons: ReadonlySet<MassingData['polygons'][number]> | null = null;
  if (meshed && grade) {
    // One mesh for all the ground, cut from the grading plan: the far ground, the streets between parcels, the
    // neighbours' lawns, the parcel's lawn and the yards, planted ground, walks, driveways, the court, drives and
    // streets. Each is a finish of one surface, so no point is drawn twice and no edge is left open between two of
    // them; the height everywhere is the plan's own (owner, 12-10: "the grading plane and the 3d model need ot match").
    // The test below mirrors the paving loop further down, which skips what is drawn here.
    const groundStart = performance.now();
    const open = { owner: 'ground', slot: real || bedCuts.length || court.length ? 'grass|ground' : 'plain|ground', color: plateColor };
    const plan: GroundPlan = {
      open,
      inferredStreets: inferredStreets.length ? { slot: streetKey, color: streetColor, polygons: inferredStreets } : null,
      neighbourLawn: opts.noContext ? null : neighbourLawn,
      parcelLawn,
      // (each yard is a region in every look, so Review and the rendering cut one mesh: in Review a yard is in the
      // parcel's lawn, as it was when Review drew no yards; cut only in the rendering, the second look built its own mesh)
      lotLawn: data.lots.length ? opts.review ? () => parcelLawn : lotLawn : null,
      polygon: p => {
        const m = real && opts.alleyPavers && p.mappedAlley ? ALLEY_PAVERS : SITE[p.kind ?? ''];
        if (!m) return null;
        // A hazard is the same region in every look, so one mesh serves them all. Where it is hatched (Review, Plan lines)
        // the region is drawn in the hatch on the parcel's lawn (an opaque hatch the colour the see-through hatch over the
        // lawn was: a copy of the mesh laid 3/8 in over it was 20,642 triangles at 2400 W Heiman St).
        if (p.hazard && (opts.review || opts.planLines)) {
          const as = p.hazard === 'wetland' ? { owner: `wetland:${p.id ?? p.hazard}`, grass: true }
            : { owner: `${p.kind === 'driveway' ? 'driveway' : 'pavement'}:${p.id ?? p.kind ?? 'other'}`, grass: m.surface === 'grass' };
          return { ...as, slot: 'site-hatch-ground|flat', color: hatchOnLawn(HAZARD_COLORS[p.hazard], parcelLawn) };
        }
        if (p.hazard === 'wetland') return { owner: `wetland:${p.id ?? p.hazard}`, slot: 'grass|flat', color: WETLAND_TURF, grass: true };
        if (meshBasins.has(p)) return null;
        if (depictStormwater && p.stormwaterRole) return basins.has(p) ? null : { owner: `stormwater:${p.id ?? p.label}:0`, slot: 'grass|flat', color: STORMWATER_TURF, grass: true };
        // (in Review, where water is not depicted, a pond or swale is the same region as in the rendering, in the plan's
        // own colour, so both looks cut one mesh: drawn as paving it outranked the walks and drives over it in Review only)
        if (p.stormwaterRole && p.stormwaterRole !== 'basin-footprint') {
          const { finish, color } = pavingFinish(p, m);
          return { owner: `stormwater:${p.id ?? p.label}:0`, slot: `${finish}|flat`, color, grass: true };
        }
        // a frontage apron is its bands (`aprons`, below); a street connection's ramp is the plan's paving like any other,
        // at the plan's heights (ground mesh step 8: laid as a ramp of its own it stood off the lawn round it and
        // flickered against it, 10 sq ft at 4701 Bowfield Dr). A court plan's street connection is not drawn.
        if ((p.ramp && frontage?.drives.some(d => d.id === p.id)) || (courtAt && p.id?.startsWith('illustration:street-connection'))) return null;
        const { finish, color } = pavingFinish(p, m);
        return { owner: `${p.kind === 'driveway' ? 'driveway' : 'pavement'}:${p.id ?? p.kind ?? 'other'}`, slot: `${finish}|flat`, color, grass: m.surface === 'grass' };
      },
      court: { slot: real ? 'fresh-asphalt|flat' : 'plain|flat', color: COURT_ASPHALT, outlines: court, pieces: new Set(courtPolygons) },
      walks: [...data.walks.entries()].flatMap(([index, w]) => skippedWalk(w) ? [] : [{ owner: `walk:${w.id ?? index}`, path: w.path, widthM: w.widthM, strip: w.strip }]),
      walk: { concrete: WALK, strip: LAWN },
      aprons: data.polygons.flatMap(p => {
        const d = p.ramp && !p.building && (p.polygon[0]?.length ?? 0) >= 3 ? frontage?.drives.find(q => q.id === p.id) : undefined;
        if (!d) return [];
        const owner = `${p.kind === 'driveway' ? 'driveway' : 'pavement'}:${p.id ?? p.kind ?? 'other'}`;
        try {
          return d.apronBands.flatMap(band => polygonClipping.intersection(clipPoly(p.polygon), [band]).filter(piece => (piece[0]?.length ?? 0) >= 4).map(piece => ({ owner, rings: piece })));
        } catch { return []; }
      }),
      apron: { slot: real ? 'fresh-asphalt|flat' : 'plain|flat', color: [121, 118, 113, 255] },
      cutOut: [
        // (a basin is a region of the mesh at the plan's own heights in every look: Review draws it in the plan's fill, the
        // rendering leaves its part out and lays the rain garden in its place. Laid over the cut in Review at 3.3 ft, the
        // fill was drawn up to 30 in off the ground round it at 4701 Bowfield Dr's pond, with 13,000 triangles at 2400 W
        // Heiman St)
        ...[...meshBasins].flatMap(([p, pieces]) => {
          // (the rendering draws it as the rain garden's planted bed, at the plan's heights: the garden's illustrated
          // banks and channel, laid over it 21 in deep at most, stood up to 41 in off the plan beside the walls in 4701
          // Bowfield Dr's pond. Its stones and plants stand on it.)
          const fill = depictStormwater ? { owner: `stormwater:${p.id ?? p.label}`, slot: 'mulch|flat', color: [135, 116, 103, 255] }
            : (() => { const m = SITE[p.kind ?? ''], f = m && pavingFinish(p, m); return f ? { owner: `pavement:${p.id ?? p.kind ?? 'other'}`, slot: `${f.finish}|flat`, color: f.color } : undefined; })();
          return pieces.filter(piece => piece[0]!.length >= 4).map(polygon => ({ owner: `stormwater:${p.id ?? p.label}`, polygon, fill }));
        }),
        ...hardCuts.map(polygon => ({ owner: cutOwner.get(polygon) ?? 'approach', polygon })),
      ],
      curbs: [...data.curbs.map(c => {
        const paving = courtPolygons.some(p => p.id === c.paving) ? court : data.polygons.filter(p => p.id === c.paving && !p.building).map(p => clipPoly(p.polygon));
        return { owner: `curb:${c.id}`, path: c.path, paving };
      }), ...streetCurbs],
      roads: meshRoads,
      road: { asphalt: { slot: 'asphalt|flat', color: [112, 110, 109, 255] }, walk: { slot: 'concrete|flat', color: WALK }, verge: { slot: 'grass|flat', color: [130, 148, 100, 255] } },
      curb: { slot: 'concrete|flat', color: CURB_CONCRETE },
      wall: { slot: 'concrete|solid', color: WALL_CONCRETE },
      plinth: { slot: 'concrete|solid', color: PLINTH_CONCRETE },
      padBends: true,
    };
    // One mesh for every look of the plan: the regions and the mesh are kept with the grade by what decides their shape,
    // and a second look (Review, then the rendering) takes them as they were cut, with its own finishes. A look that
    // would cut other regions (a hazard drawn differently, yards drawn one by one) has another key and cuts its own.
    const built = builtFromGrade(grade), key = `ground-mesh|${groundShapeKey(data, plan)}`;
    const kept = built.get(key) as { cut: GroundRegions; mesh: GroundMesh; open: GroundFinish } | undefined;
    const again = kept && refinish(kept.cut, plan);
    const reused = kept && again ? relook(kept.mesh, kept.cut.regions, kept.cut.lines, kept.open, again, open) : null;
    let cut: GroundRegions, mesh: GroundMesh;
    const ms: Record<string, number> = {};
    if (again && reused) {
      cut = again; mesh = reused;
      ms.key = performance.now() - groundStart;
      ms.reused = 1;
    } else {
      const regionsStart = performance.now();
      ms.key = regionsStart - groundStart;
      cut = groundRegions(data, grade, plan);
      ms.regions = performance.now() - regionsStart;
      // (off the property a cell is 52 ft where the plan lies within 6 in of it, and 26 ft at least elsewhere: the far
      // ground, at 26 ft, was 22,000 of 177,000 triangles at 2400 W Heiman St)
      // (the ground beside each of the plan's walls 8 in high or more is checked against the plan, as the grading audit
      // checks it, and a place where the plan steps off every line there is listed as the plan's)
      mesh = buildGroundMesh((x, y) => grade.terrain.heightAt(x, y), cut.regions, cut.lines, cut.window, { fine: cut.fine, open, rootCells: 16, minOutCells: 8,
        wallsToCheck: (grade.walls ?? []).filter(w => w.path.length >= 2 && w.topM - w.bottomM >= 0.2).map(w => w.path) });
      Object.assign(ms, mesh.stats.ms);
      built.delete(key);
      built.set(key, { cut, mesh, open });
      // (two shapes at most per grade: a third look of other regions pushes out the oldest)
      while (built.size > 2) built.delete(built.keys().next().value!);
    }
    groundMesh = { mesh, regions: cut.regions, lines: cut.lines, window: cut.window, fine: cut.fine };
    onMesh = { ...grade.terrain, heightAt: mesh.heightAt };
    meshPolygons = cut.drawn;
    const st = mesh.stats;
    const drawStart = performance.now();
    const hidden = new Set(plan.cutOut.flatMap(c => c.fill?.hidden ? [c.fill.owner] : []));
    for (const g of mesh.groups) {
      if (!g.index.length || hidden.has(g.owner)) continue;
      // (every other part of the model is kept unindexed, and parts of one material are merged. A second look of the
      // plan shares the mesh's arrays, so it shares their unindexed copy too and only paints its own colours on it)
      let arrays = unindexedGround.get(g.index);
      if (!arrays) {
        const indexed = new THREE.BufferGeometry();
        indexed.setAttribute('position', new THREE.BufferAttribute(g.position, 3));
        indexed.setAttribute('normal', new THREE.BufferAttribute(g.normal, 3));
        indexed.setAttribute('uv', new THREE.BufferAttribute(g.uv, 2));
        indexed.setIndex(new THREE.BufferAttribute(g.index, 1));
        const unindexed = indexed.toNonIndexed();
        indexed.dispose();
        arrays = { position: unindexed.getAttribute('position').array as Float32Array, normal: unindexed.getAttribute('normal').array as Float32Array, uv: unindexed.getAttribute('uv').array as Float32Array };
        unindexed.dispose();
        unindexedGround.set(g.index, arrays);
      }
      // (copied, not shared: a part may be moved in place once it is kept, for an export)
      const flat = new THREE.BufferGeometry();
      flat.setAttribute('position', new THREE.BufferAttribute(arrays.position.slice(), 3));
      flat.setAttribute('normal', new THREE.BufferAttribute(arrays.normal.slice(), 3));
      flat.setAttribute('uv', new THREE.BufferAttribute(arrays.uv.slice(), 2));
      owner = g.owner;
      keep(g.slot, paint(flat, linear(g.color)));
    }
    ms.draw = performance.now() - drawStart;
    ms.ground = performance.now() - groundStart;
    groundStats.mesh = { triangles: st.triangles, planReads: st.planReads, ...(st.readsBy ? { readsBy: st.readsBy } : {}), ...(st.wallChecks ? { wallChecks: st.wallChecks } : {}), cells: st.cells, openEdges: st.openEdges, unexplainedSteps: st.unexplainedSteps, unexplainedAt: st.unexplainedAt, steps: st.steps, ms };
    // past the mesh the survey is level: one plate runs on to the horizon from the mesh's border, at that level
    const [wx0, wx1, wy0, wy1] = mesh.window;
    const far: number[] = [];
    const quad = (x0: number, y0: number, x1: number, y1: number) => { if (x1 > x0 && y1 > y0) far.push(x1, y0, x1, y1, x0, y1, x1, y0, x0, y1, x0, y0); };
    quad(-reach, -reach, wx0, reach); quad(wx1, -reach, reach, reach); quad(wx0, -reach, wx1, wy0); quad(wx0, wy1, wx1, reach);
    owner = 'ground';
    // (nothing reaches it that is cut out of the ground: every stoop, apron, pool and walk lies inside the mesh)
    put(real || bedCuts.length || court.length ? 'grass|ground' : 'plain|ground', cutOpen(flatSheet(far, 0)), plateColor);
  } else if (!photo) {
    const color = plateColor;
    const whole = () => put(real ? 'grass|ground' : 'plain|ground', plane([[-reach, -reach, groundZ], [reach, -reach, groundZ], [reach, reach, groundZ], [-reach, reach, groundZ]]), color);
    // The plate still runs under the parcel's and the neighbours' lawns. Those are sheets with no sides, standing up to
    // 5.5 in over the plate: with the plate cut away under them, the gap at their edge would show nothing behind it.
    // What is taken out of it is what was cut from it before: basins, the court, stoops, aprons, pools and graded walks.
    // It is cut square by square (four lattice squares a side), because one sheet a few miles across with hundreds of
    // small holes triangulates into slivers that each cross the whole site, and every sliver is then cut along the lattice
    // again: 550,000 triangles at 2400 W Heiman against 136,000 for the plate with no holes.
    const openPlate = (key: string, cutters: ClipPolygon[], asBefore: () => void) => {
      const boxes = cutters.map(cut => {
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const [x, y] of cut[0] ?? []) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
        return { cut, x0, y0, x1, y1 };
      }).filter(b => b.x1 > b.x0 && b.y1 > b.y0);
      const side = lattice * 4;
      const down = (v: number) => Math.floor(v / side) * side, up = (v: number) => Math.ceil(v / side) * side;
      const X0 = down(Math.min(...boxes.map(b => b.x0))), X1 = up(Math.max(...boxes.map(b => b.x1)));
      const Y0 = down(Math.min(...boxes.map(b => b.y0))), Y1 = up(Math.max(...boxes.map(b => b.y1)));
      if (!boxes.length || X0 <= -reach || X1 >= reach || Y0 <= -reach || Y1 >= reach || ((X1 - X0) / side) * ((Y1 - Y0) / side) > 60_000) { asBefore(); return; }
      // two triangles on the lattice's own diagonal, so a whole square is laid as two triangles to a lattice square
      const quad = (into: number[], x0: number, y0: number, x1: number, y1: number) => into.push(x1, y0, x1, y1, x0, y1, x1, y0, x0, y1, x0, y0);
      const open: number[] = [], uncut: number[] = [];
      quad(open, -reach, -reach, X0, reach); quad(open, X1, -reach, reach, reach); quad(open, X0, -reach, X1, Y0); quad(open, X0, Y1, X1, reach);
      for (let x = X0; x < X1; x += side) for (let y = Y0; y < Y1; y += side) {
        const over = boxes.filter(b => b.x0 < x + side && b.x1 > x && b.y0 < y + side && b.y1 > y).map(b => b.cut);
        if (!over.length) { quad(open, x, y, x + side, y + side); continue; }
        try {
          for (const patch of polygonClipping.difference([[[x, y], [x + side, y], [x + side, y + side], [x, y + side], [x, y]]], ...over)) {
            const sheet = turfPatch(patch, 0);
            const at = sheet?.getAttribute('position'), index = sheet?.index;
            if (at && index) for (let i = 0; i < index.count; i++) open.push(at.getX(index.getX(i)), at.getY(index.getX(i)));
            sheet?.dispose();
          }
        } catch {
          // this square is laid whole and cut triangle by triangle in put(), as the whole plate was
          groundStats.fallbacks++;
          quad(uncut, x, y, x + side, y + side);
        }
      }
      put(key, cutOpen(flatSheet(open, groundZ)), color);
      put(key, flatSheet(uncut, groundZ), color);
    };
    if (bedCuts.length || court.length) {
      openPlate('grass|ground', [...bedCuts, ...court, ...hardCuts], () => {
        for (const patch of openAroundPavementAndBeds([[[-reach, -reach], [reach, -reach], [reach, reach], [-reach, reach], [-reach, -reach]]])) {
          put('grass|ground', turfPatch(patch, groundZ), color);
        }
      });
    } else if (hardCuts.length) openPlate(real ? 'grass|ground' : 'plain|ground', hardCuts, whole);
    else whole();
  }
  // the streets laid between parcels (worked out above): each a strip of its own, unless the single mesh has drawn them
  owner = 'streets';
  for (const part of inferredStreets) {
    if (!meshed) put(streetKey, flatRegion(part, GROUND.streetGap), streetColor);
    streetPavement.push(part);
  }
  const neighbours: Array<{ ring: number[][]; minX: number; minY: number; maxX: number; maxY: number }> = [];
  // every tree that stands in the model, as [x, y, crown radius]: a camera keeps them out of its line of sight
  const standing: Array<[number, number, number]> = data.trees
    .map(t => [t.position[0] ?? 0, t.position[1] ?? 0, t.radiusM ?? 2.8] as [number, number, number])
    // the site's own trees never stand on a drive, a parking area or a street
    .filter(([x, y]) => onSite(x, y) && !onPavement(x, y) && !onGradedWalk(x,y,.45));
  // how far from the middle of the site a neighbour is still drawn with its windows and roof
  const detailReach = Math.max(110, data.extent * 0.95);
  const FAR_WALLS: RGBA[] = [[206, 196, 176, 255], [186, 180, 170, 255], [150, 104, 88, 255], [198, 192, 184, 255], [164, 170, 172, 255], [214, 206, 188, 255]];
  if (!opts.noContext) {
    const streets: Array<[number, number]> = data.roads.flatMap(r => r.path.map(p => [p[0] ?? 0, p[1] ?? 0] as [number, number]));
    data.contextPolygons.forEach((c, n) => {
      const ring = c.polygon[0];
      if (!ring) return;
      owner = c.elevation < 1 ? 'context-parcels' : `context-building:${n}`;
      const flat = ring.map(p => [p[0] ?? 0, p[1] ?? 0]);
      // a neighbour's building stands at the lowest ground under it, so it never floats
      if (laid && c.elevation >= 1) seat.set(owner, Math.min(...flat.map(p => laid.heightAt(p[0] ?? 0, p[1] ?? 0))));
      // Satellite shows the real roofs and yards: skip illustrated neighbour massing and lawn plates.
      if (satellite || photo) {
        if (c.elevation >= 1) {
          let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
          flat.forEach(p => {
            minX = Math.min(minX, p[0] ?? 0); maxX = Math.max(maxX, p[0] ?? 0);
            minY = Math.min(minY, p[1] ?? 0); maxY = Math.max(maxY, p[1] ?? 0);
          });
          neighbours.push({ ring: flat, minX, minY, maxX, maxY });
        }
        return;
      }
      if (c.elevation < 1) {
        if (meshed) return;
        const color = neighbourLawn;
        const solid = (rings: number[][][]) => prism(rings.map(r => r.map(p => [p[0] ?? 0, p[1] ?? 0, 0])), GROUND.neighbourLawn);
        // the same solid as before; where a stoop, an apron or a graded walk reaches it, with that shape left out
        openSheet(clipPoly([flat]), hardCuts, patch => put('grass|flat', cutOpen(solid(patch)), color), () => put('grass|flat', solid([flat]), color));
        return;
      }
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, area = 0;
      flat.forEach((p, k) => {
        const q0 = flat[(k + 1) % flat.length] ?? p;
        area += (p[0] ?? 0) * (q0[1] ?? 0) - (q0[0] ?? 0) * (p[1] ?? 0);
        minX = Math.min(minX, p[0] ?? 0); maxX = Math.max(maxX, p[0] ?? 0); minY = Math.min(minY, p[1] ?? 0); maxY = Math.max(maxY, p[1] ?? 0);
      });
      neighbours.push({ ring: flat, minX, minY, maxX, maxY });
      if (!real) {
        put('plain|solid', prism([flat.map(p => [p[0] ?? 0, p[1] ?? 0, 0])], c.elevation), [238, 235, 228, 255]);
        return;
      }
      if (opts.markSite) {
        // existing buildings step back: only the scheme is in its materials
        put('plain|solid', prism([flat.map(p => [p[0] ?? 0, p[1] ?? 0, 0])], c.elevation), [226, 224, 218, 255]);
        return;
      }
      // The immediate neighbours establish scale and street context. Farther
      // away, a simpler footprint and roof keeps the model responsive.
      const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
      const reach = opts.light ? 68 : detailReach;
      if (Math.max(Math.abs(cx), Math.abs(cy)) > reach) {
        const wall = FAR_WALLS[hashId(`existing-${n}`) % FAR_WALLS.length] ?? [196, 190, 182, 255];
        put(`${wall[0] === 150 ? 'brick' : 'siding'}|solid`, prism([flat.map(p => [p[0] ?? 0, p[1] ?? 0, 0])], c.elevation), wall);
        put('shingle|solid', prism([flat.map(p => [p[0] ?? 0, p[1] ?? 0, c.elevation])], 0.4), [84, 82, 84, 255]);
        return;
      }
      // the public record gives a footprint and a story count. A small
      // four-cornered one is drawn as a house; anything else as a plain
      // building with a dark roof. How they look is illustration.
      const stories = Math.max(1, Math.round((c.elevation / METERS_PER_FOOT - 4) / 10));
      const a = Math.abs(area / 2);
      if (flat.length === 5 && a > 35 && a < 520) {
        const built = buildArchitecture(`existing-${n}`, 'Existing building', [flat], 'house', buildingHeight('house', Math.min(stories, 3)), streets, 2, NEIGHBOUR_STYLE);
        for (const sl of built.slabs) put(`${sl.surface ?? 'plain'}|solid`, prism(sl.polygon, sl.elevation), sl.color);
        for (const f of built.flats) put(`${f.surface ?? 'plain'}|sheet`, plane(f.polygon), f.color);
        for (const w of built.glass) put('glass|sheet', plane(w.polygon), w.color);
        return;
      }
      // a house the record draws with more corners keeps its footprint under a hipped roof; a larger
      // building is drawn plainly at its height, walls with windows under a parapet
      const large = a < 520 && stories <= 2
        ? buildArchitecture(`existing-${n}`, 'Existing building', [flat], 'existing', buildingHeight('house', stories))
        : buildArchitecture(`existing-${n}`, 'Existing building', [flat], 'other', buildingHeight('existing', stories), streets, 2.4, hashId(`existing-${n}`) % 3 === 0 ? 'modern' : NEIGHBOUR_STYLE);
      for (const sl of large.slabs) put(`${sl.surface ?? 'plain'}|solid`, prism(sl.polygon, sl.elevation), sl.color);
      for (const f of large.flats) put(`${f.surface ?? 'plain'}|sheet`, plane(f.polygon), f.color);
      for (const w of large.glass) put('glass|sheet', plane(w.polygon), w.color);
    });
  }
  const mappedRoadSegments = real ? data.roads.flatMap(({ path }, road) => path.slice(1).flatMap((b, i) => {
    const a = path[i]!;
    const x = a[0] ?? 0, y = a[1] ?? 0;
    const dx = (b[0] ?? 0) - x, dy = (b[1] ?? 0) - y, length2 = dx * dx + dy * dy;
    return length2 > 0.01 ? [{
      road, x, y, dx, dy, length2,
      minX: Math.min(x, x + dx) - 3.65, maxX: Math.max(x, x + dx) + 3.65,
      minY: Math.min(y, y + dy) - 3.65, maxY: Math.max(y, y + dy) + 3.65,
    }] : [];
  })) : [];
  const segmentDistance2 = (seg: typeof mappedRoadSegments[number], x: number, y: number): number => {
    const t = Math.max(0, Math.min(1, ((x - seg.x) * seg.dx + (y - seg.y) * seg.dy) / seg.length2));
    return (x - seg.x - t * seg.dx) ** 2 + (y - seg.y - t * seg.dy) ** 2;
  };
  const distanceToRoad = (x: number, y: number) => Math.sqrt(mappedRoadSegments.reduce((min, seg) => {
    if (x < seg.minX - 0.75 || x > seg.maxX + 0.75 || y < seg.minY - 0.75 || y > seg.maxY + 0.75) return min;
    return Math.min(min, segmentDistance2(seg, x, y));
  }, Infinity));
  let vergeBudget = opts.light ? 420 : 1450;
  let soilBudget = opts.light ? 650 : 2300;
  for (const [index, r] of data.roads.entries()) {
    const roadId = r.id ?? String(index);
    owner = `street:${roadId}`;
    // (on the single mesh a mapped street is regions and lines of the mesh: only the grass blades at its verge are laid)
    if (meshRoads.length) {
      if (real && vergeBudget > 0) {
        const crossing = (x: number, y: number) => pavedAt(x, y) || mappedRoadSegments.some(seg => seg.road !== index && !(x < seg.minX || x > seg.maxX || y < seg.minY || y > seg.maxY) && segmentDistance2(seg, x, y) < 3.65 ** 2);
        const blades = vergeFringe(r.path, crossing, vergeBudget);
        if (blades) {
          vergeBudget -= blades.getAttribute('position').count / 3;
          owner = `street:${roadId}:verge-fringe`;
          put('grass|fringe', blades, [121, 140, 89, 255]);
        }
      }
      continue;
    }
    put(real ? 'grass|flat' : 'concrete|flat', ribbon(r.path, 13.4, GROUND.roadVergeInner), real ? LAWN : WALK);
    put('grass|flat', ribbon(r.path, 10.6, GROUND.roadVergeOuter), [130, 148, 100, 255]);
    put('asphalt|flat', ribbon(r.path, 7.3, real ? 0.125 : 0.13), [112, 110, 109, 255]);
    const crossing = (x: number, y: number) => pavedAt(x, y) || mappedRoadSegments.some(seg => {
      if (seg.road === index || x < seg.minX || x > seg.maxX || y < seg.minY || y > seg.maxY) return false;
      return segmentDistance2(seg, x, y) < 3.65 ** 2;
    });
    const continueWalk = frontage?.roadIds.has(roadId)
      ? (x: number, y: number) => frontage.roadAt(roadId, x, y) != null && !!frontage.apronAt(x, y)
      : undefined;
    if (real || continueWalk) for (const part of streetDetails(r.path, crossing, continueWalk)) {
      owner = `street:${r.id ?? index}:${part.part}`;
      const key = part.part === 'asphalt' ? (real ? 'asphalt|flat' : 'plain|flat') : part.part === 'joint' ? 'plain|flat' : 'concrete|solid';
      put(key, part.geometry, part.color);
    }
    if (real && soilBudget > 1) {
      const soil = vergeSoil(r.path, crossing, soilBudget);
      if (soil) {
        soilBudget -= soil.getAttribute('position').count / 3;
        owner = `street:${r.id ?? index}:verge-soil`;
        put('soil|flat', soil, [139, 111, 82, 255]);
      }
    }
    if (real && vergeBudget > 0) {
      const blades = vergeFringe(r.path, crossing, vergeBudget);
      if (blades) {
        vergeBudget -= blades.getAttribute('position').count / 3;
        owner = `street:${r.id ?? index}:verge-fringe`;
        put('grass|fringe', blades, [121, 140, 89, 255]);
      }
    }
  }

  // curbs on the streets laid between parcels too (owner, 12-02: "The curbs should be on every road"): the same curb as
  // a mapped street, along every edge where the strip meets ground; open where it meets another street, a mapped road
  // or the plan's own pavement, so junctions and drives stay open
  if (groundMesh && streetCurbs.length) {
    // (the joins worked out over every curb line the mesh was cut on, so each line's ends are mitred as its strips were)
    const all = [...data.curbs.map(c => c.path), ...streetCurbs.map(c => c.path)], joins = curbJoins(all), m = groundMesh.mesh;
    streetCurbs.forEach((c, k) => {
      owner = c.owner;
      put('concrete|solid', curbOnGround(c.path, (x, y, ox, oy) => {
        const road = m.heightAt(x - ox * 0.02, y - oy * 0.02);
        return { road, top: road + CURB_HEIGHT_M, back: m.heightAt(x + ox * (CURB_BACK_M + 0.003), y + oy * (CURB_BACK_M + 0.003)) };
      // (read every 20 in as the plan's own curbs are, and built only at the stations the section needs: these run for
      // miles round the neighbouring blocks, 92,000 triangles at 2400 W Heiman St when built at every station)
      }, joins[data.curbs.length + k]), CURB_CONCRETE, true);
    });
  } else if (!groundMesh && real && streetPavement.length) {
    // (off the single mesh only: on it the curb is inferredStreetCurbs's, open wherever it left an edge open. Run on the
    // mesh where it found no stretch to keep, this one stood round every edge it had left open, on a court's own curbs
    // at a drive's mouth and in a lawn drawn over the street; its guard against the plan's curbs read the mesh's regions
    // and so did nothing off the mesh, and is gone with it)
    const paved = (x: number, y: number) => inMappedFrontage(x, y) || inInferredStreet(x, y) || pavedAt(x, y) || (mappedRoadSegments.length > 0 && distanceToRoad(x, y) < 3.65);
    streetPavement.forEach(([q], k) => {
      if (!q) return;
      if (q.length < 3) return;
      owner = `streets:gap-${k}:curb`;
      // the curb follows the road's edge, not every notch in the strip (owner, 12-04: "The curbs should be part of the
      // road and more fluid")
      // (on the single mesh its gutter stands 3/8 in higher, as paint does: the street's edge is no line of the mesh, and
      // where the ground under the gutter bends between two points it is laid on, the gutter sank to it and flickered
      // against the lawn, 27 sq ft at 451 Ponder Pl. Its edge drawn from the plan is ground mesh step 8.)
      put('concrete|solid', planCurb(smoothRing([...q, q[0]!].map(p => [p[0] ?? 0, p[1] ?? 0]), 0.6), paved, { road: meshed ? PAINT_OVER_GROUND_M : GROUND.streetGap, back: meshed ? 0 : GROUND.parcelLawn }), [206, 198, 183, 255]);
    });
  }

  // The selected parcel can be only one unit or the common-element
  // strip. Under the reference block, use its recorded full boundary for
  // a continuous turf bed. Otherwise the lot sheets float over the verge.
  if (referenceLawn && data.referenceLawnRing) {
    owner = 'reference-lawn-bed';
    openTurf(data.referenceLawnRing, parcelLawnZ, REFERENCE_TURF);
  }

  // the site
  owner = 'site';
  for (const l of data.lawn) {
    const ring = l.polygon[0];
    // in review the parcel is lighter than the land round it, so there is no doubt which one it is
    if (ring && !meshed && !opts.flatDisplayGround && !(referenceLawn && data.referenceLawnRing)) {
      openTurf(ring, parcelLawnZ, parcelLawn);
    }
    // the parcel line, on the ground: a pale band over a dark one, so it reads on grass and on pavement
    if (ring && opts.markSite) {
      const line = [...ring, ring[0] ?? []].map(p => [p[0] ?? 0, p[1] ?? 0]);
      const w = Math.max(0.9, Math.min(3, data.extent / 140));
      put('plain|flat', ribbon(line, w * 1.9, meshed ? PAINT_OVER_GROUND_M : 0.44), [40, 44, 48, 255]);
      put('plain|flat', ribbon(line, w, meshed ? PAINT_OVER_GROUND_M + 0.003 : 0.47), [252, 248, 236, 255]);
    }
  }
  // a subdivision's lots: each yard its own shade of lawn, and a board fence round the back of it.
  // Illustration: the plan draws a lot line, not a fence.
  const fences: Array<[[number, number], [number, number]]> = [];
  if (data.lots.length && !opts.review) {
    // A driveway alone does not establish which lot line is the street frontage.
    // Do not invent fences on drive-only schemes where they can block a modeled approach.
    const frontage = [...data.roads.map(r => r.path), ...data.polygons.flatMap(p => p.kind === 'street' ? p.polygon.slice(0, 1) : [])];
    const hasMappedStreet = frontage.length > 0;
    const pads = data.polygons.filter(p => p.building).map(p => (p.polygon[0] ?? []).map(q => [q[0] ?? 0, q[1] ?? 0] as [number, number]));
    const paved: Array<[number, number]> = data.polygons.filter(p => !p.building && SITE[p.kind ?? ''] && SITE[p.kind ?? '']?.surface !== 'grass').flatMap(p => (p.polygon[0] ?? []).map(q => [q[0] ?? 0, q[1] ?? 0] as [number, number]));
    const middle = (r: Array<[number, number]>): [number, number] => { const n = Math.max(1, r.length); return [r.reduce((a, q) => a + q[0], 0) / n, r.reduce((a, q) => a + q[1], 0) / n]; };
    const FENCE: RGBA = [156, 132, 104, 255];
    const fenceZ = meshed ? 0 : GROUND.parcelLawn;
    const built = new Set<string>();
    data.lots.forEach((lot, i) => {
      owner = `lot:${i + 1}`;
      const ring = lot.map(q => [q[0] ?? 0, q[1] ?? 0] as [number, number]);
      if (!opts.flatDisplayGround && !meshed) openTurf(ring, yardZ, lotLawn(i));
      const pad = pads.find(r => r.length >= 3 && pointInPolygon(middle(r)[0], middle(r)[1], [ring]));
      // A source-controlled reference may not replace the recorded frontage
      // with speculative lot fences. Keep the same rule in WebGL and GLB.
      if (data.referenceGrade || opts.decorativeFences === false || !hasMappedStreet || !pad || !paved.length) return;
      // the house faces the nearest pavement; the fence stands on the lot lines behind the middle of the house
      const c = middle(pad);
      let near: [number, number] | undefined, best = Infinity;
      // Use the length of the mapped street, not endpoints or an arbitrary paved surface.
      for (const path of frontage) for (let j = 1; j < path.length; j++) {
        const a = path[j - 1]!, b = path[j]!;
        const ax = a[0] ?? 0, ay = a[1] ?? 0, dx = (b[0] ?? 0) - ax, dy = (b[1] ?? 0) - ay;
        const len2 = dx * dx + dy * dy;
        if (!len2) continue;
        const t = Math.max(0, Math.min(1, ((c[0] - ax) * dx + (c[1] - ay) * dy) / len2));
        const px = ax + t * dx, py = ay + t * dy, d = (px - c[0]) ** 2 + (py - c[1]) ** 2;
        if (d < best) { best = d; near = [px, py]; }
      }
      if (!near || best < 0.01) return;
      const fl = Math.hypot(near[0] - c[0], near[1] - c[1]) || 1, fx = (near[0] - c[0]) / fl, fy = (near[1] - c[1]) / fl;
      for (let k = 0; k < ring.length - 1; k++) {
        const a = ring[k] as [number, number], b = ring[k + 1] as [number, number];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (len < 1) continue;
        const parts = Math.max(1, Math.round(len / 2.4)), nx = (-(b[1] - a[1]) / len) * 0.045, ny = ((b[0] - a[0]) / len) * 0.045;
        for (let j = 0; j < parts; j++) {
          const p0: [number, number] = [a[0] + ((b[0] - a[0]) * j) / parts, a[1] + ((b[1] - a[1]) * j) / parts];
          const p1: [number, number] = [a[0] + ((b[0] - a[0]) * (j + 1)) / parts, a[1] + ((b[1] - a[1]) * (j + 1)) / parts];
          const mx = (p0[0] + p1[0]) / 2, my = (p0[1] + p1[1]) / 2;
          if ((mx - c[0]) * fx + (my - c[1]) * fy > -1.5) continue;
          if (paved.some(q => (q[0] - mx) ** 2 + (q[1] - my) ** 2 < 9)) continue;
          const key = `${Math.round(mx * 2)},${Math.round(my * 2)}`;
          if (built.has(key)) continue;
          built.add(key);
          fences.push([p0, p1]);
          put('wood|solid', prism([[[p0[0] + nx, p0[1] + ny, fenceZ], [p1[0] + nx, p1[1] + ny, fenceZ], [p1[0] - nx, p1[1] - ny, fenceZ], [p0[0] - nx, p0[1] - ny, fenceZ]]], 1.75), FENCE);
        }
      }
    });
  }
  for (const walk of walks) {
    owner = `graded-walk:${walk.id}`;
    const xyz=walk.triangles.flatMap(t=>t.pts.flat());
    const mesh=new THREE.BufferGeometry();
    mesh.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
    mesh.setAttribute('uv',new THREE.Float32BufferAttribute(walk.triangles.flatMap(t=>t.pts.flatMap(p=>[p[0],p[1]])),2));
    mesh.computeVertexNormals();
    put('concrete|flat',mesh,WALK,true);
  }
  for (const [index, w] of data.walks.entries()) {
    if (skippedWalk(w)) continue;
    owner = `walk:${w.id ?? index}`;
    if (meshed) {
      // the walk itself is a finish of the mesh; its joints are painted on it
      if (!w.strip && real && w.widthM <= 4) {
        owner = `walk:${w.id ?? index}:joints`;
        put('plain|flat', walkScoring(w.path, w.widthM, PAINT_OVER_GROUND_M, pavedAt), [145, 136, 122, 255]);
      }
      continue;
    }
    // the walk around a building is laid level with its floor, not over the ground's lattice (owner, 12-03, 2700
    // Charlotte Ave: "We need to clean up the sidwalks so that they are flat"); terrain gradeMassingSite levels the
    // ground beside it to the same pad
    const pad = !w.strip && grade ? grade.pads.get(String(w.id ?? '').replace(/:\d+$/, '')) : undefined;
    if (pad != null) { seat.set(owner, pad); seat.set(`${owner}:joints`, pad); }
    put('concrete|flat', ribbon(w.path, w.widthM, GROUND.walkRibbon), WALK);
    if (w.strip) put('grass|flat', ribbon(w.path, w.widthM / 2, GROUND.walkStrip), LAWN);
    else if (real && w.widthM <= 4) {
      owner = `walk:${w.id ?? index}:joints`;
      put('plain|flat', walkScoring(w.path, w.widthM, GROUND.walkRibbon, pavedAt), [145, 136, 122, 255]);
    }
  }
  /** The top of a piece of paving above the ground it is laid on: its curb stands on the same height. */
  const pavingTop = (kind?: string) => fittedResidentialPaving && (kind === 'driveway' || kind === 'walk' || kind === 'street') ? housePavement
    : opts.flatDisplayGround ? 0.1 : slabTop;
  let gardenTurfBudget = opts.light ? 0 : 3200;
  if (!meshed) for (const [i, outline] of court.entries()) {
    owner = `court-pavement:${i}`;
    put(real ? 'fresh-asphalt|flat' : 'plain|flat', flatRegion(outline, 0), COURT_ASPHALT, false, undefined, false, courtAt);
  }
  const courtIds = new Set(courtPolygons.map(p => p.id));
  // an approved civil drawing (reference grade) and an export keep each piece as its own feature
  // (the single mesh draws each plan polygon as a finish of its own, so there is nothing to join)
  for (const p of data.referenceGrade || opts.keepParts || meshed ? data.polygons : joinedPavement(data.polygons)) {
    if (p.building) continue;
    if (courtPolygons.includes(p)) continue;
    const m = real && opts.alleyPavers && p.mappedAlley ? ALLEY_PAVERS : SITE[p.kind ?? ''];
    if (!m) continue;
    if (p.hazard && (opts.review || opts.planLines)) {
      owner = `hazard:${p.id ?? p.hazard}`;
      // (on the single mesh the hatch is the region's own finish)
      if (groundMesh) continue;
      put('site-hatch|flat', prism(p.polygon.map(r => r.map(q => [q[0] ?? 0, q[1] ?? 0, 0])), 0.41), HAZARD_COLORS[p.hazard]);
      continue;
    }
    if (p.hazard === 'wetland') {
      owner = `wetland:${p.id ?? p.hazard}`;
      if (!meshed) put('grass|flat', prism(p.polygon.map(r => r.map(q => [q[0] ?? 0, q[1] ?? 0, 0])), GROUND.greenspace), WETLAND_TURF);
      // (the plants root 4 in over the wetland's own ground, which on the single mesh is the plan's)
      put('plain|sheet', wetlandPlants(p.polygon, groundAt, owner, meshed ? 0.25 - GROUND.greenspace : undefined), [122, 129, 71, 255], true);
      continue;
    }
    if (depictStormwater && p.stormwaterRole) {
      const basin = basins.get(p);
      if (basin) {
        for (const [i, piece] of basin.entries()) {
          if (piece[0]!.length < 4) continue;
          const base = `stormwater:${p.id ?? p.label}:${i}`;
          // (the lots that reach the basin, by their boxes: read at every point of the basin's surface, all 120 lots of
          // 4701 Bowfield Dr were tested at each, 1/3 s a build)
          const px = piece[0]!.map(q => q[0]!), py = piece[0]!.map(q => q[1]!);
          const bx0 = Math.min(...px), bx1 = Math.max(...px), by0 = Math.min(...py), by1 = Math.max(...py);
          // (5 m round the basin: its banks and the stones' edges are read a little past its outline)
          const nearLots = data.lots.filter(r => {
            let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
            for (const q of r) { x0 = Math.min(x0, q[0]!); x1 = Math.max(x1, q[0]!); y0 = Math.min(y0, q[1]!); y1 = Math.max(y1, q[1]!); }
            return x0 <= bx1 + 5 && x1 >= bx0 - 5 && y0 <= by1 + 5 && y1 >= by0 - 5;
          });
          const shape = rainGardenProfile(piece, (x, y) => {
            const atLot = nearLots.some(r => pointInPolygon(x, y, [r]));
            return groundAt(x, y) + (atLot ? yardZ : meshed ? 0 : GROUND.greenspace);
          }, !!data.referenceGrade || !!groundMesh);
          // Tessellate before seating the surface, so the bank and channel
          // are actual shaped render geometry, not colors painted on a plane.
          const surface = (rings: ClipPolygon) => {
            const flat = turfPatch(rings, 0);
            if (!flat) return null;
            const detail = Math.max(.32, Math.sqrt((shape.upper - shape.lower) * shape.half * 2 / 1100));
            const mesh = drape(flat, { heightAt: () => 0, outside: () => 0, elevationFt: () => 0,
              zeroFt: 0, source: 'display only', samples: 0, rangeFt: [0, 0] }, detail);
            flat.dispose();
            const a = mesh.getAttribute('position');
            for (let j = 0; j < a.count; j++) a.setZ(j, shape.z(a.getX(j), a.getY(j)));
            mesh.computeVertexNormals();
            return mesh;
          };
          const planted = polygonClipping.intersection(piece, shape.mulchBand);
          const stone = shape.channelBands.flatMap(band => polygonClipping.intersection(piece, band));
          const turfBanks = polygonClipping.difference(piece, shape.mulchBand);
          // (on the single mesh the basin is the mesh's own, at the plan's heights: only the stones and plants are laid on it)
          if (!groundMesh) for (const turf of turfBanks) {
            owner = `${base}:bank`;
            put('grass|flat', surface(turf), LAWN, true);
          }
          // Only break the bed/lawn seam, not the whole lawn. Roots are
          // weighted to the actual displayed bank height; blades never cross
          // onto the bed, the walk or other non-turf surfaces.
          if (gardenTurfBudget > 0 && turfBanks.length) {
            owner = `${base}:turf-edge`;
            const edge = turfContact(planted, turfBanks, shape.z,
              (x, y) => paved.some(p => contains(p, x, y)), Math.min(1100, gardenTurfBudget));
            if (edge) gardenTurfBudget -= edge.getAttribute('position').count / 3;
            put('plain|fringe', edge, [104, 121, 76, 255], true);
          }
          const plantingBeds = planted.flatMap(bed => polygonClipping.difference(bed, ...stone));
          if (!groundMesh) for (const bed of plantingBeds) {
            owner = `${base}:media`;
            put('mulch|flat', surface(bed), [135, 116, 103, 255], true);
          }
          for (const channel of stone) {
            owner = `${base}:channel`;
            // (nor are the channel's stones: a stone 4 to 12 in across set at the plan beside a wall in the basin
            // overhung the wall's step, 63 in over the plan at 4701 Bowfield Dr's pond)
            if (groundMesh) continue;
            put('plain|flat', surface(channel), [114, 107, 91, 255], true);
            put('plain|solid', rainGardenStones(channel, shape.z, opts.light), [194, 184, 162, 255], true);
          }
          for (const [j, bed] of plantingBeds.entries()) {
            owner = `${base}:planting`;
            put('plain|sheet', biogardenPlanting(bed, shape.z, `${owner}:${j}`, opts.light, shape.curbside),
              [255, 255, 255, 255], true);
          }
        }
      } else if (!meshed) {
        const outline = clipPoly(p.polygon);
        const cuts = [...stormwaterClips, ...bedCuts].filter(clip => overlapsBbox(outline, clip));
        const pieces = cuts.length ? polygonClipping.difference(outline, ...cuts) : [outline];
        for (const [i, piece] of pieces.entries()) {
          owner = `stormwater:${p.id ?? p.label}:${i}`;
          put('grass|flat', turfPatch(piece, GROUND.greenspace), STORMWATER_TURF);
        }
      }
      continue;
    }
    owner = `${p.kind === 'driveway' ? 'driveway' : 'pavement'}:${p.id ?? p.kind ?? 'other'}`;
    // (Review on the single mesh: a basin is a region of the mesh, in the plan's fill)
    if (onMesh && !depictStormwater && meshBasins.has(p)) continue;
    // Catalog streets have no recorded grade. Keep the display sheet separate
    // from source-backed road sections and their curb and driveway joins.
    const displayStreet = opts.flatDisplayGround && p.kind === 'street' && p.polygon.length === 1;
    // (on the single mesh the paving is a finish of the ground; what is still laid here is paint and a street
    // connection's ramp, a skin 3/8 in over it)
    const top = meshed ? PAINT_OVER_GROUND_M : m.surface === 'grass' ? GROUND.greenspace : pavingTop(p.kind);
    // The grade offset under a reference walk is not a solid concrete edge.
    // Preserve the top, outline and shared drape. Separate the visible skin
    // from its illustrative compacted base so close views read at human scale.
    const walkSkin = real && data.referenceGrade && p.kind === 'walk' && m.surface === 'concrete' ? 0.065 : null;
    const gradedApron = p.ramp && frontage?.drives.find(d => d.id === p.id);
    if (gradedApron) {
      // (on the single mesh the bands are regions of it: groundRegions `aprons`)
      if (onMesh) continue;
      // One top surface per material, not a slab over the asphalt and the
      // walk. The bands flank the concrete and meet the road without a lip.
      for (const band of gradedApron.apronBands) {
        for (const patch of polygonClipping.intersection(clipPoly(p.polygon), [band])) {
          put(real ? 'fresh-asphalt|flat' : 'plain|flat', flatRegion(patch, 0), [121, 118, 113, 255], false, undefined, false, gradedApron.heightAt);
        }
      }
      continue;
    }
    if (courtAt && p.id?.startsWith('illustration:street-connection')) continue;
    const base = walkSkin != null ? top - walkSkin : 0;
    const footprint = (z: number) => p.polygon.map(r => r.map(q => [q[0] ?? 0, q[1] ?? 0, z]));
    if (base > 0) put('soil|flat', prism(footprint(0), base), [133, 121, 108, 255]);
    // At a crossing the continuous drive supplies the pavement, with the
    // sidewalk cut exactly to its edges. Never stack two coplanar ribbons.
    const crossing = p.kind === 'walk' && walkCrossings.length ? (() => {
      const outer = p.polygon[0];
      if (!outer?.length) return [];
      const xs = outer.map(q => q[0]!), ys = outer.map(q => q[1]!);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      return walkCrossings.filter(d => x0 < d.x1 && x1 > d.x0 && y0 < d.y1 && y1 > d.y0);
    })() : [];
    if (real && (data.referenceGrade || !opts.light) && p.kind === 'walk') {
      const originalOwner = owner;
      owner = `walk-joints:${p.id ?? p.label}`;
      const walk = clipPoly(p.polygon);
      const interruptions = paved.filter(d => d.kind !== 'walk' && d.kind !== 'parking-bay'
        && d.x0 < Math.max(...walk[0]!.map(q => q[0])) && d.x1 > Math.min(...walk[0]!.map(q => q[0]))
        && d.y0 < Math.max(...walk[0]!.map(q => q[1])) && d.y1 > Math.min(...walk[0]!.map(q => q[1])));
      // Cut finish lines at actual drive/road footprints, even where the
      // source sidewalk geometry overlaps a flat-access crossing.
      for (const line of polygonWalkJoints(walk)) {
        const pieces = interruptions.length ? polygonClipping.difference(line, ...interruptions.map(d => clipPoly(d.rings))) : [line];
        for (const piece of pieces) put('plain|flat', prism(piece.map(r => r.map(([x,y]) => [x,y,top + .0015])), .001),
          [160, 151, 137, 255], false, undefined, true);
      }
      owner = originalOwner;
    }
    if (meshPolygons?.has(p)) continue;
    if (crossing.length) {
      const pieces = polygonClipping.difference(clipPoly(p.polygon), ...crossing.map(d => d.clip));
      for (const piece of pieces) put(`${m.surface}|flat`, prism(piece.map(r => r.map(([x,y]) => [x,y,base])), top - base),
        m.color, false, undefined, true);
      continue;
    }
    if (bedCuts.length && m.surface === 'grass' && !p.hazard) {
      for (const patch of openAroundBeds(clipPoly(p.polygon))) put('grass|flat', turfPatch(patch, top), m.color);
      continue;
    }
    const surface = displayStreet ? turfSheet(p.polygon[0]!, fitSurfaceJoins ? housePavement : 0.045)
      : prism(footprint(base), top - base);
    // A source-graded drive and alley already share a surface. The
    // road-crown estimate is only for otherwise ungraded context streets.
    const joined = data.referenceGrade && p.kind === 'driveway' ? surface
      : real && p.kind === 'driveway' && mappedRoadSegments.length ? seatDriveApron(surface, distanceToRoad)
      : p.ramp ? rampApron(surface, p.ramp, top) : surface;
    const { finish, color: finishColor } = pavingFinish(p, m, displayStreet);
    const edged = joined && p.kind === 'street' && !p.mappedAlley && curbCuts.length ? cutGround(joined, curbCuts) : joined;
    if (edged !== joined) joined?.dispose();
    put(`${finish}|flat`, edged, finishColor, false, undefined, fitSurfaceJoins && p.kind === 'walk');
  }
  for (const run of referenceCurbs) {
    owner = `curb:${run.id}`;
    put('concrete|solid', civilCurbSection('ndot-st200', run.stations), [205, 197, 186, 255], true);
    owner = `curb-joints:${run.id}`;
    put('plain|sheet', civilCurbScoring('ndot-st200', run.stations), [166, 153, 140, 255], true);
    if (referenceLawn) {
      // Fill the shallow strip just behind this authored curb on the same
      // grade as the yards. Keep the turf below the reference sidewalk and
      // cut it at actual building and vehicle pavement outlines.
      const paths = paved.filter(p => p.kind === 'walk');
      const edge = [
        ...run.stations.map(({at,outward}) =>
          [at[0] + outward[0] * .756, at[1] + outward[1] * .756] as [number,number]),
        ...run.stations.map(({at,outward}) => {
          const sample = (d: number): [number,number] => [at[0] + outward[0] * d, at[1] + outward[1] * d];
          // Join into the first authored walk where one is visible from the
          // curb rather than ending the verge early at a fixed width.
          for (let d = .85; d <= 4.90; d += .12) if (paths.some(p => contains(p,...sample(d)))) return sample(d + .16);
          return sample(2.0);
        }).reverse(),
      ];
      const footprint: ClipPolygon = [[...edge, edge[0]!]];
      const [x0,y0,x1,y1] = [Math.min(...edge.map(p=>p[0])),Math.min(...edge.map(p=>p[1])),
        Math.max(...edge.map(p=>p[0])),Math.max(...edge.map(p=>p[1]))];
      const interruptions = paved.filter(p => p.x0 < x1 && p.x1 > x0 && p.y0 < y1 && p.y1 > y0);
      try {
        const pieces = interruptions.length ? polygonClipping.difference(footprint,...interruptions.map(p=>clipPoly(p.rings))) : [footprint];
        // Run the infill and front yards at exactly one turf level. Where
        // a source lot already supplies grass, omit the duplicate infill.
        // A grass-on-grass overlap used to show as a dark continuous seam.
        const lots = data.lots.filter(lot => lot.length >= 3 &&
          Math.max(...lot.map(p=>p[0]!)) > x0 && Math.min(...lot.map(p=>p[0]!)) < x1 &&
          Math.max(...lot.map(p=>p[1]!)) > y0 && Math.min(...lot.map(p=>p[1]!)) < y1
        ).map(lot => [lot.map(([x,y]) => [x!,y!] as [number,number])]);
        const patches = lots.length ? pieces.flatMap(piece => polygonClipping.difference(piece, ...lots)) : pieces;
        owner = `curb-verge:${run.id}`;
        for (const piece of patches) put('grass|flat', turfPatch(piece, yardZ), REFERENCE_TURF);
        owner = `curb-verge-blades:${run.id}`;
        put('plain|fringe', turfContact(interruptions.filter(p => p.kind === 'walk').map(p => p.rings),
          pieces, yardZ + .001, onPavement, opts.light ? 3500 : 9500), [92,115,55,255]);
      } catch { /* Do not add a display strip across malformed reference geometry. */ }
    }
  }
  // Curb and gutter on every curb line of the plan, in the Review look as in the rendering (owner, 12-10: "The streets
  // need to have curbs/gutters": Review, the look every parcel opens in, drew none). Each stands 6 in above the paving
  // it edges, laid over the ground exactly as that paving is: on the court's plane beside a parking court, else at the
  // height that street or drive is drawn at (a street beside catalogue homes is drawn lower than one that is not).
  // no orange access overlay in 3D (owner, 12-09, 1023 21st Ave N: "We don't need the orange or blue in the 3d view"):
  // the curbs themselves show the access; the 2D plan carries the access outline
  const curbedPaving = new Map(data.curbs.length ? data.polygons.flatMap(p => {
    const ring = p.building || !p.id ? [] : p.polygon[0] ?? [];
    if (ring.length < 3) return [];
    const xs = ring.map(q => q[0] ?? 0), ys = ring.map(q => q[1] ?? 0);
    return [[p.id!, { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }] as const];
  }) : []);
  const joins = groundMesh ? curbJoins(data.curbs.map(c => c.path)) : [];
  for (const [ci, c] of data.curbs.entries()) {
    owner = `curb:${c.id}`;
    if (groundMesh) {
      // On the single mesh the curb is built to the mesh's own heights at every station: the paving at its line, the
      // ground behind its back. It stands 6 in over the paving where the plan does not step there (a court, a townhome
      // drive: open question 2 for the owner, whether the plan should raise the ground behind), and where the plan does
      // step (a designed street's curb, 6 1/2 to 6 3/4 in in the plan) its top is the plan's top: the curb is that step.
      // A step more than 2 in past the curb's own is not a curb: the curb keeps 6 in and the ground beside stands above it.
      // (only a street's: the plan designs that curb's step. Beside a court or a drive the ground behind the line is
      // whatever the tie-in made it, and where it happened to stand 5 1/2 to 8 in over the paving the curb took that
      // height: 5.5 to 6.4 in over the paving at 468 Ponder Pl, where the plan asks 6 in)
      // (its top is set from the plan itself, read 3/4 in to each side of the line: the mesh holds the plan to 1/2 in
      // between its points, and a top set from the mesh's stood up to 0.2 in off the plan's own step at 4701 Bowfield
      // Dr's streets and 1/16 in over 6 in on 1023 21st Ave N's court. The face still starts from the mesh's paving and
      // the back runs down to the mesh's ground.)
      const m = groundMesh.mesh, designed = /street/.test(c.kind), P = grade!.terrain;
      put('concrete|solid', curbOnGround(c.path, (x, y, ox, oy) => {
        const road = m.heightAt(x - ox * 0.02, y - oy * 0.02), planRoad = P.heightAt(x - ox * 0.02, y - oy * 0.02), line = P.heightAt(x + ox * 0.02, y + oy * 0.02);
        // (the ground behind is read at the mesh's own edge there, 1/8 in past the curb's back: read 3/4 in past it,
        // on ground rising toward a driveway's mouth the back stopped short of the ground's edge and the sky showed
        // through between them, 4701 Bowfield Dr)
        const back = m.heightAt(x + ox * (CURB_BACK_M + 0.003), y + oy * (CURB_BACK_M + 0.003));
        return { road, top: curbTopOnMesh(planRoad, line, designed), back };
      }, joins[ci]), CURB_CONCRETE, true);
      continue;
    }
    // (on the single mesh every paving is drawn at the plan's height, so every curb is laid on the drawn top at its
    // paving's edge, as a court's curb is laid on the court's plane)
    const finish = meshed ? groundAt : courtIds.has(c.paving) ? courtAt : undefined;
    put('concrete|solid', curbAndGutter(c.path, { road: finish ? 0 : pavingTop(c.kind), back: parcelLawnZ }), [206, 198, 183, 255],
      false, undefined, false, finish, { box: curbedPaving.get(c.paving), seat: heightAt => curbSeat(c.path, heightAt) });
  }
  if (opts.flatDisplayGround && opts.displayStreetFinish && real) {
    owner = 'display:curb';
    for (const ring of opts.displayStreetFinish.curbs) put('concrete|solid', prism([ring], 0.116), [196, 191, 179, 255]);
    owner = 'display:walk-joints';
    for (const ring of opts.displayStreetFinish.joints) put('plain|flat', turfSheet(ring, 0.1015), [123, 119, 110, 255]);
  }
  // the parcel line (and a missing street connection) on the ground; no blue buildable envelope in 3D (owner, 12-09), the
  // 2D plan carries it
  if (opts.review || opts.planLines) for (const g of data.groundPaths) if (!g.envelope && (!g.parcelLine || opts.planLines)) put('plain|flat', ribbon(g.path, g.parcelLine ? g.widthM : Math.max(0.5, g.widthM * 1.1), meshed ? PAINT_OVER_GROUND_M : 0.42), g.color);
  owner = 'stripes';
  for (const s of data.stripes) {
    if (meshed) put('plain|flat', ribbon(s.path, 0.12, PAINT_OVER_GROUND_M), [244, 244, 240, 255]);
    else put('plain|flat', ribbon(s.path, 0.12, courtAt ? .008 : GROUND.stripe), [244, 244, 240, 255], false, undefined, false, courtAt);
  }

  // buildings: walls and roofs in their materials, glass apart
  const portfolioIds = new Set(data.portfolioExteriors?.map(p => p.id));
  const loadedPortfolio: THREE.Object3D[] = [];
  let releasePortfolio: (() => void) | undefined;
  const portfolioMeshFailures: string[] = [];
  const portfolioFallback = new Map<string, THREE.Mesh>();
  const portfolioSupport = new Map<string, THREE.Mesh>();
  /**
   * On the single ground mesh a garage apron or a front walk ends on the drawn top of the paving it meets, 2 in past its
   * end, as it ended on the drawn drive before (owner, 12-09, 2400 W Heiman: "The stoops and garage aprons need to meet
   * the driveway correctly"). The slab is cut out of the mesh, so its end read at the end itself is the plan under the
   * slab, and the plan can stand up to 2 in over the paving there (2622 W Heiman St's aprons): that is a step in the
   * plan, not in what is built, and the slab is not ground to show it. Where another slab lies past the end, or the end
   * is on lawn, the end keeps its own reading.
   */
  const meetsOnMesh = (approach: NonNullable<MassingData['slabs'][number]['approach']>): typeof approach => {
    if (!groundMesh || approach.privateLanding) return approach;
    const { start, end } = approach, length = Math.hypot(end[0] - start[0], end[1] - start[1]);
    if (length < 0.18) return approach;
    const x = end[0] + (end[0] - start[0]) / length * 0.05, y = end[1] + (end[1] - start[1]) / length * 0.05;
    const met = groundMesh.regions[groundMesh.mesh.finishAt(x, y)];
    if (!met?.paved || met.emit === false) return approach;
    return { ...approach, pavement: approach.pavement + groundMesh.mesh.heightAt(x, y) - groundMesh.mesh.heightAt(end[0], end[1]) };
  };
  const approachCounts = new Map<string, number>();
  for (const s of slabs) {
    owner = `building:${s.id}`;
    if (!s.approach) {
      if (s.homeFootprint) {
        const ring = s.polygon[0];
        if (ring?.length) {
          const key = portfolioIds.has(s.id) && !opts.keepParts ? `plain|flat|portfolio:${s.id}` : 'plain|flat';
          put(key, ribbon([...ring, ring[0]!], 0.14, 0.025), [188, 150, 81, 255], false, undefined, false,
            (x, y) => groundAt(x, y) + yardZ);
        }
        continue;
      }
      put(`${s.surface ?? 'plain'}|solid`, prism(s.polygon, s.elevation), s.color, false,
        s.surface === 'pool-water' ? s.polygon[0] : undefined);
      continue;
    }
    const count = (approachCounts.get(s.id) ?? 0) + 1;
    approachCounts.set(s.id, count);
    owner = `approach:${s.id}:${count}`;
    const detail = approachGeometry(owner, s.id, meshed ? meetsOnMesh(s.approach) : s.approach, grade?.pads.get(s.id) ?? 0, groundAt,
      (reliefHomes.has(s.id) || joinedWalks.has(s) || joinedAprons.has(s)) && real ? { lawnOffset: opts.flatDisplayGround ? 0 : yardZ } : undefined,
      joinedWalks.has(s) || joinedAprons.has(s) ? lattice : undefined, meshed ? 0 : undefined, meshed);
    if (!s.approach.privateLanding) approaches.push(detail.anchor);
    put('concrete|solid', detail.concrete, s.color, true);
    put('plain|flat', detail.joints, [114, 108, 97, 255], true);
  }
  for (const f of data.roofs) { owner = `building:${f.id}`; put(`${f.surface ?? 'plain'}|sheet`, plane(f.polygon), f.color); }
  for (const w of data.windows) {
    owner = `building:${w.id}`;
    put(w.residentialGlass ? 'residential-glazing|sheet' : w.photoGlass ? 'glazing-photo|sheet' : w.clear ? 'glazing|sheet' : 'glass|sheet', plane(w.polygon), w.color);
  }
  // Ground the visible face on the same surface as the surrounding lawn.
  // This is a render contact, not a structural or civil design.
  if (grade) {
    const contacts = new Set<string>();
    for (const sl of data.slabs as RenderSlab[]) {
      const ring = sl.polygon[0];
      const pad = grade.pads.get(String(sl.id));
      if (pad == null || !ring || ring.length < 3 || sl.homeFootprint || (ring[0]?.[2] ?? 0) > 0.05 || sl.elevation < 1.5 || sl.part === 'detail') continue;
      const key = JSON.stringify([sl.id, ring]);
      if (contacts.has(key)) continue;
      contacts.add(key);
      // (on the single mesh the footprint's ring is a line of the mesh: the ground is the mesh's top just outside it)
      const positions = groundMesh ? gradeContactTriangles(ring, pad, groundMesh.mesh.heightAt, 0.025)
        : gradeContactTriangles(ring, pad, (x, y) => groundAt(x, y) + yardZ);
      if (!positions.length) continue;
      owner = `plinth:${sl.id}`;
      const face = new THREE.BufferGeometry();
      face.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      face.computeVertexNormals();
      const uv = positions.flatMap((_, i) => i % 3 ? [] : [positions[i]! + positions[i + 1]!, positions[i + 2]!]);
      face.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      put('concrete|solid', face, [150, 148, 142, 255], true);
    }
    // Authored porch bases can extend beyond the plan's conditioned rings.
    // Close only the slope-induced void beneath their measured support faces.
    for (const at of data.portfolioExteriors ?? []) {
      const pad = grade.pads.get(at.id);
      if (pad == null || opts.keepParts) continue;
      owner = 'portfolio-grade-contact:' + at.id;
      put(`concrete|solid|portfolio-support:${at.id}`, portfolioGradeContact(at,pad,(x,y)=>groundAt(x,y) + (opts.flatDisplayGround ? 0 : yardZ)),
        [172,149,111,255],true);
    }
    // Retaining walls where gradeSite could not tie paved work to a pad at 3:1:
    // a concrete face from the lower finished grade to the higher, not a lawn ramp.
    // (on the single mesh each wall is a line of the mesh and its face is drawn there, from the ground on one side to
    // the ground on the other at every point, owned by the wall)
    for (let wi = 0; !opts.existingGround && !groundMesh && wi < (grade.walls?.length ?? 0); wi++) {
      const wall = grade.walls![wi]!;
      if (wall.path.length < 2 || wall.topM - wall.bottomM < 0.2) continue;
      owner = `retaining:${wi}`;
      put('concrete|solid', retainingWallFace(wall.path, wall.bottomM, wall.topM), [148, 146, 140, 255], true);
    }
  }
  const gardenOccupied = [...data.polygons.filter(p => p.building || !!p.hazard || (!!p.kind && SITE[p.kind]?.surface !== 'grass')).map(p => p.polygon),
    ...streetPavement];
  const entryBuildings = new Set(approaches.filter(a => a.kind === 'walk').map(a => a.building));
  const garden = real && !opts.review && entryBuildings.size ? layeredFrontGarden(
    approaches, entryBuildings, data.lots.length ? data.lots : data.parcelRing ? [data.parcelRing] : [],
    gardenOccupied,
    [...data.walks, ...data.roads.map(r => ({ path: r.path, widthM: 7.3 })),
      ...data.slabs.flatMap(s => s.approach ? [{ path: [s.approach.start, s.approach.end], widthM: s.approach.width }] : [])],
  ) : [];
  // Audit 99ebcc9 (The Lanes 4K doorstep: "a planting-bed edge that looks like a flat card"): the bed was a flat
  // decagon of plain brown floating above the lawn. It is now a low mound of photographed mulch (render kit `mulch`)
  // with an irregular edge that meets the lawn, rising a few centimetres to the shrub.
  for (const { spot: [x, y, radius], bearing, variant, kind } of garden) {
    if (!onSite(x,y)) continue;
    owner = plantId(x, y, 'entry-bed');
    const z = opts.flatDisplayGround ? groundZ : yardZ;
    // The recipe clears a circle of 2r + 14cm, including the bed's irregular outline.
    put('mulch|flat', mulchMound(x, y, radius * 1.76, variant, meshed && !opts.flatDisplayGround ? BED_RIM_OVER_MESH_M : z, bearing), [226, 214, 201, 255]);
    if (kind === 'perennial') {
      owner = plantId(x,y,'evergreen-grasses');
      for (const [i, color] of [[0,[103,111,61,255]], [1,[158,145,93,255]]] as const)
        put('plain|sheet', entryGrass(x,y,z+0.038,radius,variant,i), color);
    }
  }
  // foundation beds along the front of every placed home (authored plans and the Middle Tennessee studies alike)
  const homeIds = new Set([...(data.authoredHomes ?? []), ...(data.portfolioExteriors ?? []).map(e => e.id)]);
  const foundation = real && !opts.review && homeIds.size ? foundationBeds(
    data.polygons.filter(p => p.building && p.id && homeIds.has(p.id)).flatMap(p => {
      const walk = data.polygons.filter(q => q.kind === 'walk' && String(q.id ?? '').startsWith(`${p.id}-home-path`)).flatMap(q => q.polygon[0] ?? []);
      if (!walk.length || !p.polygon[0]) return [];
      const front: [number, number] = [walk.reduce((t, q) => t + (q[0] ?? 0), 0) / walk.length, walk.reduce((t, q) => t + (q[1] ?? 0), 0) / walk.length];
      const driveRing = data.polygons.filter(q => (q.kind === 'driveway' || q.kind === 'drive') && String(q.id ?? '').startsWith(`${p.id}-home-path`)).flatMap(q => q.polygon[0] ?? []);
      const drive: [number, number] | null = driveRing.length ? [driveRing.reduce((t, q) => t + (q[0] ?? 0), 0) / driveRing.length, driveRing.reduce((t, q) => t + (q[1] ?? 0), 0) / driveRing.length] : null;
      return [{ ring: p.polygon[0], front, drive }];
    }),
    (x, y) => !onSite(x, y) || gardenOccupied.some(poly => pointInPolygon(x, y, poly as never)),
  ) : { beds: [], shrubs: [], islands: [] };
  foundation.beds.forEach((bed, k) => {
    owner = `foundation-bed:${k}`;
    put('mulch|flat', flatRegion([bed], (opts.flatDisplayGround ? groundZ : yardZ) + 0.02), [226, 214, 201, 255]);
  });
  foundation.islands.forEach(([x, y, r], k) => {
    owner = `front-island:${k}`;
    // (on the single mesh a bed's rim stands 3/8 in over the lawn, as paint does: at the mound's own 1/5 in it lay within
    // 1/4 in of the lawn all round its edge and flickered against it, 22 sq ft at 2400 W Heiman St)
    put('mulch|flat', mulchMound(x, y, r, 7919 * (k + 1), opts.flatDisplayGround ? groundZ : meshed ? BED_RIM_OVER_MESH_M : yardZ), [226, 214, 201, 255]);
  });
  const plantedShrubs = [...data.shrubs, ...garden.filter(p => p.kind === 'shrub').map(p => p.spot), ...foundation.shrubs].filter(([x,y,r]) => onSite(x,y)&&!onGradedWalk(x,y,r*1.3));
  const foreground: ForegroundObstacle[] = opts.review ? [] : plantedShrubs.map(([x, y, r]) => [x, y, r * 1.7]);
  const parking = paved.filter(p => p.kind === 'parking' || p.kind === 'parking-bay' || p.kind === 'driveway');
  const supported = (x: number, y: number) => parking.some(p =>
    x >= p.x0 && x <= p.x1 && y >= p.y0 && y <= p.y1 && pointInPolygon(x, y, p.rings));
  // The same optional assets are used on both device tiers and in the exact scene pack.
  // No cars on a known disconnected site, curb crossings, or a footprint without paved support.
  const nearby = real && !opts.omitParkedCars && !data.vehicleAccessBreak ? foregroundVehicles(data.cars.flatMap((c, i) => {
    const spot = carSpot(c.polygon[0] ?? [], c.color, hashId(`${c.id}-${i}`));
    if (!spot || !onSite(spot.x, spot.y)) return [];
    const wheels = vehicleWheelPoints(spot);
    if (!wheels.every(([x, y]) => supported(x, y))) return [];
    // A lower driveway also has a lower parked-car seat. Keep the surveyed
    // pavement datum and non-driveway parking positions as authored.
    const onHouseDrive = fittedResidentialPaving && wheels.every(([x,y]) =>
      parking.some(p => p.kind === 'driveway' && contains(p, x, y)));
    const onCourt = courtAt && wheels.every(([x,y]) => supportedCourt(x,y));
    // (on the single mesh every car stands on the drawn top under its wheels)
    const fit = meshed ? seatVehicle({ ...spot, z: 0 }, groundAt)
      : seatVehicle(onCourt ? { ...spot, z: 0 } : onHouseDrive ? { ...spot, z: housePavement } : spot, onCourt ? courtAt : groundAt);
    return Math.max(Math.abs(fit.pitch), Math.abs(fit.roll)) <= 0.14 ? [fit] : [];
  }), 0, 0, opts.light ? 12 : 36) : [];

  lap(`${[...bins.values()].reduce((n, l) => n + l.length, 0)} parts made`);
  for (const [key, list] of bins) {
    const [kind, mode, layer] = key.split('|');
    const merged = mergeSafe(list);
    list.forEach(g => g.dispose());
    if (!merged) continue;
    const clearGlass = kind === 'glazing' || kind === 'glazing-photo' || kind === 'residential-glazing';
    let material = kind === 'glass' || clearGlass ? surfaces.glass(clearGlass, kind === 'glazing-photo', kind === 'residential-glazing') : kind === 'paint' ? surfaces.paint() : surfaces.get(kind as Surface);
    const see = kind === 'railing' || kind === 'glassrail';
    if ((mode === 'sheet' || mode === 'fringe') && !see) {
      const single = material as THREE.MeshStandardMaterial, both = material.clone() as THREE.MeshStandardMaterial;
      both.side = THREE.DoubleSide;
      both.onBeforeCompile = single.onBeforeCompile;
      both.customProgramCacheKey = single.customProgramCacheKey;
      material = both;
      // the two-sided copy takes the photographed surface when the one it was copied from does
      void Promise.all(surfaces.pending).then(() => {
        if (both.map === single.map) return;
        both.map = single.map; both.bumpMap = single.bumpMap; both.normalMap = single.normalMap;
        both.roughnessMap = single.roughnessMap; both.roughness = single.roughness;
        if (single.normalScale) both.normalScale = single.normalScale.clone();
        both.needsUpdate = true;
      });
    }
    const mesh = new THREE.Mesh(merged, material);
    mesh.castShadow = kind !== 'glassrail' && !clearGlass && (mode === 'solid' || mode === 'sheet');
    if (clearGlass || see) mesh.userData.noOcclusion = true;
    if (kind === 'glassrail') mesh.renderOrder = 2;
    // Paved walks draw after lawn sheets so any residual coplanar fight favors the sidewalk.
    if (kind === 'concrete' || kind === 'asphalt' || kind === 'fresh-asphalt' || kind === 'pavers') mesh.renderOrder = 1;
    mesh.receiveShadow = true;
    mesh.name = key;
    if (layer?.startsWith('portfolio:')) portfolioFallback.set(layer.slice(10), mesh);
    if (layer?.startsWith('portfolio-support:')) {
      mesh.visible = false;
      portfolioSupport.set(layer.slice('portfolio-support:'.length), mesh);
    }
    root.add(mesh);
  }

  // Real satellite under the scheme for the surrounding land. The photo is the
  // neighbour yards and roofs; the scheme's own lawn and pavement sit above it.
  if (satellite) {
    const { west, south, east, north } = satellite.bounds;
    const plate = bedCuts.length ? (() => {
      const patches = openAroundBeds([[[west, south], [east, south], [east, north], [west, north], [west, south]]]);
      const meshes = patches.flatMap(p => {
        const mesh = turfPatch(p, GROUND.neighbourLawn);
        if (!mesh) return [];
        const xy = mesh.getAttribute('position'), uv = mesh.getAttribute('uv');
        for (let j = 0; j < xy.count; j++) uv.setXY(j, (xy.getX(j) - west) / (east - west), (xy.getY(j) - south) / (north - south));
        return [mesh];
      });
      const merged = mergeSafe(meshes);
      meshes.forEach(m => m.dispose());
      return merged;
    })() : satellitePlate(satellite.bounds, GROUND.neighbourLawn);
    if (plate) {
      const geometry = laid ? drape(plate, laid, lattice) : plate;
      if (geometry !== plate) plate.dispose();
      const mat = new THREE.MeshStandardMaterial({
        map: satellite.texture,
        roughness: 0.92,
        metalness: 0,
        envMapIntensity: 0.15,
      });
      const mesh = new THREE.Mesh(geometry, mat);
      mesh.receiveShadow = true;
      mesh.name = 'satellite|ground';
      mesh.userData.satelliteGround = true;
      root.add(mesh);
    }
  }

  lap('parts merged');
  let disposed = false;
  const baseTrees = standing;
  const vegetation = () => {
    const group = new THREE.Group();
    group.name = 'vegetation';
    const owned = new Set<THREE.BufferGeometry | THREE.Material | THREE.Texture>();
    // planting: a few grown trees (ez-tree), each placed many times, turned and
    // sized to the canopy the scene gives it. If none can be grown, the lobed
    // crown stands in.
    const opacity = opts.canopyOpacity ?? 1;
    const kinds = opts.review ? [] : ['Ash Medium', 'Oak Medium', 'Ash Large', 'Oak Small', 'Ash Small'].map((p, i) => grow(p, 1200 + i * 37, opacity)).filter((t): t is TreeForm => !!t);
    const standing = baseTrees.slice();
    const plantBudget = opts.light ? 48 : opts.interactive && !opts.keepParts ? INTERACTIVE_TREES : Infinity;
    const bushes = opts.review ? [] : ['Bush 1', 'Bush 3', 'Bush 1'].map((p, i) => grow(p, 400 + i * 11, 1, true)).filter((t): t is TreeForm => !!t);
    for (const form of [...kinds, ...bushes]) {
      for (const asset of [form.wood, form.leaves, form.bark, form.leaf, form.leafDepth]) owned.add(asset);
    }
    // the leaves and bark are pictures that arrive after the trees are grown
    const treeWaits: Array<Promise<unknown>> = [...kinds, ...bushes].flatMap(t => [arrived((t.leaf as THREE.MeshStandardMaterial).map), arrived((t.bark as THREE.MeshStandardMaterial).map)]);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 0, 1);
    const place = (forms: TreeForm[], items: Array<{ x: number; y: number; r: number; tint?: readonly number[] }>, z: number, kind = 'tree') => {
      forms.forEach((form, k) => {
        const mine = items.filter(t => hashId(plantId(t.x, t.y, kind)) % forms.length === k);
        if (!mine.length) return;
        const wood = new THREE.InstancedMesh(form.wood, form.bark, mine.length);
        const leaves = new THREE.InstancedMesh(form.leaves, form.leaf, mine.length);
        mine.forEach((t, i) => {
          const id = plantId(t.x, t.y, kind), seed = hashId(id);
          const sc = (t.r / form.radius) * (0.92 + (seed % 17) / 100);
          q.setFromAxisAngle(up, ((seed % 3600) * Math.PI) / 1800);
          m4.compose(new THREE.Vector3(t.x, t.y, z), q, new THREE.Vector3(sc, sc, sc));
          if (opts.keepParts) {
            const matrix = m4.clone();
            matrix.elements[14] = z + groundAt(t.x, t.y);
            plants.push({ id, form, matrix });
          }
          wood.setMatrixAt(i, m4);
          leaves.setMatrixAt(i, m4);
          if (t.tint) leaves.setColorAt(i, linear(t.tint));
        });
        wood.castShadow = leaves.castShadow = true;
        wood.receiveShadow = leaves.receiveShadow = true;
        leaves.customDepthMaterial = form.leafDepth;
        wood.userData.standsOnGround = leaves.userData.standsOnGround = true;
        group.add(wood, leaves);
      });
    };
    // Trees as painted cards: portraits of the grown trees on crossed quads. The surroundings are
    // planted this way everywhere, and the site's own trees too on a device that draws on its processor.
    let sat: Array<{ form: TreeForm; picture: THREE.DataTexture }> | null = null;
    const sitters = () => (sat ??= kinds.flatMap(form => { const made = portrait(form); if (made) { treeWaits.push(made.painted); owned.add(made.picture); } return made ? [{ form, picture: made.picture }] : []; }));
    const TINTS: Array<readonly number[]> = [[229, 233, 213], [207, 224, 197], [222, 219, 187], [182, 207, 170], [212, 223, 194], [195, 212, 183], [175, 199, 162]];
    const distance = ([x, y]: [number, number, number]) => Math.hypot(x, y);
    const plant = (spots: Array<[number, number, number]>, name: string, shadows: boolean) => {
      const all = sitters();
      all.forEach(({ form, picture }, k) => {
        const mine = spots.filter((_, i) => i % all.length === k);
        if (!mine.length) return;
        const mesh = new THREE.InstancedMesh(cards(form), new THREE.MeshLambertMaterial({ map: picture, alphaTest: 0.5 }), mine.length);
        mine.forEach(([x, y, r], i) => {
          const sc = ((r * 1.25) / form.radius) * (0.9 + ((i * 37) % 21) / 100);
          q.setFromAxisAngle(up, (i * 2.399 + k) % (Math.PI * 2));
          mesh.setMatrixAt(i, m4.compose(new THREE.Vector3(x, y, 0.02), q, new THREE.Vector3(sc, sc, sc * (0.92 + ((i * 13) % 17) / 100))));
          mesh.setColorAt(i, linear((i * 31) % 100 < 2 ? [238, 205, 144] : TINTS[(i * 7) % TINTS.length] ?? TINTS[0]!));
        });
        mesh.castShadow = shadows;
        mesh.receiveShadow = false;
        if (shadows) mesh.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: picture, alphaTest: 0.5 });
        // a card is mostly air: the occlusion pass, which would read it as a wall, leaves it out
        owned.add(mesh.material as THREE.Material);
        if (mesh.customDepthMaterial) owned.add(mesh.customDepthMaterial);
        mesh.userData.noOcclusion = true;
        mesh.name = name;
        mesh.userData.standsOnGround = true;
        group.add(mesh);
      });
    };
    if (opts.review) {
      // no planting in review: nothing stands between the reader and the proposal
    } else if (kinds.length) {
      // Keep the proposal's nearest crowns volumetric at either quality.
      const GREENS: Array<readonly number[]> = [[255, 255, 255], [226, 242, 214], [246, 240, 212], [212, 234, 208], [238, 246, 224]];
      const ranked = standing.length > plantBudget && sitters().length ? [...standing].sort((a, b) => distance(a) - distance(b)) : standing;
      const detail = ranked === standing ? standing : ranked.slice(0, plantBudget);
      place(kinds, detail.map(([x, y, r], i) => ({ x, y, r: r * CROWN_DRAWN, tint: GREENS[(i * 7) % GREENS.length] ?? [255, 255, 255] })), 0.1);
      if (ranked !== standing) plant(ranked.slice(plantBudget).map(([x, y, r]) => [x, y, r * 1.12]), 'site-trees', true);
      if (bushes.length) {
        const shrubs = (opts.light || (opts.interactive && !opts.keepParts)) && plantedShrubs.length > 144 ? [...plantedShrubs].sort((a, b) => distance(a) - distance(b)).slice(0, 144) : plantedShrubs;
        place(bushes, shrubs.map(([x, y, r]) => ({ x, y, r: r * 1.7 })), opts.flatDisplayGround ? 0.06 : 0.25, 'shrub');
      }
    } else {
      const crownG = crown();
      const leavesM = surfaces.foliage(opacity) as THREE.MeshStandardMaterial;
      leavesM.vertexColors = true;
      const canopy = new THREE.InstancedMesh(crownG, leavesM, Math.max(1, standing.length));
      canopy.count = standing.length;
      standing.forEach(([x,y,r],i) => {
        const R = r * 0.84;
        q.setFromAxisAngle(up, (i * 2.399) % (Math.PI * 2));
        canopy.setMatrixAt(i, m4.compose(new THREE.Vector3(x,y,R * 1.7), q, new THREE.Vector3(R, R, R * 1.05)));
        canopy.setColorAt(i, linear([100, 140, 70]));
      });
      canopy.castShadow = true;
      canopy.userData.standsOnGround = true;
      group.add(canopy);
    }

    // the surroundings are wooded, as the neighbourhoods round a site are: light
    // crowns scattered between the existing buildings and out toward the haze.
    // Illustration: nothing in the record says where a tree stands. Off when satellite
    // ground is showing the real neighbourhood (the photo already has the trees).
    if (real && !opts.noContext && !satellite && !photo) {
      const site = data.lawn[0]?.polygon[0]?.map(p => [p[0] ?? 0, p[1] ?? 0]) ?? null;
      const half = data.extent / 2;
      const near = (x: number, y: number) => {
        for (const r of data.roads) {
          for (let k = 0; k < r.path.length - 1; k++) {
            const a = r.path[k], b = r.path[k + 1];
            if (!a || !b) continue;
            const ax = a[0] ?? 0, ay = a[1] ?? 0, dx = (b[0] ?? 0) - ax, dy = (b[1] ?? 0) - ay;
            const l2 = dx * dx + dy * dy;
            const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
            if (Math.hypot(x - (ax + t * dx), y - (ay + t * dy)) < 9) return true;
          }
        }
        return false;
      };
      let seed = 20261112;
      const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
      // trees stand in groves with clearings between them, not on a grid: the chance of one rises and falls over the ground
      const lattice = (i: number, j: number) => { const h = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return h - Math.floor(h); };
      const grove = (x: number, y: number) => {
        const u = x / 85, v = y / 85, i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
        const su = fu * fu * (3 - 2 * fu), sv = fv * fv * (3 - 2 * fv);
        return (lattice(i, j) * (1 - su) + lattice(i + 1, j) * su) * (1 - sv) + (lattice(i, j + 1) * (1 - su) + lattice(i + 1, j + 1) * su) * sv;
      };
      const scatter = (inner: number, outer: number, wanted: number, keep: number, limit: number) => {
        // no closer together than wanted, and no more of them than the limit: the whole ring is planted
        const step = Math.max(wanted, Math.sqrt(((2 * outer) ** 2 - (2 * inner) ** 2) * keep / limit));
        const spots: Array<[number, number, number]> = [];
        for (let x = -outer; x <= outer; x += step) {
          for (let y = -outer; y <= outer; y += step) {
            const px = x + (rnd() - 0.5) * step * 1.3, py = y + (rnd() - 0.5) * step * 1.3, size = 2.6 + rnd() * rnd() * 7.2;
            const d = Math.max(Math.abs(px), Math.abs(py));
            if (rnd() > keep * (0.3 + 1.4 * grove(px, py)) || d < inner || d > outer) continue;
            if (site && pointInPolygon(px, py, [site])) continue;
            if (onPavement(px, py)) continue;
            if (neighbours.some(b => px > b.minX - 3 && px < b.maxX + 3 && py > b.minY - 3 && py < b.maxY + 3)) continue;
            // no tree on a mapped road, near the site or far out toward the haze
            if (near(px, py)) continue;
            spots.push([px, py, size]);
          }
        }
        return spots;
      };
      const TONES: RGBA[] = [[92, 122, 70, 255], [104, 132, 76, 255], [84, 112, 66, 255], [112, 134, 80, 255], [96, 120, 78, 255], [78, 106, 64, 255]];
      const TURNED: RGBA[] = [[150, 126, 70, 255], [136, 104, 66, 255], [156, 140, 78, 255]];
      const mm = new THREE.Matrix4(), qq = new THREE.Quaternion(), ee = new THREE.Euler();
      // a canopy seen from the air: a few lumpy lobes, lit as round forms, dark underneath, leaf-dappled
      const canopy = (lobes: Array<[number, number, number, number]>, detail: number): THREE.BufferGeometry => {
        const parts = lobes.map(([x, y, z, r], k) => {
          const g = new THREE.IcosahedronGeometry(r, detail);
          const p = g.getAttribute('position') as THREE.BufferAttribute;
          // Three gives unsubdivided faces flat normals. Keep the round shading of the
          // original sphere before the noise and offsets change the crown's outline.
          if (detail === 0) {
            g.setAttribute('normal', p.clone());
            g.normalizeNormals();
          }
          for (let i = 0; i < p.count; i++) {
            const vx = p.getX(i), vy = p.getY(i), vz = p.getZ(i);
            const f = 1 + 0.16 * Math.sin(vx * 7.1 + k * 1.7) * Math.cos(vy * 6.3 + k) + 0.1 * Math.sin(vz * 9.7 + k * 2.3);
            p.setXYZ(i, vx * f + x, vy * f + y, vz * f * 0.82 + z);
          }
          return g;
        });
        const g = parts.length === 1 ? (parts[0] as THREE.BufferGeometry) : (mergeSafe(parts) as THREE.BufferGeometry);
        if (parts.length > 1) parts.forEach(q0 => q0.dispose());
        const p = g.getAttribute('position') as THREE.BufferAttribute;
        const c = new Float32Array(p.count * 3);
        for (let i = 0; i < p.count; i++) {
          const t = Math.max(0, Math.min(1, (p.getZ(i) + 0.85) / 1.8));
          const v = 0.4 + 0.6 * t * t;
          c[i * 3] = v; c[i * 3 + 1] = v; c[i * 3 + 2] = v;
        }
        g.setAttribute('color', new THREE.BufferAttribute(c, 3));
        return g;
      };
      const stand = (spots: Array<[number, number, number]>, geometry: THREE.BufferGeometry, name: string, shadows: boolean) => {
        if (!spots.length) return;
        const upright = opts.interactive && !opts.keepParts ? addContextStem(geometry, name === 'surrounding-trees') : null;
        const wood = new THREE.InstancedMesh(geometry, surfaces.canopy(), spots.length);
        spots.forEach(([x, y, r], i) => {
          ee.set(((i * 13) % 9 - 4) * 0.02, ((i * 7) % 9 - 4) * 0.02, (i * 1.9) % (Math.PI * 2));
          qq.setFromEuler(ee);
          const w = r * (1.15 + ((i * 29) % 11) / 40);
          mm.compose(new THREE.Vector3(x, y, r * 0.78), qq, new THREE.Vector3(w, w, r * (0.95 + ((i * 17) % 7) / 30)));
          upright?.(mm, w, ee.z);
          wood.setMatrixAt(i, mm);
          // most are green; a few have turned
          wood.setColorAt(i, linear((i * 31) % 100 < 2 ? TURNED[i % TURNED.length] ?? [150, 126, 70] : TONES[(i * 7) % TONES.length] ?? [92, 122, 70]));
        });
        wood.castShadow = shadows;
        wood.receiveShadow = false;
        wood.name = name;
        wood.userData.standsOnGround = true;
        group.add(wood);
      };
      // the surrounding trees are portraits of the site's own, on crossed cards; where a portrait
      // cannot be painted (no leaf picture), lumpy crowns stand in
      const nearby = scatter(0, half * 4, 12, 0.62, 2200);
      standing.push(...nearby);
      const beyond = scatter(half * 4, half * 13, 22, 0.7, opts.light ? 5000 : 11000);
      if (sitters().length) {
        const detailRadius = Math.min(135, Math.max(65, half * 2));
        const foreground = nearby.filter(p => distance(p) < detailRadius)
          .sort((a, b) => distance(a) - distance(b)).slice(0, opts.light ? 28 : 56);
        const nearSet = new Set(foreground);
        place(kinds, foreground.map(([x, y, r]) => ({ x, y, r, tint: [221, 230, 205] })), 0.02);
        plant(nearby.filter(p => !nearSet.has(p)), 'surrounding-trees', true);
        plant(beyond, 'far-trees', false);
      } else {
        // The viewer paints these placeholders before the tree portraits load.
        const detail = opts.interactive && !opts.keepParts ? 0 : 1;
        stand(nearby.filter((_, i) => i % 2 === 0), canopy([[0, 0, 0, 1], [0.58, 0.2, 0.06, 0.68], [-0.46, 0.36, -0.04, 0.64], [0.05, -0.55, 0.1, 0.6]], detail), 'surrounding-trees', true);
        stand(beyond.filter((_, i) => i % 2 === 0), canopy([[0, 0, 0, 1]], detail), 'far-trees', false);
      }
    }


    if (laid) {
      const matrix = new THREE.Matrix4();
      for (const object of group.children) {
        const mesh = object as THREE.InstancedMesh;
        if (!mesh.isInstancedMesh || !mesh.userData.standsOnGround) continue;
        for (let i = 0; i < mesh.count; i++) {
          mesh.getMatrixAt(i, matrix);
          matrix.elements[14] = matrix.elements[14]! + groundAt(matrix.elements[12]!, matrix.elements[13]!);
          mesh.setMatrixAt(i, matrix);
        }
        mesh.instanceMatrix.needsUpdate = true;
        mesh.computeBoundingSphere();
      }
    }
    return {
      group, standing, ready: Promise.all(treeWaits), detailed: kinds.length > 0,
      dispose() {
        for (const object of group.children) {
          const mesh = object as THREE.InstancedMesh;
          mesh.dispose();
          owned.add(mesh.geometry);
        }
        for (const asset of owned) asset.dispose();
        group.clear();
      },
    };
  };
  let whereTrees = vegetation();
  root.add(whereTrees.group);
  const waits: Array<Promise<unknown>> = [whereTrees.ready];
  const portfolio = data.portfolioExteriors ?? [];
  const portfolioReady = portfolio.length && !opts.keepParts ? import('./portfolioExteriorMesh').then(async mesh => {
    releasePortfolio = () => mesh.disposePortfolioMeshes(loadedPortfolio);
    const bySlug = new Map<string, typeof portfolio>();
    for (const at of portfolio) {
      const key = at.slug + ':v' + (at.revision ?? '1');
      bySlug.set(key, [...(bySlug.get(key) ?? []), at]);
    }
    await Promise.all([...bySlug.values()].map(async (placements) => {
      try {
        const source = await mesh.loadPortfolioMesh(placements[0]!.slug, placements[0]!.revision);
        if (disposed) { mesh.disposePortfolioMeshes([source]); return; }
        loadedPortfolio.push(source);
        // One instanced mesh a material for all the homes of this model, not a copy of the model file a home (3D audit,
        // 12-10: 16,623 draws for 38 homes). The merged pieces share the file's materials and textures.
        const homes = mesh.instancePortfolioMesh(mesh.mergePortfolioMesh(source),
          placements.map(at => mesh.portfolioPlacementMatrix(at, grade?.pads.get(at.id) ?? 0)));
        homes.userData.portfolioMesh = true;
        homes.userData.placements = placements.map(at => at.id);
        loadedPortfolio.push(homes);
        root.add(homes);
        for (const at of placements) {
          const fallback = portfolioFallback.get(at.id);
          if (fallback) fallback.visible = false;
          const support = portfolioSupport.get(at.id);
          if (support) support.visible = true;
        }
      } catch (err) {
        portfolioMeshFailures.push(...placements.map(at => at.id));
        console.warn('[render] Exterior mesh unavailable; showing only its pad.', placements[0]?.slug, placements[0]?.revision, err);
      }
    }));
    if (!disposed) root.updateMatrixWorld(true);
  }).catch(() => { portfolioMeshFailures.push(...portfolio.map(at => at.id)); }) : Promise.resolve();
  waits.push(portfolioReady);

  if (nearby.length) waits.push(import('./vehicles').then(({ parkedVehicles }) => parkedVehicles(nearby)).then(group => {
    if (disposed) {
      group.children.forEach(child => (child as THREE.InstancedMesh).geometry.dispose());
      return;
    }
    if (!group.children.length) return;
    root.add(group);
    for (const car of nearby) {
      // Only placed vehicles are foreground obstacles (not omitted/crowded slots).
      if (group.userData.occupancy?.has(car.seed)) foreground.push([car.x, car.y, Math.hypot(car.length, car.width) / 2]);
    }
    root.updateMatrixWorld(true);
  }).catch(err => { console.warn('[render] decorative vehicles omitted.', err); }));
  lap('trees planted');
  // what a camera centres on: the parcel, or the plan where no parcel is known
  const outline = (data.lawn[0]?.polygon[0] ?? []).map(p => [p[0] ?? 0, p[1] ?? 0] as [number, number]);
  const held = outline.length >= 3 ? outline : [[-data.extent / 2, -data.extent / 2], [data.extent / 2, data.extent / 2]] as Array<[number, number]>;
  const fx = (Math.min(...held.map(p => p[0])) + Math.max(...held.map(p => p[0]))) / 2, fy = (Math.min(...held.map(p => p[1])) + Math.max(...held.map(p => p[1]))) / 2;
  const focus = { x: fx, y: fy, radius: Math.max(15, ...held.map(p => Math.hypot(p[0] - fx, p[1] - fy))) };
  // what a picture of the scheme centres on (scene/builtFocus): the buildings or their densest group on a large parcel
  const byBuilding = new Map<string, Array<[number, number]>>();
  const tops = new Map<string, number>();
  const roofs = new Map<string, number>();
  for (const sl of data.slabs as RenderSlab[]) {
    const top = (sl.polygon[0]?.[0]?.[2] ?? 0) + sl.elevation;
    roofs.set(sl.id, Math.max(roofs.get(sl.id) ?? 0, top));
    if (sl.part === 'detail') continue;
    const list = byBuilding.get(sl.id) ?? [];
    for (const p of sl.polygon[0] ?? []) list.push([p[0] ?? 0, p[1] ?? 0]);
    byBuilding.set(sl.id, list);
    tops.set(sl.id, Math.max(tops.get(sl.id) ?? 0, top));
  }
  for (const roof of data.roofs) {
    const top = Math.max(...roof.polygon.map(p => p[2] ?? 0));
    roofs.set(roof.id, Math.max(roofs.get(roof.id) ?? 0, top));
  }
  const siteSurfaces = new Set(data.polygons.filter(p => p.siteSurface).map(p => p.id));
  const detached = new Set(data.polygons.filter(p => p.detached).map(p => p.id));
  const arrivals = new Map(approaches.filter(a => a.kind === 'walk' && a.facing).map(a => [a.building, a.facing]));
  // Audit 99ebcc9 (1710 Meharry Blvd): the street camera measured "the nearest street" to the site's own parking
  // aisle and stood in the lot. A street camera stands on a public street: the mapped streets and the plan's own
  // streets. The site's drives and aisles count only where no street is mapped at all.
  const publicStreets = data.roads.map(r => r.path);
  const siteDrives = data.polygons.flatMap(p => p.kind && ['street', 'drive', 'circulation', 'parking-aisle'].includes(p.kind) ? p.polygon.slice(0, 1) : []);
  // the side a building presents to its street: a detached house's front walk; any other building, the direction
  // to the nearest public street within 90 m (an apartment bar on its frontage, a townhome row on its street)
  const toStreet = (pts: Array<[number, number]>, streets = publicStreets): [number, number] | null => {
    if (!streets.length || pts.length < 3) return null;
    const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length, cy = pts.reduce((a, p) => a + p[1], 0) / pts.length;
    let best = Infinity, at: [number, number] | null = null;
    for (const path of streets) for (let i = 0; i + 1 < path.length; i++) {
      const ax = path[i]![0] ?? 0, ay = path[i]![1] ?? 0, dx = (path[i + 1]![0] ?? 0) - ax, dy = (path[i + 1]![1] ?? 0) - ay;
      const t = Math.max(0, Math.min(1, ((cx - ax) * dx + (cy - ay) * dy) / (dx * dx + dy * dy || 1)));
      const qx = ax + dx * t, qy = ay + dy * t, d = Math.hypot(cx - qx, cy - qy);
      if (d < best) { best = d; at = [qx, qy]; }
    }
    if (!at || best > 90 || best < 1e-6) return null;
    return [(at[0] - cx) / best, (at[1] - cy) / best];
  };
  // no public street mapped within 90 m of any building (the record's streets stop short of the site): the camera
  // stands on the site's own drive, and its receipt says so (roadKind)
  const subjectHulls = [...byBuilding.entries()].flatMap(([id, pts]) => siteSurfaces.has(id) ? [] : [convexHull(pts)]);
  const streetRoads = publicStreets.filter(path => subjectHulls.some(hull => toStreet(hull, [path]) != null));
  const roadKind: 'street' | 'drive' = !streetRoads.length && siteDrives.length ? 'drive' : 'street';
  const cameraRoads = roadKind === 'drive' ? siteDrives : streetRoads;
  const ground = {
    roadKind,
    subjects: [...byBuilding.entries()].map(([id, pts]) => {
      const hull = convexHull(pts);
      const facing = detached.has(id) ? arrivals.get(id) : siteSurfaces.has(id) ? undefined : toStreet(hull) ?? undefined;
      return {
        id: String(id), points: hull, height: tops.get(id) ?? 3,
        ...(siteSurfaces.has(id) ? { siteSurface: true } : {}),
        roofHeight: roofs.get(id) ?? 3, base: grade?.pads.get(String(id)) ?? 0,
        ...(facing ? { facing } : {}),
      };
    }),
    obstacles: [...neighbours.map(n => n.ring), ...fences],
    roads: cameraRoads,
    streetRoads,
    driveRoads: siteDrives,
    // each crown as large as it is drawn: a camera's line of sight is judged against what it will see
    trees: opts.review ? [] : whereTrees.standing.map(([x, y, r]) => [x, y, r * CROWN_DRAWN] as [number, number, number]),
    foreground,
    approaches,
    garagePavementAt: (x: number, y: number) => homePavement.some(p => contains(p, x, y)),
  };
  const built = builtFocus(focus, [...byBuilding.values()]);
  // picking: one unseen solid a building
  const pickGroup = new THREE.Group();
  pickGroup.visible = false;
  const byId = new Map<string, THREE.BufferGeometry[]>();
  for (const s of data.slabs as RenderSlab[]) {
    if (s.part === 'detail') continue;
    const g = prism(s.polygon, s.homeFootprint && !portfolioIds.has(s.id) ? 0.15 : s.elevation);
    if (!g) continue;
    const list = byId.get(s.id);
    if (list) list.push(g);
    else byId.set(s.id, [g]);
  }
  const pick: THREE.Mesh[] = [];
  for (const [id, list] of byId) {
    const g = mergeSafe(list);
    list.forEach(x => x.dispose());
    if (!g) continue;
    const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial());
    mesh.userData.id = id;
    pickGroup.add(mesh);
    pick.push(mesh);
  }
  root.add(pickGroup);
  // The vegetation layer seats itself when built; pick meshes follow the building pads.
  if (laid) for (const mesh of pick) mesh.position.z = grade?.pads.get(String(mesh.userData.id)) ?? 0;
  root.updateMatrixWorld(true);
  lap('done');

  return {
    root,
    pick,
    extent: Math.max(20, data.extent / 2),
    focus,
    built,
    ground,
    plants,
    grade,
    groundAt,
    parts,
    groundStats,
    groundMesh,
    surfaces,
    portfolioReady,
    portfolioMeshFailures,
    ready: Promise.all(waits).then(() => Promise.all(surfaces.pending)).then(() => undefined),
    hasDetailedVegetation: () => whereTrees.detailed,
    async refreshVegetation(mayApply) {
      if (disposed || whereTrees.detailed || !TreeKit || opts.review || opts.keepParts) return false;
      const filled = vegetation();
      try {
        await filled.ready;
        if (disposed || !filled.detailed || whereTrees.detailed) return false;
        if (mayApply && !(await mayApply())) return false;
        if (disposed || whereTrees.detailed) return false;
        const old = whereTrees;
        const idx = root.children.indexOf(old.group);
        root.remove(old.group);
        root.add(filled.group);
        root.children.splice(root.children.indexOf(filled.group), 1);
        root.children.splice(idx, 0, filled.group);
        whereTrees = filled;
        old.dispose();
        filled.group.updateMatrixWorld(true);
        return true;
      } finally {
        if (whereTrees !== filled) filled.dispose();
      }
    },
    releaseGpu() {
      if (disposed) return;
      root.traverse(o => {
        const mesh = o as THREE.Mesh;
        if ((mesh as unknown as THREE.InstancedMesh).isInstancedMesh) (mesh as unknown as THREE.InstancedMesh).dispose();
        mesh.geometry?.dispose();
        for (const m of mesh.material ? (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) : []) {
          for (const v of Object.values(m)) if ((v as THREE.Texture | null)?.isTexture) (v as THREE.Texture).dispose();
          m.dispose();
        }
      });
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      whereTrees.dispose();
      releasePortfolio?.();
      for (const node of [...root.children]) if (node.userData.portfolioMesh) root.remove(node);
      root.traverse(o => {
        const mesh = o as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
      });
      surfaces.dispose();
    },
  };
}

/**
 * An apron drawn from a drive's mouth out to the street (ui/massingData streetConnection) ramps its top from the site's
 * pavement at the mouth down to just above the street's asphalt at its far end. As a full-height slab it stood a foot
 * above the street (owner, 12-03, 2700 Charlotte Ave: "What's happening with the raod here?").
 */
export function rampApron(geometry: THREE.BufferGeometry | null, ramp: { mouth: [[number, number], [number, number]]; lengthM: number }, top: number): THREE.BufferGeometry | null {
  if (!geometry || !(ramp.lengthM > 0.5)) return geometry;
  const [a, b] = ramp.mouth;
  const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
  const end = GROUND.streetGap + 0.012;
  const pos = geometry.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i);
    if (z < top - 1e-6) continue;
    // distance from the mouth's line, along the apron
    const d = Math.abs((pos.getX(i) - a[0]) * dy - (pos.getY(i) - a[1]) * dx) / len;
    const t = Math.max(0, Math.min(1, d / ramp.lengthM));
    pos.setZ(i, top + (end - top) * t);
  }
  pos.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * The pieces of one kind of paving that touch, drawn as one surface (owner, 12-04: "The driveways shouldn't have
 * overlaying pieces. Everything should connect fluidly"): a house's driveway, its tie to the street and any second
 * piece become one slab, and the front walk with its run to the street one walk. Other polygons pass through unchanged.
 */
export function joinedPavement<T extends { building?: boolean; hazard?: unknown; kind?: string; id?: string; polygon: number[][][] }>(polys: T[]): T[] {
  const KINDS = ['driveway', 'walk'];
  const keep: T[] = [], joined: T[] = [];
  for (const kind of KINDS) {
    const group = polys.filter(p => !p.building && !p.hazard && p.kind === kind && p.polygon[0] && p.polygon[0].length >= 3);
    if (group.length < 2) continue;
    try {
      const flat = (p: T) => p.polygon.map(r => r.map(q => [q[0] ?? 0, q[1] ?? 0] as [number, number]));
      const union = polygonClipping.union(flat(group[0]!) as ClipPolygon, ...group.slice(1).map(p => flat(p) as ClipPolygon));
      union.forEach((poly, i) => joined.push({ ...group[0]!, id: `${kind}:joined-${i}`, polygon: poly.map(r => r.map(q => [q[0], q[1]])) }));
    } catch {
      continue;
    }
  }
  const joinedKinds = new Set(joined.map(p => p.kind));
  for (const p of polys) if (!(joinedKinds.has(p.kind) && !p.building && !p.hazard)) keep.push(p);
  return [...keep, ...joined];
}

/** A closed path with its small notches taken out (Douglas-Peucker within `tol` metres), first point repeated last. */
/**
 * The curbs of the streets laid between parcels, as lines with the street on their left (render3d/curbLines' way): each
 * street's edge, smoothed as the curb always followed it (owner, 12-04: "The curbs should be part of the road and more
 * fluid"), and open wherever the ground outside it is paved: another such street, a mapped street or its frontage, the
 * plan's paving (a drive's mouth), or a curb of the plan's own. Read from the plan alone, so it is the same in every
 * look. Exported for its test.
 */
export function inferredStreetCurbs(data: Pick<MassingData, 'polygons' | 'roads' | 'curbs'>, streets: ReadonlyArray<ClipPolygon>,
  frontageMasks: ReadonlyArray<ReadonlyArray<readonly number[]>>, over: ReadonlyArray<number[][][]> = [],
  /** other streets, whose ground outside a curb is paved as these streets' own is */
  alsoPaved: ReadonlyArray<ClipPolygon> = [], name: (k: number) => string = k => `streets:gap-${k}`): Array<{ owner: string; path: number[][]; paving: ClipPolygon[] }> {
  type Box = { rings: number[][][]; x0: number; x1: number; y0: number; y1: number };
  const box = (rings: number[][][]): Box => {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const q of rings[0] ?? []) { x0 = Math.min(x0, q[0]!); x1 = Math.max(x1, q[0]!); y0 = Math.min(y0, q[1]!); y1 = Math.max(y1, q[1]!); }
    return { rings, x0, x1, y0, y1 };
  };
  const inBox = (b: Box, x: number, y: number) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1 && pointInPolygon(x, y, b.rings);
  const xy = (rings: ReadonlyArray<ReadonlyArray<ReadonlyArray<number>>>) => rings.map(r => r.map(q => [q[0] ?? 0, q[1] ?? 0]));
  const paving = [
    ...data.polygons.filter(p => !p.building && !p.stormwaterRole && p.kind && SITE[p.kind] && SITE[p.kind]!.surface !== 'grass' && p.kind !== 'walk' && (p.polygon[0]?.length ?? 0) >= 3).map(p => box(xy(p.polygon))),
    ...frontageMasks.map(r => box(xy([r]))),
    ...streets.map(q => box(xy(q))),
    ...alsoPaved.map(q => box(xy(q))),
    ...(() => { const joins = curbJoins(data.curbs.map(c => c.path)); return data.curbs.flatMap((c, i) => curbStrip(c.path, -GUTTER_M, CURB_BACK_M, joins[i]).map(b => box(b))); })(),
  ];
  const roads = data.roads.flatMap(({ path }) => path.slice(1).map((b, i) => [path[i]![0] ?? 0, path[i]![1] ?? 0, b[0] ?? 0, b[1] ?? 0] as const));
  const nearRoad = (x: number, y: number) => roads.some(([ax, ay, bx, by]) => {
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
    return (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2 < 3.65 ** 2;
  });
  const paved = (x: number, y: number) => nearRoad(x, y) || paving.some(b => inBox(b, x, y));
  const lawns = over.filter(r => (r[0]?.length ?? 0) >= 3).map(r => box(xy(r)));
  const drawnOver = (x: number, y: number) => lawns.some(b => inBox(b, x, y));
  const out: Array<{ owner: string; path: number[][]; paving: ClipPolygon[] }> = [];
  streets.forEach((street, k) => {
    const q = street[0];
    if (!q || q.length < 4) return;
    let ring = smoothRing([...q.slice(0, -1), q[0]!].map(p => [p[0] ?? 0, p[1] ?? 0]), 0.6);
    // the street on the left: counter-clockwise
    let area = 0;
    for (let i = 0; i + 1 < ring.length; i++) area += ring[i]![0]! * ring[i + 1]![1]! - ring[i + 1]![0]! * ring[i]![1]!;
    if (area < 0) ring = [...ring].reverse();
    const own = box(xy(street));
    // every piece of the edge 1/2 m or less, each kept where the street is inside and nothing paved outside
    const pts: number[][] = [], keep: boolean[] = [];
    for (let i = 0; i + 1 < ring.length; i++) {
      const a = ring[i]!, b = ring[i + 1]!, dx = b[0]! - a[0]!, dy = b[1]! - a[1]!, length = Math.hypot(dx, dy);
      if (length < 1e-3) continue;
      const n = Math.max(1, Math.ceil(length / 0.5)), nx = dy / length, ny = -dx / length;
      for (let j = 0; j < n; j++) {
        const s = (j + 0.5) / n, mx = a[0]! + dx * s, my = a[1]! + dy * s;
        pts.push([a[0]! + dx * j / n, a[1]! + dy * j / n]);
        keep.push(inBox(own, mx - nx * 0.22, my - ny * 0.22) && !drawnOver(mx - nx * 0.22, my - ny * 0.22) && !paved(mx + nx * 0.22, my + ny * 0.22));
      }
    }
    const N = pts.length;
    if (!N) return;
    const polygon = street.map(r => r.map(p => [p[0]!, p[1]!] as [number, number]));
    // (a run's points on a straight stretch of the edge are left out: they cut the mesh and set the curb's stations)
    const straight = (r: number[][]) => r.filter((p, i) => {
      if (i === 0 || i === r.length - 1) return true;
      const a = r[i - 1]!, b = r[i + 1]!;
      return Math.abs((b[0]! - a[0]!) * (p[1]! - a[1]!) - (b[1]! - a[1]!) * (p[0]! - a[0]!)) / (Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!) || 1) > 1e-4;
    });
    if (keep.every(Boolean)) { out.push({ owner: `${name(k)}:curb`, path: [...straight([...pts, pts[0]!])], paving: [polygon] }); return; }
    // runs of kept pieces, starting after an open one so a run that wraps past the ring's first point is one run
    const start = keep.findIndex(v => !v);
    let run: number[][] = [], n = 0;
    const flush = () => { run = straight(run); if (run.length >= 2 && run.slice(1).reduce((l, p, i) => l + Math.hypot(p[0]! - run[i]![0]!, p[1]! - run[i]![1]!), 0) >= 0.3) out.push({ owner: `${name(k)}-${n++}:curb`, path: run, paving: [polygon] }); run = []; };
    for (let j = 1; j <= N; j++) {
      const i = (start + j) % N;
      if (keep[i]) { if (!run.length) run.push(pts[i]!); run.push(pts[(i + 1) % N]!); } else flush();
    }
    flush();
  });
  return out;
}

export function smoothRing(path: number[][], tol: number): number[][] {
  const pts = path.length > 2 && path[0]![0] === path[path.length - 1]![0] && path[0]![1] === path[path.length - 1]![1] ? path.slice(0, -1) : path.slice();
  if (pts.length < 5) return path;
  const keep = new Uint8Array(pts.length);
  const dp = (i: number, j: number) => {
    const a = pts[i]!, b = pts[j]!;
    const dx = (b[0] ?? 0) - (a[0] ?? 0), dy = (b[1] ?? 0) - (a[1] ?? 0), l = Math.hypot(dx, dy) || 1e-9;
    let worst = -1, at = -1;
    for (let k = i + 1; k < j; k++) {
      const p = pts[k]!;
      const d = Math.abs(dy * ((p[0] ?? 0) - (a[0] ?? 0)) - dx * ((p[1] ?? 0) - (a[1] ?? 0))) / l;
      if (d > worst) { worst = d; at = k; }
    }
    if (at >= 0 && worst > tol) { keep[at] = 1; dp(i, at); dp(at, j); }
  };
  // split at the two points furthest apart so a closed ring keeps its shape
  let far = 0, fd = -1;
  for (let k = 1; k < pts.length; k++) { const d = Math.hypot((pts[k]![0] ?? 0) - (pts[0]![0] ?? 0), (pts[k]![1] ?? 0) - (pts[0]![1] ?? 0)); if (d > fd) { fd = d; far = k; } }
  keep[0] = 1; keep[far] = 1;
  dp(0, far);
  const loop = [...pts, pts[0]!];
  const n = pts.length;
  // second half: indices far..n (n == 0 again)
  const keep2 = new Uint8Array(n + 1); keep2[far] = 1; keep2[n] = 1;
  const dp2 = (i: number, j: number) => {
    const a = loop[i]!, b = loop[j]!;
    const dx = (b[0] ?? 0) - (a[0] ?? 0), dy = (b[1] ?? 0) - (a[1] ?? 0), l = Math.hypot(dx, dy) || 1e-9;
    let worst = -1, at = -1;
    for (let k = i + 1; k < j; k++) {
      const p = loop[k]!;
      const d = Math.abs(dy * ((p[0] ?? 0) - (a[0] ?? 0)) - dx * ((p[1] ?? 0) - (a[1] ?? 0))) / l;
      if (d > worst) { worst = d; at = k; }
    }
    if (at >= 0 && worst > tol) { keep2[at] = 1; dp2(i, at); dp2(at, j); }
  };
  dp2(far, n);
  const out = pts.filter((_, k) => (k <= far ? keep[k] : keep2[k]) === 1);
  return out.length >= 3 ? [...out, out[0]!] : path;
}
