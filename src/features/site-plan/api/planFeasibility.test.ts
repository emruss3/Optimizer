import { expect,it } from 'vitest';
import { assessPlanFeasibility,conditionalPricing } from './planFeasibility';
import { exhibitSchedule } from './exhibitSchedule';
import { buildOmDeckModel } from '../om/deckModel';

it('holds the West Heiman draft conditional, without carrying engine typography into the deal title',()=>{
  const f=assessPlanFeasibility({revision:'507eacbc',drawing:false,multifamily:true,access:'unresolved',
    contextReview:true,heightConflict:true,planRejected:false,openChecks:true,parkingRequired:142,
    parkingEligible:null,parkingDisagrees:true,fit:{demonstrated:60,scheduled:64}});
  expect(conditionalPricing(f)).toBe('Conditional pricing');
  expect(f.reasons).toContain('Engine and drawn parking counts disagree.');
  expect(f.reasons).toContain('Room-fit study shows 60 of 64 scheduled units.');
  const rows=exhibitSchedule({units:64,stallsDrawn:143,stallsReported:150,stallsUsable:120,stallsFitted:46,
    stallsRequired:142,routeUnresolved:true});
  expect(rows[0]?.value).toBe('143 drawn · 120 reachable · 150 reported · 46 pass the stall/aisle screen on traced bays · 142 required');
  const deck=buildOmDeckModel({audience:'lp',address:'2600 W Heiman St',schemeName:'Draft',revision:f.revision,zoning:'RM40',acres:2.77,
    feasibility:f,designProductLabel:'multifamily with surface parking',financials:{units:64,product:'mf_podium'} as never});
  expect(deck.slides[0]?.narrative).toContain('multifamily with surface parking');
  expect(deck.slides[0]?.subtitle).toContain('Conditional pricing');
  expect(deck.slides[0]?.subtitle).toContain('Rev 507eacbc');
});
