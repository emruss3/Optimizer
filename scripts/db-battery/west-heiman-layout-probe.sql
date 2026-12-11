-- Diagnostic only. Does not save, price, or promote a plan. The context compiler
-- may refresh its normal read-through cache. All other calls evaluate geometry.
-- Compare a simple parcel-aligned five-story bar with the 553450 live floor.
-- The 94-home test demand is a modeled search target, not approved
-- underwriting. The geometry count and pro forma takeoff are reported separately.
with context as materialized (
  select public.fn_compile_planner_context(553450, 'multi_family', null) compiled,
         public.fn_gen_tuck_under(553450) skeleton
), frame as materialized (
  select (compiled->>'context_id')::uuid id,
    st_buffer(st_setsrid(st_geomfromgeojson(skeleton#>'{drives,0,spine_2274}'), 2274), 12, 'endcap=flat') drive,
    st_transform(st_setsrid(st_geomfromgeojson(public.fn_get_planner_solver_brief(
      (compiled->>'context_id')::uuid, 553450)#>'{solver_brief,geometry,buildable_envelope}'), 4326), 2274) envelope
  from context
), bars as materialized (
  select frame.*, 'straight' as shape, offset_ft, 163 as stall_target,
    st_translate(st_rotate(st_makeenvelope(
      -40 - 67.3/2, offset_ft - (26900/67.3)/2, -40 + 67.3/2, offset_ft + (26900/67.3)/2, 2274),
      radians(8.6)), 1727137, 669868) footprint
  from frame cross join (values (30), (90)) v(offset_ft)
  union all
  select frame.*, 'frontage_wing', 0, 154,
    st_translate(st_rotate(st_union(
      st_makeenvelope(-70, -225, 75, -225 + 67.3, 2274),
      st_makeenvelope(-64, -225 + 67.3 - 1, -64 + 67.3, -225 + 26900/67.3 - 145 + 67.3, 2274)
    ), radians(8.6)), 1727137, 669868)
  from frame
), limits as materialized (
  select set_config('mf.parking_budget_ms', '3200', true),
         set_config('mf.phase_steps', '12', true)
), candidates as materialized (
  select b.*, jsonb_build_object(
    'typology', 'multifamily', 'context_id', id,
    'metrics', jsonb_build_object('units', 94, 'gsf', round(st_area(footprint)::numeric)*5, 'stalls_required', stall_target),
    'drives', jsonb_build_array(jsonb_build_object('geom_2274', st_asgeojson(drive)::jsonb)),
    'buildings', jsonb_build_array(jsonb_build_object('geom_2274', st_asgeojson(footprint)::jsonb,
      'stories', 5, 'residential_levels', 5, 'units', 94))
  ) plan
  from bars b cross join limits where st_covers(envelope, footprint) and not st_intersects(drive, footprint)
), packing as materialized (
  select c.*, public.fn_mf_parking_field_v7(553450, plan, id, stall_target) parking_proof
  from candidates c
), geometry as materialized (
  select p.*, st_setsrid(st_geomfromtext(parking_proof->>'net'), 2274) aisle,
         st_setsrid(st_geomfromtext(parking_proof->>'cells'), 2274) stalls
  from packing p
), normalized as materialized (
  select g.*, st_numgeometries(stalls) drawn_stalls,
    plan || jsonb_build_object(
      'parking', jsonb_build_object('stalls', st_numgeometries(stalls), 'stalls_required', stall_target, 'structured', false,
        'bays', jsonb_build_array(jsonb_build_object('geom_2274', st_asgeojson(stalls)::jsonb, 'stalls', st_numgeometries(stalls)))),
      'drives', jsonb_build_array(jsonb_build_object('geom_2274', st_asgeojson(aisle)::jsonb)),
      'metrics', plan->'metrics' || jsonb_build_object('stalls', st_numgeometries(stalls))
    ) evidence
  from geometry g
)
select shape, offset_ft, plan#>'{metrics,gsf}' gsf, stall_target, parking_proof->'error' packing_error, drawn_stalls,
  round(st_area(st_intersection(stalls, footprint))::numeric, 1) stall_building_overlap_sf,
  round(st_area(st_intersection(stalls, aisle))::numeric, 1) stall_aisle_overlap_sf,
  public.fn_plan_takeoff(evidence)->'stalls' takeoff_stalls,
  public.fn_mf_floor_fit_program(553450, evidence)->'homes' schematic_floor_fit,
  public.fn_mf_design_checks(553450, evidence) design_checks
from normalized order by shape, offset_ft;
