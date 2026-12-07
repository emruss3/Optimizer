# Original home exterior detail audit

Reviewed the ten Middle Tennessee street studies and their source models for entry readability, garage opening depth, eaves and soffit returns, ridge transitions, glazing, and relief at material changes. These are exterior studies, not surveyed or permit-ready models. A street view alone cannot certify rear elevations or roof drainage.

| Design | Audit finding and next check |
| --- | --- |
| Lockwood Gables | Replaced the fixed glass at the stoop with a framed oak entry, clear sidelight and separate transom. Added the living-wing ridge cap. Next inspect rake terminations and limestone returns. |
| Harpeth Manor | Repeated gables make the front read as a single mass. Check whether each visible ridge terminates cleanly and the masonry wraps at the returns. |
| Warwick Tudor | The front garage is visibly recessed. Tighten the garage perimeter seal and check the connector roof valley, especially beneath the higher gable. |
| Belmont Terrace | Soffit boards are present. Check lower garage-door depth and the metal coping where the side return meets the balcony opening. |
| Conar Corner House | Replaced overlapping gallery roof slabs with one clipped roof outline, then detailed the two portico valleys, eave ends and portico ridge. Joined the gallery plinth and replaced stair boxes with a solid stair profile. Revision 2 now models the actual entry opening. The main hip-to-gable junction still needs review. |
| Hardeman Revival | Added headwall flashing, two closed fascia returns, a formed gutter with end caps, and a landing and solid-profile stair. Replaced the fixed glazing at the top of that stair with a framed entry, clear sidelight and separate transom. The entry still needs a floor-plan review. |
| Dogwood Craftsman | Replaced two flat garage inserts with sectional doors, independent recessed jambs and headers, and compression seals. Alternated the stone bond at the bay returns and added a garage ridge cap. Next check rear interfaces and other roof steps. |
| Gladeview Colonial | The front opening contained a fixed glazing assembly. Replaced it with an oak entry leaf and separate sidelight, added ridge caps and exposed gutters, and re-rendered the new exterior geometry. |
| Paddock Courtyard Villa | The porch front is visible, but the street still does not verify rear garage or service access. Check porch pier caps, apron connection and the roof-to-masonry flashing in paired views. |
| Station Creek Family Home | The street view shows the entry and garage. Check the rear returns, fascia end caps and glazed-door hardware before calling the set complete. |

## Oakview Mews, revision 7

The plan-driven model now cuts a real aperture in the door leaf and models the rear garden assembly as glazed doors. The two gable wings stop at the shared gutter rather than overlap. Closed soffits, distinct ridge cap faces, outer gutters and deeper window head and sill profiles are modeled at the same envelope and roof height. Saved placements pinned to revision 6 can still resolve their earlier geometry.

## Portfolio batch 2

The four updated street images are rendered from the revised authored exterior geometry. The model files exclude the illustrative landscaping. Build from the original extracted building assets using `scripts/housing-preview/portfolio/revise.py`; `verify.py` checks the replacement geometry before publishing the images. No floor plans, lot-fit rules, or Lane designs were changed.

## Schematic floor plans

Lockwood, Conar, Hardeman and Dogwood now have main and upper studies. They use the exterior study dimensions rather than resurrecting unrelated legacy plans. Stair cores stack, doors connect actual shared walls, and the plans distinguish conditioned rooms from porches and the two modeled garage bays. The original Conar revision 2 layout now marks the modeled front entry and rear mudroom door. No lot-placement, verified program or construction-drawing status was changed.

## UHD catalog street renders

All ten street stills are rendered at 3840 × 2160 from the authored exterior model, using the most recent model for the five revised studies. The street, plants and lighting are illustrative and are not part of the placeable site geometry. Cards use a 768 × 432 thumbnail derived from the same render and open the native UHD file directly. The shipped render manifest records the model and image checksums.
