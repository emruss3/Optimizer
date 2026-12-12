import GradingPanel, { type GradingState, type GradingSheet } from './ui/GradingPanel';
import { serviceCoverage } from './render3d/utilitiesPlan';
import { driveLengthNote } from './ui/driveLength';
import UtilitiesPanel, { type UtilitiesState } from './ui/UtilitiesPanel';
import { apartmentFloorplateBrief, type ApartmentFloorplateBrief } from './api/apartmentFloorplateBrief';
import { APARTMENT_FIT_METHOD, apartmentFitTakeoff } from './render3d/apartmentFitTakeoff';
import { createPlanGradeReader } from './render3d/planGrade';
import { floorScheduleCheck, homeCountReading } from './render3d/floorSchedule';
import { verticalCirculation } from './render3d/verticalCirculation';
import { ApartmentFitLedger } from './ui/ApartmentFitLedger';
import { apartmentFloorLinks } from './ui/apartmentFloorLinks';
import { feetAndInches, plainSource } from './ui/plainWords';
import { unitCap, rezoneUnitCap, apartmentMaxima, floorAreaCapDetail, parkingByCode, schemesRailMaxGsf } from './ui/overviewLimits';
import { fetchZoningUnitCaps, type ZoningUnitCaps } from './api/zoningCaps';
import { fetchRezoneOptions, rezoneSummary, type RezoneOptions } from './api/rezoneOptions';
import RezonePanel from './ui/RezonePanel';
import { usePlanScenario } from './finance/usePlanScenario';
import ForSaleFinancials, { forSaleCase, forSaleSpecs } from './finance/ForSaleFinancials';
import { apartmentFloorEvidenceId, createPublicationReceipt, publishForSale, publishRental, selectedRentalScenario } from './finance/publishScenario';
import { webGL2Available } from './render3d/quality';
import { rentalBasis, selectedRentalHeadline, forSaleHeadline, type DetailedHeadline } from './finance/detailedResult';
import { exportRentalWorkbook, exportForSaleWorkbook } from './finance/exportWorkbook';
import { runForSale } from './finance/forSaleModel';
import { rentalInputIssue } from './finance/inputs';
import { activeSaleEvidence } from './finance/SaleComps';
import { modeledSaleBasis, salePublicationBlock } from './finance/forSalePresentation';
import { landBasisLabel, returnsLandBasis, returnsLandClause } from './finance/supportedLand';
import type { SubTab } from './finance/FinancialsV5';
import { fetchProformaSources, proformaSourcesWanted, type SourcesState } from './finance/sources';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Undo2, Redo2, PanelLeftClose, PanelLeftOpen, Pencil, Layers as LayersIcon, Car, Home as HomeIcon } from 'lucide-react';
import EnterpriseSitePlanner from '../../components/EnterpriseSitePlannerShell';
import { ErrorBoundary, SitePlannerErrorBoundary } from '../../components/ErrorBoundary';
import type { SelectedParcel } from '../../types/parcel';
import { createFallbackParcel, isValidParcel } from '../../types/parcel';
import { useBuildableEnvelope } from './api/useBuildableEnvelope';
import type { HomePlacement } from './housing/placement';
import type { HomesPanelSession } from './housing/HomeStudio';
import type { HomeLotNotice } from './ui/HomeModelNotice';
import { useHomeRecovery } from './housing/useHomeRecovery';
import { sameLot } from './housing/homeRecovery';
import { residentialHomes } from './housing/placement';
import { HOME_DESIGNS, isRetiredHomeDesign } from './housing/originalDesigns';
import { fillRefusesDesignId } from './housing/fillAllLots';
import { findAuthoredHome } from './scene/homeRenderIdentity';
import { projectPlansFor } from './housing/projectPlans';
import { collectOmApartmentFloorView } from './om/apartmentFloorView';
import { collectOmHomeMedia, placedOmHomeRefs } from './om/omMedia';
import { dealMarketLabel } from './om/omCopy';
import { omSiteLocation, useOmHeroPack } from './om/omHeroCapture';
import { useOmImpressions } from './om/omImpressions';
import { omModelViewCount, type OmHeroPack } from './om/omHero';
import type { OmAudience } from './om/audiences';
import type { OmDeckInput } from './om/deckModel';
import {
  isApartmentMassingPlan,
  schemeAllowsHomeDesigns,
} from './housing/homeDesignsGate';
import {
  BUILDABLE_PLANS_EVENT,
  closeBuildablePlans,
  parseBuildablePlansState,
  type BuildablePlansState,
} from './housing/buildablePlansRoute';
import { useSitePlanState } from './state/useSitePlanState';
import { workerManager } from '../../workers/workerManager';
import type { Element, FeasibilityViolation } from '../../engine/types';
import type { EdgeClassification } from '../../engine/setbacks';
import { normalizeToPolygon, calculatePolygonCentroid, correctedAreaM2, buffer, intersection, polygons, areaM2 } from '../../engine/geometry';
import { feature4326To3857, feature3857To4326 } from '../../utils/reproject';
import { feetToMeters, METERS_PER_FOOT } from '../../engine/units';
import { typologyToBuildingType, type BuildingSpec } from '../../engine/model';
import { placeBarsAlongEdges } from '../../engine/edgePlacement';
import { buildBuildingFootprint } from '../../engine/buildingGeometry';
import type { Polygon, MultiPolygon } from 'geojson';
import ParametersPanel from './ui/ParametersPanel';
import ResultsPanel from './ui/ResultsPanel';
import KpiStrip, { stallsStat } from './ui/KpiStrip';
import { PlanStatus } from './ui/PlanStatus';
import { parkingCounts, parkingFact, parkingStallsUntraced, stallsAgainstMarketTarget, townhomeParkingWords } from './ui/parkingCounts';
import ContextPanel from './ui/ContextPanel';
import { CensusBanner } from './ui/CensusBanner';
import { routesToLotFit, fetchPermittedUses, normalizePermittedUses, permittedUsesStatus, pickDefaultUse, isNonResidentialOnly, defaultUseFromZoningBase, NON_RESIDENTIAL_USES, type DesignContext, type PermittedUsesStatus } from './api/designContext';
import { CommercialCapacityCard } from './ui/CommercialCapacityCard';
import { fetchPlanPattern, type PlanPattern } from './api/planPattern';
import { onSessionChange } from '../../lib/authSession';
import { mfPlanDrawn } from './api/mfPlanDrawn';
import { PlanPatternPanel } from './ui/PlanPatternPanel';
import { generateSfSitePlan, sfPlanToElements, isSfPlanElement, isDetachedSfPlanElement } from './api/generateSfPlan';
import {
  generateSubdivision, subdivisionToElements, subdivisionSummaryLine,
  type SubdivisionParams, type SubdivisionSummary,
} from './api/generateSubdivision';
import { SubdivisionPanel, schemeParams, type SubdivisionScheme } from './ui/SubdivisionPanel';
import {
  fetchSfV1Plan, fetchSfAiDesign, fetchSfV1Site, fetchPadFill, fetchBfeContour, earthworkHasFlood,
  sfV1ToElements, sfV1Route, isOverride, withoutPattern, withoutFlood, sfV1HeldLand, sfV1FillScenarioOn,
  fetchSfV1DeepSearch, deepSearchOpt, deepWinnerPrecedent,
  fetchSfV1Candidates, summarizeCandidates, competitionErrorText, patternPhrase,
  parcelHoles3857, lotsOnParcelHoles, chooseAutoBest, candidateOpt, RM_COMPETITION_TH_BUDGET_MS,
  accessBanner, isNoStreetAccess, checkCounts,
  type HoleOverlap, type SfV1AutoBest, type SfV1DeepProgress,
  type SfV1Options, type SfV1Summary, type SfV1Response, type SfV1Site, type SfV1CandidatesResponse, bestRequestedOf } from './api/sfV1Plan';
import { editedParkingLimit, heldLandLimit, mfCountLimitLine } from './api/countLimits';
import { offerIsCurrent, ownsPlan } from './planOwnership';
import { SfV1Panel } from './ui/SfV1Panel';
import { EngineWorkingBar, engineWork, useEngineQueued } from './ui/EngineWorkingBar';
import { compareOutcome, isPlaceholderLayout, FIRST_LAYOUT_LABEL, FIRST_LAYOUT_EXPORT_BLOCK, type FirstLayout } from './api/firstLayout';
import { fetchHeightLimitStories } from './api/heightLimit';
import type { SfV1CompetitionState } from './ui/SfV1Competition';
import { assignmentFor, assignmentsFromElements, carryAssignments, commitConceptBatch, commitConceptsWhereTheyFit, restoreHomeAssignments, stampHomeAssignment, type ConceptRequest, type HomeAssignment } from './housing/carry';
import { detachedHouses, houseEligibility, houseForSelection, parentLotOf, type HouseLotEligibility } from './housing/eligibility';
import { keepPlanOnHomeOverlap } from './housing/homeOverlap';
import { catalogFitRows, isStudyCatalogCandidate, isVerifiedCatalogCandidate } from './housing/catalogFit';
import { isProvisionalPad, placeStarterHomesInBackground, placeStarterHomesWithReport, previewStarterHomesInBackground, type StarterReport, type StarterResult } from './housing/starterHomes';
import { homesSchedule, homesScheduleRows } from './housing/schedule';
import { imperviousAreaSf, imperviousNowPct } from './api/impervious';
import { mark, markOnce } from '../../lib/timeline';
import {
  applyStockDesignToHouses,
  designsForParcel,
} from './housing';
import { fetchThV3Plan, forgetThV3Plan, guestParkingLine, thV3ToElements, type ThV3Summary } from './api/thV3Plan';
import { townhomeMetrics, townhomeParking } from './api/townhomeParking';
import { chooseLayout, isFloodSkip, type LayoutKind } from './api/layoutChoice';
import { LayoutChoicePanel } from './ui/LayoutChoicePanel';
import { line2274To3857 } from './api/parcelTopo';
import { engineLong } from './api/engineLong';
import { maximizeCandidates, searchMaxUnits } from './api/mfMaximize';
import { reworkToFitWarning } from './api/reworkToFit';
import ReworkToFitNotice from './ui/ReworkToFitNotice';
import { generateMfSitePlan, generateMfSitePlanV2, mfPlanFailureCause, readMfCandidateArchive, realizeMfFeedback, generateThSitePlan, mfPlanToElements, seedFamilyPlanToElements, parcelRingInCanvasMeters, isSeedFamilyResponse, isMfPlanElement, isContextContractError, listMfCandidates, whenSignedIn, fetchMfMoney, enrichCandidatesWithMoney, SCHEMES_MONEY_LIMIT, type MfCandidate, type MfPin, type MfMoney, type MfAiPick } from './api/generateMfPlan';
import { fetchSfSeed } from './api/sfSeed';
import { validatePlanElements } from '../../engine/validatePlan';
import TabulationPanel from './ui/TabulationPanel';
import FlagsPanel, { isActionableFlag } from './ui/FlagsPanel';
import HbuStrip from './ui/HbuStrip';
import BuiltHeadline from './ui/BuiltHeadline';
import ExportReport from './ui/ExportReport';
import MaxBuildoutHeadline from './ui/MaxBuildoutHeadline';
import { planBasisForParking, planBasisSummaryParts, readablePlanBasis } from './api/planBasisText';
import { fetchMaxBuildout, captureBasis, maxBuildoutMostHomes, parksInStructure, upperBoundFinding, type MaxBuildout } from './api/maxBuildout';
import { fetchPlannerNeighbors, type PlannerNeighbors } from './api/neighbors';
import { fetchParcelTopo, topoView, TopoGrid, type ParcelTopo } from './api/parcelTopo';
import { buildSheetAnnotations, buildSheetTitleBlock } from './api/sheetAnnotations';
import { StreetProfilePanel, buildStreetProfiles } from './ui/StreetProfile';
import { reconcileUnitMix } from './ui/unitMixReconcile';
import { FinancialsPanel } from './ui/FinancialsPanel';
import { PlanFrontierCard } from './ui/PlanFrontierCard';
import { drawnMixToPrice, fetchPlanFinancials, financialsPlan, financialsReasonText, pricingSheetWithDrawnMix, salePricesByPlan, type Financials, type FinancialsOptions } from './api/planFinancials';
import { isLanesParcel, lanesReferenceBlock, LANES_GOVERNING, type LanesReference } from './housing/theLanesRoute';
import {
  compilePlannerContext,
  getPlannerSolverBrief,
  plannerContextToDesignContext,
  plannerContextSummary,
  briefToZoningPatch,
  briefToParkingPatch,
  briefToWorkerBrief,
  describeContextFlag,
  physicalOnlyBlock,
  type PlannerContextResponse,
} from './api/plannerContext';
import { startParcelOpen } from './api/parcelOpenBundle';
import { fetchParcelFrontage, type ParcelFrontage } from './api/parcelFrontage';
import { fetchParcelBuildability, isRefusal, type ParcelBuildability } from './api/parcelBuildability';
import { fetchSeedPlan, type SeedPlan } from './api/seedPlan';
import { seedToElements } from '../../engine/seedToElements';
import { RefusalCard } from './ui/RefusalCard';
import { fetchMassingProgram, type MassingProgram } from './api/massingProgram';
import { recordPlannerFeedback } from './api/plannerFeedback';
import ContextLineage, { resolveContextApplication, contextStateLabel, type PlanLineage } from './ui/ContextLineage';
import { PlanBasisDisclosure, type BasisTone } from './ui/PlanBasisDisclosure';
import { accessBreak, formatGapFt, planStreetMeets } from './api/mfAccess';
import { facilityOnSheet as facilityOnSheetOf, planBasisInWords, readSurfaceParking, reconcileBasisStalls, withSurfaceParking } from './api/surfaceParkingRecord';
import SchemesRail, { schemeNames } from './ui/SchemesRail';
import SchemeCompare from './ui/SchemeCompare';
import ExportMenu from './ui/ExportMenu';
import PlanFeedback, { type FeedbackRun } from './ui/PlanFeedback';
import { RENDER_ACTION_EVENT, RENDER_SERVICE_CONFIGURED } from './render3d/renderActions';
import { canvasToJpeg, describeScene } from './render3d/photoreal';
import { engineFeedbackLine, leversProductOf, mergeChanges, planForFeedback, productOf, type FeedbackChanges } from './api/planFeedback';
import AuthChip from '../../components/AuthChip';
import { SIGN_IN_REQUIRED_MSG } from '../../lib/sitePlanStorage';
import PlanActions, { type PlanChange, type PlanSummary } from './ui/PlanActions';
import AccessCard from './ui/AccessCard';
import AccessFailBanner from './ui/AccessFailBanner';
import { buildStackParking, firstParkingLevelId } from './render3d/buildingStack';
import { garageLevelCounts } from './scene/garageLevels';
import { plannerEscape, leavingAsksFirst, SELF_CLOSING_ON_ESCAPE, type EscapeLayer } from './ui/plannerEscape';
import type { GarageReviewModel } from './render3d/garageReview';
import { gradingRates as gradingRatesOf } from './api/gradingRates';
import { grossAcres, grossAcresText, grossAndNetDensity, siteAcres } from './api/siteAcres';
import { DRIVE_LIMIT_PCT, driveOverLimit } from './render3d/driveLimit';
import { accessFinding, frontageLinesInPlanFrame, ACCESS_READING_CONFLICT, NO_DRIVE_TO_STREET, PARKING_NOT_REACHABLE, reconcileBasisAccess } from './api/accessFinding';
import { apartmentParkingInput, layoutDecisionFacts, resolveExhibitProduct } from './api/exhibitSchedule';
import { createRequestGeneration } from './api/requestGeneration';
import { loadSchemeDrawing } from './api/schemeDrawing';
import { optionReplayMismatch } from './api/optionReplay';
import { useSitePlans } from '../../hooks/useSitePlans';
import type { SavedSitePlan } from '../../lib/sitePlanStorage';
import { buildDrawingScene, sceneEvidence, planRevision, selectionFor, type SelectionCache } from './scene/buildScene';
import { ExhibitSheets } from './ui/ExhibitSheets';
import { useArchStyle } from './ui/archStyle';
import { DOCK_KEY, INSPECTOR_KEY } from './ui/workspaceLayout';
import { initialProjectTab, writeProjectTab, type ProjectTab } from './projectTabs';
import { ProjectHeader, ProjectTabsBar, ProjectContextRow, ProjectFooter, OverviewPage, CompliancePage, RendersPage, FinancialsPage, DocumentsPage, OpenCheckBanner, assumptionsLabel, OVERVIEW_PLAN_ASPECT, type DocumentsWorkbook, type PlanState, type StillState, type OverviewFact, type FindingEvidence, type PackagePart } from './ui/ProjectPages';
import { BUILD_SHA, BUILD_STAMP } from '../../lib/buildInfo';
import { FinancialsV5 } from './finance/FinancialsV5';
import { apartmentUnitsEdited, completeApartmentMix, reconcileApartments } from './api/apartmentReconciliation';
import { assessPlanFeasibility, conditionalPricing } from './api/planFeasibility';
import { designStateOf, pricingIdentity, takeoffGaps, type TakeoffSheet } from './api/designGate';
import { removePlanParking } from './api/manualParkingEdit';
import { usePlanPricing } from './api/usePlanPricing';
import { ProgressRing } from './ui/ProgressRing';
import FinancialImpact, { type BaselineState, type ImpactState } from './ui/FinancialImpact';
import { baselineGap, pricingKey, readBaseline, sameSheet, writeBaseline, type FinancialsSheet, type ImpactBaseline } from './api/financialImpact';
import { financialsSheetOf } from './api/financialsSheet';
import { complianceFindings } from './api/complianceSummary';
import { accessFlag, planChecks } from './api/planChecks';
import { renderSitePlanSheet, sheetLayout } from './scene/sheetSvg';
import type { ExportChoice } from './ui/ExportMenu';
import { currentEntry, isChunkLoadError, loadChunk } from '../../lib/staleBuild';
import { clearRecovery, loadRecovery, openOnNextLoad, saveRecovery, type PlanRecovery } from '../../lib/planRecovery';
// The 3D view is fetched late. Each Retry asks for its file afresh: React keeps a failed lazy
// import for good, so the same lazy component could never recover (audit cf4f0e8, R3).
import { stillIdentity, type RenderStill } from './render3d/RenderUnavailable';
const lazyMassing3D = () => React.lazy(() => loadChunk('3D view', () => import('./ui/Massing3D')));

/**
 * Diagnostics-only escape hatch: when '1', context-free solves render as
 * watermarked, never-persisted DRAFTS (the pre-2026-07-20 behavior) instead of
 * being blocked outright. Never set in production builds — the enterprise
 * posture is that nothing renders without a compiled ordinance context.
 */

/** What identifies a server plan: replaying it draws the same plan. */
interface ServerPlanState {
  seed: number;
  pins: MfPin[];
  product: 'apartments' | 'townhomes';
  /** undefined = the active context; a string = a stored one; null = the pre-context path. */
  contextId: string | null | undefined;
  /** The saved option this plan is, when it is one. */
  candidateId: string | null;
  summary: PlanSummary;
}
type HistoryEntry = { kind: 'local'; buildings: BuildingSpec[] } | { kind: 'server'; state: ServerPlanState };

type SiteWorkspaceProps = {
  parcel: SelectedParcel;
  /** leave the project (the header's Projects link and its close button) */
  onClose?: (() => void) | undefined;
  /** the tab an explicit action asked for (Site Planner, Underwrite): it wins over a tab an older address carried */
  initialTab?: ProjectTab | undefined;
};

/** The parcel as one polygon in EPSG:3857 for screening suggested homes: a single polygon, or a
 *  multipolygon of one member (common in the parcel records); null when it is truly several pieces. */
function starterBoundary(geometry: Polygon | MultiPolygon | undefined): Polygon | null {
  const poly: Polygon | null = geometry?.type === 'Polygon' ? geometry
    : geometry?.type === 'MultiPolygon' && geometry.coordinates.length === 1 ? { type: 'Polygon', coordinates: geometry.coordinates[0]! } : null;
  const xy = poly?.coordinates[0]?.[0];
  if (!poly || !xy) return null;
  return Math.abs(xy[0] ?? 0) > 1000 || Math.abs(xy[1] ?? 0) > 1000 ? poly : feature4326To3857(poly) as Polygon;
}

/** A saved plan's schedule as the scene's plan revision reads it (the same units and stalls the sheet is built from). */
/** What putting a by-right answer on the sheet did: accepted, and the plan revision it accepted (null for an empty answer). */
export interface SfV1Applied { accepted: boolean; revision: string | null }

function savedSchedule(m: { totalUnits?: number | null; stallsDrawn?: number | null; stallsProvided?: number | null; parkingStatus?: string | null } | null | undefined) {
  return m ? { units: m.totalUnits ?? null, stalls: m.stallsDrawn ?? m.stallsProvided ?? null, status: m.parkingStatus ?? null } : null;
}

const MtViewStreetEntryStudy = React.lazy(() => loadChunk('street-entry draft', () => import('./studies/MtViewStreetEntryStudy')));
const HomeStudio = React.lazy(() => loadChunk('home studio', () => import('./housing/HomeStudio')));
const lazyBuildingStackView = () => React.lazy(() => loadChunk('building stack', () => import('./render3d/BuildingStackView')));
const BuildablePlansWorkspace = React.lazy(() => loadChunk('buildable plans workspace', () => import('./housing/BuildablePlansWorkspace')));

const SiteWorkspace: React.FC<SiteWorkspaceProps> = ({ parcel, onClose, initialTab }) => {
  const {
    config,
    updateConfig,
    elements,
    metrics: storedMetrics,
    setPlanOutput,
    alternatives,
    solveScores,
    selectedSolveIndex,
    selectedSolve,
    selectSolve,
    applyAlternatives,
    normalizedGeometry,
    isValidParcel: hasValidGeometry
  } = useSitePlanState(parcel);
  const [thV3Summary, setThV3Summary] = useState<ThV3Summary | null>(null);
  // Recount committed homes after a choice, undo or reload. Never count a preview or a previous sheet's stalls.
  const thParking = useMemo(() => townhomeParking(elements, thV3Summary, storedMetrics), [elements, thV3Summary, storedMetrics]);
  const metrics = useMemo(() => thParking && thV3Summary
    ? townhomeMetrics(thV3Summary, thParking, storedMetrics) : storedMetrics, [thV3Summary, thParking, storedMetrics]);
  // WO-1b/c: derived street frontage (fn_parcel_frontage). Brief-first: the
  // worker mapper prefers the compiled brief's front_edge once the compiler
  // maps it; until then this direct fetch powers street-edge-first massing,
  // the landlocked banner, and curb-cut suppression.
  const [frontage, setFrontage] = useState<ParcelFrontage | null>(null);
  // the access break the 3D view draws (set where it is computed, below): the shared model reads it at build time
  const routeBreakRef = useRef<ReturnType<typeof accessBreak> | null>(null);
  // the parcel's street frontage in the 3D model's local metres: where an infill home's services meet the public mains
  const pedestrianFrontage = useMemo(() => {
    const g = frontage?.primary?.geom_2274 as { type?: string; coordinates?: number[][] } | undefined;
    if (frontage?.landlocked || !g || g.type !== 'LineString' || !g.coordinates || g.coordinates.length < 2) return undefined;
    try { return line2274To3857(g.coordinates as never) as number[][]; } catch { return undefined; }
  }, [frontage]);
  const frontageLocal = useCallback((data: { toLocal: (p: number[]) => number[] }): Array<Array<[number, number]>> =>
    pedestrianFrontage ? [pedestrianFrontage.map(p => { const q = data.toLocal(p); return [q[0]!, q[1]!]; })] : [], [pedestrianFrontage]);
  const frontageRef = useRef<ParcelFrontage | null>(null);
  frontageRef.current = frontage;
  // WO3: the massing program (composition directive + rationale). Brief-first
  // like frontage; MF only (the TH product has its own grammar).
  const [massingProg, setMassingProg] = useState<MassingProgram | null>(null);
  const massingRef = useRef<MassingProgram | null>(null);
  massingRef.current = massingProg;
  const { status, envelope, rpcMetrics, edgeClassifications, error: envelopeError } = useBuildableEnvelope(parcel, frontage?.primary?.bearing_deg ?? null);
  const [isGenerating, setIsGenerating] = useState(false);
  // the automatic first apartment plan on opening a parcel (autoPlanMf) runs outside isGenerating; while it runs the page
  // says the planner is working (owner, 12-09, 451 Ponder Pl: "We need the loading circle here that shows the site planner
  // is working"): 20 s of "No plan on the sheet" read as nothing happening
  const [autoMfDrawing, setAutoMfDrawing] = useState(false);
  const engineQueued = useEngineQueued();
  // the first apartment layout while the engine has not finished comparing it, and what the comparison said when it ended
  // (firstLayout.ts). The ref is the same record for the comparison's own answer, which arrives outside a render.
  const [firstLayout, setFirstLayoutState] = useState<(FirstLayout & { fid: number }) | null>(null);
  const firstLayoutRef = useRef<(FirstLayout & { fid: number }) | null>(null);
  const setFirstLayout = useCallback((v: (FirstLayout & { fid: number }) | null) => { firstLayoutRef.current = v; setFirstLayoutState(v); }, []);
  const firstLayoutActions = useRef<{ retry: () => void; accept: () => void } | null>(null);
  const [viewMode, setViewMode] = useState<'2d' | '3d' | 'grading' | 'utilities'>('2d');
  const [violations, setViolations] = useState<FeasibilityViolation[]>([]);
  // Workspace shell (3b): the canvas is the workspace — parameters live in a
  // collapsible left rail, reporting in tabs docked under the canvas.
  // The drawing has the screen. The inspector beside it and the schedule under it start closed
  // and open on request; the choice is kept on the device.
  const remembered = (key: string): boolean | null => {
    try { const v = localStorage.getItem(key); return v === 'open' ? true : v === 'closed' ? false : null; } catch { return null; }
  };
  const remember = (key: string, open: boolean) => { try { localStorage.setItem(key, open ? 'open' : 'closed'); } catch { /* the choice holds for this visit */ } };
  const [leftRailCollapsed, setLeftRailCollapsedState] = useState(() => !(remembered(INSPECTOR_KEY) ?? false));
  const setLeftRailCollapsed = useCallback((next: boolean | ((c: boolean) => boolean)) => {
    setLeftRailCollapsedState(c => { const v = typeof next === 'function' ? next(c) : next; remember(INSPECTOR_KEY, !v); return v; });
  }, []);
  const [dockOpen, setDockOpenState] = useState(() => remembered(DOCK_KEY) ?? false);
  const setDockOpen = useCallback((open: boolean) => { remember(DOCK_KEY, open); setDockOpenState(open); }, []);
  const [dockTab, setDockTab] = useState<'tabulation' | 'schemes' | 'flags' | 'results' | 'profile' | 'financials'>('tabulation');
  // The project's tabs (proforma workspace reorganization, 2026-12-01): the planner stays mounted under the
  // other tabs, so its selection, edits, history and view survive a trip to Overview or Financials and back.
  const [projectTab, setProjectTabState] = useState<ProjectTab>(() => initialTab ?? initialProjectTab());
  // an explicit destination replaces the address's tab at once, so Back, a refresh and a shared link agree with the screen
  useEffect(() => { if (initialTab) writeProjectTab(initialTab); }, [initialTab]);
  // Edit plan (handoff mockup 02): the drawing tools, Add Building, undo/redo and the plan actions come out on request
  const manualEdit = useRef<Element[] | null>(null);
  const [editMode, setEditMode] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);
  const [floorJump, setFloorJump] = useState<{ key: string; id: string; token: number } | null>(null);
  const setProjectTab = useCallback((t: ProjectTab) => { setFloorJump(null); setProjectTabState(t); writeProjectTab(t); }, []);
  // the Financial impact card beside the plan: open unless the user folded it
  const [impactCollapsed, setImpactCollapsedState] = useState(() => remembered('pp:financial-impact') === false);
  const setImpactCollapsed = useCallback((v: boolean) => { remember('pp:financial-impact', !v); setImpactCollapsedState(v); }, []);
  // On a laptop-height screen the 3D view gets the room: an open schedule dock folds while 3D is
  // shown and comes back in 2D (PR 221 audit: Main's 3D was a shallow strip under the tables).
  const dockFoldedFor3dRef = useRef(false);
  // the same short screen in 3D folds the plan's headline and basis row too: they describe the
  // 2D plan and return with it (Main's 3D was 471 px tall at 1536 × 791 with the dock folded)
  const [shortScreen, setShortScreen] = useState(() => typeof window !== 'undefined' && window.innerHeight < 900);
  useEffect(() => {
    const on = () => setShortScreen(window.innerHeight < 900);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  const compact3d = viewMode === '3d' && shortScreen;
  useEffect(() => {
    const short = typeof window !== 'undefined' && window.innerHeight < 900;
    if (viewMode === '3d' && short && dockOpen) { dockFoldedFor3dRef.current = true; setDockOpenState(false); }
    if (viewMode === '2d' && dockFoldedFor3dRef.current) { dockFoldedFor3dRef.current = false; setDockOpenState(true); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewMode]);
  // The drawing scene path (2026-11-11). `?drawing=classic` turns it off: the
  // plan, the 3D view and the export then draw exactly as they did before it.
  const classicDrawing = useMemo(() => {
    try { return new URLSearchParams(window.location.search).get('drawing') === 'classic'; } catch { return false; }
  }, []);
  const [sheetsOpen, setSheetsOpen] = useState(false);
  const [mtViewStudyOpen, setMtViewStudyOpen] = useState(false);
  const [stackRevision, setStackRevision] = useState<string | null>(null);
  const [garageReviewKey, setGarageReviewKey] = useState<string | null>(null);
  const [parkingFloor, setParkingFloor] = useState<{key:string;id:string}|null>(null);
  const stackTrigger = useRef<HTMLButtonElement>(null);
  const [homesOpen, setHomesOpen] = useState(false);
  /** Homes panel tab / choice kept across Financials (SF-11); cleared on parcel change. */
  const [homesSession, setHomesSession] = useState<(HomesPanelSession & { parcel: string }) | null>(null);
  const [plansWorkspaceOpen, setPlansWorkspaceOpen] = useState(() => {
    const route = parseBuildablePlansState();
    return route.open && (!route.parcelId || route.parcelId === String(parcel.ogc_fid));
  });
  const [homeDesignerTarget, setHomeDesignerTarget] = useState<{ houseId: string; designId: string | null; houseIds: string[] } | null>(null);
  const [houseStudy, setHouseStudy] = useState<{ parcel: string; base: Element[]; study: HomePlacement; focusToken?: number } | null>(null);
  // Only a deliberate "Preview in 3D" request reframes the current camera.
  const homeFocusRequest = useRef(0);
  const closeHomes = useCallback(() => { setHomesOpen(false); setHouseStudy(null); setHomeDesignerTarget(null); }, []);
  // One way into the one Homes panel (owner, 12-10: "The single family UI/UX needs to be clean and clear"): the toolbar
  // button, the left rail and the inspector all come here. The plans workspace gives way to it.
  const openHomes = useCallback(() => { closeBuildablePlans(); setPlansWorkspaceOpen(false); setHomesOpen(true); }, []);
  useEffect(() => { setHomesSession(null); }, [parcel.ogc_fid]);
  const onHomesSessionChange = useCallback((session: HomesPanelSession) => {
    setHomesSession({ ...session, parcel: String(parcel.ogc_fid) });
  }, [parcel.ogc_fid]);
  useEffect(() => {
    const onPlans = (e: Event) => {
      const detail = (e as CustomEvent<BuildablePlansState>).detail;
      const show = Boolean(detail?.open && (!detail.parcelId || detail.parcelId === String(parcel.ogc_fid)));
      if (show) closeHomes();
      setPlansWorkspaceOpen(show);
    };
    const onHistory = () => {
      const route = parseBuildablePlansState();
      const show = route.open && (!route.parcelId || route.parcelId === String(parcel.ogc_fid));
      if (show) closeHomes();
      setPlansWorkspaceOpen(show);
    };
    document.addEventListener(BUILDABLE_PLANS_EVENT, onPlans);
    window.addEventListener('popstate', onHistory);
    return () => { document.removeEventListener(BUILDABLE_PLANS_EVENT, onPlans); window.removeEventListener('popstate', onHistory); };
  }, [parcel.ogc_fid, closeHomes]);
  // which sheet the Export menu opened, and whether it asked for the whole set
  const [sheetsAsk, setSheetsAsk] = useState<{ initial: 'plan' | 'view' | 'section'; printSet: boolean }>({ initial: 'plan', printSet: false });
  const [sceneSelection, setSceneSelection] = useState<SelectionCache | null>(null);
  // Exit artifact (P1-5): print-ready scheme report with a plan snapshot.
  const [exportOpen, setExportOpen] = useState(false);
  const [exportPng, setExportPng] = useState<string | null>(null);
  const openExport = useCallback(() => {
    const canvas = document.querySelector('canvas[data-export="site-plan"]') as HTMLCanvasElement | null;
    try {
      setExportPng(canvas ? canvas.toDataURL('image/png') : null);
    } catch {
      setExportPng(null);
    }
    setExportOpen(true);
  }, []);
  // An ERROR-severity violation is never something to hunt for in a tab —
  // surface the Flags dock the moment one lands.
  useEffect(() => {
    if (violations.some(v => v.severity === 'error')) { setDockTab('flags'); setDockOpenState(true); }
  }, [violations]);

  // ── Design-context engine (brief Phase 1) ────────────────────────────────
  const contextOgcFid = useMemo(() => {
    const n = Number(parcel.ogc_fid);
    // a combined site (an assemblage) carries a negative id
    return Number.isInteger(n) && n !== 0 ? n : null;
  }, [parcel.ogc_fid]);
  const activeSiteRef = useRef(contextOgcFid);
  activeSiteRef.current = contextOgcFid;
  // Initial use is a placeholder — the workspace corrects it to the parcel's
  // highest-intensity as-of-right use unless the user picked one.
  const [contextUse, setContextUse] = useState('single_family');
  const userPickedUseRef = useRef(false);
  const handleUseChange = useCallback((use: string) => {
    userPickedUseRef.current = true;
    setContextUse(use);
  }, []);
  const appliedContextRef = useRef<string | null>(null);

  // WO-1b: frontage travels with the parcel, not the compile — fetch once
  // per parcel and cache (parcelFrontage module dedupes in-flight calls).
  useEffect(() => {
    let cancelled = false;
    setFrontage(null);
    if (contextOgcFid == null) return;
    startParcelOpen(contextOgcFid);
    fetchParcelFrontage(contextOgcFid).then(f => {
      if (!cancelled) setFrontage(f);
    });
    setMassingProg(null);
    fetchMassingProgram(contextOgcFid, 'multifamily').then(m => {
      if (!cancelled) setMassingProg(m);
    });
    return () => { cancelled = true; };
  }, [contextOgcFid]);

  // ── ONE compiled planner context (planner_context_v2) drives everything ──
  // ContextPanel display, server generation (v2), worker grounding, plan
  // lineage, and feedback events all read this snapshot. Nothing else fetches
  // context. Exactly one snapshot is active per parcel + selected use +
  // normalized intent; a use switch clears it before compiling the next one.
  const [plannerCtx, setPlannerCtx] = useState<PlannerContextResponse | null>(null);
  const plannerCtxRef = useRef<PlannerContextResponse | null>(null);
  const [plannerLoading, setPlannerLoading] = useState(false);
  const [permittedUses, setPermittedUses] = useState<string[]>([]);
  // What the LAST generated plan said about its own basis (context id/version,
  // generator/score lineage, result summary). Drives the honest "Context
  // applied" strip — never inferred from the active context.
  const [planLineage, setPlanLineage] = useState<PlanLineage | null>(null);
  // Use/context changed after this plan was generated → it no longer reflects
  // the active planning basis. Cleared by the next successful generation.
  const [planStale, setPlanStale] = useState(false);
  const lastCompiledUseRef = useRef<string | null>(null);
  // The first compile must be for the FINAL default use — compiling while the
  // as-of-right correction is still in flight routed plans off a
  // wrong-use context (seen live: single_family compile racing multi_family
  // correction on an RM40 parcel).
  const [useResolved, setUseResolved] = useState(false);
  const [generationBlocked, setGenerationBlocked] = useState(false);
  const generationBlockedRef = useRef(false);

  // ── SF lot generator (brief Phase 2) ─────────────────────────────────────
  const [isGeneratingLots, setIsGeneratingLots] = useState(false);
  // Per-task timings and outcomes for the evidence hook (the cohort retest,
  // 2026-11-09: "record timings and reason codes for context compile, solve,
  // fallback"): each task's last duration, read off its own busy flag.
  const taskTimingsRef = useRef<{ compileMs: number | null; massingMs: number | null; lotFitMs: number | null; compileStarted: number | null; massingStarted: number | null; lotFitStarted: number | null }>({
    compileMs: null, massingMs: null, lotFitMs: null, compileStarted: null, massingStarted: null, lotFitStarted: null,
  });
  const [taskTimingsVersion, setTaskTimingsVersion] = useState(0);
  const [lotFitSummary, setLotFitSummary] = useState<string | null>(null);
  // Subdivision generator (2026-09-03): the neighbourhood the server drew and
  // the scheme it was asked for (district lots / SP 25-ft / SP + amenity).
  const [subdivisionSummary, setSubdivisionSummary] = useState<SubdivisionSummary | null>(null);
  const [subdivisionScheme, setSubdivisionScheme] = useState<SubdivisionScheme>('district');
  const subdivisionParamsRef = useRef<SubdivisionParams>({});
  // By-right subdivision (sf_v1, 2026-10-27): what the district's own
  // standards draw, its self-grading tests, and the override the user asked
  // for (a lot module, the floodway-only fill scenario) — never the default.
  const [sfV1Summary, setSfV1Summary] = useState<SfV1Summary | null>(null);
  const [sfV1Override, setSfV1Override] = useState<SfV1Options>({});
  // the code's height limit in stories (a residential district often records no limit in feet), for suggesting homes
  const [heightStories, setHeightStories] = useState<{ fid: number; stories: number | null } | null>(null);
  const heightStoriesRef = useRef<number | null>(null);
  const sfV1OverrideRef = useRef<SfV1Options>({});
  /** The elements the engine last put on the sheet (renderSfV1Answer), and whether the user has saved, exported or sent
   *  feedback on the plan since: together they say when a late search result must be offered, not swapped in. */
  const engineElementsRef = useRef<Element[] | null>(null);
  const planCommittedRef = useRef(false);
  const deepOfferRef = useRef<{ plan: SfV1Response; opt: SfV1Options; parcel: string; seq: number } | null>(null);
  const parcelIdRef = useRef(String(parcel.ogc_fid));
  parcelIdRef.current = String(parcel.ogc_fid);
  // every export (sheets, set, 3D image, photoreal, the 4K panel) makes the plan on the sheet the user's
  useEffect(() => {
    const own = () => { planCommittedRef.current = true; };
    window.addEventListener('pp:plan-exported', own);
    return () => window.removeEventListener('pp:plan-exported', own);
  }, []);
  // The ground-at-BFE contour of the earthwork view (EPSG:2274 lines from the DEM).
  const [bfeContour, setBfeContour] = useState<{ bfeFt: number; lines: number[][][] } | null>(null);
  // The site the generator worked on (what the flood hold took out) for the shown answer.
  const [sfV1Site, setSfV1Site] = useState<SfV1Site | null>(null);
  // The pattern competition (fn_sf_v1_candidates, 2026-11-04): grid,
  // neighborhood and the loop grammar side by side; `best` and `structured`
  // can each be put on the sheet. `sfV1Shown` names the grammar on the sheet
  // ('loop' = the default by-right answer).
  const [sfV1Competition, setSfV1Competition] = useState<SfV1CompetitionState | null>(null);
  const [sfV1Shown, setSfV1Shown] = useState<string>('loop');
  const sfV1CandidatesRef = useRef<SfV1CandidatesResponse | null>(null);
  const sfV1DefaultRespRef = useRef<SfV1Response | null>(null);
  const competitionSeqRef = useRef(0);
  // The deep search (engine g41): keeps looking after the plan is on the sheet and swaps in a plan with more lots.
  const [sfV1Deep, setSfV1Deep] = useState<SfV1DeepProgress | null>(null);
  // the ask (competitionSeqRef) whose search that progress belongs to
  const deepSeqRef = useRef(0);
  useEffect(() => { setSfV1Deep(null); }, [contextOgcFid]);
  // Every massing call carries a run number; a response that comes back
  // after a newer call started, or after the parcel changed, is discarded
  // (the scope's P0.1: a delayed response from an old parcel or scheme cannot
  // replace the current plan).
  const mfRunSeqRef = useRef(0);
  useEffect(() => {
    mfRunSeqRef.current += 1;
    return () => {
      // Retire the draw and the comparison that could still price or replace its layout.
      mfRunSeqRef.current += 1;
      firstLayoutRef.current = null;
    };
  }, [contextOgcFid]);
  // The single-family seed was asked for the one house and could not place it.
  const [sfSeedError, setSfSeedError] = useState<string | null>(null);
  // The compile's physical verdict when it blocks a by-right use (the floodplain).
  const [physicalBlockReason, setPhysicalBlockReason] = useState<string | null>(null);
  // Drawn lots lying in the parcel's holes (other owners' lots inside it: 0 Longwood Pl).
  const [sfV1HoleOverlap, setSfV1HoleOverlap] = useState<HoleOverlap | null>(null);
  // Home changes on single lots (audit 2026-11-26): the plan before the last
  // change, kept only while the plan on the sheet is the one that change drew.
  // Home changes as an undo/redo history (masterplan audit 11-26). It belongs to the plan the last
  // step drew: once the sheet moves on (a re-solve, another option), the history goes.
  type HomeStep = { elements: Element[]; assignments: HomeAssignment[]; message: string };
  const [homeHistory, setHomeHistory] = useState<{ past: HomeStep[]; future: HomeStep[]; current: Element[]; message: string } | null>(null);
  // House choices made on this parcel, remembered by the ground they stand on so a re-solve can
  // put them back where they still fit (housing/carry.ts), and what the last re-solve did with them.
  const homeAssignmentsRef = useRef<{ parcel: string; list: HomeAssignment[] }>({ parcel: '', list: [] });
  const [massing3dTry, setMassing3dTry] = useState(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const Massing3D = useMemo(lazyMassing3D, [massing3dTry]);
  const [stackTry, retryStack] = useState(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const BuildingStackView = useMemo(lazyBuildingStackView, [stackTry]);
  const homeSetbacksRef = useRef<{ front: number; side: number; rear: number }>({ front: 20, side: 5, rear: 20 });
  const homeStudioBoundaryRef = useRef<Element['geometry'] | null>(null);
  const homeFitContextRef = useRef({ governingRulesLoaded: false });
  // Stock publisher records presently provide listing facts only. They cannot be silently routed to verified Apply.
  const allowStockPlacement = useCallback(() => false, []);
  const thParamsRef = useRef<Record<string, number | boolean>>({});
  // the home-change history as the top bar and Ctrl+Z see it
  const validateHomePlacement = useCallback((designId: string, houseId: string, staged: Element[], boundary: Element['geometry'] | null | undefined,
    height: number | null | undefined, intent: 'verified' | 'study', revision?: string) => {
    // the release asked for: the catalogue's, or an earlier one named by its revision (the home standing on a lot)
    const design = findAuthoredHome(designId, revision);
    const house = staged.find(e => e.id === houseId);
    if (!design || !house) return 'A selected house or design is no longer available.';
    // the same screen as the starter and the lot's fit list: the height limit in feet and in stories
    const row = catalogFitRows([design], house, staged, boundary, height, { governingRulesLoaded: homeFitContextRef.current.governingRulesLoaded, maxStories: heightStoriesRef.current })[0];
    const pass = row && (intent === 'study' ? isStudyCatalogCandidate(row) : isVerifiedCatalogCandidate(row));
    return pass ? null : `${parentLotOf(house, staged)?.name ?? house.name}: ${row?.result?.reason ?? row?.badge ?? 'fit could not be verified'}.`;
  }, []);
  const homeStepRef = useRef<{ canUndo: boolean; canRedo: boolean; step: (dir: 'undo' | 'redo') => void } | null>(null);
  // the plan's roofed and paved area when the by-right answer landed (api/impervious): the
  // baseline the panel's impervious figure is moved from after home changes (audit 9379472 F1)
  const [sfImperviousBaseSf, setSfImperviousBaseSf] = useState<number | null>(null);
  // the by-right plan as it stood before a re-solve, kept while a locked home conflicts with the new one
  type SfSnapshot = {
    elements: Element[]; metrics: typeof metrics; summary: SfV1Summary | null; th: ThV3Summary | null;
    impBase: number | null; override: SfV1Options; thOptions: Record<string, number | boolean>; shown: string; assignments: HomeAssignment[]; basis: string | null; lineage: PlanLineage | null;
  };
  const sfSnapshotRef = useRef<SfSnapshot | null>(null);
  // the plan as it stood when a re-solve began: what "Return to the previous plan" restores. Taken before
  // the solve renders anything, so it still carries the previous override (the override control sets the
  // new one, then asks for the solve).
  const solveFromRef = useRef<SfSnapshot | null>(null);
  // why each lot did or did not get a suggested home on the last fresh solve (audit eb378b1)
  // `pending`: the plan a background screening is running on (plans over 24 lots)
  const [starterReport, setStarterReport] = useState<{ parcel: string; report: StarterReport[]; skipped: string | null; pending?: Element[] | undefined } | null>(null);
  const [homeLockConflict, setHomeLockConflict] = useState<{ before: SfSnapshot; lost: Array<{ lotLabel: string; designId: string; reason: string }> } | null>(null);
  const [homeAssignmentError, setHomeAssignmentError] = useState<string | null>(null);
  const [homeCarry, setHomeCarry] = useState<{ kept: number; lost: Array<{ lotLabel: string; designId: string; reason: string }> } | null>(null);
  // The competition's best on the sheet in place of the default answer, and why
  // (the default drew no lots, the same lots on a worse plan, or fewer lots).
  const [sfV1AutoBest, setSfV1AutoBest] = useState<SfV1AutoBest | null>(null);
  const sfV1ShownRef = useRef<string>('loop');
  const renderSfV1Ref = useRef<((resp: SfV1Response, opt: SfV1Options, shown: string, stillWanted?: () => boolean) => Promise<SfV1Applied>) | null>(null);
  const elementsRef = useRef<Element[]>([]);
  const metricsRef = useRef<typeof metrics>(metrics);
  // The layout choice on multifamily land (the owner, 2026-11-04): the
  // multifamily plan by default where it places more homes, with a switch to
  // the neighborhood layout (the competition's best: townhomes from th_v3, or
  // house lots). The multifamily side is the plan last drawn by the massing
  // engine; `layoutAuto` = the neighborhood went on the sheet by itself.
  const [mfLayoutHomes, setMfLayoutHomes] = useState<{ homes: number | null; product: 'apartments' | 'townhomes'; failed: boolean } | null>(null);
  const mfLayoutHomesRef = useRef<{ homes: number | null; product: 'apartments' | 'townhomes'; failed: boolean } | null>(null);
  const lastMfLayout = useRef<{ key: string; response: NonNullable<Awaited<ReturnType<typeof generateMfSitePlanV2>>> } | null>(null);
  const [layoutAuto, setLayoutAuto] = useState(false);
  const layoutUserChoseRef = useRef(false);
  const layoutCompetitionRanRef = useRef(false);
  const [thV3Error, setThV3Error] = useState<string | null>(null);
  const drawNeighborhoodRef = useRef<((requested: string) => Promise<boolean>) | null>(null);
  const runLayoutCompetitionRef = useRef<((fid: number) => void) | null>(null);
  const layoutChoiceRef = useRef<ReturnType<typeof chooseLayout> | null>(null);

  // ── HBU / regime plan routing ─────────────────────────────────────────────
  // What we planned and WHY, shown under the KPI bar ("Plan basis: …").
  const [planBasis, setPlanBasis] = useState<string | null>(null);
  // 'sf' = lot generator; 'mf' = client massing engine (fallback);
  // 'mf-server' = server-generated site system (bars + drives + parking +
  // courts from fn_generate_mf_site_plan). Static modes ('sf', 'mf-server')
  // guard the live re-solver and drag pump — those plans vary by
  // REGENERATION (candidate tree), not by local re-packing.
  const planModeRef = useRef<'sf' | 'mf' | 'mf-server' | null>(null);
  const mfSeedRef = useRef(1);
  // Product within the multifamily legal basis: stacked apartments (mf
  // generator) or attached townhomes (th generator, attached-dwelling
  // ordinance standards). Both route through the same compiled context.
  const [product, setProduct] = useState<'apartments' | 'townhomes'>('apartments');
  const productRef = useRef<'apartments' | 'townhomes'>('apartments');
  // A2 edit-as-regeneration state: current pins + the candidate the next
  // variation descends from; A1 rail data.
  const mfPinsRef = useRef<MfPin[]>([]);
  const mfRegenInFlightRef = useRef(false);
  // Degraded-mode honesty: true when the visible plan was built on default
  // assumptions (context unavailable/timed out). Drafts are watermarked and
  // never persisted — degraded output must not look authoritative.
  // ENTERPRISE POSTURE (default): context-free massing does not render AT ALL —
  // a failed/hung compile blocks the canvas behind a Retry screen instead of
  // drafting. The watermarked-draft path survives only behind this diagnostics
  // flag; the one draft that remains without it is the explicit replay of a
  // pre-contract saved scheme (its stored basis IS the legacy generator).
  const [draftMode, setDraftMode] = useState(false);
  const draftModeRef = useRef(false);
  const markDraft = useCallback((v: boolean) => {
    draftModeRef.current = v;
    setDraftMode(v);
  }, []);
  // Massing blocked because no compiled context exists (compile failed or hung).
  // Distinct from generationBlocked (use not permitted): this is "we don't KNOW
  // the rules yet", that is "the rules say no".
  const [compileBlocked, setCompileBlocked] = useState<string | null>(null);
  const compileBlockedRef = useRef<string | null>(null);
  const markCompileBlocked = useCallback((reason: string | null) => {
    compileBlockedRef.current = reason;
    setCompileBlocked(reason);
  }, []);
  // Order-6 item 5c (Eric-decided): a FAILED server plan shows an error card
  // naming its cause + Retry — never the improvised worker corner plan. This
  // is what makes distinct failures look distinct: compile failed (Retry
  // screen) ≠ use not permitted (generation blocked) ≠ parcel refuses
  // (RefusalCard) ≠ massing failed (THIS card).
  const [serverPlanError, setServerPlanError] = useState<string | null>(null);
  // The cause travels by ref from the failure site inside runServerMfPlan to
  // whichever caller decides to show the card.
  const serverFailCauseRef = useRef<string | null>(null);
  // Zero-overlap gate bookkeeping: one silent re-solve per gesture on the
  // server path; rejected worker candidates surface in the solves rail.
  const serverGeoRetryRef = useRef(false);
  // Why the last server solve was rejected by the geometry gate (null = it
  // wasn't). The auto-plan's worker fallback re-surfaces this AFTER the worker
  // result lands, so a rejected server plan never silently becomes a worker
  // plan with no explanation.
  const serverRejectRef = useRef<string | null>(null);
  const [solveRejected, setSolveRejected] = useState<{ count: number; reasons: string[] } | null>(null);
  // Bumping this recompiles the context (the Retry button on the amber banner)
  const [compileNonce, setCompileNonce] = useState(0);
  // SF-first objective: the lot's legal max-buildout envelope (fn_max_buildout)
  const [maxBuildout, setMaxBuildout] = useState<MaxBuildout | null>(null);
  // Neighborhood context: neighbor parcels/buildings/streets (display-only)
  const [neighbors, setNeighbors] = useState<PlannerNeighbors | null>(null);
  // Existing topography (USGS 3DEP via fn_parcel_topo): contours on the sheet,
  // spot grades at the stations, the street profiles. Display and profiling
  // only — no generator reads it yet.
  const [topo, setTopo] = useState<ParcelTopo | null>(null);
  // the parcel whose terrain request has answered, with terrain or without: a plan with no terrain is priced without a takeoff
  const [topoAnswered, setTopoAnswered] = useState<number | null>(null);
  const [showTopo, setShowTopo] = useState(true);
  // the grading plan over the 2D drawing, from the same graded surface as the Grading view, the 3D and the pro forma (owner, 12-08)
  const [showGrading, setShowGrading] = useState(false);
  const [gradingLayer, setGradingLayer] = useState<import('./render3d/gradingOverlay').GradingOverlay | null>(null);
  // J1: the engine's buildability verdict — a refused parcel is a first-class
  // result (RefusalCard), fetched the moment the parcel opens.
  const [buildability, setBuildability] = useState<ParcelBuildability | null>(null);
  // Order-8: the parcel permits commercial/industrial but NO residential use
  // as-of-right — the massing engines cannot serve it; the capacity card can.
  const [nonResidentialOnly, setNonResidentialOnly] = useState(false);
  // The selected use is permitted but no massing engine draws it (commercial,
  // industrial): the compile is not attempted, no solver is dispatched, the
  // capacity card carries the ordinance caps (the scope's P0.3, 2026-11-09).
  const [unsupportedUse, setUnsupportedUse] = useState<string | null>(null);
  // An SP parcel whose ordinance is not loaded: the resolver names the bill
  // and the case; no use resolves, so nothing compiles or seeds (2026-11-09).
  const [spOrdinance, setSpOrdinance] = useState<PermittedUsesStatus | null>(null);
  const spOrdinanceRef = useRef<PermittedUsesStatus | null>(null);
  // Plan-organization layer (fn_plan_pattern): how this site should be
  // organized, with precedent plans and an honest generator-alignment verdict.
  const [planPattern, setPlanPattern] = useState<PlanPattern | null>(null);
  // Stage-1+2 seed plan (order-4 item 1): the engine's placed composition,
  // drawn stage-ordered behind the Seed toggle.
  const [seedPlan, setSeedPlan] = useState<SeedPlan | null>(null);
  const [showSeed, setShowSeed] = useState(false);
  // Live-drag pump (dynamic site plans): drag events coalesce latest-wins
  // into preview solves (persist=false); the release commits the candidate.
  // which plan request is the latest: a late answer never replaces a newer choice (api/requestGeneration)
  const planRequests = useRef(createRequestGeneration()).current;
  const pendingMfRegenRef = useRef<{ pins: MfPin[]; final: boolean; dropPinIndex: number | null } | null>(null);
  const dragPinRef = useRef<{
    elementId: string;
    pinIndex: number;
    /** Gesture-start dims — the release compares against these to record the
     *  honest feedback event type (moved vs resized vs rotated). */
    startW?: number;
    startD?: number;
    startRot?: number;
  } | null>(null);
  // A3: local-sales valuation of the CURRENT scheme — ticks during drags
  const [serverMoney, setServerMoney] = useState<MfMoney | null>(null);
  const moneyRunSeq = useRef(0);
  const loadMoney = useCallback((gfaSqft?: number, units?: number) => {
    const seq = ++moneyRunSeq.current;
    setServerMoney(null);
    if (contextOgcFid == null || !gfaSqft) return;
    fetchMfMoney(contextOgcFid, gfaSqft, units)
      .then(m => { if (seq === moneyRunSeq.current && contextOgcFid === activeSiteRef.current) setServerMoney(m); })
      .catch(() => undefined);
  }, [contextOgcFid]);
  const [activeCandidateId, setActiveCandidateId] = useState<string | null>(null);
  // Generator candidate IDs are not user-confirmed saved selections.
  const [openedCandidateId, setOpenedCandidateId] = useState<string | null>(null);
  const publishedOptionId = activeCandidateId && activeCandidateId === openedCandidateId ? activeCandidateId : null;
  const [pedestrianPlan, setPedestrianPlan] = useState<{
    revision: string | null;
    walks: { id: string; kind: 'frontage' | 'public' | 'entry'; rings: [number, number][][] }[];
    entries: { id: string; at: [number, number]; connected: boolean; reason: string }[];
    frontageGaps: number;
  } | null>(null);
  const [drivewayScreen, setDrivewayScreen] = useState<{ revision: string | null; maxPct: number; limitPct: number } | null>(null);
  const optionReplayRef = useRef<{ id: string; error: string | null } | null>(null);
  const [optionOpening, setOptionOpening] = useState<string | null>(null);
  const [optionIssue, setOptionIssue] = useState<{ id: string; message: string; retry: boolean } | null>(null);
  const [automaticMassing, setAutomaticMassing] = useState(false);
  const candidateListSeq = useRef(0);
  const commitNeighborhoodBasis = useCallback(() => {
    setActiveCandidateId(null);
    setOptionIssue(null);
    moneyRunSeq.current += 1;
    setServerMoney(null);
    markDraft(false);
  }, [markDraft]);
  const [mfCandidates, setMfCandidates] = useState<MfCandidate[]>([]);
  // the options list was refused for want of a sign-in: the empty Schemes tab says so
  const [optionsNeedSignIn, setOptionsNeedSignIn] = useState(false);
  const ctxSettledRef = useRef<DesignContext | null | 'pending'>('pending');

  // ── Undo / redo ───────────────────────────────────────────────────────────
  // The undo unit is the worker's canonical BuildingSpec[] — restoring a
  // snapshot replays it through the worker (SET_BUILDINGS) so parking, metrics
  // and pro forma all regenerate consistently. Max 50 steps.
  // One history for both engines: a step is either the worker's building set
  // or the server plan's identity (seed, locked buildings, product, context),
  // which replays to the same drawing. The user does not need to know which.
  const currentBuildingsRef = useRef<BuildingSpec[]>([]);
  const pastRef = useRef<HistoryEntry[]>([]);
  const futureRef = useRef<HistoryEntry[]>([]);
  const serverStateRef = useRef<ServerPlanState | null>(null);
  const [planChange, setPlanChange] = useState<PlanChange | null>(null);
  const [lockCounts, setLockCounts] = useState({ locked: 0, free: 0 });
  const gestureActiveRef = useRef(false);
  const [historyVersion, setHistoryVersion] = useState(0);
  const setVersionSavedRef = useRef<((v: null) => void) | null>(null);

  const trackBuildings = useCallback((buildings?: BuildingSpec[]) => {
    if (buildings) currentBuildingsRef.current = buildings;
  }, []);

  const pushHistory = useCallback(() => {
    // a local edit is a new plan: an earlier "Saved as" no longer describes the sheet
    setVersionSavedRef.current?.(null);
    pastRef.current.push({ kind: 'local', buildings: structuredClone(currentBuildingsRef.current) });
    if (pastRef.current.length > 50) pastRef.current.shift();
    futureRef.current = [];
    setHistoryVersion(v => v + 1);
  }, []);
  // gradeSite retaining-wall face takeoff (length × height) for sitework construction cost
  // and the earth moved on that same graded surface: the Grading view, the 3D and the proforma read one takeoff (owner,
  // 12-08: "All of these things need to communicate. The grading plan, 2d design, 3d design, and financials.")
  const [retainingWallTakeoffQty, setRetainingWallTakeoffQty] = useState<{ revision: string | null; face_sf: number; length_ft: number; earthwork_cy?: number; cut_cy?: number; fill_cy?: number; site?: import('./render3d/siteTakeoff').SiteTakeoff | null } | null>(null);
  // what the grading of this plan revision knows for the plan's checks list (api/planChecks): the earth it moves and how
  // many buildings the utilities reach, on the same graded surface the Grading and Utilities views draw
  const [siteChecks, setSiteChecks] = useState<{ revision: string | null; cutCy: number; fillCy: number; served: number | null; buildings: number; singleDriveFt: number | null | undefined; assumedPrivate: number; driveRoute: GradingSheet['driveRoute'] } | null>(null);
  const [solverReady, setSolverReady] = useState(false);
  const hasAutoGeneratedRef = useRef(false);
  const openedLayoutNonceRef = useRef<number | null>(null);
  const lastParcelIdRef = useRef<string | number | null>(null);

  // Plan persistence
  const parcelIdStr = String(parcel.ogc_fid);
  const {
    plans: savedPlans,
    isLoading: savedPlansLoading,
    error: savedPlansError,
    needsSignIn: savedPlansNeedSignIn,
    save: savePlanToDb,
    remove: deletePlanFromDb,
    setFavorite: togglePlanFavorite,
  } = useSitePlans(parcelIdStr);

  const homeRecovery = useHomeRecovery(parcelIdStr, elements, savedSchedule(metrics), homeHistory, homeAssignmentsRef);
  const { captureSave, sheetOrigins } = homeRecovery;
  const planConfigForSave = useCallback(() => {
    const assignments = homeAssignmentsRef.current.parcel === parcelIdStr
      ? homeAssignmentsRef.current.list : assignmentsFromElements(elements);
    return sfV1Summary || thV3Summary || assignments.length > 0 ? {
      ...config,
      homePlanner: {
        version: 1 as const, assignments, shown: sfV1Shown, sf: sfV1Summary, th: thV3Summary,
        imperviousBaseSf: sfImperviousBaseSf, sfOptions: sfV1OverrideRef.current, thOptions: thParamsRef.current,
        basis: planBasis, lineage: planLineage,
      },
    } : config;
  }, [config, elements, parcelIdStr, sfV1Shown, sfV1Summary, thV3Summary, sfImperviousBaseSf, planBasis, planLineage]);
  const markPlanCommitted = () => { planCommittedRef.current = true; };
  const handleSavePlan = useCallback(
    (name: string) => {
      // Draft plans (default assumptions) are never persisted — saving one
      // would launder degraded output into an authoritative-looking scheme.
      // Same while massing is blocked: whatever is on canvas predates the block.
      if (draftModeRef.current || compileBlockedRef.current) {
        setViolations(v => [...v, {
          code: 'draft-not-saved',
          message: 'This plan uses default assumptions (context unavailable) — retry the context compile before saving.',
          severity: 'warning',
        }]);
        return;
      }
      markPlanCommitted();
      const savedChoices = captureSave();
      savePlanToDb({
        parcel_id: parcelIdStr,
        name,
        config: planConfigForSave(),
        elements,
        metrics,
        violations,
        // no pro forma is stored with a plan: the one answer is the detailed model on Financials (site audit 2026-12-10, NUM-3)
        investment: null,
      }).then(saved => { if (saved) savedChoices(); });
      void recordPlannerFeedback(plannerCtxRef.current?.context_id, 'candidate_saved', activeCandidateId, { name });
    },
    [captureSave, savePlanToDb, parcelIdStr, planConfigForSave, elements, metrics, violations, activeCandidateId]
  );

  /** Save version: keep the plan on the sheet under a name, and say whether it worked. */
  const [versionSaved, setVersionSaved] = useState<{ name: string; ok: boolean } | null>(null);
  const [savedRenderPlan, setSavedRenderPlan] = useState<{ id: string; parcel: string; revision: string; recountedRevision?: string }>();
  // the saved-plans error belongs to this save only once a save has been asked for: the hook clears it at the start of each save
  const saveVersionAskedRef = useRef(false);
  setVersionSavedRef.current = setVersionSaved;
  // the plan as the proforma reads it, kept for the save: a saved version becomes the Financial impact baseline
  const financialsSheetRef = useRef<FinancialsSheet | null>(null);
  const [impactBaseline, setImpactBaseline] = useState<ImpactBaseline | null>(null);
  const versionSaveSeq = useRef(0);
  const lastBaselineSaveByParcel = useRef(new Map<string, number>());
  const handleSaveVersion = useCallback((given?: string) => {
    if (draftModeRef.current || compileBlockedRef.current) {
      setViolations(v => [...v, {
        code: 'draft-not-saved',
        message: 'This plan uses default assumptions (context unavailable) — retry the context compile before saving.',
        severity: 'warning',
      }]);
      return;
    }
    const option = (activeCandidateId && schemeNames(mfCandidates).get(activeCandidateId)) || 'Plan';
    const name = given?.trim() || `${option}, ${new Date().toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`;
    const request = ++versionSaveSeq.current;
    // Storage and underwriting must describe the same click, even if another
    // scheme or parcel is on the screen by the time storage answers.
    const savedChoices = captureSave();
    const sheetAtSave = financialsSheetRef.current;
    const contextAtSave = plannerCtxRef.current?.context_id;
    const onSavedSheet = () => request === versionSaveSeq.current && parcelIdRef.current === parcelIdStr
      && elementsRef.current === elements && metricsRef.current === metrics;
    saveVersionAskedRef.current = true;
    planCommittedRef.current = true;
    setVersionSaved(null);
    savePlanToDb({ parcel_id: parcelIdStr, name, config: planConfigForSave(), elements, metrics, violations, investment: null })
      .then(saved => {
        if (onSavedSheet()) setVersionSaved({ name, ok: !!saved });
        if (!saved) return;
        savedChoices();
        const revision = planRevision(saved.elements ?? [], savedSchedule(saved.metrics));
        if (onSavedSheet()) setSavedRenderPlan({ id: saved.id, parcel: saved.parcel_id, revision });
        // A late response cannot replace a newer successful save's comparison baseline.
        if (sheetAtSave && request > (lastBaselineSaveByParcel.current.get(parcelIdStr) ?? 0)) {
          lastBaselineSaveByParcel.current.set(parcelIdStr, request);
          const b: ImpactBaseline = {
            parcel: parcelIdStr, name, savedAt: saved.created_at || new Date().toISOString(),
            revision, sheet: sheetAtSave,
          };
          writeBaseline(b);
          if (parcelIdRef.current === parcelIdStr) setImpactBaseline(b);
        }
        void recordPlannerFeedback(contextAtSave, 'candidate_saved', activeCandidateId, { name, kind: 'saved_version' });
      })
      .catch(() => { if (onSavedSheet()) setVersionSaved({ name, ok: false }); });
  }, [captureSave, savePlanToDb, parcelIdStr, planConfigForSave, elements, metrics, violations, activeCandidateId, mfCandidates]);

  // The Lanes (audit 99ebcc9): the SP is not loaded, so the engine draws nothing here; the planner offers the Phase 1
  // reference block from the recorded envelopes, labelled by what each part rests on (housing/theLanesRoute)
  const lanesParcel = isLanesParcel(parcel as never);
  const [lanesRef, setLanesRef] = useState<{ fid: number | null; state: 'loading' | 'shown' | 'error'; ref?: LanesReference; error?: string } | null>(null);
  const openLanesReference = useCallback(() => {
    const fid = contextOgcFid ?? null;
    setLanesRef({ fid, state: 'loading' });
    void lanesReferenceBlock().then(r => {
      setPlanOutput(r.elements, null);
      setPlanBasis(r.basis);
      setLanesRef({ fid, state: 'shown', ref: r });
    }).catch(err => setLanesRef({ fid, state: 'error', error: String(err) }));
  }, [contextOgcFid, setPlanOutput]);

  const handleLoadPlan = useCallback((plan: SavedSitePlan) => {
    if (String(plan.parcel_id) !== parcelIdStr) return;
    const next = plan.elements ?? [];
    const snapshot = plan.config?.homePlanner?.version === 1 ? plan.config.homePlanner : null;
    // The initial compile or layout comparison may still be pending, with no
    // solve to cancel. Keep the context timeout active, but honor this choice
    // until Retry (new nonce), an explicit use change or a different parcel.
    openedLayoutNonceRef.current = compileNonce;
    layoutUserChoseRef.current = true;
    setLayoutAuto(false);
    // Saved alternatives are independent. Invalidate the old sheet and replace its complete assignment ledger.
    planRequests.invalidate();
    mfRunSeqRef.current += 1;
    // Comparisons, their flood layers and follow-up searches have their own
    // request sequence. None of that work belongs to the newly opened sheet.
    competitionSeqRef.current += 1;
    layoutCompetitionRanRef.current = false;
    sfV1CandidatesRef.current = null;
    sfV1DefaultRespRef.current = null;
    deepOfferRef.current = null;
    setSfV1Competition(null);
    setSfV1Deep(null);
    setSfAutoPlacing(null);
    setSfEngineFeedback(null);
    if (optionReplayRef.current) { optionReplayRef.current = null; mfRegenInFlightRef.current = false; setIsGenerating(false); }
    setOptionOpening(null);
    setOptionIssue(null);
    setAutomaticMassing(false);
    markDraft(false);
    planCommittedRef.current = true;
    engineElementsRef.current = null;
    solveFromRef.current = null;
    homeAssignmentsRef.current = { parcel: parcelIdStr, list: restoreHomeAssignments(next, snapshot?.assignments) };
    setHomeHistory(null);
    setHomeAssignmentError(null);
    setHomeLockConflict(null);
    setHomeCarry(null);
    setStarterReport(null);
    setSfV1AutoBest(null);
    setActiveCandidateId(null);
    setSceneSelection(null);
    setHouseStudy(null);
    setSfV1Summary(snapshot?.sf ?? null);
    setThV3Summary(snapshot?.th ?? null);
    setSubdivisionSummary(null);
    setSfV1HoleOverlap(null);
    setSfV1Site(null);
    setBfeContour(null);
    setSfImperviousBaseSf(snapshot?.imperviousBaseSf ?? null);
    sfV1OverrideRef.current = snapshot?.sfOptions ?? {};
    setSfV1Override(sfV1OverrideRef.current);
    thParamsRef.current = snapshot?.thOptions ?? {};
    sfV1ShownRef.current = snapshot?.shown ?? 'loop';
    setSfV1Shown(sfV1ShownRef.current);
    setLotFitSummary(snapshot?.sf?.basisLine ?? snapshot?.th?.basisLine ?? null);
    setPlanBasis(snapshot?.basis ?? 'Saved plan version');
    setPlanLineage(snapshot?.lineage ?? null);
    setIsGeneratingLots(false);
    planModeRef.current = snapshot?.sf || snapshot?.th || residentialHomes(next).length ? 'sf' : null;
    const revision = planRevision(next, savedSchedule(plan.metrics));
    // An older save can carry total parking where today's drawing schedule counts guest pockets only.
    // Remember both versions of this exact drawing in memory. A subsequent save uses its own schedule.
    const parking = snapshot?.th && townhomeParking(next, snapshot.th, plan.metrics);
    const recounted = parking && snapshot?.th ? townhomeMetrics(snapshot.th, parking, plan.metrics) : null;
    setSavedRenderPlan({ id: plan.id, parcel: plan.parcel_id, revision,
      ...(recounted ? { recountedRevision: planRevision(next, savedSchedule(recounted)) } : {}) });
    sheetOrigins.current.set(next, { id: plan.id, schedule: savedSchedule(plan.metrics) });
    setPlanOutput(next, plan.metrics ?? null);
    setViolations(plan.violations ?? []);
  }, [parcelIdStr, planRequests, setPlanOutput, markDraft, sheetOrigins, compileNonce]);

  const envelopeMeters = useMemo(() => {
    // Step 1: Get the parcel polygon in EPSG:3857 (needed for all paths)
    let parcelPoly3857: Polygon | null = null;
    try {
      if (parcel?.geometry) {
        const geom = parcel.geometry as Polygon | MultiPolygon;
        const coords = geom.type === 'Polygon' ? geom.coordinates[0] : geom.coordinates[0][0];
        const is3857 = Math.abs(coords?.[0]?.[0] ?? 0) > 1000 || Math.abs(coords?.[0]?.[1] ?? 0) > 1000;
        const reprojected = is3857 ? geom : (feature4326To3857(geom) as Polygon | MultiPolygon);
        parcelPoly3857 = normalizeToPolygon(reprojected);
      }
    } catch { /* parcel geometry is invalid */ }

    // Step 2: Try to use the RPC envelope
    let env: Polygon | null = null;
    if (envelope && status === 'ready') {
      try {
        const geom = envelope as Polygon | MultiPolygon;
        const coords = geom.type === 'Polygon' ? geom.coordinates[0] : geom.coordinates[0][0];
        const is3857 = Math.abs(coords?.[0]?.[0] ?? 0) > 1000 || Math.abs(coords?.[0]?.[1] ?? 0) > 1000;
        const reprojected = is3857 ? geom : (feature4326To3857(geom) as Polygon | MultiPolygon);
        env = normalizeToPolygon(reprojected);
      } catch { /* RPC envelope is invalid */ }
    }

    // Step 3: If no RPC envelope, create one by insetting the parcel by 6m (~20ft)
    if (!env && parcelPoly3857) {
      try {
        const inset = buffer(parcelPoly3857, -feetToMeters(20));
        if (inset.coordinates?.[0]?.length >= 4) {
          env = inset;
        }
      } catch { /* buffer failed */ }
    }

    // Step 4: CRITICAL — clip envelope to parcel boundary.
    // The envelope must NEVER extend beyond the parcel.
    if (env && parcelPoly3857) {
      try {
        const clipped = intersection(parcelPoly3857, env);
        const clippedPolys = polygons(clipped);
        if (clippedPolys.length > 0) {
          let best = clippedPolys[0];
          let bestArea = areaM2(best);
          for (let i = 1; i < clippedPolys.length; i++) {
            const a = areaM2(clippedPolys[i]);
            if (a > bestArea) { bestArea = a; best = clippedPolys[i]; }
          }
          return best;
        }
      } catch (err) {
        console.warn('[envelopeMeters] intersection failed, using buffer fallback:', err);
      }

      // Intersection failed — fall back to buffer(parcel, -6m)
      try {
        const inset = buffer(parcelPoly3857, -feetToMeters(20));
        if (inset.coordinates?.[0]?.length >= 4) {
          return inset;
        }
      } catch { /* buffer also failed */ }

      // Last resort: use the parcel polygon itself (no setbacks, but at least it's correct)
      return parcelPoly3857;
    }

    // If we have env but no parcel (shouldn't happen), return env
    if (env) return env;

    // No envelope at all
    return parcelPoly3857;
  }, [envelope, status, parcel?.geometry]);

  // Fallback = the envelope fetch SETTLED without a usable RPC envelope.
  // (While status is 'loading' the banner shows loading — previously this
  // flashed a misleading "fallback" banner during the ~600ms fetch.)
  const usingFallbackEnvelope = !!(envelopeMeters && status !== 'loading' && !(envelope && status === 'ready'));

  // Elements and envelope stay in EPSG:3857 meters — no feet conversion.
  // The canvas viewport fits to processedGeometry (also EPSG:3857 meters).

  /**
   * Beat-TestFit M2: server-generated site system. The backend plans the
   * whole site — entry drive off the primary frontage, bar rows, parking
   * streets, green courts, amenity — with EPSG:2274-true areas, and persists
   * a siteplanner_candidate. Returns false when unreachable or the parcel
   * defeats the generator, so the client engine can take over.
   */
  const refreshCandidates = useCallback(() => {
    if (contextOgcFid == null) return;
    const fid = contextOgcFid;
    const seq = ++candidateListSeq.current;
    listMfCandidates(fid, 20, needed => { if (seq === candidateListSeq.current && fid === activeSiteRef.current) setOptionsNeedSignIn(needed); })
      .then(cands => {
        if (seq !== candidateListSeq.current || fid !== activeSiteRef.current) return;
        // The list is shown at once. Market margin is priced only for the rows on
        // the Schemes tab, and only a fixed number of them (enrichCandidatesWithMoney).
        setMfCandidates(cands);
      })
      .catch(() => undefined);
  }, [contextOgcFid]);

  const runServerMfPlan = useCallback(async (opts: {
    seed: number;
    pins?: MfPin[];
    parentId?: string | null;
    persist?: boolean;
    /** Live-drag: omit this pin's bar from the render — the user's hand
     *  (the Shell's locally-dragged element) is the source of truth for it */
    dropPinIndex?: number | null;
    /** Saved-candidate view: undefined = active snapshot; a string = that
     *  candidate's STORED context; null = force the legacy path (candidate
     *  predates the context contract — today's context must not silently
     *  rewrite what it meant). */
    contextId?: string | null;
    /** Explicit product override (candidate replays); defaults to the
     *  active product selection. */
    product?: 'apartments' | 'townhomes';
    manualEdit?: boolean;
    /** A live-drag frame: not a step in the history, not a change to report. */
    preview?: boolean;
    /** Plan feedback: build the parcel's design with these changes (fn_mf_plan_feedback_realize) instead of the default. */
    feedback?: { pattern: string | null; params: Record<string, number | boolean> } | null;
    /** The note asked for more homes: realize the feedback and each parti with one to three buildings, keep the most
     *  homes (owner, 12-02: "the ai isn't trying to re-design to use the full site"). */
    maximize?: { patterns: string[] } | null;
    /** Whether this replaces the sheet as an undoable step. Defaults to: it was saved. */
    undoStep?: boolean;
    /** A replay from undo or redo: the stacks are already updated. */
    fromHistory?: boolean;
    /** The saved option this replay is (view, undo); a new save reports its own. */
    candidateId?: string | null;
    /** An archived option is committed only by a successful, matching replay. */
    optionReplay?: MfCandidate;
    /** What the user did, for the note that says what changed. */
    action?: string;
    /** A replay: the figures this plan had when the user last saw it. */
    expected?: PlanSummary;
    /** The background redraw after a saved pick: if the server does not return that pick, the sheet is left as it is. */
    expectAiPick?: boolean;
    /** The comparison should restore the drawn layout rather than ask a moving solver for a new one. */
    reuseLayout?: boolean;
  }): Promise<boolean> => {
    if (contextOgcFid == null) return false;
    serverRejectRef.current = null;
    const run = ++mfRunSeqRef.current;
    const stale = () => run !== mfRunSeqRef.current || contextOgcFid !== activeSiteRef.current;
    const snapshot = plannerCtxRef.current;
    const effectiveContextId = opts.contextId !== undefined
      ? opts.contextId
      : snapshot?.context_id ?? null;
    const effectiveProduct = opts.product ?? productRef.current;
    // USE-BINDING INVARIANT: the use compiled must equal the use being
    // massed. Massing an MF/TH product under a non-multifamily ACTIVE
    // snapshot shipped SF setbacks beneath apartment bars (2600 W Heiman).
    // Stored-candidate replays (explicit contextId) are exempt — their
    // stored context IS the massing context and the UI marks them stale.
    if (
      opts.contextId === undefined &&
      snapshot &&
      snapshot.context.typology !== 'multifamily'
    ) {
      console.error(
        `[use-binding] server solve: refusing to mass '${effectiveProduct}' under a '${snapshot.context.typology}' compiled context (${snapshot.context_id}). Compile use and massing use must match.`
      );
      setViolations([{
        code: 'use-binding',
        message: `Use mismatch: the compiled context is '${snapshot.context.typology}' but the solver was asked for multifamily massing. Pick the multifamily use (or generate lots) instead.`,
        severity: 'error',
      }]);
      serverFailCauseRef.current = `Use mismatch — the compiled context is '${snapshot.context.typology}', not multifamily. Pick the multifamily use and retry.`;
      return false;
    }
    let actionNote = opts.action;
    const archived = opts.optionReplay?.archivedOptionNumber ? opts.optionReplay : null;
    const comparisonKey = (pins: MfPin[]) => JSON.stringify([contextOgcFid, effectiveContextId, snapshot?.context_hash ?? null, effectiveProduct, opts.seed, pins]);
    const remembered = opts.reuseLayout && lastMfLayout.current?.key === comparisonKey(opts.pins ?? []) ? lastMfLayout.current.response : null;
    let resp = remembered ?? (archived ? await readMfCandidateArchive(contextOgcFid, archived)
      : effectiveContextId && opts.feedback && effectiveProduct !== 'townhomes'
      ? await (async () => {
          if (opts.maximize && !podiumOnSheetRef.current) {
            const found = await searchMaxUnits(maximizeCandidates(opts.feedback!, opts.maximize.patterns),
              c => realizeMfFeedback(contextOgcFid, effectiveContextId, c, { podium: false }), { isCurrent: () => !stale() });
            if (found.best) {
              mfFeedbackRef.current = found.best.changes;
              actionNote = `${opts.action ?? 'Changed from plan feedback'} · tried ${found.tried} designs and kept the one with the most homes (${found.best.units})`;
              return found.best.realized.plan;
            }
            serverFailCauseRef.current = `None of the ${found.tried} designs tried could be built.`;
            return null;
          }
          const r = await realizeMfFeedback(contextOgcFid, effectiveContextId, opts.feedback!, { podium: podiumOnSheetRef.current });
          if (!r.plan) serverFailCauseRef.current = `The adjusted design could not be built: ${r.error ?? 'no design'}.`;
          return r.plan;
        })()
      : effectiveContextId
      ? effectiveProduct === 'townhomes'
        ? await generateThSitePlan(contextOgcFid, effectiveContextId, {
            seed: opts.seed,
            pins: opts.pins,
            parentId: opts.parentId,
            persist: opts.persist,
          })
        : await generateMfSitePlanV2(contextOgcFid, effectiveContextId, {
            seed: opts.seed,
            pins: opts.pins,
            parentId: opts.parentId,
            persist: opts.persist,
            typology: snapshot?.context.typology,
          })
      : null);
    // A newer run or another parcel has taken over: this answer is nobody's.
    if (stale()) return false;
    if (archived && !resp) {
      if (optionReplayRef.current?.id === archived.id)
        optionReplayRef.current.error = 'The saved drawing could not be read. The current drawing was kept.';
      return false;
    }
    // 1710 Meharry Blvd, 2026-11-27: the redraw came back with the engine's own plan and the sheet said "the design
    // model found a better layout". A redraw that does not carry the saved pick changes nothing and says nothing.
    if (opts.expectAiPick && !resp?.ai_pick) return false;
    // what the engine applied from plan feedback to this parcel's apartment plan (release feedback-steer-mf-1); a plan
    // shaped by hand (pins, another option) or by the sheet's own changes carries none, and the line says nothing
    if (!opts.optionReplay && !opts.preview && !opts.feedback && effectiveProduct !== 'townhomes') {
      setSfEngineFeedback({ fid: contextOgcFid, line: engineFeedbackLine(resp?.feedback) });
    }
    // Townhomes have no legacy fallback: silently rendering apartments in
    // their place would misrepresent the selected product.
    if (!resp && effectiveProduct === 'townhomes') {
      serverFailCauseRef.current = 'The townhome service did not respond.';
      return false;
    }
    if (opts.optionReplay && resp?.error) {
      if (optionReplayRef.current?.id === opts.optionReplay.id) {
        optionReplayRef.current.error = 'The archived design could not be replayed under its stored context.';
      }
      return false;
    }
    if (resp?.error === 'planner_generation_not_allowed') {
      generationBlockedRef.current = true;
      setGenerationBlocked(true);
      setPlanBasis(`Generation blocked — selected use not permitted as-of-right${snapshot ? ` · ${plannerContextSummary(snapshot)}` : ''}`);
      return true; // handled: a rejection, not a fallback case
    }
    // Context-contract errors are surfaced, never papered over with the
    // legacy generator: a v1 fallback here would render a plan that ignores
    // the compiled context while the UI still displays one.
    if (effectiveContextId && resp && isContextContractError(resp.error)) {
      setViolations([{
        code: 'context-contract',
        message: `Context contract error (${resp.error}) — the plan was not regenerated. Re-select the use or reload to compile a fresh context.`,
        severity: 'error',
      }]);
      setPlanBasis(`Context contract error — ${describeContextFlag(resp.error ?? '')}`);
      return true; // handled: an explicit rejection, not a fallback case
    }
    let degraded = false;
    if (!resp) {
      // Explicit replay of a pre-contract saved scheme: its stored basis IS
      // the legacy generator, so the replay stays on it (rendered as a draft,
      // never persisted). This is the ONLY context-free render that survives
      // the enterprise gate — it is historical data, labeled stale in the rail.
      const legacyReplay = opts.contextId === null;
      if (!legacyReplay) {
        if (effectiveContextId) {
          // The massing SERVICE is unreachable. Order-6 item 5c: no caller
          // improvises a worker plan in its place any more — the cause
          // travels to the error card.
          serverFailCauseRef.current = (effectiveProduct === 'townhomes' ? null : mfPlanFailureCause()) ?? 'The massing service did not respond (transport failure).';
          return false;
        }
        // No compiled context at all: nothing may render. Block with Retry.
        markCompileBlocked('The zoning context has not compiled for this parcel.');
        return true; // handled: an explicit refusal, not a fallback case
      }
      // v2 RPC unreachable (transport failure / not yet deployed) → the
      // deliberate deployment-compatibility window: the legacy six-argument
      // generator. Context-free = DRAFT: watermarked, never persisted.
      degraded = true;
      resp = await generateMfSitePlan(contextOgcFid, {
        seed: opts.seed,
        pins: opts.pins,
        parentId: opts.parentId,
        persist: false,
      });
      if (stale()) return false;
    }
    if (!resp || !resp.buildings || resp.buildings.length === 0) {
      serverFailCauseRef.current = resp
        ? `The generator returned no plan${resp.generation ? ` — ${resp.generation}` : resp.error ? ` — ${resp.error}` : ''}.`
        : 'The massing service did not respond.';
      return false;
    }
    const recoveredFrontage=archived && !frontageRef.current ? await fetchParcelFrontage(contextOgcFid) : null;
    if (stale()) return false;
    // Two payload families render here: the default seed generator (native
    // EPSG:2274 structures[], dual parking ratios) and the legacy search
    // core at *_search (4326 geoms, full metrics). Family-aware mapping.
    const mapped = isSeedFamilyResponse(resp)
      ? seedFamilyPlanToElements(resp, {
          // a single-family answer (the server hands one-house parcels the house plan) is drawn as a house, not an apartment bar
          house: (resp as { typology?: string }).typology === 'single_family',
          parcelRing: parcelRingInCanvasMeters(parcel.geometry as Polygon | MultiPolygon | undefined),
          frontageLines: frontageLinesInPlanFrame(frontageRef.current ?? recoveredFrontage),
        })
      : mfPlanToElements(resp);

    // Zero-overlap invariant: server plans are validated before they can
    // render, same as the worker path. An invalid candidate is re-solved once
    // with a different seed; if that also fails it is REJECTED, not rendered.
    const validation = validatePlanElements(mapped.elements);
    if (!validation.ok) {
      // An archived option cannot be replayed with a different seed after a rejection.
      if (opts.optionReplay) {
        if (optionReplayRef.current?.id === opts.optionReplay.id) optionReplayRef.current.error = `Replay failed the geometry check: ${validation.reason}.`;
        return false;
      }
      if (!serverGeoRetryRef.current) {
        serverGeoRetryRef.current = true;
        setPlanBasis(`Plan rejected: ${validation.reason} — re-solving`);
        const ok = await runServerMfPlan({ ...opts, seed: opts.seed + 13 });
        serverGeoRetryRef.current = false;
        return ok;
      }
      console.warn(
        `[server-plan] rejected by the geometry gate after retry: ${validation.reason}`,
        validation.overlaps.slice(0, 4)
      );
      serverRejectRef.current = validation.reason;
      setViolations([{
        code: 'geometry-overlap',
        message: `Plan rejected: ${validation.reason}. Generate again for a new variation.`,
        severity: 'error',
      }]);
      setPlanBasis(`Plan rejected: ${validation.reason}`);
      serverFailCauseRef.current = `The plan failed the geometry gate after a retry: ${validation.reason}.`;
      return false;
    }
    serverGeoRetryRef.current = false;
    serverFailCauseRef.current = null;
    // Post-solve assertion: the generator's declared typology must match the
    // product that was requested. This can only diverge on a server bug —
    // scream, never silently render it as something it isn't.
    const expectedFamily = effectiveProduct === 'townhomes' ? 'townhome' : 'multifamily';
    if (resp.typology && resp.typology !== expectedFamily) {
      console.error(
        `[use-binding] server returned typology '${resp.typology}' for a '${effectiveProduct}' solve (context ${resp.context_id ?? 'none'}).`
      );
    }

    const { metrics: serverMetrics, basis, flags } = mapped;
    let generated = mapped.elements;
    if (opts.dropPinIndex != null) {
      generated = generated.filter(
        el => !(el.properties?.pinned && el.properties?.pinIndex === opts.dropPinIndex)
      );
    }
    if (generated.length === 0) return false;
    if (opts.optionReplay) {
      const current = optionReplayRef.current;
      if (current?.id !== opts.optionReplay.id) return false;
      const drift = optionReplayMismatch(opts.optionReplay, {
        units: serverMetrics?.totalUnits ?? null, stalls: serverMetrics?.stallsProvided ?? null,
        gsf: serverMetrics?.totalBuiltSF ?? null, buildings: generated.filter(el => el.type === 'building').length,
      }, { contextId: resp.context_id, contextHash: resp.context_hash });
      if (drift) { current.error = `Replay differs from the archived option (${drift}). The current drawing was kept.`; return false; }
    }
    if (archived?.expectedDrawingRevision
      && planRevision(generated,savedSchedule(serverMetrics)) !== archived.expectedDrawingRevision) {
      if (optionReplayRef.current?.id === archived.id)
        optionReplayRef.current.error = 'The recovered drawing does not match the saved revision. The current drawing was kept.';
      return false;
    }
    const isDraft = degraded || !effectiveContextId;
    if (!isDraft && !opts.preview && !opts.optionReplay && !opts.feedback && !opts.parentId && opts.dropPinIndex == null) {
      lastMfLayout.current = { key: comparisonKey(resp.pins ?? []), response: resp };
    }
    // Owner 2026-11-27: the default apartment plan is the better of the engine's plan and the design model's
    // plans (fn_mf_ai_design; pick rule in training.ai_config 'mf_ai_default'). The engine's plan shows at once;
    // the pick runs in the background (about 5-25 s, longer when the model has to start or the engine is busy).
    const freshDefault = !opts.preview && !opts.fromHistory && opts.contextId === undefined && !degraded
      && effectiveProduct !== 'townhomes' && opts.seed === 1 && !(opts.pins?.length) && !opts.parentId
      && opts.persist !== false && !resp.ai_pick && !!effectiveContextId
      // the plan is built from notes: the design model's pick would not carry them, so it is not run
      && !(resp.feedback && (resp.feedback.own === 'applied' || resp.feedback.guidance === 'won'));
    setServerPlanError(null);
    markDraft(isDraft);
    planModeRef.current = 'mf-server';
    mfSeedRef.current = opts.seed;
    mfPinsRef.current = resp.pins ?? [];
    if (!opts.preview) setActiveCandidateId(isDraft ? null : opts.optionReplay?.id ?? resp.candidate_id ?? opts.candidateId ?? null);
    if (!opts.preview) {
      const buildingsNow = generated.filter(el => el.type === 'building');
      const lockedNow = buildingsNow.filter(el => el.properties?.pinned).length;
      const summary: PlanSummary = {
        units: serverMetrics?.totalUnits ?? null,
        stalls: serverMetrics?.stallsProvided ?? null,
        gsf: serverMetrics?.totalBuiltSF ?? null,
        buildings: buildingsNow.length,
        locked: lockedNow,
      };
      const before = serverStateRef.current;
      const step = opts.undoStep ?? (opts.persist !== false);
      if (step && before && !opts.fromHistory) {
        pastRef.current.push({ kind: 'server', state: before });
        if (pastRef.current.length > 50) pastRef.current.shift();
        futureRef.current = [];
        setHistoryVersion(v => v + 1);
      }
      serverStateRef.current = {
        seed: opts.seed,
        pins: resp.pins ?? [],
        product: effectiveProduct,
        // the context this plan was actually solved under, so a replay uses the same one
        contextId: opts.contextId !== undefined ? opts.contextId : (effectiveContextId ?? undefined),
        candidateId: isDraft ? null : opts.optionReplay?.id ?? resp.candidate_id ?? opts.candidateId ?? (step ? null : before?.candidateId ?? null),
        summary,
      };
      setLockCounts({ locked: lockedNow, free: buildingsNow.length - lockedNow });
      setVersionSaved(null);
      saveVersionAskedRef.current = false;
      // A replay is a fresh solve. If it does not match what the user saw, say so.
      const e = opts.expected;
      // only figures both plans report can show a difference
      const differs = (a: number | null, b: number | null) => a != null && b != null && a !== b;
      const redrawn = !!e && (differs(e.units, summary.units) || differs(e.stalls, summary.stalls) || differs(e.gsf, summary.gsf) || e.buildings !== summary.buildings);
      setPlanChange(
        redrawn && e
          ? { action: `${actionNote ?? 'Replay'} redrew this plan and it differs from the one you saw`, before: e, after: summary }
          : before && actionNote ? { action: actionNote, before: before.summary, after: summary } : null,
      );
    }
    const base = elements.filter(el => !isMfPlanElement(el) && !isSfPlanElement(el));
    const drawn = [...base, ...generated];
    manualEdit.current = opts.manualEdit && !opts.preview ? drawn : null;
    setPlanOutput(drawn, opts.preview ? serverMetrics ?? metrics : serverMetrics);
    // a first layout is a placeholder until its comparison ends; the layout that won a comparison says so; any other plan
    // drawn here (an option, an edit, a redraw from notes) is nobody's placeholder
    setFirstLayout(freshDefault ? { fid: contextOgcFid, run, state: 'pending', note: null }
      : opts.expectAiPick ? { fid: contextOgcFid, run, state: 'replaced', note: `${opts.action ?? 'A better layout'}. It replaced the first layout.` }
      : null);
    // The multifamily side of the layout choice is the plan last drawn here;
    // a neighborhood plan's panels leave the sheet with the neighborhood.
    const mfHomes = { homes: serverMetrics?.totalUnits ?? null, product: effectiveProduct, failed: false };
    mfLayoutHomesRef.current = mfHomes;
    setMfLayoutHomes(mfHomes);
    setSfV1Summary(null);
    setThV3Summary(null);
    setSfV1HoleOverlap(null);
    setBfeContour(null);
    // Pinned best-effort honesty: any cap the user's placed building EXCEEDED
    // is a red violation on a rendered plan — the edit shows, the breach is
    // loud (and auto-surfaces the Flags dock). Clamps stay amber in the KPI.
    const exceededFlags = flags.filter(f => f.endsWith('_exceeded_pinned'));
    setViolations(exceededFlags.map(f => ({
      code: f.replace(/_pinned$/, ''),
      message: describeContextFlag(f),
      severity: 'error' as const,
    })));
    // a rework-to-fit the engine did not run is said above the sheet and listed with the plan's warnings (MF-3, MAX-6:
    // 468 Ponder Pl showed 101 homes with 95 fitted and no sign a rework was due). The home count is left as planned.
    const reworkWarning = reworkToFitWarning(resp, serverMetrics?.totalUnits);
    if (reworkWarning) setViolations(v => [...v, { code: reworkWarning.code, message: reworkWarning.message, severity: 'warning' }]);
    // Plan lineage — what THIS plan reports about its own basis. The
    // "Context applied" strip compares these against the active snapshot.
    const mNum = (v: unknown): number | null =>
      typeof v === 'number' && Number.isFinite(v) ? v : null;
    setPlanLineage({
      solvedBy: 'server',
      contextId: resp.context_id ?? null,
      contextVersion: resp.context_version ?? null,
      contextHash: resp.context_hash ?? null,
      generatorVersion: resp.generator_version ?? null,
      scoreVersion: resp.score_version ?? null,
      programPriorVersion: resp.program_prior_version ?? null,
      scoreTotal: resp.score_total ?? null,
      scoreComponents: resp.score_components ?? null,
      flags,
      // Seed-family payloads name these differently (structures / stories /
      // per-structure footprints) — fall through so the lineage strip stays
      // populated for both families.
      buildings: mNum(resp.metrics?.bars) ?? (resp.buildings?.length || null),
      floors: mNum(resp.metrics?.floors) ?? mNum(resp.metrics?.stories),
      footprintSqft: mNum(resp.metrics?.footprint_sqft)
        ?? (resp.buildings?.length
          ? resp.buildings.reduce((s, b) => s + (mNum((b as { footprint_sqft?: unknown }).footprint_sqft) ?? 0), 0) || null
          : null),
      countLimits: mapped.limits,
    });
    setPlanStale(false);
    const parkingNote = flags.includes('parking_below_ratio') ? ' · ⚠ parking below target ratio' : '';
    const clampCount = flags.filter(f => f.includes('clamp')).length;
    const clampNote = clampCount > 0 ? ` · ${clampCount} clamp${clampCount === 1 ? '' : 's'}` : '';
    const scoreNote = typeof resp.score_total === 'number' ? ` · score ${resp.score_total}` : '';
    // Stage-5 napkin honesty: when the solver relaxed the massing directive,
    // the basis line says HOW it stayed in-family (or that it free-packed).
    const relaxNote = (() => {
      const cleaned = [...new Set(
        flags
          .filter(f => f.startsWith('massing_program_relaxed_') || f.startsWith('massing_program_free_pack'))
          .map(f => f
            .replace('massing_program_relaxed_', '')
            .replace('massing_program_', '')
            .replace(/_selected(_v\d+)?$/, '')
            .replace(/_v\d+$/, '')
            .replace(/_/g, ' '))
      )];
      if (!cleaned.length) return '';
      // Free-pack is the LAST rung, not in-family — say which one it was.
      const label = cleaned.some(c => c.includes('free pack')) ? 'relaxed' : 'in-family';
      return ` · ${label}: ${cleaned.join(', ')}`;
    })();
    const pick = resp.ai_pick;
    const aiWho = pick?.picked === 'podium' ? 'podium layout (parking in a garage under the building)'
      : pick?.picked === 'model' ? `design model layout (${pick.model_version ?? 'model'})`
      : pick?.picked === 'engine_alternative' ? 'another engine layout (the engine did not follow the design model\'s proposal)' : null;
    const aiNote = aiWho && pick?.engine && pick.winner
      ? ` · ${aiWho}: ${pick.winner.n_fail ?? '?'} design flags vs ${pick.engine.n_fail ?? '?'} for the first layout, ${pick.winner.units ?? '?'} vs ${pick.engine.units ?? '?'} homes`
      : '';
    setPlanBasis(`${basis ?? 'Server-generated site plan'}${scoreNote}${clampNote}${parkingNote}${relaxNote}${aiNote}`);
    if (!opts.preview) mark('design-output-settled', {
      optionId: isDraft ? null : opts.optionReplay?.id ?? resp.candidate_id ?? opts.candidateId ?? null,
      state: isDraft ? 'study' : 'ready',
      revision: planRevision([...base, ...generated], savedSchedule(serverMetrics)),
    });
    // A3: value the scheme against local sales — the margin ticks live
    // a first layout is not valued until its comparison ends (live audit 12-10: 5525 Mt View Rd priced under the "Queued" bar)
    if (!opts.preview) loadMoney(isDraft || freshDefault ? undefined : serverMetrics?.totalBuiltSF, serverMetrics?.totalUnits);
    if (opts.persist !== false) {
      refreshCandidates();
      if (resp.candidate_id) {
        void recordPlannerFeedback(resp.context_id ?? plannerCtxRef.current?.context_id, 'candidate_generated', resp.candidate_id, { seed: opts.seed, pins: opts.pins?.length ?? 0 });
      }
    }
    // If another layout wins the comparison, the default is drawn again: the server then returns the saved pick, as an
    // undoable step. Whatever the answer, the sheet says what happened (live audit 12-10: the comparison ended at 55 s
    // on 5525 Mt View Rd and at 67 s on 2700 Charlotte Ave and nothing was said).
    if (freshDefault) {
      const fid = contextOgcFid;
      // the comparison speaks for the sheet only while its own first layout is still the plan on it
      // (a saved version opened over it, a local edit or a house plan leaves the engine's own plan: planModeRef)
      const owns = () => fid === activeSiteRef.current && firstLayoutRef.current?.fid === fid && firstLayoutRef.current.run === run
        && planModeRef.current === 'mf-server';
      const settle = (state: FirstLayout['state'], note: string | null) => { if (owns()) setFirstLayout({ fid, run, state, note }); };
      const price = () => loadMoney(serverMetrics?.totalBuiltSF, serverMetrics?.totalUnits);
      const compare = () => {
        void engineLong<{ ai_pick?: MfAiPick }>('fn_mf_ai_design', { p_ogc_fid: fid, p_context_id: effectiveContextId }).then(r => {
          if (!owns()) return;
          const out = compareOutcome(r);
          if (out.kind === 'failed') { settle('failed', out.cause); return; }
          if (out.kind === 'kept') { settle('kept', out.note); price(); return; }
          // the person asked for another plan while the comparison ran: their request is not thrown away for the redraw.
          // If it lands it takes the sheet; if it fails, the first layout is still a placeholder and Retry draws the winner.
          if (stale()) { settle('failed', 'The engine chose another layout while another plan request was running.'); return; }
          void runServerMfPlan({ seed: 1, pins: [], action: out.action, expectAiPick: true })
            .catch(() => false)
            .then(ok => { if (!ok) settle('failed', 'The engine chose another layout, but it could not be drawn.'); });
        });
      };
      firstLayoutActions.current = {
        retry: () => { if (owns()) { settle('pending', null); compare(); } },
        accept: () => { if (owns()) { settle('accepted', 'You kept the first layout. The engine did not finish comparing it with its other layouts.'); price(); } },
      };
      compare();
    }
    return true;
  }, [contextOgcFid, elements, metrics, setPlanOutput, refreshCandidates, loadMoney, markCompileBlocked, parcel.geometry, setFirstLayout]);

  /** Drain the live-drag queue: exactly one solve in flight, latest wins.
   *  Preview solves render silently; the final (release) solve persists the
   *  candidate and shows the generating state. */
  const pumpMfRegen = useCallback(() => {
    if (mfRegenInFlightRef.current) return;
    const pending = pendingMfRegenRef.current;
    if (!pending) return;
    pendingMfRegenRef.current = null;
    mfRegenInFlightRef.current = true;
    if (pending.final) setIsGenerating(true);
    runServerMfPlan({
      seed: mfSeedRef.current,
      pins: pending.pins,
      parentId: activeCandidateId,
      persist: pending.final,
      dropPinIndex: pending.dropPinIndex,
      preview: !pending.final,
      manualEdit: true,
      action: 'Moved a building',
    })
      .catch(() => undefined)
      .finally(() => {
        mfRegenInFlightRef.current = false;
        if (pending.final) setIsGenerating(false);
        pumpMfRegen(); // drain whatever arrived while solving
      });
  }, [runServerMfPlan, activeCandidateId]);

  /** Product switch within the multifamily basis: re-solve the site as
   *  apartments or townhomes. Pins don't carry across products — an
   *  apartment bar is not a townhome row. */
  const handleProductChange = useCallback((next: 'apartments' | 'townhomes') => {
    if (productRef.current === next) return;
    productRef.current = next;
    setProduct(next);
    mfPinsRef.current = [];
    mfSeedRef.current = 1;
    void recordPlannerFeedback(plannerCtxRef.current?.context_id, 'parameter_changed', activeCandidateId, { product: next });
    if (generationBlockedRef.current) return;
    setIsGenerating(true);
    runServerMfPlan({ seed: 1, pins: [], product: next })
      .catch(() => undefined)
      .finally(() => setIsGenerating(false));
  }, [runServerMfPlan, activeCandidateId]);

  const handleGenerate = useCallback(async (iterations?: unknown) => {
    if (!envelopeMeters) return;
    // Generation gate: a blocked use is a REJECTION — neither the server nor
    // the worker may lay it out. The use selector stays live to pick another.
    if (generationBlockedRef.current) {
      setViolations([{
        code: 'context',
        message: 'Generation blocked: the selected use is not permitted as-of-right. Pick a permitted use in the Design Context panel.',
        severity: 'error',
      }]);
      return;
    }
    // Server plans vary by regeneration (a new candidate), not local SA.
    // Pins carry through: your placed buildings survive every variation.
    if (planModeRef.current === 'mf-server') {
      setIsGenerating(true);
      try {
        const ok = await runServerMfPlan({
          seed: mfSeedRef.current + 1,
          pins: mfPinsRef.current,
          parentId: activeCandidateId,
          action: 'New option',
        });
        if (!ok) {
          // Regeneration failure mid-session: the CURRENT plan (a real server
          // plan) stays exactly as it is — name the cause rather than
          // silently doing nothing. No card here: a rendered plan + a loud
          // warning beats blanking the canvas the user is working in.
          setViolations(v => [...v, {
            code: 'server-unreachable',
            message: `${serverFailCauseRef.current ?? 'The massing service did not respond.'} The current plan is unchanged — try again.`,
            severity: 'warning',
          }]);
        }
      } finally {
        setIsGenerating(false);
      }
      return;
    }
    // Guard: button handlers pass the click event — only numbers count.
    const iters = typeof iterations === 'number' ? iterations : 50;
    // USE-BINDING INVARIANT (worker path): never MF-mass a single-family
    // compiled context — that pairing shipped Table-A SF setbacks under
    // apartment massing. Route to the lot generator the context calls for.
    const boundSnapshot = plannerCtxRef.current;
    if (boundSnapshot && boundSnapshot.context.typology === 'single_family') {
      console.error(
        `[use-binding] worker solve: refusing multifamily massing under a 'single_family' compiled context (${boundSnapshot.context_id}); routing to lot fit.`
      );
      setPlanBasis('Single-family context — routing to lot fit (multifamily massing requires a multifamily use).');
      handleGenerateLots().catch(() => undefined);
      return;
    }
    // Order-6 item 5c: with a compiled multifamily context in hand, massing is
    // SERVER-ONLY. A prior server failure no longer drops this branch into the
    // worker's improvised corner plan — Generate retries the server, and a
    // failure shows the error card naming its cause.
    if (boundSnapshot && boundSnapshot.context.typology === 'multifamily') {
      setIsGenerating(true);
      try {
        const ok = await runServerMfPlan({ seed: mfSeedRef.current, pins: mfPinsRef.current });
        if (!ok) {
          setServerPlanError(serverFailCauseRef.current ?? 'The massing service did not respond.');
        }
      } finally {
        setIsGenerating(false);
      }
      return;
    }
    const ctx = ctxSettledRef.current;
    const zoningLabel = ctx && ctx !== 'pending' && ctx.zoningBase ? ctx.zoningBase : null;
    if (!zoningLabel && !plannerCtxRef.current) {
      // No settled context. Enterprise gate: the worker never masses on
      // default assumptions — block (or explain that the compile is still
      // running). With the diagnostics flag, fall through as a DRAFT.
      if (ctxSettledRef.current === 'pending') {
        setViolations(v => [...v, {
          code: 'context-pending',
          message: 'The zoning context is still compiling — massing starts automatically when it settles.',
          severity: 'warning',
        }]);
      } else {
        markCompileBlocked('The zoning context is unavailable for this parcel.');
      }
      return;
    } else {
      markDraft(false);
    }
    planModeRef.current = 'mf';
    setPlanBasis(
      `Multifamily massing (${config.designParameters.buildingTypology})` +
      (zoningLabel ? ` — ${zoningLabel}` : ' — default assumptions') +
      (iters > 0 ? ' · SA-refined' : '')
    );
    // A generate replaces the layout — snapshot it so it's one undo step.
    if (currentBuildingsRef.current.length > 0) pushHistory();
    setIsGenerating(true);
    try {
      const parkingSpec = {
        stallW: feetToMeters(config.designParameters.parking.stallWidthFt),
        stallD: feetToMeters(config.designParameters.parking.stallDepthFt),
        aisleW: feetToMeters(config.designParameters.parking.aisleWidthFt),
        anglesDeg: [0, 60, 90]
      };

      // The ACTIVE snapshot's brief travels explicitly with the solve — the
      // worker fallback grounds on the same Regrid priors, program prior,
      // and objective weights as the server generator (worker parity).
      const snapshot = plannerCtxRef.current;
      const workerBrief = snapshot ? briefToWorkerBrief(snapshot, frontageRef.current, massingRef.current) : undefined;

      // Use the optimizer for "Generate Plan" — it runs simulated annealing
      const result = await workerManager.optimizeSite(
        envelopeMeters,
        config.zoning,
        config.designParameters,
        parkingSpec,
        iters, // 0 = instant constructive solve; >0 = SA refinement
        workerBrief
      );

      // Rejected candidates (zero-overlap gate) surface in the solves rail —
      // they were never rendered.
      setSolveRejected(result.rejected ?? null);

      // Feed best result into the plan output (already in EPSG:3857 meters)
      setPlanOutput(
        result.bestElements || [],
        result.bestMetrics || null
      );
      setViolations(result.bestViolations || []);
      trackBuildings(result.bestBuildings);
      // Worker lineage: honest about whether the active context was in hand.
      setPlanLineage({
        solvedBy: 'worker',
        contextId: snapshot?.context_id ?? null,
        contextVersion: snapshot?.context_version ?? null,
        contextHash: snapshot?.context_hash ?? null,
        scoreTotal: result.finalScore ?? null,
        workerUsedActiveContext: !!workerBrief,
        // WO-0b receipt: which inputs the worker took from the brief vs the
        // legacy side-channel args — legacy use while a brief exists is a flag.
        flags: result.contract
          ? (result.contract.legacyFieldsUsed.length
              ? [`worker_legacy_inputs_used:${result.contract.legacyFieldsUsed.join('+')}`]
              : ['worker_brief_inputs_v2'])
          : [],
        buildings: result.bestBuildings?.length ?? null,
        floors: result.bestBuildings?.length
          ? Math.max(...result.bestBuildings.map(b => b.floors ?? 1))
          : null,
        footprintSqft: result.bestBuildings?.length
          ? Math.round(result.bestBuildings.reduce((s, b) => s + (b.widthM ?? 0) * (b.depthM ?? 0), 0) * 10.7639)
          : null,
      });
      setPlanStale(false);
      // WO3-1a: the massing rationale is the plan-basis napkin sentence for
      // worker solves — the engine's own words, never a client synthesis.
      if (massingRef.current?.rationale) {
        setPlanBasis(massingRef.current.rationale);
      }

      // Surface the optimizer's best + ranked alternatives in the solve table.
      // (Replaces the deprecated legacy-planner "generateAlternatives" path.)
      const optimizerPlans = [
        { elements: result.bestElements || [], metrics: result.bestMetrics || null },
        ...(result.top3Alternatives || []).map(alt => ({
          elements: alt.elements || [],
          metrics: alt.metrics || null,
        })),
      ];
      const optimizerScores = [
        result.finalScore ?? 0,
        ...(result.top3Alternatives || []).map(alt => alt.score ?? 0),
      ];
      applyAlternatives(optimizerPlans as Parameters<typeof applyAlternatives>[0], optimizerScores);
      // Worker state is already synced with the optimizer's best buildings
      // (the OPTIMIZE handler sets siteState after optimize() returns)
      setSolverReady(true);
    } catch (error) {
      console.error('Failed to run optimizer:', error);
      // Fallback to basic initSite if optimizer fails
      try {
        const fallbackResult = await workerManager.initSite(envelopeMeters, config.zoning, undefined, {
          stallW: feetToMeters(config.designParameters.parking.stallWidthFt),
          stallD: feetToMeters(config.designParameters.parking.stallDepthFt),
          aisleW: feetToMeters(config.designParameters.parking.aisleWidthFt),
          anglesDeg: [0, 60, 90]
        }, typologyToBuildingType(config.designParameters.buildingTypology),
        plannerCtxRef.current ? briefToWorkerBrief(plannerCtxRef.current, frontageRef.current, massingRef.current) : undefined);
        setPlanOutput(fallbackResult.elements || [], fallbackResult.metrics || null);
        setViolations(fallbackResult.violations || []);
        setSolverReady(true);
      } catch (fallbackErr) {
        setSolverReady(false);
        setViolations([{
          code: 'worker',
          message: `Failed to generate plan: ${String(error)}`,
          severity: 'error'
        }]);
      }
    } finally {
      setIsGenerating(false);
    }
  }, [config, envelopeMeters, setPlanOutput, applyAlternatives, pushHistory, trackBuildings, runServerMfPlan, markDraft, markCompileBlocked]);

  // Live re-solve: a fast, deterministic constructive solve (no annealing) run
  // when the user nudges parameter sliders, so the plan updates without clicking
  // "Generate". Quietly no-ops on failure — it's a preview, not a commit.
  const liveResolve = useCallback(async () => {
    if (!envelopeMeters) return;
    // The generation gate applies to previews too — a blocked use never lays out.
    if (generationBlockedRef.current) return;
    // Static plans (SF lot fit, server-generated site system) aren't
    // massing-resolved — they change by regeneration.
    if (planModeRef.current === 'sf' || planModeRef.current === 'mf-server') return;
    try {
      const parkingSpec = {
        stallW: feetToMeters(config.designParameters.parking.stallWidthFt),
        stallD: feetToMeters(config.designParameters.parking.stallDepthFt),
        aisleW: feetToMeters(config.designParameters.parking.aisleWidthFt),
        anglesDeg: [0, 60, 90],
      };
      // 0 iterations → constructive solve: target-FAR layout + parking + metrics.
      // The active snapshot's brief is passed explicitly, like every solve.
      const result = await workerManager.optimizeSite(
        envelopeMeters,
        config.zoning,
        config.designParameters,
        parkingSpec,
        0,
        plannerCtxRef.current ? briefToWorkerBrief(plannerCtxRef.current, frontageRef.current, massingRef.current) : undefined
      );
      setPlanOutput(result.bestElements || [], result.bestMetrics || null);
      setViolations(result.bestViolations || []);
      trackBuildings(result.bestBuildings);
      const plans = [
        { elements: result.bestElements || [], metrics: result.bestMetrics || null },
        ...(result.top3Alternatives || []).map(alt => ({
          elements: alt.elements || [],
          metrics: alt.metrics || null,
        })),
      ];
      const scores = [
        result.finalScore ?? 0,
        ...(result.top3Alternatives || []).map(alt => alt.score ?? 0),
      ];
      applyAlternatives(plans as Parameters<typeof applyAlternatives>[0], scores);
    } catch {
      /* live preview failure is non-fatal — the user can still click Generate */
    }
  }, [config, envelopeMeters, setPlanOutput, applyAlternatives, trackBuildings]);

  // ── Dynamic drag re-solve ────────────────────────────────────────────────
  // The Shell streams building updates on EVERY mouse move. We coalesce them
  // latest-wins and keep exactly one solve in flight, so the plan re-packs
  // around the drag at whatever rate the engine can actually deliver — the
  // TestFit "co-creation" feel — without ever queueing a backlog.
  type BuildingUpdate = {
    id: string;
    anchor: { x: number; y: number };
    rotationRad: number;
    widthFt: number;
    depthFt: number;
    floors?: number;
  };
  const updateInFlightRef = useRef(false);
  const pendingUpdateRef = useRef<BuildingUpdate | null>(null);

  const pumpBuildingUpdates = useCallback(() => {
    if (updateInFlightRef.current) return;
    const update = pendingUpdateRef.current;
    if (!update) return;
    pendingUpdateRef.current = null;
    updateInFlightRef.current = true;

    // Canvas coordinates are already in EPSG:3857 meters — pass directly to
    // worker. (The Shell field names say "Ft" but they carry meters.)
    workerManager
      .updateBuilding(update.id, {
        anchorX: update.anchor.x,
        anchorY: update.anchor.y,
        rotationRad: update.rotationRad,
        widthM: update.widthFt,
        depthM: update.depthFt,
        floors: update.floors,
      })
      .then(result => {
        setPlanOutput(result.elements || [], result.metrics || null);
        setViolations(result.violations || []);
        trackBuildings(result.buildings);
      })
      .catch(err => {
        console.error('Building update failed:', err);
        setViolations([{ code: 'worker', message: String(err), severity: 'error' }]);
      })
      .finally(() => {
        updateInFlightRef.current = false;
        pumpBuildingUpdates(); // drain whatever arrived while solving
      });
  }, [setPlanOutput]);

  const handleBuildingUpdate = useCallback(
    (update: BuildingUpdate, options?: { final?: boolean }) => {
      if (!envelopeMeters) return;
      if (planModeRef.current === 'sf') return;
      // DYNAMIC site plans (A2+): every drag event streams the bar's live
      // footprint as a pin. Mid-drag events coalesce (latest-wins) into
      // preview solves — parking streets, courts, and drives re-flow around
      // the bar in your hand at solver speed — and the release commits the
      // real candidate. Same pump pattern as the client engine, pointed at
      // the server generator.
      if (planModeRef.current === 'mf-server') {
        if (!update.id.startsWith('mfgen-bldg-') && !update.id.startsWith('mfgen-pin-')) return;
        const el = elements.find(e => e.id === update.id);
        const fp3857 = buildBuildingFootprint({
          id: update.id,
          anchor: update.anchor,
          widthM: update.widthFt,   // Shell field names are legacy — meters
          depthM: update.depthFt,
          rotationRad: update.rotationRad,
          floors: update.floors ?? 3,
        } as BuildingSpec);
        const newPin: MfPin = {
          geom: feature3857To4326(fp3857),
          floors: Math.max(1, Math.round(update.floors ?? (el?.properties?.floors as number) ?? 3)),
        };
        // One pin slot per gesture: first event claims it (an already-pinned
        // bar reuses its slot), every later event overwrites it. Without the
        // gesture ref, each mousemove would append another pin.
        const pins = [...mfPinsRef.current];
        let pinIndex: number;
        if (dragPinRef.current?.elementId === update.id) {
          pinIndex = dragPinRef.current.pinIndex;
        } else {
          const existing = el?.properties?.pinIndex as number | undefined;
          pinIndex = existing != null && existing >= 0 && existing < pins.length ? existing : pins.length;
          dragPinRef.current = {
            elementId: update.id,
            pinIndex,
            startW: update.widthFt,
            startD: update.depthFt,
            startRot: update.rotationRad,
          };
        }
        if (pinIndex < pins.length) pins[pinIndex] = newPin;
        else pins.push(newPin);

        pendingMfRegenRef.current = {
          pins,
          final: !!options?.final,
          // Mid-drag: the Shell's locally-dragged element IS this pin's bar —
          // drop the server's copy so it doesn't ghost behind the cursor.
          dropPinIndex: options?.final ? null : pinIndex,
        };
        if (options?.final) {
          const start = dragPinRef.current;
          dragPinRef.current = null;
          // Honest event taxonomy: dims changed => resized, rotation changed
          // => rotated, else moved. One event per gesture, at release.
          const resized =
            start?.startW != null &&
            (Math.abs((update.widthFt ?? start.startW) - start.startW) > 0.01 ||
              Math.abs((update.depthFt ?? (start.startD ?? 0)) - (start.startD ?? 0)) > 0.01);
          const rotated =
            !resized &&
            start?.startRot != null &&
            Math.abs((update.rotationRad ?? start.startRot) - start.startRot) > 0.005;
          void recordPlannerFeedback(
            plannerCtxRef.current?.context_id,
            resized ? 'building_resized' : rotated ? 'building_rotated' : 'building_moved',
            activeCandidateId,
            {
              pin_index: pinIndex,
              element_id: update.id,
            }
          );
        }
        pumpMfRegen();
        return;
      }
      // Snapshot once at the START of each gesture (first update after idle)
      // so a whole drag/rotate undoes in one step.
      if (!options?.final && !gestureActiveRef.current) {
        gestureActiveRef.current = true;
        pushHistory();
      }
      if (options?.final) {
        if (!gestureActiveRef.current) pushHistory(); // click-placed (no move phase)
        gestureActiveRef.current = false;
      }
      pendingUpdateRef.current = update; // latest-wins (the final release update is always last)
      pumpBuildingUpdates();
    },
    [envelopeMeters, pumpBuildingUpdates, pushHistory, elements, pumpMfRegen]
  );

  /** Undo/redo restore + real deletes: replay a building set through the worker. */
  const applyBuildingSet = useCallback(async (buildings: BuildingSpec[]) => {
    try {
      const result = await workerManager.setBuildings(buildings);
      setPlanOutput(result.elements || [], result.metrics || null);
      setViolations(result.violations || []);
      trackBuildings(result.buildings ?? buildings);
    } catch (err) {
      console.error('Building-set restore failed:', err);
      setViolations([{ code: 'worker', message: String(err), severity: 'error' }]);
    }
  }, [setPlanOutput, trackBuildings]);

  /** Put a server plan back on the sheet from its identity. Nothing is saved. */
  const restoreServerPlan = useCallback((state: ServerPlanState, action: string): Promise<boolean> => {
    if (mfRegenInFlightRef.current) return Promise.resolve(false);
    mfRegenInFlightRef.current = true;
    setIsGenerating(true);
    if (productRef.current !== state.product) {
      productRef.current = state.product;
      setProduct(state.product);
    }
    return runServerMfPlan({
      seed: state.seed,
      pins: state.pins,
      persist: false,
      ...(state.contextId !== undefined ? { contextId: state.contextId } : {}),
      product: state.product,
      fromHistory: true,
      candidateId: state.candidateId,
      expected: state.summary,
      action,
    })
      .catch(() => false)
      .finally(() => {
        mfRegenInFlightRef.current = false;
        setIsGenerating(false);
      });
  }, [runServerMfPlan]);

  /** The plan on the sheet as a history step, whichever engine drew it. */
  const snapshotNow = useCallback((): HistoryEntry => (
    planModeRef.current === 'mf-server' && serverStateRef.current
      ? { kind: 'server', state: serverStateRef.current }
      : { kind: 'local', buildings: structuredClone(currentBuildingsRef.current) }
  ), []);
  const applyHistoryEntry = useCallback((entry: HistoryEntry, action: string): Promise<boolean> => {
    if (entry.kind === 'server') return restoreServerPlan(entry.state, action);
    if (planModeRef.current === 'mf-server') planModeRef.current = 'mf';
    return applyBuildingSet(entry.buildings).then(() => true);
  }, [restoreServerPlan, applyBuildingSet]);

  /** One step back or forward. The stacks move only once the plan is back on
   *  the sheet: a replay that fails leaves the plan and the history as they were. */
  const stepHistory = useCallback((from: React.MutableRefObject<HistoryEntry[]>, to: React.MutableRefObject<HistoryEntry[]>, action: string) => {
    if (mfRegenInFlightRef.current) return;
    const target = from.current[from.current.length - 1];
    if (!target) return;
    const here = snapshotNow();
    void applyHistoryEntry(target, action).then(ok => {
      if (ok) {
        from.current.pop();
        to.current.push(here);
        setHistoryVersion(v => v + 1);
      } else {
        setViolations(v => [...v.filter(x => x.code !== 'history-replay'), {
          code: 'history-replay',
          message: `${action} did not go through: ${serverFailCauseRef.current ?? 'the plan could not be redrawn.'} The current plan is unchanged.`,
          severity: 'warning',
        }]);
      }
    });
  }, [snapshotNow, applyHistoryEntry]);
  const undo = useCallback(() => stepHistory(pastRef, futureRef, 'Undo'), [stepHistory]);
  const redo = useCallback(() => stepHistory(futureRef, pastRef, 'Redo'), [stepHistory]);

  /** Recalculate this design: the same option and the same locked buildings,
   *  run again. No new saved option, no history step. */
  const handleRecalculate = useCallback(() => {
    if (planModeRef.current !== 'mf-server') { void handleGenerate(0); return; }
    if (mfRegenInFlightRef.current || generationBlockedRef.current) return;
    mfRegenInFlightRef.current = true;
    setIsGenerating(true);
    runServerMfPlan({ seed: mfSeedRef.current, pins: mfPinsRef.current, persist: false, action: 'Recalculated' })
      .then(ok => {
        if (!ok) setViolations(v => [...v, { code: 'server-unreachable', message: `${serverFailCauseRef.current ?? 'The massing service did not respond.'} The current plan is unchanged.`, severity: 'warning' }]);
      })
      .catch(() => undefined)
      .finally(() => {
        mfRegenInFlightRef.current = false;
        setIsGenerating(false);
      });
  }, [runServerMfPlan, handleGenerate]);

  /** Release every locked building and run the design again. An undoable step. */
  const handleUnlockAll = useCallback(() => {
    if (planModeRef.current !== 'mf-server' || mfRegenInFlightRef.current) return;
    mfRegenInFlightRef.current = true;
    setIsGenerating(true);
    runServerMfPlan({ seed: mfSeedRef.current, pins: [], parentId: activeCandidateId, action: 'Unlocked all buildings' })
      .catch(() => undefined)
      .finally(() => {
        mfRegenInFlightRef.current = false;
        setIsGenerating(false);
      });
  }, [runServerMfPlan, activeCandidateId]);

  const handleDeleteParking = useCallback((ids: string[]) => {
    if (!metrics) return;
    const edited = removePlanParking(elements, metrics, ids);
    if (!edited) return;
    // An edited drawing is no longer the saved server option. Drop its price and any pending comparison.
    planCommittedRef.current = true;
    setFirstLayout(null);
    setActiveCandidateId(null);
    setVersionSaved(null);
    setPlanChange(null);
    loadMoney();
    setPlanBasis(edited.metrics.parkingStatusReason ?? null);
    manualEdit.current = edited.elements;
    setPlanOutput(edited.elements, edited.metrics);
  }, [elements, metrics, loadMoney, setFirstLayout, setPlanOutput]);

  const handleDeleteBuildings = useCallback((ids: string[]) => {
    // Server plans: deleting a PINNED bar releases its pin and re-solves the
    // site (delete is an edit); anything else is a local element removal.
    if (planModeRef.current === 'mf-server') {
      const pinIdxs = elements
        .filter(el => ids.includes(el.id) && el.properties?.pinned)
        .map(el => el.properties?.pinIndex as number)
        .filter(i => i != null && i >= 0);
      if (pinIdxs.length > 0) {
        const pins = mfPinsRef.current.filter((_, i) => !pinIdxs.includes(i));
        pendingMfRegenRef.current = { pins, final: true, dropPinIndex: null };
        void recordPlannerFeedback(plannerCtxRef.current?.context_id, 'building_deleted', activeCandidateId, {
          pin_indexes: pinIdxs,
        });
        pumpMfRegen();
        return;
      }
      setPlanOutput(elements.filter(el => !ids.includes(el.id)), metrics);
      return;
    }
    if (planModeRef.current === 'sf') {
      setPlanOutput(elements.filter(el => !ids.includes(el.id)), metrics);
      return;
    }
    const remaining = currentBuildingsRef.current.filter(b => !ids.includes(b.id));
    if (remaining.length === currentBuildingsRef.current.length) return;
    pushHistory();
    void applyBuildingSet(remaining);
  }, [applyBuildingSet, pushHistory, elements, metrics, setPlanOutput, pumpMfRegen]);

  /** Paste: clone buildings through the worker so the copies are real
   *  (solver-tracked, undoable) — a local canvas copy would vanish on the
   *  next re-solve. Clones land slightly offset and position-locked. */
  const handleCloneBuildings = useCallback((ids: string[]) => {
    if (planModeRef.current === 'sf' || planModeRef.current === 'mf-server') return;
    const current = currentBuildingsRef.current;
    const toClone = current.filter(b => ids.includes(b.id));
    if (toClone.length === 0) return;
    pushHistory();
    const stamp = Date.now().toString(36);
    const clones = toClone.map((b, i) => {
      const clone = structuredClone(b);
      clone.id = `${b.id}-copy-${stamp}${i > 0 ? `-${i}` : ''}`;
      clone.anchor = {
        x: b.anchor.x + (b.widthM ?? 20) * 0.25 + 3,
        y: b.anchor.y - (b.depthM ?? 15) * 0.5 - 3,
      };
      clone.locked = { position: true, rotation: true, dimensions: true };
      return clone;
    });
    void applyBuildingSet([...current, ...clones]);
  }, [applyBuildingSet, pushHistory]);

  // Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z or Ctrl/Cmd+Y redo
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const k = e.key.toLowerCase();
      // a home change is the latest step while its history is live: the same keys undo it
      const home = homeStepRef.current;
      if (k === 'z' && !e.shiftKey) {
        e.preventDefault();
        if (home?.canUndo) home.step('undo'); else undo();
      } else if ((k === 'z' && e.shiftKey) || k === 'y') {
        e.preventDefault();
        if (home?.canRedo) home.step('redo'); else redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo]);

  /**
   * Ground the solver in the context engine's zoning values (once per
   * parcel+use): the FIRST auto-solve then runs on real setbacks/FAR/height
   * instead of hardcoded defaults. Fail-soft: no context → defaults stand.
   */
  /** Ground the solver config in the compiled solver brief (once per snapshot):
   *  hard constraints → zoning, brief parking → stall/aisle/ratio. The client
   *  fallback engine then runs on the SAME values as the server generator. */
  const applyBriefDefaults = useCallback(
    (resp: PlannerContextResponse) => {
      if (appliedContextRef.current === resp.context_hash) return;
      appliedContextRef.current = resp.context_hash;
      const zoningPatch = briefToZoningPatch(resp.solver_brief);
      const parkingPatch = briefToParkingPatch(resp.solver_brief);
      if (Object.keys(zoningPatch).length === 0 && Object.keys(parkingPatch).length === 0) return;
      updateConfig({
        zoning: { ...config.zoning, ...zoningPatch },
        designParameters: {
          ...config.designParameters,
          parking: { ...config.designParameters.parking, ...parkingPatch },
        },
      });
    },
    [config.zoning, config.designParameters, updateConfig]
  );

  /**
   * Zero-overlap gate for every NON-GESTURE render path — the same
   * validatePlanElements matrix the server path runs (circulation×building
   * included: the Davis frame). Gesture flows (drags/undo) stay render-loud
   * by design — a mid-drag overlap is the user's hand, not a generator
   * defect. Returns true when the plan may render; false blocks it LOUD.
   *
   * Honesty note: PR #86 shipped only the call site — this definition was
   * missing, so the lot-fit path carried a latent ReferenceError and no
   * non-server path was actually gated until now. Caught by order-6's tsc
   * sweep; the repo has no typecheck gate (root tsconfig checks no files).
   */
  const gateNonGesturePlan = useCallback((generated: Element[], label: string): boolean => {
    const v = validatePlanElements(generated);
    if (v.ok) return true;
    console.warn(`[${label}] rejected by the geometry gate: ${v.reason}`, v.overlaps.slice(0, 4));
    setViolations(prev => [...prev, {
      code: 'geometry-overlap',
      message: `${label} rejected: ${v.reason}. Nothing was drawn — regenerate for a new variation.`,
      severity: 'error' as const,
    }]);
    setPlanBasis(`Plan rejected: ${v.reason}`);
    return false;
  }, []);

  /**
   * Put one by-right answer on the sheet — the default plan, an override, or a
   * candidate of the pattern competition — through one path. The site layers
   * (the wetlands, the land the flood hold takes out), the per-pad fill and the
   * ground-at-BFE line are fetched together, not one after another, so the
   * plan waits for the slowest of them, not their sum.
   *
   * An answer with nothing to draw — 0 lots (Martingale Dr, 0 Harding Pl) or
   * skipped (1023 Wellmoor Ct, landlocked) — IS the by-right answer: the
   * generated plan is cleared, the page settles (a skip once left the header on
   * "Generating plan…"), the reason stands, and the wetlands and the flood hold
   * stay on the sheet as context (1083 B Lakewalk Dr once titled its 0-lot
   * sheet "CONCEPT LAYOUT PLAN · 0 lots" because the hatch counted as a plan).
   */
  const renderSfV1Answer = useCallback(async (resp: SfV1Response, opt: SfV1Options, shown: string, stillWanted?: () => boolean): Promise<SfV1Applied> => {
    // Audit 664146b: the answer is on the sheet only when this says so. The label is set with the geometry it
    // describes, never before the gate, and the request is re-checked after every wait (parcel, sequence, caller's own).
    const callParcel = parcelIdStr;
    const live = () => parcelIdRef.current === callParcel && (stillWanted?.() ?? true);
    const REJECTED: SfV1Applied = { accepted: false, revision: null };
    if (contextOgcFid == null) return REJECTED;
    const commitLabel = () => { setSfV1Shown(shown); sfV1ShownRef.current = shown; };
    const settleEmpty = (s: SfV1Summary, warnings: string[], context: Element[] = []) => {
      const base0 = elements.filter(el => !isSfPlanElement(el) && !isMfPlanElement(el));
      const before = solveFromRef.current ?? sfSnapshotRef.current;
      const remembered = homeAssignmentsRef.current;
      if (remembered.parcel === callParcel) {
        const lost = remembered.list.filter(a => (a.scope ?? 'detached') === 'detached').map(a => ({
          lotLabel: a.lotLabel, designId: a.designId, reason: 'the re-solve provided no house lots', locked: !!a.lock,
        }));
        const locked = lost.filter(a => a.locked);
        setHomeCarry(lost.length ? { kept: 0, lost } : null);
        setHomeLockConflict(locked.length && before ? { before, lost: locked } : null);
      }
      solveFromRef.current = null;
      commitNeighborhoodBasis();
      setPlanOutput([...base0, ...context], {
        totalBuiltSF: 0, siteCoveragePct: 0, achievedFAR: 0, parkingRatio: 0, openSpacePct: 0,
        totalUnits: 0, unitMixSummary: s.status === 'skipped' ? 'skipped' : '0 lots', zoningCompliant: true,
        violations: [] as string[], warnings, optimizationStatus: s.generatorVersion ?? 'sf_v1',
      } as NonNullable<typeof metrics>);
      setSubdivisionSummary(null);
      setSfV1Summary(s);
      setSfImperviousBaseSf(null);
      setViolations([]);
      setPlanLineage({
        solvedBy: 'server', contextId: null, generatorVersion: s.generatorVersion ?? 'sf_v1',
        flags: [...(s.status === 'skipped' ? ['skipped'] : []), ...(s.basis === 'override' ? ['override'] : [])],
        buildings: 0, floors: null, footprintSqft: null, standardsDirect: true,
      });
      setPlanStale(false);
      setServerPlanError(null);
      setPlanBasis(s.basisLine);
      setLotFitSummary(s.basisLine);
    };
    if (resp.status === 'skipped' || resp.error) {
      setSfV1HoleOverlap(null);
      setBfeContour(null);
      // Engine g13: the site layers come back even when the plan skips, so the
      // flood hold that is the reason goes on the sheet (0 Hickory Bend Dr:
      // all 5.24 ac in the SFHA; the sheet used to be blank beside "skipped").
      const site = resp.status === 'skipped' ? await fetchSfV1Site(contextOgcFid, opt.flood ?? null) : null;
      if (!live()) return REJECTED;
      setSfV1Site(site);
      const { elements: context, summary: skipped } = sfV1ToElements(resp, {
        holdWkt: site?.holdWkt ?? null,
        nobuildWkt: site?.nobuildWkt ?? null,
        overrideRequested: isOverride(opt),
      });
      commitLabel();
      settleEmpty(skipped, skipped.reason ? [skipped.reason] : [], context.filter(e => e.type === 'greenspace'));
      return { accepted: true, revision: null };
    }
    // The earthwork view. The ground-at-BFE line is context wherever the parcel
    // has a BFE (it shows why the flood land is held out); the pads are coloured
    // by their fill only when the plan builds in the flood hazard area. All fail soft.
    const ew = resp.earthwork ?? null;
    const padTarget = ew && earthworkHasFlood(ew) && typeof ew.pad_target_ft === 'number' && typeof resp.pads_wkt === 'string' ? ew.pad_target_ft : null;
    const bfeFt = ew && typeof ew.bfe_ft === 'number' ? ew.bfe_ft : null;
    const [site, padFill, bfeLines] = await Promise.all([
      fetchSfV1Site(contextOgcFid, opt.flood ?? null),
      padTarget != null ? fetchPadFill(contextOgcFid, resp.pads_wkt as string, padTarget) : Promise.resolve(null),
      bfeFt != null ? fetchBfeContour(contextOgcFid, bfeFt) : Promise.resolve(null),
    ]);
    if (!live()) return REJECTED;
    setSfV1Site(site);
    setBfeContour(bfeFt != null && bfeLines ? { bfeFt, lines: bfeLines.map(l => l.coordinates as number[][]) } : null);
    const { elements: asAnswered, summary: answer } = sfV1ToElements(resp, {
      nobuildWkt: site?.nobuildWkt ?? null,
      holdWkt: site?.holdWkt ?? null,
      overrideRequested: isOverride(opt),
      padFillFt: padFill,
    });
    // Owner, 12-10: "The goal is to max out units on the site." 0 Delk Ave drew nothing on live because two of the
    // engine's house pads overlapped: that one home is moved inside its lot, or left off it, and the rest of the plan
    // is drawn. Anything else the gate finds still rejects the plan below.
    const settled = keepPlanOnHomeOverlap(asAnswered);
    const drawn = settled?.elements ?? asAnswered;
    if (settled) { answer.homeOverlapNote = settled.note; answer.notes = [settled.note, ...answer.notes]; }
    if (shown !== 'loop') answer.basisLine = `${answer.basisLine} · from the pattern competition`;
    // Lots on land that is not this parcel: its holes (other owners' lots inside it).
    try {
      const geom = parcel?.geometry as Polygon | MultiPolygon | undefined;
      const c0 = geom ? (geom.type === 'Polygon' ? geom.coordinates[0] : geom.coordinates[0]?.[0]) : null;
      const is3857 = Math.abs(c0?.[0]?.[0] ?? 0) > 1000 || Math.abs(c0?.[0]?.[1] ?? 0) > 1000;
      const g3857 = geom ? (is3857 ? geom : (feature4326To3857(geom) as Polygon | MultiPolygon)) : null;
      const lotPolys = drawn.filter(e => e.id.startsWith('sfv1-lot-')).map(e => e.geometry as Polygon);
      setSfV1HoleOverlap(lotsOnParcelHoles(lotPolys, parcelHoles3857(g3857), (a, b) => polygons(intersection(a, b))));
    } catch {
      setSfV1HoleOverlap(null);
    }
    if (answer.lots === 0 || drawn.length === 0) {
      commitLabel();
      settleEmpty(answer, answer.notes, drawn.filter(e => e.type === 'greenspace'));
      return { accepted: true, revision: null };
    }
    if (!gateNonGesturePlan(drawn, 'By-right subdivision')) return REJECTED;
    commitLabel();
    const base = elements.filter(el => !isSfPlanElement(el) && !isMfPlanElement(el));
    // KPI strip: lots and land, the server's counts verbatim; the plan's
    // own failed tests and notes are its warnings.
    const answerMetrics = {
      totalBuiltSF: 0, siteCoveragePct: 0, achievedFAR: 0, parkingRatio: 0,
      openSpacePct: answer.openPct ?? 0,
      totalUnits: answer.lots,
      unitMixSummary:
        `${answer.lots} lot${answer.lots === 1 ? '' : 's'}` +
        (answer.lotWFt != null && answer.lotDFt != null ? ` · ${answer.lotWFt}×${answer.lotDFt} ft` : ''),
      zoningCompliant: answer.fails.length === 0,
      violations: [] as string[],
      warnings: [...answer.fails.map(f => `fails ${f}`), ...answer.notes],
      optimizationStatus: answer.generatorVersion ?? 'sf_v1',
    } as NonNullable<typeof metrics>;
    setSfImperviousBaseSf(imperviousAreaSf(drawn));
    // house choices made on the last plan go back where they still fit; the rest are reported by lot
    let planElements = [...base, ...drawn];
    // a reopened saved plan carries its choices on its houses; remember them before the plan is replaced
    if (homeAssignmentsRef.current.parcel !== parcelIdStr || homeAssignmentsRef.current.list.length === 0) {
      const onPlan = assignmentsFromElements(elements);
      if (onPlan.length) homeAssignmentsRef.current = { parcel: parcelIdStr, list: onPlan };
    }
    const remembered = homeAssignmentsRef.current;
    const boundary = starterBoundary(parcel?.geometry as Polygon | MultiPolygon | undefined);
    if (remembered.parcel === parcelIdStr && remembered.list.length > 0) {
      const carried = carryAssignments(remembered.list, planElements, homeSetbacksRef.current, plannerCtxRef.current?.solver_brief.hard_constraints.max_height_ft, boundary, 'detached', allowStockPlacement, (a, id, staged) =>
        validateHomePlacement(a.designId, id, staged, boundary, plannerCtxRef.current?.solver_brief.hard_constraints.max_height_ft, a.intent ?? 'study'));
      planElements = carried.elements;
      homeAssignmentsRef.current = { parcel: parcelIdStr, list: carried.next };
      setHomeCarry({ kept: carried.kept.length, lost: carried.lost });
      // a locked home the new plan cannot keep: keep the previous plan to go back to, and ask
      const lockedLost = carried.lost.filter(l => l.locked);
      const before = solveFromRef.current ?? sfSnapshotRef.current;
      solveFromRef.current = null;
      setHomeLockConflict(lockedLost.length && before ? { before, lost: lockedLost } : null);
    } else {
      setHomeCarry(null);
    }
    // Use the boundary of this solve, never the previous scene's boundary.
    const starters = placeStarterHomesWithReport(planElements, boundary, { ft: plannerCtxRef.current?.solver_brief.hard_constraints.max_height_ft, stories: heightStoriesRef.current });
    planElements = starters.elements;
    setStarterReport({ parcel: parcelIdStr, report: starters.report, skipped: starters.skipped, pending: starters.deferred ? planElements : undefined });
    commitNeighborhoodBasis();
    setPlanOutput(planElements, answerMetrics);
    engineElementsRef.current = planElements;
    setSubdivisionSummary(null);
    setSfV1Summary(answer);
    setViolations([]);
    setPlanLineage({
      solvedBy: 'server',
      contextId: null,
      generatorVersion: answer.generatorVersion ?? 'sf_v1',
      flags: [...answer.fails, ...(answer.basis === 'override' ? ['override'] : [])],
      buildings: drawn.filter(e => e.type === 'building').length,
      floors: null,
      footprintSqft: null,
      // the generator reads the district standards itself (jurisdiction_zoning_standards, planning_principle)
      standardsDirect: true,
    });
    setPlanStale(false);
    setServerPlanError(null);
    setPlanBasis(answer.basisLine);
    setLotFitSummary(answer.basisLine);
    return { accepted: true, revision: planRevision(planElements) };
  }, [contextOgcFid, elements, setPlanOutput, commitNeighborhoodBasis, gateNonGesturePlan, parcel?.geometry, parcelIdStr, allowStockPlacement, validateHomePlacement]);
  renderSfV1Ref.current = renderSfV1Answer;
  elementsRef.current = elements;
  metricsRef.current = metrics;

  /** The pattern competition for the parcel and the option set (cached per
   *  parcel in the client). A newer ask — a new parcel, a new override —
   *  supersedes an older one still in flight. */
  /**
   * 303 E Palestine Ave (RS10, 9,973 sf against a 10,000 sf minimum, 2026-11-26): no new lot can be made, but
   * the parcel is itself a lot of record and carries one house. The sheet showed "0 lots" and a refusal until
   * the user clicked "Draw the house". When the by-right answer and the pattern comparison both draw no lots,
   * the single-family seed (server-verified house and driveway) goes on the sheet unasked. A plan the user
   * chose, a skipped run (landlocked, flood) and a drawn house are left alone; the deep search can still
   * replace it with a subdivision that draws more.
   */
  const drawSfSeedRef = useRef<(() => Promise<void>) | null>(null);
  const autoDrawLotOfRecordHouse = (sheetLots: number) => {
    const def = sfV1DefaultRespRef.current;
    if (sheetLots > 0 || !def || def.error || def.status !== 'done' || (def.lots ?? 0) > 0) return;
    if (layoutUserChoseRef.current) return;
    if (elementsRef.current.some(e => e.id.startsWith('sfseed-'))) return;
    // Flood hold (Martingale / 680719): leave the hatch and the "draw the house" offer alone.
    // Auto-drawing the seed strips sfv1-hold-* (isSfPlanElement) and hides sfv1-draw-house.
    if (def.flood_hold || elementsRef.current.some(e => e.id.startsWith('sfv1-hold-'))) return;
    void drawSfSeedRef.current?.();
  };

  // what the engine applied from feedback on this parcel's competition (release feedback-steer-sf-1)
  const [sfEngineFeedback, setSfEngineFeedback] = useState<{ fid: number; fb: Parameters<typeof engineFeedbackLine>[0] } | null>(null);
  // the competition's best being put on the sheet (fetching its site layers, fitting houses): the layout is about to change
  const [sfAutoPlacing, setSfAutoPlacing] = useState<string | null>(null);
  const runCompetition = useCallback((fid: number, opt: SfV1Options) => {
    const seq = ++competitionSeqRef.current;
    deepOfferRef.current = null;
    setSfV1AutoBest(null);
    sfV1CandidatesRef.current = null;
    setSfV1Competition({ state: 'loading', data: null, error: null });
    void fetchSfV1Candidates(fid, opt).then(r => {
      if (seq !== competitionSeqRef.current) return;
      if (r.error || !r.data) {
        setSfV1Competition({ state: 'error', data: null, error: competitionErrorText(r.error ?? 'the engine returned nothing') });
        autoDrawLotOfRecordHouse(0);
        return;
      }
      sfV1CandidatesRef.current = r.data;
      setSfEngineFeedback({ fid, fb: r.data.feedback });
      setSfV1Competition({ state: 'done', data: summarizeCandidates(r.data), error: null });
      // 2026-11-04 (1019 Hitt Ln: 0 lots by the default grammar, 19 by the
      // grid; five of ten parcels like it): when the default answer draws no
      // lots and the competition's best draws a subdivision, the best goes on
      // the sheet — still by right, a pattern choice — and the panel says why.
      // A one-lot "best" is the lot of record, not a subdivision; a plan the
      // user already chose (a house, another row) is left alone.
      // Third audit: only a plan the engine calls buildable (best_buildable,
      // no code fails) goes on the sheet unasked; a best that fails a code
      // test stays in the competition with the engine's verdict beside it.
      // Engine g13 (0 Union Hill Rd: the loop's 3 lots on 699 ft of street,
      // the neighborhood's 3 on 384 ft): the best also takes the sheet when
      // it draws at least the default's lots and is buildable, or the same
      // lots; the default stays only when it draws strictly more.
      const auto = chooseAutoBest(r.data, sfV1DefaultRespRef.current);
      const seedDrawn = elementsRef.current.some(e => e.id.startsWith('sfseed-'));
      const sheetLots = sfV1DefaultRespRef.current?.lots ?? 0;
      const next = (lots: number) => {
        autoDrawLotOfRecordHouse(lots);
        // under the fill scenario every run is the heavy one, so the search waits to be asked (as the comparison does)
        if (!opt.flood) void runDeepSearch(fid, opt, seq, lots);
      };
      if (auto && r.data.best && sfV1ShownRef.current === 'loop' && !seedDrawn && !userOwnsPlan() && renderSfV1Ref.current) {
        const best = r.data.best;
        // The deep search starts once the sheet has settled on the best (or refused it): it reads the label on the
        // sheet to tell the user's own choice from this one, and counts the best's lots only if the sheet took it.
        setSfAutoPlacing(typeof best.pattern === 'string' ? best.pattern : auto.requested);
        void renderSfV1Ref.current(best, opt, auto.requested, () => seq === competitionSeqRef.current).then(applied => {
          setSfAutoPlacing(null);
          if (seq !== competitionSeqRef.current) return;
          if (applied.accepted) {
            setSfV1AutoBest(auto);
            // a note-shaped loop is the parcel's default from now on: "View this plan" on the loop row returns to it
            if (auto.why === 'your_note' && auto.requested === 'loop') sfV1DefaultRespRef.current = best;
          }
          next(applied.accepted ? Math.max(sheetLots, best.lots ?? 0) : sheetLots);
        });
      } else {
        next(sheetLots);
      }
    });
  }, []);

  /** The deep search: after the comparison, the engine keeps trying layouts
   *  (its patterns, street layouts adapted from built subdivisions, varied
   *  settings) a few seconds per call. A plan with more lots and no code
   *  failure replaces the one on the sheet, unless the user has since chosen
   *  a plan themselves. A newer ask (competitionSeqRef) ends the loop. */
  /** The plan as the engine last drew it, and whether the user has made the one on the sheet their own since (an edit,
   *  homes placed, a save, an export, feedback): a later, larger plan from the search is then offered, not swapped in. */
  const userOwnsPlan = (): boolean => ownsPlan(planCommittedRef.current, engineElementsRef.current, elementsRef.current);
  const runDeepSearch = async (fid: number, opt: SfV1Options, seq: number, sheetLots0: number): Promise<void> => {
    const live = () => seq === competitionSeqRef.current;
    // A newer ask ended this search. Unless that ask's own search has taken the progress over, it is cleared: left as it
    // was, the bar read "still searching" for good, and the plan that replaced this one was never priced, because
    // pricing waits for the search to end (site audit 12-10, tie-out 9; the fill scenario asked for during a search)
    const ended = () => { if (deepSeqRef.current === seq) setSfV1Deep(null); };
    const shownAtStart = sfV1ShownRef.current;
    let sheetLots = sheetLots0;
    let searchId: string | null = null;
    let onSheet = false;
    let precedentFrom: string | null = null;
    let failures = 0;
    let skipNext = false;
    let last: SfV1DeepProgress = { done: false, triesDone: 0, triesTotal: 0, baselineLots: null, bestLots: null, onSheet: false, precedentFrom: null, stopped: false };
    deepSeqRef.current = seq;
    setSfV1Deep(last);
    // the reply carries tries_total; the cap only stops a loop that makes no progress
    for (let call = 0; call < 200; call += 1) {
      const first = searchId == null;
      const res = await fetchSfV1DeepSearch(fid, first ? deepSearchOpt(opt) : (skipNext ? { skip_try: 'true' } : {}), searchId, live);
      if (!live()) { ended(); return; }
      skipNext = false;
      const d = res.data;
      if (!d || d.error) {
        failures += 1;
        if (first || failures >= 3) { last = { ...last, stopped: true }; setSfV1Deep(last); return; }
        skipNext = res.timedOut;
        continue;
      }
      failures = 0;
      searchId = d.search_id ?? searchId;
      const userChose = sfV1ShownRef.current !== shownAtStart && sfV1ShownRef.current !== 'deep search';
      const seedDrawn = elementsRef.current.some(e => e.id.startsWith('sfseed-'));
      if (d.plan && (d.best_try ?? 0) > 0 && (d.best_lots ?? 0) > sheetLots && !userChose && !seedDrawn && userOwnsPlan()) {
        // the user has worked on the plan on the sheet: hold the larger plan and offer it
        deepOfferRef.current = { plan: d.plan, opt, parcel: parcelIdRef.current, seq };
        last = { ...last, offered: { lots: d.best_lots ?? 0 } };
      } else if (d.plan && (d.best_try ?? 0) > 0 && (d.best_lots ?? 0) > sheetLots && !userChose && !seedDrawn && renderSfV1Ref.current) {
        const applied = await renderSfV1Ref.current(d.plan, opt, 'deep search', live);
        if (!live()) { ended(); return; }
        // a plan the gate refused is not on the sheet: the search carries on and the line does not claim it
        if (applied.accepted) {
          // the comparison's sentence described the plan it put on the sheet (0 Delk Ave: "draws 4 lots"
          // over a 5-lot plan). The search line now carries the history: found N, up from M.
          setSfV1AutoBest(null);
          sheetLots = d.best_lots ?? sheetLots;
          onSheet = true;
          precedentFrom = deepWinnerPrecedent(d);
        }
      }
      last = {
        done: !!d.done, triesDone: d.tries_done ?? last.triesDone, triesTotal: d.tries_total ?? last.triesTotal,
        baselineLots: sheetLots0, bestLots: onSheet ? sheetLots : (d.best_lots ?? null), onSheet, precedentFrom, stopped: false,
        offered: deepOfferRef.current ? last.offered ?? null : null,
      };
      setSfV1Deep(last);
      if (d.done) return;
      if (!searchId) { last = { ...last, stopped: true }; setSfV1Deep(last); return; }
    }
    setSfV1Deep({ ...last, stopped: true });
  };

  /**
   * Brief Phase 2: market-grounded SF lot fit, appended to the plan.
   *
   * 2026-09-03: on a subdivision-pattern parcel (the plan-organization layer
   * says `subdivision_*`) the NEIGHBOURHOOD generator draws the civil's
   * organization instead — streets first, rear alleys, whole lots on every
   * street face, courts, an amenity on request — never strips sliced across
   * the parcel. The pattern lookup is cached, so this costs no extra RPC.
   */
  const sfAiAskedRef = useRef<Set<number>>(new Set());
  const handleGenerateLots = useCallback(async () => {
    planModeRef.current = 'sf';
    if (contextOgcFid == null) {
      setLotFitSummary('Lot fit needs a numeric parcel id.');
      return;
    }
    solveFromRef.current = sfSnapshotRef.current;
    // Open can also happen while the pattern or the drawing's site layers
    // are loading. Keep the same ticket through the last asynchronous step.
    const ticket = planRequests.begin(contextOgcFid);
    const current = () => planRequests.isCurrent(ticket, contextOgcFid);
    setIsGeneratingLots(true);
    try {
      const pattern = await fetchPlanPattern(contextOgcFid).catch(() => null);
      if (!current()) return;
      // 2026-10-27, the owner's routing rule: BY RIGHT by default, from the
      // base district. R / RS → fn_sf_v1_plan draws the subdivision the
      // district's own standards allow; an override (a lot module, the
      // floodway-only fill scenario) is a second, flagged answer. A skip is
      // shown with its reason, never papered over; only an unreachable
      // service falls through to the legacy generators, and the strip says so.
      const zoningBase =
        (pattern?.selection_basis?.zoning_base as string | undefined)
        ?? (typeof parcel.zoning === 'string' ? parcel.zoning : undefined)
        ?? null;
      if (sfV1Route(zoningBase) === 'sf_v1') {
        const opt = sfV1OverrideRef.current;
        const resp = await fetchSfV1Plan(contextOgcFid, opt);
        // answered after a newer choice, or for a parcel no longer open: the sheet is left as it is
        if (!current()) return;
        if (resp) {
          sfV1DefaultRespRef.current = resp;
          await renderSfV1Answer(resp, opt, 'loop', current);
          if (!current()) return;
          // The pattern competition runs after the plan is on the sheet, never
          // in front of it (three plan runs, 3–20 s). Under the fill scenario
          // each run is the heavy one, so it waits to be asked.
          if (resp.status === 'skipped' || resp.error) {
            competitionSeqRef.current += 1;
            sfV1CandidatesRef.current = null;
            setSfV1Competition(null);
          } else if (opt.flood) {
            competitionSeqRef.current += 1;
            sfV1CandidatesRef.current = null;
            setSfV1Competition({ state: 'idle', data: null, error: null });
          } else {
            runCompetition(contextOgcFid, opt);
            // Owner 2026-12-07: subdivisions run AI + engine too. Once per parcel per session the street-layout model's
            // layouts go through the engine in the background; a model pick redraws the plan (fn_sf_v1_plan_app returns it).
            const fid = contextOgcFid;
            if (!sfAiAskedRef.current.has(fid)) {
              sfAiAskedRef.current.add(fid);
              void fetchSfAiDesign(fid, opt).then(async ai => {
                if (ai?.picked !== 'model') return;
                if (!current()) return;
                // only over the engine's default plan: a pattern the competition put on the sheet (0 24th Ave N: a
                // 20-lot neighborhood plan over a 15-lot default) or the user's own choice is never replaced by fewer lots
                if (sfV1ShownRef.current !== 'loop') return;
                if ((ai.lots ?? 0) < (sfV1DefaultRespRef.current?.lots ?? 0)) return;
                if (ownsPlan(planCommittedRef.current, engineElementsRef.current, elementsRef.current)) return;
                const again = await fetchSfV1Plan(fid, opt);
                if (!again || !current()) return;
                sfV1DefaultRespRef.current = again;
                await renderSfV1Answer(again, opt, 'loop', current);
              });
            }
          }
          return;
        }
        setSfV1Summary(null);
        setSfV1Competition(null);
        setBfeContour(null);
        setLotFitSummary('By-right generator (fn_sf_v1_plan) not reachable — drawing with the legacy generator.');
      } else {
        setSfV1Summary(null);
        setBfeContour(null);
      }
      // The pattern names a subdivision when someone is signed in. With nobody signed in the pattern is not
      // asked for (it answered 401), and the by-right route is already the parcel's own zoning. On that route,
      // when the by-right generator cannot be reached, still try the subdivision generator. If it is not this
      // parcel's plan, the legacy generator below draws. A pattern that names a subdivision keeps its refusal.
      const patternNamesSubdivision = !!pattern?.pattern?.startsWith('subdivision');
      if (patternNamesSubdivision || (!pattern && sfV1Route(zoningBase) === 'sf_v1')) {
        const sub = await generateSubdivision(contextOgcFid, subdivisionParamsRef.current);
        if (!current()) return;
        if (!sub) {
          if (!patternNamesSubdivision) { /* legacy generator below */ }
          else {
            setLotFitSummary('Subdivision generator unavailable — backend RPC not reachable.');
            return;
          }
        } else if (sub.error) {
          if (!patternNamesSubdivision) { /* legacy generator below */ }
          else {
            setSubdivisionSummary(null);
            setLotFitSummary(`Subdivision generator refused: ${sub.error.replace(/_/g, ' ')}.`);
            return;
          }
        } else {
        const { elements: drawn, summary: subSummary } = subdivisionToElements(sub);
        if (drawn.length === 0) {
          if (!patternNamesSubdivision) { /* legacy generator below */ }
          else {
            setLotFitSummary('Subdivision generator returned no drawable streets or lots for this parcel.');
            return;
          }
        } else {
        if (!gateNonGesturePlan(drawn, 'Subdivision plan')) return;
        const base = elements.filter(el => !isSfPlanElement(el) && !isMfPlanElement(el));
        // KPI strip: a subdivision's numbers are lots and land, not GSF and
        // stalls — the server's counts travel verbatim; nothing is re-measured.
        const subMetrics = {
          totalBuiltSF: 0, siteCoveragePct: 0, achievedFAR: 0, parkingRatio: 0,
          openSpacePct: subSummary.pctOpen ?? 0,
          totalUnits: subSummary.lots,
          unitMixSummary:
            `${subSummary.lots} lots` +
            (subSummary.lotWidthFt != null && subSummary.lotDepthFt != null ? ` · ${subSummary.lotWidthFt}×${subSummary.lotDepthFt} ft` : ''),
          zoningCompliant: (subSummary.buildableDepthFt ?? 0) > 0,
          violations: [] as string[],
          warnings: subSummary.flags,
          optimizationStatus: sub.generator_version ?? 'subdivision_v1',
        } as NonNullable<typeof metrics>;
        commitNeighborhoodBasis();
        setPlanOutput([...base, ...drawn], subMetrics);
        setSubdivisionSummary(subSummary);
        setViolations([]);
        setPlanLineage({
          solvedBy: 'server',
          contextId: null,
          generatorVersion: sub.generator_version ?? 'subdivision_v1',
          flags: subSummary.flags,
          buildings: 0,
          floors: null,
          footprintSqft: null,
          // The generator reads the district standards straight from the
          // ordinance resolver (fn_resolve_design_context), not the compiled
          // planner brief — say so instead of "not verified".
          standardsDirect: true,
        });
        setPlanStale(false);
        setServerPlanError(null);
        setPlanBasis(subSummary.basis || subdivisionSummaryLine(subSummary));
        setLotFitSummary(subdivisionSummaryLine(subSummary));
        return;
        }
        }
      }
      setSubdivisionSummary(null);
      const resp = await generateSfSitePlan(contextOgcFid);
      if (!current()) return;
      if (!resp) {
        setLotFitSummary('Lot generator unavailable — backend RPC not reachable.');
        return;
      }
      const { elements: generated, summary } = sfPlanToElements(resp);
      if (generated.length === 0) {
        setLotFitSummary('Generator returned no drawable lots for this parcel.');
        return;
      }
      if (!gateNonGesturePlan(generated, 'Lot plan')) return;
      // Additive per the brief — but idempotent: a re-generate REPLACES the
      // previous lot fit (matching id prefixes) instead of stacking a second
      // subdivision on top of the first.
      // A generated plan replaces the generated plan — of EITHER family.
      // (SF pads once stacked on top of MF bars: Elements 43.)
      const base = elements.filter(el => !isSfPlanElement(el) && !isMfPlanElement(el));
      // The legacy generator's answer is provisional: it ran because the
      // by-right generator was unreachable, and no code test ran on its lots.
      // Its metrics say lots, not GSF, and never "compliant" (the scope's P0.3).
      const legacyMetrics = {
        totalBuiltSF: 0, siteCoveragePct: 0, achievedFAR: 0, parkingRatio: 0, openSpacePct: 0,
        totalUnits: summary.lots,
        unitMixSummary: `${summary.lots} lots · legacy lot generator · provisional`,
        zoningCompliant: false,
        violations: [] as string[],
        warnings: summary.flags,
        optimizationStatus: 'legacy_lot_fit_provisional',
      } as NonNullable<typeof metrics>;
      planModeRef.current = 'sf';
      commitNeighborhoodBasis();
      setPlanOutput([...base, ...generated], legacyMetrics);
      setPlanBasis(`Legacy lot generator · ${summary.lots} lots · provisional: drawn while the by-right generator was unreachable, no code tests ran`);
      const flagsNote = summary.flags.length > 0 ? ` · ⚠ ${summary.flags.join(', ')}` : '';
      setLotFitSummary(
        `${summary.lots} lots · lot target ${summary.targetLotSqft?.toLocaleString() ?? '—'} SF, ` +
        `footprint ${summary.targetFootprintSqft?.toLocaleString() ?? '—'} SF ` +
        `(${summary.targetSource ?? 'n/a'}) · confidence ${summary.confidence ?? 'n/a'}${flagsNote}`
      );
    } finally {
      setIsGeneratingLots(false);
    }
  }, [contextOgcFid, elements, setPlanOutput, commitNeighborhoodBasis, gateNonGesturePlan, parcel.zoning, renderSfV1Answer, runCompetition, planRequests]);

  /** Scheme switch on the neighbourhood panel: re-draws with the scheme's
   *  parameters (district lots / SP 25-ft townhomes / SP + amenity 10%). */
  const handleSubdivisionScheme = useCallback((scheme: SubdivisionScheme) => {
    setSubdivisionScheme(scheme);
    subdivisionParamsRef.current = schemeParams(scheme);
    handleGenerateLots().catch(() => undefined);
  }, [handleGenerateLots]);

  /** The override control on the by-right panel (2026-10-27): a lot module or
   *  the floodway-only fill scenario re-runs fn_sf_v1_plan, and the answer
   *  comes back labelled an override. An empty option set is by right again. */
  const handleSfV1Override = useCallback((opt: SfV1Options): Promise<unknown> => {
    sfV1OverrideRef.current = opt;
    deepOfferRef.current = null;
    setSfV1Override(opt);
    const run = handleGenerateLots();
    run.catch(() => undefined);
    return run;
  }, [handleGenerateLots]);

  /** Setbacks for fitting a house on a lot: the zoning brief's, as on the
   *  sheet and envelope (RS5 → 20/5/20). A lot's own engine setbacks win. */
  const homeSetbacks = useMemo(() => {
    const hc = plannerCtx?.solver_brief?.hard_constraints;
    return {
      front: rpcMetrics?.setbacks?.front ?? hc?.front_setback_ft ?? 20,
      side: rpcMetrics?.setbacks?.side ?? hc?.side_setback_ft ?? 5,
      rear: rpcMetrics?.setbacks?.rear ?? hc?.rear_setback_ft ?? 20,
    };
  }, [rpcMetrics, plannerCtx]);
  homeSetbacksRef.current = homeSetbacks;
  sfSnapshotRef.current = sfV1Summary || thV3Summary ? {
    elements, metrics, summary: sfV1Summary, th: thV3Summary, impBase: sfImperviousBaseSf,
    override: sfV1OverrideRef.current, thOptions: thParamsRef.current, shown: sfV1Shown, assignments: homeAssignmentsRef.current.list,
    basis: planBasis, lineage: planLineage,
  } : null;

  type HomeEdit = { houseId: string; designId: string; kind: 'stock' | 'concept'; lock: boolean; intent?: 'verified' | 'study' };
  /** A placement transaction is one revision and one undo step, including its assignment locks. */
  const commitHomeStep = useCallback((next: Element[], edits: HomeEdit[], message: string) => {
    const assignmentsBefore = homeAssignmentsRef.current.parcel === parcelIdStr
      ? homeAssignmentsRef.current.list : assignmentsFromElements(elements);
    const stamped = edits.reduce((all, edit) => stampHomeAssignment(all, edit.houseId, elements, edit.lock, edit.intent), next);
    let list = assignmentsBefore;
    for (const edit of edits) {
      const a = assignmentFor(edit.houseId, stamped, edit.designId, edit.kind);
      if (!a) continue;
      list = [...list.filter(x => !sameLot(x, a)), a];
    }
    planCommittedRef.current = true;
    homeAssignmentsRef.current = { parcel: parcelIdStr, list };
    setHomeCarry(null);
    setHomeAssignmentError(null);
    setHomeHistory(h => ({
      past: [...(h && h.current === elements ? h.past : []), { elements, assignments: assignmentsBefore, message }],
      future: [], current: stamped, message,
    }));
    setPlanOutput(stamped, metrics);
  }, [parcelIdStr, elements, metrics, setPlanOutput]);

  /** Undo or redo one home change; only while the plan on the sheet is the one the history drew. */
  const stepHomeHistory = useCallback((dir: 'undo' | 'redo') => {
    if (!homeHistory || homeHistory.current !== elements) return;
    const { past, future } = homeHistory;
    const from = dir === 'undo' ? past : future;
    const to = from[from.length - 1];
    if (!to) return;
    const here: HomeStep = { elements: homeHistory.current, assignments: homeAssignmentsRef.current.list, message: to.message };
    homeAssignmentsRef.current = { parcel: parcelIdStr, list: to.assignments };
    setPlanOutput(to.elements, metrics);
    setHomeAssignmentError(null);
    setHomeHistory(dir === 'undo'
      ? { past: past.slice(0, -1), future: [...future, here], current: to.elements, message: `Undid: ${to.message}` }
      : { past: [...past, here], future: future.slice(0, -1), current: to.elements, message: to.message });
  }, [homeHistory, elements, metrics, parcelIdStr, setPlanOutput]);

  const refuseHomeEdit = useCallback((reason: string) => {
    setHomeAssignmentError(`Homes not changed. ${reason}`);
    return false;
  }, []);

  const handleUnlockHome = useCallback((houseId: string) => {
    if (homeLockConflict || isGeneratingLots || elementsRef.current !== elements) return refuseHomeEdit('Let the current plan finish before unlocking this home.');
    const house = elements.find(e => e.id === houseId);
    if (!house || house.properties.housingAssignmentLocked !== true) return false;
    const designId = house.properties.housingDesignId;
    if (typeof designId !== 'string') return refuseHomeEdit('This locked home has no recorded design to unlock.');
    const intent = house.properties.housingAssignmentIntent;
    const kind = HOME_DESIGNS.some(d => d.id === designId) ? 'concept' : 'stock';
    commitHomeStep(elements, [{ houseId, designId, kind, lock: false,
      ...(intent === 'verified' || intent === 'study' ? { intent } : {}) }],
      `Unlocked ${parentLotOf(house, elements)?.name ?? house.name}: its home is chosen, no longer locked.`);
    return true;
  }, [homeLockConflict, isGeneratingLots, elements, refuseHomeEdit, commitHomeStep]);

  /** Nothing is published until every lot rechecks on the same staged drawing. */
  const handleHousingDesignMany = useCallback((designId: string, houseIds: string[], lock = false) => {
    if (homeLockConflict || isGeneratingLots || elementsRef.current !== elements) return refuseHomeEdit('Let the current plan finish, then check these lots again.');
    if (!allowStockPlacement()) return refuseHomeEdit('This publisher plan is a listing reference, not a verified placement model.');
    const unique = [...new Set(houseIds)];
    if (!unique.length) return refuseHomeEdit('Choose at least one house lot.');
    if (elements.some(e => unique.includes(e.id) && e.properties.housingAssignmentLocked === true))
      return refuseHomeEdit('Unlock the selected home before replacing it.');
    // Do not write per-lot preferences into session state before all checks pass.
    const res = applyStockDesignToHouses({ designId, houseIds: unique, elements, setbacks: homeSetbacks });
    if (res.refused.length || !res.design) return refuseHomeEdit(res.refused.map(r => r.reason).join('; ') || 'No lot took this plan.');
    const lots = res.applied.map(a => a.lotLabel);
    commitHomeStep(res.elements, res.applied.map(a => ({ houseId: a.houseId, designId, kind: 'stock', lock })),
      `${res.design.name} chosen for ${lots.length === 1 ? lots[0] : `${lots.length} lots`}${lock ? ' and locked' : ''}. Other lots are unchanged.`);
    return true;
  }, [homeLockConflict, isGeneratingLots, elements, homeSetbacks, refuseHomeEdit, commitHomeStep, allowStockPlacement]);

  const handleConceptAssignments = useCallback((requests: ConceptRequest[], lock = false, intent: 'verified' | 'study' = 'verified') => {
    if (homeLockConflict || isGeneratingLots || elementsRef.current !== elements) return refuseHomeEdit('Let the current plan finish, then check these lots again.');
    if (requests.some(r => isRetiredHomeDesign(r.designId))) return refuseHomeEdit('That concept is retired. Choose another design.');
    const targetIds = requests.map(r => r.houseId);
    if (elements.some(e => targetIds.includes(e.id) && e.properties.housingAssignmentLocked === true))
      return refuseHomeEdit('Unlock the selected home before replacing it.');
    const boundary = homeStudioBoundaryRef.current;
    const height = plannerCtxRef.current?.solver_brief.hard_constraints.max_height_ft;
    const res = commitConceptBatch(requests, elements, boundary, height, ({ houseId, designId, revision }, staged) =>
      validateHomePlacement(designId, houseId, staged, boundary, height, intent, revision));
    if (!res.ok) return refuseHomeEdit(res.reason);
    setHouseStudy(null);
    const lot = elements.find(e => e.id === targetIds[0]);
    const label = new Set(res.names).size > 1 ? `${new Set(res.names).size} designs` : res.names[0];
    commitHomeStep(res.elements, requests.map(r => ({ houseId: r.houseId, designId: r.designId, kind: 'concept', lock, intent })),
      `${label} chosen for ${targetIds.length === 1 ? (lot && parentLotOf(lot, elements)?.name || lot?.name || 'the lot') : `${targetIds.length} lots`}${lock ? ' and locked' : ''}. Other lots are unchanged.`);
    return true;
  }, [homeLockConflict, isGeneratingLots, elements, refuseHomeEdit, commitHomeStep, validateHomePlacement]);
  const handleConceptApplyMany = (designId: string, houseIds: string[], lock?: boolean, intent?: 'verified' | 'study', revision?: string) =>
    handleConceptAssignments([...new Set(houseIds)].map(houseId => ({ designId, houseId, ...(revision ? { revision } : {}) })), lock, intent);

  /** SF-8: fill lots from a planned mix; skip lots that fail rather than rolling back the batch.
   *  Only the eight Fill fallback cottages may be committed when retired-from-browse; other
   *  retired concepts stay refused (max-units still fills empties via those fallbacks). */
  const handleFillAllLots = useCallback((requests: ConceptRequest[]) => {
    if (homeLockConflict || isGeneratingLots || elementsRef.current !== elements) return refuseHomeEdit('Let the current plan finish, then fill again.');
    if (!requests.length) return refuseHomeEdit('No lots to fill.');
    if (requests.some(r => fillRefusesDesignId(r.designId)))
      return refuseHomeEdit('That concept is retired. Choose another design.');
    const targetIds = requests.map(r => r.houseId);
    if (elements.some(e => targetIds.includes(e.id) && e.properties.housingAssignmentLocked === true))
      return refuseHomeEdit('Unlock the selected home before replacing it.');
    const boundary = homeStudioBoundaryRef.current;
    const height = plannerCtxRef.current?.solver_brief.hard_constraints.max_height_ft;
    const res = commitConceptsWhereTheyFit(requests, elements, boundary, height, ({ houseId, designId }, staged) =>
      validateHomePlacement(designId, houseId, staged, boundary, height, 'study'));
    if (!res.applied.length) return refuseHomeEdit(res.skipped.map(x => x.reason).join('; ') || 'No home cleared the checks.');
    setHouseStudy(null);
    const kept = res.skipped.length
      ? ` ${res.skipped.length} lot${res.skipped.length === 1 ? '' : 's'} kept ${res.skipped.length === 1 ? 'its pad' : 'their pads'}.`
      : '';
    commitHomeStep(
      res.elements,
      res.applied.map(r => ({ houseId: r.houseId, designId: r.designId, kind: 'concept' as const, lock: false, intent: 'study' as const })),
      `Filled ${res.applied.length} of ${requests.length} lots from the mix.${kept}`,
    );
    return true;
  }, [homeLockConflict, isGeneratingLots, elements, refuseHomeEdit, commitHomeStep, validateHomePlacement]);

  /** "View this plan" on a row of the pattern competition: `best` and
   *  `structured` arrive whole with the competition; the default is the plan
   *  already drawn; any other row is drawn on request (opt.pattern — still by
   *  right, the engine's own standards). The override the user set carries. */
  const handleViewSfV1Candidate = useCallback(async (requested: string) => {
    if (contextOgcFid == null) return;
    setSfV1AutoBest(null);
    const opt = withoutPattern(sfV1OverrideRef.current);
    const raw = sfV1CandidatesRef.current;
    let resp: SfV1Response | null = null;
    if (requested === 'loop' && sfV1DefaultRespRef.current) resp = sfV1DefaultRespRef.current;
    else if (raw?.best && bestRequestedOf(raw) === requested) resp = raw.best;
    else if (raw?.structured && requested === 'neighborhood') resp = raw.structured;
    setIsGeneratingLots(true);
    const ticket = planRequests.begin(contextOgcFid);
    try {
      // the competition's own option set for the grammar (the drive carries its section)
      if (!resp) resp = await fetchSfV1Plan(contextOgcFid, candidateOpt(requested, opt));
      // answered after a newer choice, or for a parcel no longer open: the sheet is left as it is
      if (!planRequests.isCurrent(ticket, contextOgcFid)) return;
      if (!resp) {
        setViolations(v => [...v, {
          code: 'sfv1-candidate',
          message: `Could not draw that plan: the by-right service did not respond. The plan on the sheet is unchanged.`,
          severity: 'warning',
        }]);
        return;
      }
      planModeRef.current = 'sf';
      await renderSfV1Answer(resp, opt, requested, () => planRequests.isCurrent(ticket, contextOgcFid));
    } finally {
      setIsGeneratingLots(false);
    }
  }, [contextOgcFid, renderSfV1Answer, planRequests]);

  /** Run (or re-run) the competition for the options on the panel. */
  const handleRunCompetition = useCallback(() => {
    if (contextOgcFid == null) return;
    runCompetition(contextOgcFid, withoutPattern(sfV1OverrideRef.current));
  }, [contextOgcFid, runCompetition]);

  /**
   * The townhome engine's plan on the sheet (th_v3): the neighborhood layout
   * on multifamily land when its best plan is the townhome candidate. The
   * candidate itself carries metrics only; this is its full_plan_call. False
   * when nothing was drawn: the reason goes to the layout panel and the plan
   * on the sheet stays.
   */
  const thAiAskedRef = useRef<Set<number>>(new Set());
  const thAiPickedRef = useRef<Set<number>>(new Set());
  const renderThV3PlanRef = useRef<(() => Promise<boolean>) | null>(null);
  const renderThV3Plan = useCallback(async (): Promise<boolean> => {
    if (contextOgcFid == null) return false;
    const callParcel = parcelIdRef.current;
    const ticket = planRequests.begin(contextOgcFid);
    const r = await fetchThV3Plan(contextOgcFid, 12000, thParamsRef.current);
    // answered after a newer choice, or for a parcel no longer open: the sheet is left as it is
    if (!planRequests.isCurrent(ticket, contextOgcFid)) return false;
    if (r.error || !r.data) {
      setThV3Error(r.error ?? 'the townhome engine did not answer');
      return false;
    }
    const { elements: drawn, summary } = thV3ToElements(r.data);
    setSfEngineFeedback({ fid: contextOgcFid, line: engineFeedbackLine(r.data.feedback) });
    if (summary.status !== 'done' || summary.homes === 0 || drawn.length === 0) {
      setThV3Error(summary.status === 'searching' ? 'its search has not finished yet — try again' : summary.reason ?? 'it placed no homes');
      return false;
    }
    if (!gateNonGesturePlan(drawn, 'Townhome plan')) {
      setThV3Error('its drawing failed the overlap check');
      return false;
    }
    const base = elementsRef.current.filter(el => !isSfPlanElement(el) && !isMfPlanElement(el));
    planModeRef.current = 'sf';
    const fresh = [...base, ...drawn];
    const remembered = homeAssignmentsRef.current;
    const height = plannerCtxRef.current?.solver_brief.hard_constraints.max_height_ft;
    const carried = remembered.parcel === callParcel && remembered.list.length
      ? carryAssignments(remembered.list, fresh, homeSetbacksRef.current, height, homeStudioBoundaryRef.current, 'attached', allowStockPlacement, (a, id, staged) =>
          validateHomePlacement(a.designId, id, staged, homeStudioBoundaryRef.current, height, a.intent ?? 'study')) : null;
    if (carried) {
      homeAssignmentsRef.current = { parcel: callParcel, list: carried.next };
      setHomeCarry({ kept: carried.kept.length, lost: carried.lost });
      const lost = carried.lost.filter(l => l.locked);
      const before = sfSnapshotRef.current;
      setHomeLockConflict(before && lost.length ? { before, lost } : null);
    }
    commitNeighborhoodBasis();
    const next = carried?.elements ?? fresh;
    // Preserve the original browser-draft key for generated rows, which used only the home count.
    sheetOrigins.current.set(next, { schedule: { units: summary.homes } });
    setPlanOutput(next, townhomeMetrics(summary, townhomeParking(next, summary, null)));
    engineElementsRef.current = next;
    setThV3Error(null);
    setThV3Summary(summary);
    setSfV1Summary(null);
    setSfV1HoleOverlap(null);
    setBfeContour(null);
    setSubdivisionSummary(null);
    setViolations([]);
    setPlanLineage({
      solvedBy: 'server',
      contextId: null,
      generatorVersion: summary.generatorVersion,
      flags: summary.requiredFails,
      buildings: summary.homes,
      floors: null,
      footprintSqft: null,
      // the engine reads the attached-home standards itself (fn_attached_home_rules)
      standardsDirect: true,
    });
    setPlanStale(false);
    setServerPlanError(null);
    const TH_AI_NOTE = ' · layout from the design model (the engine ranked it above its rule search)';
    const fid = contextOgcFid;
    setPlanBasis(summary.basisLine + (thAiPickedRef.current.has(fid) ? TH_AI_NOTE : ''));
    sfV1ShownRef.current = 'townhome';
    setSfV1Shown('townhome');
    // Owner 2026-11-27: townhome layouts also come from the generative model. Once per parcel per session the model's
    // proposals are run through the townhome engine in the background (fn_th_ai_design); the engine's own ranking
    // decides. A new model pick redraws the plan; one already on file only labels it.
    if (!thAiAskedRef.current.has(fid)) {
      thAiAskedRef.current.add(fid);
      void engineLong<{ picked?: string; cached?: boolean }>('fn_th_ai_design', { p_ogc_fid: fid }).then(res => {
        if (res.data?.picked !== 'model') return;
        thAiPickedRef.current.add(fid);
        if (!planRequests.isCurrent(ticket, fid) || sfV1ShownRef.current !== 'townhome') return;
        if (res.data.cached) { setPlanBasis(summary.basisLine + TH_AI_NOTE); return; }
        if (ownsPlan(planCommittedRef.current, engineElementsRef.current, elementsRef.current)) return;
        forgetThV3Plan(fid);
        void renderThV3PlanRef.current?.();
      });
    }
    return true;
  }, [contextOgcFid, gateNonGesturePlan, setPlanOutput, commitNeighborhoodBasis, planRequests, allowStockPlacement, validateHomePlacement, sheetOrigins]);
  renderThV3PlanRef.current = renderThV3Plan;

  /** One neighborhood plan of the competition on the sheet: the townhome
   *  engine's, or a street pattern's house lots (still by right). */
  const drawNeighborhood = useCallback(async (requested: string): Promise<boolean> => {
    if (requested === 'townhome') {
      setIsGeneratingLots(true);
      try {
        return await renderThV3Plan();
      } finally {
        setIsGeneratingLots(false);
      }
    }
    setThV3Summary(null);
    await handleViewSfV1Candidate(requested);
    return true;
  }, [renderThV3Plan, handleViewSfV1Candidate]);

  /**
   * The competition on multifamily land, after the multifamily plan is on the
   * sheet (never in front of it). When it settles, the neighborhood goes on
   * the sheet by itself only if it places more homes, the engine calls it
   * buildable, the sheet can draw it, and the user has not picked a layout.
   */
  const runLayoutCompetition = useCallback((fid: number) => {
    const seq = ++competitionSeqRef.current;
    layoutCompetitionRanRef.current = true;
    sfV1CandidatesRef.current = null;
    setSfV1Competition({ state: 'loading', data: null, error: null });
    // Engine g13: the townhome search gets ~8 s inside the competition (its own
    // default is 15 s), so the whole competition stays under the anon role's 20 s cold.
    void fetchSfV1Candidates(fid, { th_budget_ms: RM_COMPETITION_TH_BUDGET_MS }).then(r => {
      if (seq !== competitionSeqRef.current) return;
      if (r.error || !r.data) {
        setSfV1Competition({ state: 'error', data: null, error: competitionErrorText(r.error ?? 'the engine returned nothing') });
        return;
      }
      sfV1CandidatesRef.current = r.data;
      const comp = summarizeCandidates(r.data);
      setSfV1Competition({ state: 'done', data: comp, error: null });
      // 0 Todd Preis Dr (2026-11-09): the competition skipped because the flood
      // hazard area leaves no buildable piece, while the multifamily engine,
      // which does not hold it out yet, drew 94 apartments on it. The hold goes
      // on the sheet beside that plan so the sheet shows what the plan stands in.
      if (comp.status === 'skipped' && isFloodSkip(comp.reason)) {
        void fetchSfV1Site(fid, null).then(site => {
          if (seq !== competitionSeqRef.current || !site?.holdWkt) return;
          const { elements: context } = sfV1ToElements(
            { status: 'skipped', reason: comp.reason, ogc_fid: fid } as SfV1Response,
            { holdWkt: site.holdWkt, nobuildWkt: site.nobuildWkt ?? null },
          );
          const holds = context.filter(e => e.type === 'greenspace');
          if (holds.length === 0) return;
          setSfV1Site(site);
          setPlanOutput([...elementsRef.current.filter(e => !e.id.startsWith('sfv1-hold-')), ...holds], metricsRef.current);
        }).catch(() => undefined);
      }
      const mf = mfLayoutHomesRef.current;
      const choice = chooseLayout({ multifamilyHomes: mf?.homes ?? null, multifamilyProduct: mf?.product ?? 'apartments', multifamilyFailed: mf?.failed ?? true, competition: comp });
      const neighborhoodOnSheet = elementsRef.current.some(e => isSfPlanElement(e));
      if (choice.defaultKind === 'neighborhood' && choice.neighborhood && !layoutUserChoseRef.current && !neighborhoodOnSheet) {
        setLayoutAuto(true);
        // the newest draw (the sheet it lands on has moved on since the ask)
        void drawNeighborhoodRef.current?.(choice.neighborhood.requested);
      }
    });
  }, []);
  drawNeighborhoodRef.current = drawNeighborhood;
  runLayoutCompetitionRef.current = runLayoutCompetition;

  /**
   * The layout switch. The neighborhood draws the competition's best plan
   * (the rows below it draw the others); multifamily re-draws the massing
   * plan from its own seed and pins (deterministic, not persisted again).
   * Either is the user's choice from here on: nothing switches by itself.
   */
  const handleLayoutChoose = useCallback((kind: LayoutKind) => {
    layoutUserChoseRef.current = true;
    setLayoutAuto(false);
    const onSheet = elementsRef.current.some(e => isMfPlanElement(e)) ? 'multifamily'
      : elementsRef.current.some(e => isSfPlanElement(e)) ? 'neighborhood' : null;
    if (kind === onSheet) return;
    if (kind === 'neighborhood') {
      const nb = layoutChoiceRef.current?.neighborhood;
      if (!nb || !nb.drawable) return;
      void drawNeighborhood(nb.requested);
      return;
    }
    if (generationBlockedRef.current) return;
    setIsGenerating(true);
    runServerMfPlan({ seed: mfSeedRef.current, pins: mfPinsRef.current, persist: false, reuseLayout: true, product: mfLayoutHomesRef.current?.product ?? productRef.current })
      .then(ok => {
        if (!ok && !generationBlockedRef.current && !compileBlockedRef.current) {
          setServerPlanError(serverFailCauseRef.current ?? 'The massing service did not respond.');
        }
      })
      .catch(() => undefined)
      .finally(() => setIsGenerating(false));
  }, [drawNeighborhood, runServerMfPlan]);

  /** The product the rail shows is the one on the sheet (audit 11-26, 1530 9th Ave N: the
   *  townhome alternative was drawn and the rail still read "Apartments"). Choosing apartments
   *  while the townhome layout is on the sheet goes back to the apartment layout. */
  const handleProductRail = useCallback((next: 'apartments' | 'townhomes') => {
    const townhomeLayoutOnSheet = elementsRef.current.some(e => e.id.startsWith('thv3-home-'));
    if (townhomeLayoutOnSheet) {
      if (next === 'apartments') {
        if (productRef.current !== 'apartments') handleProductChange('apartments');
        else handleLayoutChoose('multifamily');
      }
      return;
    }
    handleProductChange(next);
  }, [handleProductChange, handleLayoutChoose]);

  /** A row of the neighborhood plans: the user's pick of layout and plan. */
  const handleViewNeighborhood = useCallback((requested: string) => {
    layoutUserChoseRef.current = true;
    setLayoutAuto(false);
    void drawNeighborhood(requested);
  }, [drawNeighborhood]);

  /**
   * Order-6 item 1: the RefusalCard's pre-verified typology switch. Where MF
   * refuses but the server says a house fits (`suggested_typology`), one tap
   * draws the single-family seed — house + driveway, engine EPSG:2274 truth
   * through the same family mapper as the MF seed. A refused seed shows its
   * verdict; a dead spinner is never the answer.
   */
  const handleDrawSfSeed = useCallback(async () => {
    if (contextOgcFid == null) return;
    setIsGenerating(true);
    try {
      const seed = await fetchSfSeed(contextOgcFid);
      if (!seed || seed.error || !seed.buildings?.length) {
        const why = seed?.error === 'sf_unbuildable'
          ? `the single-family check refused — ${(seed.buildability as { reason?: string } | null)?.reason ?? 'unbuildable'}`
          : 'the seed service did not respond';
        setSfSeedError(`${why}.`);
        setViolations(v => [...v, {
          code: 'sf-seed',
          message: `Could not draw the house: ${why}.`,
          severity: 'warning',
        }]);
        return;
      }
      const mapped = seedFamilyPlanToElements(seed, {
        idPrefix: 'sfseed',
        house: true,
        parcelRing: parcelRingInCanvasMeters(parcel.geometry as Polygon | MultiPolygon | undefined),
        frontageLines: frontageLinesInPlanFrame(frontageRef.current),
      });
      if (mapped.elements.length === 0) {
        // 1023 Wellmoor Ct (2026-11-03), 1083 B Lakewalk Dr (2026-11-04): the
        // seed answered "1 house" with no house geometry and no size — a click
        // that drew nothing must say so, in the panel where it was clicked.
        setSfSeedError('it returned a house with no footprint for this parcel.');
        setViolations(v => [...v, {
          code: 'sf-seed',
          message: 'Could not draw the house: the single-family seed returned a house with no footprint for this parcel.',
          severity: 'warning',
        }]);
        return;
      }
      if (!gateNonGesturePlan(mapped.elements, 'SF seed')) return;
      setSfSeedError(null);
      planModeRef.current = 'sf';
      const base = elements.filter(el => !isMfPlanElement(el) && !isSfPlanElement(el));
      // The house after a landlocked or flood skip stands on an assumption the
      // sheet has not verified: Conditional on the badge, the basis line and
      // the handoff (1289 Currey Rd, 2026-11-09: "Code compliant" on a house
      // that assumes an easement across a neighbour).
      const skipReason = sfV1Summary?.status === 'skipped' ? (sfV1Summary.reason ?? '') : '';
      const conditional = /landlocked/i.test(skipReason)
        ? 'assumes an access easement across a neighbour (no mapped street contact)'
        : /flood/i.test(skipReason)
          ? 'stands in the flood hazard area: fill to the base flood elevation and a floodplain permit'
          : null;
      const houseMetrics = mapped.metrics
        ? ({ ...mapped.metrics, conditional } as NonNullable<typeof metrics>)
        : metrics
          ? ({ ...metrics, conditional } as NonNullable<typeof metrics>)
          : metrics;
      commitNeighborhoodBasis();
      setPlanOutput([...base, ...mapped.elements], houseMetrics);
      setViolations([]);
      setPlanLineage({
        solvedBy: 'server',
        contextId: null,
        generatorVersion: seed.generator_version ?? 'sf_seed_v1',
        flags: mapped.flags,
        buildings: seed.buildings.length,
        floors: typeof seed.metrics?.stories === 'number' ? seed.metrics.stories
          : typeof (seed.metrics as { floors?: unknown } | undefined)?.floors === 'number' ? (seed.metrics as { floors: number }).floors : null,
        footprintSqft: seed.buildings.reduce(
          (s, b) => s + (typeof b.footprint_sqft === 'number' ? b.footprint_sqft : 0), 0
        ) || null,
      });
      setPlanStale(false);
      setServerPlanError(null);
      setPlanBasis(`${mapped.basis ?? 'Single-family seed — house + driveway'}${conditional ? ` · conditional: ${conditional}` : ''}`);
      void recordPlannerFeedback(plannerCtxRef.current?.context_id, 'parameter_changed', null, { action: 'sf_seed_drawn' });
    } finally {
      setIsGenerating(false);
    }
  }, [contextOgcFid, elements, metrics, setPlanOutput, commitNeighborhoodBasis, gateNonGesturePlan, sfV1Summary]);
  drawSfSeedRef.current = handleDrawSfSeed;

  const handleAddBuilding = useCallback(async () => {
    if (!envelopeMeters) {
      setViolations([{
        code: 'envelope',
        message: 'Buildable envelope not available. Please wait for envelope to load.',
        severity: 'error'
      }]);
      return;
    }
    // Server plans: a manual add is an edit — pin a new bar at a legal open
    // slot and regenerate. The generator keeps pins verbatim and re-flows
    // drives/parking/courts around them.
    if (planModeRef.current === 'mf-server') {
      const avoid = elements
        .filter(el => el.type === 'building')
        .map(el => el.geometry as Polygon);
      const slot = placeBarsAlongEdges(envelopeMeters, {
        widthM: feetToMeters(100),
        depthM: feetToMeters(60),
        count: 1,
        avoidFootprints: avoid,
      })[0];
      if (!slot) {
        setViolations([{
          code: 'plan-mode',
          message: 'No open slot for another building — move or delete a bar first, or Generate a new variation.',
          severity: 'warning'
        }]);
        return;
      }
      const newPin: MfPin = {
        geom: feature3857To4326(buildBuildingFootprint(slot)),
        floors: 3,
      };
      pendingMfRegenRef.current = {
        pins: [...mfPinsRef.current, newPin],
        final: true,
        dropPinIndex: null,
      };
      void recordPlannerFeedback(plannerCtxRef.current?.context_id, 'building_moved', activeCandidateId, {
        action: 'building_added',
      });
      pumpMfRegen();
      return;
    }

    // If solver not ready, initialize it first
    if (!solverReady) {
      try {
        const parkingSpec = {
          stallW: feetToMeters(config.designParameters.parking.stallWidthFt),
          stallD: feetToMeters(config.designParameters.parking.stallDepthFt),
          aisleW: feetToMeters(config.designParameters.parking.aisleWidthFt),
          anglesDeg: [0, 60, 90] as number[]
        };
        const init = await workerManager.initSite(
          envelopeMeters, config.zoning, undefined, parkingSpec, undefined,
          plannerCtxRef.current ? briefToWorkerBrief(plannerCtxRef.current, frontageRef.current, massingRef.current) : undefined
        );
        setPlanOutput(init.elements || [], init.metrics || null);
        trackBuildings(init.buildings);
        setViolations(init.violations || []);
        setSolverReady(true);
      } catch (error) {
        console.error('Failed to initialize solver:', error);
        setViolations([{
          code: 'worker',
          message: `Failed to initialize solver: ${String(error)}`,
          severity: 'error'
        }]);
        setSolverReady(false);
        return;
      }
    }
    
    // Default dimensions in meters (convert from design defaults in feet)
    const defaultWidthM = feetToMeters(100);
    const defaultDepthM = feetToMeters(50);
    const defaultFloors = 3;

    // Place the new building at a LEGAL spot: flush along an open envelope
    // edge, avoiding existing buildings. The old envelope-centroid anchor sat
    // near/over the boundary on irregular parcels — and since user-added
    // buildings are pinned, the engine faithfully kept the bad spot.
    const existingFootprints = currentBuildingsRef.current.map(b => buildBuildingFootprint(b));
    const slot = placeBarsAlongEdges(envelopeMeters, {
      widthM: defaultWidthM,
      depthM: defaultDepthM,
      count: 1,
      avoidFootprints: existingFootprints,
    })[0];
    const centroid = calculatePolygonCentroid(envelopeMeters.coordinates[0]);
    const anchor = slot ? slot.anchor : { x: centroid[0], y: centroid[1] };
    const rotationRad = slot ? slot.rotationRad : 0;

    // Find next available building ID
    const existingIds = elements.filter(e => e.type === 'building').map(e => e.id);
    let buildingNum = 1;
    while (existingIds.includes(`building-${buildingNum}`)) {
      buildingNum++;
    }
    const newId = `building-${buildingNum}`;

    // handleBuildingUpdate now passes values directly to worker (already in meters)
    handleBuildingUpdate({
      id: newId,
      anchor,
      rotationRad,
      widthFt: defaultWidthM,   // actually meters — Shell field name is legacy
      depthFt: defaultDepthM,   // actually meters — Shell field name is legacy
      floors: defaultFloors
    }, { final: true });
  }, [envelopeMeters, elements, handleBuildingUpdate, solverReady, config, setPlanOutput, pumpMfRegen, activeCandidateId]);

  // Reset auto-generation flag when parcel changes
  useEffect(() => {
    const currentId = parcel.ogc_fid ?? parcel.id ?? null;
    if (lastParcelIdRef.current !== currentId) {
      lastParcelIdRef.current = currentId;
      openedLayoutNonceRef.current = null;
      planRequests.invalidate();
      homeAssignmentsRef.current = { parcel: '', list: [] };
      setHomeCarry(null);
      setHomeLockConflict(null);
      setHomeAssignmentError(null);
      closeHomes();
      setPlansWorkspaceOpen(() => {
        const route = parseBuildablePlansState();
        return route.open && (!route.parcelId || route.parcelId === String(currentId));
      });
      hasAutoGeneratedRef.current = false;
      setSolverReady(false);
      planModeRef.current = null;
      mfSeedRef.current = 1;
      mfPinsRef.current = [];
      serverStateRef.current = null;
      pastRef.current = [];
      futureRef.current = [];
      setHistoryVersion(v => v + 1);
      setPlanChange(null);
      setVersionSaved(null);
      setLockCounts({ locked: 0, free: 0 });
      productRef.current = 'apartments';
      setProduct('apartments');
      draftModeRef.current = false;
      setDraftMode(false);
      compileBlockedRef.current = null;
      setCompileBlocked(null);
      serverGeoRetryRef.current = false;
      serverFailCauseRef.current = null;
      setServerPlanError(null);
      setSolveRejected(null);
      setMaxBuildout(null);
      setActiveCandidateId(null);
      if (optionReplayRef.current) { optionReplayRef.current = null; mfRegenInFlightRef.current = false; setIsGenerating(false); }
      setOptionOpening(null);
      setOptionIssue(null);
      setAutomaticMassing(false);
      candidateListSeq.current += 1;
      setMfCandidates([]);
      setOptionsNeedSignIn(false);
      ctxSettledRef.current = 'pending';
      userPickedUseRef.current = false;
      moneyRunSeq.current += 1;
      setServerMoney(null);
      plannerCtxRef.current = null;
      setPlannerCtx(null);
      setPermittedUses([]);
      generationBlockedRef.current = false;
      setGenerationBlocked(false);
      appliedContextRef.current = null;
      setPlanBasis(null);
      setPlanLineage(null);
      setPlanStale(false);
      lastCompiledUseRef.current = null;
    }
  }, [parcel.ogc_fid, parcel.id, planRequests, closeHomes]);

  // Neighborhood context loads once per parcel (fail-soft, cached).
  useEffect(() => {
    if (contextOgcFid == null) {
      setNeighbors(null);
      return;
    }
    let cancelled = false;
    fetchPlannerNeighbors(contextOgcFid).then(n => {
      if (!cancelled) setNeighbors(n);
    });
    return () => { cancelled = true; };
  }, [contextOgcFid]);

  useEffect(() => {
    const t = taskTimingsRef.current;
    if (plannerLoading) t.compileStarted = performance.now();
    else if (t.compileStarted != null) { t.compileMs = Math.round(performance.now() - t.compileStarted); t.compileStarted = null; setTaskTimingsVersion(v => v + 1); }
  }, [plannerLoading]);
  useEffect(() => {
    const t = taskTimingsRef.current;
    if (isGenerating) t.massingStarted = performance.now();
    else if (t.massingStarted != null) { t.massingMs = Math.round(performance.now() - t.massingStarted); t.massingStarted = null; setTaskTimingsVersion(v => v + 1); }
  }, [isGenerating]);
  useEffect(() => {
    const t = taskTimingsRef.current;
    if (isGeneratingLots) t.lotFitStarted = performance.now();
    else if (t.lotFitStarted != null) { t.lotFitMs = Math.round(performance.now() - t.lotFitStarted); t.lotFitStarted = null; setTaskTimingsVersion(v => v + 1); }
  }, [isGeneratingLots]);

  // Topography loads once per parcel (fail-soft; the first fetch of a parcel
  // makes the database sample the DEM, which can take tens of seconds on a
  // large site — the sheet fills in when it lands).
  useEffect(() => {
    if (contextOgcFid == null) {
      setTopo(null);
      return;
    }
    let cancelled = false;
    let retry: ReturnType<typeof setTimeout> | null = null;
    fetchParcelTopo(contextOgcFid).then(t => {
      if (cancelled) return;
      setTopo(t);
      setTopoAnswered(contextOgcFid);
      // The engine blocks a re-fetch for 90 s after a real USGS failure and
      // retries 3DEP itself; a miss here usually succeeds a minute later
      // (engine handoff, 2026-11-09). One automatic retry, then the note stands.
      if (!t) {
        retry = setTimeout(() => {
          fetchParcelTopo(contextOgcFid).then(t2 => { if (!cancelled && t2) setTopo(t2); });
        }, 95_000);
      }
    });
    return () => { cancelled = true; if (retry) clearTimeout(retry); };
  }, [contextOgcFid]);

  useEffect(() => {
    if (contextOgcFid == null) {
      setBuildability(null);
      return;
    }
    let cancelled = false;
    fetchParcelBuildability(contextOgcFid).then(b => {
      if (!cancelled) setBuildability(b);
    });
    setPlanPattern(null);
    fetchPlanPattern(contextOgcFid).then(pp => {
      if (!cancelled) setPlanPattern(pp);
    });
    // a new parcel starts by right: no override, no competition, no seed verdict carries over
    setSfV1Summary(null);
    setSfV1Override({});
    sfV1OverrideRef.current = {};
    thParamsRef.current = {};
    planCommittedRef.current = false;
    engineElementsRef.current = null;
    deepOfferRef.current = null;
    setBfeContour(null);
    setSfV1Site(null);
    competitionSeqRef.current += 1;
    sfV1CandidatesRef.current = null;
    sfV1DefaultRespRef.current = null;
    setSfV1Competition(null);
    setSfV1Shown('loop');
    sfV1ShownRef.current = 'loop';
    setSfV1AutoBest(null);
    setSfV1HoleOverlap(null);
    setSfSeedError(null);
    // nor a layout choice: the new parcel's multifamily plan and neighborhood are its own
    mfLayoutHomesRef.current = null;
    setMfLayoutHomes(null);
    setLayoutAuto(false);
    layoutUserChoseRef.current = false;
    layoutCompetitionRanRef.current = false;
    setThV3Summary(null);
    setThV3Error(null);
    return () => {
      cancelled = true;
      // A late initial plan can start a new comparison. Retire both the drawing and its search when leaving.
      planRequests.invalidate();
      competitionSeqRef.current += 1;
    };
  }, [contextOgcFid, planRequests]);

  // The plan pattern is not asked for with nobody signed in (the live function answers a visitor 401), so a visitor
  // who signs in on an open parcel gets it then.
  useEffect(() => {
    if (contextOgcFid == null) return undefined;
    let cancelled = false;
    const stop = onSessionChange(signedIn => {
      if (signedIn) fetchPlanPattern(contextOgcFid).then(pp => { if (!cancelled && pp) setPlanPattern(pp); });
    });
    return () => { cancelled = true; stop(); };
  }, [contextOgcFid]);

  useEffect(() => {
    if (contextOgcFid == null) {
      setSeedPlan(null);
      setShowSeed(false);
      return;
    }
    let cancelled = false;
    fetchSeedPlan(contextOgcFid).then(sp => {
      if (!cancelled) setSeedPlan(sp);
    });
    return () => { cancelled = true; };
  }, [contextOgcFid]);

  // Max-buildout envelope for multifamily contexts — the SF-first headline
  // and the KPI utilization stat. Fail-soft; absent for other typologies.
  useEffect(() => {
    const typology = plannerCtx?.context.typology;
    if (contextOgcFid == null || typology !== 'multifamily') {
      setMaxBuildout(null);
      return;
    }
    let cancelled = false;
    fetchMaxBuildout(contextOgcFid, 'multifamily').then(b => {
      if (!cancelled) setMaxBuildout(b);
    });
    return () => { cancelled = true; };
  }, [contextOgcFid, plannerCtx?.context.typology]);

  /** MF branch of the auto-plan: the server site system, full stop.
   *  Order-6 item 5c (Eric-decided): a failed server plan shows an error
   *  card naming its cause + Retry — the worker's improvised corner plan
   *  never stands in for it again. Distinct failures now look distinct. */
  const autoPlanMf = useCallback((ctx: DesignContext | null) => {
    planModeRef.current = 'mf';
    setAutomaticMassing(true);
    setAutoMfDrawing(true);
    void (async () => {
      try {
      const seq = mfRunSeqRef.current + 1;
      // User pins carry through a re-plan (use switch, context refresh) —
      // same parcel, so they remain valid until geometry says otherwise.
      const ok = await runServerMfPlan({ seed: 1, pins: mfPinsRef.current }).catch(e => {
        if (mfRunSeqRef.current !== seq) return null;
        // A throw here is a client bug, not a solver verdict — name it on
        // the card rather than hiding it behind a different plan.
        console.error('[autoPlanMf] server massing path threw:', e);
        serverFailCauseRef.current = `Client error while rendering the server plan: ${String(e).slice(0, 160)}`;
        return false;
      });
      // runServerMfPlan returns true for HANDLED rejections (generation
      // blocked, context-contract error, compile blocked) — those screens
      // already name themselves. false = the card-worthy failures.
      if (ok === null || optionReplayRef.current || (!ok && mfRunSeqRef.current !== seq && !serverFailCauseRef.current)) return;
      setAutomaticMassing(false);
      if (!ok && !generationBlockedRef.current && !compileBlockedRef.current) {
        setServerPlanError(serverFailCauseRef.current ?? 'The massing service did not respond.');
        const failed = { homes: null, product: productRef.current, failed: true };
        mfLayoutHomesRef.current = failed;
        setMfLayoutHomes(failed);
      }
      // The layout choice (the owner, 2026-11-04): on multifamily land the
      // neighborhood plans are drawn next, once per parcel, to weigh against
      // the plan just drawn (or the one that failed).
      const zoningBase = ctx?.zoningBase ?? (typeof parcel.zoning === 'string' ? parcel.zoning : null);
      if (contextOgcFid != null && !generationBlockedRef.current && !compileBlockedRef.current
        && sfV1Route(zoningBase) === 'th' && !layoutCompetitionRanRef.current) {
        runLayoutCompetitionRef.current?.(contextOgcFid);
      }
      } finally { setAutoMfDrawing(false); }
    })();
  }, [runServerMfPlan, contextOgcFid, parcel.zoning]);

  /**
   * HBU-routed auto-plan: the resolved USE/TYPOLOGY decides WHAT gets planned
   * (single/two-family → market-grounded lot fit; multifamily → massing
   * engine). The context's `regime` deliberately does NOT route here — it
   * describes parking structure (surface vs structured), and reading it as
   * "SF vs MF" is how an RM40 parcel once got tiled with house pads.
   */
  const autoPlan = useCallback((ctx: DesignContext | null) => {
    if (openedLayoutNonceRef.current === compileNonce || optionReplayRef.current || hasAutoGeneratedRef.current || !envelopeMeters || !hasValidGeometry) return;
    // Defense in depth: while massing is blocked (no compiled context), no
    // auto-path may lay anything out. Retry / a late settle re-arms.
    if (compileBlockedRef.current) return;
    // USE-BINDING (2026-09-04, 2622 W Heiman console): a single-family
    // context on multifamily land is the boot placeholder still resolving —
    // massing apartments on it only trips the solver's guard (three red
    // "refusing to mass" errors per visit). Plan nothing; the multifamily
    // compile that follows re-arms the auto-plan. A use the user PICKED is
    // honoured: single-family on RM land routes to the lot fit.
    const sfContext = ctx?.typology === 'single_family';
    if (ctx && sfContext && !routesToLotFit(ctx) && !userPickedUseRef.current) return;
    hasAutoGeneratedRef.current = true;
    if (ctx && (routesToLotFit(ctx) || sfContext)) {
      planModeRef.current = 'sf';
      setPlanBasis(
        `Single-family lot fit — ${ctx.zoningBase ?? 'zoning'} as-of-right · lots sized from local comps`
      );
      handleGenerateLots().catch(() => undefined);
    } else {
      autoPlanMf(ctx);
    }
  }, [envelopeMeters, hasValidGeometry, handleGenerateLots, autoPlanMf, compileNonce]);

  /** Compile settle → grounding + routing. generation_allowed=false BLOCKS
   *  generation (a rejection, not a fallback); a later allowed compile
   *  (use switch) re-arms the auto-plan. */
  const handleCompileSettled = useCallback((resp: PlannerContextResponse | null) => {
    const ctx = resp ? plannerContextToDesignContext(resp) : null;
    ctxSettledRef.current = ctx;
    const physical = physicalOnlyBlock(resp);
    // 2026-11-04 (0 Temple Rd, 0 River Landing Way): a PHYSICAL block on an
    // R / RS parcel — the use is by right, the context engine calls the site
    // undevelopable as mapped (the floodplain) — goes to the by-right
    // generator, which judges the site itself: its own flood hold, its own
    // reason, and the fill scenario as an override (River Landing Way: 10 lots).
    // Blocking it left "Generating plan…" and "pick a permitted use" on a lot
    // whose only use is the one selected.
    const physicalByRight = !!physical && sfV1Route(resp?.context?.legal?.zoning_base ?? (typeof parcel.zoning === 'string' ? parcel.zoning : null)) === 'sf_v1';
    setPhysicalBlockReason(physical?.reason ?? null);
    if (resp && !resp.generation_allowed && !physicalByRight) {
      generationBlockedRef.current = true;
      setGenerationBlocked(true);
      hasAutoGeneratedRef.current = true; // suppress auto-plan while blocked
      planModeRef.current = null;
      setPlanBasis(physical
        ? `Generation blocked — the site is not developable as mapped: ${physical.reason} · ${plannerContextSummary(resp)}`
        : `Generation blocked — selected use not permitted as-of-right · ${plannerContextSummary(resp)}`);
      return;
    }
    if (generationBlockedRef.current) {
      // blocked → allowed transition (user picked a permitted use): re-arm
      generationBlockedRef.current = false;
      setGenerationBlocked(false);
      hasAutoGeneratedRef.current = false;
    }
    // ENTERPRISE TRUST GATE: a failed compile (after the client's retry)
    // blocks massing outright — nothing renders on default assumptions.
    // The Retry screen re-compiles; a later success lands below and re-arms.
    if (!resp) {
      // An R / RS parcel's by-right generator reads the district standards
      // itself (standardsDirect): the massing context's failure blocks the
      // massing, not the lot fit (0 W Trinity Ln, the cohort retest: the
      // block curtained a finished zero-lot answer). It runs, under a banner.
      const byRightRoute = sfV1Route(typeof parcel.zoning === 'string' ? parcel.zoning : null) === 'sf_v1';
      markCompileBlocked(contextOgcFid != null && contextOgcFid < 0
        ? 'A combined site has no massing context yet.'
        : 'The zoning context compile failed for this parcel.');
      hasAutoGeneratedRef.current = true; // no massing auto-plan may run while blocked
      planModeRef.current = null;
      setPlanBasis(byRightRoute
        ? 'Massing context unavailable — the by-right generator answers from the district standards directly.'
        : 'Massing blocked — zoning context unavailable.');
      if (byRightRoute && openedLayoutNonceRef.current !== compileNonce) handleGenerateLots().catch(() => undefined);
      return;
    }
    // A real context arrived (retry succeeded, or a hung compile settled
    // late) → lift the block and plan on it.
    if (resp && compileBlockedRef.current) {
      markCompileBlocked(null);
      hasAutoGeneratedRef.current = false;
    }
    // A successful compile can start a new drawing, but cannot make the
    // old draft authoritative. Only the accepted geometry swap clears draftMode.
    if (resp && draftModeRef.current) hasAutoGeneratedRef.current = false;
    autoPlan(ctx);
  }, [autoPlan, markCompileBlocked, parcel.zoning, handleGenerateLots, compileNonce]);

  // Resolve the parcel's as-of-right uses once; correct the default use
  // BEFORE compiling so the first snapshot is for the right use.
  // DENSITY-FIRST: the default is the densest as-of-right use — users flip
  // DOWN to single-family if they want; a failed lookup must never silently
  // leave an RM parcel on the single_family boot default (2622 W Heiman).
  useEffect(() => {
    if (contextOgcFid == null) return;
    let cancelled = false;
    setUseResolved(false);
    (async () => {
      let raw = await fetchPermittedUses(contextOgcFid);
      if (cancelled) return;
      if (raw == null) {
        // Transient failure (cold cache / 503): one retry on warm buffers.
        raw = await fetchPermittedUses(contextOgcFid);
        if (cancelled) return;
      }
      const list = normalizePermittedUses(raw);
      const status = permittedUsesStatus(raw);
      const sp = status?.status === 'sp_ordinance_not_loaded' ? status : null;
      spOrdinanceRef.current = sp;
      setSpOrdinance(sp);
      // Order-5 item 2a: the string-inference fallback is DELETED. When the
      // RPC has no list, the selector shows only the compiled use (bootstrap
      // default) — never uses inferred from a zoning-string prefix. The
      // compile still proceeds; the rail says the list is unavailable.
      setPermittedUses(list);
      // Order-8 audit (2405 12th Ave, CS): a commercial-only lot keeps the
      // bootstrap compile (which returns the ordinance caps with
      // generation_allowed=false) and shows the capacity card — it never
      // defaults to a use the compiler cannot type ('commercial').
      setNonResidentialOnly(isNonResidentialOnly(list));
      if (!userPickedUseRef.current && list.length > 0) {
        const preferred = pickDefaultUse(list);
        if (preferred && preferred !== contextUse) setContextUse(preferred);
      }
      if (list.length === 0) {
        console.warn('[permitted-uses] list unavailable after retry — selector limited to the compiled use (no inference).');
        // The default use still has to be the parcel's own: with no list, the
        // zoning base decides (RM → multi_family), so the first compile is
        // never the single_family boot placeholder on an apartment parcel.
        const zoned = defaultUseFromZoningBase(parcel.zoning as string | undefined);
        if (!userPickedUseRef.current && zoned && zoned !== contextUse) setContextUse(zoned);
      }
      setUseResolved(true);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contextOgcFid]);

  // Compile the planner context (cached per parcel+use+intent); the first
  // auto-solve waits for this settle or the existing fail-soft timeout below.
  // rezoning scenarios (owner, 12-01: an option to upzone): every district's caps for this parcel, and the one being tested
  const [rezoneOptions, setRezoneOptions] = useState<{ fid: number; data: RezoneOptions | null } | null>(null);
  const [rezoneTarget, setRezoneTarget] = useState<string | null>(null);
  useEffect(() => {
    setRezoneTarget(null);
    if (contextOgcFid == null || contextOgcFid < 0) return;
    let live = true;
    fetchRezoneOptions(contextOgcFid).then(data => { if (live) setRezoneOptions({ fid: contextOgcFid, data }); }).catch(() => undefined);
    return () => { live = false; };
  }, [contextOgcFid]);
  const rezoneChosen = rezoneTarget && rezoneOptions?.fid === contextOgcFid ? rezoneOptions.data?.options.find(o => o.district === rezoneTarget) ?? null : null;
  // the rezoning the planner draws under (owner, 12-02: "make the planner draw and price under the rezoned district"):
  // a district that allows apartments recompiles the context under its standards (fn_compile_planner_context
  // p_user_intent.rezone_district) and the apartment planner draws and prices on it. A scenario, never by right.
  const rezoneDrawDistrict = rezoneChosen && (rezoneChosen.mf_max || rezoneChosen.mixed_far) ? rezoneChosen.district : null;
  const lastCompiledRezoneRef = useRef<string | null>(null);
  useEffect(() => {
    if (contextOgcFid == null || !useResolved) return;
    let cancelled = false;
    // Selected-use TRANSITION: the old snapshot must not ground any solve for
    // the new use (an SF context on an MF solve, or vice versa). Clear it,
    // invalidate the applied-config marker, mark the on-canvas plan stale,
    // and re-arm generation so the plan regenerates only after the NEW
    // compile settles. User pins survive — same parcel, and both generators
    // drop pins that no longer fit the envelope.
    const compileUse = rezoneDrawDistrict ? 'multi_family' : contextUse;
    const isUseTransition =
      (lastCompiledUseRef.current != null && lastCompiledUseRef.current !== compileUse)
      || lastCompiledRezoneRef.current !== rezoneDrawDistrict;
    lastCompiledUseRef.current = compileUse;
    lastCompiledRezoneRef.current = rezoneDrawDistrict;
    if (isUseTransition) {
      openedLayoutNonceRef.current = null;
      plannerCtxRef.current = null;
      setPlannerCtx(null);
      appliedContextRef.current = null;
      if (planModeRef.current != null) setPlanStale(true);
      hasAutoGeneratedRef.current = false;
    }
    if (!rezoneDrawDistrict && spOrdinanceRef.current) {
      // The district alone resolves no use: the SP ordinance sets them and it
      // is not loaded. A terminal state with the bill number, not a compile
      // of a boot default and not "zoning context unavailable".
      const sp = spOrdinanceRef.current;
      plannerCtxRef.current = null;
      setPlannerCtx(null);
      appliedContextRef.current = null;
      setPlannerLoading(false);
      hasAutoGeneratedRef.current = true;
      planModeRef.current = null;
      setServerPlanError(null);
      setViolations([]);
      setPlanStale(false);
      setPlanBasis(`Specific Plan — ${sp.ordinance ?? 'the SP ordinance'}${sp.caseNo ? ` (${sp.caseNo})` : ''} is not loaded: no as-of-right use resolves from the district alone, so nothing is compiled or drawn.`);
      return;
    }
    if (!rezoneDrawDistrict && NON_RESIDENTIAL_USES.has(contextUse)) {
      // fn_compile_planner_context has no typology for 'commercial' (it hung
      // past the statement timeout on 1360 Brick Church Pike, 2026-11-09) and
      // no engine draws commercial geometry. Terminal state, not a spinner:
      // the card below carries the ordinance caps, the strip says what to do.
      plannerCtxRef.current = null;
      setPlannerCtx(null);
      appliedContextRef.current = null;
      setPlannerLoading(false);
      hasAutoGeneratedRef.current = true;
      planModeRef.current = null;
      setUnsupportedUse(contextUse);
      // the previous use's failure and its staleness are not this use's state
      setServerPlanError(null);
      setViolations([]);
      setPlanStale(false);
      setPlanBasis(`${contextUse.replace(/_/g, ' ')} selected — permitted here, but no massing engine draws ${contextUse.replace(/_/g, ' ')} geometry; the capacity card carries the ordinance caps.`);
      return;
    }
    setUnsupportedUse(prev => {
      // leaving an unsupported use: its basis line is not this use's
      if (prev) setPlanBasis(null);
      return null;
    });
    setPlannerLoading(true);
    compilePlannerContext(contextOgcFid, compileUse, rezoneDrawDistrict ? { rezone_district: rezoneDrawDistrict } : {})
      .then(resp => {
        // `cancelled` = a newer selected use owns the active-context slot;
        // this stale compile response must not overwrite it.
        if (cancelled) return;
        plannerCtxRef.current = resp;
        setPlannerCtx(resp);
        setPlannerLoading(false);
        if (resp) {
          applyBriefDefaults(resp);
          void recordPlannerFeedback(resp.context_id, 'context_loaded');
        }
        handleCompileSettled(resp);
      })
      .catch(() => {
        if (cancelled) return;
        setPlannerLoading(false);
        handleCompileSettled(null);
      });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contextOgcFid, contextUse, useResolved, compileNonce, rezoneDrawDistrict]);

  // A1: load the parcel's scheme history on entry. Margin is not priced here.
  useEffect(() => {
    refreshCandidates();
  }, [refreshCandidates]);
  // Price the schemes on screen when that tab is open, a fixed number of calls
  // however many schemes are saved (CAP-4 step 2). A scheme still missing its
  // margin is the only reason to ask again.
  useEffect(() => {
    if (!(dockOpen && dockTab === 'schemes') || contextOgcFid == null || mfCandidates.length === 0) return;
    const needsMoney = mfCandidates.slice(0, SCHEMES_MONEY_LIMIT).some(c => {
      const gfa = Number(c.metrics.gfa_sqft);
      return Number.isFinite(gfa) && gfa > 0 && c.marginOnCost === undefined;
    });
    if (!needsMoney) return;
    const fid = contextOgcFid;
    const seq = candidateListSeq.current;
    const snapshot = mfCandidates;
    let live = true;
    enrichCandidatesWithMoney(fid, snapshot)
      .then(cands => { if (live && seq === candidateListSeq.current && fid === activeSiteRef.current) setMfCandidates(cands); })
      .catch(() => undefined);
    return () => { live = false; };
  }, [dockOpen, dockTab, contextOgcFid, mfCandidates]);
  // a list refused for want of a sign-in is read again once the visitor signs in
  useEffect(() => (optionsNeedSignIn ? whenSignedIn(refreshCandidates) : undefined), [optionsNeedSignIn, refreshCandidates]);

  /** View a saved scheme from its archive, or replay its stored seed + pins (no
   *  new candidate row); future variations descend from the viewed scheme.
   *  The render uses the candidate's STORED context id (or the legacy path
   *  when it predates the contract) — never silently today's context, so the
   *  scheme stays explainable from the context that produced it. */
  const handleViewCandidate = useCallback((c: MfCandidate) => {
    if (mfRegenInFlightRef.current && !optionReplayRef.current && !c.archivedOptionNumber) return;
    const opening = { id: c.id, error: null as string | null };
    optionReplayRef.current = opening;
    mfRegenInFlightRef.current = true;
    setAutomaticMassing(false);
    setOptionOpening(c.id);
    mark('option-replay-started', { optionId: c.id });
    setOptionIssue(null);
    setIsGenerating(true);
    void recordPlannerFeedback(plannerCtxRef.current?.context_id, 'candidate_viewed', c.id);
    const candidateProduct = c.metrics.unit_w_ft != null ? 'townhomes' : 'apartments';
    void runServerMfPlan({
      seed: c.seed, pins: c.pins, parentId: c.parentId, persist: false,
      contextId: c.contextId ?? null, product: candidateProduct, undoStep: true,
      candidateId: c.id, optionReplay: c, action: 'Opened a saved option',
    }).then(ok => {
      if (optionReplayRef.current !== opening) return;
      mark('option-replay-settled', { optionId: c.id, state: !ok ? 'failed' : draftModeRef.current ? 'study' : 'ready' });
      if (!ok) {
        setOptionIssue({ id: c.id, message: opening.error ?? 'The archived design could not be opened. The current drawing was kept.', retry: true });
        return;
      }
      setOpenedCandidateId(draftModeRef.current ? null : c.id);
      hasAutoGeneratedRef.current = true;
      layoutUserChoseRef.current = true;
      productRef.current = candidateProduct;
      setProduct(candidateProduct);
      if (draftModeRef.current) {
        setOptionIssue({ id: c.id, message: 'This replay predates stored design context. The drawing is shown separately as an unpriced study.', retry: false });
      } else {
        void recordPlannerFeedback(plannerCtxRef.current?.context_id, 'candidate_selected', c.id);
      }
    }).catch(() => {
      if (optionReplayRef.current === opening) setOptionIssue({ id: c.id, message: 'The archived design could not be opened. The current drawing was kept.', retry: true });
    }).finally(() => {
      if (optionReplayRef.current !== opening) return;
      optionReplayRef.current = null;
      mfRegenInFlightRef.current = false;
      setOptionOpening(null);
      setIsGenerating(false);
      // If the context settled while the replay was pending and there is
      // no drawing, let the normal default run, without attaching this option's name.
      if (!serverStateRef.current && ctxSettledRef.current !== 'pending' && !generationBlockedRef.current) {
        hasAutoGeneratedRef.current = false;
        autoPlan(ctxSettledRef.current);
      }
    });
  }, [runServerMfPlan, autoPlan]);

  /** Underwrite a saved scheme: put it on the sheet if it is not there
   *  already, then open its pro forma. The figures follow the sheet. */
  const handleUnderwriteCandidate = useCallback((c: MfCandidate) => {
    if (c.id !== activeCandidateId) handleViewCandidate(c);
    setDockTab('results');
    setDockOpen(true);
  }, [activeCandidateId, handleViewCandidate, setDockOpen]);

  const [comparing, setComparing] = useState<MfCandidate[] | null>(null);
  const loadCompareDrawing = useCallback(
    (c: MfCandidate) => (contextOgcFid == null
      ? Promise.resolve(null)
      : loadSchemeDrawing(contextOgcFid, c, {
          parcelRing: parcelRingInCanvasMeters(parcel.geometry as Polygon | MultiPolygon | undefined),
        })),
    [contextOgcFid, parcel.geometry],
  );

  /** Explicit "Regenerate with current context": a NEW candidate descended
   *  from the saved one, planned on the ACTIVE snapshot. The saved scheme
   *  itself is never silently rewritten. */
  const handleRegenerateCandidate = useCallback((c: MfCandidate) => {
    if (mfRegenInFlightRef.current) return;
    mfRegenInFlightRef.current = true;
    setIsGenerating(true);
    runServerMfPlan({
      seed: c.seed,
      pins: c.pins,
      parentId: c.id,
      persist: true,
      product: c.metrics.unit_w_ft != null ? 'townhomes' : 'apartments',
    })
      .catch(() => undefined)
      .finally(() => {
        mfRegenInFlightRef.current = false;
        setIsGenerating(false);
      });
  }, [runServerMfPlan]);

  // Fallback: generation AWAITS the compile settle (handleCompileSettled is
  // the only auto-plan trigger on the happy path) — no shorter timer ever
  // races it into a degraded solve. This single timeout is the hung-compile
  // escape hatch only, sized ABOVE the compile p95 (~8s cold) plus the
  // client's one retry. If it ever fires while the compile is genuinely
  // still pending, massing is BLOCKED behind the Retry screen (a late settle
  // lifts the block); only the diagnostics flag renders a DRAFT instead.
  useEffect(() => {
    if (!hasValidGeometry || !envelopeMeters) return;
    if (hasAutoGeneratedRef.current) return;
    let second: number | undefined;
    const timer = window.setTimeout(() => {
      if (hasAutoGeneratedRef.current || compileBlockedRef.current) return;
      if (ctxSettledRef.current !== 'pending') {
        autoPlan(ctxSettledRef.current);
        return;
      }
      second = window.setTimeout(() => {
        if (hasAutoGeneratedRef.current || compileBlockedRef.current) return;
        if (ctxSettledRef.current !== 'pending') {
          autoPlan(ctxSettledRef.current);
          return;
        }
        // Compile still hung past both windows: with 11 ms warm compiles
        // (snapshot reuse), a hang is a real outage — ALWAYS block. The
        // degraded-draft bypass is gone (night WO item 1).
        markCompileBlocked('The zoning context compile is not responding.');
        hasAutoGeneratedRef.current = true;
        return;
      }, 8000);
    }, 4000);
    return () => {
      window.clearTimeout(timer);
      if (second !== undefined) window.clearTimeout(second);
    };
    // compileNonce: each explicit Retry re-arms the escape hatch, so a retried
    // compile that hangs re-blocks instead of spinning forever.
  }, [hasValidGeometry, envelopeMeters, autoPlan, markCompileBlocked, compileNonce]);

  // Live re-solve when a design parameter changes (FAR, coverage, parking,
  // typology) — but only after the first plan exists. Debounced so dragging a
  // slider doesn't fire a solve per pixel. Reads the latest solverReady /
  // liveResolve from the fresh closure created on each parameter change.
  const liveResolveTimer = useRef<number | null>(null);
  useEffect(() => {
    if (!solverReady || !envelopeMeters) return;
    if (liveResolveTimer.current) window.clearTimeout(liveResolveTimer.current);
    liveResolveTimer.current = window.setTimeout(() => {
      liveResolve();
      void recordPlannerFeedback(plannerCtxRef.current?.context_id, 'parameter_changed');
    }, 350);
    return () => {
      if (liveResolveTimer.current) window.clearTimeout(liveResolveTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config.designParameters, config.zoning]);

  // Seed view: display swap only — the solver plan and its handlers are
  // untouched underneath; toggling back restores them exactly.
  const seedRender = useMemo(() => (seedPlan ? seedToElements(seedPlan) : null), [seedPlan]);
  // The quick massing is the multifamily solve's first pass. It is only an
  // alternative view of the plan on the sheet when that plan IS a multifamily
  // massing: on 2915 Hillhurst Dr (RS10, three by-right lots, 2026-11-09) the
  // toggle swapped a 25-unit apartment building under a "3 lots · All tests
  // pass" header, and the table read 133% / 500% against the lots' count.
  const quickMassingAvailable = !!seedRender && seedRender.elements.length > 0 && elements.some(e => isMfPlanElement(e));
  // Quick massing (the engine's first-pass composition) is for engine diagnostics, not site decisions
  const seedDiagnostics = useMemo(() => {
    try { return new URLSearchParams(window.location.search).get('debug') === 'seed'; } catch { return false; }
  }, []);
  const seedViewOn = showSeed && quickMassingAvailable;
  useEffect(() => {
    if (!quickMassingAvailable) setShowSeed(false);
  }, [quickMassingAvailable]);
  const baseElements = seedViewOn && seedRender ? seedRender.elements : elements;
  // Both user edits and solves replace the element array. Never show or apply
  // a preview calculated on an older draft (even if its first vertices match).
  const activeHome = houseStudy?.parcel === parcelIdStr && houseStudy.base === baseElements ? houseStudy.study : null;
  const displayElements = activeHome?.elements ?? baseElements;
  // The Lanes reference block is on the sheet: its own elements, as built (their ids), not a flag that could outlive them
  const lanesOnSheet = lanesParcel && displayElements.some(e => typeof e.id === 'string' && /^lanes-house-\d+$/.test(e.id));
  const displayBasis = activeHome ? activeHome.name + ' · original home design study. ' + activeHome.basis : seedViewOn && seedRender
    ? seedRender.basis + (seedRender.inFamily ? ` · in-family: ${seedRender.inFamily}` : '')
    // a saved plan carries the engine's text as it was written: read it the same way as a fresh one
    : readablePlanBasis(planBasis, metrics);

  // The civil sheet's layers (2026-09-04): contours in the canvas frame, the
  // sample grid for spot grades and profiles, the callouts written on the
  // plan, the profile of every through-street, and the title block.
  const topoCanvas = useMemo(() => {
    const view = topo ? topoView(topo) : null;
    if (!view || !bfeContour) return view;
    // 2026-11-03: the ground-at-BFE line rides with the contours, drawn blue
    const lines: number[][][] = [];
    for (const l of bfeContour.lines) {
      try { lines.push(line2274To3857(l as never) as number[][]); } catch { /* one bad piece never sinks the layer */ }
    }
    if (lines.length === 0) return view;
    return { ...view, contours: [...view.contours, { elevationFt: bfeContour.bfeFt, index: true, bfe: true, lines }] };
  }, [topo, bfeContour]);
  const topoGrid = useMemo(() => (topo ? new TopoGrid(topo) : null), [topo]);
  const sheetAnnotations = useMemo(() => buildSheetAnnotations(displayElements, topoGrid), [displayElements, topoGrid]);
  const streetProfiles = useMemo(() => buildStreetProfiles(displayElements, topoGrid), [displayElements, topoGrid]);
  const subdivisionOnSheet = !!subdivisionSummary && displayElements.some(e => e.id.startsWith('subdiv-'));
  // A 0-lot answer keeps its wetland hatch and flood hold on the sheet as
  // context; that is existing conditions, not a layout plan.
  const sfV1OnSheet = !!sfV1Summary && sfV1Summary.status !== 'skipped' && sfV1Summary.lots > 0 && displayElements.some(e => e.id.startsWith('sfv1-lot-'));
  // Whether a street reaches the parcel: the engine's access reading (on every plan and competition answer
  // from g21) once an answer is in, the frontage layer until then. The two disagree where the frontage
  // layer takes an edge no neighbour shares for a street (262 Martingale Dr: 404 ft of railroad).
  // what the engine is still doing to the layout, shown above the drawing (owner, 12-04)
  const sfEngineBusy = sfV1Competition?.state === 'loading' || sfAutoPlacing != null;
  // the first-layout record counts only while that apartment plan is the one on the sheet
  // (planModeRef changes only together with the elements, so a render reads the current value)
  const firstLayoutNow = firstLayout && firstLayout.fid === contextOgcFid && planModeRef.current === 'mf-server'
    && elements.some(e => isMfPlanElement(e)) ? firstLayout : null;
  const placeholderOnSheet = isPlaceholderLayout(firstLayoutNow);
  const sfEngineLine = sfEngineFeedback && sfEngineFeedback.fid === contextOgcFid ? engineFeedbackLine(sfEngineFeedback.fb, sfV1Shown) : null;
  const engineAccess = sfV1Summary?.access ?? (sfV1Competition?.state === 'done' ? sfV1Competition.data?.access ?? null : null);
  const noStreetAccess = engineAccess ? isNoStreetAccess(engineAccess) : frontage?.landlocked === true;
  // The layout choice on multifamily land: what the sheet shows, and which side the default is.
  const townhomeGeometryOnSheet = displayElements.some(e => e.id.startsWith('thv3-home-'));
  const thV3OnSheet = !!thV3Summary && townhomeGeometryOnSheet;
  // Keep the saved source intact. Show the reconciled guest count on the layout and plan sheet.
  const thParkingSummary = useMemo(() => thV3OnSheet && thV3Summary
    ? { ...thV3Summary, guestStalls: thParking ? thParking.guestStalls : thV3Summary.guestStalls } : null,
  [thV3OnSheet, thV3Summary, thParking]);
  // The legacy lot generator's lots (gen-lot-N): on the sheet only when the
  // by-right generator was unreachable; the strip labels them provisional.
  const legacyLotCount = displayElements.filter(e => e.id.startsWith('gen-lot-')).length;
  // a by-right / lot-fit / house result on the sheet: complete in itself, whatever the massing context does
  const sfPlanOnSheet = displayElements.some(e => isSfPlanElement(e));
  // The zoning context failed and the block is drawn over the sheet: that is the one state on screen (audit 12-10,
  // 2400 W Heiman St: the working bar and a "Drawing the plan…" spinner ran under "Massing blocked" for over four
  // minutes). The same test as the block itself; a compile that is only slow is a wait and keeps its bar.
  const contextFailedNow = !!compileBlocked && !sfPlanOnSheet && !lanesOnSheet
    && !(compileBlocked === 'The zoning context compile is not responding.' && plannerLoading);
  const engineWorkNow = engineWork({
    firstLayout: firstLayoutNow?.state === 'pending',
    drawing: isGenerating || isGeneratingLots || autoMfDrawing,
    competition: sfV1Competition?.state ?? null,
    placing: sfAutoPlacing,
    deep: sfV1Deep,
    notePattern: typeof sfV1Override?.pattern === 'string' ? sfV1Override.pattern : null,
    queued: engineQueued,
    contextFailed: contextFailedNow,
  });
  // Detached SF only — thv3 stays in isSfPlanElement for replace-on-regenerate but must not
  // suppress townhome guest parking on the exhibit (Mt View 0 of 8).
  const detachedSfOnSheet = displayElements.some(e => isDetachedSfPlanElement(e));
  const legacyLots = legacyLotCount > 0 ? legacyLotCount : null;
  const layoutZoningBase = plannerCtx?.context?.legal?.zoning_base ?? (typeof parcel.zoning === 'string' ? parcel.zoning : null);
  // Detached SF stock stamps only on R/RS by-right sessions — not MF/CS unless a rezone label is set.
  const sfStockDesigns = useMemo(
    () => designsForParcel(parcelIdStr, { zoningBase: layoutZoningBase }),
    [parcelIdStr, layoutZoningBase],
  );
  const isRmLayout = sfV1Route(layoutZoningBase) === 'th' && plannerCtx?.context.typology === 'multifamily' && sfV1Competition != null;
  const layoutShown: LayoutKind | null = displayElements.some(e => isMfPlanElement(e)) ? 'multifamily'
    : displayElements.some(e => e.id.startsWith('thv3-home-') || e.id.startsWith('sfv1-lot-')) ? 'neighborhood'
    : null;
  const layoutShownRequested = layoutShown === 'neighborhood' ? (thV3OnSheet ? 'townhome' : sfV1Shown) : null;
  // the product as the sheet shows it: the townhome layout on the sheet reads as townhomes
  const productShown: 'apartments' | 'townhomes' = layoutShown === 'neighborhood' && thV3OnSheet ? 'townhomes' : product;
  const layoutChoice = useMemo(
    () => (isRmLayout
      ? chooseLayout({
          multifamilyHomes: mfLayoutHomes?.homes ?? null,
          multifamilyProduct: mfLayoutHomes?.product ?? 'apartments',
          multifamilyFailed: mfLayoutHomes?.failed ?? true,
          competition: sfV1Competition?.state === 'done' ? sfV1Competition.data : null,
        })
      : null),
    [isRmLayout, mfLayoutHomes, sfV1Competition],
  );
  layoutChoiceRef.current = layoutChoice;
  // The mapped area of the parcel polygon on the sheet (Mercator-corrected);
  // the assessor's acreage rides along when it disagrees (930 Morton Mill Rd:
  // 4.47 ac drawn, 7.70 on the record).
  const mappedAcres = useMemo((): number | null => {
    try {
      if (!parcel?.geometry) return null;
      const geom = parcel.geometry as Polygon | MultiPolygon;
      const coords = geom.type === 'Polygon' ? geom.coordinates[0] : geom.coordinates[0]?.[0];
      const is3857 = Math.abs(coords?.[0]?.[0] ?? 0) > 1000 || Math.abs(coords?.[0]?.[1] ?? 0) > 1000;
      const g3857 = is3857 ? geom : (feature4326To3857(geom) as Polygon | MultiPolygon);
      const polys: Polygon[] = g3857.type === 'Polygon' ? [g3857] : g3857.coordinates.map(c => ({ type: 'Polygon', coordinates: c }) as Polygon);
      // the holes are not the parcel's (0 Longwood Pl: 8.30 ac outer ring, 4.41 ac owned)
      const m2 = polys.reduce((a, p) => a + correctedAreaM2(p)
        - (p.coordinates as number[][][]).slice(1).reduce((h, ring) => h + correctedAreaM2({ type: 'Polygon', coordinates: [ring] }), 0), 0);
      return m2 > 0 ? m2 / 4046.8564224 : null;
    } catch {
      return null;
    }
  }, [parcel?.geometry]);
  // one record of the site's acreage, each figure named: deeded, mapped, and the acres the layout is planned on when
  // land is held out of it (site audit 12-10, NUM-10a: 13.18, 13.15 and 10.99 ac on one parcel, none of them named)
  const siteAcreage = useMemo(() => siteAcres({ deeded: parcel.deeded_acres, mapped: mappedAcres,
    planning: sfV1Summary?.siteAcres, held: sfV1Summary?.heldAcres }), [parcel.deeded_acres, mappedAcres, sfV1Summary]);
  const siteAcresLabel = grossAcresText(siteAcreage);
  // a subdivision on a site with land held out: the lots over the whole site, and over the acres planned
  const sfV1Density = sfV1Summary ? grossAndNetDensity(sfV1Summary.lots, siteAcreage, sfV1Summary.densityDuAc) : null;
  const sheetTitle = useMemo(
    () =>
      buildSheetTitleBlock({
        address: parcel.address ?? null,
        parcelId: parcel.ogc_fid ?? parcel.id ?? null,
        zoning: (parcel.zoning as string | undefined) ?? null,
        acres: mappedAcres ?? (typeof parcel.deeded_acres === 'number' ? parcel.deeded_acres : null),
        assessorAcres: typeof parcel.deeded_acres === 'number' ? parcel.deeded_acres : null,
        subdivision: subdivisionOnSheet && subdivisionSummary
          ? {
              lots: subdivisionSummary.lots,
              network: subdivisionSummary.network,
              pctRow: subdivisionSummary.pctRow,
              pctHazard: subdivisionSummary.pctHazard,
              hazardCoverage: subdivisionSummary.hazardCoverage,
              crossingFt: subdivisionSummary.crossingFt,
            }
          : sfV1OnSheet && sfV1Summary
            ? {
                lots: sfV1Summary.lots,
                network: sfV1Summary.pattern ?? 'by right',
                // "7 lots · single street · by right", not "single street (by right) network"
                networkLabel: `${sfV1Summary.pattern ?? 'no new street'} · ${sfV1Summary.basis === 'override' ? 'OVERRIDE' : 'by right'}`,
                pctRow: sfV1Summary.rowPct,
                // the generator holds out real FEMA / NWI geometry (hazard_flood_2274, the site's no-build land)
                pctHazard: sfV1Summary.heldPct,
                hazardCoverage: 'ingested',
                crossingFt: (sfV1Summary.streetInWetlandFt ?? 0) > 0 ? sfV1Summary.streetInWetlandFt : null,
              }
            : thV3OnSheet && thV3Summary
              ? {
                  lots: thV3Summary.homes,
                  unit: 'townhome' as const,
                  network: thV3Summary.pattern ?? 'townhomes',
                  networkLabel: `${thV3Summary.pattern ?? 'townhomes'} · by right`,
                  pctRow: null,
                  // the land drawn as held out (the stream buffer at 2622 W Heiman), not only the flood hold
                  pctHazard: thV3Summary.heldOutAcres != null && thV3Summary.siteAcres != null && thV3Summary.siteAcres > 0
                    ? Math.round((thV3Summary.heldOutAcres / Math.max(thV3Summary.siteAcres, thV3Summary.heldOutAcres)) * 1000) / 10
                    : null,
                  hazardCoverage: 'ingested',
                  crossingFt: null,
                }
              : null,
        hasPlan: displayElements.some(e => e.type === 'building' || e.type === 'parking'),
        topo: topoCanvas
          ? {
              source: topoCanvas.source,
              spacingFt: topo?.spacing_ft ?? 20,
              zMinFt: topoCanvas.zMinFt,
              zMaxFt: topoCanvas.zMaxFt,
              meanSlopePct: topoCanvas.meanSlopePct,
              maxSlopePct: topoCanvas.maxSlopePct,
            }
          : null,
      }),
    [parcel.address, parcel.ogc_fid, parcel.id, parcel.zoning, parcel.deeded_acres, mappedAcres, subdivisionOnSheet, subdivisionSummary, sfV1OnSheet, sfV1Summary, thV3OnSheet, thV3Summary, displayElements, topoCanvas, topo],
  );

  // The one-line plan-basis row (2026-09-04): the context state, the two lead
  // segments of the basis, the upper bound and the capture.
  // The drawing scene: one description of the plan on the sheet, built once,
  // read by the plan, the 3D view and the printed sheets. Solver outputs go in
  // and nothing comes back: no view changes an element through it.
  const sceneSchemeId = seedViewOn
    ? 'quick-massing'
    : layoutShown === 'multifamily'
      ? `mf:${activeCandidateId ?? planLineage?.generatorVersion ?? 'plan'}`
      : layoutShown === 'neighborhood'
        ? `neighborhood:${layoutShownRequested ?? 'plan'}`
        : subdivisionOnSheet ? 'subdivision' : 'plan';
  const apartmentContextId=layoutShown==='multifamily'&&!seedViewOn&&!activeHome?planLineage?.contextId??null:null;
  const [savedApartmentBrief,setSavedApartmentBrief]=useState<{ key:string; value:ApartmentFloorplateBrief|null }|null>(null);
  const savedApartmentKey=apartmentContextId&&contextOgcFid!=null&&plannerCtx?.context_id!==apartmentContextId
    ? `${contextOgcFid}|${apartmentContextId}` : null;
  useEffect(()=>{
    if(!savedApartmentKey||!apartmentContextId||contextOgcFid==null)return;
    let live=true;
    void getPlannerSolverBrief(apartmentContextId,contextOgcFid).then(res=>{
      if(!live)return;
      const selected=res&&'brief' in res?{contextId:apartmentContextId,brief:res.brief}:null;
      setSavedApartmentBrief({key:savedApartmentKey,value:apartmentFloorplateBrief(selected,apartmentContextId,contextOgcFid)});
    });
    return ()=>{live=false;};
  },[savedApartmentKey,apartmentContextId,contextOgcFid]);
  const apartmentBrief=useMemo(()=>{
    if(savedApartmentKey)return savedApartmentBrief?.key===savedApartmentKey?savedApartmentBrief.value:null;
    return apartmentFloorplateBrief(plannerCtx?{contextId:plannerCtx.context_id,brief:plannerCtx.solver_brief}:null,apartmentContextId,contextOgcFid);
  },[savedApartmentKey,savedApartmentBrief,plannerCtx,apartmentContextId,contextOgcFid]);
  const apartmentBriefLoading=!!savedApartmentKey&&savedApartmentBrief?.key!==savedApartmentKey;
  const apartmentBriefKey=apartmentBrief?JSON.stringify(apartmentBrief):'concept-default';
  const drawingScene = useMemo(
    () => (classicDrawing || displayElements.length === 0
      ? null
      : buildDrawingScene({
          parcelId: parcel.ogc_fid ?? 'unknown',
          schemeId: sceneSchemeId,
          elements: displayElements,
          parcelGeometry: (parcel.geometry as import('geojson').Polygon | import('geojson').MultiPolygon | undefined) ?? null,
          envelope: envelopeMeters ?? null,
          context: neighbors,
          apartmentBrief,
          schedule: seedViewOn || activeHome ? null : { units: metrics?.totalUnits ?? null, stalls: metrics?.stallsDrawn ?? metrics?.stallsProvided ?? null, status: metrics?.parkingStatus ?? null },
          generator: planLineage?.generatorVersion ?? null,
        })),
    [classicDrawing, displayElements, parcel.ogc_fid, parcel.geometry, sceneSchemeId, envelopeMeters, neighbors, apartmentBrief, seedViewOn, activeHome, metrics?.totalUnits, metrics?.stallsDrawn, metrics?.stallsProvided, metrics?.parkingStatus, planLineage?.generatorVersion],
  );
  // Keep the original scenario key only while this is the exact saved drawing. The displayed
  // parking schedule still uses the current recount, including any missing or disputed evidence.
  const scene = useMemo(() => {
    if (!drawingScene || !thV3OnSheet || activeHome || seedViewOn || savedRenderPlan?.parcel !== parcelIdStr
      || savedRenderPlan.recountedRevision !== drawingScene.identity.planRevision
      || savedRenderPlan.revision === drawingScene.identity.planRevision) return drawingScene;
    return { ...drawingScene, identity: { ...drawingScene.identity, planRevision: savedRenderPlan.revision } };
  }, [drawingScene, thV3OnSheet, activeHome, seedViewOn, savedRenderPlan, parcelIdStr]);
  // Home designs: SF / townhomes / neighborhood only, and only designs that fit a house lot.
  // Must sit after `scene` — the studio boundary is read from the drawing scene frame.
  const homeStudioBoundary = useMemo((): Element['geometry'] | null => {
    if (scene?.parcel?.polygons.length !== 1) return null;
    return {
      type: 'Polygon',
      coordinates: scene.parcel.polygons[0]!.map((r) => r.map((p) => scene.frame.fromFeet(p))),
    };
  }, [scene]);
  homeStudioBoundaryRef.current = homeStudioBoundary;
  // A newer release replaced this tab's files (audit cf4f0e8, R3): keep a copy of the plan in this
  // browser, then open the new release on the same parcel, where the copy is offered back.
  const moveToNewRelease = useCallback(() => {
    const kept = saveRecovery({
      ogcFid: parcelIdStr,
      address: parcel.address ?? null,
      elements,
      metrics: metrics ?? null,
      assignments: homeAssignmentsRef.current.parcel === parcelIdStr ? homeAssignmentsRef.current.list : [],
      revision: scene?.identity.planRevision ?? null,
      release: currentEntry(),
    });
    if (!kept && !window.confirm('A copy of this plan could not be kept in this browser. Open the new release anyway? Unsaved changes on this tab will be lost.')) return;
    if (kept) openOnNextLoad(parcelIdStr);
    window.location.reload();
  }, [parcelIdStr, parcel.address, elements, metrics, scene]);
  // the copy kept before a move to a new release, offered when its parcel opens again
  const [recovery, setRecovery] = useState<PlanRecovery<Element, NonNullable<typeof metrics>, HomeAssignment> | null>(null);
  useEffect(() => { setRecovery(loadRecovery<Element, NonNullable<typeof metrics>, HomeAssignment>(parcelIdStr)); }, [parcelIdStr]);
  const restoreRecovery = useCallback(() => {
    if (!recovery) return;
    homeAssignmentsRef.current = { parcel: parcelIdStr, list: restoreHomeAssignments(recovery.elements, recovery.assignments) };
    setPlanOutput(recovery.elements, recovery.metrics);
    clearRecovery();
    setRecovery(null);
  }, [recovery, parcelIdStr, setPlanOutput]);
  // Impervious as the plan stands: the solver's figure moved by the roofed and paved area the
  // home changes added or removed since the solve (audit 9379472 F1)
  const sfImperviousNow = useMemo(() => {
    if (sfImperviousBaseSf == null || !sfV1Summary) return null;
    const nowSf = imperviousAreaSf(displayElements.filter(e => isSfPlanElement(e)));
    const pct = imperviousNowPct({ solverPct: sfV1Summary.imperviousPct, siteSf: sfV1Summary.siteAcres != null ? sfV1Summary.siteAcres * 43560 : null, baseSf: sfImperviousBaseSf, nowSf });
    return pct == null ? null : { pct, deltaSf: Math.round(nowSf - sfImperviousBaseSf) };
  }, [sfImperviousBaseSf, sfV1Summary, displayElements]);
  const homeHeightLimitFt = plannerCtx?.solver_brief.hard_constraints.max_height_ft ?? null;
  useEffect(() => {
    if (contextOgcFid == null) return;
    let live = true;
    void fetchHeightLimitStories(contextOgcFid).then(stories => { if (live) setHeightStories({ fid: contextOgcFid, stories }); });
    return () => { live = false; };
  }, [contextOgcFid]);
  const homeHeightStories = heightStories && heightStories.fid === contextOgcFid ? heightStories.stories : null;
  heightStoriesRef.current = homeHeightStories;
  const homeHeightLimit = useMemo(() => ({ ft: homeHeightLimitFt, stories: homeHeightStories }), [homeHeightLimitFt, homeHeightStories]);
  const homeHeightKnown = homeHeightLimitFt != null || homeHeightStories != null;
  // the solve finished before the parcel's height limit arrived: suggest homes now, once, if the plan is untouched
  useEffect(() => {
    if (!starterReport || starterReport.parcel !== parcelIdStr || !starterReport.skipped?.includes('height limit')) return;
    if (!homeHeightKnown || homeHistory) return;
    const starters = placeStarterHomesWithReport(elements, starterBoundary(parcel?.geometry as Polygon | MultiPolygon | undefined), homeHeightLimit);
    setStarterReport({ parcel: parcelIdStr, report: starters.report, skipped: starters.skipped, pending: starters.deferred ? elements : undefined });
    if (starters.elements !== elements) { setPlanOutput(starters.elements, metrics); engineElementsRef.current = starters.elements; }
  }, [homeHeightKnown, homeHeightLimit, starterReport, parcelIdStr, homeHistory, elements, metrics, parcel?.geometry, setPlanOutput]);
  // A plan over 24 lots: the same screening in slices, so the page stays responsive ("houses on all
  // plans"). It applies only to the plan it started on: any edit, home change or new solve drops it.
  const homeHistoryRef = useRef(homeHistory);
  homeHistoryRef.current = homeHistory;
  const starterMetricsRef = useRef(metrics);
  starterMetricsRef.current = metrics;
  useEffect(() => {
    const base = starterReport?.pending;
    if (!base || starterReport.parcel !== parcelIdStr) return;
    let live = true;
    const parcelAt = parcelIdStr;
    const isCurrent = () => live && elementsRef.current === base && !homeHistoryRef.current;
    void placeStarterHomesInBackground(base, starterBoundary(parcel?.geometry as Polygon | MultiPolygon | undefined), homeHeightLimit, isCurrent).then(r => {
      if (!live) return;
      if (!r) {
        setStarterReport(prev => prev?.pending === base ? { parcel: parcelAt, report: [], skipped: 'the plan changed before the home screening finished; choose homes in Homes' } : prev);
        return;
      }
      setStarterReport({ parcel: parcelAt, report: r.report, skipped: r.skipped });
      if (r.elements !== base) { setPlanOutput(r.elements, starterMetricsRef.current); engineElementsRef.current = r.elements; }
    });
    return () => { live = false; };
    // runs once per pending plan
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [starterReport?.pending]);
  // Stock listings are reference-only. Screen the whole neighborhood only when requested,
  // and discard results belonging to an earlier plan, catalog or setbacks.
  const stockScreenScope = useMemo(() => ({
    elements: baseElements, designs: sfStockDesigns, setbacks: homeSetbacks,
    houses: sfStockDesigns.length ? detachedHouses(baseElements) : [],
  }), [sfStockDesigns, baseElements, homeSetbacks]);
  const [requestedStockScreen, setRequestedStockScreen] = useState<typeof stockScreenScope | null>(null);
  const [completedStockScreen, setCompletedStockScreen] = useState<{
    scope: typeof stockScreenScope;
    rows: HouseLotEligibility[];
  } | null>(null);
  const stockRows = completedStockScreen?.scope === stockScreenScope ? completedStockScreen.rows : null;
  const stockScreenPending = requestedStockScreen === stockScreenScope && stockRows === null;
  useEffect(() => {
    if (!stockScreenPending) return;
    const { houses, designs, elements: screenElements, setbacks } = stockScreenScope;
    const rows: HouseLotEligibility[] = [];
    let timer: ReturnType<typeof setTimeout>;
    const partial = () => {
      // One lot per task so the rest of the planner remains interactive.
      const house = houses[rows.length];
      if (house) rows.push(houseEligibility(house, designs, screenElements, setbacks));
      if (rows.length < houses.length) timer = setTimeout(partial, 0);
      else {
        const order = (row: HouseLotEligibility) => Number(/(\d+)$/.exec(row.lotId ?? row.houseId)?.[1] ?? 0);
        setCompletedStockScreen({ scope: stockScreenScope, rows: rows.sort((a, b) => order(a) - order(b)) });
      }
    };
    timer = setTimeout(partial, 0);
    return () => clearTimeout(timer);
  }, [stockScreenPending, stockScreenScope]);
  const showSfHomesSchedule = sfV1Summary != null;
  const sidebarHomesSchedule = useMemo(
    () => showSfHomesSchedule ? homesSchedule(baseElements) : null,
    [baseElements, showSfHomesSchedule],
  );
  const homesAvailable = schemeAllowsHomeDesigns({ layoutShown, product, houseCount: residentialHomes(baseElements).length });
  const apartmentMassing = isApartmentMassingPlan({ layoutShown, product });
  // Separate, disposable 3D scene. Never feed the preview back into the solver, schedule, or save flow.
  const [homePreviewChoice, setHomePreviewChoice] = useState<{ parcel: string; enabled: boolean } | null>(null);
  const previewScope = useMemo(() => ({
    parcel: parcelIdStr, elements: baseElements, boundary: homeStudioBoundary, height: homeHeightLimit,
    pads: baseElements.filter(e => isProvisionalPad(e) && !e.properties.townhome && e.properties.housingAssignmentLocked !== true).length,
  }), [parcelIdStr, baseElements, homeStudioBoundary, homeHeightLimit]);
  const [homePreviewResult, setHomePreviewResult] = useState<{
    scope: typeof previewScope; result: StarterResult; complete: boolean;
  } | null>(null);
  const canPreviewHomes = homesAvailable && sfV1OnSheet && !seedViewOn && !!scene && !!previewScope.boundary
    && previewScope.pads > 0 && !isGenerating && !isGeneratingLots && !starterReport?.pending;
  const previewEnabled = canPreviewHomes && homePreviewChoice?.parcel === parcelIdStr && homePreviewChoice.enabled;
  const showHomePreview = previewEnabled && viewMode === '3d' && projectTab === 'planner' && !activeHome;
  const currentHomePreview = showHomePreview && homePreviewResult?.scope === previewScope ? homePreviewResult : null;
  const screenedHomes = currentHomePreview?.result ?? null;
  const previewComplete = currentHomePreview?.complete === true;
  useEffect(() => {
    if (!showHomePreview || previewComplete) return;
    let live = true;
    void previewStarterHomesInBackground(previewScope.elements, previewScope.boundary, previewScope.height, () => live, 12, result => {
      if (live) setHomePreviewResult({ scope: previewScope, result, complete: false });
    }).then(result => {
      if (live && result) setHomePreviewResult({ scope: previewScope, result, complete: true });
    }).catch(() => {
      if (live) setHomePreviewResult({ scope: previewScope, complete: true, result: { elements: previewScope.elements, report: [], skipped: 'Lot screening could not finish. The base plan is unchanged.' } });
    });
    return () => { live = false; };
  }, [showHomePreview, previewScope, previewComplete]);
  const previewedHomeCount = screenedHomes?.report.filter(row => row.placed).length ?? 0;
  // NEW-1: one empty-lot count from the base plan for both 3D looks and the preview strip.
  const homeLotNotice = useMemo((): HomeLotNotice | null => {
    if (!homesAvailable || !sfV1OnSheet) return null;
    const pads = baseElements.filter(e => isProvisionalPad(e) && !e.properties.townhome);
    const totalLots = residentialHomes(baseElements).filter(e => !e.properties.townhome).length;
    const emptyLots = pads.length;
    const screeningPending = !!(starterReport?.parcel === parcelIdStr && starterReport.pending);
    const screeningSkipped = starterReport?.parcel === parcelIdStr && starterReport.skipped && !starterReport.pending
      ? starterReport.skipped
      : null;
    return {
      emptyLots,
      totalLots: totalLots || emptyLots,
      previewedLots: showHomePreview ? previewedHomeCount : 0,
      screeningPending,
      screeningSkipped,
    };
  }, [homesAvailable, sfV1OnSheet, baseElements, starterReport, parcelIdStr, showHomePreview, previewedHomeCount]);
  const homePreviewScene = useMemo(() => {
    if (!previewedHomeCount || !screenedHomes) return null;
    return buildDrawingScene({
      parcelId: parcel.ogc_fid ?? 'unknown',
      schemeId: sceneSchemeId,
      elements: screenedHomes.elements,
      parcelGeometry: (parcel.geometry as import('geojson').Polygon | import('geojson').MultiPolygon | undefined) ?? null,
      envelope: envelopeMeters ?? null,
      context: neighbors,
      schedule: null,
      generator: planLineage?.generatorVersion ?? null,
    });
  }, [previewedHomeCount, screenedHomes, parcel.ogc_fid, parcel.geometry, sceneSchemeId, envelopeMeters, neighbors, planLineage?.generatorVersion]);
  // the previewed catalog homes become the plan's: each re-placed and re-checked on its lot through the same path as a
  // home picked by hand, all in one revision and one undo step; then the base plan (now carrying them) is shown
  const applyHomePreview = () => {
    if (!screenedHomes) return;
    if (homeLockConflict || isGeneratingLots || elementsRef.current !== elements) { refuseHomeEdit('Let the current plan finish, then apply the preview again.'); return; }
    const requests = screenedHomes.elements
      .filter(e => e.properties.housingAssignmentSource === 'preview' && typeof e.properties.housingDesignId === 'string'
        && !isRetiredHomeDesign(String(e.properties.housingDesignId)))
      .map(e => ({ designId: String(e.properties.housingDesignId), houseId: e.id }))
      .filter(r => elements.find(e => e.id === r.houseId)?.properties.housingAssignmentLocked !== true);
    if (!requests.length) return;
    const boundary = homeStudioBoundaryRef.current;
    const height = plannerCtxRef.current?.solver_brief.hard_constraints.max_height_ft;
    // every home that clears the full checks is placed; a lot that does not keeps its pad, and is named
    const res = commitConceptsWhereTheyFit(requests, elements, boundary, height, ({ houseId, designId }, staged) =>
      validateHomePlacement(designId, houseId, staged, boundary, height, 'study'));
    if (!res.applied.length) { refuseHomeEdit(res.skipped.map(x => x.reason).join('; ') || 'No previewed home cleared the checks.'); return; }
    setHouseStudy(null);
    const kept = res.skipped.length ? ` ${res.skipped.length} lot${res.skipped.length === 1 ? '' : 's'} kept ${res.skipped.length === 1 ? 'its pad' : 'their pads'}: ${res.skipped.map(x => x.reason).join('; ')}` : '';
    commitHomeStep(res.elements, res.applied.map(r => ({ ...r, kind: 'concept' as const, lock: false, intent: 'study' as const })),
      `${res.applied.length} previewed home${res.applied.length === 1 ? '' : 's'} chosen for the plan.${kept}`);
    setHomePreviewChoice({ parcel: parcelIdStr, enabled: false });
  };
  const openHomePreview = () => {
    closeBuildablePlans();
    setPlansWorkspaceOpen(false);
    setHomesOpen(false);
    setHouseStudy(null);
    setHomePreviewChoice({ parcel: parcelIdStr, enabled: true });
    setViewMode('3d');
  };

  const projectPlans = useMemo(() => projectPlansFor(parcelIdStr), [parcelIdStr]);
  const lanesGoverningLoaded = false; // SP 2022SP-062-001 is not in the engine (theLanesRoute)
  const governingRulesLoaded = (isLanesParcel({ ogc_fid: parcelIdStr }) || projectPlans?.project.projectId === 'the-lanes-2500-w-heiman')
    ? lanesGoverningLoaded
    : !!plannerCtx?.context_id && !compileBlocked && !draftMode &&
      (planLineage?.standardsDirect === true || !!rpcMetrics?.setbacks);
  homeFitContextRef.current.governingRulesLoaded = governingRulesLoaded;
  // Session milestones (lib/timeline): the planner shell, the compiled context, each settled plan revision.
  useEffect(() => { mark('planner-shell', { ogcFid: parcelIdStr }); }, [parcelIdStr]);
  useEffect(() => {
    if (plannerCtx) markOnce(`ctx|${parcelIdStr}|${plannerCtx.context_id ?? ''}`, 'context-compiled', { ogcFid: parcelIdStr, typology: plannerCtx.context?.typology ?? null });
  }, [plannerCtx, parcelIdStr]);
  useEffect(() => {
    const rev = scene?.identity.revision;
    if (rev && !isGenerating && !isGeneratingLots) markOnce(`rev|${parcelIdStr}|${rev}`, 'plan-revision', { ogcFid: parcelIdStr, revision: rev, buildings: scene?.buildings.length ?? 0 });
  }, [scene, isGenerating, isGeneratingLots, parcelIdStr]);
  // A home-change undo belongs to the plan it drew: once the sheet moves on, it goes.
  useEffect(() => {
    if (homeHistory && elements !== homeHistory.current) setHomeHistory(null);
  }, [elements, homeHistory]);
  useEffect(() => {
    if (!homesAvailable && homesOpen) setHomesOpen(false);
  }, [homesAvailable, homesOpen]);

  const offer = !recovery && !homeLockConflict && homesAvailable && !activeHome && !previewEnabled &&
    !isGenerating && !isGeneratingLots && !starterReport?.pending && !optionOpening && !seedViewOn && homeStudioBoundary
    ? homeRecovery.offer : null;

  function restoreHomeChoices() {
    if (!offer || !homeStudioBoundary || elementsRef.current !== elements || parcelIdRef.current !== parcelIdStr) return;
    const draft = homeRecovery.check();
    if (!draft) return;
    // Fit every requested home before publishing any geometry, locks or pricing changes.
    const before = homeAssignmentsRef.current.parcel === parcelIdStr
      ? homeAssignmentsRef.current.list : assignmentsFromElements(elements);
    let staged = elements;
    const restored: HomeAssignment[] = [];
    for (const scope of ['detached', 'attached'] as const) {
      const requested = draft.list.filter(a => (a.scope ?? 'detached') === scope);
      if (!requested.length) continue;
      const result = carryAssignments(requested, staged, homeSetbacksRef.current, homeHeightLimitFt,
        homeStudioBoundary, scope, allowStockPlacement, (a, id, drawing) =>
          validateHomePlacement(a.designId, id, drawing, homeStudioBoundary, homeHeightLimitFt,
            a.intent ?? 'study', a.identity?.assetVersion), 'recovery');
      if (result.lost.length || result.next.length !== requested.length) {
        const reasons = result.lost.map(l => l.lotLabel + ' — ' + l.reason).join('. ');
        homeRecovery.setError('No changes applied. ' + (reasons || 'A lot could not be matched to this drawing.'));
        return;
      }
      staged = result.elements;
      restored.push(...result.next);
    }
    const message = 'Restored ' + restored.length + (restored.length === 1 ? ' home choice.' : ' home choices.');
    const list = [...before.filter(a => !restored.some(b => sameLot(a, b))), ...restored];
    planCommittedRef.current = true;
    homeAssignmentsRef.current = { parcel: parcelIdStr, list };
    setHomeCarry(null);
    setHomeAssignmentError(null);
    setHomeHistory({ past: [{ elements, assignments: before, message }], future: [], current: staged, message });
    setPlanOutput(staged, metrics);
  }

  // One selection for the plan and the 3D view, remembered for this parcel and scheme.
  const sceneSelectedIds = useMemo(() => selectionFor(scene, sceneSelection), [scene, sceneSelection]);
  // While the Homes panel is open, the lot it is on is framed on the 2D plan: a lot chosen in the panel's list, or a
  // house (or its lot outline) clicked on the plan. Choosing a lot left the plan at the whole-site scale, where a 55-ft
  // lot could not be found (owner, 12-10: "it feels very clunky"). One request per lot: applying a home does not move
  // the view.
  const homePanelHouseId = useMemo(
    () => (homesOpen && homesAvailable && projectTab === 'planner'
      ? houseForSelection(sceneSelectedIds[0], residentialHomes(baseElements), baseElements)?.id ?? null : null),
    [homesOpen, homesAvailable, projectTab, sceneSelectedIds, baseElements],
  );
  const planFocusSeq = useRef(0);
  const [homeLotFocus, setHomeLotFocus] = useState<{ ids: string[]; token: number } | null>(null);
  useEffect(() => {
    const house = homePanelHouseId ? baseElements.find(e => e.id === homePanelHouseId) : undefined;
    if (!house) { setHomeLotFocus(null); return; }
    const lot = parentLotOf(house, baseElements);
    setHomeLotFocus({ ids: [house.id, ...(lot ? [lot.id] : [])], token: ++planFocusSeq.current });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [homePanelHouseId]);
  // ── Plan feedback (owner, 11-27): a note to Claude, its reading stored with its scope, its settings tried or kept
  const feedbackZoning = typeof parcel.zoning === 'string' ? parcel.zoning : null;
  // which engine on screen takes settings from feedback: the by-right subdivision, or the townhome engine
  const mfOnSheet = !sfV1Summary && !thV3Summary && productOf(planLineage?.generatorVersion ?? null) === 'multifamily' && !!plannerCtx?.context_id;
  const feedbackEngine: 'sf' | 'th' | 'mf' | null = sfV1Summary && sfV1Route(feedbackZoning) === 'sf_v1' ? 'sf' : !sfV1Summary && thV3Summary ? 'th' : mfOnSheet ? 'mf' : null;
  // a podium plan is rebuilt by the podium drafter with its own settings (podium-feedback-1), not the bar massing
  const podiumOnSheet = mfOnSheet && leversProductOf(planLineage?.generatorVersion ?? null) === 'multifamily_podium';
  const podiumOnSheetRef = useRef(podiumOnSheet);
  podiumOnSheetRef.current = podiumOnSheet;
  const feedbackEngineRef = useRef(feedbackEngine);
  feedbackEngineRef.current = feedbackEngine;
  const feedbackProduct = feedbackEngine === 'sf' ? 'single_family' : feedbackEngine === 'th' ? 'townhome' : feedbackEngine === 'mf' ? 'multifamily' : productOf(planLineage?.generatorVersion ?? null);
  const feedbackCanApply = feedbackEngine !== null;
  const feedbackSelection = useMemo(() => {
    const id = sceneSelectedIds.length === 1 ? sceneSelectedIds[0]! : null;
    if (!id || !scene) return null;
    const f = scene.buildings.find(b => b.id === id) ?? scene.features.find(x => x.id === id);
    return f ? { id, label: f.label ?? f.name?.split(' · ')[0] ?? null, type: f.role } : { id, label: null, type: 'feature' };
  }, [sceneSelectedIds, scene]);
  const feedbackPlan = useCallback(() => planForFeedback({
    address: parcel.address ?? null, zoning: feedbackZoning, generator: planLineage?.generatorVersion ?? null,
    revision: scene?.identity.planRevision ?? null, view: viewMode === '3d' ? '3d' : '2d', summary: sfV1Summary, options: sfV1OverrideRef.current,
    buildings: (scene?.buildings ?? []).map(b => ({ use: String(b.use), label: b.label ?? null, floors: b.floors?.value ?? null })),
    selected: feedbackSelection,
    cameraBasis: viewMode === '3d' ? (() => { try { return JSON.parse(document.querySelector('[data-testid="massing-3d"]')?.getAttribute('data-shot') ?? 'null')?.basis ?? null; } catch { return null; } })() : null,
  }), [parcel.address, feedbackZoning, planLineage, scene, viewMode, sfV1Summary, feedbackSelection]);
  const feedbackCapture = useCallback((): string | null => {
    const cv = (viewMode === '3d' ? document.querySelector('[data-testid="massing-3d"] canvas') : document.querySelector('canvas[data-export="site-plan"]')) as HTMLCanvasElement | null;
    if (!cv || !cv.width || !cv.height) return null;
    try {
      const url = canvasToJpeg(cv, 1280, 0.82);
      // a 3D canvas read between frames comes back blank: send no picture rather than an empty one
      return url.length > 20000 ? url : null;
    } catch {
      return null;
    }
  }, [viewMode]);
  /** Claude's changes take effect at once (owner, 11-27): the plan is redrawn with them; returns what Undo goes back to. */
  type FeedbackBefore = { engine: 'sf'; opt: SfV1Options } | { engine: 'th'; params: Record<string, number | boolean> } | { engine: 'mf'; changes: FeedbackChanges | null };
  /** Apartment design changes from feedback on this parcel (owner, 11-27); null: the engine's own design. */
  const mfFeedbackRef = useRef<FeedbackChanges | null>(null);
  // the redraw a feedback change started, followed to its end so the AI editor can say it finished or failed
  const [feedbackRun, setFeedbackRun] = useState<FeedbackRun | null>(null);
  const feedbackRunSeq = useRef(0);
  const trackFeedbackRun = useCallback((p: Promise<unknown>) => {
    const seq = ++feedbackRunSeq.current;
    setFeedbackRun({ seq, status: 'running', error: null, startedAt: Date.now() });
    p.then(
      () => setFeedbackRun(r => (r && r.seq === seq ? { ...r, status: 'done' } : r)),
      e => setFeedbackRun(r => (r && r.seq === seq ? { ...r, status: 'error', error: e instanceof Error ? e.message : String(e) } : r)),
    );
  }, []);
  const applySettings = useCallback((engine: 'sf' | 'th' | 'mf', changes: FeedbackChanges): FeedbackBefore => {
    if (engine === 'mf') {
      const before: FeedbackBefore = { engine: 'mf', changes: mfFeedbackRef.current };
      const merged = { pattern: changes.pattern ?? mfFeedbackRef.current?.pattern ?? null, params: { ...(mfFeedbackRef.current?.params ?? {}), ...changes.params } };
      mfFeedbackRef.current = merged;
      trackFeedbackRun(runServerMfPlan({ seed: 1, feedback: merged, persist: false, undoStep: true, action: 'changed from plan feedback',
        maximize: changes.maximize ? { patterns: changes.patterns ?? [] } : null }));
      return before;
    }
    if (engine === 'th') {
      const before: FeedbackBefore = { engine: 'th', params: thParamsRef.current };
      thParamsRef.current = { ...thParamsRef.current, ...changes.params };
      trackFeedbackRun(renderThV3Plan());
      return before;
    }
    const before: FeedbackBefore = { engine: 'sf', opt: sfV1OverrideRef.current };
    trackFeedbackRun(handleSfV1Override(mergeChanges(before.opt, changes)));
    return before;
  }, [handleSfV1Override, renderThV3Plan, runServerMfPlan, trackFeedbackRun]);
  const restoreSettings = useCallback((before: FeedbackBefore | null | undefined) => {
    if (before?.engine === 'mf') {
      mfFeedbackRef.current = before.changes;
      void runServerMfPlan({ seed: 1, feedback: before.changes, persist: false, undoStep: true, action: 'plan feedback undone' });
      return;
    }
    if (before?.engine === 'th') { thParamsRef.current = before.params; void renderThV3Plan(); return; }
    void handleSfV1Override(before?.engine === 'sf' ? before.opt : {});
  }, [handleSfV1Override, renderThV3Plan, runServerMfPlan]);
  const applyFeedbackChanges = useCallback((changes: FeedbackChanges) => applySettings(feedbackEngineRef.current ?? 'sf', changes), [applySettings]);
  const revertFeedbackChanges = useCallback((before: unknown) => restoreSettings(before as FeedbackBefore | null), [restoreSettings]);
  // The generative loop (owner, 11-27: "use that guidance on future sites"; 11-30: "reach the engine and drive change for
  // other parcels"): every engine applies the parcel's own notes and the lessons that reach it itself (releases
  // feedback-steer-sf-1, -th-1 and -mf-1) and reports what it applied; the 'feedback-engine' line shows that report.
  const sceneKey = scene?.identity.key ?? null;
  const [locatedCamera, setLocatedCamera] = useState<{
    revision: string; at: [number, number]; target: [number, number]; label: string;
  } | null>(null);
  const handleSceneSelection = useCallback((ids: string[]) => {
    if (!sceneKey) return;
    setSceneSelection(prev => (prev && prev.key === sceneKey && prev.ids.length === ids.length && prev.ids.every((id, i) => id === ids[i])
      ? prev
      : { key: sceneKey, ids }));
  }, [sceneKey]);
  // the zoning height control the section draws: the record's limit, and its plane where it states one
  const sectionHeightControl = useMemo(() => {
    if (!plannerCtx) return null;
    const hp = plannerContextToDesignContext(plannerCtx).heightPlane;
    return {
      maxHeightFt: plannerCtx.solver_brief.hard_constraints.max_height_ft ?? null,
      plane: hp?.heightAtSetbackFt != null && hp.slopeHorizontal != null && hp.slopeVertical != null
        ? { heightAtSetbackFt: hp.heightAtSetbackFt, slopeHorizontal: hp.slopeHorizontal, slopeVertical: hp.slopeVertical, ...(hp.law ? { law: hp.law } : {}) }
        : null,
    };
  }, [plannerCtx]);
  // a save refused for want of an account: the planner offers sign-in where the user is
  const needsSignIn = !!versionSaved && !versionSaved.ok && saveVersionAskedRef.current && savedPlansError === SIGN_IN_REQUIRED_MSG;
  // what the Export menu and the sheets call the scheme on screen
  const exportSchemeName = draftMode ? 'Unpriced study (default assumptions)'
    : (publishedOptionId && schemeNames(mfCandidates).get(publishedOptionId)) || 'Current plan (not a saved option)';
  const sheetsTitle = useMemo(() => {
    // the site data table: the scheme's own figures, as the header states them
    const acres = mappedAcres ?? (typeof parcel.deeded_acres === 'number' ? parcel.deeded_acres : null);
    const units = metrics?.totalUnits ?? null;
    const stalls = metrics?.stallsDrawn ?? metrics?.stallsProvided ?? null;
    const n = (v: number, d = 0) => v.toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d });
    const data: Array<{ label: string; value: string }> = [];
    if (parcel.zoning) data.push({ label: 'Zoning', value: String(parcel.zoning) });
    if (acres) data.push({ label: 'Site area', value: `${n(acres, 2)} ac` });
    if (units) data.push({ label: detachedSfOnSheet ? 'Lots' : 'Homes', value: n(units) });
    if (units && acres) data.push({ label: 'Density', value: `${n(units / acres, 1)} per acre` });
    // a subdivision's count is the engine's lot count; the massing metrics carry none
    if (!units && sfV1OnSheet && sfV1Summary) {
      data.push({ label: 'Lots', value: n(sfV1Summary.lots) });
      // on a site with land held out, the gross figure is on the site area printed above it, and the engine's is named
      const both = grossAndNetDensity(sfV1Summary.lots, siteAcreage, sfV1Summary.densityDuAc);
      if (both) data.push({ label: 'Density', value: `${n(both.gross, 1)} per acre gross · ${n(both.net, 1)} on ${n(siteAcreage.planning!, 2)} ac net of held land` });
      else if (sfV1Summary.densityDuAc != null) data.push({ label: 'Density', value: `${n(sfV1Summary.densityDuAc, 1)} per acre` });
    } else if (!units && thV3OnSheet && thV3Summary) {
      data.push({ label: 'Homes', value: n(thV3Summary.homes) });
      if (thV3Summary.homesPerAcre != null) data.push({ label: 'Density', value: `${n(thV3Summary.homesPerAcre, 1)} per acre` });
    }
    if (!detachedSfOnSheet && !thV3OnSheet && metrics?.totalBuiltSF) data.push({ label: 'Gross floor area', value: `${n(metrics.totalBuiltSF)} sf` });
    if (!detachedSfOnSheet && !thV3OnSheet && metrics?.achievedFAR) data.push({ label: 'Floor area ratio', value: n(metrics.achievedFAR, 2) });
    if (!detachedSfOnSheet && !thV3OnSheet && metrics?.siteCoveragePct) data.push({ label: 'Building coverage', value: `${n(metrics.siteCoveragePct)}%` });
    // Townhome guest parking lives in decision rows — do not invent a total-stalls SITE DATA line.
    if (stalls && !thV3OnSheet) data.push({ label: 'Parking', value: `${n(stalls)} stalls${units ? ` · ${n(stalls / units, 2)} per home` : ''}` });
    return { project: sheetTitle.project, subtitle: sheetTitle.subtitle, date: sheetTitle.date, notes: sheetTitle.notes, data: seedViewOn ? [] : data };
  }, [sheetTitle, mappedAcres, parcel.deeded_acres, parcel.zoning, metrics, detachedSfOnSheet, seedViewOn, sfV1OnSheet, sfV1Summary, thV3OnSheet, thV3Summary, siteAcreage]);
  // The sheet's picture: the ground it shows, rendered from above from the
  // same model the 3D view draws. Loaded when a sheet first asks for it.
  const archStyle = useArchStyle();
  const sheetModelData = useMemo(() => {
    let cached: Promise<import('./ui/massingData').MassingData> | null = null;
    let access: typeof routeBreakRef.current = null;
    const build = async () => {
      if (!scene) throw new Error('no scene');
      const [{ buildMassingData }, { ringIn3857 }] = await Promise.all([import('./ui/massingData'), import('./ui/parcelRing')]);
      // the same inputs the 3D view builds its model from (Massing3D -> RenderView), so the Grading view, the Utilities
      // view and the pro forma read the very ground the 3D draws (owner, 12-08: "Is everything working together and
      // tieing out?"; 0 Hills Ln's 3D earthwork read 3% off the Grading view's without the front edges and access break)
      const parcelRing = ringIn3857((isValidParcel(parcel) ? parcel.geometry : undefined) as import('geojson').Polygon | import('geojson').MultiPolygon | undefined)
        ?? (scene.parcel?.polygons[0]?.[0] ? scene.parcel.polygons[0][0].map(p => scene.frame.fromFeet(p)) : undefined);
      const envelopeRing = envelopeMeters?.coordinates?.[0];
      return buildMassingData(displayElements, {
        style: archStyle,
        ...(pedestrianFrontage ? { pedestrianFrontage } : {}),
        ...(parcelRing ? { parcelRing } : {}),
        ...(envelopeRing ? { envelopeRing } : {}),
        ...(routeBreakRef.current ? { accessBreak: routeBreakRef.current } : {}),
        ...(neighbors?.buildings ? { contextBuildings: neighbors.buildings } : {}),
        ...(neighbors?.parcels ? { contextParcels: neighbors.parcels } : {}),
        ...(neighbors?.roads ? { contextRoads: neighbors.roads } : {}),
        frontEdges: (edgeClassifications ?? []).filter(e => e.type === 'front' && e.edge.length >= 2).map(e => [e.edge[0], e.edge[1]] as never),
        treePoints: scene.landscape.trees.map(t => ({ at: scene.frame.fromFeet(t.at), radiusM: t.radiusFt * 0.3048 })),
        ...(topo ? { topo } : {}),
      });
    };
    return () => {
      const route = routeBreakRef.current;
      if (!cached || route !== access) {
        access = route;
        const pending = build();
        cached = pending;
        void pending.catch(() => { if (cached === pending) cached = null; });
      }
      return cached;
    };
  }, [scene, displayElements, neighbors, archStyle, topo, parcel, envelopeMeters, edgeClassifications, pedestrianFrontage]);
  // SPD-5 / NUM-11 / GP-8 step 1: one grade per plan revision for every workspace reader (takeoff, Grading,
  // designed streets, section). Passing this grade into the 3D waits on ground-mesh step 7.
  const readPlanGrade = useMemo(
    () => createPlanGradeReader({
      readData: () => sheetModelData(),
      revision: () => scene?.identity.planRevision ?? null,
    }),
    [sheetModelData, scene?.identity.planRevision],
  );
  // The Profile tab's designed streets (audit 99ebcc9, item 3): the same grading the 3D view and the section stand on
  // (terrain gradeMassingSite on this model), listed station by station with its checks, for this plan revision.
  const [designedStreets, setDesignedStreets] = useState<{ revision: string | null; reports: import('./render3d/streetProfileReport').DesignedStreetReport[]; earthwork?: import('./render3d/streetProfileReport').Earthwork | null } | null>(null);
  // one reader for the Profile tab and sheet A-04: the designed streets and the earthwork of the 3D view's grading
  type DesignedStreets = { revision: string | null; reports: import('./render3d/streetProfileReport').DesignedStreetReport[]; earthwork?: import('./render3d/streetProfileReport').Earthwork | null };
  const readDesignedStreets = useCallback(async (): Promise<DesignedStreets | null> => {
    if (!scene || !topo) return null;
    const [{ designedStreetReports }, { gradedEarthwork }, { data, grade }] = await Promise.all([
      import('./render3d/streetProfileReport'),
      import('./render3d/gradingReport'),
      readPlanGrade(),
    ]);
    const lanes = new Set((data.streetLines ?? []).filter(l => l.privateLane).map(l => l.id));
    const names = (id: string) => String(displayElements.find(e => e.id === id)?.name ?? 'Street');
    // the earthwork of the same grading, from the one takeoff the Grading view and the pro forma use (pavement sections included)
    const earthwork = grade && data.terrain ? gradedEarthwork(data.terrain, grade.terrain, data.polygons, grade) : null;
    return {
      revision: scene.identity.planRevision ?? null,
      reports: grade?.profiles?.length && data.terrain ? designedStreetReports(grade.profiles, data.terrain.zeroFt, names, lanes) : [],
      earthwork,
    };
  }, [scene, topo, readPlanGrade, displayElements]);
  useEffect(() => {
    if (dockTab !== 'profile' || !scene || !topo) return;
    let live = true;
    readDesignedStreets().then(d => { if (live) setDesignedStreets(d); }).catch(err => {
      console.warn('[profile] the designed streets could not be read', err);
      if (live) setDesignedStreets(null);
    });
    return () => { live = false; };
  }, [dockTab, scene, topo, readDesignedStreets]);
  // what the takeoff below is measured on, and the one it last finished for: pricing waits for the takeoff of the plan
  // as it stands, so a plan is not priced without it and then again with it (tie-out 9: 1023 21st Ave N, $139.4M then $131.5M)
  // a new token whenever one of the takeoff's inputs is new
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const takeoffBasis = useMemo(() => ({}), [scene, topo, sheetModelData, frontageLocal]);
  const [takeoffMeasured, setTakeoffMeasured] = useState<object | null>(null);
  const singleDriveFt = sfV1OnSheet && sfV1Summary?.lots === 1 && takeoffMeasured === takeoffBasis
    && siteChecks?.revision === scene?.identity.planRevision ? siteChecks?.singleDriveFt : undefined;
  const driveNote = driveLengthNote(singleDriveFt, sfV1Summary?.notes);
  // Same gradeSite walls the 3D mesh draws → face SF for sitework retaining-wall construction
  useEffect(() => {
    if (!scene || !topo) { setRetainingWallTakeoffQty(null); setDrivewayScreen(null); setPedestrianPlan(null); setSiteChecks(null); return; }
    let live = true;
    (async () => {
      try {
        const [{ planTakeoff }, { finishedWalkRings }, { data, grade }] = await Promise.all([
          import('./render3d/planTakeoff'),
          import('./render3d/walkGrading'),
          readPlanGrade(),
        ]);
        if (live) {
          const revision = scene.identity.planRevision ?? null;
          const toPlan = data.fromLocal;
          const states = new Map(grade?.entries?.map(e => [e.id, e]));
          const { walkPathRings, COURT_WALK_ID_PREFIX } = await import('./ui/architecture/townCourtWalk');
          const courtWalks = toPlan ? (data.walks ?? [])
            .filter(w => String(w.id ?? '').startsWith(COURT_WALK_ID_PREFIX) && w.path.length >= 2)
            .map(w => ({
              id: String(w.id),
              kind: 'public' as const,
              rings: walkPathRings(w.path.map(p => [p[0] ?? 0, p[1] ?? 0]), w.widthM).map(r => r.map(toPlan)),
            }))
            .filter(w => w.rings.some(r => r.length >= 3)) : [];
          setPedestrianPlan(toPlan ? { revision, frontageGaps: grade?.frontageWalkGaps ?? 0,
            walks: [
              ...(grade?.finishedWalks ?? []).map(w => ({ id: w.id, kind: w.kind, rings: finishedWalkRings(w).map(r => r.map(toPlan)) })),
              ...courtWalks,
            ],
            entries: (data.entrySite?.entries ?? []).map(({id, door}) => ({
              id, at: toPlan(door.at), connected: states.get(id)?.state === 'connected',
              reason: states.get(id)?.reason ?? 'No modeled route from this threshold.',
            })),
          } : null);
          const drives = grade?.frontage?.drives ?? [];
          setDrivewayScreen(drives.length ? { revision: scene.identity.planRevision ?? null,
            maxPct: Math.round(Math.max(...drives.map(d => d.maxGrade)) * 1000) / 10, limitPct: DRIVE_LIMIT_PCT } : null);
        }
        // one reading of the plan's quantities for the pro forma and the tie-out tests (render3d/planTakeoff)
        const edges = frontageLocal(data);
        const { walls: takeoff, earth, moved, utilities, quantities } = planTakeoff(data, grade, scene.buildings, edges);
        const path = utilities?.singleDriveFt != null ? utilities.sewer.laterals[0]?.path : undefined;
        // dev only: the quantity the pro forma is sent, to check it against the Grading view's
        if (import.meta.env.DEV) (window as unknown as { __proformaEarthwork?: unknown }).__proformaEarthwork = { revision: scene.identity.planRevision ?? null, earthworkCy: moved, wallFaceSf: takeoff.face_sf, earth };
        const coverage = utilities && serviceCoverage(utilities);
        if (live) setSiteChecks({ revision: scene.identity.planRevision ?? null, cutCy: earth?.cutCy ?? 0, fillCy: earth?.fillCy ?? 0,
          singleDriveFt: utilities?.singleDriveFt,
          driveRoute: path ? { path, start: edges.length ? 'frontage' : 'street' } : undefined,
          assumedPrivate: coverage?.assumedPrivate ?? 0,
          served: coverage?.served ?? null, buildings: coverage?.buildings ?? data.polygons.filter(q => q.building).length });
        if (live) setRetainingWallTakeoffQty(quantities ? { revision: scene.identity.planRevision ?? null, ...quantities } : null);
        if (live) setTakeoffMeasured(takeoffBasis);
      } catch (err) {
        console.warn('[financials] retaining-wall takeoff from gradeSite failed', err);
        if (live) { setRetainingWallTakeoffQty(null); setDrivewayScreen(null); setPedestrianPlan(null); setSiteChecks(null); setTakeoffMeasured(takeoffBasis); }
      }
    })();
    return () => { live = false; };
    // takeoffBasis changes exactly when scene, topo, sheetModelData or frontageLocal does
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [takeoffBasis, readPlanGrade]);
  // The proforma of the plan on the sheet (platform financials, 11-30): priced by the engine on request, again when the
  // options change; the plan's own count is the drawn one, the panel shows the financed count beside it
  const fitBasisKey=scene&&!seedViewOn&&!activeHome&&!apartmentBriefLoading
    ? `${scene.identity.key}|${scene.identity.planRevision}|${apartmentBriefKey}` : null;
  const apartmentFit=useMemo(()=>fitBasisKey&&scene&&metrics?.totalUnits
    ? apartmentFitTakeoff(scene,metrics.totalUnits) : null,[fitBasisKey,scene,metrics?.totalUnits]);
  // One home count (MAX-3): the plan's count, never the plates' lower count. A shortfall is named, with the rooms that take the homes.
  // the floor schedule the sentence reads is the one the evidence list and the Financials' plates column read
  const floorSchedule=useMemo(()=>fitBasisKey&&scene&&metrics?.totalUnits?floorScheduleCheck(scene):null,[fitBasisKey,scene,metrics?.totalUnits]);
  const floorEvidenceId = useMemo(() => apartmentFloorEvidenceId(APARTMENT_FIT_METHOD, floorSchedule, apartmentFit), [floorSchedule, apartmentFit]);
  const homeCount=useMemo(()=>floorSchedule&&metrics?.totalUnits?homeCountReading(floorSchedule,metrics.totalUnits):null,[floorSchedule,metrics?.totalUnits]);
  const plateNote=homeCount&&!homeCount.agrees?homeCount.sentence:null;
  // the plan as the pro forma reads it; the takeoff counts only when it was measured on this revision (api/financialsSheet)
  const financialsSheet = useMemo(() => financialsSheetOf({
    elements, metrics, mappedAcres, townhomeGeometryOnSheet, lineage: planLineage,
    sfV1Summary: sfV1OnSheet ? sfV1Summary : null,
    thV3Summary: thV3OnSheet ? thV3Summary : null,
    takeoff: retainingWallTakeoffQty && retainingWallTakeoffQty.revision === scene?.identity.planRevision ? retainingWallTakeoffQty : null,
  }), [sfV1OnSheet, sfV1Summary, thV3OnSheet, thV3Summary, townhomeGeometryOnSheet, metrics, planLineage, retainingWallTakeoffQty, elements, mappedAcres, scene?.identity.planRevision]);
  // the mix the buildings carry, as the headline reads it, beside the mix the proforma finances
  const financialsDrawnMix = useMemo(() => {
    if (financialsSheet?.kind !== 'mf') return null;
    const rows = reconcileUnitMix(elements.filter(el => el.type === 'building'), metrics?.totalUnits).rows.filter(r => r.units > 0);
    return rows.length ? Object.fromEntries(rows.map(r => [r.type, r.units])) as Record<string, number> : null;
  }, [financialsSheet, elements, metrics]);
  // The last pricing answer's home count, used only when this plan does not already say what limits it. Cleared with
  // the revision so one plan's maximum never authorizes the next plan's mix.
  const [answerMaximum, setAnswerMaximum] = useState<{ homes: number; binding: string | null } | null>(null);
  const countLimitHomes = planLineage?.countLimits?.homes ?? null;
  const drawnMixMaximum = countLimitHomes ?? answerMaximum?.homes ?? null;
  const drawnMixLimitedBy = planLineage?.countLimits?.binding ?? answerMaximum?.binding ?? null;
  const drawnMixDecision = useMemo(() => (
    financialsSheet?.kind === 'mf'
      ? drawnMixToPrice({ drawnUnits: financialsSheet.units, drawnMix: financialsDrawnMix, maximumHomes: drawnMixMaximum, ...(drawnMixLimitedBy ? { limitedBy: drawnMixLimitedBy } : {}) })
      : { mix: null, gap: null }
  ), [financialsSheet, financialsDrawnMix, drawnMixMaximum, drawnMixLimitedBy]);
  const drawnMixGap = drawnMixDecision.gap;
  // The request gains the drawn mix only when that mix will be sent. A plan under the maximum keeps today's request.
  const pricingSheet = useMemo(
    () => pricingSheetWithDrawnMix(financialsSheet, financialsDrawnMix, drawnMixMaximum, drawnMixLimitedBy),
    [financialsSheet, financialsDrawnMix, drawnMixMaximum, drawnMixLimitedBy],
  );
  const [financialsOpt, setFinancialsOpt] = useState<FinancialsOptions>({ hold_years: 5, refinance: true, use_market_stats: true });
  // Design-first (owner, 12-01): only a completed design is priced, and a result belongs to one revision. Two designs
  // with the same units and GSF but different geometry are different revisions, so they never share a result.
  const planRevisionForPricing = scene?.identity.planRevision ?? null;
  // a first layout the engine has not finished comparing is not a completed design: nothing prices it (firstLayout.ts)
  const designDrawing = isGenerating || isGeneratingLots || plannerLoading || automaticMassing || !!optionOpening || placeholderOnSheet;
  const takeoffMissing = draftMode ? ['verified design context'] : takeoffGaps(financialsSheet as TakeoffSheet | null);
  const designState = designStateOf({ hasTakeoff: !!financialsSheet, drawing: designDrawing, revision: planRevisionForPricing, gaps: takeoffMissing });
  const designReady = designState === 'ready';
  // The floor study can change even when the plan revision stays the same.
  const linkedBuildings = useMemo(() => scene && apartmentFit && floorSchedule
    ? apartmentFloorLinks(apartmentFit.ledger, floorSchedule, scene.buildings) : new Map<string, string>(),
  [scene, apartmentFit, floorSchedule]);
  const floorLinkKey = fitBasisKey && !designDrawing && !draftMode && !planStale && !compileBlocked && !classicDrawing
    && !editMode && !(homesOpen && homesAvailable) ? `${fitBasisKey}|${floorEvidenceId}` : null;
  const linkedBuilding = floorJump && floorJump.key === floorLinkKey ? linkedBuildings.get(floorJump.id) : null;
  const currentFloor = floorJump && linkedBuilding && (projectTab === 'financials' || (viewMode === '2d'
    && sceneSelectedIds.length === 1 && sceneSelectedIds[0] === linkedBuilding)) ? floorJump.id : null;
  // A discarded selection must not reappear after undo, a new plan or a manual building selection.
  useEffect(() => { if (floorJump && !currentFloor) setFloorJump(null); }, [floorJump, currentFloor]);
  const apartmentFocus = currentFloor && floorJump && linkedBuilding && projectTab === 'planner'
    ? { ids: [linkedBuilding], token: floorJump.token, exclusive: true } : null;
  const fitPriceControl=(view: 'planner' | 'financials') => apartmentFit&&!draftMode&&!optionOpening&&<section className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm" data-testid="apartment-fit-pricing" data-fit-build={BUILD_SHA} data-fit-revision={scene?.identity.planRevision ?? undefined} data-fit-method={APARTMENT_FIT_METHOD} data-fit-evidence={floorEvidenceId}>
    <p className="font-semibold text-slate-800">Apartment test fit</p>
    <p className="text-xs text-slate-600" data-testid="home-count">{homeCount?.sentence??`${apartmentFit.planUnits.toLocaleString()} homes`}</p>
    <ApartmentFitLedger fit={apartmentFit} countSaid={!!homeCount} schedule={floorSchedule}
      navigation={projectTab !== view || !floorLinkKey ? null : {
        buildings: linkedBuildings, selectedId: currentFloor, destination: view === 'planner' ? 'financials' : 'planner',
        open: id => {
          const building = linkedBuildings.get(id);
          if (!building) return;
          if (view === 'financials') {
            setViewMode('2d');
            handleSceneSelection([building]);
          }
          setProjectTab(view === 'planner' ? 'financials' : 'planner');
          setFloorJump({ key: floorLinkKey, id, token: ++planFocusSeq.current });
        },
      }} />
    <p className="text-[11px] text-slate-500">Fit basis · {plainSource(APARTMENT_FIT_METHOD)} · plan {scene?.identity.planRevision ?? 'draft'} · build {BUILD_SHA}</p>
    <p className="text-xs text-slate-600">{apartmentBrief
      ? `Planner Context · ${feetAndInches(apartmentBrief.corridorFt)} hallway`
      : 'Concept circulation defaults · no matching compiled dimensions'}</p>
    <p className="mt-1 text-xs text-slate-600">Room-fit studies do not replace the site program in underwriting. A separate fit-backed option requires measured circulation, access and parking evidence.</p>
  </section>;
  financialsSheetRef.current = financialsSheet as FinancialsSheet | null;
  // Priced when someone is looking at the figures: the dock's Financials tab, the Financials or Overview tab, or the
  // Financial impact card beside the plan. Again when the plan or the options change while they are shown, once the
  // change settles (quick edits coalesce into one request; a drag ticking the figures is not priced mid-move).
  const impactShown = projectTab === 'planner' && !impactCollapsed && !!financialsSheet && !(homesOpen && homesAvailable);
  // the planner finished a plan: the proforma prices it straight away, whichever tab is open, so the Overview and
  // Financials have it ready (owner, 12-01: "kick off the render and financials once the site planner completes")
  const planSettled = !!financialsSheet && !isGenerating && !isGeneratingLots && !plannerLoading;
  const pricingWanted = designReady && ((dockOpen && dockTab === 'financials') || projectTab === 'financials' || projectTab === 'overview' || impactShown || planSettled);
  // Priced once, when the plan is final and its takeoff is in (site audit 12-10, tie-out 9: "One parcel open prices the
  // plan up to nine times, including a superseded plan"): 2400 W Heiman's first 10-home layout was priced while the
  // engine was still comparing layouts, and its 43-lot plan before its homes and its takeoff were on it
  const homesPending = starterReport?.parcel === parcelIdStr && (!!starterReport.pending
    || (!!starterReport.skipped?.includes('height limit') && !homeHistory && heightStories?.fid !== contextOgcFid));
  const takeoffReady = !scene || (topo ? takeoffMeasured === takeoffBasis : topoAnswered === contextOgcFid);
  const { financials, financialsKey, financialsCurrent, runFinancials, landState } = usePlanPricing({
    ogcFid: contextOgcFid, revision: planRevisionForPricing, sheet: pricingSheet, options: financialsOpt,
    designState, wanted: pricingWanted, planFinal: !engineWorkNow && !homesPending, takeoffReady,
  });
  // the result the impact card and Overview may show: only one that belongs to the plan on the sheet now
  // One financial answer (audit db04c14): the detailed model the Financials tab runs, computed here on the same
  // database inputs and the same case edits, feeds Overview and the Financial impact panel too
  const [finSources, setFinSources] = useState<{ fid: number; state: SourcesState } | null>(null);
  const scenarioPlanKey = planRevisionForPricing ?? (financialsSheet ? pricingIdentity({ ogcFid: contextOgcFid, revision: sceneSchemeId, takeoff: financialsSheet, options: {} }) : null);
  const { restoreLegacy, current: v5Current, rental: v5Overrides, sale: fsOverrides, setCurrent: setV5Current,
    setRental: setV5Overrides, setSale: setFsOverrides } = usePlanScenario(contextOgcFid, scenarioPlanKey, financialsSheet?.kind === 'mf');
  const pricedFin = financialsCurrent.status === 'done' && financialsCurrent.data?.available ? financialsCurrent.data : null;
  useEffect(() => { setAnswerMaximum(null); }, [planRevisionForPricing]);
  useEffect(() => {
    if (countLimitHomes != null) return;
    const program = pricedFin?.unit_program;
    if (!program) return;
    const known = [program.units, program.units_engine].filter((n): n is number => typeof n === 'number' && Number.isFinite(n));
    if (!known.length) return;
    const homes = Math.max(...known);
    const binding = program.binding ?? null;
    setAnswerMaximum(prev => prev?.homes === homes && prev.binding === binding ? prev : { homes, binding });
  }, [pricedFin, countLimitHomes]);
  // The Grading tab: the cut/fill measured on the 3D's own finished surface, with the engine's figures beside it, priced at the
  // pro forma's earthwork and wall rates when it has run (owner, 12-07: "build it")
  const [gradingState, setGradingState] = useState<GradingState>({ status: 'idle' });
  const gradingRates = useMemo(() => gradingRatesOf(pricedFin?.budget), [pricedFin]);
  const gradingWanted = viewMode === 'grading' || viewMode === 'utilities' || (showGrading && viewMode === '2d');
  // the Utilities view: water, sewer and electric laid out on the same graded surface (owner, 12-08)
  const [utilitiesState, setUtilitiesState] = useState<UtilitiesState>({ status: 'idle' });
  const siteworkAllowance = useMemo(() => {
    const line = pricedFin?.budget?.find(l => /^sitework$/i.test(l.line));
    return line?.rate != null && line.qty ? { perLot: line.rate, lots: line.qty } : null;
  }, [pricedFin]);
  // an apartment plan's pro forma prices one all-in hard cost per GSF, sitework included: the Utilities view says so
  // instead of claiming its quantities are priced (the engine's mf branch adds no itemized sitework, rightly: it would
  // count twice)
  const allInHardCost = useMemo(() => {
    const line = pricedFin?.budget?.find(l => /^hard cost \(gc contract, all in\)$/i.test(l.line));
    return line?.rate != null && line.qty ? { perGsf: Number(line.rate), gsf: Number(line.qty) } : null;
  }, [pricedFin]);
  // what the pro forma priced from the plan's utilities (itemized sitework), to tie the Utilities view to it
  const pricedUtilities = useMemo(() => {
    const qty = (re: RegExp) => { const l = pricedFin?.budget?.find(b => re.test(b.line)); return l?.qty != null ? Number(l.qty) : null; };
    const water = qty(/^water main$/i), sewer = qty(/^sewer main$/i);
    return water != null || sewer != null ? { waterMainLf: water, sewerMainLf: sewer, total: null } : null;
  }, [pricedFin]);
  useEffect(() => {
    if (!gradingWanted) return;
    if (!scene || !topo) {
      const reason = topo ? 'no plan on the sheet' : 'terrain data is unavailable for this parcel';
      setGradingLayer(null); setGradingState({ status: 'error', reason }); setUtilitiesState({ status: 'error', reason }); return;
    }
    let live = true;
    setGradingState({ status: 'loading' });
    if (viewMode === 'utilities') setUtilitiesState({ status: 'loading' });
    (async () => {
      try {
        const [{ gradingReport }, { gradingOverlay }, { data, grade }] = await Promise.all([
          import('./render3d/gradingReport'),
          import('./render3d/gradingOverlay'),
          readPlanGrade(),
        ]);
        if (!grade || !data.terrain) { if (live) setGradingState({ status: 'error', reason: 'the plan has no graded surface' }); return; }
        const report = gradingReport({
          existing: data.terrain, grade, polygons: data.polygons, walks: data.walks, lotCount: data.lots.length,
          ...(data.parcelRing ? { site: data.parcelRing } : {}),
          ...(data.padElevationFt ? { enginePadFt: data.padElevationFt } : {}),
          engine: sfV1OnSheet ? sfV1Summary?.engineGrading ?? null : null,
          name: (id: string) => String(displayElements.find(e => e.id === id)?.name ?? id).replace(/ · .*$/, ''),
          ...(gradingRates ? { rates: gradingRates } : {}),
        });
        if (import.meta.env.DEV) {
          const kinds: Record<string, number> = {};
          for (const q of data.polygons) { const k = (q.building ? 'building' : q.kind ?? '?'); kinds[k] = (kinds[k] ?? 0) + 1; }
          Object.assign(window as unknown as Record<string, unknown>, { __gradingReport: report,
            __gradingModel: { polygons: data.polygons.length, kinds, walks: data.walks?.length ?? 0, streetLines: data.streetLines?.length ?? 0, parcel: data.parcelRing?.length ?? 0, drawn: displayElements.length } });
        }
        if (live) setGradingState({ status: 'done', report });
        if (viewMode === 'utilities') {
          const [{ planUtilities }, { fetchSiteRates }] = await Promise.all([import('./render3d/siteTakeoff'), import('./api/siteRates')]);
          const label = (id: string) => String(displayElements.find(e => e.id === id)?.name ?? id).replace(/ · .*$/, '');
          const plan = planUtilities(data, grade, label, frontageLocal(data), (id: string) => scene?.buildings.find(b => b.id === id && b.use === 'apartments')?.units?.value ?? null);
          const rates = await fetchSiteRates();
          if (import.meta.env.DEV) (window as unknown as { __utilitiesPlan?: unknown }).__utilitiesPlan = plan ? { revision: scene.identity.planRevision ?? null, quantities: plan.quantities } : null;
          if (live && plan) setUtilitiesState({ status: 'done', report, plan, rates: rates?.rates ?? null, sitework: siteworkAllowance, priced: pricedUtilities, allInHardCost });
        }
        const fromLocal = data.fromLocal;
        if (live) setGradingLayer(fromLocal ? gradingOverlay(report, p => fromLocal(p)) : null);
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        if (live) { setGradingState({ status: 'error', reason }); setUtilitiesState({ status: 'error', reason }); }
      }
    })();
    return () => { live = false; };
  }, [gradingWanted, viewMode, scene, topo, readPlanGrade, sfV1OnSheet, sfV1Summary, displayElements, gradingRates, siteworkAllowance, pricedUtilities, allInHardCost, frontageLocal]);
  const sourcesWanted = proformaSourcesWanted({ projectTab, dockOpen, dockTab, townhome: financialsSheet?.kind === 'th' && !!thParking });
  useEffect(() => {
    if (!sourcesWanted || contextOgcFid == null || !pricedFin || finSources?.fid === contextOgcFid) return;
    const fid = contextOgcFid;
    setFinSources({ fid, state: { status: 'loading' } });
    fetchProformaSources(fid).then(data => setFinSources(p => (p?.fid === fid ? { fid, state: { status: 'done', data } } : p)))
      .catch(e => setFinSources(p => (p?.fid === fid ? { fid, state: { status: 'error', error: e instanceof Error ? e.message : String(e) } } : p)));
  }, [sourcesWanted, contextOgcFid, pricedFin, finSources?.fid]);
  const sourcesForParcel = finSources?.fid === contextOgcFid ? finSources.state : undefined;
  /** Market line for OM decks — municipality / county / comps, never invented. */
  const omMarketLabel = useMemo(() => {
    const src = sourcesForParcel?.status === 'done' ? sourcesForParcel.data : null;
    return dealMarketLabel({
      municipalityName: parcel.municipality_name ?? null,
      county: src?.parcel?.county ?? null,
      address: parcel.address ?? null,
      metro: src?.market?.[0]?.market ?? src?.market_rent?.[0]?.market ?? null,
    });
  }, [parcel.municipality_name, parcel.address, sourcesForParcel]);
  // Reporting only. Use the current answer after usePlanPricing has checked its revision.
  const apartmentCheck = useMemo(() => financialsSheet?.kind === 'mf' ? reconcileApartments({
    homes: financialsSheet.units, planMix: financialsDrawnMix, floors: floorSchedule, fit: apartmentFit, price: pricedFin,
  }) : null, [financialsSheet, financialsDrawnMix, floorSchedule, apartmentFit, pricedFin]);
  const financialsPlatesMix = apartmentCheck?.platesMix ?? null;
  const apartmentNote = plateNote ? apartmentCheck?.details : apartmentCheck?.note;
  const financialsFloorNote = [plateNote, apartmentNote].filter(Boolean).join(' ') || null;
  const financeNote = [financialsFloorNote, drawnMixGap].filter((s): s is string => !!s).join(' ') || null;
  const selectedModel = useMemo(() => {
    if (!pricedFin || !financialsSheet?.units || !planRevisionForPricing || sourcesForParcel?.status !== 'done') return null;
    const identity = {
      parcelId: parcelIdStr, revision: planRevisionForPricing,
      optionId: savedRenderPlan?.parcel === parcelIdStr && savedRenderPlan.revision === planRevisionForPricing ? savedRenderPlan.id : publishedOptionId,
      product: financialsSheet.kind, takeoff: financialsSheet, engineVersion: pricedFin.version,
    };
    try {
      if (financialsSheet.kind === 'mf') {
        const planBasis = rentalBasis(pricedFin, sourcesForParcel.data, financialsSheet, mappedAcres ?? null, financeNote);
        const selected = selectedRentalScenario(planBasis, v5Current, v5Overrides);
        const receipt = createPublicationReceipt({ ...identity, floorEvidenceId, modelVersion: `${selected.basis.costLedger.version}/${BUILD_SHA}`, scenario: v5Current },
          [selected.basis.program, selected.cases, selected.basis.costLedger, v5Overrides]);
        return { kind: 'rental' as const, planBasis, selected, caseName: v5Current, receipt };
      }
      const specs = forSaleSpecs(pricedFin, sourcesForParcel.data, financialsSheet.units, financialsSheet.kind);
      const { values, limit } = forSaleCase(specs, fsOverrides);
      const receipt = createPublicationReceipt({ ...identity, modelVersion: `for-sale/${BUILD_SHA}`, scenario: 'Rolling build and sell' }, [values, fsOverrides]);
      return { kind: 'sale' as const, specs, values, limit, result: runForSale(values), receipt };
    } catch { return null; }
  }, [pricedFin, financialsSheet, sourcesForParcel, mappedAcres, financeNote, floorEvidenceId, v5Current, v5Overrides, fsOverrides, planRevisionForPricing, parcelIdStr, savedRenderPlan, publishedOptionId]);
  const saleBlockReason = selectedModel?.kind === 'sale' ? salePublicationBlock(selectedModel.values, selectedModel.result)
    : selectedModel?.kind === 'rental' ? selectedModel.selected.areaIssue ?? rentalInputIssue(selectedModel.selected.cases) : null;
  // The Homes table's price column (owner, 12-10: "All of the house information needs to work correctly"). The for-sale
  // model sells every home at one rate per heated sq ft, so a home's price is that rate times its own heated area; none
  // until the plan is priced.
  const homeRateNow = useMemo(() => {
    if (selectedModel?.kind !== 'sale' || saleBlockReason) return null;
    const basis = modeledSaleBasis(selectedModel.values);
    return basis.sf > 0 && basis.price > 0 ? basis.price / basis.sf : null;
  }, [selectedModel, saleBlockReason]);
  // a preview or a home change re-prices the plan; the rate last priced for this parcel stands in until it answers
  const [homeRateKept, setHomeRateKept] = useState<{ parcel: string; rate: number } | null>(null);
  useEffect(() => { if (homeRateNow != null) setHomeRateKept({ parcel: parcelIdStr, rate: homeRateNow }); }, [homeRateNow, parcelIdStr]);
  const homePricePerHeatedSf = homeRateNow ?? (homeRateKept?.parcel === parcelIdStr ? homeRateKept.rate : null);
  // SF-5 / LIVE-3: when the engine priced each house plan, the Homes table uses those prices (by heated sq ft)
  const homePriceByHeatedSf = useMemo(() => {
    const rows = salePricesByPlan(pricedFin);
    if (!rows?.length) return null;
    const m = new Map<number, number>();
    for (const r of rows) if (r.heatedSf > 0 && r.price > 0) m.set(r.heatedSf, r.price);
    return m.size ? m : null;
  }, [pricedFin]);
  const detailed = useMemo((): DetailedHeadline | null => {
    if (!selectedModel || saleBlockReason) return null;
    return selectedModel.kind === 'rental' ? selectedRentalHeadline(selectedModel.selected, selectedModel.caseName)
      : forSaleHeadline(selectedModel.values, selectedModel.limit, selectedModel.result);
  }, [selectedModel, saleBlockReason]);
  const detailedPending = sourcesWanted && !saleBlockReason && !!pricedFin && !detailed && sourcesForParcel?.status !== 'error';
  // the Financials view for a priced product shows from the moment pricing starts, so its tabs never swap (audit db04c14)
  const pricingInFlight = designReady && (financialsCurrent.status === 'loading' || financialsCurrent.status === 'idle');
  const showDetailedView = contextOgcFid != null && !!financialsSheet && (!!pricedFin || pricingInFlight);
  const [v5Tab, setV5Tab] = useState<SubTab>('Summary');
  useEffect(() => { setV5Tab('Summary'); }, [contextOgcFid]);
  const impactState: ImpactState = placeholderOnSheet ? { status: 'none', why: `${FIRST_LAYOUT_LABEL} It is priced when the engine finishes comparing it.` }
    : !financialsSheet || !designReady ? { status: 'none' }
    : financialsCurrent.status === 'loading' ? { status: 'loading' }
    : financialsCurrent.status === 'error' ? { status: 'error', error: financialsCurrent.error ?? 'unknown error' }
    : financials.status === 'done' && financials.key === financialsKey && financials.data
      ? (financials.data.available ? { status: 'done', result: financials.data } : { status: 'unavailable', reason: financials.data.reason })
    : pricingWanted && financials.status === 'done' ? { status: 'loading' }
    : { status: 'idle' };
  // Do not substitute the annual engine estimate when the selected scenario cannot be published.
  const visibleImpact: ImpactState = saleBlockReason ? { status: 'unavailable', reason: saleBlockReason } : impactState;
  const visibleFinancials = saleBlockReason
    ? { status: 'done' as const, data: { available: false as const, reason: saleBlockReason } }
    : financialsCurrent;
  // The saved baseline: the last version saved for this parcel, priced again under today's options so the two
  // figures share one set of assumptions. Its own request; a response for an older baseline or options is dropped.
  useEffect(() => { setImpactBaseline(readBaseline(parcelIdStr)); }, [parcelIdStr]);
  const [baselineFin, setBaselineFin] = useState<{ key: string; status: 'loading' | 'done' | 'error'; data: Financials | null; error?: string }>();
  const baselineKey = impactBaseline ? pricingKey(contextOgcFid, impactBaseline.sheet, financialsOpt) : null;
  const baselineSame = !!impactBaseline && sameSheet(impactBaseline.sheet, financialsSheet as FinancialsSheet | null);
  const baselineGapWhy = baselineGap(impactBaseline, financialsSheet as FinancialsSheet | null);
  useEffect(() => {
    if (!pricingWanted || impactState.status !== 'done' || !impactBaseline || !baselineKey || baselineSame || baselineGapWhy || contextOgcFid == null) return;
    const plan = financialsPlan(impactBaseline.sheet as Parameters<typeof financialsPlan>[0]);
    if (!plan) return;
    const key = baselineKey;
    const controller = new AbortController();
    setBaselineFin({ key, status: 'loading', data: null });
    fetchPlanFinancials(contextOgcFid, plan, financialsOpt, undefined, controller.signal)
      .then(data => { if (!controller.signal.aborted) setBaselineFin({ key, status: 'done', data }); })
      .catch(err => { if (!controller.signal.aborted) setBaselineFin({ key, status: 'error', data: null, error: String(err) }); });
    return () => controller.abort();
  }, [pricingWanted, impactState.status, impactBaseline, baselineKey, baselineSame, baselineGapWhy, contextOgcFid, financialsOpt]);
  const baselineState: BaselineState = baselineGapWhy ? { status: 'none', why: baselineGapWhy }
    : baselineSame ? { status: 'same' }
    : !baselineFin || baselineFin.key !== baselineKey || baselineFin.status === 'loading' ? { status: 'loading' }
    : baselineFin.status === 'error' ? { status: 'error', error: baselineFin.error ?? 'unknown error' }
    : baselineFin.data?.available ? { status: 'done', result: baselineFin.data }
    : { status: 'error', error: baselineFin.data ? financialsReasonText(baselineFin.data.reason) : 'no result' };
  const readSectionGround = useCallback(async (): Promise<import('./scene/sheetSvg').SectionGround | null> => {
    if (!scene) return null;
    const { data, grade } = await readPlanGrade();
    const existing = data.terrain;
    if (!existing) return null;
    return {
      at: point => {
        const [x = 0, y = 0] = data.toLocal(scene.frame.fromFeet(point));
        if (existing.outside(x, y) > 0) return null;
        return {
          existing: existing.heightAt(x, y) / METERS_PER_FOOT,
          assumed: grade?.grading ? grade.terrain.heightAt(x, y) / METERS_PER_FOOT : null,
        };
      },
      padsFt: new Map([...(grade?.pads ?? [])].map(([id, elevation]) => [id, elevation / METERS_PER_FOOT])),
      source: existing.source,
      grading: grade?.grading ?? null,
    };
  }, [scene, readPlanGrade]);
  const renderSheetUnderlay = useCallback(async (layout: import('./scene/sheetSvg').SheetLayout, widthPx: number): Promise<string> => {
    if (!scene) throw new Error('no scene');
    const [{ renderPlanImage }, data] = await Promise.all([import('./render3d/still'), sheetModelData()]);
    const a = data.toLocal(scene.frame.fromFeet([layout.ground.minX, layout.ground.minY]));
    const b = data.toLocal(scene.frame.fromFeet([layout.ground.maxX, layout.ground.maxY]));
    return renderPlanImage({ data, bounds: { minX: a[0] ?? 0, minY: a[1] ?? 0, maxX: b[0] ?? 0, maxY: b[1] ?? 0 }, widthPx });
  }, [scene, sheetModelData]);
  // the photoreal pass over the sheet's rendering: the picture goes to the app's own function
  const paintSheetView = useCallback(async (image: string): Promise<string> => {
    if (!scene) throw new Error('no scene');
    const { requestPhotoreal, describeScene } = await import('./render3d/photoreal');
    return (await requestPhotoreal({ image, view: 'aerial', style: archStyle, ...describeScene(scene) })).image;
  }, [scene, archStyle]);
  // true when the sheet's aerial picture stood on ground graded for it (the model says, not merely the presence of terrain data)
  const [sheetGraded, setSheetGraded] = useState(false);
  // the hero shot for the Overview and Renders (owner, 12-01: "more zoomed in"): the same model, the camera closer and lower
  const renderHeroView = useCallback(async (widthPx: number, heightPx: number): Promise<string> => {
    const [{ renderAerialImage }, data] = await Promise.all([import('./render3d/still'), sheetModelData()]);
    return renderAerialImage({ data, widthPx, heightPx, zoom: 2.1, elevationDeg: 15 });
  }, [sheetModelData]);
  const renderSheetView = useCallback(async (widthPx: number, heightPx: number): Promise<string> => {
    const [{ renderAerialImage }, data] = await Promise.all([import('./render3d/still'), sheetModelData()]);
    return renderAerialImage({ data, widthPx, heightPx, onGraded: setSheetGraded });
  }, [sheetModelData]);
  const contextState = resolveContextApplication({
    compiling: plannerLoading,
    blocked: generationBlocked,
    planStale,
    activeContext: plannerCtx,
    lineage: planLineage,
  });
  // where the code requires no parking (the Urban Zoning Overlay), the surface lot's land limits nothing: the plan is
  // measured against the ceiling with no parking land, for floor area and homes alike (1011 21st Ave N, 12-11)
  const { noParkingRequired: noParkingByCode } = parkingByCode(planLineage?.countLimits);
  // the plan on the sheet beside the precedent figures in the context panel (1011 21st Ave N, 12-11)
  const precedentPlanFacts = useMemo(() => {
    const homes = (scene?.buildings ?? []).filter(b => b.use === 'apartments' || b.use === 'townhome' || b.use === 'house');
    if (!homes.length) return null;
    const floors = homes.map(b => b.floors?.value).filter((v): v is number => typeof v === 'number' && v > 0);
    return { stories: floors.length ? Math.max(...floors) : null, coveragePct: metrics?.siteCoveragePct ?? null, buildings: homes.length };
  }, [scene, metrics?.siteCoveragePct]);
  // the plan's floor area over the ceiling that applies to how it parks (535 Main St)
  const planCapture = useMemo(() => captureBasis(metrics?.totalBuiltSF, maxBuildout, metrics?.parkingStrategy, noParkingByCode,
    metrics?.sizedBy, metrics?.parkingEdited), [metrics, maxBuildout, noParkingByCode]);
  const capturePct = planCapture?.pct ?? null;
  const statusInHeader = displayElements.length > 0 || generationBlocked;
  const basisSummary = useMemo(() => planBasisSummaryParts({
    basis: displayBasis,
    conditional: !statusInHeader && metrics?.conditional && !seedViewOn ? metrics.conditional : null,
    contextLabel: statusInHeader ? '' : contextStateLabel(contextState),
    capture: draftMode ? null : planCapture,
    surfaceMaxGsf: maxBuildout && !draftMode ? maxBuildout.max_gsf : null,
    noParkingRequired: noParkingByCode,
  }).filter(Boolean), [displayBasis, statusInHeader, contextState, maxBuildout, draftMode, metrics, seedViewOn, noParkingByCode, planCapture]);
  const basisTone: BasisTone =
    contextState === 'applied' || contextState === 'standards-direct' ? 'ok'
    : contextState === 'blocked' ? 'bad'
    : contextState === 'unavailable' ? 'neutral'
    : 'warn';

  // The parcel line in the canvas frame, for the access check (does a drive
  // reach the curb?). Same helper seeds ParkingFacility curb honesty (#285).
  const parcelRing3857 = useMemo(
    () => parcelRingInCanvasMeters(parcel?.geometry as Polygon | MultiPolygon | undefined),
    [parcel?.geometry],
  );
  // 2026-09-04 (Eric: "random parking, with no road to get to it") + field audit
  // 32a264a: curb requires a street-edge-connected drive network; a bay counts
  // as served only with a traversable trip on that network.
  // Placeholder frontage (front_edge_is_placeholder): never use the guessed
  // street edge as the strict curb — fall back to the parcel ring so live
  // parcels (667574 / 408571 / Herman / W Heiman) do not false-red to
  // NO_DRIVE_TO_STREET from placeholder geometry alone.
  const frontageIsPlaceholder = !!plannerCtx?.solver_brief.geometry.front_edge_is_placeholder
    || (planLineage?.flags ?? []).includes('frontage_geometry_is_placeholder_until_road_edge_upgrade');
  const accessFlags = useMemo(
    () => [...(planLineage?.flags ?? []), ...(plannerCtx?.solver_brief.geometry.front_edge_is_placeholder ? ['frontage_geometry_is_placeholder_until_road_edge_upgrade'] : [])],
    [planLineage?.flags, plannerCtx],
  );
  const accessProbe = useMemo(
    () => accessFinding({
      frontage,
      engineAccess,
      flags: accessFlags,
      drives: null,
    }),
    [frontage, engineAccess, accessFlags],
  );
  const streetEdgeForAccess = frontageIsPlaceholder ? null : (accessProbe?.frontageLine ?? null);
  // The plan's surface parking read in three steps: bays reached from the street, stalls fitted at 9 x 18 ft, and each
  // stall's own aisle screened (api/surfaceParkingRecord; the tie-out runs the same reading)
  const surfaceReading = useMemo(
    () => readSurfaceParking(displayElements, parcelRing3857, streetEdgeForAccess),
    [displayElements, parcelRing3857, streetEdgeForAccess],
  );
  const mfAccess = surfaceReading.access;
  // The stall-by-stall takeoff (audit 99ebcc9, C3): the bays mfAccess traced, laid out at 9 x 18 ft
  const stallTake = surfaceReading.takeoff;
  // The engine's basis line stands beside the drawn plan's measured access: where the drawn drives
  // reach no bay from the street, a "connected" claim in the basis is corrected in place (audit
  // 9379472 F2: 2611 W Heiman read "access connected" beside 0 reachable stalls).
  const basisShown = useMemo(() => {
    if (!displayBasis) return displayBasis;
    // a use the district permits but no engine draws is not a legal no (audit 9379472 F3, 2405 12th
    // Ave S: "not permitted as-of-right" stood beside "commercial is permitted here")
    if (unsupportedUse && /not permitted as-of-right/i.test(displayBasis)) {
      const label = unsupportedUse.replace(/_/g, ' ');
      return `${label.charAt(0).toUpperCase() + label.slice(1)} is permitted here, but no engine draws ${label} geometry yet — capacity shown, no plan`;
    }
    // where the code requires no parking, the engine's stall figures and parking-land clamp are not stated as its basis;
    // the engine's "110/108 stalls" named beside the stalls drawn and the code's requirement (api/surfaceParkingRecord)
    const basis = planBasisForParking(displayBasis, noParkingByCode) ?? displayBasis;
    return displayElements.some(e => e.id.startsWith('mfgen-')) ? planBasisInWords(reconcileBasisStalls(reconcileBasisAccess(basis, mfAccess), metrics), metrics) : basis;
  }, [displayBasis, displayElements, mfAccess, unsupportedUse, metrics, noParkingByCode]);
  // Street access as a finding with a next step: the reason, the frontage it concerns, what clears it.
  const access = useMemo(
    () => accessFinding({
      frontage,
      engineAccess,
      flags: accessFlags,
      drives: displayElements.some(e => e.id.startsWith('mfgen-')) ? mfAccess : null,
      // the engine reads no street: does a street the plan draws meet the frontage the parcel map shows?
      streetOnFrontage: engineAccess?.type === 'none' && planStreetMeets(displayElements, frontageLinesInPlanFrame(frontage)[0]),
    }),
    [frontage, engineAccess, accessFlags, displayElements, mfAccess],
  );
  // the engine's "none" beside mapped frontage the plan's street meets: two readings that disagree (NEW-2). The sheet
  // says so, the curb cut stays drawn, and the lots are not called landlocked on it.
  const accessConflict = access?.headline === ACCESS_READING_CONFLICT;
  const accessNote = accessBanner(engineAccess, frontage?.landlocked === true, accessConflict && frontage ? { frontageFt: frontage.total_frontage_ft } : null);
  const [showFrontage, setShowFrontage] = useState(false);
  // Where the route breaks (no curb, or stranded bays): the same two points mark
  // it on the plan and in the 3D review; gapFt is ground feet via scene.frame.
  // Placeholder frontage: aim the red mark at the parcel ring, not the guess.
  const routeBreak = useMemo(
    () => ((access?.headline === NO_DRIVE_TO_STREET || access?.headline === PARKING_NOT_REACHABLE)
      && displayElements.some(e => e.id.startsWith('mfgen-'))
      ? accessBreak(
        displayElements,
        parcelRing3857,
        frontageIsPlaceholder ? null : access.frontageLine,
        3,
        scene?.frame.distanceFt,
      )
      : null),
    [access, displayElements, parcelRing3857, scene, frontageIsPlaceholder],
  );
  routeBreakRef.current = routeBreak;
  // Curb-reachable stalls for KPIs / headline / A-01 when access cuts striped supply.
  const stallsUsable = surfaceReading.usable;
  // Display metrics: reachable is its own figure. Do not overwrite provided with
  // 0 when a schematic garage or incomplete drive graph fails curb reach —
  // that produced the live 535 Main "0/0" header over a modeled claim (P0).
  const facilityOnSheet = facilityOnSheetOf(displayElements);
  const surfaceReceipt = surfaceReading.evidence;
  const accessAwareMetrics = useMemo(
    () => withSurfaceParking(metrics, displayElements, surfaceReading),
    [metrics, displayElements, surfaceReading],
  );
  const stackEnabled = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('buildingStack') !== '0';
  const reviewContextId = planLineage?.contextId ?? plannerCtx?.context_id ?? null;
  const reviewFrontage = planLineage?.contextId && plannerCtx?.context_id && planLineage.contextId!==plannerCtx.context_id
    ? null : streetEdgeForAccess;
  const activeStackRevision = scene ? scene.identity.key + '|' + scene.identity.planRevision + '|' + apartmentBriefKey : null;
  const garageModelKey = activeStackRevision ? activeStackRevision + '|' + (reviewContextId ?? 'no-context') : null;
  const garageReviewOn = garageModelKey != null && garageReviewKey === garageModelKey;
  const stackOpenForPlan = activeStackRevision != null && activeStackRevision === stackRevision;
  const requestedGarageReview = stackOpenForPlan || garageReviewOn;
  const garageReview = useMemo<GarageReviewModel|null>(() => {
    if(!stackEnabled || !scene || !garageModelKey || !requestedGarageReview)return null;
    return {...buildStackParking(scene,displayElements,accessAwareMetrics??null,parcelRing3857,reviewFrontage),
      key:garageModelKey, contextId:reviewContextId, frontageLine:reviewFrontage,
      frontageSource:reviewFrontage?'mapped':'unavailable',streetBreak:reviewFrontage?routeBreak:null};
  },[stackEnabled,scene,garageModelKey,requestedGarageReview,displayElements,accessAwareMetrics,parcelRing3857,reviewFrontage,reviewContextId,routeBreak]);
  const sharedFloorId=parkingFloor?.key===garageModelKey?parkingFloor.id:null;
  const setSharedFloor = useCallback((id:string)=>{
    if(garageModelKey)setParkingFloor({key:garageModelKey,id});
  },[garageModelKey]);
  const openStack = useCallback(()=>{if(activeStackRevision)setStackRevision(activeStackRevision);},[activeStackRevision]);
  // "Garage levels" opens the garage plan in Building stack on the first parking level (audit 12-10: it opened
  // Section A–A, which is not a garage plan). Where the stack is switched off, the section is what there is.
  const openGarageLevels = useCallback(() => {
    if (!scene || !stackEnabled || !activeStackRevision || !scene.buildings.some(b => b.use === 'apartments')) {
      setSheetsAsk({ initial: 'section', printSet: false });
      setSheetsOpen(true);
      return;
    }
    const first = firstParkingLevelId(buildStackParking(scene, displayElements, accessAwareMetrics ?? null, parcelRing3857, reviewFrontage));
    if (first) setSharedFloor(first);
    openStack();
  }, [scene, stackEnabled, activeStackRevision, displayElements, accessAwareMetrics, parcelRing3857, reviewFrontage, setSharedFloor, openStack]);
  const toggleGarageReview = useCallback(()=>setGarageReviewKey(k=>k===garageModelKey?null:garageModelKey),[garageModelKey]);
  // What the plan's own checks do not cover, stated beside their pass (audit 11-26: Ocala read
  // "checks passed" at 65,481 GSF over a 65,100 upper bound, Holt with a drive short of the street).
  const planOpenItems = useMemo(() => {
    const out: string[] = [];
    const gsf = metrics?.totalBuiltSF ?? 0;
    // which bound, named: an ordinance cap, the surface-parking estimate, or the structured ceiling (audit cf4f0e8)
    const structuredParking = parksInStructure(metrics?.parkingStrategy) || displayElements.some(e => e.type === 'parking' && e.properties?.structured === true);
    const over = !draftMode ? upperBoundFinding(gsf, maxBuildout, structuredParking, noParkingByCode) : null;
    if (over) out.push(over);
    if (routeBreak) out.push('the drive does not reach the street');
    // stalls counted that no route was traced to (a structured garage, a lot without drawn drives):
    // the supply is a count, not a verified one (audit 9379472: Main's 252 against 240 required)
    const stalls = parkingStallsUntraced(displayElements, accessAwareMetrics);
    if (!routeBreak && stalls != null) out.push(`routes to the ${stalls.toLocaleString()} stalls not checked`);
    return out;
  }, [metrics?.totalBuiltSF, metrics?.parkingStrategy, maxBuildout, draftMode, routeBreak, displayElements, accessAwareMetrics, noParkingByCode]);
  const routeBreakLabel = routeBreak
    ? routeBreak.gapFt != null
      ? `Drive stops here · no drawn connection to the street · ${formatGapFt(routeBreak.gapFt)} ft short`
      : 'Drive stops here · no drawn connection to the street'
    : null;
  // the download carries the unresolved connection too: marked on the sheet and said in its notes
  // where a car enters a parking structure, as the engine places it (the same points the 3D portals stand on)
  const garageEntries = useMemo(
    () => displayElements
      .filter(e => e.type === 'parking' && e.properties?.structured === true && Array.isArray(e.properties?.garageEntries))
      .flatMap(e => (e.properties!.garageEntries as number[][]).filter(p => Number.isFinite(p?.[0]) && Number.isFinite(p?.[1]))),
    [displayElements],
  );
  const hasApartmentBuildings = !!scene?.buildings.some(b => b.use === 'apartments');
  const omGeometryType = hasApartmentBuildings
    ? scene?.buildings.some(b => b.use === 'apartments' && b.parkingLevels > 0) && facilityOnSheet
      && displayElements.some(e => e.type === 'building' && e.properties?.overGarage === true)
      ? 'podium multifamily'
      : !facilityOnSheet && (metrics?.stallsDrawn ?? 0) > 0 ? 'multifamily with surface parking' : 'multifamily'
    : financialsSheet?.kind === 'sf' ? 'single-family residential' : financialsSheet?.kind === 'th' ? 'townhome' : null;
  const capacityHeight = rezoneOptions?.fid === contextOgcFid && !rezoneDrawDistrict ? rezoneOptions.data?.options.find(o => o.current || o.district === rezoneOptions.data?.district)?.height_ft : null;
  const screenHeight = sectionHeightControl?.maxHeightFt ?? null;
  const heightConflict = capacityHeight != null && screenHeight != null && capacityHeight !== screenHeight;
  const usableSurface = surfaceReceipt?.eligible ?? null;
  const currentDrivewayScreen = drivewayScreen?.revision === scene?.identity.planRevision ? drivewayScreen : null;
  const currentPedestrian = pedestrianPlan?.revision === scene?.identity.planRevision ? pedestrianPlan : null;
  const entryCount = currentPedestrian?.entries.length ?? 0;
  const connectedEntries = currentPedestrian?.entries.filter(e => e.connected).length ?? 0;
  const frontageGaps = currentPedestrian?.frontageGaps ?? 0;
  const pedestrianGap = (entryCount > connectedEntries || frontageGaps > 0);
  const pedestrianNote = entryCount || frontageGaps
    ? [entryCount ? `${connectedEntries} of ${entryCount} modeled door-to-frontage walks` : null,
      frontageGaps ? 'Frontage gap remains' : null, 'Concept grade · public tie-in not verified'].filter(Boolean).join(' · ')
    : null;
  const drivewayNeedsReview = currentDrivewayScreen != null && driveOverLimit(currentDrivewayScreen.maxPct);
  const feasibility = assessPlanFeasibility({
    revision: planRevisionForPricing, drawing: designDrawing,
    multifamily: financialsSheet?.kind === 'mf',
    access: financialsSheet?.kind !== 'mf' ? 'unknown'
      : streetEdgeForAccess && mfAccess.evaluated && mfAccess.bays > 0 && mfAccess.served === 0 ? 'failed'
      : pedestrianGap || drivewayNeedsReview || routeBreak || (surfaceReceipt?.frontage === 'mapped-model' && !surfaceReceipt.connected.length) ? 'unresolved'
      : streetEdgeForAccess && mfAccess.evaluated && mfAccess.bays > 0 && mfAccess.served === mfAccess.bays ? 'clear' : 'unknown',
    contextReview: contextState !== 'applied' && contextState !== 'standards-direct',
    heightConflict, planRejected: !!solveRejected, openChecks: violations.length > 0 || (planLineage?.flags ?? []).some(isActionableFlag),
    parkingRequired: metrics?.stallsRequired ?? null, parkingEligible: usableSurface,
    // Manual edits clear the engine count. They still need review, but there is no longer a count to compare.
    parkingDisagrees: metrics?.stallsReported != null && metrics.stallsDrawn != null
      && metrics.stallsReported !== metrics.stallsDrawn + (metrics.stallsStructured ?? 0),
    parkingVerificationReason: metrics?.parkingStatus === 'needs_verification'
      ? metrics.parkingStatusReason || 'Parking needs verification.' : null,
    apartments: apartmentCheck,
    apartmentUnitsEdited: selectedModel?.kind === 'rental'
      && apartmentUnitsEdited(selectedModel.planBasis.program, selectedModel.selected.basis.program),
    fit: apartmentFit ? { demonstrated: apartmentFit.units, scheduled: apartmentFit.planUnits } : null,
  });
  const pricingCaveat = conditionalPricing(feasibility);
  // The decision figures a sheet has to carry out of the app (api/exhibitSchedule): drawn against
  // required parking, what the floor area is a share of, the parking and residential stack, and
  // whether a car can reach the street. They replace the single "Parking" row.
  // Product selection (resolveExhibitProduct): townhome guest parking is chosen before detached
  // SF suppression so Mt View 0 of 8 reaches A-01, Compare, and the layout panel.
  const layoutDecision = useMemo(() => {
    const garage = displayElements.find(e => e.type === 'parking' && e.properties?.structured === true);
    const mixedParking = garage && displayElements.some(e =>
      (e.type === 'parking' || e.type === 'parking-bay') && e.properties?.structured !== true && e.properties?.apron !== true);
    const over = displayElements.find(e => e.type === 'building' && e.properties?.overGarage === true);
    const mfOnSheet = displayElements.some(e => e.id.startsWith('mfgen-'));
    const guest = thParkingSummary ? guestParkingLine(thParkingSummary) : null;
    const apartmentInput = {
      // drawn, required by code with its basis, garage levels: the plan's one parking record (NUM-9)
      ...apartmentParkingInput(metrics),
      parkingInventoryIncomplete: !!mixedParking && (metrics?.stallsDrawn == null || metrics?.stallsStructured == null),
      stallsUsable: facilityOnSheet ? metrics?.stallsReachable ?? null : stallsUsable,
      stallsFitted: stallTake?.usable ?? null,
      stallsEligible: usableSurface,
      feasibilityNote: pricingCaveat ? `${pricingCaveat}. ${feasibility.reasons.join(' ')}` : null,
      builtGsf: metrics?.totalBuiltSF ?? null,
      capture: planCapture,
      garageLevels: garage ? Number(garage.properties?.levels) || null : null,
      garageLevelsBelow: garage ? garageLevelCounts(garage.properties).belowGrade : null,
      residentialLevels: over ? Number(over.properties?.residentialLevels) || null : null,
      routeUnresolved: !!routeBreak,
      contextUnverified: contextState === 'unavailable',
    };
    // Conditional / landlocked massing has no MF routeBreak marker (that geometry is
    // mfgen-only). Still force Street access / Context findings so the schedule does
    // not read as a clean by-right apartment sheet.
    const conditionalNote = metrics?.conditional ?? null;
    const conditionalAccessUnresolved = !!conditionalNote && /easement|landlocked|no mapped street|no street/i.test(conditionalNote);
    const conditionalInput = !mfOnSheet && !thV3OnSheet && !detachedSfOnSheet && conditionalNote
      ? {
          ...apartmentInput,
          routeUnresolved: apartmentInput.routeUnresolved || conditionalAccessUnresolved,
          contextUnverified: apartmentInput.contextUnverified || conditionalAccessUnresolved,
        }
      : null;
    const product = resolveExhibitProduct({
      seedViewOn,
      homeStudyOn: !!activeHome,
      apartmentOnSheet: mfOnSheet,
      apartment: mfOnSheet ? apartmentInput : null,
      townhomeOnSheet: !!thParkingSummary,
      guestStalls: thParkingSummary?.guestStalls ?? null,
      guestTarget: thParkingSummary?.guestTarget ?? null,
      guestGraded: guest?.graded ?? false,
      detachedSfOnSheet,
      homes: detachedSfOnSheet ? homesScheduleRows(displayElements) : undefined,
      conditional: conditionalInput,
      contextUnverified: contextState === 'unavailable',
      revision: scene?.identity.planRevision ?? null,
    });
    return layoutDecisionFacts({
      product,
      builtGsf: metrics?.totalBuiltSF ?? null,
      maxGsf: maxBuildout?.max_gsf ?? null,
    });
  }, [displayElements, metrics, maxBuildout, contextState, seedViewOn, activeHome, detachedSfOnSheet, thV3OnSheet, thParkingSummary, routeBreak, scene?.identity.planRevision, stallsUsable, stallTake, usableSurface, pricingCaveat, feasibility.fingerprint, planCapture]);
  const sheetsTitleWithAccess = useMemo(() => {
    const schedule = layoutDecision.rows;
    // the one "Parking" row gives way to the decision figures, which name each count
    const data = schedule.length ? (sheetsTitle.data ?? []).filter(r => r.label !== 'Parking') : sheetsTitle.data;
    return {
      ...sheetsTitle,
      ...(activeHome ? { subtitle: activeHome.name + ' · original home design study', notes:[activeHome.basis,...(sheetsTitle.notes ?? [])] } : {}),
      data,
      ...(currentPedestrian && scene ? { pedestrian: {
        walks: currentPedestrian.walks.map(w => ({ ...w, rings: w.rings.map(r => r.map(p => scene.frame.toFeet(p))) })),
        entries: currentPedestrian.entries.map(e => ({ ...e, at: scene.frame.toFeet(e.at) })),
      } } : {}),
      ...(schedule.length ? { decision: schedule } : {}),
      ...(garageEntries.length && scene ? { garageEntries: garageEntries.map(p => scene.frame.toFeet(p)) } : {}),
      ...(pedestrianNote ? { notes: [pedestrianNote, ...(sheetsTitle.notes ?? [])] } : {}),
      ...(routeBreak && scene
        ? {
            notes: [
              routeBreak.gapFt != null
                ? `Access unresolved: the public-street route is incomplete (${formatGapFt(routeBreak.gapFt)} ft short). The break is marked in red.`
                : 'Access unresolved: not all parking has a confirmed public-street route. The break is marked in red.',
              ...(pedestrianNote ? [pedestrianNote] : []),
              ...(sheetsTitle.notes ?? []),
            ],
            routeBreak: {
              from: scene.frame.toFeet(routeBreak.from),
              to: scene.frame.toFeet(routeBreak.to),
              ...(routeBreak.gapFt != null ? { gapFt: routeBreak.gapFt } : {}),
            },
          }
        : {}),
    };
  }, [sheetsTitle, routeBreak, scene, layoutDecision, garageEntries, activeHome, currentPedestrian, pedestrianNote]);
  // What the layout comparison may say about the layout on the sheet: the same parking and floor
  // area rows the exported sheet carries. Retained per kind so switching twice keeps both sides.
  // Guest supply / target / basis travel as data so a generic stall count cannot stand in.
  const layoutShownFacts = useMemo(() => ({
    supportedLand: detailed ? `${detailed.residualLand == null ? detailed.missingLandInput ?? 'No supported bid' : '$' + detailed.residualLand.toLocaleString('en-US')} · ${detailed.landTarget}` : null,
    parking: layoutDecision.parking,
    floorArea: layoutDecision.floorArea,
    guestSupply: layoutDecision.guestSupply,
    guestTarget: layoutDecision.guestTarget,
    guestBasis: layoutDecision.guestBasis,
  }), [layoutDecision, detailed]);
  // revision of the plan on the sheet: facts stay bound to it when the comparison retains them
  const layoutFactsRevision = layoutDecision.revision ?? scene?.identity.planRevision ?? null;
  const canvasAnnotations = useMemo(() => {
    const line = access?.frontageLine;
    // Site curb entry (re-anchored to mapped frontage when the engine midpoint missed).
    const siteEntry = displayElements
      .map(e => e.properties?.siteEntry as number[] | undefined)
      .find(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]));
    const siteEntryMarks = siteEntry
      ? [{ kind: 'entry' as const, x: siteEntry[0] as number, y: siteEntry[1] as number, text: 'Site entry' }]
      : [];
    const marked = garageEntries.length || siteEntryMarks.length
      ? [
          ...sheetAnnotations,
          ...siteEntryMarks,
          ...garageEntries.map(p => ({ kind: 'entry' as const, x: p[0] as number, y: p[1] as number, text: 'Garage entry' })),
        ]
      : sheetAnnotations;
    const withBreak = routeBreak && routeBreakLabel
      ? [...marked, { kind: 'gap' as const, line: [routeBreak.from, routeBreak.to], x: routeBreak.from[0] ?? 0, y: routeBreak.from[1] ?? 0, text: routeBreakLabel }]
      : marked;
    // every bay a car cannot reach from the street, marked on the plan with its stalls (PR 221 audit:
    // "show route resolution or a documented failing result per bay")
    const unreached = displayElements.some(e => e.id.startsWith('mfgen-')) && mfAccess.evaluated
      ? (mfAccess.bayChecks ?? []).filter(b => !b.served).slice(0, 24)
      : [];
    const withBays = unreached.length
      ? [...withBreak, ...unreached.map(b => {
          const c = b.ring.slice(0, -1).reduce((acc, p) => [acc[0] + (p[0] ?? 0) / (b.ring.length - 1), acc[1] + (p[1] ?? 0) / (b.ring.length - 1)], [0, 0]);
          return { kind: 'highlight' as const, line: b.ring, x: c[0], y: c[1], text: `Not reached from the street${b.stalls != null ? ` · ${b.stalls} stalls` : ''}` };
        })]
      : withBreak;
    if (!showFrontage || !line || line.length < 2) return withBays;
    const mid = line[Math.floor(line.length / 2)] ?? line[0]!;
    const prev = line[Math.floor(line.length / 2) - 1] ?? line[0]!;
    return [...withBays, { kind: 'highlight' as const, line, x: ((mid[0] ?? 0) + (prev[0] ?? 0)) / 2, y: ((mid[1] ?? 0) + (prev[1] ?? 0)) / 2, text: access?.frontageLabel ?? 'Street frontage' }];
  }, [sheetAnnotations, access, showFrontage, routeBreak, routeBreakLabel, garageEntries, displayElements, mfAccess]);


  // Test evidence hook (dev builds only): the headless battery gate reads
  // what ACTUALLY rendered — who solved it, the basis line, the violation
  // codes, the capture — instead of scraping pixels. Production bundles
  // never ship it.
  // Dev only: the scene handed to the offline renderer (scripts/render4k).
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const w = window as unknown as { __ppRenderJob?: unknown };
    w.__ppRenderJob = async (opts?: { style?: string; sunKey?: string; sunHour?: number }) => {
      if (!scene) return null;
      const [{ buildRenderJob }, data] = await Promise.all([import('./render3d/exportJob'), sheetModelData()]);
      if (!data) return null;
      const { glb, job } = await buildRenderJob(data, scene, { style: archStyle, poolCameras: true, ...(opts?.sunKey ? { sunKey: opts.sunKey } : {}), ...(opts?.sunHour != null ? { sunHour: opts.sunHour } : {}), grossSf: metrics?.totalBuiltSF ?? null });
      let bin = '';
      const bytes = new Uint8Array(glb);
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return { glbBase64: btoa(bin), job };
    };
    return () => { delete w.__ppRenderJob; };
  }, [scene, sheetModelData, archStyle, metrics?.totalBuiltSF]);

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    (window as unknown as { __planEvidence?: object }).__planEvidence = {
      solvedBy: planLineage?.solvedBy ?? null,
      basis: planBasis,
      basisShown,
      violationCodes: violations.map(v => v.code),
      envelopeSource: rpcMetrics?.envelopeSource ?? null,
      buildabilityVerdict: buildability?.verdict ?? null,
      suggestedTypology: buildability?.suggested_typology ?? null,
      serverPlanError,
      nonResidentialLot: nonResidentialOnly,
      planPattern: planPattern?.pattern ?? null,
      planPatternAligned: planPattern?.generator_alignment?.aligned ?? null,
      subdivisionLots: subdivisionSummary?.lots ?? null,
      subdivisionNetwork: subdivisionSummary?.network ?? null,
      subdivisionPctRow: subdivisionSummary?.pctRow ?? null,
      subdivisionPctHazard: subdivisionSummary?.pctHazard ?? null,
      subdivisionHazardCoverage: subdivisionSummary?.hazardCoverage ?? null,
      // v1.2: where the streets stop (boundary | greenway) and the held-out land they cross
      subdivisionStreetEnds: subdivisionSummary?.streetEnds ?? null,
      subdivisionCrossingFt: subdivisionSummary?.crossingFt ?? null,
      subdivisionDeclinedCrossingFt: subdivisionSummary?.declinedCrossingFt ?? null,
      subdivisionScheme: subdivisionSummary ? subdivisionScheme : null,
      // 2026-10-27 by-right subdivision (sf_v1): what the district draws, its own grade, whether an override was asked for
      sfV1: sfV1Summary
        ? {
            status: sfV1Summary.status,
            lots: sfV1Summary.lots,
            pattern: sfV1Summary.pattern,
            basis: sfV1Summary.basis,
            floodHold: sfV1Summary.floodHold,
            fails: sfV1Summary.fails,
            tests: sfV1Summary.tests.length,
            notes: sfV1Summary.notes.length,
            earthwork: !!sfV1Summary.earthwork,
            hasFlood: sfV1Summary.hasFlood,
            fillView: sfV1Summary.fillView,
            bfeContour: !!bfeContour,
            streetGradeMaxPct: sfV1Summary.streetGrade?.maxPct ?? null,
            densityDuAc: sfV1Summary.densityDuAc,
            ms: sfV1Summary.ms,
            heldLayer: displayElements.some(e => e.id.startsWith('sfv1-hold-')),
            // engine g14: the hillside hold as geometry, and what is left after every hold
            hillsideLayer: displayElements.some(e => e.id.startsWith('sfv1-hillside-')),
            hillsideAcres: sfV1Summary.hillsideAcres,
            buildableAfterHoldsAc: sfV1Summary.buildableAfterHoldsAc,
            autoBest: sfV1AutoBest,
            lotsOnHoles: sfV1HoleOverlap?.lotsOnHoles ?? null,
            shown: sfV1Shown,
            competition: sfV1Competition
              ? {
                  state: sfV1Competition.state,
                  bestRequested: sfV1Competition.data?.bestRequested ?? null,
                  bestLots: sfV1Competition.data?.bestLots ?? null,
                  structuredLots: sfV1Competition.data?.structuredLots ?? null,
                  forgone: sfV1Competition.data?.forgone ?? null,
                  verdict: sfV1Competition.data?.verdict ?? null,
                  bestBuildable: sfV1Competition.data?.bestBuildable ?? null,
                  rows: sfV1Competition.data?.rows.map(r => ({ requested: r.requested, pattern: r.pattern, lots: r.lots, fails: r.fails.length })) ?? [],
                  error: sfV1Competition.error,
                }
              : null,
          }
        : null,
      // 2026-11-04 the layout choice on multifamily land: what the sheet shows, the default and why
      layout: layoutChoice
        ? {
            shown: layoutShown,
            shownRequested: layoutShownRequested,
            defaultKind: layoutChoice.defaultKind,
            auto: layoutAuto,
            multifamilyHomes: layoutChoice.multifamilyHomes,
            neighborhoodHomes: layoutChoice.neighborhood?.homes ?? null,
            neighborhoodRequested: layoutChoice.neighborhood?.requested ?? null,
            neighborhoodBuildable: layoutChoice.neighborhood?.buildable ?? null,
            neighborhoodDrawable: layoutChoice.neighborhood?.drawable ?? null,
            densityCap: layoutChoice.densityCap,
            competitionState: sfV1Competition?.state ?? null,
            sentence: layoutChoice.sentence,
            // 0 Todd Preis Dr: the floodplain leaves no buildable piece; the hold is hatched over the multifamily plan
            floodHold: layoutChoice.floodHold,
            accessCaution: layoutChoice.accessCaution?.type ?? null,
            holdOnSheet: displayElements.some(e => e.id.startsWith('sfv1-hold-')),
          }
        : null,
      thV3: thV3OnSheet && thV3Summary
        ? {
            homes: thV3Summary.homes,
            pattern: thV3Summary.pattern,
            requiredFails: thV3Summary.requiredFails,
            homesDrawn: displayElements.filter(e => e.id.startsWith('thv3-home-')).length,
            alleys: displayElements.filter(e => e.id.startsWith('thv3-alley-')).length,
            greens: displayElements.filter(e => e.id.startsWith('thv3-green-')).length,
            overDensityBy: thV3Summary.overDensityBy,
          }
        : null,
      thV3Error,
      commercialAllowableGsf:
        nonResidentialOnly && typeof plannerCtx?.context.entitlement_capacity?.max_gfa_sqft === 'number'
          ? (plannerCtx.context.entitlement_capacity.max_gfa_sqft as number)
          : null,
      seedAvailable: quickMassingAvailable,
      seedShown: seedViewOn,
      seedComposition: seedPlan?.composition ?? null,
      neighborsLoaded: neighbors
        ? { parcels: neighbors.parcels.length, buildings: neighbors.buildings.length, roads: neighbors.roads.length }
        : null,
      // 2026-09-04 civil sheet: the topography that rendered and what was written on the plan
      topoLoaded: topoCanvas
        ? {
            source: topoCanvas.source,
            samples: topo?.n_samples ?? topo?.samples.length ?? 0,
            contours: topoCanvas.contours.length,
            zMinFt: topoCanvas.zMinFt,
            zMaxFt: topoCanvas.zMaxFt,
            meanSlopePct: topoCanvas.meanSlopePct,
          }
        : null,
      sheetAnnotations: {
        stations: sheetAnnotations.filter(a => a.kind === 'station').length,
        spots: sheetAnnotations.filter(a => a.kind === 'spot').length,
        labels: sheetAnnotations.filter(a => a.kind === 'label' || a.kind === 'radius').length,
      },
      profileStreets: streetProfiles.length,
      sheetTitle: sheetTitle.title,
      // the drawing scene (2026-11-11): what the plan, the 3D view and the sheets all read
      scene: sceneEvidence(scene),
      sceneSelection: sceneSelectedIds,
      mfAccess,
      routeBreak,
      // 2026-11-09 (the scope's P0.2): the precondition the sketched plan rests on, if any.
      conditional: metrics?.conditional ?? null,
      spOrdinance: spOrdinance ? { ordinance: spOrdinance.ordinance, caseNo: spOrdinance.caseNo } : null,
      // the tasks, each with its own state and last duration (ms); a terminal
      // state for every one, so "generating" and an error never coexist
      tasks: {
        context: { state: plannerLoading ? 'working' : compileBlocked ? 'blocked' : spOrdinance ? 'unsupported' : plannerCtx ? 'done' : unsupportedUse ? 'unsupported' : 'none', reason: compileBlocked ?? (spOrdinance ? `sp_ordinance_not_loaded:${spOrdinance.ordinance ?? ''}` : null), ms: taskTimingsRef.current.compileMs },
        terrain: { state: topo ? 'done' : 'none', ms: null },
        lotFit: { state: isGeneratingLots ? 'working' : detachedSfOnSheet ? 'done' : sfV1Summary?.status === 'skipped' ? 'skipped' : 'none', reason: sfV1Summary?.status === 'skipped' ? sfV1Summary.reason : null, ms: taskTimingsRef.current.lotFitMs },
        massing: { state: isGenerating ? 'working' : serverPlanError ? 'failed' : displayElements.some(e => isMfPlanElement(e)) ? 'done' : 'none', reason: serverPlanError, ms: taskTimingsRef.current.massingMs },
      },
      taskTimingsVersion,
      // every element on the sheet by id, name and type: what the labels are made of
      elementIndex: displayElements.map(e => ({ id: e.id, name: e.name, type: e.type })),
      unsupportedUse,
      // 2026-11-09 (the scope's P0.1): the figures every surface must agree on —
      // the engine's unit count, the drawn buildings' mix summed, the stalls the
      // bays hold against the engine's summary, and the requirement.
      mfTabulation: metrics && displayElements.some(e => isMfPlanElement(e))
        ? {
            units: metrics.totalUnits ?? null,
            mixUnits: displayElements
              .filter(e => e.type === 'building' && isMfPlanElement(e) && (e.properties?.use ?? 'residential') === 'residential')
              .reduce((s, b) => s + ((b.properties?.unitMix as Array<{ count?: number }> | undefined) ?? []).reduce((t, r) => t + (r.count ?? 0), 0), 0),
            stallsProvided: metrics.stallsProvided ?? null,
            stallsRequired: metrics.stallsRequired ?? null,
            stallsDrawn: metrics.stallsDrawn ?? null,
            stallsReported: metrics.stallsReported ?? null,
            parkingStatus: metrics.parkingStatus ?? null,
            bayStalls: displayElements
              .filter(e => e.type === 'parking' && isMfPlanElement(e))
              .reduce((s, p) => s + (typeof p.properties?.parkingSpaces === 'number' ? (p.properties.parkingSpaces as number) : 0), 0),
          }
        : null,
      utilizationPct:
        !draftMode && capturePct != null ? Math.round(capturePct * 10) / 10 : null,
      // Drawn houses are always auditable. Stock diagnostics only exist after the explicit full screen.
      homes: displayElements.some(e => e.type === 'building' && e.properties?.house)
        ? {
            stockOutlineScreen: stockRows ? 'completed' : stockScreenPending ? 'checking' : stockScreenScope.houses.length ? 'not-run' : 'unavailable',
            rows: stockRows?.map(r => ({ lot: r.lotLabel, lotId: r.lotId, house: r.houseId, eligible: r.eligible.map(e => e.design.planNumber), problem: r.lotProblem })) ?? [],
            pads: displayElements
              .filter(e => e.type === 'building' && e.properties?.house)
              .map(e => ({ id: e.id, design: (e.properties?.housingDesignId as string | undefined) ?? null, outline: JSON.stringify(e.geometry).length + ':' + JSON.stringify(e.geometry).slice(-40) })),
          }
        : null,
    };
  }, [basisShown, stockRows, stockScreenPending, stockScreenScope.houses.length, routeBreak, planLineage, planBasis, violations, metrics, maxBuildout, draftMode, rpcMetrics, buildability, neighbors, seedPlan, quickMassingAvailable, seedViewOn, spOrdinance, unsupportedUse, taskTimingsVersion, plannerLoading, compileBlocked, plannerCtx, isGenerating, isGeneratingLots, sfPlanOnSheet, detachedSfOnSheet, serverPlanError, subdivisionSummary, subdivisionScheme, sfV1Summary, bfeContour, sfV1Shown, sfV1Competition, sfV1AutoBest, sfV1HoleOverlap, layoutChoice, layoutShown, layoutShownRequested, layoutAuto, thV3OnSheet, thV3Summary, thV3Error, displayElements, topo, topoCanvas, sheetAnnotations, streetProfiles, sheetTitle, mfAccess, scene, sceneSelectedIds]);

  const plannerParcel = isValidParcel(parcel)
    ? parcel
    : createFallbackParcel(parcel.ogc_fid || parcel.id || 'unknown', parcel.sqft || 4356);

  // historyVersion re-renders this component whenever the undo stacks change
  // one Undo/Redo in the top bar: a live home-change history takes it first (PR 221 audit: the
  // generic control stayed disabled while a separate "Undo home change" did the work)
  const homeLive = homeHistory != null && homeHistory.current === elements;
  const homeCanUndo = homeLive && homeHistory!.past.length > 0;
  const homeCanRedo = homeLive && homeHistory!.future.length > 0;
  homeStepRef.current = { canUndo: homeCanUndo, canRedo: homeCanRedo, step: stepHomeHistory };
  const canUndo = homeCanUndo || (historyVersion >= 0 && pastRef.current.length > 0);
  const canRedo = homeCanRedo || (historyVersion >= 0 && futureRef.current.length > 0);

  // what the plan says when nothing usable is drawn: the KPI strip and the Overview read the same answer
  // a slow context compile is a wait, not a block (audit db04c14: Vantage read 'generation is blocked' and then drew)
  const compileSlow = compileBlocked === 'The zoning context compile is not responding.' && plannerLoading;
  const kpiEmpty: PlanState = (isGenerating || isGeneratingLots || autoMfDrawing) && !contextFailedNow
              ? { state: 'generating' }
              : compileSlow
                ? { state: 'context', reason: 'This one is taking longer than usual; the plan draws as soon as it arrives.' }
              : plannerLoading && !compileBlocked && displayElements.length === 0
                ? { state: 'context' }
              : lanesOnSheet
                ? { state: 'reference', reason: `Reference block on the sheet: ${displayElements.filter(e => typeof e.id === 'string' && /^lanes-house-\d+$/.test(e.id)).length} homes on The Lanes' recorded Phase 1 envelopes (not generated; no figures are computed without the SP)` }
              : spOrdinance
                ? { state: 'blocked', reason: `Specific Plan ordinance ${spOrdinance.ordinance ?? ''}${spOrdinance.caseNo ? ` (${spOrdinance.caseNo})` : ''} is not loaded; no as-of-right use resolves from the district alone`.replace('  ', ' ') }
              : unsupportedUse
                ? { state: 'blocked', reason: `no massing engine draws ${unsupportedUse.replace(/_/g, ' ')} geometry; the capacity card carries the ordinance caps. Pick a residential use to draw a plan` }
              : serverPlanError
                ? { state: 'failed', reason: serverPlanError }
                : compileBlocked || generationBlocked
                  ? { state: 'blocked', reason: compileBlocked ?? 'the selected use is not permitted as-of-right' }
                  : { state: 'none' };
  // the project is thinking (owner, 12-01: a loading circle with a percentage in the box that is loading): from
  // opening the parcel until the first plan is on the sheet, or the planner says why there is none
  const [firstPassDone, setFirstPassDone] = useState(false);
  const sawWorkRef = useRef(false);
  const working = plannerLoading || isGenerating || isGeneratingLots || autoMfDrawing || status === 'loading';
  useEffect(() => {
    if (working) sawWorkRef.current = true;
    else if (sawWorkRef.current) setFirstPassDone(true);
  }, [working]);
  useEffect(() => { if (displayElements.length > 0 || kpiEmpty.state !== 'none') setFirstPassDone(true); }, [displayElements.length, kpiEmpty.state]);
  useEffect(() => { const t = window.setTimeout(() => setFirstPassDone(true), 120000); return () => window.clearTimeout(t); }, []);
  const projectThinking = displayElements.length === 0 && (kpiEmpty.state === 'none' || kpiEmpty.state === 'generating') && (working || !firstPassDone);
  const thinkingLabel = plannerLoading ? `Compiling context${parcel.address ? ` for ${parcel.address}` : ''}` : isGenerating || isGeneratingLots || autoMfDrawing ? 'Drawing the plan' : 'Reading the parcel';
  // The plan's one list of checks (api/planChecks), read by the KPI bar, Code Compliance, the Checks tab and the Grading
  // and Utilities headers, so no surface can report none where another counts one (site audit, 12-10: 2400 W Heiman St).
  // The engine's tests are the ones of the plan the KPI bar counts; the grading and the utilities are this revision's.
  const checksRevision = scene?.identity.planRevision ?? null;
  const mfPlanOnSheet = displayElements.some(e => e.id.startsWith('mfgen-'));
  const sfSeedOnSheet = displayElements.some(e => e.id.startsWith('sfseed-'));
  // every apartment building's stairs and elevator as its plates draw them (owner, 12-11: "You have to have vertical circulation")
  const circulation = useMemo(() => verticalCirculation(scene), [scene]);
  const planCheckList = useMemo(() => planChecks({
    engine: thV3OnSheet && thV3Summary ? { tests: thV3Summary.tests, fails: thV3Summary.requiredFails }
      : sfV1Summary && !sfSeedOnSheet ? { tests: sfV1Summary.tests, fails: sfV1Summary.fails }
      : null,
    violations,
    ...(displayElements.length > 0 ? {
      access,
      gapFt: routeBreak?.gapFt ?? null,
      parking: mfPlanOnSheet ? mfAccess : null,
      site: { terrain: !!topo, ended: takeoffMeasured === takeoffBasis, measured: siteChecks && siteChecks.revision === checksRevision ? siteChecks : null },
      circulation: mfPlanOnSheet ? circulation : null,
    } : {}),
  }), [thV3OnSheet, thV3Summary, sfV1Summary, sfSeedOnSheet, violations, displayElements.length, access, routeBreak, mfPlanOnSheet, mfAccess, topo, siteChecks, checksRevision, takeoffMeasured, takeoffBasis, circulation]);
  // the project tabs' readings, from the planner's own state (2026-12-01)
  // what the Checks tab and the Financial impact card count: the failing checks of the list, and what asks something
  // of the user beside them (warnings, engine notes to act on, a rejected solve)
  const openChecksCount = planCheckList.failed.length + violations.filter(v => v.severity !== 'error').length + (planLineage?.flags ?? []).filter(isActionableFlag).length + (solveRejected ? 1 : 0);
  const complianceList = useMemo(() => complianceFindings({
    contextState,
    checks: planCheckList,
    violations,
    actionableFlags: (planLineage?.flags ?? []).filter(isActionableFlag).length,
    rejected: solveRejected ? 1 : 0,
    openItems: planOpenItems,
    parking: metrics ? parkingCounts(accessAwareMetrics) : null,
    townhomeParking: thParking,
    routeUnresolved: !!routeBreak,
    drivewayGrade: currentDrivewayScreen,
    hasTopo: !!topo,
    conceptGrade: !!currentPedestrian,
    ...(currentPedestrian ? { pedestrian: { total: entryCount, connected: connectedEntries, frontageGaps } } : {}),
    planDrawn: displayElements.length > 0,
    hasUpperBound: !!metrics?.totalBuiltSF && (maxBuildout?.max_gsf ?? 0) > 0,
  }), [contextState, planCheckList, violations, planLineage?.flags, solveRejected, planOpenItems, metrics, accessAwareMetrics, thParking, routeBreak, topo, displayElements.length, maxBuildout?.max_gsf, currentDrivewayScreen, currentPedestrian, entryCount, connectedEntries, frontageGaps]);
  // the plan alone, as the site plan sheet draws it but without its title block, while a page that shows it is open
  const shellPlanSvg = useMemo(() => {
    if ((projectTab !== 'overview' && projectTab !== 'compliance' && projectTab !== 'documents') || !scene || classicDrawing) return null;
    try {
      const lay = sheetLayout(scene, 'slide');
      const d = lay.draw;
      // the parcel and what is built on it, with a margin, at a wide frame (owner, 12-01: see the site plan better);
      // the whole drawing area when the parcel is not known
      let box = { x: d.x + 3, y: d.y + 3, w: d.w - 6, h: d.h - 6 };
      const pts = (scene.parcel?.polygons ?? []).flatMap(poly => poly[0] ?? []);
      if (pts.length >= 3) {
        const e = scene.extentFt, cx = (e.minX + e.maxX) / 2, cy = (e.minY + e.maxY) / 2;
        const px = d.x + d.w / 2, py = d.y + d.h / 2;
        const xs = pts.map(p => px + (p[0] - cx) * lay.k), ys = pts.map(p => py - (p[1] - cy) * lay.k);
        let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
        // a thin margin and the Overview box's own shape (owner, 12-01: "maximize its size in the box")
        const padX = (x1 - x0) * 0.04 + 3, padY = (y1 - y0) * 0.04 + 3;
        x0 -= padX; x1 += padX; y0 -= padY; y1 += padY;
        const aspect = OVERVIEW_PLAN_ASPECT;
        if ((x1 - x0) / (y1 - y0) < aspect) { const grow = ((y1 - y0) * aspect - (x1 - x0)) / 2; x0 -= grow; x1 += grow; }
        else { const grow = ((x1 - x0) / aspect - (y1 - y0)) / 2; y0 -= grow; y1 += grow; }
        // never past the drawing area: the title block and the sheet border stay out of the picture
        const L = d.x + 3, R = d.x + d.w - 3, T = d.y + 3, B = d.y + d.h - 3;
        if (x1 - x0 > R - L) { x0 = L; x1 = R; } else if (x0 < L) { x1 += L - x0; x0 = L; } else if (x1 > R) { x0 -= x1 - R; x1 = R; }
        if (y1 - y0 > B - T) { y0 = T; y1 = B; } else if (y0 < T) { y1 += T - y0; y0 = T; } else if (y1 > B) { y0 -= y1 - B; y1 = B; }
        box = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
      }
      return renderSitePlanSheet(scene, { ...sheetsTitleWithAccess, review: true }, 'slide').svg
        .replace(/width="[^"]*in" height="[^"]*in" viewBox="[^"]*"/, `viewBox="${box.x.toFixed(1)} ${box.y.toFixed(1)} ${box.w.toFixed(1)} ${box.h.toFixed(1)}"`);
    } catch { return null; }
  }, [projectTab, scene, classicDrawing, sheetsTitleWithAccess]);
  // a still of the 3D massing for the Overview and Renders: drawn once per revision, only while one of them is open
  const [aerialStill, setAerialStill] = useState<{ rev: string; state: StillState } | null>(null);
  const [lastRenderStill, setLastRenderStill] = useState<RenderStill | null>(null);
  const stillRunRef = useRef<{ key: string } | null>(null);
  const drawAerialStill = useCallback((force = false) => {
    if (!scene?.buildings.length || classicDrawing) return;
    if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) return;
    const identity = { ...scene.identity, style: archStyle };
    const rev = stillIdentity(identity);
    if (!force && stillRunRef.current?.key === rev) return;
    const attempt = { key: rev };
    stillRunRef.current = attempt;
    // Documents and Overview don't need a renderer to show the plan or publish.
    // Do not retry a constructor on a device already known to lack WebGL 2.
    if (webGL2Available() === false) {
      setAerialStill({ rev, state: { status: 'error' } });
      return;
    }
    setAerialStill({ rev, state: { status: 'loading' } });
    renderHeroView(1280, 640)
      .then(src => {
        if (stillRunRef.current !== attempt) return;
        setLastRenderStill({ identity, src });
        setAerialStill({ rev, state: { status: 'done', src } });
      })
      .catch(() => {
        if (stillRunRef.current !== attempt) return;
        // one more try a moment later (a second WebGL context can be refused while another is closing), then say so
        // (owner, 12-04: "The massing preview should have a loading % circle and be working")
        if (!force) { window.setTimeout(() => { if (stillRunRef.current === attempt) drawAerialStillRef.current?.(true); }, 1500); return; }
        setAerialStill({ rev, state: { status: 'error' } });
      });
  }, [scene, classicDrawing, renderHeroView, archStyle]);
  const drawAerialStillRef = useRef<((force?: boolean) => void) | null>(null);
  drawAerialStillRef.current = drawAerialStill;
  useEffect(() => {
    if (projectTab === 'overview' || projectTab === 'renders' || projectTab === 'documents') drawAerialStill();
  }, [projectTab, drawAerialStill]);
  // Opening the planner must not compete with a second WebGL context
  // for an offscreen hero. Reuse the last completed still on fallback.
  useEffect(() => {
    if (viewMode === '3d' && projectTab === 'planner') {
      mark('3d-view-open', { build: BUILD_SHA, revision: scene?.identity.planRevision ?? null });
    }
  }, [viewMode, projectTab, scene?.identity.planRevision]);
  const stillState: StillState = !scene?.buildings.length ? { status: 'none' }
    : aerialStill?.rev === stillIdentity({ ...scene.identity, style: archStyle }) ? aerialStill.state : { status: 'idle' };
  // the pictures the investor deck is laid out around (om/omHero): this plan's model from each slot's own camera,
  // and maps of this parcel and its comps. Taken while Documents is open; a download waits for them.
  const omSources = sourcesForParcel?.status === 'done' ? sourcesForParcel.data : null;
  const omSite = useMemo(
    () => omSiteLocation(parcel.address, parcelRing3857, omSources?.parcel),
    [parcel.address, parcelRing3857, omSources?.parcel],
  );
  const omHero = useOmHeroPack({
    active: projectTab === 'documents' && !optionOpening && !draftMode && stillState.status !== 'loading',
    revision: scene?.buildings.length && !classicDrawing ? stillIdentity({ ...scene.identity, style: archStyle }) : null,
    modelData: sheetModelData,
    site: omSite,
    sources: omSources,
  });
  const OM_MEDIA_WAIT_MS = 25_000;
  // the model views repainted as photographs by the image function, only when the user asks on the Documents page
  const omSubject = useMemo(() => (scene?.buildings.length ? describeScene(scene) : null), [scene]);
  const omImpressions = useOmImpressions({ pack: omHero.pack, subject: omSubject, style: archStyle });
  // dev-only evidence, like __planEvidence: the pictures taken for the deck, for the local checks
  useEffect(() => {
    if (import.meta.env.DEV) (window as unknown as { __omHeroPack?: object }).__omHeroPack = { pack: omHero.pack, busy: omHero.busy, impressions: omImpressions.state };
  }, [omHero.pack, omHero.busy, omImpressions.state]);
  const apartmentFloorView = useMemo(() => {
    if (projectTab!=='documents' || !scene || !scene.buildings.some(b=>b.use==='apartments')) return null;
    return collectOmApartmentFloorView(scene, garageReview ?? buildStackParking(scene, displayElements, accessAwareMetrics??null, parcelRing3857, reviewFrontage));
  }, [projectTab, scene, garageReview, displayElements, accessAwareMetrics, parcelRing3857, reviewFrontage]);
  const omFinancials = useMemo(() => {
    if (projectTab !== 'documents' || !selectedModel || !pricedFin || saleBlockReason) return null;
    return selectedModel.kind === 'rental' ? publishRental(pricedFin, selectedModel.caseName, selectedModel.selected)
      : publishForSale(pricedFin, selectedModel.values, selectedModel.result);
  }, [projectTab, pricedFin, selectedModel, saleBlockReason]);
  const pricingReceipt = saleBlockReason ? null : selectedModel?.receipt.runId ?? null;
  const landIsLocked = selectedModel?.kind === 'rental'
    ? v5Overrides[selectedModel.caseName]?.land != null || v5Overrides.purchasePrice != null || v5Overrides['Base case']?.land != null
    : fsOverrides.land != null;
  const sellerAsk = selectedModel?.kind === 'rental' ? v5Overrides.askingPrice : fsOverrides.askingPrice;
  const landSource = landIsLocked ? 'locked land price' : sellerAsk != null ? 'seller asking price'
    : detailed?.residualLand == null ? 'no supported land bid' : 'design-supported land estimate';
  // the published pages carry the same land label as the on-screen returns (site audit 12-10, NUM-2)
  const landReturnsNote = detailed && returnsLandBasis(detailed.land) ? ` Returns ${returnsLandBasis(detailed.land)}.` : '';
  const costLedgerReview = selectedModel?.kind === 'rental' ? selectedModel.selected.basis.costLedger.issues
    : selectedModel?.kind === 'sale' ? [
        ...(!Number.isFinite(pricedFin?.uses?.sitework) && !Number.isFinite(fsOverrides.sitework) ? ['No sitework budget was supplied.'] : []),
        ...(!Number.isFinite(pricedFin?.uses?.city_fees) && !Number.isFinite(fsOverrides.city_fees) ? ['No permit budget was supplied.'] : []),
        ...(!(selectedModel.values.price_per_home > 0) ? ['No sale price assumption was supplied.'] : []),
      ] : [];
  const internalBudgetNote = costLedgerReview.length ? ' Budget basis requires review. Internal underwriting only.' : '';
  const pricingBasis = saleBlockReason ? 'Unpriced design package. No projections are included.' : selectedModel?.kind === 'rental' ? `Detailed monthly proforma with senior construction financing and ${landSource}.${landReturnsNote}${internalBudgetNote}`
    : selectedModel?.kind === 'sale' ? `Rolling build-and-sell, with a revolving loan repaid at closings and ${landSource}.${landReturnsNote}${internalBudgetNote}`
    : 'Unpriced design package. No reference-case projections are included.';
  const publishingKey = JSON.stringify([parcelIdStr, scene?.identity.planRevision, projectTab, pricingReceipt, financialsKey, archStyle, omImpressions.use]);
  const activePublishingKey = useRef(publishingKey);
  activePublishingKey.current = publishingKey;
  const [frozenMedia, setFrozenMedia] = useState<{ key: string; still: string | null; pack: OmHeroPack } | null>(null);
  const packageMedia = frozenMedia?.key === publishingKey ? frozenMedia : null;
  const currentMedia = () => ({ key: publishingKey,
    still: stillState.status === 'done' ? stillState.src : null, pack: omImpressions.apply(omHero.pack) });
  const omDeckInput = (audience: OmAudience, still: string | null, media: OmHeroPack): OmDeckInput => {
    const diligence = complianceList
      .filter(f => f.status === 'unresolved' || f.status === 'review' || f.status === 'not-verified')
      .map(f => `${f.label} — ${f.finding}`)
      .slice(0, 12);
    if (pedestrianNote) diligence.unshift(pedestrianNote);
    if (costLedgerReview.length) diligence.unshift(...costLedgerReview.map(issue => `Budget basis — ${issue}`));
    if (financialsFloorNote) diligence.unshift(financialsFloorNote);
    const productKind = financialsSheet?.kind ?? (hasApartmentBuildings ? 'mf'
      : townhomeGeometryOnSheet ? 'th' : sfV1OnSheet ? 'sf' : null);
    const forSale = productKind === 'sf' || productKind === 'th';
    const assigned = forSale ? placedOmHomeRefs(displayElements) : [];
    const homeMedia = collectOmHomeMedia({ designs: assigned });
    const sale = selectedModel?.kind === 'sale' && !saleBlockReason ? selectedModel : null;
    const saleEvidence = sale && !sale.values.phases?.length
      ? activeSaleEvidence(fsOverrides.appliedSaleEvidence, sale.values.price_per_home, sale.values.home_sf) : undefined;
    return {
      audience,
      productKind,
      saleBlockReason,
      saleCase: sale ? {
        values: sale.values, result: sale.result, supportedLand: sale.limit,
        askingPrice: fsOverrides.askingPrice ?? null,
        landBasis: fsOverrides.land == null && fsOverrides.askingPrice == null && sale.limit == null
          ? `No supported bid${returnsLandClause(sale.values.land)}` : landBasisLabel(fsOverrides.land != null, fsOverrides.askingPrice),
        ...(saleEvidence ? { saleEvidence } : {}),
        resaleSource: sale.values.phases?.length ? 'User-entered prices by phase or home type. These are modeled assumptions.'
          : saleEvidence ? `${saleEvidence.sales.length} selected recorded closings set the base price.`
          : fsOverrides.price_per_home != null ? 'The selected resale price is a manual assumption.'
          : sale.specs.find(s => s.key === 'price_per_home')?.source ?? 'No closed-sale evidence attached.',
      } : null,
      address: parcel.address ?? `Parcel ${parcelIdStr}`,
      schemeName: exportSchemeName,
      revision: scene?.identity.planRevision ?? null,
      zoning: (parcel.zoning as string | undefined) ?? layoutZoningBase ?? null,
      acres: mappedAcres ?? parcel.deeded_acres ?? null,
      marketLabel: omMarketLabel,
      designProductLabel: omGeometryType,
      feasibility,
      planSvg: shellPlanSvg,
      stillDataUrl: still,
      floorPlans: homeMedia.floorPlans,
      homeAppendixLimited: assigned.length > 4,
      apartmentFloorView,
      elevations: homeMedia.elevations,
      financials: omFinancials,
      pricingReceipt,
      pricingBasis,
      internalDraft: costLedgerReview.length > 0 || audience === 'ic',
      openDiligence: diligence,
      siteAccess: {
        drawn: metrics?.stallsDrawn ?? metrics?.stallsProvided ?? null,
        modeled: usableSurface, required: metrics?.stallsRequired ?? null,
        driveway: currentDrivewayScreen,
        continuousRouteVerified: false,
      },
      media,
      sources: omSources,
      program: {
        units: financialsSheet?.units ?? metrics?.totalUnits ?? null,
        gsf: metrics?.totalBuiltSF ?? null,
        stories: financialsSheet?.kind === 'mf' ? financialsSheet.stories ?? null : null,
        stalls: metrics?.stallsProvided ?? null,
        buildings: scene?.buildings.length ?? null,
      },
    };
  };
  // the label every priced surface carries while the plan is drawn under a rezoning: from the compiled context itself,
  // so it shows only once the engine has actually compiled the parcel under that district
  const rezoneLine = plannerCtx?.rezone?.district
    ? `Rezoning scenario · ${plannerCtx.rezone.district}${plannerCtx.rezone.from_district ? ` (from ${plannerCtx.rezone.from_district})` : ''} · not by right`
    : null;
  const planHeadline = useMemo(() => {
    const parts: string[] = [];
    if (thV3OnSheet && thV3Summary) parts.push(`${thV3Summary.homes} townhomes`);
    else if (townhomeGeometryOnSheet || productOf(planLineage?.generatorVersion) === 'townhome') return 'Townhome layout · program takeoff unavailable';
    else if (sfV1OnSheet && sfV1Summary) parts.push(`${sfV1Summary.lots} lot${sfV1Summary.lots === 1 ? '' : 's'}`);
    else if (metrics?.totalUnits) parts.push(`${metrics.totalUnits.toLocaleString()} apartments`);
    if (planLineage?.floors && !(sfV1OnSheet && sfV1Summary)) parts.push(`${planLineage.floors} stories`);
    if (metrics?.totalBuiltSF && !(sfV1OnSheet && sfV1Summary)) parts.push(`${Math.round(metrics.totalBuiltSF).toLocaleString()} gross SF`);
    return parts.length ? parts.join(' · ') : null;
  }, [thV3OnSheet, thV3Summary, townhomeGeometryOnSheet, sfV1OnSheet, sfV1Summary, metrics, planLineage?.floors, planLineage?.generatorVersion]);
  // the ways a plan leaves the app: one list, read by the Export menu and the Documents tab alike
  const exportBlocked: string | null = optionOpening ? 'Wait for the selected option to finish opening.' : placeholderOnSheet ? FIRST_LAYOUT_EXPORT_BLOCK : !metrics
              ? (spOrdinance
                  ? `Export waits until Specific Plan ordinance ${spOrdinance.ordinance ?? 'for this parcel'}${spOrdinance.caseNo ? ` (${spOrdinance.caseNo})` : ''} is loaded and a plan produces metrics`
                  : residentialHomes(baseElements).length
                    ? 'This sheet has a reference or study layout but no settled plan metrics yet — generate or settle a plan before export'
                    : 'Generate a plan first')
              : draftMode || compileBlocked
                ? 'Exports are only produced from context-verified plans'
                : null;
  const financialPlanLine = [costLedgerReview.length ? 'Internal underwriting · budget basis needs review' : null, accessFlag(planCheckList)?.short ?? null, pricingCaveat, pricingReceipt && `Pricing ${pricingReceipt}`, planRevisionForPricing ? `revision ${planRevisionForPricing}` : null,
    rezoneLine, planHeadline, exportSchemeName].filter(Boolean).join(' · ') || null;
  const exportChoices: ExportChoice[] = [
            ...(!classicDrawing
              ? [
                  { key: 'site-plan' as const, blocked: scene ? null : 'Nothing is drawn on the sheet yet', run: () => { markPlanCommitted(); setSheetsAsk({ initial: 'plan', printSet: false }); setSheetsOpen(true); } },
                  {
                    key: '3d-image' as const,
                    blocked: scene ? null : 'Nothing is drawn on the sheet yet',
                    run: () => {
                      // in the 3D view: the view as it is turned now. Otherwise the aerial sheet.
                      if (viewMode === '3d') {
                        window.dispatchEvent(new CustomEvent('pp:save-3d-image', { detail: { fileName: `3d-view_${parcelIdStr}_rev-${scene?.identity.planRevision ?? 'draft'}.png` } }));
                      } else {
                        setSheetsAsk({ initial: 'view', printSet: false });
                        setSheetsOpen(true);
                      }
                    },
                  },
                  { key: 'set' as const, blocked: scene ? null : 'Nothing is drawn on the sheet yet', run: () => { markPlanCommitted(); setSheetsAsk({ initial: 'plan', printSet: true }); setSheetsOpen(true); } },
                  // the 3D view's own outputs live here too, not on its toolbar (owner, 11-30: one place for exports)
                  ...(viewMode === '3d' ? [
                    { key: 'impression' as const, blocked: scene?.buildings.length ? null : 'No building is drawn yet', run: () => { window.dispatchEvent(new CustomEvent(RENDER_ACTION_EVENT, { detail: 'impression' })); } },
                    {
                      key: 'render-4k' as const, blocked: scene?.buildings.length ? null : 'No building is drawn yet',
                      ...(RENDER_SERVICE_CONFIGURED ? { label: 'Render 4K', detail: 'A finished 3840 × 2160 image of this revision from the render service.' } : {}),
                      run: () => { window.dispatchEvent(new CustomEvent(RENDER_ACTION_EVENT, { detail: '4k' })); },
                    },
                  ] : []),
                ]
              : []),
            { key: 'report' as const, run: openExport },
          ];
  // the Program card: the unit mix the plan's buildings carry (apartments), or the homes it draws
  const UNIT_LABEL: Record<string, string> = { studio: 'Studio', '1br': '1 bedroom', '2br': '2 bedroom', '3br': '3 bedroom', '4br': '4 bedroom' };
  const programRows = useMemo((): { rows: Array<{ label: string; value: number }>; total: number } | null => {
    if (completeApartmentMix(financialsDrawnMix, financialsSheet?.units ?? null)) {
      const rows = Object.entries(financialsDrawnMix).map(([k, v]) => ({ label: UNIT_LABEL[k] ?? k, value: v }));
      return { rows, total: rows.reduce((t, r) => t + r.value, 0) };
    }
    if (financialsSheet?.kind === 'mf' && financialsSheet.units)
      return { rows: [{ label: 'Planned homes', value: financialsSheet.units }], total: financialsSheet.units };
    if (thV3OnSheet && thV3Summary) return { rows: [{ label: 'Townhomes', value: thV3Summary.homes }], total: thV3Summary.homes };
    if (sfV1OnSheet && sfV1Summary) return { rows: [{ label: 'Lots', value: sfV1Summary.lots }], total: sfV1Summary.lots };
    return null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [financialsDrawnMix, financialsSheet?.kind, financialsSheet?.units, thV3OnSheet, thV3Summary, sfV1OnSheet, sfV1Summary]);
  const hasGarage = displayElements.some(e => e.type === 'parking' && e.properties?.structured === true);
  // the plan against what the zoning allows, on the Overview (owner, 12-01: "Units vs. Max allowed, FAR, SF vs. Max
  // allowed, parking stalls"). A limit the zoning does not set says so; none is invented.
  // the district's housing caps for this parcel, by housing type (fn_zoning_unit_caps_app)
  const [zoningCaps, setZoningCaps] = useState<{ fid: number; caps: ZoningUnitCaps | null } | null>(null);
  useEffect(() => {
    if (contextOgcFid == null) return;
    let live = true;
    fetchZoningUnitCaps(contextOgcFid).then(caps => { if (live) setZoningCaps({ fid: contextOgcFid, caps }); }).catch(() => undefined);
    return () => { live = false; };
  }, [contextOgcFid]);
  // every maximum an apartment plan's page states, from one call: the header's Units and Building SF, the max-buildout
  // panel, the exhibit and the highest-and-best strip (1011 21st Ave N, 12-11: the panel and the strip said 73 homes
  // and 113,150 GSF beside a header of 274 and 240,240). Not under a rezoning, which reads the target district's caps.
  const apartmentMax = useMemo(() => {
    const units = metrics?.totalUnits ?? null;
    const rz = rezoneDrawDistrict && plannerCtx?.rezone?.district === rezoneDrawDistrict ? rezoneChosen : null;
    if (rz || (thV3OnSheet && thV3Summary) || (sfV1OnSheet && sfV1Summary) || units == null || !(units > 0)) return null;
    const ent = maxBuildout?.entitlement_capacity ?? (plannerCtx?.context.entitlement_capacity as { max_units?: number | null } | undefined) ?? null;
    // the stalls drawn against the market target the plan parks toward, as the KPI strip states them (a multifamily plan is parked)
    const stalls = stallsAgainstMarketTarget(metrics);
    return apartmentMaxima({
      units, planGsf: metrics?.totalBuiltSF, parkingStrategy: metrics?.parkingStrategy, maxBuildout, countLimits: planLineage?.countLimits,
      caps: zoningCaps?.fid === contextOgcFid ? zoningCaps.caps : null, entitlementMaxUnits: ent?.max_units,
      densityDuAc: plannerCtx?.solver_brief.hard_constraints?.max_density_du_acre, acres: mappedAcres ?? parcel.deeded_acres ?? null,
      zoning: layoutZoningBase ?? (parcel.zoning as string | undefined) ?? 'this district',
      targetMaxGsf: metrics?.targetMaxGsf, sizedBy: metrics?.sizedBy, parkingEdited: metrics?.parkingEdited,
      // the stalls drawn and the market target the plan parks toward, as the KPI strip states them (a multifamily plan is parked)
      stallsDrawn: stalls.drawn, marketTarget: stalls.target, targetHomes: stalls.targetHomes,
    });
  }, [metrics, rezoneDrawDistrict, rezoneChosen, plannerCtx, thV3OnSheet, thV3Summary, sfV1OnSheet, sfV1Summary, maxBuildout, planLineage?.countLimits,
    zoningCaps, contextOgcFid, mappedAcres, parcel.deeded_acres, parcel.zoning, layoutZoningBase]);
  const overviewFacts = useMemo((): OverviewFact[] => {
    if (!displayElements.length) return [];
    const n = (v: number) => Math.round(v).toLocaleString();
    const out: OverviewFact[] = [];
    const acres = mappedAcres ?? parcel.deeded_acres ?? null;
    const hc = plannerCtx?.solver_brief.hard_constraints ?? null;
    // drawn under a rezoning: the caps are the target district's, from the context compiled under it
    const rz = rezoneDrawDistrict && plannerCtx?.rezone?.district === rezoneDrawDistrict ? rezoneChosen : null;
    const rzLotSf = rezoneOptions?.data?.lot_sqft ?? (acres ? acres * 43560 : null);
    const rzFar = rz ? (rz.mf_far ?? rz.mixed_far ?? null) : null;
    const ent = rz
      ? (plannerCtx?.context.entitlement_capacity as { max_units?: number | null; far_uncapped_for_mf?: boolean } | undefined) ?? null
      : maxBuildout?.entitlement_capacity ?? (plannerCtx?.context.entitlement_capacity as { max_units?: number | null; far_uncapped_for_mf?: boolean } | undefined) ?? null;
    const zoning = layoutZoningBase ?? (parcel.zoning as string | undefined) ?? 'this district';
    const units = thV3OnSheet && thV3Summary ? thV3Summary.homes : sfV1OnSheet && sfV1Summary ? sfV1Summary.lots : metrics?.totalUnits ?? null;
    if (apartmentMax && units != null && units > 0) out.push(apartmentMax.facts.units);
    else if (units != null && units > 0) {
      const lots = !(thV3OnSheet && thV3Summary) && sfV1OnSheet && !!sfV1Summary;
      const kind = thV3OnSheet && thV3Summary ? 'townhomes' as const : lots ? 'lots' as const : 'apartments' as const;
      const cap = rz && kind === 'apartments' ? rezoneUnitCap(rz, rzLotSf, metrics?.totalBuiltSF ?? null, units)
        : unitCap({ kind, entitlementMaxUnits: ent?.max_units, densityDuAc: hc?.max_density_du_acre, acres, caps: zoningCaps?.fid === contextOgcFid ? zoningCaps.caps : null,
            minLotSf: lots ? sfV1Summary?.minLotSf : null, unitsAtMax: maxBuildoutMostHomes(maxBuildout), zoning });
      out.push({
        label: thV3OnSheet && thV3Summary ? 'Townhomes' : lots ? 'Lots' : 'Units',
        value: n(units),
        max: cap.max != null ? n(cap.max) : null,
        pct: cap.max ? (units / cap.max) * 100 : null,
        detail: cap.detail,
        // what limits the count and what it costs (owner, 12-10): lots, the land held out; apartments, the engine's own limits
        limit: lots && sfV1Summary
          ? heldLandLimit({ lots: units, max: cap.max, parcelAcres: acres, basis: sfV1Summary.basis, fillScenario: sfV1FillScenarioOn(sfV1Summary),
              held: sfV1HeldLand(sfV1Summary, sfV1Site?.heldAcres), canOverride: !isRmLayout })
          : kind === 'apartments' && metrics?.parkingEdited ? editedParkingLimit(units, stallsAgainstMarketTarget(metrics))
          : kind === 'apartments' && planLineage?.countLimits
            ? { text: mfCountLimitLine(planLineage.countLimits, units), binding: planLineage.countLimits.binding }
            : null,
      });
    }
    if (metrics?.achievedFAR) {
      const maxFar = hc?.max_far ?? null;
      const uncapped = !!ent?.far_uncapped_for_mf && financialsSheet?.kind === 'mf';
      out.push({
        label: 'FAR', value: metrics.achievedFAR.toFixed(2),
        max: maxFar != null && !uncapped ? maxFar.toFixed(2) : null,
        pct: maxFar && !uncapped ? (metrics.achievedFAR / maxFar) * 100 : null,
        detail: maxFar != null && !uncapped ? 'the district\'s maximum' : uncapped ? `no FAR cap for apartments in ${zoning}` : `no FAR cap in ${zoning}`,
      });
    }
    if (apartmentMax?.facts.floorArea) out.push(apartmentMax.facts.floorArea);
    else if (metrics?.totalBuiltSF) {
      const cap = rz ? null : planCapture;
      // no buildout ceiling (lot subdivisions, townhomes): the district's FAR over the land it applies to (17.12.020)
      const caps = zoningCaps?.fid === contextOgcFid ? zoningCaps.caps : null;
      const lotArea = sfV1OnSheet && sfV1Summary?.siteAcres && sfV1Summary.lotPct ? sfV1Summary.siteAcres * 43560 * sfV1Summary.lotPct / 100 : null;
      const farCap = rz && rzFar && rzLotSf ? { max: rzFar * rzLotSf, detail: `rezoning scenario: FAR ${rzFar} in ${rz.district} × ${n(rzLotSf)} sf` }
        : !cap && caps
        ? (lotArea && caps.lots?.max_far ? { max: caps.lots.max_far * lotArea, detail: `FAR ${caps.lots.max_far} on each lot × ${n(lotArea)} sf of lots (${caps.lots.source ?? 'district standard'})` }
          : caps.multifamily?.max_far && caps.lot_sqft ? { max: caps.multifamily.max_far * caps.lot_sqft, detail: `FAR ${caps.multifamily.max_far} × parcel area (${caps.multifamily.source ?? 'district standard'})` }
          : caps.mixed_far && caps.lot_sqft ? { max: caps.mixed_far * caps.lot_sqft, detail: `FAR ${caps.mixed_far} × parcel area (17.12.020C)` } : null)
        : null;
      out.push({
        label: 'Building SF', value: n(metrics.totalBuiltSF),
        max: cap ? n(cap.denominatorGsf) : farCap ? n(farCap.max) : null,
        pct: cap?.pct ?? (farCap ? (metrics.totalBuiltSF / farCap.max) * 100 : null),
        detail: cap ? floorAreaCapDetail(cap) : farCap ? farCap.detail : 'no floor-area ceiling for this parcel yet',
      });
    }
    // drawn against required by code, from the plan's one parking record (NUM-9)
    if (thParking) {
      const words = townhomeParkingWords(thParking);
      out.push({ label: 'Parking stalls', value: words.countText, max: null, pct: null, detail: `${words.ratio} · ${words.detail}` });
    } else {
      const parking = parkingFact(accessAwareMetrics, units);
      if (parking) out.push(parking);
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayElements.length, mappedAcres, parcel.deeded_acres, parcel.zoning, plannerCtx, maxBuildout, layoutZoningBase, thV3OnSheet, thV3Summary, sfV1OnSheet, sfV1Summary, metrics, financialsSheet, accessAwareMetrics, thParking, zoningCaps, contextOgcFid, rezoneDrawDistrict, rezoneChosen, rezoneOptions, sfV1Site, isRmLayout, planLineage?.countLimits, planCapture, apartmentMax]);
  // the shell's readings: the option on the sheet, whether its revision is saved, the package and the evidence
  const shellRevision = scene?.identity.planRevision ?? null;
  const shellSaved: boolean | null = scene ? savedRenderPlan?.revision === scene.identity.planRevision : null;
  // Escape closes the top open panel or dialog only; leaving with a draft on the sheet asks first (audit 12-10:
  // Escape returned to the map with a draft plan on the sheet, which reopening does not restore).
  const [leaveAsk, setLeaveAsk] = useState(false);
  const requestLeave = useCallback(() => {
    if (!onClose) return;
    if (leavingAsksFirst(shellSaved)) setLeaveAsk(true); else onClose();
  }, [onClose, shellSaved]);
  // top one first, each under the condition it is drawn with
  const escapeLayers: EscapeLayer[] = [
    { open: leaveAsk, close: () => setLeaveAsk(false) },
    { open: exportOpen, close: () => setExportOpen(false) },
    { open: sheetsOpen && !!scene, close: () => setSheetsOpen(false) },
    { open: mtViewStudyOpen && projectTab === 'planner', close: () => setMtViewStudyOpen(false) },
    { open: stackOpenForPlan && !!scene, close: () => setStackRevision(null) },
    { open: !!comparing, close: () => setComparing(null) },
    { open: plansWorkspaceOpen && !apartmentMassing && projectTab === 'planner', close: () => setPlansWorkspaceOpen(false) },
    { open: homesOpen && homesAvailable && projectTab === 'planner', close: closeHomes },
  ];
  const escapeRef = useRef({ layers: escapeLayers, leave: requestLeave });
  escapeRef.current = { layers: escapeLayers, leave: requestLeave };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      plannerEscape({ selfClosingOpen: !!document.querySelector(SELF_CLOSING_ON_ESCAPE), ...escapeRef.current });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const shellOptions = useMemo(() => {
    const names = schemeNames(mfCandidates);
    return mfCandidates.map(c => ({ id: c.id, label: names.get(c.id) ?? 'Option' }));
  }, [mfCandidates]);
  const topOpenFinding = complianceList.find(f => f.status === 'unresolved') ?? null;
  const openCheckLabel = topOpenFinding ? `${topOpenFinding.label.replace(/ & access$/, '')} unresolved` : null;
  const goChecksOnPlan = () => { setProjectTab('planner'); setDockTab('flags'); setDockOpen(true); };
  const goProfileOnPlan = () => { setProjectTab('planner'); setDockTab('profile'); setDockOpen(true); };
  const complianceEvidence = useMemo((): Partial<Record<string, FindingEvidence>> => {
    const n = (v: number | null | undefined) => (v == null ? '—' : v.toLocaleString());
    const out: Partial<Record<string, FindingEvidence>> = {};
    const pk = metrics ? parkingCounts(accessAwareMetrics) : null;
    if (thParking) {
      const words = townhomeParkingWords(thParking);
      out.parking = {
        rows: [
          { label: 'Stalls counted', value: words.countText },
          { label: 'Parking ratio', value: words.ratio },
          { label: 'Source', value: words.detail },
          { label: 'Code', value: words.code },
        ],
        note: 'Counts alone do not verify vehicle access. The guest target is separate from code requirements.',
        action: { label: 'Inspect parking on the plan', onClick: goChecksOnPlan },
      };
    } else if (pk) {
      out.parking = {
        rows: [
          { label: 'Required', value: pk.required != null ? `${n(pk.required)}${pk.requiredBasis ? ` by code (${pk.requiredBasis})` : ''}` : pk.requiredEvaluated ? '—' : 'Not evaluated' },
          ...(pk.structured != null ? [{ label: 'Drawn in garage', value: pk.garageLevels ? `${n(pk.structured)} (${pk.garageLevels.map(l => `${l.label} ${n(l.drawn)}`).join(', ')})` : n(pk.structured) }] : []),
          ...(pk.modeled != null ? [{ label: 'Modeled by the engine', value: n(pk.modeled) }] : []),
          ...(pk.drawn != null ? [{ label: 'Drawn as stalls', value: n(pk.drawn) }] : []),
          ...(pk.reachable != null ? [{ label: 'Reachable from street', value: n(pk.reachable) }] : []),
          ...(pk.fitted != null ? [{ label: pk.eligibleSurface !== undefined ? 'Preliminary bay fit' : 'Meet stall & aisle check', value: n(pk.fitted) }] : []),
          ...(pk.eligibleSurface !== undefined ? [{ label: 'Modeled surface fit and access', value: pk.eligibleSurface == null ? 'Not evaluated' : n(pk.eligibleSurface) }] : []),
        ],
        note: 'Drawn stalls are not verified stalls.',
        action: { label: 'Inspect parking on the plan', onClick: goChecksOnPlan },
      };
    }
    // the same list the KPI bar counts: each failing check by name with its numbers, then the tally of the rest
    const failRow = (c: (typeof planCheckList.failed)[number]) => ({ label: `Fails: ${c.label}`, value: [c.result, c.standard].filter(Boolean).join(' · ') });
    out.checks = {
      rows: [
        ...planCheckList.failed.map(failRow),
        { label: 'Failing checks', value: String(planCheckList.failed.length) },
        { label: 'Passing checks', value: String(planCheckList.graded - planCheckList.failed.length) },
        { label: 'Warnings', value: String(violations.filter(v => v.severity !== 'error').length) },
        { label: 'Engine notes to act on', value: String((planLineage?.flags ?? []).filter(isActionableFlag).length) },
        ...(solveRejected ? [{ label: 'Solve rejected', value: 'Yes' }] : []),
      ],
      action: { label: 'Open checks on the plan', onClick: goChecksOnPlan },
    };
    out.capacity = { rows: layoutDecision.rows.filter(r => /floor|program|capacity|units|homes/i.test(r.label)) };
    // the grading as the Grading view draws it (this row read "Not drawn" over a plan the Grading view had graded)
    const gradingPlan = planCheckList.checks.find(c => c.id === 'grading.plan');
    out.terrain = {
      rows: [{ label: 'Existing contours', value: topo ? 'Loaded' : 'Not loaded' },
        { label: 'Grading plan', value: gradingPlan ? gradingPlan.result.charAt(0).toUpperCase() + gradingPlan.result.slice(1) : 'No plan on the sheet' }],
      action: { label: 'Street and grade profiles', onClick: goProfileOnPlan },
    };
    out.context = { rows: [{ label: 'Zoning', value: layoutZoningBase ?? (parcel.zoning as string | undefined) ?? '—' }, { label: 'Ordinance context', value: contextStateLabel(contextState) }] };
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [metrics, accessAwareMetrics, thParking, violations, planCheckList, planLineage?.flags, solveRejected, layoutDecision.rows, topo, layoutZoningBase, parcel.zoning, contextState]);
  const packageParts: PackagePart[] = [
    { key: 'summary', label: 'Executive summary', status: scene ? 'included' : 'pending', detail: scene ? 'Generated inside the audience OM deck (investment overview).' : 'Draw a plan first.' },
    { key: 'market', label: 'Site & market', status: impactState.status === 'done' ? 'included' : 'pending', detail: financialsSheet?.kind === 'sf' || financialsSheet?.kind === 'th'
      ? 'For-sale pricing uses selected recorded sales, the sourced engine assumption, or the entered home price. Records are included when explicitly selected.'
      : impactState.status === 'done' ? 'Rent comps inform the proforma and the OM program slide.' : 'Price the plan so rent comps can feed the OM.' },
    { key: 'plans', label: 'Site plan & sections', status: scene ? 'included' : 'pending', detail: scene ? 'The exhibit set: site plan, aerial view, section and street profiles.' : 'Draw a plan first.' },
    { key: 'renders', label: 'Renderings', status: packageMedia ? (packageMedia.pack.cover && packageMedia.pack.views?.length === 4 ? 'included' : packageMedia.still || omModelViewCount(packageMedia.pack) ? 'partial' : 'missing') : omHero.busy ? 'pending' : omHero.modelPartial ? 'partial' : omHero.pack.cover || stillState.status === 'done' ? 'included' : omHero.modelUnavailable || stillState.status === 'error' || stillState.status === 'none' ? 'missing' : 'pending', detail: packageMedia ? 'The attached views are pinned to the preview and download for this revision.' : omHero.modelPartial ? 'Completed views are available. Retry to capture the missing model views.' : omHero.modelUnavailable ? 'The model views are unavailable. Export can use the site plan instead.' : stillState.status === 'done' ? 'Hero massing still, site plan, and assigned home floor plans / elevations attach to the OM when available.' : 'Hero massing pending — floor plans and elevations attach when concept homes are assigned.',
      // how far along the pictures are (owner, 12-04: "The renderings seem to take the longest")
      progress: !packageMedia && omHero.busy
        ? { done: omHero.progress?.done ?? 0, total: omHero.progress?.total ?? 0, label: 'Taking views' }
        : stillState.status === 'loading' ? { done: 0, total: 0, label: 'Rendering the still' } : null },
    { key: 'financials', label: 'Financials', status: saleBlockReason ? 'missing' : selectedModel ? 'included' : sourcesForParcel?.status === 'error' ? 'missing' : 'pending', detail: saleBlockReason ?? (selectedModel ? `${selectedModel.receipt.scenario} · Pricing ${selectedModel.receipt.runId}` : 'The detailed proforma has not been published for this revision.') },
    { key: 'diligence', label: 'Open diligence', status: displayElements.length ? 'included' : 'pending', detail: displayElements.length ? 'The Code Compliance findings and their evidence.' : 'Nothing is checked until a plan is drawn.' },
  ];
  // The Excel workbook from Documents (owner, 12-02: "the option to export it in the documents section as well"): the
  // file the Financials tab writes, from the same priced plan, database inputs, case and edits.
  const documentsWorkbook: DocumentsWorkbook = (() => {
    const sheet = financialsSheet;
    const address = parcel.address ?? `Parcel ${parcelIdStr}`;
    const planLine = financialPlanLine;
    const blocked = !sheet ? 'Draw a plan first.'
      : placeholderOnSheet ? FIRST_LAYOUT_EXPORT_BLOCK
      : !designReady ? 'This plan cannot be priced yet. Open Financials to see why.'
      : selectedModel ? saleBlockReason
      : sourcesForParcel?.status === 'error' ? 'The database inputs did not load. Open Financials to retry.'
      : financialsCurrent.status === 'done' || financialsCurrent.status === 'error' ? 'This plan has no proforma yet. Open Financials to see why.'
      : 'The plan is being priced. The workbook is ready when that finishes.';
    const rental = sheet?.kind === 'mf';
    return {
      detail: rental
        ? `The rental proforma for this revision (${v5Current}) as a workbook, with live formulas and every input sourced.`
        : 'The for-sale proforma for this revision: the rolling build-and-sell cadence as live formulas.',
      blocked,
      onNewRelease: moveToNewRelease,
      run: async () => {
        if (!pricedFin || !selectedModel) return;
        if (selectedModel.kind === 'rental') {
          await exportRentalWorkbook({
            fin: pricedFin, planBasis: selectedModel.planBasis, selected: selectedModel.selected, overrides: v5Overrides,
            current: selectedModel.caseName, address, zoning: parcel.zoning ?? null, planLine,
          });
          return;
        }
        await exportForSaleWorkbook({ specs: selectedModel.specs, edits: fsOverrides,
          values: selectedModel.values, result: selectedModel.result, housePricing: pricedFin.house_pricing,
          zoning: parcel.zoning ?? null, address, planLine });
      },
    };
  })();
  // Carry forward the cautions from the KPI verdict, including ones outside the engine's graded checks.
  const offParcel = sfV1OnSheet ? sfV1HoleOverlap?.lotsOnHoles ?? 0 : 0;
  const unplanned = sfV1OnSheet ? sfV1Summary?.remainder?.acres ?? 0 : 0;
  const stalls = accessAwareMetrics && !thV3OnSheet && !sfV1OnSheet && !legacyLots ? stallsStat(accessAwareMetrics) : null;
  const inspectorAvailable = !(homesOpen && homesAvailable);
  function openPlanFlags() {
    setProjectTab('planner');
    setDockTab('flags');
    setDockOpen(true);
    if (viewMode === '3d') window.dispatchEvent(new Event('pp:look-review'));
  }
  const planStatus = statusInHeader && (
    <PlanStatus subdivision={sfV1OnSheet} findings={complianceList} checks={planCheckList} feasibility={feasibility}
      blocked={generationBlocked || !!solveRejected || offParcel > 0 || accessAwareMetrics?.zoningCompliant === false
        || (!!stalls?.parkingShort && !stalls.parkingUnverified && !stalls.parkingNotEvaluated)}
      warnings={[
        ...planOpenItems,
        ...violations.filter(v => v.severity !== 'error').map(v => v.message),
        ...(planLineage?.flags ?? []).filter(isActionableFlag).map(describeContextFlag),
        ...(solveRejected?.reasons ?? []),
        ...(metrics?.conditional ? [metrics.conditional] : []),
        ...(accessAwareMetrics?.zoningCompliant === false && !planCheckList.failed.length ? ['The plan does not meet the zoning checks.'] : []),
        ...(stalls?.parkingUnverified || stalls?.parkingNotEvaluated ? [stalls.title ?? 'Parking needs verification.'] : []),
        ...(stalls?.parkingShort && !stalls.parkingUnverified ? [`Parking shortfall · ${stalls.stallsProvided} of ${stalls.stallsRequired} stalls`] : []),
        ...(offParcel ? [`Cannot be built as drawn · ${offParcel} lot${offParcel === 1 ? '' : 's'} partly outside the parcel`] : []),
        ...(unplanned >= 1 ? [`${Math.round(unplanned * 10) / 10} ac not planned`] : []),
        ...(legacyLots ? ['Provisional lot layout. The by-right generator was unavailable and no code tests ran.'] : []),
        ...(heightConflict ? [`District capacity table ${capacityHeight} ft versus the compiled screening plane ${screenHeight} ft${plannerCtx?.context_version ? ` (context ${plannerCtx.context_version})` : ''}. Neither establishes the controlling height.`] : []),
      ]}
      onChecks={() => setProjectTab('compliance')}
      {...(inspectorAvailable ? { onFlags: openPlanFlags } : {})}
      {...(pedestrianGap && !seedViewOn ? { onPedestrian: () => { setProjectTab('planner'); setViewMode('grading'); } } : {})}>
      {(pricingCaveat || heightConflict) && designReady && (
        <dl className="space-y-2">
          <div><dt className="font-semibold">Known</dt><dd>{parcel.address} · {parcel.zoning ?? 'district not loaded'} as displayed.
            {mappedAcres != null && ` Mapped ${mappedAcres.toFixed(2)} ac.`}
            {typeof parcel.deeded_acres === 'number' && ` Deeded ${parcel.deeded_acres.toFixed(2)} ac.`}</dd></div>
          <div><dt className="font-semibold">Modeled</dt><dd>{planHeadline ?? 'Program unsettled'}.
            {apartmentFit && ` Concept room fit demonstrates ${apartmentFit.units} of ${apartmentFit.planUnits} scheduled homes with repeated floors.`}
            {!saleBlockReason && selectedModel && ` Pricing uses the ${selectedModel.receipt.scenario} detailed scenario, not a verified unit ledger.`}</dd></div>
        </dl>
      )}
    </PlanStatus>
  );
  return (
    // with the studio docked beside it (wide screens) the workspace gives up that width, so the drawing
    // reflows beside the studio instead of lying under it (handoff 11-27)
    <div className={`h-full min-h-0 flex flex-col bg-gray-100${homesOpen && homesAvailable && projectTab === 'planner' ? ' pp-studio-docked' : ''}`} data-testid="site-workspace" data-project-tab={projectTab}>
      <ProjectHeader address={parcel.address ?? `Parcel ${parcelIdStr}`} saved={shellSaved} {...(onClose ? { onBack: requestLeave, onClose: requestLeave } : {})}
        onGenerateOm={() => setProjectTab('documents')} buildStamp={BUILD_STAMP} planStatus={planStatus} />
      <ProjectTabsBar tab={projectTab} onTab={setProjectTab} openChecks={openChecksCount} />
      <ProjectContextRow
        rezone={rezoneChosen ? { district: rezoneChosen.district, maxHomes: rezoneChosen.max_homes, summary: rezoneSummary(rezoneChosen), status: !rezoneDrawDistrict ? 'lotsOnly' : plannerCtx?.rezone?.district === rezoneDrawDistrict ? 'drawn' : 'pending' } : null}
        facts={overviewFacts.filter(f => f.label !== 'FAR' && f.label !== 'Parking stalls')}
        // the fill scenario from the header is the by-right panel's own override, through the same handler
        onLimitAction={action => { void handleSfV1Override(action === 'fill-scenario' ? { ...sfV1Override, flood: 'floodway' } : withoutFlood(sfV1Override)); }}
        limitBusy={isGeneratingLots || isGenerating}
        address={parcel.address ?? `Parcel ${parcelIdStr}`}
        zoning={(parcel.zoning as string | undefined) ?? null}
        acres={mappedAcres ?? parcel.deeded_acres ?? null}
        acresBasis={grossAcres(siteAcreage)?.basis ?? null}
        optionLabel={exportSchemeName}
        options={shellOptions}
        activeOptionId={publishedOptionId}
        pendingOptionId={optionOpening}
        onOption={id => { const c = mfCandidates.find(x => x.id === id); if (c) handleViewCandidate(c); }}
        revision={scene && shellRevision ? { label: optionOpening ? 'Previous revision' : shellSaved ? 'Saved revision' : 'Draft revision', id: shellRevision, saved: !!shellSaved } : null}
      />
      {manualEdit.current === elements && designReady && !financialsCurrent.data?.available && (
        <div role="status" data-testid="edit-pricing-stale" className="border-b bg-amber-50 px-6 py-2 text-sm text-amber-900">
          Figures are for the plan before your edit. {financialsCurrent.status === 'error' || financialsCurrent.status === 'done'
            ? <button type="button" className="font-semibold underline" onClick={runFinancials}>Re-price</button>
            : 'Re-pricing the edited plan…'}
        </div>
      )}
      {(optionOpening || optionIssue || draftMode) && (
        <div role="status" data-testid="option-replay-status" className="flex flex-wrap items-center gap-x-3 border-b bg-amber-50 px-6 py-2 text-sm text-amber-900">
          {optionOpening ? `Opening ${shellOptions.find(o => o.id === optionOpening)?.label ?? 'selected option'}… The sheet still shows the previous drawing, if any.`
            : optionIssue ? `${shellOptions.find(o => o.id === optionIssue.id)?.label ?? 'Selected option'}: ${optionIssue.message}`
            : 'Unpriced study using default assumptions. This is not a saved option.'}
          {!optionOpening && optionIssue?.retry && <button type="button" className="font-semibold underline" onClick={() => {
            const candidate = mfCandidates.find(c => c.id === optionIssue.id);
            if (candidate) handleViewCandidate(candidate);
          }}>Retry option</button>}
        </div>
      )}
      {/* above every tab, not only the planner: while the engine works, the numbers on Overview, Financials and the rest can
          still change (owner, 12-09: "If you click on another tab, the engine bar should stay if it's still running") */}
      <EngineWorkingBar work={engineWorkNow} />
      {/* the first layout is labelled for what it is, and the comparison's outcome is stated when it ends (firstLayout.ts) */}
      {firstLayoutNow && (placeholderOnSheet ? (
        <div role={firstLayoutNow.state === 'failed' ? 'alert' : 'status'} data-testid="first-layout-notice" data-state={firstLayoutNow.state}
          className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-1.5 text-xs ${firstLayoutNow.state === 'failed' ? 'border-red-200 bg-red-50 text-red-900' : 'border-amber-200 bg-amber-50 text-amber-950'}`}>
          <span><strong>{FIRST_LAYOUT_LABEL}</strong>{' '}
            {firstLayoutNow.state === 'failed'
              ? `The engine did not finish comparing it with its other layouts: ${firstLayoutNow.note ?? 'no cause was reported.'} It is not priced and cannot be exported.`
              : 'The engine is still comparing it with its other layouts. It is not priced and cannot be exported until that ends.'}</span>
          {firstLayoutNow.state === 'failed' && <span className="flex gap-3">
            <button type="button" className="font-semibold underline" data-testid="first-layout-retry" onClick={() => firstLayoutActions.current?.retry()}>Retry</button>
            <button type="button" className="underline" data-testid="first-layout-accept" onClick={() => firstLayoutActions.current?.accept()}>Use this layout</button>
          </span>}
        </div>
      ) : firstLayoutNow.note ? (
        <div role="status" data-testid="first-layout-outcome" data-state={firstLayoutNow.state}
          className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-200 bg-emerald-50 px-4 py-1.5 text-xs text-emerald-950">
          <span>{firstLayoutNow.note}</span>
          <button type="button" className="underline" data-testid="first-layout-outcome-dismiss" onClick={() => setFirstLayout(null)}>Dismiss</button>
        </div>
      ) : null)}
      <div className="relative flex-1 min-h-0">
      {/* the planner stays mounted under the other tabs: its view, selection, edits and history are kept */}
      <div className="absolute inset-0 flex flex-col" data-testid="planner-tab" aria-hidden={projectTab !== 'planner' || undefined} {...(projectTab !== 'planner' ? { inert: '' } : {})}>
      <CensusBanner />
      {/* Order-8: on a commercial-only lot the multifamily refusal (and its
          "draw the house" switch) is the wrong conversation — no residential
          use is permitted. The capacity card carries the deal number instead. */}
      {nonResidentialOnly && plannerCtx && (
        <CommercialCapacityCard
          zoning={(parcel.zoning as string | undefined) ?? plannerCtx.context.zoning_base ?? null}
          uses={permittedUses}
          lotSqft={
            typeof plannerCtx.context.entitlement_capacity?.lot_sqft === 'number'
              ? (plannerCtx.context.entitlement_capacity.lot_sqft as number)
              : null
          }
          maxFar={plannerCtx.solver_brief.hard_constraints.max_far ?? null}
          maxHeightFt={plannerCtx.solver_brief.hard_constraints.max_height_ft ?? null}
          maxImperviousPct={plannerCtx.solver_brief.hard_constraints.max_impervious_pct ?? null}
          frontSetbackFt={plannerCtx.solver_brief.hard_constraints.front_setback_ft ?? null}
          rearSetbackFt={plannerCtx.solver_brief.hard_constraints.rear_setback_ft ?? null}
          allowableGsf={
            typeof plannerCtx.context.entitlement_capacity?.max_gfa_sqft === 'number'
              ? (plannerCtx.context.entitlement_capacity.max_gfa_sqft as number)
              : null
          }
        />
      )}
      {spOrdinance && (
        <div data-testid="sp-ordinance" className="mx-4 mt-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <div className="font-semibold">
            Specific Plan{spOrdinance.district ? ` · ${spOrdinance.district}` : ''} — uses and standards are set by {spOrdinance.ordinance ?? 'its SP ordinance'}{spOrdinance.caseNo ? ` (${spOrdinance.caseNo})` : ''}, which is not loaded.
          </div>
          <div className="mt-1 text-xs text-amber-800">
            {spOrdinance.reason ?? 'No as-of-right use can be resolved from the district alone.'} Nothing is compiled or drawn from the base code: a plan here waits for the ordinance to be loaded into the engine.
          </div>
        </div>
      )}
      {lanesParcel && (
        <div data-testid="lanes-reference" data-state={lanesRef?.fid === contextOgcFid ? lanesRef?.state ?? 'offered' : 'offered'} className="mx-4 mt-3 rounded-lg border border-sky-300 bg-sky-50 px-4 py-3 text-sm text-sky-950">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">The Lanes · Phase 1 recorded reference block</span>
            <span className="text-xs text-sky-800">SP {LANES_GOVERNING.sp} ({LANES_GOVERNING.ordinance}) governs; it is not loaded, so the block is drawn from the record, not generated or checked against the SP.</span>
            <button type="button" data-testid="lanes-reference-open" onClick={openLanesReference} disabled={lanesRef?.state === 'loading' && lanesRef.fid === contextOgcFid}
              className="ml-auto rounded border border-sky-400 bg-white px-2 py-0.5 text-xs font-medium text-sky-900 hover:bg-sky-100 disabled:opacity-60">
              {lanesRef?.state === 'loading' && lanesRef.fid === contextOgcFid ? 'Placing the 20 homes…' : lanesRef?.state === 'shown' && lanesRef.fid === contextOgcFid ? 'Draw it again' : 'Open the reference block'}
            </button>
          </div>
          {lanesRef?.fid === contextOgcFid && lanesRef.state === 'error' && <div className="mt-1 text-xs text-red-700">The block could not be built: {lanesRef.error}</div>}
          {lanesRef?.fid === contextOgcFid && lanesRef.state === 'shown' && lanesRef.ref && (
            <ul className="mt-2 grid grid-cols-1 gap-x-4 gap-y-0.5 text-xs sm:grid-cols-2" data-testid="lanes-reference-evidence">
              {lanesRef.ref.evidence.map(e => (
                <li key={e.layer} data-basis={e.basis}>
                  <span className={`mr-1 rounded px-1 py-px text-[10px] font-medium ${e.basis === 'recorded' || e.basis === 'catalogue' ? 'bg-emerald-100 text-emerald-900' : e.basis === 'not loaded' ? 'bg-red-100 text-red-900' : 'bg-amber-100 text-amber-900'}`}>{e.basis}</span>
                  {e.layer}: <span className="text-sky-800">{e.detail}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {unsupportedUse && !nonResidentialOnly && (() => {
        // the ordinance caps the parcel row carries (the compiler is not asked for a use it cannot type)
        const row = parcel as unknown as Record<string, unknown>;
        const num = (k: string): number | null => (typeof row[k] === 'number' && Number.isFinite(row[k] as number) ? (row[k] as number) : null);
        const lotSqft = num('sqft') ?? (num('deeded_acres') != null ? Math.round((num('deeded_acres') as number) * 43560) : null);
        const maxFar = num('max_far');
        const label = unsupportedUse.replace(/_/g, ' ');
        return (
          <div data-testid="unsupported-use">
            <CommercialCapacityCard
              zoning={(parcel.zoning as string | undefined) ?? null}
              uses={permittedUses.filter(u => NON_RESIDENTIAL_USES.has(u))}
              residentialPermitted={permittedUses.filter(u => /multi_family|multifamily|two_family|single_family/.test(u))}
              lotSqft={lotSqft}
              maxFar={maxFar}
              maxHeightFt={null}
              maxImperviousPct={num('max_impervious_coverage_pct')}
              frontSetbackFt={num('min_front_setback_ft')}
              rearSetbackFt={num('min_rear_setback_ft')}
              allowableGsf={lotSqft != null && maxFar != null ? Math.round(lotSqft * maxFar) : null}
            />
            <div data-testid="unsupported-use-note" className="mx-4 mb-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              <span className="font-semibold">{label.charAt(0).toUpperCase() + label.slice(1)} is permitted here, but no massing engine draws {label} geometry yet.</span>{' '}
              The capacity card above is the ordinance arithmetic (lot area × FAR), not a plan. To draw a plan, pick a residential use the district permits
              {permittedUses.some(u => /multi_family|multifamily/.test(u)) ? ' (multi-family is permitted here, with conditions)' : ''} in the use selector.
            </div>
          </div>
        );
      })()}
      {!nonResidentialOnly && !unsupportedUse && isRefusal(buildability) && product === 'apartments' && buildability && layoutShown !== 'neighborhood'
        // the lot-of-record house is on the sheet: the apartment refusal is no longer the answer
        && !displayElements.some(e => e.id.startsWith('sfseed-')) && (
        <RefusalCard
          buildability={buildability}
          onSwitchToTownhomes={() => handleProductChange('townhomes')}
          onDrawSfSeed={
            buildability.suggested_typology === 'single_family' &&
            (permittedUses.length === 0 || permittedUses.includes('single_family'))
              ? handleDrawSfSeed
              : undefined
          }
        />
      )}
      {/* Order-6 item 5c: a failed server plan is an ERROR CARD naming its
          cause + Retry — never an improvised worker plan. Distinct from the
          compile-blocked Retry screen (context unknown) and the generation-
          blocked banner (use not permitted): this is "the rules are known,
          the massing engine failed". */}
      {serverPlanError && !compileBlocked && !unsupportedUse && (
        <div
          data-testid="server-plan-error"
          className="mx-4 mt-3 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900"
        >
          <div className="font-semibold">Server plan failed</div>
          <div className="mt-1 text-xs text-red-800">{serverPlanError}</div>
          <button
            type="button"
            data-testid="server-plan-retry"
            onClick={() => {
              setServerPlanError(null);
              setIsGenerating(true);
              runServerMfPlan({ seed: mfSeedRef.current, pins: mfPinsRef.current })
                .then(ok => {
                  if (!ok) {
                    setServerPlanError(serverFailCauseRef.current ?? 'The massing service did not respond.');
                  }
                })
                .catch(() => setServerPlanError(serverFailCauseRef.current ?? 'The massing service did not respond.'))
                .finally(() => setIsGenerating(false));
            }}
            className="mt-2 rounded-md bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
          >
            Retry
          </button>
        </div>
      )}
      {/* Live KPI bar — always visible, ticks during drags/slider moves */}
      {/* the Site Planner's toolbar (handoff mockup 02): the views on the left, the plan actions on the right. The
          drawing and editing tools sit behind Edit plan; the figures read under the canvas. */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2 bg-white border-b border-gray-200 flex-shrink-0" data-testid="planner-toolbar">
        <div className="inline-flex rounded-lg border border-gray-300 text-[15px] flex-shrink-0" role="group" aria-label="View">
          <button
            onClick={() => setViewMode('2d')}
            aria-pressed={viewMode === '2d'}
            className={`px-4 py-1.5 rounded-l-lg ${viewMode === '2d' ? 'bg-blue-50 text-blue-700 font-semibold' : 'bg-white text-gray-800 hover:bg-gray-50'}`}
          >
            2D Plan
          </button>
          <button
            onClick={() => setViewMode('3d')}
            aria-pressed={viewMode === '3d'}
            className={`px-4 py-1.5 border-l border-gray-300 ${viewMode === '3d' ? 'bg-blue-50 text-blue-700 font-semibold' : 'bg-white text-gray-800 hover:bg-gray-50'}`}
          >
            3D Massing
          </button>
          {!classicDrawing && scene && scene.buildings.length > 0 && (
            <button
              data-testid="view-section"
              onClick={() => { setSheetsAsk({ initial: 'section', printSet: false }); setSheetsOpen(true); }}
              disabled={draftMode || !!compileBlocked}
              title="Section A–A: a schematic cut through the building, with the setbacks and the zoning height control"
              className="px-4 py-1.5 border-l border-gray-300 bg-white text-gray-800 hover:bg-gray-50 disabled:opacity-40"
            >
              Section
            </button>
          )}
          {!classicDrawing && !draftMode && projectTab === 'planner' && scene?.buildings.some(b => b.use === 'apartments')
            && stackEnabled && (
            <button ref={stackTrigger} type="button" aria-haspopup="dialog" data-testid="open-building-stack"
              title="Review floors, site parking, and the garage for this option"
              className="px-4 py-1.5 border-l border-gray-300 bg-white text-gray-800 hover:bg-gray-50"
              onClick={openStack}>
              Building stack
            </button>
          )}
          {!classicDrawing && scene && (scene.buildings.length > 0 || topo) && (
            // the cut/fill module, a view of its own beside 3D Massing and Section (owner, 12-08); on a plan with no lots it
            // reads the ground as it is (0 Martingale Dr, owner 12-08: "maringale should have a grading button")
            <button type="button" data-testid="view-grading" onClick={() => setViewMode('grading')} aria-pressed={viewMode === 'grading'}
              title="Cut and fill, earthwork, walls, driveway and street grades, measured on the 3D's graded surface"
              className={`px-4 py-1.5 border-l border-gray-300 ${viewMode === 'grading' ? 'bg-blue-50 text-blue-700 font-semibold' : 'bg-white text-gray-800 hover:bg-gray-50'}`}>
              Grading
            </button>
          )}
          {!classicDrawing && scene && topo && (
            // water, sewer and electric beside the grading (owner, 12-08: "We should add a utilities plan next to grading")
            <button type="button" data-testid="view-utilities" onClick={() => setViewMode('utilities')} aria-pressed={viewMode === 'utilities'}
              title="Water, sanitary sewer and electric laid out from the plan's streets and homes, with a gravity check and quantities"
              className={`px-4 py-1.5 border-l border-gray-300 ${viewMode === 'utilities' ? 'bg-blue-50 text-blue-700 font-semibold' : 'bg-white text-gray-800 hover:bg-gray-50'}`}>
              Utilities
            </button>
          )}
          <div className="relative border-l border-gray-300">
            <button type="button" onClick={() => setLayersOpen(o => !o)} aria-expanded={layersOpen} data-testid="layers-menu"
              className={`px-4 py-1.5 rounded-r-lg ${showTopo || showSeed || showGrading ? 'bg-blue-50 text-blue-700' : 'bg-white text-gray-800 hover:bg-gray-50'}`}>
              Layers
            </button>
            <div className={layersOpen ? 'absolute left-0 top-full z-50 mt-1 flex min-w-[12rem] flex-col overflow-hidden rounded-lg border border-gray-200 bg-white text-sm shadow-lg' : 'hidden'} data-testid="layers-panel">
          {/* the engine's first pass, an engineering view: off the toolbar, behind ?debug=seed (owner, 11-27) */}
          {quickMassingAvailable && seedDiagnostics && (
            <button
              data-testid="seed-toggle"
              onClick={() => setShowSeed(v => !v)}
              title="Quick massing: the engine's fast first-pass composition (zones, access spine, parking bays, one connected bar) that the full solve starts from. Not the solved plan."
              className={`px-3 py-2 text-left ${showSeed ? 'bg-emerald-600 text-white' : 'bg-white text-gray-700 hover:bg-gray-50'}`}
            >
              Quick massing
            </button>
          )}
          {topo && (
            <button
              data-testid="topo-toggle"
              onClick={() => setShowTopo(v => !v)}
              title={`Existing contours — ${topo.source ?? 'USGS 3DEP 1 m DEM'}, 1-ft interval (index 5 ft), NAVD88`}
              className={`px-3 py-2 text-left ${showTopo ? 'bg-amber-700 text-white' : 'bg-white text-gray-700 hover:bg-gray-50'}`}
            >
              Topo
            </button>
          )}
          {topo && scene && (
            <button
              data-testid="grading-layer-toggle"
              onClick={() => setShowGrading(v => !v)}
              aria-pressed={showGrading}
              title="Grading plan: proposed contours, finished floors, retaining walls and slope arrows. The same graded surface as the Grading view, the 3D and the pro forma's earthwork."
              className={`px-3 py-2 text-left ${showGrading ? 'bg-amber-900 text-white' : 'bg-white text-gray-700 hover:bg-gray-50'}`}
            >
              Grading
            </button>
          )}
              {!topo && !(quickMassingAvailable && seedDiagnostics) && <span className="px-3 py-2 text-gray-500">No extra layers for this parcel.</span>}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 max-w-full">
        {sfEngineLine && (
          <span
            className={`flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11.5px] ${sfEngineLine.state === 'on' ? 'border-emerald-300 bg-emerald-50 text-emerald-900' : 'border-amber-300 bg-amber-50 text-amber-900'}`}
            data-testid="feedback-engine" data-state={sfEngineLine.state}
          >
            {sfEngineLine.text}
          </span>
        )}
        <PlanFeedback
          ogcFid={contextOgcFid}
          zoning={typeof parcel.zoning === 'string' ? parcel.zoning : null}
          product={feedbackProduct}
          leversProduct={podiumOnSheet ? 'multifamily_podium' : feedbackProduct}
          redrawing={isGenerating || isGeneratingLots || plannerLoading || sfEngineBusy}
          run={feedbackRun}
          generator={planLineage?.generatorVersion ?? null}
          revision={scene?.identity.planRevision ?? null}
          view={viewMode === '3d' ? '3d' : '2d'}
          selection={feedbackSelection}
          plan={feedbackPlan}
          capture={feedbackCapture}
          canApply={feedbackCanApply}
          onApply={applyFeedbackChanges}
          onRevert={revertFeedbackChanges}
        />
        <ExportMenu
          address={parcel.address ?? parcelIdStr}
          schemeName={exportSchemeName}
          revision={scene?.identity.planRevision ?? null}
          blocked={exportBlocked}
          choices={exportChoices}
        />
        {parcelIdStr === '660125' && (
          <button type="button" data-testid="mt-view-street-entry-draft" aria-haspopup="dialog" onClick={() => setMtViewStudyOpen(true)}
            className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-900 hover:bg-gray-50">
            Street-entry draft
          </button>
        )}
        {/* the Schemes tab sits at the foot of the right rail, below the fold on a laptop: the button brings it into view */}
        <button type="button" data-testid="plan-compare" onClick={() => { setDockTab('schemes'); setDockOpen(true); requestAnimationFrame(() => document.querySelector('[data-testid="dock"]')?.scrollIntoView?.({ block: 'nearest' })); }}
          title="Compare the options drawn for this parcel"
          className="rounded-lg border border-gray-300 bg-white px-4 py-1.5 text-[15px] text-gray-900 hover:bg-gray-50">
          Compare options
        </button>
        {/* Home selection was two buttons with crossed names inside "Edit plan" (owner, 12-10: "it feels very clunky"): one
            button, on show whenever the plan has house lots, opening the one Homes panel. */}
        {homesAvailable && (
          <button type="button" data-testid="home-designs" aria-expanded={homesOpen} onClick={() => (homesOpen ? closeHomes() : openHomes())}
            title="Choose the home on each lot: the homes that fit, their size, beds, baths and price"
            className={`inline-flex items-center gap-2 rounded-lg border px-4 py-1.5 text-[15px] ${homesOpen ? 'border-blue-600 bg-blue-50 text-blue-700' : 'border-gray-300 bg-white text-gray-900 hover:bg-gray-50'}`}>
            <HomeIcon className="h-4 w-4" />Homes
          </button>
        )}
        <button type="button" data-testid="plan-edit" aria-pressed={editMode} onClick={() => setEditMode(m => !m)}
          title={editMode ? 'Put the editing tools away' : 'Edit the plan: drawing tools, Add Building, undo and redo, recalculate and save'}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-1.5 text-[15px] font-semibold ${editMode ? 'border border-blue-600 bg-white text-blue-700' : 'bg-blue-600 text-white hover:bg-blue-700'}`}>
          <Pencil className="h-4 w-4" />{editMode ? 'Done editing' : 'Edit plan'}
        </button>
        </div>
      </div>
      {editMode && (
        <div className="flex flex-wrap items-center gap-2 px-4 py-1.5 bg-blue-50/60 border-b border-blue-100 flex-shrink-0 text-sm" data-testid="planner-edit-bar">
        <div className="inline-flex rounded-lg border border-gray-200 overflow-hidden text-sm">
          <button
            onClick={() => (homeCanUndo ? stepHomeHistory('undo') : undo())}
            disabled={!canUndo}
            data-testid="plan-undo"
            title={homeCanUndo ? 'Undo the last home change (Ctrl+Z)' : canUndo ? 'Undo the last change to the plan (Ctrl+Z)' : 'Nothing to undo yet'}
            className="px-2.5 py-1.5 bg-white text-gray-600 hover:bg-gray-50 disabled:opacity-30 disabled:cursor-not-allowed"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            onClick={() => (homeCanRedo ? stepHomeHistory('redo') : redo())}
            disabled={!canRedo}
            data-testid="plan-redo"
            title={homeCanRedo ? 'Redo the home change (Ctrl+Shift+Z)' : 'Redo (Ctrl+Shift+Z)'}
            className="px-2.5 py-1.5 bg-white text-gray-600 hover:bg-gray-50 disabled:opacity-30 disabled:cursor-not-allowed border-l border-gray-200"
          >
            <Redo2 className="w-4 h-4" />
          </button>
        </div>
        <span className="text-xs text-gray-600">Editing: the drawing tools are on the left of the canvas; Add Building is above it.</span>
        </div>
      )}
      {/* What is being built, in one plain sentence, before any receipt: the
          solver's basis line below it is the audit trail, not the answer. */}
      {homesOpen && homesAvailable && projectTab === 'planner' && <ErrorBoundary fallback={error => (
        <div className="home-studio-standby p-4 bg-white border" role="alert">
          <p>Homes couldn’t open. The site and your edits are intact.</p>
          <button type="button" className="underline mr-4" onClick={closeHomes}>Close</button>
          {isChunkLoadError(error) && <button type="button" className="underline" onClick={moveToNewRelease}>Open updated planner</button>}
        </div>
      )}><React.Suspense fallback={<div className="home-studio-standby p-4 bg-white border" role="status">Opening Homes…</div>}>
        <HomeStudio
          siteBoundary={homeStudioBoundary}
          maxHeightFt={homeHeightLimitFt}
          maxStories={homeHeightStories}
          elements={baseElements}
          selected={sceneSelectedIds[0] ?? homeDesignerTarget?.houseId ?? null}
          initialDesignId={homeDesignerTarget?.designId ?? null}
          initialHouseId={homeDesignerTarget?.houseId ?? null}
          initialHouseIds={homeDesignerTarget?.houseIds ?? []}
          designs={HOME_DESIGNS}
          projectDesignIds={projectPlans?.designIds ?? []}
          projectName={projectPlans?.project.name ?? null}
          projectMissing={projectPlans?.project.missing ?? null}
          governingRulesLoaded={governingRulesLoaded}
          stockPlans={sfStockDesigns}
          stockSetbacks={homeSetbacks}
          {...(stockRows ? { stockEligibilityRows: stockRows } : {})}
          onApplyConcept={(designId, houseId, lock, intent, revision) => { const ok = handleConceptApplyMany(designId, [houseId], lock, intent, revision); if (ok) handleSceneSelection([houseId]); return ok; }}
          onApplyConceptMany={(designId, houseIds, lock, intent, revision) => { const ok = handleConceptApplyMany(designId, houseIds, lock, intent, revision); if (ok) handleSceneSelection(houseIds); return ok; }}
          onApplyStockMany={sfStockDesigns.length > 0 ? (designId, houseIds, lock) => { const ok = handleHousingDesignMany(designId, houseIds, lock); if (ok) handleSceneSelection(houseIds); return ok; } : undefined}
          onApplyStock={sfStockDesigns.length > 0 ? (designId, houseId, lock) => { const ok = handleHousingDesignMany(designId, [houseId], lock); if (ok) handleSceneSelection([houseId]); return ok; } : undefined}
          onClose={closeHomes}
          preview={activeHome}
          onCancelPreview={() => setHouseStudy(null)}
          onUnlockHome={handleUnlockHome}
          pricePerHeatedSf={homePricePerHeatedSf}
          priceByHeatedSf={homePriceByHeatedSf}
          onPreviewEmptyLots={canPreviewHomes ? openHomePreview : undefined}
          onFillAllLots={handleFillAllLots}
          session={homesSession?.parcel === parcelIdStr ? homesSession : null}
          onSessionChange={onHomesSessionChange}
          onTargetLot={id => {
            setHouseStudy(null);
            handleSceneSelection([id]);
          }}
          onPreview={(study, targetView) => {
            if (targetView === '3d') setViewMode('3d');
            setHouseStudy({ parcel: parcelIdStr, base: baseElements, study,
              ...(targetView === '3d' ? { focusToken: ++homeFocusRequest.current } : {}) });
            handleSceneSelection([study.house]);
          }}
        />
      </React.Suspense></ErrorBoundary>}
      {plansWorkspaceOpen && !apartmentMassing && projectTab === 'planner' && <ErrorBoundary fallback={null}><React.Suspense fallback={null}>
        <BuildablePlansWorkspace
          elements={baseElements}
          parcelId={parcelIdStr}
          open={plansWorkspaceOpen}
          siteBoundary={homeStudioBoundary}
          maxHeightFt={homeHeightLimitFt}
          maxStories={homeHeightStories}
          governingRulesLoaded={governingRulesLoaded}
          onPreviewHomes={canPreviewHomes ? openHomePreview : undefined}
          onCommitMixedHomes={(requests, lock, intent) => {
            const ok = handleConceptAssignments(requests, lock, intent);
            if (ok) handleSceneSelection(requests.map(r => r.houseId));
            return ok;
          }}
          onClose={() => setPlansWorkspaceOpen(false)}
          onOpenLotDesigner={({ lotKey, designId, houseIds = [] }) => {
            const houses = residentialHomes(baseElements);
            const house = houses.find(e => e.id === lotKey || e.properties?.lotId === lotKey) ??
              houses.find(e => e.id === `lanes-house-${String(lotKey).replace(/^lanes-lot-/, '')}`) ??
              houses.find(e => houseIds.includes(e.id)) ?? houses.find(e => e.id === sceneSelectedIds[0]) ?? houses[0];
            if (!house) {
              setHomeAssignmentError(
                designId
                  ? `No house lot is on this sheet yet for ${designId}. Generate or load lots, then open Homes again.`
                  : 'No house lot is on this sheet yet. Generate or load lots before opening Homes.',
              );
              return;
            }
            setHomeDesignerTarget({ houseId: house.id, designId: designId ?? null, houseIds });
            openHomes();
            handleSceneSelection(houseIds.length ? houseIds : [house.id]);
          }}
        />
      </React.Suspense></ErrorBoundary>}
      {homeAssignmentError && <div role="alert" data-testid="home-assignment-error" className="flex justify-between gap-3 border-y border-amber-200 bg-amber-50 px-4 py-1.5 text-sm text-amber-950"><span>{homeAssignmentError}</span><button type="button" className="underline" onClick={() => setHomeAssignmentError(null)}>Dismiss</button></div>}
      {homeHistory && !activeHome && <div role="status" data-testid="home-change-status" className="flex flex-wrap items-center justify-between gap-2 border-y border-sky-200 bg-sky-50 px-4 py-1 text-xs text-sky-950">
        <span>{homeHistory.message}</span>
        <span className="flex gap-3">
          <button type="button" className="underline disabled:opacity-40 disabled:no-underline" disabled={!homeHistory.past.length} onClick={() => stepHomeHistory('undo')}>Undo home change</button>
          <button type="button" className="underline disabled:opacity-40 disabled:no-underline" disabled={!homeHistory.future.length} onClick={() => stepHomeHistory('redo')}>Redo</button>
        </span></div>}
      {offer && <div role="status" data-testid="home-recovery" className="fixed inset-x-0 bottom-0 z-30 flex flex-wrap items-center justify-between gap-2 border-y border-sky-200 bg-sky-50 px-4 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] text-sm text-sky-950 shadow-lg sm:static sm:z-auto sm:shadow-none">
        <span><strong>Restore your unsaved home choices ({offer.list.length} {offer.list.length === 1 ? 'lot' : 'lots'})?</strong>{' '}
          Kept on this browser for 24 hours after your last edit. Each home will be checked for fit.</span>
        {homeRecovery.error && <div role="alert" data-testid="home-recovery-error" className="max-h-28 w-full overflow-auto text-amber-950">{homeRecovery.error}</div>}
        <div className="flex items-center gap-3">
          <button type="button" data-testid="home-recovery-restore" className="rounded bg-sky-900 px-3 py-1.5 font-medium text-white hover:bg-sky-800" onClick={restoreHomeChoices}>Restore</button>
          <button type="button" data-testid="home-recovery-discard" className="px-2 py-1.5 underline" onClick={homeRecovery.discard}>Discard</button>
        </div>
      </div>}
      {!offer && homeRecovery.error && <div role="alert" data-testid="home-recovery-error" className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-950">{homeRecovery.error}</div>}
      {recovery && !isGenerating && !isGeneratingLots && <div role="status" data-testid="plan-recovery" className="flex flex-wrap items-center justify-between gap-2 border-y border-sky-200 bg-sky-50 px-4 py-1.5 text-xs text-sky-950">
        <span><strong>A copy of this plan from before the update is kept in this browser</strong> (taken {new Date(recovery.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}{recovery.revision ? `, revision ${recovery.revision.slice(0, 8)}` : ''}). The plan on screen is a fresh solve.</span>
        <span className="flex gap-3">
          <button type="button" className="underline" data-testid="plan-recovery-restore" onClick={restoreRecovery}>Restore the copy</button>
          <button type="button" className="underline" data-testid="plan-recovery-discard" onClick={() => { clearRecovery(); setRecovery(null); }}>Discard it</button>
        </span></div>}
      {homeLockConflict && <div role="alert" data-testid="home-lock-conflict" className="flex flex-wrap items-center justify-between gap-2 border-y border-red-200 bg-red-50 px-4 py-1.5 text-xs text-red-900">
        <span><strong>Locked homes this plan cannot keep:</strong> {homeLockConflict.lost.map(l => `${l.designId.replace(/^abhp:/, '')} on ${l.lotLabel} — ${l.reason}`).join('; ')}.</span>
        <span className="flex gap-3">
          <button type="button" className="underline" data-testid="home-lock-return" onClick={() => {
            // a solve still on its way would land on top of the plan returned to: it no longer counts
            planRequests.invalidate();
            const b = homeLockConflict.before;
            setHomeLockConflict(null);
            setSfV1Summary(b.summary);
            setThV3Summary(b.th);
            setSfImperviousBaseSf(b.impBase);
            setPlanBasis(b.basis);
            setPlanLineage(b.lineage);
            setSfV1Shown(b.shown);
            sfV1ShownRef.current = b.shown;
            thParamsRef.current = b.thOptions;
            sfV1OverrideRef.current = b.override;
            setSfV1Override(b.override);
            setHomeCarry(null);
            homeAssignmentsRef.current = { parcel: parcelIdStr, list: b.assignments };
            setPlanOutput(b.elements, b.metrics);
          }}>Return to the previous plan</button>
          <button type="button" className="underline" data-testid="home-lock-accept" onClick={() => setHomeLockConflict(null)}>Keep the new plan</button>
        </span></div>}
      <ReworkToFitNotice violations={violations} />
      {sfV1OnSheet && sfV1Summary?.homeOverlapNote && <div role="status" data-testid="home-overlap-status" className="border-y border-amber-200 bg-amber-50 px-4 py-1 text-xs text-amber-950">{sfV1Summary.homeOverlapNote}.</div>}
      {homeCarry && !homeHistory && !activeHome && (homeCarry.kept > 0 || homeCarry.lost.length > 0) && <div role="status" data-testid="home-carry-status" className={`border-y px-4 py-1 text-xs ${homeCarry.lost.length ? 'border-amber-200 bg-amber-50 text-amber-950' : 'border-sky-200 bg-sky-50 text-sky-950'}`}>
        {homeCarry.kept > 0 && <span>Kept {homeCarry.kept} home choice{homeCarry.kept === 1 ? '' : 's'} on the new plan. </span>}
        {homeCarry.lost.map(l => <span key={l.lotLabel + l.designId} className="block">Not kept on this plan: {l.designId.replace(/^abhp:/, '')} on {l.lotLabel} — {l.reason}. It comes back on a plan where it fits.</span>)}
      </div>}
      {/* the street access finding is a strip above the view, with the other notices: it stood over the middle of the 2D
          plan, the 3D view and the Grading earthwork table, and hid a row of it (live audit 12-10, 2400 W Heiman St) */}
      {access && !draftMode && (accessNote || access.state !== 'verified') && (
        <div data-testid="landlocked-banner" data-access-type={engineAccess?.type ?? 'frontage-layer'} title={accessNote?.detail ?? undefined}>
          <AccessCard finding={accessNote ? { ...access, headline: accessNote.text } : access} highlighted={showFrontage} onHighlight={setShowFrontage} />
        </div>
      )}
      {activeHome && <div role="status" className="flex flex-wrap items-center justify-between gap-2 border-y border-emerald-200 bg-emerald-50 px-4 py-1 text-xs text-emerald-950">
        <span><strong>{activeHome.name} · site preview, not applied.</strong> The yield, site checks and underwriting figures describe the base scheme. Rooms are schematic zones (kitchen, baths, HVAC), not full interior design.</span>
        <button type="button" className="underline" onClick={() => setHouseStudy(null)}>Return to base scheme</button></div>}
      {viewMode === '3d' && projectTab === 'planner' && canPreviewHomes && !activeHome && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-y border-sky-200 bg-sky-50 px-4 py-1 text-xs text-sky-950" data-testid="catalog-home-preview">
          <span role="status">
            {!showHomePreview ? 'Empty lots show their building pad only.' : !previewComplete && !previewedHomeCount ? 'Checking lots for compatible catalog models…' : screenedHomes?.skipped
              ? screenedHomes.skipped : previewedHomeCount
                ? `${previewedHomeCount} of ${previewScope.pads} empty lots show a home that fits, for preview only.`
                : 'No home in the catalogue fits the empty lots. They still show their building pad only.'}
            {showHomePreview && !previewComplete && previewedHomeCount > 0 && ' Checking remaining lots…'}
            {showHomePreview && previewedHomeCount > 0 && ` Existing assignments and site checks are unchanged.${!homeHeightKnown ? ' Parcel height limit not verified.' : ''}`}
          </span>
          <span className="flex items-center gap-3">
            {/* make the previewed homes part of the plan, so the 2D, the 3D, the grading, the utilities and the pro forma
                all carry them (owner, 12-08: "add the apply button") */}
            {showHomePreview && previewComplete && previewedHomeCount > 0 && (
              <button type="button" data-testid="apply-home-preview" className="rounded bg-sky-700 px-2 py-0.5 font-semibold text-white hover:bg-sky-800"
                onClick={applyHomePreview}>
                Apply these {previewedHomeCount} home{previewedHomeCount === 1 ? '' : 's'}
              </button>
            )}
            <button type="button" className="font-medium underline"
              onClick={() => showHomePreview ? setHomePreviewChoice({ parcel: parcelIdStr, enabled: false }) : openHomePreview()}>
              {showHomePreview ? 'Show base plan' : 'Preview a home on each empty lot'}
            </button>
            {/* the lot-by-lot route is the one Homes panel: this banner was a third way in, on show in 3D only */}
            {!showHomePreview && !homesOpen && <button type="button" className="font-medium underline" data-testid="catalog-home-preview-homes" onClick={openHomes}>Choose in Homes</button>}
          </span>
        </div>
      )}
      {!seedViewOn && !compact3d && <BuiltHeadline metrics={accessAwareMetrics} elements={elements} />}
      {!seedViewOn && !activeHome && !!scene?.pools?.length ? (
        <div className="flex flex-wrap gap-x-4 gap-y-0.5 border-b border-gray-100 bg-white px-4 py-1 text-xs text-gray-600" data-testid="pool-status">
          {scene.pools?.length ? scene.pools.map((pool, index) => (
            <span key={pool.id} data-pool-status={pool.status} className={pool.status === 'does-not-fit' ? 'text-amber-900' : undefined}>
              <strong>{scene.pools!.length > 1 ? `Pool ${index + 1}` : 'Pool'} · {pool.status === 'included' ? 'Included' : 'Does not fit'}</strong>
              {pool.status === 'included'
                ? ` · ${pool.waterSqFt?.toLocaleString('en-US')} SF water${pool.deckOutsideWaterSqFt != null ? ` · ${pool.deckOutsideWaterSqFt.toLocaleString('en-US')} SF deck outside water` : ''} · ${pool.support === 'garage-deck' ? `garage deck (+${pool.deckElevationFt} ft estimated)` : 'at grade'} · ${pool.furnished ? `${pool.loungers} loungers · ${pool.umbrellas} umbrellas` : 'no seating or enclosure shown'}`
                : ` · ${pool.reason}`}
            </span>
          )) : null}
        </div>
      ) : null}
      {/* 2026-09-04 (Eric, 2622 W Heiman: "difficult to see the site planner,
          there is a ton of data"): the basis line, the context lineage, the
          highest-and-best comparator and the buildout ladder fold into ONE
          row that opens on demand — the canvas is the page. A blocked or
          stale state opens the row itself. */}
      {(!compact3d || planStale || generationBlocked) && (displayBasis || plannerCtx || plannerLoading || planStale || generationBlocked || (maxBuildout && !draftMode)) && (
        <PlanBasisDisclosure
          summary={basisSummary}
          tone={basisTone}
          forceOpen={contextState === 'blocked' || contextState === 'stale'}
        >
          {displayBasis && (
            <div className="text-xs text-gray-600">
              <span className="font-medium text-gray-700">{seedViewOn ? 'Quick massing basis:' : 'Plan basis:'}</span> {basisShown}
            </div>
          )}
          <ContextLineage
            state={contextState}
            activeContext={plannerCtx}
            lineage={planLineage}
            blockedReason={physicalBlockReason
              ? `The site is not developable as mapped: ${physicalBlockReason}. "${contextUse.replace(/_/g, ' ')}" itself is permitted here.`
              : `"${contextUse.replace(/_/g, ' ')}" is not permitted as-of-right on this parcel. Pick a permitted use in the Design Context panel.`}
          />
          {/* Draft plans never wear the authoritative Max-GSF dressing — a
              degraded solve reporting achievable-GSF capture is exactly the
              "broken plan in current dress" failure. */}
          {contextOgcFid != null && permittedUses.length > 1 && !draftMode && !compileBlocked && (
            <HbuStrip
              ogcFid={contextOgcFid}
              uses={permittedUses}
              activeUse={contextUse}
              onSelectUse={handleUseChange}
              statement={apartmentMax?.statement ?? null}
            />
          )}
          {rezoneLine && !draftMode && (
            // the buildout envelope (fn_max_buildout) is the parcel as zoned; under a rezoning the caps in the header are the district's
            <div className="mx-4 my-2 rounded-md border border-violet-200 bg-violet-50 px-3 py-2 text-[13px] text-violet-900" data-testid="rezone-buildout-note">
              {rezoneLine}: the plan and its caps (units, floor area, FAR, height) follow {plannerCtx?.rezone?.district}'s standards. The as-zoned upper-bound panel is hidden while the scenario is drawn.
            </div>
          )}
          {maxBuildout && !draftMode && !rezoneLine && (
            <MaxBuildoutHeadline
              buildout={maxBuildout}
              achievedGsf={metrics?.totalBuiltSF ?? null}
              currentStories={planLineage?.floors ?? null}
              optimizationStatus={metrics?.optimizationStatus ?? null}
              optimizationProof={metrics?.optimizationProof ?? null}
              constructionType={massingProg?.construction_type ?? null}
              statement={apartmentMax?.statement ?? null}
            />
          )}
        </PlanBasisDisclosure>
      )}

      <div className="flex-1 min-h-0 flex flex-col xl:flex-row gap-4 p-4 overflow-auto xl:overflow-hidden">
        {!leftRailCollapsed && !(homesOpen && homesAvailable) && (
        <div className="w-full xl:w-72 min-w-0 flex-shrink-0 xl:min-h-0 xl:overflow-y-auto overflow-x-hidden break-words space-y-4">
          {isRmLayout && (
            <LayoutChoicePanel
              // a land price typed for one parcel never carries to the next
              key={parcelIdStr}
              choice={layoutChoice}
              competition={sfV1Competition}
              shown={layoutShown}
              shownRequested={layoutShownRequested}
              auto={layoutAuto}
              busy={isGeneratingLots || isGenerating}
              onChoose={handleLayoutChoose}
              onViewCandidate={handleViewNeighborhood}
              onRetry={() => { if (contextOgcFid != null) runLayoutCompetition(contextOgcFid); }}
              thV3={thParkingSummary}
              thV3Error={thV3Error}
              shownFacts={layoutShownFacts}
              factsRevision={layoutFactsRevision}
            />
          )}
          {planPattern && (
            <PlanPatternPanel
              plan={planPattern}
              drawn={thV3OnSheet && thV3Summary
                ? {
                    label: `${thV3Summary.homes} townhomes${thV3Summary.pattern ? ` (${thV3Summary.pattern})` : ''}`,
                    source: 'the townhome engine (th_v3): the neighborhood layout, attached homes by right',
                    // a failing check is not rolled up into a reassuring chip (handoff 11-27)
                    chip: thV3Summary.requiredFails.length ? `drawn · ${thV3Summary.requiredFails.length} check${thV3Summary.requiredFails.length === 1 ? '' : 's'} fail` : 'drawn by right',
                  }
                : sfV1Summary && displayElements.some(e => e.id.startsWith('sfseed-'))
                ? { label: 'One house on the lot', source: 'the single-family seed (sf_seed_v1) on a parcel the by-right generator gives no new lots' }
                : sfV1Summary
                ? {
                    label: sfV1Summary.status === 'skipped'
                      ? 'By-right subdivision skipped'
                      : sfV1Summary.lots === 0
                        ? 'No new lots by right — the parcel is one lot'
                        : `${sfV1Summary.lots} lot${sfV1Summary.lots === 1 ? '' : 's'}${patternPhrase(sfV1Summary.pattern)}`,
                    source: 'the by-right subdivision generator (sf_v1), from the district\'s own standards',
                    chip: `${sfV1Summary.basis === 'override' ? 'drawn as an override' : 'drawn by right'}${sfV1Summary.fails.length ? ` · ${sfV1Summary.fails.length} check${sfV1Summary.fails.length === 1 ? '' : 's'} fail` : ''}`,
                  }
                : townhomeGeometryOnSheet || productOf(planLineage?.generatorVersion) === 'townhome'
                ? { label: 'Townhome layout', source: 'The geometry is present, but its townhome takeoff has not been loaded.', chip: 'program unavailable' }
                : (() => {
                    // 535 Main: pattern said Texas wrap "generator follows this" while
                    // the sheet was podium — name what was drawn (P0 2026-11-30).
                    const podiumBldg = displayElements.find(e =>
                      e.type === 'building' && (e.properties?.overGarage === true || (e.properties?.podiumLevels as number | undefined) != null),
                    );
                    return mfPlanDrawn({
                      generatorVersion: planLineage?.generatorVersion,
                      parkingStrategy: metrics?.parkingStrategy,
                      patternKey: planPattern.pattern,
                      units: metrics?.totalUnits,
                      stories: planLineage?.floors,
                      residentialLevels: typeof podiumBldg?.properties?.residentialLevels === 'number'
                        ? podiumBldg.properties.residentialLevels
                        : null,
                      podiumLevels: typeof podiumBldg?.properties?.podiumLevels === 'number'
                        ? podiumBldg.properties.podiumLevels
                        : null,
                    });
                  })()}
            />
          )}
          {subdivisionSummary && (
            <SubdivisionPanel
              summary={subdivisionSummary}
              scheme={subdivisionScheme}
              onScheme={handleSubdivisionScheme}
              busy={isGeneratingLots}
            />
          )}
          {sfV1Summary && (
            <SfV1Panel
              summary={sfV1Summary}
              singleDriveFt={singleDriveFt}
              imperviousNow={sfImperviousNow}
              override={sfV1Override}
              countLimit={overviewFacts.find(f => f.label === 'Lots')?.limit ?? null}
              // on multifamily land the lot fit routes to the townhome engine: no override re-runs here
              onOverride={isRmLayout ? undefined : handleSfV1Override}
              busy={isGeneratingLots || isGenerating}
              onDrawHouse={handleDrawSfSeed}
              houseDrawn={displayElements.some(e => e.id.startsWith('sfseed-'))}
              houseError={sfSeedError}
              competition={isRmLayout ? null : sfV1Competition}
              deepSearch={isRmLayout ? null : sfV1Deep}
              shownRequested={sfV1Shown}
              onViewCandidate={(r: string) => { void handleViewSfV1Candidate(r); }}
              onRetryCompetition={handleRunCompetition}
              terrain={topoCanvas ? {
                meanSlopePct: topoCanvas.meanSlopePct,
                maxSlopePct: topoCanvas.maxSlopePct,
                fallFt: topoCanvas.zMinFt != null && topoCanvas.zMaxFt != null ? topoCanvas.zMaxFt - topoCanvas.zMinFt : null,
              } : null}
              site={sfV1Site || mappedAcres != null ? { heldAcres: sfV1Site?.heldAcres ?? null, siteAcres: sfV1Site?.siteAcres ?? null, parcelAcres: mappedAcres } : null}
              autoBest={sfV1AutoBest}
              onShowOffered={() => {
                const o = deepOfferRef.current;
                // only the offer made for this parcel by the search still running: a stale one is dropped
                if (!o || !renderSfV1Ref.current || !offerIsCurrent(o, parcelIdStr, competitionSeqRef.current)) {
                  deepOfferRef.current = null;
                  setSfV1Deep(d => (d ? { ...d, offered: null } : d));
                  return;
                }
                deepOfferRef.current = null;
                const stillCurrent = () => offerIsCurrent(o, parcelIdRef.current, competitionSeqRef.current);
                void renderSfV1Ref.current(o.plan, o.opt, 'deep search', stillCurrent).then(applied => {
                  // on the sheet only when the render accepted it for this request (the gate can refuse it)
                  if (applied.accepted && stillCurrent()) setSfV1Deep(d => (d ? { ...d, offered: null, onSheet: true, bestLots: o.plan.lots ?? d.bestLots } : d));
                  else setSfV1Deep(d => (d ? { ...d, offered: null } : d));
                });
              }}
              holeOverlap={sfV1HoleOverlap}
              frontageLandlocked={noStreetAccess && !accessConflict}
              housing={sidebarHomesSchedule && sidebarHomesSchedule.rows.length > 0
                ? {
                    parcelId: parcelIdStr,
                    rows: stockRows,
                    onScreen: stockScreenScope.houses.length > 0 ? () => setRequestedStockScreen(stockScreenScope) : null,
                    screening: stockScreenPending,
                    onOpen: homesAvailable ? openHomes : null,
                    schedule: sidebarHomesSchedule,
                    starters: starterReport?.parcel === parcelIdStr ? { report: starterReport.report, skipped: starterReport.skipped, pending: !!starterReport.pending } : null,
                  }
                : null}
            />
          )}
          <ContextPanel
            context={plannerCtx ? plannerContextToDesignContext(plannerCtx) : null}
            precedent={plannerCtx?.solver_brief.precedent_priors}
            planFacts={precedentPlanFacts}
            pricing={plannerCtx?.context.market}
            contextSummary={plannerCtx ? plannerContextSummary(plannerCtx) : null}
            loading={plannerLoading}
            unsupportedUse={unsupportedUse}
            noContextReason={
              spOrdinance
                ? `No compiled context: this Specific Plan's uses are set by ${spOrdinance.ordinance ?? 'its ordinance'}${spOrdinance.caseNo ? ` (${spOrdinance.caseNo})` : ''}, which is not loaded.`
                : compileBlocked && sfPlanOnSheet
                  ? `The massing context compile failed; the by-right result on the sheet stands on the district's standards directly. Retry the context from the banner on the canvas.`
                  : null
            }
            uses={permittedUses}
            use={contextUse}
            onUseChange={handleUseChange}
            generationBlocked={generationBlocked}
            blockedMessage={physicalBlockReason ? `Generation is blocked because the site is not developable as mapped: ${physicalBlockReason}. The use is permitted; another use would not change it.` : null}
          />
          <ParametersPanel
            parcel={parcel}
            config={config}
            onConfigChange={updateConfig}
            status={status}
            isGenerating={isGenerating}
            onGenerate={handleRecalculate}
            onGenerateAlternatives={handleGenerate}
            onGenerateLots={plannerCtx?.context.typology === 'multifamily' ? undefined : handleGenerateLots}
            isGeneratingLots={isGeneratingLots}
            lotFitSummary={lotFitSummary}
            invalidReason={
              status === 'invalid'
                ? (spOrdinance
                    ? `Specific Plan ordinance ${spOrdinance.ordinance ?? 'for this parcel'}${spOrdinance.caseNo ? ` (${spOrdinance.caseNo})` : ''} is not loaded — verified placement and by-right generation stay disabled until it is.`
                    : envelopeError ?? 'Parcel geometry or planner context is unavailable for generation.')
                : null
            }
            staticPlan={planModeRef.current === 'sf' || planModeRef.current === 'mf-server'}
            product={productShown}
            onProductChange={plannerCtx?.context.typology === 'multifamily' ? handleProductRail : undefined}
            omitCanvasDuplicateActions={
              displayElements.some(isMfPlanElement) && !seedViewOn && !draftMode && !compileBlocked
            }
            alternatives={alternatives}
            alternativeScores={solveScores}
            rejectedSolves={solveRejected}
            selectedSolveIndex={selectedSolveIndex}
            onSelectSolve={selectSolve}
            savedPlans={savedPlans}
            savedPlansLoading={savedPlansLoading}
            savedPlansError={savedPlansError}
            savedPlansNeedSignIn={savedPlansNeedSignIn}
            signIn={savedPlansNeedSignIn ? <AuthChip /> : undefined}
            onSavePlan={handleSavePlan}
            onLoadPlan={handleLoadPlan}
            onDeletePlan={deletePlanFromDb}
            onToggleFavorite={togglePlanFavorite}
            currentElements={elements}
            currentMetrics={metrics}
            currentViolations={violations}
            currentInvestment={null}
          />
        </div>
        )}

        {/* Canvas column (3b): the plan is the workspace — the canvas takes
            every pixel the rails give back, and reporting docks beneath it. */}
        <div className="flex-1 min-w-0 flex flex-col xl:min-h-0">
        <div className="flex-1 min-w-0 min-h-[420px] xl:min-h-0 relative">
          <button
            type="button"
            onClick={() => setLeftRailCollapsed(c => !c)}
            title={leftRailCollapsed ? 'Show the inspector: layout, context and parameters' : 'Hide the inspector and give the drawing the room'}
            data-testid="inspector-toggle" aria-expanded={!leftRailCollapsed}
            className={`absolute ${viewMode === '3d' ? 'top-12 left-2' : editMode ? 'top-2 left-36' : 'top-2 left-2'} z-20 flex items-center gap-1.5 px-2 py-1.5 rounded-md bg-white/95 border border-gray-200 text-xs font-medium text-gray-600 hover:text-gray-900 shadow-sm`}
          >
            {leftRailCollapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
            {leftRailCollapsed && <span>Inspector</span>}
          </button>
          {/* one save for every plan (owner, 12-01: "merge the save buttons"): Save version, under Edit plan; Recalculate and
              Create another option only where the apartment engine can redraw */}
          {editMode && displayElements.length > 0 && !seedViewOn && !draftMode && !compileBlocked && (
            <div className={`absolute z-20 left-2 right-2 top-16 lg:right-auto ${viewMode === '3d' ? 'lg:top-12 lg:left-32' : 'lg:top-1 lg:left-[15.5rem]'}`}>
              <PlanActions
                regenerate={displayElements.some(isMfPlanElement)}
                busy={isGenerating}
                onRecalculate={handleRecalculate}
                onAnotherOption={() => { void handleGenerate(); }}
                onSaveVersion={handleSaveVersion}
                savedAs={(activeCandidateId && schemeNames(mfCandidates).get(activeCandidateId)) || null}
                suggestedName={`${(activeCandidateId && schemeNames(mfCandidates).get(activeCandidateId)) || 'Plan'}, ${new Date().toLocaleString([], { month: 'short', day: 'numeric' })}`}
                justSaved={versionSaved?.ok ? versionSaved.name : null}
                saveFailed={versionSaved && !versionSaved.ok
                  ? (needsSignIn ? 'Sign in to save this plan. It stays on the sheet while you do; then press Save version again.' : ((saveVersionAskedRef.current ? savedPlansError : null) ?? 'The save did not go through. Check the connection and try again.'))
                  : null}
                signIn={needsSignIn ? <AuthChip /> : undefined}
                locked={lockCounts.locked}
                free={lockCounts.free}
                onUnlockAll={handleUnlockAll}
                change={planChange}
                onDismissChange={() => setPlanChange(null)}
              />
            </div>
          )}
          {draftMode && (
            <div className="absolute top-2 left-1/2 -translate-x-1/2 z-20 flex items-center gap-3 bg-amber-50 border border-amber-300 text-amber-800 text-xs font-medium rounded-md px-3 py-1.5 shadow-sm">
              <span>Using standard defaults — design context unavailable. Plan is a draft and won't be saved.</span>
              <button
                type="button"
                className="px-2 py-0.5 rounded bg-amber-600 text-white hover:bg-amber-700"
                onClick={() => {
                  hasAutoGeneratedRef.current = false;
                  setCompileNonce(n => n + 1);
                }}
              >
                Retry
              </button>
            </div>
          )}
          {projectThinking && (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-white/70 backdrop-blur-[1px]">
              <ProgressRing label={thinkingLabel} typicalMs={20000} size={80} testid="canvas-progress" />
              <div className="text-[11px] text-gray-400">ordinance · precedents · market comps · the plan</div>
            </div>
          )}
          {(isGenerating || isGeneratingLots) && elements.length > 0 && (
            <div className="absolute right-3 top-3 z-20 rounded-lg border border-gray-200 bg-white/95 px-3 py-2 shadow-sm">
              <ProgressRing label="Redrawing the plan" typicalMs={12000} size={44} testid="canvas-progress" />
            </div>
          )}
          {viewMode === 'utilities' ? (
            <div className="h-full overflow-auto bg-white pt-10" data-testid="utilities-view"><UtilitiesPanel state={utilitiesState} wide planChecks={planCheckList} sheet={{ driveNote, address: parcel.address ?? null, zoning: parcel.zoning ?? null, revision: scene?.identity.planRevision ?? null, acres: siteAcresLabel }} /></div>
          ) : viewMode === 'grading' ? (
            <div className="h-full overflow-auto bg-white pt-10" data-testid="grading-view"><GradingPanel state={gradingState} wide planChecks={planCheckList} sheet={{ driveNote, driveRoute: singleDriveFt != null ? siteChecks?.driveRoute : undefined, address: parcel.address ?? null, zoning: parcel.zoning ?? null, revision: scene?.identity.planRevision ?? null, acres: siteAcresLabel,
              pricingBasis: selectedModel?.kind === 'rental'
                ? `Cost basis · ${selectedModel.selected.basis.costLedger.basis}. Compare quantities and separate construction rates in Financials.`
                : 'Confirm the priced earthwork quantities and rates in Financials before relying on costs.' }} /></div>
          ) : viewMode === '3d' && (projectTab !== 'planner' || (parcelIdStr === '660125' && mtViewStudyOpen)) ? null : viewMode === '3d' ? (
            // its own key: React would otherwise keep the boundary instance
            // (and its caught error) across the 3D → 2D switch, so "Back to
            // 2D" landed on the same fallback under the 2D copy
            <SitePlannerErrorBoundary
              key="massing-3d"
              title="The 3D view failed"
              description="The 2D plan, its schedule, your selection and edits are intact."
              retryLabel="Retry 3D"
              onBackTo2D={() => setViewMode('2d')}
              onRetry={() => setMassing3dTry(n => n + 1)}
              onMoveToNewRelease={moveToNewRelease}
            >
              <React.Suspense fallback={<div className="h-full flex items-center justify-center text-sm text-gray-500">Loading 3D…</div>}>
              <Massing3D
                still={homePreviewScene ? null : lastRenderStill}
                stillStyle={archStyle}
                onBackTo2D={() => setViewMode('2d')}
                elements={homePreviewScene && screenedHomes ? screenedHomes.elements : displayElements}
                parcelGeometry={plannerParcel?.geometry as import('geojson').Polygon | import('geojson').MultiPolygon | undefined}
                envelope={envelopeMeters ?? undefined}
                neighbors={neighbors}
                edgeClassifications={edgeClassifications}
                pedestrianFrontage={pedestrianFrontage}
                scene={homePreviewScene ?? scene}
                selectedId={sceneSelectedIds.length === 1 ? sceneSelectedIds[0] : null}
                onSelect={scene ? (id => {
                  if (activeHome && id !== activeHome.house) setHouseStudy(null);
                  handleSceneSelection(id ? [id] : []);
                }) : undefined}
                topo={topo}
                accessBreak={routeBreak}
                parkingReview={metrics && !draftMode && !optionOpening && !homePreviewScene && !seedViewOn ? parkingCounts(accessAwareMetrics) : null}
                garageReview={garageReviewOn && !homePreviewScene && !activeHome ? garageReview : null}
                parkingFloorId={sharedFloorId}
                onParkingFloorChange={setSharedFloor}
                onGarageReviewToggle={stackEnabled && !homePreviewScene && !activeHome && displayElements.some(e=>e.type==='parking'&&e.properties?.structured===true) ? toggleGarageReview : undefined}
                onOpenBuildingStack={stackEnabled && !homePreviewScene && !activeHome ? openStack : undefined}
                onLocateCamera={scene && !homePreviewScene ? point => {
                  setLocatedCamera({ ...point, revision: scene.identity.planRevision });
                  setViewMode('2d');
                } : undefined}
                homeCompare={!!activeHome || !!homePreviewScene}
                previewOnly={!!homePreviewScene}
                {...(homeLotNotice ? { lotNotice: homeLotNotice } : {})}
                {...(activeHome && houseStudy?.focusToken ? { focusHomeId: activeHome.house, focusHomeToken: houseStudy.focusToken } : {})}
                grossSf={seedViewOn || activeHome || homePreviewScene ? null : metrics?.totalBuiltSF}
                savedPlanId={!homePreviewScene && scene && savedRenderPlan?.parcel === scene.identity.parcelId && savedRenderPlan.revision === scene.identity.planRevision
                  ? savedRenderPlan.id : undefined}
              />
              </React.Suspense>
            </SitePlannerErrorBoundary>
          ) : (
            <SitePlannerErrorBoundary key="plan-2d">
              <EnterpriseSitePlanner
                editing={editMode}
                draftMode={draftMode}
                suppressCurbCut={noStreetAccess && !accessConflict}
                neighbors={neighbors}
                topo={showTopo ? topoCanvas : null}
                grading={showGrading ? gradingLayer : null}
                walking={currentPedestrian}
                analysis={editMode || showGrading || showTopo}
                cameraView={locatedCamera?.revision === scene?.identity.planRevision ? locatedCamera : null}
                {...(editMode || showGrading || showTopo ? { annotations: canvasAnnotations } : {})}
                sheet={editMode || showGrading || showTopo ? sheetTitle : null}
                scene={scene}
                initialSelectedIds={sceneSelectedIds}
                focusRequest={apartmentFocus ?? homeLotFocus}
                onSelectionChange={scene ? ids => {
                  if (activeHome && !ids.includes(activeHome.house)) setHouseStudy(null);
                  handleSceneSelection(ids);
                } : undefined}
                parcel={plannerParcel}
                planElements={displayElements}
                metrics={metrics || undefined}
                selectedSolve={selectedSolve || undefined}
                parkingViz={{
                  angleDeg: metrics?.parkingAngleDeg ?? 0,
                  stallWidthFt: config.designParameters.parking.stallWidthFt,
                  stallDepthFt: config.designParameters.parking.stallDepthFt,
                  aisleWidthFt: config.designParameters.parking.aisleWidthFt
                }}
                buildableEnvelope={envelopeMeters || undefined}
                edgeClassifications={edgeClassifications}
                setbacks={rpcMetrics?.setbacks}
                onBuildingUpdate={handleBuildingUpdate}
                onAddBuilding={handleAddBuilding}
                onDeleteBuildings={handleDeleteBuildings}
                onDeleteParking={displayElements === elements && metrics && !designDrawing ? handleDeleteParking : undefined}
                onCloneBuildings={handleCloneBuildings}
                staticPlan={planModeRef.current === 'sf' || planModeRef.current === 'mf-server'}
                envelopeStatus={status}
                envelopeError={envelopeError}
                usingFallbackEnvelope={usingFallbackEnvelope}
                onRetryEnvelope={() => {
                  // Force re-fetch by clearing the ref and triggering useEffect
                  // The hook will re-fetch when parcel.ogc_fid changes or ref is cleared
                  window.location.reload();
                }}
              />
            </SitePlannerErrorBoundary>
          )}
          {/* ENTERPRISE TRUST GATE: no compiled context → the canvas is
              blocked outright. Whatever numbers a context-free solve would
              show cannot be traced to an ordinance, so nothing is shown.
              (Covers the 3D view too — same container.) */}
          {compileBlocked && lanesOnSheet && (
            // The Lanes reference block is drawn from the record, not generated: like a finished by-right result it stays
            // readable, and the canvas says why no context stands behind it (audit 99ebcc9)
            <div data-testid="compile-blocked-banner" className="absolute right-3 bottom-16 z-30 max-w-[38%] rounded-md border border-slate-300 bg-slate-900/90 px-3 py-2 text-xs text-slate-100">
              No compiled context: SP {LANES_GOVERNING.sp} ({LANES_GOVERNING.ordinance}) is not loaded. The plan below is The Lanes Phase 1 reference block, drawn from the recorded envelopes, not generated and not checked against the SP.
            </div>
          )}
          {compileBlocked && sfPlanOnSheet && !lanesOnSheet && (
            // A finished lot-fit result stays readable when the massing
            // context fails: the block is a banner, not a curtain (0 W
            // Trinity Ln, the cohort retest: the overlay dimmed the zero-lot
            // answer and its flood overlay).
            <div data-testid="compile-blocked-banner" className="absolute left-3 right-3 top-12 z-30 rounded-md border border-slate-300 bg-slate-900/90 px-3 py-2 text-xs text-slate-100 flex items-center gap-3">
              <span className="flex-1">Massing context unavailable — {compileBlocked} The by-right result below is complete and stands on the district's standards.</span>
              <button
                type="button"
                className="px-2.5 py-1 rounded bg-blue-600 text-white font-medium hover:bg-blue-700"
                onClick={() => { markCompileBlocked(null); hasAutoGeneratedRef.current = false; setCompileNonce(n => n + 1); }}
              >
                Retry context
              </button>
            </div>
          )}
          {compileBlocked && !sfPlanOnSheet && !lanesOnSheet && (
            <div className={`absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 text-center px-8 rounded-lg ${compileSlow ? 'bg-white/90' : 'bg-slate-900/85'}`} data-testid="compile-overlay" data-state={compileSlow ? 'slow' : 'blocked'}>
              {/* a compile still on its way is a wait, not a block (audit db04c14) */}
              <div className={`text-base font-semibold ${compileSlow ? 'text-gray-900' : 'text-white'}`}>
                {compileSlow ? 'Still loading the zoning context' : 'Massing blocked — zoning context unavailable'}
              </div>
              <div className={`text-sm max-w-md ${compileSlow ? 'text-gray-600' : 'text-slate-300'}`}>
                {compileSlow
                  ? 'This one is taking longer than usual. The plan draws as soon as the context arrives; nothing is drawn on assumptions in the meantime.'
                  : <>{compileBlocked} Plans here are only drawn from a verified ordinance context — every number must trace to its source, so nothing renders without one.</>}
              </div>
              <button
                type="button"
                className="mt-1 px-4 py-1.5 rounded bg-blue-600 text-white text-sm font-medium hover:bg-blue-700"
                onClick={() => {
                  markCompileBlocked(null);
                  hasAutoGeneratedRef.current = false;
                  setCompileNonce(n => n + 1);
                }}
              >
                {compileSlow ? 'Retry now' : 'Retry context compile'}
              </button>
            </div>
          )}
        </div>

        {/* the plan in one line and its figures, under the canvas (handoff mockup 02) */}
        <div className="mt-2 min-w-0 flex-shrink-0 rounded-lg border border-gray-200 bg-white px-3 py-2" data-testid="planner-summary">
          {planHeadline && <p className="mb-1 text-[15px] text-gray-900" data-testid="planner-headline">{placeholderOnSheet && <strong data-testid="planner-headline-first-layout">{FIRST_LAYOUT_LABEL} </strong>}{planHeadline}</p>}
          {plateNote && <p className="mb-1 text-xs text-amber-800" data-testid="home-count-gap">{plateNote}</p>}
        <KpiStrip
          metrics={accessAwareMetrics}
          checks={displayElements.length > 0 ? planCheckList : null}
          openItems={planOpenItems}
          investment={null}
          money={saleBlockReason ? null : serverMoney}
          proforma={saleBlockReason ? null : detailed?.kind === 'rental' ? { yieldOnCost: detailed.yoc, model: 'detailed monthly model', landBasis: returnsLandBasis(detailed.land) } : financialsCurrent.status === 'done' && financialsCurrent.data?.available ? { yieldOnCost: financialsCurrent.data.yield_and_coverage?.stabilized_yield_on_cost ?? null, model: `${financialsCurrent.data.model ?? 'proforma'} (preliminary estimate)`, landBasis: returnsLandBasis(financialsCurrent.data.uses?.land) } : null}
          strategy={financialsSheet?.kind === 'mf' ? 'rental' : financialsSheet?.kind === 'sf' || financialsSheet?.kind === 'th' ? 'for_sale' : metrics?.totalUnits ? 'rental' : null}
          pricing={designReady && (pricingInFlight || detailedPending)}
          statusInHeader={statusInHeader}
          pricingStatus={designReady && !pricingCaveat && !saleBlockReason && selectedModel ? 'Detailed' : null}
          demonstratedFit={homeCount && !seedViewOn && !optionOpening ? { homes: homeCount.homes, gap: plateNote } : null}
          planFlags={planLineage?.flags ?? []}
          onOpenChecks={openPlanFlags}
          unverified={contextState === 'unavailable' || contextState === 'stale' ? contextStateLabel(contextState) : contextState === 'compiling' ? 'context still compiling' : null}
          empty={kpiEmpty}
          subdivision={
            thV3OnSheet && thV3Summary
              ? { lots: thV3Summary.homes, densityDuAc: thV3Summary.homesPerAcre, fails: thV3Summary.requiredFails, status: 'done', label: 'Townhomes', densityLabel: 'homes / ac' }
              : sfV1Summary && !displayElements.some(e => e.id.startsWith('sfseed-'))
              ? { lots: sfV1Summary.lots, ...(sfV1Density ? { densityDuAc: sfV1Density.gross, densityLabel: 'du / ac gross', netDensityDuAc: sfV1Density.net } : { densityDuAc: sfV1Summary.densityDuAc }), fails: sfV1Summary.fails, status: sfV1Summary.status, tests: sfV1Summary.tests.map(t => t.id), measuredOnly: checkCounts(sfV1Summary.tests).measured, offParcelLots: sfV1HoleOverlap?.lotsOnHoles ?? null, unplannedAcres: sfV1Summary.remainder?.acres ?? null }
              : legacyLots != null
              // the legacy lot generator's answer: a lot count, provisional (no code tests ran on it)
              ? { lots: legacyLots, densityDuAc: mappedAcres && mappedAcres > 0 ? Math.round((legacyLots / mappedAcres) * 100) / 100 : null, fails: [], status: 'done', legacy: true }
              : null
          }
          utilizationPct={
            !draftMode ? capturePct : null
          }
        />
        </div>
        </div>
        {/* the right inspector (handoff mockup 02): Financial impact above Program, the plan's own entry points,
            the open check, then every panel the old bottom dock held (Schedule, Schemes, Checks, Results, Profile, Financials) */}
        {inspectorAvailable && (
          <aside className="w-full xl:w-72 min-w-0 flex-shrink-0 xl:min-h-0 xl:overflow-y-auto overflow-x-hidden break-words flex flex-col gap-3" data-testid="planner-inspector">
            {financialsSheet && (impactCollapsed ? (
              <button type="button" onClick={() => setImpactCollapsed(false)} data-testid="financial-impact-expand" title="Show the financial impact of this plan"
                className="flex items-center justify-between rounded-lg border border-blue-200 bg-white px-3 py-2 text-sm font-semibold text-blue-800 shadow-sm">
                Financial impact <span aria-hidden>▾</span>
              </button>
            ) : (
              <FinancialImpact
                detailed={detailed}
                detailedPending={detailedPending}
                state={visibleImpact}
                baseline={baselineState}
                baselineMeta={impactBaseline}
                drawnUnits={financialsSheet.units ?? null}
                revision={scene?.identity.planRevision ?? null}
                openChecks={openChecksCount}
                checks={designReady ? planCheckList : null}
                collapsed={false}
                onToggle={() => setImpactCollapsed(true)}
                onPrice={runFinancials}
                onOpenProforma={() => setProjectTab('financials')}
                onViewChecks={() => setProjectTab('compliance')}
              />
            ))}
            {fitPriceControl('planner')}
            {apartmentCheck?.note && <p className="text-sm text-amber-900" data-testid="inspector-apartment-check">
              <strong>{pricingCaveat ?? 'Review apartment counts'}</strong> · {apartmentCheck.note}
            </p>}
            {programRows && (
              <section className="rounded-lg border border-gray-200 bg-white px-4 py-3" data-testid="inspector-program">
                <h3 className="mb-1 text-[19px] font-semibold text-gray-900">Program</h3>
                <dl className="divide-y divide-gray-100 border-t border-gray-200 text-[15px]">
                  {programRows.rows.map(r => <div key={r.label} className="flex justify-between py-1.5"><dt className="text-gray-800">{r.label}</dt><dd className="tabular-nums text-gray-900">{r.value.toLocaleString()}</dd></div>)}
                </dl>
                <div className="mt-1 flex justify-between rounded-md bg-gray-100 px-2 py-1.5 text-[15px] font-semibold text-gray-900"><span>Total</span><span className="tabular-nums" data-testid="inspector-program-total">{programRows.total.toLocaleString()}</span></div>
                <button type="button" onClick={() => { setDockTab('tabulation'); setDockOpen(true); }} className="mt-1 text-xs text-blue-700 hover:underline">Full schedule ↓</button>
              </section>
            )}
            <RezonePanel options={rezoneOptions?.fid === contextOgcFid ? rezoneOptions.data : null} target={rezoneTarget} onTarget={setRezoneTarget} />
            {(homesAvailable || (apartmentMassing && !classicDrawing && !!scene?.buildings.length) || hasGarage) && (
              <nav className="rounded-lg border border-gray-200 bg-white" aria-label="Plans" data-testid="inspector-links">
                {homesAvailable ? (
                  <button type="button" onClick={openHomes} className="flex w-full items-center gap-3 px-4 py-2.5 text-[15px] text-blue-700 hover:bg-gray-50" data-testid="inspector-building-plans">
                    <LayersIcon className="h-5 w-5" /><span className="flex-1 text-left">Homes</span><span aria-hidden>→</span>
                  </button>
                ) : apartmentMassing && !classicDrawing && !!scene?.buildings.length ? (
                  <button type="button" onClick={() => { setDockTab('tabulation'); setDockOpen(true); }} className="flex w-full items-center gap-3 px-4 py-2.5 text-[15px] text-blue-700 hover:bg-gray-50" data-testid="inspector-building-plans" title="The buildings, their floors and unit mix, in the schedule">
                    <LayersIcon className="h-5 w-5" /><span className="flex-1 text-left">Building &amp; unit schedule</span><span aria-hidden>→</span>
                  </button>
                ) : null}
                {hasGarage && !classicDrawing && scene && (
                  <button type="button" onClick={openGarageLevels} disabled={draftMode || !!compileBlocked}
                    className="flex w-full items-center gap-3 border-t border-gray-100 px-4 py-2.5 text-[15px] text-blue-700 hover:bg-gray-50 disabled:opacity-40" data-testid="inspector-garage-levels" title="The garage plan, level by level, in Building stack">
                    <Car className="h-5 w-5" /><span className="flex-1 text-left">Garage levels</span><span aria-hidden>→</span>
                  </button>
                )}
              </nav>
            )}
            {openCheckLabel && <OpenCheckBanner label={openCheckLabel} onView={() => setProjectTab('compliance')} />}
        {/* Docked reporting tabs (3b) — tabulation | schemes | flags | results */}
          <div data-testid="dock" data-open={dockOpen ? 'true' : 'false'} className="flex-shrink-0 bg-white border border-gray-200 rounded-lg flex flex-col">
            <div className="flex flex-wrap items-center border-b border-gray-100 flex-shrink-0">
              {([
                { key: 'tabulation', label: 'Schedule', badge: null, alert: false },
                { key: 'schemes', label: 'Schemes', badge: mfCandidates.length || null, alert: false },
                {
                  key: 'flags',
                  label: 'Checks',
                  // only what asks something of the user is counted: engine notes sit in the panel, uncounted
                  badge: openChecksCount || null,
                  alert: planCheckList.failed.length > 0,
                },
                { key: 'results', label: 'Results', badge: null, alert: false },
                { key: 'profile', label: 'Profile', badge: streetProfiles.length || null, alert: false },
                { key: 'financials', label: 'Financials', badge: null, alert: false },
              ] as const).map(t => (
                <button
                  key={t.key}
                  data-testid={`dock-tab-${t.key}`}
                  aria-expanded={dockOpen && dockTab === t.key}
                  // a tab opens its panel; the open tab, pressed again, closes it and gives the drawing the room
                  onClick={() => { if (dockOpen && dockTab === t.key) setDockOpen(false); else { setDockTab(t.key); setDockOpen(true); } }}
                  className={`px-3 py-2 text-xs font-medium border-b-2 -mb-px flex items-center gap-1.5 ${
                    dockOpen && dockTab === t.key
                      ? 'border-blue-600 text-blue-700'
                      : 'border-transparent text-gray-500 hover:text-gray-800'
                  }`}
                >
                  {t.label}
                  {t.badge != null && (
                    <span
                      className={`text-[10px] tabular-nums rounded-full px-1.5 py-px ${
                        t.alert ? 'bg-red-100 text-red-700' : 'bg-gray-100 text-gray-600'
                      }`}
                    >
                      {t.badge}
                    </span>
                  )}
                </button>
              ))}
            </div>
            <div className={dockOpen ? 'min-h-0 max-h-[28rem] overflow-y-auto' : 'hidden'}>
              {dockTab === 'tabulation' && (
                <TabulationPanel
                  elements={displayElements}
                  scene={scene}
                  floorSchedule={floorSchedule}
                  // the quick massing tabulates its own mix; the solved plan's metrics are not its totals
                  metrics={seedViewOn ? null : accessAwareMetrics}
                  plannerCtx={plannerCtx}
                  // the same acres the header and the sheets divide by
                  acres={mappedAcres ?? parcel.deeded_acres}
                />
              )}
              {dockTab === 'schemes' && (
                <SchemesRail
                  candidates={mfCandidates}
                  activeId={activeCandidateId}
                  onView={handleViewCandidate}
                  busy={isGenerating || isGeneratingLots}
                  activeContextId={plannerCtx?.context_id ?? null}
                  onRegenerateWithCurrentContext={handleRegenerateCandidate}
                  maxGsf={schemesRailMaxGsf(apartmentMax, maxBuildout)}
                  onUnderwrite={handleUnderwriteCandidate}
                  onCompare={setComparing}
                  // the same conditions as Create another option under Edit plan
                  onCreateOption={displayElements.some(isMfPlanElement) && !seedViewOn && !draftMode && !compileBlocked
                    ? () => { void handleGenerate(); } : undefined}
                  needsSignIn={optionsNeedSignIn}
                  signIn={optionsNeedSignIn ? <AuthChip /> : undefined}
                />
              )}
              {dockTab === 'flags' && (
                <FlagsPanel
                  checks={planCheckList}
                  violations={violations}
                  lineageFlags={planLineage?.flags ?? []}
                  rejected={solveRejected}
                  proof={metrics?.optimizationProof ?? null}
                  regimeComparison={metrics?.regimeComparison ?? null}
                />
              )}
              {dockTab === 'results' && (
                <ResultsPanel
                  // the panel works out costs and returns from the metrics: a first layout is not priced (firstLayout.ts)
                  metrics={placeholderOnSheet ? null : metrics}
                  townhomeParking={thParking}
                  townhomeAreaPending={sourcesWanted && !!pricedFin && (!sourcesForParcel || sourcesForParcel.status === 'loading')}
                  townhomeValues={financialsSheet?.kind === 'th' && selectedModel?.kind === 'sale' && !saleBlockReason ? selectedModel.values : null}
                  detailed={detailed}
                  onOpenFinancials={() => setProjectTab('financials')}
                  isGenerating={isGenerating}
                  violations={violations}
                  schemeLabel={`${exportSchemeName}${scene ? ` · revision ${scene.identity.planRevision}` : ''}`}
                />
              )}
              {dockTab === 'financials' && (<div>{designReady && <div className="px-3 pt-2"><AccessFailBanner compact checks={planCheckList} onView={() => setProjectTab('compliance')} /></div>}<FinancialsPanel state={visibleFinancials} drawnUnits={financialsSheet?.units ?? null} drawnMix={financialsDrawnMix} platesMix={financialsPlatesMix} options={financialsOpt} onOptions={o => setFinancialsOpt(o)} onRun={runFinancials} plateNote={financialsFloorNote} drawnMixGap={drawnMixGap} limitLine={apartmentMax?.facts.units.limit?.text ?? null} /><div className="px-3 pb-3"><PlanFrontierCard ogcFid={contextOgcFid ?? null} holdYears={financialsOpt.hold_years} /></div></div>)}
              {dockTab === 'profile' && <StreetProfilePanel profiles={streetProfiles} topo={topo} designed={designedStreets} />}
            </div>
          </div>
          </aside>
        )}
      </div>
      </div>
      {projectTab !== 'planner' && (
        <div className="absolute inset-0 z-40 overflow-y-auto bg-gray-50" data-testid="project-page">
          {projectTab === 'overview' && (
            <OverviewPage
              address={parcel.address ?? parcelIdStr}
              planSvg={shellPlanSvg}
              headline={planHeadline}
              planState={projectThinking ? { state: 'generating' } : kpiEmpty}
              facts={overviewFacts}
              findings={complianceList}
              impact={visibleImpact}
              detailed={detailed}
              detailedPending={detailedPending}
              land={landState}
              assumptions={assumptionsLabel(financialsOpt)}
              renders={{ massing: !!scene?.buildings.length, finalRender: false, still: stillState, onRetry: () => drawAerialStill(true) }}
              onGo={setProjectTab}
              onPrice={runFinancials}
            />
          )}
          {projectTab === 'compliance' && designReady && surfaceReceipt && (
            <details data-testid="surface-parking-receipt" className="mx-6 mt-4 rounded border bg-white p-3 text-sm">
              <summary className="cursor-pointer font-semibold">Surface parking evidence · {surfaceReceipt.eligible == null
                ? 'street connection not established' : `${surfaceReceipt.eligible} of ${surfaceReceipt.receipts.length} fitted stalls meet the modeled fit and access screen`}</summary>
              <p className="my-2 text-gray-600">Revision {planRevisionForPricing}. {surfaceReceipt.geometryPass} stalls meet the local footprint and aisle screen.
                The street check uses drawn connections to mapped frontage. It does not verify turn paths, finished grades or approvals.</p>
              <ul className="max-h-48 overflow-auto font-mono text-xs">
                {surfaceReceipt.receipts.map(stall => <li key={stall.id + ':' + stall.footprint[0]?.join(',')}>
                  {stall.id} · {stall.eligible ? 'meets model screen' : stall.reasons.join(', ')}
                </li>)}
              </ul>
            </details>
          )}
          {projectTab === 'compliance' && (
            <CompliancePage
              findings={complianceList}
              evidence={complianceEvidence}
              planSvg={shellPlanSvg}
              planState={kpiEmpty}
              decisionRows={layoutDecision.rows}
              rules={plannerCtx?.solver_brief.hard_constraints ?? null}
              contextLabel={`${layoutZoningBase ?? 'Zoning'} · ${contextStateLabel(contextState)}`}
              uses={permittedUses}
              checks={(
                <FlagsPanel
                  checks={planCheckList}
                  violations={violations}
                  lineageFlags={planLineage?.flags ?? []}
                  rejected={solveRejected}
                  proof={metrics?.optimizationProof ?? null}
                  regimeComparison={metrics?.regimeComparison ?? null}
                />
              )}
              onShowOnPlan={goChecksOnPlan}
              onOpenProfile={goProfileOnPlan}
            />
          )}
          {projectTab === 'renders' && (
            <RendersPage
              buildings={!!scene?.buildings.length}
              savedRender={!!scene && savedRenderPlan?.revision === scene.identity.planRevision}
              still={stillState}
              onStill={() => drawAerialStill(true)}
              onOpen3d={() => { setViewMode('3d'); setProjectTab('planner'); }}
              onAerialSheet={!classicDrawing && scene ? () => { setSheetsAsk({ initial: 'view', printSet: false }); setSheetsOpen(true); } : null}
              render4kConfigured={RENDER_SERVICE_CONFIGURED}
            />
          )}
          {/* a plan that fails its access check is still priced; every pro forma says so above its figures (LIVE-1) */}
          {projectTab === 'financials' && designReady && <AccessFailBanner checks={planCheckList} onView={() => setProjectTab('compliance')} />}
          {projectTab === 'financials' && fitPriceControl('financials')}
          {projectTab === 'financials' && showDetailedView && restoreLegacy && (
            <button type="button" className="self-start text-sm text-blue-700 underline" onClick={restoreLegacy}>Load earlier parcel assumptions into this design</button>
          )}
          {projectTab === 'financials' && showDetailedView && financialsSheet?.kind === 'mf' && contextOgcFid != null && (
            // multifamily rental: the full underwriting on database inputs (finance v5); other products keep the page below
            <FinancialsV5
              tab={v5Tab}
              onTab={setV5Tab}
              sources={sourcesForParcel}
              selected={selectedModel?.kind === 'rental' ? selectedModel.selected : undefined}
              current={v5Current}
              onCurrent={setV5Current}
              overrides={v5Overrides}
              onOverrides={setV5Overrides}
              fin={pricedFin}
              ogcFid={contextOgcFid}
              address={parcel.address ?? parcelIdStr}
              zoning={parcel.zoning ?? null}
              acres={mappedAcres ?? null}
              drawnUnits={financialsSheet.units ?? null}
              feasibility={feasibility}
              gsf={financialsSheet.gsf ?? null}
              stories={financialsSheet.stories ?? null}
              stalls={financialsSheet.stalls ?? null}
              garageLevels={'garageLevels' in financialsSheet ? financialsSheet.garageLevels ?? null : null}
              plateNote={financeNote}
              limitLine={apartmentMax?.facts.units.limit?.text ?? null}
              planLine={financialPlanLine}
              planKey={scenarioPlanKey}
              onReprice={runFinancials}
              onNewRelease={moveToNewRelease}
            />
          )}
          {projectTab === 'financials' && showDetailedView && (financialsSheet?.kind === 'sf' || financialsSheet?.kind === 'th') && contextOgcFid != null && (
            <ForSaleFinancials
              sources={sourcesForParcel}
              planKey={scenarioPlanKey}
              selected={selectedModel?.kind === 'sale' ? selectedModel : undefined}
              overrides={fsOverrides}
              onOverrides={setFsOverrides}
              fin={pricedFin}
              ogcFid={contextOgcFid}
              address={parcel.address ?? `Parcel ${parcelIdStr}`}
              homes={financialsSheet.units ?? 0}
              zoning={parcel.zoning ?? null}
              kind={financialsSheet.kind}
              planLine={financialPlanLine}
              onNewRelease={moveToNewRelease}
            />
          )}
          {projectTab === 'financials' && !showDetailedView && (
            <FinancialsPage
              state={financialsCurrent}
              land={landState}
              hasPlan={designReady}
              designState={designState}
              takeoffMissing={takeoffMissing}
              onDrawPlan={() => setProjectTab('planner')}
              options={financialsOpt}
              onOptions={o => setFinancialsOpt(o)}
              onRun={runFinancials}
              drawnUnits={financialsSheet?.units ?? null}
              drawnMix={financialsDrawnMix}
              platesMix={financialsPlatesMix}
              planLine={financialPlanLine}
              openCheck={openCheckLabel}
              onViewCheck={() => setProjectTab('compliance')}
              panel={<FinancialsPanel state={financialsCurrent} drawnUnits={financialsSheet?.units ?? null} drawnMix={financialsDrawnMix} platesMix={financialsPlatesMix} options={financialsOpt} onOptions={o => setFinancialsOpt(o)} onRun={runFinancials} plateNote={financialsFloorNote} drawnMixGap={drawnMixGap} limitLine={apartmentMax?.facts.units.limit?.text ?? null} />}
              frontier={<PlanFrontierCard ogcFid={contextOgcFid ?? null} holdYears={financialsOpt.hold_years} />}
            />
          )}
          {projectTab === 'documents' && (
            <DocumentsPage
              address={parcel.address ?? parcelIdStr}
              schemeName={exportSchemeName}
              revision={scene?.identity.planRevision ?? null}
              saved={shellSaved}
              parts={packageParts}
              planSvg={shellPlanSvg}
              stillDataUrl={stillState.status === 'done' ? stillState.src : null}
              // the AI impression and the 4K pack act on the 3D view itself: they stay under Export in that view (Renders says so)
              choices={exportChoices.filter(c => c.key !== 'impression' && c.key !== 'render-4k')}
              blocked={exportBlocked}
              forSale={financialsSheet?.kind === 'sf' || financialsSheet?.kind === 'th' || (!hasApartmentBuildings && (townhomeGeometryOnSheet || sfV1OnSheet))}
              omReady={designReady && !pricingInFlight && (!pricedFin || sourcesForParcel?.status === 'done' || sourcesForParcel?.status === 'error')}
              omBlockedReason={exportBlocked ?? (pricingInFlight || (pricedFin && sourcesForParcel?.status !== 'done' && sourcesForParcel?.status !== 'error')
                ? 'Wait for the detailed proforma on this revision. The preliminary screen is not exported as the selected scenario.' : null)}
              buildOmDeckInput={audience => {
                const media = packageMedia ?? currentMedia();
                return omDeckInput(audience, media.still, media.pack);
              }}
              onFreezePreview={() => { if (!packageMedia) setFrozenMedia(currentMedia()); }}
              omMediaBusy={omHero.busy}
              omModelUnavailable={omHero.modelUnavailable}
              omModelPartial={omHero.modelPartial}
              onRetryOmModel={() => { setFrozenMedia(null); omHero.retryModel(); }}
              omImpressions={omImpressions}
              workbook={documentsWorkbook}
              underwritingHold={costLedgerReview.length ? 'The budget needs review. The internal IC memo, workbook and draft proof remain available. Resolve the budget evidence before downloading an investor or lender deck.' : null}
              onGenerateOmDeck={async audience => {
                if (costLedgerReview.length && audience !== 'ic') throw new Error('Budget evidence needs review before external publication.');
                let downloadOmDeck: typeof import('./om/buildOmDeck').downloadOmDeck;
                try {
                  ({ downloadOmDeck } = await import('./om/buildOmDeck'));
                } catch (err) {
                  const raw = err instanceof Error ? err.message : String(err);
                  if (/Failed to fetch dynamically imported module/i.test(raw)) {
                    throw new Error('A newer app build is live — refresh this page, then download again.');
                  }
                  throw err;
                }
                // The deck is laid out around pictures of this project: wait for the ones still being taken, but
                // never so long that a stalled capture blocks the download (a missing picture's slide falls back).
                const media = packageMedia ?? { ...currentMedia(), pack: omImpressions.apply(await omHero.ensure(OM_MEDIA_WAIT_MS)) };
                if (activePublishingKey.current !== publishingKey) {
                  throw new Error('The plan or pricing case changed while the deck was preparing. Download the current revision again.');
                }
                setFrozenMedia(media);
                return downloadOmDeck(omDeckInput(audience, media.still, media.pack));
              }}
            />
          )}
        </div>
      )}
      </div>
      <ProjectFooter optionLabel={exportSchemeName} saved={shellSaved} revisionId={shellRevision} />
      {comparing && parcelRing3857 && (
        <SchemeCompare
          schemes={comparing.map(c => ({ candidate: c, name: schemeNames(mfCandidates).get(c.id) ?? 'Scheme' }))}
          parcelRing={parcelRing3857}
          load={loadCompareDrawing}
          activeId={activeCandidateId}
          onView={handleViewCandidate}
          onUnderwrite={handleUnderwriteCandidate}
          onClose={() => setComparing(null)}
        />
      )}
      {stackOpenForPlan && scene && garageReview && (
        <SitePlannerErrorBoundary
          key={scene.identity.key + stackRevision}
          title="The building stack could not open"
          description="Your plan is still open. Return to the 2D drawing or retry just the floor stack."
          retryLabel="Retry building stack"
          onBackTo2D={() => { setStackRevision(null); setViewMode('2d'); requestAnimationFrame(() => stackTrigger.current?.focus()); }}
          onRetry={() => retryStack(n => n + 1)}
          onMoveToNewRelease={moveToNewRelease}
        >
          <React.Suspense fallback={<div role="status" className="fixed right-5 top-20 z-50 rounded bg-white px-4 py-2 shadow">Loading building stack…</div>}>
            <BuildingStackView key={scene.identity.key + stackRevision} scene={scene} elements={displayElements}
              metrics={accessAwareMetrics ?? null} parcelRing={parcelRing3857} frontageLine={streetEdgeForAccess}
              readEgressGround={readSectionGround}
              surfaceParkingRatio={plannerCtx?.solver_brief.parking?.basis==='per_unit'
                && (!planLineage?.contextId || planLineage.contextId===plannerCtx.context_id)
                ? plannerCtx.solver_brief.parking.ratio : null}
              reviewModel={garageReview} parkingFloorId={sharedFloorId} onParkingFloorChange={setSharedFloor}
              onShowIn3D={(id)=>{setSharedFloor(id);setGarageReviewKey(garageModelKey);setStackRevision(null);setViewMode('3d');}}
              selectedId={sceneSelectedIds.length === 1 ? sceneSelectedIds[0] : null}
              title={parcel.address ?? parcelIdStr}
              onClose={() => { setStackRevision(null); requestAnimationFrame(() => stackTrigger.current?.focus()); }} />
          </React.Suspense>
        </SitePlannerErrorBoundary>
      )}
      {parcelIdStr === '660125' && projectTab === 'planner' && mtViewStudyOpen && (
        <SitePlannerErrorBoundary key="mt-view-draft" title="The street-entry draft could not open"
          description="The current plan and its pricing are unchanged." onBackTo2D={() => setMtViewStudyOpen(false)}>
          <React.Suspense fallback={<div role="status" className="fixed right-5 top-20 z-50 rounded bg-white px-4 py-2 shadow">Loading street-entry draft…</div>}>
            <MtViewStreetEntryStudy onClose={() => setMtViewStudyOpen(false)} />
          </React.Suspense>
        </SitePlannerErrorBoundary>
      )}
      {sheetsOpen && scene && (
        <ExhibitSheets scene={scene} title={sheetsTitleWithAccess} onClose={() => setSheetsOpen(false)} renderUnderlay={renderSheetUnderlay} renderView={renderSheetView} groundGraded={sheetGraded} photoreal={paintSheetView} look={archStyle} initial={sheetsAsk.initial} printSetOnOpen={sheetsAsk.printSet} schemeName={exportSchemeName} heightControl={sectionHeightControl} readSectionGround={topo && scene.buildings.length > 0 ? readSectionGround : undefined} readStreetProfiles={topo ? readDesignedStreets : undefined} />
      )}
      {leaveAsk && onClose && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-4" role="alertdialog" aria-modal="true" aria-labelledby="leave-planner-title" data-testid="leave-planner-ask">
          <div className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl">
            <h2 id="leave-planner-title" className="text-base font-semibold text-gray-900">Leave the planner with a draft on the sheet?</h2>
            <p className="mt-2 text-sm text-gray-700">
              This plan has not been saved as a version. Opening the parcel again draws a plan afresh; it does not restore the exact drawing you have open. To keep it, stay, choose Edit plan, then Save version.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" autoFocus data-testid="leave-planner-stay" onClick={() => setLeaveAsk(false)}
                className="rounded-lg border border-gray-300 bg-white px-4 py-1.5 text-sm font-medium text-gray-900 hover:bg-gray-50">
                Stay in the planner
              </button>
              <button type="button" data-testid="leave-planner-leave" onClick={() => { setLeaveAsk(false); onClose(); }}
                className="rounded-lg bg-red-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-red-700">
                Leave without saving
              </button>
            </div>
          </div>
        </div>
      )}
      {exportOpen && (
        <ExportReport
          address={parcel.address ?? parcelIdStr}
          zoning={(parcel.zoning as string | undefined) ?? null}
          planPng={exportPng}
          planBasis={basisShown}
          metrics={metrics}
          elements={displayElements}
          buildout={maxBuildout}
          currentStories={planLineage?.floors ?? null}
          plannerCtx={plannerCtx}
          violations={violations}
          lineageFlags={planLineage?.flags ?? []}
          acres={mappedAcres ?? parcel.deeded_acres ?? null}
          acresBasis={grossAcres(siteAcreage)?.basis ?? null}
          maxStatement={apartmentMax?.statement ?? null}
          onClose={() => setExportOpen(false)}
        />
      )}
    </div>
  );
};

export default SiteWorkspace;
