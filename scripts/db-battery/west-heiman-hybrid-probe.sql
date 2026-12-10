-- Hybrid basement study with a turning apron and open lower turnaround.
-- All geometry is a non-persisting hypothesis.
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
    st_makeenvelope(-101,-21,34,316,2274) deck,
    st_makeenvelope(6,132,30,306,2274) ramp,
    st_makeenvelope(26,-152,151,-92,2274) green,
    st_makeenvelope(-78,291,34,339,2274) turnout,
    412.75::float8 deck_z,
    st_makeline(st_setsrid(st_makepoint(18,132),2274),st_setsrid(st_makepoint(18,306),2274)) ramp_line
  from input
), cfg as materialized (
  select set_config('mf.parking_budget_ms','3200',true),
    set_config('mf.phase_steps','12',true),
    set_config('mf.parking_angle','frontage',true)
), plan as materialized (
  select *, jsonb_build_object(
    'typology','multifamily','context_id',ctx,
    'metrics',jsonb_build_object('units',94,'gsf',round(st_area(building)::numeric)*5,'stories',5,'stalls_required',ceil(94*fn_parking_ratio_for_unit_gsf('multifamily',round(st_area(building)::numeric)*5/94))),
    'drives',jsonb_build_array(jsonb_build_object('geom_2274',st_asgeojson(spine)::jsonb)),
    'buildings',jsonb_build_array(jsonb_build_object('geom_2274',st_asgeojson(building)::jsonb,'stories',5,'residential_levels',5,'units',94))
  ) raw_plan from shape cross join cfg where st_covers(envelope,building)
), packed as materialized (
  select *, fn_mf_parking_field_v7(553450,raw_plan,ctx,85) packing from plan
), steering as materialized (
 select st_buffer(st_unaryunion(st_collect(st_translate(st_rotate(st_makeenvelope(-3.5,-3.5,15,3.5,2274),a+pi()/2),
  1.5+16.5*cos(a),148.5+16.5*sin(a)))),2) apron
 from generate_series(0,90) i,lateral (select radians(270.0+i) a) t
), paths as materialized (
  select *, st_setsrid(st_geomfromtext(packing->>'net'),2274) original_lane,
    st_setsrid(st_geomfromtext(packing->>'cells'),2274) original_stalls,
    st_translate(st_rotate(st_union(ramp,st_difference(turnout,deck)),theta),ox,oy) ramp_world,
    st_translate(st_rotate(apron,theta),ox,oy) entry_apron,
    st_translate(st_rotate(deck,theta),ox,oy) deck_world,
    st_translate(st_rotate(green,theta),ox,oy) green_world,
    st_translate(st_rotate(st_startpoint(ramp_line),theta),ox,oy) ramp_top
  from packed cross join steering where not (packing ? 'error')
), street_net as materialized (
  -- Cut the open ramp out of the surface network. Keep only the component
  -- touching the mapped street, not any detached parking touched by the cut.
  select p.*, n.geom surface_lane
  from paths p cross join lateral (
    select d.geom from st_dump(st_collectionextract(st_difference(st_union(original_lane,entry_apron),ramp_world),3)) d
    where st_dwithin(d.geom,st_setsrid(st_geomfromgeojson(
      fn_parcel_frontage(553450)->'streets_geom_2274'),2274),1)
    order by st_area(d.geom) desc limit 1
  ) n
), surface as materialized (
  select *, (select st_collect(d.geom) from st_dump(original_stalls) d
    where st_area(st_intersection(d.geom,st_union(ramp_world,entry_apron))) < 0.01 and st_dwithin(d.geom,surface_lane,0.25)) surface_bays
  from street_net
), garage as materialized (
  -- Compare explicit 9x18 rectangles adjacent to flat aisles, with four banks,
  -- a closed aisle loop and reserved elevator/stair footprints. No area/ratio
  -- derived parking claim. A later vehicle-turn and accessibility check is required.
  select s.*, b.stall deck_bays,
    reservations.areas no_park,
    st_union(st_makeenvelope(-80,-19,-56,316,2274),st_union(
      st_makeenvelope(-18,-19,6,316,2274),st_union(st_makeenvelope(-80,-19,6,6,2274),
      st_union(st_makeenvelope(-80,291,30,316,2274),turnout)))) deck_aisle
  from surface s cross join lateral (
    select st_union(st_makeenvelope(-36,81,-24,99,2274),st_union(
      st_makeenvelope(-95,282,-82,294,2274),st_makeenvelope(8,79,23,91,2274))) areas
  ) reservations cross join lateral (
    select st_collect(q.stall) stall from (
      select st_makeenvelope(x.lo, y, x.hi, y+9,2274) stall
      from (values (-98,-80),(-56,-38),(-36,-18),(6,24)) x(lo,hi)
      cross join generate_series(6,282,9) y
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
), motion(x,y,start_deg,end_deg,path_name,is_upper) as (
  values (1.5,148.5,270.0,360.0,'upper_turn',true),
  (1.5,306.0,0.0,90.0,'lower_landing',false),
  (-51.5,306.0,90.0,180.0,'apron_to_west_aisle',false),
  (-51.5,287.0,90.0,180.0,'northwest',false),
  (-22.5,287.0,0.0,90.0,'northeast',false),
  (-51.5,10.0,180.0,270.0,'southwest',false),
  (-22.5,10.0,270.0,360.0,'southeast',false)
), sweeps as materialized (
  -- A sampled passenger vehicle, not a certified design vehicle. Use the
  -- 18.5 x 7 ft body and an assumed 16.5 ft rear-axle radius consistently.
  select m.path_name,is_upper,
    st_translate(st_rotate(st_makeenvelope(-3.5,-3.5,15,3.5,2274),a+pi()/2),
      x+16.5*cos(a),y+16.5*sin(a)) vehicle
  from motion m cross join generate_series(0,90) i,
  lateral (select radians(start_deg+i*(end_deg-start_deg)/90) a) phi
), banks as materialized (
  select grade.*,
    (select st_union(st_rotate(st_translate(s.geom,-ox,-oy),-theta))
      from st_dump(surface_bays) s cross join lateral (select st_rotate(st_translate(st_centroid(s.geom),-ox,-oy),-theta) c) p
      where st_y(c) between 117 and 122 and st_x(c) between -50 and -10) surface_reserve,
    array[st_makeenvelope(-36,51,-18,78,2274),st_makeenvelope(-36,105,-18,132,2274)] garage_reserves
  from grade
), pairs as materialized (
  select b.*, st_xmin(surface_reserve) x,st_ymin(surface_reserve) y from banks b
), study as materialized (
  select p.*, st_collect(array[st_makeenvelope(x,y,x+8,y+18,2274),st_makeenvelope(x+16,y,x+24,y+18,2274),
      st_makeenvelope(x+27,y,x+35,y+18,2274)]) new_surface_spaces,
    st_collect(array[st_makeenvelope(x+8,y,x+16,y+18,2274),st_makeenvelope(x+35,y,x+40,y+18,2274)]) new_surface_access_aisles,
    st_collect(array[
      st_makeenvelope(-36,51,-18,59,2274),st_makeenvelope(-36,67,-18,75,2274),
      st_makeenvelope(-36,105,-18,113,2274),st_makeenvelope(-36,118,-18,126,2274)
    ]) new_garage_spaces,
    st_collect(array[st_makeenvelope(-36,59,-18,67,2274),st_makeenvelope(-36,113,-18,118,2274)]) new_garage_access_aisles
  from pairs p
) , converted as materialized (
select *,
  st_collect(
    (select st_collect(s.geom) from st_dump(surface_bays) s where st_area(st_intersection(
      s.geom,st_translate(st_rotate(surface_reserve,theta),ox,oy)))<1),
    st_translate(st_rotate(new_surface_spaces,theta),ox,oy)
  ) converted_surface,
  st_collect(
    (select st_collect(d.geom) from st_dump(deck_bays) d where not exists(
      select 1 from unnest(garage_reserves) r where st_area(st_intersection(d.geom,r))>1)),
    new_garage_spaces
  ) converted_garage,
  st_translate(st_rotate(new_surface_access_aisles,theta),ox,oy) surface_access_aisles
from study
), tally as materialized (
select *,
  st_numgeometries(st_collectionextract(converted_surface,3)) converted_surface_n,
  st_numgeometries(st_collectionextract(converted_garage,3)) converted_garage_n
from converted
), tested as materialized (
select *, graded || jsonb_build_object('metrics',graded->'metrics'||jsonb_build_object('stalls',converted_surface_n+converted_garage_n),
  'parking',graded->'parking'||jsonb_build_object('stalls',converted_surface_n+converted_garage_n,
    'bays',jsonb_build_array(jsonb_build_object('stalls',converted_surface_n,
      'geom_2274',st_asgeojson(st_collectionextract(converted_surface,3))::jsonb)))
) scheme from tally
)
select converted_surface_n,converted_garage_n,converted_surface_n+converted_garage_n counted_supply,
  (scheme#>>'{metrics,stalls_required}')::int ratio_basis_stall_target,round(st_area(deck_world)::numeric) lower_slab_sf,
  st_numgeometries(new_surface_spaces) planned_accessible_surface,
  st_numgeometries(new_garage_spaces) planned_accessible_garage,
  round(st_area(st_intersection(surface_access_aisles,st_unaryunion(converted_surface)))::numeric,2) access_surface_stall_overlap_sf,
  round(st_area(st_intersection(new_garage_access_aisles,st_unaryunion(converted_garage)))::numeric,2) access_structure_stall_overlap_sf,
  round(100*(st_area(st_union(outside_drives,st_union(st_unaryunion(converted_surface),surface_access_aisles)))/st_area(parcel))::numeric,2) exterior_paving_pct,
  round(st_area(st_intersection(st_unaryunion(converted_garage),deck_aisle))::numeric,2) converted_deck_overlap_sf,
  (select jsonb_object_agg(path_name,overshoot) from (
    select path_name,round(max(st_area(st_difference(case when is_upper then
      st_translate(st_rotate(vehicle,theta),ox,oy) else vehicle end,
      case when is_upper then outside_drives else st_union(ramp,deck_aisle) end)))::numeric,3) overshoot
    from sweeps group by path_name
  ) v) vehicle_area_outside_lane_sf,
  (select jsonb_object_agg(path_name,overlap) from (
    select path_name,round(max(st_area(st_intersection(case when is_upper then
      st_translate(st_rotate(vehicle,theta),ox,oy) else vehicle end,
      case when is_upper then st_union(st_unaryunion(converted_surface),surface_access_aisles)
        else st_union(no_park,st_union(st_unaryunion(converted_garage),new_garage_access_aisles)) end)))::numeric,3) overlap
    from sweeps group by path_name
  ) v) vehicle_stall_core_or_access_overlap_sf,
  fn_mf_design_checks(553450,scheme)->'fails' design_screen_failures
from tested
