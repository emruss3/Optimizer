import { expect,it } from 'vitest';
import type { Pt } from '../scene/frame';
import { modelSiteDischarge } from './siteDischargeStudy';
import type { SectionGround } from '../scene/sheetSvg';

const box=(x:number,y:number,w:number,h:number):Pt[]=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h]];
const grade:SectionGround={at:([x,y])=>({existing:x*.06+y*.01,assumed:x*.01+y*.01}),
  grading:{deepest_cut_ft:2,deepest_fill_ft:2},source:'test design surface',padsFt:new Map([['building',.4]])};
const input={parcel:[[box(0,0,100,60)]],obstacles:[[box(30,15,40,30)]],frontage:[[0,0],[100,0]] as Pt[],
  departures:[{id:'west',door:[30,25] as Pt,outside:[27,25] as Pt},{id:'east',door:[70,25] as Pt,outside:[73,25] as Pt}],
  ground:grade,buildingId:'building'};
it('models two different routes and samples the supplied finished-grade surface',()=>{
  const study=modelSiteDischarge(input)!;
  expect(study.groundSource).toBe(grade.source);
  expect(study.routes.every(r=>r.path.length>3&&r.maxRunningPct!=null&&r.maxRunningPct<2)).toBe(true);
  expect(study.routes.every(r=>r.maxCrossPct!=null&&r.maxCrossPct<2)).toBe(true);
  expect(study.routes[0]!.path.at(-1)).not.toEqual(study.routes[1]!.path.at(-1));
  expect(study.verified).toBe(false);
});
it('does not make up grade samples or route through a full-width obstruction',()=>{
  const withoutGround=modelSiteDischarge({...input,ground:null})!;
  expect(withoutGround.routes[0]!.maxRunningPct).toBeNull();
  const blocked=modelSiteDischarge({...input,obstacles:[...input.obstacles,[box(0,5,100,8)]]})!;
  expect(blocked.routes.every(r=>r.path.length===0)).toBe(true);
  expect(modelSiteDischarge({...input,frontage:[]})).toBeNull();
});

it('leaves non-finite terrain and landing levels unmeasured',()=>{
  const badGround={...grade,at:()=>({existing:NaN,assumed:NaN}),padsFt:new Map([['building',NaN]])};
  expect(modelSiteDischarge({...input,ground:badGround})!.routes[0]).toMatchObject({
    maxRunningPct:null,maxCrossPct:null,thresholdDeltaFt:null,walkingSurfaceScreen:'unmeasured',
  });
  expect(modelSiteDischarge({...input,ground:{...grade,padsFt:badGround.padsFt}})!.routes[0]).toMatchObject({
    thresholdDeltaFt:null,walkingSurfaceScreen:'unmeasured',
  });
  expect(modelSiteDischarge({...input,frontage:[[0,0],[0,0]]})).toBeNull();
});

it('does not jump an obstruction between an exit door and its outdoor waypoint',()=>{
  const obstacles=[...input.obstacles,[box(28,24,1,2)]];
  const result=modelSiteDischarge({...input,obstacles})!;
  expect(result.routes[0]!.walkingSurfaceScreen).toBe('no-route');
  expect(result.routes[1]!.path.length).toBeGreaterThan(0);
});
