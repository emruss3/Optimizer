# Apartments: draw buildings big enough for market-size homes (release mf_drafter_size_floor_2026-12-10)

Owner, 2026-12-09, on 468 Ponder Pl (659461, RM40, 3.36 ac, 134 homes by right): "Why can't we get a full 134 units here?"

## What bound it
1. Parking: the drafter fit about 160 stalls at 1.5 per home. The parking thread's redraw and the UZO parking code
   (built, owner deciding when to switch on) address that.
2. Building area: the drafter sized buildings for homes of about 761-795 gross sf (the brief's 750 sf floor). The
   market unit program then sized homes from rent comps (about 920 gross sf for the most-homes mix), so the same floor
   area held fewer homes: 122 drawn -> 101 shown, or 134 -> 116 with the UZO parking code.

## What changed (live)
`fn_generate_mf_frontage_plan` raises its minimum home size to `size_floor_share` (0.9) x the market gross home size
(`fn_mf_market_home_size`) when `training.ai_config mf_unit_program.size_floor_share` is set. The buildings are drawn
for homes the market mix carries, as far as the site allows. Session override: `mf.size_floor = off`.

## Measured (fresh app plans, live parking rules)
- 20 cohort parcels (shards 0-1 of the eg5_1209 set, `training.mf_bldg_scale_run` sf0_1210 vs sf1_1210): only 659461
  changed. Total homes 1,433 -> 1,449. No new errors or building-code issues.
- 468 Ponder: 101 -> 117 homes, 92.9k -> 106.7k sf, 4 stories with an elevator, profit $2.23M -> $3.70M. Verified as
  anon through PostgREST with the app's context.
- With the UZO parking code on (rolled-back test): 116 -> 127 homes, profit $3.5M -> $4.9M, yield 5.3%.

## Still short of 134
At 4 stories the drafter's bar-and-parking layout reaches about 116k sf, with 20% coverage and 74% of the impervious
allowance used. The rest is the drafter's geometry (bar lengths along the frontage), not zoning.
