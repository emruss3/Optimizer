# Timeouts on 2400 W Heiman St (ogc_fid 550510), 2026-12-01

Browser calls run with a 20 s statement timeout (`anon` / `authenticated`). Two engine calls passed it on this parcel. The Financial impact panel read "No proforma for this plan: canceling statement due to statement timeout", the Overview land figures sat on "Solving…", and the deep search failed on every precedent try.

## 1. Proforma (`fn_plan_financials_app`)
- **Cause.** `fn_res_market_home_size` sizes homes from nearby assessor building records. It joined `cost.public_building` to `public.parcels` on `parcelnumb_no_formatting`, which had no plain index, so each call scanned the 1.1 GB parcels heap. On a cold cache it took the call to 24 s.
- **Fix.** A covering index `parcels_apn_latlon_idx` on `(parcelnumb_no_formatting) include (lat, lon)`. The join now starts from the 12k building records and reads coordinates from the index alone. No function or data change.
- **Measured.**

| Measure | Before | After |
|---|---|---|
| Home size | 1,923 ms | 76 ms |
| `fn_plan_financials_app` (warm) | 2,267 ms | 538 ms |
| Through PostgREST as anon | 24 s (cold) | 0.7 s |

  Results are identical: 98 homes within 1 mile, total uses $22,480,819.

## 2. Deep search (`fn_sf_v1_deep_search`)
- **Cause.** A precedent try draws a built subdivision's street layout through `fn_sf_v1_plan`. Given no pattern, that function applies the default-path judgment and tries the terrace, single, grid, neighborhood, drive and no-new-street fallbacks for up to `default_path_budget_ms` (12 s). On this landlocked strip one precedent try took 20–24 s.
- **Fix.** Precedent tries pass a smaller fallback budget. It comes from the new setting `training.ai_config.deep_search_precedent_path_budget_ms` (3000) and is passed as `params.default_path_budget_ms`.
- **Measured.**
  - Precedent tries on 550510 now take 1.9–4.4 s.
  - The heaviest call (precedent fitting plus the first try) takes 11.3 s through PostgREST as anon, down from 27.7 s and a timeout.
  - The search now completes and finds a code-clean 39-lot plan from the Classic Meadows precedent. Before, the default was 10 lots and every precedent try timed out.
  - Control: 8 past winning precedent tries were re-drawn with the cap. They give the same lots as today's uncapped engine. 7 match the recorded lots. The eighth (71 recorded, 70 now) also gives 70 uncapped today, an engine change since 2026-11-27.
- **Recorded** as release `deep-search-precedent-budget-1`. Engine drift was empty before and after.
