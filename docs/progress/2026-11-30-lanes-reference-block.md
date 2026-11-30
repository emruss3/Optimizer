# The Lanes Phase 1: reference block, rendered through the product

2026-11-30 · photoreal environment order, step 1 (reference block)

## What it is

The 20 recorded Phase 1 homes (301–323 Edith Circle and 400–414 Hudson Way), built by `housing/theLanesBlock.ts` from `qa/sites/the-lanes/phase1-envelopes.json`. Each home is placed by `commitConcept`, the same call the Home Studio makes.

Each element records the evidence it rests on:

| Layer | Source | Status |
| --- | --- | --- |
| House pads | The 20 recorded unit envelopes (parcel layer, 778–892 sf each) | Recorded |
| Private alley, 24.4 ft, pervious pavers | Gap between the rows (parcel layer). Surface from the A1.01 legend. | Recorded |
| East turning circle | Fitted to the common element's arc | Recorded outline |
| Project boundary | Common element 550729 ∪ master parcel 661807 | Recorded |
| Home designs | West Heiman B2, E2 and F2 (architect's sheets) for types B, E and F | Catalogue |
| Types A, C, D, G, H | Not in the catalogue: B2 stand-ins, marked as such | Stand-in |
| Edith Circle and Hudson Way sections: 10 ft yard, 5 ft walk, 5 ft strip, 24 ft pavement | Bounded by the parcel layer; curb lines not surveyed | Inferred |

## How it was rendered

1. A scratch fixture store served three things:
   - the block as a saved plan;
   - the common element's real parcel record, frontage, permitted uses and buildability;
   - the parcel outline, without its 20 unit holes.
2. The app opened 301B Edith Cir. Generation is correctly blocked there, because the Specific Plan ordinance is not loaded.
3. The saved plan was loaded from the rail and viewed in 3D.
4. Terrain and neighbouring buildings were not loaded for this pass, so the ground is flat and the surroundings empty.

![Aerial](evidence/lanes-block-aerial.jpg)
![Front entry](evidence/lanes-block-front-entry.jpg)
![Garage on the alley, pavers](evidence/lanes-block-garage-pavers.jpg)

## What the block found, and the fixes

1. **400 Hudson Way was refused.**
   - Cause: the site boundary was the common element alone, which stops at that home's corner, so the design's 5 ft front cantilever crossed it.
   - Fix: the boundary is now the project's (common element plus master parcel). All 20 homes place, with garages to the alley and front walks to their own street (test).
2. **Front entry fell back to the aerial on every home.** Two causes:
   - Each home's entry marker covered only the 0.7 m door step, and the camera treated it like a garage ramp and skipped it. Fix: the camera now stands out along the home's facing, on the drawn walk.
   - The cantilever put the door inside the home's own outline, so every sight line "crossed" the house. Fix: a covered entry's own outline no longer blocks its door.
   - Tests cover both causes, and the first fails on the old code.
3. **The alley drew as asphalt.** A mapped alley recorded with pavers now opens with pavers.
4. **The Alley pavers checkbox sat under the panel toggle.** It now lives in the look toolbar.

## Same scene in Cycles at native 4K

- The render job was exported from the live view of the block (plan revision a297ae3d) and rendered by the Cycles worker: 3840 × 2160, 96 samples, CPU, 34 min on 4 cores.
- The worker's report carries the same environment kit as the live view (`env-kit-2`, placement hash 61021abe), so the two draw the same planting.
- The full frame is below (downsized), then a 100% crop at the door, glazing, walk and turf.

![Front entry, Cycles 4K (downsized)](evidence/lanes-block-front-entry-cycles-4k.jpg)
![100% crop](evidence/lanes-block-front-entry-cycles-crop100.jpg)

Read at 100%:
- The glazing reflects the trees.
- Brick, walk, curb and turf hold at scale.
- Defect, fixed: a black strip at the door threshold.
  - Cause: a ray cast from the render camera in Blender found two coincident concrete surfaces at the door, the plan's own walk and the approach slab laid on it, which shadow each other black in Cycles.
  - Fix: the scene now cuts the plan's walk out from under an approach, as it already did for the lawn and driveways.

![Threshold before and after, 100% crops](evidence/lanes-threshold-before-after.jpg)

## Still to do on this block

- **Load terrain and neighbouring buildings for the block.**
  - Their responses are large (23 KB and 58 KB), so they were left out of this pass.
  - They go into a committed fixture once the block joins the fixture gate.
- **Same-scene comparison:** the first pair is above. Still to do: matched camera and exposure crops of the live view beside each 4K crop.
- **Transfer:** run the same kit unchanged on Meharry and on one untuned site.
- **Design types A, C, D, G and H:** they need the architect's sheets before they stop being stand-ins.

## The planting bed at the door (audit 99ebcc9: "a planting-bed edge that looks like a flat card")

The entry bed was a flat decagon of plain brown, floating 3 cm above the lot lawn. Its outline was regular, its colour uniform, and its edge read as a card.

- **The bed is now laid as a bed** (`mulchMound` in `render3d/siteScene.ts`):
  - an irregular 24-point outline;
  - its edge 5 mm above the lawn, rising 6 cm to the shrub;
  - UVs in metres.
- **New shared surface `mulch`:**
  - Poly Haven *Dry Decay Leaves*, CC0, 2 m tile, hashes locked in `siteAssets.json`;
  - catalogue now `site-daylight-v5`;
  - a drawn shredded-bark fallback in the live view.
- **The Cycles worker** (`render_job.py` kit path) takes a surface its render kit lacks from the shared catalogue, with the hash checked, instead of plain colour. That covers the mulch and also the wood, which the worker had no recipe for; the front door now shows the same photographed wood the live view uses.
  - The report lists `shared_catalogue_slots`.

Same camera, same 100% region (1500,1250 to 2400,1670), 96 samples:

![Before and after: the bed and the door](evidence/lanes-mulch-bed-before-after.jpg)

## A product route to the block (audit 99ebcc9, item 1)

The audit found exact ID 661807 (2518 W Heiman St, parcel 08100003300) blocked in production: SP 2022SP-062-001 (BL2023-1712) is not loaded. It showed 0 saved plans, and the project link had an empty parcel list. The block was reachable only through a saved plan in a local mock.

**Route.** `housing/theLanesRoute.ts` knows the project by its verified IDs:
- the master parcel, 661807 / 08100003300;
- the common element, 550729 / 081140E90000CO;
- the 20 recorded Phase 1 unit parcels, 081140E00100CO to 081140E02000CO.

The numbered neighbours on W Heiman St are excluded.

**What opening one of those parcels shows:**
1. **The SP notice,** as before, stating that the ordinance is not loaded.
2. **A card, "The Lanes · Phase 1 recorded reference block",** naming the governing SP. "Open the reference block" builds the block from the recorded envelopes through the product's placement (`buildLanesBlock`, `commitConcept`) and puts it on the sheet. The card then lists each layer with what it rests on:

   | Layer | Basis |
   | --- | --- |
   | Unit envelopes, common element and alley | recorded |
   | Designs B, E, F (8 homes) | catalogue |
   | Designs A, C, D, G, H (12 homes) | stand-in |
   | Street sections | inferred, curb lines not surveyed |
   | SP 2022SP-062-001 (BL2023-1712) | not loaded: the block is not checked against it |
3. **The canvas,** with a banner in place of the blocked-context curtain: "No compiled context: SP … is not loaded. The plan below is The Lanes Phase 1 reference block, drawn from the recorded envelopes, not generated and not checked against the SP."
4. **The figures strip,** which says what is on the sheet rather than "No plan": "Reference block on the sheet: 20 homes on The Lanes' recorded Phase 1 envelopes (not generated; no figures are computed without the SP)".

**Front entry on the master parcel.** The house in view had its entry hidden from every point on its walk; houses 37 and 52–56 do. The camera fell back to the aerial although 12 other homes had a clear entry. When the asked-for home has no clear entry, the view now shows the nearest home that has one, and says whose it is. On 661807 it shows West Heiman E2: 100% visible, 63% in frame.

![The Lanes on its master parcel: the card, the banner and an eye-level entry](evidence/lanes-route-master-parcel.jpg)

**Still open on The Lanes:**
- Loading the SP ordinance into the engine (engine side; the requirement stays open).
- The project link's parcel list.
- Designs for types A, C, D, G and H.
- Surveyed curb lines.
- Terrain and neighbours for this block.

## Types A, C, D, G and H from the architecture folder (owner, 11-30: "Check our architecture folder for this")

**Source:** `The Lanes/Architecture/RENDERINGS/20250617_WEST HEIMAN - Presentation Plans and Elevations.pdf` (The Bradley Projects, 06/17/2025), sheets 001a–002h. For every type, A through H, it holds the floor plans and elevations, with each type's materials schedule.

**What changed.** Types A, C, D, G and H are now architect designs instead of stand-ins (`WEST_HEIMAN_TYPE_DESIGNS` in `housing/westHeimanDesigns.ts`). Each carries from its own sheets:
- **Room programme:** entry and garage; the living floor (with a flex room, porch, powder room or balcony as drawn); the top-floor bedrooms and baths. Types G and H have four bedrooms.
- **Street face:**

| Type | Base | Siding | Front door | Other |
| --- | --- | --- | --- | --- |
| A | Horizon stone (Sedona) | Boothbay Blue | Foothills | |
| C | Hermitage stone | Rich Espresso | Adaptive Shade | Evergreen Fog panel-and-batten front |
| D | White Nolin River brick | Cobblestone | Garden Oasis | Standing-seam roof |
| G | (none listed) | Aged Pewter | Anchors Aweigh | Dark Night V-groove front |
| H | Pin Oak brick | Timber Bark | Artichoke | DaVinci shake mansard |

All types have black front window frames.

**What is still schematic.** Every type stands on the same recorded envelope and shell as B2, E2 and F2: 19'-9" wide, three levels, a 16 ft rear garage. Room positions follow the nearest catalogue plan (A after E2; C and H after B2; D and G after F2). Each design says so, and the Lanes card labels these 12 homes "program and street face from the presentation set; room positions schematic". Digitising each type's own plan geometry would remove that label.

**The block now:** 20 of 20 homes are architect designs, with no stand-ins, and no two types share a design. The street view shows each type's own facade:

![The Lanes on its master parcel, types side by side](evidence/lanes-types-street.jpg)

**The SP.** No ordinance file is in the Lanes folders. The only SharePoint document that mentions BL2023-1712 is "University Village – Master Plan Resubmittal Set" (03/21/2024, in Downloads). Its PDF cannot be read through the connector (text extraction fails). Loading the SP's standards into the engine therefore needs either:
- the ordinance text, from Metro Legistar, which this session's network blocks; or
- that set opened and its standards table transcribed.

The requirement stays open.
