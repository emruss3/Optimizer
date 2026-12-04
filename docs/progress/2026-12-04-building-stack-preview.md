# Building Stack preview

Enable in a local or preview build with `buildingStack=1` in the URL. Open an apartment scheme in Site Planner and choose **Building stack** beside Section. The switch only reveals a review view. It does not save a scheme, apply an underwriting alternate, or update parcel data.

- **Stack** uses the active DrawingScene and shows individually selectable stories, with deck colors for garage versus residential and a display-only separation control.
- **Floor plan** uses the active parking facility and generated stand-alone residential test fit. Select a stall or unit in the rail or plan. No fixtures or furniture appear in the expanded room plan. For wrap schemes, parking that is not a lower story in the selected residential building stays in a separate garage group.
- **Section** is a relative building elevation diagram. It does not simulate grade or model a transfer structure.
- **Export view** downloads the active stack, parking or residential plate, or section SVG with the scheme revision. It does not export a dedicated apartment drawing sheet.

The facility now emits bounded stall footprints using ground-scaled module dimensions. The module count cannot exceed the garage claim across levels. The preview lists engine claims, drawn modules, and graph links separately. The access overlay highlights modeled graph relationships, not a verified vehicle trajectory. Underwriting supply policy is unchanged.

Local fixture QA: 1710 Meharry retains 52 surface stalls with no garage. 535 Main shows separate garage floors and selectable stall modules. The podium regression fixture verifies grade-level portal association, bounded garage modules and floor ordering. Before enabling by default, validate a real podium candidate with a full surveyed access path, solve garage obstructions and maneuvering, and add actual level-specific apartment and core geometry. No Meharry podium alternate, code signoff, or resident route is implied by the preview.

## Connected parking layout update

The gated stack now searches two garage orientations and several aisle placements in ground feet. It only places a stall when its full rectangle and local aisle segment fit the slab. Cross aisles reserve their own width before striping. The reported drawn count excludes disconnected rows. When available and reconciled, the engine allocation by level is shown beside the drawn count. The concept still uses the inferred garage slab and excludes no unmodeled structural or pedestrian obstructions.

Chromium replay of saved concepts:

| Parcel | P1 drawn / reported | B1 drawn / reported | Before |
|---|---:|---:|---:|
| 1515 5th Ave N | 273 / 273 | 365 / 365 | 76 / 76 drawn by level |
| 2700 Charlotte Ave | 62 / 162 | 62 / 216 | 26 / 26 drawn by level |

The browser counts matched the geometry. Floor isolation also passed. The new view intentionally does not feed generated garage modules into underwriting or show an invented ramp as a connection. The saved records lacked portal and ramp geometry suitable for replay, so road and basement access remain unresolved. These are drawn concept modules, not confirmed operating supply.
