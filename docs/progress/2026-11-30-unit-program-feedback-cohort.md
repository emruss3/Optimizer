# Joint optimization, step 1: the unit program fed back into the plan. Cohort before and after (2026-11-30)

## Released (owner, 2026-11-30)

The owner's answers:
1. "Go ahead and fix it": use the market mix now, and size the building to fit.
2. "You don't want to build 5k SF homes when the neighborhood is all 2.5k SF. So we need sales context to know what the size should be."
3. "No one builds single family homes that are 925 SF. That's not market. Make sure you differentiate single family sizes and multifamily."

What is live:

- **Apartments: homes sized to the rent comps.** `fn_mf_market_home_size` gives the unit-weighted net size of the rent comps around the parcel, over the product's efficiency. Examples: 786 net / 925 gross at Meharry (8 comps within 3 miles); 768 / 904 on suburban parcels (whole-market comps, flagged).
  - Where the legal unit cap binds, the frontage drafter targets the capped homes at that size. It no longer fills the envelope at 1,550 GSF per home.
  - The size never goes below the brief's band or its location floor.
  - The drafter flags `homes_sized_to_market_v1` and records `home_size` with its basis.
  - Session setting `mf.size_to_program = off` restores the old behaviour, for comparison.
- **Apartments: the market mix on every plan.** `fn_generate_mf_site_plan_v2_app` applies `fn_mf_unit_program_feedback`.
  - The plan carries the market's units and mix, with the generator's own count kept as `units_engine`.
  - Each building carries its share of the homes and the mix, interleaved by type so the totals stay exact.
  - The app draws each building's mix at the comps' sizes and rents (`marketMixForBar`).
- **For-sale homes: sized from homes, never from apartments.** `fn_res_market_home_size` gives the median finished area of homes built recently near the parcel, by product, from the public assessor building records. Detached means single-family on its own lot or acreage. Attached means horizontal regimes and townhouse condominiums, not stacked flats. The radius widens from 1 to 5 miles until there are 15 homes.
  - `fn_plan_proforma` uses it when a plan states no home size, flagged `home_size_from_local_homes`. Before, it used a fixed assumption.
  - The two readers share nothing: apartments read rent comps, houses read built homes.

| Parcel | Detached single-family (median, middle half) | Apartment home (gross) |
|---|---|---|
| 293105 | 2,236 SF (2,037–2,458), 57 homes within 1 mile | 904 SF |
| 488278 Meharry | 2,191 SF (1,597–2,561), 128 homes within 1 mile | 925 SF |
| 661807 The Lanes | 2,186 SF (1,788–2,524), 143 homes within 1 mile | 988 SF |
| 680364 (suburban) | 2,764 SF (1,887–3,478), 95 homes within 5 miles | 904 SF |

### The drawn cohort, envelope-filled (run `up2`) against market-sized (run `up3`), 36 plans

| | Envelope-filled, as drawn | Market-sized, as drawn |
|---|---|---|
| Homes drawn | 2,861 | 2,886 |
| Homes after the market program | | 2,844 |
| Building area | 3,892,222 GSF | 2,842,212 GSF |
| Parking stalls | 4,609 | 4,064 |
| Total cost | $946.4M | $724.2M |
| Profit (5-year hold) | $142.3M | $398.5M |
| Median yield on cost | 4.86% | 8.26% |
| Plans at or above 6% | 7 | 23 |

**Still to do.** Six plans still fill the envelope: 314022, 479422, 670072, 672424, 673974 and 679195. All six are drawn by the older `seed_v2` engine, which wins where the frontage drafter draws no plan. It still sizes homes from `public.unit_spec`.

The house and townhome generators place catalogue designs. Their drawn floor areas are not yet checked against `fn_res_market_home_size`, though the proforma now prices the local size.

The absolute levels still rest on:
- urban-core rent comps for suburban parcels;
- one hard-cost basis;
- assessed land values.

The rest of this note is the comparison shown to the owner before the release.

Platform financials handoff, "do next" item 1: feed the unit program back into the generator, behind an option. Run the cohort before and after, and do not release without the owner seeing the comparison. **This is that comparison. The option is off.**

## What was built (live, off)

- `training.ai_config` key `mf_unit_program`, `enabled: false`. Read by `public.fn_mf_unit_program_cfg()`.
- `public.fn_mf_unit_program_feedback(ogc_fid, plan, force)`:
  - when the option is on, it applies the market program to the plan: count and mix sized from rent comps (`cost.fn_mf_comp_program` through `fn_mf_unit_mix`), capped by the legal unit cap, parking and the share caps;
  - it records the generator's count beside the new one and flags the plan `unit_program_from_market_v1`.
  - It is not wired into `fn_generate_mf_site_plan_v2_app` yet. That wiring is the release step and waits for the owner.
- `training.mf_unit_program_trial` with runner `training.fn_mf_unit_program_trial(run, fid, set)`. For each parcel, the default apartment plan (`fn_generate_mf_site_plan_v2`, not saved) is priced three ways, each on a 5-year hold:
  1. **Generator's program.** The plan as drawn, with the generator's count and default program (`unit_mix_from_generator: false`).
  2. **Market program, same building.** What the option does today.
  3. **Right-sized building.** The same plan with its building area set to what the market program's homes need: homes × market average net SF ÷ the engine's efficiency (`cost.assumption` efficiency, 0.85, a proxy). The generator does not draw this building yet. This column estimates what the geometry tier of the feedback would be worth.

## Correction found on the way (live)

`fn_plan_takeoff` decided a plan was a podium if the word "wrap" appeared anywhere in its pattern record. The pattern record lists exemplar projects, and one of them is named "Texas wrap over a 2-level garage". So 4-story, surface-parked garden plans were priced at the podium hard cost ($277/GSF instead of $175).

The test now reads only the pattern's own name. On parcel 679218, total cost goes from $116.9M to $74.3M. Every stored plan priced through the full plan record was affected. The app's panel sends metrics only, so it was not.

## Cohort

- 49 parcels:
  - the 40 of `training.mf_garden_cohort`;
  - the 8 apartment-capable parcels of the engine cohort (`scripts/engine-cohort/cohort.json`, product "any");
  - Meharry (488278).
- Plans were drawn on 36. Thirteen get no apartment plan from the drafter (the same 14-of-40 pattern as the garden cohort run).
- Run `up2`, after the correction above.

| Across the 36 plans | Generator's program | Market program, same building | Right-sized building (estimate) |
|---|---|---|---|
| Homes | 2,861 | 2,846 | 2,851 |
| Building area | 3,892,222 GSF | 3,892,222 GSF | 2,633,553 GSF |
| Total cost | $946.4M | $945.9M | $680.3M |
| Profit (5-year hold, base case) | $142.3M | $173.0M | $483.7M |
| Median yield on cost | 4.86% | 5.26% | 8.56% |
| Plans at or above 6% yield on cost | 7 | 7 | 27 |
| Median 5-year IRR | 2.2% | | 30.0% |

Unit counts under the market program:
- 8 up;
- 23 the same;
- 5 down.

What binds the count:
- the legal unit cap on 30 plans;
- building area on 5;
- parking on 1.

## What it means

1. **The market program alone is a small, honest change.** Where the count is fixed by the legal cap, re-mixing to the market raises yield on cost by about 0.2 points. Where the generator packs homes smaller than market units, the count and the yield go down:
   - 680364: 172 → 148 homes, 11.76% → 9.95%;
   - the two podium plans: 6.5% → 5.5%.

   That drop is a correction. The "before" priced undersized homes at full-size rents.
2. **The building, not the mix, is the lever.** On the 30 plans bound by the legal cap, the generator fills the envelope at 1,550 GSF per home, the top of its fixed size band. That means more building than the allowed homes need at market sizes (about 950 GSF each). Sizing the building for the program cuts cost by about a third at the same home count. Median yield on cost rises from 5.3% to 8.6%.

   This is the geometry tier of the handoff's item 1: bar depth, unit count and parking sized for the program. It is not built. It changes what the planner draws (shorter bars or fewer stories for the same homes), and it reverses the generator's current objective of filling the envelope. **Owner decision needed:** on a parcel where the legal cap binds, should the plan fill the envelope with larger homes, or draw only the building the market-sized homes need?
3. **Do not trust the absolute figures yet.**
   - Every garden parcel is priced on whole-market rent comps, the nearest 14 miles away, all urban-core mid-rises. Suburban rents are probably lower.
   - Hard cost is one $175/GSF basis.
   - Land is assessed value.
   - The permanent spread is a chosen number.

   The direction of each column holds. The levels wait on the suburban rent rolls (deal folders) and a cost basis by product and location.

## Per parcel (sorted by right-sized yield on cost)

| Parcel | Product | GSF drawn | GSF right-sized | Homes (generator → market) | Binding | Yield, generator | Yield, market | Yield, right-sized |
|---|---|---|---|---|---|---|---|---|
| 680364 | mf_garden | 129,688 | 129,544 | 172 → 148 | building area | 11.76% | 9.95% | 9.91% |
| 314022 | mf_garden | 293,092 | 171,722 | 166 → 182 | legal unit cap | 4.82% | 5.54% | 9.90% |
| 678983 | mf_garden | 96,024 | 94,353 | 100 | legal unit cap | 9.18% | 9.66% | 9.82% |
| 670072 | mf_garden | 137,670 | 73,595 | 78 | legal unit cap | 4.58% | 4.89% | 9.71% |
| 663919 | mf_garden | 119,351 | 72,652 | 77 | legal unit cap | 5.27% | 5.63% | 9.60% |
| 678277 | mf_garden | 168,949 | 102,845 | 109 | legal unit cap | 5.33% | 5.62% | 9.54% |
| 681249 | mf_garden | 282,100 | 185,875 | 182 → 197 | legal unit cap | 5.32% | 6.14% | 9.50% |
| 479422 | mf_garden | 96,711 | 68,191 | 54 → 73 | legal unit cap | 4.34% | 6.49% | 9.47% |
| 679218 | mf_garden | 337,900 | 208,151 | 218 → 228 | legal unit cap | 5.08% | 5.56% | 9.39% |
| 681168 | mf_garden | 78,208 | 57,555 | 61 | legal unit cap | 6.43% | 6.74% | 9.37% |
| 646287 | mf_garden | 179,800 | 109,449 | 116 | legal unit cap | 5.22% | 5.46% | 9.15% |
| 309819 | mf_garden | 86,799 | 52,838 | 56 | legal unit cap | 5.05% | 5.34% | 9.09% |
| 669552 | mf_garden | 74,400 | 45,289 | 48 | legal unit cap | 5.00% | 5.27% | 9.07% |
| 667399 | mf_garden | 80,600 | 49,064 | 52 | legal unit cap | 4.94% | 5.27% | 8.90% |
| 679910 | mf_garden | 142,600 | 86,805 | 92 | legal unit cap | 5.04% | 5.33% | 8.79% |
| 680929 | mf_garden | 167,400 | 101,901 | 108 | legal unit cap | 5.01% | 5.25% | 8.64% |
| 672424 | mf_garden | 56,229 | 34,911 | 31 → 37 | legal unit cap | 3.92% | 5.13% | 8.58% |
| 674015 | mf_garden | 55,800 | 33,967 | 36 | legal unit cap | 4.64% | 4.98% | 8.58% |
| 701867 | mf_garden | 136,400 | 83,031 | 88 | legal unit cap | 4.90% | 5.22% | 8.53% |
| 679195 | mf_garden | 68,022 | 41,515 | 38 → 44 | legal unit cap | 3.84% | 5.06% | 8.50% |
| 679911 | mf_garden | 36,450 | 36,424 | 48 → 40 | building area | 10.48% | 8.52% | 8.42% |
| 628101 | mf_garden | 48,050 | 29,249 | 31 | legal unit cap | 4.53% | 4.98% | 8.34% |
| 659812 | mf_garden | 79,050 | 48,120 | 51 | legal unit cap | 4.75% | 5.02% | 8.33% |
| 674922 | mf_garden | 69,750 | 42,459 | 45 | legal unit cap | 4.64% | 5.00% | 8.32% |
| 669837 | mf_garden | 31,794 | 31,776 | 42 → 37 | building area | 10.17% | 8.25% | 8.20% |
| 673509 | mf_garden | 65,100 | 39,628 | 42 | legal unit cap | 4.57% | 4.90% | 8.18% |
| 488278 | mf_garden | 54,250 | 33,724 | 35 | legal unit cap | 4.18% | 4.37% | 6.86% |
| 679632 | mf_garden | 26,350 | 16,040 | 17 | legal unit cap | 3.37% | 3.55% | 5.96% |
| 674370 | mf_garden | 29,450 | 17,927 | 19 | legal unit cap | 3.51% | 3.50% | 5.88% |
| 673974 | mf_garden | 24,801 | 15,096 | 14 → 16 | legal unit cap | 2.35% | 3.29% | 5.72% |
| 669271 | mf_podium | 131,196 | 131,172 | 174 → 154 | building area | 6.58% | 5.49% | 5.49% |
| 665868 | mf_podium | 198,828 | 198,692 | 263 → 227 | building area | 6.52% | 5.43% | 5.44% |
| 663910 | mf_garden | 19,560 | 13,553 | 11 → 15 | parking | 1.71% | 3.44% | 5.16% |
| 323999 | mf_garden | 257,300 | 156,626 | 166 | legal unit cap | 2.99% | 3.15% | 4.29% |
| 678903 | mf_garden | 18,600 | 11,322 | 12 | legal unit cap | 2.23% | 2.15% | 3.77% |
| 664926 | mf_garden | 13,950 | 8,492 | 9 | legal unit cap | 0.90% | 1.33% | 2.45% |

No apartment plan drawn: 320129, 659464, 660601, 668121, 668869, 670783, 672954, 673327, 674193, 677976, 680185, 680870, 680915.

## Reproduce

```sql
select * from training.fn_engine_drift();                       -- 0 before and after every edit
select training.fn_mf_unit_program_trial('check', 488278, 'meharry');
select * from training.mf_unit_program_trial where run = 'up2' order by yoc_rightsized desc;
```

## Next

1. Owner: release the market program onto the drawn plan (option on, wired into `fn_generate_mf_site_plan_v2_app`), or hold it for the geometry tier.
2. Owner: on legal-cap parcels, fill the envelope with larger homes, or draw the building the market homes need?
3. The geometry tier in the drafters: unit size from the program, bar depth and building length from it, parking from the program's ratio. Then rerun this table with the drawn buildings in place of the estimate.
4. `fn_plan_optimize`: ask the generators for alternatives (stories, parking strategy, typology), score each with `fn_plan_financials`, and return the frontier of most homes against best yield on cost.
