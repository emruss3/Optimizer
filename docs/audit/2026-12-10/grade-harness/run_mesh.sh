#!/bin/bash
# Build the single ground mesh from captured plans and measure it against the grading plan. Usage: run_mesh.sh <tag> [plan ...]
#   tag    names the result folder: runs/<tag>/mesh_<plan>.json and mesh_<plan>.txt
#   plans  default: 2400 W Heiman St, 468 Ponder Pl, 2622 W Heiman St
#   REPO   the checkout to measure (default: the one this script is in)
#   OUT    where runs/<tag>/ is written (default: a folder under the temporary directory, so no results are committed)
# The vitest file is kept as mesh.test.ts.txt so lint and the test suite leave it alone; it is copied into the
# repository to run (it must sit there to import the app's code) and removed afterwards.
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO=${REPO:-"$(cd "$HERE/../../../.." && pwd)"}
TAG=${1:?tag}; shift || true
PLANS=${@:-sf550510 p659461 th667574}
T=$REPO/src/features/site-plan/__audit_tmp__/mesh
mkdir -p "$T"; cp "$HERE/mesh.test.ts.txt" "$T/mesh.test.ts"
trap 'rm -rf "$T"; rmdir "$REPO/src/features/site-plan/__audit_tmp__" 2>/dev/null || true' EXIT
cd "$REPO"
OUT=${OUT:-"${TMPDIR:-/tmp}/grade-harness"}
export GRADE_DIR="$HERE" GRADE_OUT="$OUT"
for p in $PLANS; do
  TAG=$TAG PLAN=$p npx vitest run src/features/site-plan/__audit_tmp__/mesh/mesh.test.ts 2>&1 | grep -vE "^\s*$|RUN|stdout|Test Files|Start at|Duration| ✓ " | head -60
done
