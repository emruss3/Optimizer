import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readCoordinatedGlb } from '../../../../scripts/housing-preview/portfolio/readCoordinatedGlb';
import { hasMeasuredFloorPlates, measuredHeatedSf } from './measuredArea';
import { portfolioPlanForRevision } from './portfolioFloorPlans';
import { PORTFOLIO_PLACEMENT_DESIGNS } from './portfolioPlacement';
import { planArea, portfolioMeasurement } from './portfolioMeasurement';
import { findAuthoredHome } from '../scene/homeRenderIdentity';
import receipts from './portfolioRoomEnvelopeReceipts.json';

const prior: Readonly<Record<string,string>>={br01:'6',fr01:'6',fr02:'4',ga01:'5',mj02:'5',ga02:'5'};

describe('all Middle Tennessee releases measure floor plates from their placed meshes',()=>{
  it.each(PORTFOLIO_PLACEMENT_DESIGNS)('ties floor dimensions and pricing to the exact mesh for $name',home=>{
    const a=home.exteriorAsset!, v=home.modelRevision!;
    const story=portfolioPlanForRevision(a.slug,v)!;
    const model=readCoordinatedGlb(readFileSync(`public/home-designs/middle-tennessee/placement/${a.slug}-v${v}.glb`))!;
    const measured=portfolioMeasurement(home)!;
    expect(model.meshSha256).toBe(a.sha256);
    expect(model.floors).toHaveLength(story.floors.length);
    for(const [i,floor] of model.floors.entries()) {
      const plan=story.floors[i]!, areas=measured.floors[i]!;
      expect(planArea(floor.slabBoxes,plan.shell)).toBe(0);
      expect(planArea(floor.slabBoxes)).toBe(areas.enclosedSf);
      expect(floor.conditionedSf).toBe(areas.conditionedSf);
      expect(floor.garageSf).toBe(areas.garageSf);
      const receipt=receipts[`${a.slug}-v${v}` as keyof typeof receipts];
      expect(receipt.floors[i]!.datum).toBe('physical-plate');
      expect(floor.z).toBeCloseTo(receipt.floors[i]!.floorDatumFt,3);
    }
    expect(hasMeasuredFloorPlates(home)).toBe(true);
    expect(measuredHeatedSf(home)).toBe(measured.conditionedSf);
    if (prior[a.slug]) {
      const old=findAuthoredHome(home.id,prior[a.slug])!;
      expect(old.exteriorAsset?.sha256).not.toBe(a.sha256);
      expect(portfolioPlanForRevision(a.slug,prior[a.slug]!)?.floors).toEqual(story.floors);
      expect(portfolioMeasurement(old)?.conditionedSf).toBe(measured.conditionedSf);
      expect(old.volumes).toEqual(home.volumes);
      for (const key of ['screen','entry','garage','court','heightFt'] as const)
        expect(old.exteriorAsset?.[key]).toEqual(a[key]);
    }
  });
});
