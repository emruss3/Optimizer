import { describe, expect, it } from 'vitest';
import { portfolioOpeningCoordination } from './portfolioOpeningCoordination';
import { portfolioPlanForRevision, type StudyFloor } from './portfolioFloorPlans';
import { PORTFOLIO_PLACEMENT_DESIGNS } from './portfolioPlacement';
import apertureReceipts from './portfolioApertureReceipts.json';
import wallReceipts from './portfolioWallReceipts.json';
import { portfolioMeasurement } from './portfolioMeasurement';

const sampledWalls: Readonly<Record<string, {sha256:string;supported:number;runCount:number;review:number;notSampled:number}>> = wallReceipts;
const receipts: Readonly<Record<string, {sha256:string; seen:number}>> = apertureReceipts;

describe('interior rooms and exterior openings', () => {
  it.each(PORTFOLIO_PLACEMENT_DESIGNS)('connects bedroom windows, entry and garage to the exact revision of $name', home => {
    const asset=home.exteriorAsset!, revision=home.modelRevision ?? '1';
    const plan=portfolioPlanForRevision(asset.slug,revision)!;
    const checks=plan.floors.map(portfolioOpeningCoordination);
    const audit=receipts[`${asset.slug}-v${revision}`]!;
    expect(audit.sha256).toEqual(asset.sha256);
    const runs=portfolioMeasurement(home)!.floors.reduce((n,f)=>n+f.walls.length,0);
    expect(sampledWalls[`${asset.slug}-v${revision}`]).toEqual({
      sha256:asset.sha256,supported:runs,runCount:runs,review:0,notSampled:0,
    });
    expect(audit.seen).toBe(checks.flatMap(c=>c.assigned).length);
    for (const check of checks) {
      expect(check.assigned.filter(a=>!a.room)).toEqual([]);
      expect(check.bedroomsWithoutWindow).toEqual([]);
    }
    const garages=checks[0]!.assigned.filter(a=>a.opening.kind==='garage');
    expect(garages).toHaveLength(asset.garage.length);
    for (const [i,g] of asset.garage.entries()) {
      const [x,y]=g.at;
      const side=g.face==='back'?'rear':g.face??'front';
      const axis=side==='left'||side==='right'?'y':'x';
      const across=axis==='y'?y:x, offset=axis==='y'?x:y;
      expect(garages.some(a=>a.side===side && (a.opening.axis??'x')===axis &&
        Math.abs(a.opening.y-offset)<.08 &&
        Math.abs(a.opening.x1-(across-g.width/2))<.08 &&
        Math.abs(a.opening.x2-(across+g.width/2))<.08), `${home.name} garage ${i+1}`).toBe(true);
    }
  });

  it('rejects an opening straddling a private wall and a bedroom borrowing hall light', () => {
    const floor: StudyFloor={
      label:'Example', shell:[[0,0,18,20]],
      rooms:[['Bedroom',[0,0,9,20],'sleep'],['Hall',[9,0,18,20],'circulation']],
      links:[['Bedroom','Hall']],
      openings:[
        {kind:'window',x1:7,x2:11,y:0},
        {kind:'window',x1:12,x2:16,y:0},
      ],
    };
    const result=portfolioOpeningCoordination(floor);
    expect(result.assigned.map(a=>a.room)).toEqual([undefined,'Hall']);
    expect(result.bedroomsWithoutWindow).toEqual(['Bedroom']);
  });
});
