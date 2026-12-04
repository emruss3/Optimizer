/**
 * Durable Buildable Plans workspace shell (P1).
 * Modes: library · project designer · review/compare.
 * Detached/SF + Lanes only — multifamily apartments stay on Buildings & Parking.
 */
import { useEffect, useMemo, useState } from 'react';
import type { Element } from '../../../engine/types';
import ParcelSearchBox from '../../../components/ParcelSearchBox';
import { openParcel } from '../../../lib/parcelSearch';
import type { HomeDesign } from './originalDesigns';
import { HOME_DESIGNS, isRetiredHomeDesign, SELECTABLE_HOME_DESIGNS } from './originalDesigns';
import PublishedSmallLotPlans from './PublishedSmallLotPlans';
import OriginalHomePortfolio from './OriginalHomePortfolio';
import { ORIGINAL_BUILDER_COLLECTION } from './originalBuilderCollection';
import { OAKVIEW_ID } from './guidedSmallLotDesigns';
import { designBounds, program } from './drawings';
import { modelExterior } from './elevationAssets';
import { HomePlan } from './PlanIllustrations';
import HousingReferenceStudies from './HousingReferenceStudies';
import NeighborhoodMixEditor, { type MixedHomeCommit } from './NeighborhoodMixEditor';
import { WEST_HEIMAN_DESIGNS } from './westHeimanDesigns';
import {
  LANES_PARCEL_TABLE_INCOMPLETE,
  MY_PLANS_UNAVAILABLE_INCOMPLETE,
  PROJECT_PLAN_LINKS,
  projectPlansFor,
} from './projectPlans';
import {
  BUILDABLE_PLANS_DEFAULT,
  BUILDABLE_PLANS_EVENT,
  closeBuildablePlans,
  openBuildablePlans,
  parseBuildablePlansState,
  pushBuildablePlansState,
  type BuildablePlansMode,
  type BuildablePlansState,
} from './buildablePlansRoute';
import { matchPlacementSummary, proposeBatchFromMatches, schemePlanStatus } from './schemePlanStatus';
import { authoredMaturityLabel } from './catalogFit';
import { catalogEvidenceFor } from './catalogEvidence';
import { housingDesignById } from './catalogue';
import { LANES_GOVERNING, LANES_PHASE1_UNITS, isLanesParcel } from './theLanesRoute';
import { LANES_CATALOGUE_BY_TYPE, LANES_G2_MISSING, lanesDesignForType } from './lanesParcels';
import { PLACEMENT_LABEL, placementStateFromHouse } from './planStates';
import './homeStudio.css';

interface Props {
  elements?: Element[];
  parcelId?: string | null;
  onOpenLotDesigner?: (opts: { lotKey?: string | null; designId?: string | null; houseIds?: string[] }) => void;
  open?: boolean;
  onClose?: () => void;
  siteBoundary?: Element['geometry'] | null;
  maxHeightFt?: number | null | undefined;
  governingRulesLoaded?: boolean;
  onPreviewHomes?: (() => void) | undefined;
  onCommitMixedHomes?: MixedHomeCommit;
}

const ORIGINAL_COLLECTION_IDS = new Set([OAKVIEW_ID, ...ORIGINAL_BUILDER_COLLECTION.map(home => home.id)]);

type PlanCollection = 'featured' | 'middle-tn' | 'project' | 'original' | 'compact' | 'legacy' | 'suburban';

const ACCESS_LABEL: Record<HomeDesign['parking'], string> = {
  front: 'Front-load garage', rear: 'Rear-load garage', side: 'Side-load garage', pad: 'Surface pad',
};

const MODE_LABEL: Record<BuildablePlansMode, string> = {
  library: 'Library',
  designer: 'Project designer',
  review: 'Review / compare',
};

/** Session flag: parcel pick from Choose-for-a-lot should resume this design in the lot designer. */
const PLANS_RESUME_DESIGN_KEY = 'pp.plansResumeDesign';

export default function BuildablePlansWorkspace({
  elements = [],
  parcelId = null,
  onOpenLotDesigner,
  open: openProp,
  onClose,
  siteBoundary,
  maxHeightFt,
  governingRulesLoaded,
  onCommitMixedHomes,
  onPreviewHomes,
}: Props) {
  const [state, setState] = useState<BuildablePlansState>(() => parseBuildablePlansState());
  const [lotQuery, setLotQuery] = useState('');
  const [planQuery, setPlanQuery] = useState('');
  const [planAccess, setPlanAccess] = useState('all');
  const [planBeds, setPlanBeds] = useState('all');
  const [collection, setCollection] = useState<PlanCollection>('featured');
  const [inspectPlan, setInspectPlan] = useState<string | null>(null);
  const [exteriorView, setExteriorView] = useState<'front' | 'rear'>('front');
  const [placementFilter, setPlacementFilter] = useState('all');
  const [pickedHouses, setPickedHouses] = useState<string[]>([]);

  useEffect(() => {
    const onEvt = (e: Event) => {
      const detail = (e as CustomEvent<BuildablePlansState>).detail;
      if (detail) setState(detail);
    };
    const onHistory = () => setState(parseBuildablePlansState());
    document.addEventListener(BUILDABLE_PLANS_EVENT, onEvt);
    window.addEventListener('popstate', onHistory);
    return () => { document.removeEventListener(BUILDABLE_PLANS_EVENT, onEvt); window.removeEventListener('popstate', onHistory); };
  }, []);

  const open = openProp ?? state.open;
  const mode = state.mode;

  // After Choose-for-a-lot parcel pick, open the lot designer once lots exist with the preserved design.
  useEffect(() => {
    if (!open || !onOpenLotDesigner || !state.designId || !elements.length) return;
    let pending: string | null = null;
    try { pending = sessionStorage.getItem(PLANS_RESUME_DESIGN_KEY); } catch { /* ignore */ }
    if (pending !== state.designId) return;
    try { sessionStorage.removeItem(PLANS_RESUME_DESIGN_KEY); } catch { /* ignore */ }
    onOpenLotDesigner({ lotKey: state.lotKey, designId: state.designId });
  }, [open, onOpenLotDesigner, state.designId, state.lotKey, elements.length]);

  const project = useMemo(() => {
    const fromParcel = projectPlansFor(parcelId ?? state.parcelId);
    if (fromParcel) return fromParcel.project;
    return PROJECT_PLAN_LINKS.find((p) => p.projectId === state.projectId) ?? null;
  }, [parcelId, state.parcelId, state.projectId]);

  const showsLanes = collection === 'featured' || collection === 'project';
  const showsMiddleTn = collection === 'featured' || collection === 'middle-tn';
  const showsModelList = collection !== 'compact' && collection !== 'middle-tn';
  const modelFiltersActive = planAccess !== 'all' || planBeds !== 'all';

  const counts = useMemo(() => (elements.length ? schemePlanStatus(elements) : null), [elements]);
  const visibleLots = useMemo(() => {
    const query = lotQuery.trim().toLowerCase();
    return (counts?.rows ?? []).filter(row =>
      (placementFilter === 'all' || row.placement === placementFilter) &&
      (!query || [row.lotLabel, row.lotKey, row.selectedDesignName, row.matchPlan].some(v => v?.toLowerCase().includes(query))));
  }, [counts, lotQuery, placementFilter]);
  const selectedLots = (counts?.rows ?? []).filter(r => pickedHouses.includes(r.houseId));
  const editableLots = selectedLots.filter(r => r.placement !== 'applied-locked');
  const proposals = useMemo(() => {
    if (!elements.length) return [];
    const recordedTypeDesigns: Record<string, string> = {};
    for (const letter of Object.keys(LANES_CATALOGUE_BY_TYPE)) {
      recordedTypeDesigns[letter] = lanesDesignForType(letter).designId;
    }
    return proposeBatchFromMatches(elements, { recordedTypeDesigns });
  }, [elements]);

  const libraryDesigns: HomeDesign[] = useMemo(() => {
    if (showsLanes) {
      const ids = PROJECT_PLAN_LINKS[0]?.designIds ?? [];
      const linked = ids.flatMap(id => HOME_DESIGNS.find(d => d.id === id) ?? []);
      return linked.length ? linked : [...WEST_HEIMAN_DESIGNS];
    }
    if (!showsModelList) return [];
    if (collection === 'original') return SELECTABLE_HOME_DESIGNS.filter(d => ORIGINAL_COLLECTION_IDS.has(d.id));
    return collection === 'suburban' ? SELECTABLE_HOME_DESIGNS.filter(d => !ORIGINAL_COLLECTION_IDS.has(d.id) && /\bsuburban\b/i.test(d.setting)) : SELECTABLE_HOME_DESIGNS;
  }, [collection, showsLanes, showsModelList]);
  const libraryRows = useMemo(() => {
    const query = planQuery.trim().toLowerCase();
    return libraryDesigns.map(design => ({ design, info: program(design), bounds: designBounds(design) }))
      .filter(({ design, info }) =>
        (planAccess === 'all' || design.parking === planAccess) &&
        (planBeds === 'all' || (planBeds === '4+' ? info.beds >= 4 : String(info.beds) === planBeds)) &&
        (!query || [design.name, design.setting, design.id].some(value => value.toLowerCase().includes(query))));
  }, [libraryDesigns, planAccess, planBeds, planQuery]);

  const lanesContext = isLanesParcel({ ogc_fid: parcelId ?? state.parcelId });

  useEffect(() => { setPickedHouses([]); setLotQuery(''); setPlacementFilter('all'); }, [parcelId]);

  if (!open) return null;

  const setMode = (m: BuildablePlansMode) => {
    const next = {
      ...state,
      open: true,
      mode: m,
      parcelId: parcelId ?? state.parcelId,
      projectId: project?.projectId ?? state.projectId,
    };
    setState(next);
    pushBuildablePlansState(next);
  };

  const close = () => {
    closeBuildablePlans();
    setState({ ...BUILDABLE_PLANS_DEFAULT });
    setCollection('featured');
    setPlanQuery('');
    setPlanAccess('all');
    setPlanBeds('all');
    setInspectPlan(null);
    onClose?.();
  };

  return (
    <div className="home-studio-scrim" role="presentation" data-testid="buildable-plans-workspace">
      <section className="home-studio" role="dialog" aria-label="Buildable plans workspace" style={{ width: 'min(1100px, 100%)' }}>
        <header>
          <div>
            <small>Buildable plans</small>
            <h2 style={{ margin: 0, fontSize: '1.15rem' }}>
              {project?.name ?? 'Plan library'}
              {parcelId ? ` · parcel ${parcelId}` : ''}
            </h2>
          </div>
          <button type="button" onClick={close} aria-label="Close buildable plans">
            Close
          </button>
        </header>
        <div className="home-mode-tabs" role="tablist" aria-label="Workspace mode">
          {(Object.keys(MODE_LABEL) as BuildablePlansMode[]).map((m) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              data-testid={`plans-mode-${m}`}
              onClick={() => setMode(m)}
            >
              {MODE_LABEL[m]}
            </button>
          ))}
        </div>
        <div className="home-body" style={{ display: 'block', padding: '16px 24px', overflow: 'auto' }}>
          {lanesContext && LANES_PARCEL_TABLE_INCOMPLETE && (
            <p role="status" data-testid="plans-my-plans-unavailable" className="home-fit-hint">
              {MY_PLANS_UNAVAILABLE_INCOMPLETE}
            </p>
          )}
          {mode === 'library' && (
            <div data-testid="plans-library">
              <p>
                Browse designs without placing on a site. Maturity is schematic until dimensioned sheets are
                verified.{' '}
                {lanesContext && (
                  <>
                    SP {LANES_GOVERNING.sp} is <strong>not loaded</strong> — no design claims SP compliance.
                  </>
                )}
              </p>
              {project?.missing && project.missing !== MY_PLANS_UNAVAILABLE_INCOMPLETE && (
                <p role="status" data-testid="plans-missing" className="home-fit-hint">
                  Still missing: {project.missing}
                </p>
              )}
              {lanesContext && (
                <ul data-testid="plans-g2-gaps" style={{ fontSize: 12, margin: '8px 0', paddingLeft: 18 }}>
                  {LANES_G2_MISSING.map((g) => (
                    <li key={g.id}>
                      <strong>{g.item}</strong> — blocks: {g.blocks}
                    </li>
                  ))}
                </ul>
              )}
              {project?.provenance && (
                <p className="home-exterior-note">Provenance: {project.provenance}</p>
              )}
              <div className="home-mode-tabs" aria-label="Plan library filters">
                <label>Search designs <input type="search" value={planQuery} onChange={e => setPlanQuery(e.target.value)} /></label>
                {collection !== 'middle-tn' && <>
                  <label>Garage and parking <select value={planAccess} onChange={e => setPlanAccess(e.target.value)}>
                    <option value="all">Any access</option>
                    {Object.entries(ACCESS_LABEL).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                  </select></label>
                  <label>Bedrooms <select value={planBeds} onChange={e => setPlanBeds(e.target.value)}>
                    <option value="all">Any bedroom count</option>
                    <option value="2">2 bedrooms</option>
                    <option value="3">3 bedrooms</option>
                    <option value="4+">4 or more bedrooms</option>
                  </select></label>
                </>}
                <label>Collection <select value={collection} onChange={e => setCollection(e.target.value as PlanCollection)}>
                  <option value="featured">Middle Tennessee + The Lanes</option>
                  <option value="middle-tn">Middle Tennessee</option>
                  <option value="project">The Lanes</option>
                  <option value="original">Other original concepts</option>
                  <option value="compact">Published design references</option><option value="legacy">Legacy concept library</option><option value="suburban">Legacy suburban concepts</option>
                </select></label>
              </div>
              {collection === 'compact' && (
                <PublishedSmallLotPlans query={planQuery} access={planAccess} beds={planBeds} />
              )}
              {collection === 'legacy' && (
                <>
                  <p className="home-fit-hint">Legacy concept library. These are schematic design studies, not publisher floor plans.</p>
                  <HousingReferenceStudies query={planQuery} access={planAccess} beds={planBeds} />
                </>
              )}
              {collection === 'original' && <h3>Original authored plans</h3>}
              {showsLanes && <h3>The Lanes · Types A–H</h3>}
              {showsModelList && <p role="status">{libraryRows.length} of {libraryDesigns.length} authored designs shown. Fit is checked in the lot designer.</p>}
              {showsModelList && !libraryRows.length && <p>No designs match these filters.</p>}
              {showsModelList && <ul data-testid="plans-library-list" style={{ listStyle: 'none', padding: 0, margin: '12px 0' }}>
                {libraryRows.map(({ design: d, info, bounds: [, , width, depth] }) => {
                  const expanded = inspectPlan === d.id;
                  const front = modelExterior(d.id, 'front');
                  const rear = expanded ? modelExterior(d.id, 'rear') : null;
                  const angle = expanded && rear && exteriorView === 'rear' ? 'rear' : 'front';
                  const preview = angle === 'rear' ? rear : front;
                  return (
                  <li
                    key={d.id}
                    data-testid={`plans-lib-${d.id}`}
                    style={{ borderBottom: '1px solid #e5e7eb', padding: '10px 0', display: 'flex', alignItems: 'center', gap: '12px' }}
                  >
                    {preview && <img src={preview} width={128} height={72} loading="lazy" decoding="async"
                      alt={`${d.name} · ${angle} view of the planner model`} style={{ width: 'min(30%, 128px)', height: 'auto', borderRadius: 6 }} />}
                    <div>
                    <strong>{d.name}</strong>
                    <span style={{ display: 'block', fontSize: 12, color: '#4a5c50' }}>
                      {d.setting} · {catalogEvidenceFor(d.id).label}
                    </span>
                    <span style={{ display: 'block', fontSize: 12, color: '#4a5c50' }}>
                      {info.beds} beds · {info.heated.toLocaleString('en-US')} SF conditioned study area · {d.levels.length} {d.levels.length === 1 ? 'story' : 'stories'} · {ACCESS_LABEL[d.parking]} · {Math.round(width)} × {Math.round(depth)} ft model envelope
                    </span>
                    <button
                      type="button"
                      className="home-link"
                      onClick={() => {
                        if (elements.length) {
                          const next = { ...state, open: true, designId: d.id };
                          setState(next);
                          pushBuildablePlansState(next);
                          onOpenLotDesigner?.({ designId: d.id });
                          return;
                        }
                        // No open site: keep the design and filters, open a parcel picker.
                        const next = { ...state, open: true, mode: 'designer' as const, designId: d.id };
                        setState(next);
                        pushBuildablePlansState(next);
                      }}
                    >
                      Choose for a lot…
                    </button>
                    <button type="button" className="home-link" aria-expanded={inspectPlan === d.id}
                      onClick={() => { setInspectPlan(expanded ? null : d.id); setExteriorView('front'); }}>
                      {inspectPlan === d.id ? 'Hide floor plans' : 'Preview floor plans'}
                    </button>
                    {inspectPlan === d.id && (
                      <div>
                        {front && rear && (
                          <section aria-label={d.name + ' catalog exterior'}>
                            <div role="group" aria-label="Exterior view">
                              <button type="button" className="home-link" aria-pressed={angle === 'front'} onClick={() => setExteriorView('front')}>Front view</button>
                              <button type="button" className="home-link" aria-pressed={angle === 'rear'} onClick={() => setExteriorView('rear')}>Rear view</button>
                            </div>
                            <img src={preview!} alt={d.name + ' · ' + angle + ' catalog exterior'} width={480} height={270}
                              loading="lazy" decoding="async" style={{ maxWidth: '100%', height: 'auto', borderRadius: 6 }} />
                            <p className="home-exterior-note">Catalog model in an illustrative setting. Lot access and grade depend on the placed plan.</p>
                          </section>
                        )}
                        <p>{d.description}</p>
                        <p>{d.access}</p>
                        {d.levels.map((l, i) => <div key={l.name}><h4>{l.name} floor</h4><HomePlan home={d} level={i} /></div>)}
                        <p>Floor plan shown at its catalog evidence level. Lot fit is checked separately.</p>
                      </div>
                    )}
                    </div>
                  </li>
                  );
                })}
              </ul>}
              {showsMiddleTn && (collection === 'middle-tn' || !modelFiltersActive) && <OriginalHomePortfolio query={planQuery} />}
              {collection === 'featured' && modelFiltersActive && (
                <p className="home-fit-hint">Middle Tennessee reference studies are not screened by garage or bedroom count.{' '}
                  <button type="button" className="home-link" onClick={() => setCollection('middle-tn')}>Browse Middle Tennessee</button>
                </p>
              )}
              {lanesContext && (
                <details data-testid="plans-lanes-seed">
                  <summary>The Lanes Phase 1 seed ({LANES_PHASE1_UNITS.length} units)</summary>
                  <ul style={{ fontSize: 12 }}>
                    {LANES_PHASE1_UNITS.map((u) => {
                      const { designId, standIn } = lanesDesignForType(u.recordedType);
                      return (
                        <li key={u.unitIndex}>
                          Lot {u.unitIndex} · {u.address} · type {u.recordedType}
                          {standIn
                            ? ` · stand-in ${HOME_DESIGNS.find((d) => d.id === designId)?.name ?? designId} (no verified architectural model for type ${u.recordedType})`
                            : ` → ${HOME_DESIGNS.find((d) => d.id === designId)?.name ?? designId}`}
                          {' · '}fid {u.ogcFid}
                        </li>
                      );
                    })}
                  </ul>
                </details>
              )}
            </div>
          )}

          {mode === 'designer' && (
            <div data-testid="plans-designer">
              {!elements.length ? (
                <div data-testid="plans-choose-parcel" className="space-y-3">
                  <p>
                    {state.designId
                      ? <>Select a parcel for <strong>{HOME_DESIGNS.find(d => d.id === state.designId)?.name ?? state.designId}</strong>. The design and library filters stay selected.</>
                      : <>Select a parcel to open the project designer. Library filters stay selected.</>}
                  </p>
                  <ParcelSearchBox
                    idPrefix="plans-lot"
                    autoFocus
                    onPick={(hit) => {
                      if (state.designId) {
                        try { sessionStorage.setItem(PLANS_RESUME_DESIGN_KEY, state.designId); } catch { /* ignore */ }
                      }
                      openBuildablePlans({
                        mode: 'designer',
                        parcelId: String(hit.ogcFid),
                        designId: state.designId,
                        projectId: projectPlansFor(String(hit.ogcFid))?.project.projectId ?? null,
                      });
                      openParcel(hit, true);
                      onClose?.();
                    }}
                  />
                  <p className="text-xs text-gray-600">
                    After the parcel opens, generate or load lots, then open the lot designer to check fit for this design.
                    Exact drawing resume is not supported from this picker.
                  </p>
                  <button
                    type="button"
                    className="home-link"
                    onClick={() => {
                      const next = { ...state, mode: 'library' as const };
                      setState(next);
                      pushBuildablePlansState(next);
                    }}
                  >
                    Back to library
                  </button>
                </div>
              ) : (
                <>
                  {counts && (
                    <p data-testid="plans-match-placement">{matchPlacementSummary(counts)}</p>
                  )}
                  <p data-testid="plans-designer-context" className="home-fit-hint">
                    Lot context: {counts?.rows.length ?? 0} lots on this sheet
                    {state.designId
                      ? <> · selected design <strong>{HOME_DESIGNS.find(d => d.id === state.designId)?.name ?? state.designId}</strong></>
                      : null}
                    {libraryRows.length ? <> · {libraryRows.length} library designs match current filters</> : null}.
                    Verified, concept study, recorded reference, and stock listings stay separate in the lot designer.
                  </p>
                  <p>
                    Select a lot or a group to review compatible designs. No placements change until you apply a checked design in the lot designer.
                    {lanesContext && <> Recorded Lanes placements remain illustrative until SP {LANES_GOVERNING.sp} loads.</>}
                  </p>
                  <button
                    type="button"
                    className="home-primary"
                    data-testid="plans-open-lot-designer"
                    onClick={() => onOpenLotDesigner?.({ lotKey: state.lotKey, designId: state.designId })}
                  >
                    Open lot designer…
                  </button>
                  {counts && counts.rows.length > 0 && (
                    <>
                      <div className="home-options" role="group" aria-label="Neighborhood lot filters">
                        <label>Find lots or designs <input type="search" value={lotQuery} onChange={e => setLotQuery(e.target.value)} /></label>
                        <label>Placement <select value={placementFilter} onChange={e => setPlacementFilter(e.target.value)}>
                          <option value="all">All placements</option>
                          {Object.entries(PLACEMENT_LABEL).filter(([id]) => id !== 'preview').map(([id, label]) =>
                            <option key={id} value={id}>{label}</option>)}
                        </select></label>
                        <button type="button" disabled={!visibleLots.length} onClick={() => setPickedHouses(old =>
                          [...new Set([...old, ...visibleLots.map(r => r.houseId)])])}>Select all {visibleLots.length} shown</button>
                        <button type="button" disabled={!selectedLots.length} onClick={() => setPickedHouses([])}>Clear selection</button>
                        <button type="button" className="home-primary" disabled={!editableLots.length || !onOpenLotDesigner}
                          onClick={() => onOpenLotDesigner?.({ lotKey: editableLots[0]?.lotKey ?? null, houseIds: editableLots.map(r => r.houseId) })}>
                          Check compatible designs for {editableLots.length} selected
                        </button>
                      </div>
                      <p role="status">{visibleLots.length} of {counts.rows.length} lots shown · {selectedLots.length} selected{selectedLots.length !== editableLots.length ? ` · ${selectedLots.length - editableLots.length} locked and excluded from edits` : ''}</p>
                      {onCommitMixedHomes && <NeighborhoodMixEditor key={parcelId ?? 'none'} rows={counts.rows} elements={elements}
                        selectedHouseIds={pickedHouses} siteBoundary={siteBoundary} maxHeightFt={maxHeightFt}
                        governingRulesLoaded={governingRulesLoaded} onCommit={onCommitMixedHomes} />}
                      <table data-testid="plans-lot-list" style={{ width: '100%', fontSize: 14, textAlign: 'left' }}>
                        <thead><tr><th scope="col">Select</th><th scope="col">Lot</th><th scope="col">Placement</th><th scope="col">Design or match</th></tr></thead>
                        <tbody>
                          {visibleLots.map(r => (
                            <tr key={r.houseId}>
                              <td><input type="checkbox" aria-label={`Select ${r.lotLabel}`} checked={pickedHouses.includes(r.houseId)}
                                onChange={e => setPickedHouses(old => e.target.checked ? [...old, r.houseId] : old.filter(id => id !== r.houseId))} /></td>
                              <th scope="row"><button type="button" className="home-link"
                                onClick={() => onOpenLotDesigner?.({ lotKey: r.houseId, designId: r.selectedDesignId })}>{r.lotLabel}</button></th>
                              <td>{PLACEMENT_LABEL[r.placement]}</td>
                              <td>{r.selectedDesignName ?? (r.matchPlan ? `Reference match ${r.matchPlan}` : '—')}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </>
                  )}
                </>
              )}
            </div>
          )}

          {mode === 'review' && (
            <div data-testid="plans-review">
              <p>
                Review catalogue matches and compare existing assignments. A match is a reference until its design and lot fit have both been checked.
              </p>
              {counts && <p data-testid="plans-review-counts">{matchPlacementSummary(counts)}</p>}
              {onPreviewHomes && (
                <p>
                  <button type="button" className="home-primary" onClick={onPreviewHomes}>Preview compatible homes in 3D</button>
                  {' '}Shows models that fit drawn geometry on unassigned lots. Nothing is assigned or saved.
                </p>
              )}
              {!proposals.length ? (
                <p data-testid="plans-review-empty">
                  {elements.length
                    ? 'No unmatched lots to propose — every lot already has a selected placement, or no match/seed is available.'
                    : 'Open a scheme with lots to build a proposal.'}
                </p>
              ) : (
                <table data-testid="plans-batch-proposal" style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse' }}>
                  <thead>
                    <tr>
                      <th align="left">Lot</th>
                      <th align="left">Proposed</th>
                      <th align="left">Source</th>
                      <th align="left">Note</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {proposals.map(p => {
                      const retired = isRetiredHomeDesign(p.proposedDesignId);
                      const authored = !retired && HOME_DESIGNS.some(d => d.id === p.proposedDesignId);
                      const stock = authored || retired ? null : housingDesignById(p.proposedDesignId);
                      return (
                        <tr key={p.houseId} data-lot={p.lotKey}>
                          <td>{p.lotLabel}</td>
                          <td>{p.proposedLabel}</td>
                          <td>{p.source}</td>
                          <td>{authored ? catalogEvidenceFor(p.proposedDesignId).label : stock ? 'Publisher listing reference' : retired ? 'Retired concept' : 'No linked plan model'}</td>
                          <td>{onOpenLotDesigner && (
                            <button type="button" className="home-link"
                              onClick={() => onOpenLotDesigner({ lotKey: p.houseId, designId: authored ? p.proposedDesignId : stock?.id ?? null })}>
                              {authored || stock ? 'Review design on lot…' : 'Find a different design…'}
                            </button>
                          )}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
              {(() => {
                const house = elements.find((e) => e.properties?.house);
                if (!house) return null;
                const id = typeof house.properties?.housingDesignId === 'string' ? house.properties.housingDesignId : null;
                return (
                  <p className="home-exterior-note" style={{ marginTop: 12 }} data-testid="plans-review-sample">
                    Sample lot placement: {PLACEMENT_LABEL[placementStateFromHouse(house.properties)]}
                    {id ? ` · ${authoredMaturityLabel(id)}` : ''}
                  </p>
                );
              })()}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
