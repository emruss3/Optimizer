-- Training only, not live. Precedent fit v1, 2026-11-30. See docs/progress/2026-11-30-mf-precedent-fit.md
-- Library: training.mf_precedent_lib (built from training.mf_vocab_site / mf_vocab_bldg / mf_osm_feat).

CREATE OR REPLACE FUNCTION training.fn_mf_precedent_fit(p_ogc_fid integer, p_context_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare cfg jsonb := (select value from training.ai_config where key = 'mf_precedent_fit'); fcfg jsonb := (select value from training.ai_config where key = 'mf_frontage_drafter'); sbal jsonb := fn_mf_site_balance_cfg();
  ctx uuid := p_context_id; b jsonb; hc jsonb; mp jsonb; pk jsonb; mbo jsonb; frj jsonb; g geometry; E geometry; fe geometry; sts geometry; lot numeric;
  sd numeric; sw numeric; ai numeric; walk numeric; edge numeric; stories int; tgt numeric; umin numeric; umax numeric; dcap int; covcap numeric; impcap numeric; pcap numeric; stall_land numeric;
  azT float8; cT geometry; c record; s float8; v int; mx int; k int; tb geometry; td geometry; ts geometry; sc numeric; ntry int := 0; cands jsonb := '[]'::jsonb; cd jsonb;
  gB geometry; gD geometry; gK geometry; gG geometry; pool geometry; tp geometry; dl geometry; link geometry; rec record; q geometry; kl geometry[]; kn int[]; i int; stl int; fp numeric; gsf numeric; u int; a numeric; need int; uj jsonb; st_used int;
  blds jsonb; bays jsonb; drv jsonb; amen jsonb; gpark geometry; t0 timestamptz := clock_timestamp(); outp jsonb; bestp jsonb; bestu int := -1; L record;
begin
  if ctx is null then ctx := (fn_compile_planner_context(p_ogc_fid, 'multifamily', '{}'::jsonb)->>'context_id')::uuid; end if;
  b := fn_get_planner_solver_brief(ctx, p_ogc_fid)->'solver_brief';
  if b is null then return jsonb_build_object('error', 'no solver brief'); end if;
  hc := b->'hard_constraints'; mp := b->'massing_program'; pk := b->'parking'; mbo := coalesce(mp->'max_buildout', b->'max_buildout');
  select (select dd.geom from st_dump(geom_2274) dd order by st_area(dd.geom) desc limit 1) into g from parcels where ogc_fid = p_ogc_fid;
  if g is null then return jsonb_build_object('error', 'no parcel'); end if;
  lot := st_area(g)::numeric; walk := (fcfg->>'walk_ft')::numeric; edge := (fcfg->>'parking_edge_buffer_ft')::numeric;
  frj := fn_parcel_frontage(p_ogc_fid);
  if jsonb_typeof(frj->'streets_geom_2274') = 'object' then sts := st_setsrid(st_geomfromgeojson((frj->'streets_geom_2274')::text), 2274); end if;
  if jsonb_typeof(frj->'segments') = 'array' then
    select z.sgm into fe from (select (select d.geom from st_dump(st_linemerge(st_setsrid(st_geomfromgeojson((x->'geom_2274')::text), 2274))) d order by st_length(d.geom) desc limit 1) sgm from jsonb_array_elements(frj->'segments') x where jsonb_typeof(x->'geom_2274') = 'object') z order by st_length(z.sgm) desc limit 1;
  end if;
  if fe is null and jsonb_typeof(b#>'{geometry,front_edge_2274}') = 'object' and not coalesce((b#>>'{geometry,front_edge_is_placeholder}')::boolean, false) then
    fe := (select d.geom from st_dump(st_linemerge(st_setsrid(st_geomfromgeojson((b#>'{geometry,front_edge_2274}')::text), 2274))) d order by st_length(d.geom) desc limit 1); end if;
  if fe is null then return jsonb_build_object('error', 'precedent_fit_needs_a_street_edge'); end if;
  sts := coalesce(sts, fe);
  if jsonb_typeof(b#>'{geometry,buildable_envelope}') = 'object' then E := st_transform(st_setsrid(st_geomfromgeojson((b#>'{geometry,buildable_envelope}')::text), 4326), 2274); end if;
  E := st_intersection(coalesce(E, g), st_buffer(g, -edge));
  if E is null or st_isempty(E) then return jsonb_build_object('error', 'no buildable envelope'); end if;
  gpark := st_buffer(g, -edge + 0.5, 'join=mitre');
  sd := (pk->>'stall_depth_ft')::numeric; sw := (pk->>'stall_width_ft')::numeric; ai := (pk->>'aisle_width_ft')::numeric;
  stories := nullif(mp->>'stories','')::int; tgt := coalesce(nullif(mp->>'target_gsf','')::numeric, nullif(mbo->>'max_gsf','')::numeric);
  umin := nullif(mbo->>'unit_gsf_min','')::numeric; umax := nullif(mbo->>'unit_gsf_max','')::numeric;
  stall_land := (select nullif(mb#>>'{assumptions,stall_land_sf}', '')::numeric from (select fn_max_buildout(p_ogc_fid) mb) x);
  if sd is null or sw is null or ai is null or stories is null or tgt is null or umin is null or umax is null or stall_land is null then return jsonb_build_object('error', 'precedent_fit_brief_incomplete'); end if;
  dcap := coalesce(nullif(b#>>'{entitlement_capacity,max_units}','')::int, case when nullif(hc->>'max_density_du_acre','') is not null then floor((hc->>'max_density_du_acre')::numeric * lot / 43560.0)::int end);
  covcap := lot * coalesce(nullif(hc->>'max_building_coverage_pct','')::numeric, nullif(hc->>'max_coverage_pct','')::numeric, 100) / 100.0;
  impcap := coalesce(nullif(hc->>'max_impervious_sqft','')::numeric, lot);
  if coalesce((sbal->>'enabled')::boolean, false) then pcap := (sbal->>'pave_share_max')::numeric * lot; end if;
  cT := st_centroid(g);
  azT := (select st_azimuth(st_pointn(r, 1), st_pointn(r, 2)) + case when st_distance(st_pointn(r, 1), st_pointn(r, 2)) < st_distance(st_pointn(r, 2), st_pointn(r, 3)) then pi() / 2 else 0 end from (select st_exteriorring(st_orientedenvelope(g)) r) z);

  -- 1 score every precedent of similar size in its four placements (turned, mirrored)
  for c in select lb.* from training.mf_precedent_lib lb where lb.ar / lot between (cfg->>'area_ratio_min')::numeric and (cfg->>'area_ratio_max')::numeric
           order by (lb.nb >= (cfg->>'precedent_bldgs_min')::int) desc, abs(ln(lb.ar / lot)) limit (cfg->>'candidates')::int loop
    s := least(greatest(sqrt(lot / c.ar), (cfg->>'scale_min')::numeric), (cfg->>'scale_max')::numeric);
    for v in 0..3 loop
      mx := case when v >= 2 then -1 else 1 end; k := v % 2; ntry := ntry + 1;
      tb := training.fn_tx(c.bg, c.xr, c.yr, c.az, s, mx, azT, k, st_x(cT), st_y(cT));
      td := training.fn_tx(c.dl, c.xr, c.yr, c.az, s, mx, azT, k, st_x(cT), st_y(cT));
      ts := case when c.streets is not null then training.fn_tx(c.streets, c.xr, c.yr, c.az, s, mx, azT, k, st_x(cT), st_y(cT)) end;
      sc := (select coalesce(sum(st_area(d.geom)) filter (where st_contains(st_buffer(E, 2), d.geom)), 0) / lot from st_dump(tb) d)
            * (0.5 + 0.5 * st_length(st_intersection(td, g)) / nullif(st_length(td), 0))
            * (case when st_distance(td, fe) <= 60 then 1 else 0.7 end)
            * (case when ts is not null and st_distance(st_lineinterpolatepoint(fe, 0.5), ts) <= sqrt(lot) / 4 then (cfg->>'street_side_bonus')::numeric else 1 end);
      cands := cands || jsonb_build_object('pid', c.pid, 's', s, 'mx', mx, 'k', k, 'sc', sc);
    end loop;
  end loop;
  if jsonb_array_length(cands) = 0 then return jsonb_build_object('error', 'precedent_fit_no_precedent'); end if;

  -- 2 lay the best-fitting few out in full; keep the one that carries the most homes
  for cd in select x from jsonb_array_elements(cands) x where (x->>'sc')::numeric > 0 order by (x->>'sc')::numeric desc limit (cfg->>'top_tried_in_full')::int loop
    select * into L from training.mf_precedent_lib lb where lb.pid = cd->>'pid';
    s := (cd->>'s')::float8; mx := (cd->>'mx')::int; k := (cd->>'k')::int;
    tb := training.fn_tx(L.bg, L.xr, L.yr, L.az, s, mx, azT, k, st_x(cT), st_y(cT));
    td := training.fn_tx(L.dl, L.xr, L.yr, L.az, s, mx, azT, k, st_x(cT), st_y(cT));
    tp := case when L.pk is not null and not st_isempty(L.pk) then training.fn_tx(L.pk, L.xr, L.yr, L.az, s, mx, azT, k, st_x(cT), st_y(cT)) end;
    pool := case when L.pool is not null then training.fn_tx(L.pool, L.xr, L.yr, L.az, s, mx, azT, k, st_x(cT), st_y(cT)) end;
    select st_collect(d.geom) into gB from st_dump(tb) d where st_contains(st_buffer(E, 2), d.geom);
    continue when gB is null;
    dl := st_collectionextract(st_intersection(td, st_buffer(g, -edge - ai / 2)), 2);
    dl := (select st_collect(d.geom) from st_dump(dl) d where st_length(d.geom) >= ai and st_distance(d.geom, gB) >= ai / 2);
    continue when dl is null or st_isempty(dl);
    -- the way in: from the street to the nearest point of the drives that can be reached without crossing a building
    link := null;
    if st_distance(dl, fe) > 1 then
      select st_makeline(st_closestpoint(fe, (dp).geom), (dp).geom) into link from st_dumppoints(st_segmentize(dl, 40)) dp
        where not st_intersects(st_makeline(st_closestpoint(fe, (dp).geom), (dp).geom), st_buffer(gB, ai / 2 + walk)) order by st_distance((dp).geom, fe) limit 1;
      continue when link is null;
    end if;
    gD := st_intersection(st_buffer(st_collect(dl, coalesce(link, dl)), ai / 2, 'endcap=round join=round'), g);
    gD := st_difference(gD, st_buffer(gB, 1));
    kl := '{}'; kn := '{}'; gK := null;
    -- the precedent's own parking lots, where they land clear
    if tp is not null then
      for rec in select st_collectionextract(st_difference(st_intersection(d.geom, gpark), st_buffer(gB, walk)), 3) q from st_dump(tp) d loop
        continue when rec.q is null or st_isempty(rec.q) or st_area(rec.q) < 3 * stall_land;
        kl := kl || rec.q; kn := kn || floor(st_area(rec.q) / stall_land)::int; gK := case when gK is null then rec.q else st_union(gK, rec.q) end;
      end loop;
    end if;
    -- head-in stalls along the drives wherever the ground is free
    for rec in select rr.rect, rr.ln from st_dump(st_simplify(st_linemerge(st_unaryunion(dl)), 3)) d, generate_series(-1, 1, 2) side,
          lateral (select (x).geom og from st_dump(st_offsetcurve(d.geom, side * (ai / 2 + sd / 2))) x) o,
          lateral training.fn_ring_rects(o.og, sd / 2, sw * (cfg->>'stall_run_min_stalls')::int, sw * (cfg->>'stall_run_min_stalls')::int, 0, 0) rr
        where st_length(d.geom) >= sw * (cfg->>'stall_run_min_stalls')::int loop
      continue when not st_contains(gpark, rec.rect) or st_distance(rec.rect, gB) < walk - 1 or st_intersects(st_buffer(rec.rect, -1), gD);
      continue when gK is not null and st_intersects(st_buffer(rec.rect, -1), gK);
      kl := kl || rec.rect; kn := kn || floor(st_length(rec.ln) / sw)::int; gK := case when gK is null then rec.rect else st_union(gK, rec.rect) end;
    end loop;
    stl := coalesce((select sum(x) from unnest(kn) x), 0);
    continue when stl = 0;
    fp := st_area(gB); gsf := least(least(fp, covcap) * stories, tgt);
    uj := fn_mf_units_for_program('multifamily', gsf, case when pcap is null then stl else least(stl, greatest(floor((pcap - st_area(gD)::numeric) / (sw * sd))::int, 0)) end, umin, umax, dcap, stories, st_area(gD)::numeric, sw * sd, impcap);
    continue when uj is null;
    u := (uj->>'u')::int; a := (uj->>'a')::numeric; need := (uj->>'need')::int; st_used := stories;
    continue when u <= bestu;
    while st_used > 1 and fp * (st_used - 1) >= u * a loop st_used := st_used - 1; end loop;
    loop
      select o::int into i from unnest(kl) with ordinality t(x, o) where stl - kn[o] >= need order by st_distance(x, gB) desc limit 1;
      exit when i is null;
      stl := stl - kn[i]; kl := kl[1:i - 1] || kl[i + 1:]; kn := kn[1:i - 1] || kn[i + 1:];
    end loop;
    gK := st_unaryunion(st_collect(kl));
    blds := '[]'::jsonb; bays := '[]'::jsonb; drv := '[]'::jsonb; amen := '[]'::jsonb;
    for rec in select d.geom q, row_number() over () n from st_dump(gB) d loop
      blds := blds || jsonb_build_object('structure_id', rec.n, 'role', 'precedent_building', 'stories', st_used, 'footprint_sqft', round(st_area(rec.q)::numeric), 'gsf', round(st_area(rec.q)::numeric * st_used), 'is_single_polygon', true,
        'geom_2274', st_asgeojson(rec.q)::jsonb, 'geom', st_asgeojson(st_transform(rec.q, 4326))::jsonb); end loop;
    for i in 1..cardinality(kl) loop
      for rec in select d.geom q, st_area(d.geom) / nullif(st_area(kl[i]), 0) sh from st_dump(kl[i]) d loop
        bays := bays || jsonb_build_object('stalls', greatest(round(kn[i] * rec.sh), 1), 'rows', 1, 'area_sqft', round(st_area(rec.q)::numeric), 'geom_2274', st_asgeojson(rec.q)::jsonb, 'geom', st_asgeojson(st_transform(rec.q, 4326))::jsonb); end loop;
    end loop;
    for rec in select d.geom q from st_dump(st_collectionextract(gD, 3)) d where st_area(d.geom) > 50 loop
      drv := drv || jsonb_build_object('kind', 'drive', 'name', 'Drive', 'lane_ft', ai, 'area_sqft', round(st_area(rec.q)::numeric), 'geom_2274', st_asgeojson(rec.q)::jsonb, 'geom', st_asgeojson(st_transform(rec.q, 4326))::jsonb); end loop;
    if pool is not null then
      for rec in select st_buffer(d.geom, 10) q from st_dump(pool) d where st_contains(g, d.geom) and st_distance(d.geom, gB) > 1 loop
        amen := amen || jsonb_build_object('name', 'Pool court', 'kind', 'pool_area', 'outdoor', true, 'area_sqft', round(st_area(rec.q)::numeric), 'geom_2274', st_asgeojson(rec.q)::jsonb, 'geom', st_asgeojson(st_transform(rec.q, 4326))::jsonb); end loop;
    end if;
    gG := st_difference(st_buffer(g, -edge, 'join=mitre'), st_buffer(st_union(st_union(gB, gD), gK), walk, 'join=mitre'));
    gG := st_buffer(st_buffer(gG, -(fcfg->>'green_min_width_ft')::numeric / 2, 'join=mitre'), (fcfg->>'green_min_width_ft')::numeric / 2, 'join=mitre');
    bestu := u;
    bestp := jsonb_build_object('parcel_ogc_fid', p_ogc_fid, 'typology', 'multifamily', 'seed', 1, 'context_id', ctx, 'generator_version', 'mf_precedent_fit_v1', 'design_source', 'precedent fit v1 (training): real plan ' || L.pid,
      'buildings', blds, 'drives', drv, 'amenity', amen, 'parking', jsonb_build_object('bays', bays, 'stalls', stl, 'stalls_provided', stl, 'stalls_required', need, 'strategy', 'surface_along_drives'),
      'greens', coalesce((select jsonb_agg(jsonb_build_object('role', 'common_green', 'name', 'Common green', 'area_sqft', round(st_area(d.geom)::numeric), 'geom_2274', st_asgeojson(d.geom)::jsonb, 'geom', st_asgeojson(st_transform(d.geom, 4326))::jsonb)) from st_dump(st_collectionextract(st_makevalid(gG), 3)) d where st_area(d.geom) >= (fcfg->>'green_min_sf')::numeric), '[]'::jsonb),
      'metrics', jsonb_build_object('units', u, 'units_est', u, 'gsf', round(st_area(gB) * st_used), 'gfa_sqft', round(st_area(gB) * st_used), 'stories', st_used, 'stalls', stl, 'stalls_required', need),
      'plan_basis', format('precedent fit · %s units · %s/%s stalls · generator: mf_precedent_fit_v1', u, stl, need),
      'flags', jsonb_build_array('mf_precedent_fit_v1'), 'rules', jsonb_build_object('front_setback_ft', nullif(hc->>'front_setback_ft','')::numeric),
      'precedent', jsonb_build_object('pid', L.pid, 'source', L.src, 'fit_score', round((cd->>'sc')::numeric, 3), 'scale', round(s::numeric, 2), 'mirrored', mx = -1, 'turned', k = 1, 'precedent_acres', round((L.ar / 43560)::numeric, 1), 'placements_scored', ntry,
        'buildings_kept', jsonb_array_length(blds), 'buildings_in_precedent', L.nb, 'real_parking_lots', tp is not null));
  end loop;
  if bestp is null then return jsonb_build_object('error', 'precedent_fit_nothing_fits', 'placements_scored', ntry); end if;
  return bestp || jsonb_build_object('receipts', jsonb_build_object('ms', round(extract(epoch from clock_timestamp() - t0) * 1000)));
end $function$
;

CREATE OR REPLACE FUNCTION training.fn_tx(g geometry, xr double precision, yr double precision, azr double precision, s double precision, mx integer, azt double precision, k integer, xt double precision, yt double precision)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select st_translate(st_rotate(st_scale(st_rotate(st_translate(g, -xr, -yr), azr), s * mx, s), -azt + k * pi()), xt, yt) $function$
;

-- config mf_precedent_fit
-- {"source": "2026-11-30 precedent fit v0: all drafter settings (how different in size a precedent may be, how far it may be scaled, how many are tried). Stall and aisle sizes, stories, home sizes and caps come from the planner solver brief; walk and edge buffer from mf_frontage_drafter; pavement share from mf_site_balance. v0b: precedent_bldgs_min: a garden-style precedent has several buildings (drafter setting); fit is scored on the building area that lands inside the envelope as a share of the lot. v1: library training.mf_precedent_lib (built complexes + approved specific plans, non-holdout). street_side_bonus: a precedent turned so its street side meets this site's street scores higher; top_tried_in_full: the best-fitting few are laid out in full and the one with most homes kept (drafter settings).", "scale_max": 1.2, "scale_min": 0.85, "candidates": 20, "bldg_min_sf": 1500, "area_ratio_max": 1.7, "area_ratio_min": 0.6, "street_side_bonus": 1.25, "top_tried_in_full": 4, "precedent_bldgs_min": 5, "stall_run_min_stalls": 3}
