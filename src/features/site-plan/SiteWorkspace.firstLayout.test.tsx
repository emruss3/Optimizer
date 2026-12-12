/**
 * The first apartment layout is a placeholder until the engine finishes comparing it (live audit 12-10, 5525 Mt View Rd
 * and 2700 Charlotte Ave): labelled, not priced, not exported; replaced when another layout wins; the cause and a retry
 * when the comparison fails; the working bar up for the whole request, the queued wait included, and the outcome stated.
 *
 * The harness is the one in SiteWorkspace.test.tsx, with the long-running engine path and the pricing calls as spies.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import type { PlannerContextResponse, PrecedentPriors } from './api/plannerContext';
import type { MfCandidate, MfPlanResponse } from './api/generateMfPlan';
import type { SavedSitePlan, SaveSitePlanInput } from '../../lib/sitePlanStorage';
import podium from './render3d/__fixtures__/21st-ave-n-553602-podium.json';
import type PlannerShell from '../../components/EnterpriseSitePlannerShell';
import { resetEngineGate } from './api/engineGate';

// ── controllable async seams ────────────────────────────────────────────────

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>(r => { resolve = r; });
  return { promise, resolve };
}

const moneyMock = vi.fn(async (..._a: unknown[]) => null);
const pricingMock = vi.fn(async (..._a: unknown[]) => ({ available: false, reason: 'not in this test' }));
type Long = { data: Record<string, unknown> | null; error: { code?: string | null; message: string } | null };
const longMock = vi.fn<(fn: string, args: Record<string, unknown>) => Promise<Long>>();
// the queued wait is the real one (engineGate.ts): the test holds the pause between two asks
const queuePause = { wait: null as null | (() => Promise<void>) };
vi.mock('./api/engineLong', async importOriginal => {
  const { whileEngineBusy } = await import('./api/engineGate');
  return {
    ...(await importOriginal<typeof import('./api/engineLong')>()),
    engineLong: (fn: string, args: Record<string, unknown>) =>
      whileEngineBusy(() => longMock(fn, args), { sleep: () => (queuePause.wait ? queuePause.wait() : Promise.resolve()) }),
  };
});
vi.mock('./api/planFinancials', async importOriginal => ({
  ...(await importOriginal<typeof import('./api/planFinancials')>()),
  fetchPlanFinancials: (...a: unknown[]) => pricingMock(...a),
}));
const compileMock = vi.fn<(fid: number, use: string) => Promise<PlannerContextResponse | null>>();
const permittedUsesMock = vi.fn(async () => ['multi_family', 'single_family']);
const genV2Mock = vi.fn<(fid: number, ctxId: string, opts?: Record<string, unknown>) => Promise<MfPlanResponse | null>>();
const genLegacyMock = vi.fn(async (): Promise<MfPlanResponse | null> => null);
const genSfMock = vi.fn(async (): Promise<null> => null);
const listCandidatesMock = vi.fn(async (): Promise<MfCandidate[]> => []);
const optimizeSiteMock = vi.fn(async () => ({
  bestElements: [],
  bestMetrics: null,
  bestViolations: [],
  bestBuildings: [
    { id: 'b1', anchor: { x: 1000010, y: 4300010 }, widthM: 50, depthM: 18.3, rotationRad: 0, floors: 2 },
  ],
  finalScore: 0.7,
  top3Alternatives: [],
}));

vi.mock('./api/plannerContext', async importOriginal => ({
  ...(await importOriginal<typeof import('./api/plannerContext')>()),
  compilePlannerContext: (fid: number, use: string) => compileMock(fid, use),
}));
vi.mock('./api/designContext', async importOriginal => ({
  ...(await importOriginal<typeof import('./api/designContext')>()),
  fetchPermittedUses: () => permittedUsesMock(),
}));
const readArchiveMock = vi.fn(async (_fid: number, _candidate: MfCandidate): Promise<MfPlanResponse | null> => null);
vi.mock('./api/generateMfPlan', async importOriginal => ({
  ...(await importOriginal<typeof import('./api/generateMfPlan')>()),
  generateMfSitePlanV2: (fid: number, ctxId: string, opts?: Record<string, unknown>) => genV2Mock(fid, ctxId, opts),
  generateMfSitePlan: () => genLegacyMock(),
  readMfCandidateArchive: (fid: number, candidate: MfCandidate) => readArchiveMock(fid, candidate),
  listMfCandidates: () => listCandidatesMock(),
  fetchMfMoney: (...a: unknown[]) => moneyMock(...a),
  enrichCandidatesWithMoney: async (_fid: number, cands: MfCandidate[]) => cands,
}));
vi.mock('./api/generateSfPlan', async importOriginal => ({
  ...(await importOriginal<typeof import('./api/generateSfPlan')>()),
  generateSfSitePlan: () => genSfMock(),
}));
const sfV1PlanMock = vi.fn(async (): Promise<Record<string, unknown> | null> => null);
const sfV1CandMock = vi.fn(async (_fid?: number, _opt?: Record<string, unknown>): Promise<{ data: Record<string, unknown> | null; error: string | null }> => ({ data: null, error: 'not in this test' }));
const sfV1SiteMock = vi.fn(async (_fid?: number, _flood?: string | null): Promise<Record<string, unknown> | null> => null);
// The plan-pattern layer is a network call; with a local stand-in running it
// answers for the real parcel 669046 (RM40), whose zoning would outrank the
// test parcel's. No pattern here: the parcel's own zoning decides the route.
// the geometry gate: real unless a test makes it refuse (audit 664146b: a refused answer must not be reported on the sheet)
const gateRefuses = { on: false };
vi.mock('../../engine/validatePlan', async importOriginal => {
  const real = await importOriginal<typeof import('../../engine/validatePlan')>();
  return {
    ...real,
    validatePlanElements: (els: Parameters<typeof real.validatePlanElements>[0]) =>
      gateRefuses.on && els.some(e => String(e.id).startsWith('sfv1-lot-'))
        ? { ok: false, reason: 'a lot overlaps the street (test)', overlaps: [] }
        : real.validatePlanElements(els),
  };
});
vi.mock('./api/planPattern', async importOriginal => ({
  ...(await importOriginal<typeof import('./api/planPattern')>()),
  fetchPlanPattern: async () => null,
}));
vi.mock('./api/sfV1Plan', async importOriginal => ({
  ...(await importOriginal<typeof import('./api/sfV1Plan')>()),
  fetchSfV1Plan: (fid: number, opt: Record<string, unknown>) => (sfV1PlanMock as unknown as (f: number, o: Record<string, unknown>) => Promise<unknown>)(fid, opt),
  fetchSfV1Site: (fid: number, flood: string | null) => sfV1SiteMock(fid, flood),
  fetchSfV1Candidates: (fid: number, opt: Record<string, unknown>) => sfV1CandMock(fid, opt),
}));
const thV3Mock = vi.fn(async (): Promise<{ data: Record<string, unknown> | null; error: string | null }> => ({ data: null, error: 'not in this test' }));
vi.mock('./api/thV3Plan', async importOriginal => ({
  ...(await importOriginal<typeof import('./api/thV3Plan')>()),
  fetchThV3Plan: () => thV3Mock(),
}));
vi.mock('./api/plannerFeedback', () => ({
  recordPlannerFeedback: vi.fn(async () => undefined),
}));
vi.mock('../../workers/workerManager', () => ({
  workerManager: {
    optimizeSite: (...args: unknown[]) => optimizeSiteMock(...(args as [])),
    initSite: vi.fn(async () => ({ elements: [], metrics: null, violations: [], buildings: [] })),
    updateBuilding: vi.fn(async () => ({ elements: [], metrics: null, violations: [], buildings: [] })),
    setBuildings: vi.fn(async () => ({ elements: [], metrics: null, violations: [], buildings: [] })),
  },
}));

// EPSG:3857 rectangle (magnitudes > 1000 so the workspace treats it as meters)
const RECT_3857 = {
  type: 'Polygon' as const,
  coordinates: [[
    [1000000, 4300000], [1000207, 4300000], [1000207, 4300133], [1000000, 4300133], [1000000, 4300000],
  ]],
};

vi.mock('./api/useBuildableEnvelope', () => ({
  useBuildableEnvelope: () => ({
    status: 'ready',
    envelope: RECT_3857,
    rpcMetrics: null,
    edgeClassifications: undefined,
    error: null,
  }),
}));
vi.mock('./state/useSitePlanState', async () => {
  const { useState } = await import('react');
  return {
    useSitePlanState: () => {
      const [config, setConfig] = useState({
        zoning: { maxFar: 2, maxHeightFt: 60, frontSetbackFt: 20, sideSetbackFt: 5, rearSetbackFt: 20, maxCoveragePct: 60 },
        designParameters: {
          buildingTypology: 'bar', targetFAR: 1.5, targetCoveragePct: 50,
          parking: { targetRatio: 1.5, stallWidthFt: 9, stallDepthFt: 18, aisleWidthFt: 24, adaPct: 2, evPct: 0 },
        },
      });
      const [output, setOutput] = useState<{ elements: unknown[]; metrics: unknown }>({ elements: [], metrics: null });
      return {
        config,
        updateConfig: (patch: Record<string, unknown>) => setConfig(c => ({ ...c, ...patch }) as never),
        elements: output.elements,
        metrics: output.metrics,
        setPlanOutput: (elements: unknown[], metrics: unknown) => setOutput({ elements, metrics }),
        alternatives: [],
        solveScores: [],
        selectedSolveIndex: 0,
        selectedSolve: null,
        selectSolve: () => undefined,
        applyAlternatives: () => undefined,
        normalizedGeometry: null,
        isValidParcel: true,
      };
    },
  };
});

// Presentational leaves that would otherwise need canvases/maps/3D
let shell: React.ComponentProps<typeof PlannerShell>;
vi.mock('../../components/EnterpriseSitePlannerShell', () => ({
  default: (props: typeof shell) => {
    shell = props;
    return <div data-testid="planner-shell" />;
  },
}));
vi.mock('../../components/ErrorBoundary', async importOriginal => ({
  ...await importOriginal<typeof import('../../components/ErrorBoundary')>(),
  ErrorBoundary: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
const stackError = vi.hoisted(() => ({ current: null as Error | null }));
vi.mock('./render3d/BuildingStackView', () => ({
  default: () => { if (stackError.current) throw stackError.current; return <div data-testid="test-stack-open" />; },
}));
vi.mock('./ui/Massing3D', () => ({ default: () => null }));
// the KPI bar itself needs no canvas, but its figures are not under test here: it shows only the failing checks it was handed
vi.mock('./ui/KpiStrip', async importOriginal => ({
  ...await importOriginal<typeof import('./ui/KpiStrip')>(),
  default: (props: { checks?: { failed: Array<{ id: string }> } | null }) =>
    props.checks ? <div data-testid="test-kpi-failing">{props.checks.failed.map(c => c.id).join(',')}</div> : null,
}));
const savedPlansFixture = { plans: [] as SavedSitePlan[], save: vi.fn<(plan: SaveSitePlanInput) => Promise<SavedSitePlan | null>>(async () => null) };
vi.mock('./ui/ParametersPanel', () => ({
  default: (props: { onGenerate: (n: number) => void; onSavePlan: (name: string) => void; onLoadPlan: (plan: SavedSitePlan) => void }) => (
    <>
      <button onClick={() => props.onGenerate(0)}>Run generate</button>
      {savedPlansFixture.plans.map(plan => <button key={plan.id} type="button" onClick={() => props.onLoadPlan(plan)}>Open {plan.name}</button>)}
      {savedPlansFixture.plans.length > 0 && <button type="button" onClick={() => props.onSavePlan('copy')}>Save a copy</button>}
    </>
  ),
}));
vi.mock('./ui/ResultsPanel', () => ({
  default: (props: { violations?: Array<{ code: string }> }) => (
    <div data-testid="violations">{(props.violations ?? []).map(v => v.code).join(',')}</div>
  ),
}));
vi.mock('../../hooks/useSitePlans', () => ({
  useSitePlans: () => ({
    plans: savedPlansFixture.plans, isLoading: false, error: null,
    save: savedPlansFixture.save, remove: vi.fn(), setFavorite: vi.fn(),
  }),
}));

import SiteWorkspace from './SiteWorkspace';

// ── fixtures ────────────────────────────────────────────────────────────────

const PARCEL = {
  ogc_fid: 669046,
  id: '669046',
  geometry: RECT_3857,
  sqft: 100000,
  parval: 500000,
  address: '123 Test St',
} as never;

const MF_PRIORS: PrecedentPriors = {
  sample_size: 5,
  confidence: 'high',
  selection: {
    mode: 'exact_same_zoning', requested_typology: 'multifamily', match_mode: 'exact',
    same_zoning_required: true, lot_band: '+/-50%', sample_size: 5, confidence: 'high',
  },
  footprint_sqft: { p50: 7536, p75: 9100, p90: 12000 },
  depth_ft: { p50: 99.8 },
  length_ft: { p75: 163.7 },
  stories: { p50: 2, p75: 2 },
  coverage_pct: { p75: 31 },
  building_count: { p50: 6 },
};

const SF_PRIORS: PrecedentPriors = {
  sample_size: 67,
  confidence: 'high',
  selection: {
    mode: 'exact_same_zoning', requested_typology: 'single_family', match_mode: 'exact',
    same_zoning_required: true, lot_band: '+/-50%', sample_size: 67, confidence: 'high',
  },
  footprint_sqft: { p50: 1435 },
  depth_ft: { p50: 31.1 },
  length_ft: { p75: 62.2 },
  stories: { p50: 1, p75: 1 },
};

function ctxResp(use: string, id: string, over: Record<string, unknown> = {}): PlannerContextResponse {
  const typology = use === 'single_family' ? 'single_family' : 'multifamily';
  return {
    context_id: id,
    context_version: 'planner_context_v2',
    context_hash: `hash-${id}`,
    created_at: 'now',
    generation_allowed: true,
    context: {
      schema_version: 'planner_context_v2',
      parcel_ogc_fid: 669046,
      selected_use: use,
      typology,
      generation_allowed: true,
      flags: [],
      legal: { permitted_as_of_right: true, zoning_base: 'RM40', confidence: 'high', max_far: { value: 1, source: 'ordinance' } },
      market: {},
      parking_strategy: 'surface',
      objective_profile: { profile: 'balanced', weights: {} },
      provenance: {},
    },
    solver_brief: {
      schema_version: 'planner_context_v2',
      parcel_ogc_fid: 669046,
      selected_use: use,
      typology,
      generation_allowed: true,
      flags: [],
      geometry: { front_edge_is_placeholder: true, access_method: 'road_proximity' },
      hard_constraints: {
        front_setback_ft: 20, side_setback_ft: 5, rear_setback_ft: 20,
        max_far: 1, max_height_ft: 45, max_density_du_acre: 40,
        max_coverage_pct: 60, min_open_space_pct: null, developable: true,
      },
      parking: {
        strategy: 'surface', ratio: 1.5, basis: 'per_unit',
        stall_width_ft: 9, stall_depth_ft: 18, aisle_width_ft: 24, permitted_angles_deg: [0, 60, 90],
      },
      precedent_priors: typology === 'multifamily' ? MF_PRIORS : SF_PRIORS,
      program_prior: { average_unit_sqft: { value: 950, source: 'bridge', confidence: 'low' } },
      program_prior_version: 'existing_engine_bridge_v0_1',
      objective_profile: { profile: 'balanced', weights: { financial_return: 0.2, precedent_fit: 0.3 } },
    },
    ...over,
  } as unknown as PlannerContextResponse;
}

const square4326 = (lon: number, lat: number, d = 0.0005) => ({
  type: 'Polygon',
  coordinates: [[[lon, lat], [lon + d, lat], [lon + d, lat + d], [lon, lat + d], [lon, lat]]],
});

function serverResp(contextId: string): MfPlanResponse {
  return {
    parcel_ogc_fid: 669046,
    typology: 'multifamily',
    seed: 1,
    plan_basis: '2 garden bars · 2 floors',
    persisted: true,
    candidate_id: 'cand-generated',
    context_id: contextId,
    context_version: 'planner_context_v2',
    context_hash: `hash-${contextId}`,
    generator_version: 'mf_context_v2_regrid_typology_v1',
    score_version: 'context_score_v2',
    program_prior_version: 'existing_engine_bridge_v0_1',
    score_total: 0.83,
    score_components: { precedent_fit: 0.834 },
    buildings: [{ i: 1, footprint_sqft: 9600, floors: 2, geom: square4326(-86.81, 36.14) }],
    metrics: {
      bars: 2, floors: 2, footprint_sqft: 19215, gfa_sqft: 38430,
      units_est: 40, stalls: 60, stalls_required: 60,
      far: 0.5, coverage_pct: 20, parcel_sqft: 100000, open_space_pct: 60,
    },
    flags: [],
  } as MfPlanResponse;
}

beforeEach(() => {
  // these tests drive the planner itself: open the project on the Site Planner tab, as its deep link does
  window.history.replaceState({}, '', '/?projectTab=planner');
  // the workspace opens on the drawing alone; these tests read the inspector and the schedule, so they open both
  localStorage.setItem('pp.inspector', 'open');
  localStorage.setItem('pp.dock', 'open');
  vi.clearAllMocks();
  stackError.current = null;
  savedPlansFixture.plans = [];
  savedPlansFixture.save.mockReset().mockResolvedValue(null);
  permittedUsesMock.mockResolvedValue(['multi_family', 'single_family']);
  genV2Mock.mockImplementation(async (_fid, ctxId) => serverResp(ctxId));
  genLegacyMock.mockResolvedValue(null);
  genSfMock.mockResolvedValue(null);
  listCandidatesMock.mockResolvedValue([]);
  sfV1PlanMock.mockResolvedValue(null);
  sfV1CandMock.mockResolvedValue({ data: null, error: 'not in this test' });
  sfV1SiteMock.mockResolvedValue(null);
  thV3Mock.mockResolvedValue({ data: null, error: 'not in this test' });
  compileMock.mockImplementation(async () => ctxResp('multi_family', 'ctx-mf'));
  moneyMock.mockClear();
  pricingMock.mockClear();
  longMock.mockReset();
  queuePause.wait = null;
  resetEngineGate();
});

// ── proofs ──────────────────────────────────────────────────────────────────

const ENGINE_KEPT: Long = { data: { ai_pick: { picked: 'engine', n_model_designs: 3 } }, error: null };
const MODEL_WON: Long = { data: { ai_pick: { picked: 'model', model_version: 'm1', engine: { units: 40, n_fail: 2 }, winner: { units: 52, n_fail: 0 } } }, error: null };
/** the redraw after another layout won: the server returns the saved pick */
const pickedResp = (ctxId: string): MfPlanResponse => ({
  ...serverResp(ctxId), candidate_id: 'cand-picked', plan_basis: '3 garden bars · 3 floors',
  metrics: { ...serverResp(ctxId).metrics, units_est: 52, gfa_sqft: 49400 },
  ai_pick: MODEL_WON.data!.ai_pick,
} as MfPlanResponse);
const settle = (ms = 80) => act(async () => { await new Promise(r => setTimeout(r, ms)); });
const bar = () => screen.queryByTestId('engine-working');
const exportButton = () => screen.getByTestId('export-menu') as HTMLButtonElement;

describe('SiteWorkspace: the first apartment layout is a placeholder until the engine finishes comparing it (live audit 12-10)', () => {
  it.each(['draw', 'failed draw', 'kept', 'replaced', 'tabs'])('stops apartment follow-up calls on close and keeps them on tab changes (%s)', async stage => {
    const draw = deferred<MfPlanResponse | null>();
    const comparison = deferred<Long>();
    const closeDuringDraw = stage === 'draw' || stage === 'failed draw';
    genV2Mock.mockReturnValueOnce(stage === 'failed draw'
      ? draw.promise.then(() => { throw new Error('drawing failed after close'); })
      : draw.promise);
    longMock.mockReturnValueOnce(comparison.promise);
    const view = render(<React.StrictMode><SiteWorkspace parcel={PARCEL} /></React.StrictMode>);
    await waitFor(() => expect(genV2Mock).toHaveBeenCalledTimes(1));
    if (closeDuringDraw) {
      view.unmount();
      await act(async () => draw.resolve(serverResp('ctx-mf')));
      expect(longMock).not.toHaveBeenCalled();
      expect(sfV1CandMock).not.toHaveBeenCalled();
      return;
    }
    await act(async () => draw.resolve(serverResp('ctx-mf')));
    await screen.findByTestId('first-layout-notice');
    if (stage === 'tabs') {
      fireEvent.click(screen.getByTestId('project-tab-compliance'));
      fireEvent.click(screen.getByTestId('project-tab-planner'));
    } else view.unmount();
    await act(async () => comparison.resolve(stage === 'replaced' ? MODEL_WON : ENGINE_KEPT));
    expect(genV2Mock).toHaveBeenCalledTimes(1);
    expect(moneyMock).toHaveBeenCalledTimes(stage === 'tabs' ? 1 : 0);
  });

  it('a slow engine answer replaces the placeholder: labelled, unpriced and not exportable until then, with the bar up throughout', async () => {
    const plan = deferred<MfPlanResponse | null>();
    const compare = deferred<Long>();
    genV2Mock.mockImplementationOnce(() => plan.promise);
    genV2Mock.mockImplementation(async (_fid, ctxId) => pickedResp(ctxId));
    longMock.mockImplementation(() => compare.promise);

    render(<SiteWorkspace parcel={PARCEL} />);
    // the plan itself is slow (the long-running path inside the plan call): the bar is up, nothing is on the sheet
    await waitFor(() => expect(bar()?.getAttribute('data-kind')).toBe('drawing'));
    expect(screen.queryByTestId('first-layout-notice')).toBeNull();
    await act(async () => plan.resolve(serverResp('ctx-mf')));

    // the first layout is on the sheet; its comparison is still running on the long path
    const notice = await screen.findByTestId('first-layout-notice');
    expect(notice.getAttribute('data-state')).toBe('pending');
    expect(notice.textContent).toMatch(/First layout, not the final plan.*not priced and cannot be exported/);
    expect(screen.getByTestId('planner-headline-first-layout')).toBeTruthy();
    expect(longMock).toHaveBeenCalledWith('fn_mf_ai_design', { p_ogc_fid: 669046, p_context_id: 'ctx-mf' });
    expect(bar()?.getAttribute('data-kind')).toBe('checking');
    await settle(1100); // past the pricing debounce: a completed design would have been priced by now
    expect(bar()?.getAttribute('data-kind')).toBe('checking');
    expect(pricingMock).not.toHaveBeenCalled();
    expect(moneyMock).not.toHaveBeenCalled();
    expect(exportButton().disabled).toBe(true);
    expect(exportButton().title).toMatch(/first layout/);

    // the answer: the design model's layout wins and takes the sheet
    await act(async () => compare.resolve(MODEL_WON));
    const outcome = await screen.findByTestId('first-layout-outcome');
    expect(outcome.getAttribute('data-state')).toBe('replaced');
    expect(outcome.textContent).toMatch(/design model's layout: 52 homes instead of 40\. It replaced the first layout/);
    expect(screen.queryByTestId('first-layout-notice')).toBeNull();
    expect(screen.queryByTestId('planner-headline-first-layout')).toBeNull();
    expect(genV2Mock).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(bar()).toBeNull());
    await waitFor(() => expect(pricingMock).toHaveBeenCalled());
    expect(moneyMock).toHaveBeenCalledWith(669046, 49400, 52);
    expect(exportButton().disabled).toBe(false);
    fireEvent.click(screen.getByTestId('first-layout-outcome-dismiss'));
    expect(screen.queryByTestId('first-layout-outcome')).toBeNull();
  });

  it('when the first layout stays, the sheet says the plan is unchanged and only then prices it', async () => {
    const compare = deferred<Long>();
    longMock.mockImplementation(() => compare.promise);
    render(<SiteWorkspace parcel={PARCEL} />);
    await screen.findByTestId('first-layout-notice');
    await settle(1100);
    expect(pricingMock).not.toHaveBeenCalled();

    await act(async () => compare.resolve(ENGINE_KEPT));
    const outcome = await screen.findByTestId('first-layout-outcome');
    expect(outcome.getAttribute('data-state')).toBe('kept');
    expect(outcome.textContent).toMatch(/compared this layout with 3 other layouts and kept it\. The plan is unchanged/);
    expect(bar()).toBeNull();
    await waitFor(() => expect(pricingMock).toHaveBeenCalled());
    expect(moneyMock).toHaveBeenCalledWith(669046, 38430, 40);
    expect(genV2Mock).toHaveBeenCalledTimes(1);
    expect(exportButton().disabled).toBe(false);
  });

  // LIVE-1, last part: 5525 Mt View Rd kept a layout with 44 stalls and no drive to the street, and priced it at $9.50M
  it('a kept layout with no drive to the street is priced, fails its access check on every tab, and is flagged on Financials', async () => {
    // a parcel whose street edge is known, a 44-stall bay and a drive that ends inside the parcel, 130 ft from the nearest line
    compileMock.mockImplementation(async () => {
      const ctx = ctxResp('multi_family', 'ctx-mf');
      (ctx.solver_brief.geometry as { front_edge_is_placeholder: boolean }).front_edge_is_placeholder = false;
      return ctx;
    });
    const lonLat = (x: number, y: number) => [(x / 6378137) * 180 / Math.PI, (2 * Math.atan(Math.exp(y / 6378137)) - Math.PI / 2) * 180 / Math.PI];
    const rect4326 = (x1: number, y1: number, x2: number, y2: number) => ({
      type: 'Polygon', coordinates: [[lonLat(x1, y1), lonLat(x2, y1), lonLat(x2, y2), lonLat(x1, y2), lonLat(x1, y1)]],
    });
    const noDrive = (ctxId: string): MfPlanResponse => ({
      ...serverResp(ctxId),
      buildings: [{ i: 1, footprint_sqft: 9600, floors: 2, geom: rect4326(1000020, 4300090, 1000070, 4300110) }],
      parking: [{ stalls: 44, geom: rect4326(1000090, 4300050, 1000150, 4300068) }],
      drives: [{ geom: rect4326(1000090, 4300040, 1000150, 4300048) }],
    } as MfPlanResponse);
    genV2Mock.mockImplementation(async (_fid, ctxId) => noDrive(ctxId));
    longMock.mockResolvedValue(ENGINE_KEPT);

    render(<SiteWorkspace parcel={PARCEL} />);
    expect((await screen.findByTestId('first-layout-outcome')).getAttribute('data-state')).toBe('kept');
    // the plan is kept and priced as drawn: nothing is blocked and no home is dropped
    await waitFor(() => expect(pricingMock).toHaveBeenCalled());
    expect(moneyMock).toHaveBeenCalledWith(669046, 38430, 40);
    expect(exportButton().disabled).toBe(false);

    // the KPI bar is handed the failing checks
    await waitFor(() => expect(screen.getByTestId('test-kpi-failing').textContent).toBe('access.street,parking.reachable'));
    // the Checks tab of the planner lists them
    fireEvent.click(screen.getByTestId('dock-tab-flags'));
    const failing = () => screen.getAllByTestId('plan-check').filter(n => n.getAttribute('data-status') === 'fail').map(n => n.getAttribute('data-check'));
    expect(failing()).toEqual(['access.street', 'parking.reachable']);
    expect(screen.getByTestId('plan-checks-count').textContent).toMatch(/^2 of \d+ checks fail$/);
    expect(screen.getAllByTestId('plan-check')[0]!.textContent).toMatch(/Street access.*the drive stops \d+ ft short of the street/);
    // the Financial impact card beside the plan is flagged
    const card = screen.getByTestId('financial-impact');
    expect(card.querySelector('[data-testid="access-fail-banner"]')?.textContent).toMatch(/This plan fails its access check\. Street access: the drive stops \d+ ft short of the street \(a drawn drive to the street\)\. The costs and returns price the plan as drawn/);
    // the planner's own Financials panel
    fireEvent.click(screen.getByTestId('dock-tab-financials'));
    expect(screen.getByTestId('dock').querySelector('[data-testid="access-fail-banner"]')).not.toBeNull();

    // the Financials tab of the project: the flag stands over the pro forma
    fireEvent.click(screen.getByTestId('project-tab-financials'));
    // (the planner stays mounted behind the tab, so its two compact flags are still in the document)
    const flag = await waitFor(() => {
      const full = screen.getAllByTestId('access-fail-banner').filter(n => n.getAttribute('data-size') === 'full');
      expect(full).toHaveLength(1);
      return full[0]!;
    });
    expect(flag.getAttribute('role')).toBe('alert');
    expect(flag.getAttribute('data-check')).toBe('access.street');
    expect(flag.textContent).toMatch(/This plan fails its access check\. Street access: the drive stops \d+ ft short of the street/);
    // and its button opens Code Compliance, which lists the same two failures
    fireEvent.click(flag.querySelector<HTMLButtonElement>('[data-testid="access-fail-view"]')!);
    await waitFor(() => expect(screen.getByTestId('project-tab-compliance').getAttribute('aria-selected')).toBe('true'));
    const page = document.getElementById('project-page-compliance')!;
    expect([...page.querySelectorAll('[data-testid="plan-check"][data-status="fail"]')].map(n => n.getAttribute('data-check'))).toEqual(['access.street', 'parking.reachable']);
    expect(screen.getAllByTestId('access-fail-banner').filter(n => n.getAttribute('data-size') === 'full')).toHaveLength(0);
  });

  it('a kept layout that fails no access check carries no flag on Financials', async () => {
    longMock.mockResolvedValue(ENGINE_KEPT);
    render(<SiteWorkspace parcel={PARCEL} />);
    expect((await screen.findByTestId('first-layout-outcome')).getAttribute('data-state')).toBe('kept');
    await waitFor(() => expect(pricingMock).toHaveBeenCalled());
    expect(screen.queryByTestId('access-fail-banner')).toBeNull();
    fireEvent.click(screen.getByTestId('project-tab-financials'));
    await settle(50);
    expect(screen.queryByTestId('access-fail-banner')).toBeNull();
  });

  it('a queued comparison keeps the bar up for the whole wait, prices nothing, and reports the outcome when it ends', async () => {
    const pause = deferred<void>();
    queuePause.wait = () => pause.promise;
    longMock.mockResolvedValueOnce({ data: { engine_gate: 'busy', retry_after_s: 4 }, error: null });
    longMock.mockResolvedValue(ENGINE_KEPT);

    render(<SiteWorkspace parcel={PARCEL} />);
    await screen.findByTestId('first-layout-notice');
    await waitFor(() => expect(bar()?.getAttribute('data-kind')).toBe('queued'));
    expect(bar()?.textContent).toMatch(/Queued.*first layout.*not priced/);
    await settle(1100);
    expect(bar()?.getAttribute('data-kind')).toBe('queued');
    expect(screen.getByTestId('first-layout-notice').getAttribute('data-state')).toBe('pending');
    expect(pricingMock).not.toHaveBeenCalled();
    expect(moneyMock).not.toHaveBeenCalled();
    expect(exportButton().disabled).toBe(true);

    await act(async () => pause.resolve());
    expect((await screen.findByTestId('first-layout-outcome')).textContent).toMatch(/The plan is unchanged/);
    expect(bar()).toBeNull();
    expect(longMock).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(pricingMock).toHaveBeenCalled());
  });

  it('a failed comparison says why, stays unpriced, and Retry runs it again', async () => {
    longMock.mockResolvedValueOnce({ data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } });
    render(<SiteWorkspace parcel={PARCEL} />);
    await waitFor(() => expect(screen.getByTestId('first-layout-notice').getAttribute('data-state')).toBe('failed'));
    const notice = screen.getByTestId('first-layout-notice');
    expect(notice.getAttribute('role')).toBe('alert');
    expect(notice.textContent).toMatch(/did not finish comparing.*took longer than the engine allows/);
    expect(bar()).toBeNull();
    await settle(1100);
    expect(pricingMock).not.toHaveBeenCalled();
    expect(moneyMock).not.toHaveBeenCalled();
    expect(exportButton().disabled).toBe(true);

    const again = deferred<Long>();
    longMock.mockImplementation(() => again.promise);
    fireEvent.click(screen.getByTestId('first-layout-retry'));
    await waitFor(() => expect(screen.getByTestId('first-layout-notice').getAttribute('data-state')).toBe('pending'));
    expect(bar()?.getAttribute('data-kind')).toBe('checking');
    expect(longMock).toHaveBeenCalledTimes(2);
    await act(async () => again.resolve(ENGINE_KEPT));
    expect((await screen.findByTestId('first-layout-outcome')).getAttribute('data-state')).toBe('kept');
    await waitFor(() => expect(pricingMock).toHaveBeenCalled());
  });

  it('after a failed comparison the person can use the first layout; it is priced from then on and says it was not compared', async () => {
    longMock.mockResolvedValue({ data: null, error: { message: 'Edge Function returned a non-2xx status code' } });
    render(<SiteWorkspace parcel={PARCEL} />);
    await waitFor(() => expect(screen.getByTestId('first-layout-notice').getAttribute('data-state')).toBe('failed'));
    expect(screen.getByTestId('first-layout-notice').textContent).toMatch(/did not respond/);
    await settle(1100);
    expect(pricingMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('first-layout-accept'));
    const outcome = await screen.findByTestId('first-layout-outcome');
    expect(outcome.getAttribute('data-state')).toBe('accepted');
    expect(outcome.textContent).toMatch(/You kept the first layout.*did not finish comparing/);
    await waitFor(() => expect(pricingMock).toHaveBeenCalled());
    expect(moneyMock).toHaveBeenCalledWith(669046, 38430, 40);
    expect(exportButton().disabled).toBe(false);
  });

  it('the comparison chose another layout that cannot be drawn: the first layout stays a placeholder and says so', async () => {
    longMock.mockResolvedValue(MODEL_WON);
    // the redraw comes back without the saved pick
    render(<SiteWorkspace parcel={PARCEL} />);
    await waitFor(() => expect(screen.getByTestId('first-layout-notice').getAttribute('data-state')).toBe('failed'));
    expect(screen.getByTestId('first-layout-notice').textContent).toMatch(/chose another layout, but it could not be drawn/);
    await settle(1100);
    expect(pricingMock).not.toHaveBeenCalled();
  });
  it('a saved version opened while the comparison runs is not a placeholder, and the comparison does not draw over it', async () => {
    const compare = deferred<Long>();
    longMock.mockImplementation(() => compare.promise);
    genV2Mock.mockImplementationOnce(async (_fid, ctxId) => serverResp(ctxId));
    genV2Mock.mockImplementation(async (_fid, ctxId) => pickedResp(ctxId));
    const ring = [[1000020, 4300020], [1000070, 4300020], [1000070, 4300040], [1000020, 4300040], [1000020, 4300020]];
    savedPlansFixture.plans = [{
      id: 'saved-1', parcel_id: '669046', name: 'Saved apartments', metrics: null, investment: null, violations: [], config: {},
      elements: [{ id: 'mfgen-bldg-1', type: 'building', name: 'Building A', geometry: { type: 'Polygon', coordinates: [ring] }, properties: { floors: 3 } }],
    } as unknown as SavedSitePlan];
    render(<SiteWorkspace parcel={PARCEL} />);
    await screen.findByTestId('first-layout-notice');

    fireEvent.click(screen.getByRole('button', { name: 'Open Saved apartments' }));
    await waitFor(() => expect(screen.queryByTestId('first-layout-notice')).toBeNull());
    expect(bar()).toBeNull();
    expect(screen.queryByTestId('planner-headline-first-layout')).toBeNull();

    await act(async () => compare.resolve(MODEL_WON));
    await settle(300);
    expect(genV2Mock).toHaveBeenCalledTimes(1);   // the winner is not drawn over the saved version
    expect(screen.queryByTestId('first-layout-notice')).toBeNull();
    expect(screen.queryByTestId('first-layout-outcome')).toBeNull();
  });

  it('another plan asked for while the comparison runs is not thrown away when the comparison picks a winner', async () => {
    const compare = deferred<Long>();
    const second = deferred<MfPlanResponse | null>();
    longMock.mockImplementation(() => compare.promise);
    genV2Mock.mockImplementationOnce(async (_fid, ctxId) => serverResp(ctxId));
    genV2Mock.mockImplementationOnce(() => second.promise);
    render(<SiteWorkspace parcel={PARCEL} />);
    await screen.findByTestId('first-layout-notice');

    fireEvent.click(screen.getByRole('button', { name: 'Run generate' }));
    await waitFor(() => expect(genV2Mock).toHaveBeenCalledTimes(2));
    await act(async () => compare.resolve(MODEL_WON));
    await settle(200);
    expect(genV2Mock).toHaveBeenCalledTimes(2);   // no third request: the redraw would have cancelled the person's own
    // their plan lands and takes the sheet: it is nobody's placeholder
    await act(async () => second.resolve({ ...serverResp('ctx-mf'), candidate_id: 'cand-second' } as MfPlanResponse));
    await waitFor(() => expect(screen.queryByTestId('first-layout-notice')).toBeNull());
    expect(genV2Mock).toHaveBeenCalledTimes(2);
  });
});

describe('SiteWorkspace: a rework-to-fit the engine did not run is said on the sheet (MF-3, MAX-6: 468 Ponder Pl)', () => {
  const skippedResp = (ctxId: string): MfPlanResponse => ({
    ...serverResp(ctxId),
    rework_to_fit: { version: 'rework_to_fit_v2', skipped: 'no time left in this call for a redraw' },
  });

  it('the warning stands above the sheet and in the plan\'s warnings, and the home count is not lowered', async () => {
    genV2Mock.mockImplementation(async (_fid, ctxId) => skippedResp(ctxId));
    longMock.mockResolvedValue(ENGINE_KEPT);
    render(<SiteWorkspace parcel={PARCEL} />);

    const line = await screen.findByTestId('rework-to-fit-warning');
    expect(line.textContent).toBe('Rework to fit did not run. The engine reported "no time left in this call for a redraw", so the buildings were not redrawn to hold all 40 homes and their floors may hold fewer. The count stays at 40 homes.');
    // the Checks tab lists it with the plan's warnings, in the same words
    fireEvent.click(screen.getByTestId('dock-tab-flags'));
    expect(screen.getByText('rework-to-fit').parentElement?.textContent).toBe(`rework-to-fit${line.textContent}`);
    // the plan is priced at the homes the engine planned, not at a fitted count
    await waitFor(() => expect(moneyMock).toHaveBeenCalledWith(669046, 38430, 40));
    // skipped is not pending: the app makes no second plan request for it
    expect(genV2Mock).toHaveBeenCalledTimes(1);
    expect(longMock.mock.calls.map(c => c[0])).toEqual(['fn_mf_ai_design']);
    // the warning belongs to the plan: it is still there once the comparison has ended
    await screen.findByTestId('first-layout-outcome');
    expect(screen.getByTestId('rework-to-fit-warning')).toBeTruthy();
  });

  it('a plan with no skipped rework shows no such line, and the next plan drawn clears the last one\'s warning', async () => {
    genV2Mock.mockImplementationOnce(async (_fid, ctxId) => skippedResp(ctxId));
    longMock.mockResolvedValue(ENGINE_KEPT);
    render(<SiteWorkspace parcel={PARCEL} />);
    await screen.findByTestId('rework-to-fit-warning');
    await screen.findByTestId('first-layout-outcome');

    // the default mock answers without a rework field
    fireEvent.click(screen.getByRole('button', { name: 'Run generate' }));
    await waitFor(() => expect(genV2Mock).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByTestId('rework-to-fit-warning')).toBeNull());
    fireEvent.click(screen.getByTestId('dock-tab-flags'));
    expect(screen.queryByText('rework-to-fit')).toBeNull();
  });
});


describe('NUM-8: accepted manual edits follow the drawing into pricing', () => {
  it('deleting the 1023 podium garage removes its stalls and both levels in one new price', async () => {
    longMock.mockResolvedValue(ENGINE_KEPT);
    genV2Mock.mockResolvedValue({ ...podium.plan, context_id: 'ctx-mf' } as unknown as MfPlanResponse);
    const parcel = { id: '553602', ogc_fid: 553602, geometry: podium.parcelGeometry, address: podium.address } as never;
    render(<SiteWorkspace parcel={parcel} />);
    await waitFor(() => expect(pricingMock).toHaveBeenCalledTimes(1), { timeout: 6000 });
    const revision = shell.scene?.identity.planRevision;
    expect(revision).toBeTruthy();
    expect(shell.metrics?.stallsProvided).toBe(353);
    expect(pricingMock.mock.calls[0]?.[1]).toMatchObject({ metrics: { garage_levels_above: 1, garage_levels_below: 1 } });
    fireEvent.click(screen.getByTestId('plan-edit'));
    const parking = shell.planElements!.filter(e => e.type === 'parking');
    expect(parking).toHaveLength(1);
    act(() => shell.onDeleteParking!(parking.map(e => e.id)));
    fireEvent.click(screen.getByTestId('plan-edit'));
    expect(shell.scene?.identity.planRevision).not.toBe(revision);
    expect(shell.planElements!.some(e => e.type === 'parking')).toBe(false);
    expect(shell.metrics).toMatchObject({ totalUnits: 310, stallsProvided: 0, stallsDrawn: 0, parkingRatio: 0 });
    expect(shell.metrics?.garageLevelStalls).toBeUndefined();
    expect(shell.metrics?.stallsReported).toBeUndefined();
    expect(screen.getByTestId('project-count-limit').textContent).toContain('0 stalls against a 389-stall market target');
    // The compact header mounts the findings only after the user opens Plan status.
    const statusButton = screen.queryByTestId('plan-status');
    if (statusButton?.getAttribute('aria-expanded') === 'false') fireEvent.click(statusButton);
    const feasibility = screen.getByTestId('plan-feasibility');
    expect(feasibility.textContent).toContain('No parking remains on this plan. The homes still need parking.');
    expect(feasibility.textContent).not.toContain('Engine and drawn parking counts disagree.');
    expect(screen.getByTestId('edit-pricing-stale').textContent).toContain('before your edit');
    await waitFor(() => expect(pricingMock).toHaveBeenCalledTimes(2), { timeout: 5000 });
    const newPrice = pricingMock.mock.calls[1]?.[1] as { metrics: Record<string, unknown> };
    expect(newPrice.metrics).toMatchObject({ units: 310, stalls: 0 });
    expect(Object.keys(newPrice.metrics).some(k => k.startsWith('garage_'))).toBe(false);
    expect(genV2Mock).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('edit-pricing-stale').textContent).toContain('Re-price');
    await settle(1050);
    expect(pricingMock).toHaveBeenCalledTimes(2);
  }, 16000);

  it.each(['add', 'floors'])('prices the new revision after a building edit (%s)', async edit => {
    longMock.mockResolvedValue(ENGINE_KEPT);
    render(<SiteWorkspace parcel={PARCEL} />);
    await waitFor(() => expect(pricingMock).toHaveBeenCalledTimes(1), { timeout: 5000 });
    const revision = shell.scene?.identity.planRevision;
    const response = serverResp('ctx-mf');
    const original = response.buildings![0]!;
    genV2Mock.mockResolvedValue({
      ...response, candidate_id: 'cand-edited',
      buildings: edit === 'add'
        ? [original, { ...original, i: 2, geom: square4326(-86.80, 36.14) }]
        : [{ ...original, floors: 3 }],
      metrics: { ...response.metrics, units_est: 58, gfa_sqft: 55800, floors: edit === 'add' ? 2 : 3 },
    } as MfPlanResponse);
    fireEvent.click(screen.getByTestId('plan-edit'));
    act(() => {
      if (edit === 'add') shell.onAddBuilding!();
      else shell.onBuildingUpdate!({
        id: 'mfgen-bldg-1', anchor: { x: 1000030, y: 4300030 }, widthFt: 30, depthFt: 15, rotationRad: 0, floors: 3,
      }, { final: true });
    });
    await waitFor(() => expect(shell.metrics?.totalUnits).toBe(58));
    expect(shell.scene?.identity.planRevision).not.toBe(revision);
    expect(screen.getByTestId('edit-pricing-stale')).toBeTruthy();
    await waitFor(() => expect(pricingMock).toHaveBeenCalledTimes(2), { timeout: 5000 });
    expect(pricingMock.mock.calls[1]?.[1]).toMatchObject({ metrics: { units: 58, gsf: 55800 } });
  }, 12000);
});
