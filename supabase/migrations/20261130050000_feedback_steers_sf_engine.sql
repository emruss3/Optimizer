-- Feedback reaches the engine (owner, 2026-11-30: "The entire point is for it to reach the engine and drive change for
-- other parcels"; "if I change a parcel in development, it should stay that way moving forward").
-- 1. planner.fn_feedback_steer: the settings a parcel's notes and other parcels' lessons give the engine, project-wide.
-- 2. fn_plan_feedback_context: a parcel's own notes are every note made on it that was not undone, whoever made it
--    (development has one owner); guidance excludes the parcel's own notes.
-- 3. fn_sf_v1_candidates: options 'pin' and 'guided' add one candidate each; without them the competition is unchanged.
-- 4. fn_sf_v1_candidates_app: reads the steer, passes it, and reports what applied.
-- Measured: planner.plan_feedback holds 0 rows at release, so every engine answer is unchanged until the first note.

create or replace function planner.fn_feedback_steer(p_ogc_fid integer, p_product text default 'single_family')
returns jsonb language sql stable security definer set search_path to '' as $f$
  with z as (select p.zoning from public.parcels p where p.ogc_fid = p_ogc_fid limit 1),
  own as (select f.id, f.changes, f.created_at from planner.plan_feedback f
           where f.ogc_fid = p_ogc_fid and f.status in ('applied', 'kept') and f.changes is not null
             and coalesce(f.product, p_product) = p_product),
  gd as (select f.id, f.changes, f.lesson, f.created_at from planner.plan_feedback f left join z on true
          where f.ogc_fid is distinct from p_ogc_fid and f.status in ('applied', 'kept') and f.changes is not null
            and coalesce(f.scope, 'parcel') <> 'parcel' and coalesce(f.product, p_product) = p_product
            and ((f.scope = 'district' and f.zoning = z.zoning) or f.scope in ('product', 'all')))
  select jsonb_strip_nulls(jsonb_build_object(
    'own', (select jsonb_build_object(
              'ids', jsonb_agg(o.id order by o.created_at),
              'pattern', (select o2.changes->>'pattern' from own o2 where nullif(o2.changes->>'pattern', '') is not null and o2.changes->>'pattern' <> 'keep' order by o2.created_at desc limit 1),
              'params', (select coalesce(jsonb_object_agg(s.k, s.v), '{}'::jsonb) from (select distinct on (e.key) e.key k, e.value v from own o3, jsonb_each(case when jsonb_typeof(o3.changes->'params') = 'object' then o3.changes->'params' else '{}'::jsonb end) e order by e.key, o3.created_at desc) s))
            from own o having count(*) > 0),
    'guidance', (select jsonb_build_object(
              'ids', jsonb_agg(g.id order by g.created_at),
              'lessons', coalesce(jsonb_agg(distinct g.lesson) filter (where g.lesson is not null), '[]'::jsonb),
              'pattern', (select g2.changes->>'pattern' from gd g2 where nullif(g2.changes->>'pattern', '') is not null and g2.changes->>'pattern' <> 'keep' order by g2.created_at desc limit 1),
              'params', (select coalesce(jsonb_object_agg(s.k, s.v), '{}'::jsonb) from (select distinct on (e.key) e.key k, e.value v from gd g3, jsonb_each(case when jsonb_typeof(g3.changes->'params') = 'object' then g3.changes->'params' else '{}'::jsonb end) e order by e.key, g3.created_at desc) s))
            from gd g having count(*) > 0)))
$f$;
revoke all on function planner.fn_feedback_steer(integer, text) from public, anon, authenticated;

do $do$
declare src text;
begin
  src := pg_get_functiondef('public.fn_plan_feedback_context(integer, text, text)'::regprocedure);
  if position($a$where f.ogc_fid = p_ogc_fid and f.status = 'kept' and f.user_id = auth.uid() and f.changes is not null$a$ in src) = 0 then raise exception 'anchor kept'; end if;
  if position($a$where f.changes is not null and f.status in ('applied','kept') and f.scope <> 'parcel'$a$ in src) = 0 then raise exception 'anchor guidance'; end if;
  src := replace(src, $a$where f.ogc_fid = p_ogc_fid and f.status = 'kept' and f.user_id = auth.uid() and f.changes is not null$a$,
                      $a$where f.ogc_fid = p_ogc_fid and f.status in ('kept','applied') and f.changes is not null$a$);
  src := replace(src, $a$where f.changes is not null and f.status in ('applied','kept') and f.scope <> 'parcel'$a$,
                      $a$where f.changes is not null and f.status in ('applied','kept') and f.scope <> 'parcel' and f.ogc_fid is distinct from p_ogc_fid$a$);
  execute src;

  src := pg_get_functiondef('public.fn_sf_v1_candidates(integer, jsonb)'::regprocedure);
  if position($a$declare best_req text;$a$ in src) = 0 then raise exception 'anchor declare'; end if;
  if position($a$  p_opt := coalesce(p_opt, '{}'::jsonb) || '{"houses":"false","_raw":true}'::jsonb;$a$ in src) = 0 then raise exception 'anchor opt'; end if;
  if (length(src) - length(replace(src, E'  end loop;\n  -- hillside sites', ''))) / length(E'  end loop;\n  -- hillside sites') <> 1 then raise exception 'anchor loop'; end if;
  if position($a$    order by (coalesce((c->>'lots')::int, 0) > 0) desc,$a$ in src) = 0 then raise exception 'anchor order1'; end if;
  if position($a$      (c->>'lots')::int desc, (c->'fails' ? 'cost.street_ft_per_lot'),$a$ in src) = 0 then raise exception 'anchor order2'; end if;
  src := replace(src, $a$declare best_req text;$a$, $a$declare fb_pin jsonb; fb_guided jsonb; fb_req text; fb_o jsonb; best_req text;$a$);
  src := replace(src, $a$  p_opt := coalesce(p_opt, '{}'::jsonb) || '{"houses":"false","_raw":true}'::jsonb;$a$,
                      $a$  fb_pin := p_opt->'pin'; fb_guided := p_opt->'guided';
  p_opt := (coalesce(p_opt, '{}'::jsonb) - 'pin' - 'guided') || '{"houses":"false","_raw":true}'::jsonb;$a$);
  src := replace(src, E'  end loop;\n  -- hillside sites', $blk$  end loop;
  -- feedback (planner.plan_feedback, passed by fn_sf_v1_candidates_app): the parcel's own pattern ('yours') and the guidance
  -- from other parcels ('guided'), each drawn as one more candidate. 'yours' takes the sheet when it places homes (the owner's
  -- decision for this parcel); 'guided' competes on the same order as every pattern (homes, fewest code fails, most homes)
  -- and wins ties. Without these options the competition is unchanged.
  foreach fb_req in array array['yours', 'guided'] loop
    fb_o := case fb_req when 'yours' then fb_pin else fb_guided end;
    continue when jsonb_typeof(fb_o) is distinct from 'object';
    begin
      r := public.fn_sf_v1_plan(p_ogc_fid, (p_opt - 'pattern')
        || case when fb_o ? 'params' then jsonb_build_object('params', fb_o->'params') else '{}'::jsonb end
        || case when coalesce(fb_o->>'pattern', 'loop') not in ('loop', 'keep') then jsonb_build_object('pattern', fb_o->>'pattern') else '{}'::jsonb end);
    exception when others then r := jsonb_build_object('status', 'error', 'error', sqlerrm);
    end;
    if r->>'status' = 'done' then
      out_ := out_ || jsonb_build_object('requested', fb_req, 'pattern', r->>'pattern', 'status', 'done', 'lots', r->'lots', 'score', public.fn_sf_v1_score(r) - 'weights', 'street_ft', r->'metrics'->'street_ft', 'drive_ft', coalesce(r->'metrics'->'drive_ft', '0'::jsonb), 'lots_per_100ft', r->'metrics'->'lots_per_100ft_street', 'open_pct', r->'metrics'->'open_pct', 'connections', r->'connections', 'fails', r->'fails', 'notes', r->'notes', 'plan', r);
    else
      out_ := out_ || jsonb_build_object('requested', fb_req, 'pattern', null, 'status', coalesce(r->>'status', 'error'), 'error', coalesce(r->>'error', r->>'reason'), 'lots', 0);
    end if;
  end loop;
  -- hillside sites$blk$);
  src := replace(src, $a$    order by (coalesce((c->>'lots')::int, 0) > 0) desc,$a$,
                      $a$    order by (c->>'requested' = 'yours' and coalesce((c->>'lots')::int, 0) > 0) desc, (coalesce((c->>'lots')::int, 0) > 0) desc,$a$);
  src := replace(src, $a$      (c->>'lots')::int desc, (c->'fails' ? 'cost.street_ft_per_lot'),$a$,
                      $a$      (c->>'lots')::int desc, (c->>'requested' = 'guided') desc, (c->'fails' ? 'cost.street_ft_per_lot'),$a$);
  execute src;
end $do$;

create or replace function public.fn_sf_v1_candidates_app(p_ogc_fid integer, p_opt jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
-- The app's competition. Feedback reaches the engine here (2026-11-30): the parcel's own notes set its settings beneath anything
-- asked for explicitly, and pin its street pattern; lessons from other parcels compete as one more candidate. 'feedback':'off'
-- in p_opt runs the plain competition.
declare opt jsonb := coalesce(p_opt, '{}'::jsonb); st jsonb; own jsonb; gd jsonb; r jsonb;
begin
  if coalesce(opt->>'feedback', 'on') <> 'off' then
    st := planner.fn_feedback_steer(p_ogc_fid, 'single_family');
    own := st->'own'; gd := st->'guidance';
    if own is not null then
      opt := opt || jsonb_build_object('params', coalesce(own->'params', '{}'::jsonb) || coalesce(opt->'params', '{}'::jsonb));
      if own->>'pattern' is not null and opt->>'pattern' is null then opt := opt || jsonb_build_object('pin', jsonb_build_object('pattern', own->>'pattern')); end if;
    end if;
    if gd is not null then
      opt := opt || jsonb_build_object('guided', jsonb_build_object('params', coalesce(gd->'params', '{}'::jsonb) || coalesce(opt->'params', '{}'::jsonb))
        || case when gd->>'pattern' is not null then jsonb_build_object('pattern', gd->>'pattern') else '{}'::jsonb end);
    end if;
  end if;
  r := public.fn_sf_v1_candidates(p_ogc_fid, opt - 'feedback');
  if own is not null or gd is not null then
    r := r || jsonb_build_object('feedback', jsonb_strip_nulls(jsonb_build_object(
      'own_ids', own->'ids', 'own_params', own->'params', 'own_pattern', own->>'pattern',
      'pinned', case when own->>'pattern' is not null then r->>'best_requested' = 'yours' end,
      'guidance_ids', gd->'ids', 'lessons', gd->'lessons',
      'guidance', case when gd is null then null when r->>'best_requested' = 'guided' then 'won' else 'lost' end)));
  end if;
  return r;
exception when query_canceled then raise;
when others then
  return jsonb_build_object('ogc_fid', p_ogc_fid, 'status', 'error', 'reason', 'engine error: ' || sqlerrm, 'sqlstate', sqlstate, 'candidates', '[]'::jsonb);
end $function$;
