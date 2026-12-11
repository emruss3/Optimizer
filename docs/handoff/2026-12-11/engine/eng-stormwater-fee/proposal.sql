-- NUM-10(c) engine half: the pro forma passes the plan's impervious area to the fee schedule, so Metro's stormwater
-- capacity fee (cost.fee_schedule mws_sw_capacity, $0.71 per sq ft of impervious area, unverified) is priced instead of
-- flagged "fees_not_priced_missing_quantity: mws_sw_capacity (impervious_sf)". The app already sends
-- metrics.impervious_sf (footprint + paving + walks from its takeoff) on plans with site_takeoff = 'plan'.
-- Owner yes 2026-12-11. Off by default (training.ai_config proforma_impervious_fee.on false; session override
-- proforma.impervious_fee = on | off). Off, the quantity is null and jsonb_strip_nulls drops it: the output is unchanged.
-- Cost only: no home count reads it.
insert into training.ai_config (key, value, source)
select 'proforma_impervious_fee', '{"on": false}'::jsonb,
       'NUM-10(c) (owner yes 2026-12-11): fn_plan_proforma passes metrics.impervious_sf (plans with site_takeoff = plan) to fn_dev_fees, which prices the stormwater capacity fee (mws_sw_capacity). Off: the quantity is not passed and the fee stays flagged as missing its quantity. Session override proforma.impervious_fee.'
where not exists (select 1 from training.ai_config where key = 'proforma_impervious_fee');

do $do$
declare
  src text := pg_get_functiondef('public.fn_plan_proforma(integer,jsonb,jsonb)'::regprocedure);
  a1 text := $a$        'sewer_main_lf', coalesce(case when coalesce(p_plan->>'site_takeoff', '') = 'plan' then nullif(p_plan #>> '{metrics,sewer_main_lf}', '')::numeric end, (sc #>> '{quantities,street_ft}')::numeric + (sc #>> '{quantities,drive_ft}')::numeric)))$a$;
  b1 text := $b$        'sewer_main_lf', coalesce(case when coalesce(p_plan->>'site_takeoff', '') = 'plan' then nullif(p_plan #>> '{metrics,sewer_main_lf}', '')::numeric end, (sc #>> '{quantities,street_ft}')::numeric + (sc #>> '{quantities,drive_ft}')::numeric),
        -- NUM-10(c) (training.ai_config proforma_impervious_fee, default off): the stormwater capacity fee's quantity
        'impervious_sf', case when coalesce(p_plan->>'site_takeoff', '') = 'plan'
                               and coalesce(nullif(current_setting('proforma.impervious_fee', true), ''),
                                            case when coalesce((select value->'on' = 'true'::jsonb from training.ai_config where key = 'proforma_impervious_fee'), false) then 'on' else 'off' end) = 'on'
                              then nullif(p_plan #>> '{metrics,impervious_sf}', '')::numeric end))$b$;
  n int;
begin
  if md5(src) <> '4d1c1af54732982468d26ce8aa8ab663' then raise exception 'fn_plan_proforma changed since read: %', md5(src); end if;
  if position('proforma_impervious_fee' in src) > 0 then raise exception 'already patched'; end if;
  n := (length(src) - length(replace(src, a1, ''))) / length(a1); if n <> 1 then raise exception 'anchor found % times', n; end if;
  execute replace(src, a1, b1);
end $do$;
