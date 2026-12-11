import { describe, it, expect, vi, beforeEach } from 'vitest';

const authMock = vi.hoisted(() => ({ getSession: vi.fn(), onAuthStateChange: vi.fn() }));
const rpcMock = vi.hoisted(() => vi.fn());

vi.mock('../../../lib/supabase', () => ({ supabase: { auth: authMock, rpc: rpcMock } }));

import { fetchPlanPattern, __clearPlanPatternCache } from './planPattern';
import { __resetAuthSession } from '../../../lib/authSession';

type AuthListener = (event: string, session: unknown) => void;
let authListener: AuthListener = () => undefined;

const PATTERN = { parcel_ogc_fid: 550510, pattern: 'subdivision_row_spine', selection_basis: { zoning_base: 'R6' } };

beforeEach(() => {
  vi.clearAllMocks();
  __resetAuthSession();
  __clearPlanPatternCache();
  authMock.onAuthStateChange.mockImplementation((l: AuthListener) => {
    authListener = l;
    return { data: { subscription: { unsubscribe: vi.fn() } } };
  });
  rpcMock.mockResolvedValue({ data: PATTERN, error: null });
});

describe('fetchPlanPattern and the session (audit 12-10: fn_plan_pattern answered a visitor 401, twice per parcel open)', () => {
  it('makes no call with nobody signed in, and does not keep that answer', async () => {
    authMock.getSession.mockResolvedValue({ data: { session: null } });
    expect(await fetchPlanPattern(550510)).toBeNull();
    expect(await fetchPlanPattern(550510)).toBeNull();
    expect(rpcMock).not.toHaveBeenCalled();

    // the visitor signs in on the open parcel: the next ask is sent and answered
    authListener('SIGNED_IN', { user: { id: 'u1' } });
    expect(await fetchPlanPattern(550510)).toEqual(PATTERN);
    expect(rpcMock).toHaveBeenCalledTimes(1);
    expect(rpcMock).toHaveBeenCalledWith('fn_plan_pattern', { p_ogc_fid: 550510, p_typology: 'multifamily' });
  });

  it('asks once per parcel for a signed-in member, however many readers ask', async () => {
    authMock.getSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } } });
    const [a, b] = await Promise.all([fetchPlanPattern(550510), fetchPlanPattern(550510)]);
    expect(a).toEqual(PATTERN);
    expect(b).toEqual(PATTERN);
    expect(await fetchPlanPattern(550510)).toEqual(PATTERN);
    expect(rpcMock).toHaveBeenCalledTimes(1);
  });
});
