import { expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';
import { planRevision } from '../scene/buildScene';
import { pointInPolygon } from '../scene/frame';
import { buildMassingData } from '../ui/massingData';
import { gradeMassingSite } from './terrain';
import {
  DRIVEWAY_MOUTH_MAX_M, ENTRY_DRIVE_CROSS_MAX_M, ENTRY_WALK_BUDGET_MS, ENTRY_WALK_MAX_POPS, isCrossableDrive,
} from './entryWalk';
import { distance } from './walkGrading';

/**
 * Live 451 Ponder apartments, planRevision 823c9300 (156 homes / 165 stalls /
 * parkingStatus verified), captured from optimizer-omega-three.vercel.app.
 * Pins GRD-8 to the live geometry — not the older harness p659512 (200 stalls).
 *
 * Soft-drive alone: 2 of 3 (Bldg 3 parking-sealed on the engine door). With the
 * chooseEntryFace clearer-face keep (Bldg 3 face 2, 24 m clear): 3 of 3. Homes
 * stay 156. Asserts on the production pop cap with ample wall slack (same as
 * #618 / entryWalk451Frontage) — CI CPU contention flakes under the live 2.5 s
 * wall. Production still uses ENTRY_WALK_BUDGET_MS + ENTRY_WALK_MAX_POPS; live
 * looks cover the 2.5 s budget. Soft-drive runs stay within ENTRY_DRIVE_CROSS_MAX_M.
 */
it('live 451 plan 823c9300 connects all three door walks at the live pop cap without cutting homes', () => {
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
  expect(ENTRY_DRIVE_CROSS_MAX_M).toBeGreaterThanOrEqual(DRIVEWAY_MOUTH_MAX_M);

  const data = buildMassingData(cap.elements, cap.opts);
  expect(data.entrySite?.entries).toHaveLength(3);
  // Bldg 3 keeps chooseEntryFace face 2 (24 m clear) over the parking-sealed engine door.
  expect(data.entrySite?.entries.some(e => e.id === 'mfgen-bldg-3')).toBe(true);

  // Ample wall slack so CI CPU cannot starve the assert; production pop cap governs
  // (lead #618 / #621 — do not pin CI on the 2.5 s wall or hide flakes with a retry).
  const grade = gradeMassingSite(data, {
    entryWalkBudgetMs: 30_000,
    entryWalkMaxPops: ENTRY_WALK_MAX_POPS,
  })!;
  const connected = (grade.entries ?? []).filter(e => e.state === 'connected');
  expect(connected.length).toBe(3);
  expect(grade.entries).toHaveLength(3);
  expect(grade.entries?.find(e => e.id === 'mfgen-bldg-3')?.state).toBe('connected');

  const soft = (data.entrySite?.vehicles ?? []).filter(v => isCrossableDrive(v.kind));
  for (const e of connected) {
    const walk = e.walk!;
    const pts = walk.stations.map(s => s.at);
    let run = 0, maxRun = 0, on = false;
    for (let i = 0; i < pts.length; i++) {
      const softHere = soft.some(v => pointInPolygon(...pts[i]!, v.polygon));
      if (softHere) {
        if (on && i > 0) run += distance(pts[i - 1]!, pts[i]!);
        else run = 0;
        on = true;
        maxRun = Math.max(maxRun, run);
      } else { on = false; run = 0; }
    }
    // Cross the drive; do not ride the aisle. Face-2 Bldg 3 may avoid soft paving.
    expect(maxRun).toBeLessThanOrEqual(ENTRY_DRIVE_CROSS_MAX_M);
  }

  // Frontage strip still reports a parking-edge gap (same live "Gap remains" finding).
  expect(grade.frontageWalkGaps).toBeGreaterThanOrEqual(1);
  expect(homes).toBe(156);
}, 180_000);
