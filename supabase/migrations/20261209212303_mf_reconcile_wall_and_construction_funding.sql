-- The December split-cost rental branch already prices the parcel wall in
-- fn_site_cost. Count it there when present and keep the explicit fallback
-- for all-in or a site takeoff that did not actually price the wall.
--
-- Patch the exact pricing bodies without replacing unrelated live pricing
-- changes. All three updates must match their expected source or this fails
-- atomically. CREATE OR REPLACE keeps each function's grants and owner.
do $migration$
declare
  change record;
  src text;
begin
  for change in
    select * from (values
      ('public.fn_plan_proforma(integer,jsonb,jsonb)', array[
        $old$    if wall_amt > 0 then
      lines := lines || jsonb_build_object('line','Retaining wall (CIP construction)'$old$
      ], array[
        $new$    if wall_amt > 0 and not coalesce(sc->'lines' @> '[{"input":"site:retaining_wall_sf"}]'::jsonb, false) then
      lines := lines || jsonb_build_object('line','Retaining wall (CIP construction)'$new$
      ]),
      ('public.fn_plan_financials(integer,jsonb,jsonb)', array[
        $old$site numeric; wall_cash numeric; vert numeric;$old$,
        $old$coalesce(sum(amt) filter (where inp = 'hard_cost_psf'), 0),$old$,
        $old$         coalesce(sum(amt) filter (where line <> 'Land' and inp <> 'financing_pct' and inp not like 'fee:%' and inp not in ('soft_pct','vertical_psf','gc_fee_per_home','hard_cost_psf','dev_fee_pct')), 0),
         coalesce(sum(amt) filter (where inp = 'retaining_wall_sf'), 0)
    into land, flat_fin, feeamt, soft, vert, hardmf, devfee, site, wall_cash$old$,
        $old$for m in 1..cm loop cost[m + 1] := cost[m + 1] + (hardmf + coalesce(wall_cash, 0) + devfee + soft + feeamt) / cm; end loop;$old$,
        $old$ops := public.fn_mf_operations(n, land + hardmf + coalesce(wall_cash, 0) + devfee + soft + feeamt,$old$,
        $old$'version', 'fin_v3', 'model'$old$
      ], array[
        $new$site numeric; vert numeric;$new$,
        $new$coalesce(sum(amt) filter (where inp in ('hard_cost_psf','hard_cost_psf x vertical_share')), 0),$new$,
        $new$         coalesce(sum(amt) filter (where case when is_mf then inp like 'site:%' or inp = 'retaining_wall_sf'
           else line <> 'Land' and inp <> 'financing_pct' and inp not like 'fee:%'
             and inp not in ('soft_pct','vertical_psf','gc_fee_per_home','hard_cost_psf','dev_fee_pct') end), 0)
    into land, flat_fin, feeamt, soft, vert, hardmf, devfee, site$new$,
        $new$for m in 1..cm loop cost[m + 1] := cost[m + 1] + (hardmf + site + devfee + soft + feeamt) / cm; end loop;$new$,
        $new$ops := public.fn_mf_operations(n, land + hardmf + site + devfee + soft + feeamt,$new$,
        $new$'version', case when is_mf then 'fin_v4' else 'fin_v3' end, 'model'$new$
      ]),
      ('public.fn_plan_financials_app(integer,jsonb,jsonb)', array[
        $old$'amount', l->'amount')) from jsonb_array_elements(f->'budget') l),$old$
      ], array[
        $new$'amount', l->'amount', 'input', l->'input')) from jsonb_array_elements(f->'budget') l),$new$
      ])
    ) as changes(signature, old_parts, new_parts)
  loop
    src := pg_get_functiondef(change.signature::regprocedure);
    for j in 1..array_length(change.old_parts, 1) loop
      if position(change.new_parts[j] in src) > 0 then
        continue;
      end if;
      if (length(src) - length(replace(src, change.old_parts[j], '')))
          <> length(change.old_parts[j]) then
        raise exception 'Pricing definition % drifted at anchor %', change.signature, j;
      end if;
      src := replace(src, change.old_parts[j], change.new_parts[j]);
    end loop;
    execute src;
  end loop;
end
$migration$;
