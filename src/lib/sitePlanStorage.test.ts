import { describe, it, expect, vi, beforeEach } from 'vitest';

const authMock = vi.hoisted(() => ({
  getSession: vi.fn(),
  getUser: vi.fn(),
  onAuthStateChange: vi.fn(),
}));
const fromMock = vi.hoisted(() => vi.fn());

vi.mock('./supabase', () => ({ supabase: { auth: authMock, from: fromMock } }));

import {
  listSitePlans, loadSitePlan, deleteSitePlan, toggleFavorite, renameSitePlan, saveSitePlan,
  SIGN_IN_REQUIRED_MSG, SIGN_IN_TO_VIEW_MSG,
} from './sitePlanStorage';
import { __resetAuthSession } from './authSession';

/** A query builder that answers `result` however the chain ends. */
function answering(result: { data: unknown; error: unknown; status?: number }) {
  const builder: Record<string, unknown> = {};
  for (const step of ['select', 'insert', 'update', 'delete', 'eq', 'order']) builder[step] = () => builder;
  builder.single = async () => result;
  builder.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(result).then(res, rej);
  return builder;
}

const signedIn = () => authMock.getSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } } });
const signedOut = () => authMock.getSession.mockResolvedValue({ data: { session: null } });

beforeEach(() => {
  vi.clearAllMocks();
  __resetAuthSession();
  authMock.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
  authMock.getUser.mockResolvedValue({ data: { user: null } });
  fromMock.mockImplementation(() => answering({ data: [], error: null, status: 200 }));
});

describe('saved plans with nobody signed in (audit 12-10: site_plans answered 401 on every parcel open)', () => {
  beforeEach(signedOut);

  it('lists nothing and makes no request', async () => {
    expect(await listSitePlans('550510')).toEqual([]);
    expect(fromMock).not.toHaveBeenCalled();
  });

  it('opens, deletes, renames and favourites nothing, and makes no request', async () => {
    await expect(loadSitePlan('p1')).rejects.toThrow(/Sign in/);
    await expect(deleteSitePlan('p1')).rejects.toThrow(/Sign in/);
    await expect(renameSitePlan('p1', 'x')).rejects.toThrow(/Sign in/);
    await expect(toggleFavorite('p1', true)).rejects.toThrow(/Sign in/);
    expect(fromMock).not.toHaveBeenCalled();
  });

  it('refuses a save before the request, as it did', async () => {
    await expect(saveSitePlan({ parcel_id: '550510', name: 'a', config: {} as never, elements: [], metrics: null, violations: [], investment: null }))
      .rejects.toThrow(SIGN_IN_REQUIRED_MSG);
    expect(fromMock).not.toHaveBeenCalled();
  });
});

describe('saved plans for a signed-in member', () => {
  beforeEach(signedIn);

  it('lists the member\'s plans for the parcel', async () => {
    const plans = [{ id: 'p1', parcel_id: '550510', name: 'Plan 1' }];
    fromMock.mockImplementation(() => answering({ data: plans, error: null, status: 200 }));
    expect(await listSitePlans('550510')).toEqual(plans);
    expect(fromMock).toHaveBeenCalledTimes(1);
    expect(fromMock).toHaveBeenCalledWith('site_plans');
  });

  it('reads a refused list (a session that ran out) as "sign in", not as an error to show in red', async () => {
    fromMock.mockImplementation(() => answering({ data: null, error: { code: '42501', message: 'permission denied for table site_plans' }, status: 401 }));
    await expect(listSitePlans('550510')).rejects.toThrow(SIGN_IN_TO_VIEW_MSG);
  });

  it('still throws any other failure as it is', async () => {
    fromMock.mockImplementation(() => answering({ data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' }, status: 500 }));
    await expect(listSitePlans('550510')).rejects.toMatchObject({ code: '57014' });
  });
});
