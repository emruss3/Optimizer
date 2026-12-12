import { parkingReviewParts, type ParkingCounts } from '../ui/parkingCounts';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Element } from '../../../engine/types';
import type { EdgeClassification } from '../../../engine/setbacks';
import type { DrawingScene } from '../scene/types';
import { buildMassingData, type MassingData } from '../ui/massingData';
import { sunPosition, SUN_DATES } from '../ui/sunPosition';
import { SceneInspector } from '../ui/SceneInspector';
import { garageReviewLevels, garageLevelLabel, reviewLevelData, type GarageReviewModel } from './garageReview';
import { makeGarageReviewOverlay } from './garageReviewOverlay';
import { buildSiteModel, groundMeshSwitch, loadTreeKit, type SiteModel } from './siteScene';
import { gradeMassingSite } from './terrain';
import { walkReadingFromFinished, walkReadingLine } from './gradingReport';
import { stageSiteBuild, type BuildPhase } from './stageSiteBuild';
import { createKeptMemo, createModelPark } from './modelPark';
import { createStage, type Stage } from './stage';
import { canvasToJpeg, describeScene, requestPhotoreal } from './photoreal';
import { useArchStyle } from '../ui/archStyle';
import { recall3D, recall3DLook, remember3D, remember3DLook } from '../../../lib/viewMemory';
import { isProvisionalPad } from '../housing/starterHomes';
import { aerialShot, aimedSubject, approachShots, isArchitecturalSubject, prominentSubject, shotUnavailableReason, sightReport, streetShots, AERIAL_FOV, DEFAULT_RENDER_SUN, FT, type Shot as Place } from './shots';
import { buildingFootprints, nudgeOffFootprints } from './walkDrop';
import { FrameLog, pixelDiff, pixelMeans } from './renderDiagnostics';
import { customFrom } from './cameraLabel';
import { choosePlace, CLOSE_BARS, measureSeen, PARTIAL_FRAME_BARS, seenOk, seenWords, unseenReason, WHOLE_BARS, type Seen } from './visibility';
import { CAMERA_IDLE_MS, elapsedDamping, budgetViewport, ORBIT_DAMPING, isMotionFrame } from './interactionBudget';
import { webGL2Available, renderQuality } from './quality';
import { poolDeckShot } from './poolDeckShot';
import { ArchStylePicker } from '../ui/ArchStylePicker';
import { SELF_CLOSING_ON_ESCAPE } from '../ui/plannerEscape';
import { MenuItem, ToolbarMenu } from './ToolbarMenu';
import { Render4kPanel } from './Render4kPanel';
import type { RenderCameraId } from './exportJob';
import { mark, markOnce } from '../../../lib/timeline';
import { BUILD_SHA } from '../../../lib/buildInfo';
import * as sv from './streetWalk';
import { RENDER_ACTION_EVENT, type RenderAction } from './renderActions';
import { pendingHomeFocus } from './homeFocus';
import { HomeModelNotice } from '../ui/HomeModelNotice';
import { MAPBOX_TOKEN } from '../../../lib/mapboxToken';
import { loadSatelliteGround } from './satelliteGround';
import type { createGoogleTiles } from './googleTiles';

const UnitStudyView = React.lazy(() => import('./UnitStudyView'));

const GOOGLE_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim() ?? '';
const GOOGLE_PREFERENCE = 'pp.google3dSurroundings';
function initialGoogleSurroundings(): boolean {
  try { return !!GOOGLE_KEY && sessionStorage.getItem(GOOGLE_PREFERENCE) === '1'; } catch { return false; }
}

export interface RenderReferenceView {
  label: string;
  position: number[];
  target: number[];
  eyeFt: number;
  targetFt: number;
  fov: number;
}

export interface RenderViewProps {
  elements: Element[];
  /** The parcel outline, EPSG:3857. */
  parcelRing?: number[][] | undefined;
  neighbors?: import('../api/neighbors').PlannerNeighbors | null | undefined;
  edgeClassifications?: EdgeClassification[] | undefined;
  pedestrianFrontage?: number[][] | undefined;
  scene: DrawingScene;
  /** The buildable envelope, EPSG:3857: drawn on the ground in the review view. */
  envelopeRing?: number[][] | undefined;
  selectedId?: string | null | undefined;
  onSelect?: ((id: string | null) => void) | undefined;
  /** The parcel's surveyed elevations: the scene stands on them. */
  topo?: import('../api/parcelTopo').ParcelTopo | null | undefined;
  grossSf?: number | null | undefined;
  savedPlanId?: string | undefined;
  garageReview?: GarageReviewModel | null | undefined;
  parkingFloorId?: string | null | undefined;
  onParkingFloorChange?: ((id:string)=>void) | undefined;
  onGarageReviewToggle?: (()=>void) | undefined;
  onOpenBuildingStack?: (()=>void) | undefined;
  onLocateCamera?: ((view: { at: [number, number]; target: [number, number]; label: string }) => void) | undefined;
  accessBreak?: { from: number[]; to: number[] } | null | undefined;
  parkingReview?: ParkingCounts | null | undefined;
  /** Home-design study: frame this building when focusHomeToken changes. */
  focusHomeId?: string | null | undefined;
  focusHomeToken?: number | undefined;
  homeCompare?: boolean | undefined;
  previewOnly?: boolean;
  /** Empty-lot notice from the base plan (NEW-1): same count in Review and Illustrated. */
  lotNotice?: import('../ui/HomeModelNotice').HomeLotNotice | null | undefined;
  /** Prepared concept scene shared by the study's sections and model. Skip the current option's controls. */
  studyData?: MassingData;
  /** Opt-in geometry and camera presets for controlled visual studies. The
   * study cannot masquerade as a planner scheme or generate its deliverables. */
  referenceStudy?: { decorate: (data: MassingData) => MassingData; views: readonly RenderReferenceView[] };
  /** Called when this device cannot draw the view, so the caller can fall back. */
  onFail: (err: Error) => void;
}

type Shot = 'iso' | 'top' | 'street' | 'site-drive' | 'approach' | 'garage';
// a camera moved by hand after a preset: the label says so instead of naming the preset (navigation audit 11-27)
const MANUAL = 'custom';

interface Rig {
  /** Set once the sun has been placed for this model: nothing is drawn before it. */
  lit: boolean;
  /** The model is the review view's. */
  review: boolean;
  stage: Stage;
  model: SiteModel;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  request: () => void;
  highlight: THREE.Mesh | null;
  google: boolean;
}

/**
 * The plan as a rendering: textured buildings on a planted site under a
 * physical sky, with soft shadows and ambient occlusion. Footprints, heights
 * and ids are the drawing scene's; the facades, the planting and the cars are
 * illustration, and the view says so.
 */
/** Every other home's approach anchors, the homes nearest the one asked for first (so the view stays close by). */
function placePool<T extends { building: string; threshold: number[] }>(anchors: T[], house: string): T[] {
  const mine = anchors.filter(a => a.building === house)[0]?.threshold;
  const rest = anchors.filter(a => a.building !== house);
  if (!mine) return rest;
  return rest.sort((a, b) => Math.hypot((a.threshold[0] ?? 0) - (mine[0] ?? 0), (a.threshold[1] ?? 0) - (mine[1] ?? 0)) - Math.hypot((b.threshold[0] ?? 0) - (mine[0] ?? 0), (b.threshold[1] ?? 0) - (mine[1] ?? 0)));
}

export const RenderView: React.FC<RenderViewProps> = ({ elements, parcelRing, envelopeRing, neighbors, edgeClassifications, pedestrianFrontage, scene, selectedId, onSelect, topo, grossSf, savedPlanId, garageReview, parkingFloorId, onParkingFloorChange, onGarageReviewToggle, onOpenBuildingStack, onLocateCamera, accessBreak, parkingReview, focusHomeId, focusHomeToken, homeCompare, previewOnly, lotNotice, studyData, referenceStudy, onFail }) => {
  // One model, two display treatments. A parcel opens in the rendered look: real grass, concrete, asphalt and planting
  // (owner, 12-10, on the plain Review look a parcel used to open in: "The grass and sidewalk look awful. They should be
  // photoreal"). Review stays one click away, and is still the opening look on a device that draws on its processor,
  // where the rendered look takes several times longer to build.
  // Financials unmounts the renderer. Choose the remembered look before requesting a parked model.
  // A home preview or a dedicated study must never overwrite the planner's camera.
  const viewKey = studyData || referenceStudy || previewOnly ? null
    : JSON.stringify([scene.identity.key, scene.identity.planRevision, !!homeCompare]);
  const [look, setLook] = useState<'review' | 'rendering'>(() => {
    const kept = viewKey && recall3DLook(viewKey);
    if (kept) return kept;
    return studyData ? 'review' : previewOnly || referenceStudy || homeCompare || renderQuality() !== 'light' ? 'rendering' : 'review';
  });
  // Store the selection independently of the asynchronous renderer, which a tab change can cancel.
  useEffect(() => { if (viewKey) remember3DLook(viewKey, look); }, [viewKey, look]);
  const [planLines, setPlanLinesState] = useState<boolean>(initialPlanLines);
  const setPlanLines = useCallback((on: boolean) => { if (!studyData) rememberPlanLines(on); setPlanLinesState(on); }, [studyData]);
  // the feasibility badge asks for Review: the finding is read there, with its object marked (handoff 11-27)
  useEffect(() => {
    const toReview = () => { setLook('review'); setPlanLinesState(true); setPresent(false); };
    window.addEventListener(LOOK_REVIEW_EVENT, toReview);
    return () => window.removeEventListener(LOOK_REVIEW_EVENT, toReview);
  }, []);
  const archStyle = useArchStyle();
  const quality = useMemo(() => renderQuality(), []);
  const reviewLevels=useMemo(()=>garageReviewLevels(garageReview),[garageReview]);
  const reviewLevel=reviewLevels.find(x=>x.level.id===parkingFloorId)??reviewLevels.find(x=>x.level.streetEntry??x.level.index===1)??reviewLevels[0];
  const reviewDetail=useMemo(()=>reviewLevel?reviewLevelData(reviewLevel):null,[reviewLevel]);
  const suppressIllustrativeGarageRamps=!!onGarageReviewToggle;
  const data = useMemo(
    // the same inputs give the same object across mounts, so the grading and a parked model are found again (modelPark.ts)
    // (the parcel ring is remade by the parent on every mount: it is compared by its coordinates)
    () => studyData ?? keptModelData('render-view', [elements, parcelRing ? JSON.stringify(parcelRing) : null, envelopeRing, accessBreak, neighbors, edgeClassifications, pedestrianFrontage, scene, archStyle, topo, referenceStudy, suppressIllustrativeGarageRamps], () => {
      const massing = buildMassingData(elements, {
        ...(parcelRing ? { parcelRing } : {}),
        ...(pedestrianFrontage ? { pedestrianFrontage } : {}),
        ...(envelopeRing ? { envelopeRing } : {}),
        ...(accessBreak ? { accessBreak } : {}),
        ...(neighbors?.buildings ? { contextBuildings: neighbors.buildings } : {}),
        ...(neighbors?.parcels ? { contextParcels: neighbors.parcels } : {}),
        ...(neighbors?.roads ? { contextRoads: neighbors.roads } : {}),
        frontEdges: (edgeClassifications ?? []).filter(e => e.type === 'front' && e.edge.length >= 2).map(e => [e.edge[0], e.edge[1]] as never),
        treePoints: scene.landscape.trees.map(t => ({ at: scene.frame.fromFeet(t.at), radiusM: t.radiusFt * 0.3048 })),
        style: archStyle,
        ...(topo ? { topo } : {}),
        ...(suppressIllustrativeGarageRamps ? { suppressIllustrativeGarageRamps:true } : {}),
      });
      return referenceStudy?.decorate(massing) ?? massing;
    }),
    [elements, parcelRing, envelopeRing, accessBreak, neighbors, edgeClassifications, pedestrianFrontage, scene, archStyle, topo, studyData, referenceStudy, suppressIllustrativeGarageRamps],
  );

  // dev only: the 3D's own earthwork, to check it against the Grading view and the pro forma (owner, 12-08: tie-out)
  useEffect(() => {
    if (!import.meta.env.DEV || !data.terrain) return;
    let live = true;
    void import('./terrain').then(({ gradeMassingSite, gradedEarthwork }) => {
      const g = gradeMassingSite(data);
      if (!live || !g || !data.terrain) return;
      const ew = gradedEarthwork(data.terrain, g.terrain, data.polygons, g);
      const kinds: Record<string, number> = {};
      for (const q of data.polygons) { const k = (q.building ? 'building' : q.kind ?? '?'); kinds[k] = (kinds[k] ?? 0) + 1; }
      (window as unknown as { __render3dEarthwork?: unknown }).__render3dEarthwork = { cut: ew.cutCy, fill: ew.fillCy, walls: g.walls?.length ?? 0, pads: g.pads.size,
        model: { polygons: data.polygons.length, kinds, walks: data.walks?.length ?? 0, streetLines: data.streetLines?.length ?? 0, parcel: data.parcelRing?.length ?? 0, drawn: elements.length } };
    });
    return () => { live = false; };
  }, [data]);
  const hasMappedAlley = data.polygons.some(p => p.mappedAlley);
  // a plan that records its alley as pavers opens with them; elsewhere they are a try-on finish
  const recordedPavers = data.polygons.some(p => p.mappedAlley && p.alleyPavers);
  const [alleyPavers, setAlleyPavers] = useState(recordedPavers);
  useEffect(() => { setAlleyPavers(recordedPavers); }, [recordedPavers]);
  const usePavers = alleyPavers && hasMappedAlley;
  const [googleOn, setGoogleOn] = useState(() => !studyData && initialGoogleSurroundings());
  const [googleError, setGoogleError] = useState<string | null>(null);
  const [googleCredits, setGoogleCredits] = useState<string | null>(null);
  const google = useRef<ReturnType<typeof createGoogleTiles> | null>(null);
  const googleSurvey = useRef(data.terrain);
  googleSurvey.current = data.terrain;
  const googleRing = JSON.stringify(data.lawn[0]?.polygon[0] ?? []);
  const { latDeg: googleLat, lonDeg: googleLon } = data.origin;
  const canGoogle = !studyData && !!(googleLat || googleLon);
  const googleActive = !!(GOOGLE_KEY && googleOn && !googleError && canGoogle);
  const selectSurroundings = (mode: string) => {
    setGoogleError(null);
    setGoogleCredits(null);
    setGoogleOn(mode === 'google');
    try { sessionStorage.setItem(GOOGLE_PREFERENCE, mode === 'google' ? '1' : '0'); } catch { /* not remembered */ }
  };

  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const rig = useRef<Rig | null>(null);
  const [ready, setReady] = useState(false);
  const [buildPhase, setBuildPhase] = useState<BuildPhase>('grading');
  const [exteriorFailures, setExteriorFailures] = useState<string[] | null>(null);
  // initialised (model and stage built) is not the same as a picture on screen: data-ready waits for the
  // first frame actually drawn (navigation audit 11-27: an empty canvas read as ready on 211 N 7th)
  const [painted, setPainted] = useState(false);
  // true when the model stands on surveyed ground that was graded for the picture: the view says so
  const [graded, setGraded] = useState<false | 'site' | 'streets'>(false);
  const [ground, setGround] = useState<Record<string, unknown>>({ kind: 'flat' });
  const [gradeOpen, setGradeOpen] = useState(false);
  const [groundBasis, setGroundBasis] = useState<'existing' | 'proposed'>('proposed');
  // counts the models built: a new one needs its sun and its selection set again
  const [built, setBuilt] = useState(0);
  const [present, setPresent] = useState(false);
  useEffect(()=>{
    const r=rig.current;
    if(!r||!built||!reviewLevel||present||previewOnly||referenceStudy)return;
    const first=reviewLevel.level.slab?.coordinates[0]?.[0];
    const at=first?data.toLocal(first):[0,0];
    const base=r.model.grade?.pads.get(reviewLevel.garageId)??r.model.groundAt(at[0]??0,at[1]??0);
    const overlay=makeGarageReviewOverlay(reviewLevel,data.toLocal,base,garageReview?.frontageLine,r.model.groundAt,garageReview?.streetBreak);
    r.stage.scene.add(overlay.group);r.request();
    return ()=>{overlay.dispose();if(rig.current===r)r.request();};
  },[built,reviewLevel,present,previewOnly,referenceStudy,data,garageReview?.frontageLine,garageReview?.streetBreak]);

  const [unitStudyKey, setUnitStudyKey] = useState<string | null>(null);
  const unitStudyOpen = unitStudyKey === scene.identity.key;
  const unitStudyButton = useRef<HTMLButtonElement>(null);
  const closeUnitStudy = useCallback(() => {
    setUnitStudyKey(null);
    requestAnimationFrame(() => unitStudyButton.current?.focus());
  }, []);
  useEffect(() => {
    if (!present || unitStudyOpen) return;
    // on the way down, and stopped there: Escape leaves Present, not the workspace
    // an open toolbar menu takes Escape first
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector(SELF_CLOSING_ON_ESCAPE)) { e.stopPropagation(); setPresent(false); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [present, unitStudyOpen]);
  const [sunKey, setSunKey] = useState<string>(DEFAULT_RENDER_SUN.key);
  const [sunHour, setSunHour] = useState<number>(DEFAULT_RENDER_SUN.hour);
  const [renderCamera, setRenderCamera] = useState<RenderCameraId | null>(null);
  const fail = useRef(onFail);
  fail.current = onFail;
  // where the camera stood, so a change of style redraws the same view of the same plan
  const revision = useRef(scene.identity.revision);
  revision.current = scene.identity.revision;
  const previewHouse = useRef<string | undefined>(undefined);
  previewHouse.current = data.authoredHomes?.[0];
  // a scene whose houses are all engine pads (no home plan) is site context, never a home presentation (audit eb378b1)
  const padOnly = useRef(false);
  padOnly.current = useMemo(() => elements.some(isProvisionalPad) && !elements.some(e => e.type === 'building' && typeof e.properties.housingDesignId === 'string'), [elements]);
  // the building selected on the plan: Street and Entry frame it first (handoff 11-27)
  const selectedRef = useRef<string | null | undefined>(selectedId);
  selectedRef.current = selectedId;
  const stood = useRef<{ revision: string; scheme?: string; compare?: boolean; review: boolean; position: THREE.Vector3; target: THREE.Vector3; fov: number } | null>(null);
  const select = useRef(onSelect);
  select.current = onSelect;

  const sun = useMemo(() => {
    const day = SUN_DATES.find(d => d.key === sunKey)?.dayOfYear ?? 80;
    return sunPosition(day, sunHour, data.origin.latDeg);
  }, [sunKey, sunHour, data.origin.latDeg]);

  // the aerial looks from the diagonal the neighbours block least
  const aerial = useRef(-38);
  aerial.current = data.aerialAzimuth;
  // the last preset the camera was put on, so a capture can be regenerated from it
  const lastShot = useRef<{ shot: string; basis: string; position: number[]; target: number[]; fovDeg: number; lift?: number; subject?: string; seen?: Seen & { tried: number; quality: string }; leftPreset?: string } | null>(null);
  // the label follows the camera: once it is moved by hand it is a custom view, named from the preset it left
  const adjusted = useCallback((how: string) => {
    const r = rig.current, was = lastShot.current;
    // in street view the person moves the camera by design: the label names where they stand, not a custom view
    if (!r || !was || was.shot === 'walk') return;
    // the preset this view left, kept by name: parsing it back out of the label added a "from" on every move
    const from = customFrom(was, was.shot === MANUAL);
    lastShot.current = {
      ...was, shot: MANUAL, leftPreset: from,
      position: [r.camera.position.x, -r.camera.position.z, r.camera.position.y],
      target: [r.controls.target.x, -r.controls.target.z, r.controls.target.y],
      fovDeg: r.camera.fov,
      basis: `Custom view · from ${from} · ${how}`,
    };
    setShotStamp(n => n + 1);
  }, []);
  const adjustedRef = useRef(adjusted);
  adjustedRef.current = adjusted;
  // camera moves the user asked for, to step back through; separate from the plan's undo (navigation audit 11-27)
  const previous = useRef<Array<{ position: THREE.Vector3; target: THREE.Vector3; fov: number; lift: number; shot: typeof lastShot.current }>>([]);
  const [previousCount, setPreviousCount] = useState(0);
  const pushPose = useCallback(() => {
    const r = rig.current;
    if (!r) return;
    previous.current = [...previous.current.slice(-9), { position: r.camera.position.clone(), target: r.controls.target.clone(), fov: r.camera.fov, lift: lift.current, shot: lastShot.current }];
    setPreviousCount(previous.current.length);
  }, []);
  const backToPrevious = useCallback(() => {
    const r = rig.current, p = previous.current.pop();
    setPreviousCount(previous.current.length);
    if (!r || !p) return;
    r.camera.position.copy(p.position);
    r.controls.target.copy(p.target);
    r.camera.fov = p.fov;
    lift.current = p.lift;
    const cv = canvas.current;
    if (cv) lens(r.camera, cv.clientWidth, cv.clientHeight);
    r.controls.update();
    lastShot.current = p.shot;
    setShotNote(null);
    setSightNote(null);
    setShotStamp(n => n + 1);
    r.request();
  }, []);
  const [shotNote, setShotNote] = useState<string | null>(null);
  // the camera was kept across a look change and this look's planting stands in its way: say so, and offer a clear view
  const [sightNote, setSightNote] = useState<{ trees: number; clearPct: number; shot: Shot } | null>(null);
  const [shotStamp, setShotStamp] = useState(0);
  // lens shift of the street view (render3d/shots): 1 is none
  const lift = useRef(1);
  const lens = useCallback((camera: THREE.PerspectiveCamera, w: number, h: number) => {
    if (lift.current > 1) {
      camera.aspect = w / (h * lift.current);
      camera.setViewOffset(w, h * lift.current, 0, 0, w, h);
    } else {
      camera.clearViewOffset();
      camera.aspect = w / h;
    }
    camera.updateProjectionMatrix();
  }, []);
  // Street view (streetWalk.ts): a person dropped on the ground, the camera at their eye. The orbit controls rest
  // while walking; a drag looks around, a click walks there, the arrow keys step and turn, the wheel zooms, Esc leaves.
  const [walkMode, setWalkMode] = useState<'off' | 'dropping' | 'walking'>('off');
  const [walkFacing, setWalkFacing] = useState(0);
  const walker = useRef<sv.Walker | null>(null);
  const walkKept = useRef<{ minDistance: number; maxDistance: number; minPolarAngle: number; maxPolarAngle: number; enableDamping: boolean } | null>(null);
  const walkControls = useCallback((r: Rig, on: boolean) => {
    const c = r.controls;
    if (on) {
      walkKept.current ??= { minDistance: c.minDistance, maxDistance: c.maxDistance, minPolarAngle: c.minPolarAngle, maxPolarAngle: c.maxPolarAngle, enableDamping: c.enableDamping };
      // the target stands 1 m ahead of the eye: the orbit limits must not push the eye away from it or level the gaze
      Object.assign(c, { enabled: false, enableDamping: false, minDistance: 0.05, maxDistance: 5, minPolarAngle: 0, maxPolarAngle: Math.PI });
    } else {
      if (walkKept.current) Object.assign(c, walkKept.current);
      c.enabled = true;
      walkKept.current = null;
    }
  }, []);
  const showWalker = useCallback(() => {
    const r = rig.current, w = walker.current;
    if (!r || !w) return;
    const { eye, target } = sv.walkerView(w, r.model.groundAt);
    r.camera.position.set(eye[0], eye[2], -eye[1]);
    r.controls.target.set(target[0], target[2], -target[1]);
    r.controls.update();
    lastShot.current = { shot: 'walk', basis: `Street view: standing at eye level (${Math.round(sv.EYE_M / FT * 12)} in), facing ${sv.compassPoint(w.heading)}`, position: eye, target, fovDeg: r.camera.fov };
    setWalkFacing(Math.round(w.heading));
    setShotStamp(n => n + 1);
    r.request();
  }, []);
  const wallAhead = useCallback((r: Rig): sv.WallAhead => (x, y, dx, dy, reach) => {
    // at waist height, so a low wall or a step does not stop the person but a building does
    const z = r.model.groundAt(x, y) + 1;
    const hit = new THREE.Raycaster(new THREE.Vector3(x, z, -y), new THREE.Vector3(dx, 0, -dy), 0, reach).intersectObjects(r.model.pick, false)[0];
    return hit ? hit.distance : null;
  }, []);
  const exitWalk = useCallback(() => {
    const r = rig.current;
    setWalkMode('off');
    if (!walker.current) return;
    walker.current = null;
    if (r) walkControls(r, false);
    backToPrevious();
  }, [walkControls, backToPrevious]);
  const walkMoveRef = useRef<{ mode: 'off' | 'dropping' | 'walking'; pointAt: (x: number, y: number) => void; look: (dx: number, dy: number) => void; zoom: (dy: number) => void; resume: () => void }>(null!);
  walkMoveRef.current = {
    mode: walkMode,
    // a click (or a drop) on the view: while dropping, stand the person there; while walking, walk there
    pointAt: (clientX, clientY) => {
      const r = rig.current, cv = canvas.current;
      if (!r || !cv) return;
      const b = cv.getBoundingClientRect();
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(((clientX - b.left) / b.width) * 2 - 1, -((clientY - b.top) / b.height) * 2 + 1), r.camera);
      const o = ray.ray.origin, d = ray.ray.direction;
      const hit = sv.groundHit([o.x, -o.z, o.y], [d.x, -d.z, d.y], r.model.groundAt);
      const building = ray.intersectObjects(r.model.pick, false)[0];
      const groundDistance = hit ? Math.hypot(hit[0] - o.x, hit[1] + o.z, r.model.groundAt(hit[0], hit[1]) - o.y) : Infinity;
      const onBuilding = !!building && building.distance < groundDistance;
      if (walkMode === 'dropping') {
        // dropped on a building, as is easy from the aerial: stand on the ground in front of the wall it landed on,
        // facing the building, the way Street View puts you on the street in front of the place you picked
        let at: [number, number] | null = hit, facing: number | null = null;
        if (onBuilding) {
          const wall: [number, number] = [building!.point.x, -building!.point.z];
          const back = Math.hypot(o.x - wall[0], -o.z - wall[1]);
          // about 25 ft out, so the house fills the view without the wall filling it; closer where that is in another building
          at = null;
          for (const out of [7.5, 5, 3, 1.5]) {
            if (back < 1e-6) break;
            const p: [number, number] = [wall[0] + ((o.x - wall[0]) / back) * out, wall[1] + ((-o.z - wall[1]) / back) * out];
            const clear = wallAhead(r)(p[0], p[1], (wall[0] - p[0]) / out, (wall[1] - p[1]) / out, out);
            if (clear == null || clear > out - 0.3) { at = p; break; }
          }
          facing = at ? sv.headingToward(at, wall) : null;
        }
        // 3D-9: a drop that still lands inside a footprint (missed pick prism) is moved to open ground
        if (at) at = nudgeOffFootprints(at, buildingFootprints(data.polygons));
        if (!at) { setShotNote('Drop the person on open ground: a street, a walk or a yard.'); return; }
        const ahead = r.controls.target.clone().sub(r.camera.position);
        pushPose();
        walker.current = { x: at[0], y: at[1], heading: facing ?? sv.headingToward([0, 0], [ahead.x, -ahead.z]), pitch: 0 };
        walkControls(r, true);
        lift.current = 1;
        r.camera.fov = sv.WALK_FOV;
        lens(r.camera, cv.clientWidth, cv.clientHeight);
        setShotNote(null);
        setSightNote(null);
        setWalkMode('walking');
        showWalker();
        mark('camera', { requested: 'walk', shown: 'walk', revision: scene.identity.planRevision });
        return;
      }
      if (walkMode !== 'walking' || !walker.current) return;
      const to: [number, number] | null = onBuilding ? [building!.point.x, -building!.point.z] : hit;
      if (!to) return;
      walker.current = sv.walkTo(walker.current, to, wallAhead(r));
      showWalker();
    },
    // Street View's drag: the scene follows the cursor, so a drag to the right turns the person to the left
    look: (dx, dy) => {
      const r = rig.current, cv = canvas.current;
      if (walkMode !== 'walking' || !r || !cv || !walker.current) return;
      const perPixel = r.camera.fov / Math.max(1, cv.clientHeight);
      walker.current = sv.look(walker.current, -dx * perPixel, dy * perPixel);
      showWalker();
    },
    zoom: dy => {
      const r = rig.current, cv = canvas.current;
      if (walkMode !== 'walking' || !r || !cv) return;
      r.camera.fov = sv.zoomFov(r.camera.fov, dy);
      lens(r.camera, cv.clientWidth, cv.clientHeight);
      showWalker();
    },
    // the model was rebuilt (a look or quality change): the new controls rest again and the person stays put
    resume: () => {
      const r = rig.current;
      if (walkMode !== 'walking' || !r || !walker.current) return;
      walkKept.current = null;
      walkControls(r, true);
      showWalker();
    },
  };
  useEffect(() => {
    if (walkMode === 'off') return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target;
      if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) return;
      if (e.key === 'Escape') {
        if (document.querySelector(SELF_CLOSING_ON_ESCAPE)) return; // an open toolbar menu takes it first
        e.preventDefault();
        e.stopImmediatePropagation();
        if (walkMode === 'walking') exitWalk(); else setWalkMode('off');
        return;
      }
      const r = rig.current, w = walker.current;
      if (walkMode !== 'walking' || !r || !w) return;
      const k = e.key.toLowerCase();
      const next = k === 'arrowup' || k === 'w' ? sv.step(w, 1, wallAhead(r))
        : k === 'arrowdown' || k === 's' ? sv.step(w, -1, wallAhead(r))
        : k === 'arrowleft' || k === 'a' ? sv.turn(w, -sv.TURN_DEG)
        : k === 'arrowright' || k === 'd' ? sv.turn(w, sv.TURN_DEG)
        : null;
      if (!next) return;
      e.preventDefault();
      walker.current = next;
      showWalker();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [walkMode, exitWalk, showWalker, wallAhead]);
  const sceneNow = useRef(scene);
  sceneNow.current = scene;
  /** A pending check of an eye-level camera: a newer camera request makes it stale. */
  const checkToken = useRef(0);
  /** A building as a reader knows it: its label, or the first part of its name ("House 3"). */
  const buildingLabel = (id?: string): string => {
    const b = id ? sceneNow.current.buildings.find(x => x.id === id) : undefined;
    return (b && (b.label || b.name?.split(' · ')[0] || b.display.title)) || 'the building';
  };
  /** Stand the camera at each place in turn, measure what it shows of its building, and pick one
   *  (render3d/visibility). The camera is left for the caller to place. */
  const checkPlaces = (r: Rig, places: Place[], cv: HTMLCanvasElement | null, close: boolean): { shot: Place | null; seen: Seen | null; quality: 'good' | 'partial' | 'none'; tried: number; why: string | null; unchecked?: boolean } => {
    const label = buildingLabel;
    const bars = close ? CLOSE_BARS : WHOLE_BARS;
    const t0 = performance.now();
    const tried: Array<{ shot: Place; seen: Seen | null }> = [];
    const keep = { position: r.camera.position.clone(), quaternion: r.camera.quaternion.clone(), fov: r.camera.fov, lift: lift.current };
    try {
      for (const place of places.slice(0, 8)) {
        const subject = r.model.ground.subjects.find(s => s.id === place.subject);
        if (!subject) { tried.push({ shot: place, seen: null }); continue; }
        lift.current = place.lift;
        r.camera.fov = (2 * Math.atan(Math.tan((place.fovDeg * Math.PI) / 360) * place.lift) * 180) / Math.PI;
        if (cv) lens(r.camera, cv.clientWidth, cv.clientHeight);
        r.camera.position.set(place.position[0], place.position[2], -place.position[1]);
        r.camera.lookAt(place.target[0], place.target[2], -place.target[1]);
        r.camera.updateMatrixWorld(true);
        const seen = measureSeen(r.stage.renderer, r.model.root, r.camera, { id: subject.id!, outline: subject.points, base: subject.base ?? 0 });
        tried.push({ shot: place, seen });
        if (seen && seenOk(seen, (place.framedShare != null && !close ? PARTIAL_FRAME_BARS : bars).good)) break;
        // a device that draws slowly checks fewer places rather than freezing the page
        if (performance.now() - t0 > 2500) break;
      }
    } catch (err) {
      // a device that cannot draw the check: the places are used as found, and the receipt says so
      console.warn('[render] the camera check could not draw; using the place as found.', err);
      return { shot: places[0] ?? null, seen: null, quality: 'good', tried: 0, why: null, unchecked: true };
    } finally {
      r.camera.position.copy(keep.position);
      r.camera.quaternion.copy(keep.quaternion);
      r.camera.fov = keep.fov;
      lift.current = keep.lift;
      if (cv) lens(r.camera, cv.clientWidth, cv.clientHeight);
    }
    // a place that holds the whole building first; then one that holds part of a building too long for one picture
    // (audit 99ebcc9), judged by its own bar; then the best partly hidden place of either kind
    const wholeTried = tried.filter(t => t.shot.framedShare == null), partTried = tried.filter(t => t.shot.framedShare != null);
    const whole = choosePlace(wholeTried, bars), part = close ? null : choosePlace(partTried, PARTIAL_FRAME_BARS);
    const chosen = whole.quality === 'good' ? whole : part?.quality === 'good' ? part
      : whole.quality === 'partial' ? whole : part?.quality === 'partial' ? part
      : { pick: null, quality: 'none' as const, best: whole.best ?? part?.best ?? null };
    mark('camera-check', {
      tried: tried.map(t => ({ subject: t.shot.subject ?? null, ...(t.seen ? { visible: +t.seen.visible.toFixed(3), framed: +t.seen.framed.toFixed(3), coverage: +t.seen.coverage.toFixed(4), hiddenBy: t.seen.hiddenBy } : { seen: null }) })),
      quality: chosen.quality, ms: Math.round(performance.now() - t0), programs: r.stage.renderer.info.programs?.length ?? null,
    });
    return {
      shot: chosen.pick?.shot ?? null, seen: chosen.pick?.seen ?? chosen.best, quality: chosen.quality, tried: tried.length,
      why: chosen.pick ? null : unseenReason(chosen.best, tried.length, label(tried[0]?.shot.subject), bars.floor),
    };
  };
  /** Stand the camera at an eye-level place, with its receipt; `checked` adds what the picture shows. */
  const placeArrival = (r: Rig, shot: Shot, arrival: Place, checked: ReturnType<typeof checkPlaces> | null) => {
    const cv = canvas.current, t = r.controls.target;
    // the frame is taller than the picture and the picture is its top part: a level camera, upright walls
    lift.current = arrival.lift;
    r.camera.fov = (2 * Math.atan(Math.tan((arrival.fovDeg * Math.PI) / 360) * arrival.lift) * 180) / Math.PI;
    if (cv) lens(r.camera, cv.clientWidth, cv.clientHeight);
    t.set(arrival.target[0], arrival.target[2], -arrival.target[1]);
    r.camera.position.set(arrival.position[0], arrival.position[2], -arrival.position[1]);
    const name = buildingLabel(arrival.subject);
    const seenLine = checked?.seen ? `; ${seenWords(checked.seen, name)} (${checked.tried} place${checked.tried === 1 ? '' : 's'} checked)`
      : checked?.unchecked ? '; not checked against the drawn picture' : `; checking what the picture shows of ${name}`;
    const basis = arrival.subject ? arrival.basis.replace(arrival.subject, name) : arrival.basis;
    const cameraBasis = shot === 'site-drive'
      ? basis.replace(/^Street arrival/, 'Site drive').replace(/street line/g, 'drive edge').replace(/on the sidewalk/g, 'by the drive')
      : shot === 'street' ? `${basis.replace(/^Street arrival/, 'Public street viewpoint')}. Viewpoint only, not proof of ingress.` : basis;
    lastShot.current = {
      shot, ...arrival,
      basis: `${padOnly.current ? 'Site context at eye level: the houses here are provisional pads (engine footprints), not home designs. ' : ''}${cameraBasis}${seenLine}`,
      ...(checked?.seen ? { seen: { ...checked.seen, tried: checked.tried, quality: checked.quality } } : {}),
    };
  };
  /** The three-quarter aerial (or straight down), centred on what is built. */
  const placeAerial = (r: Rig, shot: Shot) => {
    const cv = canvas.current, t = r.controls.target;
    lift.current = 1;
    r.camera.fov = AERIAL_FOV;
    if (cv) lens(r.camera, cv.clientWidth, cv.clientHeight);
    // the drone view of a rendering centres on what is built; review centres on the parcel
    const c = shot === 'top' || r.review ? r.model.focus : r.model.built;
    const padOf = (p: { x: number; y: number }) => prominentSubject(r.model.ground.subjects)?.base ?? r.model.groundAt(p.x, p.y);
    const camera = aerialShot(c, shot === 'top' ? 0 : aerial.current, r.camera.aspect, padOf(c), shot === 'top' ? 89.2 : r.review ? 32 : 28);
    t.set(camera.target[0], camera.target[2], -camera.target[1]);
    r.camera.position.set(camera.position[0], camera.position[2], -camera.position[1]);
    lastShot.current = { shot: shot === 'top' ? 'top' : 'iso', ...camera, ...(shot === 'top' ? { basis: 'Straight down on the parcel' } : {}) };
  };
  function frameStudy(view: RenderReferenceView) {
    const r = rig.current, cv = canvas.current;
    if (!r || !cv) return;
    const [x, y] = data.toLocal(view.position), [tx, ty] = data.toLocal(view.target);
    if ([x,y,tx,ty].some(n => !Number.isFinite(n))) return;
    pushPose();
    lift.current = 1;
    r.controls.minDistance = 1;
    r.controls.maxPolarAngle = Math.PI / 2;
    r.camera.fov = view.fov;
    lens(r.camera, cv.clientWidth, cv.clientHeight);
    const eye = r.model.groundAt(x!, y!) + view.eyeFt * FT;
    const target = r.model.groundAt(tx!, ty!) + view.targetFt * FT;
    r.camera.position.set(x!, eye, -y!);
    r.controls.target.set(tx!, target, -ty!);
    r.controls.update();
    lastShot.current = {shot: 'reference-study', basis: view.label, position:[x!,y!,eye], target:[tx!,ty!,target], fovDeg:view.fov};
    setShotNote(null);
    setSightNote(null);
    setShotStamp(n => n + 1);
    r.request();
  }
  const waterSlabs = useMemo(() => {
    const included = new Set(scene.pools?.filter(p => p.status === 'included' && p.support !== 'unresolved').map(p => p.id));
    return data.slabs.filter(s => included.has(s.id) && s.surface === 'pool-water');
  }, [data.slabs, scene.pools]);
  function framePool() {
    const r = rig.current, cv = canvas.current;
    if (!r || !cv) return;
    const water = waterSlabs.find(s => s.id === selectedId) ?? waterSlabs[0];
    if (!water) return;
    const pad = r.model.grade?.pads.get(water.id);
    const place = poolDeckShot(water, (x, y) => pad ?? r.model.groundAt(x, y));
    if (!place) return;
    pushPose();
    checkToken.current++;
    lift.current = place.lift;
    r.camera.fov = place.fovDeg;
    lens(r.camera, cv.clientWidth, cv.clientHeight);
    r.controls.minDistance = 0.55;
    r.controls.maxPolarAngle = 2.05;
    r.camera.position.set(place.position[0], place.position[2], -place.position[1]);
    r.controls.target.set(place.target[0], place.target[2], -place.target[1]);
    lastShot.current = { shot: 'pool', ...place };
    setShotNote(null);
    setSightNote(null);
    setShotStamp(n => n + 1);
    mark('camera', { requested: 'pool', shown: 'pool', revision: scene.identity.planRevision });
    r.controls.update();
    r.request();
  }

  const openedReference = useRef(false);
  useEffect(() => {
    const first = referenceStudy?.views[0];
    if (!painted || !first || openedReference.current) return;
    openedReference.current = true;
    frameStudy(first);
  }, [painted, referenceStudy]);

  const focusBuildingRef = useRef<(id: string) => void>(() => undefined);
  const frame = useCallback((shot: Shot | 'fit', opts: { record?: boolean; subjectId?: string } = {}) => {
    const r = rig.current;
    if (!r) return;
    if (opts.record !== false) pushPose();
    // the level a camera centres on: the main building's pad, or the ground at the middle of the parcel
    const padOf = (c: { x: number; y: number }) => prominentSubject(r.model.ground.subjects)?.base ?? r.model.groundAt(c.x, c.y);
    const t = r.controls.target;
    if (shot === 'fit') {
      checkToken.current++;
      // Fit site, the rescue (navigation audit 11-27): always an elevated view that holds the whole
      // parcel and what is built on it, from the direction the camera faces now. From an eye-level
      // street camera that means rising to the aerial; the label says Fit site, not the shot before.
      const dx = r.camera.position.x - t.x, dy = t.z - r.camera.position.z;
      const az = Math.hypot(dx, dy) > 1e-3 ? (Math.atan2(dx, -dy) * 180) / Math.PI : aerial.current;
      lift.current = 1;
      r.camera.fov = AERIAL_FOV;
      const cvFit = canvas.current;
      if (cvFit) lens(r.camera, cvFit.clientWidth, cvFit.clientHeight);
      r.controls.minDistance = 8;
      r.controls.maxPolarAngle = Math.PI / 2;
      const camera = aerialShot(r.model.focus, az, r.camera.aspect, padOf(r.model.focus), r.review ? 32 : 28);
      t.set(camera.target[0], camera.target[2], -camera.target[1]);
      r.camera.position.set(camera.position[0], camera.position[2], -camera.position[1]);
      lastShot.current = { shot: 'fit', ...camera, basis: 'Fit site: the whole parcel, from the current direction' };
      setShotNote(null);
      setSightNote(null);
    } else {
      // Street arrival: a person's eye on the approach, with a clear line to the building
      // (render3d/shots). Where no such place is found the view says so and keeps the aerial.
      const cv = canvas.current;
      const picture = cv ? cv.clientWidth / Math.max(1, cv.clientHeight) : r.camera.aspect;
      const { subjects, obstacles, streetRoads, driveRoads, trees, approaches, foreground, garagePavementAt } = r.model.ground;
      const roads = shot === 'site-drive' ? driveRoads : streetRoads;
      const chosen = opts.subjectId ?? selectedRef.current;
      // 3D-9: Front entry frames a home, never a provisional pad / empty lot outline
      const withHome = new Set(subjects.filter(isArchitecturalSubject).map(s => s.id));
      const homeApproaches = approaches.filter(a => withHome.has(a.building));
      const chosenOk = chosen && withHome.has(chosen) ? chosen : undefined;
      const house = chosenOk ?? (previewHouse.current && withHome.has(previewHouse.current) ? previewHouse.current : undefined)
        ?? prominentSubject(subjects)?.id;
      let entranceWalks = house ? homeApproaches.filter(a => a.building === house) : homeApproaches;
      const placesFor = (walks: typeof approaches) => shot === 'approach' ? approachShots(walks, subjects, obstacles, trees, r.model.groundAt, foreground, picture)
        : shot === 'garage' ? approachShots(walks, subjects, obstacles, trees, r.model.groundAt, foreground, picture, 'apron', garagePavementAt)
        : (shot === 'street' || shot === 'site-drive') ? streetShots(subjects, obstacles, roads, picture, trees, r.model.groundAt, foreground, house) : [];
      let candidates = placesFor(entranceWalks);
      // The Lanes on its master parcel (audit 99ebcc9): the house in view had its entry hidden from every point on its
      // walk, and the view fell back to the aerial although twelve other homes had a clear entry. The view now shows
      // another home's entry and says whose it is.
      let widenedFrom: string | null = null;
      if (!candidates.length && house && (shot === 'approach' || shot === 'garage')) {
        const others = placePool(homeApproaches, house);
        const found = placesFor(others);
        if (found.length) { candidates = found; entranceWalks = others; widenedFrom = house; }
      }
      // The camera goes to the best place found on the plan at once; then each place is checked against
      // the picture it actually draws (audit eb378b1): how much of the building is in frame and in view,
      // and what hides the rest. That check runs after this frame, so the page answers the click first.
      const first = candidates[0] ?? null;
      const close = shot === 'approach' || shot === 'garage';
      r.controls.minDistance = first && close ? 0.55 : 8;
      r.controls.maxPolarAngle = first && close ? 2.05 : Math.PI / 2;
      const asked = shot === 'site-drive' ? 'Site drive view' : shot === 'street' ? 'Mapped street view' : shot === 'garage' ? 'Garage view' : 'Front entry view';
      setSightNote(null);
      setShotNote((shot === 'street' || shot === 'site-drive' || close) && !first
        ? `${asked} requested · showing the aerial instead: ${shot === 'site-drive' ? 'no clear eye-level view was found along the modeled drive' : shotUnavailableReason(shot, subjects, roads, entranceWalks)}.`
        : null);
      const token = ++checkToken.current;
      if (first) {
        placeArrival(r, shot, first, null);
        const placedAt = r.camera.position.clone();
        // after the new view has been drawn once
        requestAnimationFrame(() => setTimeout(() => {
          const rr = rig.current;
          if (!rr || token !== checkToken.current || lastShot.current?.shot !== shot || rr.camera.position.distanceTo(placedAt) > 1e-3) return;
          const checked = checkPlaces(rr, candidates, canvas.current, close);
          if (checked.shot) {
            placeArrival(rr, shot, checked.shot, checked);
            const widened = widenedFrom && checked.shot.subject !== widenedFrom
              ? `${asked}: ${buildingLabel(widenedFrom)}'s ${shot === 'garage' ? 'garage' : 'entry'} is hidden from every point on its ${shot === 'garage' ? 'drive' : 'walk'} (neighbouring buildings, trees or ground); this is ${buildingLabel(checked.shot.subject)}'s.`
              : null;
            setShotNote(widened ?? (checked.shot.framedShare != null && checked.shot.framedShare < 0.98 && checked.seen
              ? `${asked}: ${buildingLabel(checked.shot.subject)} is longer than one eye-level picture from the street holds; this place shows about ${Math.round(checked.seen.framed * 100)}% of it${checked.quality === 'partial' ? `, ${Math.round(checked.seen.visible * 100)}% of that unobstructed` : ''}. The aerial shows it whole.`
              : checked.quality === 'partial' && checked.seen
              ? `${asked}: the best eye-level place found still has ${buildingLabel(checked.shot.subject)} partly hidden (${Math.round(checked.seen.visible * 100)}% visible).`
              : null));
          } else {
            if (opts.subjectId) {
              focusBuildingRef.current(opts.subjectId);
              return;
            }
            placeAerial(rr, 'iso');
            rr.controls.minDistance = 8;
            rr.controls.maxPolarAngle = Math.PI / 2;
            setShotNote(`${asked} requested · showing the aerial instead: ${checked.why ?? 'no eye-level place shows the building'}.`);
          }
          setShotStamp(n => n + 1);
          mark('camera', { requested: shot, shown: lastShot.current?.shot ?? null, revision: sceneNow.current.identity.revision, checked: checked.quality });
          rr.controls.update();
          rr.request();
        }, 0));
      } else {
        placeAerial(r, shot);
      }
    }
    setShotStamp(s => s + 1);
    mark('camera', { requested: shot, shown: lastShot.current?.shot ?? null, revision: scene.identity.revision });
    r.controls.update();
    r.request();
  }, []);

  const turn = useCallback((deg: number) => {
    const r = rig.current;
    if (!r) return;
    const off = r.camera.position.clone().sub(r.controls.target).applyAxisAngle(new THREE.Vector3(0, 1, 0), (deg * Math.PI) / 180);
    r.camera.position.copy(r.controls.target).add(off);
    r.controls.update();
    r.request();
    adjusted(`turned ${deg > 0 ? 'right' : 'left'} ${Math.abs(deg)}°`);
  }, []);

  // Focus selection: the selected building framed, the orbit turning around it, from the direction the
  // camera faces now; the view before is kept for Previous view (navigation audit 11-27)
  const focusBuilding = useCallback((id: string | null | undefined) => {
    const r = rig.current;
    const pick = id ? r?.model.pick.find(m => m.userData.id === id) : undefined;
    if (!r || !pick) return;
    pushPose();
    checkToken.current++;
    const box = new THREE.Box3().setFromObject(pick);
    const centre = box.getCenter(new THREE.Vector3());
    const radius = Math.max(4, box.getSize(new THREE.Vector3()).length() / 2);
    const dir = r.camera.position.clone().sub(r.controls.target);
    if (dir.lengthSq() < 1e-6) dir.set(0, 1, 1);
    dir.normalize();
    // never below the eaves: a focus from an eye-level camera lifts to look down on the building
    if (dir.y < 0.35) { dir.y = 0.35; dir.normalize(); }
    const distance = (radius * 1.25) / Math.sin((r.camera.fov * Math.PI) / 360 * Math.min(1, r.camera.aspect));
    r.controls.target.copy(centre);
    // From the direction the camera faces now, unless planting or a neighbour hides the building from
    // there (audit eb378b1: trees in front of the porch in Focus): then the nearest turn round it that
    // shows it, measured on the drawn picture (render3d/visibility).
    const subject = r.model.ground.subjects.find(s => s.id === id);
    let seen: Seen | null = null, turnedDeg = 0;
    const tryTurn = (deg: number): Seen | null => {
      r.camera.position.copy(centre).addScaledVector(dir.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), (deg * Math.PI) / 180), distance);
      r.camera.lookAt(centre);
      r.camera.updateMatrixWorld(true);
      return subject ? measureSeen(r.stage.renderer, r.model.root, r.camera, { id: subject.id!, outline: subject.points, base: subject.base ?? 0 }) : null;
    };
    try {
      let best: { deg: number; seen: Seen } | null = null;
      const f0 = performance.now();
      for (const deg of subject ? [0, 30, -30, 60, -60, 90, -90, 135, -135, 180] : []) {
        const s = tryTurn(deg);
        if (s && (!best || s.visible > best.seen.visible)) best = { deg, seen: s };
        if (s && s.visible >= 0.75) break;
        // a device that draws slowly checks fewer directions rather than freezing the page
        if (performance.now() - f0 > 2500) break;
      }
      if (best) { seen = best.seen; turnedDeg = best.deg; }
    } catch (err) {
      console.warn('[render] the focus check could not draw; keeping the current direction.', err);
    }
    r.camera.position.copy(centre).addScaledVector(dir.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), (turnedDeg * Math.PI) / 180), distance);
    r.controls.minDistance = 2;
    r.controls.update();
    const label = buildingLabel(id ?? undefined);
    const how = turnedDeg ? `; moved ${Math.abs(turnedDeg)}° round it from the current direction, where it was hidden` : '';
    lastShot.current = {
      shot: 'focus', basis: `Focused on ${label}: the orbit turns around it${how}${seen ? `; ${seenWords(seen, label)}` : ''}`,
      position: [r.camera.position.x, -r.camera.position.z, r.camera.position.y], target: [centre.x, -centre.z, centre.y], fovDeg: r.camera.fov,
      ...(id ? { subject: id } : {}),
      ...(seen ? { seen: { ...seen, tried: 1, quality: seen.visible >= 0.6 ? 'good' : 'partial' } } : {}),
    };
    setShotNote(null);
    setSightNote(null);
    setShotStamp(n => n + 1);
    r.request();
  }, [pushPose, scene]);
  focusBuildingRef.current = focusBuilding;
  const focusSelected = useCallback(() => focusBuilding(selectedRef.current), [focusBuilding]);

  // build the model and the stage when the plan changes
  useEffect(() => {
    const el = host.current, cv = canvas.current;
    if (!el || !cv) return;
    setExteriorFailures(data.portfolioExteriors?.length ? null : []);
    // Paint the fallback crowns first. The detailed trees arrive later without replacing the
    // renderer, camera, tile layer, or the rest of the site model.
    let model: SiteModel, stage: Stage;
    let pendingModel: SiteModel | undefined;
    const light = quality === 'light';
    const reviewLook = look === 'review' && !present;
    const progressive = budgetViewport(scene.buildings.length, light, reviewLook);
    const started = performance.now();
    const modelKey = JSON.stringify([light, reviewLook, planLines && !present, usePavers, groundBasis === 'existing', googleActive, groundMeshSwitch({})]);
    const detail = { build: BUILD_SHA, revision: scene.identity.planRevision, quality,
      buildings: scene.buildings.length, features: elements.length };
    if (webGL2Available() === false) {
      mark('3d-unavailable', { ...detail, phase: 'capability' });
      fail.current(new Error('WebGL is unavailable'));
      return;
    }
    mark('3d-building', detail);
    // The cleanup is filled in once the model exists. Until then, dropping the view only stops the build.
    let alive = true;
    const releaseHolder: { current: () => void } = { current: () => { alive = false; } };
    void (async () => {
    try {
      const review = look === 'review' && !present;
      const staged = await stageSiteBuild({
        active: () => alive,
        yieldFrame: () => new Promise(resolve => { requestAnimationFrame(() => resolve()); }),
        onPhase: phase => { if (alive) setBuildPhase(phase); },
        grade: () => { gradeMassingSite(data); },
        build: () => {
          // a model of this plan built this way before, kept when its view went away (modelPark.ts)
          const parked = modelPark.take(data, modelKey);
          if (parked) mark('3d-model-reused', detail);
          const next = pendingModel = parked ?? buildSiteModel(data, {
            light, interactive: true, review, planLines: planLines && !present, alleyPavers: usePavers, existingGround: groundBasis === 'existing',
            ...(googleActive ? { photoSurroundings: true } : {}),
          });
          const nextStage = createStage(cv, next, { width: Math.max(2, el.clientWidth), height: Math.max(2, el.clientHeight), preserve: true, light, studio: review, residential: !!data.authoredHomes?.length, depthFit: !googleActive,
            ...(progressive ? { waitForCameraIdle: () => waitForStillCamera() } : {}) });
          return { model: next, stage: nextStage };
        },
      });
      if (!staged || !alive) {
        staged?.stage.dispose();
        staged?.model.releaseGpu();
        staged?.model.dispose();
        return;
      }
      model = staged.model;
      stage = staged.stage;
    } catch (err) {
      pendingModel?.dispose();
      mark('3d-unavailable', { ...detail, phase: 'initialization' });
      fail.current(err instanceof Error ? err : new Error(String(err)));
      return;
    }
    const loseContext = (event: Event) => {
      event.preventDefault();
      mark('3d-context-lost', detail);
      fail.current(new Error('WebGL context lost'));
    };
    cv.addEventListener('webglcontextlost', loseContext);
    const E = model.extent;
    const camera = new THREE.PerspectiveCamera(AERIAL_FOV, Math.max(0.1, el.clientWidth / Math.max(1, el.clientHeight)), 0.305, Math.max(googleActive ? 22000 : 609.6, E * 80));
    const controls = new OrbitControls(camera, cv);
    controls.enableDamping = true;
    controls.dampingFactor = ORBIT_DAMPING;
    controls.maxPolarAngle = Math.PI / 2;
    controls.minDistance = 8;
    controls.maxDistance = E * 12;
    let raf = 0;
    let frames = 0;
    let active = true;
    let lastCameraChange = -Infinity;
    let dragging = false;
    let moving = false;
    let settle: ReturnType<typeof setTimeout> | undefined;
    const idleWaiters = new Map<ReturnType<typeof setTimeout>, (idle: boolean) => void>();
    const waitForStillCamera = (): Promise<boolean> => {
      if (!active) return Promise.resolve(false);
      if (frames > 0 && !dragging && !moving && performance.now() - lastCameraChange >= CAMERA_IDLE_MS) return Promise.resolve(true);
      return new Promise(resolve => {
        const timer = setTimeout(() => {
          idleWaiters.delete(timer);
          void waitForStillCamera().then(resolve);
        }, 95);
        idleWaiters.set(timer, resolve);
      });
    };
    const refineVegetation = async () => {
      try {
        if (reviewLook || !(await loadTreeKit()) || !(await waitForStillCamera())) return;
        const swapped = await model.refreshVegetation(waitForStillCamera);
        if (!active) return;
        if (swapped) {
          el.dataset.vegetation = 'detailed';
          stage.invalidateShadows();
          request();
          mark('3d-vegetation-updated', detail);
        }
        if (!swapped) await model.ready;
        if (active && model.hasDetailedVegetation()) {
          markOnce(`render-full|${scene.identity.revision}|${quality}`, 'rendering-textures-ready', { revision: scene.identity.revision, quality });
        }
      } catch (err) {
        console.warn('[render] Could not refine the vegetation; retaining the existing scene.', err);
      }
    };
    // frame times for diagnosis (?debug=render): moving = rAF to rAF while the camera moves; settled = the settled pass's own time
    const movingLog = new FrameLog(), settledLog = new FrameLog();
    let lastFrameAt: number | null = null;
    const draw = () => {
      raf = 0;
      // a frame before the sun is placed would be drawn in the dark and thrown away
      if (!rig.current?.lit) return;
      const t = performance.now();
      if (progressive) controls.dampingFactor = !dragging && lastFrameAt != null ? elapsedDamping(t - lastFrameAt) : ORBIT_DAMPING;
      controls.update();
      try {
        if (progressive) moving = isMotionFrame(frames, dragging, lastCameraChange, t);
        if (moving && lastFrameAt != null) movingLog.add(t - lastFrameAt);
        lastFrameAt = moving ? t : null;
        const tiles = google.current;
        if (googleActive && tiles) {
          if (tiles.group.parent !== stage.scene) stage.scene.add(tiles.group);
          try { tiles.update(camera, stage.renderer, moving); }
          catch { setGoogleError('Google 3D could not be rendered on this device.'); }
        }
        stage.render(camera, moving);
        if (dragging && orbitStartedAt != null && firstOrbitFrameAt == null) firstOrbitFrameAt = performance.now();
        if (!moving) settledLog.add(performance.now() - t);
        // the contact shadows fade in over a few frames after a stop
        if (!moving && stage.settling()) request();
        // the first frame actually painted, not the moment the model was handed over (audit cf4f0e8)
        if (frames === 0) {
          if (progressive) {
            lastCameraChange = performance.now();
            scheduleSettle();
          }
          el.dataset.vegetation = model.hasDetailedVegetation() ? 'detailed' : 'initial';
          setPainted(true);
          mark('3d-first-frame', { ...detail, ms: Math.round(performance.now() - started) });
          void refineVegetation();
        }
        if (frames === 0) markOnce(`3d|${scene.identity.revision}`, '3d-interactive', { revision: scene.identity.revision, buildings: scene.buildings.length, look: reviewLook ? 'review' : 'rendering' });
        if (frames++ < 3 && (window as unknown as { __renderDebug?: boolean }).__renderDebug) console.info(`[time] frame ${frames}: ${Math.round(performance.now() - t)} ms`);
      } catch (err) {
        fail.current(err instanceof Error ? err : new Error(String(err)));
      }
    };
    const request = () => { if (!raf) raf = requestAnimationFrame(draw); };
    const scheduleSettle = () => {
      clearTimeout(settle);
      if (!dragging) settle = setTimeout(() => { moving = false; request(); }, progressive ? CAMERA_IDLE_MS : 160);
    };
    let orbitStartedAt: number | null = null;
    let firstOrbitFrameAt: number | null = null;
    const startMoving = () => {
      clearTimeout(settle); dragging = true; moving = true; controls.dampingFactor = ORBIT_DAMPING;
      orbitStartedAt = performance.now(); firstOrbitFrameAt = null; movingLog.clear(); lastFrameAt = null;
    };
    const stopMoving = () => {
      dragging = false; scheduleSettle();
      if (orbitStartedAt != null) mark('3d-orbit-sample',{
        ...detail,durationMs:Math.round(performance.now()-orbitStartedAt),
        responseMs:firstOrbitFrameAt==null?null:Math.round(firstOrbitFrameAt-orbitStartedAt),
        frameTimes:movingLog.stats(),
      });
      orbitStartedAt=null;
    };
    // ?debug=render: what is drawn, frame times, and the same pose through the moving and the settled pass (rendering brief 11-29)
    const debugRender = typeof window !== 'undefined' && (new URLSearchParams(window.location.search).get('debug') === 'render' || !!(window as unknown as { __renderDebug?: boolean }).__renderDebug);
    if (debugRender) {
      const grab = (mode: 'moving' | 'settled', w = 480) => {
        stage.render(camera, mode === 'moving');
        const src = stage.renderer.domElement;
        const c = document.createElement('canvas');
        c.width = w; c.height = Math.max(1, Math.round((src.height / Math.max(1, src.width)) * w));
        const ctx = c.getContext('2d')!;
        ctx.drawImage(src, 0, 0, c.width, c.height);
        return { pixels: ctx.getImageData(0, 0, c.width, c.height).data, url: c.toDataURL('image/png') };
      };
      (window as unknown as { __ppRender?: unknown }).__ppRender = {
        info: () => ({ ...stage.diagnostics(), frames: { moving: movingLog.stats(), settled: settledLog.stats() } }),
        resetFrames: () => { movingLog.clear(); settledLog.clear(); },
        // a capture's exact pose (camera and target in scene units), for comparing a fix against an owner's screenshot
        setPose: (position: [number, number, number], target: [number, number, number]) => {
          camera.position.set(...position); controls.target.set(...target); controls.update(); request();
        },
        pose: () => ({ position: camera.position.toArray(), target: controls.target.toArray() }),
        // the scene's input, to rebuild it with named parts (buildSiteModel(data, { keepParts: true })) while diagnosing a look
        data: () => data,
        setMovingPath: (p: 'direct' | 'composer') => stage.setMovingPath(p),
        // the camera searches' inputs, in metres east and north of the site origin (a reproducible fixture for a shot)
        cameraInputs: () => {
          const g = rig.current?.model.ground;
          return g ? { subjects: g.subjects, obstacles: g.obstacles, roads: g.roads, trees: g.trees, foreground: g.foreground, approaches: g.approaches } : null;
        },
        compare: (width?: number) => {
          // the same pose: a moving frame, then each settled frame until the contact shadows are fully in
          // (width: read back at that many pixels across, e.g. the drawing buffer's, for a 100% crop)
          const w = width && width > 0 ? Math.round(width) : 480;
          const m = grab('moving', w);
          const steps = [grab('settled', w)];
          while (stage.settling() && steps.length < 8) steps.push(grab('settled', w));
          const st = steps[steps.length - 1]!;
          request();
          let prev = m.pixels;
          const largestStep = steps.reduce((worst, f) => { const d = pixelDiff(prev, f.pixels); prev = f.pixels; return d.mean > worst.mean ? d : worst; }, { mean: 0, changedShare: 0 });
          return { moving: pixelMeans(m.pixels), settled: pixelMeans(st.pixels), diff: pixelDiff(m.pixels, st.pixels), largestStep, settleFrames: steps.length, movingUrl: m.url, settledUrl: st.url };
        },
      };
    }
    controls.addEventListener('change', () => {
      lastCameraChange = performance.now();
      if (progressive) scheduleSettle();
      request();
    });
    controls.addEventListener('start', startMoving);
    controls.addEventListener('end', stopMoving);
    // a hand move after a preset makes it a custom view (the label follows the camera)
    let startPose = '';
    const poseKey = () => [...camera.position.toArray(), ...controls.target.toArray()].map(v => v.toFixed(2)).join(',');
    controls.addEventListener('start', () => { startPose = poseKey(); });
    controls.addEventListener('end', () => { if (poseKey() !== startPose) adjustedRef.current('moved by hand'); });
    // zoom toward the point under the cursor; Space+drag pans, as right-drag does (navigation audit 11-27)
    controls.zoomToCursor = true;
    const ORBIT_BUTTONS = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
    const PAN_BUTTONS = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
    controls.mouseButtons = { ...ORBIT_BUTTONS };
    const typingIn = (t: EventTarget | null) => t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || (t instanceof HTMLElement && t.isContentEditable);
    const spaceDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat || typingIn(e.target) || !el.matches(':hover')) return;
      e.preventDefault();
      controls.mouseButtons = { ...PAN_BUTTONS };
      el.style.cursor = 'grab';
    };
    const spaceUp = (e: KeyboardEvent) => { if (e.code === 'Space') { controls.mouseButtons = { ...ORBIT_BUTTONS }; el.style.cursor = ''; } };
    const spaceReset = () => { controls.mouseButtons = { ...ORBIT_BUTTONS }; el.style.cursor = ''; };
    window.addEventListener('keydown', spaceDown);
    window.addEventListener('keyup', spaceUp);
    window.addEventListener('blur', spaceReset);
    let measuredW = Math.max(2, el.clientWidth), measuredH = Math.max(2, el.clientHeight);
    const ro = new ResizeObserver(() => {
      const w = Math.max(2, el.clientWidth), h = Math.max(2, el.clientHeight);
      if (w === measuredW && h === measuredH) return;
      measuredW = w; measuredH = h;
      stage.setSize(w, h);
      // keeps the street view's lens shift when the window changes size
      lens(camera, w, h);
      request();
    });
    ro.observe(el);
    // a click that is not a drag picks a building; in street view a drag looks around and a click walks
    let down: [number, number] | null = null;
    let lookFrom: [number, number] | null = null;
    const onDown = (e: PointerEvent) => { down = [e.clientX, e.clientY]; lookFrom = [e.clientX, e.clientY]; };
    const onWalkMove = (e: PointerEvent) => {
      if (walkMoveRef.current.mode !== 'walking' || !lookFrom || !down || !(e.buttons & 1)) return;
      if (Math.hypot(e.clientX - down[0], e.clientY - down[1]) <= 4) return;
      walkMoveRef.current.look(e.clientX - lookFrom[0], e.clientY - lookFrom[1]);
      lookFrom = [e.clientX, e.clientY];
    };
    const onWalkWheel = (e: WheelEvent) => {
      if (walkMoveRef.current.mode !== 'walking') return;
      e.preventDefault();
      walkMoveRef.current.zoom(e.deltaY);
    };
    const onUp = (e: PointerEvent) => {
      const click = !!down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) <= 4;
      lookFrom = null;
      if (walkMoveRef.current.mode !== 'off') { if (click) walkMoveRef.current.pointAt(e.clientX, e.clientY); return; }
      if (!down || !click || !select.current) return;
      const b = cv.getBoundingClientRect();
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1), camera);
      const hit = ray.intersectObjects(model.pick, false)[0];
      select.current((hit?.object.userData.id as string | undefined) ?? null);
    };
    cv.addEventListener('pointerdown', onDown);
    cv.addEventListener('pointerup', onUp);
    cv.addEventListener('pointermove', onWalkMove);
    cv.addEventListener('wheel', onWalkWheel, { passive: false });
    rig.current = { lit: false, review: look === 'review' && !present, stage, model, camera, controls, request, highlight: null, google: googleActive };
    const displayingExisting = groundBasis === 'existing' && !!data.terrain;
    setGraded(!displayingExisting && model.grade?.grading ? (model.grade.grading.streets?.length ? 'streets' : 'site') : false);
    // what ground this model stands on, for a reader of the page and for the regression runner
    setGround(displayingExisting
      ? { kind: 'existing', source: data.terrain?.source, conceptPadsRetained: true }
      : model.grade ? { kind: model.grade.grading ? 'graded' : 'survey', ...(model.grade.grading ?? {}), pads: model.grade.padList.length } : { kind: 'flat' });
    const modelRevision = revision.current;
    // Back from another tab. OrbitControls uses x/up/-north, while shot metadata uses x/north/up.
    if (!stood.current && viewKey) {
      const kept = recall3D(viewKey);
      if (kept && kept.revision === modelRevision) {
        stood.current = { revision: kept.revision, review: kept.review, position: new THREE.Vector3(...kept.position), target: new THREE.Vector3(...kept.target), fov: kept.fov };
        lift.current = kept.lift ?? 1;
        controls.minDistance = kept.minDistance ?? controls.minDistance;
        controls.maxPolarAngle = kept.maxPolarAngle ?? controls.maxPolarAngle;
        if (kept.shot && kept.basis) {
          const [x, y, z] = kept.position, [tx, ty, tz] = kept.target;
          lastShot.current = { shot: kept.shot, basis: kept.basis, position: [x, -z, y], target: [tx, -tz, ty], fovDeg: kept.fov,
            lift: lift.current, ...(kept.leftPreset ? { leftPreset: kept.leftPreset } : {}),
          };
          setShotStamp(n => n + 1);
        }
      }
    }
    const was = stood.current;
    const reviewNow = look === 'review' && !present;
    const placed = lastShot.current?.shot;
    if (was && (was.revision === modelRevision || (was.scheme === scene.identity.key && (was.compare || homeCompare)))) {
      if (lastShot.current?.shot === 'approach' || lastShot.current?.shot === 'garage' || lastShot.current?.shot === 'pool') {
        controls.minDistance = 0.55;
        controls.maxPolarAngle = 2.05;
      }
      camera.position.copy(was.position);
      controls.target.copy(was.target);
      camera.fov = was.fov;
      lens(camera, Math.max(2, el.clientWidth), Math.max(2, el.clientHeight));
      controls.update();
      // A look change keeps the camera, as the user left it (handoff 11-27). What it now sees is
      // measured against this model: Review plants no trees, Rendering does. The stated basis says
      // so, and a clear view is offered rather than taken.
      if (was.review !== reviewNow && (placed === 'street' || placed === 'site-drive' || placed === 'approach' || placed === 'garage') && lastShot.current) {
        const eye: [number, number] = [camera.position.x, -camera.position.z];
        const aim = aimedSubject([controls.target.x, -controls.target.z], model.ground.subjects);
        const seen = aim ? sightReport(eye, aim, model.ground.trees) : { trees: 0, clearShare: 1 };
        const clearPct = Math.round(seen.clearShare * 100);
        const kept = lastShot.current.basis.replace(/; \d+ trees? in the line of sight$/, '').replace(/, clear line of sight/, '');
        lastShot.current = { ...lastShot.current, basis: `${kept}; kept from ${reviewNow ? 'Rendering' : 'Review'}: ${seen.trees} tree${seen.trees === 1 ? '' : 's'} in the line of sight in this look, ${clearPct}% of the building's sight lines clear` };
        setSightNote(seen.trees > 0 ? { trees: seen.trees, clearPct, shot: placed } : null);
      }
    } else {
      frame('iso', { record: false });
    }
    walkMoveRef.current.resume();
    setReady(true);
    setBuilt(n => n + 1);
    const refresh = () => { if (active) request(); };
    void model.portfolioReady.then(() => {
      if (!active) return;
      setExteriorFailures([...model.portfolioMeshFailures]);
      stage.invalidateShadows();
      request();
    });
    void model.ready.then(() => {
      if (!active) return;
      stage.invalidateShadows();
      request();
      // the planted model with its pictures arrived: the first full Rendering frame (Review is marked above)
      if (look !== 'review' || present) markOnce(`render|${scene.identity.revision}|${quality}`, 'rendering-frame', { revision: scene.identity.revision, quality, present });
    }).catch(() => { /* separately logged in the material-refinement path */ });
    void Promise.all([stage.ready, model.ready]).then(() => {
      if (!active) return;
      mark('3d-materials-settled', { ...detail, ms: Math.round(performance.now() - started) });
      refresh();
    }).catch(error => {
      if (active) {
        console.warn('[3D] Material refinement failed. Keeping the usable geometry.', error);
        refresh();
      }
    });
    releaseHolder.current = () => {
      active = false;
      for (const [timer, finish] of idleWaiters) { clearTimeout(timer); finish(false); }
      idleWaiters.clear();
      clearTimeout(settle);
      stood.current = { revision: modelRevision, scheme: scene.identity.key, ...(homeCompare == null ? {} : { compare: homeCompare }), review: reviewLook, position: camera.position.clone(), target: controls.target.clone(), fov: camera.fov };
      // A new mount starts in orbit mode. Leave Street view just as Esc would, at the previous pose.
      const orbit = walker.current ? previous.current[previous.current.length - 1] : undefined;
      const shot = orbit ? orbit.shot : lastShot.current;
      if (viewKey && shot?.shot !== 'walk') remember3D(viewKey, {
        revision: modelRevision, review: reviewLook,
        lift: orbit?.lift ?? lift.current, fov: orbit?.fov ?? camera.fov,
        minDistance: walkKept.current?.minDistance ?? controls.minDistance,
        maxPolarAngle: walkKept.current?.maxPolarAngle ?? controls.maxPolarAngle,
        position: (orbit?.position ?? camera.position).toArray() as [number, number, number],
        target: (orbit?.target ?? controls.target).toArray() as [number, number, number],
        ...(shot ? { shot: shot.shot, basis: shot.basis } : {}),
        ...(shot?.leftPreset ? { leftPreset: shot.leftPreset } : {}),
      });
      setReady(false);
      setPainted(false);
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      cv.removeEventListener('webglcontextlost', loseContext);
      cv.removeEventListener('pointerdown', onDown);
      cv.removeEventListener('pointerup', onUp);
      cv.removeEventListener('pointermove', onWalkMove);
      cv.removeEventListener('wheel', onWalkWheel);
      controls.dispose();
      window.removeEventListener('keydown', spaceDown);
      window.removeEventListener('keyup', spaceUp);
      window.removeEventListener('blur', spaceReset);
      if (google.current?.group.parent === stage.scene) google.current.group.removeFromParent();
      // the selection tint is the view's, not the model's
      const tint = rig.current?.highlight;
      if (tint) { tint.removeFromParent(); (tint.material as THREE.Material).dispose(); }
      // kept for the way back (modelPark.ts): its graphics memory is freed while the stage that drew it still exists
      model.releaseGpu();
      stage.dispose();
      modelPark.park(data, modelKey, model);
      rig.current = null;
    };
    })();
    return () => releaseHolder.current();
  }, [data, frame, lens, quality, look, present, planLines, usePavers, googleActive, groundBasis, viewKey]);

  // Keep one tiles session through stage rebuilds (look, materials, quality) on this parcel.
  useEffect(() => {
    if (!googleActive) return;
    let live = true;
    setGoogleCredits(null);
    const failTiles = (reason: string) => { if (live) setGoogleError(reason); };
    void import('./googleTiles').then(({ clipRing, createGoogleTiles: create }) => {
      if (!live || !rig.current) return;
      const ring = clipRing(JSON.parse(googleRing) as number[][]);
      if (!ring.length) { failTiles('No usable parcel boundary for Google 3D.'); return; }
      const model = rig.current.model;
      google.current = create({
        key: GOOGLE_KEY, lat: googleLat, lon: googleLon, ring,
        surveyZeroFt: model.grade?.terrain.zeroFt,
        groundAt: googleSurvey.current?.heightAt ?? model.groundAt,
        request: () => { if (live) rig.current?.request(); },
        ready: credits => { if (live) setGoogleCredits(credits); },
        fail: failTiles,
      });
      rig.current.request();
    }).catch(() => failTiles('Google 3D could not be initialized.'));
    return () => {
      live = false;
      google.current?.dispose();
      google.current = null;
    };
  }, [googleActive, googleLat, googleLon, googleRing]);

  // Home designs → 3D: frame the previewed house once per token after the model includes it.
  // Do not re-frame on later rebuilds of the same token (avoids fighting the user).
  const framedHomeToken = useRef(0);
  useEffect(() => {
    if (!ready) return;
    const r = rig.current;
    if (!r) return;
    const pending = pendingHomeFocus({
      id: focusHomeId, token: focusHomeToken, framedToken: framedHomeToken.current,
      authored: data.authoredHomes ?? [], subjects: r.model.ground.subjects,
    });
    if (!pending) return;
    frame('street', { subjectId: pending.id });
    // Some valid lots don't have a defensible street camera. Keep the preview
    // tied to the selected house instead of jumping out to the full site.
    if (lastShot.current?.shot !== 'street' || lastShot.current.subject !== pending.id) focusBuilding(pending.id);
    framedHomeToken.current = pending.token;
  }, [ready, built, focusHomeToken, focusHomeId, frame, focusBuilding, data.authoredHomes]);

  useEffect(() => {
    const r = rig.current;
    if (!r || !ready) return;
    const [dx, dy, dz] = sun.direction;
    // below the horizon the view keeps a low sun rather than going dark
    r.stage.setSun(sun.altitudeDeg > 4 ? [-dx, -dy, -dz] : [-dx, -dy, 0.08]);
    r.lit = true;
    r.request();
  }, [sun, ready, built]);

  // the selected building: a warm tint over its solid
  useEffect(() => {
    const r = rig.current;
    if (!r || !ready) return;
    if (r.highlight) {
      r.highlight.removeFromParent();
      (r.highlight.material as THREE.Material).dispose();
      r.highlight = null;
    }
    const target = selectedId ? r.model.pick.find(m => m.userData.id === selectedId) : undefined;
    if (target && !homeCompare && r.review) {
      const mesh = new THREE.Mesh(target.geometry, new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.32, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      mesh.scale.setScalar(1.003);
      mesh.position.copy(target.position);
      r.model.root.add(mesh);
      r.highlight = mesh;
    }
    r.request();
  }, [selectedId, ready, built, homeCompare, look, present]);

  const captureView = useCallback(async <T,>(r: Rig, capture: (stage: Stage, cv: HTMLCanvasElement) => T | Promise<T>) => {
    const cv = canvas.current;
    if (!cv) throw new Error('Wait for the current scene before capturing.');
    if (!r.google) return capture(r.stage, cv);
    // Google imagery is live-only. Preserve the independent capture fallback.
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 5000);
    const ground = await loadSatelliteGround({
      origin: data.origin, extent: data.extent, contextPolygons: data.contextPolygons,
      token: MAPBOX_TOKEN, signal: ac.signal,
    }).catch(() => null).finally(() => clearTimeout(timer));
    let model: SiteModel | undefined, stage: Stage | undefined;
    try {
      model = buildSiteModel(data, {
        light: quality === 'light', review: r.review, planLines: planLines && !present, alleyPavers: usePavers, existingGround: groundBasis === 'existing',
        ...(ground ? { satelliteSurroundings: ground } : {}),
      });
      stage = createStage(undefined, model, {
        width: Math.max(2, cv.clientWidth), height: Math.max(2, cv.clientHeight), preserve: true,
        pixelRatio: r.stage.renderer.getPixelRatio(), light: quality === 'light', studio: r.review,
        residential: !!data.authoredHomes?.length,
      });
      const [dx, dy, dz] = sun.direction;
      stage.setSun(sun.altitudeDeg > 4 ? [-dx, -dy, -dz] : [-dx, -dy, 0.08]);
      await Promise.all([stage.ready, model.ready]);
      if (rig.current !== r) throw new Error('The scene changed. Capture again from the current view.');
      return await capture(stage, stage.renderer.domElement);
    } finally {
      stage?.dispose();
      model?.dispose();
      ground?.dispose();
    }
  }, [data, planLines, present, quality, sun, usePavers, groundBasis]);

  async function captureComparison() {
    const r = rig.current, cv = canvas.current;
    if (!painted || !r || !cv) throw new Error('Wait for the live rendering before capturing a comparison.');
    const { cameraFromLiveView } = await import('./exportJob');
    if (rig.current !== r || canvas.current !== cv) throw new Error('The scene changed. Capture again from the current view.');
    const { camera, png } = await captureView(r, (stage, target) => {
      stage.render(r.camera);
      return { camera: cameraFromLiveView(r.camera, r.controls.target, target.width, target.height), png: target.toDataURL('image/png') };
    });
    if (!png.startsWith('data:image/png;base64,')) throw new Error('The renderer did not return an image.');
    const image = Uint8Array.from(atob(png.split(',')[1]!), c => c.charCodeAt(0));
    r.request();
    return { camera, image };
  }

  async function captureNativeStill() {
    const r = rig.current;
    if (!r || !painted) throw new Error('Wait for the current scene before capturing a still.');
    try { return await captureView(r, stage => stage.capture4k(r.camera)); }
    finally { if (rig.current === r) r.request(); }
  }

  const snapshot = useCallback(async (fileName?: string) => {
    const r = rig.current, cv = canvas.current;
    if (!r || !cv) return;
    setExportError(null);
    await captureView(r, (stage, target) => {
      const renderer = stage.renderer, before = renderer.getPixelRatio();
      const size = renderer.getSize(new THREE.Vector2());
      try {
        renderer.setPixelRatio(Math.min(3, before * 2));
        stage.setSize(size.x, size.y);
        stage.render(r.camera);
        const a = document.createElement('a');
        a.href = target.toDataURL('image/png');
        a.download = fileName || 'rendering.png';
        a.click();
      } finally {
        renderer.setPixelRatio(before);
        stage.setSize(size.x, size.y);
        r.request();
      }
    }).catch(() => {
      mark('3d-export-failed', { build: BUILD_SHA, revision: sceneNow.current.identity.planRevision, format: 'png' });
      setExportError('Could not save the 3D image. Try again from the current view.');
    });
  }, [captureView]);
  const [exportError, setExportError] = useState<string | null>(null);
  // The Export menu asks for the view as it is turned now.
  useEffect(() => {
    const save = (e: Event) => { window.dispatchEvent(new Event('pp:plan-exported')); void snapshot((e as CustomEvent<{ fileName?: string }>).detail?.fileName); };
    window.addEventListener('pp:save-3d-image', save);
    return () => window.removeEventListener('pp:save-3d-image', save);
  }, [snapshot]);

  // The photoreal pass: this view, repainted as a photograph by an image
  // model. The picture is sent to the app's own function; nothing else is.
  const [photo, setPhoto] = useState<{ status: 'idle' | 'working' | 'done' | 'error'; image?: string; model?: string; error?: string }>({ status: 'idle' });
  const makePhotoreal = useCallback(async () => {
    const r = rig.current, cv = canvas.current;
    if (!r || !cv) return;
    // a camera within 10 degrees of the ground is a street view
    const off = r.camera.position.clone().sub(r.controls.target);
    const view = Math.asin(Math.max(-1, Math.min(1, off.y / Math.max(1e-6, off.length())))) < (10 * Math.PI) / 180 ? 'street' : 'aerial';
    setPhoto({ status: 'working' });
    window.dispatchEvent(new Event('pp:plan-exported'));
    try {
      const image = await captureView(r, (stage, target) => { stage.render(r.camera); return canvasToJpeg(target); });
      const out = await requestPhotoreal({ image, view, style: archStyle, ...describeScene(scene) });
      setPhoto({ status: 'done', image: out.image, model: out.model });
    } catch (err) {
      setPhoto({ status: 'error', error: err instanceof Error ? err.message : String(err) });
    }
  }, [scene, archStyle, captureView]);
  // a new plan, or the same plan in another style, is a new picture
  useEffect(() => { setPhoto({ status: 'idle' }); }, [scene.identity.revision, scene.identity.appearanceRevision, archStyle]);

  const tagged = scene.buildings.filter(b => b.tagOnPlan);
  const selected = selectedId ? scene.buildings.find(b => b.id === selectedId) ?? null : null;
  const btn = 'px-1.5 py-0.5 rounded hover:bg-gray-100 text-gray-700 disabled:opacity-40 disabled:cursor-not-allowed';
  // light, style and photoreal are for showing the plan, not for reading it
  const showy = look === 'rendering' || present;
  // Export asks for the 3D outputs (owner, 11-30: they were duplicated on this toolbar)
  useEffect(() => {
    const act = (e: Event) => {
      const what = (e as CustomEvent<RenderAction>).detail;
      if (previewOnly || studyData || referenceStudy || unitStudyOpen || !ready || scene.buildings.length === 0) return;
      if (what === 'impression' && photo.status !== 'working') void makePhotoreal();
      if (what === '4k') {
        const shot = lastShot.current?.shot;
        setRenderCamera(shot === 'street' ? 'street' : shot === 'approach' ? 'approach' : shot === 'garage' ? 'garage' : 'drone');
      }
    };
    window.addEventListener(RENDER_ACTION_EVENT, act);
    return () => window.removeEventListener(RENDER_ACTION_EVENT, act);
  }, [previewOnly, studyData, referenceStudy, unitStudyOpen, ready, scene.buildings.length, photo.status, makePhotoreal]);
  const hazards = new Set(data.polygons.map(p => p.hazard));
  const missingHouseStreet = !!data.authoredHomes?.length && !data.roads.length &&
    data.polygons.some(p => p.kind === 'driveway') && !data.polygons.some(p => p.kind === 'street' || p.mappedAlley);

  const gradeModel = painted ? rig.current?.model.grade : null;
  const frontageDrive = gradeModel?.frontage?.drives[0];
  const gradeEntry = gradeModel?.entries?.find(e => e.id === selectedId)
    ?? gradeModel?.entries?.find(e => e.walk || e.landing);
  const gradedApproach = gradeEntry?.walk ?? gradeEntry?.landing;
  const frameFrontage = () => {
    const r = rig.current;
    if (!r || !frontageDrive || groundBasis !== 'proposed') return;
    const { from, to, lengthM } = frontageDrive;
    const ux = (to[0] - from[0]) / lengthM, uy = (to[1] - from[1]) / lengthM;
    const x = (from[0] + to[0]) / 2, y = (from[1] + to[1]) / 2;
    const z = frontageDrive.heightAt(x, y);
    const span = Math.max(lengthM, 10);
    const eye: [number, number, number] = [x - ux * span - uy * span * .6, y - uy * span + ux * span * .6, z + span * .9];
    pushPose();
    checkToken.current++;
    r.camera.fov = 42;
    lift.current = 1;
    const cv = canvas.current;
    if (cv) lens(r.camera, cv.clientWidth, cv.clientHeight);
    r.controls.minDistance = 3;
    r.controls.maxPolarAngle = Math.PI / 2;
    r.camera.position.set(eye[0], eye[2], -eye[1]);
    r.controls.target.set(x, z, -y);
    lastShot.current = { shot: 'frontage', basis: 'Grading detail: mapped street, sidewalk crossing and modeled driveway throat',
      position: eye, target: [x, y, z], fovDeg: 42 };
    setSightNote(null);
    setShotNote('Modeled driveway crossing. See Grade evidence for the separate protected building walks.');
    setShotStamp(s => s + 1);
    r.controls.update();
    r.request();
  };
  const frameWalk = (walk: import('./walkGrading').FinishedWalk) => {
    const r=rig.current;
    const a=walk.stations[0], b=walk.stations[Math.min(walk.stations.length-1, Math.max(1, Math.floor(walk.stations.length/4)))];
    if(!r||!a||!b||groundBasis!=='proposed')return;
    const span=Math.max(5,Math.min(18,Math.hypot(b.at[0]-a.at[0],b.at[1]-a.at[1])));
    const dx=b.at[0]-a.at[0],dy=b.at[1]-a.at[1],len=Math.hypot(dx,dy)||1;
    const target:[number,number,number]=[(a.at[0]+b.at[0])/2,(a.at[1]+b.at[1])/2,(a.z+b.z)/2];
    const [x,y,z]=target;
    const eye:[number,number,number]=[x+span*(dx*.75-dy*.55)/len,y+span*(dy*.75+dx*.55)/len,z+span*.8];
    pushPose();
    checkToken.current++;
    r.camera.fov=42;lift.current=1;
    if(canvas.current)lens(r.camera,canvas.current.clientWidth,canvas.current.clientHeight);
    r.camera.position.set(eye[0],eye[2],-eye[1]);r.controls.target.set(x,z,-y);
    r.controls.minDistance=2;r.controls.maxPolarAngle=Math.PI/2;r.controls.update();
    lastShot.current={shot:walk.kind==='entry'?'approach':'frontage',basis:'Graded concept walk',position:eye,target,fovDeg:42};
    setSightNote(null);setShotNote(walk.id.startsWith('landing-')?'Door landing only · no continuous route shown.':'Finished concept walk on the shared grading surface.');
    setShotStamp(s=>s+1);r.request();
  };
  const ft = (n: number) => `${n.toLocaleString('en-US', { maximumFractionDigits: 1 })} ft`;
  return (
    <div ref={host} data-testid="massing-3d" data-walk={walkMode} onDragOver={e => { if (walkMode === 'dropping') { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; } }} onDrop={e => { if (walkMode !== 'dropping') return; e.preventDefault(); walkMoveRef.current.pointAt(e.clientX, e.clientY); }} data-rendered="pbr" data-ready={ready && painted ? 'true' : 'false'} data-initialized={ready ? 'true' : 'false'} data-scene-key={scene.identity.key} data-present={present ? 'true' : 'false'} data-quality={quality} data-look={look === 'review' && !present ? 'review' : 'rendering'} data-google-status={googleActive ? googleCredits === null ? 'loading' : 'ready' : googleError ? 'error' : 'off'} data-satellite={googleActive ? 'google' : 'off'} data-satellite-source={googleActive ? 'google' : ''} data-buildings={scene.buildings.length} data-ground={JSON.stringify(ground)} data-shot={lastShot.current ? JSON.stringify({ ...lastShot.current, units: 'ft', frame: 'local east, north, up', position: lastShot.current.position.map(v => Math.round((v / FT) * 100) / 100), target: lastShot.current.target.map(v => Math.round((v / FT) * 100) / 100), revision: scene.identity.revision, style: archStyle, sunKey, sunHour }) : undefined} className={`${present ? 'fixed inset-0 z-50 bg-[#dfe7ee]' : 'relative w-full h-full rounded-lg overflow-hidden border border-gray-200 bg-[#dfe7ee]'}${walkMode === 'dropping' ? ' cursor-crosshair' : ''}`}>
      {!painted && <div className="pointer-events-none absolute inset-0 z-10 grid place-content-center bg-slate-50/90 text-sm text-slate-700" role="status">
        Building 3D view…
      </div>}
      <canvas ref={canvas} className="block w-full h-full touch-none" aria-label="Rendering of the site plan" data-appearance-revision={scene.identity.appearanceRevision} />
      {!!data.portfolioExteriors?.length && (exteriorFailures === null || exteriorFailures.length > 0) && <p role="status" data-testid="catalog-exterior-status" className="pointer-events-none absolute bottom-24 left-2 z-10 max-w-sm rounded bg-white/95 px-2 py-1 text-xs">
        {exteriorFailures === null ? 'Loading Middle Tennessee exterior models…'
          : `${exteriorFailures.length} catalog ${exteriorFailures.length === 1 ? 'home did' : 'homes did'} not load. Only the lot ${exteriorFailures.length === 1 ? 'pad is' : 'pads are'} shown.`}
      </p>}
      {photo.status !== 'done' && <HomeModelNotice issues={data.homeModelIssues} selectedId={selectedId} lotNotice={lotNotice} />}
      {googleActive && (
        <div className="absolute bottom-16 left-2 right-2 z-20 flex items-center justify-between gap-3 rounded bg-white px-2.5 pt-2.5 pb-1.5 text-[10px] leading-snug text-gray-800 shadow-sm" data-testid="google-3d-attribution">
          <img className="h-[17px] w-auto shrink-0" src="/attribution/google-maps.svg" alt="Google Maps" />
          <span>{googleCredits === null ? 'Loading Google 3D surroundings…' : 'Surroundings from Google Maps · Proposed site and grading from Parcel Proforma.'}</span>
          {googleCredits && <span className="text-right">{googleCredits}</span>}
        </div>
      )}
      {(googleError || (googleOn && !canGoogle) || exportError) && (
        <div className="absolute bottom-16 right-2 z-20 max-w-[65%] rounded bg-amber-50 px-2 py-1 text-[11px] text-amber-950 shadow-sm" role="status">
          {exportError ?? (googleError || 'Google 3D requires a mapped parcel.') + ' Showing illustrated surroundings.'}
          {exportError && <button className="ml-2 underline" onClick={() => setExportError(null)}>Dismiss</button>}
          {!exportError && googleError && <button className="ml-2 underline" onClick={() => selectSurroundings('google')}>Retry Google 3D</button>}
        </div>
      )}
      <div className="pointer-events-none absolute inset-x-2 top-2 flex flex-wrap items-start gap-1.5" data-testid="render-toolbar">
      <div className="pointer-events-auto flex flex-wrap items-center gap-1 bg-white/90 rounded-lg px-1.5 py-1 text-[11px] text-gray-700 shadow-sm max-w-full whitespace-nowrap">
        {!present && !previewOnly && !studyData && !referenceStudy && (
          <div role="radiogroup" aria-label="3D display mode" data-testid="render-display-mode" data-value={look} className="inline-flex rounded border border-gray-200 bg-white p-px">
            {([['review', 'Review', 'Plain materials for reading the plan'],
              ['rendering', 'Illustrated', 'Proposed materials, planting and light are illustrative. Neighbours are illustrated unless Google 3D is active.']] as const).map(([value, name, tip]) => (
              <button key={value} type="button" role="radio" aria-checked={look === value} title={tip} data-testid={`render-display-${value}`}
                onClick={() => setLook(value)}
                className={`px-1.5 py-0.5 rounded-sm ${look === value ? 'bg-gray-900 text-white' : 'text-gray-700 hover:bg-gray-50'}`}>{name}</button>
            ))}
          </div>
        )}
        {!studyData && showy && data.polygons.some(p => p.stormwaterRole === 'basin-footprint' && !p.hazard) && (
          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-900" title="Rain garden contours, rock and planting are illustrative. Use the civil plan for drainage details.">Illustrative rain gardens</span>
        )}
        {!studyData && showy && missingHouseStreet && !present && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-900" title="The plan shows the driveway, but the street it connects to is not in the mapped 3D geometry.">Street connection not mapped</span>}
        <button type="button" aria-pressed={planLines} onClick={() => setPlanLines(!planLines)} data-testid="plan-lines"
          title={planLines ? 'Hide the parcel line and hazard areas' : 'Draw the parcel line and hazard areas on the model (the 2D plan carries the envelope and access)'}
          className={`px-1.5 py-0.5 rounded border ${planLines ? 'bg-gray-900 text-white border-gray-900' : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'}`}>
          Plan lines
        </button>
        <button type="button" draggable={walkMode === 'off'} data-testid="camera-walk" aria-pressed={walkMode !== 'off'}
          onDragStart={e => { e.dataTransfer.setData('text/plain', 'street-view-person'); e.dataTransfer.effectAllowed = 'move'; setWalkMode('dropping'); }}
          onDragEnd={() => setWalkMode(m => (m === 'dropping' ? 'off' : m))}
          onClick={() => (walkMode === 'walking' ? exitWalk() : setWalkMode(m => (m === 'dropping' ? 'off' : 'dropping')))}
          title={walkMode === 'walking' ? 'Leave street view and go back to the view before (Esc)' : 'Drag the person onto a street, walk or yard, or click here and then click the ground, to look around at eye level'}
          className={`${btn} inline-flex items-center gap-1 ${walkMode !== 'off' ? 'bg-amber-100 text-amber-950' : ''} ${walkMode === 'off' ? 'cursor-grab' : ''}`}>
          <svg aria-hidden="true" width="11" height="14" viewBox="0 0 11 14" className="shrink-0"><circle cx="5.5" cy="2.2" r="2.1" fill="#d97706" /><path d="M2.4 5.2h6.2l.9 4.4H8.1L7.6 14H3.4l-.5-4.4H1.5z" fill="#d97706" /></svg>
          {walkMode === 'walking' ? 'Exit street view' : 'Street view'}
        </button>
        {walkMode !== 'walking' && <>
        <ToolbarMenu kind="menu" label="Views" testid="render-views" title="Move the camera to a set view">
          {close => <>
            <MenuItem close={close} onClick={() => frame('iso')} data-testid="camera-iso">Aerial</MenuItem>
            <MenuItem close={close} onClick={() => frame('top')} data-testid="camera-top">Top</MenuItem>
            <MenuItem close={close} onClick={() => frame('fit')} data-testid="camera-fit" title="The whole parcel and what is built on it, from above, facing the way you face now">Fit site</MenuItem>
            {!studyData && <MenuItem close={close} onClick={() => frame('street')} data-testid="camera-street" title="A viewpoint on a mapped public street, not proof of ingress">Public street</MenuItem>}
            {data.polygons.some(p => p.kind && ['drive', 'circulation', 'parking-aisle'].includes(p.kind)) &&
              <MenuItem close={close} onClick={() => frame('site-drive')} data-testid="camera-site-drive" title="Eye level on the modeled site drive, not evidence of public access">Site drive</MenuItem>}
            {groundBasis === 'proposed' && gradedApproach
              ? <MenuItem close={close} onClick={() => frameWalk(gradedApproach)} data-testid="camera-approach"
                  title={gradeEntry?.state === 'connected' ? 'Show the graded path from the door' : 'Show the landing. There is no modeled connection from it to the street.'}>Front entry</MenuItem>
              : data.slabs.some(s => s.approach?.kind === 'walk') && <MenuItem close={close} onClick={() => frame('approach')} data-testid="camera-approach" title="Show the modeled front approach">Front entry</MenuItem>}
            {/* a rear-load home: the garage approach is its own camera, never stood in for by the front or the aerial */}
            {showy && data.slabs.some(s => s.approach?.kind === 'apron') && <MenuItem close={close} onClick={() => frame('garage')} data-testid="camera-garage" title="Eye level on the drive, at the garage">Garage</MenuItem>}
            {/* no Section item here: the Section tab above the view is the one place for it (owner, 12-09) */}
            {showy && waterSlabs.length > 0 && <MenuItem close={close} onClick={framePool} disabled={!painted} data-testid="camera-pool" title="Eye level at the modeled pool deck">Pool deck</MenuItem>}
            {!previewOnly && !present && frontageDrive && groundBasis === 'proposed' &&
              <MenuItem close={close} onClick={frameFrontage} data-testid="camera-frontage" title="Show the modeled sidewalk crossing and nearby driveway. Not the building entrance.">Driveway crossing</MenuItem>}
            {selectedId && <MenuItem close={close} onClick={focusSelected} data-testid="camera-focus" title="Frame the selected building and orbit around it">Focus on selected building</MenuItem>}
            <div className="mt-1 flex items-center gap-1 border-t border-gray-100 px-2 pt-1" role="group" aria-label="Orbit">
              <span className="mr-auto text-gray-500">Orbit</span>
              <MenuItem close={close} keepOpen className={`${btn} text-sm`} onClick={backToPrevious} disabled={previousCount === 0} data-testid="camera-previous" title="Back to the view before the last camera move (the plan's undo is separate)" aria-label="Previous view">↶</MenuItem>
              <MenuItem close={close} keepOpen className={`${btn} text-sm`} onClick={() => turn(-45)} data-testid="camera-turn-left" aria-label="Turn left 45 degrees" title="Turn left 45°">⟲</MenuItem>
              <MenuItem close={close} keepOpen className={`${btn} text-sm`} onClick={() => turn(45)} data-testid="camera-turn-right" aria-label="Turn right 45 degrees" title="Turn right 45°">⟳</MenuItem>
            </div>
          </>}
        </ToolbarMenu>
        {!previewOnly && !present && <button className={btn} type="button" onClick={() => setGradeOpen(v => !v)}
          aria-expanded={gradeOpen} aria-controls="massing-grade-evidence" data-testid="camera-grade-evidence">Grade evidence</button>}
        {!previewOnly && !studyData && !referenceStudy && scene.buildings.some(b => b.use === 'apartments' && b.unitMix?.length) &&
          <button ref={unitStudyButton} className={btn} type="button" aria-haspopup="dialog" data-testid="open-unit-study"
            onClick={() => setUnitStudyKey(scene.identity.key)} title="Review test-fit interiors for a typical apartment floor">Unit test fit</button>}
        {!previewOnly&&!referenceStudy&&onGarageReviewToggle&&<button type="button" className={btn} data-testid="render-garage-review" onClick={onGarageReviewToggle} aria-pressed={!!garageReview}>Garage review</button>}
        </>}
        {!studyData && (showy || (!!GOOGLE_KEY && walkMode !== 'walking')) && (
          <ToolbarMenu kind="panel" label="Scene" testid="render-scene" title="Sun, context style and surroundings">
            {() => <div className="flex flex-col gap-2 px-3 py-2 whitespace-nowrap">
              {showy && <>
                <label className="flex items-center justify-between gap-2"><span className="text-gray-500">Sun date</span>
                  <select value={sunKey} onChange={e => setSunKey(e.target.value)} className="border border-gray-200 rounded px-1 py-0.5 bg-white" data-testid="sun-date" aria-label="Date of the sun study">
                    {SUN_DATES.map(d => <option key={d.key} value={d.key}>{d.label}</option>)}
                  </select>
                </label>
                <label className="flex items-center justify-between gap-2"><span className="text-gray-500">Time</span>
                  <input type="range" min={6} max={19} step={0.5} value={sunHour} onChange={e => setSunHour(Number(e.target.value))} className="w-28" data-testid="sun-hour" aria-label="Hour of the sun study" />
                  <span className="tabular-nums w-20 text-right" title="Time of day and the sun's height above the horizon">{String(Math.floor(sunHour)).padStart(2, '0')}:{sunHour % 1 ? '30' : '00'} · sun {Math.round(sun.altitudeDeg)}°</span>
                </label>
                <ArchStylePicker className="flex items-center justify-between gap-2" />
              </>}
              {!!GOOGLE_KEY && walkMode !== 'walking' && (
                <label className="flex items-center justify-between gap-2" title="Google 3D is for the live view. Exports use satellite or illustrated surroundings.">
                  <span className="text-gray-500">Surroundings</span>
                  <select aria-label="Surroundings" data-testid="render-surroundings" className="border border-gray-200 rounded px-1 py-0.5 bg-white"
                    value={googleActive ? 'google' : 'illustrated'}
                    onChange={e => selectSurroundings(e.target.value)}>
                    <option value="illustrated">Illustrated</option>
                    <option value="google" disabled={!canGoogle}>Google 3D</option>
                  </select>
                </label>
              )}
              {showy && hasMappedAlley && (
                <label className="inline-flex items-center gap-1.5" title={recordedPavers ? 'The plan records pavers on its alley.' : 'Try herringbone pavers on mapped alleys. This illustrative finish does not change the plan.'}>
                  <input type="checkbox" checked={alleyPavers} onChange={e => setAlleyPavers(e.target.checked)} data-testid="render-alley-pavers" />
                  Alley pavers
                </label>
              )}
            </div>}
          </ToolbarMenu>
        )}
        {!studyData && <>
          <span className="mx-0.5 h-4 w-px bg-gray-200" aria-hidden="true" />
          <button className={btn} onClick={() => setPresent(p => !p)} data-testid="render-present" aria-pressed={present} title={present ? 'Back to the workspace (Esc)' : 'Fill the window with the rendering'}>{present ? 'Exit' : 'Present'}</button>
        </>}
      </div>
      {!!referenceStudy?.views.length && (
        <div className="pointer-events-auto flex flex-wrap gap-1 rounded-md bg-white/90 p-1 text-xs shadow-sm" aria-label="Reference camera presets">
          {referenceStudy.views.map(view => <button key={view.label} className="rounded border px-2 py-1 disabled:opacity-50" type="button" disabled={!painted} onClick={() => frameStudy(view)}>{view.label}</button>)}
        </div>
      )}
      </div>
      {walkMode === 'dropping' && (
        <div className="pointer-events-none absolute top-11 left-1/2 -translate-x-1/2 z-20 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-[11px] text-amber-950 shadow-sm" data-testid="walk-drop-hint" role="status">
          Click a street, walk or yard to stand there, or drop the person on it. Esc cancels.
        </div>
      )}
      {walkMode === 'walking' && (
        <div className="absolute bottom-16 left-1/2 -translate-x-1/2 z-20 flex max-w-[calc(100%-1rem)] items-center gap-3 overflow-x-auto rounded-lg bg-gray-900/80 px-3 py-1.5 text-[11px] text-white shadow" data-testid="walk-help" role="status">
          <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-semibold" data-testid="walk-facing" data-heading={walkFacing}>
            <span aria-hidden="true" className="inline-block" style={{ transform: `rotate(${walkFacing}deg)` }}>↑</span>Facing {sv.compassPoint(walkFacing)}
          </span>
          <span className="whitespace-nowrap">Drag to look around · click the ground or press ↑ ↓ to walk · ← → to turn · scroll to zoom</span>
          <button type="button" className="rounded bg-white/15 px-2 py-0.5 font-semibold hover:bg-white/25" data-testid="walk-exit" onClick={exitWalk}><span className="whitespace-nowrap">Exit (Esc)</span></button>
        </div>
      )}
      {!present && !previewOnly && gradeOpen && <aside id="massing-grade-evidence" aria-label="Grade evidence"
        className="absolute bottom-24 right-2 z-10 max-h-[45%] max-w-[min(90%,24rem)] overflow-auto rounded bg-white/95 p-3 text-xs text-slate-800 shadow">
        <div className="flex justify-between gap-3"><p className="font-semibold">Grade evidence</p>
          <button type="button" className="underline" onClick={() => setGradeOpen(false)}>Close</button></div>
        {!gradeModel ? <p>No elevation surface loaded. This view cannot demonstrate grades.</p> : <>
          {gradeModel.grading && data.terrain && <div className="mt-2 flex gap-1" role="group" aria-label="Ground surface">
            <button className={btn} type="button" aria-pressed={groundBasis === 'existing'} data-testid="ground-existing" onClick={() => setGroundBasis('existing')}>Existing ground</button>
            <button className={btn} type="button" aria-pressed={groundBasis === 'proposed'} data-testid="ground-proposed" onClick={() => setGroundBasis('proposed')}>Concept grade</button>
          </div>}
          <p className="mt-1">{groundBasis === 'existing' || !gradeModel.grading ? 'Existing elevations with the proposed layout and pad datums held for comparison.' : 'Proposed grading concept over existing elevations.'} This is not a survey, civil grading plan, or accessible route check.</p>
          {gradeModel.padList.length > 0 && <table className="mt-2 w-full text-left">
            <thead><tr><th className="pr-2">Building</th><th className="pr-2">Existing at pad</th><th>Concept pad</th></tr></thead>
            <tbody>{gradeModel.padList.map(p => <tr key={p.building}>
              <td className="pr-2">{buildingLabel(p.building)}</td>
              <td className="pr-2">{ft(p.lowest_ground_ft)}–{ft(p.highest_ground_ft)}</td>
              <td>{ft(p.pad_elevation_ft)}</td>
            </tr>)}</tbody>
          </table>}
          {gradeModel.grading && <p className="mt-2">Concept maximum cut {ft(gradeModel.grading.deepest_cut_ft)} · fill {ft(gradeModel.grading.deepest_fill_ft)} · {gradeModel.walls?.length ?? 0} modeled wall segments.</p>}
          {gradeModel.pavementHeightAt && gradeModel.grading && groundBasis === 'proposed' &&
            data.polygons.some(p => !p.building && !p.structured && (p.kind === 'parking' || p.kind === 'parking-bay')) &&
            <p className="mt-2" data-testid="court-grade-evidence">Parking court: {gradeModel.grading.graded_slope_pct}% modeled drainage slope before any street transition. The paving, stall markings and vehicles use that same finished surface. Accessible stalls are not evaluated by this court measurement.</p>}
          {frontageDrive && groundBasis === 'proposed' && <p className="mt-2">Mapped frontage crossing: {Math.round(frontageDrive.maxGrade * 1000) / 10}% maximum on the modeled driveway segment.</p>}
          {groundBasis === 'proposed' && (gradeModel.finishedWalks?.length || gradeModel.entries?.length || gradeModel.frontageWalkGaps) ? <section className="mt-2 border-t pt-2" data-testid="finished-walking-surfaces">
            <p className="font-semibold">Graded walks · concept</p>
            {gradeModel.entries?.map(e=>{
              const walk = e.walk ?? e.landing;
              const reading = walk ? walkReadingFromFinished(walk) : null;
              return <p key={e.id}>{buildingLabel(e.id)} · {e.state==='connected' && reading
                ? `Protected route to mapped frontage · ${walkReadingLine(reading)}`
                : e.reason}{walk&&<> <button type="button" className="underline" data-testid="camera-graded-entry" onClick={()=>frameWalk(walk)}>View {e.walk?'walk':'landing'}</button></>}</p>;
            })}
            {gradeModel.finishedWalks?.filter(w=>w.kind!=='entry').map(w=>{
              const reading = walkReadingFromFinished(w);
              return <p key={w.id} data-walk-id={w.id} data-walk-steps={reading.notMeasured ? 'not-measured' : reading.steps}>{w.kind==='public'?'Street sidewalk':'Mapped frontage sidewalk'} · {walkReadingLine(reading)} <button type="button" className="underline" data-testid="camera-graded-sidewalk" onClick={()=>frameWalk(w)}>View sidewalk</button></p>;
            })}
            {!!gradeModel.frontageWalkGaps&&<p className="font-medium text-amber-900">Frontage gap remains at an unsupported tie.</p>}
          </section>:null}
          <p className="mt-1 text-slate-600">Use Section and Grading for the terrain profiles and takeoffs.</p>
        </>}
      </aside>}
      {!present&&!previewOnly&&!referenceStudy&&garageReview&&<aside aria-label="Garage review" data-testid="garage-review-legend"
        data-context-id={garageReview.contextId??undefined} data-garage-level={reviewLevel?.level.id}
        className="absolute left-2 top-14 z-10 max-w-xs rounded border border-emerald-900/30 bg-white/95 p-3 text-xs text-slate-800 shadow">
        <p className="font-semibold">Garage review · X-ray linework</p>
        {reviewLevel&&reviewDetail?<><label className="mt-2 block">Parking level
          <select className="ml-2 rounded border px-2 py-1" aria-label="3D parking level" value={reviewLevel.level.id} onChange={e=>onParkingFloorChange?.(e.target.value)}>
            {reviewLevels.map(x=><option key={x.level.id} value={x.level.id}>{(x.level.displayLabel??garageLevelLabel(x.level.index))}{garageReview.garages.length>1?' · '+x.garageId:''}</option>)}
          </select></label>
          <p className="mt-2">{reviewDetail.stalls.length} drawn stalls · {reviewDetail.status}</p>
          <p>{reviewDetail.residentStatus}</p>
          {reviewDetail.residentRoute?.segments.length? <p>Purple shows the recorded walk and core landings. A red cross marks the first unresolved link.</p>:null}
          <p>Mint outlines are stalls. Dashed lines are access links, not vehicle paths.</p>
          {(reviewLevel.level.streetEntry??reviewLevel.level.index===1)&&garageReview.streetBreak&&<p className="font-medium text-red-800">Red marks the missing street connection.</p>}
          {onOpenBuildingStack&&<button type="button" className="mt-2 font-semibold underline" onClick={()=>{onParkingFloorChange?.(reviewLevel.level.id);onOpenBuildingStack();}}>Open same level in Building Stack</button>}
        </>:<p>No modeled garage on this revision.</p>}
      </aside>}
      {scene.buildings.length === 0 && (
        <div className="absolute top-11 left-1/2 -translate-x-1/2 bg-white/95 border border-gray-300 text-gray-800 rounded-lg px-3 py-1.5 text-[11px] shadow-sm max-w-md" data-testid="empty-scheme" role="status">
          No building is drawn here: the current plan places none on this parcel. The view shows the land and what surrounds it. The plan's own reason is in the workspace.
        </div>
      )}
      {lastShot.current && scene.buildings.length > 0 && shotStamp > 0 && (
        // the camera as it stands, named, with any fallback kept beside it (PR 221 audit)
        <div className="absolute bottom-8 left-2 max-w-[60%] rounded bg-white/90 border border-gray-300 px-2 py-0.5 text-[10.5px] text-gray-700 shadow-sm" data-testid="camera-label" data-camera={lastShot.current.shot} data-fallback={shotNote?.includes('showing the aerial instead') ? 'true' : 'false'}>
          Camera: {lastShot.current.basis}{shotNote?.includes('showing the aerial instead') ? ' · fallback' : ''}
          {!present && data.fromLocal && onLocateCamera && ['street', 'site-drive', 'approach', 'garage', 'frontage', 'walk'].includes(lastShot.current.shot) && (
            <button type="button" className="ml-2 font-semibold underline" data-testid="camera-locate-plan" onClick={() => {
              const shot = lastShot.current, active = rig.current;
              if (!shot || !active || !data.fromLocal) return;
              const at: [number, number] = [active.camera.position.x, -active.camera.position.z];
              const target: [number, number] = [active.controls.target.x, -active.controls.target.z];
              onLocateCamera({ at: data.fromLocal(at), target: data.fromLocal(target),
                label: shot.shot === 'walk' ? 'Street view position' : shot.shot === 'street' ? 'Public street viewpoint' : shot.shot === 'site-drive' ? 'Site drive viewpoint' : shot.shot === 'frontage' ? 'Driveway crossing viewpoint' : 'Entry viewpoint' });
            }}>Locate on plan</button>
          )}
        </div>
      )}
      {!painted && (
        <div className="absolute inset-0 z-[1] grid place-items-center pointer-events-none" data-testid="3d-drawing" role="status">
          <span className="rounded bg-white/85 px-2 py-1 text-[11px] text-gray-700 shadow-sm" data-phase={ready ? 'drawing' : buildPhase}>{ready ? 'Drawing the model…' : buildPhase === 'grading' ? 'Grading the site…' : 'Building the model…'}</span>
        </div>
      )}
      {sightNote && !shotNote && (
        <div className="absolute top-11 left-1/2 -translate-x-1/2 flex items-center gap-2 bg-amber-50 border border-amber-300 text-amber-900 rounded-lg px-3 py-1.5 text-[11px] shadow-sm max-w-md" data-testid="sight-note" role="status">
          <span>{sightNote.trees} tree{sightNote.trees === 1 ? '' : 's'} in this look stand{sightNote.trees === 1 ? 's' : ''} in the line of sight · {sightNote.clearPct}% of the building&rsquo;s sight lines clear. The camera is where you left it.</span>
          <button type="button" className="underline font-medium whitespace-nowrap" data-testid="find-clear-view" onClick={() => frame(sightNote.shot)}>Find clear view</button>
        </div>
      )}
      {shotNote && scene.buildings.length > 0 && (
        <div className="absolute top-11 left-1/2 -translate-x-1/2 bg-amber-50 border border-amber-300 text-amber-900 rounded-lg px-3 py-1.5 text-[11px] shadow-sm max-w-md" data-testid="shot-note" role="status">{shotNote}</div>
      )}
      {onSelect && tagged.length > 0 && (
        <div className="absolute top-11 right-2 flex flex-wrap justify-end items-center gap-1 max-w-[50%] bg-white/90 rounded-lg px-1.5 py-1 text-[11px] shadow-sm" role="group" aria-label="Buildings">
          <span className="text-gray-500 px-0.5">Buildings</span>
          {tagged.slice(0, 16).map(b => (
            <button
              key={b.id}
              type="button"
              aria-pressed={b.id === selectedId}
              title={b.display.oneLine}
              onClick={() => onSelect(b.id === selectedId ? null : b.id)}
              data-testid={`scene-select-${b.tag}`}
              className={`h-5 min-w-5 px-1 rounded-full border text-[11px] font-bold ${b.id === selectedId ? 'bg-gray-900 text-white border-gray-900' : 'bg-white text-gray-900 border-gray-400 hover:border-gray-900'}`}
            >
              {b.tag}
            </button>
          ))}
        </div>
      )}
      <div className="absolute bottom-2 left-2 text-[11px] text-gray-600 bg-white/85 rounded px-2 py-1 pointer-events-none">
        {walkMode === 'walking' ? 'Street view at eye level' : <>Drag to orbit · right-drag or Space+drag to pan · scroll zooms toward the cursor{onSelect && tagged.length > 0 ? ' · click a building' : ''}</>}{groundBasis === 'existing' && data.terrain ? ' · existing elevations with proposed geometry retained' : graded === 'streets' ? ' · concept street profiles and building pads on a modeled surface, not verified grades' : graded ? ' · concept pavement, pads, and tie-ins on a modeled surface, not verified grades' : ''}{quality === 'light' ? ' · drawn simply: this device has no graphics acceleration' : ''}
      </div>
      {planLines && !present && (
        <div className="absolute bottom-9 left-2 flex max-w-[calc(100%-1rem)] flex-wrap items-center gap-x-3 text-[11px] text-gray-700 bg-white/90 rounded px-2 py-1 pointer-events-none" data-testid="review-legend">
          <span className="flex items-center gap-1"><i className="inline-block w-4 border-t-2 border-slate-600" />Parcel</span>
          {accessBreak && <span className="flex items-center gap-1 text-red-700" data-testid="legend-access-break"><i className="inline-block w-4 border-t-2 border-dashed border-red-600" />No drawn connection to the street</span>}
          {data.polygons.some(p => p.privateDrive) && <span className="flex items-center gap-1"><i className="inline-block h-2 w-3 rounded-sm bg-slate-700" />Shared private drive</span>}
          {hazards.has('wetland') && <span className="flex items-center gap-1" data-testid="legend-wetland"><i className="inline-block h-2 w-3 bg-teal-200 border border-teal-600" />Wetland / water buffer</span>}
          {(hazards.has('floodplain') || hazards.has('floodway')) && <span className="flex items-center gap-1"><i className="inline-block h-2 w-3 bg-blue-200 border border-blue-600" />Flood hazard area</span>}
          {parkingReview && parkingReviewParts(parkingReview).length > 0 && (
            <span className="font-medium tabular-nums" data-testid="3d-parking-checks">{parkingReviewParts(parkingReview).join(' · ')} · concept check</span>
          )}
          {hazards.has('slope') && <span className="flex items-center gap-1"><i className="inline-block h-2 w-3 bg-amber-200 border border-amber-600" />Hillside</span>}
        </div>
      )}
      {unitStudyOpen && <React.Suspense fallback={<div role="status" className="absolute inset-x-0 top-14 mx-auto w-fit rounded bg-white px-3 py-2 text-sm shadow">Loading unit study…</div>}>
        <UnitStudyView buildings={scene.buildings} selectedId={selectedId} onClose={closeUnitStudy} />
      </React.Suspense>}
      {selected && photo.status !== 'done' && <SceneInspector building={selected} onClose={onSelect ? () => onSelect(null) : undefined} className="absolute right-2 bottom-2" />}
      {!previewOnly && showy && renderCamera !== null && (
        <Render4kPanel key={JSON.stringify([scene.identity.key, scene.identity.planRevision, scene.identity.appearanceRevision, archStyle, sunKey, sunHour, savedPlanId])}
          data={data} scene={scene} style={archStyle} sunKey={sunKey} sunHour={sunHour} camera={renderCamera}
          grossSf={grossSf} savedPlanId={savedPlanId} alleyPavers={usePavers} captureComparison={captureComparison} captureNativeStill={captureNativeStill}
          comparisonBlocked={planLines ? 'Turn off Plan lines for the comparison.' : selectedId ? 'Clear the building selection for the comparison.' : undefined} onClose={() => setRenderCamera(null)} />
      )}
      {photo.status === 'working' && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-900/35 text-white text-sm" role="status" data-testid="photoreal-working">
          <span className="bg-slate-900/80 rounded-lg px-4 py-2">Painting the photoreal picture. This takes about a minute.</span>
        </div>
      )}
      {photo.status === 'error' && (
        <div className="absolute left-1/2 -translate-x-1/2 bottom-10 max-w-[80%] bg-white rounded-lg shadow-md border border-amber-300 px-3 py-2 text-xs text-amber-900 flex items-center gap-3" role="alert" data-testid="photoreal-error">
          <span>{photo.error}</span>
          <button className="text-gray-500 hover:text-gray-900" onClick={() => setPhoto({ status: 'idle' })} aria-label="Dismiss">×</button>
        </div>
      )}
      {photo.status === 'done' && photo.image && (
        <div className="absolute inset-0 bg-black flex items-center justify-center" data-testid="photoreal-view">
          <img src={photo.image} alt="Photoreal impression of this view" className="max-w-full max-h-full object-contain" data-testid="photoreal-image" />
          <div className="absolute bottom-2 left-2 right-2 flex items-end justify-between gap-3">
            <p className="text-[11px] leading-snug text-white bg-black/60 rounded px-2 py-1 max-w-[70%]" data-testid="photoreal-note">
              An AI impression of this view. The layout is the plan's. Materials, planting, sky and surroundings are invented by the image model, and a detail may differ from the plan. Not a design.
            </p>
            <div className="flex items-center gap-1 text-[11px]">
              <a href={photo.image} download="photoreal.jpg" className="px-2 py-1 rounded bg-white text-gray-900 hover:bg-gray-100" data-testid="photoreal-download">Download</a>
              <button className="px-2 py-1 rounded bg-white text-gray-900 hover:bg-gray-100" onClick={makePhotoreal} data-testid="photoreal-again">Try again</button>
              <button className="px-2 py-1 rounded bg-blue-600 text-white hover:bg-blue-700" onClick={() => setPhoto({ status: 'idle' })} data-testid="photoreal-back">Back to model</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default RenderView;

// ── plan lines over the rendering ────────────────────────────────────────────────────────────────
// The 3D view is the rendering (owner, 11-27). The plan's lines (parcel, envelope, access, hazards)
// draw over it on request, remembered for the session; the feasibility badge turns them on.
/** Dispatched on window to show the plan's lines in 3D (the feasibility badge). */
export const LOOK_REVIEW_EVENT = 'pp:look-review';
const PLAN_LINES_KEY = 'pp.planLines';
const modelPark = createModelPark<SiteModel>();
const keptModelData = createKeptMemo();

export function initialPlanLines(): boolean {
  try { return sessionStorage.getItem(PLAN_LINES_KEY) === '1'; } catch { return false; }
}

function rememberPlanLines(on: boolean): void {
  try { sessionStorage.setItem(PLAN_LINES_KEY, on ? '1' : '0'); } catch { /* not remembered */ }
}
