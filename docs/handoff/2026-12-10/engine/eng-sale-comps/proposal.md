# LIVE-3: for-sale homes priced by product and size

Date 2026-12-10. Read-only work on project `okxrvetbzpoazrybhcqj`. Nothing was created, changed or deployed.
Files: `proposal.sql` (the change, not applied), `tests.sql` (read-only calls with the values I got).

## Review, 2026-12-10 (independent, read-only)

Re-measured and confirmed: the three source md5s; all 12 anchors found once each, applied in order (simulated with a
SELECT; the patched md5s are in `tests.sql` B0); the 42 / 0 / 10 / 107 counts by product and radius; 99 detached comps
after 8 shared-deed sales are left out; every price in the section 5 table and the $18,342,243 total; today's
214 / 42 / $22,187,434. The price step is in `fn_plan_proforma`, as stated. The 12-09 migration
(`20261209182954_new_home_sales_12_month_adaptive_window.sql`) is the last change to this path and it did not add a
product filter; there never was one.

Changed in review (details in the `proposal.sql` header):
1. `dense_then_widen` is inserted **false**. The owner's ruling of 2026-12-09 reads "if it's dense, push the timeline
   back another 6 months"; the draft inserted true. Turning it on is the owner's call.
2. The two new `cost` functions are revoked from PUBLIC. The `cost` schema has no default privileges, so they would
   have been executable by every role (not reachable from the browser, since `anon` has no use of the schema, but
   unlike every other `cost.fn_new_home_*` function).
3. `home_mix` with text where a number belongs no longer raises an error in the pro forma; it prices one home size.
4. The price flag keeps today's name. The draft's `price_from_new_home_sales_of_this_product` would have shown as raw
   text in the Financials tab's price source line (`ForSaleFinancials.tsx:67` strips only today's name).
5. The comps list goes back to all products when the product has too few sales, so it still lists the sales the
   fallback price uses, with the reason in `price_fallback`. The draft listed the too-few product sales beside a price
   made from other sales.
6. `tests.sql`: whole-output md5s before and after with the switch off (A7, B0b), the patched function md5s (B0), a
   parcel that takes the fallback (fid 307790), text in `home_mix`, apartments unchanged.

**The headline Bowfield figure is weaker than the draft says. See section 5a.** The comps are correct by product, but
the "down 17%" comes from one cluster of sales 3.5 to 4 mi away. From the nearer detached sales the same home prices
at about today's figure or a little above. Either way the plan loses money at $0 land, so the draft's main point
(cost and home size, not the comps, cause the loss) stands.

Not done by anyone: the patched functions have not been compiled or run. plpgsql is not checked until it runs, so the
first call after applying is the real test; `tests.sql` B0b and B3 are ordered for that.

## Corrections to the brief, first

1. **The correct comps do not rescue 4701 Bowfield Dr, and as proposed they make it worse.** Priced from detached
   sales by house plan, gross sales fall from $22.19M to $18.34M (down 17%) and the loss at $0 land goes from $5.4M
   to about $9.0M (estimate, see section 5). That figure depends on which detached sales are used (section 5a: from
   the nearer ones gross is about $23M and the loss about $4.5M). In both cases the loss is not caused by townhome
   comps. It is caused by the cost side and the size of the homes drawn.
2. **The price step is in `public.fn_plan_proforma`, not `public.fn_plan_financials`.** `fn_plan_financials` reads
   `revenue.gdv` from the pro forma and spreads it over the sales months.
3. **The app does not price homes itself.** It takes `revenue.gross_sales / homes` from the engine as the price per
   home (`ForSaleFinancials.tsx:58`), so an engine change reaches the Financials tab and the workbook without an app
   change. The comps table on screen is a separate call (`fn_new_home_comps`) and does need one.
4. The brief's "$193 per sq ft to build plus about $156,000 a home" and "$159,041 a home" are the audit's figures; I
   did not re-measure cost.

## 1. Where the price comes from today

| Step | Function | What it does |
|---|---|---|
| Search | `cost.fn_new_home_window(lat, lon, set)` | 1 mi and 12 months. Fewer than 10 sales: dense area (130 or more recorded sales of any kind within 1 mi in 12 months) reads back 18 months; less dense area doubles the radius up to 4 mi. Counts **every** new-home sale. |
| Price | `cost.fn_new_home_pricing(lat, lon, window)` | Median price per sq ft of all sales in the search. No product filter, no size filter. |
| Fallback | `public.fn_local_pricing(fid)` | Resale comps in the same zoning subtype within 2,640 ft, when fewer than 10 new-home sales. |
| Revenue | `public.fn_plan_proforma` | `gdv = homes x home_sf x that one price per sq ft`. Product `sfd` and `th` take the same path; the product is not passed to the search. |
| Cash flow | `public.fn_plan_financials` | Spreads `gdv / homes` over the sales months. |
| Comps list | `public.fn_new_home_comps(fid)` | The same search, listed for the screen. |
| Source | `cost.mv_new_home_sale` | 5,565 recorded new-home sales. Carries `structure_type` and `feature_type`, so product is known for every row; it is not used. |

The app sends one blended `home_sf` (`planFinancials.ts:198`), although `housing/pricingTakeoff.ts` already has the
homes by design (`byDesign`: design, heated sq ft, homes).

## 2. What I measured at 4701 Bowfield Dr (fid 682644)

Query: `tests.sql` A3 and A4.

| Search | Detached sales | Attached sales |
|---|---|---|
| 1 mi, 12 months | 0 | 0 |
| 2 mi, 12 months (**the search in use**) | **0** | **42**, 716 to 2,124 sq ft, median $214 per sq ft |
| 3 mi, 12 months | 10, 1,725 to 2,067 sq ft, $248 | 48 |
| 4 mi, 12 months | **107**, 1,440 to 3,417 sq ft, median 2,195 sq ft, $216, median price $453,695, highest $749,000 | 85 |
| 2 mi, 18 or 24 months | 3 | 70 / 98 |

- The engine today: `price_psf 214, n_sales 42, gdv 22,187,434` (measured, `fn_plan_proforma`).
- The ladder stops at 2 mi because 42 sales of any product is enough. All 42 are attached. That is the defect.
- 11 of the 42 are shared-deed prices: six homes at $600,000 on 2026-10-01 and five at $500,000 on 2026-09-18, all
  on Poplar Loop. Four more are 716 to 720 sq ft at $465 to $490 per sq ft (heated area read from the permit).
  Without the shared deeds the attached median is $195 per sq ft, not $214.
- Detached sales within 25% of 3,049 sq ft (2,287 to 3,811 sq ft), 4 mi, 12 months: 39 sales, median **$179 per sq ft**.
- No new detached home larger than 3,417 sq ft was sold within 4 mi in 12 months. The plan draws six at 4,683 sq ft.

**How price moves with size** (`tests.sql` A5; ln price on ln heated sq ft, within zip code, 24 months, shared deeds out):

| Product | Sales | Elasticity | Reading |
|---|---|---|---|
| Detached | 1,447 | 0.749 | 10% more area sells for 7.5% more: price per sq ft falls 2.5% |
| Attached | 1,083 | 0.873 | 10% more area sells for 8.7% more |
| Detached within 4 mi of Bowfield | 174 | 0.349 | Locally, larger homes sell for little more |

Detached, 4 mi, 12 months, by size: 1,517 to 1,962 sq ft $232 per sq ft (40 sales); 2,019 to 2,428 $209 (31);
2,541 to 2,994 $178 (31); 3,008 to 3,417 $169 (3).

## 3. What limits what

1. **Product**: the search counts all products, so the commoner product nearby sets the price of the other.
2. **Size**: one price per sq ft is applied to every size, which overprices large homes and underprices small ones.
3. **One blended home**: the app sends one area, so no plan has its own price.
4. **For Bowfield, cost**: at these prices no home size covers $176 per sq ft vertical, $30,000 a home and about
   $106,000 a lot of site work (audit figures). Break-even at $0 land is about $821,800 a home (cost $772,462 over
   0.94); the highest new detached sale within 4 mi was $749,000. Pricing cannot fix this plan.

## 4. The change

Smallest set that prices each product from its own comps and size band, with a stated fallback and a price per plan:

| # | Object | Change |
|---|---|---|
| 1 | `training.ai_config` key `sale_price_by_product` | New row, **`on: false`**. Holds `band_pct 0.25`, `size_elasticity {sfd 0.75, th 0.87}`, `shared_deed_n 3`, `dense_then_widen false` (the owner's ruling as written), each with its source. |
| 2 | `cost.fn_new_home_product(structure_type, feature_type)` | New. Returns `sfd`, `th` or `other`. Detached is the rule `fn_res_market_home_size` uses (SINGLE FAMILY on a lot or tract). Attached is that function's rule (a home on a 'Condo' parcel) plus permits filed as townhome or duplex, which the building records it reads do not have. |
| 3 | `cost.fn_new_home_price_by_product(lat, lon, product, sizes, set)` | New. Own-product search, then a price for each size asked. |
| 4 | `public.fn_plan_proforma` | 4 anchors. When on and not multifamily: calls #3 with the plan's `home_mix` (or the one `home_sf`), sets `gdv` to the sum of homes x price, returns `revenue.price_by_plan` and `revenue.price_search`. |
| 5 | `public.fn_plan_financials` | 1 anchor. Passes `price_by_plan` and `price_search` through in `revenue` (`fn_plan_financials_app` already returns `revenue` whole). |
| 6 | `public.fn_new_home_comps` | 7 anchors. `p_opt.product` and `p_opt.sizes`: lists the product's comps in the search its price used, with `price_by_size`. Every comp row gains `product`. |

**Rule for one home size**
1. Read sales of the plan's product only. Leave out sales recorded at the same price on the same day on 3 or more
   parcels.
2. Walk the existing ladder counting that product: 1 mi / 12 months; dense area 18 months and stop (as inserted);
   less dense area doubles the radius to 4 mi (1, 2, 4: it never stops at 3). Search inputs are the existing
   `price_res` assumptions; no new numbers.
3. Take the sales within 25% of the plan's heated area. Fewer than 10 in the band: take the 10 nearest in size and
   mark the row `nearest sizes`.
4. Adjust each sale to the plan's area: `price x (plan sq ft / sale sq ft) ^ elasticity`. Take the median.
5. Mark the row when the plan is outside the range of sizes sold (`outside_comp_sizes`) or above the highest sale
   (`above_highest_sale`).

**Fallback, stated in the flags**: fewer than 10 sales of the product at the end of the ladder returns
`too_few_new_home_sales_of_this_product: <count and search>`, and the price is today's: new-home sales of every
product, then resale comps. Example measured in review: 335 Carp Ct (fid 307790), townhomes: 6 attached sales within
4 mi, so the price stays $175 per sq ft from 36 sales of both products. `PlanFrontierCard.tsx:11` already marks any
flag starting `too_few_new_home` as thin pricing, so the alternatives card will show these parcels as thinly priced.

**Why this is the smallest that works**
- No new table and no change to the sales view; product is already on every row.
- The ladder, its radius, window and minimum count are reused.
- One new parameter that is chosen rather than measured (`band_pct`). The elasticities are measured.
- Off by default; with the switch off the pro forma and financials return what they return today.

**App work this needs (not done; the repo was not edited)**
1. `api/planFinancials.ts`: send `home_mix` from `housePricingTakeoff().byDesign`, plus one row for homes on the
   allowance, so homes add up to the plan.
2. `finance/SaleComps.tsx`: call `fn_new_home_comps` with `p_opt {product, sizes}`; show the product in the summary
   line; use `price_by_size` in place of median x area for "Use $X a home".
3. Home Mix & Sales: one row per plan from `revenue.price_by_plan` (design, homes, heated sq ft, price, price per
   sq ft, sales used, basis), with the two marks above.
4. Show `too_few_new_home_sales_of_this_product` as a warning beside the price.
Until item 1 ships, the engine prices the one blended size (still own product, still size band).

## 5. What the Bowfield numbers become

Measured by running the new function's body as an anonymous block (`tests.sql` B2), 99 detached sales, 4 mi, 12 months:

| House plan | Homes | Heated sq ft | Price a home | Per sq ft | Sales used | Basis |
|---|---|---|---|---|---|---|
| Compact Terrace | 2 | 1,364 | $340,452 | $250 | 10 | nearest sizes (smaller than any sale) |
| Allowance lot | 1 | 1,670 | $402,555 | $241 | 45 | size band |
| Station Creek | 8 | 2,291 | $469,058 | $205 | 86 | size band |
| Dogwood Craftsman | 8 | 2,884 | $516,094 | $179 | 51 | size band |
| Gladeview Colonial | 9 | 3,309 | $549,758 | $166 | 31 | size band |
| Belmont Terrace | 6 | 4,683 | $738,291 | $158 | 10 | nearest sizes (2,710 to 3,417 sq ft; larger than any sale) |

| Figure | Today | Proposed, by plan | Proposed, one blended size |
|---|---|---|---|
| Comps | 42 attached, 2 mi | 99 detached, 4 mi | same |
| Gross sales | $22,187,434 | **$18,342,243** | $17,636,072 |
| Price a home | $652,572 | $539,478 | $518,708 |
| Per sq ft | $214 | $176.91 | $170.10 |
| Profit at $0 land (app model) | ($5,407,394) | **about ($9,022,000)**, estimate | about ($9,686,000), estimate |
| A home | ($159,041) | about ($265,400), estimate | about ($284,900), estimate |

Profit estimates hold the audit's cost before selling ($26,263,721) and 6% selling cost; interest would move a little.
The Belmont Terrace price is an extrapolation past every recorded sale and should be read as a ceiling.

## 5a. How far the Bowfield figure can be trusted (added in review)

Detached sales within 4 mi and 12 months, shared deeds out (99), by where they are. "At 3,049 sq ft" is the median of
each sale adjusted to that area with the 0.75 elasticity.

| Where | Sales | Sizes sold, sq ft | Median per sq ft | At 3,049 sq ft | In the size band |
|---|---|---|---|---|---|
| Within 3 mi, north-west (37211) | 10 | 1,725 to 2,067 | $248 | $680,940 | 0 |
| 3 to 3.5 mi, south-east (37013) | 17 | 1,815 to 2,428 | $247 | $670,713 | 1 |
| 3.5 to 4 mi, south-east (37013) | 69 | 1,440 to 3,417 | $193 | $552,744 | 32 |
| Three single sales, 3 to 4 mi | 3 | 2,409 to 2,861 | $236 to $311 | $699,220 to $893,851 | 3 |

- 32 of the 36 sales that price the 3,049 sq ft home are in the farthest ring, in one area, at $193 per sq ft. The 27
  sales nearer than 3.5 mi sell at $247 to $248 per sq ft but are smaller homes, so the size band leaves them out.
- From the nearer sales a 3,049 sq ft home is about $671,000 to $681,000 (estimate by the elasticity, since none that
  size sold there): gross about $23.0M against $22.19M today and $17.64M proposed.
- So the honest range for Bowfield is $519,000 to $681,000 a home, and "the right comps lower revenue 17%" is one end
  of it. At $681,000 the plan still loses about $4.5M at $0 land (estimate: cost $26,263,721, 6% selling cost);
  break-even is about $821,800 a home.
- Why: the ladder goes from 2 mi straight to 4 mi (there are exactly 10 detached sales at 3 mi), and the size band
  picks by size alone. The local elasticity of 0.349 the draft measured is the same thing seen another way: the large
  homes are in the cheaper area.
- Not fixed here, because it is a choice of method, not a defect in the patch. Options before switching on: stop the
  ladder at the first radius with 10 of the product on a finer step (1, 2, 3, 4); or keep the nearest sales and rely on
  the elasticity when the band is empty nearby. Each should be measured on the cohorts first.

## 6. Other parcels

Measured (same body, reference sizes; current price is today's median per sq ft times the reference size):

| Set | Parcels | Priced from new-home sales today | Of those, mostly the other product | Own-product price available | Change against today |
|---|---|---|---|---|---|
| Subdivision cohort, detached at 2,300 sq ft | 20 | 18 | 5 (none with zero detached) | 19 (17 without `dense_then_widen`) | median -0.9%; 11 of 18 within 10%; 4 down more than 10%, 3 up; range -30% to +17% |
| Townhome cohort, attached at 1,700 sq ft | 50 | 43 | 26 (8 with zero attached) | 45 (38 without) | median -2.2%; 19 of 41 within 10%; 14 down more than 10%, 8 up; range -55% to +76% |
| 468 Ponder Pl, 40 townhomes at 2,064 sq ft | 1 | 18 sales, 4 detached | | 14 attached, 10 in band | $551,088 to $544,832 a home (-1.1%) |

- These compare at one reference size, so they mix the product effect with the size effect. Real plans will differ.
- Not measured: any parcel through the patched pro forma; apartments (the code path is not entered for them).
- Estimate: speed. 140 runs of the new body finished inside one 60-second call, so under 0.45 s each; it replaces
  the old search when it succeeds and adds to it when it falls back. In review, `fn_plan_proforma` today ran in
  0.08 s for a for-sale plan and 0.23 s for apartments, so the new step is the larger part of a for-sale call when
  on. Apartments gain one config read and nothing else.

## 7. Risks

1. **Not compiled.** The three patched functions were not created or run. All 12 anchors were counted once each in
   the live source; the new function's body and the inserted price step were each run as anonymous blocks.
2. **For-sale revenue moves when switched on**: down 17% on Bowfield, up to 55% down or 76% up at the reference size
   on cohort parcels. Stored plans and exported workbooks from before will not match.
3. **`dense_then_widen` is inserted false**, the owner's ruling of 2026-12-09 as written (dense area: longer window,
   radius unchanged). So 7 of 50 townhome parcels and 2 of 20 subdivision parcels in the cohorts keep today's
   mixed-product price. Setting it true widens the radius in dense areas too; the cohort table above was measured
   with it true (19 of 20 and 45 of 50 priced from their own product).
4. **Product rule.** A home recorded as SINGLE FAMILY on a 'Condo' parcel (horizontal property regime) counts as
   attached, as in `fn_res_market_home_size`. Many are detached infill homes: 456 sales in 12 months at a median
   $325 per sq ft, against $253 for townhomes. They raise attached prices where they are common.
5. **Extrapolation.** A plan larger or smaller than every sale is priced from the 10 nearest sizes and marked; the
   number is weak. Bowfield's 4,683 sq ft plan is the case.
6. **Elasticity is county-wide.** Near Bowfield the measured figure is 0.35, so large homes there are still priced
   somewhat high inside the band. The band limits the error to a 25% size difference.
7. **Shared-deed rule** drops true same-day same-price closings as well as bulk deeds (40 of 727 detached, 54 of
   690 attached in 12 months). The comps list counts shared deeds inside its search box; the price counts them
   county-wide, so the two can differ by a sale at the edge.
8. **`home_mix` values** must be JSON numbers. Text (even "2291") is not read: the plan is priced at one home size
   with the flag `home_mix_not_used` (changed in review; the draft raised an error).
8a. **Location inside the search is ignored** (section 5a). A plan can be priced almost wholly from one subdivision
   at the edge of a 4 mi search.
8b. **`fn_plan_optimize` ranks townhomes and detached homes against apartments** on profit or yield from this price.
   Switching on can change which alternative ranks first on a parcel. It does not change any home count or floor
   area: the site-plan engines do not read the pro forma, and the patch touches no plan geometry.
8c. **The comps function gains five top-level keys and `product` on each row even with the switch off.** The app
   ignores unknown keys (`SaleComps.tsx` reads named fields only).
9. **Heated area after 2023 comes from permit text.** Rows such as 716 sq ft townhomes at $490 per sq ft remain in
   the attached set.
10. During this work one of my read queries ran past 60 seconds on the live database; I cancelled it (my own
    backend only) and re-ran it in a bounded form.
