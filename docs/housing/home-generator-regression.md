# Home generator regression cases

The architectural corrections were generator tuning. Keep the original inputs,
reviewed feature rules, repeatable build and checks together. A catalog revision
is a publication target, not interchangeable with a run from the originals.

| Home | Recovered workflow | Regression evidence | Existing catalog pin |
| --- | --- | --- | --- |
| Warwick | Original photo and two plans through the existing source adapter | The archived GLB, IFC and both SVGs passed current checks, including 34 openings, the plan-controlled entry, pane layout, dormer and window pop-outs. | gh01-v7. Not produced by the source adapter. |
| Gladeview | Original photo and two plans through the existing source adapter | The archived GLB, IFC and both SVGs passed current checks, including 15 hosted openings, roof/soffit joins and plumb wall checks. | mj02-v4. Not produced by the source adapter. |
| Harpeth | Catalog baseline, reviewed roof and joinery profiles, and the full-depth entry pass | Shared roof joints, 36 panes across three central upper openings, awning, brick cells and unchanged plan stations. | br02-v9 |
| Hardeman | Catalog baseline and plumb wall reconstruction | The replay removes the 19 broad leaning faces, preserves the envelope and retains 97 untouched mesh objects. | fr02-v5 |
| Conar | Catalog baseline and reference façade replay | Mesh reconstruction protects fit limits. The later plumb-wall trial is not part of the v5 release. | fr01-v5 |
| Lockwood | Catalog baseline and reference pane/entry/soffit replay | Scheduled panes and 11 gable/canopy joints are checked on the reimported mesh. | br01-v6 |

## Shared entry point

From the repo root, with Blender 4.3.2 on PATH and project Node dependencies installed:

```sh
generator=scripts/housing-preview/run_home_generator.py
python "$generator" inventory
python "$generator" generate --inputs exterior.jpg main.jpg upper.jpg --out /tmp/warwick-source-run
python "$generator" verify-bundle --home warwick --out /tmp/warwick-source-run
python "$generator" replay-feature --home harpeth --out /tmp/harpeth-feature-regression
python -m unittest discover -s scripts/housing-preview -p test_home_generator.py -v
```

The source route identifies original files by hash, in any order. It uses the
existing profile and generates verified floor plans, IFC, GLB and a façade
render from the same run. Its receipt records source and generator file hashes
and identifies every output by digest. A changed artifact or wrong-house
bundle is rejected. The command does not activate a live placement.

The earlier archive checks were post-export round-trips. New runs are now
linked in the catalog review. Re-runs require the listing inputs or a pinned,
registered alternate encoding. A catalog render or SVG output is not a valid
substitute for an input.

The four feature replays currently start with a registered catalog mesh and
plan schedule, rather than uploading source photos and plans. They use the
same command entry point but are explicitly marked separately. Their regression
checks rebuild the fixture and compare it to the published digest. A change
requires an intentional review and update of that fixture. This does not claim
generic recognition of arbitrary source files.

The next integration is to register the verified source geometry for new lot
placements while keeping the revision pins of saved sites.
Then move the four feature replays onto source-first intake and reuse their
existing checks. File identity and geometric round-trip do not assign a design
similarity or photorealism score.

## Catalog connection and release boundary

The catalog now exposes a separate **Verified generator outputs** review for
Warwick and Gladeview. It never falls back to the older placed geometry or uses
a catalog rendering as the generator façade. Recreate a package from a fresh
generator receipt with:

```sh
python scripts/housing-preview/export_source_catalog.py --home gladeview --bundle /tmp/gladeview-source-run
```

Use `--archived` only with a pinned review archive. The packager independently
rechecks both plan SVGs, the GLB and the IFC before selecting that exact source
bundle for the catalog review. The tests compare all served artifacts against
their hashes and check the saved placement revisions separately.

The lot planner still uses its prior revision for each house. The two verified
studies are in their source coordinate systems and do not carry the planner's
registered plot envelope, approach/garage/entry anchors and independently
reconciled conditioned-area schedule. For example, the Warwick source plate
sum is about 4,724 gross SF versus approximately 5,392 conditioned SF on the
placed v7 plan. Those figures are not interchangeable and cannot be carried
from the old plan to the source GLB. New lot placement needs to be fitted and
priced on the actual source geometry before a source model becomes the default.

## Original files recovered

- **Warwick.** Both [main](https://feed-images.rewhosting.com/realtracs/jpeg/Property/RTC3642336/67fdc3ce92e6f3120b3f65c1d140fbb2-o.jpg) and [upper](https://feed-images.rewhosting.com/realtracs/jpeg/Property/RTC3642336/5df5d641a04d083eb8497bd001c7f2fe-o.jpg) match the approved bytes. The current [exterior JPEG](https://images-listings.coldwellbanker.com/NASHVILLE/36/42/33/6/_P/3642336_P00.jpg?width=576&height=429) is pinned as a registered alternate encoding. It matches the view on the prior comparison sheet, with twelve roof/window/door patches aligning to within one pixel on each axis. The canonical hash and actual input hash are recorded separately. Other unknown encodings are rejected.
- **Gladeview.** The [exterior](https://photos.zillowstatic.com/fp/b1ce0cff0e348246c99fbbd2e29abcc9-cc_ft_1536.jpg), [main plan](https://photos.zillowstatic.com/fp/8c1d709e3dfdf488db446ff97ac84a69-cc_ft_1536.jpg) and [upper plan](https://photos.zillowstatic.com/fp/9fa5228ec4f85eb0db0cc7f4a883245f-cc_ft_1536.jpg) match the approved bytes. A new original-image run reproduced the archived GLB and IFC byte-for-byte. The live lot placement remains separately pinned.
- **Hardeman.** The exact address [exterior](https://ssl.cdn-redfin.com/photo/145/bigphoto/968/3545968_1.jpg), [main plan](https://ssl.cdn-redfin.com/photo/145/bigphoto/968/3545968_52_1.jpg) and [upper plan](https://ssl.cdn-redfin.com/photo/145/bigphoto/968/3545968_53_1.jpg) were recovered. Next, register those images in a source profile and port the existing porch and plumb-wall checks into that route. The fixture replay is not a substitute for that intake.
- **Conar.** The exact 2289297 photo set has the exterior, first floor and the front elevation. No second-floor sheet was verified in that listing set.
- **Harpeth and Lockwood.** The Rosebrooke illustration and Witherspoon gallery are reference leads. A matching pair of floor plans still has not been verified for either image.

## Fresh ten-home batch

The same entry point now lists all ten homes. Use `generate` with the pinned
images for Warwick and Gladeview. The other eight use their documented catalog
baselines and construction or refinement recipes. Each replay writes its own
GLB and exports the corresponding revision's plan data and SVG sheets. Use
`replay-feature --render` for a fresh façade in the same run, or
`render-replay` to render an already verified replay without rebuilding its
geometry again. The renderer checks the local rebuilt GLB before use and binds
the image bytes to it. It rejects a symlink to the published GLB.

Belmont rebuilds the three-storey coordinated plan. Dogwood uses the verified
front reference, catalog plans and v7 baseline to regenerate v8. Paddock and
Station Creek reapply the drainage and side-façade builders from their v3
baselines. These are all catalog replays, not independent original-image
intakes. The Dogwood IFC exporter can optionally create an exterior coordination
file from the rebuilt mesh and opening schedule. It is not an interior IFC.

A successful replay writes a receipt; no command here activates or replaces a
placement. A different model digest must be reviewed rather than silently
promoted. See the original-input status above for the remaining porting work.

## Original-input batch and visual gate

Use `generate-original-batch --manifest collected-originals.json --out NEW_DIRECTORY`
to run the whole portfolio from original uploads. The manifest must list all ten
home keys. For each key supply either `{"inputs":["exterior.jpg","main.jpg","upper.jpg"]}`
or an explicit `{"blocked":"Missing upper floor from the pictured home"}`. Paths
are relative to the manifest. Station Creek accepts the original combined
floor-plan sheet with the elevation image and emits separate coordinated sheets.
The process returns a failing exit status if any house is blocked or fails and
writes a per-home report. It never invokes a catalog replay.

Hardeman, Dogwood and Station Creek now also run through a shared
plan/photo-trace compiler. The reviewed profile is generator input data, not a
prebuilt house. It records labeled floor-plan scale and feature annotations,
projects all opening stations into the same model used for SVG, IFC and GLB, and
samples registered surface colors from the uploaded exterior image. The new
generator imports no placement GLB. It reimports its own output to test
wall openings, window panes, plumb wall thickness and declared roof/soffit
interfaces. The four side-specific SVGs document opening coordination and do not
claim complete architectural elevations.

- Hardeman uses the exact listing photo and both original sheets. The source
  shows two rear overhead openings, while the catalog study authored a three-car
  arrangement. Do not regress the source BIM merely to match the old catalog.
- Dogwood uses the exact Landon marketing view and the two builder-model
  sheets on its source page. The authorized photo alignment controls the
  façade's window detailing. This is not an exact-property as-built.
- Station Creek uses the matching Edmon-MS marketing elevation and published
  combined Edmon sheet. The left front opening is on the WIC wall, not an extra
  bedroom window. This is a builder-model study rather than a specific lot.
- For Conar, the main floor and a front elevation are known, not the upper
  floor. Belmont's 55 agent photos show the three-level house but no sheets.
  Harpeth and Lockwood have original exterior references, not a matched plan
  set. Paddock has a published Briley variant, not a confirmed exact plan for the
  photographed house and its catalog's different side garage.

A successful source receipt establishes input provenance and geometry
coordination, not appearance parity. Compare the new render independently
against both the original and prior reviewed render. Check roof silhouette,
recesses and visible projection first, then glazing, material edges and context.
Do not auto-publish a study with inferred dimensional assumptions, missing
source levels, or a visual score below the release target. The CLI's reviewed
source profiles do not yet infer BIM automatically for unregistered uploads.
