#!/bin/bash
# Re-run the slice E ground-surface measurements. Usage: run_measure.sh <tag> [plan ...]
#   tag    names the result folder: runs/<tag>/ (use e.g. "before" and "after")
#   plans  default: all eight captured plans (plans/*.json)
# The vitest file is kept as measure.test.ts.txt so lint and the test suite leave it alone.
# It copies the vitest file into the repo (it must sit there to import the app's code), runs it per plan in both looks,
# removes the copy, and writes runs/<tag>/m_<plan>_<look>.json and runs/<tag>/tables.md.
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO=${REPO:-"$(cd "$HERE/../../../.." && pwd)"}
TAG=${1:?tag}; shift || true
PLANS=${@:-sf682644 sf550510 sf680001 th667574 mf553602 p659461 p659512 mf660125}
T=$REPO/src/features/site-plan/__audit_tmp__/grade
mkdir -p "$T"; cp "$HERE/measure.test.ts.txt" "$T/measure.test.ts"
trap 'rm -rf "$T"; rmdir "$REPO/src/features/site-plan/__audit_tmp__" 2>/dev/null || true' EXIT
cd "$REPO"
export GRADE_DIR="$HERE"
for p in $PLANS; do for l in review rendering; do
  TAG=$TAG PLAN=$p LOOK=$l npx vitest run src/features/site-plan/__audit_tmp__/grade/measure.test.ts 2>&1 | grep -E "parts|rror|FAIL|×" | head -4
done; done
cd "$HERE"; python3 tables.py "runs/$TAG" && echo "tables: $HERE/runs/$TAG/tables.md"
