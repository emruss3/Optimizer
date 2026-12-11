-- CAP-4 step 6: one call for the light lookups a parcel open makes (owner chose this item 2026-12-11).
-- New functions only; no existing function changes. Off by default (training.ai_config parcel_open_bundle.on false):
-- off, fn_parcel_open_bundle returns null and the app keeps making the separate calls.
-- Max-units rule: the bundle runs each lookup exactly as the app calls it today and returns its answer unchanged.
-- A lookup that fails is left out of `parts` and named in `errors`, so the app falls back to that one call; a missing
-- answer never lowers a count.

insert into training.ai_config (key, value, source)
select 'parcel_open_bundle', '{"on": false}'::jsonb,
       'CAP-4 step 6 (owner 2026-12-11, decision card): fn_parcel_open_bundle returns the frontage, buildability, permitted uses, unit caps, parcel rules, neighbours and topo answers in one call. on: the bundle answers; off: it returns null and the app makes the separate calls. Session override parcel.open_bundle = on | off.'
where not exists (select 1 from training.ai_config where key = 'parcel_open_bundle');

-- The switch, readable by the browser (anon cannot read training.ai_config). Returns only a boolean.
create or replace function public.fn_parcel_open_bundle_on()
 returns boolean
 language sql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $fn$
  select coalesce(nullif(current_setting('parcel.open_bundle', true), ''),
                  case when coalesce((select value->'on' = 'true'::jsonb from training.ai_config where key = 'parcel_open_bundle'), false)
                       then 'on' else 'off' end) = 'on';
$fn$;
revoke all on function public.fn_parcel_open_bundle_on() from public;
grant execute on function public.fn_parcel_open_bundle_on() to anon, authenticated, service_role;

-- Security invoker: each lookup runs with the caller's own rights, exactly as when the browser calls it directly.
-- Volatile because fn_parcel_topo and fn_resolve_permitted_uses are.
create or replace function public.fn_parcel_open_bundle(
  p_ogc_fid integer,
  p_parts text[] default null,
  p_radius_ft numeric default 500,
  p_rules_product text default 'single_family',
  p_typology text default 'multifamily')
 returns jsonb
 language plpgsql
 volatile security invoker
 set search_path to 'pg_catalog', 'public', 'extensions', 'pg_temp'
as $fn$
declare
  v_all text[] := array['frontage', 'buildability', 'permitted_uses', 'unit_caps', 'rules', 'neighbors', 'topo'];
  v_parts text[];
  v_part text;
  v_out jsonb := '{}'::jsonb;
  v_err jsonb := '{}'::jsonb;
  v_ms jsonb := '{}'::jsonb;
  v_val jsonb;
  t0 timestamptz;
begin
  if not public.fn_parcel_open_bundle_on() then return null; end if;
  if p_ogc_fid is null or p_ogc_fid <= 0 then return jsonb_build_object('error', 'valid p_ogc_fid is required'); end if;
  v_parts := coalesce(p_parts, v_all);
  foreach v_part in array v_parts loop
    if not (v_part = any (v_all)) then
      v_err := v_err || jsonb_build_object(v_part, 'unknown part');
      continue;
    end if;
    t0 := clock_timestamp();
    begin
      v_val := case v_part
        when 'frontage'       then public.fn_parcel_frontage(p_ogc_fid)
        when 'buildability'   then public.fn_parcel_buildability(p_ogc_fid, p_typology)
        when 'permitted_uses' then public.fn_resolve_permitted_uses(p_ogc_fid)
        when 'unit_caps'      then public.fn_zoning_unit_caps_app(p_ogc_fid)
        when 'rules'          then (select coalesce(jsonb_agg(to_jsonb(r) - 'n' order by n), '[]'::jsonb)
                                      from public.fn_rules_for_parcel(p_ogc_fid, p_rules_product) with ordinality r(topic, category, status, value, value_json, unit, comparator, condition, applies_where, precedence, source_ref, source_url, checked_on, read_method, why, overlays_hit, n))
        when 'neighbors'      then public.fn_planner_neighbors(p_ogc_fid, p_radius_ft)
        when 'topo'           then public.fn_parcel_topo(p_ogc_fid)
      end;
      v_out := v_out || jsonb_build_object(v_part, v_val);
    exception when others then
      v_err := v_err || jsonb_build_object(v_part, SQLSTATE || ': ' || SQLERRM);
    end;
    v_ms := v_ms || jsonb_build_object(v_part, round(extract(epoch from clock_timestamp() - t0) * 1000));
  end loop;
  return jsonb_build_object('bundle_version', 1, 'parcel_ogc_fid', p_ogc_fid, 'parts', v_out, 'errors', v_err, 'ms', v_ms,
    'args', jsonb_build_object('radius_ft', p_radius_ft, 'rules_product', p_rules_product, 'typology', p_typology));
end
$fn$;
revoke all on function public.fn_parcel_open_bundle(integer, text[], numeric, text, text) from public;
grant execute on function public.fn_parcel_open_bundle(integer, text[], numeric, text, text) to anon, authenticated, service_role;
comment on function public.fn_parcel_open_bundle(integer, text[], numeric, text, text) is
  'CAP-4 step 6: the light lookups of a parcel open in one call (frontage, buildability, permitted_uses, unit_caps, rules, neighbors, topo), each exactly as the app calls it. Null while training.ai_config parcel_open_bundle.on is false. A failed lookup is named in errors and left out of parts. 2026-12-11.';
