-- Applied live as mf_rulebook_single_loaded_breezeway and mf_rework_to_fit_statement_budget; release
-- mf_breezeway_and_rework_time_budget.
--
-- 1. Single-loaded breezeway buildings (owner 2026-12-09: "Yes, allow breezeways"). A bar too shallow for two rows of homes on
--    an interior corridor, but a room template plus a walkway deep, holds one row of homes entered from an open-air walkway.
--    typology_spec.single_loaded_allowed; fn_unit_program publishes single_loaded {allowed, walkway_ft, form}
--    (mf_interior_rulebook_v2); fn_mf_floor_fit counts one window wall for such a bar (open stairs at the walkway ends,
--    an elevator takes its width). 670533: the 33 ft bar now holds 9 homes (the floors hold 19 of the plan's 33, was 10).
-- 2. The redraw budget is what the statement has left: no redraw starts once the app's call has run rework_stop_after_s
--    (7 s). 451 Ponder Pl took 16.9 s without redraws and the redraws pushed it past the 20 s limit.
alter table public.typology_spec add column if not exists single_loaded_allowed boolean;
update public.typology_spec set single_loaded_allowed = true where typology = 'multifamily';

do $$
declare src text := pg_get_functiondef('public.fn_unit_program(text)'::regprocedure);
  a text := $a$'rulebook', 'mf_interior_rulebook_v1',$a$;
begin
  if position(a in src) = 0 then return; end if;
  execute replace(src, a, $r$'single_loaded', jsonb_build_object('allowed', coalesce(ts.single_loaded_allowed, false), 'walkway_ft', ts.corridor_clear_ft, 'form', 'one row of homes off an open-air breezeway'),
    'rulebook', 'mf_interior_rulebook_v2',$r$);
end $$;

do $$
declare src text := pg_get_functiondef('public.fn_mf_floor_fit(jsonb)'::regprocedure);
  a1 text := $a$      if mind is null or bd < mind then
        reason := 'too shallow for two rows of homes on a corridor';
      else$a$;
  a2 text := $a$        usable := 2 * len - junc * 1.5 * d - core_w;$a$;
  a3 text := $a$'homes', homes, 'planned', units_b, 'reason', reason);$a$;
begin
  if position(a1 in src) = 0 then return; end if;
  src := replace(src, 'total int := 0;', 'total int := 0; single boolean; sl_ok boolean := coalesce((up#>>''{single_loaded,allowed}'')::boolean, false);');
  src := replace(src, a1, $r$      single := false;
      if mind is not null and bd < mind and sl_ok and d - corr >= mind then
        single := true; bd := d - corr;
      end if;
      if mind is null or bd < mind then
        reason := case when sl_ok then 'too shallow even for one row of homes off a breezeway' else 'too shallow for two rows of homes on a corridor' end;
      else$r$);
  src := replace(src, a2, $r$        usable := case when single then len - junc * 1.0 * d - case when elev then hw * cars else 0 end
                       else 2 * len - junc * 1.5 * d - core_w end;$r$);
  src := replace(src, a3, $r$'homes', homes, 'planned', units_b, 'reason', reason, 'single_loaded', coalesce(single, false));$r$);
  execute src;
end $$;

do $$
declare src text := pg_get_functiondef('public.fn_mf_frontage_plan_fitted(integer, uuid)'::regprocedure);
  a text := $a$  while n < 5 and extract(epoch from clock_timestamp() - t0) < budget loop$a$;
  b text := $a$  fit0 := public.fn_mf_floor_fit_program(p_ogc_fid, base);$a$;
begin
  if position(a in src) = 0 then return; end if;
  src := replace(src, a, $r$  while n < 5 and extract(epoch from clock_timestamp() - t0) < budget
        and extract(epoch from clock_timestamp() - statement_timestamp()) < coalesce((public.fn_mf_unit_program_cfg()->>'rework_stop_after_s')::numeric, 7) loop$r$);
  src := replace(src, b, $r$  if extract(epoch from clock_timestamp() - statement_timestamp()) >= coalesce((public.fn_mf_unit_program_cfg()->>'rework_stop_after_s')::numeric, 7) then
    return base || jsonb_build_object('rework_to_fit', jsonb_build_object('version', 'rework_to_fit_v2', 'skipped', 'no time left in this call for a redraw'));
  end if;
$r$ || b);
  execute src;
end $$;
update training.ai_config set value = value || jsonb_build_object('rework_stop_after_s', 7) where key = 'mf_unit_program';
