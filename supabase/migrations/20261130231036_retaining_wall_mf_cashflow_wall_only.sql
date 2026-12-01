-- Scope MF cashflow site add to retaining-wall construction only (not whole site bucket).
-- MF cashflow: add only retaining-wall construction (input retaining_wall_sf),
-- not the whole catch-all `site` bucket (which is for SF/TH takeoff lines).
-- Live proof (Meharry 488278, 35u / 54,250 GSF): no-wall site bucket empty,
-- total_uses $13,179,512 YoC 4.37% unchanged; with 1,200 SF face, sitework
-- $102,000 and total_uses $13,300,852 YoC 4.33%.
do $$
declare
  src text;
begin
  src := pg_get_functiondef('public.fn_plan_financials(integer, jsonb, jsonb)'::regprocedure);
  if position('hardmf + coalesce(wall_cash, 0) + devfee + soft + feeamt) / cm' in src) > 0 then
    raise notice 'fn_plan_financials already scopes MF wall cashflow to retaining_wall_sf';
    return;
  end if;

  if position('wall_cash numeric' in src) = 0 then
    src := replace(src,
      'land numeric; site numeric; vert numeric; soft numeric; feeamt numeric; hardmf numeric; devfee numeric; flat_fin numeric;',
      'land numeric; site numeric; wall_cash numeric; vert numeric; soft numeric; feeamt numeric; hardmf numeric; devfee numeric; flat_fin numeric;');
  end if;

  if position('into land, flat_fin, feeamt, soft, vert, hardmf, devfee, site, wall_cash' in src) = 0
     and position('into land, flat_fin, feeamt, soft, vert, hardmf, devfee, site' in src) > 0 then
    src := replace(src,
      'coalesce(sum(amt) filter (where line <> ''Land'' and inp <> ''financing_pct'' and inp not like ''fee:%'' and inp not in (''soft_pct'',''vertical_psf'',''gc_fee_per_home'',''hard_cost_psf'',''dev_fee_pct'')), 0)
    into land, flat_fin, feeamt, soft, vert, hardmf, devfee, site',
      'coalesce(sum(amt) filter (where line <> ''Land'' and inp <> ''financing_pct'' and inp not like ''fee:%'' and inp not in (''soft_pct'',''vertical_psf'',''gc_fee_per_home'',''hard_cost_psf'',''dev_fee_pct'')), 0),
         coalesce(sum(amt) filter (where inp = ''retaining_wall_sf''), 0)
    into land, flat_fin, feeamt, soft, vert, hardmf, devfee, site, wall_cash');
  end if;

  if position('hardmf + coalesce(site, 0) + devfee + soft + feeamt) / cm' in src) > 0 then
    src := replace(src,
      'cost[m + 1] := cost[m + 1] + (hardmf + coalesce(site, 0) + devfee + soft + feeamt) / cm;',
      'cost[m + 1] := cost[m + 1] + (hardmf + coalesce(wall_cash, 0) + devfee + soft + feeamt) / cm;');
  elsif position('hardmf + coalesce(wall_cash, 0) + devfee + soft + feeamt) / cm' in src) = 0 then
    if position('hardmf + devfee + soft + feeamt) / cm' in src) = 0 then
      raise exception 'fn_plan_financials: missing MF construction cost loop anchor';
    end if;
    src := replace(src,
      'cost[m + 1] := cost[m + 1] + (hardmf + devfee + soft + feeamt) / cm;',
      'cost[m + 1] := cost[m + 1] + (hardmf + coalesce(wall_cash, 0) + devfee + soft + feeamt) / cm;');
  end if;

  if position('land + hardmf + coalesce(site, 0) + devfee + soft + feeamt' in src) > 0 then
    src := replace(src,
      'land + hardmf + coalesce(site, 0) + devfee + soft + feeamt',
      'land + hardmf + coalesce(wall_cash, 0) + devfee + soft + feeamt');
  elsif position('land + hardmf + coalesce(wall_cash, 0) + devfee + soft + feeamt' in src) = 0 then
    src := replace(src,
      'land + hardmf + devfee + soft + feeamt',
      'land + hardmf + coalesce(wall_cash, 0) + devfee + soft + feeamt');
  end if;

  execute src;
end $$;
