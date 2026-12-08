# West Heiman rendering verification protocol

Use a WebGL-capable reference desktop and an unchanged browser profile. Record
viewport, pixel ratio, GPU/driver, imagery mode, app SHA and exact plan revision
for each run. Test West Heiman 553450 and a larger plan, with no paid AI jobs.

1. From a fresh visit, record the planner's design-settled and pricing events.
2. Open 3D and wait for the first actually painted frame. Use the
   3d-view-open and 3d-first-frame timeline entries, not the spinner dismissal.
3. Open Aerial and Street. Save matched frame captures and record any
   unavailable camera or fallback. Orbit with the same drag length and speed;
   capture the 3d-orbit-sample frame count, response delay and frame times.
4. Open Documents. Record deck-model-capture-settled, switch revisions before a
   capture finishes, and verify that no stale image is attached. Exercise the
   model-view retry on a failure. The pricing label and generated export must
   stay bound to the selected revision.
5. Repeat five cold and five warm times for each site, reporting the individual
   runs and excluding no failed load silently. Report frame percentiles with
   sample counts. Use more sessions for a stable session-time p95. Compare the
   same provider/context mode, exact camera and light before and after each
   visual change.

No GPU run or visual improvement has been established by the test suite.
The browser used for the West Heiman audit reported that 3D was unavailable.

The fixture battery can take the instrumented orbit path and street-arrival
frame with `ORBIT_SAMPLE=1`; `BATTERY_URL` can point it at the test app. It
retains failed observations instead of assigning a render time to a screen
that never painted. Local browser attempts are not a desktop GPU baseline.
