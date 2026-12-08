# Middle Tennessee model and render QA

The inspiration images are reference material for original house designs. They
are not the placement geometry or substitutions for the portfolio floor plans.

## Coordination checks

- The model's selected revision is the key for its layout, finished area,
  openings, garage, and all published elevations. An archived placement still
  loads the revision it named.
- The current portfolio schedules 190 exterior openings. Each opening maps
  to an interior room or accessory garage. Every bedroom has a scheduled
  exterior window. This does not establish egress or permit compliance.
- Blender corroborates those 190 scheduled positions by looking for the
  expected glazing or leaf on the actual GLB. It also samples 200 exterior
  wall runs. The probes check the location, not every surface or the presence
  of unscheduled apertures.
- The fit and pricing integration tests verify that every design carries its
  measured schematic area into the pro forma, keeps its own mesh, and rejects
  incompatible lots.
- Warwick, Belmont, Dogwood, and Harpeth have independently measured physical
  floor plates. The other six price from the dimensioned layout. A roof-height
  proxy is not evidence of a physical slab or finished interior.
- The latest working changes have not been deployed. Public asset checksum
  verification and local review are distinct from visual acceptance at the
  browser's street view on a graded parcel.

## Changes in this pass

- Dogwood V8. Added physical gable timbers, rakes, a pitched masonry entry
  hood and connected downspout, and deeper divided windows. Its two stories,
  two garage doors, street entry, and 2,883.84 conditioned SF are unchanged.
- Harpeth V6. Encoded physical floor plates in the original central upper
  block and single-story wings. Main floor 3,323.40 SF. Upper 1,248.00 SF.
  Conditioned total 4,571.40 SF. The previously reported 6,423 SF geometric
  estimate counted roof coverage as floor space. It was not the priced area.
- Station Creek V5. Closed missing brick piers and heads around both street
  openings, and connected the closed soffit to the stepped upper walls.
  Preserved entry and garage thresholds and the 2,291.24 conditioned SF.
  The former 'Window bay' label described an internal landing alcove and has
  been corrected without moving any room or window.

## Exterior redlines for the next pass

| House | Redline |
| --- | --- |
| Lockwood Gables | Refine the stacked glazing reveals and panel proportions, entrance bay, and chimney return. Keep the intentional detached garage out of the conditioned plan. |
| Harpeth Manor | Keep the corrected central upper plate. Bring the dormer recesses, grouped window depth, low-wing roof junctions, limestone details, and the forecourt closer to the inspiration. |
| Warwick Tudor | Redesign the right cross-gable and distinct shed dormer around the inward-facing garage. Improve left bay trim and entry recess. Do not create an extra occupied story under the garage gable without redesigning the plan. |
| Belmont Terrace | Make the reference's deep mineral frame and amber soffit read more strongly in street view, while keeping the revised third story and 4,682.84 SF. Verify third-floor windows, drainage, and drive junction. |
| Conar Corner House | Rebuild the porch's corner depth and roof transitions, bay trim, column spacing, and finished foundation. Reconcile the garage and side elevation rather than borrowing the reference upper plan. |
| Hardeman Revival | Refine porch fascia, columns and brackets, window dimensions and shutters, and the front stair. Match the porch grade while preserving the authored three-car detached access. |
| Dogwood Craftsman | Refine the width and hierarchy of the right garage bay and left gable, bring the portico closer to the reference proportions, and improve the glass and actual driveway landing in street view. |
| Gladeview Colonial | Add siding and glazing depth on the long side and a more articulated roof-to-garage transition. Verify floor plate area before calling the modeled SF reconciled. |
| Paddock Courtyard Villa | Refine the porch supports, brick and foundation lightness, warm gable structure and the detached side court. Render the front without making the brick look charcoal. |
| Station Creek Family Home | Continue the upper bay and porch roof depth, add better side-wall relief, and check the completed wall, front paving, and front grade in a real street view. |

For a 10/10 release, require plan-to-mesh checks for every floor, one current
mesh for every render, reference-based front and oblique comparisons, and
street/side/rear lot views. Review details at full size. Sign off on roof
junctions, physically recessed clear glazing, exterior material depth, gutters
and downspouts, and curb-to-garage and sidewalk-to-stoop continuity. A 4K frame
or a matching file hash alone does not meet that visual bar.

## First five street refinements

| Design | Local model | Exterior change | Conditioned plan SF |
| --- | --- | --- | ---: |
| Lockwood Gables | br01-v6 | Adds a projecting bronze gallery frame and stone cap, west living-room architrave and a distinct entry header. | 4,720.40 |
| Harpeth Manor | br02-v7 | Defines the three recessed dormer windows with modeled limestone dressings and separates the low-wing sills from the wall face. | 4,571.40 |
| Warwick Tudor | gh01-v9 | Reduces the connector ridge from 26.91 to 22.36 ft while leaving the occupied first and second levels, cross-gable, and court in place. | 5,391.58 |
| Belmont Terrace | gh02-v9 | Adds a warm mineral terrace portal, continuous graphite shadow joint, and real cedar ceiling relief. The evening render uses the positions of the modeled downlights. | 4,682.84 |
| Conar Corner House | fr01-v6 | Carries the detailed fascia around the porch corner, adds caps and bases at the supports, and deepens the street bay frame. | 3,704.30 |

These are exterior revisions. The per-revision plan objects keep the same
floors, openings, and quantities as the preceding models. Saved revisions
keep their former assets. The sample stills are not proof of grading or
driveway construction on real lots.

## Room-to-exterior envelope pass

The door and exterior wall checks do not see geometry buried inside a
room. The room-envelope check uses the exact placed GLB and the revision's
dimensioned plan. It samples nine points for each named room or area and
tests for a low or missing overhead surface. Source floor levels are the
modeled structural plates in four homes and either existing mesh surfaces
or nominal level heights in the remaining six. This is a coordination
screen, not a permit headroom check or a finished-interior model.

- **Gladeview V5:** Cut out the portion of the garage pitch running under
  the upper bedroom and reading nook and the entry roofing buried in the
  front landing, stair and hall. The exterior roof and all opening positions
  stay in place. Snapping the porch polygon to the plotted wall lines changes
  conditioned takeoff from 3,309.45 to 3,309.56 SF, with no changes to the
  dimensions of the rooms.
- **Paddock V5:** Remove concealed sides of the projecting gable block that
  continued through Bedroom 2, the stair, upper hall and laundry. Retain
  the projection at the street and the full 2,158.77 conditioned SF.

All ten homes were rechecked across 323 room and area entries and 2,907
mesh sample points. None of those points were flagged after the fixes.
The studio renders are linked to the corrected meshes. The room envelope
table in the catalog shows each floor's exterior width and depth, its
vertical datum, and whether there are any sampled low or missing surfaces.

## All ten placed homes now have independently measured floor plates

Lockwood V7, Conar V7, Hardeman V5, Paddock V6, Gladeview V6 and Station
Creek V6 add explicit, labeled floor plates to the existing placement
meshes. The exterior walls, tier outlines, all access anchors, and plan
areas are retained. Main floor elevations follow the prior mesh's raised
landing or plinth surface. Upper deck elevations are authored against
each exterior's story schedule. They are not surveyed or as-built heights.

The catalog test independently reads the exported GLB slabs and compares
floor outline and enclosed, conditioned, and attached garage quantities to
the plan used for the site takeoff. Detached garages remain separate. The
room-envelope test now uses a physical plate datum for every story. It
still does not constitute a detailed finished interior or construction
clearance certification.

The six refreshed street stills use a 1.72-meter eye height and the same
exact asset that is placed in the planner. This improves the view used to
review rooflines and entry contact. It is not a claim of photorealism.
