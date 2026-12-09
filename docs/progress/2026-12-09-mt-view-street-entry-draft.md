# Mt View street-entry draft

From the 5525 Mt View Road Site Planner for parcel 660125, choose **Street-entry draft**. It is a read-only, unpriced review overlay, not a selected or saved option. It cannot write the current project, change the option's pricing case, or generate a package for the draft. Closing it returns to the same option.

Draft 8108ff30 uses captured geometry from c2129126, Metro's mapped parcel frontage, and the captured existing DEM. Both entries connect to the same modeled frontage strip. No off-site sidewalk or vehicle crossing is asserted. The plan and longitudinal sections use the same compiled walk surfaces as the 3D review. A WebGL failure leaves the sections available.

| Entry | Walk | Maximum running | Maximum cross | Door | Modeled sidewalk |
|---|---:|---:|---:|---:|---:|
| A | 32.8 ft | 1.53% | 0.33% | 603.89 ft | 603.70 ft |
| B | 31.4 ft | 3.72% | 1.46% | 605.21 ft | 604.76 ft |

The review concept draws 32 proposed homes and 48 stalls. Unit fit and parking eligibility are not verified. Maximum modeled cut is 18.7 ft. The private drive grades to the captured frontage datum, but still needs the public connection verified. Keep the existing option and its published receipt separate. The previous live workbook, PDF and PowerPoint audit pinned c2129126 and Base case 639ce5d4, not this new geometry.

Run the unit/geometry tests and the browser runner `scripts/visual-battery/audit-parcel-review.mjs` with `AUDIT_PARCEL=mt-view AUDIT_MT_VIEW_DRAFT=1 AUDIT_MT_VIEW_DRAFT_ONLY=1`. Repeat with `AUDIT_WEBGL=software`, `disabled`, and `context-loss`. The runner verifies the draft label, both profiles, both 3D routes when available, and return to the original option.
