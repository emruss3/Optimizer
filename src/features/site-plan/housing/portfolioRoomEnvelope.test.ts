import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { findAuthoredHome } from '../scene/homeRenderIdentity';
import { portfolioPlanForRevision } from './portfolioFloorPlans';
import { PORTFOLIO_PLACEMENT_DESIGNS } from './portfolioPlacement';
import { portfolioMeasurement, planArea } from './portfolioMeasurement';
import { roomEnvelopeSchedule } from '../../../../scripts/housing-preview/portfolio/roomEnvelopeSchedule';
import receipts from './portfolioRoomEnvelopeReceipts.json';

describe('room-to-exterior coordination',()=>{
  it.each(PORTFOLIO_PLACEMENT_DESIGNS)('samples the current modeled envelope from each floor of $name',home=>{
    const a=home.exteriorAsset!, rev=home.modelRevision!;
    const plan=portfolioPlanForRevision(a.slug,rev)!;
    const receipt=receipts[`${a.slug}-v${rev}` as keyof typeof receipts];
    expect(receipt.sha256).toBe(a.sha256);
    expect(receipt.roomScheduleSha256).toBe(createHash('sha256').update(JSON.stringify(roomEnvelopeSchedule(home,plan))).digest('hex'));
    for(const [i,floor] of plan.floors.entries()) {
      for(const [name,box] of floor.rooms) {
        expect(planArea([box],floor.shell),name).toBe(0);
        expect(planArea([box])-planArea([box],floor.porch),name).toBeLessThan(.011);
      }
      const rooms=floor.rooms;
      expect(receipt.floors[i]).toMatchObject({label:floor.label,roomCount:rooms.length,sampleCount:9*rooms.length,review:[]});
    }
  });
  it.each(['mj02','ga01'])('preserves the plan, lot and saved revisions after internal clipping for %s',slug=>{
    const id=`tn-middle-${slug}-v1`;
    const active=findAuthoredHome(id,'5')!;
    const old=findAuthoredHome(id,'4')!;
    expect(active.modelRevision).toBe('5');
    expect(active.exteriorAsset?.sha256).not.toBe(old.exteriorAsset?.sha256);
    for(const key of ['garage','entry','court','screen','heightFt'] as const) {
      expect(active.exteriorAsset?.[key]).toEqual(old.exteriorAsset?.[key]);
    }
    const [newGround,...newUpper]=portfolioPlanForRevision(slug,'5')!.floors;
    const [oldGround,...oldUpper]=portfolioPlanForRevision(slug,'4')!.floors;
    expect(newUpper).toEqual(oldUpper);
    expect(newGround.shell).toEqual(oldGround.shell);
    expect(newGround.rooms).toEqual(oldGround.rooms);
    expect(newGround.openings).toEqual(oldGround.openings);
    const sfDelta=portfolioMeasurement(active)!.conditionedSf-portfolioMeasurement(old)!.conditionedSf;
    if (slug==='mj02') {
      expect(newGround.porch?.[0]).toEqual([24.5,-4.88,32.7,.08]);
      expect(sfDelta).toBeCloseTo(.11,2);
    } else expect(sfDelta).toBe(0);
  });
});
