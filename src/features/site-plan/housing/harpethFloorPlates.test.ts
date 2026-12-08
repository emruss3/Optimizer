import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readCoordinatedGlb } from '../../../../scripts/housing-preview/portfolio/readCoordinatedGlb';
import { findAuthoredHome } from '../scene/homeRenderIdentity';
import { measuredHeatedSf } from './measuredArea';
import { portfolioMeasurement, planArea } from './portfolioMeasurement';
import { portfolioPlanForRevision } from './portfolioFloorPlans';

describe('Harpeth floor plates', () => {
  it('prices the measured central upper floor and does not count the roofs of the wings', () => {
    const id='tn-middle-br02-v1';
    const active=findAuthoredHome(id)!;
    const archived=findAuthoredHome(id,'5')!;
    expect(active.modelRevision).toBe('7');
    expect(active.exteriorAsset?.garage).toEqual(archived.exteriorAsset?.garage);
    expect(active.exteriorAsset?.entry).toEqual(archived.exteriorAsset?.entry);
    const plan=portfolioPlanForRevision('br02','7')!;
    expect(plan.floors).toEqual(portfolioPlanForRevision('br02','5')?.floors);
    const mesh=readCoordinatedGlb(readFileSync('public/home-designs/middle-tennessee/placement/br02-v7.glb'))!;
    const takeoff=portfolioMeasurement(active)!;
    expect(mesh.meshSha256).toBe(active.exteriorAsset!.sha256);
    expect(mesh.floors).toHaveLength(2);
    expect(mesh.floors.map(f=>f.conditionedSf)).toEqual([3323.4,1248]);
    expect(mesh.floors[0]!.z).toBeCloseTo(.72,3);
    expect(mesh.floors[1]!.z).toBeCloseTo(10.65,3);
    for (const [i,f] of mesh.floors.entries()) {
      expect(planArea(f.slabBoxes,plan.floors[i]!.shell)).toBe(0);
      expect(planArea(f.slabBoxes)).toBe(takeoff.floors[i]!.enclosedSf);
    }
    expect(takeoff.detachedGarageSf).toBe(672);
    expect(takeoff.conditionedSf).toBe(4571.4);
    expect(measuredHeatedSf(active)).toBe(takeoff.conditionedSf);
    expect(portfolioMeasurement(archived)?.conditionedSf).toBe(takeoff.conditionedSf);
  });
});
