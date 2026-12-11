-- MF-2 (engine half): the plan carries a per-floor schedule of homes by type, with the ground-floor rooms, so the app
-- draws the engine's floors instead of counting its own. Owner yes 2026-12-11 (queue MF-2, MAX-6/MF-3, MF-1, NUM-10(c)).
-- Off by default (training.ai_config mf_floor_schedule.on false; session override mf.floor_schedule = on | off).
-- Off, fn_generate_mf_site_plan_v2_app returns exactly what it returned before.
-- Max-units rule: the schedule places every home the building is planned for (b.units); it never lowers a count. Where a
-- floor's capacity (fn_mf_floor_fit) is below what it is scheduled to hold, the floor is marked short and the building
-- carries rework_due, which is the MF-3 path; the homes stay.

insert into training.ai_config (key, value, source)
select 'mf_floor_schedule', '{"on": false}'::jsonb,
       'MF-2 (owner yes 2026-12-11): fn_mf_floor_schedule adds floor_schedule to the app apartment plan: per building, per residential floor, homes by type, the floor''s capacity from fn_mf_floor_fit, and the ground-floor rooms (lobby or leasing, resident amenity at amenity_sf_per_home, below-grade wall) in homes and sq ft. Every planned home is placed; a floor over capacity is marked short. on: attached by fn_mf_attach_floor_schedule; off: the plan is unchanged. Session override mf.floor_schedule.'
where not exists (select 1 from training.ai_config where key = 'mf_floor_schedule');

create or replace function public.fn_mf_floor_schedule(p_plan jsonb)
 returns jsonb
 language plpgsql
 stable
 set search_path to 'pg_catalog', 'public', 'extensions', 'pg_temp'
as $fn$
declare
  up jsonb := public.fn_unit_program('multifamily');
  am_per numeric := coalesce((up#>>'{back_of_house,amenity_sf_per_home}')::numeric, 20);
  am_min numeric := coalesce((up#>>'{back_of_house,amenity_min_sf}')::numeric, 1000);
  am_max numeric := coalesce((up#>>'{back_of_house,amenity_max_sf}')::numeric, 5000);
  fit jsonb; fb jsonb; b jsonb; out jsonb := '[]'::jsonb;
  nb int; i int; k int; fl int; units int; cap int[]; sched int[]; capsum numeric; rem numeric[]; left_homes int;
  mix jsonb; types text[]; tleft int[]; hleft int; t int; share numeric[]; got int[]; need int; floors jsonb;
  site_homes numeric := 0; total int := 0; short_total int := 0; bank_sf numeric; given jsonb; amen_sf numeric;
begin
  if p_plan is null or jsonb_typeof(p_plan->'buildings') <> 'array' then return null; end if;
  fit := public.fn_mf_floor_fit(p_plan);
  if fit is null then return null; end if;
  site_homes := coalesce((fit->>'planned')::numeric, 0);
  nb := jsonb_array_length(p_plan->'buildings');
  for i in 0 .. nb - 1 loop
    b := p_plan->'buildings'->i;
    fb := fit->'buildings'->i;
    units := greatest(0, round(coalesce((b->>'units')::numeric, 0))::int);
    fl := greatest(1, coalesce((fb->>'floors')::int, 1));
    -- capacity per residential floor: floor 1 is the ground floor
    cap := array[]::int[];
    for k in 1 .. fl loop
      cap := cap || case when fb->>'reason' is not null then 0
                         when k = 1 then coalesce((fb->>'ground_floor')::int, 0)
                         else coalesce((fb->>'typical_floor')::int, 0) end;
    end loop;
    -- homes per floor: in proportion to each floor's capacity (evenly where nothing fits), largest remainder, summing to units
    select coalesce(sum(c), 0) into capsum from unnest(cap) c;
    sched := array_fill(0, array[fl]); rem := array_fill(0::numeric, array[fl]);
    for k in 1 .. fl loop
      rem[k] := case when capsum > 0 then units * cap[k] / capsum else units::numeric / fl end;
      sched[k] := floor(rem[k])::int; rem[k] := rem[k] - sched[k];
    end loop;
    left_homes := units - (select coalesce(sum(s), 0) from unnest(sched) s)::int;
    while left_homes > 0 loop
      select o into k from unnest(rem) with ordinality r(v, o) order by v desc, o desc limit 1;
      sched[k] := sched[k] + 1; rem[k] := -1; left_homes := left_homes - 1;
    end loop;
    -- home types per floor: sequential apportionment of the building's mix, so rows sum to the floor and columns to the mix
    mix := case when jsonb_typeof(b->'unit_mix') = 'object' and b->'unit_mix' <> '{}'::jsonb then b->'unit_mix' else null end;
    types := array(select key from jsonb_each_text(coalesce(mix, '{}'::jsonb)) where value::numeric > 0
                   order by case key when 'studio' then 0 when '1br' then 1 when '2br' then 2 when '3br' then 3 else 4 end, key);
    tleft := array(select round((mix->>x)::numeric)::int from unnest(types) x);
    if coalesce((select sum(v) from unnest(tleft) v), 0) <> units then types := array[]::text[]; tleft := array[]::int[]; end if;
    hleft := units;
    floors := '[]'::jsonb;
    bank_sf := coalesce((fb->>'avg_home_width_ft')::numeric * (fb->>'bank_depth_ft')::numeric, null);
    given := coalesce(fb->'ground_floor_given', '{}'::jsonb);
    for k in 1 .. fl loop
      got := array_fill(0, array[greatest(array_length(types, 1), 1)]);
      if array_length(types, 1) > 0 and sched[k] > 0 then
        share := array(select tleft[o] * sched[k]::numeric / nullif(hleft, 0) from generate_series(1, array_length(types, 1)) o);
        for t in 1 .. array_length(types, 1) loop got[t] := least(tleft[t], floor(share[t])::int); end loop;
        need := sched[k] - (select sum(g) from unnest(got) g)::int;
        while need > 0 loop
          select o into t from generate_series(1, array_length(types, 1)) o where tleft[o] - got[o] > 0
            order by share[o] - got[o] desc, o desc limit 1;
          exit when t is null;
          got[t] := got[t] + 1; need := need - 1;
        end loop;
        for t in 1 .. array_length(types, 1) loop tleft[t] := tleft[t] - got[t]; end loop;
      end if;
      hleft := hleft - sched[k];
      amen_sf := case when k = 1 and coalesce((given->>'amenity')::int, 0) > 0 then least(am_max, greatest(am_min, am_per * site_homes)) end;
      floors := floors || jsonb_build_object(
        'residential_story', k,
        'level', case when k = 1 then 'ground' else 'typical' end,
        'homes', sched[k],
        'by_type', case when array_length(types, 1) > 0
                        then (select jsonb_object_agg(types[o], got[o]) from generate_series(1, array_length(types, 1)) o where got[o] > 0)
                        else null end,
        'capacity', cap[k],
        'short', greatest(0, sched[k] - cap[k]),
        'rooms', case when k = 1 then jsonb_build_object(
            'lobby_or_leasing_homes', coalesce((given->>'lobby_or_leasing')::int, 0),
            'amenity_homes', coalesce((given->>'amenity')::int, 0),
            'amenity_sf', amen_sf,
            'below_grade_wall_homes', coalesce((given->>'buried_wall')::int, 0),
            'home_bank_sf', round(bank_sf)) end);
      short_total := short_total + greatest(0, sched[k] - cap[k]);
    end loop;
    total := total + units;
    out := out || jsonb_build_object('i', i, 'structure_id', b->'structure_id', 'homes', units, 'floors_count', fl,
      'capacity', (select sum(c) from unnest(cap) c), 'short', (select sum(greatest(0, sched[o] - cap[o])) from generate_series(1, fl) o),
      'rework_due', (select sum(greatest(0, sched[o] - cap[o])) from generate_series(1, fl) o) > 0,
      'reason', fb->'reason', 'mix_basis', case when array_length(types, 1) > 0 then 'building unit_mix' else 'no mix on the building' end,
      'floors', floors);
  end loop;
  return jsonb_build_object('version', 'mf_floor_schedule_v1', 'homes', total, 'planned', site_homes, 'short', short_total,
    'basis', 'Every home planned for a building is placed on a residential floor in proportion to the floor''s capacity (fn_mf_floor_fit: typical floor, and the ground floor less its lobby or leasing office, resident amenity and below-grade wall). Types are shared out so each floor sums to its homes and each type to the building''s mix. A floor scheduled past its capacity is short; the homes stay and the building is due a rework (MF-3).',
    'buildings', out);
end
$fn$;
revoke all on function public.fn_mf_floor_schedule(jsonb) from public;
grant execute on function public.fn_mf_floor_schedule(jsonb) to anon, authenticated, service_role;

create or replace function public.fn_mf_attach_floor_schedule(p_plan jsonb)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'extensions', 'pg_temp'
as $fn$
declare v_cfg jsonb; v_s jsonb;
begin
  if p_plan is null or jsonb_typeof(p_plan) <> 'object' or p_plan ? 'error' or jsonb_typeof(p_plan->'buildings') <> 'array' then return p_plan; end if;
  select value into v_cfg from training.ai_config where key = 'mf_floor_schedule';
  if coalesce(nullif(current_setting('mf.floor_schedule', true), ''),
              case when coalesce(v_cfg->'on' = 'true'::jsonb, false) then 'on' else 'off' end) <> 'on' then
    return p_plan;
  end if;
  begin
    v_s := public.fn_mf_floor_schedule(p_plan);
  exception when query_canceled then raise;
  when others then
    return p_plan || jsonb_build_object('floor_schedule', jsonb_build_object('error', SQLSTATE || ': ' || SQLERRM));
  end;
  return case when v_s is null then p_plan else p_plan || jsonb_build_object('floor_schedule', v_s) end;
end
$fn$;
revoke all on function public.fn_mf_attach_floor_schedule(jsonb) from public;
grant execute on function public.fn_mf_attach_floor_schedule(jsonb) to anon, authenticated, service_role;

-- Step 2: fn_generate_mf_site_plan_v2_app returns its plan through fn_mf_attach_floor_schedule (both return paths).
-- Off, the attacher returns its input unchanged, so the response is byte-identical.
do $do$
declare
  src text := pg_get_functiondef('public.fn_generate_mf_site_plan_v2_app(integer,text,integer,jsonb,uuid,boolean,uuid)'::regprocedure);
  n int;
begin
  if md5(src) <> '00928a6792ee28d42e2c5506f41c16d7' then raise exception 'fn_generate_mf_site_plan_v2_app changed since read: %', md5(src); end if;
  if position('fn_mf_attach_floor_schedule' in src) > 0 then raise exception 'already patched'; end if;
  n := (length(src) - length(replace(src, 'return public.fn_mf_parking_code_fit(p_ogc_fid, base);', ''))) / length('return public.fn_mf_parking_code_fit(p_ogc_fid, base);');
  if n <> 1 then raise exception 'anchor 1 found % times', n; end if;
  n := (length(src) - length(replace(src, 'return public.fn_mf_parking_code_fit(p_ogc_fid, (select', ''))) / length('return public.fn_mf_parking_code_fit(p_ogc_fid, (select');
  if n <> 1 then raise exception 'anchor 2 found % times', n; end if;
  n := (length(src) - length(replace(src, 'p_context_id) p) z));', ''))) / length('p_context_id) p) z));');
  if n <> 1 then raise exception 'anchor 3 found % times', n; end if;
  src := replace(src, 'return public.fn_mf_parking_code_fit(p_ogc_fid, base);',
                      '-- the per-floor schedule of homes (MF-2; training.ai_config mf_floor_schedule, off: unchanged)' || chr(10) ||
                      '    return public.fn_mf_attach_floor_schedule(public.fn_mf_parking_code_fit(p_ogc_fid, base));');
  src := replace(src, 'return public.fn_mf_parking_code_fit(p_ogc_fid, (select', 'return public.fn_mf_attach_floor_schedule(public.fn_mf_parking_code_fit(p_ogc_fid, (select');
  src := replace(src, 'p_context_id) p) z));', 'p_context_id) p) z)));');
  execute src;
end $do$;
