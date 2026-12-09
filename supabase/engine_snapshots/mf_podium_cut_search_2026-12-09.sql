-- live source of public.fn_generate_podium_site_plan after release mf_podium_cut_search_and_c_shape_2026-12-09
CREATE OR REPLACE FUNCTION public.fn_generate_podium_site_plan(p_ogc_fid integer, p_typology text DEFAULT 'multifamily'::text, p_seed integer DEFAULT 1, p_context_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
-- 2026-11-27 podium drafter v1 (not wired to the default yet): residential bars over a one-level concrete podium
-- that holds the garage, with a courtyard on the podium deck. Form, caps, unit size and market parking ratio from the
-- planner solver brief; drafter parameters from training.ai_config 'mf_podium' (sources there). Inside the Urban
-- Zoning Overlay there is no legal parking minimum, so parking is provided toward the market ratio but does not cap homes.
declare cfg jsonb := (select value from training.ai_config where key = 'mf_podium') || coalesce(nullif(current_setting('mf_podium.params_override', true), '')::jsonb, '{}'::jsonb);
  ctx uuid := p_context_id; b jsonb; hc jsonb; mp jsonb; up jsonb; site jsonb; g geometry; env geometry; sts geometry; P geometry; R geometry;
  court geometry; inr geometry; R1 geometry; e_ numeric; apron geometry; lot numeric; covcap numeric; lo numeric; hi numeric; mid numeric; i int;
  D numeric; cmin numeric; ctype text; mm text[]; res_lv int; pod_lv int; stories int; gsf numeric; maxgfa numeric; ugsf numeric; ntg numeric;
  units int; dcap numeric; ratio numeric; per_lv int; ground int; below int; stalls int; target int; legal int; uzo boolean; flags jsonb := '[]'::jsonb;
  out jsonb; fr jsonb; parking_limited boolean := false; aP numeric; aR numeric; aC numeric; pockets jsonb := '[]'::jsonb; closedP geometry; pool_amenity jsonb := '[]'::jsonb;
begin
  if ctx is null then
    out := fn_compile_planner_context(p_ogc_fid, p_typology, '{}'::jsonb);
    ctx := (out->>'context_id')::uuid; b := out->'solver_brief'; out := null;
  end if;
  if b is null then b := fn_get_planner_solver_brief(ctx, p_ogc_fid)->'solver_brief'; end if;
  if b is null then return jsonb_build_object('error', 'no solver brief'); end if;
  hc := b->'hard_constraints'; mp := b->'massing_program'; up := b->'unit_program';
  select (select dd.geom from st_dump(geom_2274) dd order by st_area(dd.geom) desc limit 1) into g from parcels where ogc_fid = p_ogc_fid;
  lot := st_area(g)::numeric;
  site := training.fn_mfgen_site(p_ogc_fid, p_typology, ctx);
  env := st_setsrid(st_geomfromtext(site->>'envelope_wkt'), 2274);
  if env is null or st_isempty(env) then return jsonb_build_object('error', 'no buildable envelope'); end if;
  env := (select dd.geom from st_dump(st_collectionextract(st_makevalid(env), 3)) dd order by st_area(dd.geom) desc limit 1);
  fr := fn_parcel_frontage(p_ogc_fid);
  if jsonb_typeof(fr->'streets_geom_2274') = 'object' then sts := st_setsrid(st_geomfromgeojson((fr->'streets_geom_2274')::text), 2274); end if;
  uzo := exists(select 1 from jurisdiction_overlay o where o.overlay_type = 'Urban Zoning Overlay' and st_intersects(st_transform(o.geom, 2274), st_pointonsurface(g)));

  -- front setback from the brief, measured from the street line (the envelope alone left 16 ft on 408219)
  if sts is not null and nullif(hc->>'front_setback_ft','') is not null then
    env := (select dd.geom from st_dump(st_collectionextract(st_makevalid(st_difference(env, st_buffer(sts, (hc->>'front_setback_ft')::numeric))), 3)) dd order by st_area(dd.geom) desc limit 1);
  end if;
  covcap := lot * least(coalesce((hc->>'max_building_coverage_pct')::numeric, (hc->>'max_coverage_pct')::numeric, 100), coalesce((cfg->>'coverage_pct')::numeric, 100)) / 100.0;
  P := env;
  if st_area(env) > covcap then
    if sts is not null then
      -- search only out to the farthest point of the envelope from the streets: past that a mitred buffer of streets on
      -- several sides folds over itself and its area drops, which sent the search to a sliver (912 21st Ave N, 2026-12-09)
      lo := 0; hi := least(2000, st_maxdistance(env, sts) + 1);
      for i in 1..30 loop mid := (lo + hi) / 2;
        if st_area(st_intersection(env, st_buffer(sts, mid, 'endcap=flat join=mitre'))) > covcap then hi := mid; else lo := mid; end if; end loop;
      P := st_intersection(env, st_buffer(sts, lo, 'endcap=flat join=mitre'));
      flags := flags || '"podium_cut_to_building_coverage_from_rear"'::jsonb;
    else
      lo := 0; hi := 500;
      for i in 1..30 loop mid := (lo + hi) / 2; if st_area(st_buffer(env, -mid, 'join=mitre')) > covcap then lo := mid; else hi := mid; end if; end loop;
      P := st_buffer(env, -hi, 'join=mitre');
      flags := flags || '"podium_inset_to_building_coverage_no_street_line"'::jsonb;
    end if;
    P := (select dd.geom from st_dump(st_collectionextract(st_makevalid(P), 3)) dd order by st_area(dd.geom) desc limit 1);
  end if;
  if P is null or st_area(P) < 4000 then return jsonb_build_object('error', 'podium_site_too_small', 'podium_sf', round(coalesce(st_area(P),0)::numeric)); end if;

  D := coalesce((cfg->>'per_leg_depth_ft')::numeric, (mp->>'per_leg_depth_ft')::numeric, (up->>'implied_bar_depth_ft')::numeric);
  cmin := (cfg->>'court_min_ft')::numeric;
  -- every residential point within half a bar depth of a lit edge (outside wall or deck courtyard);
  -- what is left of the podium is open deck. Courtyards narrower than court_min are not counted as lit edges.
  inr := st_buffer(P, -D, 'join=mitre');
  court := null;
  if inr is not null and not st_isempty(inr) then
    court := st_buffer(st_buffer(inr, -cmin/2, 'join=mitre'), cmin/2, 'join=mitre');
    if court is not null and (st_isempty(court) or st_area(court) < cmin*cmin) then court := null; end if;
  end if;
  R := st_collectionextract(st_makevalid(st_intersection(P, st_buffer(st_collect(array_remove(array[st_boundary(P), st_boundary(court)], null)), D/2, 'join=mitre'))), 3);
  R := st_collectionextract(st_makevalid(st_difference(R, coalesce(court, st_setsrid('POLYGON EMPTY'::geometry, 2274)))), 3);
  court := st_collectionextract(st_makevalid(st_difference(P, R)), 3);
  if court is not null and st_isempty(court) then court := null; end if;
  -- deck pieces narrower than court_min (slits between back-to-back bars) are widened to court_min;
  -- the residential area gives up that space, so every bar keeps a real lit courtyard edge.
  if court is not null then
    select st_collectionextract(st_makevalid(st_intersection(P, st_unaryunion(st_collect(
             case when st_isempty(st_buffer(q.geom, -cmin/2, 'join=mitre'))
                  then st_buffer(q.geom, greatest(0, cmin/2 - st_area(q.geom) / greatest(st_perimeter(q.geom), 1)), 'join=mitre')
                  else q.geom end)))), 3)
      into court from st_dump(court) q where st_area(q.geom) / greatest(st_perimeter(q.geom), 1) >= 0.5;  -- hairline slivers (under ~1 ft wide) stay residential
    R := st_collectionextract(st_makevalid(st_difference(P, court)), 3);
    R := (select st_unaryunion(st_collect(q.geom)) from st_dump(R) q where st_area(q.geom) >= D * D);
    if court is not null and st_area(court) < cmin*cmin then flags := flags || '"podium_deck_smaller_than_court_min"'::jsonb; end if;
  end if;
  -- a plate too narrow for bars on both sides of a courtyard gets one bar of the full depth along the street; the
  -- rest is open podium deck (the court rule above left ribbons too thin for a corridor and units: 808 Garfield St)
  if nullif(cfg->>'min_wing_depth_share', '') is not null and R is not null and not st_isempty(R)
     and 2 * (st_maximuminscribedcircle(R)).radius < (cfg->>'min_wing_depth_share')::numeric * D then
    R1 := null;
    if sts is not null then
      R1 := st_collectionextract(st_makevalid(st_intersection(P, st_buffer(sts, st_distance(sts, P) + D, 'endcap=flat join=mitre'))), 3);
      -- streets on opposite sides of a narrow plate: their bands meet in one slab deeper than a bar can be lit, so the bar
      -- takes the one street run whose band holds the most floor (912 21st Ave N, 2026-12-09)
      if R1 is not null and not st_isempty(R1) and 2 * (st_maximuminscribedcircle(R1)).radius > 1.25 * D
         and jsonb_typeof(fr->'segments') = 'array' then
        -- the main bar on that run, plus legs on the streets square to it where the court they close stays at least
        -- court_min wide (a C open to the far side); the run opposite the main bar gets no bar
        declare pb_r geometry; pb_c geometry; pb_bear numeric;
        begin
          select q.r, q.bear into pb_r, pb_bear from (select st_collectionextract(st_makevalid(st_intersection(P, st_buffer(sl.l, st_distance(sl.l, P) + D, 'endcap=flat join=mitre'))), 3) r, sl.bear
                   from (select st_setsrid(st_geomfromgeojson((s_->'line_2274')::text), 2274) l, (s_->>'bearing_deg')::numeric bear from jsonb_array_elements(fr->'segments') s_
                          where jsonb_typeof(s_->'line_2274') = 'object') sl) q
                 where q.r is not null and not st_isempty(q.r) order by st_area(q.r) desc limit 1;
          if pb_r is not null then
            R1 := pb_r;
            select st_collectionextract(st_makevalid(st_intersection(P, st_union(pb_r, st_union(st_buffer(sl.l, st_distance(sl.l, P) + D, 'endcap=flat join=mitre'))))), 3) into pb_c
              from (select st_setsrid(st_geomfromgeojson((s_->'line_2274')::text), 2274) l, (s_->>'bearing_deg')::numeric bear from jsonb_array_elements(fr->'segments') s_
                     where jsonb_typeof(s_->'line_2274') = 'object') sl
             where pb_bear is not null and sl.bear is not null and abs(90 - mod(abs(sl.bear - pb_bear)::numeric, 180)) < 30;
            if pb_c is not null and not st_isempty(pb_c) and st_area(pb_c) > st_area(pb_r) + D * D
               and 2 * (st_maximuminscribedcircle(st_collectionextract(st_makevalid(st_difference(P, pb_c)), 3))).radius >= cmin then
              R1 := pb_c; flags := flags || '"podium_c_shape_on_side_streets"'::jsonb;
            end if;
            flags := flags || '"podium_bar_on_one_street_plate_between_streets"'::jsonb;
          end if;
        exception when others then null;
        end;
      end if;
    end if;
    if R1 is null or st_isempty(R1) or st_area(R1) < D * D then
      e_ := greatest(0, (st_maximuminscribedcircle(P)).radius - D / 2);
      R1 := st_collectionextract(st_makevalid(st_buffer(P, -e_, 'join=mitre')), 3);
    end if;
    if R1 is not null and not st_isempty(R1) and st_area(R1) >= D * D then
      R := (select st_unaryunion(st_collect(q.geom)) from st_dump(R1) q where st_area(q.geom) >= D * D);
      court := st_collectionextract(st_makevalid(st_difference(P, R)), 3);
      if court is not null and (st_isempty(court) or st_area(court) < 1) then court := null; end if;
      flags := flags || '"podium_single_bar_plate_too_narrow_for_courtyard"'::jsonb;
    end if;
  end if;
  aP := st_area(P)::numeric;
  aP := st_area(P)::numeric; aR := st_area(R)::numeric; aC := coalesce(st_area(court), 0)::numeric;

  ctype := mp#>>'{construction_type,type}';
  mm := regexp_match(coalesce(ctype, ''), '(\d+)_over_(\d+)');
  stories := coalesce((mp->>'stories')::int, 1);
  -- an override can only lower the stories the brief allows, and keeps at least one residential level over the podium
  if cfg ? 'stories' then stories := greatest(coalesce(mm[2]::int, 1) + 1, least(stories, (cfg->>'stories')::int)); end if;
  pod_lv := coalesce(mm[2]::int, 1);
  res_lv := greatest(1, stories - pod_lv);
  gsf := aR * res_lv;
  maxgfa := nullif(b#>>'{entitlement_capacity,max_gfa_sqft}', '')::numeric;
  if maxgfa is null then maxgfa := nullif(mp#>>'{max_buildout,entitlement_capacity,max_gfa_sqft}', '')::numeric; end if;
  if maxgfa is not null and gsf > maxgfa then gsf := maxgfa; flags := flags || '"residential_gfa_capped_at_far"'::jsonb; end if;
  ugsf := coalesce((up->>'weighted_unit_gsf')::numeric, 1000);
  ntg := (cfg->>'net_to_gross')::numeric;
  units := floor(gsf * ntg / ugsf);
  if nullif(hc->>'max_density_du_acre','') is not null then
    dcap := floor((hc->>'max_density_du_acre')::numeric * lot / 43560.0);
    if units > dcap then units := dcap; flags := flags || '"units_capped_at_density"'::jsonb; end if;
  end if;

  ratio := coalesce((up->>'weighted_parking_ratio')::numeric, (b#>>'{parking,ratio}')::numeric);
  per_lv := floor(aP / (cfg->>'garage_sf_per_stall')::numeric);
  ground := floor(per_lv * (cfg->>'ground_garage_share')::numeric);
  target := ceil(units * ratio);
  below := least((cfg->>'below_grade_levels_max')::int, greatest(0, ceil((target - ground)::numeric / greatest(per_lv, 1)))::int);
  stalls := least(target, ground + below * per_lv);
  legal := case when uzo then ceil(units * (cfg->>'uzo_parking_min_per_unit')::numeric) else target end;
  if stalls < legal then
    units := floor(stalls / ratio); parking_limited := true; gsf := least(gsf, units * ugsf / ntg); legal := ceil(units * ratio); target := legal;
    flags := flags || '"units_limited_by_structured_parking_outside_uzo"'::jsonb;
  elsif stalls < target then flags := flags || '"parking_below_market_ratio_no_legal_minimum_uzo"'::jsonb;
  end if;

  -- open pockets the podium wraps: close the podium by one wing depth, keep what the parcel holds outside the podium
  if coalesce((cfg->>'at_grade_courts')::boolean, false) then
    begin
      closedP := (select dd.geom from st_dump(st_buffer(P, D, 'join=mitre mitre_limit=2')) dd order by st_area(dd.geom) desc limit 1);
      closedP := st_buffer(st_makepolygon(st_exteriorring(closedP)), -D, 'join=mitre mitre_limit=2');
      select coalesce(jsonb_agg(jsonb_build_object('role', 'at_grade_courtyard', 'area_sqft', round(st_area(q.geom)::numeric),
               'geom_2274', st_asgeojson(q.geom)::jsonb, 'geom', st_asgeojson(st_transform(q.geom, 4326))::jsonb) order by st_area(q.geom) desc), '[]'::jsonb)
        into pockets
        from st_dump(st_collectionextract(st_makevalid(st_buffer(st_buffer(st_intersection(st_difference(closedP, P), g), -3, 'join=mitre'), 3, 'join=mitre')), 3)) q
       where st_area(q.geom) >= cmin * cmin and st_area(q.geom) / greatest(st_perimeter(q.geom), 1) * 2 >= 10;
      if jsonb_array_length(pockets) > 0 then flags := flags || '"podium_wraps_at_grade_courtyard"'::jsonb; end if;
    exception when others then pockets := '[]'::jsonb; end;
  end if;
  if sts is not null then
    apron := null;
    if coalesce(cfg->>'garage_entry_rule', '') = 'primary_frontage' and jsonb_typeof(fr->'primary'->'geom_2274') = 'object' then
      declare ge_pl geometry; ge_fe geometry; ge_l geometry; ge_c geometry; ge_best_l geometry; ge_best_c geometry;
        ge_w numeric := (cfg->>'drive_width_ft')::numeric;
        ge_clear numeric := coalesce(nullif(cfg->>'garage_entry_corner_clear_ft', '')::numeric, 60);
        ge_len numeric; ge_f numeric; ge_s numeric; ge_best numeric; ge_k int; ge_dx numeric; ge_dy numeric; ge_n numeric; ge_line geometry;
      begin
        ge_pl := st_setsrid(st_geomfromgeojson((fr->'primary'->'geom_2274')::text), 2274);
        -- the parcel's own edge along the primary street: the longest piece of its boundary within reach of the centreline
        ge_fe := (select d.geom from st_dump(st_linemerge(st_collectionextract(st_intersection(st_boundary(g), st_buffer(ge_pl, st_distance(ge_pl, g) + 15)), 2))) d
                  order by st_length(d.geom) desc limit 1);
        if ge_fe is not null and st_length(ge_fe) >= ge_w + 4 then
          ge_len := st_length(ge_fe);
          ge_clear := least(ge_clear, greatest(0, (ge_len - ge_w) / 2 - 2));
          for ge_k in 0..40 loop
            ge_f := (ge_clear + ge_w / 2 + (ge_len - 2 * ge_clear - ge_w) * ge_k / 40.0) / ge_len;
            ge_c := st_lineinterpolatepoint(ge_fe, ge_f);
            ge_l := st_shortestline(st_boundary(P), ge_c);
            ge_s := st_length(ge_l) + 0.1 * abs(ge_f - 0.5) * ge_len;
            if ge_best is null or ge_s < ge_best then ge_best := ge_s; ge_best_l := ge_l; ge_best_c := ge_c; end if;
          end loop;
          if st_length(ge_best_l) >= 3 then
            -- from the plate to the parcel line, carried a foot past it so it meets the street edge, square ends
            ge_dx := st_x(st_endpoint(ge_best_l)) - st_x(st_startpoint(ge_best_l)); ge_dy := st_y(st_endpoint(ge_best_l)) - st_y(st_startpoint(ge_best_l));
            ge_n := greatest(sqrt(ge_dx * ge_dx + ge_dy * ge_dy), 0.001);
            ge_line := st_makeline(st_startpoint(ge_best_l), st_setsrid(st_makepoint(st_x(st_endpoint(ge_best_l)) + ge_dx / ge_n, st_y(st_endpoint(ge_best_l)) + ge_dy / ge_n), 2274));
            apron := st_collectionextract(st_intersection(st_difference(st_buffer(ge_line, ge_w / 2, 'endcap=flat'), P), st_buffer(g, 1)), 3);
          else
            -- the plate stands on the street line: a curb cut across the walk toward the street
            ge_l := st_shortestline(ge_best_c, ge_pl);
            ge_line := st_linesubstring(ge_l, 0, least(1, 10 / greatest(st_length(ge_l), 0.001)));
            apron := st_collectionextract(st_difference(st_buffer(ge_line, ge_w / 2, 'endcap=flat'), P), 3);
          end if;
          if apron is not null and not st_isempty(apron) then flags := flags || '"garage_entry_on_primary_frontage"'::jsonb; end if;
        end if;
      exception when others then apron := null;
      end;
    end if;
    if apron is null or st_isempty(apron) then
      apron := st_buffer(st_shortestline(st_boundary(P), sts), (cfg->>'drive_width_ft')::numeric / 2, 'endcap=flat');
      apron := st_collectionextract(st_intersection(st_difference(apron, P), st_buffer(g, 1)), 3);
    end if;
  end if;

  -- the courtyard pool (podium_courtyard_pool)
  declare cp_pool geometry; cp_in geometry; cp_c geometry; cp_env geometry; cp_ang numeric; cp_w numeric; cp_d numeric; cp_k int; cp_t int;
    cp_rect geometry; cp_i int; cp_host text := null; cp_geo geometry; cp_court geometry;
    cp_clear numeric := coalesce(nullif(cfg->>'pool_deck_clear_ft', '')::numeric, 12);
  begin
    if coalesce((cfg->>'courtyard_pool')::boolean, false) then
      for cp_i in -1 .. jsonb_array_length(pockets) - 1 loop
        exit when cp_pool is not null;
        if cp_i = -1 then cp_court := court; else
          begin cp_court := st_setsrid(st_geomfromgeojson(((pockets->cp_i->'geom_2274') - 'crs')::text), 2274); exception when others then cp_court := null; end;
        end if;
        continue when cp_court is null or st_isempty(cp_court);
        cp_in := st_buffer(cp_court, -cp_clear);
        continue when cp_in is null or st_isempty(cp_in) or st_area(cp_in) < 24 * 14;
        cp_c := (st_maximuminscribedcircle(cp_in)).center;
        -- the court's long axis: the longest side of its oriented envelope
        cp_env := st_exteriorring(st_orientedenvelope(cp_court));
        cp_ang := case when st_distance(st_pointn(cp_env, 1), st_pointn(cp_env, 2)) >= st_distance(st_pointn(cp_env, 2), st_pointn(cp_env, 3))
          then atan2(st_y(st_pointn(cp_env, 2)) - st_y(st_pointn(cp_env, 1)), st_x(st_pointn(cp_env, 2)) - st_x(st_pointn(cp_env, 1)))
          else atan2(st_y(st_pointn(cp_env, 3)) - st_y(st_pointn(cp_env, 2)), st_x(st_pointn(cp_env, 3)) - st_x(st_pointn(cp_env, 2))) end;
        cp_w := coalesce(nullif(cfg->>'pool_deck_w_ft', '')::numeric, 60); cp_d := coalesce(nullif(cfg->>'pool_deck_d_ft', '')::numeric, 30);
        for cp_k in 0 .. 8 loop
          exit when cp_pool is not null or cp_w < 24 or cp_d < 14;
          -- along the long axis first, then across it
          for cp_t in 0 .. 1 loop
            cp_rect := st_rotate(st_makeenvelope(st_x(cp_c) - cp_w / 2, st_y(cp_c) - cp_d / 2, st_x(cp_c) + cp_w / 2, st_y(cp_c) + cp_d / 2, 2274), cp_ang + cp_t * pi() / 2, cp_c);
            if st_within(cp_rect, cp_in) then cp_pool := cp_rect; exit; end if;
          end loop;
          cp_w := cp_w * 0.88; cp_d := greatest(14, cp_d * 0.92);
        end loop;
        if cp_pool is not null then
          cp_geo := st_collectionextract(st_makevalid(st_difference(cp_court, cp_pool)), 3);
          if cp_i = -1 then court := cp_geo; aC := st_area(court)::numeric; cp_host := 'podium_deck_courtyard';
          else
            pockets := jsonb_set(pockets, array[cp_i::text], (pockets->cp_i) || jsonb_build_object('geom_2274', st_asgeojson(cp_geo)::jsonb,
              'geom', st_asgeojson(st_transform(cp_geo, 4326))::jsonb, 'area_sqft', round(st_area(cp_geo)::numeric)));
            cp_host := 'at_grade_courtyard';
          end if;
        end if;
      end loop;
      if cp_pool is not null then
        flags := flags || jsonb_build_array('courtyard_pool_in_' || cp_host);
        pool_amenity := jsonb_build_array(jsonb_build_object('name', 'Pool deck', 'role', 'courtyard_pool', 'host', cp_host,
          'area_sqft', round(st_area(cp_pool)::numeric), 'geom_2274', st_asgeojson(cp_pool)::jsonb, 'geom', st_asgeojson(st_transform(cp_pool, 4326))::jsonb));
      end if;
    end if;
  exception when others then cp_pool := null;
  end;
  out := jsonb_build_object('parcel_ogc_fid', p_ogc_fid, 'typology', p_typology, 'seed', p_seed, 'context_id', ctx,
    'generator_version', 'podium_v1', 'design_source', 'podium drafter v1 (structured parking in the building)',
    -- one record per building piece, each standing over the garage (the app draws the podium levels as parking);
    -- the garage under the deck courtyard is part of the podium and shows through the deck green
    'buildings', (select coalesce(jsonb_agg(jsonb_build_object('structure_id', coalesce(q.path[1], 1), 'role', 'residential_over_podium', 'stories', stories,
         'residential_levels', res_lv, 'podium_levels', pod_lv, 'over_garage', true,
         'footprint_sqft', round(st_area(q.geom)::numeric), 'gsf', round(gsf * st_area(q.geom)::numeric / aR),
         'geom_2274', st_asgeojson(q.geom)::jsonb, 'geom', st_asgeojson(st_transform(q.geom, 4326))::jsonb) order by q.path[1]), '[]'::jsonb)
       from st_dump(R) q),
    'parking', jsonb_build_object('bays', '[]'::jsonb, 'structured', true, 'stalls', stalls, 'stalls_required', legal, 'market_target', target,
       'ground_level_stalls', ground, 'levels_below_grade', below, 'stalls_per_level', per_lv, 'strategy', 'podium_garage',
       'legal_basis', case when uzo then 'Urban Zoning Overlay: no minimum (Metro 2022); stalls toward market ratio ' || ratio else 'Table 17.20.030 minimum at ratio ' || ratio end),
    'drives', case when apron is not null and not st_isempty(apron) then jsonb_build_array(jsonb_build_object('role', 'garage_entry',
       'geom_2274', st_asgeojson(apron)::jsonb, 'geom', st_asgeojson(st_transform(apron, 4326))::jsonb)) else '[]'::jsonb end,
    'greens', case when court is not null then jsonb_build_array(jsonb_build_object('role', 'podium_deck_courtyard', 'area_sqft', round(aC),
       'geom_2274', st_asgeojson(court)::jsonb, 'geom', st_asgeojson(st_transform(court, 4326))::jsonb)) else '[]'::jsonb end || pockets,
    'metrics', jsonb_build_object('units', units, 'gsf', round(gsf), 'stories', stories, 'stalls', stalls, 'stalls_required', legal,
       'far', round(gsf / lot, 2), 'building_coverage_pct', round(100 * aP / lot, 1), 'unit_gsf', ugsf, 'parking_limited', parking_limited, 'uzo', uzo),
    'plan_basis', format('%s GSF podium plan @ %s st (%s over %s podium) · %s units @ ~%s GSF · %s/%s stalls (market target %s; %s below-grade level%s) · coverage %s%% · FAR %s · generator: podium_v1',
       round(gsf), stories, res_lv, pod_lv, units, round(ugsf), stalls, legal, target, below, case when below = 1 then '' else 's' end, round(100 * aP / lot), round(gsf / lot, 2)),
    'flags', flags, 'rules', jsonb_build_object('front_setback_ft', hc->'front_setback_ft'));
  if jsonb_array_length(pool_amenity) > 0 then out := out || jsonb_build_object('amenity', pool_amenity); end if;
  return out;
end $function$;
