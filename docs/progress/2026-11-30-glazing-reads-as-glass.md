# Upper-floor glass: from painted to glass (audit 664146b, item 1)

2026-11-30 · local Cycles (Blender 4.5.17 LTS, CPU) and the live view on the local fixture app

## Cause

The audit read the upper windows of the Meharry still as "painted": uniform blue panels.

The scene already models a window properly in the infill style:
- wall sections around each opening;
- the frame set 0.16 m back;
- a room recess behind the glass, whose back wall is 0.655 m behind the pane;
- roller shades in about one pane in four.

It did not show for two reasons. Both were found by ray-casting the proof's own GLB behind each pane.

1. **The worker made thin glass a mirror when seen from the back.** The panes face into the building, so the camera always sees their back faces.
   - Cycles' Fresnel node treats a back face as the inside of a solid and uses 1/IOR. Past about 42° that is total internal reflection, so Fresnel = 1.
   - From the street almost every upper pane is past 42°, so each one mirrored the sky. Only the closer, more head-on lower panes let anything through, which is why they showed tree colour.
   - **Fix:** `render_job.py` feeds the node an IOR already inverted on back faces. Thin glass now reflects about 4–10% from either side.
2. **The room was too dark to read.** Walls, floor and ceiling all used the window backing colour (about sRGB 96).
   - The recess now has mid-toned walls (about 150), a lighter ceiling (about 175) and a darker floor.
   - A paler room (about 215) read as an empty lit box in the A/B, so it was rejected.
   - The flat backing used where there is no room behind the glass stays dark, so those panes never read as drawn white blinds.

For the other apartment styles (mansard, modern, farmhouse), which put windows on a solid mass, the upper storeys now get a cladding skin 0.14 m proud of the windows, as the ground storey's masonry already had. Every opening becomes a true recess, with jambs, a head and a sill in the wall's own material.

## Evidence

`2026-11-30-meharry-glazing-ab-100pct.jpg`: the same 640×380 region at 100% of the native 3840×2160 street frame (Meharry historical control, geometry revision de87f8d2, 64 samples). Each panel was rendered with the new `--region` option.

| Panel | What changed | Read |
| --- | --- | --- |
| 1 | Baseline: the proof GLB as rendered on 11-29 | flat sky mirror in every pane |
| 2 | Fresnel fix only, same GLB, same camera (a pure optical A/B; mean change 21.2/255 over 26% of pixels) | each pane shows its room: shadowed jambs, sun patches across the side walls, shades at different heights |
| 3 | Fix + mid-toned room palette (a re-export of the same geometry: camera framing shifts a few pixels) | rooms a little lighter and warmer; variation follows position and sun, not random colour |

`2026-11-30-meharry-mansard-reveal-live.jpg`: the live view, Street preset, mansard style, same pose, before and after the upper-storey reveal (mean change 2.2/255 over 6.5% of pixels, on the openings).

## Not done yet

- **Distant windows:** the live view's cheap representation for distant windows was not changed or tested on the light tier.
- **Live view, infill style:** this already draws clear glazing over the recess; only the room palette changes there.
- **Lawn and foreground (item 2), current live plan (item 3), production worker (item 4):** open.
