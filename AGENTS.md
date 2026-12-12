# Codex assignments for the Optimizer audit

When working through the audit backlog, read [CLAUDE.md](CLAUDE.md) first, then the
[Codex handoff](docs/handoff/2026-12-12/codex/CODEX_HANDOFF.md). Use
[#608](https://github.com/emruss3/Optimizer/issues/608) and its latest owner updates
for current assignments and status. Check both the original list and the
[ranked audit](https://github.com/emruss3/Optimizer/issues/608#issuecomment-7655368959).

## Keep the work moving

- Use all available agent slots while there is independent, authorized work.
  Give each agent a distinct task, test or review. Use separate worktrees for edits.
- As each agent finishes, check its evidence and immediately assign the next
  available Codex item. Keep moving while other agents work or CI runs.
- If an item needs another owner, a decision or access, record the dependency
  in #608 and move to the next item. Revisit it when the dependency clears.
  Continue until all Codex items are complete or every remaining item is blocked.

## Protect ownership and verify completion

- Before each assignment, read #608 again. Work on Codex rows or claim an
  unowned row first with owner, open state and branch or PR. Reload before
  saving, edit only the Codex line and request any handover in a comment.
- Keep one branch and PR per task. Review the changes independently and
  follow the repository checks, including the solver results.
- **Run live checks one at a time across all agents.** Announce each check first.
  Keep parallel tests offline. Leave engine and database changes to the engine owner.
- Mark a row done only after the change is on main, remeasured and verified on
  the deployed site. Record the PR, build, measurements and result in #608.
