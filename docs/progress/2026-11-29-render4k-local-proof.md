# render4k: first native 4K still from the product's own scene (local proof)

2026-11-29 · rendering brief 11-29, PR 4

## What was run

- App: local dev build on main (after PR 254), against the committed fixture store (mock Supabase).
- Fixture: 1710 Meharry Blvd, ogc_fid 488278. This is the **historical control**, not the audited production plan:
  scene revision 671ac1a3, 30 apartments, 52 stalls, 54,244 gross sf, 1 building of 4 stories. The production plan
  audited on 11-29 (35 apartments, 61 stalls) is a different revision and must not be compared as the same plan.
- Export: `node scripts/render4k/export-job.cjs out/meharry 488278 "1710 Meharry Blvd" RM20`
  (1,077 meshes, 49 MB GLB, cameras street, drone and approach).
- Worker: `scripts/render4k/render_job.py` under Blender **4.5.17 LTS** installed as `bpy` (Python 3.11), CPU, 4 threads.
  The render kit (Poly Haven, CC0, kit-2) was present, so the daylight preset used photographed materials for asphalt,
  brick, concrete, grass, plaster, shingle and siding.

## Results

| Check | Result |
| --- | --- |
| Worker checks | passed |
| Projection parity at 1920x1080, 50 building-corner anchors per camera | street 0.006 px, drone 0.007 px, approach 0.134 px worst error (tolerance 2 px) |
| 960x540 street, 48 samples, before the lawn fix | 841 s total, 781 s before tracing |
| Same, after the lawn fix (PR 255) | 94 s total, 26 s before tracing; mean pixel difference 0.22/255 |
| **3840x2160 street, 64 samples (adaptive 0.025), OpenImageDenoise** | **945 s total** (27 s set-up), 3840 x 2160 pixels |

Files: `2026-11-29-meharry-cycles-street-1920.jpg` (the native still, scaled to 1920 for the repo) and
`2026-11-29-meharry-cycles-4k-crops-100pct.png` (four 640x360 crops at 100% of the native still).

## Read at 100% (final still only; the live view was not part of this check)

- Holds: brick texture and coursing at the entry; entry glazing with mullions and reflections; planting beds seated on
  the ground; the car on its tyres with a contact shadow and no gap; curb stop and sidewalk edge.
- Fails: **upper-floor windows read as flat dark blue** (no reflection, no depth) — a hard failure in the brief.
  **The near lawn is close to black** — too dark, the opposite of "neon turf". Large empty foreground of pavement on the
  street camera (composition, PR 3).

## Still blocked

Finished 4K from the product's button needs a deployed GPU render worker (owner-side). The local path is proven end to
end; at 4 CPU threads a native 4K still takes about 16 minutes at 64 samples.
