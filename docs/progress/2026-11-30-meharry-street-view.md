# Street view on Meharry's two-building plan

2026-11-30 · audit 99ebcc9, item 1: "Reproduce Meharry's Street → aerial fallback on the exact current two-building plan. Return a truthful eye-level approach, with per-building or partial framing when an all-in-frame shot genuinely cannot work."

## Reproduced

The live engine (`fn_generate_mf_site_plan_v2`, fid 488278, context `cb853010…`) returns 35 units in two four-story buildings, 54,250 GSF and 61 stalls (`mf_frontage_v2`). That plan was served through the local mock backend, and the app was driven to 3D → Street.

- **At 1700 × 950:** the camera stood in the parking lot behind the buildings. Its label claimed "24 ft from the nearest street line"; the "street" was the site's own parking aisle.
- **At the audit's viewport:** no place passed, so the view fell back to the aerial.

## Causes, in the camera's inputs (`render3d/siteScene.ts`)

1. **Parking aisles counted as streets.** The site's drives, circulation and parking aisles were in the street list, so the search measured "street side" to the aisle.
2. **Apartment buildings had no street side.** Only fitted detached houses carried a `facing`, so nothing kept the camera off the back of the buildings.
3. **Street-tree crowns were treated as solid columns.** The kit plants Meharry Blvd's trees 11 m off the centre line, every 11 m, with crowns about 9 m across. Every sidewalk place was refused for standing "in a crown", although a person on the sidewalk stands under the crowns, between the trunks.
4. **No partial framing.** Every place had to hold the whole building. The 161 ft bar, 89 ft from the street, cannot be held whole from the far side without standing in the neighbours' houses.

## What changed

- **Streets are public streets.** The camera's street list holds the mapped streets and the plan's own streets.
  - The site's drives are used only when no public street lies within 90 m of any building.
  - In that case the receipt says so: "No public street is mapped beside the buildings: from the site's own drive". This applies to the live view and the 4K export.
- **Every building has a street side.** A building that is not a fitted house faces the nearest public street within 90 m.
- **Sidewalk places** (`partialStreetShots` in `render3d/shots.ts`) are offered for a building that has no whole-building place:
  - They stand on the street lines near the building, 23 ft off the centre line, on the building's street side, and aim where they hold most of the building.
  - A place at a trunk is refused. Crowns count against a place, and what they hide is measured on the drawn picture.
  - The roof line must stay in the picture where the eye looks; the near end of a long building may run off the top, as it does for a person on the sidewalk.
  - Places holding the whole building come first, largest building first.
- **A place that holds only part of a building** (at least 40% of its outline) is checked against its own bar (`PARTIAL_FRAME_BARS`), ranked after any place that holds the whole building. The note says so: "Bldg 1 is longer than one eye-level picture from the street holds; this place shows about N% of it. The aerial shows it whole."

## Result, same plan, same driver

| Viewport | Camera | What it shows |
| --- | --- | --- |
| 1700 × 950 | Meharry Blvd sidewalk under the street trees, 23 ft off the centre line | Bldg 1: 100% in frame, 81–88% visible; trees and planting hide the rest |
| 1280 × 800 | the same place | Bldg 1: 100% in frame, 81–82% visible |

Readings across runs varied (one run: 85% in frame, 82% visible).

![Before and after, same plan](evidence/meharry-street-view-before-after.jpg)

**Same check on other parcels:**

| Parcel | Plan | Result |
| --- | --- | --- |
| 680339 | three buildings | eye level on its street, 95% visible |
| 553450 | one building | its stored context maps no street within 90 m, so the camera stands on the site's drive and the label says so (before, it called the aisle a street) |
| 4701 Bowfield Dr | 35 lots | unchanged: provisional pads, aerial with its stated reason |

**Tests** (`render3d/shots.test.ts`):
- **Real geometry:** the dumped camera inputs of the live plan (`render3d/__fixtures__/meharry-2bldg-camera.json`). At 16:9, 1.6 and 4:3, every place is on a public street's sidewalk, on the building's street side, never in the lot, with the long bar first.
- **Synthetic:** a walled-in 60 m bar gets a partial place, and its receipt says how much is in frame.

Site-plan suite: 98 files, 981 tests pass. tsc stays at the 2089 baseline.

**Not done here:** an art-directed, whole-site context image to pair with these eye-level views, and the 4K render of this plan (the render worker is still not connected).
