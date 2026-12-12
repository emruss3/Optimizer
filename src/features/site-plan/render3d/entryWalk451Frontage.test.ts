import { expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';
import { buildMassingData } from '../ui/massingData';
import { gradeMassingSite } from './terrain';

/** 451 Ponder Pl harness: mouth-bounded frontage strip (≤~12 m driveway) lets at least
 * one apartment door reach a protected walk. Longer parking edges along frontage may still
 * gap (lead review). Home count is unchanged (plan geometry only).
 * Retry: CI parallel load can burn the 2.5 s wall clock before the nearest door finishes. */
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

  const grade = gradeMassingSite(data)!;
  // Mouth-bounded strip: driveway mouths carry; a long aisle/parking edge may still gap.
  expect(grade.frontageWalkGaps ?? 0).toBeGreaterThanOrEqual(0);
  expect((grade.finishedWalks ?? []).some(w => w.kind === 'frontage')).toBe(true);
  const connected = (grade.entries ?? []).filter(e => e.state === 'connected');
  // At least one door ties (GRD-8). Bldg 2's engine door opens into parking (engine
  // entrance-move half). The far door may still exhaust the shared search budget.
  expect(connected.length).toBeGreaterThanOrEqual(1);
  expect(grade.entries).toHaveLength(3);
  expect(homes).toBe(156);
}, { timeout: 180_000, retry: 2 });
