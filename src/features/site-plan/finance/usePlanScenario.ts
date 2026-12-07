import { useEffect, useState, type SetStateAction } from 'react';
import { supabase } from '../../../lib/supabase';
import { CASES, type CaseName } from './inputs';
import type { Overrides } from './FinancialsV5';
import type { ForSaleEdits } from './ForSaleFinancials';

type Scenario = { current: CaseName; rental: Overrides; sale: ForSaleEdits };
const empty: Scenario = { current: 'Base case', rental: {}, sale: {} };

/** Drafts live in the workspace so switching tabs or revisiting a design preserves edits. */
export function usePlanScenario(fid: number | null | undefined, revision: string | null, rental: boolean) {
  const key = JSON.stringify([fid, revision, rental]);
  const [drafts, setDrafts] = useState<Record<string, Scenario>>({});
  const [unavailable, setUnavailable] = useState<Record<string, boolean>>({});
  const [legacy, setLegacy] = useState<Record<string, Scenario>>({});
  const draft = drafts[key];
  useEffect(() => {
    if (draft || !revision || fid == null || !supabase) return;
    let active = true;
    async function load() {
      const db = supabase!;
      const { data, error } = await db.auth.getSession();
      if (error) throw error;
      if (!active) return;
      if (!data.session) {
        setDrafts(prev => prev[key] ? prev : { ...prev, [key]: empty });
        return;
      }
      async function latest(plan: string | null) {
        const base = db.from('proforma_scenarios').select('overrides,current_case').eq('ogc_fid', fid);
        const query = plan == null ? base.is('plan_key', null) : base.eq('plan_key', plan);
        const { data, error } = await (rental ? query.is('overrides->forSale', null) : query.not('overrides->forSale', 'is', null))
          .order('created_at', { ascending: false }).limit(1);
        if (error) throw error;
        const row = data?.[0];
        if (!row) return undefined;
        return rental ? { ...empty, rental: row.overrides ?? {}, current: CASES.includes(row.current_case) ? row.current_case : empty.current }
          : { ...empty, sale: row.overrides?.forSale ?? {} };
      }
      const saved = await latest(revision);
      if (!active) return;
      if (!saved) {
        const previous = await latest(null);
        if (!active) return;
        if (previous) setLegacy(prev => ({ ...prev, [key]: previous }));
      }
      setDrafts(prev => prev[key] ? prev : { ...prev, [key]: saved ?? empty });
    }
    void load().catch(() => { if (active) setUnavailable(prev => ({ ...prev, [key]: true })); });
    return () => { active = false; };
  }, [key, fid, revision, rental, draft]);

  function setter<K extends keyof Scenario>(field: K) {
    return (action: SetStateAction<Scenario[K]>) => setDrafts(prev => {
      const current = prev[key] ?? empty;
      const value = typeof action === 'function' ? (action as (prior: Scenario[K]) => Scenario[K])(current[field]) : action;
      return { ...prev, [key]: { ...current, [field]: value } };
    });
  }
  const previous = legacy[key];
  const restoreLegacy = draft === empty && previous ? () => setDrafts(prev => ({ ...prev, [key]: previous })) : undefined;
  const caseStatus = draft || !revision || fid == null || !supabase ? 'ready' : unavailable[key] ? 'unavailable' : 'loading';
  return { ...(draft ?? empty), caseStatus, restoreLegacy, setCurrent: setter('current'), setRental: setter('rental'), setSale: setter('sale') };
}
