-- Engine snapshot 2026-12-09: parking at the level of the building it serves (owner: "You can have a few steps up to your
-- building, but not 20'"). entry_climb_ft per structure against mf_entry_grading.entry_climb_max_ft (3 ft); the court shift
-- also works to keep climbs under it; design check entry_climb (reported, not a layout rule). Live.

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
    -- parking at the level of the building it serves (owner 12-09: "You can have a few steps up to your building, but not
    -- 20'"; fn_mf_entry_grading entry_climb_ft against mf_entry_grading.entry_climb_max_ft). Reported on every graded plan.
    if exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p_plan->'buildings') = 'array' then p_plan->'buildings' else '[]'::jsonb end) eb where eb ? 'entry_climb_ok') then
      res := res || (select jsonb_build_object('entry_climb', jsonb_build_object('ok', count(*) filter (where (eb->>'entry_climb_ok')::boolean = false) = 0,
        'val', case when count(*) filter (where (eb->>'entry_climb_ok')::boolean = false) = 0
                    then 'every entrance within ' || coalesce(p_plan#>>'{entry_grading,entry_climb_max_ft}', '3') || ' ft of its parking'
                    else string_agg('a building ' || (eb->>'entry_climb_ft') || ' ft ' || case when (eb->>'entry_rise_ft')::numeric > 0 then 'above' else 'below' end || ' its parking', '; ') filter (where (eb->>'entry_climb_ok')::boolean = false)
                         || ' (limit ' || coalesce(p_plan#>>'{entry_grading,entry_climb_max_ft}', '3') || ' ft): needs parking at its level' end))
        from jsonb_array_elements(p_plan->'buildings') eb where (eb->>'entry_primary')::boolean);
    end if;
  exception when others then res := res || jsonb_build_object('layout_rules_error', jsonb_build_object('ok', null, 'val', left(sqlerrm, 120)));
  end;
  return jsonb_build_object('checks', res,
    'fails', (select coalesce(jsonb_agg(k order by k), '[]'::jsonb) from jsonb_each(res) e(k,v) where v->>'ok' = 'false'),
    'n_fail', (select count(*) from jsonb_each(res) e(k,v) where v->>'ok' = 'false'),
    'units', units, 'thresholds_source', 'training.ai_config mf_design_check_thresholds');
end $function$
;

CREATE OR REPLACE FUNCTION public.fn_mf_entry_grading(p_ogc_fid integer, p_plan jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
-- Apartment entry grading (fn_mf_entry_grading_core) with the court set where the entrances work: a civil engineer sets the
-- parking elevation to meet the building floors, not only to the best fit of the ground. When a structure has no
-- accessible entrance, or its entrance climbs more than entry_climb_max_ft from the parking (owner 12-09: "You can have a
-- few steps up to your building, but not 20'"), every shift of 1 ft up to court_shift_max_ft either way is tried; the one
-- with the fewest structures without an accessible entrance, then the fewest over the climb, then the smallest shift, is
-- kept (entry_grading.court_shift_ft).
declare cfg jsonb := (select value from training.ai_config where key = 'mf_entry_grading');
  r jsonb; r2 jsonb; bu int; bc int; u int; c int; smax int; d int; bd int := 0;
begin
  r := public.fn_mf_entry_grading_core(p_ogc_fid, p_plan, 0);
  bu := coalesce((r#>>'{entry_grading,unreachable_entries}')::int, 0);
  bc := coalesce((r#>>'{entry_grading,climb_fails}')::int, 0);
  smax := coalesce((cfg->>'court_shift_max_ft')::int, 0);
  if (bu = 0 and bc = 0) or smax <= 0 or r#>>'{entry_grading,status}' is distinct from 'graded' then return r; end if;
  for d in select g from generate_series(-smax, smax) g where g <> 0 order by abs(g), g loop
    r2 := public.fn_mf_entry_grading_core(p_ogc_fid, p_plan, d::float8);
    u := coalesce((r2#>>'{entry_grading,unreachable_entries}')::int, bu);
    c := coalesce((r2#>>'{entry_grading,climb_fails}')::int, bc);
    if u < bu or (u = bu and c < bc) then r := r2; bu := u; bc := c; bd := d; end if;
    exit when bu = 0 and bc = 0;
  end loop;
  if bd <> 0 then
    r := r || jsonb_build_object('entry_grading', (r->'entry_grading') || jsonb_build_object('court_shift_reason',
      'court moved ' || bd || ' ft from its best fit so more entrances are accessible or within ' || coalesce(cfg->>'entry_climb_max_ft', '3') || ' ft of the parking'));
  end if;
  return r;
end $function$
;

CREATE OR REPLACE FUNCTION public.fn_mf_entry_grading_core(p_ogc_fid integer, p_plan jsonb, p_shift double precision)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
-- Building floors on a sloped apartment site, the same way the 3D view grades them (render3d/terrain gradeSite):
-- the paving is one plane fitted to the ground under it (at most paving_grade_max); a building whose wall is within
-- entry_walk_ft of the paving takes its floor from that plane where the two meet, plus entry_rise_ft. It may sit up to
-- one ground story into the ground (owner, 12-09); deeper, it stays on the mean ground under it and its entry step is
-- reported. First-floor wall where the ground outside stands more than unit_wall_buried_ft above the floor is buried:
-- no homes along it, so a strip one home deep along it is non-residential space. Ground that a 3:1 cut back to sill
-- height can clear inside the parcel is cut, not buried. Bars within structure_join_ft share one floor (as the 3D does);
-- a structure needs one accessible entrance (entry_reachable), each bar's door is door_reachable.
-- Writes per building: pad_elevation_ft, entry_tied, entry_step_ft, entry_dist_ft, entry_gap_ft, entry_reachable,
-- door_reachable, structure_group, buried_wall_ft, buried_wall_share, buried_wall_geom_2274, nonunit_sf; and
-- metrics.nonunit_gsf, the floor area the homes cannot use. The unit program and the pro forma read these.
declare cfg jsonb := (select value from training.ai_config where key = 'mf_entry_grading');
  pav geometry; pts geometry; zs float8[]; xs float8[]; ys float8[]; n int; mx float8; my float8; mz float8;
  sxx float8; sxy float8; syy float8; sxz float8; syz float8; det float8; a float8 := 0; b float8 := 0; g float8; gmax float8;
  rise float8; walk float8; story float8; bur float8; step float8; dl float8; blds jsonb := '[]'::jsonb; bj jsonb; bg geometry;
  near geometry; zcourt float8; zfloor float8; zmean float8; zhi float8; zlo float8; tied boolean; ring geometry; per float8; bw float8; dep float8;
  nonunit float8; tot_nonunit float8 := 0; ramp float8; dist float8; gap float8; unreach int := 0; reach boolean; pbound geometry; cut float8; udep float8; join_ft float8;
  gs geometry[] := '{}'; idx int[] := '{}'; zms float8[] := '{}'; zhs float8[] := '{}'; zls float8[] := '{}'; zts float8[] := '{}'; cl int[]; fl float8[]; bline geometry; nn int; door geometry; zdg float8; fslope float8; uslope float8; elev boolean; acc text; arr_ft float8; imp float8; elev_min float8; flat_share float8; site_need float8; site_have float8; n_ne int; pgeom geometry; j int; arrive geometry; zarr float8; zarr_g float8; rlen float8; wmax float8; climb_max float8; climb_fails int; k0 int; nb int; c geometry; probe geometry; tr raster;
begin
  if p_plan is null or p_plan ? 'error' or jsonb_array_length(coalesce(p_plan->'buildings','[]'::jsonb)) = 0 then return p_plan; end if;
  rise := (cfg->>'entry_rise_ft')::float8; walk := (cfg->>'entry_walk_ft')::float8; story := (cfg->>'ground_story_ft')::float8;
  bur := (cfg->>'unit_wall_buried_ft')::float8; step := (cfg->>'sample_ft')::float8; dl := (cfg->>'double_loaded_min_depth_ft')::float8;
  gmax := (cfg->>'paving_grade_max')::float8; ramp := coalesce((cfg->>'entry_ramp_max')::float8, 1.0/12);
  cut := coalesce((cfg->>'cut_slope_h_per_v')::float8, 3);
  join_ft := coalesce((cfg->>'structure_join_ft')::float8, 1.5 / 0.3048);
  arr_ft := coalesce((cfg->>'arrival_radius_ft')::float8, 50); imp := coalesce((cfg->>'impracticality_slope')::float8, 0.10);
  elev_min := coalesce((cfg->>'elevator_min_stories')::float8, 4);
  wmax := coalesce((cfg->>'walk_max')::float8, 0.05);
  climb_max := coalesce((cfg->>'entry_climb_max_ft')::float8, 3);
  udep := coalesce((cfg->>'unit_depth_ft')::float8, (select sum(u.depth_ft * u.default_mix_pct) / nullif(sum(u.default_mix_pct), 0) from public.unit_spec u where u.typology = 'multifamily'));
  pbound := (select st_boundary(st_setsrid(pp.geom_2274, 2274)) from public.parcels pp where pp.ogc_fid = p_ogc_fid);
  select rast into tr from public.parcel_topo where ogc_fid = p_ogc_fid;
  if tr is null then perform public.fn_parcel_topo(p_ogc_fid); select rast into tr from public.parcel_topo where ogc_fid = p_ogc_fid; end if;
  if tr is null then return p_plan || jsonb_build_object('entry_grading', jsonb_build_object('status', 'no terrain')); end if;
  pav := (select st_union(g0) from (select public.fn_try_geojson_2274(x->'geom_2274') g0 from jsonb_array_elements(coalesce(p_plan->'drives','[]'::jsonb)) x
          union all select public.fn_try_geojson_2274(x->'geom_2274') from jsonb_array_elements(coalesce(p_plan#>'{parking,bays}','[]'::jsonb)) x) z where g0 is not null);
  if pav is null or st_isempty(pav) then return p_plan || jsonb_build_object('entry_grading', jsonb_build_object('status', 'no paving')); end if;
  pav := st_setsrid(pav, 2274);
  -- the court plane: least squares on the ground under the paving, gradient held to paving_grade_max
  pts := st_setsrid(st_collect(array(select st_centroid(sg.geom) from st_squaregrid(step, pav) sg where st_intersects(st_centroid(sg.geom), pav))), 2274);
  select array_agg(st_x(d.geom) order by d.ord), array_agg(st_y(d.geom) order by d.ord), array_agg(t.z_ft order by d.ord) into xs, ys, zs
    from st_dumppoints(pts) with ordinality d(path, geom, ord), lateral (select st_value(tr, 1, d.geom, true, 'bilinear') z_ft) t where t.z_ft is not null;
  n := coalesce(array_length(zs, 1), 0);
  if n < 3 then return p_plan || jsonb_build_object('entry_grading', jsonb_build_object('status', 'no terrain under the paving')); end if;
  select avg(x), avg(y), avg(z) into mx, my, mz from unnest(xs, ys, zs) u(x, y, z);
  select sum((x-mx)^2), sum((x-mx)*(y-my)), sum((y-my)^2), sum((x-mx)*(z-mz)), sum((y-my)*(z-mz)) into sxx, sxy, syy, sxz, syz from unnest(xs, ys, zs) u(x, y, z);
  det := sxx * syy - sxy * sxy;
  if abs(det) > 1e-6 then a := (sxz * syy - syz * sxy) / det; b := (syz * sxx - sxz * sxy) / det; end if;
  g := sqrt(a * a + b * b);
  if g > gmax then a := a * gmax / g; b := b * gmax / g; end if;
  -- the court may be set above or below its best fit (fn_mf_entry_grading tries shifts when an entrance fails)
  mz := mz + coalesce(p_shift, 0);
  -- pass 1: each bar's ground and the floor its walk to the paving would give it
  nb := jsonb_array_length(p_plan->'buildings');
  for j in 1 .. nb loop
    bj := p_plan->'buildings'->(j - 1);
    bg := public.fn_try_geojson_2274(bj->'geom_2274');
    if bg is null then continue; end if;
    bg := st_setsrid(bg, 2274);
    select avg(t.z_ft), max(t.z_ft), min(t.z_ft) into zmean, zhi, zlo
      from st_squaregrid(step, bg) sg, lateral (select st_value(tr, 1, st_centroid(sg.geom), true, 'bilinear') z_ft) t where st_intersects(st_centroid(sg.geom), bg) and t.z_ft is not null;
    if zmean is null then continue; end if;
    near := st_closestpoint(pav, bg);
    zcourt := mz + a * (st_x(near) - mx) + b * (st_y(near) - my);
    zfloor := null;
    if st_distance(bg, pav) <= walk and zhi - (zcourt + rise) <= story and (zcourt + rise) - zlo <= story then zfloor := zcourt + rise; end if;
    gs := gs || bg; idx := idx || j; zms := zms || zmean; zhs := zhs || zhi; zls := zls || zlo; zts := zts || zfloor;
  end loop;
  -- pass 2: bars standing within structure_join_ft of each other are one structure on one floor (same rule as the 3D,
  -- ui/massingData structures): the highest floor a bar's walk gives, else the mean of the bars' ground
  if coalesce(array_length(gs, 1), 0) > 0 then
    select array_agg(z.cid order by z.ord) into cl from (select u.ord, st_clusterdbscan(u.ug, eps := join_ft, minpoints := 1) over () cid from unnest(gs) with ordinality u(ug, ord)) z;
    select array_agg(z.fv order by z.ord) into fl from (
      select u.ord, coalesce(max(u.zt) filter (where u.zt is not null) over (partition by u.cid), avg(u.zm) over (partition by u.cid)) fv
      from unnest(cl, zts, zms) with ordinality u(cid, zt, zm, ord)) z;
  end if;
  -- pass 3: entries, buried wall and the floor area without homes, from the structure's floor
  for j in 1 .. nb loop
    bj := p_plan->'buildings'->(j - 1);
    k0 := array_position(idx, j);
    if k0 is null then blds := blds || bj; continue; end if;
    bg := gs[k0]; zfloor := fl[k0]; zhi := zhs[k0]; zlo := zls[k0];
    near := st_closestpoint(pav, bg);
    zcourt := mz + a * (st_x(near) - mx) + b * (st_y(near) - my);
    tied := st_distance(bg, pav) <= walk and abs(zfloor - (zcourt + rise)) < 0.05;
    per := st_perimeter(bg);
    ring := st_exteriorring(st_geometryn(st_multi(bg), 1)); c := st_centroid(bg);
    nn := greatest(1, floor(per / step)::int);
    -- wall probes 1.5 ft outside the wall; probes inside a joined bar are not outside wall. The buried stretches are kept
    -- as lines (buried_wall_geom_2274) so the ground-floor plan puts no homes along them.
    select coalesce(count(*) filter (where z.buried), 0)::float8 / nullif(count(*), 0) * per,
           st_linemerge(st_collect(st_linesubstring(ring, z.k::float8 / nn, (z.k + 1)::float8 / nn)) filter (where z.buried))
      into bw, bline
      from (select q.k, (t.z_ft - zfloor > bur and (pbound is null or st_distance(q.pt, pbound) < cut * (t.z_ft - zfloor - bur))) buried
            from (select k, st_setsrid(st_translate(pp.p, (st_x(pp.p) - st_x(c)) / nullif(st_distance(pp.p, c), 0) * 1.5, (st_y(pp.p) - st_y(c)) / nullif(st_distance(pp.p, c), 0) * 1.5), 2274) pt
                  from generate_series(0, nn - 1) k, lateral (select st_lineinterpolatepoint(ring, (k + 0.5) / nn) p) pp) q,
                 lateral (select st_value(tr, 1, q.pt, true, 'bilinear') z_ft) t
            where t.z_ft is not null and not exists (select 1 from unnest(gs) o(og) where not st_equals(o.og, bg) and st_intersects(o.og, q.pt))) z;
    dep := (select least(st_distance(st_pointn(e, 1), st_pointn(e, 2)), st_distance(st_pointn(e, 2), st_pointn(e, 3))) from (select st_exteriorring(st_orientedenvelope(bg)) e) z);
    dep := case when dep >= dl then dep / 2 else dep end; dep := least(dep, coalesce(udep, dep));
    nonunit := least(st_area(bg), coalesce(bw, 0) * dep);
    tot_nonunit := tot_nonunit + nonunit;
    -- Fair Housing Accessibility Guidelines (24 CFR 100), Requirement 1: arrival points are the paving within
    -- arrival_radius_ft of the entrance (else the nearest). Accessible where a straight
    -- walk to some arrival point is no steeper than entry_ramp_max (8.33%). A building without an elevator is exempt for
    -- terrain where the undisturbed ground and the finished grade both exceed impracticality_slope (10%) to every
    -- arrival point (individual building test); an elevator building has no terrain exemption.
    -- The entrance goes where the wall meets the court best (owner 12-09: "The 3d, 2D, grading and Proforma always need to
    -- work in tangent"): every sample_ft along the bar's outside wall (not wall shared with a joined bar) is a door
    -- candidate, and the door is the one with the gentlest straight walk to an arrival point within arrival_radius_ft.
    door := null; arrive := null; fslope := null;
    select w.dg, w.ag, w.s, w.uz into door, arrive, fslope, zarr_g
      from (select st_setsrid(st_makepoint(q.dx, q.dy), 2274) dg, st_setsrid(st_makepoint(u.ux, u.uy), 2274) ag, u.uz,
                   abs(zfloor - (mz + a * (u.ux - mx) + b * (u.uy - my))) / greatest(sqrt((u.ux - q.dx)^2 + (u.uy - q.dy)^2), 1) s,
                   (u.ux - q.dx)^2 + (u.uy - q.dy)^2 d2
            from (select st_x(pp.p) dx, st_y(pp.p) dy
                  from generate_series(0, nn - 1) k, lateral (select st_lineinterpolatepoint(ring, (k + 0.5) / nn) p) pp
                  where not exists (select 1 from unnest(gs) o(og) where not st_equals(o.og, bg) and st_dwithin(o.og, pp.p, 1.0))) q,
                 unnest(xs, ys, zs) u(ux, uy, uz)
            where (u.ux - q.dx)^2 + (u.uy - q.dy)^2 <= arr_ft * arr_ft) w
      -- the shortest walk that stays a walk (5%, IBC 1012.1), else the shortest ramp (entry_ramp_max), else the gentlest
      order by case when w.s <= wmax then 0 when w.s <= ramp then 1 else 2 end, case when w.s <= ramp then w.d2 else w.s end limit 1;
    if door is null then
      -- no paving within arrival_radius_ft of any wall: the nearest paving is the arrival point
      door := st_closestpoint(bg, pav);
      select st_setsrid(st_makepoint(u.ux, u.uy), 2274), abs(zfloor - (mz + a * (u.ux - mx) + b * (u.uy - my))) / greatest(sqrt((u.ux - st_x(door))^2 + (u.uy - st_y(door))^2), 1), u.uz
        into arrive, fslope, zarr_g
        from unnest(xs, ys, zs) u(ux, uy, uz) order by (u.ux - st_x(door))^2 + (u.uy - st_y(door))^2 limit 1;
    end if;
    zdg := st_value(tr, 1, door, true, 'bilinear');
    zarr := mz + a * (st_x(arrive) - mx) + b * (st_y(arrive) - my);
    rlen := st_distance(door, arrive);
    uslope := abs(coalesce(zdg, zfloor) - zarr_g) / greatest(rlen, 1);
    -- an elevator where the floor plate draws one (ui unitLayout ELEVATOR_MIN_STORIES, owner 12-09: three-story walk-ups have none)
    elev := coalesce(nullif(bj->>'residential_levels', '')::numeric, nullif(bj->>'stories', '')::numeric, nullif(bj->>'floors', '')::numeric, 1) >= elev_min;
    acc := case when fslope <= ramp then 'accessible' else 'not_accessible' end;
    blds := blds || (bj || jsonb_build_object('pad_elevation_ft', round(zfloor::numeric, 1), 'entry_tied', tied,
      'entry_step_ft', case when st_distance(bg, pav) <= walk then round((zfloor - zcourt)::numeric, 1) end, 'entry_dist_ft', round(st_distance(bg, pav)::numeric, 1), 'entry_gap_ft', round((zfloor - zcourt - rise)::numeric, 1),
      'entry_reachable', acc = 'accessible', 'entry_access', acc, 'elevator', elev, 'footprint_sf', round(st_area(bg)::numeric),
      'entry_finished_slope_pct', round((fslope * 100)::numeric, 1), 'entry_rise_ft', round((zfloor - zarr)::numeric, 1), 'entry_route_ft', round(rlen::numeric, 1),
      'entry_door_geom_2274', st_asgeojson(door, 1)::jsonb, 'entry_route_geom_2274', st_asgeojson(st_makeline(door, arrive), 1)::jsonb, 'entry_existing_slope_pct', round((uslope * 100)::numeric, 1), 'structure_group', cl[k0],
      'ground_low_ft', round(zlo::numeric, 1), 'ground_high_ft', round(zhi::numeric, 1),
      'buried_wall_ft', round(coalesce(bw, 0)::numeric), 'buried_wall_share', round((coalesce(bw, 0) / nullif(per, 0))::numeric, 2), 'nonunit_sf', round(nonunit::numeric))
      || case when bline is not null and not st_isempty(bline) then jsonb_build_object('buried_wall_geom_2274', st_asgeojson(st_setsrid(bline, 2274), 1)::jsonb) else '{}'::jsonb end);
  end loop;
  -- Accessible entrance by structure, IBC 2024 1107.7.4 (Metro: Chapter 11 not amended) and FHAG Req. 1. A structure (a wrap,
  -- an L) is one building inside: it is accessible where some bar's entrance has a walk no steeper than entry_ramp_max to an
  -- arrival point (IBC 1105.1 asks 60% of public entrances, so this is the minimum). Otherwise it may go without one only on a
  -- site with two or more structures without elevators, only where its entrance is at least impracticality_slope (10%) from
  -- every arrival point within arrival_radius_ft, and only while the accessible share of those structures' ground floors
  -- (by footprint) stays at least the share of the site under 10% slope before development, and never under 20%.
  pgeom := (select st_setsrid(pp.geom_2274, 2274) from public.parcels pp where pp.ogc_fid = p_ogc_fid);
  flat_share := (select count(*) filter (where pc.val < imp * 100)::float8 / nullif(count(*), 0)
                 from st_pixelascentroids(st_clip(st_slope(tr, 1, '32BF', 'PERCENT'), pgeom)) pc where pc.val is not null);
  select count(*) filter (where not q.sel), coalesce(sum(q.sfp) filter (where not q.sel and q.sacc), 0) / nullif(sum(q.sfp) filter (where not q.sel), 0)
    into n_ne, site_have
    from (select y->>'structure_group' sg, bool_or(y->>'entry_access' = 'accessible') sacc, bool_or((y->>'elevator')::boolean) sel, sum((y->>'footprint_sf')::numeric) sfp
          from jsonb_array_elements(blds) y where y ? 'structure_group' group by 1) q;
  site_need := greatest(coalesce((cfg->>'site_min_share')::float8, 0.20), coalesce(flat_share, 1));
  select coalesce(jsonb_agg(case when x ? 'structure_group' then x || jsonb_build_object('door_reachable', x->'entry_reachable', 'door_access', x->'entry_access',
           'entry_access', s.sst, 'entry_access_reason', s.why, 'entry_reachable', s.sst <> 'not_accessible') else x end order by t.o), '[]'::jsonb)
    into blds
    from jsonb_array_elements(blds) with ordinality t(x, o)
    left join (select q.sg,
                 case when q.sacc then 'accessible'
                      when q.sel then 'not_accessible'
                      when n_ne < 2 then 'not_accessible'
                      when q.sfs < imp * 100 then 'not_accessible'
                      when coalesce(site_have, 0) >= site_need then 'exempt_terrain'
                      else 'not_accessible' end sst,
                 case when q.sacc then 'walk to the paving within 8.33%'
                      when q.sel then 'elevator building: no terrain exemption'
                      when n_ne < 2 then 'one building without an elevator on the site: the IBC 1107.7.4 reduction does not apply'
                      when q.sfs < imp * 100 then 'entrance under 10% from an arrival point: must be accessible (IBC 1107.7.4 item 2)'
                      when coalesce(site_have, 0) >= site_need then 'steep site: entrance over 10% from every arrival point within 50 ft; the site keeps its accessible share'
                      else 'steep entrance, but the site''s accessible share is under the required ' || round((site_need * 100)::numeric) || '%' end why
               from (select y->>'structure_group' sg, bool_or(y->>'entry_access' = 'accessible') sacc, bool_or((y->>'elevator')::boolean) sel,
                            min((y->>'entry_finished_slope_pct')::numeric) sfs
                     from jsonb_array_elements(blds) y where y ? 'structure_group' group by 1) q) s on s.sg = t.x->>'structure_group';
  -- each structure's primary entrance is the bar door with the gentlest walk; its route is what the 2D, sheet and 3D draw:
  -- a walk up to walk_max (5%, IBC 1012.1), a ramp up to entry_ramp_max (runs of at most 30 in rise, 5 ft landings: IBC
  -- 1012.4, 1012.6.3), otherwise stairs (7 in risers, 11 in treads, a 4 ft landing every 12 ft of rise: IBC 1011.5.2, 1011.8)
  select coalesce(jsonb_agg(case when t.x ? 'structure_group' and t.o = p.po then t.x || jsonb_build_object('entry_primary', true,
           'entry_route_kind', case when (t.x->>'entry_finished_slope_pct')::numeric <= wmax * 100 then 'walk' when (t.x->>'entry_finished_slope_pct')::numeric <= ramp * 100 then 'ramp' else 'stairs' end,
           'entry_risers', case when (t.x->>'entry_finished_slope_pct')::numeric > ramp * 100 then ceil(abs((t.x->>'entry_rise_ft')::numeric) * 12 / 7) end,
           'entry_stair_run_ft', case when (t.x->>'entry_finished_slope_pct')::numeric > ramp * 100 then round(((ceil(abs((t.x->>'entry_rise_ft')::numeric) * 12 / 7) - 1) * 11 / 12 + greatest(ceil(abs((t.x->>'entry_rise_ft')::numeric) / 12) - 1, 0) * 4)::numeric, 1) end,
           'entry_ramp_runs', case when (t.x->>'entry_finished_slope_pct')::numeric > wmax * 100 and (t.x->>'entry_finished_slope_pct')::numeric <= ramp * 100 then ceil(abs((t.x->>'entry_rise_ft')::numeric) * 12 / 30) end)
         when t.x ? 'structure_group' then t.x || jsonb_build_object('entry_primary', false) else t.x end order by t.o), '[]'::jsonb)
    into blds
    from jsonb_array_elements(blds) with ordinality t(x, o)
    left join (select distinct on (y->>'structure_group') y->>'structure_group' sg, o po from jsonb_array_elements(blds) with ordinality z(y, o)
               where y ? 'structure_group' order by y->>'structure_group', (y->>'entry_finished_slope_pct')::numeric, o) p on p.sg = t.x->>'structure_group';
  unreach := (select count(distinct x->>'structure_group') from jsonb_array_elements(blds) x where x ? 'structure_group' and x->>'entry_access' = 'not_accessible');
  -- parking at the level of the building it serves (owner 12-09: "People don't want to park at the bottom of a hill and then
  -- walk up to their apartment building" / "You can have a few steps up to your building, but not 20'"): the primary
  -- entrance's rise between the arrival point and the door may be at most entry_climb_max_ft either way
  select coalesce(jsonb_agg(case when x ? 'structure_group' then x || jsonb_build_object('entry_climb_ft', s.cl, 'entry_climb_ok', s.cl <= climb_max) else x end order by t.o), '[]'::jsonb)
    into blds
    from jsonb_array_elements(blds) with ordinality t(x, o)
    left join (select y->>'structure_group' sg, round(abs((y->>'entry_rise_ft')::numeric), 1) cl from jsonb_array_elements(blds) y where (y->>'entry_primary')::boolean) s
      on s.sg = t.x->>'structure_group';
  climb_fails := (select count(distinct x->>'structure_group') from jsonb_array_elements(blds) x where x ? 'structure_group' and (x->>'entry_climb_ok')::boolean = false);
  return p_plan || jsonb_build_object('buildings', blds,
    'metrics', coalesce(p_plan->'metrics', '{}'::jsonb) || jsonb_build_object('nonunit_gsf', round(tot_nonunit::numeric)),
    'entry_grading', jsonb_build_object('status', 'graded', 'court_slope_pct', round((least(g, gmax) * 100)::numeric, 1),
      'court_plane', jsonb_build_object('x0', round(mx::numeric, 2), 'y0', round(my::numeric, 2), 'z0_ft', round(mz::numeric, 2), 'dzdx', a, 'dzdy', b),
      'court_shift_ft', coalesce(p_shift, 0),
      'court_plane_pts_2274', (select jsonb_agg(jsonb_build_array(round(px::numeric, 2), round(py::numeric, 2), round((mz + a * (px - mx) + b * (py - my))::numeric, 3)))
                               from (values (st_xmin(pav::box2d), st_ymin(pav::box2d)), (st_xmax(pav::box2d), st_ymin(pav::box2d)), (st_xmin(pav::box2d), st_ymax(pav::box2d))) v(px, py)),
      'unreachable_entries', unreach, 'climb_fails', climb_fails, 'entry_climb_max_ft', climb_max, 'exempt_terrain_structures', (select count(distinct x->>'structure_group') from jsonb_array_elements(blds) x where x->>'entry_access' = 'exempt_terrain'), 'access_rule', 'IBC 2024 1107.7.4 / FHAG Req. 1', 'site_flat_share', round(flat_share::numeric, 2), 'site_accessible_share_required', round(site_need::numeric, 2), 'site_accessible_share', round(site_have::numeric, 2), 'structures_without_elevator', n_ne, 'ramp_max', ramp, 'nonunit_gsf', round(tot_nonunit::numeric), 'source', 'fn_mf_entry_grading (owner 2026-12-09)'));
end $function$
;
