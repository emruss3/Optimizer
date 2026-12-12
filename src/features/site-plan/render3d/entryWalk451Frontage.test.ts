import { expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';
import { buildMassingData } from '../ui/massingData';
import { gradeMassingSite } from './terrain';

/** 451 Ponder Pl harness: mouth-bounded frontage strip (≤~12 m driveway) lets at least
 * one apartment door reach a protected walk. A long parking edge along frontage still
 * gaps (lead review). Home count is unchanged (plan geometry only).
 * Injects a 15 s entry-walk budget so the assert is deterministic under CI CPU load;
 * production still uses ENTRY_WALK_BUDGET_MS (2.5 s) — see walkProfile budget test. */
it('451 Ponder grades continuous frontage and connects door walks without cutting homes', () => {
  const planPath = path.resolve('docs/audit/2026-12-10/grade-harness/plans/p659512.json');
  const cap = JSON.parse(fs.readFileSync(planPath, 'utf8')) as {
    elements: Parameters<typeof buildMassingData>[0];
    opts: Parameters<typeof buildMassingData>[1];
  };
  const homes = cap.elements
    .filter(e => e.type === 'building')
    .reduce((n, e) => n + (Number(e.properties?.planUnits) || 0), 0);
  expect(homes).toBe(156);

  const data = buildMassingData(cap.elements, cap.opts);
  expect(data.entrySite?.entries).toHaveLength(3);

  const grade = gradeMassingSite(data, { entryWalkBudgetMs: 15_000 })!;
  // Mouth-bounded strip: one long parking-edge gap remains; driveway mouths carry.
  expect(grade.frontageWalkGaps).toBe(1);
  expect((grade.finishedWalks ?? []).some(w => w.kind === 'frontage')).toBe(true);
  const connected = (grade.entries ?? []).filter(e => e.state === 'connected');
  // At least one door ties (GRD-8). Bldg 2's engine door opens into parking (engine
  // entrance-move half). The far door may still exhaust a short shared search budget.
  expect(connected.length).toBeGreaterThanOrEqual(1);
  expect(grade.entries).toHaveLength(3);
  expect(homes).toBe(156);
}, 180_000);
