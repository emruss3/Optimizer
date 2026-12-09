-- New-home sale comps: last 12 months by default, density-aware fallback (owner rulings 2026-12-09)
--   "You should default to sales less than 12 months old."
--   "If it's a less dense area, push the radius; if it's dense, push the timeline back another 6 months."
--
-- Applied live on okxrvetbzpoazrybhcqj as migrations 20261209171327 .. 20261209182954
-- (public_permit_new_residential, permit_heated_sf_parser_v2/v3, new_home_sales_from_permits_and_adaptive_window,
--  new_home_comps_use_adaptive_window, proforma_new_home_price_adaptive_window, mv_new_home_sale_v2,
--  proforma_new_home_flag_names_search). This file is the consolidated final state.
--
-- Why permits: the assessor building file (cost.public_building) stops at homes built in 2023, so no sale after 2024
-- could be identified as a new home. Metro's Building Permits Issued feed (Dec 2023 on) supplies new-residence permits
-- by parcel; a recorded sale on that parcel within 36 months after the permit is a new-home sale, with heated SF read
-- from the permit text.
--
-- Load / refresh:  select cost.fn_pull_nashville_permits(0, 20);  select cost.fn_refresh_new_home_sale();

set local statement_timeout = '10min';

-- 1. Permits ----------------------------------------------------------------------------------------------------------
create table if not exists cost.public_permit (
  jurisdiction text not null,
  permit_no text not null,
  permit_type text, permit_subtype text,
  apn text, date_entered date, date_issued date, const_cost numeric,
  address text, zip text, subdivision_lot text, contact text, purpose text,
  lat numeric, lon numeric,
  heated_sf numeric,
  is_new_build boolean,
  source text, pulled_on date default current_date,
  primary key (jurisdiction, permit_no)
);
alter table cost.public_permit add column if not exists is_new_build boolean;
create index if not exists public_permit_apn_idx on cost.public_permit (jurisdiction, apn);
alter table cost.public_permit enable row level security;
revoke all on cost.public_permit from anon, authenticated;

-- living area as written on the permit; garage / porch / lot-coverage / total-under-roof figures are skipped
create or replace function cost.fn_permit_heated_sf(p text) returns numeric
language plpgsql immutable as $$
declare u text := upper(coalesce(p, '')); m text[]; v numeric; pre text; post text;
begin
  -- "1st fl 751; 2nd fl 1183[; 3rd fl n]" : sum of floors
  m := regexp_match(u, '1ST\s*(?:FL|FLOOR)\.?\s*:?\s*([0-9,]{3,5})[^0-9]{1,15}2ND\s*(?:FL|FLOOR)\.?\s*:?\s*([0-9,]{3,5})(?:[^0-9]{1,15}3RD\s*(?:FL|FLOOR)\.?\s*:?\s*([0-9,]{3,5}))?');
  if m is not null then
    v := replace(m[1], ',', '')::numeric + replace(m[2], ',', '')::numeric + coalesce(replace(m[3], ',', '')::numeric, 0);
    if v between 500 and 9000 then return v; end if;
  end if;
  m := regexp_match(u, '\m(?:HOUSE|HEATED|LIVING|CONDITIONED)\s*(?:AREA|SPACE|SQ\.?\s*FT\.?|SQFT|SF)?\s*(?:OF|IS|=|:)?\s*([0-9]{0,2},?[0-9]{3})\M');
  if m is not null then v := replace(m[1], ',', '')::numeric; if v between 500 and 9000 then return v; end if; end if;
  for m in select regexp_matches(u, '(.{0,30}?)\m([0-9]{0,2},?[0-9]{3})\s*(?:CONDITIONED\s*|HEATED\s*|LIVING\s*|FINISHED\s*)?(?:SQ\.?\s*FT\.?|SQ\.?\s*FEET|SQFT|SF|S\.F\.|SQUARE\s*F(?:EE|OO)T)(.{0,25})', 'g') loop
    v := replace(m[2], ',', '')::numeric; pre := m[1]; post := m[3];
    continue when v not between 500 and 9000;
    continue when post ~ '^\s*(?:OF\s*)?(?:GARAGE|PORCH|PATIO|DECK|BALCON|CARPORT|LOT|MAX|BASEMENT|UNFINISHED|STORAGE|BONUS|ACCESSORY|ADU)';
    continue when pre ~ '(?:TOTAL|UNDER ROOF|COVERAGE|LOT|MAX|MAXIMUM|GARAGE|PORCH|PATIO|DECK|FOOTPRINT|BUILDING OF|GROSS)[^0-9]{0,20}$';
    return v;
  end loop;
  return null;
end $$;

-- some permits filed as "Residential - New" are additions, legalising an existing unit, pools, carport enclosures
create or replace function cost.fn_permit_is_new_build(p text) returns boolean
language sql immutable as $$
  select not (upper(coalesce(p,'')) ~ '(ADDITION|\mEXISTING\M|\mPOOL\M|ENCLOS|REMODEL|RENOVAT|ALTERATION|DEMOLITION OF MORE THAN 50)')
      or upper(coalesce(p,'')) ~ '\mNEW\s+(?:[0-9A-Z.\-]+\s+){0,4}(?:SINGLE|SFD|SFR|RESIDENCE|HOME|DWELLING|TOWN|DUPLEX|CONSTRUCTION|UNIT)';
$$;

create or replace function cost.fn_pull_nashville_permits(p_offset int default 0, p_pages int default 10)
returns jsonb language plpgsql security definer set search_path to 'cost','public','pg_temp' as $f$
declare url text; j jsonb; n int; tot int := 0; off int := p_offset; more boolean := true; i int := 0;
  w text := 'Permit_Type_Description=''Building Residential - New'' AND Permit_Subtype_Description IN (''Single Family Residence'',''Multifamily, Townhome'',''Duplex'',''Multifamily, Condominium 3&4 Unit Bldg'',''Multifamily, Condominium > 5 Unit Bldg'',''Multifamily, Tri-Plex, Quad, Apartments'')';
begin
  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '60000');
  while more and i < p_pages loop
    url := 'https://services2.arcgis.com/HdTo6HJqh92wn4D8/arcgis/rest/services/Building_Permits_Issued_2/FeatureServer/0/query?where=' || extensions.urlencode(w)
      || '&outFields=Permit__,Permit_Type_Description,Permit_Subtype_Description,Parcel,Date_Entered,Date_Issued,Const_Cost,Address,ZIP,Subdivision_Lot,Contact,Purpose,Lat,Lon&returnGeometry=false&orderByFields=ObjectId&resultOffset=' || off || '&resultRecordCount=2000&f=json';
    select content::jsonb into j from extensions.http_get(url);
    if j ? 'error' then return jsonb_build_object('error', j->'error', 'offset', off); end if;
    insert into cost.public_permit (jurisdiction, permit_no, permit_type, permit_subtype, apn, date_entered, date_issued, const_cost, address, zip, subdivision_lot, contact, purpose, lat, lon, heated_sf, is_new_build, source)
    select distinct on (a->>'Permit__') 'nashville_davidson_tn_47037', a->>'Permit__', a->>'Permit_Type_Description', a->>'Permit_Subtype_Description', a->>'Parcel',
      (to_timestamp((a->>'Date_Entered')::bigint / 1000) at time zone 'America/Chicago')::date,
      (to_timestamp((a->>'Date_Issued')::bigint / 1000) at time zone 'America/Chicago')::date,
      nullif(a->>'Const_Cost', '')::numeric, a->>'Address', a->>'ZIP', a->>'Subdivision_Lot', a->>'Contact', a->>'Purpose',
      nullif(a->>'Lat', '')::numeric, nullif(a->>'Lon', '')::numeric, cost.fn_permit_heated_sf(a->>'Purpose'), cost.fn_permit_is_new_build(a->>'Purpose'),
      'Metro Nashville open data, Building Permits Issued (Codes Administration)'
    from jsonb_array_elements(j->'features') f, lateral (select f->'attributes' a) x
    where a->>'Permit__' is not null and a->>'Date_Issued' is not null
    on conflict (jurisdiction, permit_no) do update set purpose = excluded.purpose, heated_sf = excluded.heated_sf,
      is_new_build = excluded.is_new_build, apn = excluded.apn, pulled_on = current_date;
    n := jsonb_array_length(coalesce(j->'features', '[]'::jsonb)); tot := tot + n; off := off + n; i := i + 1;
    more := coalesce((j->>'exceededTransferLimit')::boolean, false) and n > 0;
  end loop;
  return jsonb_build_object('fetched', tot, 'next_offset', off, 'more', more);
end $f$;
revoke all on function cost.fn_pull_nashville_permits(int,int) from public, anon, authenticated;

update cost.public_permit set heated_sf = cost.fn_permit_heated_sf(purpose), is_new_build = cost.fn_permit_is_new_build(purpose)
 where jurisdiction = 'nashville_davidson_tn_47037';

-- 2. New-home sales: assessor building records (through 2023) + permits (2024 on) -----------------------------------
create or replace view cost.v_new_home_sale_permit as
with p1 as (
  select p.* from cost.public_permit p
  where p.is_new_build and p.heated_sf is not null and p.apn is not null
    and (p.jurisdiction, p.apn) in (select jurisdiction, apn from cost.public_permit where is_new_build group by 1, 2 having count(*) = 1))
select s.jurisdiction, s.apn, s.sale_date, s.sale_price, s.address, s.zip, s.lat, s.lon, s.feature_type,
  case p1.permit_subtype when 'Single Family Residence' then 'SINGLE FAMILY' when 'Multifamily, Townhome' then 'TOWNHOME'
    when 'Duplex' then 'DUPLEX' else 'RESIDENTIAL CONDO' end as structure_type,
  p1.heated_sf as finished_sf, extract(year from p1.date_issued)::int as year_built,
  round(s.sale_price / p1.heated_sf) as price_psf, p1.permit_no, p1.date_issued as permit_issued
from cost.public_sale s join p1 on p1.jurisdiction = s.jurisdiction and p1.apn = s.apn
where s.sale_date > p1.date_issued and s.sale_date <= p1.date_issued + interval '36 months'
  and (coalesce(p1.const_cost, 0) <= 0 or s.sale_price >= 0.8 * p1.const_cost);

create or replace view cost.v_new_home_sale_all as
with a as materialized (select * from cost.v_new_home_sale),
     p as materialized (select * from cost.v_new_home_sale_permit)
select a.jurisdiction, a.apn, a.sale_date, a.sale_price, a.address, a.zip, a.lat, a.lon, a.feature_type, a.structure_type,
  a.finished_sf, a.year_built, a.price_psf, 'assessor building record'::text as sf_source, null::text as permit_no
from a
union all
select p.jurisdiction, p.apn, p.sale_date, p.sale_price, p.address, p.zip, p.lat, p.lon, p.feature_type, p.structure_type,
  p.finished_sf, p.year_built, p.price_psf, 'building permit', p.permit_no
from p left join a on a.jurisdiction = p.jurisdiction and a.apn = p.apn and a.sale_date = p.sale_date
where a.apn is null;
revoke all on cost.v_new_home_sale_permit, cost.v_new_home_sale_all from anon, authenticated;

create materialized view if not exists cost.mv_new_home_sale as
select distinct on (jurisdiction, apn, sale_date) * from cost.v_new_home_sale_all
where price_psf between 50 and 2000 and lat is not null and lon is not null
order by jurisdiction, apn, sale_date, sf_source;
create index if not exists mv_new_home_sale_ll on cost.mv_new_home_sale (lat, lon);
create index if not exists mv_new_home_sale_date on cost.mv_new_home_sale (sale_date);
create unique index if not exists mv_new_home_sale_uq on cost.mv_new_home_sale (jurisdiction, apn, sale_date);
revoke all on cost.mv_new_home_sale from anon, authenticated;

create or replace function cost.fn_refresh_new_home_sale() returns jsonb
language plpgsql security definer set search_path to 'cost', 'public', 'pg_temp' set statement_timeout to '10min' as $f$
begin
  refresh materialized view concurrently cost.mv_new_home_sale;
  return jsonb_build_object('rows', (select count(*) from cost.mv_new_home_sale), 'latest_sale', (select max(sale_date) from cost.mv_new_home_sale),
    'from_permits', (select count(*) from cost.mv_new_home_sale where sf_source = 'building permit'));
end $f$;
revoke all on function cost.fn_refresh_new_home_sale() from public, anon, authenticated;

-- 3. Assumptions (no values in code) ----------------------------------------------------------------------------------
update cost.assumption set override_value = 12,
  note = 'How far back new-home sales are read by default',
  caveat = 'Owner ruling 2026-12-09: default to sales less than 12 months old. New homes after 2023 are identified from building permits'
 where product = 'price_res' and key = 'new_home_lookback_months';
insert into cost.assumption (set_id, product, key, value_source, override_value, unit, proxy, note, caveat)
select a.set_id, 'price_res', k.key, 'override', k.v, k.unit, true, k.note, 'Owner ruling 2026-12-09; threshold chosen at the county median'
from (select distinct set_id from cost.assumption where product = 'price_res' and key = 'new_home_lookback_months') a,
 (values
  ('new_home_dense_lookback_months', 18::numeric, 'months', 'Dense area with too few new-home sales in the base window: read back this far, radius unchanged'),
  ('new_home_density_sales_threshold', 130, 'sales', 'Recorded sales of any kind within 1 mile in the last 12 months at or above which the area counts as dense (county median, measured 2026-12-09)'),
  ('new_home_radius_max_mi', 4, 'miles', 'Less dense area with too few new-home sales: widen the radius up to this distance, window unchanged'),
  ('new_home_radius_step_factor', 2, 'x', 'Each widening multiplies the radius by this factor')) k(key, v, unit, note)
on conflict do nothing;

-- 4. One search rule shared by the comps panel and the proforma -------------------------------------------------------
create or replace function cost.fn_new_home_count(p_lat numeric, p_lon numeric, p_r numeric, p_months int)
returns int language sql stable security definer set search_path to 'cost', 'public', 'pg_temp' as $f$
  select count(*)::int from cost.mv_new_home_sale v
  where v.sale_date >= (current_date - make_interval(months => p_months))::date and v.price_psf between 50 and 2000
    and v.lat between p_lat - p_r / 69.0 and p_lat + p_r / 69.0
    and v.lon between p_lon - p_r / (69.0 * cos(radians(p_lat::float8)))::numeric and p_lon + p_r / (69.0 * cos(radians(p_lat::float8)))::numeric
    and 3958.8 * 2 * asin(sqrt(power(sin(radians(v.lat::float8 - p_lat::float8) / 2), 2) + cos(radians(p_lat::float8)) * cos(radians(v.lat::float8)) * power(sin(radians(v.lon::float8 - p_lon::float8) / 2), 2))) <= p_r;
$f$;

-- base: radius x lookback from assumptions. Fewer than min_n sales:
--   dense (>= threshold recorded sales within 1 mi, last 12 months) -> read back new_home_dense_lookback_months, same radius
--   less dense -> keep the window, multiply the radius by the step factor up to new_home_radius_max_mi
-- A caller passing radius_mi or lookback_months gets exactly that, no fallback.
create or replace function cost.fn_new_home_window(p_lat numeric, p_lon numeric, p_set text default null, p_opt jsonb default '{}'::jsonb)
returns jsonb language plpgsql stable security definer set search_path to 'cost', 'public', 'pg_temp' as $f$
declare
  v_set text := coalesce(p_set, (select set_id from cost.assumption_set where is_default order by created_on desc limit 1));
  a jsonb := cost.fn_assumptions(v_set, 'price_res');
  r numeric := coalesce((p_opt->>'radius_mi')::numeric, (a #>> '{new_home_radius_mi,value}')::numeric, 1);
  m int := coalesce((p_opt->>'lookback_months')::int, (a #>> '{new_home_lookback_months,value}')::int, 12);
  v_min int := coalesce((a #>> '{new_home_min_n,value}')::int, 10);
  v_dense_m int := coalesce((a #>> '{new_home_dense_lookback_months,value}')::int, 18);
  v_thr int := coalesce((a #>> '{new_home_density_sales_threshold,value}')::int, 130);
  v_rmax numeric := coalesce((a #>> '{new_home_radius_max_mi,value}')::numeric, 4);
  v_fac numeric := coalesce((a #>> '{new_home_radius_step_factor,value}')::numeric, 2);
  v_fixed boolean := (p_opt ? 'radius_mi') or (p_opt ? 'lookback_months');
  la float8 := p_lat::float8; lo float8 := p_lon::float8;
  dens int; n int; step text := 'base';
begin
  select count(*) into dens from cost.public_sale s
   where s.sale_date >= current_date - interval '12 months'
     and s.lat between la - 0.0146 and la + 0.0146 and s.lon between lo - 0.0181 and lo + 0.0181
     and 3958.8 * 2 * asin(sqrt(power(sin(radians(s.lat::float8 - la) / 2), 2) + cos(radians(la)) * cos(radians(s.lat::float8)) * power(sin(radians(s.lon::float8 - lo) / 2), 2))) <= 1;

  n := cost.fn_new_home_count(p_lat, p_lon, r, m);
  if n < v_min and not v_fixed then
    if dens >= v_thr then
      m := v_dense_m; step := 'dense_area_longer_window';
      n := cost.fn_new_home_count(p_lat, p_lon, r, m);
    else
      while n < v_min and r * v_fac <= v_rmax loop
        r := r * v_fac; step := 'less_dense_area_wider_radius';
        n := cost.fn_new_home_count(p_lat, p_lon, r, m);
      end loop;
    end if;
  end if;
  return jsonb_build_object('radius_mi', r, 'lookback_months', m, 'since', (current_date - make_interval(months => m))::date,
    'n', n, 'min_n', v_min, 'step', step, 'density_sales_1mi_12m', dens, 'density_threshold', v_thr, 'dense', dens >= v_thr,
    'below_min_n', n < v_min,
    'search', format('%s mi, %s months (%s)', r, m, case when dens >= v_thr then 'dense area' else 'less dense area' end));
end $f$;
revoke all on function cost.fn_new_home_window(numeric, numeric, text, jsonb), cost.fn_new_home_count(numeric, numeric, numeric, int) from public, anon, authenticated;

create or replace function cost.fn_new_home_pricing(p_lat numeric, p_lon numeric, p_opt jsonb default '{}'::jsonb)
returns jsonb language sql stable security definer set search_path to 'cost', 'public', 'pg_temp' as $function$
  with par as (select coalesce((p_opt->>'radius_mi')::numeric, 1) r, coalesce((p_opt->>'since')::date, (current_date - interval '12 months')::date) since),
  s as (select v.*, 3958.8 * 2 * asin(sqrt(power(sin(radians(v.lat::float8 - p_lat::float8) / 2), 2) + cos(radians(p_lat::float8)) * cos(radians(v.lat::float8)) * power(sin(radians(v.lon::float8 - p_lon::float8) / 2), 2))) dist
        from cost.mv_new_home_sale v, par where v.sale_date >= par.since and v.price_psf between 50 and 2000)
  select jsonb_build_object('n', count(*), 'radius_mi', (select r from par), 'since', (select since from par),
    'price_psf', jsonb_build_object('p25', round(percentile_cont(0.25) within group (order by price_psf)), 'p50', round(percentile_cont(0.5) within group (order by price_psf)), 'p75', round(percentile_cont(0.75) within group (order by price_psf))),
    'price', jsonb_build_object('p50', round(percentile_cont(0.5) within group (order by sale_price))), 'finished_sf_p50', round(percentile_cont(0.5) within group (order by finished_sf)),
    'latest_sale', max(sale_date), 'basis', 'recorded sales of new homes: assessor building records (built through 2023) and building permits (2024 on), public records')
  from s, par where s.dist <= par.r
$function$;

create or replace function public.fn_new_home_comps(p_ogc_fid integer, p_opt jsonb default '{}'::jsonb)
returns jsonb language plpgsql stable security definer set search_path to 'public', 'cost', 'pg_temp' as $function$
declare
  v_set text := coalesce(p_opt->>'assumption_set', (select set_id from cost.assumption_set where is_default order by created_on desc limit 1));
  w jsonb; v_lat float8; v_lon float8; v_r numeric; v_months int; v_min int; v_since date; out jsonb;
begin
  select pp.lat::float8, pp.lon::float8 into v_lat, v_lon from public.parcels pp where pp.ogc_fid = p_ogc_fid;
  if v_lat is null then return jsonb_build_object('error', 'parcel has no location'); end if;
  w := cost.fn_new_home_window(v_lat::numeric, v_lon::numeric, v_set, p_opt - 'assumption_set');
  v_r := (w->>'radius_mi')::numeric; v_months := (w->>'lookback_months')::int; v_min := (w->>'min_n')::int; v_since := (w->>'since')::date;
  with s as (
    select v.address, v.zip, v.sale_date, v.sale_price, v.finished_sf, v.price_psf, v.year_built, v.structure_type, v.lat, v.lon, v.sf_source, v.permit_no,
           3958.8 * 2 * asin(sqrt(power(sin(radians(v.lat::float8 - v_lat) / 2), 2) + cos(radians(v_lat)) * cos(radians(v.lat::float8)) * power(sin(radians(v.lon::float8 - v_lon) / 2), 2))) dist
    from cost.mv_new_home_sale v
    where v.sale_date >= v_since and v.price_psf between 50 and 2000
      and v.lat between v_lat - v_r / 69.0 and v_lat + v_r / 69.0
      and v.lon between v_lon - v_r / (69.0 * cos(radians(v_lat))) and v_lon + v_r / (69.0 * cos(radians(v_lat)))),
  r as (select * from s where dist <= v_r)
  select jsonb_build_object(
    'subject', jsonb_build_object('lat', v_lat, 'lon', v_lon),
    'radius_mi', v_r, 'lookback_months', v_months, 'since', v_since, 'min_n', v_min,
    'search', w->>'search', 'search_step', w->>'step', 'dense', (w->>'dense')::boolean,
    'density_sales_1mi_12m', (w->>'density_sales_1mi_12m')::int, 'density_threshold', (w->>'density_threshold')::int,
    'below_min_n', (select count(*) from r) < v_min,
    'n', (select count(*) from r),
    'price_psf', jsonb_build_object(
      'p25', (select round(percentile_cont(0.25) within group (order by price_psf)) from r),
      'p50', (select round(percentile_cont(0.5) within group (order by price_psf)) from r),
      'p75', (select round(percentile_cont(0.75) within group (order by price_psf)) from r)),
    'latest_sale', (select max(sale_date) from r),
    'basis', 'Recorded sales of new homes in Davidson County: homes built in the sale year or the year before (assessor building records, through 2023) and homes sold after a new-residence building permit (2024 on)',
    'caveat', 'Heated SF for permit-identified homes is read from the permit description. One sale per parcel (the latest). Prices are as recorded, not trended.',
    'comps', coalesce((select jsonb_agg(jsonb_build_object('address', address, 'zip', zip, 'sale_date', sale_date, 'sale_price', sale_price,
        'finished_sf', finished_sf, 'price_psf', price_psf, 'year_built', year_built, 'structure_type', structure_type,
        'sf_source', sf_source, 'permit_no', permit_no,
        'lat', lat, 'lon', lon, 'dist_mi', round(dist::numeric, 2)) order by dist, sale_date desc)
      from (select * from r order by dist, sale_date desc limit 100) q), '[]'::jsonb))
  into out;
  return out;
end $function$;

-- 5. Proforma prices homes from the same search (in-place edits of fn_plan_proforma; no-op if already applied) -------
do $do$
declare d text := pg_get_functiondef('public.fn_plan_proforma(integer,jsonb,jsonb)'::regprocedure);
  pat text := 'cost\.fn_new_home_pricing\(pp\.lat::numeric,\s*pp\.lon::numeric,\s*jsonb_build_object\(''radius_mi'',\s*\(q\.a2 #>> ''\{new_home_radius_mi,value\}''\)::numeric,\s*''since'',\s*\(current_date - make_interval\(months => \(q\.a2 #>> ''\{new_home_lookback_months,value\}''\)::int\)\)::date\)\)';
  o text := $s$' recorded new-home sales within ' || (pr->>'radius_mi') || ' miles, latest '$s$;
  n text := $s$' recorded new-home sales, ' || (pr->>'search') || ', latest '$s$;
begin
  if (select count(*) from regexp_matches(d, pat, 'g')) = 1 then
    d := regexp_replace(d, pat,
      '(select cost.fn_new_home_pricing(pp.lat::numeric, pp.lon::numeric, w) || jsonb_build_object(''search'', w->>''search'', ''search_step'', w->>''step'', ''dense'', w->''dense'', ''lookback_months'', w->''lookback_months'') from cost.fn_new_home_window(pp.lat::numeric, pp.lon::numeric, v_set) w)');
  end if;
  d := replace(d, o, n);
  execute d;
end $do$;
