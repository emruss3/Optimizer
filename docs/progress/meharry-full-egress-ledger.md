# 1710 Meharry — 35-unit alternate modeled egress ledger

## Scope and result

Read-only replay of the separate 8 studio / 22 one-bed / 4 two-bed / 1 three-bed study, which uses the footprint, parcel, mapped frontage and USGS terrain captured for baseline revision `7328defd`. Nothing here saves, reprices or modifies Option 20. This is a concept check on the standard parcel data, not a request for a dedicated survey.

The replay inventories all 35 units. All 35 have sampled in-unit routes to their entry and modeled links to both drafted stair doors. **Zero units have evidence for a complete modeled pass to the street.** This does not mean 35 independent design failures. The units share unresolved building and discharge checks.

| Floor | Units inventoried / both stairs | Nominal corridor | Longest modeled access to nearer stair | Longest shared approach |
| --- | --- | --- | --- | --- |
| 1 | 9 / 9 | 6 ft | 93.5 ft | 54.2 ft |
| 2 | 9 / 9 | 6 ft | 93.5 ft | 54.2 ft |
| 3 | 9 / 9 | 6 ft | 93.5 ft | 54.2 ft |
| 4 | 8 / 8 | 6 ft | 97.4 ft | 54.2 ft |

Each drawn unit entry opening measures 3.0 ft edge to edge, not verified clear width with hardware or swing. Stair-door centers measure 111.4 ft apart against a 137.8 ft overall modeled diagonal. The hall centerline beyond the two outer stair approaches measures 2.3 ft and 6.7 ft. These are geometric measurements, not compliance determinations. The shared approach above includes in-unit sampled travel plus the common centerline before the modeled paths branch.

| Discharge | Replay on planner terrain | Proposed route from the same inputs | Still needed for a modeled pass |
| --- | --- | --- | --- |
| West | No route avoiding the drive aisle | About 89 ft, 5 ft proposed clear, 4.6% sampled running grade; drive crossing and curb shift | Connect the crossing and landing to the vehicle and sidewalk profiles and test the resulting common surface |
| East | Route found; planner grading fails the slope/threshold screen | About 74 ft, 5 ft proposed clear, 1.7% sampled running grade; no drive crossing | Model the landing, measured design cross-slope and grade transitions all the way to the sidewalk tie |

The generic continuous-profile replay uses the same terrain at a shared 503 ft threshold. With the captured pavement, the west crossing overlaps the frontage landing. With the proposed local curb shift represented explicitly as a cutout in that pavement, the crossing ends at station 77.2 ft on the 89.3-ft walk, before the 5-ft frontage landing. This replay gives 3.75% west and 1.15% east running slopes, with full model terrain coverage. The crossing remains unverified for vehicles and has not changed Option 20.

The proposed 1% crossfall is assumed, not a test result. Both proposed routes point to 17th Avenue North, but a mapped street tie is not a completed modeled walking connection. The trial stair footprints and landings do not establish continuous rated stair assemblies, door swings, headroom or an accessible route between levels. Resolve the occupancy, occupant load and sprinkler assumptions, then use the resulting applicable limits for corridor widths, travel, common path, dead ends, and separation. Do not mark the study passed or send it to pricing while these checks lack evidence.

Run `npx vitest run src/features/site-plan/render3d/meharryOption20SiteEgress.test.ts src/features/site-plan/code src/features/site-plan/api/meharryOptionArchive.test.ts`. The replay logs the measured values per floor, asserts a unique 35-entry inventory, verifies both stair links, and confirms that an incomplete floor does not count as coverage.
