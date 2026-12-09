-- Engine snapshot 2026-12-09: accessible-entry check and rule, measured and NOT enabled. Active only under guc mf.entry_rule
-- (rule + units-first grades candidates) or mf.entry_check (report only), or training.ai_config mf_entry_grading.as_rule.

CREATE OR REPLACE FUNCTION public.fn_mf_design_checks(p_fid integer, p_plan jsonb, p_cap integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare t jsonb := (select value from training.ai_config where key = 'mf_design_check_thresholds');
  parcel geometry; A numeric; sts geometry; fr jsonb; B geometry; pave geometry; park geometry; green geometry; net geometry;
  res jsonb := '{}'::jsonb; front numeric; units numeric; cap numeric; d numeric; tot numeric := 0; faced numeric := 0;
  core geometry; U geometry; empty geometry; big numeric; far geometry; sh numeric; pa numeric := 0; fa numeric := 0;
  st int; rq int; m jsonb; worst numeric; acc geometry; p geometry; ln geometry; n int; i int; mm text[];
begin
  select (select dd.geom from st_dump(geom_2274) dd order by st_area(dd.geom) desc limit 1) into parcel from parcels where ogc_fid = p_fid;
  if parcel is null then return jsonb_build_object('error','no parcel'); end if;
  A := st_area(parcel);
  if p_plan is null or p_plan ? 'error' or jsonb_array_length(coalesce(p_plan->'buildings','[]'::jsonb)) = 0 then
    return jsonb_build_object('checks', jsonb_build_object('plan_produced', jsonb_build_object('ok', false, 'val', coalesce(p_plan->>'error','no buildings'))),
                              'fails', jsonb_build_array('plan_produced'), 'n_fail', 1);
  end if;
  res := res || jsonb_build_object('plan_produced', jsonb_build_object('ok', true, 'val', 'ok'));
  fr := fn_parcel_frontage(p_fid);
  if jsonb_typeof(fr->'streets_geom_2274') = 'object' then sts := st_setsrid(st_geomfromgeojson((fr->'streets_geom_2274')::text), 2274); end if;
  B := fn_plan_layer_2274(p_plan->'buildings'); pave := fn_plan_layer_2274(p_plan->'drives'); park := fn_plan_layer_2274(p_plan#>'{parking,bays}');
  green := st_unaryunion(st_collect(array_remove(array[fn_plan_layer_2274(p_plan->'greens'), fn_plan_layer_2274(p_plan->'amenity')], null)));
  net := st_unaryunion(st_collect(array_remove(array[pave, park], null)));
  m := coalesce(p_plan->'metrics','{}'::jsonb);
  front := coalesce(nullif(p_plan#>>'{rules,front_setback_ft}','')::numeric, (t->>'default_front_setback_ft')::numeric);
  -- 1 units against the by-right maximum
  units := coalesce(nullif(m->>'units_est','')::numeric, nullif(m->>'units','')::numeric);
  cap := coalesce(p_cap, (select greatest(nullif(mb->>'units_at_max','')::numeric, nullif(mb#>>'{program_frontier,units_max_option,units}','')::numeric) from (select fn_max_buildout(p_fid) mb) x));
  res := res || jsonb_build_object('units_vs_by_right', case when cap > 0 and units is not null
           then jsonb_build_object('ok', units / cap >= (t->>'units_share')::numeric, 'val', format('%s of %s', units, cap))
           else jsonb_build_object('ok', null, 'val', 'no by-right figure') end);
  -- 2 drive reaches a street (parking counts for apartments)
  if sts is null then res := res || jsonb_build_object('drive_reaches_street', jsonb_build_object('ok', null, 'val', 'no street edge on record'));
  elsif net is null then res := res || jsonb_build_object('drive_reaches_street', jsonb_build_object('ok', false, 'val', 'no drives drawn'));
  else d := st_distance(net, sts); res := res || jsonb_build_object('drive_reaches_street', jsonb_build_object('ok', d <= (t->>'street_touch_ft')::numeric, 'val', round(d)||' ft')); end if;
  -- 3 buildings face the streets
  if sts is not null and B is not null then
    -- a stand-alone amenity building (clubhouse, leasing office) faces the street like any other building
    far := coalesce(st_union(B, fn_plan_layer_2274((select jsonb_agg(x) from jsonb_array_elements(case when jsonb_typeof(p_plan->'amenity') = 'array' then p_plan->'amenity' else '[]'::jsonb end) x where x->>'kind' = 'amenity_building'))), B);
    for ln in select (st_dump(st_linemerge(st_collectionextract(sts,2)))).geom loop
      n := greatest(2, floor(st_length(ln) / 10)::int);
      for i in 0..n-1 loop
        p := st_lineinterpolatepoint(ln, (i + 0.5) / n); tot := tot + st_length(ln) / n;
        if st_distance(far, p) <= front + (t->>'front_zone_ft')::numeric then faced := faced + st_length(ln) / n; end if;
      end loop;
    end loop;
    sh := case when tot > 0 then faced / tot else 0 end;
    res := res || jsonb_build_object('buildings_face_streets', jsonb_build_object('ok', sh >= (t->>'street_wall_share')::numeric, 'val', round(100*sh)||'% of '||round(tot)||' ft'));
  else res := res || jsonb_build_object('buildings_face_streets', jsonb_build_object('ok', null, 'val', 'n/a')); end if;
  -- 4 parking not between the street and the buildings
  if park is not null and B is not null and sts is not null then
    for p in select (st_dump(park)).geom loop
      pa := pa + st_area(p);
      if st_distance(st_pointonsurface(p), sts) < (select st_distance(b.geom, sts) from st_dump(B) b order by st_distance(b.geom, st_pointonsurface(p)) limit 1)
         and st_distance(st_pointonsurface(p), sts) <= front + (t->>'front_zone_ft')::numeric then fa := fa + st_area(p); end if;
    end loop;
    sh := case when pa > 0 then fa / pa else 0 end;
    res := res || jsonb_build_object('parking_not_in_front', jsonb_build_object('ok', sh <= (t->>'parking_front_share')::numeric, 'val', round(100*sh)||'% of parking in front'));
  else res := res || jsonb_build_object('parking_not_in_front', jsonb_build_object('ok', null, 'val', 'n/a')); end if;
  -- 5 unexplained empty land
  core := st_unaryunion(st_collect(array_remove(array[B, park], null)));
  if core is not null then
    U := st_buffer(core, (t->>'clear_ft')::numeric);
    if green is not null then
      U := st_union(U, st_buffer(coalesce((select st_unaryunion(st_collect(g.geom)) from st_dump(green) g where st_distance(g.geom, B) <= (t->>'green_link_ft')::numeric), ST_SetSRID('GEOMETRYCOLLECTION EMPTY'::geometry, 2274)), (t->>'clear_ft')::numeric));
    end if;
    if sts is not null then U := st_union(U, st_buffer(sts, front)); end if;
    empty := st_difference(st_buffer(parcel, -5), U);
    select coalesce(max(st_area(e.geom)), 0) into big from st_dump(empty) e;
    res := res || jsonb_build_object('no_empty_land', jsonb_build_object('ok', not (big > (t->>'empty_share')::numeric * A and big > (t->>'empty_min_sf')::numeric),
             'val', format('largest %s%% of site (%s ac)', round(100*big/A), round(big/43560, 1))));
  else res := res || jsonb_build_object('no_empty_land', jsonb_build_object('ok', null, 'val', 'n/a')); end if;
  -- 5b pavement that serves nothing
  if pave is not null and core is not null then
    far := st_difference(pave, st_buffer(core, (t->>'orphan_ft')::numeric));
    if sts is not null then far := st_difference(far, st_buffer(sts, (t->>'orphan_ft')::numeric)); end if;
    sh := case when st_area(pave) > 0 then st_area(far) / st_area(pave) else 0 end;
    res := res || jsonb_build_object('no_orphan_pavement', jsonb_build_object('ok', sh <= (t->>'orphan_share')::numeric, 'val', round(100*sh)||'% of pavement serves nothing'));
  else res := res || jsonb_build_object('no_orphan_pavement', jsonb_build_object('ok', null, 'val', 'n/a')); end if;
  -- 6 parking quantity (the drawn count in the plan basis wins when metrics disagree)
  mm := regexp_match(coalesce(p_plan->>'plan_basis',''), '(\d+)/(\d+) stalls');
  st := coalesce(mm[1]::int, nullif(m->>'stalls','')::int, nullif(p_plan#>>'{parking,stalls}','')::int); rq := nullif(m->>'stalls_required','')::int;
  res := res || jsonb_build_object('parking_meets_need', case when st is not null and rq > 0 then jsonb_build_object('ok', st >= rq, 'val', st||' of '||rq) else jsonb_build_object('ok', null, 'val', 'n/a') end);
  -- 7 programmed green
  if A >= (t->>'green_min_ac')::numeric * 43560 then
    res := res || jsonb_build_object('usable_green', jsonb_build_object('ok', coalesce(st_area(green),0) >= (t->>'green_share')::numeric * A, 'val', round((100*coalesce(st_area(green),0)/A)::numeric, 1)||'% of site'));
  else res := res || jsonb_build_object('usable_green', jsonb_build_object('ok', null, 'val', 'n/a')); end if;
  -- 8 front setback
  if B is not null and sts is not null then
    d := (select min(st_distance(b.geom, sts)) from st_dump(B) b);
    res := res || jsonb_build_object('front_setback', jsonb_build_object('ok', d >= front - 1, 'val', format('%s ft (need %s)', round(d), round(front))));
  else res := res || jsonb_build_object('front_setback', jsonb_build_object('ok', null, 'val', 'n/a')); end if;
  -- 9 fire reach
  acc := st_unaryunion(st_collect(array_remove(array[net, sts], null)));
  if B is not null and acc is not null then
    select max(st_distance((dp).geom, acc)) into worst from (select st_dumppoints(st_exteriorring(b.geom)) dp from st_dump(B) b) q;
    res := res || jsonb_build_object('fire_reach', jsonb_build_object('ok', worst <= (t->>'fire_reach_ft')::numeric, 'val', round(worst)||' ft'));
  else res := res || jsonb_build_object('fire_reach', jsonb_build_object('ok', null, 'val', 'n/a')); end if;
  -- 2026-11-27, audit of 1710 Meharry Blvd (owner: "we shouldn't have random parking lots not touching the building or another lot")
  declare bay record; att geometry := B; todo jsonb := '[]'::jsonb; grew boolean := true; det_st numeric := 0; all_st numeric := 0; det_d numeric; gap numeric := (t->>'attach_gap_ft')::numeric;
          shadow geometry; dfront numeric; land numeric; one geometry; structured boolean := coalesce((p_plan#>>'{parking,structured}')::boolean, false);
  begin
    -- 10 every parking lot sits within one aisle of a building, or of a lot that does
    if B is not null and jsonb_typeof(p_plan#>'{parking,bays}') = 'array' and jsonb_array_length(p_plan#>'{parking,bays}') > 0 and gap is not null then
      select coalesce(jsonb_agg(jsonb_build_object('w', st_astext(g_), 's', s_)), '[]'::jsonb) into todo
        from (select fn_plan_layer_2274(jsonb_build_array(x)) g_, coalesce(nullif(x->>'stalls','')::numeric, nullif(x->>'n_stalls','')::numeric) s_ from jsonb_array_elements(p_plan#>'{parking,bays}') x) q where g_ is not null;
      select sum(coalesce((x->>'s')::numeric, st_area(st_geomfromtext(x->>'w', 2274)) / 170.0)) into all_st from jsonb_array_elements(todo) x;
      while grew loop
        grew := false;
        for bay in select o, st_geomfromtext(x->>'w', 2274) g_ from jsonb_array_elements(todo) with ordinality t_(x, o) where x is not null and jsonb_typeof(x) = 'object' loop
          if st_distance(bay.g_, att) <= gap then
            att := st_union(att, bay.g_); todo := jsonb_set(todo, array[(bay.o - 1)::text], 'null'::jsonb); grew := true;
          end if;
        end loop;
      end loop;
      select coalesce(sum(coalesce((x->>'s')::numeric, st_area(st_geomfromtext(x->>'w', 2274)) / 170.0)), 0), min(st_distance(st_geomfromtext(x->>'w', 2274), B))
        into det_st, det_d from jsonb_array_elements(todo) x where jsonb_typeof(x) = 'object';
      res := res || jsonb_build_object('parking_attached', jsonb_build_object('ok', det_st = 0,
        'val', case when det_st = 0 then 'every lot is beside a building or a lot that is' else format('%s of %s stalls in a lot %s ft from any building and not beside an attached lot', round(det_st), round(all_st), round(det_d)) end));
    else res := res || jsonb_build_object('parking_attached', jsonb_build_object('ok', null, 'val', 'n/a')); end if;
    -- 11 no pavement between a building and its street beyond a driveway crossing
    if B is not null and sts is not null and pave is not null then
      dfront := (select min(st_distance(b_.geom, sts)) from st_dump(B) b_);
      if dfront <= front + (t->>'front_zone_ft')::numeric and dfront > 3 then
        select st_union(st_intersection(st_buffer(b_.geom, st_distance(b_.geom, sts) + 1), st_buffer(sts, st_distance(b_.geom, sts) + 1, 'endcap=flat'))) into shadow
          from st_dump(B) b_ where st_distance(b_.geom, sts) <= front + (t->>'front_zone_ft')::numeric;
        shadow := st_difference(st_intersection(shadow, parcel), B);
        sh := case when st_area(shadow) > 0 then st_area(st_intersection(net, shadow)) / st_area(shadow) else 0 end;
        res := res || jsonb_build_object('no_pavement_in_front', jsonb_build_object('ok', sh <= (t->>'front_pavement_share')::numeric, 'val', round(100 * sh) || '% of the ground between the building and the street is paved'));
      else res := res || jsonb_build_object('no_pavement_in_front', jsonb_build_object('ok', null, 'val', 'n/a')); end if;
    else res := res || jsonb_build_object('no_pavement_in_front', jsonb_build_object('ok', null, 'val', 'n/a')); end if;
    -- 12 pavement per stall (surface parking only)
    if not structured and net is not null and coalesce(st, 0) > 0 then
      land := (select nullif(mb#>>'{assumptions,stall_land_sf}', '')::numeric from (select fn_max_buildout(p_fid) mb) x);
      if land is not null then
        res := res || jsonb_build_object('pavement_per_stall', jsonb_build_object('ok', st_area(net) / st <= land * (t->>'pavement_per_stall_factor')::numeric,
          'val', format('%s sf of drives and parking per stall (planning figure %s)', round(st_area(net) / st), round(land))));
      end if;
    end if;
    -- 13, 14 site balance (g64): how much of the site is pavement, and how much is left unbuilt and unpaved, against approved plans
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
    -- 15 amenity program (g66): garden style carries a clubhouse, pool area and dog park; an urban (structured) building carries it inside
    if coalesce((fn_mf_amenity_cfg()->>'enabled')::boolean, false) then
      if structured then res := res || jsonb_build_object('amenity_program', jsonb_build_object('ok', null, 'val', 'urban building: the amenity is inside the building'));
      elsif coalesce(units, 0) >= (fn_mf_amenity_cfg()#>>'{garden,min_homes}')::numeric then
        res := res || jsonb_build_object('amenity_program', (select jsonb_build_object('ok', cl >= (fn_mf_amenity_cfg()#>>'{garden,clubhouse_sf_min}')::numeric - 50 and pl and dg and adj,
            'val', format('clubhouse %s sf (need %s), pool area %s, dog park %s', round(cl), fn_mf_amenity_cfg()#>>'{garden,clubhouse_sf_min}', case when pl then case when adj then 'yes, beside the clubhouse' else 'yes, but not beside the clubhouse' end else 'no' end, case when dg then 'yes' else 'no' end))
          from (select coalesce((select max((x->>'area_sqft')::numeric) from jsonb_array_elements(case when jsonb_typeof(p_plan->'amenity') = 'array' then p_plan->'amenity' else '[]'::jsonb end) x where x->>'name' ilike '%club%'), 0) cl,
                       exists(select 1 from jsonb_array_elements(case when jsonb_typeof(p_plan->'amenity') = 'array' then p_plan->'amenity' else '[]'::jsonb end) x where x->>'name' ilike '%pool%') pl,
                       exists(select 1 from jsonb_array_elements(case when jsonb_typeof(p_plan->'greens') = 'array' then p_plan->'greens' else '[]'::jsonb end) x where x->>'role' = 'dog_park' or x->>'name' ilike '%dog%') dg,
                       coalesce((select min(st_distance(fn_plan_layer_2274(jsonb_build_array(x)), fn_plan_layer_2274(jsonb_build_array(y))))
                                 from jsonb_array_elements(case when jsonb_typeof(p_plan->'amenity') = 'array' then p_plan->'amenity' else '[]'::jsonb end) x,
                                      jsonb_array_elements(case when jsonb_typeof(p_plan->'amenity') = 'array' then p_plan->'amenity' else '[]'::jsonb end) y
                                 where x->>'name' ilike '%club%' and y->>'name' ilike '%pool%') <= (fn_mf_amenity_cfg()#>>'{garden,pool_adjacent_ft}')::numeric + 1, false) adj) z));
      else res := res || jsonb_build_object('amenity_program', jsonb_build_object('ok', null, 'val', 'under ' || (fn_mf_amenity_cfg()#>>'{garden,min_homes}') || ' homes'));
      end if;
    end if;
    -- every building can be reached from the paving at an accessible ramp slope (fn_mf_entry_grading entry_reachable; ADA 405.2 1:12)
    if (coalesce(current_setting('mf.entry_rule', true), '') = 'on' or coalesce(current_setting('mf.entry_check', true), '') = 'on' or coalesce((select (value->>'as_rule')::boolean from training.ai_config where key = 'mf_entry_grading'), false))
       and exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p_plan->'buildings') = 'array' then p_plan->'buildings' else '[]'::jsonb end) eb where eb ? 'entry_reachable') then
      res := res || (select jsonb_build_object('entry_accessible', jsonb_build_object('ok', count(*) filter (where (eb->>'entry_reachable')::boolean = false) = 0,
        'val', count(*) filter (where (eb->>'entry_reachable')::boolean = false) || ' of ' || count(*) || ' buildings more than a 1:12 ramp from the paving'))
        from jsonb_array_elements(p_plan->'buildings') eb where eb ? 'entry_reachable');
    end if;
  exception when others then res := res || jsonb_build_object('layout_rules_error', jsonb_build_object('ok', null, 'val', left(sqlerrm, 120)));
  end;
  return jsonb_build_object('checks', res,
    'fails', (select coalesce(jsonb_agg(k order by k), '[]'::jsonb) from jsonb_each(res) e(k,v) where v->>'ok' = 'false'),
    'n_fail', (select count(*) from jsonb_each(res) e(k,v) where v->>'ok' = 'false'),
    'units', units, 'thresholds_source', 'training.ai_config mf_design_check_thresholds');
end $function$
;

CREATE OR REPLACE FUNCTION public.fn_mf_layout_rules()
 RETURNS text[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(array(select jsonb_array_elements_text(value) from training.ai_config where key = 'mf_seed_layout_rules'), '{}')
    || case when coalesce(current_setting('mf.entry_rule', true), '') = 'on' and not exists (select 1 from training.ai_config where key = 'mf_seed_layout_rules' and value ? 'entry_accessible')
            then array['entry_accessible'] else '{}'::text[] end $function$
;

CREATE OR REPLACE FUNCTION public.fn_mf_units_first_pick(p_ogc_fid integer, p_context_id uuid, p_cur jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
-- Units objective only (training.ai_config mf_objective, or guc mf.objective): compare the plan in hand with the engine's
-- schemes in mf_units_regimes on the homes the app will show (fn_mf_unit_program_feedback), never accepting more failed
-- layout rules (fn_mf_layout_rules). A steered plan (notes applied) stays when within units_within of the best.
declare cfg jsonb := (select value from training.ai_config where key = 'mf_units_regimes'); rg text; r jsonb; best jsonb; bu numeric; cu numeric; u numeric;
  rules text[] := public.fn_mf_layout_rules(); pc jsonb; gr boolean := coalesce(current_setting('mf.entry_rule', true), '') = 'on' or coalesce((select (value->>'as_rule')::boolean from training.ai_config where key = 'mf_entry_grading'), false); cr int; rr int; tried jsonb := '[]'::jsonb; within numeric; steered boolean;
begin
  if public.fn_mf_objective() <> 'units'
     or p_cur is null or p_cur ? 'error' or p_context_id is null or cfg is null then return p_cur; end if;
  within := coalesce((cfg->>'units_within')::numeric, 1);
  steered := coalesce(p_cur#>>'{feedback,own}', '') = 'applied';
  pc := case when gr then public.fn_mf_apply_entry_grading(p_ogc_fid, p_cur) else p_cur end;
  cu := coalesce((public.fn_mf_unit_program_feedback(p_ogc_fid, pc || '{"typology":"multifamily"}'::jsonb))#>>'{metrics,units}', p_cur#>>'{metrics,units}', '0')::numeric;
  cr := (select count(*) from jsonb_array_elements_text(coalesce(public.fn_mf_design_checks(p_ogc_fid, pc)->'fails', '[]'::jsonb)) f where f = any(rules));
  bu := cu;
  for rg in select jsonb_array_elements_text(cfg->'regimes') loop
    begin
      r := public.fn_mf_solve_core(p_ogc_fid, 'multifamily', 1, null, null, false, p_context_id, rg);
      if r ? 'error' then tried := tried || jsonb_build_object('regime', rg, 'error', r->>'error'); continue; end if;
      r := public.fn_normalize_tip_site_layers(r || jsonb_build_object('regime', rg, 'design_source', 'engine scheme, most homes (units objective)'));
      if gr then r := public.fn_mf_apply_entry_grading(p_ogc_fid, r); end if;
      u := coalesce((public.fn_mf_unit_program_feedback(p_ogc_fid, r || '{"typology":"multifamily"}'::jsonb))#>>'{metrics,units}', '0')::numeric;
      rr := (select count(*) from jsonb_array_elements_text(coalesce(public.fn_mf_design_checks(p_ogc_fid, r)->'fails', '[]'::jsonb)) f where f = any(rules));
      tried := tried || jsonb_build_object('regime', rg, 'homes', u, 'layout_rule_fails', rr);
      if rr <= cr and u > bu then best := r; bu := u; end if;
    exception when query_canceled then raise; when others then tried := tried || jsonb_build_object('regime', rg, 'error', left(sqlerrm, 120)); end;
  end loop;
  if best is null or (steered and cu >= within * bu) then
    return p_cur || jsonb_build_object('units_first', jsonb_build_object('kept', true, 'homes', cu, 'best_other', bu, 'tried', tried));
  end if;
  return best || jsonb_build_object('feedback', p_cur->'feedback', 'context_id', coalesce(best->>'context_id', p_cur->>'context_id'),
    'units_first', jsonb_build_object('kept', false, 'homes', bu, 'replaced_homes', cu, 'replaced_regime', p_cur->>'regime', 'tried', tried,
      'rule', 'units objective: most homes the app shows, no more failed layout rules; a steered plan is kept within ' || within || ' of the best',
      'note', case when steered then 'your notes gave ' || cu || ' homes; this scheme gives ' || bu else null end));
end $function$
;
