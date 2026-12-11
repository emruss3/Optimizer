-- =====================================================================================================================
-- Engine change A: the garage budget without a negative line (LIVE-4 follow-up)
-- Owner, 2026-12-11, on the live budget line "Garage inside the building rate, taken out ... 306,033 GSF -$45.11
-- -$13,805,149": "Why would we ever have negative costs?"
--
-- NOT APPLIED. Proposal only, written 2026-12-11 from read-only work on the live project (okxrvetbzpoazrybhcqj).
-- Apply as ONE migration, name: proforma_garage_fold_off_2026_12_11. Then record the release (bottom of this file).
--
-- WHAT CHANGES
--   1. public.fn_plan_proforma(integer,jsonb,jsonb), patched at 2 anchors. When the garage take-out would be emitted
--      (podium product, every garage level priced, building_rate_garage_psf_gsf loaded) AND the new switch is on, the
--      take-out is folded into the building line, which is always budget[0] in the multifamily branch:
--        line   "Building hard cost, garage priced by level below (vertical; sitework priced separately)"   (site from plan)
--               "Hard cost (GC contract, all in), garage priced by level below"                            (all-in path)
--               (the same labels the app's fold helper prints today, so the screen text does not move)
--        rate   building rate - 45.11      (241.93 -> 196.82 vertical; 277.28 -> 232.17 all in)
--        amount building amount - round(GSF x 45.11)   (exactly the two old line amounts added: budget sum to the cent)
--        input  unchanged ('hard_cost_psf x vertical_share' or 'hard_cost_psf'), so fn_plan_financials files it under
--               uses.building as before and the app's costLedger files it as the building line, not as a garage line
--        added keys (owner channel only; fn_plan_financials_app ships line, qty, qty_unit, rate, amount, input):
--               gross_rate, gross_amount, garage_taken_out {qty, qty_unit, rate, amount, source}, note
--      plus one flag "structured_parking_credit_folded: ..." (flags do reach the browser).
--      `hard` is NOT touched: the existing `hard := hard - gsf * g_cr;` line stays, so hard cost, developer fee, soft
--      costs, financing, fees, total cost and every fn_plan_financials figure are identical to the cent.
--      If the building line is not budget[0], or would go below zero, the take-out stays a line as today and the flag
--      "structured_parking_credit_not_folded" says so.
--   2. training.ai_config mf_garage_cost gains "fold_credit": false. Session switch for one transaction:
--      set_config('mf.garage_fold', 'on' | 'off', true).
--   Nothing else is edited. fn_plan_financials, fn_plan_financials_app, grants: unchanged.
--
-- READ 2026-12-11 against the live source: md5(pg_get_functiondef('public.fn_plan_proforma(integer,jsonb,jsonb)'))
--   = 7dbf7bbd8127311b33351b137a74a39a (35,193 chars), the md5 release proforma_garage_delux_2026-12-11 left.
--   Each anchor occurs exactly once; 'fold_credit' and 'garage_fold' occur 0 times; fn_engine_drift() empty.
--   fn_engine_drift does NOT cover fn_plan_proforma (see proposal.md), so the md5 check below is the only guard
--   against an edit made since: if it fails, read the new source before changing the md5.
--
-- THE DO BLOCK CHECKS ITSELF: it prices the 553602 app request (the tie-out fixture's request) through
--   fn_plan_proforma before and after the patch, in the same transaction, and raises (undoing the whole migration)
--   unless (a) switch off: the result is identical to before; (b) switch on for that call: hard_cost, cost_ex_land,
--   total_cost and the sum of budget amounts are identical, no amount is negative, there is one line fewer, and
--   budget[0] is the old building amount minus 13,805,149.
--
-- TO TURN ON after tests.sql section C passes (migration mf_garage_fold_on_2026_12_11):
--   update training.ai_config set value = value || '{"fold_credit": true}'::jsonb where key = 'mf_garage_cost';
-- TO UNDO: the same with false. The function then returns exactly what it returns today.
-- =====================================================================================================================
do $patch$
declare
  src text; a text[]; r text[]; i int; n int;
  req jsonb := '{"metrics":{"earthwork_cy":24212,"earthwork_cut_cy":24212,"earthwork_fill_cy":1189,"pave_sf":842,"curb_lf":49,"sidewalk_sf":30453,"water_main_lf":32,"water_service_lf":0,"hydrants":0,"sewer_main_lf":16,"sewer_lateral_lf":0,"manholes":0,"conduit_lf":0,"storm_pipe_lf":837,"inlets":9,"light_poles":11,"bioretention_cy":400,"disturbed_sf":123010,"sod_sy":1680,"silt_fence_lf":1458,"pools":1,"impervious_sf":107893,"units":310,"gsf":306033,"stories":6,"garage_levels_above":1,"garage_levels_below":1,"garage_stalls_above":157,"garage_stalls_below":196,"garage_sf_above":74797,"garage_sf_below":74797,"garage_level_height_ft":10,"site_units":310},"earthwork_pricing":"cut_and_borrow","site_takeoff":"plan","generator_version":"podium_v1"}'::jsonb;
  p_before jsonb; p_off jsonb; p_on jsonb; s_before numeric; s_on numeric; cr numeric;
begin
  src := pg_get_functiondef('public.fn_plan_proforma(integer,jsonb,jsonb)'::regprocedure);
  if md5(src) <> '7dbf7bbd8127311b33351b137a74a39a' then raise exception 'fn_plan_proforma changed since it was read: %', md5(src); end if;
  if position('fold_credit' in src) > 0 or position('garage_fold' in src) > 0 then raise exception 'already patched'; end if;

  -- before, switch neutral (the guc is empty unless someone set it in this transaction)
  perform set_config('mf.garage_fold', '', true);
  p_before := public.fn_plan_proforma(553602, req, '{}'::jsonb);
  select -(l->>'amount')::numeric into cr from jsonb_array_elements(p_before->'budget') l where l->>'input' = 'garage_in_building_rate' and (l->>'amount')::numeric < 0;
  if cr is null then raise exception 'self-check: the 553602 request has no garage take-out line before the change (mf_garage_cost not on?)'; end if;
  select sum((l->>'amount')::numeric) into s_before from jsonb_array_elements(p_before->'budget') l;

  a := array[
-- a0: declarations (line 28)
$a0$g_dig numeric; g_cr numeric;$a0$,
-- a1: the take-out line (lines 162-163)
$a1$        lines := lines || jsonb_build_object('line', 'Garage inside the building rate, taken out (each garage level is priced by its area)',
          'qty', round(gsf), 'qty_unit', 'GSF', 'rate', -round(g_cr, 2), 'amount', -round(gsf * g_cr), 'input', 'garage_in_building_rate', 'source', g_src, 'proxy', true);$a1$];
  r := array[
$r0$g_dig numeric; g_cr numeric; g_fold boolean; g_b jsonb;$r0$,
$r1$        -- folded into the building line so no budget line is negative (owner, 2026-12-11: "Why would we ever have
        -- negative costs?"); the same dollars to the cent, `hard` is reduced below exactly as before. Off unless
        -- mf_garage_cost.fold_credit, or guc mf.garage_fold = 'on' / 'off' for one transaction
        -- (release proforma_garage_fold_off_2026-12-11)
        g_fold := case nullif(current_setting('mf.garage_fold', true), '') when 'on' then true when 'off' then false
                       else coalesce((gc->>'fold_credit')::boolean, false) end;
        g_b := lines->0;
        if g_fold and coalesce(g_b->>'input', '') in ('hard_cost_psf', 'hard_cost_psf x vertical_share')
           and (g_b->>'amount')::numeric >= round(gsf * g_cr) then
          lines := jsonb_set(lines, '{0}', g_b || jsonb_build_object(
            'line', case when g_b->>'input' = 'hard_cost_psf' then 'Hard cost (GC contract, all in), garage priced by level below'
                         else 'Building hard cost, garage priced by level below (vertical; sitework priced separately)' end,
            'rate', (g_b->>'rate')::numeric - round(g_cr, 2),
            'amount', (g_b->>'amount')::numeric - round(gsf * g_cr),
            'gross_rate', g_b->'rate', 'gross_amount', g_b->'amount',
            'garage_taken_out', jsonb_build_object('qty', round(gsf), 'qty_unit', 'GSF', 'rate', round(g_cr, 2), 'amount', round(gsf * g_cr), 'source', g_src),
            'note', format('DELUX''s garage ($%s per GSF) is taken out of the podium building rate ($%s per GSF), and each garage level is priced by its area on its own line, so the garage is counted once',
                           to_char(round(g_cr, 2), 'FM999,990.00'), to_char((g_b->>'rate')::numeric, 'FM999,990.00'))));
          flags := flags || to_jsonb(format('structured_parking_credit_folded: the building line is at %s per GSF, the podium building rate %s less %s per GSF of DELUX''s garage (%s taken out); each garage level is priced by its area; no budget line is negative',
            to_char((g_b->>'rate')::numeric - round(g_cr, 2), 'FM999,990.00'), to_char((g_b->>'rate')::numeric, 'FM999,990.00'),
            to_char(round(g_cr, 2), 'FM999,990.00'), to_char(round(gsf * g_cr), 'FM999,999,999'))::text);
        else
          lines := lines || jsonb_build_object('line', 'Garage inside the building rate, taken out (each garage level is priced by its area)',
            'qty', round(gsf), 'qty_unit', 'GSF', 'rate', -round(g_cr, 2), 'amount', -round(gsf * g_cr), 'input', 'garage_in_building_rate', 'source', g_src, 'proxy', true);
          if g_fold then
            flags := flags || to_jsonb('structured_parking_credit_not_folded: no building line could take the garage credit without going below zero, so it is shown as its own line'::text);
          end if;
        end if;$r1$];

  for i in 1..array_length(a, 1) loop
    n := (length(src) - length(replace(src, a[i], ''))) / length(a[i]);
    if n <> 1 then raise exception 'anchor % found % times', i - 1, n; end if;
    src := replace(src, a[i], r[i]);
  end loop;
  execute src;

  -- (a) switch off (the config row has no fold_credit yet; the guc is forced off): identical to before
  perform set_config('mf.garage_fold', 'off', true);
  p_off := public.fn_plan_proforma(553602, req, '{}'::jsonb);
  if p_off is distinct from p_before then raise exception 'self-check: with the switch off the result changed'; end if;

  -- (b) switch on for this one call: same dollars, no negative line, one line fewer
  perform set_config('mf.garage_fold', 'on', true);
  p_on := public.fn_plan_proforma(553602, req, '{}'::jsonb);
  perform set_config('mf.garage_fold', '', true);
  select sum((l->>'amount')::numeric) into s_on from jsonb_array_elements(p_on->'budget') l;
  if (p_on->'hard_cost') is distinct from (p_before->'hard_cost')
     or (p_on->'cost_ex_land') is distinct from (p_before->'cost_ex_land')
     or (p_on->'total_cost') is distinct from (p_before->'total_cost') then
    raise exception 'self-check: a total moved: hard % -> %, cost_ex_land % -> %, total % -> %',
      p_before->'hard_cost', p_on->'hard_cost', p_before->'cost_ex_land', p_on->'cost_ex_land', p_before->'total_cost', p_on->'total_cost';
  end if;
  if s_on is distinct from s_before then raise exception 'self-check: budget sum % -> %', s_before, s_on; end if;
  if exists (select 1 from jsonb_array_elements(p_on->'budget') l where (l->>'amount')::numeric < 0) then
    raise exception 'self-check: a negative line remains with the switch on';
  end if;
  if jsonb_array_length(p_on->'budget') <> jsonb_array_length(p_before->'budget') - 1 then
    raise exception 'self-check: expected one line fewer, % -> %', jsonb_array_length(p_before->'budget'), jsonb_array_length(p_on->'budget');
  end if;
  if (p_on #>> '{budget,0,amount}')::numeric <> (p_before #>> '{budget,0,amount}')::numeric - cr then
    raise exception 'self-check: building line % is not % - %', p_on #>> '{budget,0,amount}', p_before #>> '{budget,0,amount}', cr;
  end if;
  raise notice 'fn_plan_proforma patched: md5 %; 553602 building line % -> % (% taken out), budget sum % both ways',
    md5(pg_get_functiondef('public.fn_plan_proforma(integer,jsonb,jsonb)'::regprocedure)),
    p_before #>> '{budget,0,amount}', p_on #>> '{budget,0,amount}', cr, s_before;
end
$patch$;

-- the switch, off (the "source" text keeps its history; nothing else in the row changes)
update training.ai_config
   set value = value || '{"fold_credit": false}'::jsonb,
       source = source || ' | fold_credit (release proforma_garage_fold_off_2026-12-11): when true the garage take-out is folded into the building line, so no budget line is negative; totals unchanged (owner 2026-12-11: "Why would we ever have negative costs?").'
 where key = 'mf_garage_cost';

-- =====================================================================================================================
-- AFTER the migration (separate calls):
--   select training.fn_engine_record_release('proforma_garage_fold_off_2026-12-11');
--   select count(*) from training.fn_engine_drift();                        -- expect 0
--   select md5(pg_get_functiondef('public.fn_plan_proforma(integer,jsonb,jsonb)'::regprocedure));   -- note it in RELEASES.md
--   tests.sql sections C (owner channel, switch per call) and D (PostgREST as anon, switch still off).
-- Then, if C and D pass, migration mf_garage_fold_on_2026_12_11:
--   update training.ai_config set value = value || '{"fold_credit": true}'::jsonb where key = 'mf_garage_cost';
--   select training.fn_engine_record_release('proforma_garage_fold_on_2026-12-11');
--   tests.sql section E (PostgREST as anon, switch on, including the cold path), and export the source:
--   docs/handoff/2026-12-11/engine/eng-garage-net/fn_plan_proforma_<md5>.sql plus a row in RELEASES.md.
-- =====================================================================================================================
