# Gladeview Colonial source replay

This module uses the exterior photo and the two plan images published in the same Lot 33 listing at 8531 Turnbull Drive. Only the source file hashes and review landmarks belong in the profile. The listing photos are inputs, not textures or baked background imagery.

```sh
python gladeview-module/intake.py --inputs Gladeview-exterior.jpg Gladeview-main.jpg Gladeview-upper.jpg --out review --render
```

The order of the inputs does not matter. Use Blender 4.3+ and Python 3.10+. Each run emits both plan SVGs, canonical JSON, a GLB, IFC4 and a source-fit report. An independent Blender process imports the GLB, checks the plan station of each hosted opening against both plan SVGs, ray-checks the wall void and checks IFC wall/void/fill relationships. The marked reference camera does not move between previews.

- The two original plans govern exterior wall outlines, stair, window and door stations and rough widths. The first raised floor and roof heights are photographic study assumptions.
- The over-garage screen follows the photographed façade in front of the registered upper floor. It does not add occupied floor area. The long low roof hips at the left and laps into the taller gable at the right. The two gable peaks and garage ridge, fascia drops, and soffit wall returns are modeled separately. Five trim assemblies are checked against the photo using the actual reimported GLB geometry. Concealed roof returns and depth are inferred from one view.
- The garage assembly keeps the 16-foot rough opening and builds four flush painted-steel sections with shallow seams and a bottom seal. Crown-top landmarks drive the tall silhouettes in the staged tree line. The branches, lawn and lighting are generated scene elements, not edits pasted onto the still or a surveyed landscape model.
- The rendering pass fits the bearing of the right-lawn shadow from two photo marks and projects the visible longitudinal drive joint onto the existing slab. Sun elevation and the shallow lawn fall remain study assumptions. Grade, plantings, off-camera glazing reflections and the presentation joint do not move the registered house or drive and are not part of the building-only IFC and GLB.
- The listing's 2,641 square feet is a sanity check. The registered raster establishes gross plates, not a verified as-built area.
- `--width` and `--samples` control the Cycles review still.
