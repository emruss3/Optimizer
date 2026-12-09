-- One interior rulebook for the site engine and the floor plates (owner 2026-12-09: "The engine for site layout and the
-- interior layouts need to work together"). Applied live as migrations mf_interior_rulebook, mf_floor_fit_from_rulebook,
-- mf_floor_fit_calibrated_to_plates, mf_floor_fit_reflex_junctions, mf_floor_fit_junction_cost(_1_5),
-- mf_unit_program_floor_fit_cap_flag, mf_unit_program_feedback_dropped_mix_fix, mf_unit_program_floor_fit_final_mix;
-- release mf_interior_rulebook_floor_fit_cap. training.ai_config mf_unit_program.floor_fit = true turns the cap on.
--
-- Measured against the app's floor plates on the same live plans (engine count / plates): 553450 99/99, 660125 22/22,
-- 670533 13/13 (before the junction rule; 10 after), 675099 132/134, 680339 73/75, 488278 30/26, 469303 259/242,
-- 669046 107/92 (the plates reject modules on a jogged edge), 667574 101/91.

alter table public.unit_spec
  add column if not exists min_frontage_ft numeric,
  add column if not exists template_min_width_ft numeric,
  add column if not exists template_min_depth_ft numeric;
update public.unit_spec set min_frontage_ft = v.f, template_min_width_ft = v.w, template_min_depth_ft = v.d
from (values ('studio', 14::numeric, 13.5::numeric, 21::numeric), ('1br', 24, 22.5, 25), ('2br', 34, 33, 25), ('3br', 49.5, 49.5, 28.5)) v(t, f, w, d)
where typology = 'multifamily' and unit_type = v.t;

alter table public.typology_spec
  add column if not exists min_bank_depth_ft numeric,
  add column if not exists stairs_per_building int,
  add column if not exists elevator_min_stories int,
  add column if not exists elevator_hoistway_ft numeric,
  add column if not exists dwellings_per_elevator int,
  add column if not exists back_of_house jsonb;
update public.typology_spec set min_bank_depth_ft = 13.1, stairs_per_building = 2, elevator_min_stories = 4,
  elevator_hoistway_ft = 8.5, dwellings_per_elevator = 120,
  back_of_house = jsonb_build_object('floor', 'ground', 'rooms', jsonb_build_array('Trash / recycling', 'Electrical / telecom', 'Mechanical', 'Resident storage', 'Bike storage'),
    'typical_floor_rooms', jsonb_build_array('Resident storage'), 'lobby', 'elevator buildings only',
    'amenity_sf_per_home', 20, 'amenity_min_sf', 1000, 'amenity_max_sf', 5000)
where typology = 'multifamily';

CREATE OR REPLACE FUNCTION public.fn_unit_program(p_typology text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  select jsonb_build_object(
    'typology', p_typology,
    'units', (
      select jsonb_agg(jsonb_build_object(
        'type', unit_type,
        'gsf', gsf,
        'width_ft', width_ft,
        'depth_ft', depth_ft,
        'bedrooms', bedrooms,
        'bathrooms', bathrooms,
        'parking_ratio', parking_ratio,
        'default_mix_pct', default_mix_pct,
        'min_frontage_ft', min_frontage_ft,
        'template_min_width_ft', template_min_width_ft,
        'template_min_depth_ft', template_min_depth_ft,
        'source', source
      ) order by gsf)
      from public.unit_spec
      where typology = p_typology
    ),
    'corridor_clear_ft', ts.corridor_clear_ft,
    'core', jsonb_build_object(
      'width_ft', ts.core_width_ft,
      'length_ft', ts.core_length_ft,
      'max_spacing_ft', ts.core_max_spacing_ft
    ),
    'min_bank_depth_ft', ts.min_bank_depth_ft,
    'stairs_per_building', ts.stairs_per_building,
    'elevator', jsonb_build_object('min_stories', ts.elevator_min_stories, 'hoistway_ft', ts.elevator_hoistway_ft, 'dwellings_per_car', ts.dwellings_per_elevator),
    'back_of_house', ts.back_of_house,
    'rulebook', 'mf_interior_rulebook_v1',
    'implied_bar_depth_ft', (
      select round(2 * avg(depth_ft) + ts.corridor_clear_ft, 1)
      from public.unit_spec
      where typology = p_typology
    ),
    'weighted_unit_gsf', (
      select round(sum(gsf * coalesce(default_mix_pct, 0))
                   / nullif(sum(coalesce(default_mix_pct, 0)), 0), 1)
      from public.unit_spec
      where typology = p_typology
    ),
    'weighted_parking_ratio', (
      select round(sum(parking_ratio * coalesce(default_mix_pct, 0))
                   / nullif(sum(coalesce(default_mix_pct, 0)), 0), 3)
      from public.unit_spec
      where typology = p_typology
    ),
    'source', 'unit_spec + typology_spec',
    'confidence', 'medium',
    'role', 'authoritative_form_and_program_input'
  )
  from public.typology_spec ts
  where ts.typology = p_typology;
$function$
;

CREATE OR REPLACE FUNCTION public.fn_mf_floor_fit(p_plan jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'extensions'
AS $function$
declare up jsonb := public.fn_unit_program('multifamily');
  corr numeric := coalesce((up->>'corridor_clear_ft')::numeric, 5.75);
  core_w numeric := coalesce((up#>>'{core,width_ft}')::numeric, 12);
  stairs int := coalesce((up->>'stairs_per_building')::int, 2);
  emin int := coalesce((up#>>'{elevator,min_stories}')::int, 4);
  hw numeric := coalesce((up#>>'{elevator,hoistway_ft}')::numeric, 8.5);
  dpc int := coalesce((up#>>'{elevator,dwellings_per_car}')::int, 120);
  am_per numeric := coalesce((up#>>'{back_of_house,amenity_sf_per_home}')::numeric, 20);
  am_min numeric := coalesce((up#>>'{back_of_house,amenity_min_sf}')::numeric, 1000);
  am_max numeric := coalesce((up#>>'{back_of_house,amenity_max_sf}')::numeric, 5000);
  spec jsonb; netsf jsonb; b jsonb; g geometry; a numeric; per numeric; d numeric; len numeric; corners int; junc int; fl int;
  mix jsonb; bd numeric; wsum numeric; csum numeric; wbar numeric; elev boolean; cars int; usable numeric; typical int; ground int;
  lost int; amen int; buried int; homes int; nb int; i int; lease int := 0; maxa numeric := -1; site_homes numeric := 0;
  out jsonb := '[]'::jsonb; total int := 0; reason text; units_b numeric; t text; cnt numeric; w numeric; mind numeric;
begin
  if p_plan is null or jsonb_typeof(p_plan->'buildings') <> 'array' then return null; end if;
  select jsonb_object_agg(u->>'type', u) into spec from jsonb_array_elements(up->'units') u;
  select coalesce(jsonb_object_agg(k, v->'net_sf'), '{}'::jsonb) into netsf from jsonb_each(coalesce(p_plan#>'{unit_program_feedback,by_type}', '{}'::jsonb)) e(k, v);
  nb := jsonb_array_length(p_plan->'buildings');
  for i in 0 .. nb - 1 loop
    b := p_plan->'buildings'->i;
    site_homes := site_homes + coalesce((b->>'units')::numeric, 0);
    if b ? 'geom_2274' then
      a := st_area(st_setsrid(st_geomfromgeojson(b->'geom_2274'), 2274));
      if a > maxa then maxa := a; lease := i; end if;
    end if;
  end loop;
  for i in 0 .. nb - 1 loop
    b := p_plan->'buildings'->i; reason := null; typical := 0; ground := 0; homes := 0; wbar := null; bd := null; elev := false; lost := 0; amen := 0; buried := 0;
    fl := greatest(1, coalesce(nullif(b->>'residential_levels', '')::numeric, nullif(b->>'stories', '')::numeric, nullif(b->>'floors', '')::numeric, 1)::int);
    units_b := coalesce((b->>'units')::numeric, 0);
    mix := case when jsonb_typeof(b->'unit_mix') = 'object' and b->'unit_mix' <> '{}'::jsonb then b->'unit_mix'
                else coalesce(p_plan#>'{metrics,unit_program,unit_mix}', jsonb_build_object('1br', 1)) end;
    if not (b ? 'geom_2274') then
      reason := 'no footprint';
    else
      g := st_setsrid(st_geomfromgeojson(b->'geom_2274'), 2274);
      a := st_area(g); per := st_perimeter(g);
      d := ((per / 2) - sqrt(greatest((per / 2) ^ 2 - 4 * a, 0))) / 2;
      len := a / nullif(d, 0);
      corners := greatest(st_npoints(g) - 1, 4);
      -- inside corners turning more than 30 degrees, on the outline simplified to 2 ft, counter-clockwise, all the way round
      select count(*)::int into junc from (
        select pts[k] p, pts[case when k = 1 then m else k - 1 end] pp, pts[case when k = m then 1 else k + 1 end] np
        from (select array_agg((dp).geom order by (dp).path[1]) filter (where (dp).path[1] < st_npoints(st_exteriorring(gs))) pts, st_npoints(st_exteriorring(gs)) - 1 m
              from (select st_forcepolygonccw(st_simplifypreservetopology(st_geometryn(st_multi(g), 1), 2)) gs) s, st_dumppoints(st_exteriorring(gs)) dp group by gs) q,
             generate_series(1, m) k
      ) v
      where ((st_x(p) - st_x(pp)) * (st_y(np) - st_y(p)) - (st_y(p) - st_y(pp)) * (st_x(np) - st_x(p)))
            < -sin(radians(30)) * st_distance(pp, p) * st_distance(p, np);
      bd := (d - corr) / 2;
      select min((spec->t2->>'template_min_depth_ft')::numeric) into mind from jsonb_object_keys(mix) t2 where (mix->>t2)::numeric > 0 and spec ? t2;
      if mind is null or bd < mind then
        reason := 'too shallow for two rows of homes on a corridor';
      else
        wsum := 0; csum := 0;
        for t, cnt in select k, v::numeric from jsonb_each_text(mix) e(k, v) loop
          continue when cnt <= 0 or not spec ? t or (spec->t->>'template_min_depth_ft')::numeric > bd;
          w := greatest(coalesce((spec->t->>'min_frontage_ft')::numeric, 0), coalesce((spec->t->>'template_min_width_ft')::numeric, 0),
                        coalesce((netsf->>t)::numeric, (spec->t->>'gsf')::numeric * 0.85) / bd);
          wsum := wsum + cnt * w; csum := csum + cnt;
        end loop;
        wbar := wsum / nullif(csum, 0);
        elev := fl >= emin; cars := case when units_b > dpc then 2 else 1 end;
        usable := 2 * len - junc * 1.5 * d - core_w;
        typical := case when wbar > 0 then greatest(0, floor(usable / wbar))::int else 0 end;
        lost := case when elev or i = lease then 1 else 0 end;
        if i = lease and typical > 0 then
          amen := least(greatest(1, round(least(am_max, greatest(am_min, am_per * site_homes)) / (wbar * bd)))::int, greatest(0, typical / 2 - 1));
        end if;
        buried := floor(coalesce((b->>'buried_wall_ft')::numeric, 0) / wbar)::int;
        ground := greatest(0, typical - lost - amen - buried);
        homes := ground + typical * (fl - 1);
      end if;
    end if;
    total := total + homes;
    out := out || jsonb_build_object('i', i, 'floors', fl, 'bar_depth_ft', round(d::numeric, 1), 'bar_length_ft', round(len::numeric, 1), 'bank_depth_ft', round(bd::numeric, 1),
      'avg_home_width_ft', round(wbar::numeric, 1), 'elevator', elev, 'junctions', junc, 'typical_floor', typical, 'ground_floor', ground,
      'ground_floor_given', jsonb_build_object('lobby_or_leasing', lost, 'amenity', amen, 'buried_wall', buried), 'homes', homes, 'planned', units_b, 'reason', reason);
  end loop;
  return jsonb_build_object('version', 'mf_floor_fit_v1', 'rulebook', up->>'rulebook', 'homes', total,
    'planned', site_homes, 'buildings', out);
end $function$
;

CREATE OR REPLACE FUNCTION public.fn_mf_unit_program_feedback(p_ogc_fid integer, p_plan jsonb, p_force boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare cfg jsonb := public.fn_mf_unit_program_cfg(); out jsonb; um jsonb; n int; seq text[]; blds jsonb := '[]'::jsonb; b jsonb;
  tot numeric; alloc int[]; rem numeric[]; i int; k int; pos int := 1; nb int; mix jsonb; t text; byt jsonb; wf boolean; cap_i numeric[]; wavg numeric; lvl numeric; gg geometry; over int := 0; hi int; dropped int := 0; wfinfo jsonb := '{"applied": false}'::jsonb; mixall jsonb := '{}'::jsonb; u_before int; cap_sum numeric := 0; ff boolean := false; fit jsonb;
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
    select sum(greatest(coalesce((x->>'gsf')::numeric, 0) - coalesce((x->>'nonunit_sf')::numeric, 0), 0)) into tot from jsonb_array_elements(p_plan->'buildings') x;
    alloc := array_fill(0, array[nb]); rem := array_fill(0::numeric, array[nb]);
    for i in 1..nb loop
      b := p_plan->'buildings'->(i - 1);
      rem[i] := case when tot > 0 then n * greatest(coalesce((b->>'gsf')::numeric, 0) - coalesce((b->>'nonunit_sf')::numeric, 0), 0) / tot else n::numeric / nb end;
      alloc[i] := floor(rem[i]); rem[i] := rem[i] - alloc[i];
    end loop;
    k := n - (select sum(a) from unnest(alloc) a);
    for i in (select ord from unnest(rem) with ordinality r(v, ord) order by v desc, ord limit greatest(k, 0)) loop alloc[i] := alloc[i] + 1; end loop;
    wf := coalesce((cfg->>'window_fit')::boolean, false) or coalesce(current_setting('mf.window_fit', true), '') = 'on';
    ff := coalesce((cfg->>'floor_fit')::boolean, false) or coalesce(current_setting('mf.floor_fit', true), '') = 'on';
    if ff then
      fit := public.fn_mf_floor_fit(jsonb_build_object(
        'buildings', (select coalesce(jsonb_agg(x - 'unit_mix' order by o), '[]'::jsonb) from jsonb_array_elements(p_plan->'buildings') with ordinality e(x, o)),
        'metrics', jsonb_build_object('unit_program', jsonb_build_object('unit_mix', um->'unit_mix')),
        'unit_program_feedback', jsonb_build_object('by_type', (select coalesce(jsonb_object_agg(x->>'unit_type', jsonb_build_object('net_sf', x->'net_sf')), '{}'::jsonb) from jsonb_array_elements(coalesce(um->'by_type', '[]'::jsonb)) x))));
    end if;
    if wf or ff then
      select sum(e.value::numeric * s.width_ft) / nullif(sum(e.value::numeric), 0) into wavg
      from jsonb_each_text(um->'unit_mix') e join public.unit_spec s on s.typology = 'multifamily' and s.unit_type = e.key;
      cap_i := array_fill(1000000::numeric, array[nb]); u_before := n;
      if wavg is not null or fit is not null then
        for i in 1..nb loop
          b := p_plan->'buildings'->(i - 1);
          gg := case when b ? 'geom_2274' then st_setsrid(st_geomfromgeojson(b->'geom_2274'), 2274) end;
          lvl := coalesce(nullif(b->>'residential_levels', '')::numeric, nullif(b->>'stories', '')::numeric, nullif(b->>'floors', '')::numeric, 1);
          if wf and wavg is not null and gg is not null and not st_isempty(gg) then cap_i[i] := floor(greatest(st_perimeter(gg) * greatest(lvl, 1) - coalesce((b->>'buried_wall_ft')::numeric, 0), 0) / wavg); end if;
          if ff and fit is not null and (fit->'buildings'->(i - 1)->>'homes') is not null then cap_i[i] := least(cap_i[i], (fit->'buildings'->(i - 1)->>'homes')::numeric); end if;
          if alloc[i] > cap_i[i] then over := over + (alloc[i] - cap_i[i]::int); alloc[i] := cap_i[i]::int; end if;
        end loop;
        while over > 0 loop
          select ord into hi from unnest(cap_i) with ordinality c(v, ord) where c.v - alloc[ord] >= 1 order by c.v - alloc[ord] desc, ord limit 1;
          exit when hi is null;
          alloc[hi] := alloc[hi] + 1; over := over - 1; hi := null;
        end loop;
        dropped := over;
        wfinfo := jsonb_build_object('applied', true, 'version', case when ff and wf then 'floor_fit_v1+window_fit_v1' when ff then 'floor_fit_v1' else 'window_fit_v1' end,
          'floor_fit', case when ff then fit end, 'weighted_unit_width_ft', round(wavg, 1), 'homes_before', u_before, 'homes_dropped', dropped, 'source', 'building perimeter / unit_spec widths x levels');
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
    select coalesce(jsonb_object_agg(q.ty, q.cnt), '{}'::jsonb) into mixall from (select e.key ty, sum(e.value::int) cnt from jsonb_array_elements(blds) x, jsonb_each_text(x->'unit_mix') e group by e.key) q;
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

revoke all on function public.fn_mf_floor_fit(jsonb) from public;
grant execute on function public.fn_mf_floor_fit(jsonb) to anon, authenticated, service_role;
-- the floor-fit cap was switched off again the same day (20261209233000_mf_rework_to_fit): a shortfall re-works the site instead
