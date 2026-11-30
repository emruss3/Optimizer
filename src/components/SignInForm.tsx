import React, { useState } from 'react';
import { supabase } from '../lib/supabase';

/**
 * Email and password sign-in, shared by the header chip and the places that need a session (plan feedback, the
 * Financials tab: owner, 2026-11-30, "The feedback portal doesn't work" when guest sessions are off on the
 * deployment). Every failure is shown as the auth service words it, "Email not confirmed" included; no fake success.
 */
export const SignInForm: React.FC<{
  intro?: string;
  onSignedIn?: () => void;
  className?: string;
  testid?: string;
}> = ({ intro, onSignedIn, className = 'space-y-2', testid = 'auth-form' }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'sign_in' | 'sign_up'>('sign_in');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  if (!supabase) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (mode === 'sign_in') {
        const { error: err } = await supabase.auth.signInWithPassword({ email, password });
        if (err) setError(err.message);
        else { setPassword(''); onSignedIn?.(); }
      } else {
        const { data, error: err } = await supabase.auth.signUp({ email, password });
        if (err) {
          setError(err.message);
        } else if (data?.user && !data?.session) {
          // email confirmation is on for this project: say so
          setNotice('Account created — confirm via the email we sent, then sign in.');
          setMode('sign_in');
        } else {
          setPassword('');
          onSignedIn?.();
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className={className} data-testid={testid}>
      <div className="text-xs text-gray-500">
        {intro ?? (mode === 'sign_in' ? 'Sign in to save and revisit schemes.' : 'Create an account — plans stay private to it.')}
      </div>
      <input type="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="Email"
        className="w-full border border-gray-300 rounded px-2.5 py-1.5 text-sm" data-testid="auth-email" />
      <input type="password" required minLength={6} value={password} onChange={e => setPassword(e.target.value)} placeholder="Password"
        className="w-full border border-gray-300 rounded px-2.5 py-1.5 text-sm" data-testid="auth-password" />
      {error && <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded px-2 py-1" data-testid="auth-error">{error}</div>}
      {notice && <div className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-2 py-1" data-testid="auth-notice">{notice}</div>}
      <button type="submit" disabled={busy} className="w-full bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white rounded px-3 py-1.5 text-sm font-medium" data-testid="auth-submit">
        {busy ? 'Working…' : mode === 'sign_in' ? 'Sign in' : 'Create account'}
      </button>
      <button type="button" onClick={() => { setMode(m => (m === 'sign_in' ? 'sign_up' : 'sign_in')); setError(null); setNotice(null); }}
        className="w-full text-xs text-gray-500 hover:text-gray-700" data-testid="auth-mode-toggle">
        {mode === 'sign_in' ? 'No account? Create one' : 'Have an account? Sign in'}
      </button>
    </form>
  );
};

export default SignInForm;
