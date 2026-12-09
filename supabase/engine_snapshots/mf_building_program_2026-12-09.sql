-- Live source after release mf_building_program_2026-12-09 (owner 2026-12-09, 468 Ponder Pl: no small one-off buildings;
-- walk-ups vs elevators by cost; every building meets code). Exported from Supabase okxrvetbzpoazrybhcqj.

CREATE OR REPLACE FUNCTION public.fn_generate_mf_frontage_plan(p_ogc_fid integer, p_typology text DEFAULT 'multifamily'::text, p_seed integer DEFAULT 1, p_context_id uuid DEFAULT NULL::uuid, p_persist boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
-- 2026-11-27 frontage drafter v2. Draws to the layout rules instead of being checked against them afterwards:
--   a building bar on a street at the front setback; parking only behind the building line or beside the building,
--   in modules that sit against a building (parking_attached); one driveway, down a side lot line, so nothing is paved
--   between the building and its street (no_pavement_in_front); aisles double-loaded where depth allows (pavement_per_stall).
--   'behind': bar / parking / bar ... up the site.  'side': shallow lots, one parking module beside the bar, its aisle is the driveway.
--   Every street run is tried as the front. Per front the layout with the most homes wins; between fronts the design
--   checks decide (most homes, then fewest failed checks, then floor area). Program numbers come from the planner solver brief.
declare cfg jsonb := (select value from training.ai_config where key = 'mf_frontage_drafter');
  thr jsonb := (select value from training.ai_config where key = 'mf_design_check_thresholds');
  ctx uuid := p_context_id; b jsonb; hc jsonb; mp jsonb; up jsonb; pk jsonb; mbo jsonb; frj jsonb;
  g geometry; c geometry; fe geometry; sts geometry; env geometry; rot float8; lot numeric; frames geometry[] := '{}'; fi int;
  Gr geometry; Sr geometry; Fr geometry; So geometry; Eb geometry; Ep geometry; Gi geometry;
  Db numeric; sd numeric; sw numeric; ai numeric; walk numeric; edge numeric; bmin numeric; bmax numeric; front numeric; mdd numeric; mdh numeric;
  stories int; st_used int; hs jsonb; hg numeric; hs_applied boolean := false; tgt numeric; umin numeric; umax numeric; dcap int; covcap numeric; impcap numeric; pcap numeric; amcfg jsonb := fn_mf_amenity_cfg(); am_j jsonb; am_dog jsonb; am_cl geometry; am_pl geometry; am_dg geometry; am_rg geometry; am_slot geometry; am_cw numeric; am_pslot geometry; am_pw numeric; am_take numeric; am_o jsonb; am_on boolean := false; omin numeric := case when coalesce((fn_mf_site_balance_cfg()->>'enabled')::boolean, false) then (fn_mf_site_balance_cfg()->>'open_share_min')::numeric end; rowlen numeric; nb int; bgap numeric := (cfg->>'bar_gap_ft')::numeric;
  bp jsonb := public.fn_mf_building_program_cfg(); bp_lmin numeric := 0;
  rowfill boolean := false; pass int; bb int; wbb int; sw_ numeric; wsw_ numeric;
  rowfill_on boolean := case nullif(current_setting('mf.bar_row_fill', true), '') when 'on' then true when 'off' then false else coalesce((cfg->>'bar_row_fill')::boolean, false) end and (cfg->>'bar_gap_ft') is not null; kmax int; maxl int;
  xlo numeric; xhi numeric; yf numeric; ypmax numeric; ybmax numeric; y numeric; len numeric; bestlen numeric; yy numeric; i int; k int;
  stack jsonb[]; st jsonb; seqs jsonb[]; nx jsonb; sq jsonb; el jsonb; side text; capped boolean := false; pat text;
  a1 numeric; a2 numeric; r1 numeric; r2 numeric; xc numeric; ytop numeric; connr geometry; conn geometry; Ebc geometry; Epc geometry; Epu geometry; zone geometry;
  bars jsonb; mods jsonb; rws jsonb; ya numeric; aya numeric; ayb numeric; s1 numeric; s2 numeric; n int; ext numeric; rb numeric[];
  zx1 numeric; zx2 numeric; ax1 numeric; rx numeric[]; xx numeric; sgn int;
  fp numeric; gsf numeric; stl int; u int; a numeric; need int; pave numeric; aisle_area numeric; conn_area numeric; uj jsonb;
  best jsonb; cand jsonb; finals jsonb[] := '{}'; sdist numeric; bdist numeric; infront int; nseq int := 0; t0 timestamptz := clock_timestamp(); lasterr text := 'frontage_plan_no_layout';
  fpu numeric; exc numeric; cut numeric; j int; m jsonb; r jsonb; out jsonb; win jsonb; chk jsonb; wchk jsonb; flags jsonb;
  gB geometry; gD geometry; gK geometry; gGreen geometry; bays jsonb; blds jsonb; drv jsonb; q geometry; left_over geometry; dead numeric; pers jsonb; tpl text; uzo boolean; req int;
begin
  if ctx is null then ctx := (fn_compile_planner_context(p_ogc_fid, p_typology, '{}'::jsonb)->>'context_id')::uuid; end if;
  b := fn_get_planner_solver_brief(ctx, p_ogc_fid)->'solver_brief';
  if b is null then return jsonb_build_object('error', 'no solver brief'); end if;
  hc := b->'hard_constraints'; mp := b->'massing_program'; up := b->'unit_program'; pk := b->'parking'; mbo := coalesce(mp->'max_buildout', b->'max_buildout');
  select (select dd.geom from st_dump(geom_2274) dd order by st_area(dd.geom) desc limit 1) into g from parcels where ogc_fid = p_ogc_fid;
  if g is null then return jsonb_build_object('error', 'no parcel'); end if;
  lot := st_area(g)::numeric; c := st_centroid(g);
  uzo := coalesce((cfg->>'uzo_uncap_surface_homes')::boolean, false) and exists(select 1 from jurisdiction_overlay o where o.overlay_type = 'Urban Zoning Overlay' and st_intersects(st_transform(o.geom, 2274), st_pointonsurface(g)));
  walk := (cfg->>'walk_ft')::numeric; edge := (cfg->>'parking_edge_buffer_ft')::numeric; bmin := (cfg->>'bar_min_ft')::numeric; bmax := (cfg->>'bar_max_ft')::numeric;
  kmax := (cfg->>'modules_per_group_max')::int; maxl := (cfg->>'max_layouts')::int;
  -- fronts: the street runs on record (the same edges the design checks read), longest first
  frj := fn_parcel_frontage(p_ogc_fid);
  if jsonb_typeof(frj->'streets_geom_2274') = 'object' then sts := st_setsrid(st_geomfromgeojson((frj->'streets_geom_2274')::text), 2274); end if;
  if jsonb_typeof(frj->'segments') = 'array' then
    select coalesce(array_agg(gg order by st_length(gg) desc), '{}') into frames from (
      select (select d.geom from st_dump(st_linemerge(st_setsrid(st_geomfromgeojson((s->'geom_2274')::text), 2274))) d order by st_length(d.geom) desc limit 1) gg from jsonb_array_elements(frj->'segments') s where jsonb_typeof(s->'geom_2274') = 'object') z
      where st_length(gg) >= bmin;
  end if;
  frames := frames[1:(cfg->>'fronts_max')::int];
  -- the planner brief's front edge is tried too when it is not one of those runs
  if jsonb_typeof(b#>'{geometry,front_edge_2274}') = 'object' and not coalesce((b#>>'{geometry,front_edge_is_placeholder}')::boolean, false) then
    fe := (select d.geom from st_dump(st_linemerge(st_setsrid(st_geomfromgeojson((b#>'{geometry,front_edge_2274}')::text), 2274))) d order by st_length(d.geom) desc limit 1);
    if fe is not null and st_length(fe) >= bmin and not exists (select 1 from unnest(frames) f where st_hausdorffdistance(f, fe) < 10) then frames := array_append(frames, fe); end if;
  end if;
  if cardinality(frames) = 0 then return jsonb_build_object('error', 'frontage_plan_needs_a_street_edge'); end if;
  sts := coalesce(sts, st_collect(frames));
  if jsonb_typeof(b#>'{geometry,buildable_envelope}') = 'object' then
    env := st_transform(st_setsrid(st_geomfromgeojson((b#>'{geometry,buildable_envelope}')::text), 4326), 2274); end if;
  if env is null or st_isempty(env) then return jsonb_build_object('error', 'no buildable envelope'); end if;

  Db := coalesce(nullif(mp->>'per_leg_depth_ft','')::numeric, nullif(up->>'implied_bar_depth_ft','')::numeric);
  sd := (pk->>'stall_depth_ft')::numeric; sw := (pk->>'stall_width_ft')::numeric; ai := (pk->>'aisle_width_ft')::numeric;
  front := nullif(hc->>'front_setback_ft','')::numeric;
  stories := nullif(mp->>'stories','')::int; tgt := coalesce(nullif(mp->>'target_gsf','')::numeric, nullif(mbo->>'max_gsf','')::numeric);
  -- g70: a lower stories cap for the plan optimizer's alternatives (session setting mf.stories_max; never above the brief); the target scales with it
  if nullif(current_setting('mf.stories_max', true), '') is not null and stories is not null and current_setting('mf.stories_max', true)::int < stories then
    tgt := tgt * greatest(1, current_setting('mf.stories_max', true)::int) / stories; stories := greatest(1, current_setting('mf.stories_max', true)::int); end if;
  umin := nullif(mbo->>'unit_gsf_min','')::numeric; umax := nullif(mbo->>'unit_gsf_max','')::numeric;
  -- g60: average home size floor by distance to downtown (training.ai_config mf_home_size_by_location), inside the brief's band
  if coalesce(nullif(current_setting('mf.home_size_by_location', true), ''), case when (fn_mf_home_size_floor(p_ogc_fid)->>'enabled')::boolean then 'on' else 'off' end) = 'on' then
    umin := least(umax, greatest(umin, (fn_mf_home_size_floor(p_ogc_fid)->>'gross_sf')::numeric)); end if;
  if Db is null or sd is null or sw is null or ai is null or front is null or stories is null or tgt is null or umin is null or umax is null then
    return jsonb_build_object('error', 'frontage_plan_brief_incomplete'); end if;
  dcap := coalesce(nullif(b#>>'{entitlement_capacity,max_units}','')::int, case when nullif(hc->>'max_density_du_acre','') is not null then floor((hc->>'max_density_du_acre')::numeric * lot / 43560.0)::int end);
  -- g69 (owner 2026-11-30): homes sized to the market around the parcel, the building sized to the homes. Where the legal unit cap binds, the
  -- target is the capped homes at the market home size (fn_mf_market_home_size: rent comps over efficiency, kept inside the brief's band and its
  -- location floor), not the envelope filled at the top of the band. training.ai_config mf_unit_program.size_to_program; mf.size_to_program = off to compare.
  if coalesce((public.fn_mf_unit_program_cfg()->>'size_to_program')::boolean, false) and coalesce(nullif(current_setting('mf.size_to_program', true), ''), 'on') = 'on'
     and dcap is not null and dcap > 0 then
    hs := public.fn_mf_market_home_size(p_ogc_fid, case when stories >= 5 then 'mf_podium' else 'mf_garden' end);
    if coalesce((hs->>'available')::boolean, false) then
      hg := least(umax, greatest(umin, (hs->>'gross_sf')::numeric));
      if dcap * hg < tgt then tgt := dcap * hg; hs_applied := true; end if;
    end if;
  end if;
  if nullif(current_setting('mf.gsf_scale', true), '') is not null and current_setting('mf.gsf_scale', true)::numeric between 1 and 3 then
    tgt := tgt * current_setting('mf.gsf_scale', true)::numeric; end if;
  covcap := lot * coalesce(nullif(hc->>'max_building_coverage_pct','')::numeric, nullif(hc->>'max_coverage_pct','')::numeric, 100) / 100.0;
  impcap := coalesce(nullif(hc->>'max_impervious_sqft','')::numeric, lot);
  -- g64: drives and parking stay within the share of the site approved plans pave (training.ai_config mf_site_balance)
  pcap := case when coalesce((fn_mf_site_balance_cfg()->>'enabled')::boolean, false) then (fn_mf_site_balance_cfg()->>'pave_share_max')::numeric * lot end;
  mdd := sd + ai + sd; mdh := ai + sd;

  for pass in 0..(case when rowfill_on then 1 else 0 end) loop
  rowfill := (pass = 1);
  for fi in 1..cardinality(frames) loop
    fe := frames[fi]; best := null;
    -- frame: this street runs along +x at the bottom, the site rises in +y
    rot := st_azimuth(st_startpoint(fe), st_endpoint(fe)) - pi()/2;
    if st_y(st_centroid(st_rotate(g, rot, c))) < st_y(st_centroid(st_rotate(fe, rot, c))) then rot := rot + pi(); end if;
    Gr := st_rotate(g, rot, c); Sr := st_rotate(sts, rot, c); Fr := st_rotate(fe, rot, c);
    So := st_difference(Sr, st_buffer(Fr, 5)); if So is null or st_isempty(So) or st_length(So) < bmin then So := null; end if;
    Eb := st_collectionextract(st_makevalid(st_difference(st_rotate(env, rot, c), st_buffer(Sr, front))), 3);
    Gi := st_buffer(Gr, -edge, 'join=mitre');
    Ep := st_collectionextract(st_makevalid(st_difference(Gi, st_buffer(Sr, front))), 3);
    if Eb is null or st_isempty(Eb) or Ep is null or st_isempty(Ep) then lasterr := 'frontage_plan_no_room'; continue; end if;
    xlo := st_xmin(Gr); xhi := st_xmax(Gr); ypmax := st_ymax(Ep); ybmax := st_ymax(Eb);
    -- the front building line: the first line on which a bar gets (nearly) its best length
    bestlen := 0; yf := null;
    for i in 0..floor((cfg->>'front_scan_ft')::numeric / 2)::int loop
      yy := st_ymin(Eb) + i * 2;
      select coalesce(max(st_length(d.geom)), 0) into len from st_dump(fn_xfree(Eb, yy, yy + Db, xlo, xhi)) d;
      if len > bestlen then bestlen := len; end if;
    end loop;
    if bestlen < bmin then lasterr := 'frontage_plan_no_bar_fits'; continue; end if;
    for i in 0..floor((cfg->>'front_scan_ft')::numeric / 2)::int loop
      yy := st_ymin(Eb) + i * 2;
      select coalesce(max(st_length(d.geom)), 0) into len from st_dump(fn_xfree(Eb, yy, yy + Db, xlo, xhi)) d;
      if len >= bestlen * (cfg->>'front_fit_share')::numeric then yf := yy; exit; end if;
    end loop;

    -- template 'behind': bar on the street, then alternating parking groups and bars up the site
    seqs := '{}';
    stack := array[jsonb_build_object('y', yf + Db, 'last', 'B', 'np', 0, 'seq', jsonb_build_array(jsonb_build_object('t', 'B', 'ya', yf)))];
    while cardinality(stack) > 0 loop
      if cardinality(seqs) >= maxl then capped := true; exit; end if;
      st := stack[cardinality(stack)]; stack := stack[1:cardinality(stack) - 1];
      if (st->>'np')::int > 0 then seqs := array_append(seqs, st->'seq'); end if;
      y := (st->>'y')::numeric;
      if st->>'last' = 'B' then
        if y + walk + mdh <= ypmax then
          stack := array_append(stack, jsonb_build_object('y', y + walk + mdh, 'last', 'P', 'np', (st->>'np')::int + 1, 'seq', (st->'seq') || jsonb_build_object('t', 'H', 'ya', y + walk)));
        end if;
        for k in 1..kmax loop
          exit when y + walk + k * mdd > ypmax;
          nx := st->'seq';
          for i in 0..k - 1 loop nx := nx || jsonb_build_object('t', 'M', 'ya', y + walk + i * mdd); end loop;
          stack := array_append(stack, jsonb_build_object('y', y + walk + k * mdd, 'last', 'P', 'np', (st->>'np')::int + 1, 'seq', nx));
        end loop;
      elsif y + walk + Db <= ybmax then
        stack := array_append(stack, jsonb_build_object('y', y + walk + Db, 'last', 'B', 'np', st->'np', 'seq', (st->'seq') || jsonb_build_object('t', 'B', 'ya', y + walk)));
      end if;
    end loop;

    foreach sq in array seqs loop
      select max((e->>'ya')::numeric + case e->>'t' when 'M' then sd + ai else ai end) into ytop from jsonb_array_elements(sq) e where e->>'t' in ('M', 'H');
      foreach side in array array['L', 'R'] loop
        nseq := nseq + 1;
        select st_xmin(d.geom), st_xmax(d.geom) into a1, a2 from st_dump(fn_xfree(Ep, yf, ytop, xlo, xhi)) d order by st_length(d.geom) desc limit 1;
        continue when a1 is null or a2 - a1 < ai + walk + bmin;
        xc := case side when 'L' then a1 else a2 - ai end;
        connr := st_setsrid(st_makeenvelope(xc, st_ymin(Gr) - 1, xc + ai, ytop), 2274);
        conn := (select d.geom from st_dump(st_collectionextract(st_intersection(connr, Gr), 3)) d order by st_area(d.geom) desc limit 1);
        continue when conn is null or st_distance(conn, Fr) > (thr->>'street_touch_ft')::numeric;
        Ebc := st_difference(Eb, st_buffer(connr, walk, 'join=mitre')); Epc := st_difference(Ep, connr); Epu := st_union(Ep, connr);
        bars := '[]'::jsonb; mods := '[]'::jsonb; fp := 0; stl := 0; aisle_area := 0;
        for el in select * from jsonb_array_elements(sq) loop
          ya := (el->>'ya')::numeric;
          if el->>'t' = 'B' then
            select st_xmin(d.geom), st_xmax(d.geom) into r1, r2 from st_dump(fn_xfree(Ebc, ya, ya + Db, xlo, xhi)) d order by st_length(d.geom) desc limit 1;
            rowlen := coalesce(r2 - r1, 0); nb := 1;
            if rowfill then
              nb := greatest(1, ceil((rowlen + bgap) / (bmax + bgap))::int);
              while nb > 1 and (rowlen - (nb - 1) * bgap) / nb < bmin loop nb := nb - 1; end loop;
            end if;
            len := least((rowlen - (nb - 1) * bgap) / nb, bmax);
            if len < bmin then
              if jsonb_array_length(bars) = 0 then bars := null; exit; end if;
              continue;
            end if;
            for i in 0..nb - 1 loop
              if side = 'L' then bars := bars || jsonb_build_array(jsonb_build_array(r1 + i * (len + bgap), ya, r1 + i * (len + bgap) + len, ya + Db));
              else bars := bars || jsonb_build_array(jsonb_build_array(r2 - i * (len + bgap) - len, ya, r2 - i * (len + bgap), ya + Db)); end if;
            end loop;
            fp := fp + nb * len * Db;
          else
            if el->>'t' = 'M' then aya := ya + sd; rb := array[ya, ya + sd + ai]; else aya := ya; rb := array[ya + ai]; end if;
            ayb := aya + ai;
            select st_xmin(d.geom), st_xmax(d.geom) into a1, a2 from st_dump(fn_xfree(Epu, aya, ayb, xlo, xhi)) d
              where st_xmin(d.geom) <= xc + ai / 2 and st_xmax(d.geom) >= xc + ai / 2 limit 1;
            continue when a1 is null;
            if side = 'L' then s1 := xc + ai; s2 := a2; else s1 := a1; s2 := xc; end if;
            continue when s2 - s1 < sw;
            rws := '[]'::jsonb; ext := null;
            foreach yy in array rb loop
              select st_xmin(d.geom), st_xmax(d.geom) into r1, r2 from st_dump(fn_xfree(Epc, yy, yy + sd, s1, s2)) d order by st_length(d.geom) desc limit 1;
              n := floor(coalesce(r2 - r1, 0) / sw)::int;
              continue when n < 1;
              if side = 'L' then rws := rws || jsonb_build_array(jsonb_build_array(r1, yy, r1 + n * sw, yy + sd, n)); ext := greatest(coalesce(ext, r1 + n * sw), r1 + n * sw);
              else rws := rws || jsonb_build_array(jsonb_build_array(r2 - n * sw, yy, r2, yy + sd, n)); ext := least(coalesce(ext, r2 - n * sw), r2 - n * sw); end if;
              stl := stl + n;
            end loop;
            continue when jsonb_array_length(rws) = 0;
            if side = 'L' then mods := mods || jsonb_build_array(jsonb_build_object('a', jsonb_build_array(s1, aya, ext, ayb), 'rows', rws)); aisle_area := aisle_area + (ext - s1) * ai;
            else mods := mods || jsonb_build_array(jsonb_build_object('a', jsonb_build_array(ext, aya, s2, ayb), 'rows', rws)); aisle_area := aisle_area + (s2 - ext) * ai; end if;
          end if;
        end loop;
        continue when bars is null or jsonb_array_length(bars) = 0 or jsonb_array_length(mods) = 0 or stl = 0;
        conn_area := st_area(conn);
        gsf := least(least(fp, covcap) * stories, tgt);
        continue when pcap is not null and not uzo and pcap - conn_area - aisle_area < sw * sd;
        uj := fn_mf_units_for_program(p_typology, gsf, case when uzo then 100000 when pcap is null then stl else least(stl, floor((pcap - conn_area - aisle_area) / (sw * sd))::int) end, umin, umax, dcap, stories, conn_area + aisle_area + case when uzo then stl * sw * sd else 0 end, case when uzo then 0 else sw * sd end, impcap);
        continue when uj is null;
        u := (uj->>'u')::int; a := (uj->>'a')::numeric; need := (uj->>'need')::int; pave := conn_area + aisle_area + least(need, stl) * sw * sd;
        -- a driveway between the bar and another street is pavement in front of that street
        sdist := case when So is null then null else st_distance(connr, So) end;
        bdist := case when So is null then null else st_distance(st_setsrid(st_makeenvelope((bars->0->>0)::numeric, (bars->0->>1)::numeric, (bars->0->>2)::numeric, (bars->0->>3)::numeric), 2274), So) end;
        infront := case when sdist is not null and sdist < bdist and bdist <= front + (thr->>'front_zone_ft')::numeric + ai + walk then 1 else 0 end;
        cand := jsonb_build_object('tpl', 'behind', 'u', u, 'a', a, 'need', need, 'stl', stl, 'pave', round(pave), 'gsf', round(u * a), 'side', side, 'xc', xc, 'bars', bars, 'mods', mods, 'infront', infront, 'rot', rot);
        if best is null or u > (best->>'u')::int
           or (u = (best->>'u')::int and infront < (best->>'infront')::int)
           or (u = (best->>'u')::int and infront = (best->>'infront')::int and round(u * a) > (best->>'gsf')::numeric)
           or (u = (best->>'u')::int and infront = (best->>'infront')::int and round(u * a) = (best->>'gsf')::numeric and least(stl, need) > least((best->>'stl')::int, (best->>'need')::int))
           or (u = (best->>'u')::int and infront = (best->>'infront')::int and round(u * a) = (best->>'gsf')::numeric and least(stl, need) = least((best->>'stl')::int, (best->>'need')::int) and round(pave) < (best->>'pave')::numeric) then
          best := cand; end if;
      end loop;
    end loop;

    -- template 'side' (lots too shallow for parking behind, or where it carries more homes): one module beside the bar; its aisle is the driveway
    select st_xmin(d.geom), st_xmax(d.geom) into a1, a2 from st_dump(fn_xfree(Ep, yf, yf + sd, xlo, xhi)) d order by st_length(d.geom) desc limit 1;
    if a1 is not null then
      foreach pat in array array['H', 'M'] loop
        foreach side in array array['L', 'R'] loop
          nseq := nseq + 1; sgn := case side when 'L' then 1 else -1 end;
          continue when a2 - a1 < (case pat when 'M' then mdd else mdh end) + walk + bmin;
          -- strips from the lot line inward: stalls, aisle (and for a full module, stalls again)
          xx := case side when 'L' then a1 else a2 end;
          rx := case pat when 'M' then array[xx, xx + sgn * (sd + ai)] else array[xx] end;
          ax1 := xx + sgn * sd; zx2 := xx + sgn * (case pat when 'M' then mdd else mdh end);
          rws := '[]'::jsonb; stl := 0; ytop := null;
          foreach xx in array rx loop
            s1 := least(xx, xx + sgn * sd); s2 := greatest(xx, xx + sgn * sd);
            select st_xmin(d.geom), st_xmax(d.geom) into r1, r2 from st_dump(fn_xfree(st_flipcoordinates(Ep), s1, s2, yf, ypmax)) d
              where st_xmin(d.geom) <= yf + 1 order by st_length(d.geom) desc limit 1;
            n := floor(coalesce(r2 - r1, 0) / sw)::int;
            continue when n < 1;
            rws := rws || jsonb_build_array(jsonb_build_array(s1, r1, s2, r1 + n * sw, n)); stl := stl + n; ytop := greatest(coalesce(ytop, r1 + n * sw), r1 + n * sw);
          end loop;
          continue when stl = 0;
          s1 := least(ax1, ax1 + sgn * ai); s2 := greatest(ax1, ax1 + sgn * ai);
          connr := st_setsrid(st_makeenvelope(s1, st_ymin(Gr) - 1, s2, ytop), 2274);
          conn := (select d.geom from st_dump(st_collectionextract(st_intersection(connr, Gr), 3)) d order by st_area(d.geom) desc limit 1);
          continue when conn is null or st_distance(conn, Fr) > (thr->>'street_touch_ft')::numeric
                     or st_area(st_difference(st_setsrid(st_makeenvelope(s1, yf, s2, ytop), 2274), Gi)) > 1;
          zone := st_setsrid(st_makeenvelope(least(case side when 'L' then a1 else a2 end, zx2), st_ymin(Gr) - 1, greatest(case side when 'L' then a1 else a2 end, zx2), ypmax + 1), 2274);
          Ebc := st_difference(Eb, st_buffer(zone, walk, 'join=mitre'));
          select st_xmin(d.geom), st_xmax(d.geom) into r1, r2 from st_dump(fn_xfree(Ebc, yf, yf + Db, xlo, xhi)) d order by st_length(d.geom) desc limit 1;
          len := least(coalesce(r2 - r1, 0), bmax);
          continue when len < bmin;
          bars := case side when 'L' then jsonb_build_array(jsonb_build_array(r1, yf, r1 + len, yf + Db)) else jsonb_build_array(jsonb_build_array(r2 - len, yf, r2, yf + Db)) end;
          conn_area := st_area(conn);
          gsf := least(least(len * Db, covcap) * stories, tgt);
          continue when pcap is not null and not uzo and pcap - conn_area < sw * sd;
          uj := fn_mf_units_for_program(p_typology, gsf, case when uzo then 100000 when pcap is null then stl else least(stl, floor((pcap - conn_area) / (sw * sd))::int) end, umin, umax, dcap, stories, conn_area + case when uzo then stl * sw * sd else 0 end, case when uzo then 0 else sw * sd end, impcap);
          continue when uj is null;
          u := (uj->>'u')::int; a := (uj->>'a')::numeric; need := (uj->>'need')::int; pave := conn_area + least(need, stl) * sw * sd;
          sdist := case when So is null then null else st_distance(zone, So) end;
          bdist := case when So is null then null else st_distance(st_setsrid(st_makeenvelope((bars->0->>0)::numeric, yf, (bars->0->>2)::numeric, yf + Db), 2274), So) end;
          infront := case when sdist is not null and sdist < bdist and bdist <= front + (thr->>'front_zone_ft')::numeric + mdd + walk then 1 else 0 end;
          mods := jsonb_build_array(jsonb_build_object('a', jsonb_build_array(s1, st_ymin(Gr) - 1, s2, ytop), 'rows', rws));
          cand := jsonb_build_object('tpl', 'side', 'u', u, 'a', a, 'need', need, 'stl', stl, 'pave', round(pave), 'gsf', round(u * a), 'side', side, 'bars', bars, 'mods', mods, 'infront', infront, 'rot', rot);
          if best is null or u > (best->>'u')::int
             or (u = (best->>'u')::int and infront < (best->>'infront')::int)
             or (u = (best->>'u')::int and infront = (best->>'infront')::int and round(u * a) > (best->>'gsf')::numeric)
             or (u = (best->>'u')::int and infront = (best->>'infront')::int and round(u * a) = (best->>'gsf')::numeric and least(stl, need) > least((best->>'stl')::int, (best->>'need')::int))
           or (u = (best->>'u')::int and infront = (best->>'infront')::int and round(u * a) = (best->>'gsf')::numeric and least(stl, need) = least((best->>'stl')::int, (best->>'need')::int) and round(pave) < (best->>'pave')::numeric) then
            best := cand; end if;
        end loop;
      end loop;
    end if;
    if best is not null and not (best->'bars' = any(select f->'bars' from unnest(finals) f)) then finals := array_append(finals, best); end if;
  end loop;
  end loop;
  if cardinality(finals) = 0 then return jsonb_build_object('error', lasterr, 'layouts_tried', nseq); end if;

  foreach best in array finals loop
    -- trim to what the homes need: rear bars first, then the last stall rows
    u := (best->>'u')::int; a := (best->>'a')::numeric; need := (best->>'need')::int; side := best->>'side'; tpl := best->>'tpl'; rot := (best->>'rot')::float8;
    Gr := st_rotate(g, rot, c);
    bars := best->'bars'; mods := best->'mods'; st_used := stories;
    am_slot := null; am_pslot := null; am_on := coalesce((amcfg->>'enabled')::boolean, false) and u >= (amcfg#>>'{garden,min_homes}')::int;
    if coalesce((amcfg->>'enabled')::boolean, false) and coalesce((amcfg#>>'{garden,clubhouse_at_entry}')::boolean, false) and u >= (amcfg#>>'{garden,min_homes}')::int and tpl = 'behind' then
      r1 := (bars->0->>0)::numeric; r2 := (bars->0->>2)::numeric; am_cw := null;
      -- widest program that leaves the first apartment bar at least its minimum length: clubhouse + pool, then clubhouse alone
      for am_o in select * from jsonb_array_elements(jsonb_build_array(
          jsonb_build_array(round((amcfg#>>'{garden,clubhouse_sf_max}')::numeric / Db), round((amcfg#>>'{garden,pool_area_sf}')::numeric / Db)),
          jsonb_build_array(round((amcfg#>>'{garden,clubhouse_sf_min}')::numeric / Db), round((amcfg#>>'{garden,pool_area_sf}')::numeric / Db)),
          jsonb_build_array(round((amcfg#>>'{garden,clubhouse_sf_max}')::numeric / Db), 0),
          jsonb_build_array(round((amcfg#>>'{garden,clubhouse_sf_min}')::numeric / Db), 0))) loop
        am_take := (am_o->>0)::numeric + case when (am_o->>1)::numeric > 0 then walk + (am_o->>1)::numeric + walk else coalesce(bgap, walk) end;
        if (r2 - r1) - am_take >= bmin then am_cw := (am_o->>0)::numeric; am_pw := (am_o->>1)::numeric; exit; end if;
        if (am_o->>1)::numeric > 0 and jsonb_array_length(bars) > 1 and (r2 - r1) >= (am_o->>0)::numeric + walk + (am_o->>1)::numeric then
          am_cw := (am_o->>0)::numeric; am_pw := (am_o->>1)::numeric; am_take := -1; exit; end if;
      end loop;
      if am_cw is not null then
        if side = 'L' then
          am_slot := st_setsrid(st_makeenvelope(r1, (bars->0->>1)::numeric, r1 + am_cw, (bars->0->>3)::numeric), 2274);
          if am_pw > 0 then am_pslot := st_setsrid(st_makeenvelope(r1 + am_cw + walk, (bars->0->>1)::numeric, r1 + am_cw + walk + am_pw, (bars->0->>3)::numeric), 2274); end if;
          if am_take < 0 then bars := bars - 0; else bars := jsonb_set(bars, '{0,0}', to_jsonb(r1 + am_take)); end if;
        else
          am_slot := st_setsrid(st_makeenvelope(r2 - am_cw, (bars->0->>1)::numeric, r2, (bars->0->>3)::numeric), 2274);
          if am_pw > 0 then am_pslot := st_setsrid(st_makeenvelope(r2 - am_cw - walk - am_pw, (bars->0->>1)::numeric, r2 - am_cw - walk, (bars->0->>3)::numeric), 2274); end if;
          if am_take < 0 then bars := bars - 0; else bars := jsonb_set(bars, '{0,2}', to_jsonb(r2 - am_take)); end if;
        end if;
        fp := (select sum(((x->>2)::numeric - (x->>0)::numeric) * Db) from jsonb_array_elements(bars) x);
        if fp * stories < u * a then
          need := ceil(need::numeric * floor(fp * stories / a) / u)::int; u := floor(fp * stories / a)::int;
        end if;
      end if;
    end if;
    fp := (select sum(((x->>2)::numeric - (x->>0)::numeric) * Db) from jsonb_array_elements(bars) x);
    while st_used > 1 and (select sum(bmin * Db) from jsonb_array_elements(bars) x) * st_used > u * a and fp * (st_used - 1) >= u * a
          and (omin is null or uzo or u * a / (st_used - 1) + (best->>'pave')::numeric <= (1 - omin) * lot) loop st_used := st_used - 1; end loop;
    fpu := u * a / st_used;
    -- building program: the length a bar needs to hold the minimum homes for its type (owner 2026-12-09, no small one-off buildings)
    bp_lmin := case when coalesce((bp->>'on')::boolean, false) and jsonb_array_length(bars) > 1
                    then (case when st_used >= (bp->>'elevator_min_stories')::int then (bp->>'min_homes_elevator_building')::numeric else (bp->>'min_homes_walkup_building')::numeric end) * a / (st_used * Db)
                    else 0 end;
    if bp_lmin > 0 then bp_lmin := greatest(bp_lmin, coalesce((bp->>'min_bar_length_share_of_depth')::numeric, 0) * Db); end if;
    while jsonb_array_length(bars) > 1 and fp - ((bars->-1->>2)::numeric - (bars->-1->>0)::numeric) * Db >= fpu loop
      fp := fp - ((bars->-1->>2)::numeric - (bars->-1->>0)::numeric) * Db; bars := bars - (jsonb_array_length(bars) - 1); end loop;
    exc := (fp - fpu) / Db;
    for j in reverse jsonb_array_length(bars) - 1..0 loop
      exit when exc <= 0.01;
      r1 := (bars->j->>0)::numeric; r2 := (bars->j->>2)::numeric; cut := least(exc, (r2 - r1) - greatest(bmin, bp_lmin));
      continue when cut <= 0;
      if side = 'L' then bars := jsonb_set(bars, array[j::text, '2'], to_jsonb(r2 - cut)); else bars := jsonb_set(bars, array[j::text, '0'], to_jsonb(r1 + cut)); end if;
      exc := exc - cut;
    end loop;
    -- bp_drop: building program, no one-off rear bar shorter than the minimum building (owner 2026-12-09)
    if bp_lmin > 0 then
      fp := (select sum(((x->>2)::numeric - (x->>0)::numeric) * Db) from jsonb_array_elements(bars) x); -- bp: after the cuts
      for j in reverse jsonb_array_length(bars) - 1..1 loop
        if (bars->j->>2)::numeric - (bars->j->>0)::numeric < bp_lmin - 0.5 then
          fp := fp - ((bars->j->>2)::numeric - (bars->j->>0)::numeric) * Db; bars := bars - j;
        end if;
      end loop;
      if fp * st_used < u * a then
        need := ceil(need::numeric * floor(fp * st_used / a) / u)::int; u := floor(fp * st_used / a)::int;
      end if;
    end if;
    stl := (best->>'stl')::int; exc := stl - need;
    for j in reverse jsonb_array_length(mods) - 1..0 loop
      exit when exc <= 0;
      rws := mods->j->'rows';
      for k in reverse jsonb_array_length(rws) - 1..0 loop
        exit when exc <= 0;
        n := (rws->k->>4)::int; cut := least(exc, n);
        if cut >= n then rws := rws - k;
        elsif tpl = 'side' then rws := jsonb_set(jsonb_set(rws, array[k::text, '3'], to_jsonb((rws->k->>3)::numeric - cut * sw)), array[k::text, '4'], to_jsonb(n - cut::int));
        elsif side = 'L' then rws := jsonb_set(jsonb_set(rws, array[k::text, '2'], to_jsonb((rws->k->>2)::numeric - cut * sw)), array[k::text, '4'], to_jsonb(n - cut::int));
        else rws := jsonb_set(jsonb_set(rws, array[k::text, '0'], to_jsonb((rws->k->>0)::numeric + cut * sw)), array[k::text, '4'], to_jsonb(n - cut::int)); end if;
        exc := exc - cut;
      end loop;
      if jsonb_array_length(rws) = 0 then mods := mods - j;
      else
        if tpl = 'side' then mods := jsonb_set(mods, array[j::text, 'a', '3'], to_jsonb((select max((x->>3)::numeric) from jsonb_array_elements(rws) x)));
        elsif side = 'L' then mods := jsonb_set(mods, array[j::text, 'a', '2'], to_jsonb((select max((x->>2)::numeric) from jsonb_array_elements(rws) x)));
        else mods := jsonb_set(mods, array[j::text, 'a', '0'], to_jsonb((select min((x->>0)::numeric) from jsonb_array_elements(rws) x))); end if;
        mods := jsonb_set(mods, array[j::text, 'rows'], rws);
      end if;
    end loop;
    stl := (select sum((x->>4)::int) from jsonb_array_elements(mods) mm, jsonb_array_elements(mm->'rows') x);
    req := case when uzo then ceil(u * (select (value->>'uzo_parking_min_per_unit')::numeric from training.ai_config where key = 'mf_podium'))::int else need end;

    -- back to the ground
    gB := null; gD := null; gK := null; bays := '[]'::jsonb; blds := '[]'::jsonb; drv := '[]'::jsonb; dead := 0; flags := '["mf_frontage_v2","drawn_to_layout_rules_v1"]'::jsonb;
    for r in select * from jsonb_array_elements(bars) loop
      q := st_rotate(st_setsrid(st_makeenvelope((r->>0)::numeric, (r->>1)::numeric, (r->>2)::numeric, (r->>3)::numeric), 2274), -rot, c);
      gB := case when gB is null then q else st_collect(gB, q) end;
      blds := blds || jsonb_build_array(jsonb_build_object('structure_id', jsonb_array_length(blds) + 1, 'role', case when (r->>1)::numeric = (bars->0->>1)::numeric then 'street_bar' else 'rear_bar' end,
        'stories', st_used, 'footprint_sqft', round(st_area(q)::numeric), 'gsf', round(st_area(q)::numeric * st_used), 'is_single_polygon', true,
        'length_ft', round((r->>2)::numeric - (r->>0)::numeric), 'depth_ft', Db, 'geom_2274', st_asgeojson(q)::jsonb, 'geom', st_asgeojson(st_transform(q, 4326))::jsonb));
    end loop;
    if tpl = 'behind' then
      xc := (best->>'xc')::numeric; ytop := (select max((mm->'a'->>3)::numeric) from jsonb_array_elements(mods) mm);
      conn := (select d.geom from st_dump(st_collectionextract(st_intersection(st_setsrid(st_makeenvelope(xc, st_ymin(Gr) - 1, xc + ai, ytop), 2274), Gr), 3)) d order by st_area(d.geom) desc limit 1);
      q := st_rotate(conn, -rot, c); gD := q;
      drv := drv || jsonb_build_array(jsonb_build_object('kind', 'access', 'name', 'Driveway', 'lane_ft', ai, 'area_sqft', round(st_area(q)::numeric), 'geom_2274', st_asgeojson(q)::jsonb, 'geom', st_asgeojson(st_transform(q, 4326))::jsonb));
    end if;
    for m in select * from jsonb_array_elements(mods) loop
      r := m->'a';
      if tpl = 'behind' then dead := greatest(dead, (r->>2)::numeric - (r->>0)::numeric); end if;
      q := (select d.geom from st_dump(st_collectionextract(st_intersection(st_setsrid(st_makeenvelope((r->>0)::numeric, (r->>1)::numeric, (r->>2)::numeric, (r->>3)::numeric), 2274), Gr), 3)) d order by st_area(d.geom) desc limit 1);
      q := st_rotate(q, -rot, c); gD := case when gD is null then q else st_union(gD, q) end;
      drv := drv || jsonb_build_array(jsonb_build_object('kind', case tpl when 'side' then 'access' else 'aisle' end, 'name', case tpl when 'side' then 'Driveway and parking aisle' else 'Parking aisle' end,
        'lane_ft', ai, 'area_sqft', round(st_area(q)::numeric), 'geom_2274', st_asgeojson(q)::jsonb, 'geom', st_asgeojson(st_transform(q, 4326))::jsonb));
      for r in select * from jsonb_array_elements(m->'rows') loop
        q := st_rotate(st_setsrid(st_makeenvelope((r->>0)::numeric, (r->>1)::numeric, (r->>2)::numeric, (r->>3)::numeric), 2274), -rot, c);
        gK := case when gK is null then q else st_collect(gK, q) end;
        bays := bays || jsonb_build_array(jsonb_build_object('stalls', (r->>4)::int, 'rows', 1, 'area_sqft', round(st_area(q)::numeric), 'geom_2274', st_asgeojson(q)::jsonb, 'geom', st_asgeojson(st_transform(q, 4326))::jsonb));
      end loop;
    end loop;
    if dead > (thr->>'fire_reach_ft')::numeric then flags := flags || '"dead_end_aisle_over_150ft_turnaround_to_review"'::jsonb; end if;
    if capped then flags := flags || '"layout_enumeration_capped"'::jsonb; end if;
    flags := flags || to_jsonb('template_' || tpl);
    if hs_applied then flags := flags || '"homes_sized_to_market_v1"'::jsonb; end if;
    if uzo then flags := flags || '"urban_zoning_overlay_no_parking_minimum"'::jsonb; end if;
    -- land the plan leaves over, behind the street setback, wide enough to use, becomes common green
    left_over := st_difference(st_buffer(g, -edge, 'join=mitre'), st_union(st_buffer(st_union(st_union(st_unaryunion(gB), gD), st_unaryunion(gK)), walk, 'join=mitre'), st_buffer(sts, front)));
    left_over := st_buffer(st_buffer(left_over, -(cfg->>'green_min_width_ft')::numeric / 2, 'join=mitre'), (cfg->>'green_min_width_ft')::numeric / 2, 'join=mitre');
    select st_union(d.geom) into gGreen from st_dump(st_collectionextract(st_makevalid(left_over), 3)) d where st_area(d.geom) >= (cfg->>'green_min_sf')::numeric;
    -- g66 garden-style amenity program: clubhouse by the drive, pool area beside it, dog park in the far green (training.ai_config mf_amenity_program)
    am_j := '[]'::jsonb; am_dog := null;
    if am_on then
      am_cl := am_slot; am_pl := am_pslot; am_dg := null;
      if am_pslot is not null then flags := flags || '"pool_beside_clubhouse_v1"'::jsonb; end if;
      if am_slot is not null then flags := flags || '"clubhouse_at_entry_v1"'::jsonb; end if;
      if gGreen is not null then
        am_rg := st_rotate(gGreen, rot, c);
        if am_cl is null then am_cl := fn_mf_place_rect(am_rg, round((amcfg#>>'{garden,clubhouse_sf_max}')::numeric / Db), Db, ai / 2, st_rotate(coalesce(gD, st_unaryunion(gB)), rot, c), false); end if;
        if am_cl is null then am_cl := fn_mf_place_rect(am_rg, round((amcfg#>>'{garden,clubhouse_sf_min}')::numeric / Db), Db, ai / 2, st_rotate(coalesce(gD, st_unaryunion(gB)), rot, c), false); end if;
        if am_cl is not null then
          if am_pl is null then
            am_pw := round((amcfg#>>'{garden,pool_area_sf}')::numeric / Db);
            select z.g_ into am_pl from (values
                (st_setsrid(st_makeenvelope(st_xmax(am_cl) + walk, st_ymin(am_cl), st_xmax(am_cl) + walk + am_pw, st_ymin(am_cl) + Db), 2274), 1),
                (st_setsrid(st_makeenvelope(st_xmin(am_cl) - walk - am_pw, st_ymin(am_cl), st_xmin(am_cl) - walk, st_ymin(am_cl) + Db), 2274), 2),
                (st_setsrid(st_makeenvelope(st_xmin(am_cl), st_ymax(am_cl) + walk, st_xmin(am_cl) + am_pw, st_ymax(am_cl) + walk + Db), 2274), 3),
                (st_setsrid(st_makeenvelope(st_xmin(am_cl), st_ymin(am_cl) - walk - Db, st_xmin(am_cl) + am_pw, st_ymin(am_cl) - walk), 2274), 4),
                (st_setsrid(st_makeenvelope(st_xmin(am_cl), st_ymax(am_cl) + walk, st_xmin(am_cl) + Db, st_ymax(am_cl) + walk + am_pw), 2274), 5),
                (st_setsrid(st_makeenvelope(st_xmax(am_cl) + walk, st_ymin(am_cl), st_xmax(am_cl) + walk + Db, st_ymin(am_cl) + am_pw), 2274), 6)) z(g_, o_)
              where st_contains(am_rg, z.g_) order by z.o_ limit 1;
          end if;
          if am_pl is null then am_pl := fn_mf_place_rect(st_difference(am_rg, st_buffer(am_cl, walk, 'join=mitre')), round((amcfg#>>'{garden,pool_area_sf}')::numeric / Db), Db, ai / 2, am_cl, false); end if;
          am_dg := fn_mf_place_rect(st_difference(am_rg, st_buffer(st_union(am_cl, coalesce(am_pl, am_cl)), walk, 'join=mitre')),
                     round((amcfg#>>'{garden,dog_park_sf}')::numeric / (amcfg#>>'{garden,dog_park_width_ft}')::numeric), (amcfg#>>'{garden,dog_park_width_ft}')::numeric, ai / 2, am_cl, true);
        end if;
      end if;
      if am_cl is not null then q := st_rotate(am_cl, -rot, c);
        am_j := am_j || jsonb_build_object('name', 'Clubhouse', 'kind', 'amenity_building', 'stories', 1, 'area_sqft', round(st_area(q)::numeric), 'geom_2274', st_asgeojson(q)::jsonb, 'geom', st_asgeojson(st_transform(q, 4326))::jsonb);
        gGreen := st_difference(gGreen, q); end if;
      if am_pl is not null then q := st_rotate(am_pl, -rot, c);
        am_j := am_j || jsonb_build_object('name', 'Pool court', 'kind', 'pool_area', 'outdoor', true, 'area_sqft', round(st_area(q)::numeric), 'geom_2274', st_asgeojson(q)::jsonb, 'geom', st_asgeojson(st_transform(q, 4326))::jsonb);
        gGreen := st_difference(gGreen, q); end if;
      if am_dg is not null then q := st_rotate(am_dg, -rot, c);
        am_dog := jsonb_build_object('role', 'dog_park', 'name', 'Dog park', 'area_sqft', round(st_area(q)::numeric), 'geom_2274', st_asgeojson(q)::jsonb, 'geom', st_asgeojson(st_transform(q, 4326))::jsonb);
        gGreen := st_difference(gGreen, q); end if;
      gGreen := (select st_union(d.geom) from st_dump(st_collectionextract(st_makevalid(gGreen), 3)) d where st_area(d.geom) >= (cfg->>'green_min_sf')::numeric);
      flags := flags || to_jsonb(case when am_cl is not null and am_pl is not null and am_dg is not null then 'amenity_program_garden_v1' else 'amenity_program_garden_incomplete' end);
    end if;

    gsf := (select sum((x->>'gsf')::numeric) from jsonb_array_elements(blds) x);
    pave := st_area(gD) + st_area(st_unaryunion(gK));
    out := jsonb_build_object('parcel_ogc_fid', p_ogc_fid, 'typology', p_typology, 'seed', p_seed, 'context_id', ctx,
      'generator_version', 'mf_frontage_v2', 'design_source', 'frontage drafter v2 (drawn to the layout rules)',
      'buildings', blds, 'drives', drv, 'access', jsonb_build_object('side', case side when 'L' then 'left' else 'right' end, 'lane_ft', ai),
      'parking', jsonb_build_object('bays', bays, 'stalls', stl, 'stalls_provided', stl, 'stalls_required', req, 'stalls_market_target', need, 'strategy', case tpl when 'side' then 'surface_beside_building' else 'surface_behind_building' end),
      'greens', case when gGreen is null then '[]'::jsonb else (select jsonb_agg(jsonb_build_object('role', 'common_green', 'name', 'Common green', 'area_sqft', round(st_area(d.geom)::numeric),
          'geom_2274', st_asgeojson(d.geom)::jsonb, 'geom', st_asgeojson(st_transform(d.geom, 4326))::jsonb)) from st_dump(gGreen) d) end,
      'metrics', jsonb_build_object('units', u, 'units_est', u, 'gsf', round(gsf), 'gfa_sqft', round(gsf), 'stories', st_used, 'stalls', stl, 'stalls_required', req, 'stalls_market_target', need,
        'unit_gsf', round(gsf / u), 'far', round(gsf / lot, 2), 'coverage_pct', round(100 * gsf / st_used / lot, 1), 'impervious_sqft', round(gsf / st_used + pave),
        'capture_pct', round(100 * gsf / nullif(tgt, 0), 1), 'parking_limited', not uzo and (best->>'stl')::int <= need and u < coalesce(dcap, 100000), 'pavement_sf_per_stall', round(pave / nullif(stl, 0))),
      'plan_basis', format('%s GSF frontage plan @ %s st · %s%% of %s max · %s structure(s) · %s units @ ~%s GSF · %s/%s stalls · surface parking %s the building · access: %s side driveway · generator: mf_frontage_v2',
        round(gsf), st_used, round(100 * gsf / nullif(tgt, 0), 1), round(tgt), jsonb_array_length(blds), u, round(gsf / u), stl, req, case tpl when 'side' then 'beside' else 'behind' end, case side when 'L' then 'left' else 'right' end),
      'flags', flags, 'home_size', case when hs is not null then hs || jsonb_build_object('applied', hs_applied, 'gross_sf_used', hg, 'legal_unit_cap', dcap) end, 'rules', jsonb_build_object('front_setback_ft', front));
    out := out || jsonb_build_object('amenity', am_j);
    if am_dog is not null then out := jsonb_set(out, '{greens}', coalesce(out->'greens', '[]'::jsonb) || am_dog); end if;
    chk := case when cardinality(finals) > 1 then fn_mf_design_checks(p_ogc_fid, out) else null end;
    sw_ := coalesce(nullif(substring(chk#>>'{checks,buildings_face_streets,val}' from '^(\d+)%'), '')::numeric, 0);
    bb := case when omin is null then 0 else (select count(*) from jsonb_array_elements_text(coalesce(chk->'fails', '[]'::jsonb)) f where fn_mf_site_balance_cfg()->'balance_rules' ? f) end;
    if win is null or bb < wbb or (bb = wbb and (u > (win#>>'{metrics,units}')::int
       or (u = (win#>>'{metrics,units}')::int and coalesce((chk->>'n_fail')::int, 0) < coalesce((wchk->>'n_fail')::int, 0))
       or (u = (win#>>'{metrics,units}')::int and coalesce((chk->>'n_fail')::int, 0) = coalesce((wchk->>'n_fail')::int, 0) and sw_ > wsw_)
       or (u = (win#>>'{metrics,units}')::int and coalesce((chk->>'n_fail')::int, 0) = coalesce((wchk->>'n_fail')::int, 0) and sw_ = wsw_ and round(gsf) > (win#>>'{metrics,gsf}')::numeric))) then
      win := out; wchk := chk; wbb := bb; wsw_ := sw_; end if;
  end loop;
  win := win || jsonb_build_object('receipts', jsonb_build_object('layouts_tried', nseq, 'fronts_tried', cardinality(frames), 'ms', round(extract(epoch from clock_timestamp() - t0) * 1000)));
  if p_persist then pers := fn_mf_persist_plan(p_ogc_fid, ctx, win, 'mf_frontage_v2'); win := win || coalesce(pers, '{}'::jsonb); end if;
  return win;
end $function$
;

CREATE OR REPLACE FUNCTION public.fn_generate_mf_site_plan_v2_app(p_ogc_fid integer, p_typology text, p_seed integer, p_pins jsonb, p_parent uuid, p_persist boolean, p_context_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'extensions'
AS $function$
-- The app's apartment call (2026-11-30): fn_generate_mf_site_plan_v2, then, for the parcel's default plan only (seed 1,
-- no pins, no parent, multifamily), the stored notes (fn_mf_feedback_steer_plan). A plan the user is shaping by hand
-- (pins, another option) is theirs and is returned as the engine drew it.
declare base jsonb;
begin
  declare pu jsonb := public.fn_resolve_permitted_uses(p_ogc_fid); begin
    if coalesce((pu->'as_of_right'->>'multi_family')::boolean, true) = false and coalesce((pu->'as_of_right'->>'two_family')::boolean, false) = false
       and coalesce((pu->'as_of_right'->>'single_family')::boolean, false) = true
       and coalesce((public.fn_attached_home_rules(p_ogc_fid)->>'attached_permitted')::boolean, false) = false then
      return public.fn_generate_sf_seed(p_ogc_fid) || jsonb_build_object('redirected_from', 'apartments', 'redirect_reason', 'single-family is the only residential use permitted as of right');
    end if;
  exception when query_canceled then raise; when others then null; end;
  base := public.fn_generate_mf_site_plan_v2(p_ogc_fid, p_typology, p_seed, p_pins, p_parent, p_persist, p_context_id);
  if base is null or base ? 'error' or coalesce(p_seed, 1) <> 1 or p_parent is not null
     or (p_pins is not null and jsonb_typeof(p_pins) = 'array' and jsonb_array_length(p_pins) > 0)
     or lower(coalesce(p_typology, 'multifamily')) <> 'multifamily' then
    base := public.fn_mf_unit_program_feedback(p_ogc_fid, public.fn_mf_apply_entry_grading(p_ogc_fid, case when p_pins is not null and jsonb_typeof(p_pins) = 'array' and jsonb_array_length(p_pins) > 0 then base else public.fn_mf_apply_parking_field(p_ogc_fid, base) end));
    -- buildings over the entrance climb limit: the site laid out again without them (fn_mf_level_site); never on a plan the user is shaping
    if p_parent is null and not (p_pins is not null and jsonb_typeof(p_pins) = 'array' and jsonb_array_length(p_pins) > 0) then
      base := public.fn_mf_level_site(p_ogc_fid, base, p_typology, p_seed, p_persist, p_context_id);
    end if;
    -- exit stairs, elevators and minimum building size on the final buildings (owner 2026-12-09; training.ai_config mf_building_program)
    if coalesce((public.fn_mf_building_program_cfg()->>'on')::boolean, false) then base := public.fn_mf_building_code(base); end if;
    return base;
  end if;
  -- the market's unit program on every apartment plan (owner 2026-11-30; training.ai_config mf_unit_program): homes and mix sized to the rent comps
  -- building floors graded to the paving; buried first-floor wall holds no homes (owner 2026-12-09; training.ai_config mf_entry_grading.enabled)
  -- surface parking redrawn as a field of whole stalls on double-loaded aisles (owner 2026-12-08; training.ai_config mf_parking_field.live)
  return (select case when coalesce((public.fn_mf_building_program_cfg()->>'on')::boolean, false) then public.fn_mf_building_code(z.p) else z.p end from (select public.fn_mf_level_site(p_ogc_fid, public.fn_mf_unit_program_feedback(p_ogc_fid, public.fn_mf_apply_entry_grading(p_ogc_fid, public.fn_mf_apply_parking_field(p_ogc_fid, public.fn_mf_units_first_pick(p_ogc_fid, coalesce(nullif(base->>'context_id', '')::uuid, p_context_id),
           public.fn_mf_feedback_steer_plan(p_ogc_fid, coalesce(nullif(base->>'context_id', '')::uuid, p_context_id), base))))), p_typology, p_seed, p_persist, p_context_id) p) z);
end $function$
;

CREATE OR REPLACE FUNCTION public.fn_mf_building_code(p_plan jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
-- Code program for each apartment building (owner 2026-12-09: every building must meet code; two exit stairs where
-- required; an elevator only where height and homes justify it; no small one-off buildings). A building is a structure:
-- bars that touch (structure_group, the grouping the entry grading and the 3D use) are one building, so a wrap's legs share
-- its stairs, elevator and home count. Rules and sources: training.ai_config mf_building_program; elevator threshold and
-- cars from the interior rulebook (fn_unit_program).
declare bp jsonb := public.fn_mf_building_program_cfg(); up jsonb := public.fn_unit_program('multifamily');
  core_w numeric := coalesce((up#>>'{core,width_ft}')::numeric, 12); hw numeric := coalesce((up#>>'{elevator,hoistway_ft}')::numeric, 8.5);
  emin int := (bp->>'elevator_min_stories')::int; dpc int := (bp->>'dwellings_per_car')::int;
  minw numeric; tot_gsf numeric; plan_u numeric; nstruct int; s record; b jsonb; i int;
  fl int; homes numeric; hpf int; elev boolean; cars int; exits int; len numeric; dep numeric; diag numeric; span numeric;
  sep_need numeric; len_need numeric; minh numeric; issues jsonb; code jsonb; codes jsonb := '{}'::jsonb;
  all_issues jsonb := '[]'::jsonb; out jsonb := '[]'::jsonb; summ jsonb := '[]'::jsonb; k int := 0;
begin
  if p_plan is null or p_plan ? 'error' or jsonb_typeof(p_plan->'buildings') <> 'array' then return p_plan; end if;
  select min(coalesce((u->>'template_min_width_ft')::numeric, (u->>'min_frontage_ft')::numeric)) into minw from jsonb_array_elements(up->'units') u;
  select coalesce(sum((x->>'gsf')::numeric), 0) into tot_gsf from jsonb_array_elements(p_plan->'buildings') x where nullif(x->>'gsf', '') is not null;
  plan_u := coalesce(nullif(p_plan #>> '{metrics,units}', '')::numeric, 0);
  -- one row per structure: homes summed, stories the tallest, geometry the union (drafted plans carry no units yet: homes by floor-area share)
  with bars as (
    select o - 1 o, coalesce(x->>'structure_group', 'b' || o) sk,
           coalesce(nullif(x->>'units', '')::numeric, case when tot_gsf > 0 then round(plan_u * coalesce((x->>'gsf')::numeric, 0) / tot_gsf) end, 0) bh
      from jsonb_array_elements(p_plan->'buildings') with ordinality e(x, o))
  select count(distinct sk) into nstruct from bars where bh > 0;
  for s in with bars as (
    select o - 1 o, coalesce(x->>'structure_group', 'b' || o) sk,
           coalesce(nullif(x->>'units', '')::numeric, case when tot_gsf > 0 then round(plan_u * coalesce((x->>'gsf')::numeric, 0) / tot_gsf) end, 0) bh,
           greatest(1, coalesce(nullif(x->>'residential_levels', '')::numeric, nullif(x->>'stories', '')::numeric, nullif(p_plan #>> '{metrics,stories}', '')::numeric, 1)::int) bfl,
           nullif(x->>'length_ft', '')::numeric blen, nullif(x->>'depth_ft', '')::numeric bdep,
           case when x ? 'geom_2274' then st_setsrid(st_geomfromgeojson(x->'geom_2274'), 2274) end g
      from jsonb_array_elements(p_plan->'buildings') with ordinality e(x, o))
           select sk, sum(bh) bh, max(bfl) bfl, count(*) nbars, min(o) first_o, st_union(g) g, max(blen) blen, max(bdep) bdep
             from bars where bh > 0 and g is not null group by sk order by min(o) loop
    k := k + 1; issues := '[]'::jsonb; homes := s.bh; fl := s.bfl; hpf := ceil(homes / fl)::int;
    elev := fl >= emin; cars := case when elev then greatest(1, ceil(homes / dpc::numeric)::int) else 0 end;
    -- exit stairs: none in a one-story building (doors at grade); one only up to 3 stories and 4 homes a story (IBC 1006.3.4); else two
    exits := case when fl = 1 then 0 when fl <= (bp->>'single_exit_max_stories')::int and hpf <= (bp->>'single_exit_max_homes_per_story')::int then 1 else 2 end;
    if s.nbars = 1 then
      dep := coalesce(s.bdep, ((st_perimeter(s.g) / 2) - sqrt(greatest((st_perimeter(s.g) / 2) ^ 2 - 4 * st_area(s.g), 0))) / 2);
      len := coalesce(s.blen, st_area(s.g) / nullif(dep, 0));
      diag := sqrt(len ^ 2 + dep ^ 2); span := len - core_w;   -- stairs at the two ends of the corridor
    else
      diag := st_maxdistance(s.g, s.g); span := diag - 2 * core_w; len := null; dep := null;   -- legs: stairs at the far ends
    end if;
    sep_need := case when exits = 2 then (bp->>'exit_separation_share_of_diagonal')::numeric * diag else 0 end;
    if exits = 2 and span < sep_need then issues := issues || '"exit_stairs_too_close"'::jsonb; end if;
    if s.nbars = 1 and exits > 0 then
      -- the corridor holds the stairs, the elevator bank and at least one home each side of the core
      len_need := exits * core_w + case when elev then hw * cars else 0 end + 2 * coalesce(minw, 14);
      if len < len_need then issues := issues || '"stairs_and_elevator_do_not_fit"'::jsonb; end if;
    end if;
    if nstruct > 1 and s.nbars = 1 and len < coalesce((bp->>'min_bar_length_share_of_depth')::numeric, 0) * dep - 0.5 then
      issues := issues || '"bar_shorter_than_its_proportion"'::jsonb; end if;
    minh := case when elev then (bp->>'min_homes_elevator_building')::numeric else (bp->>'min_homes_walkup_building')::numeric end;
    if nstruct > 1 and homes < minh then issues := issues || to_jsonb(case when elev then 'small_elevator_building' else 'small_walkup_building' end); end if;
    code := jsonb_build_object('building', k, 'bars', s.nbars, 'stories', fl, 'homes', homes, 'homes_per_floor', hpf,
      'construction', case when fl <= 3 then 'walk-up' when fl = 4 then 'elevator, wood frame' else 'elevator, Type III or over a podium' end,
      'exit_stairs', exits,
      'exit_stairs_basis', case exits when 0 then 'one story: exits are doors at grade'
                                     when 1 then 'single exit: at most 3 stories and 4 homes a story (IBC 1006.3.4)'
                                     else 'two exit stairs: more than 3 stories or more than 4 homes a story (IBC 1006.3.3)' end,
      'stair_separation_ft', case when exits = 2 then round(span) end, 'stair_separation_required_ft', case when exits = 2 then round(sep_need) end,
      'elevator', elev, 'elevator_cars', cars,
      'elevator_basis', case when elev then fl || ' stories: elevator at ' || emin || '+ stories, ' || cars || ' car(s) at up to ' || dpc || ' homes a car'
                             else fl || ' stories: walk-up, no elevator (ground-floor homes accessible, FHA)' end,
      'min_homes', minh, 'issues', issues, 'ok', jsonb_array_length(issues) = 0);
    codes := codes || jsonb_build_object(s.sk, code || jsonb_build_object('_first', s.first_o));
    all_issues := all_issues || (select coalesce(jsonb_agg(jsonb_build_object('building', k, 'issue', x)), '[]'::jsonb) from jsonb_array_elements_text(issues) x);
    summ := summ || jsonb_strip_nulls(code - 'exit_stairs_basis' - 'elevator_basis' - 'construction' - 'issues');
  end loop;
  -- each bar carries its building's program; the building's cars are counted once, on its first bar
  for i in 0 .. jsonb_array_length(p_plan->'buildings') - 1 loop
    b := p_plan->'buildings'->i;
    code := codes -> coalesce(b->>'structure_group', 'b' || (i + 1));
    if code is not null then
      b := b || jsonb_build_object('elevator', (code->>'elevator')::boolean, 'exit_stairs', (code->>'exit_stairs')::int, 'homes_per_floor', (code->>'homes_per_floor')::int,
        'elevator_cars', case when i = (code->>'_first')::int then (code->>'elevator_cars')::int else 0 end,
        'building_code', jsonb_strip_nulls(code - '_first'));
    end if;
    out := out || jsonb_build_array(b);
  end loop;
  return p_plan || jsonb_build_object('buildings', out, 'building_code', jsonb_build_object('version', 'mf_building_code_v2', 'ok', jsonb_array_length(all_issues) = 0,
    'issues', all_issues, 'buildings', summ, 'elevator_cars', (select coalesce(sum((x->>'elevator_cars')::int), 0) from jsonb_array_elements(summ) x),
    'basis', 'one building per structure (touching bars); IBC 2024 1006.3.3/1006.3.4 exits, 1007.1.1 separation; elevator by the interior rulebook; minimum homes per building from training.ai_config mf_building_program'));
end $function$
;

CREATE OR REPLACE FUNCTION public.fn_mf_building_program_cfg()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce((select value from training.ai_config where key = 'mf_building_program'), '{}'::jsonb)
    || jsonb_build_object('on', case nullif(current_setting('mf.building_program', true), '') when 'on' then true when 'off' then false
         else coalesce(((select value from training.ai_config where key = 'mf_building_program')->>'enabled')::boolean, false) end,
       'elevator_min_stories', coalesce((public.fn_unit_program('multifamily')#>>'{elevator,min_stories}')::int, 4),
       'dwellings_per_car', coalesce((public.fn_unit_program('multifamily')#>>'{elevator,dwellings_per_car}')::int, 120))
$function$
;

CREATE OR REPLACE FUNCTION public.fn_mf_frontage_draft_at(p_ogc_fid integer, p_ctx uuid, p_stories text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
declare prev text := current_setting('mf.stories_max', true); r jsonb;
begin
  if nullif(p_stories, '') is not null then perform set_config('mf.stories_max', p_stories, true); end if;
  r := public.fn_generate_mf_frontage_plan(p_ogc_fid, 'multifamily', 1, p_ctx, false);
  perform set_config('mf.stories_max', coalesce(prev, ''), true);
  return r;
exception when query_canceled then raise;
when others then
  perform set_config('mf.stories_max', coalesce(prev, ''), true);
  return jsonb_build_object('error', sqlerrm);
end $function$
;

CREATE OR REPLACE FUNCTION public.fn_mf_frontage_plan_by_program(p_ogc_fid integer, p_ctx uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
declare bp jsonb := public.fn_mf_building_program_cfg(); base jsonb; plan jsonb; f jsonb; s int; st int; sts int[]; emin int; w int;
  opts jsonb := '[]'::jsonb; o jsonb; plans jsonb := '{}'::jsonb; maxu numeric; tol numeric; pick jsonb; t0 timestamptz := clock_timestamp();
  budget numeric; skipped jsonb := '[]'::jsonb;
begin
  base := public.fn_generate_mf_frontage_plan(p_ogc_fid, 'multifamily', 1, p_ctx, false);
  if base is null or base ? 'error' or not coalesce((bp->>'on')::boolean, false) then return base; end if;
  base := public.fn_mf_building_code(base);
  s := nullif(base #>> '{metrics,stories}', '')::int; emin := (bp->>'elevator_min_stories')::int; w := least((bp->>'walkup_max_stories')::int, emin - 1);
  if s is null or s < emin or not coalesce((bp->>'compare_stories')::boolean, false) then
    return base || jsonb_build_object('building_program', jsonb_build_object('version', 'mf_building_program_v1', 'stories', s, 'compared', false,
      'note', case when s < emin then 'walk-up at the brief''s stories: no elevator to compare' else 'comparison off' end));
  end if;
  budget := coalesce((bp->>'compare_budget_s')::numeric, 6); tol := coalesce((bp->>'homes_tolerance_share')::numeric, 0.03);
  -- the walk-up first, so it is always drawn within the time budget; the elevator threshold next
  sts := array[s] || case when s > w then array[w] else '{}'::int[] end || case when s > emin then array[emin] else '{}'::int[] end;
  foreach st in array sts loop
    if st <> s and extract(epoch from clock_timestamp() - t0) >= budget then skipped := skipped || to_jsonb(st); continue; end if;
    plan := case when st = s then base else public.fn_mf_building_code(public.fn_mf_frontage_draft_at(p_ogc_fid, p_ctx, st::text)) end;
    if plan is null or plan ? 'error' then
      opts := opts || jsonb_build_object('stories', st, 'error', coalesce(plan->>'error', 'no plan')); continue;
    end if;
    -- the drafter caps stories but may draw fewer: one option per stories drawn
    if exists (select 1 from jsonb_array_elements(opts) x where (x->>'stories_drawn')::int = (plan #>> '{metrics,stories}')::int) then continue; end if;
    begin f := public.fn_plan_financials(p_ogc_fid, plan, '{}'::jsonb); exception when query_canceled then raise; when others then f := jsonb_build_object('available', false, 'reason', sqlerrm); end;
    o := jsonb_strip_nulls(jsonb_build_object('stories', st, 'stories_drawn', (plan #>> '{metrics,stories}')::int,
      'homes', coalesce((f #>> '{unit_program,units}')::numeric, (plan #>> '{metrics,units}')::numeric), 'homes_drawn', (plan #>> '{metrics,units}')::numeric,
      'gsf', (plan #>> '{metrics,gsf}')::numeric, 'buildings', jsonb_array_length(plan->'buildings'),
      'building_homes', (select jsonb_agg(x->'homes') from jsonb_array_elements(plan #> '{building_code,buildings}') x),
      'elevator_cars', (plan #>> '{building_code,elevator_cars}')::int, 'code_ok', coalesce((plan #>> '{building_code,ok}')::boolean, false),
      'code_issues', plan #> '{building_code,issues}', 'stalls', (plan #>> '{metrics,stalls}')::numeric,
      'priced', coalesce((f->>'available')::boolean, false), 'price_reason', case when not coalesce((f->>'available')::boolean, false) then f->>'reason' end,
      'product', f->>'product', 'total_cost', round((f #>> '{uses,total_uses}')::numeric), 'stabilized_noi', round((f #>> '{revenue,stabilized_noi}')::numeric),
      'value', round((f #>> '{revenue,sale_value}')::numeric), 'profit', round((f #>> '{returns,profit}')::numeric),
      'yield_on_cost', (f #>> '{yield_and_coverage,stabilized_yield_on_cost}')::numeric));
    opts := opts || o; plans := plans || jsonb_build_object(st::text, plan);
  end loop;
  -- code-passing plans first; then most homes within the tolerance; then profit
  select coalesce(max((x->>'homes')::numeric), 0) into maxu from jsonb_array_elements(opts) x
   where x ? 'homes' and ((x->>'code_ok')::boolean or not exists (select 1 from jsonb_array_elements(opts) y where (y->>'code_ok')::boolean));
  select x into pick from jsonb_array_elements(opts) x
   where x ? 'homes' and ((x->>'code_ok')::boolean or not exists (select 1 from jsonb_array_elements(opts) y where (y->>'code_ok')::boolean))
     and (x->>'homes')::numeric >= maxu * (1 - tol)
   order by (x->>'priced')::boolean desc, (x->>'profit')::numeric desc nulls last, (x->>'homes')::numeric desc, (x->>'stories')::int desc limit 1;
  if pick is null then return base; end if;
  plan := plans -> (pick->>'stories');
  return plan || jsonb_build_object('flags', coalesce(plan->'flags', '[]'::jsonb) || to_jsonb('building_program_' || (pick->>'stories_drawn') || '_story_v1'),
    'building_program', jsonb_build_object('version', 'mf_building_program_v1', 'compared', true, 'stories', (pick->>'stories')::int, 'stories_brief', s,
      'chosen', pick, 'options', opts, 'skipped_for_time', case when jsonb_array_length(skipped) > 0 then skipped end,
      'seconds', round(extract(epoch from clock_timestamp() - t0)::numeric, 1),
      'basis', format('kept the best profit among plans that meet the building code and carry at least %s%% of the most homes (%s); walk-ups at %s stories or fewer, elevators from %s stories',
        round(100 * (1 - tol)), maxu, w, emin)));
end $function$
;

CREATE OR REPLACE FUNCTION public.fn_mf_frontage_plan_fitted(p_ogc_fid integer, p_ctx uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
declare base jsonb; best jsonb; cur jsonb; fit0 jsonb; fit jsonb; bestfit jsonb; planned numeric; s numeric; lo numeric := 1; hi numeric := null;
  tried jsonb := '[]'::jsonb; prev text := current_setting('mf.gsf_scale', true); held boolean := false; sitecap boolean := false; bestscale numeric := 1;
  t0 timestamptz := clock_timestamp(); budget numeric := coalesce((public.fn_mf_unit_program_cfg()->>'rework_budget_s')::numeric, 8); n int := 0; h numeric;
begin
  base := public.fn_mf_frontage_plan_by_program(p_ogc_fid, p_ctx);
  -- on when training.ai_config mf_unit_program.rework_to_fit is true, or for one session with mf.rework_to_fit = 'on'; 'off' compares
  if base is null or base ? 'error' or coalesce(current_setting('mf.rework_to_fit', true), '') = 'off'
     or not (coalesce((public.fn_mf_unit_program_cfg()->>'rework_to_fit')::boolean, false) or coalesce(current_setting('mf.rework_to_fit', true), '') = 'on') then return base; end if;
  if extract(epoch from clock_timestamp() - statement_timestamp()) >= coalesce((public.fn_mf_unit_program_cfg()->>'rework_stop_after_s')::numeric, 7) then
    return base || jsonb_build_object('rework_to_fit', jsonb_build_object('version', 'rework_to_fit_v2', 'skipped', 'no time left in this call for a redraw'));
  end if;
  fit0 := public.fn_mf_floor_fit_program(p_ogc_fid, base);
  planned := coalesce((fit0->>'planned')::numeric, (base#>>'{metrics,units}')::numeric, 0);
  if fit0 is null or (fit0->>'homes')::numeric >= planned then return base; end if;
  best := base; bestfit := fit0;
  s := least(2.0, greatest(1.05, round(planned / greatest((fit0->>'homes')::numeric, 1), 2)));
  while n < 5 and extract(epoch from clock_timestamp() - t0) < budget
        and extract(epoch from clock_timestamp() - statement_timestamp()) < coalesce((public.fn_mf_unit_program_cfg()->>'rework_stop_after_s')::numeric, 7) loop
    n := n + 1;
    perform set_config('mf.gsf_scale', s::text, true);
    cur := public.fn_mf_building_code(public.fn_mf_frontage_draft_at(p_ogc_fid, p_ctx, base #>> '{building_program,stories}'));
    if cur is null or cur ? 'error' or coalesce((cur#>>'{metrics,units}')::numeric, 0) < coalesce((base#>>'{metrics,units}')::numeric, 0) then
      tried := tried || jsonb_build_object('scale', s, 'result', coalesce(cur->>'error', 'fewer homes drawn'));
      hi := s;  -- the site gives no more than this
    else
      if coalesce((cur#>>'{metrics,gsf}')::numeric, 0) <= 1.01 * coalesce((base#>>'{metrics,gsf}')::numeric, 0) then
        tried := tried || jsonb_build_object('scale', s, 'gsf', cur#>'{metrics,gsf}', 'result', 'no more floor area: the site is at its buildable limit');
        sitecap := true; exit;
      end if;
      fit := public.fn_mf_floor_fit_program(p_ogc_fid, cur); h := (fit->>'homes')::numeric;
      tried := tried || jsonb_build_object('scale', s, 'gsf', cur#>'{metrics,gsf}', 'floor_fit', h);
      if h >= planned then
        if not held or s < bestscale then best := cur; bestfit := fit; bestscale := s; end if;
        held := true; hi := s;
      else
        if not held and h > (bestfit->>'homes')::numeric then best := cur; bestfit := fit; bestscale := s; end if;
        lo := s;
      end if;
    end if;
    -- next size: halve toward the smallest that holds; grow by the remaining shortfall while none holds yet
    if hi is null then
      exit when s >= 2.0;
      s := least(2.0, greatest(s + 0.05, round(s * planned / greatest(h, 1), 2)));
    else
      exit when hi - lo <= 0.08;
      s := round((lo + hi) / 2, 2);
    end if;
  end loop;
  perform set_config('mf.gsf_scale', coalesce(prev, ''), true);
  return best || jsonb_strip_nulls(jsonb_build_object('building_program', base->'building_program')) || jsonb_build_object(
    'flags', coalesce(best->'flags', '[]'::jsonb) || jsonb_build_array(case when held then 'reworked_to_fit_v1' else 'rework_to_fit_short_v1' end),
    'rework_to_fit', jsonb_build_object('version', 'rework_to_fit_v2', 'homes_planned', planned,
      'floor_fit_first_draw', fit0->'homes', 'floor_fit', bestfit->'homes', 'gsf_scale', bestscale, 'held', held, 'site_at_limit', sitecap, 'tried', tried,
      'gsf_first_draw', base#>'{metrics,gsf}', 'gsf', best#>'{metrics,gsf}', 'seconds', round(extract(epoch from clock_timestamp() - t0)::numeric, 1),
      'note', case when held then 'the buildings were redrawn larger until their floors hold the planned homes'
                   when sitecap then 'the site is at its buildable limit at these stories: the floors hold ' || (bestfit->>'homes') || ' of ' || planned || ' planned homes'
                   else 'not held: the floors hold ' || (bestfit->>'homes') || ' of ' || planned || ' planned homes at the largest building drawn within the time budget or the site' end));
exception when others then
  perform set_config('mf.gsf_scale', coalesce(prev, ''), true);
  return coalesce(base, jsonb_build_object('error', 'frontage_plan_fitted_failed'));
end $function$
;

CREATE OR REPLACE FUNCTION public.fn_plan_financials(p_ogc_fid integer, p_plan jsonb, p_opt jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
declare
  p0 jsonb := public.fn_mf_apply_unit_mix(p_ogc_fid, p_plan, p_opt);
  pf jsonb := public.fn_plan_proforma(p_ogc_fid, p0, p_opt);
  v_set text; v_product text; v_fin text; is_mf boolean; asm jsonb; v jsonb := '{}'::jsonb; used jsonb := '{}'::jsonb; k text; a jsonb;
  flags jsonb := '[]'::jsonb; method jsonb := '[]'::jsonb; need text[]; missing text[];
  n int; t_end int; m int; i int; s int; last_build int;
  land numeric; eq_refi numeric := 0; src_gap numeric; site numeric; vert numeric; soft numeric; feeamt numeric; hardmf numeric; devfee numeric; flat_fin numeric;
  cost numeric[]; rev numeric[]; eq numeric[]; eq_s numeric[]; lp_cf numeric[];
  gdv numeric; sell numeric; site_m int; build_m int; lag int; spm numeric;
  cm int; lu int; stab int; noi numeric; sale_value numeric; nrsf numeric; cap numeric; scost numeric;
  ltc numeric; rate numeric; feepct numeric; base_cost numeric; loan_fee numeric; equity_req numeric;
  equity_in numeric := 0; bal numeric := 0; peak_loan numeric := 0; interest numeric := 0; tot_dist numeric := 0; tot_rev numeric := 0;
  c numeric; r numeric; pay numeric; dist numeric; e numeric; bi numeric; x numeric;
  irr numeric; total_cost numeric; years jsonb; profit numeric; scen jsonb; sc record; sv numeric; delta numeric;
  co numeric; r8 numeric; r15 numeric; b8 numeric := 0; b15 numeric := 0; d1 numeric; d2 numeric; d3 numeric; rem numeric; inv numeric;
  t2 numeric; t3 numeric; lp_in numeric := 0; lp_dist numeric := 0; promote numeric := 0; wf jsonb; ops jsonb; opdef numeric := 0; hold numeric; gr numeric := 0; ge numeric := 0; exit_noi numeric; conc numeric := 0; yr numeric; int_dev numeric := 0; cur_rate numeric; refi_m int; perm numeric; netp numeric; pmt numeric; refi_done boolean := false; refi_costs numeric := 0; refi_j jsonb; mi numeric; ms record; rnoi numeric := 0;
begin
  if not coalesce((pf->>'available')::boolean, false) then
    return jsonb_build_object('available', false, 'reason', coalesce(pf->>'reason', 'no proforma'), 'proforma', pf);
  end if;
  v_set := pf->>'assumption_set'; v_product := pf->>'product'; is_mf := v_product like 'mf%';
  v_fin := case when is_mf then 'fin_mf' else 'fin_res' end;
  asm := cost.fn_assumptions(v_set, v_fin);
  for k, a in select * from jsonb_each(asm) loop
    if p_opt #>> array['fin_overrides', k] is not null then
      v := v || jsonb_build_object(k, (p_opt #>> array['fin_overrides', k])::numeric);
      used := used || jsonb_build_object(k, jsonb_build_object('value', (p_opt #>> array['fin_overrides', k])::numeric, 'source', 'caller override'));
    else
      v := v || jsonb_build_object(k, (a->>'value')::numeric);
      used := used || jsonb_build_object(k, jsonb_strip_nulls(jsonb_build_object('value', a->'value', 'unit', a->'unit', 'note', a->'note', 'proxy', a->'proxy')));
      if (a->>'proxy')::boolean then flags := flags || to_jsonb('proxy:' || v_fin || '.' || k); end if;
    end if;
  end loop;
  if is_mf and coalesce((p_opt->>'use_market_stats')::boolean, true) then
    for ms in select distinct on (s.stat) s.stat, s.value, s.as_of, s.source, case s.stat when 'stabilized_occupancy' then 'stabilized_occupancy' when 'cap_rate_avg' then 'exit_cap' end k
        from cost.market_stat s join public.market_county mc on mc.market = s.market join public.jurisdictions j on j.county_fips = mc.county_fips
       where j.jurisdiction_key = coalesce(p_opt->>'jurisdiction', cost.fn_parcel_jurisdiction(p_ogc_fid)) and s.stat in ('stabilized_occupancy', 'cap_rate_avg') order by s.stat, s.as_of desc loop
      if p_opt #>> array['fin_overrides', ms.k] is null then
        v := v || jsonb_build_object(ms.k, ms.value);
        used := used || jsonb_build_object(ms.k, jsonb_build_object('value', ms.value, 'source', ms.source, 'as_of', ms.as_of, 'basis', 'market figure'));
        flags := flags || to_jsonb('market_figure_used: ' || ms.k || ' ' || ms.value || ' (' || ms.source || ', ' || ms.as_of || ')');
      end if;
    end loop;
  end if;
  need := array['loan_ltc','sofr','loan_spread','loan_fee_pct','gp_coinvest_pct','pref_rate','tier2_lp_share','tier2_hurdle_irr','tier3_lp_share']
       || case when is_mf then array['construction_months','lease_up_months','months_stabilized_before_sale','stabilized_occupancy','exit_cap','exit_cap_bear_spread','exit_cap_bull_spread','sale_cost_pct']
               else array['site_months','starts_per_month','build_months','sale_lag_months','selling_cost_pct'] end;
  select array_agg(q) into missing from unnest(need) q where v->>q is null;
  if missing is not null then
    return jsonb_build_object('available', false, 'reason', 'missing financial assumptions: ' || array_to_string(missing, ', '), 'proforma', pf);
  end if;

  select coalesce(sum(amt) filter (where line = 'Land'), 0),
         coalesce(sum(amt) filter (where inp = 'financing_pct'), 0),
         coalesce(sum(amt) filter (where inp like 'fee:%'), 0),
         coalesce(sum(amt) filter (where inp = 'soft_pct'), 0),
         coalesce(sum(amt) filter (where inp in ('vertical_psf','gc_fee_per_home')), 0),
         coalesce(sum(amt) filter (where inp in ('hard_cost_psf','hard_cost_psf x vertical_share','elevator_cars')), 0),
         coalesce(sum(amt) filter (where inp = 'dev_fee_pct'), 0),
         coalesce(sum(amt) filter (where case when is_mf then inp like 'site:%' or inp = 'retaining_wall_sf'
           else line <> 'Land' and inp <> 'financing_pct' and inp not like 'fee:%'
             and inp not in ('soft_pct','vertical_psf','gc_fee_per_home','hard_cost_psf','dev_fee_pct') end), 0)
    into land, flat_fin, feeamt, soft, vert, hardmf, devfee, site
    from (select l->>'line' line, coalesce(l->>'input', '') inp, (l->>'amount')::numeric amt from jsonb_array_elements(pf->'budget') l) q;

  n := (pf #>> '{takeoff,units}')::numeric::int;
  ltc := (v->>'loan_ltc')::numeric; rate := (v->>'sofr')::numeric + (v->>'loan_spread')::numeric; feepct := (v->>'loan_fee_pct')::numeric;

  if is_mf then
    cm := greatest(1, (v->>'construction_months')::numeric::int); lu := greatest(1, case when (v->>'absorption_units_per_month')::numeric > 0 then ceil(n * (v->>'stabilized_occupancy')::numeric / (v->>'absorption_units_per_month')::numeric)::int else (v->>'lease_up_months')::numeric::int end);
    stab := greatest(0, (v->>'months_stabilized_before_sale')::numeric::int);
    cap := (v->>'exit_cap')::numeric; scost := (v->>'sale_cost_pct')::numeric;
    hold := coalesce((v->>'hold_years')::numeric, 0); t_end := case when hold > 0 then cm + greatest(lu, round(hold * 12)::int) else cm + lu + stab end;
    cost := array_fill(0::numeric, array[t_end + 1]); rev := array_fill(0::numeric, array[t_end + 1]);
    cost[1] := cost[1] + land;
    for m in 1..cm loop cost[m + 1] := cost[m + 1] + (hardmf + site + devfee + soft + feeamt) / cm; end loop;
    nrsf := (pf #>> '{revenue,sellable_sf}')::numeric;
    if p_opt->>'stabilized_noi' is not null then
      noi := (p_opt->>'stabilized_noi')::numeric;
    elsif p_opt->>'rent_psf_month' is not null and p_opt->>'opex_ratio' is not null then
      noi := nrsf * (p_opt->>'rent_psf_month')::numeric * 12 * (v->>'stabilized_occupancy')::numeric * (1 - (p_opt->>'opex_ratio')::numeric);
    else
      ops := public.fn_mf_operations(n, land + hardmf + site + devfee + soft + feeamt, coalesce(p_opt->>'jurisdiction', cost.fn_parcel_jurisdiction(p_ogc_fid)),
        (select pp.taxdist from public.parcels pp where pp.ogc_fid = p_ogc_fid),
        coalesce((select jsonb_build_object('lat', pp.lat, 'lon', pp.lon) from public.parcels pp where pp.ogc_fid = p_ogc_fid), '{}'::jsonb) || jsonb_strip_nulls(jsonb_build_object('unit_mix', coalesce(p0->'unit_mix', p0 #> '{metrics,unit_mix}'))) || p_opt || jsonb_build_object('stabilized_occupancy', (v->>'stabilized_occupancy')::numeric, 'assumption_set', v_set));
      flags := flags || coalesce(ops->'flags', '[]'::jsonb);
      if ops->>'noi' is not null then noi := (ops->>'noi')::numeric; end if;
    end if;
    if noi is not null then
      gr := coalesce((v->>'rent_growth')::numeric, 0); ge := coalesce((v->>'expense_growth')::numeric, 0);
      conc := case when ops->>'gross_potential_rent' is not null then (ops->>'gross_potential_rent')::numeric / 12 * (v->>'stabilized_occupancy')::numeric * coalesce((v->>'concession_months')::numeric, 0) else 0 end;
      for m in (cm + 1)..t_end loop if ops->>'noi' is not null then
          yr := floor((m - cm - 1) / 12.0);
          x := (ops->>'egi')::numeric / 12 * least(1, (m - cm)::numeric / lu) * power(1 + gr, yr) * (1 - (ops->>'mgmt_fee_pct')::numeric) - (ops->>'fixed_opex')::numeric / 12 * power(1 + ge, yr) - case when m - cm <= lu then conc / lu else 0 end;
          if x >= 0 then rev[m + 1] := rev[m + 1] + x; else cost[m + 1] := cost[m + 1] - x; opdef := opdef - x; end if;
        else
          rev[m + 1] := rev[m + 1] + noi / 12 * least(1, (m - cm)::numeric / lu);
        end if; end loop;
      yr := floor((t_end - cm) / 12.0);
      exit_noi := case when ops->>'noi' is not null then (ops->>'egi')::numeric * power(1 + gr, yr) * (1 - (ops->>'mgmt_fee_pct')::numeric) - (ops->>'fixed_opex')::numeric * power(1 + ge, yr) else noi end;
      rnoi := case when v->>'retail_exit_cap' is not null then coalesce((ops->>'retail_income')::numeric, 0) * (1 - coalesce((ops->>'mgmt_fee_pct')::numeric, 0)) * power(1 + gr, yr) else 0 end;
      sale_value := greatest(0, (exit_noi - rnoi) / cap + case when rnoi > 0 then rnoi / (v->>'retail_exit_cap')::numeric else 0 end);
      if noi <= 0 or exit_noi <= 0 then flags := flags || to_jsonb('income_does_not_cover_operating_costs: NOI is not positive, so no refinance and no sale value'::text); end if;
      rev[t_end + 1] := rev[t_end + 1] + sale_value * (1 - scost);
    end if;
    method := method || to_jsonb('Costs spread evenly over construction. Lease-up runs at the absorption pace, with concessions on first leases. Rents and expenses grow yearly. After stabilization the loan is interest only, paid from NOI, then refinanced into permanent debt when a refinance is set. Sale at the end of the hold on the next year of NOI over the exit cap'::text);
  else
    site_m := greatest(1, (v->>'site_months')::numeric::int); build_m := greatest(1, (v->>'build_months')::numeric::int);
    lag := greatest(0, (v->>'sale_lag_months')::numeric::int); spm := greatest(0.01, (v->>'starts_per_month')::numeric);
    sell := (v->>'selling_cost_pct')::numeric;
    last_build := site_m + floor((n - 1) / spm)::int + build_m;
    t_end := last_build + lag;
    cost := array_fill(0::numeric, array[t_end + 1]); rev := array_fill(0::numeric, array[t_end + 1]);
    cost[1] := cost[1] + land;
    for m in 1..site_m loop cost[m + 1] := cost[m + 1] + site / site_m; end loop;
    for m in 0..site_m loop cost[m + 1] := cost[m + 1] + feeamt / (site_m + 1); end loop;
    for m in 0..last_build loop cost[m + 1] := cost[m + 1] + soft / (last_build + 1); end loop;
    gdv := (pf #>> '{revenue,gdv}')::numeric;
    for i in 1..n loop
      s := site_m + floor((i - 1) / spm)::int;
      for m in (s + 1)..(s + build_m) loop cost[m + 1] := cost[m + 1] + vert / n / build_m; end loop;
      if gdv is not null then rev[s + build_m + lag + 1] := rev[s + build_m + lag + 1] + gdv / n * (1 - sell); end if;
    end loop;
    if gdv is null then flags := flags || to_jsonb('sales_revenue_missing: no local price for this parcel'::text); end if;
    method := method || to_jsonb('Sitework first, then homes start at the stated pace, each built evenly and sold after the lag. Fees paid during sitework. Soft costs spread over the build'::text);
  end if;

  select sum(q) into base_cost from unnest(cost) q;
  loan_fee := feepct * ltc * base_cost;
  cost[1] := cost[1] + loan_fee;
  equity_req := (1 - ltc) * (base_cost + loan_fee);
  eq := array_fill(0::numeric, array[t_end + 1]);
  cur_rate := rate;
  if is_mf and coalesce(hold, 0) > 0 and noi > 0 and coalesce((v->>'refi_ltv')::numeric, 0) > 0 and v->>'perm_rate' is not null then
    refi_m := cm + lu + coalesce((v->>'refi_months_after_stabilization')::numeric::int, 0);
    if refi_m >= t_end then refi_m := null; end if;
  end if;
  for m in 0..t_end loop
    bi := bal * cur_rate / 12; interest := interest + bi; bal := bal + bi;
    if not (is_mf and coalesce(hold, 0) > 0 and m > cm + lu) then int_dev := int_dev + bi; end if;
    c := cost[m + 1]; r := rev[m + 1]; tot_rev := tot_rev + r;
    if refi_m is not null and m = refi_m then
      yr := floor((m - cm - 1) / 12.0);
      x := case when ops->>'noi' is not null then (ops->>'egi')::numeric * power(1 + gr, yr) * (1 - (ops->>'mgmt_fee_pct')::numeric) - (ops->>'fixed_opex')::numeric * power(1 + ge, yr) else noi end;
      perm := (v->>'refi_ltv')::numeric * x / (cap + coalesce((v->>'refi_cap_spread')::numeric, 0));
      netp := perm * (1 - coalesce((v->>'refi_fee_pct')::numeric, 0)) - coalesce((v->>'refi_closing_costs')::numeric, 0);
      refi_costs := perm - netp;
      mi := (v->>'perm_rate')::numeric / 12;
      pmt := case when coalesce((v->>'perm_amort_years')::numeric, 0) > 0 then perm * mi / (1 - power(1 + mi, -(v->>'perm_amort_years')::numeric * 12)) else perm * mi end;
      refi_j := jsonb_build_object('month', m, 'noi', round(x), 'value', round(x / (cap + coalesce((v->>'refi_cap_spread')::numeric, 0))), 'loan', round(perm), 'construction_loan_repaid', round(bal),
        'net_proceeds', round(netp), 'cash_out', round(netp - bal), 'rate', (v->>'perm_rate')::numeric, 'annual_debt_service', round(pmt * 12), 'dscr', round(x / nullif(pmt * 12, 0), 2));
      if netp >= bal then r := r + (netp - bal); else c := c + (bal - netp); equity_req := equity_req + (bal - netp); eq_refi := eq_refi + (bal - netp); end if;
      bal := perm; cur_rate := (v->>'perm_rate')::numeric; refi_done := true;
    end if;
    pay := case when refi_done and m = refi_m then 0 when refi_done and m < t_end then least(pmt, r)
                when is_mf and coalesce(hold, 0) > 0 and m > cm + lu and m < t_end then least(bi, r) else least(bal, r) end; bal := bal - pay; r := r - pay;
    if r >= c then dist := r - c; c := 0; else c := c - r; dist := 0; end if;
    e := least(c, greatest(0, equity_req - equity_in)); equity_in := equity_in + e; bal := bal + (c - e);
    if not refi_done then peak_loan := greatest(peak_loan, bal); end if; tot_dist := tot_dist + dist;
    eq[m + 1] := dist - e;
  end loop;
  method := method || to_jsonb('Equity goes in first up to its share of cost, then the loan at SOFR plus the spread. Interest is added to the loan. All revenue repays the loan before any distribution'::text);

  total_cost := base_cost + loan_fee + int_dev;
  if tot_rev > 0 then profit := tot_rev - total_cost - (interest - int_dev) - refi_costs; irr := cost.fn_irr_monthly(eq); end if;
  if bal > 1 then flags := flags || to_jsonb('loan_not_repaid: ' || round(bal)::text || ' outstanding at the end of the schedule'); end if;

  -- bear / base / bull: only the sale price changes, so the difference lands in the last month's distribution
  if is_mf and noi is not null and bal <= 1 then
    scen := '[]'::jsonb;
    for sc in select * from (values ('Bear', (v->>'exit_cap_bear_spread')::numeric), ('Base', 0::numeric), ('Bull', (v->>'exit_cap_bull_spread')::numeric)) q(nm, spread) loop
      sv := (coalesce(exit_noi, noi) - rnoi) / (cap + sc.spread) + case when rnoi > 0 then rnoi / ((v->>'retail_exit_cap')::numeric + sc.spread) else 0 end; delta := (sv - sale_value) * (1 - scost);
      eq_s := eq; eq_s[t_end + 1] := eq_s[t_end + 1] + delta;
      if eq_s[t_end + 1] < 0 then
        scen := scen || jsonb_build_object('case', sc.nm, 'exit_cap', round(cap + sc.spread, 4), 'sale_value', round(sv), 'note', 'sale does not repay the loan');
      else
        scen := scen || jsonb_strip_nulls(jsonb_build_object('case', sc.nm, 'exit_cap', round(cap + sc.spread, 4), 'sale_value', round(sv), 'value_per_unit', round(sv / nullif(n, 0)),
          'profit', round(profit + delta), 'equity_multiple', round((tot_dist + delta) / nullif(equity_in, 0), 2), 'irr_annual', round(cost.fn_irr_monthly(eq_s), 4)));
      end if;
    end loop;
  end if;

  -- investor waterfall on the base case: return of capital and preferred return, then two promote tiers on the equity IRR
  if tot_dist > 0 then
    co := (v->>'gp_coinvest_pct')::numeric; t2 := (v->>'tier2_lp_share')::numeric; t3 := (v->>'tier3_lp_share')::numeric;
    r8 := power(1 + (v->>'pref_rate')::numeric, 1 / 12.0) - 1; r15 := power(1 + (v->>'tier2_hurdle_irr')::numeric, 1 / 12.0) - 1;
    lp_cf := array_fill(0::numeric, array[t_end + 1]);
    for m in 0..t_end loop
      b8 := b8 * (1 + r8); b15 := b15 * (1 + r15); x := eq[m + 1];
      if x < 0 then
        b8 := b8 - x; b15 := b15 - x; lp_cf[m + 1] := x * (1 - co); lp_in := lp_in - x * (1 - co);
      elsif x > 0 then
        d1 := least(x, b8); b8 := b8 - d1; b15 := greatest(0, b15 - d1);
        rem := x - d1; d2 := least(rem, b15); b15 := b15 - d2; d3 := rem - d2;
        inv := d1 + d2 * t2 + d3 * t3; promote := promote + d2 * (1 - t2) + d3 * (1 - t3);
        lp_cf[m + 1] := inv * (1 - co); lp_dist := lp_dist + inv * (1 - co);
      end if;
    end loop;
    wf := jsonb_build_object(
      'lp', jsonb_strip_nulls(jsonb_build_object('equity', round(lp_in), 'profit', round(lp_dist - lp_in), 'equity_multiple', round(lp_dist / nullif(lp_in, 0), 2), 'irr_annual', round(cost.fn_irr_monthly(lp_cf), 4))),
      'gp_coinvest', jsonb_build_object('equity', round(equity_in - lp_in), 'profit', round((lp_dist - lp_in) * co / nullif(1 - co, 0))),
      'gp_promote', round(promote), 'developer_fee_in_budget', round(devfee),
      'total_to_gp', round(promote + devfee + (lp_dist - lp_in) * co / nullif(1 - co, 0)));
  end if;

  select jsonb_agg(jsonb_build_object('year', y, 'costs', round(cs), 'revenue', round(rv), 'equity_cash_flow', round(ec)) order by y) into years
    from (select (j - 1) / 12 + 1 y, sum(cost[j]) cs, sum(rev[j]) rv, sum(eq[j]) ec from generate_series(1, t_end + 1) j group by 1) q;

  return jsonb_strip_nulls(jsonb_build_object(
    'available', true, 'version', case when is_mf then 'fin_v4' else 'fin_v3' end, 'model', case when is_mf then 'multifamily rental development' else 'residential for-sale development' end,
    'product', v_product, 'units', n, 'months', t_end,
    'land_basis', pf->'land_basis', 'uses', jsonb_build_object('land', round(land), 'sitework', nullif(round(site), 0), 'vertical', nullif(round(vert), 0), 'building', nullif(round(hardmf), 0),
        'developer_fee', nullif(round(devfee), 0), 'soft_costs', round(soft), 'city_fees', round(feeamt), 'operating_deficit', nullif(round(opdef), 0), 'financing_fee', round(loan_fee), 'interest_reserve', round(int_dev), 'interest_paid_from_operations', nullif(round(interest - int_dev), 0),
        'total_uses', round(total_cost), 'per_unit', round(total_cost / nullif(n, 0))),
    'sources', jsonb_strip_nulls(jsonb_build_object('equity_at_development', round(equity_in - eq_refi), 'equity_at_refinance', nullif(round(eq_refi), 0),
        'income_applied_before_loan_peak', case when total_cost - (equity_in - eq_refi) - peak_loan > 0 then round(total_cost - (equity_in - eq_refi) - peak_loan) end,
        'interest_added_to_loan_beyond_reserve', case when total_cost - (equity_in - eq_refi) - peak_loan < 0 then round(peak_loan + (equity_in - eq_refi) - total_cost) end,
        'total_sources', round(greatest(total_cost, (equity_in - eq_refi) + peak_loan)), 'total_uses', round(total_cost))) || jsonb_build_object('senior_debt_peak', round(peak_loan), 'equity', round(equity_in), 'debt_share_of_cost', round(peak_loan / nullif(total_cost, 0), 3), 'all_in_rate', round(rate, 4)),
    'unit_program', p0 #> '{metrics,unit_program}', 'revenue', jsonb_strip_nulls(jsonb_build_object('net_proceeds_and_income', nullif(round(tot_rev), 0), 'gross_sales', round(gdv), 'stabilized_noi', round(noi), 'exit_noi', round(exit_noi), 'hold_years', nullif(hold, 0), 'lease_up_months', lu, 'concessions', nullif(round(conc), 0), 'sale_value', round(sale_value))),
    'returns', jsonb_strip_nulls(jsonb_build_object('profit', round(profit), 'margin_on_cost', round(profit / nullif(total_cost, 0), 4),
        'equity_multiple', round(tot_dist / nullif(equity_in, 0), 2), 'irr_annual', round(irr, 4), 'irr_note', case when irr is null and tot_rev > 0 then 'no rate of return: the equity is not recovered' end)),
    'scenarios', scen,
    'yield_and_coverage', case when noi is not null then jsonb_strip_nulls(jsonb_build_object(
        'stabilized_yield_on_cost', round(noi / nullif(total_cost, 0), 4), 'development_spread', round(noi / nullif(total_cost, 0) - cap, 4),
        'value_to_cost', round(sale_value / nullif(total_cost, 0), 2), 'target_value_to_cost', (v->>'target_value_to_cost')::numeric,
        'dscr_interest_only', round(noi / nullif(peak_loan * rate, 0), 2), 'debt_yield', round(noi / nullif(peak_loan, 0), 4))) end,
    'refinance', refi_j, 'operations', ops, 'waterfall', wf,
    'financing_check', jsonb_build_object('flat_allowance_in_budget', round(flat_fin), 'modelled_interest_and_fee', round(int_dev + loan_fee)),
    'by_year', years,
    'monthly', case when coalesce((p_opt->>'monthly')::boolean, false) then jsonb_build_object('costs', to_jsonb(cost), 'revenue', to_jsonb(rev), 'equity', to_jsonb(eq)) end,
    'assumptions', used, 'method', method,
    'flags', coalesce(pf->'flags', '[]'::jsonb) || flags,
    'budget', pf->'budget'));
end $function$
;

CREATE OR REPLACE FUNCTION public.fn_plan_proforma(p_ogc_fid integer, p_plan jsonb, p_opt jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
declare
  v_set text := coalesce(p_opt->>'assumption_set', (select set_id from cost.assumption_set where is_default order by created_on desc limit 1));
  v_esc numeric := nullif(p_opt->>'escalation_annual','')::numeric;
  v_target numeric := nullif(p_opt->>'target_margin_on_cost','')::numeric;
  tk jsonb := public.fn_plan_takeoff(p_plan);
  v_product text; hs_mkt jsonb;
  asm jsonb; k text; a jsonb; f numeric;
  val jsonb := '{}'::jsonb;
  flags jsonb := '[]'::jsonb; lines jsonb := '[]'::jsonb; need text[]; missing text[] := '{}';
  n numeric; gsf numeric; home_sf numeric; sellable numeric;
  hard numeric := 0; cost_ex_land numeric := 0; land numeric; land_src text; lc jsonb; lb jsonb; pv record;
  pr jsonb; price_psf numeric; gdv numeric; total numeric; sc jsonb; site_amt numeric; fees jsonb;
  wall_sf numeric := coalesce(nullif(p_plan #>> '{metrics,retaining_wall_sf}','')::numeric, 0);
  site_asm jsonb; wall_rate numeric; wall_amt numeric := 0;
  earth_cy numeric := coalesce(nullif(p_plan #>> '{metrics,earthwork_cy}','')::numeric, 0); earth_rate numeric;
  -- cut and borrow (owner, 12-08): the cut and fill of the app's graded surface, priced as excavation plus imported borrow
  ew_cut numeric := nullif(p_plan #>> '{metrics,earthwork_cut_cy}','')::numeric;
  ew_fill numeric := nullif(p_plan #>> '{metrics,earthwork_fill_cy}','')::numeric;
  borrow_rate numeric; haul_load numeric; haul_cy numeric; haul_loads numeric;
begin
  v_product := coalesce(p_opt->>'product', tk->>'product');
  asm := cost.fn_assumptions(v_set, v_product);
  if asm = '{}'::jsonb then
    return jsonb_build_object('available', false, 'reason', format('no assumptions for product %s in set %s', v_product, v_set), 'takeoff', tk);
  end if;
  need := case when v_product like 'mf%' then array['hard_cost_psf','soft_pct','dev_fee_pct','financing_pct','efficiency']
               else array['vertical_psf','gc_fee_per_home','site_per_lot','soft_pct','financing_pct'] end;
  for k, a in select * from jsonb_each(asm) loop
    f := 1;
    if p_opt #>> array['overrides', k] is not null then
      val := val || jsonb_build_object(k, (p_opt #>> array['overrides', k])::numeric);
      asm := jsonb_set(asm, array[k], a || jsonb_build_object('source', 'caller override', 'basis', 'Override', 'proxy', false));
      continue;
    end if;
    if v_esc is not null and (a->>'unit') like '$%' and a->>'as_of' is not null then
      f := power(1 + v_esc, greatest(0, (current_date - (a->>'as_of')::date)) / 365.25);
    end if;
    val := val || jsonb_build_object(k, (a->>'value')::numeric * f);
    if (a->>'proxy')::boolean then flags := flags || to_jsonb('proxy:' || k); end if;
    if a->>'caveat' is not null then flags := flags || to_jsonb('caveat:' || k || ' - ' || (a->>'caveat')); end if;
  end loop;
  select array_agg(x) into missing from unnest(need) x where val->>x is null;
  if missing is not null then
    return jsonb_build_object('available', false, 'reason', 'missing cost inputs: ' || array_to_string(missing, ', '), 'product', v_product, 'assumption_set', v_set, 'takeoff', tk);
  end if;

  -- Retaining-wall construction rate from the site product (face SF = gradeSite length × height)
  if wall_sf > 0 then
    site_asm := cost.fn_assumptions(v_set, 'site');
    wall_rate := (site_asm #>> '{retaining_wall_sf,value}')::numeric;
    if wall_rate is not null then
      wall_amt := wall_sf * wall_rate;
      if (site_asm #>> '{retaining_wall_sf,proxy}')::boolean then flags := flags || to_jsonb('proxy:retaining_wall_sf'::text); end if;
      if site_asm #>> '{retaining_wall_sf,caveat}' is not null then
        flags := flags || to_jsonb(('caveat:retaining_wall_sf - ' || (site_asm #>> '{retaining_wall_sf,caveat}'))::text);
      end if;
      flags := flags || to_jsonb('retaining_wall_construction_from_gradeSite_face_sf'::text);
    end if;
  end if;

  n := (tk->>'units')::numeric;
  if v_product like 'mf%' then
    gsf := (tk->>'gsf')::numeric;
    if gsf is null or gsf <= 0 then return jsonb_build_object('available', false, 'reason', 'plan has no building area', 'takeoff', tk); end if;
    -- sitework priced separately from the building (owner, 12-09: "Sitework and hard costs should be priced
    -- separately"), when the plan sends its own quantities: the building takes the vertical share of the all-in GC
    -- rate, the site is priced from the plan through fn_site_cost as subdivisions are
    if coalesce(p_plan->>'site_takeoff', '') = 'plan' and val->>'vertical_share' is not null and coalesce((p_opt->>'site_per_lot_only')::boolean, false) is not true then
      sc := public.fn_site_cost(p_ogc_fid, p_plan, v_set);
    end if;
    if sc is not null and (sc->>'available')::boolean then
      hard := gsf * (val->>'hard_cost_psf')::numeric * (val->>'vertical_share')::numeric;
      lines := lines || jsonb_build_object('line','Building hard cost (vertical; sitework priced separately)','qty',gsf,'qty_unit','GSF','rate',round((val->>'hard_cost_psf')::numeric * (val->>'vertical_share')::numeric,2),'amount',round(hard),'input','hard_cost_psf x vertical_share');
      lines := lines || (sc->'lines');
      site_amt := (sc->>'total')::numeric;
      hard := hard + site_amt;
      flags := flags || (sc->'flags') || to_jsonb(format('mf_sitework_from_plan: building at %s%% of the all-in GC rate, site from the plan quantities', round((val->>'vertical_share')::numeric * 100, 1))::text);
    else
      hard := gsf * (val->>'hard_cost_psf')::numeric;
      lines := lines || jsonb_build_object('line','Hard cost (GC contract, all in)','qty',gsf,'qty_unit','GSF','rate',round((val->>'hard_cost_psf')::numeric,2),'amount',round(hard),'input','hard_cost_psf');
    end if;
    if wall_amt > 0 and not coalesce(sc->'lines' @> '[{"input":"site:retaining_wall_sf"}]'::jsonb, false) then
      lines := lines || jsonb_build_object('line','Retaining wall (CIP construction)','qty',round(wall_sf,1),'qty_unit','SF face','rate',round(wall_rate,2),'amount',round(wall_amt),'input','retaining_wall_sf');
      hard := hard + wall_amt;
    end if;
    -- elevators on a garden-rate plan: the garden rate has no conveying (mf_building_program.elevator_car_cost, DELUX final draw)
    if v_product = 'mf_garden' and coalesce(nullif(p_plan #>> '{building_code,elevator_cars}', '')::int, 0) > 0
       and nullif(public.fn_mf_building_program_cfg()->>'elevator_car_cost', '') is not null then
      lines := lines || jsonb_build_object('line', 'Elevators (garden rate has none)', 'qty', (p_plan #>> '{building_code,elevator_cars}')::int, 'qty_unit', 'car',
        'rate', (public.fn_mf_building_program_cfg()->>'elevator_car_cost')::numeric,
        'amount', round((p_plan #>> '{building_code,elevator_cars}')::int * (public.fn_mf_building_program_cfg()->>'elevator_car_cost')::numeric), 'input', 'elevator_cars',
        'source', 'DELUX WeHo final draw 2026-05-26: elevators $305,800 + shaft scaffolding $35,000, two cars', 'basis', 'Actual');
      hard := hard + (p_plan #>> '{building_code,elevator_cars}')::int * (public.fn_mf_building_program_cfg()->>'elevator_car_cost')::numeric;
    end if;
    lines := lines || jsonb_build_object('line','Developer fee','qty',round(hard),'qty_unit','$ hard cost','rate',round((val->>'dev_fee_pct')::numeric,4),'amount',round(hard * (val->>'dev_fee_pct')::numeric),'input','dev_fee_pct');
    cost_ex_land := hard * (1 + (val->>'dev_fee_pct')::numeric);
    sellable := gsf * (val->>'efficiency')::numeric;
  else
    if n is null or n <= 0 then return jsonb_build_object('available', false, 'reason', 'plan has no homes or lots', 'takeoff', tk); end if;
    hs_mkt := case when nullif(p_opt->>'home_sf','') is null and tk->>'home_sf' is null
                   then public.fn_res_market_home_size(p_ogc_fid, case when v_product = 'th' then 'th' else 'sfd' end) end;
    home_sf := coalesce(nullif(p_opt->>'home_sf','')::numeric, (tk->>'home_sf')::numeric,
                        case when coalesce((hs_mkt->>'available')::boolean, false) then (hs_mkt->>'home_sf')::numeric end, (val->>'home_sf')::numeric);
    if home_sf is null then return jsonb_build_object('available', false, 'reason', 'no home size', 'takeoff', tk); end if;
    if p_opt->>'home_sf' is not null or tk->>'home_sf' is not null then flags := flags - 'proxy:home_sf';
    elsif coalesce((hs_mkt->>'available')::boolean, false) then flags := (flags - 'proxy:home_sf') || to_jsonb('home_size_from_local_homes: ' || (hs_mkt->>'basis'));
    elsif hs_mkt is not null then flags := flags || to_jsonb('home_size_is_the_assumption: ' || coalesce(hs_mkt->>'reason', 'no local homes')); end if;
    if (p_plan ? 'pave_wkt' or coalesce(p_plan->>'site_takeoff', '') = 'plan') and coalesce((p_opt->>'site_per_lot_only')::boolean, false) is not true then
      sc := public.fn_site_cost(p_ogc_fid, p_plan, v_set);
    end if;
    if sc is not null and (sc->>'available')::boolean then
      -- fn_site_cost already includes retaining-wall construction when face SF is present
      lines := lines || (sc->'lines'); site_amt := (sc->>'total')::numeric; flags := (flags - 'proxy:site_per_lot') || (sc->'flags');
    else
      lines := lines || jsonb_build_object('line','Sitework','qty',n,'qty_unit','lot','rate',round((val->>'site_per_lot')::numeric),'amount',round(n * (val->>'site_per_lot')::numeric),'input','site_per_lot');
      site_amt := n * (val->>'site_per_lot')::numeric; flags := flags || to_jsonb('sitework_priced_per_lot_not_from_takeoff'::text);
      if wall_amt > 0 then
        lines := lines || jsonb_build_object('line','Retaining wall (CIP construction)','qty',round(wall_sf,1),'qty_unit','SF face','rate',round(wall_rate,2),'amount',round(wall_amt),'input','retaining_wall_sf');
        site_amt := site_amt + wall_amt;
      end if;
      -- the engine grading's cut/fill, priced on top of the per-lot sitework when the plan sends it
      if earth_cy > 0 then
        earth_rate := (cost.fn_assumptions(v_set, 'site') #>> '{excavation_cy,value}')::numeric;
        if earth_rate is not null and coalesce(p_plan->>'earthwork_pricing', '') = 'cut_and_borrow' and ew_cut is not null and ew_fill is not null then
          -- every CY cut at the excavation rate (TDOT 203-01 includes disposing of surplus off site); the net import at borrow (203-03)
          borrow_rate := (cost.fn_assumptions(v_set, 'site') #>> '{borrow_cy,value}')::numeric;
          lines := lines || jsonb_build_object('line', case when ew_cut > ew_fill
              then 'Earthwork excavation (cut, surplus loaded for export)'
              else 'Earthwork excavation (cut, placed as fill on site)' end,
            'qty', round(ew_cut), 'qty_unit', 'CY', 'rate', round(earth_rate, 2), 'amount', round(ew_cut * earth_rate), 'input', 'site:excavation_cy');
          site_amt := site_amt + ew_cut * earth_rate;
          -- surplus cut leaves the site by the truckload (owner, 12-08: "You just have to pay per load")
          if ew_cut > ew_fill then
            haul_load := (cost.fn_assumptions(v_set, 'site') #>> '{haul_off_load,value}')::numeric;
            haul_cy := (cost.fn_assumptions(v_set, 'site') #>> '{rule_haul_cy_per_load,value}')::numeric;
            if haul_load is not null and haul_cy > 0 then
              haul_loads := ceil((ew_cut - ew_fill) / haul_cy);
              lines := lines || jsonb_build_object('line', format('Export surplus (haul off, %s CY)', to_char(round(ew_cut - ew_fill), 'FM999,999,999')),
                'qty', haul_loads, 'qty_unit', 'load', 'rate', round(haul_load, 2), 'amount', round(haul_loads * haul_load), 'input', 'site:haul_off_load');
              site_amt := site_amt + haul_loads * haul_load;
            else
              flags := flags || to_jsonb('earthwork_export_unpriced: no haul-off rate in the cost set'::text);
            end if;
          end if;
          if ew_fill > ew_cut then
            if borrow_rate is null then
              borrow_rate := earth_rate;
              flags := flags || to_jsonb('earthwork_import_priced_at_excavation_rate'::text);
            end if;
            lines := lines || jsonb_build_object('line', 'Import fill (borrow)', 'qty', round(ew_fill - ew_cut), 'qty_unit', 'CY', 'rate', round(borrow_rate, 2), 'amount', round((ew_fill - ew_cut) * borrow_rate), 'input', 'site:borrow_cy');
            site_amt := site_amt + (ew_fill - ew_cut) * borrow_rate;
          end if;
          flags := flags || to_jsonb(format('earthwork_balance: cut %s CY, fill %s CY, %s', round(ew_cut), round(ew_fill),
            case when ew_fill > ew_cut then 'import ' || round(ew_fill - ew_cut) || ' CY' when ew_cut > ew_fill then 'export ' || round(ew_cut - ew_fill) || ' CY' else 'balanced' end))
            || to_jsonb('earthwork_from_app_grading_cut_and_borrow'::text);
        elsif earth_rate is not null then
          lines := lines || jsonb_build_object('line','Earthwork (cut/fill model)','qty',round(earth_cy),'qty_unit','CY','rate',round(earth_rate,2),'amount',round(earth_cy * earth_rate),'input','site:excavation_cy');
          site_amt := site_amt + earth_cy * earth_rate;
          flags := flags || to_jsonb('earthwork_from_engine_grading_added_to_per_lot_sitework'::text) || to_jsonb('proxy:excavation_cy'::text);
        end if;
      end if;
    end if;
    lines := lines || jsonb_build_object('line','Vertical construction','qty',n * home_sf,'qty_unit','home SF','rate',round((val->>'vertical_psf')::numeric,2),'amount',round(n * home_sf * (val->>'vertical_psf')::numeric),'input','vertical_psf');
    lines := lines || jsonb_build_object('line','GC fee','qty',n,'qty_unit','home','rate',round((val->>'gc_fee_per_home')::numeric),'amount',round(n * (val->>'gc_fee_per_home')::numeric),'input','gc_fee_per_home');
    hard := site_amt + n * (home_sf * (val->>'vertical_psf')::numeric + (val->>'gc_fee_per_home')::numeric);
    cost_ex_land := hard;
    sellable := n * home_sf;
  end if;
  lines := lines || jsonb_build_object('line','Soft costs and design','qty',round(hard),'qty_unit','$ hard cost','rate',round((val->>'soft_pct')::numeric,4),'amount',round(hard * (val->>'soft_pct')::numeric),'input','soft_pct');
  lines := lines || jsonb_build_object('line','Financing','qty',round(hard),'qty_unit','$ hard cost','rate',round((val->>'financing_pct')::numeric,4),'amount',round(hard * (val->>'financing_pct')::numeric),'input','financing_pct');
  cost_ex_land := cost_ex_land + hard * ((val->>'soft_pct')::numeric + (val->>'financing_pct')::numeric);

  fees := public.fn_dev_fees(v_product, n, hard, p_opt || jsonb_build_object(
    'jurisdiction', coalesce(p_opt->>'jurisdiction', cost.fn_parcel_jurisdiction(p_ogc_fid)),
    'quantities', jsonb_strip_nulls(jsonb_build_object(
        'disturbed_sf', coalesce(case when coalesce(p_plan->>'site_takeoff', '') = 'plan' then nullif(p_plan #>> '{metrics,disturbed_sf}', '')::numeric end, round(nullif(p_plan->>'site_acres', '')::numeric * 43560)),
        'water_main_lf', coalesce(case when coalesce(p_plan->>'site_takeoff', '') = 'plan' then nullif(p_plan #>> '{metrics,water_main_lf}', '')::numeric end, (sc #>> '{quantities,street_ft}')::numeric + (sc #>> '{quantities,drive_ft}')::numeric),
        'sewer_main_lf', coalesce(case when coalesce(p_plan->>'site_takeoff', '') = 'plan' then nullif(p_plan #>> '{metrics,sewer_main_lf}', '')::numeric end, (sc #>> '{quantities,street_ft}')::numeric + (sc #>> '{quantities,drive_ft}')::numeric)))
      || coalesce(p_opt->'quantities', '{}'::jsonb)));
  lines := lines || (fees->'lines'); cost_ex_land := cost_ex_land + (fees->>'total')::numeric; flags := flags || (fees->'flags');
  if p_opt->>'land_price' is not null then
    land := (p_opt->>'land_price')::numeric; land_src := 'caller';
  else
    lc := cost.fn_land_comps(p_ogc_fid, jsonb_strip_nulls(jsonb_build_object('use', case when v_product like 'mf%' then 'multifamily' end)) || coalesce(p_opt->'land_comp', '{}'::jsonb) || jsonb_build_object('assumption_set', v_set));
    select coalesce(landval, 0)::numeric landval, coalesce(improvval, 0)::numeric improvval into pv from public.parcels where ogc_fid = p_ogc_fid;
    if coalesce((lc->>'available')::boolean, false) then
      land := (lc->>'land_price')::numeric; land_src := 'recorded land sales';
      lb := lc || jsonb_build_object('method', 'recorded land sales');
      flags := flags || coalesce(lc->'flags', '[]'::jsonb);
    else
      land := pv.landval; land_src := 'county appraised land value';
      lb := jsonb_build_object('method', 'county appraised land value', 'land_price', round(land), 'why_no_comps', lc->'reason',
              'searched', lc->'searched', 'subject', lc->'subject', 'other_zoning_nearby_not_used', lc->'other_zoning_nearby_not_used');
      flags := flags || to_jsonb('land_from_county_appraisal_no_land_sales'::text);
    end if;
    if pv.improvval > 0 then
      lb := lb || jsonb_build_object('existing_building_appraised', pv.improvval);
      flags := flags || to_jsonb('existing_building_not_in_land_price'::text);
    end if;
  end if;
  if lb is null then lb := jsonb_build_object('method', 'caller', 'land_price', round(land)); end if;
  land := coalesce(land, 0);
  lines := lines || jsonb_build_object('line','Land','amount',round(land),'input',land_src);
  total := cost_ex_land + land;

  select jsonb_agg(l || case when asm ? (l->>'input') then jsonb_build_object('source', asm #> array[l->>'input','source'], 'basis', asm #> array[l->>'input','basis'],
            'as_of', asm #> array[l->>'input','as_of'], 'from_project', asm #> array[l->>'input','from_project'], 'proxy', asm #> array[l->>'input','proxy'])
            when l->>'input' = 'retaining_wall_sf' and site_asm is not null then jsonb_build_object('source', site_asm #> '{retaining_wall_sf,source}', 'basis', site_asm #> '{retaining_wall_sf,basis}',
            'as_of', site_asm #> '{retaining_wall_sf,as_of}', 'proxy', site_asm #> '{retaining_wall_sf,proxy}')
            else '{}'::jsonb end)
    into lines from jsonb_array_elements(lines) l;

  if p_opt->>'price_psf' is not null then
    price_psf := (p_opt->>'price_psf')::numeric; pr := jsonb_build_object('source', 'caller');
  else
    pr := null;
    if v_product not like 'mf%' then
      select (select cost.fn_new_home_pricing(pp.lat::numeric, pp.lon::numeric, w) || jsonb_build_object('search', w->>'search', 'search_step', w->>'step', 'dense', w->'dense', 'lookback_months', w->'lookback_months') from cost.fn_new_home_window(pp.lat::numeric, pp.lon::numeric, v_set) w) || jsonb_build_object('min_n', (q.a2 #>> '{new_home_min_n,value}')::int)
        into pr from public.parcels pp, (select cost.fn_assumptions(v_set, 'price_res') a2) q where pp.ogc_fid = p_ogc_fid and pp.lat is not null;
      if coalesce((pr->>'n')::int, 0) >= coalesce((pr->>'min_n')::int, 1) then
        flags := flags || to_jsonb('price_from_new_home_sales: ' || (pr->>'n') || ' recorded new-home sales, ' || (pr->>'search') || ', latest ' || (pr->>'latest_sale') || '. Untrended');
        pr := jsonb_build_object('new_home', pr, 'n_comps', pr->'n', 'confidence', 'new-home sales, public records');
      else
        flags := flags || to_jsonb('too_few_new_home_sales_nearby: ' || coalesce(pr->>'n', '0') || ' found. Price is from resale comps');
        pr := null;
      end if;
    end if;
    if pr is null then pr := public.fn_local_pricing(p_ogc_fid); end if;
    price_psf := coalesce((pr #>> '{new_home,price_psf,p50}')::numeric, (pr #>> '{price_per_building_sf,p50}')::numeric);
    if coalesce(pr->>'confidence','unknown') in ('insufficient','low') then flags := flags || to_jsonb('pricing_confidence_' || (pr->>'confidence')); end if;
  end if;
  if v_esc is null then flags := flags || to_jsonb('costs_not_escalated'::text); end if;
  if price_psf is not null and price_psf > 0 then gdv := sellable * price_psf; else flags := flags || to_jsonb('no_local_sales_pricing'::text); end if;

  return jsonb_strip_nulls(jsonb_build_object(
    'available', true, 'version', 'uw_v1', 'product', v_product, 'assumption_set', v_set,
    'takeoff', tk, 'budget', lines,
    'hard_cost', round(hard), 'cost_ex_land', round(cost_ex_land), 'land', round(land), 'land_basis', jsonb_strip_nulls(lb), 'total_cost', round(total),
    'cost_per_unit', case when n > 0 then round(total / n) end,
    'revenue', jsonb_strip_nulls(jsonb_build_object('basis', 'for-sale value from local sales, price per building SF', 'sellable_sf', round(sellable), 'price_psf', price_psf,
        'n_sales', pr->'n_comps', 'confidence', pr->'confidence', 'gdv', round(gdv))),
    'margin_on_cost', case when gdv is not null and total > 0 then round((gdv - total) / total, 4) end,
    'residual_land_value', case when gdv is not null and v_target is not null then round(gdv / (1 + v_target) - cost_ex_land) end,
    'escalation_annual', v_esc, 'target_margin_on_cost', v_target,
    'flags', flags));
end
$function$
;
