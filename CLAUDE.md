# Standing rules for this project

These are the owner's rulings. Do not change them without the owner saying so.

## The goal is to max out units on the site

Owner, 2026-12-10: "The goal is to max out units on the site." ... "Save that in memory. We keep changing it."

- Every engine and every view works toward the most homes the site can hold by right.
- When two numbers for one plan disagree (drawn, fitted, priced), fix the lower one upward: make the plan draw and fit the
  maximum, then price what is drawn. Do not tie numbers out by accepting the lower count.
- A preference never caps homes. Only what the code or the physical site requires may limit the count: zoning and
  the legal unit cap, required parking (not a market parking target where the code requires none), fire and building
  code, floor plates that really fit, grading that can be built.
- When something does limit the count, say what it is and how many homes it costs.

## Work goes to live, and is checked on live

Owner, 2026-12-10: "continue and push to main"; "You need to be looking at the live site, not just the code";
"Add 'to live' advice to memory."

- Finished work is pushed to `main`, which deploys the live site (optimizer-omega-three.vercel.app). Work sitting on a
  branch or in a scratch folder is not done.
- Audit and verify on the live site, not only in the code or a local copy. After a change deploys, look at it on live and
  say what was seen.
- A check that tests the live engine (CI `solver-floors`) is not noise: read it on every pull request and report a
  failure or a change in its numbers.
- The live database is small and shared with the owner's own use. Automated runs against live go one at a time; never
  several agents generating plans at once.
- Say plainly what is on live, what is merged but not yet seen on live, and what is only in progress.

## The grading plan is the basis

Owner, 2026-12-10: "The grading plan should be the basis for the 3D model ground." ... "If the grading plan doesn't
align with somethign, we need to fix it. Tht's what should drive the sitework cost in the financials."

- One grading plan per site: street profiles, pads, walks, tie-in slopes, walls, cut and fill.
- The 3D ground is that plan. A surface drawn off it (lifted, smoothed, stitched between points) is a defect.
- Site-work cost comes from that plan and the quantities drawn on it: earthwork, walls, excavation for below-grade
  levels, paving, curb, walks, utilities, disturbed area. An allowance is used only where nothing is drawn, and is
  labelled as one.
- When the Grading tab, the 3D, the takeoff or the financials disagree with the grading plan, fix the thing that
  disagrees. If the grading plan itself is wrong (a garage graded as a surface lot, a floor below ground with no
  wall), fix the grading plan, and the rest follows.
