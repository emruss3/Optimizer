import { describe, expect, it } from 'vitest';
import { PORTFOLIO_PLACEMENT_DESIGNS } from './portfolioPlacement';
import { portfolioPlanForRevision } from './portfolioFloorPlans';
import receipts from './portfolioApertureReceipts.json';

const recorded=receipts as Record<string,{sha256:string;storyCount:number;openingCount:number;seen:number;partial:number;review:number}>;
describe('exterior aperture probes are pinned to the selectable models',()=>{
  it.each(PORTFOLIO_PLACEMENT_DESIGNS)('audits the expected doors, windows and garages for $name',home=>{
    const asset=home.exteriorAsset!,rev=home.modelRevision??'1';
    const plan=portfolioPlanForRevision(asset.slug,rev)!;
    const receipt=recorded[`${asset.slug}-v${rev}`]!;
    const count=plan.floors.reduce((n,f)=>n+f.openings.filter(o=>o.kind!=='proposed').length+
      (f.accessory??[]).reduce((s,a)=>s+a.openings.length,0),0);
    expect(receipt).toMatchObject({sha256:asset.sha256,storyCount:home.levels.length,openingCount:count});
    expect(receipt.seen+receipt.partial+receipt.review).toBe(count);
  });
});
