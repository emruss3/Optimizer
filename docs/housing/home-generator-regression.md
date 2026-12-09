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
