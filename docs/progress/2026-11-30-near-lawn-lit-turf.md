# Near lawn: lit turf with an edge, not a black mat (audit 664146b, item 2)

2026-11-30 · local Cycles (Blender 4.5.17 LTS, CPU, 4 threads), Meharry historical control
(geometry revision de87f8d2)

## Daylight exposure and colour check first

Measured on the proof's native 3840×2160 street frame. Exposure, sun, curb, drive, terrain and camera were held fixed.

| Patch | Linear luminance | ÷ sunlit walk |
| --- | --- | --- |
| Sunlit concrete walk (control) | 0.400 | — |
| Far lawn: the photographed turf alone | 0.256 | 0.64 |
| **Near lawn: 300 blade clumps per m²** | **0.048** | **0.12** |

Sunlit turf is about half the albedo of the concrete beside it. The exposure was right; the blade clumps were not. Overlapping clumps buried the lit turf in their own shadow.

## Change (worker only, so this is a same-GLB, same-camera A/B)

- **Turf base:** the photographed turf, at its true size with its normal map, now carries the lawn.
- **Edge blades only:**
  - Blades are kept to a seeded band at each visible lawn edge: where the grass meets a curb, walk or drive.
  - An edge is found by coverage, not by the lawn polygon, because lawns run on under the pavement in the model.
  - A sample is an edge when a probe 0.3 m away (six directions) is under pavement or off the lawn.
  - Each edge sample gets a tuft of 3 clumps; 29,878 clumps in all, against hundreds of thousands before.
- **Turf colour:** the turf is painted sunlit-lawn green (sRGB 104,130,60, albedo about 0.19) instead of the sheet's pale plan colour (146,154,111).
  - AgX "Base Contrast" desaturates it in the output. Lowering the albedo, rather than adding saturation, is what kept the green.

## Result

| Patch | Before | After |
| --- | --- | --- |
| Near lawn | 0.048 (sRGB 55,58,45) | **0.242 (126,137,98)** |
| Near lawn, left strip | 0.088 | 0.206 |
| Sunlit walk (control) | 0.400 | 0.399 |

The lawn-to-walk ratio went from 0.12 to 0.61.

Files:
- `2026-11-30-meharry-lawn-ab-100pct.jpg`: 640×360 at 100%, before above, after below.
- `2026-11-30-meharry-lawn-ab-wide.jpg`: the whole near foreground, at half size.

The region render (1940×660 of the 4K frame, 64 samples) took 161 s, including lawn set-up.

## Open

- **Stray tufts:** a few dark leafy clumps still drift a little into the lawn from the edge. One of the three Poly Haven clump assets reads dark at this sun angle. The next step is choosing among those assets, not changing density.
- **Second shot:** a separately labelled art-directed shot, to cut down the empty pavement foreground (item 2, second half), is not made yet.
