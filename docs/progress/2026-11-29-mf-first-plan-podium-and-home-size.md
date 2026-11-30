# Apartments: podium in the first plan, home size by location (g60 to g63b, 2026-11-29)

Database migrations: `g60_mf_home_size_by_location_not_enabled`, `g61_home_size_census_mix_not_enabled`, `g62_mf_frontage_drafter_uzo`, `g62b_mf_frontage_uzo_uncap_off`, `g63_mf_first_paint_podium`, `g63b_podium_definer_for_anonymous`. The database is the source of truth for the functions.

## Corrections

- **g62 was wrong and is switched off.** It let surface-parked plans in the Urban Zoning Overlay carry homes without stalls (legal there). The test drew plans nobody would build: parcel 558613, 307 homes on 126 surface stalls; 408219, 97 homes on 4. Setting `mf_frontage_drafter.uzo_uncap_surface_homes` is false; the drafter behaves as before g62.
- **g63 did nothing for anonymous visitors until g63b.** The podium drafter read a settings table they cannot read. Same fault as g58. Every engine change is now checked through the public API with the app's key before it is called live.

## Live: podium competes for the first plan (g63)

`fn_generate_mf_site_plan_v2` now runs engine, then frontage drafter, then, on Urban Zoning Overlay parcels whose brief calls for structured parking, the podium drafter. The pick rule is the one approved on 2026-11-27 for the background pick: within `mf_ai_default.units_within` of most homes, then fewest failed checks, ties to the plan already chosen. No model is involved. Before this the podium appeared only after the background design-model run.

68 test parcels (33 used while building the drafter, 35 fresh), before = g59c:

| | Old engine | Before | Now |
|---|---|---|---|
| Homes shown | 3,024 | 3,218 | 3,967 |
| Floor area (sf) | 4,603,981 | 4,458,317 | 5,041,138 |
| Stalls | 3,441 | 4,383 | 5,068 |
| Failed checks | 170 | 108 | 91 |
| Layout-rule breaks | 42 | 23 | 19 |
| Plans with no failed check | 2 | 22 | 30 |
| Average time | 1.0 s | 1.9 s | 2.1 s (longest 7.1 s) |

First plans by generator now: frontage drafter 27, engine 29, podium 12. On the 12 podium parcels homes went 601 to 1,350 and stalls 850 to 1,535. No parcel lost homes. One parcel (410796) gained a failed check: the podium was the only plan within 2% of the most homes.

## Built, not enabled: average home size by location (g60, g61)

Owner: "Downtown average will be small than the suburbs", "Look at the comp set of new construction", "We want to be able to scale this to other markets".

- g60 fitted a line through six published Nashville neighbourhood averages against distance to downtown. Tested, never enabled, superseded.
- g61 replaces it with a method that needs nothing market-specific beyond four numbers: the parcel's census tract mix of rented apartments by bedrooms (ACS 5-year, B25042 less rented houses from B25032) times the market's average size per bedroom type (`public.market_unit_size`), divided by net efficiency. Tables `census_tract_renter_mix`, `market_county`, `market_unit_size`; loader `fn_load_acs_renter_mix`; result `fn_mf_home_size_floor`.
- **Blocked:** the Census API now needs a key (free). The loader reads it from Supabase Vault, name `census_api_key`. No tract rows are loaded. Parked by the owner on 2026-11-29.
- Limits: the survey cannot isolate new buildings; bedrooms by building type are inferred; one efficiency figure for every market.

## Review rubric

`ml/review/score.py` now has `parking_attached`, `no_pavement_in_front` and `pavement_per_stall`, the same tests as `fn_mf_design_checks`. Checked on parcel 488278: 8% paved in front and 361 sf per stall from both.

## Still open

- 19 layout-rule breaks on the 68 parcels; corner lots (driveway side, no L-shaped building); dead-end aisles over 150 ft flagged, not looped.
- The drafter still sizes homes at the brief's 750 sf floor until the home-size method is loaded and approved.
- `solver-floors` fails on main (not from this work).
