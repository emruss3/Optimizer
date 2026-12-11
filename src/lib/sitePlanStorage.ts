import { supabase } from './supabase';
import { hasSession } from './authSession';
import type { Element, PlannerConfig, SiteMetrics, FeasibilityViolation } from '../engine/types';
import type { InvestmentAnalysis } from '../types/parcel';
import type { HomeAssignment } from '../features/site-plan/housing/carry';
import type { SfV1Options, SfV1Summary } from '../features/site-plan/api/sfV1Plan';
import type { ThV3Summary } from '../features/site-plan/api/thV3Plan';
import type { PlanLineage } from '../features/site-plan/ui/ContextLineage';

/** Versioned with the existing plan config JSON, not a global/browser-only housing preference. */
export interface SavedHomePlannerState {
  version: 1;
  assignments: HomeAssignment[];
  shown: string;
  sf: SfV1Summary | null;
  th: ThV3Summary | null;
  imperviousBaseSf: number | null;
  sfOptions: SfV1Options;
  thOptions: Record<string, number | boolean>;
  basis: string | null;
  lineage: PlanLineage | null;
}

export type SavedPlanConfig = PlannerConfig & { homePlanner?: SavedHomePlannerState };

// ─── Types ────────────────────────────────────────────────────────────────────

export interface SavedSitePlan {
  id: string;
  parcel_id: string;
  name: string;
  is_favorite: boolean;
  config: SavedPlanConfig;
  elements: Element[];
  metrics: SiteMetrics | null;
  violations: FeasibilityViolation[];
  investment: InvestmentAnalysis | null;
  created_at: string;
  updated_at: string;
  created_by: string | null;
}

export type SaveSitePlanInput = {
  parcel_id: string;
  name: string;
  config: SavedPlanConfig;
  elements: Element[];
  metrics: SiteMetrics | null;
  violations: FeasibilityViolation[];
  investment: InvestmentAnalysis | null;
};

// ─── Storage functions ────────────────────────────────────────────────────────

/**
 * The site_plans table is live with strictly per-user RLS (migration
 * 20260720000001): reads are owner-scoped and writes require an authenticated
 * user; the DB stamps created_by from the JWT. With no session at all the
 * live table answers 401 (audit 12-10), so nothing here is sent without one.
 * The missing-table latch below stays as a defensive gate for environments
 * that haven't applied the migration — detect once, stop re-querying (no 404
 * spam), fail with a real message.
 */
let tableKnownMissing = false;

function isMissingTableError(e: unknown): boolean {
  const err = e as { code?: string; message?: string } | null;
  const msg = err?.message ?? '';
  return (
    err?.code === 'PGRST205' ||
    /relation .* does not exist|could not find the table|schema cache/i.test(msg)
  );
}

/** RLS refused the write — in practice: no authenticated user behind the JWT. */
function isRlsDeniedError(e: unknown): boolean {
  const err = e as { code?: string; message?: string } | null;
  return err?.code === '42501' || /row-level security/i.test(err?.message ?? '');
}

/** The table refused the read for want of an account: no session, or one that has run out. */
function isSignInRefusal(e: unknown, status?: number | null): boolean {
  const err = e as { code?: string; message?: string } | null;
  return status === 401 || status === 403 || isRlsDeniedError(e) || err?.code === 'PGRST301'
    || /permission denied|jwt/i.test(err?.message ?? '');
}

const NOT_PROVISIONED_MSG =
  'Saved plans are not available in this environment (site_plans table missing).';
/** The one reason a save is refused for want of an account: callers compare against it, not against its wording. */
export const SIGN_IN_REQUIRED_MSG =
  'Saving plans requires signing in — saved plans are private to your account.';
/** The one reason a list is refused for want of an account; callers show a sign-in line for it, not an error. */
export const SIGN_IN_TO_VIEW_MSG =
  'Sign in to see saved plans. They are private to your account.';
/** A saved plan cannot be opened or changed with nobody signed in; nothing is sent. */
const SIGN_IN_TO_CHANGE_MSG =
  'Sign in to open or change a saved plan. Saved plans are private to your account.';

async function requireSession(): Promise<void> {
  if (!(await hasSession())) throw new Error(SIGN_IN_TO_CHANGE_MSG);
}

/**
 * Save a site plan to the database.
 * Returns the newly created plan.
 */
export async function saveSitePlan(input: SaveSitePlanInput): Promise<SavedSitePlan> {
  if (!supabase) throw new Error('Supabase client not initialised');
  if (tableKnownMissing) throw new Error(NOT_PROVISIONED_MSG);

  // Fail BEFORE the network call when no one is signed in: the insert policy
  // would refuse anyway, and this keeps the console free of 401/42501 noise.
  const userId = (await supabase.auth.getUser()).data?.user?.id ?? null;
  if (!userId) throw new Error(SIGN_IN_REQUIRED_MSG);

  // created_by is deliberately NOT sent — the DB stamps auth.uid() itself,
  // so a client can never save a plan as someone else.
  const { data, error } = await supabase
    .from('site_plans')
    .insert({
      parcel_id: input.parcel_id,
      name: input.name,
      config: input.config,
      elements: input.elements,
      metrics: input.metrics,
      violations: input.violations,
      investment: input.investment,
    })
    .select()
    .single();

  if (error) {
    if (isMissingTableError(error)) {
      tableKnownMissing = true;
      throw new Error(NOT_PROVISIONED_MSG);
    }
    // Token expired between the pre-check and the insert (rare race).
    if (isRlsDeniedError(error)) throw new Error(SIGN_IN_REQUIRED_MSG);
    throw error;
  }
  return data as SavedSitePlan;
}

/**
 * Load a single site plan by id.
 */
export async function loadSitePlan(id: string): Promise<SavedSitePlan> {
  if (!supabase) throw new Error('Supabase client not initialised');
  await requireSession();

  const { data, error } = await supabase
    .from('site_plans')
    .select('*')
    .eq('id', id)
    .single();

  if (error) throw error;
  return data as SavedSitePlan;
}

/**
 * List all saved plans for a parcel, newest first. RLS scopes the result to
 * the signed-in owner. With nobody signed in there is nothing to list and the
 * live table answers 401, so no request is made and the list is empty; a
 * refusal that still comes back (a session that ran out) is thrown as
 * SIGN_IN_TO_VIEW_MSG. Missing table → empty list too: the UI shows "no saved
 * plans" instead of a red console and a broken panel.
 */
/** Concurrent list calls share ONE probe so at most one 404 ever fires —
 *  parcel-change + mount races were each paying their own failing request. */
let probeInFlight: Promise<void> | null = null;

export async function listSitePlans(parcelId: string): Promise<SavedSitePlan[]> {
  if (!supabase) throw new Error('Supabase client not initialised');
  if (tableKnownMissing) return [];
  if (!(await hasSession())) return [];
  if (probeInFlight) {
    await probeInFlight.catch(() => undefined);
    if (tableKnownMissing) return [];
  }

  let release: () => void = () => undefined;
  if (!probeInFlight) {
    probeInFlight = new Promise<void>(res => { release = res; });
  }
  try {
    const { data, error, status } = await supabase
      .from('site_plans')
      .select('*')
      .eq('parcel_id', parcelId)
      .order('created_at', { ascending: false });

    if (error) {
      if (isMissingTableError(error)) {
        tableKnownMissing = true;
        console.info('[sitePlanStorage] saved-plans table not provisioned yet; hiding saved plans.');
        return [];
      }
      if (isSignInRefusal(error, status)) throw new Error(SIGN_IN_TO_VIEW_MSG);
      throw error;
    }
    return (data ?? []) as SavedSitePlan[];
  } finally {
    release();
    probeInFlight = null;
  }
}

/**
 * Delete a site plan by id.
 */
export async function deleteSitePlan(id: string): Promise<void> {
  if (!supabase) throw new Error('Supabase client not initialised');
  await requireSession();

  const { error } = await supabase
    .from('site_plans')
    .delete()
    .eq('id', id);

  if (error) throw error;
}

/**
 * Toggle favourite status of a saved plan.
 */
export async function toggleFavorite(id: string, isFavorite: boolean): Promise<void> {
  if (!supabase) throw new Error('Supabase client not initialised');
  await requireSession();

  const { error } = await supabase
    .from('site_plans')
    .update({ is_favorite: isFavorite })
    .eq('id', id);

  if (error) throw error;
}

/**
 * Rename a saved plan.
 */
export async function renameSitePlan(id: string, name: string): Promise<void> {
  if (!supabase) throw new Error('Supabase client not initialised');
  await requireSession();

  const { error } = await supabase
    .from('site_plans')
    .update({ name })
    .eq('id', id);

  if (error) throw error;
}
