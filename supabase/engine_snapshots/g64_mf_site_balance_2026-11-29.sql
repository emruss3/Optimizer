-- g64 (2026-11-29): site balance. Owner, 5500 Centennial Blvd: "it's not just about jamming the max number of parking spaces on the lot,
-- it's about optimizing the lot's potential". Measured on approved plans with drives and parking (training.mf_approved_measures_v2).
-- Off until measured: training.ai_config mf_site_balance.enabled / GUC mf.site_balance.
insert into training.ai_config(key, value)
select 'mf_site_balance', jsonb_build_object('enabled', false, 'no_more_failed_checks', true,
  'pave_share_max', max(paved_share), 'open_share_min', min(open_share),
  'approved', jsonb_build_object('n', count(*),
     'paved_share', jsonb_build_object('p50', round((percentile_cont(0.5) within group (order by paved_share))::numeric,3), 'p75', round((percentile_cont(0.75) within group (order by paved_share))::numeric,3), 'p90', round((percentile_cont(0.9) within group (order by paved_share))::numeric,3), 'max', max(paved_share)),
     'open_share', jsonb_build_object('p50', round((percentile_cont(0.5) within group (order by open_share))::numeric,3), 'p25', round((percentile_cont(0.25) within group (order by open_share))::numeric,3), 'p10', round((percentile_cont(0.1) within group (order by open_share))::numeric,3), 'min', min(open_share))),
  'source', '2026-11-29: training.mf_approved_measures_v2, approved Metro specific-plan apartment sites (non-holdout) whose traced plan has drives and parking; drive centrelines widened to a 24-ft aisle. pave_share_max = the most any of them paves; open_share_min = the least unbuilt, unpaved land any of them keeps (surface-parked plans only). no_more_failed_checks: a plan never replaces another while failing more design checks (owner 2026-11-29).')
from training.mf_approved_measures_v2 where has_drives
on conflict (key) do nothing;

create or replace function public.fn_mf_site_balance_cfg() returns jsonb language sql stable security definer set search_path to 'public' as $f$
  select value - 'source'::text - 'approved'::text
     || jsonb_build_object('enabled', case nullif(current_setting('mf.site_balance', true), '') when 'on' then true when 'off' then false else coalesce((value->>'enabled')::boolean, false) end,
          'pave_share_max', coalesce(nullif(current_setting('mf.pave_share_max', true), '')::numeric, (value->>'pave_share_max')::numeric))
  from training.ai_config where key = 'mf_site_balance' $f$;
grant execute on function public.fn_mf_site_balance_cfg() to anon, authenticated, service_role;

do $do$
declare src text; a text; b text;
begin
  -- 1 design checks
  src := pg_get_functiondef('public.fn_mf_design_checks(integer,jsonb,integer)'::regprocedure);
  a := $a$  exception when others then res := res || jsonb_build_object('layout_rules_error'$a$;
  if (length(src) - length(replace(src, a, ''))) / length(a) <> 1 then raise exception 'checks anchor'; end if;
  b := $b$    -- 13, 14 site balance (g64): how much of the site is pavement, and how much is left unbuilt and unpaved, against approved plans
    if coalesce((fn_mf_site_balance_cfg()->>'enabled')::boolean, false) and net is not null and B is not null then
      sh := st_area(st_intersection(net, parcel)) / A;
      res := res || jsonb_build_object('pavement_share', jsonb_build_object('ok', sh <= (fn_mf_site_balance_cfg()->>'pave_share_max')::numeric,
        'val', format('%s%% of the site is drives and parking (approved plans pave at most %s%%)', round(100 * sh), round(100 * (fn_mf_site_balance_cfg()->>'pave_share_max')::numeric))));
      if not structured then
        sh := 1 - st_area(st_intersection(st_union(B, net), parcel)) / A;
        res := res || jsonb_build_object('open_land_share', jsonb_build_object('ok', sh >= (fn_mf_site_balance_cfg()->>'open_share_min')::numeric,
          'val', format('%s%% of the site is neither building nor pavement (approved plans keep at least %s%%)', round(100 * sh), round(100 * (fn_mf_site_balance_cfg()->>'open_share_min')::numeric))));
      end if;
    end if;
$b$;
  execute replace(src, a, b || a);

  -- 2 frontage drafter: stop adding stalls at the pavement share
  src := pg_get_functiondef('public.fn_generate_mf_frontage_plan(integer,text,integer,uuid,boolean)'::regprocedure);
  a := 'covcap numeric; impcap numeric;';
  if position(a in src) = 0 then raise exception 'drafter anchor 1'; end if;
  src := replace(src, a, a || ' pcap numeric;');
  a := $a$  impcap := coalesce(nullif(hc->>'max_impervious_sqft','')::numeric, lot);$a$;
  if position(a in src) = 0 then raise exception 'drafter anchor 2'; end if;
  src := replace(src, a, a || $b$
  -- g64: drives and parking stay within the share of the site approved plans pave (training.ai_config mf_site_balance)
  pcap := case when coalesce((fn_mf_site_balance_cfg()->>'enabled')::boolean, false) then (fn_mf_site_balance_cfg()->>'pave_share_max')::numeric * lot end;$b$);
  a := $a$        uj := fn_mf_units_for_program(p_typology, gsf, case when uzo then 100000 else stl end, umin, umax, dcap, stories, conn_area + aisle_area + case$a$;
  if (length(src) - length(replace(src, a, ''))) / length(a) <> 1 then raise exception 'drafter anchor 3'; end if;
  src := replace(src, a, $b$        continue when pcap is not null and not uzo and pcap - conn_area - aisle_area < sw * sd;
        uj := fn_mf_units_for_program(p_typology, gsf, case when uzo then 100000 when pcap is null then stl else least(stl, floor((pcap - conn_area - aisle_area) / (sw * sd))::int) end, umin, umax, dcap, stories, conn_area + aisle_area + case$b$);
  a := $a$          uj := fn_mf_units_for_program(p_typology, gsf, case when uzo then 100000 else stl end, umin, umax, dcap, stories, conn_area + case$a$;
  if (length(src) - length(replace(src, a, ''))) / length(a) <> 1 then raise exception 'drafter anchor 4'; end if;
  src := replace(src, a, $b$          continue when pcap is not null and not uzo and pcap - conn_area < sw * sd;
          uj := fn_mf_units_for_program(p_typology, gsf, case when uzo then 100000 when pcap is null then stl else least(stl, floor((pcap - conn_area) / (sw * sd))::int) end, umin, umax, dcap, stories, conn_area + case$b$);
  execute src;

  -- 3 background pick: never a plan with more failed checks than the default
  src := pg_get_functiondef('public.fn_mf_ai_design_ctx(integer,uuid,integer)'::regprocedure);
  a := $a$  select max((x->>'units')::numeric) into umax from jsonb_array_elements(cands) x;
  select x into win from jsonb_array_elements(cands) x
   where (x->>'units')::numeric >= tol * umax$a$;
  if position(a in src) = 0 then raise exception 'pick anchor 1'; end if;
  src := replace(src, a, $b$  -- g64: with site balance on, a plan that fails more checks than the default cannot replace it
  nomore := coalesce((fn_mf_site_balance_cfg()->>'enabled')::boolean, false) and coalesce((fn_mf_site_balance_cfg()->>'no_more_failed_checks')::boolean, false);
  select max((x->>'units')::numeric) into umax from jsonb_array_elements(cands) x where not nomore or (x->>'n_fail')::int <= (cands->0->>'n_fail')::int;
  select x into win from jsonb_array_elements(cands) x
   where (x->>'units')::numeric >= tol * umax and (not nomore or (x->>'n_fail')::int <= (cands->0->>'n_fail')::int)$b$);
  a := 'umax numeric; win jsonb;';
  if position(a in src) = 0 then raise exception 'pick anchor 2'; end if;
  src := replace(src, a, a || ' nomore boolean;');
  a := $a$'rule', 'within ' || tol || ' of most homes, then fewest failed checks; ties to engine',$a$;
  if position(a in src) = 0 then raise exception 'pick anchor 3'; end if;
  src := replace(src, a, $b$'rule', case when nomore then 'no more failed checks than the default; among those, ' else '' end || 'within ' || tol || ' of most homes, then fewest failed checks; ties to engine',$b$);
  execute src;

  -- 4 first plan: same rule for the frontage and podium replacements
  src := pg_get_functiondef('public.fn_generate_mf_site_plan_v2(integer,text,integer,jsonb,uuid,boolean,uuid)'::regprocedure);
  a := $a$      if au >= bu and ar <= br and (au > bu or (achk->>'n_fail')::int < (bchk->>'n_fail')::int) then$a$;
  if position(a in src) = 0 then raise exception 'wrapper anchor 1'; end if;
  src := replace(src, a, $b$      if au >= bu and ar <= br and (au > bu or (achk->>'n_fail')::int < (bchk->>'n_fail')::int) and (not nomore or (achk->>'n_fail')::int <= (bchk->>'n_fail')::int) then$b$);
  a := $a$        if pu >= tol * greatest(pu, cu) and (cu < tol * greatest(pu, cu) or (pchk->>'n_fail')::int < (cchk->>'n_fail')::int) then$a$;
  if position(a in src) = 0 then raise exception 'wrapper anchor 2'; end if;
  src := replace(src, a, $b$        if pu >= tol * greatest(pu, cu) and (cu < tol * greatest(pu, cu) or (pchk->>'n_fail')::int < (cchk->>'n_fail')::int) and (not nomore or (pchk->>'n_fail')::int <= (cchk->>'n_fail')::int) then$b$);
  a := $a$kind text := 'engine'; tol numeric;$a$;
  if position(a in src) = 0 then raise exception 'wrapper anchor 3'; end if;
  src := replace(src, a, a || $b$ nomore boolean := coalesce((public.fn_mf_site_balance_cfg()->>'enabled')::boolean, false) and coalesce((public.fn_mf_site_balance_cfg()->>'no_more_failed_checks')::boolean, false);$b$);
  execute src;
end $do$;

create or replace function public.fn_mf_engine_md5() returns text language sql stable security definer set search_path to 'public' as $f$
  select md5(string_agg(md5(pg_get_functiondef(p.oid)), ',' order by p.proname) || coalesce((select md5(value::text) from training.ai_config where key = 'mf_site_balance'), ''))
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname in ('fn_mf_solve_core', 'fn_generate_mf_site_plan_v2_search', 'fn_mf_design_checks', 'fn_mf_ai_realize', 'fn_generate_podium_site_plan',
    'fn_generate_mf_site_plan_v2', 'fn_generate_mf_site_plan_v2_engine', 'fn_generate_mf_frontage_plan', 'fn_mf_units_for_program', 'fn_xfree', 'fn_mf_layout_rules', 'fn_mf_plan_parked_program', 'fn_mf_site_balance_cfg')
$f$;

-- g64b: swap rule. In fn_generate_mf_site_plan_v2 the frontage plan also replaces the engine plan when (bal)
--   site balance is on, it fails fewer checks, the engine plan breaks a rule in mf_site_balance.balance_rules and the frontage plan breaks none.
--   default_replaced.site_balance_swap = true marks a swap made with fewer homes. Config gains balance_rules = [pavement_share, open_land_share].
-- g64c: update training.ai_config mf_site_balance set enabled = true (after the 68-parcel test, training.mf_g64_test modes cur / bal).
