/**
 * Is someone signed in? One answer for every read that only a member may make (saved plans, the options list, the plan
 * pattern), so a signed-out visitor makes none of them: on the live site each one came back 401 on every parcel open
 * (audit 12-10). The owner does not want anonymous sign-in, so the fix is to not ask.
 *
 * The answer is read once from the client's stored session and then kept current by the client's own sign-in
 * events, so a visitor who signs in part-way through a visit is seen as signed in from that moment.
 */
import { supabase } from './supabase';

type SessionListener = (signedIn: boolean) => void;

let known: boolean | null = null;
let reading: Promise<boolean> | null = null;
let armed = false;
const listeners = new Set<SessionListener>();

function settle(signedIn: boolean): void {
  const before = known;
  known = signedIn;
  // the first reading is not a change: callers that need it ask hasSession()
  if (before === null || before === signedIn) return;
  for (const listener of [...listeners]) {
    try { listener(signedIn); } catch { /* one listener's failure is not the others' */ }
  }
}

function arm(): void {
  if (armed || !supabase) return;
  armed = true;
  try {
    supabase.auth.onAuthStateChange((_event: string, session: unknown) => settle(!!session));
  } catch {
    // Without the listener the first reading stands until the page is reloaded.
  }
}

/**
 * False only when the client says nobody is signed in. When the session cannot be read at all the answer is true:
 * the call then goes out as it always did, so a failed check can never empty a member's list.
 */
export async function hasSession(): Promise<boolean> {
  if (!supabase) return false;
  arm();
  if (known !== null) return known;
  reading ??= (async () => {
    let signedIn = true;
    try {
      const { data } = await supabase.auth.getSession();
      signedIn = !!data?.session;
    } catch {
      signedIn = true;
    }
    reading = null;
    // a sign-in event that arrived while the stored session was being read is the newer answer
    if (known === null) settle(signedIn);
    return known ?? signedIn;
  })();
  return reading;
}

/** Runs `listener` each time a visitor signs in (true) or out (false); returns the way to stop. */
export function onSessionChange(listener: SessionListener): () => void {
  arm();
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Test hook. */
export function __resetAuthSession(): void {
  known = null;
  reading = null;
  armed = false;
  listeners.clear();
}
