# Live solver and saved-option verification

December 9, 2026. Live acceptance rerun against production data with persistence disabled for the solver requests. No saved project or option was edited. The two floor checks below remain red.

| Case | Production result | Required next check |
| --- | --- | --- |
| `480089`, 619 N 5th St | Both seed and search refuse apartments and suggest a house. The search case's compiled envelope is 8,039 SF with 31.4 ft maximum inscribed width against 67.3 ft required. It returns `unbuildable_depth`. The floor expects the older `unbuildable_area` classification, justified by a 3,752 SF envelope. | Trace how the design setbacks and geometry basis changed. Keep the single-family suggestion and quantitative refusal proof. Do not relabel the result or weaken the assertion to make CI green. |
| `553450`, 2600 W Heiman St | Seed has 71,630 GSF. Deep search returns 102,911 GSF against the 134,850 GSF external maximum, or 76.3% against the 96% floor. The solver displays 98.5% because its context target is 104,500 GSF. Its own trace identifies a parking-land clamp and impervious-coverage binding. The winning candidate is three five-story bars with 86 units and 133 reported stalls against 129 required. | Trace the 30,350 GSF target gap in max buildout, context and final geometry. Try a feasible alternative under the same parking, access, grading and coverage constraints. Do not change the denominator or floor to hide the shortfall. This is the apartment control, not the 2700 W Heiman for-sale export case. |

The other fixed live controls passed, including the Meharry capture floor and the 2400 W Heiman subdivision floor. The rotating live cohort was advisory.

## Meharry Option 20

The production archive record still has the original context, 35 apartments, 32,375 GSF, 49 stalls, and stored building, parking and drive geometry. The former open path re-ran today's generator with the old context. The option guard correctly rejected the earlier 56-stall result.

This candidate confirms the saved row through its existing authenticated read, then uses the already captured response and parcel/frontage frame. The same geometry and drawing-revision gates still apply. Local verification maps 35 apartments and 49 stalls back to `7328defd`, checks zero-overlap validation, and refuses a denied row or a mismatched context, revision or parking count. No solver rerun or saved-record write is needed to reopen the archive.

The modeled concept reaches 35 interior route checks on the captured floor layout, but the original site discharge still fails the modeled exterior route screen. The separate graded concept has proposed routes and an unverified public tie. Reopen and inspect Option 20 in an authenticated deployment before marking the application replay live-verified. Do not use the alternative's economics or discharge geometry as the saved option's evidence.
