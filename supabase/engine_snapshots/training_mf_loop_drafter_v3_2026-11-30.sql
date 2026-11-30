-- Training only, not live. Loop drafter v3 (street row + one drive loop), 2026-11-30. See docs/progress/2026-11-30-mf-loop-drafter-draft.md

CREATE OR REPLACE FUNCTION training.fn_mf_loop_plan(p_ogc_fid integer, p_context_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
-- 2026-11-30 loop drafter v0 (training only, not live). Garden-style: buildings / parking ring / buildings, repeated inward from the lot line,
-- an entry drive from the street through the rings, clubhouse and pool on the entry drive inside the site, dog park in the far open land.
declare fcfg jsonb := (select value from training.ai_config where key = 'mf_frontage_drafter'); lcfg jsonb := (select value from training.ai_config where key = 'mf_loop_drafter');
  amcfg jsonb := fn_mf_amenity_cfg(); sbal jsonb := fn_mf_site_balance_cfg();
  ctx uuid := p_context_id; b jsonb; hc jsonb; mp jsonb; up jsonb; pk jsonb; mbo jsonb; frj jsonb;
  g geometry; E geometry; fe geometry; sts geometry; lot numeric; Db numeric; sd numeric; sw numeric; ai numeric; walk numeric; edge numeric; bmin numeric; bmax numeric; bgap numeric; front numeric;
  stories int; tgt numeric; umin numeric; umax numeric; dcap int; covcap numeric; impcap numeric; pcap numeric; omin numeric; tol numeric := (lcfg->>'ring_simplify_ft')::numeric;
  pat text; nr int; r int; off numeric; ring geometry; al geometry; p0 geometry; p1 geometry; spine geometry; spl geometry; gpark geometry;
  bl geometry[]; bln geometry[]; bband int[]; kl geometry[]; kn int[]; ad geometry[]; rec record; ok boolean; i int; j int;
  fp numeric; gsf numeric; stl int; u int; a numeric; need int; fixed numeric; uj jsonb; st_used int; best jsonb; bestu int := -1; cand jsonb;
  cl geometry; pl geometry; dg geometry; cw numeric; pw numeric; L numeric; hostln geometry; hosti int; amen jsonb; dogj jsonb; q geometry; gB geometry; gD geometry; gK geometry; gG geometry; left_over geometry;
  blds jsonb; bays jsonb; drv jsonb; flags jsonb; out jsonb; t0 timestamptz := clock_timestamp(); am_on boolean; d1 numeric; d2 numeric; E0 geometry; nvx int; bestfixed numeric; sbl geometry[] := '{}'; sbln geometry[] := '{}'; sbb int[] := '{}'; Es geometry; offl geometry; srerr text; srn int; sgn int; sc int; sdep numeric; fex geometry; onst boolean[]; blen numeric := (lcfg->>'bar_len_max_ft')::numeric; lspread numeric := (lcfg->>'bar_len_spread_min_ft')::numeric; covt numeric := (lcfg->>'coverage_typical')::numeric; rj int[];
begin
  if ctx is null then ctx := (fn_compile_planner_context(p_ogc_fid, 'multifamily', '{}'::jsonb)->>'context_id')::uuid; end if;
  b := fn_get_planner_solver_brief(ctx, p_ogc_fid)->'solver_brief';
  if b is null then return jsonb_build_object('error', 'no solver brief'); end if;
  hc := b->'hard_constraints'; mp := b->'massing_program'; up := b->'unit_program'; pk := b->'parking'; mbo := coalesce(mp->'max_buildout', b->'max_buildout');
  select (select dd.geom from st_dump(geom_2274) dd order by st_area(dd.geom) desc limit 1) into g from parcels where ogc_fid = p_ogc_fid;
  if g is null then return jsonb_build_object('error', 'no parcel'); end if;
  lot := st_area(g)::numeric;
  walk := (fcfg->>'walk_ft')::numeric; edge := (fcfg->>'parking_edge_buffer_ft')::numeric; bmin := (fcfg->>'bar_min_ft')::numeric; bmax := (fcfg->>'bar_max_ft')::numeric; bgap := (fcfg->>'bar_gap_ft')::numeric;
  frj := fn_parcel_frontage(p_ogc_fid);
  if jsonb_typeof(frj->'streets_geom_2274') = 'object' then sts := st_setsrid(st_geomfromgeojson((frj->'streets_geom_2274')::text), 2274); end if;
  if jsonb_typeof(frj->'segments') = 'array' then
    select z.sgm into fe from (select (select d.geom from st_dump(st_linemerge(st_setsrid(st_geomfromgeojson((s->'geom_2274')::text), 2274))) d order by st_length(d.geom) desc limit 1) sgm from jsonb_array_elements(frj->'segments') s where jsonb_typeof(s->'geom_2274') = 'object') z order by st_length(z.sgm) desc limit 1;
  end if;
  if fe is null and jsonb_typeof(b#>'{geometry,front_edge_2274}') = 'object' and not coalesce((b#>>'{geometry,front_edge_is_placeholder}')::boolean, false) then
    fe := (select d.geom from st_dump(st_linemerge(st_setsrid(st_geomfromgeojson((b#>'{geometry,front_edge_2274}')::text), 2274))) d order by st_length(d.geom) desc limit 1); end if;
  if fe is null then return jsonb_build_object('error', 'loop_plan_needs_a_street_edge'); end if;
  sts := coalesce(sts, fe);
  if jsonb_typeof(b#>'{geometry,buildable_envelope}') = 'object' then E := st_transform(st_setsrid(st_geomfromgeojson((b#>'{geometry,buildable_envelope}')::text), 4326), 2274); end if;
  E := training.fn_inset(st_intersection(coalesce(E, g), st_buffer(g, -edge)), 0);
  E0 := E;
  if E is null then return jsonb_build_object('error', 'no buildable envelope'); end if;
  gpark := st_buffer(g, -edge + 0.5, 'join=mitre');
  Db := coalesce(nullif(mp->>'per_leg_depth_ft','')::numeric, nullif(up->>'implied_bar_depth_ft','')::numeric);
  sd := (pk->>'stall_depth_ft')::numeric; sw := (pk->>'stall_width_ft')::numeric; ai := (pk->>'aisle_width_ft')::numeric;
  front := nullif(hc->>'front_setback_ft','')::numeric; stories := nullif(mp->>'stories','')::int; tgt := coalesce(nullif(mp->>'target_gsf','')::numeric, nullif(mbo->>'max_gsf','')::numeric);
  umin := nullif(mbo->>'unit_gsf_min','')::numeric; umax := nullif(mbo->>'unit_gsf_max','')::numeric;
  if Db is null or sd is null or sw is null or ai is null or stories is null or tgt is null or umin is null or umax is null or bgap is null then return jsonb_build_object('error', 'loop_plan_brief_incomplete'); end if;
  dcap := coalesce(nullif(b#>>'{entitlement_capacity,max_units}','')::int, case when nullif(hc->>'max_density_du_acre','') is not null then floor((hc->>'max_density_du_acre')::numeric * lot / 43560.0)::int end);
  covcap := lot * coalesce(nullif(hc->>'max_building_coverage_pct','')::numeric, nullif(hc->>'max_coverage_pct','')::numeric, 100) / 100.0;
  impcap := coalesce(nullif(hc->>'max_impervious_sqft','')::numeric, lot);
  if coalesce((sbal->>'enabled')::boolean, false) then pcap := (sbal->>'pave_share_max')::numeric * lot; omin := (sbal->>'open_share_min')::numeric; end if;
  p0 := st_lineinterpolatepoint(fe, 0.5);

  -- v2 street row: buildings along the street at the front setback, either side of the entry drive; the loop is laid out behind them
  Es := E0;
  begin
    if not coalesce((lcfg->>'street_row')::boolean, false) then raise exception 'street row off (mf_loop_drafter.street_row)'; end if;
    -- every street run gets a row; the building line is the first one, from the front setback inward, on which a building fits (same scan as the frontage drafter)
    for fex in select z.sgm from (select (select d.geom from st_dump(st_linemerge(st_setsrid(st_geomfromgeojson((x->'geom_2274')::text), 2274))) d order by st_length(d.geom) desc limit 1) sgm
                 from jsonb_array_elements(case when jsonb_typeof(frj->'segments') = 'array' then frj->'segments' else '[]'::jsonb end) x where jsonb_typeof(x->'geom_2274') = 'object') z where st_length(z.sgm) >= bmin
               union all select fe where jsonb_typeof(frj->'segments') is distinct from 'array' loop
      sgn := case when st_contains(g, st_lineinterpolatepoint((select d.geom from st_dump(st_offsetcurve(fex, coalesce(front, 0) + Db / 2)) d order by st_length(d.geom) desc limit 1), 0.5)) then 1 else -1 end;
      srn := cardinality(sbl);
      for sc in 0..floor((fcfg->>'front_scan_ft')::numeric / 2)::int loop
        sdep := coalesce(front, 0) + sc * 2;
        offl := st_intersection(st_offsetcurve(fex, sgn * (sdep + Db / 2)), st_buffer(E0, -(Db / 2 - 1), 'join=mitre'));
        offl := st_difference(offl, st_buffer(p0, ai / 2 + walk + sdep + Db / 2 + 1));   -- the entry drive passes here
        continue when offl is null or st_isempty(offl);
        for rec in select rr.* from st_dump(st_collectionextract(offl, 2)) d, training.fn_ring_rects(st_simplify(d.geom, tol), Db / 2, bmin, blen, bgap, 0) rr where st_length(d.geom) >= bmin loop
          if st_contains(st_buffer(E0, 1), rec.rect) and st_distance(rec.rect, sts) >= coalesce(front, 0) - 1 and (cardinality(sbl) = 0 or st_distance(rec.rect, st_collect(sbl)) >= bgap - 1) then sbl := sbl || rec.rect; sbln := sbln || rec.ln; sbb := sbb || 0; end if;
        end loop;
        exit when cardinality(sbl) > srn;
      end loop;
      if cardinality(sbl) > srn then Es := coalesce(training.fn_inset(st_difference(Es, st_buffer(fex, sdep + Db + walk, 'endcap=flat')), 0), Es); end if;
    end loop;
  exception when others then sbl := '{}'; sbln := '{}'; sbb := '{}'; Es := E0; srerr := sqlerrm; end;
  srn := cardinality(sbl);
  for nvx in select (x#>>'{}')::int from jsonb_array_elements(lcfg->'ring_vertices_options') x loop
  E := training.fn_inset(st_simplifypolygonhull(Es, least(1.0, nvx::numeric / greatest(st_npoints(Es), 1))::float8, false), 0);
  continue when E is null;
  foreach pat in array array['A', 'B'] loop
   for nr in 1..(lcfg->>'rings_max')::int loop
    bl := sbl; bln := sbln; bband := sbb; kl := '{}'; kn := '{}'; ad := '{}'; off := 0; spl := null; p1 := p0; ok := true;
    for r in 1..nr loop
      if not (pat = 'B' and r = 1) then
        ring := st_exteriorring(training.fn_inset(E, off + Db / 2));
        for rec in select * from training.fn_ring_rects(ring, Db / 2, bmin, blen, bgap, Db / 2 + bgap / 2) loop bl := bl || rec.rect; bln := bln || rec.ln; bband := bband || (2 * r - 1); end loop;
        off := off + Db + walk;
      end if;
      al := st_exteriorring(training.fn_inset(E, off + sd + ai / 2));
      if al is null or st_length(al) < 4 * (ai + 2 * sd) then ok := (r > 1); exit; end if;
      for rec in select * from training.fn_ring_rects(st_exteriorring(training.fn_inset(E, off + sd / 2)), sd / 2, sw * (lcfg->>'stall_run_min_stalls')::int, 100000, 0, sd) loop kl := kl || rec.rect; kn := kn || floor(st_length(rec.ln) / sw)::int; end loop;
      for rec in select (dp).path[1] o, (dp).geom pt, lead((dp).geom) over (order by (dp).path[1]) nx from st_dumppoints(al) dp loop
        continue when rec.nx is null; ad := ad || st_buffer(st_makeline(rec.pt, rec.nx), ai / 2, 'endcap=round'); end loop;
      for rec in select * from training.fn_ring_rects(st_exteriorring(training.fn_inset(E, off + sd + ai + sd / 2)), sd / 2, sw * (lcfg->>'stall_run_min_stalls')::int, 100000, 0, sd) loop kl := kl || rec.rect; kn := kn || floor(st_length(rec.ln) / sw)::int; end loop;
      -- entry drive: street to the first ring, then ring to ring
      q := st_makeline(p1, st_closestpoint(al, p1)); spl := case when spl is null then q else st_collect(spl, q) end; p1 := st_closestpoint(al, p1);
      off := off + sd + ai + sd + walk;
      ring := st_exteriorring(training.fn_inset(E, off + Db / 2));
      for rec in select * from training.fn_ring_rects(ring, Db / 2, bmin, blen, bgap, Db / 2 + bgap / 2) loop bl := bl || rec.rect; bln := bln || rec.ln; bband := bband || (2 * r); end loop;
      off := off + Db + bgap;
    end loop;
    continue when not ok or spl is null or cardinality(ad) = 0;
    spine := st_buffer(spl, ai / 2, 'endcap=flat join=round');
    -- keep what fits: buildings inside the envelope, clear of the entry drive and of each other; stalls inside the lot, clear of buildings and the entry drive
    declare kb geometry[] := '{}'; kbl geometry[] := '{}'; kbb int[] := '{}'; ks geometry[] := '{}'; ksn int[] := '{}'; au geometry := st_unaryunion(st_collect(ad)); acc geometry;
    begin
      acc := null; rj := array[0,0,0,0,0];
      for i in 1..cardinality(bl) loop
        if not st_contains(st_buffer(case when bband[i] = 0 then E0 else E end, 1), bl[i]) then rj[1] := rj[1] + 1; continue; end if;
        if st_distance(bl[i], spl) < ai / 2 + walk then rj[2] := rj[2] + 1; continue; end if;
        if bband[i] <> 0 and st_distance(bl[i], au) < sd + walk - 2 then rj[3] := rj[3] + 1; continue; end if;
        if bband[i] <> 0 and st_distance(bl[i], au) > sd + walk + 2 then rj[4] := rj[4] + 1; continue; end if;
        if bband[i] = 0 and st_distance(bl[i], au) < walk then rj[3] := rj[3] + 1; continue; end if;
        if acc is not null and st_distance(bl[i], acc) < bgap - 1 then rj[5] := rj[5] + 1; continue; end if;
        kb := kb || bl[i]; kbl := kbl || bln[i]; kbb := kbb || bband[i]; acc := case when acc is null then bl[i] else st_union(acc, bl[i]) end;
      end loop;
      continue when cardinality(kb) = 0;
      gK := null;
      for i in 1..cardinality(kl) loop
        continue when not st_contains(gpark, kl[i]) or st_distance(kl[i], spl) < ai / 2 or st_distance(kl[i], acc) < walk - 1 or st_intersects(st_buffer(kl[i], -0.5), au);
        continue when gK is not null and st_intersects(st_buffer(kl[i], -0.5), gK);

        ks := ks || kl[i]; ksn := ksn || kn[i]; gK := case when gK is null then kl[i] else st_union(gK, kl[i]) end;
      end loop;
      stl := coalesce((select sum(x) from unnest(ksn) x), 0);
      continue when stl = 0;
      gD := st_union(au, spine); fixed := st_area(gD); fp := (select sum(st_area(x)) from unnest(kb) x);
      continue when pcap is not null and pcap - fixed < sw * sd;
      gsf := least(least(fp, covcap) * stories, tgt);
      uj := fn_mf_units_for_program('multifamily', gsf, case when pcap is null then stl else least(stl, floor((pcap - fixed) / (sw * sd))::int) end, umin, umax, dcap, stories, fixed, sw * sd, impcap);
      continue when uj is null;
      u := (uj->>'u')::int;
      if u > bestu or (u = bestu and fixed < bestfixed) then bestu := u; bestfixed := fixed;
        best := jsonb_build_object('pat', pat, 'nr', nr, 'u', u, 'a', uj->'a', 'need', uj->'need', 'stl', stl,
          'kb', (select jsonb_agg(st_astext(x)) from unnest(kb) x), 'kbl', (select jsonb_agg(st_astext(x)) from unnest(kbl) x), 'kbb', to_jsonb(kbb),
          'ks', (select jsonb_agg(st_astext(x)) from unnest(ks) x), 'ksn', to_jsonb(ksn), 'ad', (select jsonb_agg(st_astext(x)) from unnest(ad) x), 'spine', st_astext(spine), 'spl', st_astext(spl), 'dbg', jsonb_build_object('bars_tried', cardinality(bl), 'bars_kept', cardinality(kb), 'rej_env_spine_close_far_overlap', to_jsonb(rj), 'stall_runs_tried', cardinality(kl), 'stall_runs_kept', cardinality(ks), 'fp', round(fp), 'gsf', round(gsf), 'uj', uj));
      end if;
    end;
   end loop;
  end loop;
  end loop;
  if best is null then return jsonb_build_object('error', 'loop_plan_no_layout'); end if;

  -- draw the best
  u := (best->>'u')::int; a := (best->>'a')::numeric; need := (best->>'need')::int; st_used := stories; flags := jsonb_build_array('mf_loop_v2', 'pattern_' || (best->>'pat'), 'rings_' || (best->>'nr'));
  select array_agg(st_geomfromtext(x, 2274)) into bl from jsonb_array_elements_text(best->'kb') x; select array_agg(st_geomfromtext(x, 2274)) into bln from jsonb_array_elements_text(best->'kbl') x;
  select array_agg(x::int) into bband from jsonb_array_elements_text(best->'kbb') x;
  select array_agg(st_geomfromtext(x, 2274)) into kl from jsonb_array_elements_text(best->'ks') x; select array_agg(x::int) into kn from jsonb_array_elements_text(best->'ksn') x;
  select array_agg(st_geomfromtext(x, 2274)) into ad from jsonb_array_elements_text(best->'ad') x; spine := st_geomfromtext(best->>'spine', 2274); spl := st_geomfromtext(best->>'spl', 2274);
  p1 := st_endpoint(st_geometryn(spl, 1));
  -- amenity: clubhouse and pool take the place of the inner-band building nearest the entry drive's arrival at the first ring
  am_on := coalesce((amcfg->>'enabled')::boolean, false) and u >= (amcfg#>>'{garden,min_homes}')::int; amen := '[]'::jsonb;
  if am_on then
    cw := round((amcfg#>>'{garden,clubhouse_sf_max}')::numeric / Db); pw := round((amcfg#>>'{garden,pool_area_sf}')::numeric / Db);
    select o::int into hosti from unnest(bl) with ordinality t(x, o) where bband[o] = (select min(v) from unnest(bband) v where v > 0 and (v % 2 = 0 or best->>'pat' = 'B')) and st_length(bln[o]) >= cw + walk + pw order by st_distance(x, p1) limit 1;
    if hosti is null then select o::int into hosti from unnest(bl) with ordinality t(x, o) where st_length(bln[o]) >= cw + walk + pw order by (bband[o] = 0), st_distance(x, p1) limit 1; end if;
    if hosti is not null then
      hostln := bln[hosti]; L := st_length(hostln);
      if st_distance(st_startpoint(hostln), p1) > st_distance(st_endpoint(hostln), p1) then hostln := st_reverse(hostln); end if;
      cl := st_buffer(st_linesubstring(hostln, 0, cw / L), Db / 2, 'endcap=flat join=mitre');
      pl := st_buffer(st_linesubstring(hostln, (cw + walk) / L, (cw + walk + pw) / L), Db / 2, 'endcap=flat join=mitre');
      if L - (cw + walk + pw + walk) >= bmin then bl[hosti] := st_buffer(st_linesubstring(hostln, (cw + walk + pw + walk) / L, 1), Db / 2, 'endcap=flat join=mitre'); bln[hosti] := st_linesubstring(hostln, (cw + walk + pw + walk) / L, 1);
      else bl := bl[1:hosti - 1] || bl[hosti + 1:]; bln := bln[1:hosti - 1] || bln[hosti + 1:]; bband := bband[1:hosti - 1] || bband[hosti + 1:]; end if;
      fp := (select sum(st_area(x)) from unnest(bl) x);
      if fp * stories < u * a then need := ceil(need::numeric * floor(fp * stories / a) / u)::int; u := floor(fp * stories / a)::int; end if;
      flags := flags || '"clubhouse_on_entry_drive_v1"'::jsonb || '"pool_beside_clubhouse_v1"'::jsonb;
    end if;
  end if;
  -- no more building than the homes need: lower the buildings while open land allows, then drop the buildings farthest from the street
  fp := (select sum(st_area(x)) from unnest(bl) x);
  while st_used > 1 and fp * (st_used - 1) >= u * a and u * a / (st_used - 1) <= covt * lot and (omin is null or u * a / (st_used - 1) + st_area(st_union(st_unaryunion(st_collect(ad)), spine)) + need * sw * sd <= (1 - omin) * lot) loop st_used := st_used - 1; end loop;
  -- shorten every building by one factor about its middle (not under the short end of built lengths), so the homes stay spread round the loop
  if fp > u * a / st_used then
    select array_agg(st_distance(x, sts) <= coalesce(front, 0) + Db order by o) into onst from unnest(bl) with ordinality t(x, o);
    d1 := 0; d2 := 1;
    for j in 1..20 loop
      L := (d1 + d2) / 2;
      if (select sum(greatest(case when onst[o] then st_length(x) else least(st_length(x), lspread) end, st_length(x) * L) * Db) from unnest(bln) with ordinality t(x, o)) >= u * a / st_used then d2 := L; else d1 := L; end if;
    end loop;
    for i in 1..cardinality(bl) loop
      L := greatest(case when onst[i] then st_length(bln[i]) else least(st_length(bln[i]), lspread) end, st_length(bln[i]) * d2) / st_length(bln[i]);
      if L < 0.999 then bln[i] := st_linesubstring(bln[i], (1 - L) / 2, (1 + L) / 2); bl[i] := st_buffer(bln[i], Db / 2, 'endcap=flat join=mitre'); end if;
    end loop;
    fp := (select sum(st_area(x)) from unnest(bl) x);
  end if;
  loop
    select o::int into i from unnest(bl) with ordinality t(x, o) where fp - st_area(x) >= u * a / st_used order by st_distance(x, sts) desc limit 1;
    exit when i is null or cardinality(bl) <= 1;
    fp := fp - st_area(bl[i]); bl := bl[1:i - 1] || bl[i + 1:]; bln := bln[1:i - 1] || bln[i + 1:];
  end loop;
  gB := st_unaryunion(st_collect(bl));
  -- no more stalls than the homes need: drop the runs farthest from any building first
  stl := (select sum(x) from unnest(kn) x);
  loop
    select o::int into i from unnest(kl) with ordinality t(x, o) where stl - kn[o] >= need order by st_distance(x, gB) desc, st_distance(x, sts) desc limit 1;
    exit when i is null;
    stl := stl - kn[i]; kl := kl[1:i - 1] || kl[i + 1:]; kn := kn[1:i - 1] || kn[i + 1:];
  end loop;
  gK := st_unaryunion(st_collect(kl)); gD := st_union(st_unaryunion(st_collect(ad)), spine);
  blds := '[]'::jsonb; bays := '[]'::jsonb; drv := '[]'::jsonb;
  for i in 1..cardinality(bl) loop q := bl[i];
    blds := blds || jsonb_build_object('structure_id', i, 'role', case when st_distance(q, sts) <= coalesce(front, 20) + 60 then 'street_bar' else 'loop_bar' end, 'stories', st_used, 'footprint_sqft', round(st_area(q)::numeric), 'gsf', round(st_area(q)::numeric * st_used),
      'is_single_polygon', true, 'depth_ft', Db, 'geom_2274', st_asgeojson(q)::jsonb, 'geom', st_asgeojson(st_transform(q, 4326))::jsonb); end loop;
  for i in 1..cardinality(kl) loop q := kl[i];
    bays := bays || jsonb_build_object('stalls', kn[i], 'rows', 1, 'area_sqft', round(st_area(q)::numeric), 'geom_2274', st_asgeojson(q)::jsonb, 'geom', st_asgeojson(st_transform(q, 4326))::jsonb); end loop;
  for i in 1..cardinality(ad) loop q := st_intersection(ad[i], g);
    drv := drv || jsonb_build_object('kind', 'loop', 'name', 'Loop drive', 'lane_ft', ai, 'area_sqft', round(st_area(q)::numeric), 'geom_2274', st_asgeojson(q)::jsonb, 'geom', st_asgeojson(st_transform(q, 4326))::jsonb); end loop;
  q := st_intersection(st_buffer(st_collect(spl, st_makeline(st_closestpoint(sts, p0), p0)), ai / 2, 'endcap=flat join=round'), st_buffer(g, 2)); gD := st_union(gD, q);
  drv := drv || jsonb_build_object('kind', 'access', 'name', 'Entry drive', 'lane_ft', ai, 'area_sqft', round(st_area(q)::numeric), 'geom_2274', st_asgeojson(st_collectionextract(q, 3))::jsonb, 'geom', st_asgeojson(st_transform(st_collectionextract(q, 3), 4326))::jsonb);
  left_over := st_difference(st_buffer(g, -edge, 'join=mitre'), st_buffer(st_union(st_union(gB, gD), st_union(gK, coalesce(st_union(cl, pl), gK))), walk, 'join=mitre'));
  left_over := st_buffer(st_buffer(left_over, -(fcfg->>'green_min_width_ft')::numeric / 2, 'join=mitre'), (fcfg->>'green_min_width_ft')::numeric / 2, 'join=mitre');
  select st_union(d.geom) into gG from st_dump(st_collectionextract(st_makevalid(left_over), 3)) d where st_area(d.geom) >= (fcfg->>'green_min_sf')::numeric;
  if am_on and cl is not null then
    amen := jsonb_build_array(jsonb_build_object('name', 'Clubhouse', 'kind', 'amenity_building', 'stories', 1, 'area_sqft', round(st_area(cl)::numeric), 'geom_2274', st_asgeojson(cl)::jsonb, 'geom', st_asgeojson(st_transform(cl, 4326))::jsonb),
      jsonb_build_object('name', 'Pool court', 'kind', 'pool_area', 'outdoor', true, 'area_sqft', round(st_area(pl)::numeric), 'geom_2274', st_asgeojson(pl)::jsonb, 'geom', st_asgeojson(st_transform(pl, 4326))::jsonb));
    if gG is not null then
      dg := fn_mf_place_rect(gG, round((amcfg#>>'{garden,dog_park_sf}')::numeric / (amcfg#>>'{garden,dog_park_width_ft}')::numeric), (amcfg#>>'{garden,dog_park_width_ft}')::numeric, ai / 2, cl, true);
      if dg is not null then gG := st_difference(gG, dg); dogj := jsonb_build_object('role', 'dog_park', 'name', 'Dog park', 'area_sqft', round(st_area(dg)::numeric), 'geom_2274', st_asgeojson(dg)::jsonb, 'geom', st_asgeojson(st_transform(dg, 4326))::jsonb); end if;
    end if;
  end if;
  gsf := (select sum((x->>'gsf')::numeric) from jsonb_array_elements(blds) x);
  out := jsonb_build_object('parcel_ogc_fid', p_ogc_fid, 'typology', 'multifamily', 'seed', 1, 'context_id', ctx, 'generator_version', 'mf_loop_v0', 'design_source', 'loop drafter v0 (training)',
    'buildings', blds, 'drives', drv, 'amenity', amen,
    'parking', jsonb_build_object('bays', bays, 'stalls', stl, 'stalls_provided', stl, 'stalls_required', need, 'strategy', 'surface_on_loop_drive'),
    'greens', coalesce((select jsonb_agg(jsonb_build_object('role', 'common_green', 'name', 'Common green', 'area_sqft', round(st_area(d.geom)::numeric), 'geom_2274', st_asgeojson(d.geom)::jsonb, 'geom', st_asgeojson(st_transform(d.geom, 4326))::jsonb)) from st_dump(st_collectionextract(st_makevalid(gG), 3)) d where st_area(d.geom) >= (fcfg->>'green_min_sf')::numeric), '[]'::jsonb) || case when dogj is null then '[]'::jsonb else jsonb_build_array(dogj) end,
    'metrics', jsonb_build_object('units', u, 'units_est', u, 'gsf', round(gsf), 'gfa_sqft', round(gsf), 'stories', st_used, 'stalls', stl, 'stalls_required', need, 'unit_gsf', round(gsf / nullif(u, 0)),
      'coverage_pct', round(100 * gsf / st_used / lot, 1), 'pavement_sf_per_stall', round((st_area(gD) + st_area(gK)) / nullif(stl, 0))),
    'plan_basis', format('%s GSF loop plan @ %s st · %s units · %s/%s stalls · generator: mf_loop_v0', round(gsf), st_used, u, stl, need),
    'flags', flags, 'rules', jsonb_build_object('front_setback_ft', front), 'receipts', jsonb_build_object('street_row_bars', srn, 'street_row_error', srerr, 'dbg', best->'dbg', 'ms', round(extract(epoch from clock_timestamp() - t0) * 1000)));
  return out;
end $function$
;

CREATE OR REPLACE FUNCTION training.fn_ring_rects(p_ring geometry, p_half numeric, p_min numeric, p_max numeric, p_gap numeric, p_clear numeric)
 RETURNS TABLE(seg integer, ln geometry, rect geometry)
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
declare r record; L numeric; us numeric; n int; len numeric; i int; f0 numeric; f1 numeric; sg geometry;
begin
  if p_ring is null then return; end if;
  for r in select o, pt, lead(pt) over (order by o) nx from (select (dp).path[1] o, (dp).geom pt from st_dumppoints(p_ring) dp) q loop
    continue when r.nx is null; sg := st_makeline(r.pt, r.nx); L := st_length(sg); us := L - 2 * p_clear;
    continue when us < p_min;
    n := greatest(1, ceil((us + p_gap) / (p_max + p_gap))::int);
    while n > 1 and (us - (n - 1) * p_gap) / n < p_min loop n := n - 1; end loop;
    len := least((us - (n - 1) * p_gap) / n, p_max);
    for i in 0..n - 1 loop
      f0 := (p_clear + i * (len + p_gap)) / L; f1 := (p_clear + i * (len + p_gap) + len) / L;
      seg := r.o; ln := st_linesubstring(sg, f0, least(f1, 1)); rect := st_buffer(ln, p_half, 'endcap=flat join=mitre'); return next;
    end loop;
  end loop;
end $function$
;

CREATE OR REPLACE FUNCTION training.fn_inset(p geometry, d numeric)
 RETURNS geometry
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select (select x.geom from st_dump(st_collectionextract(st_makevalid(st_buffer(p, -d, 'join=mitre mitre_limit=2')), 3)) x where st_area(x.geom) > 1 order by st_area(x.geom) desc limit 1) $function$
;

-- config mf_loop_drafter
-- {"source": "2026-11-30 loop drafter v0 (owner: strategy reset; built complexes over 4 acres: 79% have a drive loop, buildings a median 33 ft from a drive, 54% parallel to it; pools inside the site beside a building). ring_simplify_ft, rings_max, stall_run_min_stalls: drafter settings. Bar depth, stall and aisle sizes, stories, home sizes and caps come from the planner solver brief; walk, edge buffer, bar length limits and bar gap from mf_frontage_drafter; pavement and open-land shares from mf_site_balance; amenity program from mf_amenity_program. v1: bar_len_max_ft / bar_len_spread_min_ft = 75th / 25th percentile building length, coverage_typical = median building share of the site, on built complexes over 4 acres (training.mf_vocab_bldg, buildings of 2,500 sf or more); ring_vertices_max: drafter setting. v1b: ring_vertices_options: the skeleton is tried at each outline detail (drafter setting); most homes wins, then least fixed pavement. street_row: buildings along the street ahead of the loop; off (2026-11-30: on the 40 sites it cut plans 29 to 25 and did not fix street frontage).", "rings_max": 3, "street_row": true, "bar_len_max_ft": 205, "coverage_typical": 0.179, "ring_simplify_ft": 8, "stall_run_min_stalls": 3, "bar_len_spread_min_ft": 131, "ring_vertices_options": [8, 12, 16, 24]}
