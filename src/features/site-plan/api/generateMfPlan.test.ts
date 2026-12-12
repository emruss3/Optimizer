import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  mfPlanToElements,
  isMfPlanElement,
  isContextContractError,
  listMfCandidates,
  generateMfSitePlanV2,
  needsLeveling,
  LEVELING_MAX_REQUESTS,
  generateThSitePlan,
  type MfPlanResponse,
  explainStallCounts, parkingStatusOf, mfPlanFailureCause, planFailureCause } from './generateMfPlan';
import { needsRework, reworkToFitWarning } from './reworkToFit';

const rpcMock = vi.fn();
const invokeMock = vi.fn();
vi.mock('../../../lib/supabase', () => ({
  supabase: { rpc: (...args: unknown[]) => rpcMock(...args), functions: { invoke: (...args: unknown[]) => invokeMock(...args) } },
}));

beforeEach(() => {
  rpcMock.mockReset();
});

// Live-shaped fixture (structure verified against fn_generate_mf_site_plan on
// parcel 669046; coordinates simplified). Areas are EPSG:2274 backend truth.
const square = (lon: number, lat: number, d = 0.0005) => ({
  type: 'Polygon',
  coordinates: [[[lon, lat], [lon + d, lat], [lon + d, lat + d], [lon, lat + d], [lon, lat]]],
});

const RESP: MfPlanResponse = {
  parcel_ogc_fid: 669046,
  typology: 'multifamily',
  seed: 1,
  plan_basis: '2 garden bars · 3 floors · entry drive from primary frontage · 52 stalls surface (1.5/unit target)',
  persisted: true,
  buildings: [
    { i: 1, footprint_sqft: 16250, floors: 3, geom: square(-86.81, 36.14) },
    { i: 2, footprint_sqft: 7768, floors: 3, geom: JSON.stringify(square(-86.809, 36.14)) },
  ],
  parking: [
    { stalls: 40, geom: square(-86.811, 36.141) },
    { stalls: 12, geom: square(-86.8105, 36.141) },
  ],
  drives: [{ geom: square(-86.8112, 36.1405) }],
  greens: [{ area_sqft: 4200, geom: square(-86.8095, 36.1408) }],
  amenity: [{ name: 'Clubhouse + Pool', area_sqft: 5800, geom: square(-86.8118, 36.1402) }],
  metrics: {
    bars: 2, floors: 3, footprint_sqft: 24018, gfa_sqft: 72054,
    units_est: 75, stalls: 52, stalls_required: 113,
    parking_ratio_provided: 0.69, coverage_pct: 23.3, far: 0.7,
    parcel_sqft: 103101, open_space_pct: 62.1,
  },
  flags: ['front_setback_estimated', 'parking_below_ratio', 'entry_from_longest_frontage_heuristic'],
};

describe('mfPlanToElements', () => {
  it('maps the full site system with backend-true areas and worker-matching types', () => {
    const { elements, metrics, basis, flags } = mfPlanToElements(RESP);

    const byType = (t: string) => elements.filter(e => e.type === t);
    // 2 bars + 1 amenity render as buildings; parking/drives/greens keep the
    // exact vocabulary the client engine uses (legend/labels/styles all work)
    expect(byType('building')).toHaveLength(3);
    expect(byType('parking')).toHaveLength(2);
    expect(byType('circulation')).toHaveLength(1);
    expect(byType('greenspace')).toHaveLength(1);

    const b1 = elements.find(e => e.id === 'mfgen-bldg-1')!;
    expect(b1.properties?.areaSqFt).toBe(16250); // EPSG:2274 truth, not re-measured
    expect(b1.properties?.floors).toBe(3);
    expect(Array.isArray(b1.properties?.unitMix)).toBe(true); // unit floorplates render

    // Stringified GeoJSON tolerated (PostgREST sometimes stringifies)
    expect(elements.find(e => e.id === 'mfgen-bldg-2')).toBeTruthy();

    const amenity = elements.find(e => e.id === 'mfgen-amenity-1')!;
    expect(amenity.name).toBe('Clubhouse + Pool');
    expect(amenity.properties?.floors).toBe(1);
    expect(amenity.properties?.unitMix).toBeUndefined();

    expect(elements.find(e => e.id === 'mfgen-park-1')!.name).toContain('40 stalls');
    expect(elements.find(e => e.id === 'mfgen-drive-1')!.name).toBe('Main Drive');

    // Planner metrics for the KPI strip + pro forma
    expect(metrics).toMatchObject({
      totalBuiltSF: 72054,
      achievedFAR: 0.7,
      siteCoveragePct: 23.3,
      totalUnits: 75,
      stallsProvided: 52,
      stallsRequired: 113,
    });

    expect(basis).toContain('2 garden bars');
    expect(flags).toContain('parking_below_ratio');
  });

  it('identifies server-plan elements for replace-on-regenerate', () => {
    const { elements } = mfPlanToElements(RESP);
    expect(elements.every(isMfPlanElement)).toBe(true);
    expect(isMfPlanElement({ id: 'building-1' })).toBe(false);
    expect(isMfPlanElement({ id: 'gen-lot-1' })).toBe(false);
  });

  it('carries the solver optimization verdict + proof VERBATIM into metrics', () => {
    const { metrics } = mfPlanToElements({
      ...RESP,
      metrics: {
        ...(RESP.metrics as Record<string, unknown>),
        optimization_status: 'feasible_demonstrably_constrained',
        optimization_proof: { proof_basis: 'buildable_envelope_exhausted', constraint_proven: true },
      },
    });
    expect(metrics?.optimizationStatus).toBe('feasible_demonstrably_constrained');
    expect(metrics?.optimizationProof).toEqual({
      proof_basis: 'buildable_envelope_exhausted',
      constraint_proven: true,
    });
  });

  it('carries the parking regime + regime-comparison receipts VERBATIM into metrics', () => {
    const { metrics } = mfPlanToElements({
      ...RESP,
      metrics: {
        ...(RESP.metrics as Record<string, unknown>),
        regime: 'tuck_under',
        regime_comparison: {
          surface_gsf: null,
          surface_error: 'planner_parking_infeasible',
          tuck_under_gsf: 227760,
          chosen: 'tuck_under',
          basis: 'complete_real_solves_argmax_gsf',
        },
      },
    });
    expect(metrics?.parkingRegime).toBe('tuck_under');
    expect(metrics?.regimeComparison).toEqual({
      surface_gsf: null,
      surface_error: 'planner_parking_infeasible',
      tuck_under_gsf: 227760,
      chosen: 'tuck_under',
      basis: 'complete_real_solves_argmax_gsf',
    });
  });

  it('dedupes flags — best-effort pinned solves append their marker once per softened gate', () => {
    const { flags } = mfPlanToElements({
      ...RESP,
      flags: [
        'parking_below_ratio', 'pinned_best_effort_v1',
        'impervious_coverage_exceeded_pinned', 'pinned_best_effort_v1',
        'unit_gsf_out_of_band_pinned', 'pinned_best_effort_v1',
      ],
    });
    expect(flags).toEqual([
      'parking_below_ratio', 'pinned_best_effort_v1',
      'impervious_coverage_exceeded_pinned', 'unit_gsf_out_of_band_pinned',
    ]);
  });

  it('degenerate/empty responses map to zero elements and null metrics', () => {
    const { elements, metrics } = mfPlanToElements({ generation: 'envelope too shallow for a building bar' });
    expect(elements).toHaveLength(0);
    expect(metrics).toBeNull();
    // garbage geometry is skipped, not thrown
    const r = mfPlanToElements({ buildings: [{ i: 1, geom: 'not-json' }], metrics: { gfa_sqft: 100 } });
    expect(r.elements).toHaveLength(0);
  });
});

describe('townhome plans (th_context_v1) ride the same pipeline', () => {
  const TH_RESP: MfPlanResponse = {
    parcel_ogc_fid: 669046,
    typology: 'townhome',
    seed: 1,
    plan_basis: 'Townhomes on planner_context_v2 · 41 TH comps (medium) · 10 bldgs / 52 units × 2 fl',
    persisted: true,
    buildings: [
      { i: 1, units: 6, footprint_sqft: 4206, floors: 2, geom: square(-86.81, 36.14) },
      { i: 2, units: 4, footprint_sqft: 2804, floors: 2, geom: square(-86.809, 36.14) },
    ],
    parking: [{ stalls: 30, geom: square(-86.811, 36.141) }],
    drives: [{ geom: square(-86.8112, 36.1405) }],
    greens: [{ area_sqft: 3200, geom: square(-86.8095, 36.1408) }],
    amenity: [],
    metrics: {
      buildings: 2, bars: 2, floors: 2, footprint_sqft: 7010, gfa_sqft: 14020,
      units_est: 10, unit_cap: 68, unit_w_ft: 19, unit_d_ft: 36.9,
      stalls: 20, stalls_required: 15, parking_ratio_provided: 2,
      coverage_pct: 6.8, far: 0.14, parcel_sqft: 103101, open_space_pct: 80.1,
    },
    flags: ['townhome_on_multifamily_legal_basis', 'attached_ordinance_standards_applied'],
  };

  it('maps townhome rows with their real unit counts (not the GFA estimate)', () => {
    const { elements, metrics } = mfPlanToElements(TH_RESP);
    const rows = elements.filter(e => e.type === 'building');
    expect(rows).toHaveLength(2);
    expect(rows[0].name).toBe('Townhomes 1 · 6u');
    // unitMix reflects the server's placed units for the row, not GFA/950
    const mix = rows[0].properties?.unitMix as { count: number }[] | undefined;
    const totalUnits = (mix ?? []).reduce((s, u) => s + u.count, 0);
    expect(totalUnits).toBe(6);
    expect(metrics?.totalUnits).toBe(10);
    // A TOWNHOME is not a small apartment building: the mix is a single
    // 'townhome' row (full-depth party-wall dwellings, garage+apron parking),
    // never a studio/1BR distribution — and the row carries its unit form so
    // the canvas renders party-wall slices instead of a corridor floorplate.
    const typed = rows[0].properties?.unitMix as Array<{ type: string; count: number; avgSqft: number; parkingRatio?: number }>;
    expect(typed).toHaveLength(1);
    expect(typed[0].type).toBe('townhome');
    expect(typed[0].parkingRatio).toBe(2.0);
    expect(Math.round(typed[0].avgSqft)).toBe(Math.round((4206 * 2) / 6));
    const th = rows[0].properties?.th as { units: number; unitWFt: number | null; unitDFt: number | null };
    expect(th).toEqual({ units: 6, unitWFt: 19, unitDFt: 36.9 });
    // mfgen ids: pins/strip/regenerate logic treats products identically
    expect(rows.every(isMfPlanElement)).toBe(true);
  });

  it('generateThSitePlan hits the townhome RPC with the context id', async () => {
    rpcMock.mockResolvedValueOnce({ data: TH_RESP, error: null });
    const resp = await generateThSitePlan(669046, 'ctx-th-1', { seed: 3, persist: false });
    expect(rpcMock).toHaveBeenCalledWith('fn_generate_th_site_plan', expect.objectContaining({
      p_ogc_fid: 669046,
      p_context_id: 'ctx-th-1',
      p_seed: 3,
      p_persist: false,
    }));
    expect(resp?.typology).toBe('townhome');
  });

  it('contract rejections surface as responses; transport failures as null', async () => {
    rpcMock.mockResolvedValueOnce({ data: { error: 'planner_generation_not_allowed' }, error: null });
    const rejected = await generateThSitePlan(669046, 'ctx-th-1');
    expect(rejected?.error).toBe('planner_generation_not_allowed');
    rpcMock.mockResolvedValueOnce({ data: null, error: { message: 'network' } });
    const failed = await generateThSitePlan(669046, 'ctx-th-1');
    expect(failed).toBeNull();
  });
});

describe('context-contract error taxonomy (no silent legacy fallback)', () => {
  it('recognizes every contract rejection the v2 RPC can return', () => {
    for (const err of [
      'planner_context_required',
      'planner_context_not_found',
      'planner_context_parcel_mismatch',
      'planner_context_use_mismatch',
      'planner_generation_not_allowed',
      'planner_solver_brief_invalid',
    ]) {
      expect(isContextContractError(err)).toBe(true);
    }
    // Future planner_* contract errors are contract errors too
    expect(isContextContractError('planner_new_rejection_kind')).toBe(true);
  });

  it('transport-ish/other failures are NOT contract errors (fallback window stays open)', () => {
    expect(isContextContractError(null)).toBe(false);
    expect(isContextContractError(undefined)).toBe(false);
    expect(isContextContractError('network timeout')).toBe(false);
    expect(isContextContractError('envelope too shallow for a building bar')).toBe(false);
  });
});

describe('generateMfSitePlanV2 (context-driven generation)', () => {
  it('sends the context id on the wire — the contract, not a vibe', async () => {
    rpcMock.mockResolvedValue({ data: { parcel_ogc_fid: 1, context_id: 'ctx-1' }, error: null });
    await generateMfSitePlanV2(669046, 'ctx-1', { seed: 3, persist: false });
    expect(rpcMock).toHaveBeenCalledWith('fn_engine_call', { p_fn: 'fn_generate_mf_site_plan_v2_app', p_args: expect.objectContaining({
      p_ogc_fid: 669046,
      p_context_id: 'ctx-1',
      p_seed: 3,
      p_persist: false,
    }) });
  });

  it('contract rejections come back as responses (surfaced), transport failures as null', async () => {
    rpcMock.mockResolvedValue({ data: { error: 'planner_context_parcel_mismatch' }, error: null });
    const rejected = await generateMfSitePlanV2(669046, 'ctx-1');
    expect(rejected?.error).toBe('planner_context_parcel_mismatch');
    rpcMock.mockResolvedValue({ data: null, error: { message: '500' } });
    expect(await generateMfSitePlanV2(669046, 'ctx-1')).toBeNull();
  });
});

describe('parking terraces reach the 3D (fn_mf_terrace_plan)', () => {
  it('maps entry_grading.parking_terraces onto the building, ramp ring included', () => {
    const p = engineEntryProps({}, { entry_grading: { parking_terraces: [{ x: 1, y: 2, z_ft: 510, r_ft: 30, ramp_ft: 165,
      ramp_geom_2274: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] } }, { x: 'bad' }] } });
    expect(p.parkingTerraces2274).toEqual([{ x: 1, y: 2, zFt: 510, rFt: 30, rampFt: 165, ramp2274: [[0, 0], [1, 0], [1, 1], [0, 0]] }]);
    expect(engineEntryProps({}, { entry_grading: {} }).parkingTerraces2274).toBeUndefined();
  });
});

describe('generateMfSitePlanV2 leveling (parking at the level of the buildings)', () => {
  it('asks for the leveling pass in a second request when the first plan says it is pending', async () => {
    const first = { parcel_ogc_fid: 1, buildings: [{ id: 'a' }], leveling: { pending: true } };
    const leveled = { parcel_ogc_fid: 1, buildings: [{ id: 'b' }], leveling: { pending: false, applied: true } };
    rpcMock.mockResolvedValueOnce({ data: first, error: null }).mockResolvedValueOnce({ data: leveled, error: null });
    const out = await generateMfSitePlanV2(701867, 'ctx-1', { persist: false });
    expect(rpcMock).toHaveBeenNthCalledWith(2, 'fn_engine_call', { p_fn: 'fn_mf_level_site_app', p_args: expect.objectContaining({ p_ogc_fid: 701867, p_plan: first, p_context_id: 'ctx-1' }) });
    expect(out).toEqual(leveled);
  });

  it('keeps the first plan when nothing is pending or the second request fails', async () => {
    rpcMock.mockResolvedValueOnce({ data: { parcel_ogc_fid: 1, leveling: { pending: false } }, error: null });
    await generateMfSitePlanV2(1, 'ctx-1');
    expect(rpcMock).toHaveBeenCalledTimes(1);
    const first = { parcel_ogc_fid: 1, leveling: { pending: true } };
    rpcMock.mockResolvedValueOnce({ data: first, error: null }).mockResolvedValueOnce({ data: null, error: { message: 'timeout' } });
    expect(await generateMfSitePlanV2(1, 'ctx-1')).toEqual(first);
    expect(needsLeveling(null)).toBe(false);
  });

  it('keeps sending the plan back while the engine still has passes pending, up to the cap', async () => {
    const pending = { parcel_ogc_fid: 1, leveling: { pending: true } };
    rpcMock.mockResolvedValue({ data: pending, error: null });
    await generateMfSitePlanV2(1, 'ctx-1');
    expect(rpcMock).toHaveBeenCalledTimes(1 + LEVELING_MAX_REQUESTS);
  });
});

describe('generateMfSitePlanV2 rework-to-fit (MF-3, MAX-6: 468 Ponder Pl, 101 homes with 95 fitted and no sign a rework was due)', () => {
  // the stored 12-09 answer for 468 Ponder Pl (fid 659461)
  const skipped = { parcel_ogc_fid: 659461, buildings: [{ id: 'a' }, { id: 'b' }], metrics: { units: 101 },
    rework_to_fit: { version: 'rework_to_fit_v2', skipped: 'no time left in this call for a redraw' } };

  it('a skipped rework shows a warning: the plan comes back as the engine sent it, with its home count, in one request', async () => {
    invokeMock.mockReset();
    rpcMock.mockResolvedValueOnce({ data: skipped, error: null });
    const plan = await generateMfSitePlanV2(659461, 'ctx-1');
    expect(plan).toEqual(skipped);
    expect(plan?.metrics?.units).toBe(101);
    // skipped is not pending: no second request is made for it, on the direct path or the long one
    expect(needsRework(plan)).toBe(false);
    expect(rpcMock).toHaveBeenCalledTimes(1);
    expect(invokeMock).not.toHaveBeenCalled();
    const warning = reworkToFitWarning(plan, Number(plan?.metrics?.units));
    expect(warning?.state).toBe('skipped');
    expect(warning?.message).toMatch(/^Rework to fit did not run\. The engine reported "no time left in this call for a redraw".*The count stays at 101 homes\.$/);
  });

  const pending = { ...skipped, metrics: { units: 117, units_est: 101 },
    rework_to_fit: { version: 'rework_to_fit_v3', pending: true, target_homes: 117, floor_fit_first_draw: 113 } };
  const updated = { ...pending, buildings: [{ id: 'redrawn' }],
    rework_to_fit: { homes_planned: 117, floor_fit: 113, site_at_limit: true } };

  it('sends the pending instruction and same inputs once, then uses the redraw with all 117 homes', async () => {
    const pins = [{ geom: square(-86.81, 36.14), floors: 3 }];
    const onRework = vi.fn();
    rpcMock.mockResolvedValueOnce({ data: pending, error: null });
    invokeMock.mockReset().mockImplementationOnce(async () => {
      expect(onRework.mock.calls).toEqual([[{ homes: 117 }]]);
      return { data: { data: updated }, error: null };
    });
    const plan = await generateMfSitePlanV2(659461, 'ctx-1', { onRework, seed: 4, pins, parentId: 'parent-1' });
    expect(plan).toEqual(updated);
    expect(rpcMock).toHaveBeenCalledTimes(1);
    expect(invokeMock).toHaveBeenCalledTimes(1);
    expect(invokeMock).toHaveBeenCalledWith('engine-long', { body: {
      fn: 'fn_mf_rework_to_fit_app', queue: true,
      args: { p_ogc_fid: 659461, p_context_id: 'ctx-1', p_typology: 'multifamily', p_seed: 4,
        p_pins: pins, p_parent: 'parent-1', p_rework: pending.rework_to_fit },
    } });
    expect(onRework.mock.calls).toEqual([[{ homes: 117 }], [null]]);
    expect(reworkToFitWarning(plan, 117)).toBeNull();
  });

  it('does not queue a redraw for an obsolete solve or a drag preview', async () => {
    invokeMock.mockReset();
    rpcMock.mockResolvedValueOnce({ data: pending, error: null });
    const onRework = vi.fn();
    const plan = await generateMfSitePlanV2(659461, 'ctx-1', { canRework: () => false, onRework });
    expect(plan).toEqual(pending);
    expect(invokeMock).not.toHaveBeenCalled();
    expect(onRework).not.toHaveBeenCalled();
  });

  it('stops before leveling if another solve takes over during the redraw', async () => {
    rpcMock.mockResolvedValueOnce({ data: pending, error: null });
    invokeMock.mockReset().mockResolvedValueOnce({ data: { data: { ...updated, leveling: { pending: true } } } });
    const canRework = vi.fn().mockReturnValueOnce(true).mockReturnValue(false);
    expect(await generateMfSitePlanV2(659461, 'ctx-1', { canRework })).toEqual(pending);
    expect(invokeMock).toHaveBeenCalledTimes(1);
    expect(rpcMock).toHaveBeenCalledTimes(1);
  });

  it('keeps the first layout and count when the sheet rejects the leveled redraw geometry', async () => {
    rpcMock.mockResolvedValueOnce({ data: pending, error: null }).mockResolvedValueOnce({ data: updated, error: null });
    invokeMock.mockReset().mockResolvedValueOnce({ data: { data: { ...updated, leveling: { pending: true } } } });
    const acceptRework = vi.fn(() => false);
    const plan = await generateMfSitePlanV2(659461, 'ctx-1', { acceptRework });
    expect(acceptRework).toHaveBeenCalledWith(updated);
    expect(plan?.buildings).toEqual(pending.buildings);
    expect(plan?.metrics?.units).toBe(117);
    expect(reworkToFitWarning(plan, 117)?.state).toBe('failed');
    expect(invokeMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['transport error', { data: null, error: { message: 'timeout' } }],
    ['missing plan', { data: { data: null }, error: null }],
    ['second pending reply', { data: { data: pending }, error: null }],
    ['reduced homes', { data: { data: { ...updated, metrics: { units: 113 } } }, error: null }],
    ['wrong parcel', { data: { data: { ...updated, parcel_ogc_fid: 659512, leveling: { pending: true } } }, error: null }],
    ['wrong context', { data: { data: { ...updated, context_id: 'ctx-2', leveling: { pending: true } } }, error: null }],
    ['wrong typology', { data: { data: { ...updated, typology: 'single_family' } }, error: null }],
    ['missing buildings', { data: { data: { ...updated, buildings: [] } }, error: null }],
  ] as const)('keeps the original layout and count with a visible warning on %s', async (_reason, answer) => {
    const onRework = vi.fn();
    rpcMock.mockResolvedValueOnce({ data: pending, error: null });
    invokeMock.mockReset().mockResolvedValueOnce(answer);
    const plan = await generateMfSitePlanV2(659461, 'ctx-1', { onRework });
    expect(plan?.buildings).toEqual(pending.buildings);
    expect(plan?.metrics?.units).toBe(117);
    expect(rpcMock).toHaveBeenCalledTimes(1);
    expect(invokeMock).toHaveBeenCalledTimes(1);
    expect(needsRework(plan)).toBe(false);
    expect(onRework.mock.calls).toEqual([[{ homes: 117 }], [null]]);
    expect(reworkToFitWarning(plan, 117)?.message).toMatch(/^Rework to fit failed.*The count stays at 117 homes\.$/);
  });

  it('keeps the original layout and the engine reason if the switch goes off mid-request', async () => {
    rpcMock.mockResolvedValueOnce({ data: pending, error: null });
    invokeMock.mockReset().mockResolvedValueOnce({ data: { data: { rework_to_fit: { skipped: 'the rework switch is off' } } } });
    const plan = await generateMfSitePlanV2(659461, 'ctx-1');
    expect(plan?.buildings).toEqual(pending.buildings);
    expect(reworkToFitWarning(plan, 117)?.message).toContain('the rework switch is off');
  });

  it.each([
    ['failed', { data: null, error: { message: 'timeout' } }, 1],
    ['wrong parcel', { data: { ...updated, parcel_ogc_fid: 659512, leveling: { pending: true } }, error: null }, 1],
    ['exhausted', { data: { ...updated, leveling: { pending: true } }, error: null }, LEVELING_MAX_REQUESTS],
  ] as const)('keeps the original layout when leveling the redraw is %s', async (_case, reply, passes) => {
    rpcMock.mockResolvedValueOnce({ data: pending, error: null }).mockResolvedValue(reply);
    invokeMock.mockReset().mockResolvedValueOnce({ data: { data: { ...updated, leveling: { pending: true } } } });
    const plan = await generateMfSitePlanV2(659461, 'ctx-1');
    expect(rpcMock).toHaveBeenCalledTimes(1 + passes);
    expect(plan?.buildings).toEqual(pending.buildings);
    expect(plan?.metrics?.units).toBe(117);
    expect(reworkToFitWarning(plan, 117)?.state).toBe('failed');
  });

  it('handles a pending answer after a timeout, then levels the new layout without saving it', async () => {
    rpcMock.mockResolvedValueOnce({ data: null, error: { code: '57014', message: 'timeout' } })
      .mockResolvedValueOnce({ data: updated, error: null });
    const leveling = { ...updated, leveling: { pending: true } };
    invokeMock.mockReset().mockResolvedValueOnce({ data: { data: pending } }).mockResolvedValueOnce({ data: { data: leveling } });
    expect(await generateMfSitePlanV2(659461, 'ctx-1')).toEqual(updated);
    expect(invokeMock.mock.calls.map(c => c[1].body.fn)).toEqual(['fn_generate_mf_site_plan_v2_app', 'fn_mf_rework_to_fit_app']);
    expect(rpcMock).toHaveBeenLastCalledWith('fn_engine_call', { p_fn: 'fn_mf_level_site_app',
      p_args: expect.objectContaining({ p_plan: leveling, p_persist: false }) });
  });
});

describe('generateMfSitePlanV2 past the 20 s limit', () => {
  // 451 Ponder Pl (12-09): the plan took 16-23 s, the direct call was cancelled and the sheet said the solve failed
  it('asks the long-running engine path for the same plan, unsaved, when the direct call times out', async () => {
    rpcMock.mockResolvedValue({ data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } });
    invokeMock.mockResolvedValue({ data: { data: { parcel_ogc_fid: 659512, metrics: { units: 156 } } }, error: null });
    const plan = await generateMfSitePlanV2(659512, 'ctx-9', { seed: 1 });
    expect(invokeMock).toHaveBeenCalledWith('engine-long', { body: { fn: 'fn_generate_mf_site_plan_v2_app', args: expect.objectContaining({ p_ogc_fid: 659512, p_context_id: 'ctx-9', p_persist: false }), queue: true } });
    expect((plan as { metrics?: { units?: number } } | null)?.metrics?.units).toBe(156);
  });

  it('does not retry other failures', async () => {
    invokeMock.mockReset();
    rpcMock.mockResolvedValue({ data: null, error: { message: '500' } });
    expect(await generateMfSitePlanV2(659512, 'ctx-9')).toBeNull();
    expect(invokeMock).not.toHaveBeenCalled();
  });
});

describe('a failed plan says why (multifamily audit, 12-10: every failure read "transport failure")', () => {
  it('names a busy engine, a plan out of time, an engine error and a refusal; a silent failure stays a transport failure', async () => {
    expect(planFailureCause({ code: 'ENGINE_BUSY', message: 'x' })).toMatch(/busy with other plans/);
    expect(planFailureCause({ code: '57014', message: 'canceling statement due to statement timeout' })).toMatch(/longer than the engine allows/);
    expect(planFailureCause({ code: '22012', message: 'division by zero' })).toBe('The plan engine reported an error: division by zero.');
    expect(planFailureCause({ code: '42501', message: 'permission denied for function x' })).toMatch(/refused the request/);
    expect(planFailureCause({ message: '500' })).toBe('The massing service did not respond (transport failure).');
  });

  it('keeps the cause of the last failed call and clears it when a plan arrives', async () => {
    rpcMock.mockReset(); invokeMock.mockReset();
    rpcMock.mockResolvedValueOnce({ data: null, error: { code: 'P0001', message: 'no buildable area' } });
    expect(await generateMfSitePlanV2(1, 'ctx-1', {})).toBeNull();
    expect(mfPlanFailureCause()).toBe('The plan engine reported an error: no buildable area.');
    rpcMock.mockResolvedValueOnce({ data: { parcel_ogc_fid: 1, context_id: 'ctx-1' }, error: null });
    expect(await generateMfSitePlanV2(1, 'ctx-1', {})).not.toBeNull();
    expect(mfPlanFailureCause()).toBeNull();
  });
});

describe('listMfCandidates (saved candidates keep their stored context)', () => {
  it('reads context_id/context_hash tolerantly: row level, metrics level, or absent (v1)', async () => {
    rpcMock.mockResolvedValue({
      data: [
        { id: 'a', created_at: 't1', seed: 1, pins: [], parent_candidate_id: null,
          metrics: { units_est: 75 }, context_id: 'ctx-row', context_hash: 'hash-row' },
        { id: 'b', created_at: 't2', seed: 2, pins: [], parent_candidate_id: 'a',
          metrics: { units_est: 60, context_id: 'ctx-metrics', context_hash: 'hash-metrics' } },
        { id: 'c', created_at: 't3', seed: 3, pins: [], parent_candidate_id: null,
          metrics: { units_est: 40 } },
      ],
      error: null,
    });
    const cands = await listMfCandidates(669046);
    expect(cands.map(c => c.contextId)).toEqual(['ctx-row', 'ctx-metrics', null]);
    expect(cands.map(c => c.contextHash)).toEqual(['hash-row', 'hash-metrics', null]);
  });

  it('fails soft to an empty rail', async () => {
    rpcMock.mockResolvedValue({ data: null, error: { message: 'boom' } });
    expect(await listMfCandidates(669046)).toEqual([]);
  });
});

// Crash regression: the KPI strip must survive server-shaped metrics.
import { render } from '@testing-library/react';
import React from 'react';
import KpiStrip from '../ui/KpiStrip';

describe('KpiStrip with server-generated metrics (crash regression)', () => {
  it('renders the mapped metrics without violations/zoningCompliant crashing it', () => {
    const { metrics } = mfPlanToElements(RESP);
    const { getByText } = render(React.createElement(KpiStrip, { metrics, investment: null }));
    // 52/113 is parking-short: the chip must say so, not claim "Compliant"
    // next to a red stalls stat (honesty over green). The shortfall leads.
    expect(getByText(/Parking shortfall · 52 of 113 stalls/)).toBeTruthy();
    expect(getByText('52 / 113')).toBeTruthy();
  });

  it('fully-parked compliant plans keep the green Compliant chip', () => {
    // the drawn pieces are what count, so they hold the 120 too
    const { metrics } = mfPlanToElements({
      ...RESP,
      parking: [{ stalls: 80, geom: square(-86.811, 36.141) }, { stalls: 40, geom: square(-86.8105, 36.141) }],
      metrics: { ...RESP.metrics, stalls: 120, stalls_required: 113 },
    });
    const { getByText } = render(React.createElement(KpiStrip, { metrics, investment: null }));
    expect(getByText('Checks passed')).toBeTruthy();
  });

  it('tolerates metrics missing optional fields entirely', () => {
    const bare = { totalBuiltSF: 1000, achievedFAR: 0.5 } as never;
    const { getByText } = render(React.createElement(KpiStrip, { metrics: bare, investment: null }));
    expect(getByText('Checks passed')).toBeTruthy();
  });
});

describe('KpiStrip clamp-flag badge (work order item 2)', () => {
  it('FAR/density clamps turn the badge amber Constrained even when parked', () => {
    const { metrics } = mfPlanToElements({
      ...RESP,
      parking: [{ stalls: 80, geom: square(-86.811, 36.141) }, { stalls: 40, geom: square(-86.8105, 36.141) }],
      metrics: { ...RESP.metrics, stalls: 120, stalls_required: 113 },
    });
    const { getByText, queryByText } = render(
      React.createElement(KpiStrip, {
        metrics,
        investment: null,
        planFlags: ['floors_clamped_by_far', 'density_clamped_units'],
      })
    );
    expect(queryByText('Checks passed')).toBeNull();
    expect(getByText(/Checks passed · constrained: FAR-clamped \+1/)).toBeTruthy();
  });

  it('utilization stat renders when provided', () => {
    const { metrics } = mfPlanToElements(RESP);
    const { getByText } = render(
      React.createElement(KpiStrip, { metrics, investment: null, utilizationPct: 60.4 })
    );
    expect(getByText('Utilization')).toBeTruthy();
    expect(getByText('60%')).toBeTruthy();
  });
});

// ── seed_v2 payload family (order-6) ─────────────────────────────────────────
// Live-shaped fixture mirroring fn_generate_mf_site_plan_v2 on 553450
// (2026-07-28): native EPSG:2274 single-polygon structures, skeleton drives,
// ONE parking object with structured dual ratios. Coordinates simplified but
// in the real TN State Plane range so the 2274→4326→3857 path is exercised.
import {
  seedFamilyPlanToElements,
  isSeedFamilyResponse,
  reconcileMixToPlanUnits,
  type SeedFamilyResponse,
} from './generateMfPlan';
import { validatePlanElements } from '../../../engine/validatePlan';
import { reconcileUnitMix } from '../ui/unitMixReconcile';

const rect2274 = (x: number, y: number, w: number, h: number) => ({
  type: 'Polygon',
  coordinates: [[[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]]],
});

const SEED_RESP: SeedFamilyResponse = {
  parcel_ogc_fid: 553450,
  typology: 'multifamily',
  seed: 1,
  generator_version: 'seed_v2',
  plan_basis:
    '133136 GSF seed plan @ 4 st · 106.0% of 125550 max · 1 structure(s) · 75 units @ ~1550 GSF · 168/130 stalls (129.2% of placed need, 120.0% of max) · rear_field_perp · generator: seed_v2 · relaxed: none',
  buildings: [{
    structure_id: 1,
    geom_2274: rect2274(1727000, 670000, 208, 160),
    footprint_sqft: 33284,
    gsf: 133136,
    stories: 4,
    composition_note: 'bars_connected_S_form',
    is_single_polygon: true,
  }],
  drives: [{
    entry_2274: { type: 'Point', coordinates: [1727100, 669800] },
    spine_2274: { type: 'LineString', coordinates: [[1727100, 669810], [1727100, 669990]] },
  }],
  parking: {
    bays: [
      { geom_2274: rect2274(1727250, 670000, 120, 180), area_sqft: 23543 },
      { geom_2274: rect2274(1727400, 670000, 110, 180), area_sqft: 21941 },
    ],
    stalls: 168,
    strategy: 'rear_field_perp',
    stalls_required: 130,
    pct_of_placed_need: 129.2,
    pct_of_max_need: 120,
    stalls_required_at_placed: 130,
    stalls_target_at_max: 140,
  },
  metrics: {
    gsf: 133136, units: 75, stalls: 168, stories: 4, capture_pct: 106,
    parking_limited: false,
    mix: [
      { pct: 10, type: 'studio', units: 7 },
      { pct: 40, type: '1br', units: 30 },
      { pct: 35, type: '2br', units: 26 },
      { pct: 15, type: '3br', units: 11 },
    ],
  },
  flags: ['seed_v2_deterministic'],
};

describe('seed_v2 payload family (order-6)', () => {
  it('detects the family by native 2274 structures, never by flags', () => {
    expect(isSeedFamilyResponse(SEED_RESP)).toBe(true);
    expect(isSeedFamilyResponse(RESP)).toBe(false);
    expect(isSeedFamilyResponse(null)).toBe(false);
  });

  it('strips GeoJSON CRS metadata from seed geometries before they reach the canvas', () => {
    const crs = { type: 'name', properties: { name: 'EPSG:2274' } };
    const seedBld = SEED_RESP.buildings![0]!;
    const withCrs = {
      ...SEED_RESP,
      buildings: [{
        ...seedBld,
        geom_2274: { ...seedBld.geom_2274, crs } as typeof seedBld.geom_2274,
      }],
    } as unknown as SeedFamilyResponse;
    const { elements } = seedFamilyPlanToElements(withCrs);
    const buildings = elements.filter((e) => e.type === 'building');
    expect(buildings).toHaveLength(1);
    expect(buildings[0]?.geometry).not.toHaveProperty('crs');
  });

  it('renders one outline per connected S/C-form structure with engine areas + the server mix', () => {
    const { elements, metrics, basis, flags } = seedFamilyPlanToElements(SEED_RESP);

    const buildings = elements.filter(e => e.type === 'building');
    expect(buildings).toHaveLength(1); // ONE connected structure = ONE outline
    const b = buildings[0];
    expect(b.id).toBe('mfgen-bldg-1');
    // Named by what it is (stories + units), not by the composition token,
    // which still travels for the headline and the receipts.
    expect(b.name).toBe('Apartments · 4 stories · 75 units');
    expect(b.properties?.compositionNote).toBe('bars_connected_S_form');
    expect(b.properties?.areaSqFt).toBe(33284); // EPSG:2274 truth, never re-measured
    expect(b.properties?.floors).toBe(4);
    // Live seed mix floors to 74 under metrics.units=75; the mapper tops it
    // up with largest remainder so the sheet matches the headline.
    const mix = b.properties?.unitMix as Array<{ type: string; count: number }>;
    expect(mix.reduce((s, e) => s + e.count, 0)).toBe(75);
    expect(mix.find(e => e.type === 'studio')?.count).toBe(8);
    expect(mix.find(e => e.type === '3br')?.count).toBe(11);

    const bays = elements.filter(e => e.type === 'parking');
    expect(bays).toHaveLength(2);
    const bayStalls = bays.map(e => e.properties?.stalls as number);
    expect(bayStalls[0] + bayStalls[1]).toBe(168); // apportioned by area share

    // The skeleton (centerline + entry point) renders as ONE unioned access-
    // drive network, clipped against buildings/bays by construction.
    const circ = elements.filter(e => e.type === 'circulation');
    expect(circ.length).toBeGreaterThan(0);
    expect(circ.every(c => (c.name ?? '').startsWith('Access drive'))).toBe(true);

    expect(metrics?.totalBuiltSF).toBe(133136);
    expect(metrics?.totalUnits).toBe(75);
    expect(metrics?.stallsProvided).toBe(168);
    expect(metrics?.stallsRequired).toBe(130);
    expect(metrics?.parkingPctOfPlacedNeed).toBe(129.2);
    expect(metrics?.parkingPctOfMaxNeed).toBe(120);
    expect(metrics?.parkingStallsTargetAtMax).toBe(140);
    expect(metrics?.parkingStrategy).toBe('rear_field_perp');
    expect(metrics?.parkingLimited).toBe(false);
    expect(metrics?.capturePct).toBe(106);
    expect(basis).toContain('129.2% of placed need');
    expect(flags).toContain('seed_v2_deterministic');
    expect(flags).not.toContain('parking_limited');

    // The engine's own clean plan passes the client geometry gate — the
    // family mapper introduces no fabricated overlaps.
    expect(validatePlanElements(elements).ok).toBe(true);

    // Every element carries the mfgen- prefix so a regenerate REPLACES.
    expect(elements.every(isMfPlanElement)).toBe(true);
  });

  it('appends the parking_limited clamp flag when the generator says units were trimmed', () => {
    const { metrics, flags } = seedFamilyPlanToElements({
      ...SEED_RESP,
      metrics: { ...SEED_RESP.metrics, parking_limited: true },
    });
    expect(metrics?.parkingLimited).toBe(true);
    expect(flags).toContain('parking_limited');
  });

  it('reads the max-GSF generator\'s legacy metric names (0 Smith Springs Rd, mf_max_gsf_v1)', () => {
    // native 2274 structures like the seed, figures under gfa_sqft / units_est / stalls_required
    const { metrics } = seedFamilyPlanToElements({
      ...SEED_RESP,
      generator_version: 'mf_max_gsf_v1',
      metrics: { gfa_sqft: 35065, units_est: 42, stalls: 113, stalls_required: 73 } as never,
      parking: undefined,
    } as never);
    expect(metrics).not.toBeNull();
    expect(metrics?.totalBuiltSF).toBe(35065);
    expect(metrics?.totalUnits).toBe(42);
    expect(metrics?.stallsProvided).toBe(113);
    expect(metrics?.stallsRequired).toBe(73);
  });

  it('labels the structures with the plan\'s own count when there is no mix (shared by GSF)', () => {
    const one = seedFamilyPlanToElements({
      ...SEED_RESP,
      buildings: [SEED_RESP.buildings![0]!],
      metrics: { gfa_sqft: 35065, units_est: 42 } as never,
    } as never);
    expect(one.elements.find(e => e.type === 'building')!.name).toContain('42 units');
    const three = seedFamilyPlanToElements({
      ...SEED_RESP,
      buildings: [
        { structure_id: 1, geom_2274: rect2274(1727000, 670000, 200, 100), footprint_sqft: 20000, gsf: 30000, stories: 3 },
        { structure_id: 2, geom_2274: rect2274(1727300, 670000, 200, 100), footprint_sqft: 20000, gsf: 30000, stories: 3 },
        { structure_id: 3, geom_2274: rect2274(1727600, 670000, 200, 100), footprint_sqft: 15000, gsf: 23196, stories: 3 },
      ],
      metrics: { gfa_sqft: 83196, units_est: 60 } as never,
    } as never);
    const labels = three.elements.filter(e => e.type === 'building' && e.properties?.use !== 'amenity').map(e => Number(/(\d+) units/.exec(e.name ?? '')?.[1]));
    expect(labels.reduce((a, b) => a + b, 0)).toBe(60);
  });

  it('apportions the server mix across structures by GSF share (largest remainder)', () => {
    const { elements } = seedFamilyPlanToElements({
      ...SEED_RESP,
      buildings: [
        { structure_id: 1, geom_2274: rect2274(1727000, 670000, 200, 100), footprint_sqft: 20000, gsf: 80000, stories: 4 },
        { structure_id: 2, geom_2274: rect2274(1727300, 670000, 140, 100), footprint_sqft: 14000, gsf: 53136, stories: 4 },
      ],
    });
    const buildings = elements.filter(e => e.type === 'building');
    expect(buildings).toHaveLength(2);
    const total = buildings
      .flatMap(b => b.properties?.unitMix as Array<{ count: number }>)
      .reduce((s, e) => s + e.count, 0);
    expect(total).toBe(75); // floored mix (74) topped up to metrics.units (75), then shared exactly
  });

  it('renders the SF seed as a house + driveway under the sfseed- prefix', () => {
    const sf: SeedFamilyResponse = {
      parcel_ogc_fid: 393306,
      typology: 'single_family',
      generator_version: 'sf_seed_v1',
      plan_basis: '1236 SF house @ 1 st · single_family as-of-right · envelope 3076 sqft (SF setbacks) · generator: sf_seed_v1 · relaxed: none',
      buildings: [{ geom_2274: rect2274(1727000, 670000, 40, 31), footprint_sqft: 1236, gsf: 1236, stories: 1, is_single_polygon: true }],
      drives: [{ geom_2274: rect2274(1727045, 670000, 12, 40), kind: 'driveway' }],
      metrics: { gsf: 1236, units: 1, stories: 1 },
      flags: ['sf_seed_v1_deterministic'],
    };
    const { elements, metrics, basis } = seedFamilyPlanToElements(sf, { idPrefix: 'sfseed', house: true });
    const house = elements.find(e => e.type === 'building')!;
    expect(house.id).toBe('sfseed-bldg-1');
    expect(house.name).toBe('House · 1,236 sf');
    const mix = house.properties?.unitMix as Array<{ type: string; count: number }>;
    expect(mix).toHaveLength(1);
    expect(mix[0].count).toBe(1);
    const drive = elements.find(e => e.type === 'circulation')!;
    expect(drive.name).toBe('Driveway');
    expect(drive.id).toBe('sfseed-drive-1');
    expect(metrics?.totalBuiltSF).toBe(1236);
    expect(metrics?.totalUnits).toBe(1);
    // the engine's snake_case reads as words (api/planBasisText)
    expect(basis).toContain('single family as-of-right');
    expect(validatePlanElements(elements).ok).toBe(true);
  });
});

describe('KpiStrip dual parking ratios + parking-limited chip (order-6 item 3)', () => {
  it('shows adequacy · ambition from the structured fields and hides unreported FAR/coverage', () => {
    const { metrics } = seedFamilyPlanToElements(SEED_RESP);
    const { getByText, queryByText } = render(
      React.createElement(KpiStrip, { metrics, investment: null })
    );
    expect(getByText('168 / 130')).toBeTruthy();
    expect(getByText('129% placed · 120% max')).toBeTruthy();
    // FAR/Coverage/Open are NOT in the seed payload — no fabricated zeros.
    expect(queryByText('FAR')).toBeNull();
    expect(queryByText('Coverage')).toBeNull();
    expect(queryByText(/parking-limited/)).toBeNull();
  });

  it('raises the amber parking-limited chip when the generator trimmed units', () => {
    const { metrics } = seedFamilyPlanToElements({
      ...SEED_RESP,
      metrics: { ...SEED_RESP.metrics, parking_limited: true },
    });
    const { getByText } = render(
      React.createElement(KpiStrip, { metrics, investment: null })
    );
    expect(getByText('parking-limited: units trimmed')).toBeTruthy();
  });
});

describe('degenerate seed programs (2026-07-28 sweep finding)', () => {
  it('never fabricates a unit count when the server sent an all-zero mix', () => {
    // Live case 679082: 17,136 GSF single "unit", 0 stalls, mix all zeros —
    // the old estimate invented 18 units beside metrics.units=1.
    const { elements, metrics } = seedFamilyPlanToElements({
      ...SEED_RESP,
      parking: { ...SEED_RESP.parking, bays: [], stalls: 0, strategy: 'none', pct_of_placed_need: 0, pct_of_max_need: 0 },
      metrics: {
        ...SEED_RESP.metrics,
        units: 1,
        stalls: 0,
        mix: [
          { pct: 10, type: 'studio', units: 0 },
          { pct: 40, type: '1br', units: 0 },
          { pct: 35, type: '2br', units: 0 },
          { pct: 15, type: '3br', units: 0 },
        ],
      },
    });
    const b = elements.find(e => e.type === 'building')!;
    expect((b.properties?.unitMix as unknown[]).length).toBe(0); // verbatim, not invented
    expect(metrics?.totalUnits).toBe(1);
    expect(metrics?.stallsProvided).toBe(0);
  });

  it('still estimates units ONLY when the payload carries no mix at all', () => {
    const { elements } = seedFamilyPlanToElements({
      ...SEED_RESP,
      metrics: { ...SEED_RESP.metrics, mix: null },
    });
    const b = elements.find(e => e.type === 'building')!;
    expect((b.properties?.unitMix as unknown[]).length).toBeGreaterThan(0);
  });
});

describe('legacy mapper defense (Eric console crash 2026-08-04)', () => {
  it('a seed-family payload misrouted into mfPlanToElements must not throw', () => {
    // The stale pre-#89 build crashed on `(resp.parking ?? []).forEach` when
    // parking arrived as the seed family's OBJECT. Family detection routes
    // correctly upstream; the legacy mapper now also refuses to throw.
    const r = mfPlanToElements(SEED_RESP as unknown as MfPlanResponse);
    expect(Array.isArray(r.elements)).toBe(true);
  });
});

// ── the wrap (2026-10-07): bars round a garage, a court on the deck ──────────
import { patternLabel } from './planPattern';
import { assessPools, poolWaterSf } from '../ui/architecture/poolPlanning';
import { buildMassingData } from '../ui/massingData';
import { mfAccessSummary } from './mfAccess';
import { parkingSupplyTruth } from './parkingFacility';

const WRAP_RESP: SeedFamilyResponse = {
  parcel_ogc_fid: 469303,
  typology: 'multifamily',
  seed: 1,
  generator_version: 'wrap_v1',
  plan_basis:
    '232425 GSF wrap plan @ 5 st (2 garage + 3 residential) · 54.8% of 423765 structured ceiling · block 323 × 280 ft (63.9% of the site) · court 188 × 145 · 131 units @ ~1550 GSF · 238/226 stalls (2 garage levels × 194 + 0 outside) · access: side drive + rear drive · generator: wrap_v1 · exemplar: The Caroline, 101 Cool Springs Blvd',
  // the block: 0..323 along the street, 0..280 inward; bars 67 ft deep
  buildings: [
    { structure_id: 1, kind: 'wrap_bar', name: 'frontage bar', geom_2274: rect2274(1727000, 670000, 323, 67), footprint_sqft: 21641, gsf: 108205, stories: 5, residential_levels: 5, over_garage: false, is_single_polygon: true },
    { structure_id: 2, kind: 'wrap_bar', name: 'rear bar', geom_2274: rect2274(1727000, 670213, 323, 67), footprint_sqft: 21641, gsf: 64923, stories: 5, residential_levels: 3, over_garage: true, is_single_polygon: true },
    { structure_id: 3, kind: 'wrap_bar', name: 'side bar', geom_2274: rect2274(1727000, 670067, 67, 146), footprint_sqft: 9782, gsf: 29346, stories: 5, residential_levels: 3, over_garage: true, is_single_polygon: true },
    { structure_id: 4, kind: 'wrap_bar', name: 'side bar', geom_2274: rect2274(1727256, 670067, 67, 146), footprint_sqft: 9782, gsf: 29346, stories: 5, residential_levels: 3, over_garage: true, is_single_polygon: true },
  ],
  drives: [
    { kind: 'access', name: 'Side drive', geom_2274: rect2274(1727325, 669980, 26, 328), area_sqft: 8528, lane_ft: 26,
      entry_2274: { type: 'Point', coordinates: [1727338, 669980] },
      spine_2274: { type: 'LineString', coordinates: [[1727338, 669980], [1727338, 670295]] } },
    // the rear drive stops at the side drive's edge: the L meets, never overlaps
    { kind: 'fire_lane', name: 'Rear drive', geom_2274: rect2274(1726972, 670282, 353, 26), area_sqft: 9178, lane_ft: 26 },
  ],
  access: { side: 'right', lane_ft: 26 },
  parking: {
    strategy: 'wrap_garage',
    stalls: 238, stalls_required: 226, stalls_required_at_placed: 226, stalls_target_at_max: 412,
    pct_of_placed_need: 105.3, pct_of_max_need: 57.8,
    bays: [],
    garage: { geom_2274: rect2274(1727000, 670067, 323, 213), area_sqft: 68799, levels: 2, stalls_per_level: 194, capacity_stalls: 388, stalls: 238, sf_per_stall: 370 },
  },
  greens: [{ name: 'Courtyard on the garage deck', geom_2274: rect2274(1727067, 670134, 189, 79), area_sqft: 27324 }],
  amenity: [{ name: 'Pool deck', geom_2274: rect2274(1727180, 670146, 60, 30), area_sqft: 1800 }],
  metrics: {
    gsf: 232425, units: 131, stalls: 238, stories: 5, garage_levels: 2, residential_levels: 3,
    capture_pct: 54.8, capture_vs_surface_frontier_pct: 116.2, parking_limited: false, far: 1.65, coverage_pct: 63.9, density_du_ac: 40.5,
    mix: [
      { pct: 10, type: 'studio', units: 13 },
      { pct: 40, type: '1br', units: 52 },
      { pct: 35, type: '2br', units: 45 },
      { pct: 15, type: '3br', units: 19 },
    ],
  },
  flags: ['wrap_v1_deterministic', 'pattern_wrap_garage_courtyard', 'garage_top_level_partial_44_of_194_stalls'],
};

describe('mixed surface and structured parking', () => {
  const mixed = {
    ...WRAP_RESP,
    parking: {
      ...WRAP_RESP.parking,
      stalls: 154,
      stalls_required_at_placed: 154,
      garage: { ...WRAP_RESP.parking!.garage, stalls: 59 },
      bays: [{ geom_2274: rect2274(1727300, 670200, 96, 100), area_sqft: 9600, stalls: 95 }],
    },
    metrics: { ...WRAP_RESP.metrics, stalls: 154 },
  } satisfies SeedFamilyResponse;

  it('reconciles separately counted surface and engine garage stalls with the site total', () => {
    const out = seedFamilyPlanToElements(mixed);
    expect(out.metrics).toMatchObject({ stallsDrawn: 95, stallsStructured: 59,
      stallsProvided: 154, stallsRequired: 154, parkingStatus: 'verified' });
    expect(out.metrics?.stallsReachable).toBeUndefined();
    expect(out.flags).not.toContain('parking_summary_disagrees');
    expect(parkingSupplyTruth(out.elements, out.metrics)).toMatchObject({
      drawnSurface: 95, structuredAuthoritative: 59, provided: 154, reachable: null,
    });
  });

  it('does not erase an engine summary that disagrees with the two component counts', () => {
    const out = seedFamilyPlanToElements({ ...mixed, metrics: { ...mixed.metrics, stalls: 159 } });
    expect(out.metrics).toMatchObject({ stallsProvided: 154, stallsReported: 159, parkingStatus: 'needs_verification' });
    expect(out.metrics?.parkingStatusReason).toContain('surface bays and garage hold 154');
    expect(out.flags).toContain('parking_summary_disagrees');
  });

  it('does not infer a missing component from the summary or treat it as zero', () => {
    const out = seedFamilyPlanToElements({
      ...mixed, parking: { ...mixed.parking, bays: [mixed.parking.bays[0]!, {
        geom_2274: rect2274(1727400, 670200, 96, 100), area_sqft: 9600,
      }] },
    });
    expect(out.metrics?.stallsDrawn).toBeUndefined();
    expect(out.metrics?.stallsProvided).toBeUndefined();
    expect(out.metrics?.parkingStatus).toBe('needs_verification');
    expect(parkingSupplyTruth(out.elements, out.metrics)).toMatchObject({
      drawnSurface: null, structuredAuthoritative: 59, provided: null,
    });
  });
});

describe('reconcileMixToPlanUnits (OVE-7: Main St 131 vs 129)', () => {
  const flooredMain = [
    { pct: 10, type: 'studio', units: 13 },
    { pct: 40, type: '1br', units: 52 },
    { pct: 35, type: '2br', units: 45 },
    { pct: 15, type: '3br', units: 19 },
  ];

  it('tops up the engine\'s floored mix to the plan unit count with largest remainder', () => {
    const got = reconcileMixToPlanUnits(flooredMain, 131);
    expect(got.map(r => r.units)).toEqual([13, 52, 46, 20]);
    expect(got.reduce((s, r) => s + (r.units ?? 0), 0)).toBe(131);
  });

  it('leaves an exact mix alone and never drops typed homes when the mix is long', () => {
    expect(reconcileMixToPlanUnits(flooredMain, 129)).toEqual(flooredMain);
    const long = [
      { pct: 10, type: 'studio', units: 14 },
      { pct: 40, type: '1br', units: 52 },
      { pct: 35, type: '2br', units: 46 },
      { pct: 15, type: '3br', units: 20 },
    ];
    expect(reconcileMixToPlanUnits(long, 131)).toEqual(long);
  });
});

describe('the wrap payload (wrap_v1) rides the seed family', () => {
  it('is the seed family — native 2274 structures', () => {
    expect(isSeedFamilyResponse(WRAP_RESP)).toBe(true);
  });

  it('renders the four bars by their place in the ring, the garage as a structured deck, the court and the pool', () => {
    const { elements, metrics, basis, flags } = seedFamilyPlanToElements(WRAP_RESP);

    const bars = elements.filter(e => e.type === 'building' && e.properties?.use === 'residential');
    expect(bars).toHaveLength(4);
    expect(bars.map(b => b.name)).toEqual([
      expect.stringMatching(/^Frontage bar · 5 stories · \d+ units$/),
      expect.stringMatching(/^Rear bar · 5 stories · \d+ units$/),
      expect.stringMatching(/^Side bar · 5 stories · \d+ units$/),
      expect.stringMatching(/^Side bar · 5 stories · \d+ units$/),
    ]);
    // the server's floored mix (129) is reconciled to the 131-unit headline, then shared by GSF
    const unitsOnSheet = bars.reduce((s, b) => s + (b.properties?.unitMix as Array<{ count: number }>).reduce((t, u) => t + u.count, 0), 0);
    expect(unitsOnSheet).toBe(131);
    expect(bars.map(b => Number(/(\d+) units/.exec(b.name ?? '')?.[1]))).toEqual([60, 36, 18, 17]);
    expect(reconcileUnitMix(bars, metrics?.totalUnits).residual).toBe(0);
    expect(bars[0].properties?.overGarage).toBe(false);
    expect(bars[1].properties?.overGarage).toBe(true);
    expect(bars[1].properties?.residentialLevels).toBe(3);

    const garage = elements.find(e => e.id === 'mfgen-garage');
    expect(garage?.type).toBe('parking');
    expect(garage?.name).toBe('Garage · 2 levels · 238 stalls');
    expect(garage?.properties?.structured).toBe(true);
    expect(garage?.properties?.levels).toBe(2);
    expect(garage?.properties?.parkingSpaces).toBe(238);
    expect(garage?.properties?.dashed).toBe(true);

    const court = elements.find(e => e.type === 'greenspace');
    expect(court?.name).toBe('Courtyard on the garage deck');
    expect(court?.properties?.areaSqFt).toBeLessThan(27324);
    const pool = elements.find(e => e.type === 'building' && e.properties?.use === 'amenity');
    expect(pool?.name).toBe('Pool deck');
    expect(pool?.properties?.outdoor).toBe(true);
    expect(pool?.properties?.outdoorUse).toBe('pool');
    expect(pool?.properties?.poolLevel).toBe('garage-deck');
    expect(pool?.properties?.areaSqFt).toBeGreaterThan(3200);
    const assessment = assessPools(elements)[0]!;
    expect(assessment).toMatchObject({ status: 'included', support: 'garage-deck', deckElevationFt: 24, fit: { room: { seating: true } } });
    expect(poolWaterSf(assessment.fit!)).toBeGreaterThan(1000);
    const water = buildMassingData(elements).slabs.find(s => s.surface === 'pool-water')!;
    expect(water.polygon[0]?.[0]?.[2]).toBeCloseTo(24 * 0.3048);


    const drives = elements.filter(e => e.type === 'circulation');
    expect(drives.map(d => d.name)).toEqual(['Access drive', 'Rear drive']);

    expect(metrics?.totalBuiltSF).toBe(232425);
    expect(metrics?.totalUnits).toBe(131);
    expect(metrics?.stallsProvided).toBe(238);
    expect(metrics?.stallsRequired).toBe(226);
    expect(metrics?.siteCoveragePct).toBe(63.9);
    expect(metrics?.achievedFAR).toBe(1.65);
    expect(metrics?.parkingStrategy).toBe('wrap_garage');
    expect(metrics?.capturePct).toBe(54.8);
    expect(basis).toContain('access: side drive + rear drive');
    expect(flags).toContain('pattern_wrap_garage_courtyard');

    // The garage under the bars is the deck, not an overlap: the gate passes.
    expect(validatePlanElements(elements).ok).toBe(true);
    expect(elements.every(isMfPlanElement)).toBe(true);
  });

  it('the garage has a road: the side drive reaches the curb and touches the deck', () => {
    const { elements } = seedFamilyPlanToElements(WRAP_RESP);
    // the parcel line, 3 ft outside the drive's curb end, in the canvas frame
    const parcel = elements.find(e => e.id === 'mfgen-drive-1')!.geometry.coordinates[0] as number[][];
    const xs = parcel.map(p => p[0]); const ys = parcel.map(p => p[1]);
    const ring = [[Math.min(...xs) - 200, Math.min(...ys) - 0.5], [Math.max(...xs) + 100, Math.min(...ys) - 0.5], [Math.max(...xs) + 100, Math.max(...ys) + 100], [Math.min(...xs) - 200, Math.max(...ys) + 100], [Math.min(...xs) - 200, Math.min(...ys) - 0.5]];
    const a = mfAccessSummary(elements, ring);
    expect(a.curb).toBe(true);
    expect(a.bays).toBe(1); // the garage
    expect(a.served).toBe(1);
  });

  it('names the pattern in deal language', () => {
    expect(patternLabel('wrap_garage_courtyard')).toBe('Texas wrap: units wrapping a garage, courtyard on the deck');
  });
});

// podium_v1 (2026-11-27): structured stalls, over_garage buildings, garage_entry apron —
// but no parking.garage outline. Live audit: program shows podium garage parking while
// 3D and Section had no volume or entrance (OVE-9).
const PODIUM_RESP: SeedFamilyResponse = {
  parcel_ogc_fid: 410000,
  typology: 'multifamily',
  seed: 1,
  generator_version: 'podium_v1',
  plan_basis:
    '180000 GSF podium plan @ 6 st (5 over 1 podium) · 116 units @ ~1550 GSF · 162/162 stalls (market target 162; 0 below-grade levels) · coverage 55% · FAR 2.1 · generator: podium_v1',
  buildings: [{
    structure_id: 1,
    role: 'residential_over_podium',
    geom_2274: rect2274(1727000, 670000, 200, 120),
    footprint_sqft: 24000,
    gsf: 144000,
    stories: 6,
    residential_levels: 5,
    podium_levels: 1,
    over_garage: true,
    is_single_polygon: true,
  }],
  drives: [{
    role: 'garage_entry',
    geom_2274: rect2274(1727200, 669970, 40, 30),
    area_sqft: 1200,
  }],
  parking: {
    bays: [],
    structured: true,
    stalls: 162,
    stalls_required: 162,
    ground_level_stalls: 162,
    levels_below_grade: 0,
    stalls_per_level: 162,
    strategy: 'podium_garage',
  },
  greens: [{ name: 'Podium deck courtyard', geom_2274: rect2274(1727050, 670030, 80, 50), area_sqft: 4000 }],
  metrics: {
    gsf: 180000, units: 116, stalls: 162, stories: 6, parking_limited: false, far: 2.1, coverage_pct: 55,
  },
  flags: ['podium_v1'],
};

describe('podium_v1 structured parking without a garage outline', () => {
  it('passes resident paths from the solver into the sourced garage without creating missing segments', () => {
    const door=[1727010,670009];
    const r:SeedFamilyResponse={...PODIUM_RESP,parking:{...PODIUM_RESP.parking,resident_routes:[{
      id:'resident-a',garage_index:1,building_structure_id:1,story:2,
      garage_door_2274:{type:'Point',coordinates:door},
      garage_walk_2274:{type:'LineString',coordinates:[door,[1727020,670009]]},
    }]}};
    const mapped=seedFamilyPlanToElements(r);
    const routes=mapped.elements.find(e=>e.id==='mfgen-garage')?.properties?.garageResidentRoutes;
    expect(routes).toEqual([expect.objectContaining({id:'resident-a',garageIndex:1,buildingId:'mfgen-bldg-1',story:2,sharedDatum:false})]);
    expect(routes?.[0]?.garageWalk?.[0]).toEqual(routes?.[0]?.garageDoor);
    expect(routes?.[0]?.corridor).toBeUndefined();
  });

  it('synthesizes an operable garage plate: the claim modeled (Eric #301), the stalls laid out drawn (NUM-9)', () => {
    const { elements, metrics, parkingFacility, flags } = seedFamilyPlanToElements(PODIUM_RESP);
    const garage = elements.find(e => e.id === 'mfgen-garage');
    expect(garage?.type).toBe('parking');
    expect(garage?.properties?.structured).toBe(true);
    expect(garage?.properties?.synthesized).toBe(true);
    expect(garage?.properties?.operable).toBe(true);
    expect(garage?.properties?.schematic).toBe(false);
    expect(garage?.properties?.note).toMatch(/operable client garage/i);
    expect(garage?.properties?.areaSqFt).toBeUndefined(); // never as engine area
    expect(garage?.name).toMatch(/^Garage ·/);
    expect(garage?.properties?.dashed).toBeUndefined();
    expect(garage?.properties?.levels).toBe(1);
    expect(garage?.properties?.stalls).toBe(162);
    expect(garage?.properties?.garageEntries?.length).toBeGreaterThan(0);
    expect(elements.find(e => e.type === 'building')?.properties?.overGarage).toBe(true);
    expect(elements.find(e => e.type === 'building')?.properties?.podiumLevels).toBe(1);
    expect(elements.find(e => e.name === 'Garage entry')).toBeTruthy();
    // Client plate: the engine's claim stays modeled; the stalls its levels lay out are the plan's drawn parking (NUM-9)
    expect(metrics?.stallsSchematic).toBeUndefined();
    expect(metrics?.stallsModeled).toBe(162);
    const laid = (metrics?.garageLevelStalls ?? []).reduce((t, l) => t + l.drawn, 0);
    expect(laid).toBeGreaterThan(0);
    expect(metrics?.stallsStructured).toBe(laid);
    expect(metrics?.stallsProvided).toBe(laid);
    expect(metrics?.parkingStatus).toBe('needs_verification');
    expect(metrics?.parkingStatusReason).toMatch(/modeled/i);
    expect(metrics?.parkingStrategy).toBe('podium_garage');
    expect(metrics?.stallsRequired).toBe(162);
    expect(parkingFacility?.schematic).toBe(false);
    expect(parkingFacility?.provenance).toBe('client_garage');
    expect(parkingFacility!.counts.placed!).toBeGreaterThan(0);
    expect(parkingFacility!.accessPoints.some(a => a.kind === 'portal')).toBe(true);
    expect(flags).toContain('parking_facility_operable');
    expect(flags).not.toContain('parking_facility_schematic');
    expect(validatePlanElements(elements).ok).toBe(true);
  });

  it('names its courts by role, and a courtyard at grade the wings wrap is open ground, not garage (podium-courts-1)', () => {
    const atGrade = { role: 'at_grade_courtyard', geom_2274: rect2274(1727000, 670200, 120, 80), area_sqft: 9600 };
    const deck = { role: 'podium_deck_courtyard', geom_2274: rect2274(1727050, 670030, 80, 50), area_sqft: 4000 };
    const plain = seedFamilyPlanToElements({ ...PODIUM_RESP, greens: [deck] });
    const withCourt = seedFamilyPlanToElements({ ...PODIUM_RESP, greens: [deck, atGrade] });
    const court = withCourt.elements.find(e => e.name === 'Courtyard at grade');
    expect(court?.type).toBe('greenspace');
    expect(court?.properties?.atGrade).toBe(true);
    expect(withCourt.elements.find(e => e.name === 'Podium deck courtyard')).toBeTruthy();
    // the garage plate is the same with or without the at-grade courtyard: it never spans the open pocket
    const plate = (r: typeof plain) => JSON.stringify(r.elements.find(e => e.id === 'mfgen-garage')?.geometry);
    expect(plate(withCourt)).toBe(plate(plain));
  });

  it('does not invent a second garage when wrap already shipped parking.garage', () => {
    const { elements } = seedFamilyPlanToElements(WRAP_RESP);
    const garages = elements.filter(e => e.type === 'parking' && e.properties?.structured === true);
    expect(garages).toHaveLength(1);
    expect(garages[0]?.id).toBe('mfgen-garage');
    expect(garages[0]?.properties?.synthesized).toBeUndefined();
    expect(garages[0]?.properties?.schematic).toBeUndefined();
    expect(garages[0]?.name).toBe('Garage · 2 levels · 238 stalls');
    expect(garages[0]?.properties?.areaSqFt).toBe(68799); // engine area preserved
  });
});

// 0 Whites Creek Pike (RM9, 5.9 ac), live 2026-11-09, the scope's first
// reproduction: the max-GSF generator drew two bars of 20,190 and 7,134 sf
// (3 floors) under a 53-unit plan, six bays holding 32+85+10+108+8+49 stalls
// under a summary of 85, and 92 required. The header read "35 one-beds" (the
// GFA estimate: 64 + 23 units), the tabulation "1 Bed 1" (reconciled to 53),
// the canvas "108 stalls" on one bay under a header of 85.
const WHITES_CREEK: SeedFamilyResponse = {
  parcel_ogc_fid: 680339,
  typology: 'multifamily',
  seed: 1,
  generator_version: 'mf_max_gsf_v1',
  plan_basis: 'Max GSF 82150 · achieved 80471 (98.0%) · 2 bars × 3 floors · 53 units @ 1518 GSF/unit · 296/92 stalls · clamp: none · binding: density(units) · access connected',
  buildings: [
    { structure_id: 1, geom_2274: rect2274(1727000, 670000, 300, 67), footprint_sqft: 20190, floors: 3, is_single_polygon: true },
    { structure_id: 2, geom_2274: rect2274(1727000, 670200, 106, 67), footprint_sqft: 7134, floors: 3, is_single_polygon: true },
  ] as never,
  parking: {
    bays: [32, 85, 10, 108, 8, 49].map((stalls, i) => ({ geom_2274: rect2274(1727400 + i * 130, 670000, 120, 60), stalls })),
    stalls: 85,
  } as never,
  metrics: { gfa_sqft: 80471, units_est: 53, stalls: 85, stalls_required: 92, parking_ratio_provided: 5.58, floors: 3, bars: 2 } as never,
  flags: ['parking_ratio_hard_pass'],
};

describe('one selected plan across the header, the tabulation and the canvas (0 Whites Creek Pike, 2026-11-09)', () => {
  it('each bar\'s mix is generated from the units it carries, so the mixes sum to the engine\'s count', () => {
    const { elements, metrics } = seedFamilyPlanToElements(WHITES_CREEK);
    const bars = elements.filter(e => e.type === 'building');
    expect(bars.map(b => b.name)).toEqual(['Bldg 1 · 3 stories · 39 units', 'Bldg 2 · 3 stories · 14 units']);
    const mixUnits = bars.reduce((s, b) => s + (b.properties?.unitMix as Array<{ count: number }>).reduce((t, r) => t + r.count, 0), 0);
    expect(mixUnits).toBe(53);
    expect(metrics?.totalUnits).toBe(53);
    // no bar's mix is the GFA estimate any more (64 and 23 would sum to 87)
    expect((bars[0].properties?.unitMix as Array<{ count: number }>).reduce((t, r) => t + r.count, 0)).toBe(39);
  });

  it('counts the stalls the drawn bays hold, keeps the engine\'s summary as reported, and flags the disagreement', () => {
    const { elements, metrics, flags } = seedFamilyPlanToElements(WHITES_CREEK);
    const bays = elements.filter(e => e.type === 'parking');
    expect(bays.map(b => b.properties?.parkingSpaces)).toEqual([32, 85, 10, 108, 8, 49]);
    expect(metrics?.stallsDrawn).toBe(292);
    expect(metrics?.stallsReported).toBe(85);
    expect(metrics?.stallsProvided).toBe(292);
    expect(metrics?.stallsRequired).toBe(92);
    expect(flags).toContain('parking_summary_disagrees');
  });

  it('bays without their own counts still share the engine\'s total by area, with nothing to flag', () => {
    const { metrics, flags } = seedFamilyPlanToElements(SEED_RESP);
    expect(metrics?.stallsProvided).toBe(168);
    expect(metrics?.stallsDrawn).toBeUndefined();
    expect(metrics?.stallsReported).toBe(168);
    expect(flags).not.toContain('parking_summary_disagrees');
  });

  it('the legacy mapper counts its parking pieces the same way', () => {
    const { metrics, flags } = mfPlanToElements(RESP);
    expect(metrics?.stallsDrawn).toBe(52);
    expect(metrics?.stallsProvided).toBe(52);
    expect(flags).not.toContain('parking_summary_disagrees');
    const off = mfPlanToElements({ ...RESP, metrics: { ...RESP.metrics, stalls: 60 } });
    expect(off.metrics?.stallsProvided).toBe(52);
    expect(off.metrics?.stallsReported).toBe(60);
    expect(off.flags).toContain('parking_summary_disagrees');
  });
});

describe('parking status: what the sheet can stand on (the cohort retest, 2026-11-09)', () => {
  it('bays and summary that disagree need verification, with both values kept', () => {
    const { metrics } = seedFamilyPlanToElements(WHITES_CREEK);
    expect(metrics?.parkingStatus).toBe('needs_verification');
    expect(metrics?.parkingStatusReason).toContain('292 stalls');
    expect(metrics?.parkingStatusReason).toContain('summary says 85');
    expect(metrics?.stallsDrawn).toBe(292);
    expect(metrics?.stallsReported).toBe(85);
  });

  it('bays that agree with the summary are verified; a plan with only a summary is verified', () => {
    const agreeing = { ...WHITES_CREEK, parking: { ...(WHITES_CREEK.parking as object), bays: [40, 45].map((stalls, i) => ({ geom_2274: rect2274(1727400 + i * 130, 670000, 120, 60), stalls })), stalls: 85 } } as SeedFamilyResponse;
    expect(seedFamilyPlanToElements(agreeing).metrics?.parkingStatus).toBe('verified');
    expect(seedFamilyPlanToElements(SEED_RESP).metrics?.parkingStatus).toBe('verified');
  });

  it('zero stalls provided with a known requirement is a verified shortfall, not an unknown', () => {
    const none = { ...WHITES_CREEK, parking: { bays: [], stalls: 0 }, metrics: { ...(WHITES_CREEK.metrics as object), stalls: 0 } } as SeedFamilyResponse;
    const { metrics } = seedFamilyPlanToElements(none);
    expect(metrics?.stallsProvided).toBe(0);
    expect(metrics?.stallsRequired).toBe(92);
    expect(metrics?.parkingStatus).toBe('verified');
  });

  it('no requirement from the engine stays undefined (the table says typology defaults)', () => {
    const noReq = { ...WHITES_CREEK, metrics: { ...(WHITES_CREEK.metrics as object), stalls_required: undefined } } as SeedFamilyResponse;
    expect(seedFamilyPlanToElements(noReq).metrics?.stallsRequired).toBeUndefined();
  });

  it('the house sketch\'s requirement is not evaluated: unknown, not 0 (1289 Currey Rd)', () => {
    const house = {
      ...WHITES_CREEK,
      buildings: [{ structure_id: 1, geom_2274: rect2274(1727000, 670000, 40, 30), footprint_sqft: 437, floors: 1, is_single_polygon: true }] as never,
      parking: undefined,
      metrics: { gfa_sqft: 437, units: 1 } as never,
    } as SeedFamilyResponse;
    const { metrics } = seedFamilyPlanToElements(house, { idPrefix: 'sfseed', house: true });
    expect(metrics?.parkingStatus).toBe('not_evaluated');
    expect(metrics?.stallsRequired).toBeUndefined();
    expect(metrics?.parkingStatusReason).toContain('not evaluated');
  });

  it('the legacy mapper carries the same status', () => {
    expect(mfPlanToElements(RESP).metrics?.parkingStatus).toBe('verified');
    expect(mfPlanToElements({ ...RESP, metrics: { ...RESP.metrics, stalls: 60 } }).metrics?.parkingStatus).toBe('needs_verification');
  });
});

describe('explainStallCounts: 2600 W Heiman St, audit 2026-11-22 (127 drawn, 20 reported, 122 required)', () => {
  // the eight bays of the live answer on 2026-11-23: only two carry an area
  const BAYS = [15, 10, 10, 10, 10].map(stalls => ({ stalls }))
    .concat([{ stalls: 10, area_sqft: 1830 }, { stalls: 10, area_sqft: 1880 }] as never, [{ stalls: 52 }]);

  it('accounts for all 107 stalls from the engine\'s own payload', () => {
    const why = explainStallCounts(BAYS, 20, 70, 1.84);
    expect(why).toContain('adds up only the 2 of 8 bays that carry an area');
    expect(why).toContain('hold 107 more');
    expect(why).toContain('gives 129, in line with the 127 drawn');
    // explained is not verified: the status holds until the bays are reached from the street
    const st = parkingStatusOf(127, 20, why);
    expect(st.parkingStatus).toBe('needs_verification');
    expect(st.parkingCountNote).toBe(why);
    expect(st.parkingStatusReason).toContain('does not verify the supply');
  });

  it('leaves a difference it cannot account for as needing verification', () => {
    // the summary is not the area-bearing bays
    expect(explainStallCounts(BAYS, 85, 70, 1.84)).toBeNull();
    // the ratio does not land on the drawn total
    expect(explainStallCounts(BAYS, 20, 70, 1.2)).toBeNull();
    // no ratio to check against
    expect(explainStallCounts(BAYS, 20, 70, null)).toBeNull();
    // every bay carries an area: the summary skipped nothing
    expect(explainStallCounts(BAYS.map(b => ({ ...b, area_sqft: 1800 })), 20, 70, 1.84)).toBeNull();
    expect(parkingStatusOf(127, 85, null).parkingStatus).toBe('needs_verification');
  });
});

// ── story counts under either name (2600 W Heiman, 2026-11-23) ───────────────
// The production answer for this scheme carried `floors: 5` on each of four residential
// buildings and `metrics.floors: 5`, with the floor area under `gfa_sqft`. The sheet drew them
// three stories high, because only `stories` was read.
import { storyCount } from './generateMfPlan';
import { buildingHeight } from '../scene/heights';

describe('story counts are read under either field name', () => {
  const heiman = {
    parcel_ogc_fid: 553450,
    typology: 'multifamily',
    generator_version: 'mf_max_gsf_v1',
    buildings: [1, 2, 3, 4].map(i => ({ structure_id: i, geom_2274: rect2274(1727000 + i * 90, 670000, 70, 78), footprint_sqft: 5425, floors: 5 })),
    amenity: [{ name: 'Clubhouse', geom_2274: rect2274(1727000, 670120, 60, 30), area_sqft: 1800 }],
    metrics: { floors: 5, gfa_sqft: 106776, units_est: 70 },
  } as unknown as SeedFamilyResponse;

  it('draws W Heiman five stories high, and leaves the amenity at one', () => {
    const { elements, flags } = seedFamilyPlanToElements(heiman);
    const homes = elements.filter(e => e.type === 'building' && e.properties?.use === 'residential');
    expect(homes).toHaveLength(4);
    for (const b of homes) {
      expect(b.properties?.stories).toBe(5);
      expect(b.properties?.floors).toBe(5);
      expect(b.properties?.storiesBasis).toBe('building');
      expect(b.name).toMatch(/5 stories/);
      // 14 ft ground story and four at 10 ft: the estimate every view reads
      expect(buildingHeight('apartments', b.properties?.floors).aboveGradeFt).toBe(54);
    }
    const amenity = elements.find(e => e.properties?.use === 'amenity');
    expect(amenity?.properties?.stories).toBe(1);
    expect(flags).not.toContain('stories_assumed_no_count_in_plan');
  });

  it('keeps the homes and the floor area the engine reported: a drawing correction changes neither', () => {
    const { metrics } = seedFamilyPlanToElements(heiman);
    expect(metrics?.totalBuiltSF).toBe(106776);
    expect(metrics?.totalUnits).toBe(70);
  });

  it('reads the building before the scheme, and either name on each', () => {
    expect(storyCount({ stories: 4 }, { stories: 6 })).toEqual({ stories: 4, basis: 'building', conflict: false });
    expect(storyCount({ floors: 4 }, { floors: 6 })).toEqual({ stories: 4, basis: 'building', conflict: false });
    expect(storyCount({}, { floors: 6 })).toEqual({ stories: 6, basis: 'scheme', conflict: false });
    expect(storyCount({}, { stories: 2 })).toEqual({ stories: 2, basis: 'scheme', conflict: false });
  });

  it('a mixed-height plan keeps each building its own count', () => {
    const mixed = { ...heiman, buildings: (heiman.buildings ?? []).map((b, i) => ({ ...b, floors: i === 0 ? 3 : 5 })) } as unknown as SeedFamilyResponse;
    const got = seedFamilyPlanToElements(mixed).elements.filter(e => e.properties?.use === 'residential').map(e => e.properties?.stories);
    expect(got).toEqual([3, 5, 5, 5]);
  });

  it('says so when the two names disagree, and draws the taller', () => {
    expect(storyCount({ stories: 3, floors: 5 }, {})).toEqual({ stories: 5, basis: 'building', conflict: true });
    const both = { ...heiman, buildings: (heiman.buildings ?? []).map(b => ({ ...b, stories: 3 })) } as unknown as SeedFamilyResponse;
    expect(seedFamilyPlanToElements(both).flags).toContain('stories_conflict_in_plan');
  });

  it('falls back to what the floor area implies, and only then to an assumption that is flagged', () => {
    expect(storyCount({}, {}, 5000, 20000)).toEqual({ stories: 4, basis: 'floor_area', conflict: false });
    expect(storyCount({}, {})).toEqual({ stories: 3, basis: 'assumed', conflict: false });
    const bare = { ...heiman, metrics: { gfa_sqft: 106776 }, buildings: (heiman.buildings ?? []).map(b => ({ structure_id: b.structure_id, geom_2274: b.geom_2274 })) } as unknown as SeedFamilyResponse;
    const { elements, flags } = seedFamilyPlanToElements(bare);
    expect(elements.find(e => e.properties?.use === 'residential')?.properties?.storiesBasis).toBe('assumed');
    expect(flags).toContain('stories_assumed_no_count_in_plan');
  });
});

describe('realizeMfFeedback (an apartment design adjusted from plan feedback)', () => {
  it('sends the changes and returns the design with its checks and the checks of the design it started from', async () => {
    const { realizeMfFeedback } = await import('./generateMfPlan');
    rpcMock.mockResolvedValueOnce({ data: { plan: { regime: 'l_scheme:exact' }, checks: { units: 35, fails: ['usable_green'] }, base_checks: { units: 35, fails: ['usable_green'] }, applied_settings: { parti: 'L_scheme_bar_on_frontage_wing_deep' } }, error: null });
    const r = await realizeMfFeedback(488278, 'ctx-1', { pattern: 'L_scheme_bar_on_frontage_wing_deep', params: {} });
    expect(rpcMock).toHaveBeenCalledWith('fn_mf_plan_feedback_realize', { p_ogc_fid: 488278, p_context_id: 'ctx-1', p_changes: { pattern: 'L_scheme_bar_on_frontage_wing_deep', params: {} } });
    expect(r).toMatchObject({ checks: { units: 35 }, baseChecks: { units: 35 }, error: null });
  });
  it('reports the engine\'s reason when no design comes back', async () => {
    const { realizeMfFeedback } = await import('./generateMfPlan');
    rpcMock.mockResolvedValueOnce({ data: { error: 'no apartment design to adjust on this parcel yet' }, error: null });
    expect((await realizeMfFeedback(1, 'c', { pattern: null, params: {} })).error).toBe('no apartment design to adjust on this parcel yet');
  });
});

describe('the market unit program on the drawing (owner 2026-11-30: the planner uses the market unit mix)', () => {
  it('draws each building with the homes and mix the market program puts there, at the comps\' sizes and rents', () => {
    const resp = {
      ...SEED_RESP,
      buildings: [
        { ...SEED_RESP.buildings![0]!, structure_id: 1, gsf: 24000, units: 26, unit_mix: { studio: 4, '1br': 15, '2br': 6, '3br': 1 } },
        { ...SEED_RESP.buildings![0]!, structure_id: 2, geom_2274: rect2274(1727300, 670000, 80, 60), gsf: 8375, units: 9, unit_mix: { studio: 1, '1br': 6, '2br': 2 } },
      ],
      metrics: { ...SEED_RESP.metrics, units: 35, gsf: 32375, mix: undefined },
      unit_program_feedback: { units: 35, unit_mix: { studio: 5, '1br': 21, '2br': 8, '3br': 1 }, by_type: { studio: { net_sf: 524, rent_month: 1602 }, '1br': { net_sf: 695, rent_month: 2032 }, '2br': { net_sf: 1097, rent_month: 3107 }, '3br': { net_sf: 1501, rent_month: 4905 } } },
    } as unknown as SeedFamilyResponse;
    const blds = seedFamilyPlanToElements(resp).elements.filter(e => e.type === 'building');
    const mixOf = (i: number) => Object.fromEntries((blds[i]!.properties.unitMix as Array<{ type: string; count: number }>).map(m => [m.type, m.count]));
    expect(mixOf(0)).toEqual({ studio: 4, '1br': 15, '2br': 6, '3br': 1 });
    expect(mixOf(1)).toEqual({ studio: 1, '1br': 6, '2br': 2 });
    expect(blds[0]!.properties.planUnits).toBe(26);
    expect(blds[1]!.properties.planUnits).toBe(9);
    const oneBed = (blds[0]!.properties.unitMix as Array<{ type: string; avgSqft: number; rentPerMonth: number }>).find(m => m.type === '1br')!;
    expect(oneBed.avgSqft).toBe(695);
    expect(oneBed.rentPerMonth).toBe(2032);
  });
  it('keeps the standard mix when the plan carries no program', () => {
    const blds = seedFamilyPlanToElements({ ...SEED_RESP, metrics: { ...SEED_RESP.metrics, mix: undefined } } as unknown as SeedFamilyResponse).elements.filter(e => e.type === 'building');
    expect((blds[0]!.properties.unitMix as Array<{ count: number }>).reduce((s, m) => s + m.count, 0)).toBe(75);
  });
});

// Live audit P0: Ocala / Gallatin designated entry was mid-frontage while the
// driveway approached elsewhere. With mapped frontage in hand, the adapter
// re-anchors and spurs the last few feet to the curb.
describe('seedFamilyPlanToElements — Ocala/Gallatin entry re-anchor', () => {
  const cases = [
    { name: '441 Ocala Dr', file: './__fixtures__/ocala-664749-entry.json' },
    { name: '2600 Gallatin Pike', file: './__fixtures__/gallatin-624220-entry.json' },
  ] as const;

  for (const { name, file } of cases) {
    it(`${name}: re-anchors site entry and adds a curb spur`, async () => {
      const fix = (await import(file)).default as {
        parcel_ogc_fid: number;
        access: { side: string };
        entry_2274: { type: string; coordinates: number[] };
        drive_geom_2274: { type: string; coordinates: number[][][] };
        primary_frontage_2274: { type: string; coordinates: number[][] };
      };
      const { feature4326To3857 } = await import('../../../utils/reproject');
      const { geom2274To4326 } = await import('../../../utils/tnStatePlane');
      const frontageLine = (feature4326To3857(geom2274To4326(fix.primary_frontage_2274 as never) as never) as { coordinates: number[][] }).coordinates;

      const resp: SeedFamilyResponse = {
        parcel_ogc_fid: fix.parcel_ogc_fid,
        typology: 'multifamily',
        generator_version: 'seed_v2',
        buildings: [{
          structure_id: 1,
          geom_2274: rect2274(fix.entry_2274.coordinates[0]! - 80, fix.entry_2274.coordinates[1]! - 200, 120, 80),
          footprint_sqft: 9600,
          gsf: 28800,
          stories: 3,
          is_single_polygon: true,
        }],
        drives: [{
          kind: 'access',
          geom_2274: fix.drive_geom_2274 as never,
          entry_2274: fix.entry_2274 as never,
        }],
        access: { side: fix.access.side },
        parking: { bays: [], stalls: 40, strategy: 'aisle_first', stalls_required: 40 },
        metrics: { gsf: 28800, units: 20, stalls: 40, stories: 3 },
        flags: ['seed_v2_deterministic'],
      };

      const { elements, flags } = seedFamilyPlanToElements(resp, { frontageLines: [frontageLine] });
      expect(flags).toContain('entry_reanchored_to_frontage_contact');
      expect(flags).not.toContain('none'); // access.side "none" must not become a lane claim

      const accessDrive = elements.find(e => e.type === 'circulation' && e.properties?.siteEntry);
      expect(accessDrive).toBeTruthy();
      expect(accessDrive!.properties?.entryReanchored).toBe(true);
      expect(accessDrive!.properties?.accessSide).toBeUndefined();

      const spur = elements.find(e => e.properties?.curbSpur === true);
      expect(spur).toBeTruthy();

      const entry = accessDrive!.properties!.siteEntry as number[];
      // Anchored entry lands on the primary frontage (within ~2 canvas metres).
      let best = Infinity;
      for (let i = 1; i < frontageLine.length; i++) {
        const ax = frontageLine[i - 1]![0]!, ay = frontageLine[i - 1]![1]!;
        const bx = frontageLine[i]![0]!, by = frontageLine[i]![1]!;
        const ex = bx - ax, ey = by - ay, len2 = ex * ex + ey * ey;
        const t = len2 > 0 ? Math.max(0, Math.min(1, ((entry[0]! - ax) * ex + (entry[1]! - ay) * ey) / len2)) : 0;
        best = Math.min(best, Math.hypot(entry[0]! - (ax + t * ex), entry[1]! - (ay + t * ey)));
      }
      expect(best).toBeLessThan(2);

      // With the spur, the drawn network reaches the mapped frontage.
      const access = mfAccessSummary(elements, null, 3, frontageLine);
      expect(access.curb).toBe(true);
    });
  }
});

import { engineEntryProps } from './generateMfPlan';
describe('engine grading travels on the apartment building (owner 12-09: 3D, 2D, grading and pro forma in tandem)', () => {
  it('maps the engine floor and entry fields, and drops empty ones', () => {
    expect(engineEntryProps({ pad_elevation_ft: 620.5, entry_tied: true, entry_reachable: true, entry_gap_ft: 0, buried_wall_ft: 0, nonunit_sf: 0 }))
      .toEqual({ padElevationFt: 620.5, entryTied: true, entryReachable: true, entryGapFt: 0 });
    expect(engineEntryProps({ pad_elevation_ft: '641.6', entry_tied: false, entry_reachable: false, entry_gap_ft: 16.9, buried_wall_ft: 120, nonunit_sf: 3720 }))
      .toEqual({ padElevationFt: 641.6, entryTied: false, entryReachable: false, entryGapFt: 16.9, buriedWallFt: 120, nonunitSf: 3720 });
    expect(engineEntryProps({})).toEqual({});
  });
});

describe('the buried wall line travels to the canvas', () => {
  it('projects the engine line (EPSG:2274) to canvas coordinates', () => {
    const p = engineEntryProps({ buried_wall_geom_2274: { type: 'LineString', coordinates: [[1779900, 622800], [1779950, 622800]] } });
    const w = p.buriedWall3857 as number[][][];
    expect(w).toHaveLength(1);
    expect(w[0]).toHaveLength(2);
    // about 50 ft (15 m) apart on the canvas, scaled by the Mercator factor at Nashville (~1.24)
    const d = Math.hypot(w[0]![1]![0]! - w[0]![0]![0]!, w[0]![1]![1]! - w[0]![0]![1]!);
    expect(d).toBeGreaterThan(15); expect(d).toBeLessThan(22);
    expect(engineEntryProps({ buried_wall_geom_2274: { type: 'Polygon', coordinates: [] } }).buriedWall3857).toBeUndefined();
  });
});

describe('the entrance route and the court travel to the canvas and the 3D', () => {
  it('maps the primary entrance route and the court plane points', () => {
    const p = engineEntryProps({ entry_primary: true, entry_route_kind: 'ramp', entry_rise_ft: -3.1, entry_ramp_runs: 2, entry_access: 'accessible',
      entry_route_geom_2274: { type: 'LineString', coordinates: [[1694247.7, 649058.1], [1694260.8, 649106.2]] } },
      { entry_grading: { court_plane_pts_2274: [[1, 2, 500], [3, 2, 501], [1, 4, 502]] } });
    expect((p.entryRoute3857 as number[][]).length).toBe(2);
    expect(p).toMatchObject({ entryRouteKind: 'ramp', entryRiseFt: -3.1, entryRampRuns: 2, entryAccess: 'accessible', courtPlanePts2274: [[1, 2, 500], [3, 2, 501], [1, 4, 502]] });
    // a bar that is not the structure's entrance carries no route
    expect(engineEntryProps({ entry_primary: false, entry_route_geom_2274: { type: 'LineString', coordinates: [[0, 0], [1, 1]] } }).entryRoute3857).toBeUndefined();
    expect(engineEntryProps({}, { entry_grading: { court_plane_pts_2274: [[1, 2]] } }).courtPlanePts2274).toBeUndefined();
  });
});
