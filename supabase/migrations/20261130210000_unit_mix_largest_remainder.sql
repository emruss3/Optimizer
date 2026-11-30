-- OVE-7 / 535 Main St: engine mix used floor(units × pct / 100) with no
-- remainder pass, so wrap 131 homes shipped a 13+52+45+19 = 129 mix (and seed
-- 75 → 74). Largest remainder rebuilds integer counts so the mix sums to the
-- plan's unit count. Client mapper also reconciles short payloads until this
-- lands on every environment.
--
-- Live (Parcelmap, 2026-11-30): still flooring in
--   fn_generate_wrap_site_plan (spaced floor form),
--   fn_generate_mf_site_plan_v2_engine (compact),
--   fn_gen_tuck_under (compact).
-- fn_generate_mf_site_plan_v2 itself no longer builds the mix.

create or replace function public.fn_unit_mix_from_spec(p_units integer, p_typology text)
returns jsonb
language sql
stable
parallel safe
set search_path to public
as $$
with n as (
  select greatest(0, coalesce(p_units, 0))::int as units
),
specs as (
  select u.unit_type,
         u.default_mix_pct,
         u.gsf,
         (select units from n) * u.default_mix_pct / 100.0 as raw
  from public.unit_spec u
  where u.typology = p_typology
),
base as (
  select *, floor(raw)::int as floored from specs
),
gap as (
  select (select units from n) - coalesce(sum(floored), 0) as leftover from base
),
ranked as (
  select b.*,
         row_number() over (order by (b.raw - b.floored) desc, b.gsf) as rk,
         (select leftover from gap) as leftover
  from base b
)
select coalesce(
  jsonb_agg(
    jsonb_build_object(
      'type', unit_type,
      'pct', default_mix_pct,
      'units', floored + case when rk <= leftover then 1 else 0 end
    )
    order by gsf
  ),
  '[]'::jsonb
)
from ranked;
$$;

comment on function public.fn_unit_mix_from_spec(integer, text) is
  'Unit mix for a plan unit count: typology default percentages with largest-remainder integers (sums exactly to p_units).';

revoke all on function public.fn_unit_mix_from_spec(integer, text) from public;
grant execute on function public.fn_unit_mix_from_spec(integer, text) to anon, authenticated, service_role;

create or replace function public.fn_patch_mix_floor_to_largest_remainder(
  p_regprocedure regprocedure,
  p_typology_expr text default 'p_typology'
)
returns text
language plpgsql
security definer
set search_path to public, pg_catalog
as $$
declare
  src text;
  new_assign text := format('mix := public.fn_unit_mix_from_spec(units, %s);', p_typology_expr);
  old_spaced text;
  old_compact text;
begin
  src := pg_get_functiondef(p_regprocedure);
  if position('fn_unit_mix_from_spec(units,' in src) > 0 then
    return p_regprocedure::text || ': already reconciled';
  end if;
  old_spaced := format(
    $old$mix := (SELECT jsonb_agg(jsonb_build_object('type', unit_type, 'pct', default_mix_pct, 'units', floor(units * default_mix_pct / 100.0)) ORDER BY u.gsf)
          FROM public.unit_spec u WHERE typology = %s);$old$,
    p_typology_expr
  );
  old_compact := format(
    $old$mix := (SELECT jsonb_agg(jsonb_build_object('type',unit_type,'pct',default_mix_pct,'units',floor(units*default_mix_pct/100.0)) ORDER BY u.gsf)
          FROM public.unit_spec u WHERE typology=%s);$old$,
    p_typology_expr
  );
  if position(old_spaced in src) > 0 then
    src := replace(src, old_spaced, new_assign);
  elsif position(old_compact in src) > 0 then
    src := replace(src, old_compact, new_assign);
  else
    return p_regprocedure::text || ': no floor mix assignment found; left unchanged';
  end if;
  execute src;
  return p_regprocedure::text || ': patched';
end;
$$;

revoke all on function public.fn_patch_mix_floor_to_largest_remainder(regprocedure, text) from public;

do $do$
declare
  r text;
begin
  r := public.fn_patch_mix_floor_to_largest_remainder(
    'public.fn_generate_wrap_site_plan(integer, text, integer, uuid)'::regprocedure);
  raise notice '%', r;
  begin
    r := public.fn_patch_mix_floor_to_largest_remainder(
      'public.fn_generate_mf_site_plan_v2_engine(integer, text, integer, jsonb, uuid, boolean, uuid)'::regprocedure);
    raise notice '%', r;
  exception when undefined_function then
    raise notice 'fn_generate_mf_site_plan_v2_engine missing; skipped';
  end;
  begin
    r := public.fn_patch_mix_floor_to_largest_remainder(
      'public.fn_gen_tuck_under(integer)'::regprocedure,
      '''multifamily''');
    raise notice '%', r;
  exception when undefined_function then
    raise notice 'fn_gen_tuck_under missing; skipped';
  end;
end $do$;

drop function public.fn_patch_mix_floor_to_largest_remainder(regprocedure, text);
