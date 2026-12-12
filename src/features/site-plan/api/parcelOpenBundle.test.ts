import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('../../../lib/supabase', () => ({ supabase: { rpc } }));

vi.mock('./plannerContext', () => ({ compilePlannerContext: vi.fn(async () => null) }));
vi.mock('./seedPlan', () => ({ fetchSeedPlan: vi.fn(async () => null) }));

import { prefetchPlanner } from './prefetch';
import { fetchPermittedUses } from './designContext';
import { fetchHeightLimitStories } from './heightLimit';
import { fetchPlannerNeighbors } from './neighbors';
import { fetchParcelBuildability } from './parcelBuildability';
import { fetchParcelFrontage } from './parcelFrontage';
import { startParcelOpen } from './parcelOpenBundle';
import { fetchParcelTopo } from './parcelTopo';
import { fetchZoningUnitCaps } from './zoningCaps';

const flag = 'fn_parcel_open_bundle_on';
const bundle = 'fn_parcel_open_bundle';
const caps = 'fn_zoning_unit_caps_app';
const directCaps = { district: 'RM40', multifamily: { max: 349 } };
const ok = (data: unknown) => ({ data, error: null });
const answer = (fid: number) => ({
  parcel_ogc_fid: fid,
  bundle_version: 1,
  args: { radius_ft: 500, rules_product: 'single_family', typology: 'multifamily' },
  errors: {},
  parts: {
    frontage: { parcel_ogc_fid: fid, landlocked: false },
    buildability: { verdict: 'buildable' },
    permitted_uses: { as_of_right: { multi_family: true } },
    unit_caps: { district: 'R6', lots: { max: 43 } },
    rules: [{ topic: 'height_max_stories', status: 'adopted', value: 3 }],
    neighbors: { parcels: [], buildings: [], roads: [] },
    topo: { grid: {}, samples: [1] },
  },
});

let clock = 0;
beforeEach(() => {
  rpc.mockReset();
  vi.useFakeTimers();
  vi.setSystemTime(clock += 120_000);
});
afterEach(() => vi.useRealTimers());

it('shares one bundle between early drawer readers, the planner and later readers', async () => {
  const id = 550510;
  const { parts } = answer(id);
  rpc.mockResolvedValueOnce(ok(true)).mockResolvedValueOnce(ok(answer(id)));
  const drawer = prefetchPlanner(id, 'R6');
  startParcelOpen(id);
  await drawer;
  const uses = fetchPermittedUses(id);
  expect(await Promise.all([uses, fetchPlannerNeighbors(id), fetchParcelTopo(id)])).toEqual([
    parts.permitted_uses, parts.neighbors, { ...parts.topo, contours: [] },
  ]);
  expect(await Promise.all([fetchParcelFrontage(id), fetchParcelBuildability(id),
    fetchZoningUnitCaps(id), fetchHeightLimitStories(id)])).toEqual([parts.frontage, parts.buildability, parts.unit_caps, 3]);
  expect(rpc.mock.calls).toEqual([[flag, {}], [bundle, { p_ogc_fid: id }]]);
});

it('reads the public switch once across concurrent opens and does no bundling when off', async () => {
  rpc.mockResolvedValueOnce(ok(false)).mockResolvedValue(ok(directCaps));
  startParcelOpen(10);
  startParcelOpen(11);
  expect(await Promise.all([fetchZoningUnitCaps(10), fetchZoningUnitCaps(11)])).toEqual([directCaps, directCaps]);
  expect(rpc.mock.calls.map(([name]) => name)).toEqual([flag, caps, caps]);
});

it('keeps good parts and retries failed, missing or invalid parts directly', async () => {
  const id = 553602;
  const reply = answer(id);
  rpc.mockResolvedValueOnce(ok(true)).mockResolvedValueOnce(ok({
    ...reply, errors: { unit_caps: 'failed' },
    parts: { ...reply.parts, rules: null, buildability: {}, topo: undefined },
  })).mockResolvedValueOnce(ok(directCaps)).mockResolvedValueOnce(ok(reply.parts.rules))
    .mockResolvedValueOnce(ok(reply.parts.buildability)).mockResolvedValueOnce(ok(reply.parts.topo));
  startParcelOpen(id);
  expect(await fetchZoningUnitCaps(id)).toEqual(directCaps);
  expect(await fetchParcelFrontage(id)).toEqual(reply.parts.frontage);
  expect(await fetchHeightLimitStories(id)).toBe(3);
  expect(await fetchParcelBuildability(id)).toEqual(reply.parts.buildability);
  expect(await fetchParcelTopo(id)).toEqual({ ...reply.parts.topo, contours: [] });
  expect(rpc.mock.calls.map(([name]) => name)).toEqual([flag, bundle, caps, 'fn_rules_for_parcel', 'fn_parcel_buildability', 'fn_parcel_topo']);
});

it.each([
  ['off after the switch read', ok(null)],
  ['missing function', { data: null, error: { code: 'PGRST202' } }],
  ['another parcel', ok(answer(2))],
  ['other product', ok({ ...answer(1), args: { ...answer(1).args, rules_product: 'industrial' } })],
  ['unknown version', ok({ ...answer(1), bundle_version: 2 })],
])('keeps the original caps lookup for a bundle with %s', async (_, reply) => {
  rpc.mockResolvedValueOnce(ok(true)).mockResolvedValueOnce(reply).mockResolvedValueOnce(ok(directCaps));
  startParcelOpen(1);
  expect(await fetchZoningUnitCaps(1)).toEqual(directCaps);
  expect(rpc).toHaveBeenLastCalledWith(caps, { p_ogc_fid: 1 });
});

it('bounds the wait on the switch and tries the individual call on timeout', async () => {
  rpc.mockReturnValueOnce(new Promise(() => {})).mockResolvedValueOnce(ok(directCaps));
  startParcelOpen(1);
  const result = fetchZoningUnitCaps(1);
  await vi.advanceTimersByTimeAsync(2000);
  expect(await result).toEqual(directCaps);
  expect(rpc.mock.calls.map(([name]) => name)).toEqual([flag, caps]);
});

it('keeps combined sites and non-default height rules on their own RPCs', async () => {
  rpc.mockResolvedValueOnce(ok(directCaps)).mockResolvedValueOnce(ok(true)).mockResolvedValueOnce(ok(answer(1)))
    .mockResolvedValueOnce(ok([{ topic: 'height_max_stories', status: 'adopted', value: 8 }]));
  startParcelOpen(-1);
  expect(await fetchZoningUnitCaps(-1)).toEqual(directCaps);
  startParcelOpen(1);
  expect(await fetchHeightLimitStories(1)).toBe(3);
  expect(await fetchHeightLimitStories(1, 'multifamily')).toBe(8);
  expect(rpc).toHaveBeenLastCalledWith('fn_rules_for_parcel', { p_ogc_fid: 1, p_product: 'multifamily' });
});

it('aborts a stalled bundle and lets a subsequent open recheck the switch', async () => {
  const abortSignal = vi.fn((signal: AbortSignal) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  }));
  rpc.mockResolvedValueOnce(ok(true)).mockReturnValueOnce({ abortSignal }).mockResolvedValueOnce(ok(directCaps));
  startParcelOpen(1);
  const pending = fetchZoningUnitCaps(1);
  await vi.advanceTimersByTimeAsync(5000);
  expect(await pending).toEqual(directCaps);
  expect(abortSignal.mock.calls[0]?.[0].aborted).toBe(true);
  await vi.advanceTimersByTimeAsync(60_000);
  rpc.mockResolvedValueOnce(ok(true)).mockResolvedValueOnce(ok(answer(1)));
  startParcelOpen(1);
  expect(await fetchZoningUnitCaps(1)).toEqual(answer(1).parts.unit_caps);
  expect(rpc.mock.calls.map(([name]) => name)).toEqual([flag, bundle, caps, flag, bundle]);
});
