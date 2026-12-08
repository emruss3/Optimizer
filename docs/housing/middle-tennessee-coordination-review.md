# Middle Tennessee coordination review

This pass independently probed the current placement files for all 190
scheduled window, pedestrian door, and garage openings in the ten designs.
Each opening was located at multiple points in its scheduled span. The receipts
are pinned to the GLB digest and displayed in the model review. This is an
opening-location check, not a test of glazing area, egress clearances, or visual
identity with third-party references. Only the plan-coordinated revisions have
separately modeled floor plates measured by story and use.

## Coordinated redesigns in this release

| Current release | Stories | Bedrooms | Main conditioned | Second conditioned | Third conditioned | Total conditioned | Attached garage |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Belmont V8 | 3 | 5 | 1,378.00 SF | 1,702.00 SF | 1,602.84 SF | 4,682.84 SF | 528.00 SF |
| Dogwood V7 | 2 | 4 | 1,179.90 SF | 1,703.94 SF | — | 2,883.84 SF | 488.40 SF |

- Belmont has a separate front walk and a wider two-car garage. The lower guest
  level, open terrace floor, and recessed third floor all have their own window
  and daylight exposure schedule. The earlier compact Belmont is still available
  on saved placements and as a clearly named last-resort narrow-lot study.
- Dogwood has a narrower, two-storey shell built from the published Landon
  program. The original designs and windows are not copied. The open family
  kitchen, entry, garage bays, upper gabled bedroom and loft remain in the new
  geometry. The older, larger Dogwood is still resolvable on saved placements.
- Warwick V7 remains fully coordinated at 5,391.58 conditioned SF.

The automated tests compare the actual exported slabs with the floor schedule.
They also verify that the correct revision is placed and that its conditioned
area reaches the vertical construction quantity in the pro forma.

## Remaining reference-to-design work

Comparisons below are rounded for review. The source area is a design target,
never a substitute for the model's measured conditioned area. The remaining
seven exteriors were checked, not resized in this release.

| Design | Current conditioned SF | Reference SF | Next design decision |
| --- | ---: | ---: | --- |
| Gladeview | 3,309 | 2,641 | Reduce the plate while retaining a rear main-level primary, street study, and front two-car garage. |
| Hardeman | 2,356 | 2,847 | Grow the living plate. Decide whether to retain the existing detached alley garage or follow the reference's integrated garage. |
| Station Creek | 2,291 | 1,821 | Bring the four-bedroom layout to a smaller footprint with front parking, not by shrinking bedroom clearances or pretending the garage is living area. |
| Conar | 3,704 | 4,117 | Resolve the upper program and three-car garage against the exact available first floor and elevation. |
| Paddock | 2,159 | 2,000 | Keep the current usable side court unless the actual lot option confirms the published attached-garage variant. |
| Lockwood | 4,720 | — | No source homesite or interior drawings verified. Set a design brief before changing square footage. |
| Harpeth | 4,571 | — | Parade imagery verified, but the photographed home and its drawings were not confirmed. Set a design brief before resizing. |

Reference checks: [Gladeview lot](https://www.zillow.com/homedetails/8531-Turnbull-Dr-LOT-33-Pleasant-View-TN-37146/447958502_zpid/),
[Hardeman lot](https://www.redfin.com/TN/Franklin/1043-Southbrooke-Blvd-37064/home/182774779),
[Edmon model](https://www.movoto.com/gallatin-tn/1017-linn-cove-ct-gallatin-tn-37066/pid_wyg1demrzznk/),
[Conar lot](https://www.nashvillesmls.com/listing-realtracs-vow/2289297-3097-conar-street-wh-2208-franklin-tn-37064/),
[Paddock lot](https://www.redfin.com/TN/Gallatin/1215-Kennesaw-Blvd-37066/home/194247247),
[Landon model](https://www.newhomeguide.com/plans/landon/33606).

## Repeat the independent exterior probe

From the repository root, run:

```sh
npx vite-node scripts/housing-preview/portfolio/exportApertureReview.ts /tmp/catalog-schedule.json
blender -b --python-exit-code 1 --python scripts/housing-preview/portfolio/probe_catalog_apertures.py -- /tmp/catalog-schedule.json public/home-designs/middle-tennessee/placement /tmp/catalog-review.json src/features/site-plan/housing/portfolioApertureReceipts.json
```
