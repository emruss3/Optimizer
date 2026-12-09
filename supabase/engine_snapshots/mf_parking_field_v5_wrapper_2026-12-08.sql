-- Snapshot 2026-12-08, release mf_parking_field_cross_aisles_live_20261208 (live in Supabase; applied there, not from this file).
-- fn_mf_parking_field and fn_mf_apply_parking_field_core are unchanged since mf_parking_field_v4_2026-12-08.sql.
CREATE OR REPLACE FUNCTION public.fn_mf_apply_parking_field(p_ogc_fid integer, p_plan jsonb, p_force boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
-- Never lets a geometry failure in the parking redraw break the plan: on any error the plan comes back unchanged, with the reason.
-- With cross aisles configured (mf_parking_field.max_dead_end_ft), a layout the gate refuses is retried without them, so a
-- parcel gets the dead-end-limited field where it passes and the plain field otherwise, before it falls back to the old parking.
declare r jsonb; prev text := current_setting('mf.dead_end_ft', true);
  dmax float8 := coalesce(nullif(current_setting('mf.dead_end_ft', true), '')::float8, ((select value from training.ai_config where key = 'mf_parking_field')->>'max_dead_end_ft')::float8, 0);
begin
  r := public.fn_mf_apply_parking_field_core(p_ogc_fid, p_plan, p_force);
  if dmax > 0 and not coalesce((r#>>'{parking_field,applied}')::boolean, false) and r#>>'{parking_field,reason}' = 'the redrawn parking fails more layout rules' then
    perform set_config('mf.dead_end_ft', '0', true);
    r := public.fn_mf_apply_parking_field_core(p_ogc_fid, p_plan, p_force);
    perform set_config('mf.dead_end_ft', coalesce(prev, ''), true);
    if coalesce((r#>>'{parking_field,applied}')::boolean, false) then
      r := jsonb_set(r, '{parking_field,cross_aisles}', '"left out: with them the layout failed more layout rules"'::jsonb);
    end if;
  elsif dmax > 0 and coalesce((r#>>'{parking_field,applied}')::boolean, false) then
    r := jsonb_set(r, '{parking_field,cross_aisles}', to_jsonb('every ' || dmax || ' ft'));
  end if;
  return r;
exception when query_canceled then raise;
  when others then
    perform set_config('mf.dead_end_ft', coalesce(prev, ''), true);
    return p_plan || jsonb_build_object('parking_field', jsonb_build_object('applied', false, 'reason', 'redraw failed: ' || left(sqlerrm, 160)));
end $function$
;
