-- =====================================================================================================================
-- PROPOSAL, NOT APPLIED. Site audit 2026-12-10, item LIVE-3: for-sale homes priced by product and size.
-- Project okxrvetbzpoazrybhcqj. Written 2026-12-10 against these live sources (md5 of pg_get_functiondef):
--   public.fn_plan_proforma(integer,jsonb,jsonb)    3b6840c967f246ca318f49170d8ebd0c
--   public.fn_plan_financials(integer,jsonb,jsonb)  e0a62437650cc499e20f30f8ae868ae2
--   public.fn_new_home_comps(integer,jsonb)         abb5af617282b2127db4361ad6c75065
--
-- WHAT CHANGES
--   Today the sale price of a townhome or a detached home is one number: the median price per sq ft of every new-home
--   sale near the parcel, whatever the product and whatever the size, times the home's heated area
--   (fn_plan_proforma, price step; fn_plan_financials only spreads that total over the months).
--   With training.ai_config 'sale_price_by_product'.on = true:
--     1. Only sales of the plan's own product are read (detached for 'sfd', attached for 'th').
--     2. The search ladder of cost.fn_new_home_window is walked counting that product only.
--     3. Each home size is priced from the sales within 25% of its heated area (or the 10 nearest in size when fewer
--        than 10 are in the band), each sale adjusted to the plan's area by a measured size elasticity, median taken.
--        Total price rises with size; price per sq ft falls.
--     4. p_plan.home_mix = [{design, heated_sf, homes}] returns revenue.price_by_plan: a price per house plan.
--        Without home_mix the one home size is priced the same way.
--     5. Fallback, stated in the flags: fewer than 10 sales of the product at the end of the ladder ->
--        the price is today's (new-home sales of every product, then resale comps) with the flag
--        too_few_new_home_sales_of_this_product.
--     6. fn_new_home_comps takes p_opt.product ('sfd' | 'th') and p_opt.sizes, so the comps the screen lists are the
--        comps the price used; every comp row gains 'product'.
--   With on = false (the value this script inserts) fn_plan_proforma and fn_plan_financials return exactly what they
--   return today. fn_new_home_comps returns the same search, counts and comps, with extra keys only: 'product' on every
--   comp row, and null 'product', 'price_by_size', 'price_basis', 'price_fallback', 'shared_deed_left_out' at the top.
--
-- REVIEWED 2026-12-10 (independent review, read-only). Changed from the first draft:
--   a. dense_then_widen is inserted FALSE: the owner ruling of 2026-12-09 ("if it's dense, push the timeline back
--      another 6 months") stands as written until the owner says otherwise.
--   b. The two new cost functions are revoked from PUBLIC (the cost schema has no default privileges).
--   c. home_mix is checked without casting: text where a number belongs, or a non-array, prices the one home size
--      with the flag home_mix_not_used instead of raising an error in the pro forma.
--   d. The price flag keeps today's name 'price_from_new_home_sales: ...' (the app's price source line reads that
--      name), ending "Priced by product and home size".
--   e. fn_new_home_comps: when the product has too few sales the list goes back to the sales of every product (the
--      ones the fallback price uses) and says why in 'price_fallback'.
--   READ BEFORE SWITCHING ON: the Bowfield "after" figures below rest on one cluster of sales. 69 of the 99 detached
--   comps, and 32 of the 36 in the size band of the 3,049 sq ft home, are 3.5 to 4 mi south-east (zip 37013), at
--   $193 per sq ft. The 27 detached sales within 3.5 mi sell at $247 to $248 per sq ft; adjusted to 3,049 sq ft they
--   give about $671,000 to $681,000 a home, against $518,708 from the size band and $652,572 today. The ladder goes
--   from 2 mi straight to 4 mi and the size band does not look at distance. See proposal.md section 5a.
--
-- WHAT WAS MEASURED (2026-12-10, read-only; the new function's body was run as an anonymous block, nothing created)
--   4701 Bowfield Dr (fid 682644), 34 detached homes, 103,681 heated sq ft:
--     today      42 sales within 2 mi / 12 months, all 42 attached, 0 detached; median $214 per sq ft
--                -> $652,572 a home, gross $22,187,434 (fn_plan_proforma, called with the blended 3,049.4 sq ft)
--     proposed   99 detached sales within 4 mi / 12 months (8 shared-deed sales left out of 107)
--                -> by house plan $340,452 (1,364 sq ft) to $738,291 (4,683 sq ft); gross $18,342,243, $539,478 a home,
--                   $176.91 per sq ft. Priced as one blended size: $518,708 a home, gross $17,636,072.
--     So the correct comps LOWER Bowfield revenue by 17%; the plan's loss at $0 land goes from $5.4M to about $9.0M
--     (estimate: the audit's cost of $26,263,721 held, 6% selling cost).
--   468 Ponder Pl (fid 659461), 40 townhomes at 2,064 sq ft: today $551,088 a home (18 sales, 4 of them detached);
--     proposed $544,832 a home (14 attached sales, 10 in the size band), gross $21,793,280 against $22,043,520.
--   Cohorts (20 subdivision parcels at 2,300 sq ft, 50 townhome parcels at 1,700 sq ft): own-product price available
--     on 17 of 20 and 38 of 50 as inserted (19 and 45 with dense_then_widen true, which the figures after this are for); median change against today -0.9% and -2.2%; range -30% to +17% and -55% to +76%.
--     Today 5 of 18 subdivision parcels and 26 of 43 townhome parcels are priced mostly from the other product.
--   Size elasticity (ln price on ln heated sq ft within zip code, 24 months, shared deeds out):
--     detached 0.749 (n 1,447), attached 0.873 (n 1,083).
--   Not measured: the patched fn_plan_proforma / fn_plan_financials / fn_new_home_comps were not compiled or run
--   (no staging copy). The inserted price step was run on its own with the measured Bowfield prices.
--
-- ORDER: steps 1 to 4 in one call, in this order. A failing statement rolls back the whole call; step 4 replaces
--   three functions or none.
-- =====================================================================================================================

-- 1. The switch and its parameters. OFF: with on = false every function below returns what it returns today.
insert into training.ai_config (key, value, source)
values ('sale_price_by_product', $a${"on": false, "band_pct": 0.25, "size_elasticity": {"sfd": 0.75, "th": 0.87}, "shared_deed_n": 3, "dense_then_widen": false}$a$::jsonb,
        $a$LIVE-3 (site audit 2026-12-10). OFF until measured. on: price each for-sale product from new-home sales of its own product and size. band_pct: a home plan is priced from sales within this share of its heated area (chosen, not measured). size_elasticity: how sale price moves with heated area, measured 2026-12-10 on cost.mv_new_home_sale, last 24 months, within zip code, shared deeds left out: detached 0.749 (1,447 sales), attached 0.873 (1,083 sales). shared_deed_n: sales recorded at the same price on the same day on this many parcels or more are left out (one deed for several homes; 40 of 727 detached and 54 of 690 attached sales in the last 12 months). dense_then_widen: FALSE keeps the owner ruling of 2026-12-09 as written (dense area: longer window, radius unchanged). true would also widen the radius in a dense area with too few sales of the product at 18 months; that is the owner's decision, not this script's. With false, 2 of 20 subdivision and 7 of 50 townhome cohort parcels fall back to today's all-product price.$a$)
on conflict (key) do nothing;

-- 2. Which product a recorded new-home sale is. Same rule as public.fn_res_market_home_size (the home-size lookup):
--    detached = SINGLE FAMILY on its own lot or tract; attached = townhome, duplex, or any home recorded as a
--    horizontal-property unit ('Condo'). Stacked flats ('Multistory Cond') are neither.
create or replace function cost.fn_new_home_product(p_structure_type text, p_feature_type text)
 returns text language sql immutable
as $function$
  select case when p_structure_type = 'SINGLE FAMILY' and p_feature_type in ('Lot', 'Acreage Tract', 'Other') then 'sfd'
              when p_feature_type = 'Multistory Cond' then 'other'
              when p_structure_type in ('TOWNHOME', 'DUPLEX', 'R1 DUPLEX') or p_feature_type = 'Condo' then 'th'
              else 'other' end
$function$;
-- the cost schema has no default privileges, so a new function is executable by PUBLIC until revoked; the other
-- cost.fn_new_home_* functions are postgres (and service_role) only
revoke all on function cost.fn_new_home_product(text, text) from public, anon, authenticated;

-- 3. The price of a new home of one product at each of the sizes asked for.
--    Search: the ladder of cost.fn_new_home_window (1 mi and 12 months; dense area reads back 18 months; less dense
--    area doubles the radius to 4 mi), counting sales of this product only. Fewer than new_home_min_n at the end of
--    the ladder: available = false with the count and the reason, and the caller falls back.
--    Price at a size: median over the sales within band_pct of that size (or, when fewer than new_home_min_n are in
--    the band, the new_home_min_n nearest in size) of sale price x (size / sale's size) ^ size_elasticity.
--    Total price rises with size and price per sq ft falls, as the sales do.
create or replace function cost.fn_new_home_price_by_product(p_lat numeric, p_lon numeric, p_product text, p_sizes jsonb default '[]'::jsonb, p_set text default null::text)
 returns jsonb language plpgsql stable security definer
 set search_path to 'cost', 'public', 'pg_temp'
as $function$
declare
  cfg jsonb := coalesce((select c.value from training.ai_config c where c.key = 'sale_price_by_product'), '{}'::jsonb);
  v_set text := coalesce(p_set, (select s.set_id from cost.assumption_set s where s.is_default order by s.created_on desc limit 1));
  a jsonb := cost.fn_assumptions(v_set, 'price_res');
  r numeric := coalesce((a #>> '{new_home_radius_mi,value}')::numeric, 1);
  m int := coalesce((a #>> '{new_home_lookback_months,value}')::int, 12);
  v_min int := coalesce((a #>> '{new_home_min_n,value}')::int, 10);
  v_dense_m int := coalesce((a #>> '{new_home_dense_lookback_months,value}')::int, 18);
  v_thr int := coalesce((a #>> '{new_home_density_sales_threshold,value}')::int, 130);
  v_rmax numeric := coalesce((a #>> '{new_home_radius_max_mi,value}')::numeric, 4);
  v_fac numeric := greatest(coalesce((a #>> '{new_home_radius_step_factor,value}')::numeric, 2), 1.1);
  v_beta numeric := nullif(cfg #>> array['size_elasticity', p_product], '')::numeric;
  v_band numeric := nullif(cfg->>'band_pct', '')::numeric;
  v_deed int := nullif(cfg->>'shared_deed_n', '')::int;
  v_dense_widen boolean := coalesce((cfg->>'dense_then_widen')::boolean, false);
  la float8 := p_lat::float8; lo float8 := p_lon::float8;
  v_label text := case p_product when 'th' then 'attached' else 'detached' end;
  mmax int; dens int; n int := 0; step text := 'base'; since date;
  a_dist float8[]; a_date date[]; a_price numeric[]; a_sf numeric[]; a_deed int[];
  out jsonb;
begin
  if p_product is null or p_product not in ('sfd', 'th') or la is null or lo is null then
    out := jsonb_build_object('available', false, 'reason', 'a location and a product of sfd or th are needed');
  elsif v_beta is null or v_band is null then
    out := jsonb_build_object('available', false, 'reason', 'sale_price_by_product has no size_elasticity or band_pct for ' || p_product);
  else
    mmax := greatest(m, v_dense_m);
    -- one read of the sales of this product inside the widest search the ladder can reach
    select array_agg(q.dist), array_agg(q.sale_date), array_agg(q.sale_price), array_agg(q.finished_sf), array_agg(q.same_deed::int)
      into a_dist, a_date, a_price, a_sf, a_deed
      from (select v.sale_date, v.sale_price, v.finished_sf, v.same_deed,
                   3958.8 * 2 * asin(sqrt(power(sin(radians(v.lat::float8 - la) / 2), 2) + cos(radians(la)) * cos(radians(v.lat::float8)) * power(sin(radians(v.lon::float8 - lo) / 2), 2))) dist
              from (select x.*, count(*) over (partition by x.jurisdiction, x.sale_date, x.sale_price) same_deed
                      from cost.mv_new_home_sale x where x.sale_date >= (current_date - make_interval(months => mmax))::date) v
             where v.price_psf between 50 and 2000 and v.finished_sf > 0
               and cost.fn_new_home_product(v.structure_type, v.feature_type) = p_product
               and v.lat::float8 between la - greatest(r, v_rmax) / 69.0 and la + greatest(r, v_rmax) / 69.0
               and v.lon::float8 between lo - greatest(r, v_rmax) / (69.0 * cos(radians(la))) and lo + greatest(r, v_rmax) / (69.0 * cos(radians(la)))) q
     where q.dist <= greatest(r, v_rmax);
    dens := (cost.fn_new_home_window(p_lat, p_lon, v_set) ->> 'density_sales_1mi_12m')::int;
    -- the search ladder of fn_new_home_window (owner ruling 2026-12-09), counting this product only
    n := (select count(*) from unnest(a_dist, a_date, a_deed) u(d, sd, dd) where u.d <= r and u.sd >= (current_date - make_interval(months => m))::date and (v_deed is null or v_deed < 2 or u.dd < v_deed));
    if n < v_min and dens >= v_thr then
      m := v_dense_m; step := 'dense_area_longer_window';
      n := (select count(*) from unnest(a_dist, a_date, a_deed) u(d, sd, dd) where u.d <= r and u.sd >= (current_date - make_interval(months => m))::date and (v_deed is null or v_deed < 2 or u.dd < v_deed));
    end if;
    if n < v_min and (dens < v_thr or v_dense_widen) then
      while n < v_min and r * v_fac <= v_rmax loop
        r := r * v_fac; step := case when dens >= v_thr then 'dense_area_longer_window_wider_radius' else 'less_dense_area_wider_radius' end;
        n := (select count(*) from unnest(a_dist, a_date, a_deed) u(d, sd, dd) where u.d <= r and u.sd >= (current_date - make_interval(months => m))::date and (v_deed is null or v_deed < 2 or u.dd < v_deed));
      end loop;
    end if;
    since := (current_date - make_interval(months => m))::date;
    if n < v_min then
      out := jsonb_build_object('available', false, 'product', p_product, 'n', n, 'min_n', v_min, 'radius_mi', r, 'lookback_months', m, 'search_step', step,
        'reason', format('%s recorded sales of new %s homes within %s mi in %s months; %s are needed', n, v_label, r, m, v_min));
    else
      with c as (select u.d dist, u.sd sale_date, u.p sale_price, u.sf finished_sf
                   from unnest(a_dist, a_date, a_price, a_sf, a_deed) u(d, sd, p, sf, dd)
                  where u.d <= r and u.sd >= since and (v_deed is null or v_deed < 2 or u.dd < v_deed)),
      sz as (select e.ord, e.val::numeric s
               from jsonb_array_elements_text(case when jsonb_typeof(p_sizes) = 'array' then p_sizes else '[]'::jsonb end) with ordinality e(val, ord)
              where e.val ~ '^[0-9]+(\.[0-9]+)?$' and e.val::numeric > 0),
      rk as (select sz.ord, sz.s, c.sale_price, c.finished_sf,
                    (c.finished_sf between sz.s * (1 - v_band) and sz.s * (1 + v_band)) in_band,
                    row_number() over (partition by sz.ord order by abs(ln(c.finished_sf / sz.s)), c.sale_date desc, c.sale_price) rn,
                    count(*) filter (where c.finished_sf between sz.s * (1 - v_band) and sz.s * (1 + v_band)) over (partition by sz.ord) n_band
               from sz cross join c),
      pz as (select rk.ord, rk.s, bool_or(rk.n_band >= v_min) banded, count(*) n_used, min(rk.finished_sf) sf_lo, max(rk.finished_sf) sf_hi,
                    percentile_cont(0.5) within group (order by rk.sale_price * power(rk.s / rk.finished_sf, v_beta)) price
               from rk where (rk.n_band >= v_min and rk.in_band) or (rk.n_band < v_min and rk.rn <= v_min) group by rk.ord, rk.s),
      st as (select count(*) n, min(finished_sf) sf_min, max(finished_sf) sf_max, max(sale_price) price_max, max(sale_date) latest,
                    percentile_cont(0.25) within group (order by sale_price / finished_sf) q25, percentile_cont(0.5) within group (order by sale_price / finished_sf) q50,
                    percentile_cont(0.75) within group (order by sale_price / finished_sf) q75,
                    percentile_cont(0.5) within group (order by sale_price) p50, percentile_cont(0.5) within group (order by finished_sf) sf50 from c)
      select jsonb_build_object('available', true, 'product', p_product, 'n', st.n, 'min_n', v_min,
          'radius_mi', r, 'lookback_months', m, 'since', since, 'search_step', step, 'dense', dens >= v_thr, 'density_sales_1mi_12m', dens,
          'search', format('%s mi, %s months, new %s homes only (%s)', r, m, v_label, case when dens >= v_thr then 'dense area' else 'less dense area' end),
          'size_elasticity', v_beta, 'band_pct', v_band, 'shared_deed_n', v_deed,
          'price_psf', jsonb_build_object('p25', round(st.q25::numeric), 'p50', round(st.q50::numeric), 'p75', round(st.q75::numeric)),
          'price', jsonb_build_object('p50', round(st.p50::numeric), 'max', round(st.price_max)),
          'finished_sf', jsonb_build_object('min', round(st.sf_min), 'p50', round(st.sf50::numeric), 'max', round(st.sf_max)),
          'latest_sale', st.latest,
          'basis', format('recorded sales of new %s homes (public records); each home plan is priced from the sales within %s%% of its heated area, or the %s nearest in size, each adjusted to the plan''s area with a size elasticity of %s',
                          v_label, round(v_band * 100), v_min, v_beta),
          'prices', coalesce((select jsonb_agg(jsonb_build_object('home_sf', pz.s, 'price', round(pz.price::numeric), 'price_psf', round((pz.price / pz.s)::numeric), 'n_used', pz.n_used,
                'basis', case when pz.banded then 'size band' else 'nearest sizes' end, 'comp_sf_min', round(pz.sf_lo), 'comp_sf_max', round(pz.sf_hi),
                'outside_comp_sizes', pz.s < st.sf_min or pz.s > st.sf_max, 'above_highest_sale', pz.price > st.price_max) order by pz.ord) from pz), '[]'::jsonb))
        into out from st;
    end if;
  end if;
  return out;
end $function$;
revoke all on function cost.fn_new_home_price_by_product(numeric, numeric, text, jsonb, text) from public, anon, authenticated;
grant execute on function cost.fn_new_home_price_by_product(numeric, numeric, text, jsonb, text) to service_role;

-- 4. The three functions that read it. Anchors are checked first; nothing is replaced unless every anchor is found
--    exactly once in the live source.
do $patch$
declare
  src text; a text; r text; fn text; pair jsonb; n_found int;
  patches jsonb := jsonb_build_array(
    jsonb_build_object('fn', 'public.fn_plan_proforma(integer,jsonb,jsonb)', 'pairs', jsonb_build_array(
        jsonb_build_array($a$  pr jsonb; price_psf numeric; gdv numeric;$a$::text,
          $a$  pr jsonb; bp jsonb; by_plan jsonb; mix jsonb; price_psf numeric; gdv numeric;$a$::text),
        jsonb_build_array($a$if v_product not like 'mf%' then$a$::text,
          $a$if v_product not like 'mf%' and coalesce(((select c.value from training.ai_config c where c.key = 'sale_price_by_product') ->> 'on')::boolean, false) then
      -- sale price by product and home size (site audit LIVE-3, 2026-12-10): each house plan is priced from recorded
      -- sales of new homes of its own product (detached or attached) near its own heated area. p_plan.home_mix
      -- ([{design, heated_sf, homes}], homes adding up to the plan) gives a price per house plan; without it the one
      -- home size is priced. Too few sales of the product: the price falls back to the new-home sales of every
      -- product (the step below), then to resale comps, and says so in the flags.
      -- home_mix is used only when it is an array of {heated_sf, homes} with both written as numbers above zero and the
      -- homes adding up to the plan; anything else (text, a missing size, a wrong total) prices the one home size
      mix := coalesce(case when jsonb_typeof(p_plan->'home_mix') = 'array' then
                 (select case when count(*) > 0 and coalesce(sum(case when jsonb_typeof(h->'homes') = 'number' then (h->>'homes')::numeric end), 0) = n
                               and coalesce(bool_and(case when jsonb_typeof(h->'heated_sf') = 'number' and jsonb_typeof(h->'homes') = 'number'
                                                          then (h->>'heated_sf')::numeric > 0 and (h->>'homes')::numeric > 0 else false end), false)
                              then p_plan->'home_mix' end
                    from jsonb_array_elements(p_plan->'home_mix') h) end,
               jsonb_build_array(jsonb_build_object('design', 'All homes', 'heated_sf', home_sf, 'homes', n)));
      if p_plan ? 'home_mix' and mix is distinct from p_plan->'home_mix' then
        flags := flags || to_jsonb('home_mix_not_used: its homes do not add up to the plan or a size is missing. One home size is priced'::text);
      end if;
      select cost.fn_new_home_price_by_product(pp.lat::numeric, pp.lon::numeric, case when v_product = 'th' then 'th' else 'sfd' end,
               (select jsonb_agg((t.h->>'heated_sf')::numeric order by t.o) from jsonb_array_elements(mix) with ordinality t(h, o)), v_set)
        into bp from public.parcels pp where pp.ogc_fid = p_ogc_fid and pp.lat is not null;
      if coalesce((bp->>'available')::boolean, false) and jsonb_array_length(bp->'prices') = jsonb_array_length(mix) then
        by_plan := (select jsonb_agg(jsonb_build_object('design', t.h->>'design', 'homes', (t.h->>'homes')::numeric, 'heated_sf', (t.h->>'heated_sf')::numeric)
                                     || (((bp->'prices')->(t.o::int - 1)) - 'home_sf'::text) order by t.o)
                      from jsonb_array_elements(mix) with ordinality t(h, o));
        price_psf := round((select sum((x->>'homes')::numeric * (x->>'price')::numeric) from jsonb_array_elements(by_plan) x) / nullif(sellable, 0), 6);
        pr := jsonb_build_object('by_product', bp - 'prices', 'n_comps', bp->'n', 'confidence', 'new-home sales of the same product, public records');
        -- same flag name as today, so the app's price source line reads it without a change (ForSaleFinancials.tsx:67)
        flags := flags || to_jsonb('price_from_new_home_sales: ' || (bp->>'n') || ' recorded sales, ' || (bp->>'search') || ', latest ' || (bp->>'latest_sale') || '. Untrended. Priced by product and home size');
        if exists (select 1 from jsonb_array_elements(by_plan) x where (x->>'outside_comp_sizes')::boolean) then
          flags := flags || to_jsonb(format('home_size_outside_the_sales: recorded sales run from %s to %s sq ft; a plan outside that range is priced from the %s nearest in size',
                                            bp #>> '{finished_sf,min}', bp #>> '{finished_sf,max}', bp->>'min_n'));
        end if;
      else
        flags := flags || to_jsonb('too_few_new_home_sales_of_this_product: ' || coalesce(bp->>'reason', 'no parcel location') || '. Price falls back to new-home sales of every product, then to resale comps');
      end if;
    end if;
    if pr is null and v_product not like 'mf%' then$a$::text),
        jsonb_build_array($a$    price_psf := coalesce((pr #>> '{new_home,price_psf,p50}')::numeric,$a$::text,
          $a$    price_psf := coalesce(price_psf, (pr #>> '{new_home,price_psf,p50}')::numeric,$a$::text),
        jsonb_build_array($a$'sellable_sf', round(sellable), 'price_psf', price_psf,$a$::text,
          $a$'sellable_sf', round(sellable), 'price_psf', price_psf, 'price_by_plan', by_plan, 'price_search', pr->'by_product',$a$::text))),
    jsonb_build_object('fn', 'public.fn_plan_financials(integer,jsonb,jsonb)', 'pairs', jsonb_build_array(
        jsonb_build_array($a$'gross_sales', round(gdv),$a$::text,
          $a$'gross_sales', round(gdv), 'price_by_plan', pf #> '{revenue,price_by_plan}', 'price_search', pf #> '{revenue,price_search}',$a$::text))),
    jsonb_build_object('fn', 'public.fn_new_home_comps(integer,jsonb)', 'pairs', jsonb_build_array(
        jsonb_build_array($a$  w jsonb; v_lat float8; v_lon float8; v_r numeric; v_months int; v_min int; v_since date; out jsonb;$a$::text,
          $a$  w jsonb; v_lat float8; v_lon float8; v_r numeric; v_months int; v_min int; v_since date; out jsonb;
  -- sale comps by product (LIVE-3): p_opt.product 'sfd' or 'th' lists and counts the sales of that product only, in the search its price used
  spp jsonb := coalesce((select c.value from training.ai_config c where c.key = 'sale_price_by_product'), '{}'::jsonb);
  v_prod text := case when p_opt->>'product' in ('sfd', 'th') and coalesce((spp->>'on')::boolean, false) then p_opt->>'product' end;
  v_deed int := case when coalesce(nullif(spp->>'shared_deed_n', '')::int, 0) >= 2 then (spp->>'shared_deed_n')::int end; bp jsonb; v_fall text;$a$::text),
        jsonb_build_array($a$  w := cost.fn_new_home_window(v_lat::numeric, v_lon::numeric, v_set, p_opt - 'assumption_set');$a$::text,
          $a$  w := cost.fn_new_home_window(v_lat::numeric, v_lon::numeric, v_set, p_opt - 'assumption_set' - 'product' - 'sizes');$a$::text),
        jsonb_build_array($a$  v_r := (w->>'radius_mi')::numeric; v_months := (w->>'lookback_months')::int; v_min := (w->>'min_n')::int; v_since := (w->>'since')::date;$a$::text,
          $a$  v_r := (w->>'radius_mi')::numeric; v_months := (w->>'lookback_months')::int; v_min := (w->>'min_n')::int; v_since := (w->>'since')::date;
  if v_prod is not null and not (p_opt ? 'radius_mi' or p_opt ? 'lookback_months') then
    bp := cost.fn_new_home_price_by_product(v_lat::numeric, v_lon::numeric, v_prod, coalesce(p_opt->'sizes', '[]'::jsonb), v_set);
    if coalesce((bp->>'available')::boolean, false) then
      v_r := (bp->>'radius_mi')::numeric; v_months := (bp->>'lookback_months')::int; v_since := (current_date - make_interval(months => v_months))::date;
      w := w || jsonb_build_object('step', bp->>'search_step', 'search', bp->>'search');
    else
      -- too few sales of the product: the pro forma falls back to the sales of every product, so the list does too
      v_fall := coalesce(bp->>'reason', 'no price for this product'); v_prod := null; bp := null;
    end if;
  end if;$a$::text),
        jsonb_build_array($a$    select v.address, v.zip, v.sale_date, v.sale_price, v.finished_sf, v.price_psf, v.year_built, v.structure_type, v.lat, v.lon, v.sf_source, v.permit_no,$a$::text,
          $a$    select v.address, v.zip, v.sale_date, v.sale_price, v.finished_sf, v.price_psf, v.year_built, v.structure_type, v.lat, v.lon, v.sf_source, v.permit_no,
           cost.fn_new_home_product(v.structure_type, v.feature_type) product, count(*) over (partition by v.jurisdiction, v.sale_date, v.sale_price) same_deed,$a$::text),
        jsonb_build_array($a$  r as (select * from s where dist <= v_r)$a$::text,
          $a$  r as (select * from s where dist <= v_r and (v_prod is null or (product = v_prod and (v_deed is null or same_deed < v_deed))))$a$::text),
        jsonb_build_array($a$    'below_min_n', (select count(*) from r) < v_min,$a$::text,
          $a$    'product', v_prod, 'price_by_size', bp->'prices', 'price_basis', bp->>'basis', 'price_fallback', v_fall,
    'shared_deed_left_out', case when v_prod is not null and v_deed is not null then (select count(*) from s where dist <= v_r and product = v_prod and same_deed >= v_deed) end,
    'below_min_n', (select count(*) from r) < v_min,$a$::text),
        jsonb_build_array($a$'year_built', year_built, 'structure_type', structure_type,$a$::text,
          $a$'year_built', year_built, 'structure_type', structure_type, 'product', product,$a$::text))));
  p jsonb;
begin
  if not exists (select 1 from training.ai_config where key = 'sale_price_by_product') then
    raise exception 'sale_price_by_product is not in training.ai_config: run step 1 first';
  end if;
  for p in select * from jsonb_array_elements(patches) loop
    fn := p->>'fn';
    src := pg_get_functiondef(fn::regprocedure);
    if position('sale_price_by_product' in src) > 0 or position('price_by_plan' in src) > 0 then
      raise exception '% already carries this change', fn;
    end if;
    for pair in select * from jsonb_array_elements(p->'pairs') loop
      a := pair->>0; r := pair->>1;
      n_found := (length(src) - length(replace(src, a, ''))) / length(a);
      if n_found <> 1 then raise exception '%: anchor found % times, expected once: %', fn, n_found, left(a, 90); end if;
      src := replace(src, a, r);
    end loop;
    execute src;
  end loop;
end $patch$;

-- 5. To turn it on, after tests.sql section B has been run and read (one statement, reversible by setting it back):
--    update training.ai_config set value = jsonb_set(value, '{on}', 'true'::jsonb) where key = 'sale_price_by_product';
-- 6. Then, as the skill requires: call fn_plan_financials_app and fn_new_home_comps through PostgREST with the anon key
--    (tests.sql section C), select training.fn_engine_record_release('sale_price_by_product_2026-12-10'), and confirm
--    training.fn_engine_drift() is empty in a separate call.
