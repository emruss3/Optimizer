# Meharry Option 20 — implementation checkpoint

The observed 76-unit intermediate state and settled 35-unit state were distinct revisions. The settled reference in the production audit was 7328defd: 35 apartments, 32,375 GSF and 49 reachable stalls. The fixture battery's 488278 response is an older scenario (30 units / 54,244 GSF), not the Option 20 replay.

## Revision integrity

An archive record may carry only a seed, pins, old summary counts and, for later records, a stored context. It is not an immutable snapshot of the geometry. Previously the legacy replay could publish its returned geometry and the promise continuation would assign the requested archive ID, even when the result was degraded or the solve reported a handled refusal. A later context compile could also clear the draft flag before its replacement geometry arrived.

This patch compares a replay with the archive's available counts and context, rejects a mismatch without replacing the drawing, keeps count-matching context-less replays visibly separate and unpriced, and lets the latest pending option selection own the result. It does not re-solve the archive on today's context behind the user's back. Saved options whose original geometry cannot be replayed need an original snapshot or an explicit regenerated alternative. Session marks record opening, accepted geometry revision and pricing completion for QA. They do not transmit data.

Pricing and package state drop stale or mismatched results. An unpriced drawing is explicitly labeled, and a package may omit unavailable underwriting rather than borrowing it from another revision. A blocked archive replay leaves the previous drawing intact.

The production retest also encountered a missing Building Stack bundle. The old tab's global error boundary took down the full workspace. The stack now uses a local boundary with a return to the unchanged plan, a scoped retry for recoverable failures, and the existing keep-a-copy route when a release replaced its files.

## Room-level evidence

The existing apartment stack is a dynamic **typical floor estimate**, repeated per residential story. It does not allocate the exact program between individual physical floors. A 35-unit program over four stories cannot be demonstrated by repeating one identical count on every story. The 24 fits are evidence of the current study, not proof that 11 more rooms cannot fit.

The apartment panel now exposes the mix gap, the floor instances and their copied typical plate basis, footprint/module areas, and module rejection reasons. A priced room-fit view is explicitly a sensitivity with unchanged site geometry and parking, not a revised, verified 35-unit option. The OM flags a mismatch when present. The next design task remains to capture the exact Option 20 envelope and solve its four individual floor schedules, then compare gross area, circulation/core and the actual unit types before pricing a fit-backed option.

The 3D Plan lines legend shows the same drawn, reported, reachable and required counts used by the planner. It does not upgrade an inferred grade, attach a new drive, or certify access. Exterior materials, frontage design and comparative performance targets remain separate work after source geometry is confirmed.

## Meharry measurement after refreshing the production release

Opened Building Stack on settled revision 7328defd and read the displayed representative plan in its feet-scaled vector drawing. The concept plate is approximately **120.27 × 67.30 ft** (8,094 SF). Its seven outlines are two studios, two one-bedrooms, two two-bedrooms, and one three-bedroom. Six demonstrate rooms. The failed three-bedroom outlines **48.69 × 30.78 ft**; the existing wide three-bedroom template requires at least 49.5 ft of frontage. Repeating the plate gives 28 outlines and 24 room fits. The site schedule is 5 / 21 / 8 / 1, so the repeated plate cannot establish the exact mix even if that one outline is fixed.

The drawn corridor is 5.75 × 120.27 ft (about 692 SF). The two full-depth stair reservations are about 369 SF each, and the elevator bank reservation is about 404 SF, totaling about 1,143 SF in core blocks per floor. The scheduled average areas imply about 27,492 SF of unit modules across the building. With the current core and corridor reservations, the four identical plates leave only about 25,041 SF for all other uses before additional service rooms, assemblies or setbacks in the plan. That is an estimated **2,450 SF deficit under the current concept reservations**, not a determination that 35 can never fit in this envelope.

Next pass: model dimensioned, vertically aligned stairs and a grouped elevator bank with real landing and lobby geometry. Study nonidentical floors with the three-bedroom on only one floor. Confirm or revise the module areas, daylight/frontage, accessible circulation and the ground-floor lobby allocation. If the complete 35-unit plan still does not fit, put the best supported schedule on a separate revision and reprice it instead of rescaling rooms or changing the source option in place.

## Four-floor compact-core study

Open Building Stack, select an apartment floor, and choose **Study individual floors**. The study is opt-in and unpriced. The default typical-floor exhibit, saved scenario, access checks, Documents and underwriting remain unchanged. The compact study is limited to small four-story rectangular plates without garage levels. It refuses holes and unsupported shapes instead of flattening them into a rectangle.

The regression fixture reconstructs the measured Option 20 envelope (120.27 × 67.30 ft). It does not replay production data. The search packs the actual scheduled module areas into separate window-facing runs with corridor entries. It reserves two 9 × 19 ft stair blocks, a 16 × 10 ft paired lift block and a 12 × 16 ft ground floor lobby, with a six-foot corridor (or the larger Planner Context width). Core blocks align on all four floors. These are concept reservations, not resolved structural, accessibility, stair/landing, fire or egress layouts. Blank areas are unassigned and may be fragmented or unusable as rectangular unit frontage.

| Measure | Result |
| --- | --- |
| Rooms demonstrated by old repeated study | 24 |
| Compact study by floor, ground to top | 8 / 7 / 8 / 8 |
| Compact study mix, studio / 1BR / 2BR / 3BR | 5 / 21 / 4 / 1 |
| Scheduled mix | 5 / 21 / 8 / 1 |
| Required vs. available unit frontage | 904.35 ft vs. 814.16 ft across the four floors |

Preserving the three-bedroom matters. A different fixed lift location demonstrated 32 outlines with rooms but dropped the only 3BR and two 2BRs. It was not adopted. The 31-unit concept shown preserves each requested type. It is a geometry study, not a revised or priced site option. The additional 7 room fits versus the 24 reported by the old repeated floor are not a claim of a 31-unit approved design.

As a control, the same model draws all 35 module plans in a 138 × 67.30 ft rectangle at the original sizes. That is roughly 4,770 extra gross SF over four floors, and it is a dimension sensitivity rather than a proposal to expand the site building. To keep the current envelope and original program, the next design would need additional usable frontage or custom non-rectangular unit bays around cores and at ends. Verify façade openings, vertical alignment, core/landing details, accessible circulation, structure, risers and service spaces before promoting or pricing any candidate. Site access and parking must be rechecked if building geometry or program changes.

## Wraparound two-bedroom and exterior window alignment

In the individual-floor study, turn on **Test wraparound 2-beds**. Each wing uses exterior frontage behind the paired elevator reservation. The study can place the wrap on either side of the elevator bank where the program permits, but never claims the same rear wing twice, places a wing into a core, or places a right-hand wrap through the ground-floor lobby. The core location is fixed vertically within each trial. The selected concept uses a central core position and keeps the scheduled 3BR.

In the measured-envelope fixture the result is **33 of 35** with a 6 / 9 / 9 / 9 floor split. The exact modeled mix is 5 studios, 21 one-bedrooms, 6 two-bedrooms and 1 three-bedroom. Four two-bedrooms wrap the lift, one per floor. Each of those four has an independently checked exterior opening in both bedrooms and in the living space. None is borrowing light across the core, through another room or off the corridor. The two remaining missing units are both 2BRs. A stair wing of the modeled 9 ft dimension was rejected as a standalone bedroom wing. An end-wall or notched stair-side design needs a different room arrangement.

**Exterior window alignment** displays both residential faces. The interior room plan, in-place floor plan and exterior elevation read the same opening spans. Concept vertical sill/head dimensions are not specifications. This is a coordinated schematic exhibit in Building Stack, not a replacement for the production massing façade. It does not place exterior doors or establish daylight adequacy, structural/MEP feasibility, egress, or net rentable square footage. No pricing inputs or saved geometry changed.

## Rule-driven recovery prototype

Metro adopted the 2024 IBC and 2017 ICC A117.1. For a conventional shared-corridor R-2 building, evaluate IBC §§1006.3.3–.4 and Metro Code §16.08.012 before selecting the core. The local up-to-six-story UZO exception still limits every floor to four dwellings. It also depends on NFPA 13 sprinklers, protected exits, short measured travel paths and other local conditions. It cannot be used to replace the two planned independent upper-floor exits in the 35-unit four-story concept. Independent exits are not automatically equivalent to two particular stair blocks. Trace both paths through the actual exit enclosures and discharge, and check remoteness, capacity, common path, dead ends, travel distance and §1009 accessible means of egress separately.

Under IBC §3002.4, four or more stories above or below grade with elevators generally trigger one stretcher-capable elevator providing emergency access to all floors. That is separate from passenger-car accessibility. Where the ADA applies, §206.6 generally requires each passenger elevator to comply, subject to scoped exceptions. The FHA and local IBC/A117.1 still require a separate review of residential coverage and the routes and units they govern. Size the car, hoistway, door, lobby and turning clearances from actual equipment and route geometry. Check whether one properly sized car can meet requirements rather than assuming a pair. Do not shrink a reservation merely to create a unit.

The starter functions in `src/features/site-plan/code` separate the versioned rule profile, bounded same-count mix/envelope trials, and ranking of materialized geometric candidates. They never apply Nashville rules to an unknown jurisdiction or give credit for unknown circulation or FAR. Remaining integration is to resolve jurisdiction and permit basis, get measured routes and accessible layouts from the floor solver, derive alternate footprints from the parcel's setbacks, easements, parking and constraints, and hand a single identified candidate to rendering and underwriting. The existing compact room study remains a schematic comparator, not a checked code solution.

The same-measured-footprint geometric trial found 35 at **8 studios / 22 one-bedrooms / 4 two-bedrooms / 1 three-bedroom**. The unchanged original mix fit at the sampled **132 × 67.30 ft** envelope with the wrap layout, approximately 3,160 extra gross SF over the measured 120.27-ft length. These comparisons reuse the earlier concept core reservations, not selected elevator equipment or verified accessible rooms. Neither has certified site fit, chargeable FAR, stall counts, or priced underwriting. Re-solve after those inputs are known.

## Option 20 actual-drawing egress gate

Production retest, December 8, 2026: reopened 1710 Meharry, verified selected Option 20 and revision 7328defd, and read all four Building Stack floor drawings. The attached regression data in `src/features/site-plan/code/__fixtures__` records displayed geometry only. Each floor shows the same 120.27 ft hall, nominal width 5.75 ft, six drawn unit entries connected to it, and two stair reservations. Their hallway-facing edge midpoints are 60.54 ft apart. The hall extends about 30 ft beyond each midpoint. The longest drawn unit-entry-to-nearer-reservation approach is 27.65 ft, excluding travel inside the unit. These are not field measurements or checks of actual exit doors. The width shown is nominal, not a field-verified minimum.

Building Stack now displays those measurements as unverified. The compact study measures its own generated geometry, not the legacy floor as a fallback when the shapes differ. Recovery ranking needs an authored floor-by-floor exit route inventory, actual stair/landing and discharge evidence, a geometrically complete set of unit paths with the applicable parameters, and measured common corridor evidence. The screen does not silently substitute nominal widths or stair reservation centers for those inputs. The broader production generator and saved-option pricing are unchanged.

Result: **the actual-egress release gate did not pass**. There are no authored exit doors or confirmed stairs/landings or discharges to a public way in this live concept. The visible unit entries also do not establish a complete origin inventory for the scheduled 35 apartments. Do not merge to main on the strength of a passing software fixture. To clear the gate, supply or model the dimensioned stairs/landings and doors, trace independent discharges through the site, and provide complete dimensioned floor/door paths for the actual unit schedule.

## Reusable route engine, not a Meharry rule set

Egress traversal now lives in a separate building-agnostic geometry module. It uses explicitly connected nodes and true-feet polylines for paths, optionally including elevation, and distinguishes exit access from the stair/exit and downstream discharge. Its accessible traversal excludes unknown links. No plan name, parcel ID, arrangement, unit count, or Nashville dimensions are in that module. The multifamily candidate screen can consume this network and fails a drawn exit that does not connect to a public way. It still requires evidence for route independence, stair and landing details, and occupancy-specific code checks.

Meharry remains a frozen production regression. A different multilevel test exercises turns, separate exits and an incomplete discharge, without sharing Meharry geometry. Other layout producers still need to author paths from their actual walls, doors, stairs, ramps and site exits. The allowable dimensions and exceptions belong in the versioned profile and occupancy/permit analysis, not the geometry engine. The hold on the unverified Meharry design is unchanged.

## Handoff follow-through

The independently shippable revision guard is isolated in PR #420. The broader delivery remains open: an exact or separately revisioned fit-backed plan, actual egress and access, matching underwriting and OM, street arrival and hardscape proof, and comparable live performance runs. The 33-room wrap study and the schematic 35-room alternatives do not clear this release gate.

The Building Stack floor ledger now measures gross footprint, fitted room modules, corridor, core and modeled services by polygon, allocates overlapping uses only once, and separately flags room modules outside the shell or overlapping another assigned use. Rejected units keep a floor-instance/module identifier. Unassigned includes walls or shafts that are not separately modeled. For a full residential building without parking levels, the displayed gross check compares the modeled floor sum to the scheduled gross using the greater of 10 SF and 0.1% as the reporting tolerance. Repeated plate evidence is still typical-floor evidence. It does not certify rentable area or provide an underwriting revision.

## Separate 35-unit route study and underwriting exclusion

The compact multifamily floorplate generator now emits door openings, a shared hallway graph, trial return stair flights and landings, and routes from fitted unit entries to each drafted stair door. The geometric test uses the four-corner footprint captured from the production Option 20 drawing, not just a new axis-aligned placeholder. In an explicitly separate, revision-keyed **unpriced study** it fits 8 studios, 22 one-bedrooms, 4 two-bedrooms and 1 three-bedroom. All 35 unit entries connect to both drafted stair doors. The original 5/21/8/1 schedule and live option are unchanged. The release checker still distinguishes entry-to-stair routes from complete in-unit routes and actual exit discharge.

The former repeated-floor pricing shortcut was removed from the workspace. A separate fit-backed request must match the active candidate revision and pass the geometry, circulation, chargeable FAR and parking screens before the API sends a pricing request. A different layout with a measured undersized corridor, and one with unknown discharge, both make zero RPC calls. The positive request test passes only its own revision and measured takeoff. These are adapter tests, not a production pricing claim.

Actual Meharry gate remains open: the exterior discharge connections and finished/accessibility evidence are not in the saved design or the visible study. Do not label the internal route count as proven public-way egress, price the study, or merge PR #416 on its strength.

## In-unit and site grading follow-through

Building Stack now routes from modeled room corners to unit entries, avoiding drawn partitions. This caught an actual discrepancy in the wraparound bedroom template: a floating-point mismatch left the original end wall over the new bedroom door. Door alignment now uses the same geometry tolerance as the fitted wall. The regression on the captured Option 20 footprint now finds in-unit centerline paths for 9/9/9/8 units by floor, all 35, with the separately named mix unchanged. The samples are not finished-clearance measurements.

The separate study drafts two exterior thresholds from the ground stair landing geometry and can search to distinct mapped frontage tie points around buildings, parking, drives and map holds. It uses Building Stack's own parcel and frontage, plus the same terrain, pad elevations and assumed grading used for Sections. It measures sampled running and cross slopes and entrance-pad tie elevation when available, reports missing coverage, and flags out-of-range walking-surface grades. It does not create a verified public sidewalk, a finished threshold, or a civil accessibility pass from DEM sampling.

Read-only source check found a cached surface for parcel 488278: USGS 3DEP on a 20-ft grid, 570 samples ranging 499.2–517.4 ft NAVD88. These are source-grid extrema over the sampled area, not measured exit-route elevations. Until the site model supplies and passes the full exit criteria, the study stays unpriced and the PR is not released.

The site replay fixture joins only the scoped parcel (recorded bounding box to the displayed parcel, aligned under one foot), the live revision 7328defd parcel/frontage/drive/parking vectors, and the 570 cached DEM samples. On that footprint, one drafted exit cannot reach mapped frontage without crossing a drawn drive. A diagnostic permitting drive traversal produces a roughly 63-ft candidate with an explicit vehicle conflict. It is not counted as egress. The other strict route reaches mapped frontage, but its existing DEM samples are roughly 18.0% running and 16.8% cross slope at their worst. Applying the planner's grading function to the reconstructed site still fails the sample screen, including an abrupt modeled tie. These are model samples, not surveyed finished slopes.

**Hold #416.** All 35 unit interiors have modeled paths to the entry and then both stair doors. The separate design is not a passing street-to-unit egress plan. Corrective geometry needs a designed crossing or alternate west walk, a regraded east walk and transitions, proof of continuity onto the public sidewalk, and completed accessibility and stair/discharge checks. Keep the saved option and pricing unchanged.

## Survey and street records search for Shane Hall

The Metro ownership layer identifies 1710 Meharry Blvd as Fisk University's 1.76-acre parcel `09203040100` (Metro ParID `123612`; app parcel `488278`). The address and point-in-parcel lookups matched. Metro's published Fisk master plan identifies it as Mary D. Shane Hall. A project-file result labeled “Grading Plans & FFE Exhibit” is for West Heiman, not this parcel. The Metro GIS recent issued-permit feed had no matching address or parcel result. The legacy document portal redirected back to its search page and directs Codes permit lookups to ePermits. No usable civil sheet or boundary/topographic survey was retrieved.

The master plan documents closures under Council Bill 67-354. Do not assume the display address is the exit street. Transforming the two existing concept stations into Metro's mapped coordinate frame places both beside 17th Avenue North **north** of Meharry Boulevard. The closest Metro official centerline records are `15190` (west concept) and `7710` (east concept), approximately 8.2 and 8.3 projected metres from the respective modeled tie points. Neither official centerline record is flagged as abandoned. This identifies where to survey. It does not establish a sidewalk grade, legal pedestrian access, adequate route width, a finished crossing, or verified discharge.

Request the latest sealed boundary/topographic survey and any civil grading, accessible-route, and right-of-way sheets for Mary D. Shane Hall, 1710 Meharry Blvd, APN `09203040100`. Ask for the survey benchmark and vertical datum, spot elevations at both 17th Avenue North sidewalk tie-ins, curb and driveway crossing profiles, grade breaks and obstructions, and any access or public-right-of-way limits or easements. Historical existing-condition drawings may establish a baseline but cannot verify the proposed 35-unit design's finished grades, rated stair continuity, or accessible egress. Keep Option 20 untouched, the alternate unpriced, and #416 unmerged.

- [Metro Parcel Viewer](https://maps.nashville.gov/ParcelViewer/?parcelID=09203040100)
- [Metro official streets and alleys GIS layer](https://maps.nashville.gov/arcgis/rest/services/Transportation/StreetCenterlines/MapServer/1)
- [Fisk University Master Plan in Metro's records](https://www.nashville.gov/sites/default/files/2025-10/fisk-university-master-plan.pdf?ct=1760101661)
- [Metro Codes records request guidance](https://www.nashville.gov/departments/codes/codes-administration/public-records-and-information)
- [Fisk Facilities and Grounds directory](https://www.fisk.edu/contact/general-campus-directory/)
