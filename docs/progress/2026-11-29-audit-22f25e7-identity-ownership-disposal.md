# Audit 22f25e7: identity, ownership, pass disposal, nearby search, and two image experiments

2026-11-29 · PRs 256 (merged) and 257

## Shipped

| Audit item | Change | Proof |
| --- | --- | --- |
| P1 plan ID misses schedule-only changes | `planRevision` = geometry + element quantities + reported schedule (units, stalls, parking verified/needs-verification). The geometry-only `revision` still keys the camera and view memory. | `scene.test.ts`: 30/47 → 35/65 on the same elements gives a new plan revision with the same geometry key. A status-only change gives a new revision. A saved plan reopened from JSON matches. |
| P1 housing-asset-only changes | `appearanceRevision`: the scheme's design, plus each home's design, asset version and mirror. Keys the 4K panel and the render job (`appearance_revision`). | `scene.test.ts`: an asset-version or mirror-only change gives a new appearance revision with the same geometry key. |
| P1 ownership on explicit acts | 3D image, photoreal and the 4K panel dispatch `pp:plan-exported`, as the sheets do. The workspace marks the plan as the user's. | `planOwnership.test.ts` |
| P1 held offer binding | The deep-search offer is bound to parcel + request sequence. It is cleared when a new competition starts, dropped if stale, and marked on the sheet only after the render resolves. | `planOwnership.test.ts`: parcel change, new competition, option switch, retry, rejected. |
| P1 disposal of passes | three's `EffectComposer.dispose()` frees only its own targets. Passes are now disposed one by one (GTAOPass alone holds 3 targets, 2 textures and 4 materials). Both chains are built together, and a partial failure frees what it made. | `composerLifecycle.test.ts`. Live Meharry, full tier, DPR 1.25: both chains built, 1457×820 4× half-float, settle step unchanged at 0.53/255. |
| P2 nearby search | Street tokens match whole words only ("W HEIMAN" ≠ "W HEIMANN ST"). A failed lookup is reported with a retry. Nearby numbers are labelled "not a match". | `parcelSearch.test.ts`, `ParcelSearchBox.test.tsx` |

## Image experiments that were not shipped (pure visual A/B, geometry unchanged)

Fixture: Meharry historical control, revision 671ac1a3. Worker street camera, 48 samples, same job.

1. **Upper glazing (worker `glass` slot).** Three variants were tried:
   - a room and blinds shader with no coat;
   - the same, retuned, with the coat restored;
   - per-pane room darkness only.

   None was clearly better than the existing material. The variants with blinds read as grey panels; the darkness-only variant read as uniform dark grey and lost the sky reflection. A pane is a single flat surface. The kit already gives each pane its own room colour and sets it 4 inches behind a proud frame. The flat look at 4K is facing panes reflecting open HDRI sky with nothing nearby, so the next lever is scene content or camera, not the shader. The same shader in the live view changed nothing measurable on the subject building (mean 0.54/255, noise), so it was reverted too.
2. **Near lawn.** Cutting blade clumps from 300 to 90 per m² lightens the lawn but lets bare ground show in patches (weedy, not mown). Overlap is not the whole cause; the blade shading is. An earlier translucency test made it darker (15.4 → 12.2). Unresolved.

## Measured but not yet on hardware

- The moving composer's GPU cost was measured only on software GL. Full and integrated GPU numbers remain open.

## Blocked / owner-side

- Finished 4K from the product button: needs a deployed GPU worker. The local path is proven (see `2026-11-29-render4k-local-proof.md`).
- The Lanes canonical parcel IDs: needs a sourced list.
