-- Read-only differential controls for split-cost rentals and legacy all-in
-- rentals. Run after the wall/construction migration with the pricing library
-- available: psql -v ON_ERROR_STOP=1 "$SUPABASE_DB_URL" -f <this file>.
do $test$
declare
  opt jsonb := '{"assumption_set":"library_v1","land_price":0,"price_psf":250,"stabilized_noi":600000,"use_market_stats":false,"monthly":true,"fin_overrides":{"construction_months":4,"loan_ltc":0,"loan_fee_pct":0,"refi_ltv":0}}';
  base jsonb := '{"product":"mf_garden","metrics":{"units":35,"gsf":52706,"stories":4,"stalls":63,"retaining_wall_sf":73.3,"pave_sf":36340,"site_units":35,"sidewalk_sf":2838.8,"water_service_lf":0,"sewer_lateral_lf":0}}';
  picked jsonb;
  budget jsonb;
  f jsonb;
  wall_rows integer;
  site_lines numeric;
  building numeric;
  direct numeric;
  scheduled numeric;
  variant text;
begin
  foreach variant in array array['split','all-in','split-no-wall'] loop
    picked := case variant
      when 'split' then base || '{"site_takeoff":"plan"}'
      when 'split-no-wall' then (base #- '{metrics,retaining_wall_sf}') || '{"site_takeoff":"plan"}'
      else base end;
    f := public.fn_plan_financials(488278, picked, opt);
    if (f->>'available')::boolean is distinct from true or f->>'version' is distinct from 'fin_v4' then
      raise exception '% pricing unavailable or unexpectedly versioned: %', variant, f->>'reason';
    end if;
    budget := f->'budget';
    select count(*) filter (where l->>'input' in ('site:retaining_wall_sf', 'retaining_wall_sf')),
           coalesce(sum((l->>'amount')::numeric) filter (where l->>'input' like 'site:%' or l->>'input' = 'retaining_wall_sf'), 0),
           sum((l->>'amount')::numeric) filter (where l->>'input' = case when variant = 'all-in'
                     then 'hard_cost_psf' else 'hard_cost_psf x vertical_share' end),
           sum((l->>'amount')::numeric) filter (where l->>'input' <> 'financing_pct')
      into wall_rows, site_lines, building, direct
      from jsonb_array_elements(budget) l;
    if wall_rows <> (case when variant = 'split-no-wall' then 0 else 1 end) then
      raise exception '% has % wall charges', variant, wall_rows;
    end if;
    if variant = 'split' and not budget @> '[{"input":"site:retaining_wall_sf"},{"input":"site:landscape_unit"}]'::jsonb then
      raise exception 'Split takeoff must own the itemized wall and landscaping';
    end if;
    if variant = 'all-in' and not budget @> '[{"input":"retaining_wall_sf"}]'::jsonb then
      raise exception 'All-in basis lost the explicit wall fallback';
    end if;
    if coalesce(building,0) <= 0 or (f #>> '{uses,building}')::numeric is distinct from building
        or (f #>> '{uses,sitework}')::numeric is distinct from site_lines then
      raise exception '% building/site buckets do not match the typed budget', variant;
    end if;
    -- With financing switched off and positive stabilized NOI, the monthly
    -- funded costs must include every direct budget line, without flat finance.
    select sum(v::numeric) into scheduled from jsonb_array_elements_text(f #> '{monthly,costs}') v;
    if scheduled is null or abs(scheduled - direct) > 1
        or (f #>> '{uses,total_uses}')::numeric is distinct from direct then
      raise exception '% budget does not fund on the same basis: % vs %', variant, direct, scheduled;
    end if;
  end loop;

  f := public.fn_plan_financials_app(488278, base || '{"site_takeoff":"plan"}', '{"use_market_stats":false,"refinance":false}');
  if not coalesce((f->>'available')::boolean, false) or not coalesce(f->'budget' @> '[{"input":"site:retaining_wall_sf"},{"input":"site:landscape_unit"}]'::jsonb, false) then
    raise exception 'Public budget lost the typed sitework classifications';
  end if;
  if exists (select 1 from jsonb_array_elements(f->'budget') l where l ?| array['source','from_project']) then
    raise exception 'Public budget disclosed unapproved source metadata';
  end if;
end
$test$;
