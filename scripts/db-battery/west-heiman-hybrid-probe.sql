-- Hybrid basement study only. All geometry is a non-persisting hypothesis.
-- The context compiler may refresh its usual cache. Do not use this as a
-- saved option, solver fallback, price, or proof of code compliance.
-- Native feet in a common rotated layout frame for both the surface and deck.
with context as materialized (
  select fn_compile_planner_context(553450,'multi_family',null) info, fn_gen_tuck_under(553450) sketch
), input as materialized (
  select (info->>'context_id')::uuid ctx, st_setsrid(p.geom_2274,2274) parcel, t.rast,
    st_buffer(st_setsrid(st_geomfromgeojson(sketch#>'{drives,0,spine_2274}'),2274),12,'endcap=flat') spine,
    st_transform(st_setsrid(st_geomfromgeojson(fn_get_planner_solver_brief(
      (info->>'context_id')::uuid,553450)#>'{solver_brief,geometry,buildable_envelope}'),4326),2274) envelope,
    1727137.0 ox, 669868.0 oy, radians(8.6) theta
  from context cross join parcels p left join parcel_topo t on t.ogc_fid=p.ogc_fid where p.ogc_fid=553450
), shape as materialized (
  select *,
    st_translate(st_rotate(st_union(
      st_makeenvelope(-70,-225,75,-157.7,2274),
      st_makeenvelope(-64,-158.7,3.3,-225+26900/67.3-145+67.3,2274)
    ),theta),ox,oy) building,
    st_makeenvelope(-101,6,34,316,2274) deck,
    st_makeenvelope(6,132,30,301,2274) ramp,
    st_makeenvelope(26,-152,151,-92,2274) green,
    412.75::float8 deck_z,
    st_makeline(st_setsrid(st_makepoint(18,132),2274),st_setsrid(st_makepoint(18,301),2274)) ramp_line
  from input
), cfg as materialized (
  select set_config('mf.parking_budget_ms','3200',true),
    set_config('mf.phase_steps','12',true),
    set_config('mf.parking_angle','frontage',true)
), plan as materialized (
  select *, jsonb_build_object(
    'typology','multifamily','context_id',ctx,
    'metrics',jsonb_build_object('units',94,'gsf',round(st_area(building)::numeric)*5,'stories',5,
      'stalls_required',ceil(94*fn_parking_ratio_for_unit_gsf('multifamily',round(st_area(building)::numeric)*5/94))),
    'drives',jsonb_build_array(jsonb_build_object('geom_2274',st_asgeojson(spine)::jsonb)),
    'buildings',jsonb_build_array(jsonb_build_object('geom_2274',st_asgeojson(building)::jsonb,'stories',5,'residential_levels',5,'units',94))
  ) raw_plan from shape cross join cfg where st_covers(envelope,building)
), packed as materialized (
  select *, fn_mf_parking_field_v7(553450,raw_plan,ctx,85) packing from plan
), paths as materialized (
  select *, st_setsrid(st_geomfromtext(packing->>'net'),2274) original_lane,
    st_setsrid(st_geomfromtext(packing->>'cells'),2274) original_stalls,
    st_translate(st_rotate(ramp,theta),ox,oy) ramp_world,
    st_translate(st_rotate(deck,theta),ox,oy) deck_world,
    st_translate(st_rotate(green,theta),ox,oy) green_world,
    st_translate(st_rotate(st_startpoint(ramp_line),theta),ox,oy) ramp_top
  from packed where not (packing ? 'error')
), street_net as materialized (
  -- Cut the open ramp out of the surface network. Keep only the component
  -- touching the mapped street, not any detached parking touched by the cut.
  select p.*, n.geom surface_lane
  from paths p cross join lateral (
    select d.geom from st_dump(st_collectionextract(st_difference(original_lane,ramp_world),3)) d
    where st_dwithin(d.geom,st_setsrid(st_geomfromgeojson(
      fn_parcel_frontage(553450)->'streets_geom_2274'),2274),1)
    order by st_area(d.geom) desc limit 1
  ) n
), surface as materialized (
  select *, (select st_collect(d.geom) from st_dump(original_stalls) d
    where st_area(st_intersection(d.geom,ramp_world)) < 0.01 and st_dwithin(d.geom,surface_lane,0.25)) surface_bays
  from street_net
), garage as materialized (
  -- Compare explicit 9x18 rectangles adjacent to flat aisles, with four banks,
  -- a closed aisle loop and reserved elevator/stair footprints. No area/ratio
  -- derived parking claim. A later vehicle-turn and accessibility check is required.
  select s.*, b.stall deck_bays,
    reservations.areas no_park,
    st_union(st_makeenvelope(-80,8,-56,316,2274),st_union(
      st_makeenvelope(-18,8,6,316,2274),st_union(st_makeenvelope(-80,8,6,33,2274),
      st_makeenvelope(-80,291,30,316,2274)))) deck_aisle
  from surface s cross join lateral (
    select st_union(st_makeenvelope(-36,81,-24,99,2274),st_union(
      st_makeenvelope(-95,282,-82,294,2274),st_makeenvelope(8,79,23,91,2274))) areas
  ) reservations cross join lateral (
    select st_collect(q.stall) stall from (
      select st_makeenvelope(x.lo, y, x.hi, y+9,2274) stall
      from (values (-98,-80),(-56,-38),(-36,-18),(6,24)) x(lo,hi)
      cross join generate_series(33,282,9) y
    ) q where st_area(st_intersection(q.stall,reservations.areas)) < 0.01
       and st_area(st_intersection(q.stall,s.ramp)) < 0.01
  ) b
), drawn as materialized (
  select *, st_numgeometries(surface_bays) surface_n,
    st_numgeometries(st_collectionextract(deck_bays,3)) garage_n,
    st_union(surface_lane,ramp_world) outside_drives
  from garage
), evidence as materialized (
  select *, raw_plan || jsonb_build_object(
    'metrics',raw_plan->'metrics'||jsonb_build_object('stalls',surface_n+garage_n),
    'drives',jsonb_build_array(jsonb_build_object('geom_2274',st_asgeojson(outside_drives)::jsonb)),
    'parking',jsonb_build_object('structured',true,'stalls',surface_n+garage_n,'bays',jsonb_build_array(
      jsonb_build_object('geom_2274',st_asgeojson(surface_bays)::jsonb,'stalls',surface_n))),
    'greens',jsonb_build_array(jsonb_build_object('name','Courtyard','geom_2274',st_asgeojson(green_world)::jsonb))
  ) draft_plan from drawn
), report as materialized (
  select *, fn_mf_entry_grading_core(553450,draft_plan,0) graded from evidence
), grade as materialized (
  select *, graded#>'{entry_grading,court_plane}' plane,
    (select min(st_value(rast,1,q.pt,true,'bilinear')) from (
      select st_centroid(grid.geom) pt from st_squaregrid(8,deck_world) grid
      where st_covers(deck_world,st_centroid(grid.geom)) and not st_intersects(ramp_world,st_centroid(grid.geom))
    ) q) min_terrain_z from report
)
select surface_n,garage_n,surface_n+garage_n site_stalls,(draft_plan#>>'{metrics,gsf}')::numeric residential_gsf,
  (draft_plan#>>'{metrics,stalls_required}')::int ratio_basis_stall_target,
  (select count(*) from st_dump(surface_bays) s where exists (
    select 1 from st_dumpsegments(s.geom) e where st_length(e.geom) between 8.8 and 9.2
      and st_coveredby(e.geom,st_buffer(surface_lane,0.15))
  )) surface_stalls_opening_to_street_network,
  (select count(*) from st_dump(deck_bays) s where exists (
    select 1 from st_dumpsegments(s.geom) e where st_length(e.geom) between 8.8 and 9.2
      and st_coveredby(e.geom,st_buffer(deck_aisle,0.15))
  )) garage_stalls_opening_to_aisle,
  st_covers(parcel,deck_world) deck_within_parcel,
  st_covers(parcel,ramp_world) ramp_within_parcel,
  round(st_distance(surface_lane,ramp_top)::numeric,1) ramp_top_gap_ft,
  round(st_area(st_intersection(ramp_world,building))::numeric,1) ramp_building_overlap_sf,
  round(st_distance(st_endpoint(ramp_line),deck_aisle)::numeric,1) ramp_lower_aisle_gap_ft,
  st_covers(deck,deck_bays) all_garage_stalls_inside_slab,
  round(st_area(st_intersection(st_unaryunion(deck_bays),deck_aisle))::numeric,1) garage_stall_aisle_overlap_sf,
  round(st_area(st_intersection(green_world,st_union(building,st_union(outside_drives,surface_bays))))::numeric,1) courtyard_conflict_sf,
  round(100.0*(st_area(st_union(outside_drives,surface_bays))/st_area(parcel))::numeric,2) paved_pct,
  round(100.0*(st_area(st_difference(parcel,st_union(building,st_union(outside_drives,surface_bays))))/st_area(parcel))::numeric,2) open_pct,
  round((100*( (plane->>'z0_ft')::float8 + (plane->>'dzdx')::float8*(st_x(ramp_top)-(plane->>'x0')::float8)
          + (plane->>'dzdy')::float8*(st_y(ramp_top)-(plane->>'y0')::float8) - deck_z)
          /st_length(ramp_line))::numeric,2) modeled_ramp_grade_pct,
  round((min_terrain_z-deck_z)::numeric,1) min_existing_ground_above_deck_floor_ft,
  fn_plan_takeoff(graded)->'stalls' reported_takeoff_stalls,
  fn_mf_floor_fit_program(553450,graded)->'homes' schematic_home_fit,
  fn_mf_design_checks(553450,graded)->'fails' unresolved_design_checks
from grade;
