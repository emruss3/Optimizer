import { describe, expect, it } from 'vitest';
import { computeFloorplate } from '../../../components/site-planner/unitLayout';
import { apartmentStudyEgress } from './apartmentStudyEgress';
import type { StudyPlate } from './unitStudy';

const FT = 0.3048;

describe('apartmentStudyEgress (MF-6 network travel)', () => {
  it('shows worst travel against the 250 ft limit on a multi-corridor plate', () => {
    const mix = [{ type: '1br', count: 120, avgSqft: 700 }, { type: '2br', count: 60, avgSqft: 1000 }];
    const U = [[0, 0], [90, 0], [90, 18], [18, 18], [18, 70], [90, 70], [90, 88], [0, 88], [0, 0]];
    const plate = computeFloorplate(U, mix, 5, [], null, { exitStairs: 2, elevator: true });
    const f = (p: number[]) => [p[0]! / FT, p[1]! / FT] as [number, number];
    const study: StudyPlate = {
      footprint: [[[f([0, 0]), f([90, 0]), f([90, 18]), f([18, 18]), f([18, 70]), f([90, 70]), f([90, 88]), f([0, 88]), f([0, 0])]]],
      corridors: plate.corridors.map(([a, b]) => [f(a), f(b)]),
      corridorFt: 5.5,
      cores: plate.cores.map(c => c.ring.map(f)),
      coreKinds: plate.cores.map(c => c.kind),
      services: [],
      serviceNames: [],
      ...(plate.exitTravel ? { exitTravel: plate.exitTravel } : {}),
      units: plate.units.map((u, key) => ({
        key, type: u.type, label: u.label, ring: u.ring.map(f), fit: null, reason: null,
      })),
    };
    const egress = apartmentStudyEgress(study);
    expect(egress).not.toBeNull();
    expect(egress!.limits.exitTravelFt).toBe(250);
    expect(egress!.networkTravel).not.toBeNull();
    expect(plate.exitTravel?.measure?.withinTravel).toBe(true);
    expect(egress!.networkTravel!.withinTravel).toBe(true);
    expect(egress!.longestDoorToStairReservationFt).not.toBeNull();
    expect(egress!.longestDoorToStairReservationFt!).toBeLessThanOrEqual(250);
  });
});
