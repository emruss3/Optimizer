import { describe, it, expect, vi, beforeEach } from 'vitest';

const authMock = vi.hoisted(() => ({ getSession: vi.fn(), onAuthStateChange: vi.fn() }));
const rpcMock = vi.hoisted(() => vi.fn());
vi.mock('../../../lib/supabase', () => ({ supabase: { auth: authMock, rpc: rpcMock, from: vi.fn() } }));

import { listMfCandidates, enrichCandidatesWithMoney, SCHEMES_MONEY_LIMIT, __resetMfMoneyAvailability, type MfCandidate } from './generateMfPlan';
import { __resetAuthSession } from '../../../lib/authSession';

const ROW = { id: 'a', created_at: 't1', seed: 1, pins: [], parent_candidate_id: null, metrics: { units_est: 75 } };

beforeEach(() => {
  vi.clearAllMocks();
  __resetAuthSession();
  authMock.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
  rpcMock.mockResolvedValue({ data: [ROW], error: null, status: 200 });
});

describe('listMfCandidates and the session (audit 12-10: fn_list_mf_candidates answered a visitor 401, twice per parcel open)', () => {
  it('makes no call with nobody signed in, and says the list needs a sign-in', async () => {
    authMock.getSession.mockResolvedValue({ data: { session: null } });
    const needsSignIn = vi.fn();
    expect(await listMfCandidates(553602, 20, needsSignIn)).toEqual([]);
    expect(rpcMock).not.toHaveBeenCalled();
    expect(needsSignIn).toHaveBeenCalledTimes(1);
    expect(needsSignIn).toHaveBeenCalledWith(true);
  });

  it('lists a signed-in member\'s saved options with one call', async () => {
    authMock.getSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } } });
    const needsSignIn = vi.fn();
    const cands = await listMfCandidates(553602, 20, needsSignIn);
    expect(cands.map(c => c.id)).toEqual(['a']);
    expect(rpcMock).toHaveBeenCalledTimes(1);
    expect(rpcMock).toHaveBeenCalledWith('fn_list_mf_candidates', { p_ogc_fid: 553602, p_limit: 20 });
    expect(needsSignIn).toHaveBeenCalledWith(false);
  });
});

describe('enrichCandidatesWithMoney and the session', () => {
  it('makes no money call with nobody signed in', async () => {
    authMock.getSession.mockResolvedValue({ data: { session: null } });
    const cands = [{ id: 'a', metrics: { gfa_sqft: 10000, units_est: 50 } } as unknown as MfCandidate];
    const out = await enrichCandidatesWithMoney(553602, cands);
    expect(out).toBe(cands);
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it('prices a fixed number of schemes however long the saved list is', async () => {
    __resetMfMoneyAvailability();
    authMock.getSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } } });
    rpcMock.mockResolvedValue({ data: { available: true, margin_on_cost: 0.12 }, error: null });
    const cands = Array.from({ length: 20 }, (_, i) => ({
      id: `c${i}`, createdAt: '', seed: 1, pins: [], parentId: null, metrics: { gfa_sqft: 10000 + i * 100, units_est: 10 }, contextId: null, contextHash: null,
    })) as MfCandidate[];
    const out = await enrichCandidatesWithMoney(553602, cands);
    const moneyCalls = rpcMock.mock.calls.filter(c => c[0] === 'fn_mf_money');
    expect(moneyCalls).toHaveLength(SCHEMES_MONEY_LIMIT);
    expect(out.slice(0, SCHEMES_MONEY_LIMIT).every(c => c.marginOnCost === 0.12)).toBe(true);
    expect(out.slice(SCHEMES_MONEY_LIMIT).every(c => c.marginOnCost === undefined)).toBe(true);
    expect(out.slice(SCHEMES_MONEY_LIMIT)).toEqual(cands.slice(SCHEMES_MONEY_LIMIT));
  });
});
