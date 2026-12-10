# Podium plans on blocks with streets on several sides (release mf_podium_cut_search_and_c_shape_2026-12-09)

Owner, 2026-12-09, on 912 21st Ave N (fid 552366, MUG, 1.37 ac, Urban Zoning Overlay): "You can build way more than this
on a 1+ acre MUG site." The app showed 44 homes in one 6-story building on surface parking.

## What was wrong
- `fn_generate_podium_site_plan` cuts the podium to the 60% building coverage by searching for a distance from the
  streets. The search ran out to 2,000 ft. This parcel has streets on four sides, and a mitred buffer of those streets
  folds over itself at large distances, so its area drops (19.9k sf at 1,000 ft against 40k at 250 ft). The search then
  settled on a 10,044 sf sliver: 46 homes. The surface plan won the pick with 44.
- With the search fixed, the "one bar along the street" fallback (12-01, plate too narrow for a courtyard) took the band
  along every street. On a plate between streets on opposite sides those bands met in one 94 ft deep slab, too deep for
  units with windows.

## What changed (live)
- The search stops at the envelope's farthest point from the streets (`st_maxdistance(env, sts) + 1`).
- When the all-streets band is more than 1.25 x the bar depth thick, the bar goes on the one street run whose band holds
  the most floor, plus legs on the streets square to it when the court they close stays at least `court_min_ft` wide
  (flags `podium_bar_on_one_street_plate_between_streets`, `podium_c_shape_on_side_streets`).

## Measured
- 912 21st Ave N: podium 46 -> 132 homes (144,424 GSF, FAR 2.4, bars 67-78 ft deep). The app plan with the app's
  context, as anon through PostgREST: 146 homes after market sizing, podium picked, 0 failed design checks (was 44, 2).
- 45 podium test parcels (the 12-04 switch cohort plus earlier named podium parcels), podium drafter alone:
  homes 12,742 -> 12,832, no errors, mean time 1.7 s -> 0.3 s. Changed: 552366 +86, 487850 +31, 659464 +1,
  482363 -3, 668869 -5, 659499 (410 Dominican Dr) 110 -> 90. 659499's old residential was a 94 ft deep slab; the new
  plan is a 67 ft bar.

## Note for testing
The app passes a compiled context id. `fn_generate_mf_site_plan_v2` called with no context (as the 12-09 building
program cohort did) never reaches the podium pick, because the seed engine returns `context_id` null.
