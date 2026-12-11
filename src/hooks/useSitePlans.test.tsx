import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';

const authMock = vi.hoisted(() => ({
  getSession: vi.fn(),
  getUser: vi.fn(),
  onAuthStateChange: vi.fn(),
}));
const fromMock = vi.hoisted(() => vi.fn());

vi.mock('../lib/supabase', () => ({ supabase: { auth: authMock, from: fromMock } }));

import { useSitePlans } from './useSitePlans';
import { __resetAuthSession } from '../lib/authSession';

type AuthListener = (event: string, session: unknown) => void;
let authListener: AuthListener = () => undefined;

function answering(result: { data: unknown; error: unknown; status?: number }) {
  const builder: Record<string, unknown> = {};
  for (const step of ['select', 'insert', 'update', 'delete', 'eq', 'order']) builder[step] = () => builder;
  builder.single = async () => result;
  builder.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(result).then(res, rej);
  return builder;
}

const PLANS = [{ id: 'p1', parcel_id: '550510', name: '43 lots' }];

beforeEach(() => {
  vi.clearAllMocks();
  __resetAuthSession();
  authMock.onAuthStateChange.mockImplementation((l: AuthListener) => {
    authListener = l;
    return { data: { subscription: { unsubscribe: vi.fn() } } };
  });
  authMock.getUser.mockResolvedValue({ data: { user: null } });
  fromMock.mockImplementation(() => answering({ data: PLANS, error: null, status: 200 }));
});

describe('useSitePlans and the session', () => {
  it('asks for nothing with nobody signed in, and reports sign-in rather than an error', async () => {
    authMock.getSession.mockResolvedValue({ data: { session: null } });
    const { result } = renderHook(() => useSitePlans('550510'));
    await waitFor(() => expect(result.current.needsSignIn).toBe(true));
    expect(result.current.plans).toEqual([]);
    expect(result.current.error).toBeNull();
    expect(result.current.isLoading).toBe(false);
    expect(fromMock).not.toHaveBeenCalled();
  });

  it('lists the plans when the visitor signs in on the open parcel, and drops them on sign-out', async () => {
    authMock.getSession.mockResolvedValue({ data: { session: null } });
    const { result } = renderHook(() => useSitePlans('550510'));
    await waitFor(() => expect(result.current.needsSignIn).toBe(true));

    await act(async () => { authListener('SIGNED_IN', { user: { id: 'u1' } }); });
    await waitFor(() => expect(result.current.plans).toEqual(PLANS));
    expect(result.current.needsSignIn).toBe(false);
    expect(fromMock).toHaveBeenCalledTimes(1);

    await act(async () => { authListener('SIGNED_OUT', null); });
    await waitFor(() => expect(result.current.needsSignIn).toBe(true));
    expect(result.current.plans).toEqual([]);
    expect(fromMock).toHaveBeenCalledTimes(1);
  });

  it('lists once for a signed-in member', async () => {
    authMock.getSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } } });
    const { result } = renderHook(() => useSitePlans('550510'));
    await waitFor(() => expect(result.current.plans).toEqual(PLANS));
    expect(result.current.needsSignIn).toBe(false);
    expect(fromMock).toHaveBeenCalledTimes(1);
  });

  it('reads a refused list (a session that ran out) as sign-in, not as a red error', async () => {
    authMock.getSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } } });
    fromMock.mockImplementation(() => answering({ data: null, error: { code: '42501', message: 'permission denied for table site_plans' }, status: 401 }));
    const { result } = renderHook(() => useSitePlans('550510'));
    await waitFor(() => expect(result.current.needsSignIn).toBe(true));
    expect(result.current.error).toBeNull();
    expect(result.current.plans).toEqual([]);
  });
});
