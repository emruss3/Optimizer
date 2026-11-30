# Apartments: buildings along the whole street (g65), 2026-11-29

Follows `2026-11-29-mf-site-balance.md` (g64).

## Correction

The g64 note said a street-frontage check was still to add. One already existed (`buildings_face_streets`, 40% of the
street within reach of a building). The fault was in the drafter: each building row held one bar of at most 300 ft, so a
600-ft frontage was half empty and still passed.

## What changed (live)

- `mf_frontage_drafter.bar_row_fill`: a building row holds as many bars as fit, `bar_gap_ft` apart (25 ft, the figure
  `fn_mf_solve_core` uses). Drawn as a second candidate per street beside the one-bar layout; the design checks choose.
- Between drafter candidates: one that breaks a site-balance rule loses first; then homes; then failed checks; then the
  share of street faced by buildings; then floor area.
- The drafter no longer lowers buildings past the open-land share (no measured effect on the test set).
- `fn_mf_engine_md5` now covers the drafter and site-balance settings, so a settings change refreshes saved picks.

## Test: 68 parcels, first plan

| | Before g64 | g64 | g65 |
|---|---|---|---|
| Homes | 3,967 | 3,919 | 3,967 |
| Failed checks (new list) | 127 | 98 | 91 |
| Plans with no failed check | 29 | 29 | 31 |
| Over-paved plans | 16 | 7 | 6 |
| Plans short of open land | 20 | 11 | 10 |
| Average time | 2.6 s | 2.5 s | 2.9 s |
| Slowest | 7.4 s | 7.5 s | 11.6 s |

Six first plans changed from g64 to g65; none lost homes or gained a failed check.

## 5500 Centennial Blvd

![three versions](img/2026-11-29-centennial-g65.png)

205 homes, 263 stalls, 4 storeys, 34% paved; both streets now have buildings along them (anon, 8.7 s).

## Not done

- The third building there is a short stub in the corner, and about a third of the site is one leftover green.
  More homes on it would need parking beyond the pavement share, or a structure.
- Amenity space has no sized requirement: the solver brief's `min_open_space_pct` is empty for this zoning and approved
  plans have no amenity traced. It needs a source before the drafter can place one.
- The slowest first plan is now 11.6 s.
