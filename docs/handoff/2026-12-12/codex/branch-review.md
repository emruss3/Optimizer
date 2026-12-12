# Branch review on 2026-12-12

Compared full history against `a55fb871` on main. These three branches had zero additional commits. Their remote tips matched their merged pull requests. They were deleted together with a check that each tip was unchanged.

| Removed branch | Last commit | Landed in |
|---|---|---|
| `cursor/price-drawn-homes-03da` | `3df06f96` | #555 |
| `cursor/page-does-not-freeze-03da` | `0cd11501` | #556 |
| `cursor/ledger-seen-553602-03da` | `a12b5552` | #566 |

## Superseded branch removed

Closed #552, `cursor/ground-mesh-step8-streets-9dd7`, contained three commits outside main. PR #569 (`f8ac1ca0`) covers their useful work. It implements the mapped street regions from `6dafd675` and supersedes the review note in `4e9afc67`. In `siteScene.ts`, it only clips matching drive polygons and drops the apron on a clipping error, covering the safeguard in `7f60d2d8`. The mapped street test in `groundStats.test.ts` checks street surfaces, heights and duplicate geometry with a different fixture. I removed the remote branch with its tip pinned to `7f60d2d8534362b050f4c877378a40a697562936`.

## Branches retained

The following branches have commits outside main. Some work may have landed in another form. Commit counts alone cannot establish that coverage.

| Branch | Commits outside main | Work to compare |
|---|---|---|
| `codex/home-package-completion` | 1 | Authored home renders, sheets and placement. See the adapted implementation in `b3eab7d7` |
| `codex/meharry-35-unit-egress-ledger` | 1 | Per-home egress and proposed west curb shift. Findings in `af6f1a60`, audit and test remain here |
| `codex/original-non-lanes-houses` | 1 | Three home designs and planner views. Compare #389 and the later catalog change in `01f19e8c` |
| `codex/parcel-lookup-latency` | 2 | Search indexes, superseded requests and trigram keys. Main has related indexes, but lacks the old check script and notes |
| `codex/photoreal-cycles-surface-fix` | 1 | Facade corners and alley connections. See `ead1f7dc` on main |
| `codex/west-heiman-turning` | 3 | Hybrid garage turns, site table and accessible parking modules. The accessible stall probe and `parkingSiteDataCount` helper are absent on main |

The six older Codex branches await the owner's decision. Open PR branches and unrelated Cursor work were excluded.
