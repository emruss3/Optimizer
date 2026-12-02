# Home rendering release scope

The starting audit visually rated the 22-house catalog 5.0/10. [House-by-house evidence and fixes](https://chatgpt.com/library?file_id=libfile_fde3_f-909b1ba6fbd08191a4e9c48bfbd58777_78d2c12a326c819190e2246c91297e6d).

| Gate | Definition of done |
|---|---|
| Identity | All 22 designs have pinned sources and model revisions. Saved assignment, hand, placement, camera geometry and offline mesh agree. No silently substituted schematic homes. Delk fallbacks must be diagnosed, not simply hidden. |
| Shared exterior | Daylight reference, level framing and actual texture scale. Window reveals, believable reflections, roof edges, porch/deck contact and material junctions survive full-size review. Curbs, sidewalk, driveway and alley interfaces have no naked cut faces or invented access on real placements. |
| Pilot | Stonegate and Willowbend front-load, B2 and E2 rear-load. Each has a front, rear and functional arrival proof. Use Brittany and West Heiman as placement controls and keep study evidence distinct from a verified plan. Pass ≥9/10 and no category below 8 before marketing rollout. |
| Each house | Apply the plate's unique fix. Cottage thresholds and parking, Alley Row attached/end context, Motor Court side-load, Walled Garden and Willowbend court, and each West Heiman variant checked against its own source. Preserve all dimensional features. |
| 10/10 release | Two independent reviewers compare matched front and rear images with comparable real photography. Score facade/material depth (30%), lighting/glazing/contact (25%), ground/context (25%) and camera/approach (20%). A 10 requires no material issue at street or full-size review in any category. Source fidelity is a separate mandatory pass. Record scores for all 22, 44 native 3840×2160 path-traced primary masters, smaller derivative receipts, and rollback pointers. |

Work in this order: protect the model, fix shared staging, prove catalog and real-lot cameras, qualify the four pilots, then finish the remaining 18. Native browser 4K stills are not a proxy for path tracing. Do not overwrite published previews merely because the capture has a new hash, do not imply that catalog landscaping exists on a real parcel, and do not change fit or elevation without source review.

## Reproduce the pilot

Run Vite on port 5199. These commands generate candidates only. Specify a known local Chromium binary if Playwright's managed Chromium is not installed.

```sh
HOUSING_RENDER_OUTPUT=../housing-pilot/browser HOUSING_RENDER_PROOF_DIR=../housing-pilot/jobs \
  node scripts/housing-preview/write-renders.mjs \
    tn-stonegate-two-story-v1 tn-willowbend-ranch-v1 \
    tn-west-heiman-b2-study-v1 tn-west-heiman-e2-study-v1

python scripts/housing-preview/prove-still.py ../housing-pilot/jobs
python scripts/housing-preview/prove-still.py ../housing-pilot/jobs --render --scale 0.25 --samples 24
# When previews pass visual review, run with the pinned Blender version and production samples:
python scripts/housing-preview/prove-still.py ../housing-pilot/jobs --render --scale 1 --samples 128
```

Use `lot-41`, `lot-40` and `lot-45` for recorded/envelope studies, and `brittany-1` / `brittany-11` for suburban fixture views. The harness requires the selected authored fingerprint before writing a render job. The offline proof uses UHD camera coordinates and validates the GLB hash, bounding geometry and camera anchor error. Successful automated parity is not a visual score or evidence of entitled placement.

For a full candidate run, use separate scratch folders if batching captures, then run `node scripts/housing-preview/check-candidates.mjs <candidate-folders...>`. This verifies full design coverage and exact image bytes and reports compiler fingerprint changes without publishing. The internal slab-edge fix changes the render compiler fingerprint for multi-level non-West-Heiman-style plans, not the source design revision or exterior dimensions. Do not merge that change without corresponding approved preview assets.

## Glazing and frontage pass

Architectural glazing now uses separate reflected/transmitted weights instead of an opaque metallic treatment. Vehicle glazing retains its existing material. Catalog frontage now shows a curb and sidewalk control joints with clear breaks across active approaches. These are staging features, do not change the 2D plan, and are omitted from recorded and suburban placement fixtures. The GLB uses the same staging geometry as the browser pilot. The house model fingerprints and openings did not change in this pass.

Review the recessed glass, material changes at the base, irregular planting, and layered foreground in the [photographed Castle Homes Nashville exterior](https://static1.squarespace.com/static/52f99e04e4b0eea0230b4eed/t/5de5c72629802b34bccc1df4/1575339822476/WHOLE%2BHOME-compressed.pdf#page=1). Use [2432 West Heiman](https://www.realtor.com/realestateandhomes-detail/2432-W-Heiman-St_Nashville_TN_37208_M94127-65526) to locate real-project references, not to certify B2/E2. The distinct models still need approved material and approach references, and an independent reviewer must pass them against the rubric. Keep candidate captures off the public catalog until the pilot passes the visual release bar.
