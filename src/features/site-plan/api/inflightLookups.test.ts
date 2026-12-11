import { describe, it, expect, vi, beforeEach } from 'vitest';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('../../../lib/supabase', () => ({ supabase: { rpc } }));

import { fetchZoningUnitCaps } from './zoningCaps';
import { fetchHeightLimitStories } from './heightLimit';
import { fetchPermittedUses } from './designContext';
import { __resetShareCall } from '../../../lib/shareCall';

beforeEach(() => {
  rpc.mockReset();
  __resetShareCall();
});

describe('light lookups share one in-flight call (CAP-4 step 3)', () => {
  it('asks for the unit caps once when two readers open the same parcel together', async () => {
    let release: (v: unknown) => void = () => {};
    rpc.mockReturnValue(new Promise(r => { release = r; }));
    const a = fetchZoningUnitCaps(550510);
    const b = fetchZoningUnitCaps(550510);
    release({ data: { district: 'R6', multifamily: null, lots: { max: 95 } }, error: null });
    expect(await a).toEqual(await b);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('fn_zoning_unit_caps_app', { p_ogc_fid: 550510 });
  });

  it('asks for the height rule once per parcel and product', async () => {
    rpc.mockResolvedValue({ data: [{ topic: 'height_max_stories', status: 'adopted', value: 3 }], error: null });
    const [a, b] = await Promise.all([fetchHeightLimitStories(550510), fetchHeightLimitStories(550510)]);
    expect(a).toBe(3);
    expect(b).toBe(3);
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('asks for permitted uses once when the planner and another reader open together', async () => {
    rpc.mockResolvedValue({ data: { as_of_right: { single_family: true } }, error: null });
    const [a, b] = await Promise.all([fetchPermittedUses(553450), fetchPermittedUses(553450)]);
    expect(a).toEqual(b);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('fn_resolve_permitted_uses', { p_ogc_fid: 553450 });
  });
});
