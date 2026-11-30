-- Feedback reaches the apartment engine (owner, 2026-11-30: "The entire point is for it to reach the engine and drive
-- change for other parcels"). Same rule as single-family and townhomes: the parcel's own notes always set its design;
-- lessons from other parcels are built as a second design and kept only with at least as many homes and no more
-- failed checks. planner.plan_feedback holds 0 rows at release: answers unchanged.
-- 1. fn_mf_plan_feedback_realize_core: the realize body without the sign-in gate; internal only.
--    fn_mf_plan_feedback_realize keeps the gate (arbitrary changes from the sheet) and calls the core.
-- 2. fn_mf_feedback_steer_plan(fid, ctx, base): applies only the stored notes (planner.fn_feedback_steer) to a plan.
-- 3. fn_generate_mf_site_plan_v2_app: the app's call. fn_generate_mf_site_plan_v2 itself is unchanged, so training,
--    replay and evaluation keep measuring the engine without notes.
do $do$
declare src text;
begin
  src := pg_get_functiondef('public.fn_mf_plan_feedback_realize(integer, uuid, jsonb)'::regprocedure);
  if position('CREATE OR REPLACE FUNCTION public.fn_mf_plan_feedback_realize(' in src) = 0 then raise exception 'anchor name'; end if;
  if position('if auth.uid() is null then raise exception ''sign in to change the plan from feedback''; end if;' in src) = 0 then raise exception 'anchor gate'; end if;
  src := replace(src, 'CREATE OR REPLACE FUNCTION public.fn_mf_plan_feedback_realize(', 'CREATE OR REPLACE FUNCTION public.fn_mf_plan_feedback_realize_core(');
  src := replace(src, 'if auth.uid() is null then raise exception ''sign in to change the plan from feedback''; end if;', '');
  execute src;
end $do$;
revoke all on function public.fn_mf_plan_feedback_realize_core(integer, uuid, jsonb) from public, anon, authenticated;

create or replace function public.fn_mf_plan_feedback_realize(p_ogc_fid integer, p_context_id uuid, p_changes jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path to 'public', 'extensions' as $function$
begin
  if auth.uid() is null then raise exception 'sign in to change the plan from feedback'; end if;
  return public.fn_mf_plan_feedback_realize_core(p_ogc_fid, p_context_id, p_changes);
end $function$;

create or replace function public.fn_mf_feedback_steer_plan(p_ogc_fid integer, p_context_id uuid, p_base jsonb)
returns jsonb language plpgsql security definer set search_path to 'public', 'extensions' as $function$
-- Only the notes stored for this parcel and the lessons that reach it: the caller cannot pass changes of its own.
-- Returns p_base unchanged when no note applies; otherwise the design built from the notes, with 'feedback' saying
-- what was applied and whether the lessons from other parcels were kept.
declare st jsonb; own jsonb; gd jsonb; oc jsonb; gc jsonb; r jsonb; g jsonb; rchk jsonb; gchk jsonb;
  ru int; gu int; rf int; gf int; verdict text; owned text; cur jsonb := p_base;
begin
  if p_base is null or p_base ? 'error' or p_context_id is null then return p_base; end if;
  st := planner.fn_feedback_steer(p_ogc_fid, 'multifamily');
  own := st->'own'; gd := st->'guidance';
  if own is null and gd is null then return p_base; end if;
  begin rchk := public.fn_mf_design_checks(p_ogc_fid, p_base); exception when others then rchk := null; end;
  if own is not null and (nullif(own->>'pattern', '') is not null or coalesce(own->'params', '{}'::jsonb) <> '{}'::jsonb) then
    oc := jsonb_strip_nulls(jsonb_build_object('pattern', own->'pattern', 'params', coalesce(own->'params', '{}'::jsonb)));
    begin r := public.fn_mf_plan_feedback_realize_core(p_ogc_fid, p_context_id, oc); exception when others then r := jsonb_build_object('error', sqlerrm); end;
    if r ? 'plan' and not (r->'plan' ? 'error') then
      cur := r->'plan'; rchk := coalesce(r->'checks', rchk); owned := 'applied';
    else owned := 'failed'; end if;
  end if;
  if gd is not null and (nullif(gd->>'pattern', '') is not null or coalesce(gd->'params', '{}'::jsonb) <> '{}'::jsonb) then
    gc := jsonb_strip_nulls(jsonb_build_object('pattern', coalesce(nullif(oc->>'pattern', ''), gd->>'pattern'),
            'params', coalesce(gd->'params', '{}'::jsonb) || coalesce(oc->'params', '{}'::jsonb)));
    begin g := public.fn_mf_plan_feedback_realize_core(p_ogc_fid, p_context_id, gc); exception when others then g := jsonb_build_object('error', sqlerrm); end;
    gchk := g->'checks';
    ru := coalesce((rchk->>'units')::int, (cur#>>'{metrics,units}')::int, (cur#>>'{metrics,units_est}')::numeric::int, 0);
    gu := coalesce((gchk->>'units')::int, (g#>>'{plan,metrics,units}')::int, 0);
    rf := coalesce((rchk->>'n_fail')::int, case when jsonb_typeof(rchk->'fails') = 'array' then jsonb_array_length(rchk->'fails') end, 0);
    gf := coalesce((gchk->>'n_fail')::int, case when jsonb_typeof(gchk->'fails') = 'array' then jsonb_array_length(gchk->'fails') end, 999);
    if g ? 'plan' and not (g->'plan' ? 'error') and gu > 0 and gu >= ru and gf <= rf then
      cur := g->'plan'; verdict := 'won';
    else verdict := 'lost'; end if;
  end if;
  if cur is distinct from p_base then
    -- a design built from notes is not the saved candidate the base plan may have been stored as
    cur := (cur - 'candidate_id' - 'persisted' - 'session_id') || jsonb_build_object('persisted', false,
      'context_id', coalesce(cur->>'context_id', p_base->>'context_id', p_context_id::text));
  end if;
  return cur || jsonb_build_object('feedback', jsonb_strip_nulls(jsonb_build_object(
    'own_ids', own->'ids', 'own_params', case when coalesce(oc->'params', '{}'::jsonb) <> '{}'::jsonb then oc->'params' end,
    'own_pattern', oc->'pattern', 'own', owned,
    'guidance_ids', gd->'ids', 'lessons', gd->'lessons', 'guidance', verdict,
    'units', jsonb_build_object('notes', ru, 'lessons', gu),
    'fails', jsonb_build_object('notes', rf, 'lessons', case when gf < 999 then gf end))));
end $function$;
revoke all on function public.fn_mf_feedback_steer_plan(integer, uuid, jsonb) from public;
grant execute on function public.fn_mf_feedback_steer_plan(integer, uuid, jsonb) to anon, authenticated, service_role;

create or replace function public.fn_generate_mf_site_plan_v2_app(p_ogc_fid integer, p_typology text, p_seed integer, p_pins jsonb,
  p_parent uuid, p_persist boolean, p_context_id uuid)
returns jsonb language plpgsql set search_path to 'public', 'extensions' as $function$
-- The app's apartment call (2026-11-30): fn_generate_mf_site_plan_v2, then, for the parcel's default plan only (seed 1,
-- no pins, no parent, multifamily), the stored notes (fn_mf_feedback_steer_plan). A plan the user is shaping by hand
-- (pins, another option) is theirs and is returned as the engine drew it.
declare base jsonb;
begin
  base := public.fn_generate_mf_site_plan_v2(p_ogc_fid, p_typology, p_seed, p_pins, p_parent, p_persist, p_context_id);
  if base is null or base ? 'error' or coalesce(p_seed, 1) <> 1 or p_parent is not null
     or (p_pins is not null and jsonb_typeof(p_pins) = 'array' and jsonb_array_length(p_pins) > 0)
     or lower(coalesce(p_typology, 'multifamily')) <> 'multifamily' then return base; end if;
  return public.fn_mf_feedback_steer_plan(p_ogc_fid, coalesce(nullif(base->>'context_id', '')::uuid, p_context_id), base);
end $function$;
revoke all on function public.fn_generate_mf_site_plan_v2_app(integer, text, integer, jsonb, uuid, boolean, uuid) from public;
grant execute on function public.fn_generate_mf_site_plan_v2_app(integer, text, integer, jsonb, uuid, boolean, uuid) to anon, authenticated, service_role;
