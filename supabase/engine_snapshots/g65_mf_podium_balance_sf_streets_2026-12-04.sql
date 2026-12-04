-- Engine snapshot 2026-12-04: apartment podium-outside-UZO + balance tiebreak (release 78),
-- subdivision grid street generator (fn_sf_grid_streets, not wired into fn_sf_v1_plan),
-- street network metrics/audit, engine-taught training export (v5-v7), window-fit check.
-- Exported with pg_get_functiondef from project okxrvetbzpoazrybhcqj. Reference only; live DB is the source of truth.

-- public.fn_generate_mf_site_plan_v2
CREATE OR REPLACE FUNCTION public.fn_generate_mf_site_plan_v2(p_ogc_fid integer, p_typology text, p_seed integer, p_pins jsonb, p_parent uuid, p_persist boolean, p_context_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
AS $function$
-- g59: engine plan, then the frontage drafter's plan when, counted on one basis (homes the plan's floor area and stalls carry at the code parking ratio),
-- it is at least as many homes, breaks no more layout rules, and is better on homes or on failed checks. mf.frontage_gate = 'off' returns the engine plan.
-- g63: then the podium plan on overlay parcels whose brief calls for structured parking, under the approved pick rule.
declare base jsonb; alt jsonb; cur jsonb; pod jsonb; rules text[]; bchk jsonb; achk jsonb; cchk jsonb; pchk jsonb; bu numeric; bur numeric; au numeric; cu numeric; pu numeric;
  br int; ar int; pers jsonb; fair jsonb; ctx uuid; kind text := 'engine'; tol numeric; bal boolean := false; nomore boolean := coalesce((public.fn_mf_site_balance_cfg()->>'enabled')::boolean, false) and coalesce((public.fn_mf_site_balance_cfg()->>'no_more_failed_checks')::boolean, false);
begin
  base := public.fn_generate_mf_site_plan_v2_engine(p_ogc_fid, p_typology, p_seed, p_pins, p_parent, p_persist, p_context_id);
  if coalesce(nullif(current_setting('mf.frontage_gate', true), ''), 'on') <> 'on' or base is null or base ? 'error' or base ? 'ai_pick'
     or (p_pins is not null and jsonb_typeof(p_pins) = 'array' and jsonb_array_length(p_pins) > 0) or p_parent is not null or coalesce(p_seed, 1) <> 1
     or lower(coalesce(p_typology, 'multifamily')) <> 'multifamily' then return base; end if;
  cur := base; ctx := coalesce(nullif(base->>'context_id', '')::uuid, p_context_id);
  begin
    bchk := public.fn_mf_design_checks(p_ogc_fid, base); cchk := bchk;
    bur := coalesce((base#>>'{metrics,units_est}')::numeric, (base#>>'{metrics,units}')::numeric, 0); cu := bur;
    alt := public.fn_generate_mf_frontage_plan(p_ogc_fid, 'multifamily', 1, ctx, false);
    if alt is not null and not (alt ? 'error') then
      rules := public.fn_mf_layout_rules();
      achk := public.fn_mf_design_checks(p_ogc_fid, alt); au := (alt#>>'{metrics,units}')::numeric;
      fair := public.fn_mf_plan_parked_program(p_ogc_fid, ctx, coalesce((base#>>'{metrics,gfa_sqft}')::numeric, (base#>>'{metrics,gsf}')::numeric),
                coalesce((base#>>'{metrics,stalls}')::numeric, (base#>>'{parking,stalls}')::numeric)::int);
      bu := case when coalesce((fair->>'uzo')::boolean, false) then greatest(coalesce((fair->>'u')::numeric, bur), bur) else coalesce((fair->>'u')::numeric, bur) end;
      br := (select count(*) from jsonb_array_elements_text(coalesce(bchk->'fails', '[]'::jsonb)) f where f = any(rules));
      ar := (select count(*) from jsonb_array_elements_text(coalesce(achk->'fails', '[]'::jsonb)) f where f = any(rules));
      bal := nomore and (achk->>'n_fail')::int < (bchk->>'n_fail')::int
        and exists(select 1 from jsonb_array_elements_text(coalesce(bchk->'fails', '[]'::jsonb)) f where public.fn_mf_site_balance_cfg()->'balance_rules' ? f)
        and not exists(select 1 from jsonb_array_elements_text(coalesce(achk->'fails', '[]'::jsonb)) f where public.fn_mf_site_balance_cfg()->'balance_rules' ? f)
        and (not (coalesce((public.fn_mf_site_balance_cfg()->>'tiebreak_only')::boolean, false) or coalesce(current_setting('mf.balance_tiebreak', true), '') = 'on')
             or au >= coalesce((public.fn_mf_ai_default_cfg()->>'units_within')::numeric, 0.98) * bu);
      if bal or (au >= bu and ar <= br and (au > bu or (achk->>'n_fail')::int < (bchk->>'n_fail')::int) and (not nomore or (achk->>'n_fail')::int <= (bchk->>'n_fail')::int)) then
        kind := 'frontage'; cchk := achk; cu := au;
        cur := alt || jsonb_build_object('plan_pattern', base->'plan_pattern', 'buildability', base->'buildability',
          'flags', coalesce(alt->'flags', '[]'::jsonb) || jsonb_build_array('engine_default_replaced_by_frontage_plan_v1'),
          'default_replaced', jsonb_build_object('site_balance_swap', bal and not (au >= bu), 'rule', case when bal and not (au >= bu) then 'the engine plan paves or builds over more of the site than approved plans do; this plan stays within those shares and fails fewer checks, with fewer homes. Otherwise: ' else '' end || 'homes counted as the plan''s floor area and stalls carry them at the code parking ratio: at least as many homes, no more layout-rule breaks, and more homes or fewer failed checks',
            'engine_generator', base->>'generator_version', 'engine_units_reported', bur, 'engine_units_parked', fair->'u', 'urban_zoning_overlay_no_parking_minimum', fair->'uzo', 'engine_fails', bchk->'fails', 'plan_fails', achk->'fails'));
      end if;
    end if;
  exception when others then cur := base; kind := 'engine'; end;
  begin
    if coalesce((public.fn_mf_ai_default_cfg()->>'enabled')::boolean, false)
       and (public.fn_get_planner_solver_brief(ctx, p_ogc_fid)#>>'{solver_brief,parking,strategy}') = 'structured' then
      pod := public.fn_generate_podium_site_plan(p_ogc_fid, 'multifamily', 1, ctx);
      if pod is not null and not (pod ? 'error') and (coalesce((pod#>>'{metrics,uzo}')::boolean, false)
             or ((coalesce((public.fn_mf_ai_default_cfg()->>'podium_outside_uzo')::boolean, false) or coalesce(current_setting('mf.podium_outside_uzo', true), '') = 'on')
                 and coalesce((pod#>>'{metrics,stalls}')::numeric, 0) >= coalesce((pod#>>'{metrics,stalls_required}')::numeric, 1e9))) then
        tol := coalesce((public.fn_mf_ai_default_cfg()->>'units_within')::numeric, 1);
        pchk := public.fn_mf_design_checks(p_ogc_fid, pod); pu := coalesce((pod#>>'{metrics,units}')::numeric, 0);
        if (coalesce((public.fn_mf_ai_default_cfg()->>'podium_outside_uzo')::boolean, false) or coalesce(current_setting('mf.podium_outside_uzo', true), '') = 'on')
           and coalesce((public.fn_mf_unit_program_cfg()->>'enabled')::boolean, false) then
          pu := coalesce((public.fn_mf_unit_program_feedback(p_ogc_fid, pod || jsonb_build_object('typology','multifamily'))#>>'{metrics,units}')::numeric, pu);
          cu := coalesce((public.fn_mf_unit_program_feedback(p_ogc_fid, cur || jsonb_build_object('typology','multifamily'))#>>'{metrics,units}')::numeric, cu);
        end if;
        if pu >= tol * greatest(pu, cu) and (cu < tol * greatest(pu, cu) or (pchk->>'n_fail')::int < (cchk->>'n_fail')::int) and (not nomore or (pchk->>'n_fail')::int <= (cchk->>'n_fail')::int) then
          kind := 'podium';
          cur := pod || jsonb_build_object('plan_pattern', base->'plan_pattern', 'buildability', base->'buildability',
            'design_source', 'podium drafter v1 (structured parking), picked over the ' || case when cur ? 'default_replaced' then 'frontage plan' else 'engine default' end,
            'flags', coalesce(pod->'flags', '[]'::jsonb) || jsonb_build_array('first_plan_podium_pick_v1'),
            'default_replaced', jsonb_build_object('rule', 'overlay parcel whose brief calls for structured parking: within ' || tol || ' of most homes, then fewest failed checks; ties to the plan already chosen',
              'engine_generator', base->>'generator_version', 'engine_units_reported', bur, 'other_plan_units', cu, 'other_plan_fails', cchk->'fails', 'plan_fails', pchk->'fails'));
        end if;
      end if;
    end if;
  exception when others then null; end;
  if kind <> 'engine' and p_persist then
    begin pers := public.fn_mf_persist_plan(p_ogc_fid, ctx, cur, case kind when 'podium' then 'podium_v1' else 'mf_frontage_v2' end); cur := cur || coalesce(pers, '{}'::jsonb);
    exception when others then null; end;
  end if;
  return cur;
end $function$
;

-- public.fn_mf_unit_program_feedback
CREATE OR REPLACE FUNCTION public.fn_mf_unit_program_feedback(p_ogc_fid integer, p_plan jsonb, p_force boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare cfg jsonb := public.fn_mf_unit_program_cfg(); out jsonb; um jsonb; n int; seq text[]; blds jsonb := '[]'::jsonb; b jsonb;
  tot numeric; alloc int[]; rem numeric[]; i int; k int; pos int := 1; nb int; mix jsonb; t text; byt jsonb; wf boolean; cap_i numeric[]; wavg numeric; lvl numeric; gg geometry; over int := 0; hi int; dropped int := 0; wfinfo jsonb := '{"applied": false}'::jsonb; mixall jsonb := '{}'::jsonb; u_before int; cap_sum numeric := 0;
begin
  if p_plan is null or p_plan ? 'error' or not (p_force or coalesce((cfg->>'enabled')::boolean, false)) then return p_plan; end if;
  if lower(coalesce(p_plan->>'typology', 'multifamily')) not in ('multifamily', 'apartment') then return p_plan; end if;
  out := public.fn_mf_apply_unit_mix(p_ogc_fid, p_plan, '{}'::jsonb);
  um := out#>'{metrics,unit_program}';
  if um is null then
    return p_plan || jsonb_build_object('flags', coalesce(p_plan->'flags', '[]'::jsonb) || jsonb_build_array('unit_program_not_available'));
  end if;
  n := (um->>'units')::int;
  -- the homes in an interleaved order: the k-th home of a type sits at (k - 0.5) / count along the sequence
  select array_agg(ty order by (kk - 0.5) / cnt, ty) into seq
  from (select e.key ty, e.value::int cnt from jsonb_each_text(um->'unit_mix') e where e.value::int > 0) m, generate_series(1, m.cnt) kk;
  nb := coalesce(jsonb_array_length(p_plan->'buildings'), 0);
  if nb > 0 and seq is not null then
    select sum(coalesce((x->>'gsf')::numeric, 0)) into tot from jsonb_array_elements(p_plan->'buildings') x;
    alloc := array_fill(0, array[nb]); rem := array_fill(0::numeric, array[nb]);
    for i in 1..nb loop
      b := p_plan->'buildings'->(i - 1);
      rem[i] := case when tot > 0 then n * coalesce((b->>'gsf')::numeric, 0) / tot else n::numeric / nb end;
      alloc[i] := floor(rem[i]); rem[i] := rem[i] - alloc[i];
    end loop;
    k := n - (select sum(a) from unnest(alloc) a);
    for i in (select ord from unnest(rem) with ordinality r(v, ord) order by v desc, ord limit greatest(k, 0)) loop alloc[i] := alloc[i] + 1; end loop;
    wf := coalesce((cfg->>'window_fit')::boolean, false) or coalesce(current_setting('mf.window_fit', true), '') = 'on';
    if wf then
      select sum(e.value::numeric * s.width_ft) / nullif(sum(e.value::numeric), 0) into wavg
      from jsonb_each_text(um->'unit_mix') e join public.unit_spec s on s.typology = 'multifamily' and s.unit_type = e.key;
      cap_i := array_fill(1000000::numeric, array[nb]); u_before := n;
      if wavg is not null then
        for i in 1..nb loop
          b := p_plan->'buildings'->(i - 1);
          gg := case when b ? 'geom_2274' then st_setsrid(st_geomfromgeojson(b->'geom_2274'), 2274) end;
          lvl := coalesce(nullif(b->>'residential_levels', '')::numeric, nullif(b->>'stories', '')::numeric, nullif(b->>'floors', '')::numeric, 1);
          if gg is not null and not st_isempty(gg) then cap_i[i] := floor(st_perimeter(gg) / wavg) * greatest(lvl, 1); end if;
          if alloc[i] > cap_i[i] then over := over + (alloc[i] - cap_i[i]::int); alloc[i] := cap_i[i]::int; end if;
        end loop;
        while over > 0 loop
          select ord into hi from unnest(cap_i) with ordinality c(v, ord) where c.v - alloc[ord] >= 1 order by c.v - alloc[ord] desc, ord limit 1;
          exit when hi is null;
          alloc[hi] := alloc[hi] + 1; over := over - 1; hi := null;
        end loop;
        dropped := over;
        wfinfo := jsonb_build_object('applied', true, 'version', 'window_fit_v1', 'weighted_unit_width_ft', round(wavg, 1), 'homes_before', u_before, 'homes_dropped', dropped, 'source', 'building perimeter / unit_spec widths x levels');
      end if;
    end if;
    for i in 1..nb loop
      mix := '{}'::jsonb;
      for k in pos .. pos + alloc[i] - 1 loop t := seq[k]; mix := mix || jsonb_build_object(t, coalesce((mix->>t)::int, 0) + 1); end loop;
      pos := pos + alloc[i];
      blds := blds || ((p_plan->'buildings'->(i - 1)) || jsonb_build_object('units', alloc[i], 'unit_mix', mix));
    end loop;
    out := out || jsonb_build_object('buildings', blds);
  if dropped > 0 then
    select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) into mixall from (select e.key k, sum(e.value::int) v from jsonb_array_elements(blds) x, jsonb_each_text(x->'unit_mix') e group by e.key) q;
    n := n - dropped;
    out := jsonb_set(jsonb_set(jsonb_set(out, '{metrics,units}', to_jsonb(n)), '{metrics,unit_program,units}', to_jsonb(n)), '{metrics,unit_program,unit_mix}', mixall);
    um := jsonb_set(jsonb_set(um, '{units}', to_jsonb(n)), '{unit_mix}', mixall);
  end if;
  end if;
  select coalesce(jsonb_object_agg(x->>'unit_type', jsonb_build_object('net_sf', x->'net_sf', 'rent_month', x->'rent_month')), '{}'::jsonb) into byt
  from jsonb_array_elements(coalesce(um->'by_type', '[]'::jsonb)) x;
  return out || jsonb_build_object(
    'flags', coalesce(p_plan->'flags', '[]'::jsonb) || jsonb_build_array('unit_program_from_market_v1'),
    'unit_program_feedback', jsonb_build_object('version', 'unit_program_feedback_v2', 'units_generator', p_plan#>'{metrics,units}',
      'units', um->'units', 'binding', um->'binding', 'unit_mix', um->'unit_mix', 'by_type', byt, 'avg_net_sf', um->'avg_net_sf',
      'rent_comps', um->'rent_comps', 'home_size', p_plan->'home_size', 'window_fit', wfinfo));
exception when others then
  return p_plan || jsonb_build_object('flags', coalesce(p_plan->'flags', '[]'::jsonb) || jsonb_build_array('unit_program_feedback_error'));
end $function$
;

-- public.fn_sf_grid_streets
CREATE OR REPLACE FUNCTION public.fn_sf_grid_streets(p_ogc_fid integer, p_d_ft double precision, p_opt jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare P jsonb := public.fn_sf_v1_params(); site geometry; c geometry; ang double precision; rs geometry; bb box2d;
  row_ double precision := coalesce((p_opt->>'row_ft')::double precision, (P->>'row_ft')::double precision);
  blk double precision := coalesce((p_opt->>'block_len_ft')::double precision, (P->>'grid_block_len_ft')::double precision);
  tol double precision := coalesce((P->>'frame_site_tol_deg')::double precision, 7);
  minseg double precision := coalesce((select value from training.sf_network_params where key='min_interior_segment_ft'), 125);
  S double precision; off double precision; inner_ geometry; lines geometry[] := '{}'; y double precision; x double precision; net geometry; comp geometry; out_ geometry; nlong int := 0; ncross int := 0;
begin
  select (select d.geom from st_dump(p.geom_2274) d order by st_area(d.geom) desc limit 1) into site from public.parcels p where p.ogc_fid = p_ogc_fid;
  if site is null then return jsonb_build_object('error','no parcel'); end if;
  site := st_makevalid(site); c := st_centroid(site);
  -- dominant boundary direction (mod 90), length weighted within tol
  with seg as (select d.geom g, st_length(d.geom) l, (degrees(st_azimuth(st_startpoint(d.geom), st_endpoint(d.geom)))::numeric % 90)::double precision a from st_dumpsegments(st_exteriorring(site)) d where st_length(d.geom) > 5)
  select s1.a into ang from seg s1 join seg s2 on least(abs(s2.a - s1.a), 90 - abs(s2.a - s1.a)) < tol group by s1.a, s1.l order by sum(s2.l) desc, s1.l desc limit 1;
  ang := coalesce(coalesce((p_opt->>'angle_deg')::double precision, ang), 0);
  -- work in a frame where streets run along x (azimuth ang -> x axis)
  rs := st_rotate(site, radians(ang - 90), c);
  bb := box2d(rs);
  S := 2 * p_d_ft + row_;
  off := p_d_ft + row_ / 2;
  inner_ := st_buffer(rs, -(off) + 1);
  if inner_ is null or st_isempty(inner_) then return jsonb_build_object('error','site too narrow for a street with lots on both sides', 'angle_deg', ang); end if;
  -- long streets: every S, centred so the leftover is split between the two long sides
  declare ny int := floor(((st_ymax(bb) - st_ymin(bb)) - 2 * off) / S)::int; y0 double precision;
  begin
    if ny < 0 then ny := 0; end if;
    y0 := st_ymin(bb) + off + (((st_ymax(bb) - st_ymin(bb)) - 2 * off) - ny * S) / 2;
    for i in 0..ny loop
      y := y0 + i * S;
      lines := lines || st_makeline(st_point(st_xmin(bb) - 10, y, 2274), st_point(st_xmax(bb) + 10, y, 2274)); nlong := nlong + 1;
    end loop;
  end;
  -- cross streets: every block length, centred, only where 2+ long streets exist or to reach the frontage (the engine adds the link)
  declare nx int := floor((st_xmax(bb) - st_xmin(bb) - 2 * off) / blk)::int; x0 double precision;
  begin
    if nlong >= 2 and nx >= 0 then
      x0 := st_xmin(bb) + off + ((st_xmax(bb) - st_xmin(bb) - 2 * off) - nx * blk) / 2;
      for j in 0..nx loop
        x := x0 + j * blk;
        lines := lines || st_makeline(st_point(x, st_ymin(bb) - 10, 2274), st_point(x, st_ymax(bb) + 10, 2274)); ncross := ncross + 1;
      end loop;
    end if;
  end;
  net := st_collectionextract(st_intersection(st_node(st_collect(lines)), inner_), 2);
  -- drop pieces shorter than a block; keep the largest connected network
  select st_collect(d.geom) into net from st_dump(st_linemerge(net)) d where st_length(d.geom) >= minseg;
  if net is null then return jsonb_build_object('error','no street piece long enough', 'angle_deg', ang); end if;
  if coalesce((p_opt->>'keep_all')::boolean, false) then comp := net; else select g into comp from (select unnest(st_clusterintersecting(d.geom)) g from st_dump(net) d) q order by st_length(g) desc limit 1; end if;
  out_ := st_rotate(comp, -radians(ang - 90), c);
  return jsonb_build_object('version','sf_grid_streets_v1','streets_wkt', st_astext(out_, 1), 'angle_deg', round(ang::numeric,1), 'long_streets', nlong, 'cross_streets', ncross,
    'street_ft', round(st_length(out_)), 'block_depth_ft', S, 'block_len_ft', blk, 'lot_depth_ft', p_d_ft, 'row_ft', row_);
end $function$
;

-- training.fn_mf_default_vs_ai_batch
CREATE OR REPLACE FUNCTION training.fn_mf_default_vs_ai_batch(p_tag text, p_fids integer[], p_ai_tag text, p_seconds integer DEFAULT 90)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare f int; n int := 0; t0 timestamptz := clock_timestamp(); pl jsonb; ck jsonb; ai jsonb;
begin
  foreach f in array p_fids loop
    exit when clock_timestamp() - t0 > make_interval(secs => p_seconds);
    if not exists (select 1 from training.mf_default_vs_ai where run_tag=p_tag and fid=f and arm='default') then
      begin
        pl := public.fn_generate_mf_site_plan_v2_app(f, 'multifamily', 1, null, null, false, null);
        ck := case when pl is null or pl ? 'error' then null else public.fn_mf_design_checks(f, pl) end;
      exception when others then pl := jsonb_build_object('error', left(sqlerrm,200)); ck := null; end;
      insert into training.mf_default_vs_ai values (p_tag, f, 'default', coalesce(pl->>'generator_version', pl->>'error'), (pl#>>'{metrics,units}')::int, (ck->>'n_fail')::int, ck->'fails', pl);
      n := n + 1;
    end if;
    if not exists (select 1 from training.mf_default_vs_ai where run_tag=p_tag and fid=f and arm='ai') then
      select plan into ai from training.mfgen_full_test where tag=p_ai_tag and fid=f and plan is not null and plan <> 'null'::jsonb;
      if ai is not null then
        begin
          pl := public.fn_mf_unit_program_feedback(f, ai || jsonb_build_object('typology','multifamily'));
          ck := public.fn_mf_design_checks(f, pl);
        exception when others then pl := jsonb_build_object('error', left(sqlerrm,200)); ck := null; end;
      else pl := jsonb_build_object('error','model produced no drafted plan'); ck := null; end if;
      insert into training.mf_default_vs_ai values (p_tag, f, 'ai', p_ai_tag, (pl#>>'{metrics,units}')::int, (ck->>'n_fail')::int, ck->'fails', pl);
    end if;
  end loop;
  return n;
end $function$
;

-- training.fn_mf_switch_test
CREATE OR REPLACE FUNCTION training.fn_mf_switch_test(p_tag text, p_arm text, p_fids integer[], p_seconds integer DEFAULT 95)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
-- arms: off | pod (mf.podium_outside_uzo) | pod_bal (+ mf.balance_tiebreak). Called as the app calls: context compiled first.
declare f int; k int := 0; t0 timestamptz := clock_timestamp(); c uuid; pl jsonb; ck jsonb;
begin
  perform set_config('mf.podium_outside_uzo', case when p_arm in ('pod','pod_bal') then 'on' else '' end, true);
  perform set_config('mf.balance_tiebreak', case when p_arm in ('bal','pod_bal') then 'on' else '' end, true);
  foreach f in array p_fids loop
    exit when clock_timestamp() - t0 > make_interval(secs => p_seconds);
    continue when exists (select 1 from training.mf_switch_test where tag=p_tag and fid=f and arm=p_arm);
    begin
      c := nullif(public.fn_compile_planner_context(f, 'multifamily', '{}'::jsonb)->>'context_id','')::uuid;
      pl := public.fn_generate_mf_site_plan_v2_app(f, 'multifamily', 1, null, null, false, c);
      ck := case when pl is null or pl ? 'error' then null else public.fn_mf_design_checks(f, pl) end;
    exception when others then pl := jsonb_build_object('error', left(sqlerrm,200)); ck := null; end;
    insert into training.mf_switch_test values (p_tag, f, p_arm, coalesce(pl->>'generator_version', pl->>'error'), (pl#>>'{metrics,units}')::int, (ck->>'n_fail')::int, ck->'fails');
    k := k + 1;
  end loop;
  return k;
end $function$
;

-- training.fn_mf_teach_batch
CREATE OR REPLACE FUNCTION training.fn_mf_teach_batch(p_round text, p_run_id text, p_n integer DEFAULT 4, p_seconds integer DEFAULT 95)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare f int; k int := 0; t0 timestamptz := clock_timestamp(); pl jsonb; ck jsonb; r jsonb;
begin
  for f in select fid from training.mf_teach_parcel where fid % coalesce(nullif(current_setting('mf.teach_mod', true), '')::int, 3) = coalesce(nullif(current_setting('mf.teach_part', true), '')::int, fid % coalesce(nullif(current_setting('mf.teach_mod', true), '')::int, 3)) order by fid loop
    exit when clock_timestamp() - t0 > make_interval(secs => p_seconds);
    if not exists (select 1 from training.mf_teach_plan where round=p_round and fid=f and arm='default') then
      begin
        pl := public.fn_generate_mf_site_plan_v2_app(f, 'multifamily', 1, null, null, false, null);
        ck := case when pl is null or pl ? 'error' then null else public.fn_mf_design_checks(f, pl) end;
      exception when others then pl := jsonb_build_object('error', left(sqlerrm,200)); ck := null; end;
      insert into training.mf_teach_plan values (p_round, f, 'default', (pl#>>'{metrics,units}')::int, (ck->>'n_fail')::int, ck->'fails', pl);
      k := k + 1;
    end if;
    exit when clock_timestamp() - t0 > make_interval(secs => p_seconds);
    if p_run_id is not null and not exists (select 1 from training.mf_teach_plan where round=p_round and fid=f and arm='model') then
      begin
        r := training.fn_mfgen_full_plan(f, p_run_id, p_n);
        if r->'plan' is null or r->'plan' = 'null'::jsonb then pl := jsonb_build_object('error', coalesce(r->>'error','model produced no drafted plan')); ck := null;
        else pl := public.fn_mf_unit_program_feedback(f, (r->'plan') || jsonb_build_object('typology','multifamily')); ck := public.fn_mf_design_checks(f, pl); end if;
      exception when others then pl := jsonb_build_object('error', left(sqlerrm,200)); ck := null; end;
      insert into training.mf_teach_plan values (p_round, f, 'model', (pl#>>'{metrics,units}')::int, (ck->>'n_fail')::int, ck->'fails', pl);
    end if;
  end loop;
  return k;
end $function$
;

-- training.fn_mf_teach_lines
CREATE OR REPLACE FUNCTION training.fn_mf_teach_lines(p_round text, p_seconds integer DEFAULT 95)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare r record; k int := 0; t0 timestamptz := clock_timestamp(); s jsonb; pl jsonb; mx numeric := (select value from training.product_class_params where key='teach_max_fails'); ln jsonb;
begin
  for r in
    with d as (select fid, units du, n_fail df, plan dp from training.mf_teach_plan where round=p_round and arm='default'),
         m as (select fid, units mu, n_fail mf, plan mp from training.mf_teach_plan where round=p_round and arm='model')
    select t.fid, t.split, case when du is null then 'model' when mu is null then 'default'
             when mu >= 0.98*greatest(mu,du) and (du < 0.98*greatest(mu,du) or mf < df) then 'model' else 'default' end arm, d.du, d.df, d.dp, m.mu, m.mf, m.mp
    from training.mf_teach_parcel t left join d using (fid) left join m using (fid)
    where (du is not null or mu is not null)
      and not exists (select 1 from training.mf_teach_line l where l.round=p_round and l.fid=t.fid)
  loop
    exit when clock_timestamp() - t0 > make_interval(secs => p_seconds);
    pl := case when r.arm='model' then r.mp else r.dp end;
    if (case when r.arm='model' then r.mf else r.df end) > mx then
      insert into training.mf_teach_line values (p_round, r.fid, r.arm, (pl#>>'{metrics,units}')::int, case when r.arm='model' then r.mf else r.df end, null);
      continue;
    end if;
    begin
      s := training.fn_mfgen_site(r.fid, 'multifamily', nullif(pl->>'context_id','')::uuid);
      ln := jsonb_build_object('pid', 'eng_' || r.fid, 'typ', 'multifamily', 'split', r.split, 'src', 'engine', 'recent', true, 'pos', true,
        'site', s->>'site_wkt', 'ctx', jsonb_build_object('boundary_edges', coalesce(s->'edges','[]'::jsonb)), 'loc', coalesce(s->'loc','{}'::jsonb),
        'b', (select jsonb_agg(jsonb_build_object('w', st_astext(st_setsrid(st_geomfromgeojson(b->'geom_2274'),2274),1),
                 't', case when pl->>'generator_version' ilike 'podium%' then 'podium' when pl->>'generator_version' ilike 'wrap%' then 'wrap'
                           when coalesce((b->>'stories')::numeric,3) >= 4 then 'stacked_flats' else 'garden_walk_up' end,
                 'u', b->'units', 's', coalesce(b->>'role','')))
              from jsonb_array_elements(pl->'buildings') b where b ? 'geom_2274'),
        'p', (select jsonb_agg(st_astext(st_setsrid(st_geomfromgeojson(x->'geom_2274'),2274),1)) from jsonb_array_elements(coalesce(pl#>'{parking,bays}','[]'::jsonb)) x where x ? 'geom_2274'),
        'd', (select st_astext(st_collect(st_setsrid(st_geomfromgeojson(x->'geom_2274'),2274)),1) from jsonb_array_elements(case when jsonb_typeof(pl->'drives')='array' then pl->'drives' else '[]'::jsonb end) x where x ? 'geom_2274'),
        'tm', jsonb_build_object('units', pl#>'{metrics,units}', 'stalls', coalesce(pl#>'{parking,stalls_provided}', pl#>'{parking,stalls}')),
        'teach', jsonb_build_object('round', p_round, 'arm', r.arm, 'generator', pl->>'generator_version', 'n_fail', case when r.arm='model' then r.mf else r.df end));
      insert into training.mf_teach_line values (p_round, r.fid, r.arm, (pl#>>'{metrics,units}')::int, case when r.arm='model' then r.mf else r.df end, ln::text);
    exception when others then
      insert into training.mf_teach_line values (p_round, r.fid, r.arm, null, null, null);
    end;
    k := k + 1;
  end loop;
  return k;
end $function$
;

-- training.fn_mf_unit_window_check
CREATE OR REPLACE FUNCTION training.fn_mf_unit_window_check(p_plan jsonb, p_ogc_fid integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'training', 'extensions'
AS $function$
-- v2: uses each building's own unit_mix (the market program the app draws) when the plan carries one; otherwise the unit program's default mix (v1 behaviour).
-- Owner rule 2026-12-01: every unit needs windows in the bedrooms and living space; a courtyard is not required when the building is too narrow.
declare up jsonb := public.fn_unit_program('multifamily'); u record;
  wavg numeric := 0; davg numeric := 0; dmax numeric := 0; mixsum numeric := 0; corr numeric := (up->>'corridor_clear_ft')::numeric;
  tot_units numeric := coalesce((p_plan#>>'{metrics,units}')::numeric, 0); tot_gsf numeric := 0; allowed_depth numeric;
  b jsonb; g geometry; lv numeric; ub numeric; per_lv numeric; need numeric; cap numeric; dep numeric;
  rows jsonb := '[]'::jsonb; max_units numeric := 0; all_ok boolean := true; used_mix boolean := false;
  bw numeric; bn numeric; bdmax numeric; b_wavg numeric; b_allowed numeric; has_mix boolean; mx record; w_by jsonb := '{}'::jsonb; d_by jsonb := '{}'::jsonb;
begin
  if p_plan is null or p_plan ? 'error' or coalesce(jsonb_array_length(p_plan->'buildings'),0)=0 then
    return jsonb_build_object('version','unit_window_v2','pass',null,'not_checked',coalesce(p_plan->>'error','no_buildings'));
  end if;
  for u in select x->>'type' t, (x->>'width_ft')::numeric w, (x->>'depth_ft')::numeric d, (x->>'default_mix_pct')::numeric m from jsonb_array_elements(up->'units') x loop
    wavg := wavg + u.w*u.m; davg := davg + u.d*u.m; mixsum := mixsum + u.m; dmax := greatest(dmax, u.d);
    w_by := w_by || jsonb_build_object(u.t, u.w); d_by := d_by || jsonb_build_object(u.t, u.d);
  end loop;
  wavg := wavg/nullif(mixsum,0); davg := davg/nullif(mixsum,0);
  allowed_depth := 2*dmax + corr;
  select coalesce(sum((x->>'gsf')::numeric),0) into tot_gsf from jsonb_array_elements(p_plan->'buildings') x;
  for b in select x from jsonb_array_elements(p_plan->'buildings') x loop
    g := st_setsrid(st_geomfromgeojson(b->'geom_2274'), 2274);
    if g is null or st_isempty(g) then continue; end if;
    lv := coalesce(nullif(b->>'residential_levels','')::numeric, nullif(b->>'stories','')::numeric, nullif(b->>'floors','')::numeric, 1);
    has_mix := jsonb_typeof(b->'unit_mix') = 'object' and b->'unit_mix' <> '{}'::jsonb;
    b_wavg := wavg; b_allowed := allowed_depth; bw := null;
    if has_mix then
      bw := 0; bn := 0; bdmax := 0;
      for mx in select e.key t, e.value::numeric c from jsonb_each_text(b->'unit_mix') e loop
        if w_by ? mx.t then bw := bw + mx.c*(w_by->>mx.t)::numeric; bn := bn + mx.c; bdmax := greatest(bdmax, (d_by->>mx.t)::numeric); end if;
      end loop;
      if bn > 0 then b_wavg := bw/bn; b_allowed := 2*bdmax + corr; ub := bn; used_mix := true; else has_mix := false; end if;
    end if;
    if not has_mix then ub := tot_units * coalesce((b->>'gsf')::numeric,0) / nullif(tot_gsf,0); end if;
    per_lv := ub / greatest(lv,1);
    need := per_lv * b_wavg;
    cap := st_perimeter(g);
    dep := case when (cap/4)^2 - st_area(g) >= 0 then cap/4 - sqrt((cap/4)^2 - st_area(g)) else 2*st_area(g)/cap end;
    rows := rows || jsonb_build_object('structure', b->>'structure_id', 'role', b->>'role', 'levels', lv, 'units', round(ub,1),
      'depth_ft', round(dep,1), 'depth_ok', dep <= b_allowed, 'allowed_depth_ft', round(b_allowed,1), 'mix_used', has_mix, 'unit_width_avg_ft', round(b_wavg,1),
      'facade_ft', round(cap), 'facade_needed_ft', round(need), 'facade_ok', cap >= need,
      'max_units_by_facade', floor(cap / b_wavg) * lv);
    max_units := max_units + floor(cap / b_wavg) * lv;
    if dep > b_allowed or cap < need then all_ok := false; end if;
  end loop;
  return jsonb_build_object('version','unit_window_v2','pass',all_ok,'units_in_plan',tot_units,'max_units_by_facade',max_units,'plan_mix_used',used_mix,
    'allowed_bar_depth_ft', allowed_depth, 'weighted_unit_width_ft', round(wavg,1), 'weighted_unit_depth_ft', round(davg,1), 'corridor_ft', corr,
    'unit_program_source', up->>'source', 'unit_program_confidence', up->>'confidence', 'buildings', rows);
end $function$
;

-- training.fn_mf_window_check_batch
CREATE OR REPLACE FUNCTION training.fn_mf_window_check_batch(p_tag text, p_fids integer[])
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO 'public', 'training', 'extensions'
AS $function$
declare fid int; ctx uuid; pl jsonb; n int := 0;
begin
  foreach fid in array p_fids loop
    continue when exists (select 1 from training.mf_window_check_run where run_tag = p_tag and ogc_fid = fid);
    begin
      ctx := (public.fn_compile_planner_context(fid,'multifamily','{}'::jsonb)->>'context_id')::uuid;
      pl := public.fn_generate_mf_site_plan_v2(fid,'multifamily',1,'[]'::jsonb,null,false,ctx);
      insert into training.mf_window_check_run(run_tag, ogc_fid, generator, units, check_result)
      values (p_tag, fid, pl->>'generator_version', (pl#>>'{metrics,units}')::numeric, case when pl ? 'error' then pl else training.fn_mf_unit_window_check(pl, fid) end);
      n := n + 1;
    exception when others then
      insert into training.mf_window_check_run(run_tag, ogc_fid, generator, check_result) values (p_tag, fid, 'error', jsonb_build_object('error', sqlerrm));
    end;
  end loop; return n; end $function$
;

-- training.fn_ml_push_mfgen_v5
CREATE OR REPLACE FUNCTION training.fn_ml_push_mfgen_v5(p_dataset text, p_chunk integer DEFAULT 40)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
-- v5 (2026-12-03): street frontage from traced road/curb edges, drives from drive-aisle lines, pre-2011 built sites removed.
declare i integer := 0; txt text; r jsonb; sent integer := 0; lines integer := 0;
begin
  loop
    select string_agg(line, E'\n' order by rn) into txt from training.mfgen_export_v5_cache where rn > i * p_chunk and rn <= (i + 1) * p_chunk;
    exit when txt is null or txt = '';
    r := training.fn_ml_call('/ingest', 'ingest', jsonb_build_object('dataset', p_dataset, 'name', 'plans_' || lpad(i::text, 3, '0'), 'text', txt), 60000);
    if (r->>'http') is distinct from '200' then return jsonb_build_object('dataset', p_dataset, 'sent', sent, 'failed_chunk', i, 'reply', r); end if;
    sent := sent + 1; lines := lines + coalesce((r->'body'->>'lines')::int, 0); i := i + 1;
  end loop;
  return jsonb_build_object('dataset', p_dataset, 'sent', sent, 'lines', lines);
end $function$
;

-- training.fn_ml_push_mfgen_v6
CREATE OR REPLACE FUNCTION training.fn_ml_push_mfgen_v6(p_dataset text, p_chunk integer DEFAULT 25)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
-- v6 (2026-12-03): v5 plus product categories from training.plan_product_audit (main = measured; building types from training.building_form_map).
declare i integer := 0; txt text; r jsonb; sent integer := 0; lines integer := 0;
begin
  loop
    select string_agg(line, E'\n' order by rn) into txt from training.mfgen_export_v6_cache where rn > i * p_chunk and rn <= (i + 1) * p_chunk;
    exit when txt is null or txt = '';
    r := training.fn_ml_call('/ingest', 'ingest', jsonb_build_object('dataset', p_dataset, 'name', 'plans_' || lpad(i::text, 3, '0'), 'text', txt), 60000);
    if (r->>'http') is distinct from '200' then return jsonb_build_object('dataset', p_dataset, 'sent', sent, 'failed_chunk', i, 'reply', r); end if;
    sent := sent + 1; lines := lines + coalesce((r->'body'->>'lines')::int, 0); i := i + 1;
  end loop;
  return jsonb_build_object('dataset', p_dataset, 'sent', sent, 'lines', lines);
end $function$
;

-- training.fn_ml_push_mfgen_v7
CREATE OR REPLACE FUNCTION training.fn_ml_push_mfgen_v7(p_dataset text, p_chunk integer DEFAULT 25)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
-- v7 (2026-12-03): v6 + round-1 engine-taught winners (training.mf_teach_line r1: pick-rule winners on 287 Davidson training parcels, <=2 failed checks).
declare i integer := 0; txt text; r jsonb; sent integer := 0; lines integer := 0;
begin
  loop
    select string_agg(line, E'\n' order by rn) into txt from training.mfgen_export_v7_cache where rn > i * p_chunk and rn <= (i + 1) * p_chunk;
    exit when txt is null or txt = '';
    r := training.fn_ml_call('/ingest', 'ingest', jsonb_build_object('dataset', p_dataset, 'name', 'plans_' || lpad(i::text, 3, '0'), 'text', txt), 60000);
    if (r->>'http') is distinct from '200' then return jsonb_build_object('dataset', p_dataset, 'sent', sent, 'failed_chunk', i, 'reply', r); end if;
    sent := sent + 1; lines := lines + coalesce((r->'body'->>'lines')::int, 0); i := i + 1;
  end loop;
  return jsonb_build_object('dataset', p_dataset, 'sent', sent, 'lines', lines);
end $function$
;

-- training.fn_sf_netpick_batch
CREATE OR REPLACE FUNCTION training.fn_sf_netpick_batch(p_tag text, p_fids integer[], p_seconds integer DEFAULT 95)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare f int; k int := 0; t0 timestamptz := clock_timestamp(); t1 timestamptz; a text; pl jsonb; m jsonb;
begin
  foreach f in array p_fids loop
    foreach a in array array['default','single','neighborhood','grid','loop'] loop
      exit when clock_timestamp() - t0 > make_interval(secs => p_seconds);
      continue when exists (select 1 from training.sf_netpick_test where tag=p_tag and ogc_fid=f and arm=a);
      -- other grammars only where the default breaks a street rule
      if a <> 'default' and coalesce((select jsonb_array_length(breaks) from training.sf_netpick_test where tag=p_tag and ogc_fid=f and arm='default'), 0) = 0 then continue; end if;
      t1 := clock_timestamp();
      begin pl := public.fn_sf_v1_plan(f, case when a='default' then '{}'::jsonb else jsonb_build_object('pattern', a) end); m := training.fn_sf_street_network_metrics(pl);
      exception when others then pl := jsonb_build_object('error', left(sqlerrm,200)); m := '{}'::jsonb; end;
      insert into training.sf_netpick_test values (p_tag, f, a, nullif(pl->>'lots','')::int, coalesce(pl->'fails','[]'::jsonb), case when m ? 'error' then '[]'::jsonb else coalesce(m->'breaks','[]'::jsonb) end,
        (pl#>>'{metrics,row_pct}')::numeric, (extract(epoch from clock_timestamp()-t1)*1000)::int);
      k := k + 1;
    end loop;
  end loop;
  return k;
end $function$
;

-- training.fn_sf_network_audit_batch
CREATE OR REPLACE FUNCTION training.fn_sf_network_audit_batch(p_tag text, p_seconds integer DEFAULT 95)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare f int; k int := 0; t0 timestamptz := clock_timestamp(); t1 timestamptz; pl jsonb; m jsonb;
begin
  for f in select x.ogc_fid from (select distinct ogc_fid from training.sf_v1_cohort_run where run_tag='c23_terrain_1122' and coalesce(current_setting('sf.audit_cohort', true),'') <> 'large' union select ogc_fid from training.sf_large_cohort where current_setting('sf.audit_cohort', true) = 'large') x where true
           and ogc_fid % coalesce(nullif(current_setting('sf.audit_mod', true),'')::int, 1) = coalesce(nullif(current_setting('sf.audit_part', true),'')::int, 0) order by 1 loop
    exit when clock_timestamp() - t0 > make_interval(secs => p_seconds);
    continue when exists (select 1 from training.sf_network_audit where run_tag=p_tag and ogc_fid=f);
    t1 := clock_timestamp();
    begin pl := public.fn_sf_v1_plan_app(f, '{}'::jsonb); m := training.fn_sf_street_network_metrics(pl);
    exception when others then pl := null; m := jsonb_build_object('error', left(sqlerrm,200)); end;
    insert into training.sf_network_audit values (p_tag, f, nullif(pl->>'lots','')::int, pl->>'pattern', m, (extract(epoch from clock_timestamp()-t1)*1000)::int);
    k := k + 1;
  end loop;
  return k;
end $function$
;

-- training.fn_sf_street_network_metrics
CREATE OR REPLACE FUNCTION training.fn_sf_street_network_metrics(p_plan jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'extensions'
AS $function$
declare s geometry; prm record; e record; tot numeric := 0; nodes jsonb := '[]'::jsonb; out jsonb;
  n_int int := 0; n_acute int := 0; min_ang numeric := 180; n_short int := 0; short_ft numeric := 0; dirs int := 0; main2 numeric := 0; hist numeric[] := array_fill(0::numeric, array[18]);
begin
  select max(value) filter (where key='min_intersection_angle_deg') ang, max(value) filter (where key='min_interior_segment_ft') seg, max(value) filter (where key='direction_min_share') dsh,
         max(value) filter (where key='approach_ft') ap, max(value) filter (where key='max_directions') md into prm from training.sf_network_params;
  if p_plan is null or p_plan->>'street_lines_wkt' is null then return jsonb_build_object('error','no streets'); end if;
  s := st_setsrid(st_geomfromtext(p_plan->>'street_lines_wkt'), 2274);
  create temp table if not exists _ed (id serial, g geometry, len numeric, az numeric) on commit drop; truncate _ed;
  insert into _ed (g, len, az) select d.geom, st_length(d.geom), (degrees(st_azimuth(st_startpoint(d.geom), st_endpoint(d.geom)))::numeric % 180)
    from st_dump(st_linemerge(st_node(st_unaryunion(st_collectionextract(s,2))))) d where st_length(d.geom) > 1;
  select coalesce(sum(len),0) into tot from _ed;
  if tot = 0 then return jsonb_build_object('error','no streets'); end if;
  -- direction histogram (length weighted, 10 deg bins mod 180)
  for e in select az, len from _ed loop hist[(floor(e.az/10)::int % 18) + 1] := hist[(floor(e.az/10)::int % 18) + 1] + e.len; end loop;
  -- directions: bins (merged with neighbours) holding >= share of length
  select count(*) into dirs from (select i, hist[i] + hist[((i-2+18)%18)+1] + hist[(i%18)+1] w3, hist[i] w from generate_series(1,18) i) q
    where w3 >= prm.dsh*tot and w >= hist[((i-2+18)%18)+1] and w >= hist[(i%18)+1] and w > 0;
  select coalesce(sum(x),0)/tot into main2 from (select hist[i] + hist[((i-2+18)%18)+1] + hist[(i%18)+1] x from generate_series(1,18) i order by 1 desc limit 2) q;
  -- intersections: endpoints shared by 3+ edges; approach directions measured approach_ft along each edge
  with ends as (select id, st_snaptogrid(st_startpoint(g),0.5) pt, st_lineinterpolatepoint(g, least(1, prm.ap/len)) toward from _ed
                union all select id, st_snaptogrid(st_endpoint(g),0.5), st_lineinterpolatepoint(g, greatest(0, 1 - prm.ap/len)) from _ed),
   nd as (select pt, array_agg(degrees(st_azimuth(pt, toward))) dirs_, count(*) deg from ends group by pt having count(*) >= 3),
   ang as (select pt, deg, (select min(least(abs(a-b), 360-abs(a-b))) from unnest(dirs_) with ordinality x(a,i), unnest(dirs_) with ordinality y(b,j) where i<j) mn from nd)
  select count(*), count(*) filter (where mn < prm.ang), coalesce(min(mn),180) into n_int, n_acute, min_ang from ang;
  -- short interior pieces: both ends at intersections
  with ends as (select st_snaptogrid(st_startpoint(g),0.5) pt from _ed union all select st_snaptogrid(st_endpoint(g),0.5) from _ed),
   deg as (select pt, count(*) c from ends group by pt)
  select count(*), coalesce(sum(len),0) into n_short, short_ft from _ed
   where len < prm.seg and (select c from deg where deg.pt = st_snaptogrid(st_startpoint(_ed.g),0.5)) >= 3 and (select c from deg where deg.pt = st_snaptogrid(st_endpoint(_ed.g),0.5)) >= 3;
  out := jsonb_build_object('version','sf_network_v1', 'street_ft', round(tot), 'edges', (select count(*) from _ed),
    'intersections', n_int, 'acute_intersections', n_acute, 'min_angle_deg', round(min_ang,1),
    'directions', dirs, 'main_two_directions_share', round(main2,2), 'short_interior_pieces', n_short, 'short_interior_ft', round(short_ft),
    'lots', nullif(p_plan->>'lots','')::numeric, 'pattern', p_plan->>'pattern',
    'row_pct', p_plan#>'{metrics,row_pct}', 'row_pct_recorded_p75', p_plan#>'{metrics,recorded_reference,row_pct,2}',
    'street_ft_per_lot', round(tot / nullif(nullif(p_plan->>'lots','')::numeric,0), 1), 'street_ft_per_lot_recorded_p75', p_plan#>'{metrics,recorded_reference,street_ft_per_lot,2}',
    'judge_v0', p_plan#>'{metrics,judge,score}', 'judge_v1', p_plan#>'{metrics,judge_v1,score}');
  return out || jsonb_build_object('breaks', (select coalesce(jsonb_agg(b),'[]'::jsonb) from (values
      (case when n_acute > 0 then 'acute_intersection' end),
      (case when dirs > prm.md then 'too_many_street_directions' end),
      (case when n_short > 0 then 'short_jog_segment' end),
      (case when (out->>'row_pct')::numeric > (out->>'row_pct_recorded_p75')::numeric then 'row_share_over_recorded_p75' end),
      (case when (out->>'street_ft_per_lot')::numeric > (out->>'street_ft_per_lot_recorded_p75')::numeric then 'street_per_lot_over_recorded_p75' end)) v(b) where b is not null));
end $function$
;
