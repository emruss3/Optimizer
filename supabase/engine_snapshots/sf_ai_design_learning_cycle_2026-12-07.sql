-- Engine snapshot 2026-12-07: subdivision AI+engine, realism check v2, rear-line pass (off), promotion gate, learning cycle, held land for the layout model.
-- Source of truth is the live database; this file is a copy for review. Recorded release: sf_ai_design_live_realism_v2_gate_learning_cycle_20261207.

CREATE OR REPLACE FUNCTION public.fn_sf_ai_design(p_fid integer, p_opt jsonb DEFAULT '{}'::jsonb, p_arm text DEFAULT 'model'::text, p_tag text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'training', 'pg_temp'
AS $function$
declare cfg jsonb; base jsonb; t jsonb; cands jsonb := '[]'; mv text; gen jsonb; lay jsonb; lo jsonb; k int := 0; ntry int; t0 timestamptz := clock_timestamp();
  qf text[] := array(select jsonb_array_elements_text(value) from training.ai_config where key = 'quality_flags_not_code');
  modl jsonb; best jsonb; ml int; tried jsonb; rmodel text; opt jsonb := coalesce(p_opt, '{}'::jsonb) - 'finish';
begin
  select value into cfg from training.ai_config where key = 'sf_ai_design';
  rmodel := coalesce((select value->>'realism_model' from training.ai_config where key = 'sf_ai_default'), 'realism_sf_v1');
  ntry := coalesce((opt->>'tries')::int, (cfg->>'model_tries')::int, 4);
  opt := opt - 'tries'; base := public.fn_sf_v1_plan(p_fid, (opt - 'model_run_id') || '{"finish":"false","compete":"false"}'::jsonb);
  if base->>'status' is distinct from 'done' or coalesce((base->>'lots')::int, 0) < 2 or nullif(base->>'lot_w_ft', '') is null then return base; end if;
  cands := jsonb_build_array(base || jsonb_build_object('_src', 'engine default'));
  modl := jsonb_build_object('lot_w_ft', base->'lot_w_ft', 'lot_d_ft', base->'lot_d_ft', 'min_lot_sf', base->'min_lot_sf');
  if p_arm = 'model' then
    mv := (select run_id from training.ml_model_version where promoted_at is not null order by promoted_at desc limit 1);
    -- a version that is not live can be asked for in tests run inside the database only, never through the app's API
    if opt->>'model_run_id' is not null and coalesce(current_setting('request.jwt.claims', true), '') = '' then mv := opt->>'model_run_id'; end if;
    begin gen := training.fn_ml_generate(p_fid, ntry, mv, modl); exception when query_canceled then raise; when others then gen := jsonb_build_object('error', left(sqlerrm, 150)); end;
    for lay in select l from jsonb_array_elements(case when jsonb_typeof(gen->'body'->'layouts') = 'array' then gen->'body'->'layouts' else '[]'::jsonb end) l where l->>'kind' = 'model streets' loop
      exit when k >= ntry or extract(epoch from clock_timestamp() - t0) * 1000 > (cfg->>'budget_ms')::float8;
      lo := training.fn_model_layout_opts(lay->'roads', 'streets', p_fid);
      continue when lo is null;
      k := k + 1;
      begin t := public.fn_sf_v1_plan_unfinished(p_fid, (opt - 'model_run_id') || modl || lo || '{"houses":"false"}'::jsonb);
      exception when query_canceled then raise; when others then t := null; end;
      if t is not null and t->>'status' = 'done' then cands := cands || jsonb_build_array(t || jsonb_build_object('_src', 'model ' || mv || ' #' || k, '_opt', (opt - 'model_run_id') || modl || lo)); end if;
    end loop;
  else
    for k in 1..ntry loop
      exit when extract(epoch from clock_timestamp() - t0) * 1000 > (cfg->>'budget_ms')::float8;
      lay := training.fn_ai_random_design();
      begin t := public.fn_sf_v1_plan_unfinished(p_fid, opt || modl || jsonb_build_object('pattern', lay->>'pattern', 'params', lay->'params', 'houses', 'false'));
      exception when query_canceled then raise; when others then t := null; end;
      if t is not null and t->>'status' = 'done' then cands := cands || jsonb_build_array(t || jsonb_build_object('_src', 'control ' || (lay->>'pattern') || ' #' || k, '_opt', (opt - 'model_run_id') || modl || jsonb_build_object('pattern', lay->>'pattern', 'params', lay->'params'))); end if;
    end loop;
  end if;
  with cc as (select x, coalesce((x->>'lots')::int, 0) lots,
               (select count(*) from jsonb_array_elements_text(case when jsonb_typeof(x->'fails') = 'array' then x->'fails' else '[]'::jsonb end) f where f <> all(qf)) cf
              from jsonb_array_elements(cands) x)
  select max(lots) filter (where cf = 0) into ml from cc;
  with cc as (select x, coalesce((x->>'lots')::int, 0) lots,
               (select count(*) from jsonb_array_elements_text(case when jsonb_typeof(x->'fails') = 'array' then x->'fails' else '[]'::jsonb end) f where f <> all(qf)) cf
              from jsonb_array_elements(cands) x),
       s as (select x, lots, cf, training.fn_sf_realism_of(p_fid, x, rmodel) rs from cc)
  select (select x || jsonb_build_object('_realism', rs - 'features', '_cf', cf) from s
            where (ml is null and x->>'_src' = 'engine default') or (cf = 0 and lots >= ceil(coalesce((cfg->>'units_within')::float8, 0.98) * ml))
            order by (rs->>'score')::float8 desc nulls last, lots desc, (x->>'_src' = 'engine default') desc limit 1),
         (select jsonb_agg(jsonb_build_object('src', x->>'_src', 'pattern', x->>'pattern', 'lots', lots, 'code_fails', cf, 'realism', rs->'score')) from s)
    into best, tried;
  if best is null then best := cands->0; end if;
  -- the tries ran without houses (speed); the winner is drawn again with houses as the caller asked
  if best ? '_opt' and coalesce(opt->>'houses', 'true') <> 'false' then
    begin t := public.fn_sf_v1_plan_unfinished(p_fid, best->'_opt');
      if t->>'status' = 'done' and coalesce((t->>'lots')::int, 0) >= coalesce((best->>'lots')::int, 0) then
        best := t || jsonb_build_object('_src', best->>'_src', '_realism', best->'_realism', '_cf', best->'_cf');
      end if;
    exception when query_canceled then raise; when others then null; end;
  end if;
  if p_tag is not null then
    insert into training.sf_ai_run (run_tag, ogc_fid, arm, model_version, tries, default_lots, default_clean, pick_src, pick_lots, pick_clean, pick_realism, candidates, ms)
    values (p_tag, p_fid, p_arm, mv, k, (base->>'lots')::int, (tried->0->>'code_fails')::int = 0, best->>'_src', (best->>'lots')::int, coalesce((best->>'_cf')::int, 1) = 0,
            (best->'_realism'->>'score')::float8, tried, (extract(epoch from clock_timestamp() - t0) * 1000)::int);
  end if;
  best := (best - '_src' - '_realism' - '_cf' - '_opt') || jsonb_build_object('ai', jsonb_build_object(
    'arm', p_arm, 'model_version', mv, 'tries', k, 'picked', best->>'_src', 'is_ai_pick', (best->>'_src') like 'model%',
    'rule', 'code gates, then most lots, then the realism critic (' || rmodel || ') among plans within ' || (cfg->>'units_within') || ' of the most lots',
    'candidates', tried, 'model_error', gen->>'error'));
  if (best->'ai'->>'is_ai_pick')::boolean then
    best := best || jsonb_build_object('notes', coalesce(best->'notes', '[]'::jsonb) || to_jsonb(format('street layout from the design model (%s): it beat the engine''s own plan and %s other model layouts on code, then lots, then likeness to built subdivisions', mv, greatest(k - 1, 0))));
  end if;
  if public.fn_sf_finish_live() and coalesce(p_opt->>'finish', 'true') <> 'false' then
    begin best := public.fn_sf_v1_finish(p_fid, best); exception when query_canceled then raise; when others then null; end;
  end if;
  return best;
end $function$
;

CREATE OR REPLACE FUNCTION public.fn_sf_ai_design_app(p_fid integer, p_opt jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'training', 'pg_temp'
AS $function$
declare cfg jsonb; r jsonb; k text := training.fn_sf_ai_opt_key(p_opt); c record;
begin
  select value into cfg from training.ai_config where key = 'sf_ai_design';
  if not coalesce((cfg->>'live')::boolean, false) then return jsonb_build_object('picked', 'off'); end if;
  if coalesce(p_opt, '{}'::jsonb) ? 'pattern' or coalesce(p_opt, '{}'::jsonb) ? 'flood' then return jsonb_build_object('picked', 'not asked', 'why', 'a chosen pattern or the fill scenario is drawn as asked'); end if;
  select * into c from training.sf_ai_cache where ogc_fid = p_fid and opt_key = k and made_at > now() - interval '7 days';
  if found then return jsonb_build_object('picked', c.picked, 'cached', true, 'lots', c.lots, 'default_lots', c.default_lots, 'model_version', c.model_version); end if;
  r := public.fn_sf_ai_design(p_fid, coalesce(p_opt, '{}'::jsonb), 'model', 'app');
  if r->'ai' is null then return jsonb_build_object('picked', 'none', 'why', coalesce(r->>'reason', r->>'status')); end if;
  insert into training.sf_ai_cache (ogc_fid, opt_key, plan, picked, model_version, realism_model, lots, default_lots)
  values (p_fid, k, case when (r->'ai'->>'is_ai_pick')::boolean then r else '{}'::jsonb end,
          case when (r->'ai'->>'is_ai_pick')::boolean then 'model' else 'engine' end, r->'ai'->>'model_version',
          (select value->>'realism_model' from training.ai_config where key = 'sf_ai_default'), (r->>'lots')::int,
          (select (x->>'lots')::int from jsonb_array_elements(r->'ai'->'candidates') x where x->>'src' = 'engine default'))
  on conflict (ogc_fid, opt_key) do update set plan = excluded.plan, picked = excluded.picked, model_version = excluded.model_version,
     realism_model = excluded.realism_model, lots = excluded.lots, default_lots = excluded.default_lots, made_at = now();
  return jsonb_build_object('picked', case when (r->'ai'->>'is_ai_pick')::boolean then 'model' else 'engine' end, 'cached', false,
    'lots', (r->>'lots')::int, 'model_version', r->'ai'->>'model_version', 'candidates', r->'ai'->'candidates');
exception when query_canceled then raise; when others then
  return jsonb_build_object('picked', 'error', 'why', left(sqlerrm, 160));
end $function$
;

CREATE OR REPLACE FUNCTION public.fn_sf_v1_plan(p_ogc_fid integer, p_opt jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
AS $function$
declare r jsonb; cfg jsonb; t jsonb; pt text; t0 timestamptz := clock_timestamp(); qf text[] := array['open.unassigned','cost.street_ft_per_lot','yield.vs_arithmetic','access.private_drive_length'];
  cands jsonb := '[]'::jsonb; best jsonb; ml int; tried jsonb := '[]'::jsonb;
begin
  r := public.fn_sf_v1_plan_unfinished(p_ogc_fid, p_opt);
  select value into cfg from training.ai_config where key = 'sf_ai_default';
  if r->>'status' = 'done' and not (coalesce(p_opt, '{}'::jsonb) ? 'pattern') and coalesce(p_opt->>'compete', nullif(current_setting('sf.compete', true), ''), case when coalesce((cfg->>'compete_live')::boolean, false) then 'true' else 'false' end) = 'true'
     and not coalesce((p_opt->>'no_new_street')::boolean, false) and not coalesce((p_opt->>'_raw')::boolean, false) and not (p_opt ? '_reshaped') and not (p_opt ? '_lane_cap_try') and not (r->'fails' ? 'access.landlocked') then
    cands := jsonb_build_array(r || jsonb_build_object('_src', 'default'));
    for pt in select jsonb_array_elements_text(cfg->'patterns') loop
      exit when extract(epoch from clock_timestamp() - t0) * 1000 > coalesce((cfg->>'budget_ms')::float8, 30000);
      begin t := public.fn_sf_v1_plan_unfinished(p_ogc_fid, coalesce(p_opt, '{}'::jsonb) || jsonb_build_object('pattern', pt));
      exception when query_canceled then raise; when others then t := null; end;
      if t is not null and t->>'status' = 'done' then cands := cands || jsonb_build_array(t || jsonb_build_object('_src', pt)); end if;
    end loop;
    with cc as (select x, coalesce((x->>'lots')::int, 0) lots,
                 (select count(*) from jsonb_array_elements_text(case when jsonb_typeof(x->'fails') = 'array' then x->'fails' else '[]'::jsonb end) f where f <> all(qf)) cf
               from jsonb_array_elements(cands) x)
    select max(lots) filter (where cf = 0) into ml from cc;
    if ml is not null and ml > 0 then
      with cc as (select x, coalesce((x->>'lots')::int, 0) lots,
                   (select count(*) from jsonb_array_elements_text(case when jsonb_typeof(x->'fails') = 'array' then x->'fails' else '[]'::jsonb end) f where f <> all(qf)) cf
                 from jsonb_array_elements(cands) x),
           s as (select x, lots, cf, training.fn_sf_realism_of(p_ogc_fid, x, coalesce(cfg->>'realism_model', 'realism_sf_v1')) rs from cc)
      select (select x || jsonb_build_object('_realism', rs - 'features') from s where cf = 0 and lots >= ceil(coalesce((cfg->>'units_within')::float8, 0.98) * ml)
                order by (rs->>'pass')::boolean desc nulls last, (rs->>'score')::float8 desc nulls last, lots desc, (x->>'_src' = 'default') desc limit 1),
             (select jsonb_agg(jsonb_build_object('grammar', x->>'_src', 'pattern', x->>'pattern', 'lots', lots, 'code_fails', cf, 'realism', rs->'score')) from s)
        into best, tried;
      if best is not null then
        r := (best - '_src' - '_realism') || jsonb_build_object('scorer', jsonb_build_object('rule', 'code gates, then most lots, then the realism critic among plans within ' || (cfg->>'units_within') || ' of the most lots',
               'chose', best->>'_src', 'realism', best->'_realism', 'candidates', tried));
        if best->>'_src' <> 'default' then
          r := r || jsonb_build_object('notes', coalesce(r->'notes', '[]'::jsonb) || to_jsonb(format('grammar competition: %s (%s lots) chosen over the default path (%s lots)', best->>'pattern', best->>'lots',
                     (select x->>'lots' from jsonb_array_elements(cands) x where x->>'_src' = 'default'))));
        end if;
      end if;
    end if;
  end if;
  if coalesce(p_opt->>'rear_line', nullif(current_setting('sf.rear_line', true), ''), case when (select value from training.layout_check_params where key = 'rear_line_live') = 1 then 'true' else 'false' end) = 'true'
     and not coalesce((p_opt->>'_raw')::boolean, false) then
    r := public.fn_sf_v1_rear_line(p_ogc_fid, r);
  end if;
  if public.fn_sf_finish_live() and coalesce(p_opt->>'finish', 'true') <> 'false' then
    begin r := public.fn_sf_v1_finish(p_ogc_fid, r);
    exception when query_canceled then raise; when others then r := r || jsonb_build_object('notes', coalesce(r->'notes', '[]'::jsonb) || to_jsonb('finishing pass skipped: ' || left(sqlerrm, 120))); end;
  end if;
  return r;
end $function$
;

CREATE OR REPLACE FUNCTION public.fn_sf_v1_plan_app(p_ogc_fid integer, p_opt jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare r jsonb; ask text := p_opt->>'grading';
begin
  select c.plan into r from training.sf_ai_cache c
   where c.ogc_fid = p_ogc_fid and c.opt_key = training.fn_sf_ai_opt_key(p_opt) and c.picked = 'model' and c.made_at > now() - interval '7 days'
     and coalesce((select (value->>'live')::boolean from training.ai_config where key = 'sf_ai_design'), false)
     and not (coalesce(p_opt, '{}'::jsonb) ? 'pattern');
  if r is null or r = '{}'::jsonb then
    r := public.fn_sf_v1_plan(p_ogc_fid, coalesce(p_opt, '{}'::jsonb));
  end if;
  -- one lot with no pad drawn: the single-house generator draws the house, driveway and grading (owner 2026-12-04)
  if r->>'status' = 'done' and coalesce((r->>'lots')::int, 0) = 1 and nullif(r->>'pads_wkt', '') is null
     and coalesce((public.fn_sf_seed_params()->>'one_lot_draws_house')::boolean, false) then
    declare s jsonb; begin
      s := public.fn_generate_sf_seed(p_ogc_fid);
      if nullif(s->>'pads_wkt', '') is not null then
        r := r || jsonb_build_object('pads_wkt', s->>'pads_wkt', 'drives_wkt', s->>'drives_wkt', 'houses_placed', 1,
          'houses', jsonb_build_array(jsonb_build_object('plan', 'sized to neighbouring homes', 'design_id', null, 'floors', s#>'{buildings,0,stories}',
             'footprint_sf', s#>'{buildings,0,footprint_sqft}', 'w_ft', s#>'{buildings,0,w_ft}', 'd_ft', s#>'{buildings,0,d_ft}', 'garage', true,
             'source', 'sf_seed_v2: ' || (s->>'plan_basis'))),
          'single_home', jsonb_build_object('house_basis', s->'house_basis', 'metrics', s->'metrics', 'flags', s->'flags'),
          'notes', coalesce(r->'notes', '[]'::jsonb) - 'no pad, driveway or holds are drawn on this answer: the site reader stops at the access'
                   || jsonb_build_array('one house drawn: ' || (s->>'plan_basis')) || coalesce(s->'notes', '[]'::jsonb));
        if s->'grading'->>'status' = 'graded' then r := r || jsonb_build_object('grading', s->'grading'); return r; end if;
      end if;
    exception when query_canceled then raise; when others then
      r := r || jsonb_build_object('notes', coalesce(r->'notes', '[]'::jsonb) || jsonb_build_array('single-house drawing failed: ' || left(sqlerrm, 160)));
    end;
  end if;
  if coalesce(ask, 'true') <> 'false' and r->>'status' = 'done' then
    if ask = 'true' then
      r := r || jsonb_build_object('grading', public.fn_sf_v1_grading(p_ogc_fid, r));
    else
      r := r || jsonb_build_object('grading', public.fn_sf_v1_grading(p_ogc_fid, r, '{"grading_fetch_tiles":"false"}'::jsonb) || jsonb_build_object('tiles', public.fn_terrain_request(p_ogc_fid, 'plan drawn')));
    end if;
  end if;
  return r;
exception when query_canceled then raise;
when others then
  -- the contract is status 'error' with a reason, never a raise (cohort handoff 2026-11-10 §2.1)
  return jsonb_build_object('ogc_fid', p_ogc_fid, 'status', 'error', 'lots', 0, 'reason', 'engine error: ' || sqlerrm, 'sqlstate', sqlstate);
end $function$
;

CREATE OR REPLACE FUNCTION public.fn_sf_v1_rear_line(p_fid integer, p_plan jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare rw geometry; D float8; W float8; amin float8; fac float8; omin float8; kinds jsonb; outl geometry[] := '{}'; areas jsonb := '[]'; opn geometry; g geometry; core geometry; ex geometry; n_cut int := 0; i int := 0; k text;
begin
  if p_plan->>'status' is distinct from 'done' or nullif(p_plan->>'row_wkt', '') is null or p_plan->>'lots_wkt' is null then return p_plan; end if;
  select value into fac from training.layout_check_params where key = 'rear_depth_factor';
  select value into omin from training.layout_check_params where key = 'rear_open_min_sf';
  D := (p_plan->>'lot_d_ft')::float8; W := (p_plan->>'lot_w_ft')::float8; amin := coalesce((p_plan->>'min_lot_sf')::float8, 0);
  if D is null or W is null then return p_plan; end if;
  if (select value from training.layout_check_params where key = 'rear_rebuild') = 1 then p_plan := public.fn_sf_v1_rear_rebuild(p_plan); end if;
  rw := st_makevalid(st_geomfromtext(p_plan->>'row_wkt', 2274)); kinds := coalesce(p_plan->'lot_kinds', '[]'::jsonb);
  opn := st_setsrid('POLYGON EMPTY'::geometry, 2274);
  for g in select st_makevalid(d.geom) from st_dump(st_multi(st_geomfromtext(p_plan->>'lots_wkt', 2274))) d order by d.path[1] loop
    i := i + 1; k := kinds->>(i - 1);
    if coalesce(k, '') <> 'pie' and st_length(st_intersection(st_boundary(g), st_buffer(rw, 1))) >= 0.5 * W then
      core := st_intersection(g, st_buffer(rw, fac * D, 'join=mitre'));
      if st_geometrytype(core) = 'ST_MultiPolygon' then select d.geom into core from st_dump(core) d order by st_area(d.geom) desc limit 1; end if;
      ex := st_difference(g, core);
      if core is not null and st_geometrytype(core) = 'ST_Polygon' and st_area(core) >= amin and st_area(ex) >= omin then
        g := core; opn := st_union(opn, ex); n_cut := n_cut + 1;
      end if;
    end if;
    outl := outl || g; areas := areas || to_jsonb(round(st_area(g)));
  end loop;
  if n_cut = 0 then return p_plan; end if; -- p_plan already carries the rebuild
  return p_plan || jsonb_build_object(
    'lots_wkt', st_astext(st_collect(outl)), 'lot_areas_sf', areas, 'lot_buildable_sf', areas,
    'open_wkt', st_astext(st_union(coalesce(st_geomfromtext(nullif(p_plan->>'open_wkt', ''), 2274), st_setsrid('POLYGON EMPTY'::geometry, 2274)), opn)),
    'open_pieces', coalesce(p_plan->'open_pieces', '[]'::jsonb) || jsonb_build_array(jsonb_build_object('kind', 'common open space behind the lots (HOA)', 'acres', round((st_area(opn) / 43560)::numeric, 2))),
    'rear_line', jsonb_build_object('lots_cut', n_cut, 'open_ac', round((st_area(opn) / 43560)::numeric, 2), 'depth_ft', round(fac * D),
       'source', 'owner rule 2026-12-07: common rear line; depth = rear_depth_factor x lot depth (plat median depth p90/med)'),
    'notes', coalesce(p_plan->'notes', '[]'::jsonb) || to_jsonb(format('%s lot(s) cut back to a common rear line %s ft from the street; %s ac behind them is common open space', n_cut, round(fac * D), round((st_area(opn) / 43560)::numeric, 2))));
exception when others then
  return p_plan || jsonb_build_object('notes', coalesce(p_plan->'notes', '[]'::jsonb) || to_jsonb('rear-line pass skipped: ' || left(sqlerrm, 120)));
end $function$
;

CREATE OR REPLACE FUNCTION public.fn_sf_v1_rear_rebuild(p_plan jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare rw geometry; W float8; amin float8; stp float8; lots geometry[]; fr geometry[]; n int; i int; blk record; ids int[]; pts geometry; vor geometry; reg geometry; ok boolean; newg geometry[]; n_blk int := 0; n_lot int := 0;
begin
  if p_plan->>'status' is distinct from 'done' or nullif(p_plan->>'row_wkt', '') is null or p_plan->>'lots_wkt' is null then return p_plan; end if;
  W := (p_plan->>'lot_w_ft')::float8; amin := coalesce((p_plan->>'min_lot_sf')::float8, 0);
  select value into stp from training.layout_check_params where key = 'rear_pt_step_ft';
  rw := st_buffer(st_makevalid(st_geomfromtext(p_plan->>'row_wkt', 2274)), 1);
  select array_agg(st_makevalid(d.geom) order by d.path[1]) into lots from st_dump(st_multi(st_geomfromtext(p_plan->>'lots_wkt', 2274))) d;
  n := coalesce(array_length(lots, 1), 0); if n < 2 then return p_plan; end if;
  fr := array_fill(null::geometry, array[n]);
  for i in 1..n loop
    if st_length(st_intersection(st_boundary(lots[i]), rw)) >= 0.5 * W then fr[i] := st_intersection(st_boundary(lots[i]), rw); end if;
  end loop;
  -- blocks: clusters of touching street lots
  for blk in select array_agg(gs) ids from (select gs, st_clusterdbscan(lots[gs], 0.5, 1) over () cid from generate_series(1, n) gs where fr[gs] is not null) c group by cid loop
    ids := blk.ids; continue when array_length(ids, 1) < 2;
    select st_collect(st_setsrid(st_makepoint(st_x(d.geom), st_y(d.geom), q), 2274)) into pts
      from unnest(ids) q, lateral st_dumppoints(st_segmentize(st_force2d(fr[q]), stp)) d;
    vor := st_voronoipolygons(st_force2d(pts), 0, st_expand(st_envelope(st_union(array(select lots[q] from unnest(ids) q))), 50));
    newg := lots; ok := true;
    for i in select unnest(ids) loop
      select st_union(v.geom) into reg from st_dump(vor) v
        where exists (select 1 from st_dumppoints(pts) p where st_z(p.geom) = i and st_intersects(v.geom, st_force2d(p.geom)));
      reg := st_intersection(st_buffer(reg, 0), st_union(array(select lots[q] from unnest(ids) q)));
      if st_geometrytype(reg) = 'ST_MultiPolygon' then select d.geom into reg from st_dump(reg) d order by st_area(d.geom) desc limit 1; end if;
      if reg is null or st_geometrytype(reg) <> 'ST_Polygon' or st_area(reg) < amin then ok := false; exit; end if;
      newg[i] := st_simplifypreservetopology(reg, 0.5);
    end loop;
    if ok then lots := newg; n_blk := n_blk + 1; n_lot := n_lot + array_length(ids, 1); end if;
  end loop;
  if n_blk = 0 then return p_plan; end if;
  return p_plan || jsonb_build_object('lots_wkt', st_astext(st_collect(lots)),
    'lot_areas_sf', (select jsonb_agg(round(st_area(g)) order by o) from unnest(lots) with ordinality u(g, o)),
    'lot_buildable_sf', (select jsonb_agg(round(st_area(g)) order by o) from unnest(lots) with ordinality u(g, o)),
    'rear_rebuild', jsonb_build_object('blocks', n_blk, 'lots', n_lot, 'source', 'owner rule 2026-12-07: land to the nearest frontage; rear lines midway between streets'));
exception when others then
  return p_plan || jsonb_build_object('notes', coalesce(p_plan->'notes', '[]'::jsonb) || to_jsonb('rear-line rebuild skipped: ' || left(sqlerrm, 120)));
end $function$
;

CREATE OR REPLACE FUNCTION training.fn_layout_export_v5(p_from integer, p_to integer)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  with base as (
    select r.source_key, r.boundary_2274 g, st_centroid(r.boundary_2274) c, row_number() over (order by r.source_key) rn
    from training.layout_record r join training.plat_metrics m on m.plat_key = r.source_key
    where r.source = 'recorded_plat' and r.usable and exists (select 1 from training.plat_street s where s.source_key = r.source_key)),
  picked as (select source_key, g, c, rn, row_number() over (order by rn) rn0 from base where rn between p_from and p_to),
  lines as (select t.l, t.rn0 from unnest(string_to_array(training.fn_layout_export_v4(p_from, p_to), E'\n')) with ordinality t(l, rn0))
  select string_agg(lines.l || '|' || coalesce((
      select string_agg((select string_agg(round(st_x(d.geom) - st_x(picked.c))::text || ' ' || round(st_y(d.geom) - st_y(picked.c))::text, ',' order by d.path)
                         from st_dumppoints(st_exteriorring(st_simplifypreservetopology(q.geom, 5))) d), ';')
      from st_dump(training.fn_site_holds(picked.g)) q where st_area(q.geom) >= 2000), ''), E'\n' order by picked.rn)
  from picked join lines using (rn0)
$function$
;

CREATE OR REPLACE FUNCTION training.fn_learning_cycle_start(p_candidate text, p_minutes numeric DEFAULT 20, p_cfg_extra jsonb DEFAULT '{}'::jsonb)
 RETURNS bigint
 LANGUAGE plpgsql
AS $function$
declare inc text; cfg jsonb; id bigint;
begin
  inc := (select run_id from training.ml_model_version where promoted_at is not null order by promoted_at desc limit 1);
  cfg := (select m.cfg from training.ml_model_version m where m.run_id = inc) || p_cfg_extra;
  insert into training.learning_cycle (kind, candidate, incumbent, dataset, cfg, minutes)
  values ('sf_layout_model', p_candidate, inc, 'layouts-' || to_char(now(), 'YYYYMMDD-HH24MI'), cfg, p_minutes) returning learning_cycle.id into id;
  return id;
end $function$
;

CREATE OR REPLACE FUNCTION training.fn_learning_cycle_step(p_id bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
AS $function$
declare c training.learning_cycle%rowtype; r jsonb; st jsonb; inc_res jsonb; cand_ho float8; inc_ho float8; ct int; cand_lots int; inc_lots int; fewer int; dec jsonb;
begin
  select * into c from training.learning_cycle where id = p_id for update;
  if c.kind <> 'sf_layout_model' then return jsonb_build_object('error', 'only sf_layout_model cycles are automated'); end if;
  if c.state = 'push' then
    r := training.fn_ml_push_data_v5(c.dataset);
    update training.learning_cycle set state = case when r ? 'failed_chunk' then 'push' else 'train' end, log = log || jsonb_build_array(jsonb_build_object('push', r)), updated_at = now() where id = p_id;
  elsif c.state = 'train' then
    r := training.fn_ml_train_start(c.candidate, c.dataset, c.minutes, c.cfg);
    update training.learning_cycle set state = case when r->>'http' = '200' then 'training' else 'train' end, log = log || jsonb_build_array(jsonb_build_object('train', r)), updated_at = now() where id = p_id;
  elsif c.state = 'training' then
    st := training.fn_ml_status(c.candidate);
    if st->>'status' = 'done' then
      update training.ml_model_version set status = 'done', results = st->'results', finished_at = now() where run_id = c.candidate;
      update training.learning_cycle set state = 'cohort', log = log || jsonb_build_array(jsonb_build_object('trained', st->'results'->'best_val_loss')), updated_at = now() where id = p_id;
    elsif st->>'status' in ('failed', 'error') then
      update training.learning_cycle set state = 'failed', log = log || jsonb_build_array(jsonb_build_object('status', st)), updated_at = now() where id = p_id;
    end if;
  elsif c.state = 'cohort' then
    -- candidate and incumbent on the same cohort parcels with the same number of tries; a few parcels per call
    ct := training.fn_sf_ai_cohort_batch('cycle_' || p_id || '_cand', 'model', 3, jsonb_build_object('model_run_id', c.candidate))
        + training.fn_sf_ai_cohort_batch('cycle_' || p_id || '_inc', 'model', 3, jsonb_build_object('model_run_id', c.incumbent));
    if ct = 0 then update training.learning_cycle set state = 'gate', updated_at = now() where id = p_id; end if;
  elsif c.state = 'gate' then
    select results into inc_res from training.ml_model_version where run_id = c.incumbent;
    cand_ho := (select (results->'holdout'->>'model_streets_either_best_of_4')::float8 from training.ml_model_version where run_id = c.candidate);
    inc_ho := (inc_res->'holdout'->>'model_streets_either_best_of_4')::float8;
    select sum(case when a.pick_clean then a.pick_lots else 0 end), sum(case when b.pick_clean then b.pick_lots else 0 end), count(*) filter (where coalesce(a.pick_lots, 0) < coalesce(b.pick_lots, 0))
      into cand_lots, inc_lots, fewer
    from training.sf_ai_run a join training.sf_ai_run b using (ogc_fid)
    where a.run_tag = 'cycle_' || p_id || '_cand' and b.run_tag = 'cycle_' || p_id || '_inc' and a.pick_lots is not null and b.pick_lots is not null;
    dec := training.fn_model_promote('sf_layout_model', c.candidate, c.incumbent, 'cohort code-clean lots (equal tries), held-out share must not drop',
      cand_lots, inc_lots, null, jsonb_build_object('holdout_candidate', cand_ho, 'holdout_incumbent', inc_ho, 'parcels_fewer', fewer, 'cycle', p_id),
      coalesce(cand_ho, 0) >= coalesce(inc_ho, 0));
    if (dec->>'promoted')::boolean then
      r := training.fn_ml_call('/promote', 'promote', jsonb_build_object('run_id', c.candidate));
      if r->>'http' = '200' then update training.ml_model_version set promoted_at = now(), note = coalesce(note, '') || ' Promoted by learning cycle ' || p_id where run_id = c.candidate; end if;
      dec := dec || jsonb_build_object('service', r);
    end if;
    update training.learning_cycle set state = 'done', decision = dec, updated_at = now() where id = p_id;
  end if;
  select * into c from training.learning_cycle where id = p_id;
  return jsonb_build_object('id', c.id, 'state', c.state, 'decision', c.decision);
end $function$
;

CREATE OR REPLACE FUNCTION training.fn_ml_push_data_v5(p_dataset text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
-- Sends the layout training data with engine labels, frontage context and held land (format 5) to the model service under one dataset name.
declare n integer := (select (value#>>'{}')::int from training.ai_config where key = 'ml_push_chunk_plats'); i integer := 0; txt text; r jsonb; sent integer := 0; lines integer := 0;
begin
  loop
    txt := training.fn_layout_export_v5(i * n + 1, (i + 1) * n);
    exit when txt is null or txt = '';
    r := training.fn_ml_call('/ingest', 'ingest', jsonb_build_object('dataset', p_dataset, 'name', 'layouts_' || lpad(i::text, 3, '0'), 'text', txt));
    if (r->>'http') is distinct from '200' then return jsonb_build_object('dataset', p_dataset, 'sent', sent, 'failed_chunk', i, 'reply', r); end if;
    sent := sent + 1; lines := lines + coalesce((r->'body'->>'lines')::int, 0); i := i + 1;
  end loop;
  return jsonb_build_object('dataset', p_dataset, 'sent', sent, 'lines', lines);
end $function$
;

CREATE OR REPLACE FUNCTION training.fn_ml_site(p_fid integer, p_opt jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
-- A site as the model service takes it: outline, nearby mapped roads, the engine's reading of its access (frontage runs and street stubs), all in map feet,
-- with the lot module and minimum lot area the engine will hold the plan to.
declare g geometry; key text; o jsonb; base jsonb; rw double precision := (public.fn_sf_v1_params()->>'row_ft')::double precision; roads geometry; fr geometry; st geometry; sr jsonb;
begin
  if p_fid > 0 then select p.geom_2274 into g from public.parcels p where p.ogc_fid = p_fid;
  else select v.geom_2274, v.plat_key into g, key from training.virtual_parcel v where v.ogc_fid = p_fid; end if;
  if g is null then return null; end if;
  select q.geom into g from (select (st_dump(st_makevalid(st_setsrid(g, 2274)))).geom) q where geometrytype(q.geom) = 'POLYGON' order by st_area(q.geom) desc limit 1;
  o := case when p_fid < 0 then training.fn_ai_site_opts(p_fid) else '{}'::jsonb end || p_opt;
  if (o->>'lot_w_ft') is null or (o->>'lot_d_ft') is null or (o->>'min_lot_sf') is null then
    base := public.fn_sf_v1_plan_core(p_fid, o || '{"houses":"false","_raw":true}'::jsonb);
    o := jsonb_build_object('lot_w_ft', base->'lot_w_ft', 'lot_d_ft', base->'lot_d_ft', 'min_lot_sf', base->'min_lot_sf') || o;
  end if;
  if (o->>'lot_w_ft') is null or (o->>'lot_d_ft') is null then return null; end if;
  roads := training.fn_site_roads(g, rw);
  select f.frontage, f.stubs into fr, st from training.site_frontage f where f.source_key = key and f.error is null;
  if not found then
    begin
      sr := public.fn_th_v3_site(p_fid, coalesce(p_opt->>'flood', 'sfha'));
      fr := (select st_collect(x.gg) from (select (st_dump(st_geomfromtext(w, 2274))).geom gg from (values (sr->>'street_wkt'), (sr->>'extra_wkt')) v(w) where w is not null) x where st_length(x.gg) > 0);
      st := case when sr->>'stub_wkt' is not null then st_geomfromtext(sr->>'stub_wkt', 2274) end;
    exception when others then fr := null; st := null; end;
  end if;
  return jsonb_build_object('key', p_fid,
    'outline', (select jsonb_agg(jsonb_build_array(round(st_x(d.geom)::numeric, 1), round(st_y(d.geom)::numeric, 1)) order by d.path) from st_dumppoints(st_exteriorring(st_simplifypreservetopology(g, 2))) d),
    'w', (o->>'lot_w_ft')::numeric, 'd', (o->>'lot_d_ft')::numeric, 'min_sf', coalesce((o->>'min_lot_sf')::numeric, 0.95 * (o->>'lot_w_ft')::numeric * (o->>'lot_d_ft')::numeric), 'rw', rw,
    'roads', coalesce((select jsonb_agg((select jsonb_agg(jsonb_build_array(round(st_x(d.geom)::numeric, 1), round(st_y(d.geom)::numeric, 1)) order by d.path) from st_dumppoints(st_simplify(l.geom, 5)) d))
                       from st_dump(roads) l), '[]'::jsonb),
    'frontage', coalesce((select jsonb_agg((select jsonb_agg(jsonb_build_array(round(st_x(d.geom)::numeric, 1), round(st_y(d.geom)::numeric, 1)) order by d.path) from st_dumppoints(l.geom) d)) from st_dump(fr) l), '[]'::jsonb),
    'holds', coalesce((select jsonb_agg((select jsonb_agg(jsonb_build_array(round(st_x(d.geom)::numeric, 1), round(st_y(d.geom)::numeric, 1)) order by d.path) from st_dumppoints(st_exteriorring(st_simplifypreservetopology(q.geom, 5))) d)) from st_dump(training.fn_site_holds(g)) q where st_area(q.geom) >= 2000), '[]'::jsonb),
    'stubs', coalesce((select jsonb_agg((select jsonb_agg(jsonb_build_array(round(st_x(d.geom)::numeric, 1), round(st_y(d.geom)::numeric, 1)) order by d.path) from st_dumppoints(l.geom) d)) from st_dump(st) l), '[]'::jsonb));
end $function$
;

CREATE OR REPLACE FUNCTION training.fn_model_promote(p_kind text, p_candidate text, p_incumbent text, p_metric text, p_cand double precision, p_inc double precision, p_n integer, p_evidence jsonb DEFAULT '{}'::jsonb, p_hard_ok boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
AS $function$
declare g jsonb; mg float8; ok boolean; ptr text; cfgkey text; field text;
begin
  select value into g from training.ai_config where key = 'promotion_gate';
  mg := coalesce((g->'min_gain'->>p_kind)::float8, 0);
  ok := p_hard_ok and p_cand is not null and (p_inc is null or p_cand >= p_inc + mg) and (p_inc is null or p_cand > p_inc);
  insert into training.model_promotion (kind, candidate, incumbent, metric, candidate_value, incumbent_value, n, min_gain, promoted, evidence)
  values (p_kind, p_candidate, p_incumbent, p_metric, p_cand, p_inc, p_n, mg, ok, p_evidence);
  ptr := g->'pointers'->>p_kind;
  if ok and ptr is not null then
    cfgkey := split_part(ptr, '.', 1); field := split_part(ptr, '.', 2);
    update training.ai_config set value = jsonb_set(value, array[field], to_jsonb(p_candidate)) where key = cfgkey;
  end if;
  return jsonb_build_object('kind', p_kind, 'candidate', p_candidate, 'incumbent', p_incumbent, 'promoted', ok, 'metric', p_metric, 'candidate_value', p_cand, 'incumbent_value', p_inc, 'min_gain', mg);
end $function$
;

CREATE OR REPLACE FUNCTION training.fn_sf_ai_cohort_batch(p_tag text, p_arm text, p_n integer, p_extra jsonb DEFAULT '{}'::jsonb)
 RETURNS integer
 LANGUAGE plpgsql
AS $function$
declare k int := 0; c record;
begin
  for c in select ogc_fid from training.sf_v1_civil_cohort cc where cc.kind <> 'refuse'
             and not exists (select 1 from training.sf_ai_run r where r.run_tag = p_tag and r.arm = p_arm and r.ogc_fid = cc.ogc_fid)
             and (nullif(current_setting('lc.mod', true), '') is null or cc.ogc_fid % nullif(current_setting('lc.mod', true), '')::int = coalesce(nullif(current_setting('lc.part', true), ''), '0')::int)
             order by ogc_fid limit p_n loop
    begin perform public.fn_sf_ai_design(c.ogc_fid, coalesce((select opt from training.sf_v1_gate_opts g where g.ogc_fid = c.ogc_fid), '{}'::jsonb) || '{"finish":"false","houses":"false"}'::jsonb || p_extra, p_arm, p_tag);
    exception when query_canceled then raise; when others then
      insert into training.sf_ai_run (run_tag, ogc_fid, arm, pick_src) values (p_tag, c.ogc_fid, p_arm, 'error: ' || left(sqlerrm, 120));
    end;
    if not exists (select 1 from training.sf_ai_run r where r.run_tag = p_tag and r.arm = p_arm and r.ogc_fid = c.ogc_fid) then
      insert into training.sf_ai_run (run_tag, ogc_fid, arm, pick_src) values (p_tag, c.ogc_fid, p_arm, 'no plan');
    end if;
    k := k + 1;
  end loop;
  return k;
end $function$
;

CREATE OR REPLACE FUNCTION training.fn_sf_ai_opt_key(p_opt jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select md5((coalesce(p_opt, '{}'::jsonb) - 'grading' - 'finish' - 'houses' - 'tries' - 'model_run_id')::text)
$function$
;

CREATE OR REPLACE FUNCTION training.fn_sf_edge_features(p_site geometry, p_lots geometry, p_row geometry, p_open geometry DEFAULT NULL::geometry)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
AS $function$
declare r jsonb; srid int := st_srid(p_site); e geometry := st_setsrid('POLYGON EMPTY'::geometry, st_srid(p_site));
  rw geometry; op geometry; edge geometry;
begin
  if p_site is null or p_lots is null or st_isempty(p_lots) then return null; end if;
  rw := st_buffer(coalesce(p_row, e), 2); op := st_buffer(coalesce(p_open, e), 2);
  edge := st_buffer(st_boundary(st_makevalid(p_site)), 2);
  with l as (select d.path[1] i, st_makevalid(d.geom) g from st_dump(st_multi(p_lots)) d where st_area(d.geom) > 500),
  u as (select st_buffer(st_union(g), 0) ug from l),
  m as (select l.i, l.g, st_perimeter(l.g) per, st_boundary(l.g) b,
          st_buffer((select st_union(o.g) from l o where o.i <> l.i and st_dwithin(o.g, l.g, 2)), 2) nb from l),
  k as (select i, g, per,
          st_length(st_intersection(b, rw)) street_ft,
          st_length(st_intersection(st_difference(b, rw), coalesce(nb, e))) lot_ft,
          st_length(st_intersection(st_difference(st_difference(b, rw), coalesce(nb, e)), edge)) out_ft,
          st_length(st_intersection(st_difference(st_difference(st_difference(b, rw), coalesce(nb, e)), edge), op)) open_ft,
          coalesce(st_numgeometries(st_linemerge(st_intersection(b, rw))), 0) street_pieces,
          st_npoints(st_exteriorring(st_simplifypreservetopology(g, 2))) npts,
          st_orientedenvelope(g) env
        from m where st_geometrytype(g) = 'ST_Polygon'),
  w as (select *, greatest(per - street_ft - lot_ft - out_ft - open_ft, 0) exposed_ft,
          least(st_distance(st_pointn(st_exteriorring(env),1), st_pointn(st_exteriorring(env),2)), st_distance(st_pointn(st_exteriorring(env),2), st_pointn(st_exteriorring(env),3))) wd from k)
  select jsonb_build_object(
    'n_lots', count(*),
    'exposed_share_mean', round(avg(exposed_ft / nullif(per, 0))::numeric, 3),
    'lots_exposed_share', round(avg(case when exposed_ft > 0.15 * per then 1 else 0 end)::numeric, 3),
    'lot_touch_share_mean', round(avg(lot_ft / nullif(per, 0))::numeric, 3),
    'through_share', round(avg(case when street_pieces >= 2 and street_ft <= 1.6 * wd then 1 else 0 end)::numeric, 3),
    'quad_share', round(avg(case when npts <= 5 then 1 else 0 end)::numeric, 3),
    'npts_med', percentile_cont(0.5) within group (order by npts)) into r from w;
  return r;
end $function$
;

CREATE OR REPLACE FUNCTION training.fn_sf_realism_of(p_fid integer, p_plan jsonb, p_model text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'training'
AS $function$
declare g geometry; f jsonb; L geometry; R geometry; O geometry; m text;
begin
  m := coalesce(p_model, (select value->>'realism_model' from training.ai_config where key = 'sf_ai_default'), 'realism_sf_v1');
  if p_plan->>'lots_wkt' is null or coalesce((p_plan->>'lots')::int, 0) < 4 then
    return jsonb_build_object('model', m, 'skipped', 'fewer than 4 lots: the critic was trained on plats of 4 or more');
  end if;
  select st_makevalid(geom_2274) into g from public.parcels where ogc_fid = p_fid;
  if g is null then select geom_2274 into g from training.virtual_parcel where ogc_fid = p_fid limit 1; end if;
  L := st_geomfromtext(p_plan->>'lots_wkt', 2274); R := st_geomfromtext(nullif(p_plan->>'row_wkt', ''), 2274); O := st_geomfromtext(nullif(p_plan->>'open_wkt', ''), 2274);
  f := training.fn_sf_shape_features(g, L, R) || coalesce(training.fn_sf_edge_features(g, L, R, O) - 'n_lots', '{}'::jsonb);
  return training.fn_realism_score(f, m) || jsonb_build_object('features', f);
exception when others then
  return jsonb_build_object('model', m, 'error', left(sqlerrm, 150));
end $function$
;

CREATE OR REPLACE FUNCTION training.fn_site_holds(p_site geometry)
 RETURNS geometry
 LANGUAGE sql
 STABLE
AS $function$
  select st_multi(st_collectionextract(st_makevalid(st_intersection(st_union(h.g), p_site)), 3)) from (
    select st_makevalid(f.geom_2274) g from public.hazard_flood_2274 f where f.sfha and st_intersects(f.geom_2274, p_site)
    union all select st_makevalid(w.geom_2274) from public.hazard_wetland_2274 w where st_intersects(w.geom_2274, p_site)) h
  having count(*) > 0
$function$
;
