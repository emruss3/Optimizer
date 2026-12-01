import React, { useEffect, useRef, useState } from 'react';
import { LogIn, LogOut, UserCircle2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { SignInForm } from './SignInForm';

/**
 * Sign-in chip (P1-7): the only thing standing between a user and the live
 * site_plans persistence (per-user RLS, applied 2026-07-20) was a way to
 * authenticate. Email + password against Supabase auth; every failure is
 * surfaced verbatim (including "Email not confirmed" when the project
 * requires confirmation) — no swallowed errors, no fake success states.
 */
const AuthChip: React.FC = () => {
  const [sessionEmail, setSessionEmail] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const popRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!supabase) return;
    let cancelled = false;
    supabase.auth.getSession().then(({ data }: { data: { session: { user?: { email?: string } } | null } }) => {
      if (!cancelled) setSessionEmail(data.session?.user?.email ?? null);
    });
    const { data: sub } = supabase.auth.onAuthStateChange(
      (_event: string, session: { user?: { email?: string } } | null) => {
        setSessionEmail(session?.user?.email ?? null);
      }
    );
    return () => {
      cancelled = true;
      sub?.subscription?.unsubscribe?.();
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (popRef.current && !popRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  if (!supabase) return null;

  if (sessionEmail) {
    return (
      <div className="flex items-center gap-1.5" data-testid="auth-chip-signed-in">
        <span
          className="flex items-center gap-1.5 text-sm text-gray-700 max-w-[180px] truncate"
          title={`Signed in as ${sessionEmail} — saved plans are private to this account`}
        >
          <UserCircle2 className="w-4 h-4 text-green-600" />
          <span className="hidden md:inline truncate">{sessionEmail}</span>
        </span>
        <button
          onClick={() => supabase.auth.signOut()}
          className="p-2 text-gray-600 hover:text-gray-900 hover:bg-gray-100 rounded-lg transition-colors"
          aria-label="Sign out"
          data-testid="auth-sign-out"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </div>
    );
  }

  return (
    <div className="relative" ref={popRef}>
      <button
        onClick={() => setOpen(o => !o)}
        className="flex items-center space-x-2 px-3 py-2 text-gray-600 hover:text-gray-900 hover:bg-gray-100 rounded-lg transition-colors font-medium"
        title="Sign in to save schemes — saved plans are private to your account"
        data-testid="auth-sign-in-button"
      >
        <LogIn className="w-4 h-4" />
        <span className="text-sm hidden md:inline whitespace-nowrap">Sign in</span>
      </button>
      {open && (
        <SignInForm
          onSignedIn={() => setOpen(false)}
          className="absolute right-0 top-full mt-2 w-72 bg-white border border-gray-200 rounded-lg shadow-lg p-3 z-50 space-y-2"
          testid="auth-popover"
        />
      )}
    </div>
  );
};

export default AuthChip;
