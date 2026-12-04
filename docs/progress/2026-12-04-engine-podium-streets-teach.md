# 2026-12-04 — Apartment podium/balance (live), street-network audit, grid streets, engine-taught model

Snapshot of changed functions: `supabase/engine_snapshots/g65_mf_podium_balance_sf_streets_2026-12-04.sql`.
The live Supabase database (`okxrvetbzpoazrybhcqj`) is the source of truth; this file is reference.

## Corrections first
- Schrader Ln (553958, 53 lots): oversized lots are not the main cause of the yield gap. The street layout is. The loop grammar uses 21.2% of the site for right-of-way, and about 1.0 ac is left in unassigned pieces.
- The engine-taught models had fewer design-check fails (3.18 / 2.91 against 4.00 for the control). Head to head they still win no sites against the default engine (about 90 homes against about 200). None was promoted.
- Window-fit cap in `fn_mf_unit_program_feedback` is built but **off**. Turning it on needs a config change that is still pending.

## Live: apartment podium outside the UZO + balance tie-break (release 78)
- `fn_generate_mf_site_plan_v2` now allows a podium outside the UZO when `mf_ai_default.podium_outside_uzo` is set and the podium's stalls meet the code requirement (Table 17.20.030). Podium and surface options are compared **after** market unit sizing.
- The site-balance swap only replaces a plan when it keeps the units (`mf_site_balance.tiebreak_only`).
- Measured against the previous engine on the same parcels, with the same tries (`training.mf_switch_test`): **+601 homes (+6.4%)**, design-check fails 1.85 → 1.68 per plan, 4 sites better, none worse.
- 410 Dominican Dr (659499): 44 → 113 homes, verified as anon.
- `fn_mf_unit_program_cfg` granted to anon (the anon podium path needed it).
- Release `mf_podium_outside_uzo_and_balance_tiebreak_20261204` recorded; drift is empty.

## Subdivision street network audit (not live)
- `training.fn_sf_street_network_metrics` scores intersection angles (min 75°), short interior segments (<125 ft) and the number of street directions. Parameters are in `training.sf_network_params`.
- 110-parcel cohort (tag net1_1204): 39 parcels have plans with streets, and only 4 are clean.
- Large-parcel cohort (`training.sf_large_cohort`, 25 parcels of 15–45 ac, tag netL_1204): 9 have streets, and 8 of those break the rules.
- Picking another existing pattern (`fn_sf_netpick_batch`, np1): of 14 parcels with geometry breaks, only 4 can be fixed that way, and those lose lots (124 against 138). The other 10 can't be fixed. So the existing grammars are the limit.
- Known bug: `main_two_directions_share` can exceed 1.

## Grid street generator (built, not wired in)
- `public.fn_sf_grid_streets(ogc_fid, lot_depth_ft, opt)`: streets are aligned to the site's dominant boundary angle. Long streets are spaced at two lot depths plus the ROW width. Cross streets come every `grid_block_len_ft`. The output feeds `fn_sf_v1_plan` through `streets_wkt`.
- Schrader 553958: 47 lots, ROW 8.8%, no geometry breaks. The yield is still short because 1.97 ac sits in oversized edge lots.
- 1025 28th Ave N (667753), with block length 500 and keep_all: 117 lots against 114, ROW 19.4%, no acute intersections (the current plan has 5, with a minimum of 34°).
- Two arms threw a GEOS TopologyException inside `fn_sf_v1_plan_core` with supplied streets. This is an engine bug.

## Engine-taught training round 1
- 287 Davidson MF-zoned parcels (`training.mf_teach_parcel`), with plans from the default engine and from the model. Clean engine plans were exported as training lines (`mf_teach_line`, 201 lines; export v7, 1,196 lines).
- Diagnosis: only 4% of the model's building placements are valid. The model does not see the buildable envelope. That input is the next model change; it needs the owner's go-ahead because changes to `ml/**` auto-deploy Modal.

## Data
- Product taxonomy: 4 main classes with subtypes (`training.product_class_params`, `building_form_map`), written to `site_precedents.metadata.product_v1` for 299 SP plans. 22 MF plans have ground-floor retail.
- Street-frontage edge labels for SP sites (v5 export, `training.mfgen_v5_params`).

## Next
1. Grid streets: connect disconnected long streets, fix the supplied-street GEOS error, search block length and orientation per parcel, re-cut wedge lots, and absorb unassigned pieces.
2. Add it as a candidate in `fn_sf_v1_plan` behind a switch. Measure on the 110 and large cohorts (no lost lots or passes), then go live.
3. Pending decisions: enabling window-fit; the model envelope input; the two-family option on R lots ≥120% of the minimum (subject to Metro Codes eligibility).
