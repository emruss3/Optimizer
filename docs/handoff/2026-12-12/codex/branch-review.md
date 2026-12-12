# Branch review on 2026-12-12

Compared full history against `a55fb871` on main. These three branches had zero additional commits. Their remote tips matched their merged pull requests. They were deleted together with a check that each tip was unchanged.

| Removed branch | Last commit | Landed in |
|---|---|---|
| `cursor/price-drawn-homes-03da` | `3df06f96` | #555 |
| `cursor/page-does-not-freeze-03da` | `0cd11501` | #556 |
| `cursor/ledger-seen-553602-03da` | `a12b5552` | #566 |

## Branches retained

The following branches have commits outside main. Some work may have landed in another form. Commit counts alone cannot establish that coverage.

| Branch | Commits outside main | Work to compare |
|---|---|---|
| `cursor/ground-mesh-step8-streets-9dd7` | 3 | #552 was closed. #569 covers mapped streets, but the clip-miss change in `7f60d2d8` needs the ground owner's review. |
| `codex/home-package-completion` | 1 | Authored home renders, sheets and placement |
| `codex/meharry-35-unit-egress-ledger` | 1 | Per-home egress and proposed west curb shift |
| `codex/original-non-lanes-houses` | 1 | Three home designs and planner views |
| `codex/parcel-lookup-latency` | 2 | Search indexes, superseded requests and trigram keys |
| `codex/photoreal-cycles-surface-fix` | 1 | Facade corners and alley connections |
| `codex/west-heiman-turning` | 3 | Hybrid garage turns, site table and accessible parking modules |

The six older Codex branches await the owner's decision. Open PR branches and unrelated Cursor work were excluded.
