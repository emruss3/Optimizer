/**
 * SiteWorkspace integration proofs for the planner_context_v2 contract:
 *
 *  - one active compiled context; a use switch clears it BEFORE generating
 *  - a stale compile response cannot overwrite a newer selected-use context
 *  - SF and MF on the same parcel display different precedent bases
 *  - generation_allowed=false blocks BOTH the server and the worker solver
 *  - the worker fallback receives the active brief (Regrid priors + weights)
 *  - saved candidates re-render under their STORED context id; regeneration
 *    under the current context is an explicit action
 *
 * Heavy leaves (map shell, worker, RPCs) are mocked; the workspace wiring,
 * ContextPanel, ContextLineage, and SchemesRail are real.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import type { PlannerContextResponse, PrecedentPriors } from './api/plannerContext';
import { mfPlanToElements, seedFamilyPlanToElements, type MfCandidate, type MfPlanResponse } from './api/generateMfPlan';
import { ChunkLoadError } from '../../lib/staleBuild';
import type { SavedSitePlan, SaveSitePlanInput } from '../../lib/sitePlanStorage';
import { sfV1ToElements, type SfV1Response } from './api/sfV1Plan';
import { thV3ToElements } from './api/thV3Plan';
import * as pricing from './api/planFinancials';
import * as sources from './finance/sources';
import { HEIMAN_SRC } from './finance/__fixtures__/heimanForSale';
import { planRevision } from './scene/buildScene';
import delk from './api/__fixtures__/delk-675423.json';
import podium from './render3d/__fixtures__/21st-ave-n-553602-podium.json';

// ── controllable async seams ────────────────────────────────────────────────

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>(r => { resolve = r; });
  return { promise, resolve };
}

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
  fetchMfMoney: async () => null,
  enrichCandidatesWithMoney: async (_fid: number, cands: MfCandidate[]) => cands,
}));
vi.mock('./api/generateSfPlan', async importOriginal => ({
  ...(await importOriginal<typeof import('./api/generateSfPlan')>()),
  generateSfSitePlan: () => genSfMock(),
}));
const sfV1PlanMock = vi.fn(async (): Promise<Record<string, unknown> | null> => null);
const sfV1CandMock = vi.fn(async (_fid?: number, _opt?: Record<string, unknown>): Promise<{ data: Record<string, unknown> | null; error: string | null }> => ({ data: null, error: 'not in this test' }));
const sfV1SiteMock = vi.fn(async (_fid?: number, _flood?: string | null): Promise<Record<string, unknown> | null> => null);
// the search after the comparison: no service in these tests, so it stops at once unless a test answers it
const sfV1DeepMock = vi.fn<(retryWhile?: () => boolean) => Promise<{ data: Record<string, unknown> | null; timedOut: boolean }>>(
  async () => ({ data: null, timedOut: false }),
);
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
// the parcel map's frontage reading is a network call: none unless a test gives one
const frontageMock = vi.fn<(fid: number) => Promise<Record<string, unknown> | null>>(async () => null);
vi.mock('./api/parcelFrontage', async importOriginal => ({
  ...(await importOriginal<typeof import('./api/parcelFrontage')>()),
  fetchParcelFrontage: (fid: number) => frontageMock(fid),
}));
vi.mock('./api/planPattern', async importOriginal => ({
  ...(await importOriginal<typeof import('./api/planPattern')>()),
  fetchPlanPattern: async () => null,
}));
vi.mock('./api/sfV1Plan', async importOriginal => ({
  ...(await importOriginal<typeof import('./api/sfV1Plan')>()),
  fetchSfV1Plan: (fid: number, opt: Record<string, unknown>) => (sfV1PlanMock as unknown as (f: number, o: Record<string, unknown>) => Promise<unknown>)(fid, opt),
  fetchSfV1Site: (fid: number, flood: string | null) => sfV1SiteMock(fid, flood),
  fetchSfV1Candidates: (fid: number, opt: Record<string, unknown>) => sfV1CandMock(fid, opt),
  fetchSfV1DeepSearch: (...args: Parameters<typeof import('./api/sfV1Plan').fetchSfV1DeepSearch>) => sfV1DeepMock(args[3]),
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
// the plan canvas is a stand-in: it records what the workspace asks it to frame, and lets a test select on it
const shellProps = vi.hoisted(() => ({ current: null as null | { focusRequest?: { ids: string[]; token: number; exclusive?: boolean } | null; onSelectionChange?: (ids: string[]) => void } }));
vi.mock('../../components/EnterpriseSitePlannerShell', () => ({
  default: (props: NonNullable<typeof shellProps.current>) => {
    shellProps.current = props;
    return <div data-testid="planner-shell" data-focus-ids={props.focusRequest?.ids.join(',') ?? ''} data-focus-token={props.focusRequest?.token ?? ''} />;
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
  sfV1DeepMock.mockReset().mockResolvedValue({ data: null, timedOut: false });
  frontageMock.mockReset().mockResolvedValue(null);
  thV3Mock.mockResolvedValue({ data: null, error: 'not in this test' });
  compileMock.mockImplementation(() => new Promise(() => undefined)); // pending unless a test says otherwise
});

// ── proofs ──────────────────────────────────────────────────────────────────

describe('SiteWorkspace: the project tabs (proforma workspace reorganization, 2026-12-01)', () => {
  it('consolidates planner findings behind one header status and keeps internal labels off the sheet', async () => {
    compileMock.mockImplementation(async () => ctxResp('multi_family', 'ctx-mf'));
    render(<SiteWorkspace parcel={PARCEL} />);
    const chip = await screen.findByTestId('plan-status');
    expect(screen.getByTestId('project-header').contains(chip)).toBe(true);
    expect(screen.getAllByTestId('plan-status')).toHaveLength(1);
    expect(screen.queryByTestId('kpi-status')).toBeNull();
    expect(screen.queryByTestId('kpi-subdivision-verdict')).toBeNull();
    expect(screen.getByTestId('site-workspace').textContent).not.toMatch(/stub|fin_v4|fn_/i);
    expect(screen.queryByTestId('plan-feasibility')).toBeNull();
    fireEvent.click(chip);
    expect(screen.getByTestId('plan-feasibility').textContent).toContain('Open checks');
    fireEvent.keyDown(chip, { key: 'Escape' });
    expect(chip.getAttribute('aria-expanded')).toBe('false');
  });

  it('opens on Overview with the planner mounted beneath it, and keeps the same planner across tabs', async () => {
    window.history.replaceState({}, '', '/');
    compileMock.mockImplementation(async (_fid, use) => ctxResp(use === 'multi_family' ? 'multi_family' : 'single_family', 'ctx-mf'));
    render(<SiteWorkspace parcel={PARCEL} />);
    expect(screen.getByTestId('project-page-overview')).toBeTruthy();
    const shell = screen.getByTestId('planner-tab');
    // the planner works underneath: it compiles and generates while the Overview is shown
    await waitFor(() => expect(genV2Mock).toHaveBeenCalledWith(669046, 'ctx-mf', expect.anything()));
    expect(shell.getAttribute('aria-hidden')).toBe('true');
    fireEvent.click(screen.getByTestId('project-tab-planner'));
    expect(screen.queryByTestId('project-page')).toBeNull();
    // the very same planner element: switching tabs does not remount it
    expect(screen.getByTestId('planner-tab')).toBe(shell);
    expect(shell.getAttribute('aria-hidden')).toBeNull();
    expect(window.location.search).toContain('projectTab=planner');
    fireEvent.click(screen.getByTestId('project-tab-compliance'));
    expect(screen.getByTestId('project-page-compliance')).toBeTruthy();
    expect(screen.getByTestId('compliance-context')).toBeTruthy();
    fireEvent.click(screen.getByTestId('project-tab-documents'));
    expect(screen.getByTestId('documents-export-report')).toBeTruthy();
    expect(screen.getByTestId('planner-tab')).toBe(shell);
    // the generator ran once for the parcel: no tab mounts a second engine
    expect(genV2Mock).toHaveBeenCalledTimes(1);
  });
});

it('links a physical apartment floor between Financials and the plan without solving again', async () => {
  compileMock.mockImplementation(async (_fid, use) => ctxResp(use, 'ctx-mf'));
  genV2Mock.mockImplementation(async (_fid, ctxId) => ({
    ...podium.plan, ai_pick: { picked: 'podium' }, context_id: ctxId, context_hash: `hash-${ctxId}`, parcel_ogc_fid: 669046,
  } as unknown as MfPlanResponse));
  render(<SiteWorkspace parcel={PARCEL} />);
  await screen.findAllByTestId('floor-open-financials', undefined, { timeout: 8000 });
  fireEvent.click(screen.getByTestId('project-tab-financials'));
  const link = (to: 'plan' | 'financials') => screen.getAllByTestId(`floor-open-${to}`).find(b => b.dataset.story === '4')!;
  expect(screen.getAllByTestId('floor-open-plan').map(b => b.dataset.story)).toEqual(['2', '3', '4', '5', '6']);
  const solveCount = genV2Mock.mock.calls.length;
  const evidence = link('plan').closest('section')?.dataset.fitEvidence;
  expect(evidence).toBeTruthy();
  fireEvent.click(link('plan').closest('details')!.querySelector('summary')!);
  const verify = (to: 'plan' | 'financials') => {
    const button = link(to);
    expect(button.closest('section')?.dataset.fitEvidence).toBe(evidence);
    expect(button.dataset.buildingId).toBe('mfgen-bldg-1');
    expect(button.closest('details')?.open).toBe(true);
    expect(button.closest('li')?.getAttribute('aria-current')).toBe('true');
    expect(document.activeElement).toBe(button.closest('li'));
    expect(screen.getByTestId('floor-evidence-selection').textContent).toContain('Pricing is project-wide when available');
  };
  fireEvent.click(link('plan'));
  verify('financials');
  expect(screen.getByTestId('planner-shell').dataset.focusIds).toBe('mfgen-bldg-1');
  expect(shellProps.current!.focusRequest?.exclusive).toBe(true);
  const token = shellProps.current!.focusRequest!.token;
  fireEvent.click(link('financials'));
  verify('plan');
  fireEvent.click(link('plan'));
  verify('financials');
  expect(shellProps.current!.focusRequest!.token).toBeGreaterThan(token);
  act(() => shellProps.current!.onSelectionChange!([]));
  expect(screen.queryByTestId('floor-evidence-selection')).toBeNull();
  expect(shellProps.current!.focusRequest).toBeNull();
  act(() => shellProps.current!.onSelectionChange!(['mfgen-bldg-1']));
  expect(screen.queryByTestId('floor-evidence-selection')).toBeNull();
  expect(genV2Mock).toHaveBeenCalledTimes(solveCount);
  expect(savedPlansFixture.save).not.toHaveBeenCalled();
}, 15000);

describe('SiteWorkspace: the header says what limits the home count (owner, 2026-12-10; MAX-2)', () => {
  it('reads the engine\'s limits off the plan and words them under the count, on the planner and on Financials', async () => {
    compileMock.mockImplementation(async (_fid, use) => ctxResp(use === 'multi_family' ? 'multi_family' : 'single_family', 'ctx-mf'));
    genV2Mock.mockImplementation(async (_fid, ctxId) => {
      const resp = serverResp(ctxId);
      // the unit program as the engine returns it since the parking switch (metrics.unit_program.limits)
      (resp.metrics as Record<string, unknown>).unit_program = { units: 40, binding: 'building area', limits: { homes: 40, binding: 'building area', homes_on_building_area_alone: 40,
        parking: { limits_homes: false, code_requires_parking: false, code: { overlay: 'Urban Zoning Overlay', district: 'MUG' }, homes_if_parking_limited: 34, homes_kept_by_not_limiting: 6 } } };
      return resp;
    });
    render(<SiteWorkspace parcel={PARCEL} />);
    const line = await screen.findByTestId('project-count-limit', undefined, { timeout: 8000 });
    expect(line.getAttribute('data-binding')).toBe('building area');
    // a multifamily plan is parked (owner, 2026-12-11): the line never says parking does not limit the homes, and where
    // parking every home at the market ratio would hold fewer, it says how many (round 2)
    expect(line.textContent).toBe('40 homes, limited by building area. The plan is short of parking for its 40 homes: parking every home at the market '
      + 'ratio would hold it to 34 homes, 6 fewer (the engine\'s count).');
    expect(screen.getByTestId('project-fact-units').textContent).toContain('Units40');
    // an apartment plan offers no lot override
    expect(screen.queryByTestId('project-count-limit-action')).toBeNull();
    // the same line stays under the count on the Financials tab
    fireEvent.click(screen.getByTestId('project-tab-financials'));
    expect(screen.getByTestId('project-count-limit').textContent).toContain('40 homes, limited by building area.');
  }, 15000);

  it('a plan whose engine answer carries no limits shows no line', async () => {
    compileMock.mockImplementation(async (_fid, use) => ctxResp(use === 'multi_family' ? 'multi_family' : 'single_family', 'ctx-mf'));
    render(<SiteWorkspace parcel={PARCEL} />);
    await screen.findByTestId('project-fact-units', undefined, { timeout: 8000 });
    expect(screen.queryByTestId('project-count-limit')).toBeNull();
  }, 15000);
});

describe('SiteWorkspace: selected-use transition owns exactly one context', () => {
  it('a use switch clears the old slot, a STALE compile cannot reclaim it, and generation waits for the new compile', async () => {
    const dMf = deferred<PlannerContextResponse | null>();
    const dSf = deferred<PlannerContextResponse | null>();
    compileMock.mockImplementation((_fid, use) =>
      use === 'multi_family' ? dMf.promise : dSf.promise);

    render(<SiteWorkspace parcel={PARCEL} />);

    // Default use corrects to the highest-intensity as-of-right use, then compiles
    await waitFor(() => expect(compileMock).toHaveBeenCalledWith(669046, 'multi_family'));

    // User switches use while the first compile is STILL in flight
    fireEvent.change(await screen.findByRole('combobox'), { target: { value: 'single_family' } });
    await waitFor(() => expect(compileMock).toHaveBeenCalledWith(669046, 'single_family'));

    // The old compile settles LATE — it must not take the active slot
    await act(async () => { dMf.resolve(ctxResp('multi_family', 'ctx-mf')); });
    expect(screen.getAllByText(/Compiling local context/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/5 exact-use RM40 precedents/)).toBeNull();
    // …and it must not ground any generation
    expect(genV2Mock).not.toHaveBeenCalled();
    expect(optimizeSiteMock).not.toHaveBeenCalled();

    // The CURRENT use's compile settles → its context (and only its) applies
    await act(async () => { dSf.resolve(ctxResp('single_family', 'ctx-sf')); });
    await waitFor(() => expect(screen.getByText(/67 exact-use RM40 precedents · high confidence/)).toBeTruthy());
    expect(screen.queryByText(/5 exact-use RM40 precedents/)).toBeNull();
    // USE-BINDING INVARIANT: a single_family compiled context must NEVER
    // ground multifamily massing (2600 W Heiman shipped exactly that). Since
    // 2026-09-04 the workspace does not even ask: a use the user PICKED as
    // single-family routes to the lot fit, so the MF generator is called for
    // NEITHER snapshot and no refusal chip has to be raised.
    await waitFor(() => expect(genSfMock).toHaveBeenCalled());
    expect(screen.queryByText('use-binding')).toBeNull();
    expect(genV2Mock).not.toHaveBeenCalledWith(669046, 'ctx-sf', expect.anything());
    expect(genV2Mock).not.toHaveBeenCalledWith(669046, 'ctx-mf', expect.anything());
  });

  it('with a plan on canvas, switching use marks it stale and regenerates under the NEW context id', async () => {
    const dSecond = deferred<PlannerContextResponse | null>();
    compileMock.mockImplementation(async (_fid, use) => {
      if (use === 'multi_family') return ctxResp('multi_family', 'ctx-mf');
      return dSecond.promise;
    });

    render(<SiteWorkspace parcel={PARCEL} />);

    // First compile settles → server generation on the active snapshot
    await waitFor(() => expect(genV2Mock).toHaveBeenCalledWith(669046, 'ctx-mf', expect.anything()));
    // 2026-09-04: the lineage sits inside the collapsed plan-basis row — open it
    fireEvent.click(await screen.findByTestId('plan-basis-toggle'));
    await waitFor(() => expect(screen.getByText('Context applied')).toBeTruthy());
    // MF precedent basis is on screen (5 exact precedents, Regrid dimensions)
    expect(screen.getByText(/5 exact-use RM40 precedents · high confidence/)).toBeTruthy();
    expect(screen.getByText(/99\.8 ft/)).toBeTruthy();

    // Switch use → the plan is honestly stale, the old context leaves the panel
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'single_family' } });
    await waitFor(() => expect(screen.getByText(/Plan is stale — selected use or context has changed/)).toBeTruthy());
    expect(screen.getAllByText(/Compiling local context/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/5 exact-use RM40 precedents/)).toBeNull();
    expect(screen.queryByText('Context applied')).toBeNull();

    // New compile settles → the SF basis displays (different sample + dimensions)
    await act(async () => { dSecond.resolve(ctxResp('single_family', 'ctx-sf')); });
    await waitFor(() => expect(screen.getByText(/67 exact-use RM40 precedents · high confidence/)).toBeTruthy());
    expect(screen.getByText(/31\.1 ft/)).toBeTruthy();
  });
});

describe('SiteWorkspace: generation gate (generation_allowed=false)', () => {
  it('blocks BOTH solvers, says why, and keeps the use selector live', async () => {
    const blocked = ctxResp('multi_family', 'ctx-blocked', { generation_allowed: false });
    const dSf = deferred<PlannerContextResponse | null>();
    compileMock.mockImplementation(async (_fid, use) =>
      use === 'multi_family' ? blocked : dSf.promise);

    render(<SiteWorkspace parcel={PARCEL} />);

    await waitFor(() =>
      expect(screen.getByText('Generation blocked by legal or physical constraints')).toBeTruthy());
    expect(screen.getByText(/not permitted as-of-right — generation is blocked/)).toBeTruthy();
    // Neither generator ran — a blocked use is a rejection, not a candidate
    expect(genV2Mock).not.toHaveBeenCalled();
    expect(genLegacyMock).not.toHaveBeenCalled();
    expect(optimizeSiteMock).not.toHaveBeenCalled();

    // An explicit Generate click is refused with an explanation — the error
    // violation auto-surfaces the docked Flags tab (3b) with the code chip.
    fireEvent.click(screen.getByText('Run generate'));
    await waitFor(() => expect(screen.getByText('context')).toBeTruthy());
    expect(genV2Mock).not.toHaveBeenCalled();
    expect(optimizeSiteMock).not.toHaveBeenCalled();

    // The user can still pick another permitted use
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'single_family' } });
    await waitFor(() => expect(compileMock).toHaveBeenCalledWith(669046, 'single_family'));
  });
});

describe('SiteWorkspace: a physical block on a by-right parcel goes to the by-right generator (2026-11-04)', () => {
  it('0 Temple Rd: the floodplain, not the use — the generator answers and offers the fill scenario', async () => {
    permittedUsesMock.mockResolvedValue(['single_family']);
    const physicalBlock = ctxResp('single_family', 'ctx-flood', { generation_allowed: false });
    (physicalBlock as unknown as { context: Record<string, unknown> }).context = {
      ...(physicalBlock as unknown as { context: Record<string, unknown> }).context,
      generation_allowed: false,
      legal: { permitted_as_of_right: true, zoning_base: 'RS40', confidence: 'high' },
      physical: { developable: false, flood: { zone: 'AE' }, hazard_carve: { pct_land_hazard: 97.8, residual_sqft: 2703, min_residual_sqft: 15000 } },
    };
    compileMock.mockImplementation(async () => physicalBlock);
    sfV1PlanMock.mockResolvedValue({ status: 'skipped', reason: 'floodplain leaves no buildable piece', ogc_fid: 669046 });
    sfV1SiteMock.mockResolvedValue({
      nobuildWkt: null, heldAcres: 2.9, siteAcres: 0, floodHold: 'sfha', reason: 'floodplain leaves no buildable piece',
      holdWkt: 'POLYGON((1727000 670000,1727300 670000,1727300 670300,1727000 670300,1727000 670000))',
    });

    render(<SiteWorkspace parcel={{ ...(PARCEL as object), zoning: 'RS40' } as never} />);

    await waitFor(() => expect(sfV1PlanMock).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByTestId('sfv1-skipped').textContent).toContain('floodplain leaves no buildable piece'));
    // engine g13: the site layers are asked for even when the plan skips — the hold is the reason
    await waitFor(() => expect(sfV1SiteMock).toHaveBeenCalledWith(669046, null));
    await waitFor(() => expect(screen.getByTestId('sfv1-held').textContent).toContain('The flood hold takes 2.9 ac out, the whole site'));
    expect(screen.getByTestId('sfv1-override-floodway')).toBeTruthy();
    // not reported as a use that is not permitted
    expect(screen.queryByText(/not permitted as-of-right — generation is blocked/)).toBeNull();
    expect(genV2Mock).not.toHaveBeenCalled();
  });
});

describe('SiteWorkspace: the competition\'s best goes on the sheet when the default draws nothing (2026-11-04)', () => {
  const setup = (cand: Record<string, unknown>) => {
    permittedUsesMock.mockResolvedValue(['single_family']);
    const sf = ctxResp('single_family', 'ctx-sf');
    (sf as unknown as { context: Record<string, unknown> }).context = {
      ...(sf as unknown as { context: Record<string, unknown> }).context,
      legal: { permitted_as_of_right: true, zoning_base: 'RS15', confidence: 'high' },
    };
    compileMock.mockImplementation(async () => sf);
    sfV1PlanMock.mockResolvedValue({ status: 'done', lots: 0, basis: 'by_right', reason: 'no lot of 15000 sf (85 x 180 ft) fits', ogc_fid: 669046 });
    sfV1CandMock.mockResolvedValue({ data: cand, error: null });
  };

  it('3905 Lunn Dr: 0 lots by the loop grammar, 2 buildable lots by the neighborhood — shown, and the panel says why', async () => {
    setup({
      status: 'done', best_requested: 'neighborhood', best_lots: 2, structured_lots: 2, lots_forgone_for_structure: 0,
      best_buildable: true, verdict: 'buildable as drawn', best_code_fails: [],
      candidates: [
        { requested: 'grid', pattern: 'grid', status: 'done', lots: 1, fails: [] },
        { requested: 'neighborhood', pattern: 'neighborhood', status: 'done', lots: 2, fails: [] },
        { requested: 'loop', pattern: null, status: 'done', lots: 0, fails: [] },
      ],
      best: { status: 'done', lots: 2, pattern: 'neighborhood', basis: 'by_right', fails: [] },
    });
    render(<SiteWorkspace parcel={{ ...(PARCEL as object), zoning: 'RS15' } as never} />);
    await waitFor(() => expect(screen.getByTestId('sfv1-auto-best').textContent).toContain('the neighborhood grammar'));
    expect(screen.getByTestId('sfv1-lots').textContent).toBe('2 lots');
    expect(screen.getByTestId('sfv1-basis').textContent).toBe('By right');
  });

  it('audit 664146b: the geometry gate refuses the best — the sheet keeps the default and nothing claims the best is on it', async () => {
    const sq = (x: number, y: number) => `((${x} ${y},${x + 25} ${y},${x + 25} ${y + 40},${x} ${y + 40},${x} ${y}))`;
    setup({
      status: 'done', best_requested: 'neighborhood', best_lots: 2, structured_lots: 2, lots_forgone_for_structure: 0,
      best_buildable: true, verdict: 'buildable as drawn', best_code_fails: [],
      candidates: [
        { requested: 'neighborhood', pattern: 'neighborhood', status: 'done', lots: 2, fails: [] },
        { requested: 'loop', pattern: null, status: 'done', lots: 0, fails: [] },
      ],
      best: { status: 'done', lots: 2, pattern: 'neighborhood', basis: 'by_right', fails: [], lots_wkt: `MULTIPOLYGON(${sq(1000000, 4300000)},${sq(1000030, 4300000)})` },
    });
    gateRefuses.on = true;
    try {
      render(<SiteWorkspace parcel={{ ...(PARCEL as object), zoning: 'RS15' } as never} />);
      await waitFor(() => expect(sfV1CandMock).toHaveBeenCalled());
      await waitFor(() => expect(screen.getByTestId('sfv1-lots').textContent).toBe('0 lots'));
      // let the refused render settle, then check nothing reports the best as drawn
      await act(async () => { await new Promise(r => setTimeout(r, 50)); });
      expect(screen.queryByTestId('sfv1-auto-best')).toBeNull();
      expect(screen.getByTestId('sfv1-lots').textContent).toBe('0 lots');
    } finally {
      gateRefuses.on = false;
    }
  });

  it('1019 Hitt Ln: the best fails a code test — the sheet keeps the default, the verdict is shown', async () => {
    setup({
      status: 'done', best_requested: 'grid', best_lots: 19, structured_lots: 19, lots_forgone_for_structure: 0,
      best_buildable: false, verdict: 'the best plan fails a code test: not buildable as drawn', best_code_fails: ['street.grade_max'],
      candidates: [
        { requested: 'grid', pattern: 'grid', status: 'done', lots: 19, fails: ['street.grade_max'] },
        { requested: 'neighborhood', pattern: 'neighborhood', status: 'done', lots: 19, fails: ['street.grade_max'] },
        { requested: 'loop', pattern: null, status: 'done', lots: 0, fails: [] },
      ],
      best: { status: 'done', lots: 19, pattern: 'grid', basis: 'by_right', fails: ['street.grade_max'] },
    });
    render(<SiteWorkspace parcel={{ ...(PARCEL as object), zoning: 'RS15' } as never} />);
    await waitFor(() => expect(screen.getByTestId('sfv1-competition-verdict').textContent).toContain('not buildable as drawn'));
    expect(screen.queryByTestId('sfv1-auto-best')).toBeNull();
    expect(screen.getByTestId('sfv1-lots').textContent).toBe('0 lots');
  });

  it('engine g13 — 0 Union Hill Rd: the same 3 lots on 384 ft of street against the loop\'s 699 ft take the sheet, with the way back', async () => {
    setup({
      status: 'done', best_requested: 'neighborhood', best_lots: 3, structured_lots: 3, lots_forgone_for_structure: 0,
      best_buildable: true, verdict: 'buildable as drawn', best_code_fails: [],
      candidates: [
        { requested: 'grid', pattern: 'grid', status: 'done', lots: 3, street_ft: 320, fails: ['open.unassigned'] },
        { requested: 'neighborhood', pattern: 'neighborhood', status: 'done', lots: 3, street_ft: 384, fails: [] },
        { requested: 'loop', pattern: 'loop', status: 'done', lots: 3, street_ft: 699, fails: ['cost.street_ft_per_lot'] },
        { requested: 'drive', pattern: null, status: 'failed', lots: 0, error: 'no lots on a private drive' },
      ],
      best: { status: 'done', lots: 3, pattern: 'neighborhood', basis: 'by_right', metrics: { street_ft: 384 }, fails: [] },
    });
    sfV1PlanMock.mockResolvedValue({ status: 'done', lots: 3, pattern: 'loop', basis: 'by_right', metrics: { street_ft: 699 }, fails: ['cost.street_ft_per_lot'], ogc_fid: 669046 });
    render(<SiteWorkspace parcel={{ ...(PARCEL as object), zoning: 'RS40' } as never} />);
    await waitFor(() => expect(screen.getByTestId('sfv1-auto-best').getAttribute('data-why')).toBe('same_lots'));
    expect(screen.getByTestId('sfv1-auto-best').textContent).toContain('on 384 ft of new street against 699 ft');
    expect(screen.getByTestId('sfv1-pattern').textContent).toContain('neighborhood');
    expect(screen.getByTestId('sfv1-cand-nothing-drive').textContent).toBe('no lots on a private drive');
    fireEvent.click(screen.getByTestId('sfv1-auto-best-back'));
    await waitFor(() => expect(screen.queryByTestId('sfv1-auto-best')).toBeNull());
    expect(screen.getByTestId('sfv1-pattern').textContent).toContain('loop');
  });

  it('engine g13: the default stays when it draws strictly more lots than a buildable best', async () => {
    setup({
      status: 'done', best_requested: 'grid', best_lots: 4, best_buildable: true, verdict: 'buildable as drawn', best_code_fails: [],
      candidates: [
        { requested: 'grid', pattern: 'grid', status: 'done', lots: 4, fails: [] },
        { requested: 'loop', pattern: 'loop', status: 'done', lots: 6, fails: ['street.grade_max'] },
      ],
      best: { status: 'done', lots: 4, pattern: 'grid', basis: 'by_right', fails: [] },
    });
    sfV1PlanMock.mockResolvedValue({ status: 'done', lots: 6, pattern: 'loop', basis: 'by_right', fails: ['street.grade_max'], ogc_fid: 669046 });
    render(<SiteWorkspace parcel={{ ...(PARCEL as object), zoning: 'RS15' } as never} />);
    await waitFor(() => expect(screen.getByTestId('sfv1-competition').getAttribute('data-status')).toBe('done'));
    expect(screen.queryByTestId('sfv1-auto-best')).toBeNull();
    expect(screen.getByTestId('sfv1-lots').textContent).toBe('6 lots');
  });

  it('engine g14: "View this plan" on a drive row asks for the drive by name (self-contained), no params copy', async () => {
    setup({
      status: 'done', best_requested: 'loop', best_lots: 4, best_buildable: true, verdict: 'buildable as drawn', best_code_fails: [],
      candidates: [
        { requested: 'loop', pattern: 'loop', status: 'done', lots: 4, fails: [] },
        { requested: 'drive', pattern: 'shared private drive', status: 'done', lots: 4, street_ft: 600, fails: [] },
      ],
      best: { status: 'done', lots: 4, pattern: 'loop', basis: 'by_right', fails: [] },
    });
    sfV1PlanMock.mockResolvedValue({ status: 'done', lots: 4, pattern: 'loop', basis: 'by_right', fails: [], ogc_fid: 669046 });
    render(<SiteWorkspace parcel={{ ...(PARCEL as object), zoning: 'RS40' } as never} />);
    await waitFor(() => expect(screen.getByTestId('sfv1-cand-view-drive')).toBeTruthy());
    fireEvent.click(screen.getByTestId('sfv1-cand-view-drive'));
    await waitFor(() => expect(sfV1PlanMock).toHaveBeenCalledTimes(2));
    expect((sfV1PlanMock.mock.calls[1] as unknown[])[1]).toEqual({ pattern: 'drive' });
    // a pattern choice is not an override
    await waitFor(() => expect(screen.getByTestId('sfv1-basis').textContent).toBe('By right'));
  });

  it('the street access notice is a strip above the view, not a card over the drawing (live finding 12-10, 2400 W Heiman St)', async () => {
    setup({
      status: 'done', best_requested: 'loop', best_lots: 4, best_buildable: true, verdict: 'buildable as drawn', best_code_fails: [],
      candidates: [{ requested: 'loop', pattern: 'loop', status: 'done', lots: 4, fails: [] }],
      best: { status: 'done', lots: 4, pattern: 'loop', basis: 'by_right', fails: [] },
    });
    sfV1PlanMock.mockResolvedValue({
      status: 'done', lots: 4, pattern: 'loop', basis: 'by_right', fails: [], ogc_fid: 669046,
      access: { type: 'none', message: 'no boundary on a mapped street, no unparcelled right-of-way beside it and no mapped lane reaching it', street_ft: 0 },
    });
    render(<SiteWorkspace parcel={{ ...(PARCEL as object), zoning: 'RS40' } as never} />);
    const strip = await screen.findByTestId('landlocked-banner');
    expect(strip.getAttribute('data-access-type')).toBe('none');
    const card = screen.getByTestId('access-card');
    expect(card.getAttribute('role')).toBe('status');
    expect(card.textContent).toContain('No street access on record');
    // in the notice stack: a child of the planner column, in the flow, ahead of the drawing
    const planner = screen.getByTestId('planner-tab');
    expect(strip.parentElement).toBe(planner);
    for (let n: HTMLElement | null = card; n && n !== planner; n = n.parentElement) {
      expect(n.className).not.toMatch(/\b(absolute|fixed)\b/);
    }
    const drawing = screen.getByTestId('planner-shell');
    expect(strip.compareDocumentPosition(drawing) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(strip.contains(drawing)).toBe(false);
    expect(card.className).not.toMatch(/max-w-md|shadow/);
    // the reason and what clears it open in place
    fireEvent.click(screen.getByTestId('access-card-toggle'));
    expect(screen.getByTestId('access-card-detail').textContent).toContain('no boundary on a mapped street');
  });

  it('engine "none" beside mapped frontage that the plan\'s street meets: the strip says the readings disagree, and no check fails for it (live finding 12-10)', async () => {
    setup({
      status: 'done', best_requested: 'loop', best_lots: 4, best_buildable: true, verdict: 'buildable as drawn', best_code_fails: [],
      candidates: [{ requested: 'loop', pattern: 'loop', status: 'done', lots: 4, fails: [] }],
      best: { status: 'done', lots: 4, pattern: 'loop', basis: 'by_right', fails: [] },
    });
    // the parcel map: 400 ft of street frontage along y = 670000 (state plane feet)
    frontageMock.mockResolvedValue({
      parcel_ogc_fid: 669046, landlocked: false, n_segments: 1, total_frontage_ft: 400,
      primary: { length_ft: 400, bearing_deg: 90, midpoint_2274: [1727100, 670000], geom_2274: { type: 'LineString', coordinates: [[1726900, 670000], [1727300, 670000]] } },
    });
    const none = { type: 'none', message: 'no boundary on a mapped street', street_ft: 0 };
    const lots = 'MULTIPOLYGON(((1727060 670020,1727200 670020,1727200 670120,1727060 670120,1727060 670020)))';
    // first a plan whose street stops 200 ft inside the parcel: the engine's reading stands
    sfV1PlanMock.mockResolvedValue({
      status: 'done', lots: 1, pattern: 'loop', basis: 'by_right', fails: [], tests: {}, ogc_fid: 669046, access: none, lots_wkt: lots,
      row_wkt: 'POLYGON((1727000 670200,1727050 670200,1727050 670500,1727000 670500,1727000 670200))',
    });
    const first = render(<SiteWorkspace parcel={{ ...(PARCEL as object), zoning: 'RS40' } as never} />);
    await waitFor(() => expect(screen.getByTestId('sfv1-lots').textContent).toBe('1 lot'));
    await waitFor(() => expect(screen.getByTestId('access-card').textContent).toContain('No street access on record'));
    expect(screen.getByTestId('access-card').getAttribute('data-access-state')).toBe('needs_verification');
    first.unmount();

    // the same parcel and reading, with the plan's right-of-way carried to that frontage
    sfV1PlanMock.mockResolvedValue({
      status: 'done', lots: 1, pattern: 'loop', basis: 'by_right', fails: [], tests: {}, ogc_fid: 669046, access: none, lots_wkt: lots,
      row_wkt: 'POLYGON((1727000 670000,1727050 670000,1727050 670500,1727000 670500,1727000 670000))',
    });
    render(<SiteWorkspace parcel={{ ...(PARCEL as object), zoning: 'RS40' } as never} />);
    await waitFor(() => expect(screen.getByTestId('access-card').getAttribute('data-access-state')).toBe('conflict'));
    const card = screen.getByTestId('access-card');
    expect(card.textContent).toContain('The engine reads no street access, but the parcel map shows 400 ft of street frontage and the plan draws a street to it. The access reading needs checking.');
    expect(card.textContent).not.toContain('No street access on record');
    expect(screen.getByTestId('landlocked-banner').getAttribute('data-access-type')).toBe('none');
    // the frontage in question can still be shown on the drawing
    expect(screen.getByTestId('access-show-frontage')).toBeTruthy();
    // a reading to check is not a failed check
    fireEvent.click(screen.getByTestId('dock-tab-flags'));
    expect(screen.getAllByTestId('plan-check').filter(n => n.getAttribute('data-status') === 'fail').map(n => n.getAttribute('data-check'))).not.toContain('access.street');
    expect(screen.getByTestId('plan-checks-none').textContent).toContain('readings disagree: the engine reads none; the parcel map shows 400 ft of street frontage and the plan\'s street meets it');
  });

  const setupOneLotSearch = () => {
    const plan = { status: 'done', lots: 1, pattern: 'loop', basis: 'by_right', fails: [], ogc_fid: 669046 };
    setup({
      status: 'done', best_requested: 'loop', best_lots: 1, best_buildable: true, verdict: 'buildable as drawn', best_code_fails: [],
      candidates: [{ ...plan, requested: 'loop' }], best: plan,
    });
    sfV1PlanMock.mockResolvedValue(plan);
    const open = () => render(<React.StrictMode><SiteWorkspace parcel={{ ...(PARCEL as object), zoning: 'RS15' } as never} /></React.StrictMode>);
    return { plan, open };
  };

  it.each(['plan', 'site'])('leaving during the initial %s request prevents a late comparison and allows a fresh open', async stage => {
    const { plan, open } = setupOneLotSearch();
    const pending = deferred<Record<string, unknown> | null>();
    const request = stage === 'plan' ? sfV1PlanMock : sfV1SiteMock;
    request.mockReturnValueOnce(pending.promise);
    const workspace = open();
    await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    workspace.unmount();
    await act(async () => { pending.resolve(stage === 'plan' ? plan : null); });
    expect(sfV1SiteMock).toHaveBeenCalledTimes(stage === 'plan' ? 0 : 1);
    expect(sfV1CandMock).not.toHaveBeenCalled();
    expect(sfV1DeepMock).not.toHaveBeenCalled();

    open();
    await waitFor(() => expect(sfV1DeepMock).toHaveBeenCalledTimes(1));
    expect(sfV1CandMock).toHaveBeenCalledTimes(1);
  });

  it.each(['closed', 'open'])('a pending deep search only continues in an open workspace (planner %s)', async state => {
    const { open } = setupOneLotSearch();
    const pending = deferred<Awaited<ReturnType<typeof sfV1DeepMock>>>();
    const progress = (tries: number, total: number, done = false) => ({
      data: { search_id: 's1', tries_done: tries, tries_total: total, done, best_lots: 1 }, timedOut: false,
    });
    // Brightwood reached 15/15 without confirming completion. The later completion here is a control.
    sfV1DeepMock.mockResolvedValueOnce(progress(0, 15)).mockResolvedValueOnce(progress(15, 15))
      .mockReturnValueOnce(pending.promise).mockResolvedValueOnce(progress(18, 18, true));
    const workspace = open();
    await waitFor(() => expect(sfV1DeepMock).toHaveBeenCalledTimes(3));
    expect(screen.getByTestId('engine-working').getAttribute('data-kind')).toBe('searching');
    const retryWhile = sfV1DeepMock.mock.calls[2]?.[0];
    expect(retryWhile?.()).toBe(true);
    if (state === 'closed') workspace.unmount();
    else fireEvent.click(screen.getByTestId('project-tab-financials'));
    expect(retryWhile?.()).toBe(state === 'open');
    await act(async () => { pending.resolve(progress(15, 15)); });
    if (state === 'closed') {
      expect(sfV1DeepMock).toHaveBeenCalledTimes(3);
    } else {
      expect(sfV1DeepMock).toHaveBeenCalledTimes(4);
      fireEvent.click(screen.getByTestId('project-tab-planner'));
      expect(screen.getByTestId('sfv1-deep-search').textContent).toContain('Checked 18 layouts.');
      expect(screen.queryByTestId('engine-working')).toBeNull();
    }
  });

  it('a search ended by the fill scenario, which starts none of its own, no longer reads as searching (site audit 12-10, tie-out 9)', async () => {
    setup({
      status: 'done', best_requested: 'loop', best_lots: 4, best_buildable: true, verdict: 'buildable as drawn', best_code_fails: [],
      candidates: [{ requested: 'loop', pattern: 'loop', status: 'done', lots: 4, fails: [] }],
      best: { status: 'done', lots: 4, pattern: 'loop', basis: 'by_right', fails: [] },
    });
    sfV1PlanMock.mockResolvedValue({ status: 'done', lots: 4, pattern: 'loop', basis: 'by_right', fails: [], ogc_fid: 669046 });
    const call = deferred<{ data: Record<string, unknown> | null; timedOut: boolean }>();
    sfV1DeepMock.mockReturnValueOnce(call.promise);
    render(<SiteWorkspace parcel={{ ...(PARCEL as object), zoning: 'RS40' } as never} />);
    await waitFor(() => expect(screen.getByTestId('engine-working').getAttribute('data-kind')).toBe('searching'));
    // the fill scenario redraws the plan while the search has a call out; under it the search waits to be asked
    fireEvent.click(screen.getByTestId('sfv1-override-floodway'));
    await waitFor(() => expect(sfV1PlanMock).toHaveBeenCalledTimes(2));
    expect((sfV1PlanMock.mock.calls[1] as unknown[])[1]).toEqual({ flood: 'floodway' });
    await act(async () => { call.resolve({ data: { search_id: 's1', done: false, tries_done: 1, tries_total: 6, best_lots: 4 }, timedOut: false }); });
    // pricing waits for the engine to finish: a search that still read as running kept the new plan from ever being priced
    await waitFor(() => expect(screen.queryByTestId('engine-working')).toBeNull());
    expect(sfV1DeepMock).toHaveBeenCalledTimes(1);
  });
});

describe('SiteWorkspace: a subdivision is not thrown away because one home overlaps another (0 Delk Ave, 2026-12-10)', () => {
  // the captured five-lot Delk answer with pad `n` redrawn as pad `from`'s outline moved (dx, dy) ft in the engine's frame
  const withPad = (n: number, from: number, dx: number, dy: number): Record<string, unknown> => {
    const members = delk.deep.pads_wkt.slice('GEOMETRYCOLLECTION('.length, -1).split(/,(?=MULTIPOLYGON)/);
    members[n - 1] = members[from - 1]!.replace(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g, (_, x, y) => `${Number(x) + dx} ${Number(y) + dy}`);
    return { ...delk.deep, ogc_fid: 669046, pads_wkt: `GEOMETRYCOLLECTION(${members.join(',')})` };
  };
  const open = (answer: Record<string, unknown>) => {
    permittedUsesMock.mockResolvedValue(['single_family']);
    const sf = ctxResp('single_family', 'ctx-sf');
    (sf as unknown as { context: Record<string, unknown> }).context = {
      ...(sf as unknown as { context: Record<string, unknown> }).context,
      legal: { permitted_as_of_right: true, zoning_base: 'RS5', confidence: 'high' },
    };
    compileMock.mockImplementation(async () => sf);
    sfV1PlanMock.mockResolvedValue(answer);
    render(<SiteWorkspace parcel={{ ...(PARCEL as object), zoning: 'RS5' } as never} />);
  };

  it('draws the plan with every home and says what was done, by lot, in sq ft', async () => {
    // the home of lot 3 arrives on lot 2, over that lot's own home
    open(withPad(3, 2, -8, 3));
    // the first plan of a cold run takes over a second to reach the sheet
    const note = await screen.findByTestId('home-overlap-status', undefined, { timeout: 8000 });
    expect(note.textContent).toBe('1 home moved 46 ft on lot 3: it overlapped its neighbour by 580 sq ft.');
    expect(screen.getByTestId('sfv1-lots').textContent).toBe('5 lots');
    expect(screen.queryByText(/By-right subdivision rejected/)).toBeNull();
    expect(screen.queryByText(/Plan rejected/)).toBeNull();
  }, 15000);

  it('a plan far under the district maximum says what holds the land out, with the fill scenario on the header (0 Martingale Dr, MAX-5)', async () => {
    // the same five lots with most of the parcel in the flood hazard area, held out before the layout
    open({ ...delk.deep, ogc_fid: 669046, held_acres: 3.5 });
    const line = await screen.findByTestId('project-count-limit', undefined, { timeout: 8000 });
    // the count and its maximum stay as they were
    expect(screen.getByTestId('project-fact-lots').textContent).toBe('Lots5/ 38 max');
    const sentence = '5 lots by right: 3.5 of 4.5 acres are in the flood hazard area. That land accounts for about 30 of the 38 max.';
    expect(line.textContent).toContain(sentence);
    // the panel leads with the same line
    expect(screen.getByTestId('sfv1-count-limit').textContent).toContain(sentence);
    // the header's button is the panel's own override, through the same handler
    const before = sfV1PlanMock.mock.calls.length;
    fireEvent.click(screen.getByTestId('project-count-limit-action'));
    await waitFor(() => expect(sfV1PlanMock.mock.calls.length).toBe(before + 1));
    expect((sfV1PlanMock.mock.calls[before] as unknown[])[1]).toEqual({ flood: 'floodway' });
  }, 15000);

  it('still rejects a plan that fails for anything else, with the area in sq ft', async () => {
    // the home of lot 2 drawn out over the shared drive
    open(withPad(2, 2, 0, -40));
    await waitFor(() => expect(screen.getAllByText(/Plan rejected: drive overlaps building \(407 sq ft\)/).length).toBeGreaterThan(0), { timeout: 8000 });
    expect(screen.queryByTestId('home-overlap-status')).toBeNull();
    expect(screen.queryByTestId('sfv1-lots')).toBeNull();
  }, 15000);
});

describe('SiteWorkspace: the layout choice on multifamily land (the owner, 2026-11-04)', () => {
  // the competition on RM40 land: house-lot patterns and the townhome engine's candidate
  const cand = (thHomes: number) => ({
    status: 'done', best_requested: 'townhome', best_lots: thHomes, best_buildable: true, verdict: 'buildable as drawn', best_code_fails: [],
    homes_allowed_by_density: 129, attached_permitted: true, structured_lots: 10, lots_forgone_for_structure: thHomes - 10,
    candidates: [
      { requested: 'grid', pattern: 'grid', status: 'done', lots: 10, fails: ['cost.street_ft_per_lot'] },
      { requested: 'neighborhood', pattern: 'neighborhood', status: 'done', lots: 10, fails: ['cost.street_ft_per_lot'] },
      { requested: 'loop', pattern: 'frontage lots, no new street', status: 'done', lots: 6, fails: [] },
      { requested: 'townhome', pattern: 'townhomes (mews)', status: 'done', lots: thHomes, fails: [], product: 'attached', engine: 'v3' },
    ],
    best: { status: 'done', lots: thHomes, product: 'attached', engine: 'v3', full_plan_call: "fn_generate_th_site_plan_v3(ogc_fid, 'aor')" },
  });
  // the townhome engine's drawing: one footprint per home
  const thPlan = (homes: number) => ({
    data: {
      generator_version: 'th_v3', pattern: 'mews',
      buildings: Array.from({ length: homes }, (_, i) => ({ geom: square4326(-86.81 + i * 0.0002, 36.14, 0.0001), kind: 'courtyard', w_ft: 20, d_ft: 40 })),
      metrics: { homes, alleys: 1, street_ft: 0, unit_w_ft: 20, unit_d_ft: 40 }, tests: [], fails: [],
    },
    error: null,
  });

  beforeEach(() => {
    compileMock.mockImplementation(async (_fid, use) => ctxResp(use, `ctx-${use}`));
  });

  it('LIVE-5: opening Results first shows the priced townhome area and Financials reuses that answer', async ({ onTestFinished }) => {
    // Ponder's two areas on c1b9152c with synthetic dollars and the test parcel's generated footprints.
    sfV1CandMock.mockResolvedValue({ data: cand(58), error: null });
    thV3Mock.mockResolvedValue({ data: { ...thPlan(58).data, site_acres: 4 }, error: null });
    const price = vi.spyOn(pricing, 'fetchPlanFinancials').mockResolvedValue({
      available: true, product: 'th', units: 58, uses: { sitework: 2000000 }, revenue: { gross_sales: 34800000 },
      budget: [{ line: 'Vertical construction', qty: 119828 }],
    });
    const land = vi.spyOn(pricing, 'fetchPlanLandValue').mockResolvedValue({ available: false, reason: 'not in this test' });
    const pending = deferred<sources.ProformaSources>();
    const source = vi.spyOn(sources, 'fetchProformaSources').mockReturnValue(pending.promise);
    onTestFinished(() => { price.mockRestore(); land.mockRestore(); source.mockRestore(); });

    render(<SiteWorkspace parcel={PARCEL} />);
    await waitFor(() => expect(price).toHaveBeenCalledTimes(1), { timeout: 5000 });
    expect(price.mock.calls[0]?.[1]).toMatchObject({ product: 'th', metrics: { units: 58 } });
    expect(source).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('dock-tab-results'));
    expect(await screen.findByTestId('results-built-sf')).toHaveTextContent('139,200');
    expect(screen.getByTestId('results-heated-sf')).toHaveTextContent('Loading');
    expect(source).toHaveBeenCalledWith(669046);
    await act(async () => pending.resolve(HEIMAN_SRC));
    expect(screen.getByTestId('results-heated-sf')).toHaveTextContent('119,828');
    expect(screen.getByTestId('results-built-basis')).toHaveTextContent('58 homes averaging 2,066 heated sq ft');

    fireEvent.click(screen.getByTestId('project-tab-financials'));
    expect(await screen.findByTestId('fs-basis')).toHaveTextContent('58 townhomes · 2,066 modeled heated SF per home');
    expect(source).toHaveBeenCalledTimes(1);
    expect(price).toHaveBeenCalledTimes(1);
  });

  it('LIVE-5: reopening a townhome layout recounts parking from that version and restores missing gross SF', async () => {
    const { elements, summary } = thV3ToElements({
      ...thPlan(3).data, parking: { guest_stalls: 1, guest_target: 8 },
      buildings: thPlan(3).data.buildings.map((b, i) => ({ ...b, garage_stalls: i === 0 ? 2 : 1 })),
    });
    savedPlansFixture.plans = [{
      id: 'row', parcel_id: '669046', name: 'Saved row', elements, investment: null, violations: [],
      is_favorite: false, created_at: '2026-12-12', updated_at: '2026-12-12', created_by: null,
      metrics: { siteCoveragePct: 0, achievedFAR: 0, openSpacePct: 0, zoningCompliant: true,
        totalUnits: 3, parkingRatio: 0, totalBuiltSF: 0, stallsProvided: 5, violations: [], warnings: [] },
      config: {
        parcelId: '669046', buildableArea: RECT_3857,
        zoning: { frontSetbackFt: 20, sideSetbackFt: 5, rearSetbackFt: 20 },
        designParameters: { buildingTypology: 'bar', targetFAR: 1.5,
          parking: { targetRatio: 1.5, stallWidthFt: 9, stallDepthFt: 18, aisleWidthFt: 24, adaPct: 2, evPct: 0 } },
        homePlanner: { version: 1, assignments: [], shown: 'townhome', sf: null, th: summary,
        imperviousBaseSf: null, sfOptions: {}, thOptions: {}, basis: summary.basisLine, lineage: null } },
    }];
    sfV1CandMock.mockResolvedValue({ data: cand(32), error: null });
    render(<SiteWorkspace parcel={PARCEL} />);
    await waitFor(() => expect(screen.getByTestId('layout-choice').getAttribute('data-shown')).toBe('multifamily'));
    fireEvent.click(await screen.findByRole('button', { name: 'Open Saved row' }));
    const prior = planRevision(elements, { units: 3, stalls: 5 });
    expect(screen.getByTestId('project-saved-state')).toHaveTextContent('Saved');
    expect(screen.getByTestId('project-footer')).toHaveTextContent(prior);
    fireEvent.click(screen.getByRole('button', { name: 'Save a copy' }));
    expect(savedPlansFixture.save).toHaveBeenLastCalledWith(expect.objectContaining({
      metrics: expect.objectContaining({ totalUnits: 3, totalBuiltSF: 7200, stallsProvided: 5, parkingRatio: 5 / 3 }),
    }));
    // The recounted copy has a surface-only drawing schedule and its own saved revision.
    const copy = { ...savedPlansFixture.plans[0]!, ...savedPlansFixture.save.mock.lastCall![0], name: 'Recounted', id: 'recounted' };
    expect(copy.metrics?.stallsDrawn).toBe(1);
    const updated = planRevision(copy.elements, { units: 3, stalls: 1 });
    expect(updated).not.toBe(prior);
    savedPlansFixture.plans.push(copy);
    savedPlansFixture.save.mockResolvedValueOnce(copy);
    fireEvent.click(screen.getByTestId('plan-edit'));
    fireEvent.click(screen.getByTestId('plan-save-version'));
    fireEvent.click(screen.getByTestId('plan-save-confirm'));
    await waitFor(() => expect(screen.getByTestId('project-footer')).toHaveTextContent(updated));
    fireEvent.click(screen.getByRole('button', { name: 'Open Saved row' }));
    expect(screen.getByTestId('project-footer')).toHaveTextContent(prior);
    fireEvent.click(screen.getByRole('button', { name: 'Open Recounted' }));
    expect(screen.getByTestId('project-footer')).toHaveTextContent(updated);
    expect(screen.getByTestId('project-saved-state')).toHaveTextContent('Saved');
    fireEvent.click(screen.getByTestId('project-tab-compliance'));
    const parking = await screen.findByTestId('compliance-parking');
    expect(parking).toHaveTextContent('5 stalls · 1.67 per home · 1 guest · 4 in home garages');
    expect(parking).toHaveTextContent('Requirement not evaluated');
    fireEvent.click(parking);
    expect(screen.getByTestId('compliance-evidence')).toHaveTextContent('1.67 per home');
  });

  it('2622 W Heiman: apartments place more homes, so they stay; the neighborhood is one tap away, and back', async () => {
    sfV1CandMock.mockResolvedValue({ data: cand(32), error: null });
    thV3Mock.mockResolvedValue(thPlan(3));
    render(<SiteWorkspace parcel={PARCEL} />);
    await waitFor(() => expect(screen.getByTestId('layout-choice').getAttribute('data-default')).toBe('multifamily'));
    // engine g13: the townhome search gets ~8 s inside the competition
    expect(sfV1CandMock).toHaveBeenCalledWith(669046, { th_budget_ms: 8000 });
    expect(screen.getByTestId('layout-choice').getAttribute('data-shown')).toBe('multifamily');
    expect(screen.getByTestId('layout-option-multifamily').textContent).toContain('40 homes');
    expect(screen.getByTestId('layout-option-neighborhood').textContent).toContain('32 homes');
    expect(screen.getByTestId('layout-sentence').textContent).toContain('40 apartments against the neighborhood\'s best of 32 townhomes');
    expect(thV3Mock).not.toHaveBeenCalled();
    const initialRevision = screen.getByTestId('project-footer').textContent;
    fireEvent.click(screen.getByTestId('layout-option-neighborhood'));
    await waitFor(() => expect(screen.getByTestId('layout-choice').getAttribute('data-shown')).toBe('neighborhood'));
    expect(screen.getByTestId('layout-thv3').textContent).toContain('3 townhomes on a mews');
    expect(screen.queryByTestId('layout-auto')).toBeNull();
    const before = genV2Mock.mock.calls.length;
    fireEvent.click(screen.getByTestId('layout-option-multifamily'));
    await waitFor(() => expect(screen.getByTestId('layout-choice').getAttribute('data-shown')).toBe('multifamily'));
    // Restore the previously drawn revision without solving or saving again.
    expect(genV2Mock.mock.calls.length).toBe(before);
    expect(screen.getByTestId('project-footer').textContent).toBe(initialRevision);
  });

  it('5525 Mt View Rd: the neighborhood places more homes, so it takes the sheet by itself, with the way back', async () => {
    sfV1CandMock.mockResolvedValue({ data: cand(44), error: null });
    thV3Mock.mockResolvedValue(thPlan(44));
    render(<SiteWorkspace parcel={PARCEL} />);
    await waitFor(() => expect(screen.getByTestId('layout-choice').getAttribute('data-shown')).toBe('neighborhood'));
    expect(screen.getByTestId('layout-choice').getAttribute('data-default')).toBe('neighborhood');
    expect(screen.getByTestId('layout-auto').textContent).toContain('places more homes');
    expect(screen.getByTestId('layout-sentence').textContent).toContain('44 townhomes (mews) against 40 apartments');
    fireEvent.click(screen.getByTestId('layout-auto-back'));
    await waitFor(() => expect(screen.getByTestId('layout-choice').getAttribute('data-shown')).toBe('multifamily'));
    expect(screen.queryByTestId('layout-auto')).toBeNull();
  });

  describe('opening a saved layout during startup', () => {
    beforeEach(() => {
      const { elements, summary } = thV3ToElements(thPlan(3).data);
      savedPlansFixture.plans = [{
        id: 'saved', parcel_id: '669046', name: 'Saved row', elements, investment: null, violations: [],
        is_favorite: false, created_at: '2026-12-12', updated_at: '2026-12-12', created_by: null,
        metrics: { siteCoveragePct: 0, achievedFAR: 0, openSpacePct: 0, zoningCompliant: true,
          totalUnits: 3, parkingRatio: 0, totalBuiltSF: 7200, stallsProvided: 0, violations: [], warnings: [] },
        config: {
          parcelId: '669046', buildableArea: RECT_3857,
          zoning: { frontSetbackFt: 20, sideSetbackFt: 5, rearSetbackFt: 20 },
          designParameters: { buildingTypology: 'bar', targetFAR: 1.5,
            parking: { targetRatio: 1.5, stallWidthFt: 9, stallDepthFt: 18, aisleWidthFt: 24, adaPct: 2, evPct: 0 } },
          homePlanner: { version: 1, assignments: [], shown: 'townhome', sf: null, th: summary,
            imperviousBaseSf: null, sfOptions: {}, thOptions: {}, basis: summary.basisLine, lineage: null },
        },
      }];
    });

    const openDuringCompile = async () => {
      const context = deferred<PlannerContextResponse | null>();
      compileMock.mockImplementationOnce(() => context.promise);
      const view = render(<SiteWorkspace parcel={PARCEL} />);
      await waitFor(() => expect(compileMock).toHaveBeenCalledWith(669046, 'multi_family'));
      fireEvent.click(screen.getByRole('button', { name: 'Open Saved row' }));
      return { context, view };
    };
    const saveRow = () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save a copy' }));
      expect(savedPlansFixture.save.mock.lastCall?.[0]).toMatchObject({
        parcel_id: '669046', elements: savedPlansFixture.plans[0]!.elements,
        metrics: { totalUnits: 3, totalBuiltSF: 7200 }, config: { homePlanner: { shown: 'townhome' } },
      });
    };

    it('keeps the chosen drawing and both saves across every tab, then honors Generate', async () => {
      const { context } = await openDuringCompile();
      saveRow();
      const revision = screen.getByTestId('project-revision-chip').getAttribute('title');
      expect(revision).toBeTruthy();
      fireEvent.click(screen.getByTestId('project-tab-compliance'));
      await act(async () => context.resolve(ctxResp('multi_family', 'ctx-mf')));
      expect(genV2Mock).not.toHaveBeenCalled();
      expect(screen.getByTestId('compliance-parking')).not.toHaveTextContent('60 required');
      for (const tab of ['compliance', 'overview', 'financials', 'renders', 'documents', 'planner']) {
        fireEvent.click(screen.getByTestId(`project-tab-${tab}`));
        expect(window.location.search).toContain(`projectTab=${tab}`);
        expect(screen.getByTestId('project-revision-chip').getAttribute('title')).toBe(revision);
      }
      saveRow();
      expect(savedPlansFixture.save).toHaveBeenCalledTimes(2);
      fireEvent.click(screen.getByText('Run generate'));
      await waitFor(() => expect(genV2Mock).toHaveBeenCalledWith(669046, 'ctx-mf', expect.anything()));
      await waitFor(() => expect(screen.getByTestId('project-revision-chip').getAttribute('title')).not.toBe(revision));
      fireEvent.click(screen.getByRole('button', { name: 'Save a copy' }));
      expect(savedPlansFixture.save.mock.lastCall?.[0].metrics).toMatchObject({ totalUnits: 40, totalBuiltSF: 38430 });
    });

    it('ignores an earlier solve that finishes after Open', async () => {
      const solve = deferred<MfPlanResponse>();
      genV2Mock.mockReturnValueOnce(solve.promise);
      render(<SiteWorkspace parcel={PARCEL} />);
      await waitFor(() => expect(genV2Mock).toHaveBeenCalled());
      fireEvent.click(screen.getByRole('button', { name: 'Open Saved row' }));
      await act(async () => solve.resolve(serverResp('ctx-multi_family')));
      saveRow();
    });

    it('keeps an opened apartment plan when an earlier layout comparison favors townhomes', async () => {
      const comparison = deferred<Awaited<ReturnType<typeof sfV1CandMock>>>();
      sfV1CandMock.mockReturnValueOnce(comparison.promise);
      const saved = savedPlansFixture.plans[0]!;
      const { elements, metrics } = mfPlanToElements(serverResp('ctx-saved'));
      const config = { ...saved.config };
      delete config.homePlanner;
      savedPlansFixture.plans = [{ ...saved, elements, metrics, config }];
      render(<SiteWorkspace parcel={PARCEL} />);
      await waitFor(() => expect(sfV1CandMock).toHaveBeenCalled());
      fireEvent.click(screen.getByRole('button', { name: 'Open Saved row' }));
      await act(async () => comparison.resolve({ data: cand(44), error: null }));
      expect(thV3Mock).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Save a copy' }));
      expect(savedPlansFixture.save.mock.lastCall?.[0].elements).toEqual(elements);
    });

    it.each(['comparison', 'site geometry'])('ignores a flood hold when the earlier %s arrives after Open', async pending => {
      const comparison = deferred<Awaited<ReturnType<typeof sfV1CandMock>>>();
      const site = deferred<Awaited<ReturnType<typeof sfV1SiteMock>>>();
      sfV1CandMock.mockReturnValueOnce(comparison.promise);
      sfV1SiteMock.mockReturnValue(site.promise);
      const reason = 'floodplain leaves no buildable piece';
      const skipped = { data: { status: 'skipped', reason, ogc_fid: 669046 }, error: null };
      render(<SiteWorkspace parcel={PARCEL} />);
      await waitFor(() => expect(sfV1CandMock).toHaveBeenCalled());
      if (pending === 'site geometry') {
        await act(async () => comparison.resolve(skipped));
        expect(sfV1SiteMock).toHaveBeenCalledWith(669046, null);
      }
      fireEvent.click(screen.getByRole('button', { name: 'Open Saved row' }));
      const chip = () => screen.getByTestId('project-revision-chip');
      const revision = chip().getAttribute('title');
      expect(chip()).toHaveTextContent('Saved revision');
      if (pending === 'comparison') await act(async () => comparison.resolve(skipped));
      await act(async () => site.resolve({
        nobuildWkt: null, heldAcres: 9.98, siteAcres: 0, floodHold: 'sfha', reason,
        holdWkt: 'POLYGON((1727000 670000,1727300 670000,1727300 670300,1727000 670300,1727000 670000))',
      }));
      expect(chip().getAttribute('title')).toBe(revision);
      expect(chip()).toHaveTextContent('Saved revision');
      expect(screen.queryByTestId('engine-working')).toBeNull();
      expect(screen.queryByTestId('layout-choice')).toBeNull();
      if (pending === 'comparison') expect(sfV1SiteMock).not.toHaveBeenCalled();
      saveRow();
    });

    it('still draws the next parcel automatically', async () => {
      const { context, view } = await openDuringCompile();
      await act(async () => context.resolve(ctxResp('multi_family', 'ctx-mf')));
      const next = ctxResp('multi_family', 'ctx-next');
      next.context.parcel_ogc_fid = 669047;
      next.solver_brief.parcel_ogc_fid = 669047;
      compileMock.mockResolvedValue(next);
      genV2Mock.mockResolvedValueOnce({ ...serverResp('ctx-next'), parcel_ogc_fid: 669047 });
      view.rerender(<SiteWorkspace parcel={{ ...(PARCEL as object), ogc_fid: 669047, id: '669047' } as never} />);
      await waitFor(() => expect(genV2Mock).toHaveBeenCalledWith(669047, 'ctx-next', expect.anything()));
    });

    it('ignores Open for another parcel without suppressing the default', async () => {
      savedPlansFixture.plans[0]!.parcel_id = '669047';
      const { context } = await openDuringCompile();
      expect(screen.queryByTestId('project-revision-chip')).toBeNull();
      await act(async () => context.resolve(ctxResp('multi_family', 'ctx-mf')));
      expect(genV2Mock).toHaveBeenCalledWith(669046, 'ctx-mf', expect.anything());
    });

    it('still blocks a rejected use and draws after an explicit use switch', async () => {
      const { context } = await openDuringCompile();
      await act(async () => context.resolve(ctxResp('multi_family', 'ctx-blocked', { generation_allowed: false })));
      expect(screen.getByText('Generation blocked by legal or physical constraints')).toBeTruthy();
      fireEvent.click(screen.getByText('Run generate'));
      expect(genV2Mock).not.toHaveBeenCalled();
      fireEvent.change(screen.getByRole('combobox'), { target: { value: 'single_family' } });
      await waitFor(() => expect(genSfMock).toHaveBeenCalled());
    });

    const renderHouseParcel = () => {
      permittedUsesMock.mockResolvedValue(['single_family']);
      const { elements, summary } = sfV1ToElements(delk.deep as unknown as SfV1Response);
      const saved = savedPlansFixture.plans[0]!;
      savedPlansFixture.plans = [{ ...saved, elements, metrics: null, config: { ...saved.config,
        homePlanner: { ...saved.config.homePlanner!, sf: summary, th: null, shown: 'deep search' } } }];
      render(<SiteWorkspace parcel={{ ...(PARCEL as object), zoning: 'RS5' } as never} />);
    };

    it('retires a by-right draw awaiting its site layers before Open', async () => {
      const site = deferred<Awaited<ReturnType<typeof sfV1SiteMock>>>();
      const context = ctxResp('single_family', 'ctx-house');
      context.context.legal.zoning_base = 'RS5';
      compileMock.mockResolvedValue(context);
      sfV1PlanMock.mockResolvedValue({ status: 'done', lots: 0, ogc_fid: 669046, basis: 'by_right' });
      sfV1SiteMock.mockReturnValue(site.promise);
      renderHouseParcel();
      await waitFor(() => expect(sfV1SiteMock).toHaveBeenCalledWith(669046, null));
      fireEvent.click(screen.getByRole('button', { name: 'Open Saved row' }));
      const revision = screen.getByTestId('project-revision-chip').getAttribute('title');
      await act(async () => site.resolve(null));
      expect(sfV1CandMock).not.toHaveBeenCalled();
      expect(screen.getByTestId('project-revision-chip').getAttribute('title')).toBe(revision);
      fireEvent.click(screen.getByRole('button', { name: 'Save a copy' }));
      expect(savedPlansFixture.save.mock.lastCall?.[0].elements).toEqual(savedPlansFixture.plans[0]!.elements);
    });

    it('shows the failed-context warning without replacing a saved house plan with a fallback', async () => {
      const context = deferred<PlannerContextResponse | null>();
      compileMock.mockImplementationOnce(() => context.promise);
      renderHouseParcel();
      await waitFor(() => expect(compileMock).toHaveBeenCalledWith(669046, 'single_family'));
      fireEvent.click(screen.getByRole('button', { name: 'Open Saved row' }));
      await act(async () => context.resolve(null));
      expect(screen.getByTestId('compile-blocked-banner')).toHaveTextContent('The zoning context compile failed');
      expect(sfV1PlanMock).not.toHaveBeenCalled();
      const retry = ctxResp('single_family', 'ctx-retry');
      retry.context.legal.zoning_base = 'RS5';
      compileMock.mockResolvedValue(retry);
      fireEvent.click(screen.getByText('Retry context'));
      await waitFor(() => expect(compileMock).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(sfV1PlanMock).toHaveBeenCalled());
    });

    it('retains the timeout warning and lifts it on late success without redrawing', async () => {
      vi.useFakeTimers();
      try {
        const context = deferred<PlannerContextResponse | null>();
        compileMock.mockImplementationOnce(() => context.promise);
        render(<SiteWorkspace parcel={PARCEL} />);
        await act(async () => vi.advanceTimersByTimeAsync(0));
        expect(compileMock).toHaveBeenCalledWith(669046, 'multi_family');
        fireEvent.click(screen.getByRole('button', { name: 'Open Saved row' }));
        await act(async () => vi.advanceTimersByTimeAsync(12000));
        expect(screen.getByText(/Retry context|Retry now/)).toBeTruthy();
        await act(async () => context.resolve(ctxResp('multi_family', 'ctx-late')));
        expect(screen.queryByText(/Retry context|Retry now/)).toBeNull();
        expect(genV2Mock).not.toHaveBeenCalled();
        saveRow();
      } finally {
        vi.useRealTimers();
      }
    });
  });

  it('0 Todd Preis Dr: the competition skipped for the floodplain; the hold goes on the sheet beside the apartments and the panel says so', async () => {
    sfV1CandMock.mockResolvedValue({ data: { status: 'skipped', reason: 'floodplain leaves no buildable piece', ogc_fid: 669046 }, error: null });
    sfV1SiteMock.mockResolvedValue({
      nobuildWkt: null, heldAcres: 9.98, siteAcres: 0, floodHold: 'sfha', reason: 'floodplain leaves no buildable piece',
      holdWkt: 'POLYGON((1727000 670000,1727300 670000,1727300 670300,1727000 670300,1727000 670000))',
    });
    render(<SiteWorkspace parcel={PARCEL} />);
    await waitFor(() => expect(screen.getByTestId('layout-choice').getAttribute('data-flood-hold')).toBe('true'));
    expect(screen.getByTestId('layout-choice').getAttribute('data-default')).toBe('multifamily');
    expect(screen.getByTestId('layout-option-multifamily').textContent).toContain('in the flood hazard area');
    expect(screen.getByTestId('layout-sentence').textContent).toContain('40 apartments stand in it');
    // the site layers are asked for so the hold is hatched over the multifamily plan
    await waitFor(() => expect(sfV1SiteMock).toHaveBeenCalledWith(669046, null));
    await waitFor(() => expect((window as unknown as { __planEvidence?: { layout?: { holdOnSheet?: boolean } } }).__planEvidence?.layout?.holdOnSheet).toBe(true));
    expect(screen.getByTestId('layout-choice').getAttribute('data-shown')).toBe('multifamily');
    expect(thV3Mock).not.toHaveBeenCalled();
  });

  it('a neighborhood that fails a code test never takes the sheet, however many homes', async () => {
    sfV1CandMock.mockResolvedValue({ data: { ...cand(60), best_buildable: false, best_code_fails: ['alley.street_to_street'], verdict: 'the best plan fails a code test: not buildable as drawn' }, error: null });
    render(<SiteWorkspace parcel={PARCEL} />);
    await waitFor(() => expect(screen.getByTestId('layout-sentence').textContent).toContain('fails a code test'));
    expect(screen.getByTestId('layout-choice').getAttribute('data-shown')).toBe('multifamily');
    expect(thV3Mock).not.toHaveBeenCalled();
  });
});

describe('SiteWorkspace: enterprise trust gate (no context → no massing)', () => {
  it('a FAILED compile blocks the canvas outright — no generator runs — and Retry recompiles into a real plan', async () => {
    // Deterministic per-use mock: every multi_family compile fails until the
    // Retry click flips the switch. (The HBU strip issues additional
    // compiles; in production they share the promise cache, but the mock
    // bypasses it, so attempt-counting would race.)
    let failMf = true;
    compileMock.mockImplementation(async (_fid, use) => {
      if (use !== 'multi_family') return new Promise<never>(() => undefined); // irrelevant use stays pending
      return failMf ? null : ctxResp('multi_family', 'ctx-recovered');
    });

    render(<SiteWorkspace parcel={PARCEL} />);

    // The failed compile (compilePlannerContext already retried internally)
    // blocks massing — the Retry screen renders and NOTHING is generated:
    // not the v2 server path, not the context-free legacy generator, not the
    // worker on default assumptions.
    await waitFor(() =>
      expect(screen.getByText('Massing blocked — zoning context unavailable')).toBeTruthy());
    expect(genV2Mock).not.toHaveBeenCalled();
    expect(genLegacyMock).not.toHaveBeenCalled();
    expect(optimizeSiteMock).not.toHaveBeenCalled();

    // An explicit Generate click while blocked must also refuse.
    fireEvent.click(screen.getByText('Run generate'));
    expect(genV2Mock).not.toHaveBeenCalled();
    expect(genLegacyMock).not.toHaveBeenCalled();
    expect(optimizeSiteMock).not.toHaveBeenCalled();

    // Retry → fresh compile succeeds → the block lifts and the plan renders
    // on the recovered context (and only on it).
    failMf = false;
    fireEvent.click(screen.getByText('Retry context compile'));
    await waitFor(() =>
      expect(genV2Mock).toHaveBeenCalledWith(669046, 'ctx-recovered', expect.anything()));
    expect(screen.queryByText('Massing blocked — zoning context unavailable')).toBeNull();
    expect(genLegacyMock).not.toHaveBeenCalled();
  });
});

describe('SiteWorkspace: pinned best-effort edits render with loud violations', () => {
  it('an edit that exceeds a cap still renders — the breach is a red violation in the auto-opened Flags dock, never a frozen canvas', async () => {
    compileMock.mockImplementation(async () => ctxResp('multi_family', 'ctx-mf'));
    genV2Mock.mockImplementation(async (_fid, ctxId) => ({
      ...serverResp(ctxId),
      flags: [
        'impervious_coverage_exceeded_pinned',
        'pinned_best_effort_v1',
        'parking_caps_units_below_program_min',
      ],
    }));

    render(<SiteWorkspace parcel={PARCEL} />);

    // The solve RENDERED (server generation succeeded)…
    await waitFor(() => expect(genV2Mock).toHaveBeenCalledWith(669046, 'ctx-mf', expect.anything()));
    // …and the exceeded cap surfaced as an error violation, which auto-opens
    // the Flags dock showing the red violation chip AND the generator's own
    // flag row (both carry the plain-language cap text — that's by design).
    await waitFor(() => expect(screen.getByText('impervious_coverage_exceeded')).toBeTruthy());
    expect(screen.getAllByText(/impervious area over the impervious-coverage cap/).length).toBeGreaterThanOrEqual(2);
  });
});

describe('SiteWorkspace: failed server plan → error card, never the improvised worker plan (order-6 item 5c)', () => {
  it('when the server generators are unreachable, the error card names the cause + Retry — and Retry re-solves into a real plan', async () => {
    compileMock.mockImplementation(async () => ctxResp('multi_family', 'ctx-mf'));
    genV2Mock.mockResolvedValue(null);     // v2 RPC unreachable
    genLegacyMock.mockResolvedValue(null); // legacy unreachable too

    render(<SiteWorkspace parcel={PARCEL} />);

    // Eric-decided (5c): the worker's improvised corner plan NEVER stands in
    // for a failed server solve — the card says what failed instead.
    const card = await screen.findByTestId('server-plan-error');
    expect(card.textContent).toContain('The massing service did not respond');
    expect(optimizeSiteMock).not.toHaveBeenCalled();

    // Retry with the service back → the real server plan renders.
    genV2Mock.mockResolvedValue(serverResp('ctx-mf'));
    fireEvent.click(screen.getByTestId('server-plan-retry'));
    await waitFor(() => expect(screen.queryByTestId('server-plan-error')).toBeNull());
    // 2026-09-04: the lineage sits inside the collapsed plan-basis row — open it
    fireEvent.click(await screen.findByTestId('plan-basis-toggle'));
    await waitFor(() => expect(screen.getByText('Context applied')).toBeTruthy());
    expect(optimizeSiteMock).not.toHaveBeenCalled();
  });
});

describe('SiteWorkspace: saved candidates keep their stored context', () => {
  it('viewing uses the candidate\'s STORED context id; "Regenerate with current context" is the explicit path to today\'s', async () => {
    compileMock.mockImplementation(async () => ctxResp('multi_family', 'ctx-mf'));
    listCandidatesMock.mockResolvedValue([{
      id: 'cand-older',
      createdAt: '2026-07-10T10:00:00Z',
      seed: 7,
      pins: [],
      parentId: null,
      metrics: { units_est: 75, stalls: 52, far: 0.7, gfa_sqft: 0 },
      contextId: 'ctx-old',
      contextHash: 'hash-ctx-old',
    }]);

    render(<SiteWorkspace parcel={PARCEL} />);

    // Auto-plan generated on the ACTIVE snapshot
    await waitFor(() => expect(genV2Mock).toHaveBeenCalledWith(669046, 'ctx-mf', expect.anything()));

    // Schemes live in the docked tab now (3b) — open it
    fireEvent.click(screen.getByTestId('dock-tab-schemes'));

    // The older candidate is flagged and offers the explicit action
    const regenBtn = await screen.findByText('Regenerate with current context');
    expect(screen.getByTitle(/Saved under an older context version/)).toBeTruthy();

    // VIEW → deterministic re-render under its stored context, not today's
    genV2Mock.mockClear();
    fireEvent.click(screen.getByText('75 u'));
    await waitFor(() => expect(genV2Mock).toHaveBeenCalledWith(
      669046, 'ctx-old', expect.objectContaining({ seed: 7, persist: false })));
    expect(genV2Mock).not.toHaveBeenCalledWith(669046, 'ctx-mf', expect.anything());

    // REGENERATE → a NEW candidate under the active context, descended from it
    genV2Mock.mockClear();
    fireEvent.click(regenBtn);
    await waitFor(() => expect(genV2Mock).toHaveBeenCalledWith(
      669046, 'ctx-mf', expect.objectContaining({ seed: 7, parentId: 'cand-older', persist: true })));
  });
});

describe('SiteWorkspace: option opening is revision-safe', () => {
  const choices = [
    { id: 'first', createdAt: '2026-07-10', seed: 1, pins: [], parentId: null, metrics: { units_est: 40, stalls: 60, gfa_sqft: 38430 }, contextId: 'ctx-first', contextHash: null },
    { id: 'meharry', createdAt: '2026-07-11', seed: 20, pins: [], parentId: null, metrics: { units_est: 35, stalls: 49, gfa_sqft: 32375 }, contextId: null, contextHash: null },
    { id: 'latest', createdAt: '2026-07-12', seed: 21, pins: [], parentId: null, metrics: { units_est: 40, stalls: 60, gfa_sqft: 38430 }, contextId: 'ctx-latest', contextHash: null },
  ];
  it('opens a stable Option 20 snapshot without re-solving and shares its revision across tabs', async () => {
    compileMock.mockImplementation(async () => ctxResp('multi_family', 'ctx-mf'));
    const archived={...choices[1]!,archivedOptionNumber:20,contextId:'ctx-archive'};
    listCandidatesMock.mockResolvedValue([...choices.filter(c=>c.id!==archived.id),archived]);
    const payload=serverResp('ctx-archive');
    readArchiveMock.mockResolvedValue({...payload,metrics:{...payload.metrics,units_est:35,gfa_sqft:32375,stalls:49}} as MfPlanResponse);
    render(<SiteWorkspace parcel={PARCEL} />);
    const select=await screen.findByTestId('project-option');
    await waitFor(()=>expect(screen.getByTestId('project-revision-chip')).toBeTruthy());
    const generationCalls=genV2Mock.mock.calls.length;
    fireEvent.change(select,{target:{value:archived.id}});
    await waitFor(()=>expect(screen.queryByTestId('option-replay-status')).toBeNull());
    expect((select as HTMLSelectElement).value).toBe(archived.id);
    expect((select as HTMLSelectElement).selectedOptions[0]!.label).toBe('Option 20');
    expect(readArchiveMock).toHaveBeenCalledWith(669046,expect.objectContaining({id:archived.id}));
    expect(genV2Mock).toHaveBeenCalledTimes(generationCalls);
    const revision=screen.getByTestId('project-revision-chip').getAttribute('title');
    for(const tab of ['financials','compliance','documents']){
      fireEvent.click(screen.getByTestId(`project-tab-${tab}`));
      expect(screen.getByTestId('project-revision-chip').getAttribute('title')).toBe(revision);
    }
  });

  it('does not substitute a new design if the immutable drawing is temporarily unavailable', async () => {
    compileMock.mockImplementation(async () => ctxResp('multi_family', 'ctx-mf'));
    const archived={...choices[1]!,archivedOptionNumber:20,contextId:'ctx-archive'};
    listCandidatesMock.mockResolvedValue([archived,choices[0]!]);
    readArchiveMock.mockResolvedValue(null);
    render(<SiteWorkspace parcel={PARCEL} />);
    const select=await screen.findByTestId('project-option');
    await waitFor(()=>expect(screen.getByTestId('project-revision-chip')).toBeTruthy());
    const revision=screen.getByTestId('project-revision-chip').getAttribute('title');
    const callCount=genV2Mock.mock.calls.length;
    fireEvent.change(select,{target:{value:archived.id}});
    await waitFor(()=>expect(screen.getByTestId('option-replay-status').textContent).toContain('The saved drawing could not be read'));
    expect((select as HTMLSelectElement).value).not.toBe(archived.id);
    expect(screen.getByTestId('project-revision-chip').getAttribute('title')).toBe(revision);
    expect(genV2Mock).toHaveBeenCalledTimes(callCount);
  });

  it('keeps a 76-unit legacy replay off the archived 35-unit option', async () => {
    const legacy = deferred<MfPlanResponse>();
    compileMock.mockImplementation(async () => ctxResp('multi_family', 'ctx-mf'));
    listCandidatesMock.mockResolvedValue(choices);
    genLegacyMock.mockImplementation(() => legacy.promise);
    render(<SiteWorkspace parcel={PARCEL} />);
    const select = await screen.findByTestId('project-option');
    await waitFor(() => expect(screen.getByTestId('project-revision-chip')).toBeTruthy());
    const previousRevision = screen.getByTestId('project-revision-chip').getAttribute('title');
    fireEvent.change(select, { target: { value: 'meharry' } });
    expect(screen.getByTestId('option-replay-status').textContent).toMatch(/Opening Option.*previous drawing/);
    fireEvent.click(screen.getByTestId('project-tab-documents'));
    expect((screen.getByTestId('documents-om-generate') as HTMLButtonElement).disabled).toBe(true);
    const fallback = serverResp('legacy');
    await act(async () => { legacy.resolve({ ...fallback, metrics: { ...fallback.metrics, units_est: 76, gfa_sqft: 72886, stalls: 29 } } as MfPlanResponse); });
    expect(screen.getByTestId('option-replay-status').textContent).toContain('35 saved, 76 returned');
    expect(screen.getByTestId('project-revision-chip').getAttribute('title')).toBe(previousRevision);
    expect((select as HTMLSelectElement).value).not.toBe('meharry');
  });

  it('retains the same unsaved identity on the 49 to 56 stall audit replay', async () => {
    compileMock.mockImplementation(async () => ctxResp('multi_family', 'ctx-mf'));
    listCandidatesMock.mockResolvedValue(choices);
    const replay=serverResp('legacy');
    genLegacyMock.mockResolvedValue({ ...replay, metrics: { ...replay.metrics, units_est: 35, gfa_sqft: 32375, stalls: 56 } } as MfPlanResponse);
    render(<SiteWorkspace parcel={PARCEL} />);
    const select=await screen.findByTestId('project-option') as HTMLSelectElement;
    await screen.findByTestId('project-revision-chip');
    const rev=screen.getByTestId('project-revision-chip').getAttribute('title');
    const initial=select.value;
    fireEvent.change(select,{target:{value:'meharry'}});
    await waitFor(()=>expect(screen.getByTestId('option-replay-status').textContent).toMatch(/49 saved, 56 returned/));
    for (const tab of ['financials','compliance','documents']) {
      fireEvent.click(screen.getByTestId(`project-tab-${tab}`));
      expect(screen.getByTestId('project-revision-chip').getAttribute('title')).toBe(rev);
      expect(select.value).toBe(initial);
      expect(screen.getByTestId('project-footer').textContent).toContain('Current plan (not a saved option)');
    }
  });

  it('keeps even a count-matching legacy replay separate and unpriced', async () => {
    compileMock.mockImplementation(async () => ctxResp('multi_family', 'ctx-mf'));
    listCandidatesMock.mockResolvedValue(choices);
    const fallback = serverResp('legacy');
    genLegacyMock.mockResolvedValue({ ...fallback, metrics: { ...fallback.metrics, units_est: 35, gfa_sqft: 32375, stalls: 49 } } as MfPlanResponse);
    render(<SiteWorkspace parcel={PARCEL} />);
    const select = await screen.findByTestId('project-option');
    await waitFor(() => expect(screen.getByTestId('project-revision-chip')).toBeTruthy());
    fireEvent.change(select, { target: { value: 'meharry' } });
    await waitFor(() => expect(screen.getByTestId('option-replay-status').textContent).toContain('shown separately as an unpriced study'));
    expect((select as HTMLSelectElement).value).toBe('');
    expect(screen.getByTestId('project-footer').textContent).toContain('Unpriced study');
    fireEvent.click(screen.getByTestId('project-tab-financials'));
    expect(screen.getByTestId('financials-draw-plan').getAttribute('data-design')).toBe('incomplete');
  });

  it('contains a missing Building Stack chunk and keeps the plan revision open', async () => {
    compileMock.mockImplementation(async () => ctxResp('multi_family', 'ctx-mf'));
    stackError.current = new ChunkLoadError('building stack', new Error('missing'), true, null);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      render(<SiteWorkspace parcel={PARCEL} />);
      const trigger = await screen.findByTestId('open-building-stack');
      const revision = screen.getByTestId('project-revision-chip').getAttribute('title');
      fireEvent.click(trigger);
      expect(await screen.findByTestId('planner-stale-release')).toBeTruthy();
      expect(screen.getByTestId('project-revision-chip').getAttribute('title')).toBe(revision);
      fireEvent.click(screen.getByTestId('planner-error-back-2d'));
      expect(screen.queryByTestId('planner-stale-release')).toBeNull();
      expect(screen.getByTestId('project-revision-chip').getAttribute('title')).toBe(revision);
    } finally { log.mockRestore(); }
  });

  it('only publishes the newest selected option when responses arrive out of order', async () => {
    const first = deferred<MfPlanResponse>();
    const latest = deferred<MfPlanResponse>();
    compileMock.mockImplementation(async () => ctxResp('multi_family', 'ctx-mf'));
    listCandidatesMock.mockResolvedValue(choices);
    genV2Mock.mockImplementation(async (_fid, ctxId) => ctxId === 'ctx-first' ? first.promise : ctxId === 'ctx-latest' ? latest.promise : serverResp(ctxId));
    render(<SiteWorkspace parcel={PARCEL} />);
    const select = await screen.findByTestId('project-option');
    await waitFor(() => expect(screen.getByTestId('project-revision-chip')).toBeTruthy());
    fireEvent.change(select, { target: { value: 'first' } });
    fireEvent.change(select, { target: { value: 'latest' } });
    await act(async () => { latest.resolve(serverResp('ctx-latest')); });
    expect((select as HTMLSelectElement).value).toBe('latest');
    const revision = screen.getByTestId('project-revision-chip').getAttribute('title');
    await act(async () => { first.resolve(serverResp('ctx-first')); });
    expect((select as HTMLSelectElement).value).toBe('latest');
    expect(screen.getByTestId('project-revision-chip').getAttribute('title')).toBe(revision);
  });
});

describe('SiteWorkspace: a permitted use no engine draws stops before the compiler (the scope\'s P0.3, 2026-11-09)', () => {
  it('1360 Brick Church Pike (CL): picking commercial shows the capacity card and the unsupported-use note; nothing compiles or solves for it', async () => {
    permittedUsesMock.mockResolvedValue(['multi_family', 'commercial', 'industrial']);
    const dMf = deferred<PlannerContextResponse | null>();
    compileMock.mockImplementation(() => dMf.promise);
    render(<SiteWorkspace parcel={{ ...PARCEL, zoning: 'CL', max_far: 0.6, max_impervious_coverage_pct: 90, min_rear_setback_ft: 20 } as never} />);
    await waitFor(() => expect(compileMock).toHaveBeenCalledWith(669046, 'multi_family'));
    compileMock.mockClear();

    fireEvent.change(await screen.findByRole('combobox'), { target: { value: 'commercial' } });

    const note = await screen.findByTestId('unsupported-use-note');
    expect(note.textContent).toContain('Commercial is permitted here, but no massing engine draws commercial geometry yet');
    expect(note.textContent).toContain('multi-family is permitted here, with conditions');
    expect(screen.getByTestId('unsupported-use').textContent).toMatch(/60,000|FAR/);
    expect(compileMock).not.toHaveBeenCalledWith(669046, 'commercial');
    expect(genV2Mock).not.toHaveBeenCalled();
    expect(genSfMock).not.toHaveBeenCalled();

    // back to a residential use: the compile runs again, the note is gone
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'multi_family' } });
    await waitFor(() => expect(compileMock).toHaveBeenCalledWith(669046, 'multi_family'));
    expect(screen.queryByTestId('unsupported-use-note')).toBeNull();
  });
});

describe('SiteWorkspace: an SP parcel whose ordinance is not loaded is a terminal state with the bill number (2026-11-09)', () => {
  it('4225 Stammer Pl (SP): the card names BL2012-306, nothing compiles, no solver runs', async () => {
    permittedUsesMock.mockResolvedValue({
      status: 'sp_ordinance_not_loaded', district: 'SP', ordinance: 'BL2012-306', case_no: '2005SP-099-001',
      reason: 'Specific Plan: uses and standards are set by BL2012-306 (2005SP-099-001), not the base code; that ordinance is not loaded, so no as-of-right use can be resolved from the district alone',
      as_of_right: { commercial: null, industrial: null, two_family: null, multi_family: null, single_family: null },
    } as never);
    render(<SiteWorkspace parcel={{ ...PARCEL, zoning: 'SP' } as never} />);
    const card = await screen.findByTestId('sp-ordinance');
    expect(card.textContent).toContain('BL2012-306 (2005SP-099-001), which is not loaded');
    expect(card.textContent).toContain('no as-of-right use can be resolved from the district alone');
    await new Promise(r => setTimeout(r, 50));
    expect(compileMock).not.toHaveBeenCalled();
    expect(genV2Mock).not.toHaveBeenCalled();
    expect(genSfMock).not.toHaveBeenCalled();
    expect(screen.getByTestId('context-no-context-reason').textContent).toContain('BL2012-306');
  });
});

describe('SiteWorkspace: a failed massing context does not curtain the by-right answer (0 W Trinity Ln, the cohort retest 2026-11-09)', () => {
  it('on an RS parcel the by-right generator still runs and the block is a banner over its result', async () => {
    permittedUsesMock.mockResolvedValue(['single_family']);
    compileMock.mockImplementation(async () => null);
    sfV1PlanMock.mockResolvedValue({
      status: 'done', lots: 1, basis: 'by_right', ogc_fid: 669046, lot_kinds: ['standard'], fails: [], tests: {},
      lots_wkt: 'GEOMETRYCOLLECTION(POLYGON((1727000 670000,1727140 670000,1727140 670290,1727000 670290,1727000 670000)))',
    });
    render(<SiteWorkspace parcel={{ ...(PARCEL as object), zoning: 'RS5' } as never} />);
    await waitFor(() => expect(sfV1PlanMock).toHaveBeenCalled());
    const banner = await screen.findByTestId('compile-blocked-banner');
    expect(banner.textContent).toContain('The zoning context compile failed for this parcel.');
    expect(banner.textContent).toContain('The by-right result below is complete');
    expect(screen.queryByText(/Massing blocked — zoning context unavailable/)).toBeNull();
    expect(genV2Mock).not.toHaveBeenCalled();
  });
});

describe('SiteWorkspace: the by-right generator raising an error is shown as one, with nothing substituted (8192 Charlotte Pike, 2026-11-10)', () => {
  it('shows the engine error in the panel and never falls through to a legacy generator', async () => {
    permittedUsesMock.mockResolvedValue(['single_family']);
    const sf = ctxResp('single_family', 'ctx-sf');
    (sf as unknown as { context: Record<string, unknown> }).context = {
      ...(sf as unknown as { context: Record<string, unknown> }).context,
      legal: { permitted_as_of_right: true, zoning_base: 'R40', confidence: 'high' },
    };
    compileMock.mockImplementation(async () => sf);
    sfV1PlanMock.mockResolvedValue({ status: 'error', error: 'division by zero', ogc_fid: 669046 });
    render(<SiteWorkspace parcel={{ ...(PARCEL as object), zoning: 'R40' } as never} />);
    const err = await screen.findByTestId('sfv1-error');
    expect(err.textContent).toContain('The by-right generator failed on this parcel: division by zero');
    expect(genSfMock).not.toHaveBeenCalled();
    expect(genV2Mock).not.toHaveBeenCalled();
  });
});

describe('SiteWorkspace: the drawing has the screen (the owner, 2026-11-12)', () => {
  it('opens with the inspector and the schedule closed, and remembers when they are opened', async () => {
    localStorage.removeItem('pp.inspector');
    localStorage.removeItem('pp.dock');
    render(<SiteWorkspace parcel={PARCEL} />);
    const toggle = await screen.findByTestId('inspector-toggle');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByTestId('dock').getAttribute('data-open')).toBe('false');
    fireEvent.click(toggle);
    expect(screen.getByTestId('inspector-toggle').getAttribute('aria-expanded')).toBe('true');
    expect(localStorage.getItem('pp.inspector')).toBe('open');
    // a tab opens its panel; pressed again, it closes it
    fireEvent.click(screen.getByTestId('dock-tab-tabulation'));
    expect(screen.getByTestId('dock').getAttribute('data-open')).toBe('true');
    expect(localStorage.getItem('pp.dock')).toBe('open');
    fireEvent.click(screen.getByTestId('dock-tab-tabulation'));
    expect(screen.getByTestId('dock').getAttribute('data-open')).toBe('false');
  });
});

describe('SiteWorkspace saved house planner versions', () => {
  it('replaces the version ledger on reopen so locks and choices never leak across schemes', async () => {
    const { elements, summary } = sfV1ToElements(delk.deep as unknown as SfV1Response);
    const assignment = (designId: string, lock: boolean) => ({
      designId, lock, scope: 'detached' as const, kind: 'concept' as const, intent: 'study' as const,
      lotLabel: 'Lot 1', lotCentre: [-9664675.48, 4325110.24] as [number, number], lotAreaSf: 5367,
    });
    const snapshot = (id: string, designId: string, lock: boolean) => ({
      id, parcel_id: '669046', name: id, elements, metrics: null, investment: null, violations: [],
      config: { homePlanner: { version: 1, assignments: [assignment(designId, lock)], shown: 'deep search', sf: summary,
        th: null, imperviousBaseSf: 1200, sfOptions: {}, thOptions: {}, basis: 'Saved house scheme', lineage: null } },
    }) as SavedSitePlan;
    savedPlansFixture.plans = [snapshot('Version A', 'tn-court-cottage-v1', false), snapshot('Version B', 'tn-narrow-infill-v1', true)];
    render(<SiteWorkspace parcel={{ ...(PARCEL as object), zoning: 'RS15' } as never} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Version B' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save a copy' }));
    expect(savedPlansFixture.save).toHaveBeenLastCalledWith(expect.objectContaining({ config: expect.objectContaining({
      homePlanner: expect.objectContaining({ shown: 'deep search', assignments: [assignment('tn-narrow-infill-v1', true)] }),
    }) }));
    fireEvent.click(screen.getByRole('button', { name: 'Open Version A' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save a copy' }));
    expect(savedPlansFixture.save).toHaveBeenLastCalledWith(expect.objectContaining({ config: expect.objectContaining({
      homePlanner: expect.objectContaining({ assignments: [assignment('tn-court-cottage-v1', false)] }),
    }) }));
  });
});

describe('SiteWorkspace save version baselines', () => {
  const fid = '669046';
  const baselineKey = 'pp:impact-baseline:' + fid;
  const savedOptions = () => {
    const { elements, summary } = sfV1ToElements(delk.deep as unknown as SfV1Response);
    const snapshot = (id: string, siteAcres: number) => ({
      id, parcel_id: fid, name: id, elements: [...elements], metrics: null, investment: null, violations: [],
      config: { homePlanner: { version: 1, assignments: [], shown: 'deep search', sf: { ...summary, siteAcres },
        th: null, imperviousBaseSf: 1200, sfOptions: {}, thOptions: {}, basis: id, lineage: null } },
    }) as SavedSitePlan;
    return [snapshot('Version A', 1), snapshot('Version B', 2)] as const;
  };
  const save = () => {
    fireEvent.click(screen.getByTestId('plan-save-version'));
    fireEvent.click(screen.getByTestId('plan-save-confirm'));
  };

  it('saves the takeoff from the click, even after a different scheme is opened', async () => {
    const [a, b] = savedOptions();
    const pending = deferred<SavedSitePlan | null>();
    savedPlansFixture.plans = [a, b];
    savedPlansFixture.save.mockReturnValueOnce(pending.promise);
    localStorage.removeItem(baselineKey);

    render(<SiteWorkspace parcel={{ ...(PARCEL as object), zoning: 'RS15' } as never} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Version A' }));
    fireEvent.click(screen.getByTestId('plan-edit'));
    save();
    expect(savedPlansFixture.save).toHaveBeenCalledWith(expect.objectContaining({ config: expect.objectContaining({
      homePlanner: expect.objectContaining({ sf: expect.objectContaining({ siteAcres: 1 }) }),
    }) }));
    fireEvent.click(screen.getByRole('button', { name: 'Open Version B' }));
    await act(async () => pending.resolve(a));

    expect(JSON.parse(localStorage.getItem(baselineKey) ?? '{}')).toMatchObject({ parcel: fid, sheet: { kind: 'sf', siteAcres: 1 } });
    expect(screen.queryByText(/^Saved as /)).toBeNull();
  });

  // audit 12-10: Escape returned to the map with a draft on the sheet. The key is the workspace's now: it leaves an
  // empty sheet at once, closes an open panel before anything else, and asks before leaving a plan that is not saved.
  it('Escape leaves an empty sheet, closes the open panel first, and asks before leaving an unsaved plan', async () => {
    const [a] = savedOptions();
    savedPlansFixture.plans = [a];
    const onClose = vi.fn();
    const { unmount } = render(<SiteWorkspace parcel={{ ...(PARCEL as object), zoning: 'RS15' } as never} onClose={onClose} />);
    const open = await screen.findByRole('button', { name: 'Open Version A' });
    expect(screen.queryByTestId('project-saved-state')).toBeNull();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    onClose.mockClear();

    // this fixture's version opens with the header reading Draft, which is the state that asks
    fireEvent.click(open);
    await waitFor(() => expect(screen.getByTestId('project-saved-state').textContent).toBe('Draft'));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(await screen.findByTestId('leave-planner-ask')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    // the question is the top panel: Escape closes it and stays
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('leave-planner-ask')).toBeNull());
    expect(onClose).not.toHaveBeenCalled();
    // Back to map asks the same question, and leaving is one press on it
    fireEvent.click(screen.getByTestId('project-back'));
    fireEvent.click(await screen.findByTestId('leave-planner-leave'));
    expect(onClose).toHaveBeenCalledTimes(1);
    unmount();
  });

  it('prices the drawn single-family seed as one for-sale home, not an apartment scheme', async () => {
    const { elements, metrics } = seedFamilyPlanToElements({
      parcel_ogc_fid: 669046, typology: 'single_family', generator_version: 'sf_seed_v1',
      buildings: [{ geom_2274: { type: 'Polygon', coordinates: [[[1727000, 670000], [1727040, 670000], [1727040, 670031], [1727000, 670031], [1727000, 670000]]] },
        footprint_sqft: 1236, gsf: 1236, stories: 1, is_single_polygon: true }],
      metrics: { gsf: 1236, units: 1, stories: 1 },
    }, { idPrefix: 'sfseed', house: true });
    expect(elements.some(e => e.id === 'sfseed-bldg-1')).toBe(true);
    const seed = { ...savedOptions()[0], id: 'seed', name: 'One house', elements, metrics, config: {} } as SavedSitePlan;
    savedPlansFixture.plans = [seed];
    savedPlansFixture.save.mockResolvedValueOnce(seed);
    localStorage.removeItem(baselineKey);

    render(<SiteWorkspace parcel={{ ...(PARCEL as object), zoning: 'RS15' } as never} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open One house' }));
    fireEvent.click(screen.getByTestId('plan-edit'));
    save();
    await waitFor(() => {
      expect(JSON.parse(localStorage.getItem(baselineKey) ?? '{}')).toMatchObject({ parcel: fid, sheet: { kind: 'sf', units: 1, houseInventory: null } });
    });
    expect(JSON.parse(localStorage.getItem(baselineKey) ?? '{}').sheet).not.toHaveProperty('homeSf');
  });

  it('keeps the newest successful save as the baseline when older requests finish later', async () => {
    const [a, b] = savedOptions();
    const first = deferred<SavedSitePlan | null>();
    const second = deferred<SavedSitePlan | null>();
    savedPlansFixture.plans = [a, b];
    savedPlansFixture.save.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    localStorage.removeItem(baselineKey);

    render(<SiteWorkspace parcel={{ ...(PARCEL as object), zoning: 'RS15' } as never} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Version A' }));
    fireEvent.click(screen.getByTestId('plan-edit'));
    save();
    fireEvent.click(screen.getByRole('button', { name: 'Open Version B' }));
    save();
    await act(async () => second.resolve(b));
    await act(async () => first.resolve(a));

    expect(JSON.parse(localStorage.getItem(baselineKey) ?? '{}')).toMatchObject({ parcel: fid, sheet: { kind: 'sf', siteAcres: 2 } });
  });
});

describe('SiteWorkspace intentional house unlock', () => {
  it('unlocks only the target, preserves geometry, and allows undo before saving', async () => {
    const { elements, summary } = sfV1ToElements(delk.deep as unknown as SfV1Response);
    const house = elements.find(e => e.id === 'sfv1-pad-1')!;
    house.properties = {
      ...house.properties,
      housingDesignId: 'tn-court-cottage-v1',
      housingPlacementStatus: 'placed',
      housingAssignmentLocked: true,
      housingAssignmentIntent: 'study',
    };
    savedPlansFixture.plans = [{
      id: 'locked', parcel_id: '669046', name: 'Locked house plan', elements, metrics: null, investment: null, violations: [],
      config: { homePlanner: { version: 1, assignments: [], shown: 'deep search', sf: summary,
        th: null, imperviousBaseSf: 1200, sfOptions: {}, thOptions: {}, basis: 'Saved house scheme', lineage: null } },
    } as SavedSitePlan];
    render(<SiteWorkspace parcel={{ ...(PARCEL as object), zoning: 'RS15' } as never} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Locked house plan' }));
    fireEvent.click(await screen.findByTestId('inspector-building-plans'));
    // the panel is a lazy chunk: its first load, and the fit of every home to the lot, can pass the default second
    fireEvent.click(await screen.findByRole('button', { name: 'Unlock this home' }, { timeout: 8000 }));
    expect(screen.queryByRole('button', { name: 'Unlock this home' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Close home designs/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Save a copy' }));
    const current = savedPlansFixture.save.mock.lastCall?.[0];
    expect(current?.elements.find(e => e.id === house.id)).toMatchObject({
      geometry: house.geometry,
      properties: { housingDesignId: 'tn-court-cottage-v1', housingAssignmentLocked: false, housingAssignmentIntent: 'study' },
    });
    fireEvent.click(screen.getByTestId('plan-edit'));
    fireEvent.click(screen.getByTestId('plan-undo'));
    fireEvent.click(screen.getByRole('button', { name: 'Save a copy' }));
    expect(savedPlansFixture.save.mock.lastCall?.[0].elements.find(e => e.id === house.id)?.properties.housingAssignmentLocked).toBe(true);
  });
});

describe('SiteWorkspace: one Homes button, one panel (owner, 12-10: "The single family UI/UX needs to be clean and clear")', () => {
  const housePlan = () => {
    const { elements, summary } = sfV1ToElements(delk.deep as unknown as SfV1Response);
    savedPlansFixture.plans = [{
      id: 'houses', parcel_id: '669046', name: 'House plan', elements, metrics: null, investment: null, violations: [],
      config: { homePlanner: { version: 1, assignments: [], shown: 'deep search', sf: summary,
        th: null, imperviousBaseSf: 1200, sfOptions: {}, thOptions: {}, basis: 'Saved house scheme', lineage: null } },
    } as unknown as SavedSitePlan];
  };

  it('shows Homes on the toolbar whenever the plan has house lots, without Edit plan, and every entry opens the same panel', async () => {
    housePlan();
    render(<SiteWorkspace parcel={{ ...(PARCEL as object), zoning: 'RS15' } as never} />);
    // no house lots on the sheet yet: no Homes button
    expect(screen.queryByTestId('home-designs')).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Open House plan' }));
    // the plan is being looked at, not edited: Homes is on the toolbar all the same (it was inside "Edit plan")
    expect(screen.getByTestId('plan-edit').getAttribute('aria-pressed')).toBe('false');
    const homes = await screen.findByTestId('home-designs');
    expect(homes.textContent).toBe('Homes');
    expect(homes.closest('[data-testid="planner-toolbar"]')).toBeTruthy();
    expect(homes.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(homes);
    expect(await screen.findByRole('dialog', { name: 'Homes' }, { timeout: 8000 })).toBeTruthy();
    expect(homes.getAttribute('aria-expanded')).toBe('true');
    // pressed again it closes
    fireEvent.click(homes);
    expect(screen.queryByRole('dialog', { name: 'Homes' })).toBeNull();
    // the inspector's link opens the same panel
    fireEvent.click(screen.getByTestId('inspector-building-plans'));
    expect(await screen.findByRole('dialog', { name: 'Homes' }, { timeout: 8000 })).toBeTruthy();
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    // editing adds no second home button and no second panel
    fireEvent.click(screen.getByTestId('plan-edit'));
    expect(screen.getAllByTestId('home-designs')).toHaveLength(1);
    expect(screen.queryByTestId('buildable-plans-workspace')).toBeNull();
    expect(screen.queryByText('Plans workspace')).toBeNull();
    expect(screen.queryByText('Buildable plans')).toBeNull();
  });

  it('keeps checks available while Homes replaces the inspector and restores the flags link when Homes closes', async () => {
    housePlan();
    render(<SiteWorkspace parcel={{ ...(PARCEL as object), zoning: 'RS15' } as never} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open House plan' }));
    const homes = await screen.findByTestId('home-designs');
    fireEvent.click(homes);
    expect(screen.queryByTestId('planner-inspector')).toBeNull();
    fireEvent.click(screen.getByTestId('plan-status'));
    expect(screen.getByTestId('plan-feasibility').textContent).toContain('Open checks');
    expect(screen.queryByText('Show inspector flags')).toBeNull();
    fireEvent.click(screen.getByTestId('plan-status'));
    fireEvent.click(homes);
    fireEvent.click(screen.getByTestId('plan-status'));
    fireEvent.click(screen.getByText('Show inspector flags'));
    expect(screen.getByTestId('dock-tab-flags').getAttribute('aria-expanded')).toBe('true');
  });

  it('frames a lot on the plan when it is chosen in the panel or on the plan, once per lot', async () => {
    housePlan();
    render(<SiteWorkspace parcel={{ ...(PARCEL as object), zoning: 'RS15' } as never} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open House plan' }));
    const shell = () => screen.getByTestId('planner-shell');
    const asked = () => ({ ids: shell().getAttribute('data-focus-ids'), token: Number(shell().getAttribute('data-focus-token')) });
    // the panel is closed: the plan is asked to frame nothing
    expect(asked().ids).toBe('');
    fireEvent.click(await screen.findByTestId('home-designs'));
    const lots = await screen.findByTestId('home-target-lot', {}, { timeout: 8000 }) as HTMLSelectElement;
    // it opens on the first lot, and the plan frames that house with its lot (the lot could not be found at site scale)
    await waitFor(() => expect(asked().ids).toBe('sfv1-pad-1,sfv1-lot-1'));
    const first = asked().token;
    expect(lots.value).toBe('sfv1-pad-1');
    // a lot chosen in the panel's list
    fireEvent.change(lots, { target: { value: lots.options[2]!.value } });
    await waitFor(() => expect(asked().ids).toBe('sfv1-pad-3,sfv1-lot-3'));
    expect(asked().token).toBeGreaterThan(first);
    const second = asked().token;
    // a house clicked on the plan: the panel follows it and the plan frames it
    act(() => shellProps.current!.onSelectionChange!(['sfv1-pad-2']));
    await waitFor(() => expect(asked().ids).toBe('sfv1-pad-2,sfv1-lot-2'));
    expect(asked().token).toBeGreaterThan(second);
    expect((screen.getByTestId('home-target-lot') as HTMLSelectElement).value).toBe('sfv1-pad-2');
    // a lot outline clicked on the plan frames the house on it
    act(() => shellProps.current!.onSelectionChange!(['sfv1-lot-1']));
    await waitFor(() => expect(asked().ids).toBe('sfv1-pad-1,sfv1-lot-1'));
    // the same lot again asks for nothing new
    const third = asked().token;
    act(() => shellProps.current!.onSelectionChange!(['sfv1-pad-1']));
    expect(asked().token).toBe(third);
    // closed, the plan is asked to frame nothing
    fireEvent.click(screen.getByTestId('home-designs'));
    await waitFor(() => expect(asked().ids).toBe(''));
  });
});
