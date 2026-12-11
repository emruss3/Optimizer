import { describe, it, expect, vi, beforeEach } from 'vitest';

const authMock = vi.hoisted(() => ({
  getSession: vi.fn(),
  onAuthStateChange: vi.fn(),
}));
const client = vi.hoisted(() => ({ supabase: null as unknown }));

vi.mock('./supabase', () => client);

import { hasSession, onSessionChange, __resetAuthSession } from './authSession';

type AuthListener = (event: string, session: unknown) => void;
const authListeners: AuthListener[] = [];
const emit = (event: string, session: unknown) => authListeners.forEach(l => l(event, session));

beforeEach(() => {
  vi.clearAllMocks();
  __resetAuthSession();
  authListeners.length = 0;
  client.supabase = { auth: authMock };
  authMock.getSession.mockResolvedValue({ data: { session: null } });
  authMock.onAuthStateChange.mockImplementation((l: AuthListener) => {
    authListeners.push(l);
    return { data: { subscription: { unsubscribe: vi.fn() } } };
  });
});

describe('hasSession', () => {
  it('is false for a visitor who is not signed in, and reads the stored session once', async () => {
    expect(await hasSession()).toBe(false);
    expect(await hasSession()).toBe(false);
    expect(authMock.getSession).toHaveBeenCalledTimes(1);
    expect(authMock.onAuthStateChange).toHaveBeenCalledTimes(1);
  });

  it('is true for a signed-in member', async () => {
    authMock.getSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } } });
    expect(await hasSession()).toBe(true);
  });

  it('shares one reading between calls made at the same moment', async () => {
    const [a, b, c] = await Promise.all([hasSession(), hasSession(), hasSession()]);
    expect([a, b, c]).toEqual([false, false, false]);
    expect(authMock.getSession).toHaveBeenCalledTimes(1);
  });

  it('follows a sign-in and a sign-out made part-way through a visit', async () => {
    expect(await hasSession()).toBe(false);
    emit('SIGNED_IN', { user: { id: 'u1' } });
    expect(await hasSession()).toBe(true);
    emit('SIGNED_OUT', null);
    expect(await hasSession()).toBe(false);
    expect(authMock.getSession).toHaveBeenCalledTimes(1);
  });

  it('takes a sign-in that lands while the stored session is being read as the newer answer', async () => {
    let finish: (v: unknown) => void = () => undefined;
    authMock.getSession.mockReturnValue(new Promise(res => { finish = res; }));
    const reading = hasSession();
    emit('SIGNED_IN', { user: { id: 'u1' } });
    finish({ data: { session: null } });
    expect(await reading).toBe(true);
  });

  it('lets the call go out when the session cannot be read, so a failed check empties no list', async () => {
    authMock.getSession.mockRejectedValue(new Error('storage blocked'));
    expect(await hasSession()).toBe(true);
    __resetAuthSession();
    client.supabase = { rpc: vi.fn() };
    expect(await hasSession()).toBe(true);
  });

  it('is false with no client at all', async () => {
    client.supabase = null;
    expect(await hasSession()).toBe(false);
  });
});

describe('onSessionChange', () => {
  it('reports a sign-in and a sign-out, not the first reading or a token refresh', async () => {
    const seen: boolean[] = [];
    const stop = onSessionChange(v => seen.push(v));
    expect(await hasSession()).toBe(false);
    emit('INITIAL_SESSION', null);
    expect(seen).toEqual([]);
    emit('SIGNED_IN', { user: { id: 'u1' } });
    emit('TOKEN_REFRESHED', { user: { id: 'u1' } });
    expect(seen).toEqual([true]);
    emit('SIGNED_OUT', null);
    expect(seen).toEqual([true, false]);
    stop();
    emit('SIGNED_IN', { user: { id: 'u1' } });
    expect(seen).toEqual([true, false]);
  });
});
