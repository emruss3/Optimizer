/**
 * When the plan on the sheet is priced (site audit 12-10, tie-out 9: "One parcel open prices the plan up to nine times,
 * including a superseded plan").
 *
 * Each pricing is engine work on a small database, so a plan is priced once: when it is final (the engine is not
 * drawing, comparing layouts, placing or searching, and the homes are on their lots) and the takeoff measured on it is
 * in. Until then nothing is sent and every surface shows the pricing state, so no figure on screen belongs to an older
 * plan. A plan replaced while it waits is never sent. An edit to a pricing input on a plan already priced goes out
 * after a short pause, whatever the engine is doing by then.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { mark } from '../../../lib/timeline';
import { currentResult, pricingIdentity, type DesignState, type PricedState } from './designGate';
import { fetchPlanFinancials, fetchPlanLandValue, financialsPlan, type Financials, type FinancialsOptions, type PlanLandValue } from './planFinancials';

/** A new plan or takeoff holds still this long before it is priced: quick edits and a takeoff measured twice go out once. */
export const PLAN_SETTLE_MS = 900;
/** A user's own edit to a pricing input, on a plan already priced: long enough to take a second click with it. */
export const INPUT_EDIT_MS = 250;

type Sheet = Parameters<typeof financialsPlan>[0];
export type LandValueState = { key: string; status: 'loading' | 'done'; data: PlanLandValue | null };

export function usePlanPricing(i: {
  ogcFid: number | null;
  revision: string | null;
  sheet: Sheet | null;
  options: FinancialsOptions;
  designState: DesignState;
  /** someone is looking at the figures, or the planner finished a plan */
  wanted: boolean;
  /** no engine work in progress on the plan: not drawing, comparing layouts, placing or searching */
  planFinal: boolean;
  /** the takeoff has been measured on the plan as it stands (or there is no terrain to measure it on) */
  takeoffReady: boolean;
}) {
  const { ogcFid, revision, sheet, options, designState, planFinal, takeoffReady } = i;
  const designReady = designState === 'ready';
  const wanted = designReady && i.wanted;
  const [financials, setFinancials] = useState<PricedState<Financials>>({ status: 'idle', data: null });
  const financialsKey = pricingIdentity({ ogcFid, revision, takeoff: sheet, options });
  // the plan and takeoff without the options: an options edit on a plan already sent is the user's own edit
  const planKey = pricingIdentity({ ogcFid, revision, takeoff: sheet, options: null });
  const sentPlanKey = useRef<string | null>(null);
  const financialsSeq = useRef(0);
  const pricingRequest = useRef<{ key: string; controller: AbortController } | null>(null);
  const activePricingKey = useRef<string | null>(null);
  activePricingKey.current = designReady ? financialsKey : null;
  const runFinancials = useCallback(() => {
    pricingRequest.current?.controller.abort();
    pricingRequest.current = null;
    const plan = sheet && designReady ? financialsPlan(sheet) : null;
    // dev only: the plan the pro forma is priced on (house inventory included), to check that edits reach it
    if (import.meta.env.DEV) (window as unknown as { __proformaPlan?: unknown }).__proformaPlan = plan;
    // no completed design (or no units and GSF in it): nothing is priced and no request is made
    if (ogcFid == null || !plan) { ++financialsSeq.current; setFinancials({ status: 'done', data: { available: false, reason: 'plan_required' }, key: financialsKey }); return; }
    const seq = ++financialsSeq.current, key = financialsKey;
    const controller = new AbortController();
    pricingRequest.current = { key, controller };
    sentPlanKey.current = planKey;
    setFinancials({ status: 'loading', data: null, key });
    fetchPlanFinancials(ogcFid, plan, options, undefined, controller.signal)
      .then(data => {
        if (seq !== financialsSeq.current || activePricingKey.current !== key) return;
        mark('design-pricing-settled', { revision, state: data.available ? 'ready' : 'unavailable' });
        setFinancials({ status: 'done', data, key });
      })
      .catch(err => {
        if (!controller.signal.aborted && seq === financialsSeq.current && activePricingKey.current === key) setFinancials({ status: 'error', data: null, error: String(err), key });
      })
      .finally(() => { if (pricingRequest.current?.controller === controller) pricingRequest.current = null; });
  }, [ogcFid, sheet, options, financialsKey, planKey, designReady, revision]);
  useEffect(() => () => {
    if (pricingRequest.current?.key === financialsKey) pricingRequest.current.controller.abort();
  }, [financialsKey, designReady]);
  useEffect(() => {
    if (!designReady) {
      ++financialsSeq.current;
      setFinancials(prev => prev.status === 'loading' ? { status: 'idle', data: null } : prev);
    }
  }, [designReady]);
  // the result any surface may show: priced for this exact design revision and these options, else nothing; while the
  // plan waits to be priced that reads as pricing in progress, never as an older plan's figures
  const financialsCurrent = currentResult(financials, financialsKey, designState, wanted);
  useEffect(() => {
    const pending = pricingRequest.current;
    const interrupted = financials.status === 'loading' && (pending?.key !== financialsKey || pending.controller.signal.aborted);
    // The plan and takeoff on the sheet were already sent and their result or request is still held: what moved is a
    // pricing input, the user's own edit. It does not wait for the engine: a search started after the plan was priced
    // can run for more than a minute, and the edit is to the plan on the sheet, not to the one the search may find.
    const inputEdit = sentPlanKey.current === planKey && financials.key != null;
    if (!wanted || (!inputEdit && (!planFinal || !takeoffReady)) || (financials.key === financialsKey && !interrupted)) return;
    // the timer is dropped when the plan, its takeoff or the engine's state moves again: a superseded plan is never sent
    const t = setTimeout(runFinancials, inputEdit ? INPUT_EDIT_MS : PLAN_SETTLE_MS);
    return () => clearTimeout(t);
  }, [wanted, planFinal, takeoffReady, financialsKey, planKey, financials.key, financials.status, runFinancials]);
  // the land values (supported land price, downside land value, last sale), solved once for each priced result, under
  // the same options; a result for an older plan or options is dropped
  const [landValue, setLandValue] = useState<LandValueState | null>(null);
  const landRequest = useRef<{ priced: Financials; controller: AbortController } | null>(null);
  useEffect(() => {
    if (!designReady || financials.status !== 'done' || financials.key !== financialsKey || !financials.data?.available) return;
    // the sheet is rebuilt with the same quantities when something unrelated moves: that is not a new land solve
    if (landRequest.current?.priced === financials.data) return;
    const plan = sheet ? financialsPlan(sheet) : null;
    if (!plan || ogcFid == null) return;
    const key = financialsKey;
    landRequest.current?.controller.abort();
    const controller = new AbortController();
    landRequest.current = { priced: financials.data, controller };
    setLandValue({ key, status: 'loading', data: null });
    fetchPlanLandValue(ogcFid, plan, options, financials.data.house_pricing, controller.signal)
      .then(data => { if (!controller.signal.aborted) setLandValue({ key, status: 'done', data }); })
      .catch(err => { if (!controller.signal.aborted) setLandValue({ key, status: 'done', data: { available: false, reason: String(err) } }); });
  }, [designReady, financials.status, financials.key, financials.data, financialsKey, sheet, ogcFid, options]);
  // a land solve for a plan or options no longer on the sheet is cancelled
  useEffect(() => () => { landRequest.current?.controller.abort(); landRequest.current = null; }, [financialsKey]);
  const landState = designReady && financials.status === 'done' && landValue?.key === financialsKey ? landValue : null;
  return { financials, financialsKey, financialsCurrent, runFinancials, landState };
}
