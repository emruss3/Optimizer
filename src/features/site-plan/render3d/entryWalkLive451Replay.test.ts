import { expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';
import { planRevision } from '../scene/buildScene';
import { buildMassingData } from '../ui/massingData';
import { gradeMassingSite } from './terrain';
import { ENTRY_WALK_BUDGET_MS, ENTRY_WALK_MAX_POPS } from './entryWalk';

/**
 * Live 451 Ponder apartments, planRevision 823c9300 (156 homes / 165 stalls /
 * parkingStatus verified), captured from optimizer-omega-three.vercel.app.
 * Pins GRD-8 to the live geometry — not the older harness p659512 (200 stalls).
 *
 * Before the drive-soft reachability fix: 0 of 3 connected, "No protected corridor"
 * on every door (same as the live Grading list). After: ≥1 connected; homes stay 156.
 */
it('live 451 plan 823c9300 connects a door walk without cutting homes', () => {
  const planPath = path.resolve('docs/audit/2026-12-10/grade-harness/plans/p659512-live-823c9300.json');
  const cap = JSON.parse(fs.readFileSync(planPath, 'utf8')) as {
    elements: Parameters<typeof buildMassingData>[0];
    opts: Parameters<typeof buildMassingData>[1];
    meta: { liveSchedule: { units: number; stalls: number; status: string }; livePlanRevision: string };
  };
  expect(planRevision(cap.elements as never, cap.meta.liveSchedule as never)).toBe('823c9300');
  expect(cap.meta.livePlanRevision).toBe('823c9300');

  const homes = cap.elements
    .filter(e => e.type === 'building')
    .reduce((n, e) => n + (Number(e.properties?.planUnits) || 0), 0);
  const stalls = cap.elements.reduce((n, e) => n + (Number(e.properties?.stalls) || 0), 0);
  expect(homes).toBe(156);
  expect(stalls).toBe(165);
  expect(ENTRY_WALK_BUDGET_MS).toBe(2500);
  expect(ENTRY_WALK_MAX_POPS).toBe(8_000);

  const data = buildMassingData(cap.elements, cap.opts);
  expect(data.entrySite?.entries).toHaveLength(3);

  const grade = gradeMassingSite(data, {
    entryWalkBudgetMs: 30_000,
    entryWalkMaxPops: ENTRY_WALK_MAX_POPS,
  })!;
  const connected = (grade.entries ?? []).filter(e => e.state === 'connected');
  expect(connected.length).toBeGreaterThanOrEqual(1);
  expect(grade.entries).toHaveLength(3);
  // Frontage strip still reports a parking-edge gap (same live "Gap remains" finding).
  expect(grade.frontageWalkGaps).toBeGreaterThanOrEqual(1);
  expect(homes).toBe(156);
}, 180_000);
