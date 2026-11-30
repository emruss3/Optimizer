# Joint optimization, step 2: compare plan types, and the frontier between homes and return (2026-11-30)

Platform financials handoff, item 1, second half: "Have fn_plan_optimize request alternatives (stories, parking strategy, typology) from the generators instead of only reading stored plans, score each with fn_plan_financials, and return the frontier: most units, best return, and what is given up between them." The deciding measure is yield on cost (owner ruling, 2026-11-30).

## What is live

- **`fn_plan_optimize(ogc_fid, opt)` (`plan_optimize_v2`).** It draws every plan type the parcel allows, fresh, and prices each with `fn_plan_financials` on a 5-year hold, applying the market unit program. The alternatives:
  - garden apartments (frontage drafter) at the allowed stories, and one story fewer;
  - the seed engine;
  - podium (structured parking);
  - wrap;
  - townhomes (`th_v3`);
  - single-family (`sf_v1`).

  Every result is kept in `planner.plan_alternative` under a run id. The answer gives:
  - **the frontier:** the plans no other plan matches or beats on both homes and yield on cost;
  - **the most-homes plan and the best-return plan;**
  - **what each step along the frontier gives up and gains.**
- **Homes for sale.** They earn no stabilized income, so they have no yield on cost. They are listed beside the frontier by margin and profit, with a note saying why, never silently dropped.
- **Thin basis shows.** Each alternative carries what its price or rent rests on. A for-sale price taken from a few resale comps reads "pricing confidence low", next to the number.
- **Options.** `objective` (yield_on_cost, profit, irr, margin_on_cost), `alternatives` (a subset), and `financials` (for example `hold_years`). `source: 'stored'` keeps the old ranking of saved plans (`fn_plan_optimize_stored`).
- **Stories alternative.** The frontage drafter takes a lower stories cap from the session setting `mf.stories_max`. It never goes above the brief, and the target area scales with it.
- **In the app.** The Financials tab has a **Compare plan types** card. It runs the optimizer through `engine-long`, because a run takes about half a minute and the app's database role stops at 20 s. `engine-long` v5 allows `fn_plan_optimize` for signed-in sessions only, as the proforma requires, and checks its options against a fixed list.

## Corrections found on the way (live)

`fn_plan_takeoff` decides what product a plan is priced as.

1. **Podium plans priced as garden.** A plan from the podium drafter has structured parking (`parking.structured`, levels below grade). At 3 stories it was priced as garden apartments, so its garage went unpriced. Structured or below-grade parking, garage levels, or a podium generator now make it a podium product.
2. **Wrap plans priced as garden.** Earlier today's fix (testing only the pattern's own name for "wrap") commented out the generator test by mistake. Wrap-generator plans under 5 stories were briefly priced as garden. This is restored.
3. **Seed-engine plans unpriceable.** The seed engine reports `units_est`, `gfa_sqft` and `floors`, which the takeoff did not read. They are now read as fallbacks.

## Example: parcel 679911 (RM15, 4.1 acres)

7 alternatives tried, 6 priced, about 38 s.

| Plan type | Homes (financed / drawn) | Yield on cost | Total cost | Profit (5 yr) | Margin |
|---|---|---|---|---|---|
| Garden apartments ◆ | 40 / 48 | 8.52% | $8.1M | $6.8M | 84.5% |
| Garden apartments, one story fewer | 33 / 40 | 8.50% | $6.7M | $5.6M | |
| Apartments (seed engine) ◆ | 60 / 60 | 6.14% | $17.9M | $6.0M | 33.2% |
| Podium apartments | 49 / 45 | 4.94% | $16.9M | $1.2M | |
| Wrap apartments | not drawn: the block is too small | | | | |
| Townhomes for sale | 45 | for sale | $25.5M | −$14.3M | −55.9% |
| Single-family for sale | 12 | for sale | $8.9M | −$4.9M | |

◆ marks the frontier.
- **Most homes:** the seed engine's 60 at 6.14%.
- **Best yield on cost:** the garden plan's 40 at 8.52%.
- **The trade-off:** 20 homes for 2.4 points.

Read with care:
- The seed engine's 60 homes are not right-sized: 83,196 GSF, about 1,390 per home. That is the known seed-engine gap, and it understates that plan's return.
- The townhome loss rests on a sale price from 5 resale comps ($111 per SF; only 3 new-home sales nearby), flagged "pricing confidence low". It is a data gap, not a finding about townhomes here.

## Verified

- Live, on 679911, through SQL.
- The app card, from that answer (`ui/PlanFrontierCard.test.tsx`).
- The site-plan, component and map suites pass: 131 files, 1,171 tests.
- Engine drift is 0 before and after every edit.

## Not verified

The browser's own call through `engine-long` to the live project can't be made from this sandbox, because outbound traffic to supabase.co is blocked.

## Next

- **Seed engine sized to the program.** Its area comes from a pre-built seed sketch, so this is the larger change.
- **For-sale prices.** Use new-home sales after 2023. The public building file stops at 2023, so take them from Metro's building permits, as the handoff lists.
- **House and townhome designs.** Check the drawn designs against the local home size.
