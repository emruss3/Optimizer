# Visual QA battery — and the pre-merge Battery Gate

Screenshots the reference parcels (2600 W Heiman 553450 · 2622 W Heiman
667574 · 1200 W H Davis 669046 · 1710 Meharry 488278 · the SF-suggestion,
commercial and subdivision parcels · 535 Main St 469303, the Texas wrap
since 2026-10-07) in 2D + 3D by driving the real app headlessly
(Playwright + Chromium), and — in ASSERT mode — machine-checks each parcel
against `expectations.json` so the battery can gate merges (audit
2026-07-21, Ordered Path item 2).

## The gate (`.github/workflows/battery-gate.yml`)

Every PR runs **fixture mode**: `fixtures/mock_store.json` (committed REAL
server responses) is replayed through the real client — mapper →
zero-overlap validator → render — and the job fails if any parcel violates
its expectation:

- `"mode": "server-plan"` — the SERVER plan must render (lineage
  `solvedBy: server`, no `server-plan-rejected` violation) with capture ≥
  `minCapturePct`. **Floors only ratchet UP** — yesterday's numbers are the
  floor.
- `"mode": "honest-refusal"` — the committed response is known-defective
  (geometry): the gate asserts the rejection machinery fires LOUDLY
  (`server-plan-rejected` violation present) and the worker fallback
  renders. Flip the parcel to `server-plan` the moment the server output is
  fixed.
- `"mode": "subdivision"` (2026-09-03) — a subdivision-pattern parcel must
  render the NEIGHBOURHOOD the server drew (`fn_generate_subdivision`:
  through-streets on the long axis, rear alleys, whole lots, courts) with
  `subdivisionLots ≥ minLots` (floors ratchet UP), the expected `network`
  (`spine` / `ladder` / `grid`), ROW at or under `maxPctRow` of the land,
  the neighbourhood panel in the DOM, and no geometry-gate rejection.
  `minPctHazard` asserts the FEMA/NWI carve ran (v1.1); `requireGreenwayStop`
  asserts the streets STOP at a greenway (a cul-de-sac or a loop) and
  `maxCrossingFt` caps the held-out land they cross — a culvert, never a
  bridge on an assumed access (v1.2).

**The ritual**: a PR that changes server behavior must refresh the fixtures
(below) and raise the floors in the same PR. A solver improvement that
can't clear its own previous numbers doesn't merge.

**By-right subdivision (2026-10-27, gated 2026-11-03).** On an R / RS parcel
the client asks `fn_sf_v1_plan_app` first (the owner's routing rule) and
falls through to `fn_generate_subdivision` only when that RPC is unreachable.
Two parcels gate it: 4701 Bowfield Dr (682644, R8 loop, 34 lots) and 0
Martingale Dr (680719, the floodplain case: 0 lots by right; the battery then
presses the fill-scenario override and judges that answer on its own —
`sfV1Override: 'floodway'` on the parcel, `requireSfV1Override` in the
expectation: 145 lots, `flood.cut_fill_balance` admitted as failed, the pads
coloured by fill from the DEM, the ground-at-BFE line drawn). The mock keys
an override apart from the by-right call (`:{"flood":"floodway"}` after the
use, and `:floodway` for `p_flood`). 2400 W Heiman (R6) still carries no
`rpc:fn_sf_v1_plan_app:550510:` key, so it renders the legacy neighbourhood
and its expectation stands. Evidence: `__planEvidence.sfV1` (status, lots,
pattern, basis, flood hold, fails, tests, hasFlood, fillView, bfeContour).

**Engine g13 (2026-11-06).** Three parcels gate the new contract.

- **0 Union Hill Rd** (680001): the competition's best (the neighborhood,
  3 lots on 384 ft of street) takes the sheet from the default's 3 lots on
  699 ft. It is asserted as `requireSfV1.autoBest: {requested, why:
  'same_lots'}` against the panel's `data-why`.
- **6404 Eatons Creek Rd** (661661): the shared private drive, 5 lots,
  `more_lots`. `privateDriveNote` asserts the panel's sentence.
- **0 Hickory Bend Dr** (672526): a flood skip draws its hold. It is asserted
  as `heldLayer` plus `heldNote`.

`whyIncludes` checks the engine's `why` lines under the competition.

**Engine g14 (2026-11-09).** The hillside hold comes back as geometry
(`hillside_wkt`), so **4255 Brick Church Pike** (686430) gates the hatch
(`hillsideLayer`) and its line (`hillsideNote`: "The hillside hold takes
3.35 ac out") on a 0-lot answer beside the flood hold; **0 Hills Ln** (680391)
gates the competition's best at MORE lots (the grid's 17 over the default's 14
frontage lots, `autoBest: {requested: 'grid', why: 'more_lots'}`).

**Batch 4 (2026-11-09).** **0 Todd Preis Dr** (675099, RM9, 9.9 of 10.5 ac in
the SFHA): the competition skips for the floodplain while the multifamily
engine draws 94 apartments on it. The fixture gates the layout's `floodHold`,
the hold hatched over the plan (`holdOnSheet`) and the sentence
(`sentenceIncludes`); the apartments stay on the sheet because nothing else
draws.

The RM competition passes `th_budget_ms: 8000`, so its fixtures key on it:
`rpc:fn_sf_v1_candidates_app:<fid>::{"th_budget_ms":8000}`.

Nightly, **live mode** runs the same battery against the real backend
(fixtures can't see a solver regression) plus one random cohort parcel
(advisory) — enabled by the `BATTERY_SUPABASE_URL` /
`BATTERY_SUPABASE_ANON_KEY` repo secrets; it no-ops until they exist.

Evidence comes from a dev-only hook (`window.__planEvidence` in
`SiteWorkspace`): who solved the plan, the basis line, violation codes,
and capture — not pixel scraping. Screenshots + `results.json` upload as
workflow artifacts either way.

## Refreshing fixtures

For each battery parcel, store the RPC responses under keys
`rpc:<fn>:<ogc_fid>:<p_use|p_typology|''>` in
`fixtures/mock_store.json`. The functions the app calls:
`fn_compile_planner_context` (`multi_family`, `single_family`,
`two_family`), `fn_generate_mf_site_plan_v2` (`multifamily`),
`fn_massing_program`, `fn_max_buildout`, `fn_parcel_frontage`,
`fn_planner_neighbors`, `fn_mf_money`, `fn_resolve_permitted_uses`,
`fn_list_mf_candidates`, `get_parcel_by_id`, `fn_seed_parking`
(`multifamily`), `fn_plan_pattern` (`multifamily`), and — for the
sf-suggestion parcel — `fn_parcel_buildability`, `fn_generate_sf_seed`,
`fn_generate_sf_site_plan`; for the subdivision parcel
`fn_generate_subdivision` (key suffix empty: the default scheme passes only
`p_ogc_fid`). `fn_plan_pattern` and `fn_generate_subdivision` are one
vintage: the pattern's alignment verdict describes that generator, and the
pattern's `calibration` block is a snapshot of `subdivision_sweep` — harvest
all three after a sweep, never separately.

**Same-vintage rule (2026-07-28 lesson):** `fn_generate_mf_site_plan_v2`
and `fn_max_buildout` must be harvested TOGETHER — capture is
plan.gsf / max_buildout.max_gsf, and a stale denominator against a fresh
numerator red-flagged three parcels for a frontier drift that wasn't a
client regression. With database access:

```sql
select jsonb_build_object(
  'compile', public.fn_compile_planner_context(<fid>, 'multi_family', null),
  'massing', public.fn_massing_program(<fid>, 'multifamily'),
  'solve',   public.fn_generate_mf_site_plan_v2(<fid>, 'multifamily', 1, null, null, false,
             (public.fn_compile_planner_context(<fid>, 'multi_family', null)->>'context_id')::uuid)
);
```

then merge into the store JSON and update `expectations.json` (ratchet up).
Unknown RPCs 404 and log to `mock_misses.log` (recorder mode) — run the
battery once and harvest whatever it reports missing.

## Why a mock Supabase endpoint

The CI/agent sandbox blocks egress to supabase.co, so `mock-supabase.mjs`
serves the committed real responses. The pixels show genuine solver output
rendered by the genuine client; only the transport is synthetic. Table
reads return `[]`; auth returns no session.

**Signed in (2026-12-10).** The app makes no member-only read without a
session: saved plans (`site_plans`), the options list
(`fn_list_mf_candidates`) and the plan pattern (`fn_plan_pattern`) each
answered a signed-out visitor 401 on the live site, on every parcel open. The
fixtures are a member's answers, so the gate runs the battery with
`SIGNED_IN=1`: it stores a mock session in the browser before the app loads
(the mock answers `/auth/v1/user` for its token). Without it the battery
opens the app as a visitor: the plan-pattern panel is absent, so the full
gate sets `SIGNED_IN=1`. A second step runs 553450 and 550510 with
`GUARD_MEMBER_CALLS=1` and no session: those two must draw (capture floor,
lot floor) and must send no `site_plans`, `fn_list_mf_candidates` or
`fn_plan_pattern`. `SIGNED_IN=1` is for the fixture store only; a live
backend would refuse the mock token.

## Run locally

1. `node scripts/visual-battery/mock-supabase.mjs &` (defaults to the
   committed fixtures; `MOCK_STORE=...` to point elsewhere)
2. `.env.local`: `VITE_SUPABASE_URL=http://localhost:54321`, any anon key.
3. `npx vite --port 5199 &`
4. `ASSERT=1 SIGNED_IN=1 node scripts/visual-battery/battery.mjs`
   (`CHROMIUM_PATH=/opt/pw-browsers/chromium` in the agent sandbox;
   `SHOTS_DIR=...` to redirect output; `ONE_PARCEL=1` for the first parcel
   only, `ONLY_FID=<ogc_fid>` for one named parcel — iterating on a new
   fixture; `ALL_CONSOLE=1` for full console capture)

Outputs: screenshots, `console_errors.json`, and `results.json` (the gate
verdict per parcel).

### Mt View publication and browser recovery

The historical layout fixture for parcel 660125 is unchanged. It covers the
24-apartment / 27-neighborhood replay, not the later live 32-apartment and
30-townhome observations. The latter are recorded separately in
`fixtures/mt-view-dec08-publication.json`.

The crash on build `78af063` was reproduced with WebGL disabled and the
sale-comps map enabled. The source-mapped stack starts at the Mapbox
constructor in `finance/CompsMap.tsx`, mounted by `SaleComps` inside
`ForSaleFinancials`. The earlier 3D fallback and the search basemap are
separate surfaces. The comparable-sales table must outlive its map.

- Run `ONLY_FID=660125 ASSERT=1 NO_WEBGL=1 node scripts/visual-battery/battery.mjs`
  against the fixture app for the explicit 3D fallback and same-revision
  Financials, Documents, Compliance, and Planner navigation. This run checks
  fallback, independently of the historical layout-switch expectations.
- Run `ONLY_FID=660125 ASSERT=1 CONTEXT_LOSS=1 node scripts/visual-battery/battery.mjs`
  in a separate WebGL session. It loses the actual 3D canvas context after
  the first frame, verifies the interrupted state, then runs the same 2D and
  tab recovery checks. An unsupported renderer does not count as a pass.
- Run `ONLY_FID=660125 ASSERT=1 ORBIT_SAMPLE=1 node scripts/visual-battery/battery.mjs`
  on reference desktop GPU for initial readiness and a warm orbit sample.
  Use `SOFTWARE_WEBGL=1` only for a software-rendered replay. Do not report
  that timing as desktop GPU performance.
- Run `npm test -- src/features/site-plan/finance/publishScenario.test.ts` to
  parse PPTX slide XML and XLSX formula controls from the same detailed case.
  Its recorded takeoff quantities use local market fixtures, not a live
  finance RPC response. The file checks do not recalculate Excel formulas.
- Recalculate the downloaded workbooks and use `check-publication.py` with
  the matching PDF, `--pptx`, `--revision`, `--pages` and `--units` for
  each option. The PPTX check also validates the exported rental budget,
  senior loan, equity and displayed funding shares on one basis.

Before rollout, repeat the audit against a pinned candidate deployment.
Compare the current apartment and townhome revisions, test a changed
underwriting input, recalculate the downloaded workbooks, and test partial
or failed 3D under the same revision. Preserve the old fixture separately.

For the full current-program workflow use `node scripts/visual-battery/mt-view-release.mjs`
with `BATTERY_URL` set to the pinned candidate. Run `MT_WEBGL=disabled` at the
default 1366×900 and with `MT_VIEWPORT=wide` at 1920×1080. Add
`MT_VERIFY_OVERRIDE=1` to edit and restore the rental construction assumption
without saving it. `MT_WEBGL=context-loss` checks a real lost WebGL context.
`MT_WEBGL=hardware` records cold and warm intervals on an identified GPU,
rejects software renderers, and checks the 8-second p95 and 1-second warm
frame limits. `MT_WEBGL=software` is a separate advisory baseline. Keep each
run in a distinct `SHOTS_DIR` and compare the downloaded files with
`check-publication.py` after recalculation.
