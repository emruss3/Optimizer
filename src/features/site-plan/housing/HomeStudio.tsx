import { PortfolioAccessReview, PortfolioElevationReview, PortfolioSourceReview, portfolioElevationUrl } from './PortfolioModelReview';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { Element } from '../../../engine/types';
import { HOME_DESIGNS, isRetiredHomeDesign, type Face, type HomeDesign } from './originalDesigns';
import { designBounds, roofHeight } from './drawings';
import { exteriorRendering, hasPhotorealElevation, interiorRenderings, modelExterior, photorealElevationSrc } from './elevationAssets';
import { HomePlan, Elevation } from './PlanIllustrations';
import { StockDrawings } from './StockDrawings';
import { residentialHomes, type FitResult, type HomePlacement } from './placement';
import { buildableStockPlans } from './catalogue';
import { stepHomeDesignIndex } from './homeDesignsGate';
import { catalogFitRows, compatibleLots, designsForLot, isStudyCatalogCandidate, isVerifiedCatalogCandidate, refusalRank, type CatalogFitRow } from './catalogFit';
import { homeFactCells, homeFacts, homePrice } from './homeFacts';
import { catalogEvidenceFor, hasVerifiedPlans, isAuthoredDesignExactReady } from './catalogEvidence';
import { authoredHomeKey, authoredHomeName, authoredHomeRevision, placedHome } from '../scene/homeRenderIdentity';
import { DEFAULT_HOME_SETBACKS, detachedHouses, houseEligibility, houseForSelection, parentLotOf, type HouseLotEligibility } from './eligibility';
import type { HousingDesignRecord } from './types';
import { HOME_STATE_LABEL, homeStateOf, homeStateText, placementStateFromHouse } from './planStates';
import { MY_PLANS_UNAVAILABLE_INCOMPLETE } from './projectPlans';
import FillAllLotsPanel from './FillAllLotsPanel';
import type { ConceptRequest } from './carry';
import './homeStudio.css';

export type StudioMode = 'verified' | 'catalog' | 'mine' | 'library' | 'stock';
type ApplyIntent = 'verified' | 'study';

/** What the Homes panel remembers across Financials and back (SF-11). */
export type HomesPanelSession = {
  mode: StudioMode;
  choiceId: string | null;
  houseId: string;
  view: 'Exterior' | 'Plans' | 'Elevations' | 'Interiors';
};

interface Props {
  siteBoundary?: Element['geometry'] | null;
  maxHeightFt?: number | null;
  /** The height limit in stories, where the district states one: the fit list screens by it as the starter does. */
  maxStories?: number | null;
  elements: Element[];
  selected?: string | null;
  initialDesignId?: string | null;
  initialHouseId?: string | null;
  initialHouseIds?: string[];
  /** Full source catalogue. Only suitable candidates populate the action modes. */
  designs?: readonly HomeDesign[];
  /** Designs linked to this parcel's project ("My plans"), and the project's name. */
  projectDesignIds?: readonly string[];
  projectName?: string | null;
  /** When false, geometric clears are provisional (e.g. SP not loaded on The Lanes). */
  governingRulesLoaded?: boolean;
  /** Optional project missing-assets line shown under My plans. */
  projectMissing?: string | null;
  /** Buildable publisher stock plans (defaults to the ABHP citation catalogue). */
  stockPlans?: readonly HousingDesignRecord[];
  /** Optional completed neighborhood screen. Otherwise only the selected lot is screened. */
  stockEligibilityRows?: HouseLotEligibility[];
  /** Setbacks the fit uses (the zoning brief's); a lot's own engine setbacks win. */
  stockSetbacks?: { front: number; side: number; rear: number };
  /** Change the home on one house's lot to this stock plan. */
  onApplyStock?: ((designId: string, houseId: string, lock?: boolean) => void) | undefined;
  /** Apply one stock plan to several lots as one change. */
  onApplyStockMany?: ((designId: string, houseIds: string[], lock?: boolean) => void) | undefined;
  /** Commit a concept study on one house's lot (not a preview: it becomes the plan). `revision` names an earlier
   *  release than the catalogue's (the home standing on a lot can be one); absent for the catalogue's own release. */
  onApplyConcept?: ((designId: string, houseId: string, lock?: boolean, intent?: ApplyIntent, revision?: string) => void) | undefined;
  onApplyConceptMany?: ((designId: string, houseIds: string[], lock?: boolean, intent?: ApplyIntent, revision?: string) => void) | undefined;
  onClose: () => void;
  onPreview: (placement: HomePlacement, view?: '3d') => void;
  preview?: HomePlacement | null;
  onCancelPreview?: () => void;
  onTargetLot?: (houseId: string) => void;
  onUnlockHome?: (houseId: string) => void;
  /** The pro forma's sale price per heated sq ft, once the plan is priced: a home's price is this times its heated area. */
  pricePerHeatedSf?: number | null;
  /** When the engine priced each house plan (`revenue.price_by_plan`), keyed by heated sq ft → sale price. */
  priceByHeatedSf?: ReadonlyMap<number, number> | Record<number, number> | null;
  /** Show, in 3D, a home that fits on every empty lot at once (a preview with its own Apply). It was reachable only from
   *  a banner in the 3D view and from the second panel. */
  onPreviewEmptyLots?: (() => void) | undefined;
  /** SF-8: fill empty lots from a target mix in one undo step. */
  onFillAllLots?: ((requests: ConceptRequest[]) => boolean) | undefined;
  /** Restored panel tab / choice after Financials (SF-11). */
  session?: HomesPanelSession | null | undefined;
  onSessionChange?: ((session: HomesPanelSession) => void) | undefined;
}

/** Feet for a label: at most two decimals (34.1666… → 34.17, 40 → 40). */
const ft2 = (v: number): string => (Number.isFinite(v) ? Number(v.toFixed(2)).toString() : String(v));

const TITLES: Record<StudioMode, string> = {
  verified: 'Plans that fit', catalog: 'Homes that fit', mine: 'My plans', library: 'Plan library', stock: 'Stock references',
};
/** The lists behind "Browse all plans": every design whether or not it fits the lot, the project's own, the publisher listings. */
const isBrowseMode = (mode: StudioMode) => mode === 'mine' || mode === 'library' || mode === 'stock';

/** Beds, baths and heated area of a home, as its row in the table states them; null when the design states none of the
 *  three (owner, 12-10: the header read "Exterior-only study" for every portfolio home). */
function factsLine(home: HomeDesign): string | null {
  const f = homeFacts(home);
  const parts = [f.beds ? `${f.beds} beds` : null, f.baths ? `${f.baths} baths` : null,
    f.heatedSf ? `${Math.round(f.heatedSf).toLocaleString()} heated sq ft` : null].filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
}

function bathsLabel(baths: number | null): string {
  return baths == null ? 'baths unknown' : `${baths} ba`;
}

function parkingLabel(p: HousingDesignRecord['parking']): string {
  switch (p) {
    case 'attached-garage':
      return 'attached garage';
    case 'detached-garage':
      return 'detached garage';
    case 'pad':
      return 'parking pad (no garage)';
    case 'street':
      return 'street parking';
    case 'alley':
      return 'alley parking';
    case 'none':
      return 'no on-lot parking';
    default:
      return 'parking unknown';
  }
}

function verificationLabel(v: HousingDesignRecord['verification']): string {
  switch (v) {
    case 'trial-cleared':
      return 'Prior Delk outline trial';
    case 'verified':
      return 'Listing facts checked';
    case 'provisional':
      return 'Listing facts · provisional fit';
    default:
      return 'Unverified';
  }
}

export default function HomeStudio({
  elements,
  selected,
  initialDesignId,
  initialHouseId,
  initialHouseIds,
  onClose,
  onPreview,
  preview,
  onCancelPreview,
  onTargetLot,
  onUnlockHome,
  siteBoundary,
  maxHeightFt,
  maxStories = null,
  designs: suppliedDesigns = HOME_DESIGNS,
  stockPlans,
  stockSetbacks = DEFAULT_HOME_SETBACKS,
  stockEligibilityRows,
  onApplyConcept,
  onApplyConceptMany,
  projectDesignIds = [],
  projectName = null,
  governingRulesLoaded = false,
  projectMissing = null,
  pricePerHeatedSf = null,
  priceByHeatedSf = null,
  onPreviewEmptyLots,
  onFillAllLots,
  session = null,
  onSessionChange,
}: Props) {
  // Explicit empty list means “no SF stock for this session” (MF/CS) — do not
  // fall back to the full catalogue and offer Apply on apartment land.
  const stockAll = useMemo(
    () => (stockPlans !== undefined ? [...stockPlans] : buildableStockPlans()),
    [stockPlans],
  );
  const houses = useMemo(() => residentialHomes(elements), [elements]);
  const designs = useMemo(() => suppliedDesigns.filter(d => !isRetiredHomeDesign(d.id)), [suppliedDesigns]);
  // The panel opens on the homes that fit the lot (owner, 12-10: "it feels very clunky"). It used to open on "Plans that
  // fit", which lists source-verified plans only; none is verified yet, so that tab was empty on every parcel
  // (2400 W Heiman St: "0 verified placements for this lot"). While no plan is verified the tab is not shown.
  const verifiedExist = hasVerifiedPlans();
  const defaultMode = (): StudioMode => initialDesignId
    ? suppliedDesigns.some(d => d.id === initialDesignId && d.exteriorAsset) ? 'catalog'
      : projectDesignIds.includes(initialDesignId) ? 'mine' : 'library'
    : verifiedExist ? 'verified' : 'catalog';
  const [mode, setMode] = useState<StudioMode>(() => session?.mode ?? defaultMode());
  // One panel, one list (owner, 12-10: "The single family UI/UX needs to be clean and clear"): it opens on the homes that
  // fit the lot. The library, the project's plans and the stock listings sat beside that list as four more tabs; they are
  // behind one "Browse all plans" link.
  const browsing = isBrowseMode(mode);
  const [stockIndex, setStockIndex] = useState(0);
  // A choice is a house, not a design id: the id and its model revision together (authoredHomeKey). The home standing on
  // a lot can be an earlier release than the catalogue's under the same id, and both can be in one list.
  const keyForId = (id: string | null | undefined): string | null => {
    const d = id ? suppliedDesigns.find(x => x.id === id) : undefined;
    return d ? authoredHomeKey(d) : id ?? null;
  };
  const keyForHouse = (h: Element | undefined): string | null => {
    const home = placedHome(h?.properties);
    return home ? authoredHomeKey(home.design) : null;
  };
  const [choiceId, setChoiceId] = useState<string | null>(() => {
    if (session?.choiceId) return session.choiceId;
    if (initialDesignId) return keyForId(initialDesignId);
    return keyForHouse(houses.find((e) => e.id === (initialHouseId ?? selected)) ?? houses[0]);
  }),
    [level, setLevel] = useState(0),
    [view, setView] = useState<'Exterior' | 'Plans' | 'Elevations' | 'Interiors'>(() => session?.view ?? 'Exterior');
  const [side, setSide] = useState<Face>('front'),
    // Diagram is the plan-derived default; Photoreal is an opt-in character view.
    [elevationMode, setElevationMode] = useState<'photo' | 'diagram'>('diagram'),
    [houseId, setHouseId] = useState(() => session?.houseId
      || houseForSelection(initialHouseId ?? selected, houses, elements)?.id
      || houses[0]?.id
      || '');
  const [exteriorSide, setExteriorSide] = useState<'front' | 'rear'>('front');
  const [exteriorMode, setExteriorMode] = useState<'model' | 'inspiration'>('model');
  const [missingModel, setMissingModel] = useState<string | null>(null);
  const selectionHouseId = useMemo(() => houseForSelection(selected, houses, elements)?.id, [selected, houses, elements]);
  const root = useRef<HTMLElement>(null);
  const priorHouse = useRef(houseId);
  const selectionAtOpen = useRef(selectionHouseId);
  // Keep the panel's tab, choice and lot in the workspace so Financials and back do not reset them (SF-11).
  useEffect(() => {
    if (!onSessionChange || !houseId) return;
    onSessionChange({ mode, choiceId, houseId, view });
  }, [mode, choiceId, houseId, view, onSessionChange]);
  // the lots a design fits, found when asked ("Find compatible lots")
  const [compatible, setCompatible] = useState<{ designId: string; lots: Array<{ id: string; name: string }> } | null>(null);
  const [checkingLots, setCheckingLots] = useState(false);
  const compatibilityEpoch = useRef(0);

  // Keep the selected lot when the sheet refreshes; fall back to the first house.
  useEffect(() => {
    if (!houses.length) {
      setHouseId('');
      return;
    }
    if (!houses.some((h) => h.id === houseId)) {
      setHouseId(selectionHouseId ?? houses[0]!.id);
    }
  }, [houses, houseId, selectionHouseId]);

  // The panel opens on a lot. With no house selected on the plan, the plan takes the panel's lot, so the two agree and
  // the plan frames it (owner, 12-10: "it feels very clunky": the Target lot could not be found on the plan).
  useEffect(() => {
    if (!selectionHouseId && houseId) onTargetLot?.(houseId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // the studio follows the house selected on the plan (2D or 3D) while it is open
  useEffect(() => {
    if (selectionHouseId && (!initialHouseId || selectionAtOpen.current !== selectionHouseId)) setHouseId(selectionHouseId);
  }, [selectionHouseId, initialHouseId]);

  useEffect(() => {
    if (priorHouse.current === houseId) return;
    priorHouse.current = houseId;
    setChoiceId(keyForHouse(houses.find(h => h.id === houseId)));
    setLevel(0);
    setStockIndex(0);
    setAlsoLots([]);
    setLockHome(false);
    setCompatible(null);
    setShowRefused(null);
  }, [houseId, houses]);

  const selectedHouse = houses.find((e) => e.id === houseId);
  const targetLocked = selectedHouse?.properties.housingAssignmentLocked === true;
  // the release standing on the lot, by id and revision (placedHome), not the catalogue's current release of that id
  const currentHome = useMemo(() => placedHome(selectedHouse?.properties), [selectedHouse]);
  const currentAuthored = currentHome && designs.some(d => d.id === currentHome.design.id) ? currentHome.design : undefined;
  const currentKey = currentAuthored ? authoredHomeKey(currentAuthored) : null;
  const isCurrent = (d: HomeDesign) => currentKey != null && authoredHomeKey(d) === currentKey;
  /** Whether a design is the release the catalogue offers under its id (not an earlier release standing on a lot). */
  const isCatalogueRelease = (d: HomeDesign) => designs.some(x => authoredHomeKey(x) === authoredHomeKey(d));
  const currentPlacement = placementStateFromHouse(selectedHouse?.properties);
  const currentState = homeStateOf(selectedHouse?.properties);
  const emptyLots = useMemo(() => houses.filter(h => homeStateOf(h.properties) === 'empty').length, [houses]);
  const targetLabel = (selectedHouse && parentLotOf(selectedHouse, elements)?.name) ?? selectedHouse?.name;

  useEffect(() => {
    if (initialDesignId) setChoiceId(keyForId(initialDesignId));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialDesignId]);

  const listDesigns = useMemo(
    () => {
      const list = mode === 'mine' ? designs.filter((d) => projectDesignIds.includes(d.id))
        : mode === 'verified' ? designs.filter((d) => isAuthoredDesignExactReady(d.id))
        : mode === 'stock' ? [] : [...designs];
      // The home standing on the lot is in that lot's own list as the release that stands there. 2400 W Heiman St: 16
      // lots held the compact two-story home (the Belmont model's revision 7); the list tested the catalogue's three-story
      // revision 8 under the same id, refused it, and showed "0 of 18" for a lot with a home on it.
      return mode === 'catalog' || mode === 'library' ? designsForLot(list, selectedHouse) : list;
    },
    [mode, designs, projectDesignIds, selectedHouse],
  );
  const diagnosticRows = useMemo(
    () => catalogFitRows(listDesigns, selectedHouse, elements, siteBoundary, maxHeightFt, { governingRulesLoaded, maxStories }),
    [listDesigns, selectedHouse, elements, siteBoundary, maxHeightFt, governingRulesLoaded, maxStories],
  );
  const rows = useMemo(() => {
    const shown = mode === 'verified' ? diagnosticRows.filter(isVerifiedCatalogCandidate)
      : mode === 'catalog' ? diagnosticRows.filter(r => isStudyCatalogCandidate(r) || isCurrent(r.design) || (r.design.id === initialDesignId && !!r.design.exteriorAsset)) : diagnosticRows;
    // the lot's current home first
    const own = mode === 'catalog' || mode === 'library' ? shown.find(r => isCurrent(r.design)) : undefined;
    return own ? [own, ...shown.filter(r => r !== own)] : shown;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [diagnosticRows, mode, initialDesignId, currentKey]);
  // The homes that do not fit the lot stay in the same table, under the ones that do, each with its reason. Folded away
  // while something fits; open when nothing does, so an empty lot says why.
  // The nearest miss leads: the home a few inches too wide before the one that needs an alley this plan does not have.
  const refused = useMemo(
    () => mode === 'catalog' ? diagnosticRows.filter(r => !rows.includes(r) && (r.status === 'no-fit' || r.status === 'insufficient-data'))
      .map((r, i) => ({ r, i })).sort((a, b) => refusalRank(a.r) - refusalRank(b.r) || a.i - b.i).map(x => x.r) : [],
    [mode, diagnosticRows, rows],
  );
  const [showRefused, setShowRefused] = useState<boolean | null>(null);
  const refusedOpen = refused.length > 0 && (showRefused ?? rows.length === 0);
  const listed = useMemo(() => (refusedOpen ? [...rows, ...refused] : rows), [rows, refused, refusedOpen]);
  const catalogue = useMemo(() => listed.map((r) => r.design), [listed]);
  const fitsHere = diagnosticRows.filter(isStudyCatalogCandidate).length;
  const emptyEligible = rows.length === 0;

  // A stock reference only needs the currently selected lot. The optional
  // neighborhood results were requested separately and may be reused.
  const stockHouses = useMemo(() => detachedHouses(elements), [elements]);
  const stockRows = useMemo(() => stockEligibilityRows ?? [], [stockEligibilityRows]);
  const stockRow = useMemo(
    () => {
      if (mode !== 'stock' || !stockAll.length) return null;
      const h = stockHouses.find((x) => x.id === houseId);
      return h ? stockRows.find((r) => r.houseId === h.id) ?? houseEligibility(h, stockAll, elements, stockSetbacks) : null;
    },
    [stockHouses, stockRows, houseId, stockAll, elements, stockSetbacks, mode],
  );
  const stock = stockAll;
  // other lots the plan on show also fits, to apply it to several at once
  const [alsoLots, setAlsoLots] = useState<string[]>([]);
  // lock the change through re-solves: a plan that cannot keep it is shown as a conflict
  const [lockHome, setLockHome] = useState(false);

  useEffect(() => {
    if (stockIndex >= stock.length) setStockIndex(0);
  }, [stock, stockIndex]);

  // Track by identity: a fit or lot change may re-sort the list.
  const index = Math.max(0, catalogue.findIndex(d => authoredHomeKey(d) === (choiceId ?? currentKey)));
  const intent: ApplyIntent | null = mode === 'verified' ? 'verified' : mode === 'catalog' ? 'study' : null;
  /** Selecting a row shows that home on the lot (a preview, not a change); the lot's own home is already drawn there. */
  const choose = (r: CatalogFitRow) => {
    setChoiceId(authoredHomeKey(r.design));
    setLevel(0);
    setCompatible(null);
    if (intent && r.result?.placement && !isCurrent(r.design)) onPreview(r.result.placement);
    else onCancelPreview?.();
  };
  const stepConcept = (delta: number) => {
    if (!listed.length) return;
    choose(listed[stepHomeDesignIndex(index, listed.length, delta)]!);
  };

  const stepStock = (delta: number) => {
    if (!stock.length) return;
    setStockIndex((i) => stepHomeDesignIndex(i, stock.length, delta));
  };

  const step = (delta: number) => {
    if (mode === 'stock') stepStock(delta);
    else stepConcept(delta);
  };
  const stepRef = useRef(step);
  stepRef.current = step;

  const browseLength = mode === 'stock' ? stock.length : catalogue.length;

  const plan = stock[Math.min(stockIndex, Math.max(stock.length - 1, 0))];
  const home = catalogue[Math.min(index, Math.max(catalogue.length - 1, 0))];
  const interiors = home ? interiorRenderings(home.id) : [];
  const views = ['Exterior', 'Plans', 'Elevations', 'Interiors'] as const;
  const shownView = home?.exteriorAsset && view === 'Interiors' ? 'Exterior' : view;
  const activeLevel = Math.max(0, Math.min(level, (home?.levels.length ?? 1) - 1));
  const renderSource = home?.exteriorAsset
    ? portfolioElevationUrl(home.exteriorAsset.slug, 'front', home.modelRevision)
    : home ? modelExterior(home.id, exteriorSide) : null;
  const canShowPhotoreal = !!home && hasPhotorealElevation(home.id);
  const showPhotoreal = elevationMode === 'photo' && canShowPhotoreal;
  useEffect(() => {
    if (elevationMode === 'photo' && home && !hasPhotorealElevation(home.id)) setElevationMode('diagram');
  }, [elevationMode, home]);
  const row = listed[Math.min(index, Math.max(listed.length - 1, 0))];
  const current: FitResult | null = row?.result ?? null;
  const canPlace = intent != null && Boolean(current?.placement);
  const hasGroupScope = !!initialHouseIds?.length;
  const homeKey = home ? authoredHomeKey(home) : null;
  // an earlier release than the catalogue's is applied by its revision; the catalogue's own release needs none
  const homeRevision = home && !isCatalogueRelease(home) ? authoredHomeRevision(home) : undefined;
  const chosenCompatible = compatible?.designId === homeKey ? compatible?.lots.filter(l =>
    l.id !== houseId && houses.some(h => h.id === l.id && h.properties.housingAssignmentLocked !== true) &&
    (!hasGroupScope || initialHouseIds?.includes(l.id))) ?? [] : [];
  const selectedCompatible = alsoLots.filter(id => chosenCompatible.some(l => l.id === id));
  useEffect(() => {
    ++compatibilityEpoch.current;
    setCheckingLots(false);
    setCompatible(null);
    setAlsoLots([]);
    return () => { ++compatibilityEpoch.current; };
  }, [elements, siteBoundary, maxHeightFt, maxStories, governingRulesLoaded, houseId, homeKey, mode]);
  const scanCompatible = async (candidate: HomeDesign) => {
    const token = ++compatibilityEpoch.current;
    setCheckingLots(true);
    const lots: Array<{ id: string; name: string }> = [];
    for (const h of houses) {
      if (intent && (h.properties.housingAssignmentLocked === true ||
        (hasGroupScope && h.id !== houseId && !initialHouseIds?.includes(h.id)))) continue;
      // Large neighborhoods can be scanned without a multi-second blocked UI.
      await new Promise<void>(resolve => window.setTimeout(resolve, 0));
      if (token !== compatibilityEpoch.current) return;
      const match = compatibleLots(candidate, [h], elements, siteBoundary, maxHeightFt, {
        governingRulesLoaded, maxStories, verifiedOnly: intent === 'verified',
      });
      if (match.length) lots.push({ id: h.id, name: parentLotOf(h, elements)?.name ?? h.name });
    }
    if (token !== compatibilityEpoch.current) return;
    setCompatible({ designId: authoredHomeKey(candidate), lots });
    setAlsoLots(lots.filter(l => l.id !== houseId && initialHouseIds?.includes(l.id)).map(l => l.id));
    setCheckingLots(false);
  };
  const [, , width, depth] = home ? designBounds(home) : [0, 0, 0, 0];
  const previewing = !!preview && preview.house === selectedHouse?.id;


  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    root.current?.querySelector<HTMLButtonElement>('button')?.focus();
    function keys(event: KeyboardEvent) {
      // docked beside the plan (wide screens), the studio answers keys only while focus is in it
      const docked = typeof window !== 'undefined' && window.matchMedia?.('(min-width: 1000px)').matches;
      if (docked && root.current && !root.current.contains(event.target as Node)) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        onClose();
        return;
      }
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === 'SELECT' || tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
        event.preventDefault();
        stepRef.current(-1);
        return;
      }
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
        event.preventDefault();
        stepRef.current(1);
        return;
      }
      if (event.key !== 'Tab' || !root.current) return;
      const list = Array.from(
        root.current.querySelectorAll<HTMLElement>('button:not(:disabled),select:not(:disabled),summary,[href]'),
      ).filter((e) => e.offsetParent !== null);
      const first = list[0],
        last = list[list.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      }
      if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    }
    window.addEventListener('keydown', keys, true);
    return () => {
      window.removeEventListener('keydown', keys, true);
      before?.focus();
    };
  }, [onClose, mode, browseLength]);

  return (
    <div
      className="home-studio-scrim"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal={typeof window !== 'undefined' && window.matchMedia?.('(min-width: 1000px)').matches ? 'false' : 'true'}
        aria-label="Homes"
        className="home-studio"
        ref={root}
      >
        <header>
          <div>
            <small data-testid="home-panel-list">{browsing ? `All plans · ${TITLES[mode]}${mode === 'mine' && projectName ? ` · ${projectName}` : ''}` : TITLES[mode]}</small>
            <h2>Homes</h2>
          </div>
          <div className="home-header-actions">
            {!browsing && (
              <button type="button" className="home-link" data-testid="home-browse-all"
                onClick={() => { setMode('library'); setChoiceId(null); onCancelPreview?.(); }}>
                Browse all plans
              </button>
            )}
            {mode === 'stock' && <div
              className="home-browse"
              role="group"
              aria-label={`Browse ${TITLES[mode].toLowerCase()}`}
            >
              <button type="button" onClick={() => step(-1)} disabled={browseLength < 2} aria-label="Previous design">
                ← Prev
              </button>
              <button type="button" onClick={() => step(1)} disabled={browseLength < 2} aria-label="Next design">
                Next →
              </button>
            </div>}
            <button type="button" className="home-close" onClick={onClose} aria-label="Close home designs">
              Close ×
            </button>
          </div>
        </header>
        {(browsing || verifiedExist) && <div className="home-mode-tabs" role="tablist" aria-label={browsing ? 'All plans' : 'Homes that fit'}>
          {verifiedExist && !browsing && <button type="button" role="tab" aria-selected={mode === 'verified'} data-testid="home-tab-verified" onClick={() => { setMode('verified'); setChoiceId(null); onCancelPreview?.(); }}>
            Plans that fit
          </button>}
          <button type="button" role="tab" aria-selected={mode === 'catalog'} data-testid="home-tab-catalog" onClick={() => { setMode('catalog'); setChoiceId(null); onCancelPreview?.(); }}>
            {browsing ? '← Homes that fit' : 'Homes that fit'}
          </button>
          {browsing && <>
            <button type="button" role="tab" aria-selected={mode === 'library'} data-testid="home-tab-library" onClick={() => { setMode('library'); setChoiceId(null); onCancelPreview?.(); }}>
              Plan library
            </button>
            <button type="button" role="tab" aria-selected={mode === 'mine'} data-testid="home-tab-mine" onClick={() => { setMode('mine'); setChoiceId(null); onCancelPreview?.(); }}>
              My plans{projectDesignIds.length ? ` · ${projectDesignIds.length}` : ''}
            </button>
            <button type="button" role="tab" aria-selected={mode === 'stock'} data-testid="home-tab-stock" onClick={() => { setMode('stock'); onCancelPreview?.(); }}>
              Stock references
            </button>
          </>}
        </div>}
        {browsing && <p className="home-fit-hint">Browse only. To put a home on a lot, go back to the homes that fit it.</p>}
        {/* one target lot for every tab, shared with the plan's selection (handoff 11-27) */}
        {houses.length > 0 && (
          <div className="home-target-lot">
            <label>
              Target lot{' '}
              <select
                aria-label="Target house lot"
                data-testid="home-target-lot"
                value={houseId}
                onChange={(e) => {
                  setHouseId(e.target.value);
                  onTargetLot?.(e.target.value);
                  setStockIndex(0);
                  setChoiceId(null);
                  setCompatible(null);
                }}
              >
                {houses.map((h) => {
                  const r = stockRows.find((x) => x.houseId === h.id);
                  return (
                    <option key={h.id} value={h.id}>
                      {r?.lotLabel ?? parentLotOf(h, elements)?.name ?? h.name} · {HOME_STATE_LABEL[homeStateOf(h.properties)]}
                    </option>
                  );
                })}
              </select>
            </label>
            {mode === 'stock' && selectedHouse && (
              <span className="home-target-count">{stockRow?.eligible.length ?? 0} stock outlines clear an initial screen</span>
            )}
            {!browsing && onPreviewEmptyLots && emptyLots > 0 && (
              <button type="button" className="home-link" data-testid="home-preview-empty" onClick={onPreviewEmptyLots}>
                {emptyLots} empty lot{emptyLots === 1 ? '' : 's'}: preview a home on {emptyLots === 1 ? 'it' : 'each'} in 3D
              </button>
            )}
            {mode !== 'stock' && selectedHouse && (
              <span className="home-target-count" data-testid="home-target-fits">
                {mode === 'verified' ? `${rows.length} verified placements for this lot`
                  : `${fitsHere} of ${diagnosticRows.length} homes fit`}
              </span>
            )}
            {/* Keep Fill mounted when empties hit 0 so All-lots / status stay visible after a fill. */}
            {!browsing && onFillAllLots && houses.some(h => !h.properties.townhome) && (
              <FillAllLotsPanel
                elements={elements}
                designs={designs}
                siteBoundary={siteBoundary}
                maxHeightFt={maxHeightFt}
                maxStories={maxStories}
                selectedHouseIds={selected ? [selected] : []}
                onCommit={onFillAllLots}
              />
            )}
          </div>
        )}
        {selectedHouse && (
          <div className="home-current" aria-label="Current home" data-testid="home-current" data-placement={currentPlacement} data-state={currentState}>
            <strong>{targetLabel}</strong>{' '}
            {currentState !== 'empty'
              ? <>
                  {currentHome?.name ?? selectedHouse.properties.housePlan ?? selectedHouse.name}
                  {' · '}<span data-testid="home-state">{homeStateText(selectedHouse.properties)}</span>
                  {selectedHouse.properties.housingStandIn === true && (
                    <> · <span data-testid="home-stand-in">stand-in for recorded type {String(selectedHouse.properties.recordedType ?? '?')} (no catalogue sheet)</span></>
                  )}
                  {typeof selectedHouse.properties.recordedType === 'string' && selectedHouse.properties.housingStandIn !== true && currentPlacement === 'recorded' && (
                    <> · recorded type {String(selectedHouse.properties.recordedType)}</>
                  )}
                </>
              : <><span data-testid="home-state">{HOME_STATE_LABEL.empty}</span> · no home on this lot yet</>}
            {typeof selectedHouse.properties.housingFitReason === 'string' && (currentPlacement === 'recorded' || selectedHouse.properties.housingHeightVerified === false) && (
              <p className="home-exterior-note" data-testid="home-recorded-why">
                {selectedHouse.properties.housingFitReason}
              </p>
            )}
            {targetLocked && (
              <p role="status" className="home-fit-hint">
                This home is locked. Unlock it before replacing it.
                {onUnlockHome && <button type="button" className="home-link" onClick={() => onUnlockHome(selectedHouse.id)}>Unlock this home</button>}
              </p>
            )}
            {currentAuthored && (
              <button type="button" className="home-link" onClick={() => {
                onCancelPreview?.();
                // the floor plans of the release standing on the lot: its own row, first in the lot's list
                if (mode !== 'catalog' && mode !== 'library') setMode('catalog');
                setChoiceId(authoredHomeKey(currentAuthored));
                setView('Plans');
                setLevel(0);
              }}>See current floor plans</button>
            )}
          </div>
        )}
        <div className={mode === 'stock' ? 'home-body' : 'home-body home-body-rows'}>
          {mode === 'stock' ? (
            <>
              <nav aria-label="Stock listing references">
                {stock.length === 0 ? (
                  <p className="home-empty-eligible" data-testid="home-stock-none">
                    No single-family stock listing references are available for this parcel.
                  </p>
                ) : (
                  stock.map((h, i) => (
                    <button
                      type="button"
                      key={h.id}
                      aria-current={i === stockIndex ? 'true' : undefined}
                      onClick={() => setStockIndex(i)}
                    >
                      <strong>{h.planNumber}</strong>
                      <span>
                        {h.beds} bed · {bathsLabel(h.baths)} · {h.heatedSf.toLocaleString()} sf
                      </span>
                      {stockRow && <span>{stockRow.eligible.some(e => e.design.id === h.id) ? 'Outline screen clears' : 'Placement not demonstrated'}</span>}
                    </button>
                  ))
                )}
              </nav>
              <main>
                {plan ? (
                  <>
                    <div className="home-title">
                      <div>
                        <small>{plan.source.publisher}</small>
                        <h3>{plan.name}</h3>
                      </div>
                      <span>
                        {plan.beds} beds · {bathsLabel(plan.baths)}
                        <br />
                        {plan.heatedSf.toLocaleString()} sf heated
                      </span>
                    </div>
                    <div className="home-stock-card">
                      <p className="home-stock-kicker">{verificationLabel(plan.verification)}</p>
                      <dl className="home-stock-facts">
                        <div>
                          <dt>Listing overall</dt>
                          <dd>
                            {plan.footprint.widthFt}′ × {Number(plan.footprint.depthFt.toFixed(2))}′
                            <span className="home-stock-dim-note"> (may include porch)</span>
                          </dd>
                        </div>
                        <div>
                          <dt>Stories</dt>
                          <dd>{plan.stories}</dd>
                        </div>
                        <div>
                          <dt>Parking</dt>
                          <dd>{parkingLabel(plan.parking)}</dd>
                        </div>
                        <div>
                          <dt>Porch face</dt>
                          <dd>{plan.porchFace}</dd>
                        </div>
                      </dl>
                      <p>{plan.source.citation}</p>
                      {plan.source.url && (
                        <p>
                          <a href={plan.source.url} target="_blank" rel="noreferrer">
                            View publisher listing →
                          </a>
                        </p>
                      )}
                      {plan.notes[0] && <p className="home-stock-note">{plan.notes[0]}</p>}
                    </div>
                    <StockDrawings plan={plan} />
                    <section className="home-placement">
                      <h4>Listing screen only</h4>
                      <p data-testid="home-stock-fit">{stockRow?.eligible.find(e => e.design.id === plan.id)?.fit.reason
                        ?? stockRow?.rejected.find(e => e.design.id === plan.id)?.reason
                        ?? stockRow?.lotProblem ?? 'Choose a lot for the preliminary outline screen.'}</p>
                      <p>There is no released on-site model for this listing. Apply and neighborhood assignment are unavailable.</p>
                    </section>
                    <footer>
                      Citation-only catalogue facts from America’s Best House Plans. This app does not ship
                      copyrighted elevations or construction PDFs.
                    </footer>
                  </>
                ) : (
                  <p role="status">
                    {stockPlans !== undefined && stockPlans.length === 0
                      ? 'No stock references are available on this parcel.'
                      : stockRow
                        ? `No stock references to review for ${stockRow.lotLabel}.`
                        : 'No stock references are loaded.'}
                  </p>
                )}
              </main>
            </>
          ) : (
            <>
              <div className="home-list" data-testid="home-list">
                {listed.length === 0 ? (
                  <p className="home-empty-eligible" data-testid="home-mine-empty">
                    {mode === 'mine' ? 'No project plans linked to this parcel.' : mode === 'verified' ? 'No verified placements for this lot.' : mode === 'catalog' ? 'No home in the catalogue can be checked against this lot.' : 'No authored designs in the library.'}
                  </p>
                ) : (
                  // One design showed at a time, on a small card with Prev / Next and none of the facts (owner, 12-10: "it
                  // feels very clunky"). A table: every home that fits the lot, the lot's own first, with what a developer
                  // reads to choose one.
                  <table className="home-table" data-testid="home-table" aria-label={mode === 'mine' ? 'Project plans' : TITLES[mode]}>
                    <thead>
                      <tr>
                        <th scope="col">Home</th>
                        <th scope="col" title="Width across the lot by depth front to back, porches included">W × D, ft</th>
                        <th scope="col">Stories</th>
                        <th scope="col">Beds</th>
                        <th scope="col">Baths</th>
                        <th scope="col">Heated sq ft</th>
                        <th scope="col">Garage</th>
                        <th scope="col" title="The pro forma's sale price per heated sq ft times this home's heated area">Price</th>
                      </tr>
                    </thead>
                    <tbody>
                      {listed.map((r, i) => {
                        const key = authoredHomeKey(r.design);
                        const facts = homeFacts(r.design);
                        const cells = homeFactCells(facts, homePrice(facts, pricePerHeatedSf, priceByHeatedSf));
                        const fits = isStudyCatalogCandidate(r);
                        const firstRefused = refusedOpen && i === rows.length;
                        return (
                          <Fragment key={key}>
                            <tr
                              data-testid={`home-design-${isCatalogueRelease(r.design) ? r.design.id : key}`}
                              data-fit={r.status}
                              data-on-lot={isCurrent(r.design) ? 'true' : undefined}
                              aria-selected={i === index}
                              className={[firstRefused ? 'home-table-first-refused' : '', fits ? '' : 'home-table-refused'].join(' ').trim() || undefined}
                              onClick={() => choose(r)}
                            >
                              <th scope="row">
                                <button type="button" className="home-row-name" aria-current={i === index ? 'true' : undefined}>{authoredHomeName(r.design)}</button>
                                {isCurrent(r.design) && <span className="home-row-note" data-testid="home-row-on-lot">On this lot · {HOME_STATE_LABEL[currentState]}</span>}
                              </th>
                              <td>{cells.size}</td>
                              <td>{cells.stories}</td>
                              <td>{cells.beds}</td>
                              <td>{cells.baths}</td>
                              <td>{cells.heated}</td>
                              <td>{cells.garage}</td>
                              <td>{cells.price}</td>
                            </tr>
                            {/* why it does not fit, on a line of its own under the home, the full width of the table */}
                            {!fits && (
                              <tr className="home-table-why" data-for={key} onClick={() => choose(r)}>
                                <td colSpan={8} data-testid="home-row-why">{r.result?.reason ?? r.badge}</td>
                              </tr>
                            )}
                          </Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                )}
                {refused.length > 0 && (
                  <button type="button" className="home-link home-refused-toggle" data-testid="home-refused-toggle" aria-expanded={refusedOpen}
                    onClick={() => { setShowRefused(!refusedOpen); if (refusedOpen && !rows.includes(row!)) setChoiceId(null); }}>
                    {refusedOpen ? 'Hide' : 'Show'} the {refused.length} home{refused.length === 1 ? '' : 's'} that {refused.length === 1 ? 'does' : 'do'} not fit {targetLabel ?? 'this lot'}{refusedOpen ? '' : ', and why'}
                  </button>
                )}
              </div>
              <main>
                {emptyEligible && (
                  <div role="status" className="home-mine-none">
                    <p data-testid={mode === 'mine' && projectMissing === MY_PLANS_UNAVAILABLE_INCOMPLETE ? 'home-my-plans-unavailable' : undefined}>
                      {mode === 'mine'
                        ? (projectMissing === MY_PLANS_UNAVAILABLE_INCOMPLETE
                          ? MY_PLANS_UNAVAILABLE_INCOMPLETE
                          : projectName
                            ? `${projectName} is linked, but none of its ${projectDesignIds.length || 'project'} designs are in this session's catalogue.`
                            : 'This parcel has no project plans linked. A project\'s own designs appear here once its parent and phase parcels are mapped to it.')
                        : mode === 'library' ? 'The plan library is empty.' : null}
                    </p>
                    {mode === 'mine' && projectMissing && projectMissing !== MY_PLANS_UNAVAILABLE_INCOMPLETE && (
                      <p className="home-fit-hint" data-testid="home-project-missing">Still missing: {projectMissing}</p>
                    )}
                    {mode === 'verified' && (
                      <>
                        <p data-testid="home-no-verified">A plan appears here only when its released model and complete lot-fit checks are available. No plan is currently verified for {targetLabel ?? 'this selection'}.</p>
                        {!governingRulesLoaded && (
                          <p className="home-fit-hint" data-testid="home-verified-blocked-rules">
                            Governing standards for this parcel are not loaded. Verified placement stays empty until those rules are available — a geometric clear is not a verified fit. Concept studies remain available for geometry-only checks; recorded references stay inspectable without becoming new verified assignments.
                          </p>
                        )}
                        <button type="button" className="home-primary" onClick={() => setMode('catalog')}>Open the homes that fit</button>{' '}
                        <button type="button" onClick={() => setMode('library')}>Review plan library</button>
                      </>
                    )}
                    {mode === 'catalog' && (
                      <p data-testid="home-no-study-fit">No home in the catalogue fits {targetLabel ?? 'this lot'}.{refused.length > 0 ? ' Each one says why in the table above.' : ''}</p>
                    )}
                    {mode === 'mine' && (
                      <p>
                        <button type="button" className="home-primary" onClick={() => { setMode('library'); setChoiceId(null); onCancelPreview?.(); }}>Browse the plan library</button>{' '}
                        <button type="button" onClick={() => { setMode('stock'); onCancelPreview?.(); }}>Stock plans</button>
                      </p>
                    )}
                  </div>
                )}
                {home ? (
                  <>
                    <div className="home-title">
                      <div>
                        <small data-testid="home-design-source" title={catalogEvidenceFor(home.id).detail}>{home.setting} · {catalogEvidenceFor(home.id).label}</small>
                        <h3>{authoredHomeName(home)}</h3>
                      </div>
                      <span data-testid="home-facts">{factsLine(home) ?? 'Beds, baths and area not stated'}{home.exteriorAsset ? '' : '*'}</span>
                    </div>
                    <div className="home-tabs">
                      {(home.exteriorAsset ? views.slice(0, 3) : views).map((v) => (
                        <button key={v} type="button" aria-pressed={v === shownView} onClick={() => setView(v)}>
                          {v}
                        </button>
                      ))}
                    </div>
                    {home.exteriorAsset && shownView === 'Plans' ? (
                      <PortfolioSourceReview home={home} placement={current?.placement} />
                    ) : home.exteriorAsset && shownView === 'Elevations' ? (
                      <PortfolioElevationReview home={home} />
                    ) : shownView === 'Interiors' ? (
                      <div>
                        <p className="home-exterior-note">
                          {home.id.startsWith('tn-west-heiman-') && 'Level 2 is 19′-9¼″ across the outside walls. Clear room widths are smaller. '}
                          These are illustrative studies, not dimensional or construction drawings.
                        </p>
                        {interiors.length === 0 && (
                          <p role="status" data-testid="home-interiors-missing">Interior renders aren’t available for this plan. Use Plans to review the room layout.</p>
                        )}
                        {interiors.map(({ name, src }) => (
                          <figure key={src}>
                            <img src={src} alt={home.name + ', illustrative ' + name.toLowerCase()} loading="lazy" />
                            <figcaption className="home-exterior-note">{name} · photoreal character study</figcaption>
                          </figure>
                        ))}
                      </div>
                    ) : shownView === 'Exterior' ? (
                      <>
                        <div className="home-options" role="group" aria-label="Exterior presentation">
                          <button type="button" aria-pressed={exteriorMode === 'model'} onClick={() => setExteriorMode('model')}>Plan model</button>
                          {canShowPhotoreal && (
                            <button type="button" aria-pressed={exteriorMode === 'inspiration'} onClick={() => setExteriorMode('inspiration')}>Inspiration</button>
                          )}
                        </div>
                        {exteriorMode === 'inspiration' && canShowPhotoreal ? (
                          <figure>
                            <img src={exteriorRendering(home.id)} alt={home.name + ', illustrative exterior inspiration'} />
                            <figcaption className="home-exterior-note">Inspiration only. This image is not the house model placed on the lot.</figcaption>
                          </figure>
                        ) : (
                          <>
                            {!home.exteriorAsset && <div className="home-options" role="group" aria-label="Exterior view">
                              {(['front', 'rear'] as const).map(face => (
                                <button type="button" key={face} aria-pressed={exteriorSide === face} onClick={() => setExteriorSide(face)}>
                                  {face === 'front' ? 'Front' : 'Rear'}
                                </button>
                              ))}
                            </div>}
                            <figure data-testid="home-exterior-model">
                              {renderSource && renderSource !== missingModel ? (
                                <img src={renderSource} alt={home.name + ' · ' + (home.exteriorAsset ? 'front' : exteriorSide) + ' render from the plan model'} width={1050} height={700}
                                  onError={() => setMissingModel(renderSource)} />
                              ) : (
                                home.exteriorAsset ? <p role="status">Model elevation unavailable.</p> : <><p role="status">Model render unavailable. Showing the plan-derived diagram.</p>
                                  <Elevation home={home} side={exteriorSide === 'front' ? 'front' : 'back'} /></>
                              )}
                              <figcaption className="home-exterior-note">
                                From the same plan model used in live placement. The setting is illustrative
                                {home.attached ? ', and end walls may change with adjoining units' : ''}.
                              </figcaption>
                            </figure>
                          </>
                        )}
                      </>
                    ) : shownView === 'Plans' ? (
                      <>
                        <div className="home-options">
                          {home.levels.map((l, i) => (
                            <button
                              key={l.name}
                              type="button"
                              aria-pressed={activeLevel === i}
                              onClick={() => setLevel(i)}
                            >
                              {l.name}
                            </button>
                          ))}
                        </div>
                        <figure className="home-plan">
                          <HomePlan home={home} level={activeLevel} />
                        </figure>
                        <details>
                          <summary>Room dimensions</summary>
                          <dl className="home-rooms">
                            {home.levels[activeLevel]!.rooms.map((r) => (
                              <div key={r.name}>
                                <dt>{r.name}</dt>
                                <dd>
                                  {ft2(r.rect[2])} × {ft2(r.rect[3])} ft
                                </dd>
                              </div>
                            ))}
                          </dl>
                        </details>
                      </>
                    ) : (
                      <>
                        <div className="home-options" role="group" aria-label="Elevation face">
                          {(['front', 'right', 'back', 'left'] as const).map((v) => (
                            <button type="button" key={v} aria-pressed={v === side} onClick={() => setSide(v)}>
                              {v === 'back' ? 'Rear' : v[0]!.toUpperCase() + v.slice(1)}
                            </button>
                          ))}
                        </div>
                        <div className="home-options" role="group" aria-label="Elevation presentation">
                          <button
                            type="button"
                            aria-pressed={!showPhotoreal}
                            onClick={() => setElevationMode('diagram')}
                          >
                            Diagram
                          </button>
                          {canShowPhotoreal ? (
                            <button
                              type="button"
                              aria-pressed={showPhotoreal}
                              onClick={() => setElevationMode('photo')}
                              data-testid="home-elevation-photoreal"
                            >
                              Inspiration
                            </button>
                          ) : null}
                        </div>
                        {showPhotoreal ? (
                          <figure data-testid="home-elevation-photo">
                            <img
                              src={photorealElevationSrc(home.id, side)}
                              alt={
                                home.name +
                                ', illustrative character ' +
                                (side === 'back' ? 'rear' : side) +
                                ' elevation (not generated from this plan)'
                              }
                              onError={() => setElevationMode('diagram')}
                            />
                            <figcaption className="home-exterior-note">
                              Illustrative character elevation — not generated from this plan’s drawings, not a
                              licensed stock photo, and not a photo of a built home.
                            </figcaption>
                          </figure>
                        ) : (
                          <figure className="home-elevation" data-testid="home-elevation-diagram">
                            <Elevation home={home} side={side} />
                            <figcaption className="home-exterior-note">
                              Schematic diagram from plan volumes — not a construction elevation.
                            </figcaption>
                          </figure>
                        )}
                      </>
                    )}
                    {home.exteriorAsset && shownView === 'Exterior' && <details>
                      <summary>Model footprint and fitted access</summary>
                      <PortfolioAccessReview home={home} placement={current?.placement} />
                    </details>}
                    <p>{home.description}</p>
                    <p>{home.access}</p>
                    <div className="home-measures">
                      <span>
                        {ft2(width)} × {ft2(depth)} ft incl. porches
                      </span>
                      <span>
                        {home.levels.length} {home.levels.length === 1 ? 'story' : 'stories'}
                      </span>
                      <span>{roofHeight(home).toFixed(1)} ft to ridge or parapet</span>
                    </div>
                    {(!intent || (canPlace && !targetLocked && onApplyConceptMany && row && row.status !== 'no-lot')) && (
                    <section className="home-placement">
                      <h4>{intent ? 'Use this home on other lots' : 'Lot fit'}</h4>
                      {houses.length ? (
                        <>
                          {!intent && (
                            <p aria-live="polite" data-testid="home-concept-reason" data-fit={row?.status ?? ''}>
                              {selectedHouse ? `On ${targetLabel}: ` : ''}{current?.placement?.basis ?? current?.reason ?? 'Choose a target lot to see the fit checks.'}
                            </p>
                          )}
                          {row && row.status !== 'no-lot' && ((canPlace && !targetLocked && onApplyConceptMany) || (!intent && row.status !== 'fits')) && (
                            <div className="home-compatible">
                              <button type="button" data-testid="home-find-compatible" disabled={checkingLots}
                                onClick={() => void scanCompatible(home)}>
                                {checkingLots ? 'Checking the other lots…' : 'Find the other lots it fits'}
                              </button>
                              {compatible?.designId === homeKey && (
                                <div data-testid="home-compatible-lots">
                                  {canPlace && intent && onApplyConceptMany && selectedHouse && chosenCompatible.length > 0 ? (
                                    <fieldset className="home-also" data-testid="home-concept-bulk">
                                      <legend>{hasGroupScope ? 'Lots in your selection it fits' : 'Other lots it fits'}</legend>
                                      <button type="button" onClick={() => setAlsoLots(chosenCompatible.map(l => l.id))}>Select all compatible</button>
                                      <button type="button" onClick={() => setAlsoLots([])}>Clear selection</button>
                                      {chosenCompatible.map(l => (
                                        <label key={l.id}>
                                          <input type="checkbox" checked={selectedCompatible.includes(l.id)}
                                            onChange={e => setAlsoLots(ids => e.target.checked ? [...ids, l.id] : ids.filter(id => id !== l.id))} />
                                          {l.name}
                                        </label>
                                      ))}
                                      {selectedCompatible.length > 0 && (
                                        <button type="button" data-testid="home-concept-apply-many"
                                          onClick={() => homeRevision ? onApplyConceptMany(home.id, [selectedHouse.id, ...selectedCompatible], lockHome, intent, homeRevision) : onApplyConceptMany(home.id, [selectedHouse.id, ...selectedCompatible], lockHome, intent)}>
                                          Apply to {selectedCompatible.length + 1} lots
                                        </button>
                                      )}
                                    </fieldset>
                                  ) : !intent && compatible.lots.length ? compatible.lots.map(l => (
                                    <button key={l.id} type="button" className="home-link" onClick={() => { setHouseId(l.id); onTargetLot?.(l.id); setCompatible(null); }}>{l.name}</button>
                                  )) : <span>It fits no other unlocked lot{hasGroupScope ? ' in your selection' : ''}.</span>}
                                </div>
                              )}
                            </div>
                          )}
                          {!intent && <p className="home-fit-hint">To put a home on this lot, go back to the homes that fit it.</p>}
                        </>
                      ) : (
                        <p>This scheme has no detached or attached house footprint to check.</p>
                      )}
                    </section>
                    )}
                    <footer>
                      * Areas and dimensions come from schematic room zones and include wall allowances.
                      Model renders and diagrams follow the authored design. Inspiration and existing interior images are
                      separate character studies. Neither a placement nor a drawing verifies code, structure, clearances, or permit readiness.
                    </footer>
                  </>
                ) : null}
              </main>
            </>
          )}
        </div>
        {/* Apply sat at the end of the panel's own scroll, 1,150 px down at 1280 px wide (owner, 12-10: "it feels very
            clunky"). It stays at the foot of the panel, on show whatever is scrolled. */}
        {intent && houses.length > 0 && (
          <div className="home-apply-bar" data-testid="home-apply-bar">
            <div className="home-apply-what">
              <strong data-testid="home-concept-target">
                {!selectedHouse ? 'Choose a lot above' : !home ? `No home to put on ${targetLabel}`
                  : current?.placement ? `${authoredHomeName(home)} on ${targetLabel}` : `${authoredHomeName(home)} does not fit ${targetLabel}`}
              </strong>
              <span aria-live="polite" data-testid="home-concept-reason" data-fit={row?.status ?? ''}>
                {!selectedHouse ? 'Choose a lot to see the homes that fit it.'
                  : !home ? 'Nothing in the catalogue fits this lot.'
                  : !current?.placement ? current?.reason ?? 'This home does not fit the lot.'
                  : previewing ? 'Shown on the plan as a preview. Nothing changes until you apply it.'
                  : isCurrent(home) ? `This home is on the lot now (${HOME_STATE_LABEL[currentState].toLowerCase()}).${currentState === 'suggested' ? ' Apply it to make it your choice.' : ''}`
                  : current.placement.basis}
              </span>
            </div>
            <div className="home-apply-actions">
              {canPlace && !targetLocked && selectedHouse && (onApplyConcept || onApplyConceptMany) && (
                <label className="home-lock" data-testid="home-concept-lock" title="Hold this home on the lot through new plans. A plan that cannot keep it says so.">
                  <input type="checkbox" checked={lockHome} onChange={e => setLockHome(e.target.checked)} />
                  {' '}Lock this choice
                </label>
              )}
              {previewing && onCancelPreview && <button type="button" onClick={onCancelPreview}>Cancel preview</button>}
              {canPlace && current?.placement && (
                <button type="button" data-testid="home-concept-preview-3d" onClick={() => onPreview(current.placement!, '3d')}>Preview in 3D</button>
              )}
              {onApplyConcept && (
                <button type="button" className="home-primary" data-testid="home-concept-apply"
                  disabled={!canPlace || targetLocked || !selectedHouse || !home}
                  title={targetLocked ? 'This home is locked. Unlock it before replacing it.' : !canPlace ? 'Select a home that fits this lot' : undefined}
                  onClick={() => { if (!home || !selectedHouse) return; if (homeRevision) onApplyConcept(home.id, selectedHouse.id, lockHome, intent, homeRevision); else onApplyConcept(home.id, selectedHouse.id, lockHome, intent); }}>
                  Apply to {targetLabel ?? 'this lot'}
                </button>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
