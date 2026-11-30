-- OVE-25: Retaining-wall *construction* in sitework (not only cut/fill grading).
-- gradeSite emits wall meshes with length × height; the app passes
-- metrics.retaining_wall_sf (exposed face SF). Sitework must price material +
-- install for that face — CIP conceptual rate — whenever walls exist.
--
-- Touch points:
--   cost.assumption site:retaining_wall_sf  ($ / SF face, proxy)
--   public.fn_site_cost                     (budget line when face SF > 0)
--   public.fn_plan_proforma                 (MF + site_per_lot fallback paths)

do $$
begin
  if not exists (
    select 1 from cost.assumption
    where set_id = 'library_v1' and product = 'site' and key = 'retaining_wall_sf'
  ) then
    insert into cost.assumption (
      set_id, product, key, value_source, input_id, override_value, unit, proxy, note, caveat
    ) values (
      'library_v1', 'site', 'retaining_wall_sf', 'override', null, 85, '$ / SF face', true,
      'Conceptual CIP retaining-wall construction (form, rebar, pour, footing allowance) per SF of exposed face. Face SF = gradeSite wall length × height. Not a bid; no TDOT retaining-wall SF item in the feed.',
      'proxy CIP wall construction rate; replace with project quote when available'
    );
  end if;
end $$;

create or replace function public.fn_site_cost(p_ogc_fid integer, p_plan jsonb, p_set text default null::text)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'extensions', 'pg_temp'
as $function$
declare
  v_set text := coalesce(p_set, (select set_id from cost.assumption_set where is_default order by created_on desc limit 1));
  asm jsonb := cost.fn_assumptions(v_set, 'site');
  v jsonb;
  pave_sf numeric; street numeric; drive numeric; run numeric; lots numeric; pond_sf numeric; fill numeric; cut numeric; moved numeric;
  wall_sf numeric;
  lines jsonb; flags jsonb := '[]'::jsonb; total numeric; missing text;
begin
  select jsonb_object_agg(key, value->'value') into v from jsonb_each(asm);
  if v is null then return jsonb_build_object('available', false, 'reason', 'no site assumptions in set ' || v_set); end if;
  begin pave_sf := coalesce(st_area(st_geomfromtext(nullif(p_plan->>'pave_wkt',''))), 0); exception when others then pave_sf := 0; end;
  street := coalesce(nullif(p_plan #>> '{metrics,street_ft}','')::numeric, 0);
  drive := coalesce(nullif(p_plan #>> '{metrics,drive_ft}','')::numeric, 0);
  run := street + drive;
  lots := coalesce(case when jsonb_typeof(p_plan->'lots') = 'number' then (p_plan->>'lots')::numeric end, nullif(p_plan #>> '{metrics,units}','')::numeric, 0);
  pond_sf := coalesce(nullif(p_plan #>> '{metrics,pond_sf}','')::numeric, 0);
  fill := coalesce(nullif(p_plan #>> '{earthwork,fill_cy,total}','')::numeric, 0);
  cut := coalesce(nullif(p_plan #>> '{earthwork,cut,required_cy}','')::numeric, 0) + coalesce(nullif(p_plan #>> '{earthwork,cut,pond_cy}','')::numeric, 0);
  moved := greatest(fill, cut);
  -- gradeSite face SF (length × height): retaining-wall *construction*, not cut/fill
  wall_sf := coalesce(nullif(p_plan #>> '{metrics,retaining_wall_sf}','')::numeric, 0);
  if pave_sf = 0 and run = 0 and wall_sf <= 0 then
    return jsonb_build_object('available', false, 'reason', 'plan has no pavement or street geometry to take off');
  end if;

  with q(ord, line, qty, qty_unit, k) as (values
    (1, 'Earthwork (cut/fill model)', moved, 'CY', 'excavation_cy'),
    (2, 'Asphalt paving', pave_sf * (v->>'rule_asphalt_in')::numeric * (v->>'rule_asphalt_lb_per_sy_in')::numeric / 9 / 2000, 'ton', 'asphalt_ton'),
    (3, 'Stone base', pave_sf * (v->>'rule_base_in')::numeric / 12 / 27 * (v->>'rule_stone_ton_per_cy')::numeric, 'ton', 'base_ton'),
    (4, 'Curb and gutter', street * (v->>'rule_curb_sides')::numeric * (v->>'rule_curb_cy_per_lf')::numeric, 'CY', 'curb_cy'),
    (5, 'Sidewalk', street * (v->>'rule_sidewalk_sides')::numeric * (v->>'rule_sidewalk_w_ft')::numeric, 'SF', 'sidewalk_sf'),
    (6, 'Water main', run, 'LF', 'water_main_lf'),
    (7, 'Water services', lots * (v->>'rule_service_lf_per_lot')::numeric, 'LF', 'water_service_lf'),
    (8, 'Fire hydrants', ceil(run / nullif((v->>'rule_hydrant_spacing_ft')::numeric, 0)), 'each', 'hydrant_ea'),
    (9, 'Sewer main', run, 'LF', 'sewer_main_lf'),
    (10, 'Sewer laterals', lots * (v->>'rule_service_lf_per_lot')::numeric, 'LF', 'sewer_lateral_lf'),
    (11, 'Sewer manholes', ceil(run / nullif((v->>'rule_manhole_spacing_ft')::numeric, 0)), 'each', 'manhole_ea'),
    (12, 'Storm pipe', run * (v->>'rule_storm_lf_per_run_ft')::numeric, 'LF', 'storm_pipe_lf'),
    (13, 'Storm inlets', ceil(run / nullif((v->>'rule_inlet_spacing_ft')::numeric, 0)), 'each', 'catch_basin_ea'),
    (14, 'Bioretention pond', pond_sf * (v->>'rule_pond_media_depth_ft')::numeric / 27, 'CY media', 'biopond_media_cy'),
    (15, 'Electric conduit', run, 'LF', 'conduit_lf'),
    (16, 'Street light poles', ceil(run / nullif((v->>'rule_light_spacing_ft')::numeric, 0)), 'each', 'light_pole_ea'),
    (17, 'Street light foundations', ceil(run / nullif((v->>'rule_light_spacing_ft')::numeric, 0)), 'each', 'light_found_ea'),
    (18, 'Street light luminaires', ceil(run / nullif((v->>'rule_light_spacing_ft')::numeric, 0)), 'each', 'luminaire_ea'),
    (19, 'Retaining wall (CIP construction)', wall_sf, 'SF face', 'retaining_wall_sf'))
  select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('line', line, 'qty', round(qty, 1), 'qty_unit', qty_unit, 'rate', round((v->>k)::numeric, 2),
           'amount', round(qty * (v->>k)::numeric), 'input', 'site:' || k, 'source', asm #> array[k,'source'], 'basis', asm #> array[k,'basis'],
           'as_of', asm #> array[k,'as_of'], 'proxy', asm #> array[k,'proxy'])) order by ord) filter (where qty > 0 and v->>k is not null),
         sum(qty * (v->>k)::numeric) filter (where qty > 0 and v->>k is not null),
         string_agg(k, ', ') filter (where qty > 0 and v->>k is null)
    into lines, total, missing from q;

  flags := flags || to_jsonb('site_takeoff_rules_uncalibrated'::text) || to_jsonb('site_prices_are_public_works_averages'::text);
  if wall_sf > 0 then
    flags := flags || to_jsonb('retaining_wall_construction_from_gradeSite_face_sf'::text)
                  || to_jsonb('site_excludes: clearing, erosion control, rock, landscaping, off-site work, contractor markup'::text);
  else
    flags := flags || to_jsonb('site_excludes: clearing, erosion control, rock, walls, landscaping, off-site work, contractor markup'::text);
  end if;
  if moved = 0 then flags := flags || to_jsonb('earthwork_zero: cut/fill model reports no fill or cut on this plan'::text); end if;
  if coalesce((p_plan #>> '{earthwork,cut,closes_on_site}')::boolean, true) is false then flags := flags || to_jsonb('cut_fill_does_not_close_on_site'::text); end if;
  if missing is not null then flags := flags || to_jsonb('site_missing_rates: ' || missing); end if;
  return jsonb_build_object('available', true, 'lines', coalesce(lines, '[]'::jsonb), 'total', round(coalesce(total, 0)),
    'per_lot', case when lots > 0 then round(coalesce(total, 0) / lots) end,
    'quantities', jsonb_build_object('pave_sf', round(pave_sf), 'street_ft', street, 'drive_ft', drive, 'lots', lots, 'pond_sf', pond_sf, 'fill_cy', fill, 'cut_cy', cut, 'retaining_wall_sf', round(wall_sf, 1)),
    'flags', flags);
end
$function$;

create or replace function public.fn_plan_proforma(p_ogc_fid integer, p_plan jsonb, p_opt jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'extensions', 'pg_temp'
as $function$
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
  hard numeric := 0; cost_ex_land numeric := 0; land numeric; land_src text;
  pr jsonb; price_psf numeric; gdv numeric; total numeric; sc jsonb; site_amt numeric; fees jsonb;
  wall_sf numeric := coalesce(nullif(p_plan #>> '{metrics,retaining_wall_sf}','')::numeric, 0);
  site_asm jsonb; wall_rate numeric; wall_amt numeric := 0;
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
    hard := gsf * (val->>'hard_cost_psf')::numeric;
    lines := lines || jsonb_build_object('line','Hard cost (GC contract, all in)','qty',gsf,'qty_unit','GSF','rate',round((val->>'hard_cost_psf')::numeric,2),'amount',round(hard),'input','hard_cost_psf');
    if wall_amt > 0 then
      lines := lines || jsonb_build_object('line','Retaining wall (CIP construction)','qty',round(wall_sf,1),'qty_unit','SF face','rate',round(wall_rate,2),'amount',round(wall_amt),'input','retaining_wall_sf');
      hard := hard + wall_amt;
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
    if p_plan ? 'pave_wkt' and coalesce((p_opt->>'site_per_lot_only')::boolean, false) is not true then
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
        'disturbed_sf', round(nullif(p_plan->>'site_acres', '')::numeric * 43560),
        'water_main_lf', (sc #>> '{quantities,street_ft}')::numeric + (sc #>> '{quantities,drive_ft}')::numeric,
        'sewer_main_lf', (sc #>> '{quantities,street_ft}')::numeric + (sc #>> '{quantities,drive_ft}')::numeric))
      || coalesce(p_opt->'quantities', '{}'::jsonb)));
  lines := lines || (fees->'lines'); cost_ex_land := cost_ex_land + (fees->>'total')::numeric; flags := flags || (fees->'flags');
  if p_opt->>'land_price' is not null then
    land := (p_opt->>'land_price')::numeric; land_src := 'caller';
  else
    select coalesce(parval, 0) into land from public.parcels where ogc_fid = p_ogc_fid;
    land_src := 'assessed value'; flags := flags || to_jsonb('land_is_assessed_value'::text);
  end if;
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
      select cost.fn_new_home_pricing(pp.lat::numeric, pp.lon::numeric, jsonb_build_object('radius_mi', (q.a2 #>> '{new_home_radius_mi,value}')::numeric,
               'since', (current_date - make_interval(months => (q.a2 #>> '{new_home_lookback_months,value}')::int))::date)) || jsonb_build_object('min_n', (q.a2 #>> '{new_home_min_n,value}')::int)
        into pr from public.parcels pp, (select cost.fn_assumptions(v_set, 'price_res') a2) q where pp.ogc_fid = p_ogc_fid and pp.lat is not null;
      if coalesce((pr->>'n')::int, 0) >= coalesce((pr->>'min_n')::int, 1) then
        flags := flags || to_jsonb('price_from_new_home_sales: ' || (pr->>'n') || ' recorded new-home sales within ' || (pr->>'radius_mi') || ' miles, latest ' || (pr->>'latest_sale') || '. Untrended');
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
    'hard_cost', round(hard), 'cost_ex_land', round(cost_ex_land), 'land', round(land), 'total_cost', round(total),
    'cost_per_unit', case when n > 0 then round(total / n) end,
    'revenue', jsonb_strip_nulls(jsonb_build_object('basis', 'for-sale value from local sales, price per building SF', 'sellable_sf', round(sellable), 'price_psf', price_psf,
        'n_sales', pr->'n_comps', 'confidence', pr->'confidence', 'gdv', round(gdv))),
    'margin_on_cost', case when gdv is not null and total > 0 then round((gdv - total) / total, 4) end,
    'residual_land_value', case when gdv is not null and v_target is not null then round(gdv / (1 + v_target) - cost_ex_land) end,
    'escalation_annual', v_esc, 'target_margin_on_cost', v_target,
    'flags', flags));
end
$function$;

-- MF cashflow previously ignored the catch-all `site` bucket (SF/TH sitework
-- lines and now retaining-wall construction). Fold site into MF hard spend so
-- wall construction reaches total cost / yield on cost / uses.sitework.
do $$
declare
  src text;
begin
  src := pg_get_functiondef('public.fn_plan_financials(integer, jsonb, jsonb)'::regprocedure);
  if position('hardmf + coalesce(site, 0) + devfee + soft + feeamt) / cm' in src) > 0 then
    raise notice 'fn_plan_financials already includes site in MF construction';
    return;
  end if;
  if position('hardmf + devfee + soft + feeamt) / cm' in src) = 0 then
    raise exception 'fn_plan_financials: missing MF construction cost anchor';
  end if;
  src := replace(src,
    'cost[m + 1] := cost[m + 1] + (hardmf + devfee + soft + feeamt) / cm;',
    'cost[m + 1] := cost[m + 1] + (hardmf + coalesce(site, 0) + devfee + soft + feeamt) / cm;');
  -- operating-deficit basis (one occurrence)
  if position('land + hardmf + coalesce(site, 0) + devfee + soft + feeamt' in src) = 0 then
    src := replace(src,
      'land + hardmf + devfee + soft + feeamt',
      'land + hardmf + coalesce(site, 0) + devfee + soft + feeamt');
  end if;
  execute src;
end $$;
