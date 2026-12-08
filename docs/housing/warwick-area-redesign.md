# Warwick and the archived compact Belmont release

The revision 7 floor plans are the source for the exterior wall runs, aperture
locations and floor slabs. The exported mesh is independently measured from
its floor slabs, not estimated from roof height or the listing.

| House, revision 7 | Main conditioned | Upper conditioned | Total conditioned | Attached garage |
| --- | ---: | ---: | ---: | ---: |
| Warwick Tudor | 3,153.40 SF | 2,238.18 SF | 5,391.58 SF | 715.00 SF |
| Belmont Terrace | 491.87 SF | 871.91 SF | 1,363.78 SF | 518.10 SF |

Warwick extends its rear living wings and adds the occupied upper connector
behind the court. Its right garage gable contains no upper slab or false upper
windows. The inward 18-foot overhead door, motor court, and separate
pedestrian landing retain their previous site anchors. The Warfield listing
reports 5,393 SF, but its sheets are not an as-built measurement of our design.

Belmont revision 7 is the archived compact two-storey design. The three-storey replacement at revision 8 is documented in the Middle Tennessee coordination review. It has one separate
pedestrian entry, one front two-car garage, two recessed terrace sliders, and
four rear windows registered to their levels. The 4,683 SF Unit B listing is
inspiration, not the source of our plan or pricing.

Previous V6 placements resolve their own plan and mesh rather than changing
when reopened. The current planner and underwriting use V7 only on a V7
placement. Garage, service and covered outdoor areas are separate from heated SF.

## Warwick revision 8 street elevation

Both published Warfield plans were checked again. The upper sheet labels a
separate section "Expandable" above the garage. The listing plans are useful
for the disposition of rooms, but show no dimension strings, roof pitch,
eave or ridge heights, or window heads. The accompanying exterior is an
illustration. Our measurements are authored design dimensions, not a survey
or a reproduction of the source.

Revision 7 built the layout and price area from one plan but generated the
garage roof separately as a generic front-facing gable. Revision 8 rotates
that garage ridge 90 degrees to face the motor court, creates a real opening
for a narrow gable window and a street-facing shed dormer, and articulates
the main street windows and entry. The 26 by 27.5 ft roof base, 13.05 ft eave
and 31.55 ft ridge are specified together with the opening geometry. The
dormer is over unfinished roof space and is not a habitable or priced floor.
The two finished floor plates, 5,391.58 conditioned SF, 715 SF garage and
18-foot inward door are unchanged. Revision 7 placements retain their original
asset. The new street still uses the planner's 15 ft approach and forecourt
dimensions at an illustrative grade.

The roof check casts through the dormer and narrow gable light, checks the
crosswise ridge, and probes the unchanged garage panel. The street render
does not verify grading or turns on a particular parcel.

## Rebuild and verification

1. From the repo root, use `npx vite-node scripts/housing-preview/portfolio/exportCoordinatedGeometry.ts /tmp/plans.json`.
2. Generate GLBs with `blender -b --python-exit-code 1 --python scripts/housing-preview/portfolio/build_coordinated_exteriors.py -- /tmp/plans.json public/home-designs/middle-tennessee/placement`.
3. Record the exact mesh digest in the release registry. Regenerate the four elevations and street oblique for each release. Their receipts must bind to the same mesh.
4. Generate the area ledger with `npx vite-node scripts/housing/measure-home-areas.ts`. The script preserves the previous measurements and measures the coordinated assets from geometry tagged by story and area use.
5. Run the housing, finance, scene and rendering checks. The coordinated exterior test verifies that every opening panel has its expected story, width and wall plane, and that no wall blocks the opening. Lot fit and pro forma tests verify the independent entrances and the revision-linked quantities.
