import {expect,it} from 'vitest';
import type {Pt} from '../scene/frame';
import type {StudyPlate,UnitFit} from './unitStudy';
import {apartmentFloorArea,reconcileApartmentGross} from './apartmentFloorArea';
const box=(x:number,y:number,w:number,h:number):Pt[]=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h]];
const p:StudyPlate={footprint:[[box(0,0,80,40)]],corridorFt:6,corridors:[[[0,20],[80,20]]],
 cores:[box(60,0,8,17)],coreKinds:['stair'],services:[box(60,23,10,10)],serviceNames:['Lobby'],
 units:[{key:1,type:'1br',label:'A',ring:box(0,0,30,17),fit:{} as UnitFit,reason:null},
 {key:2,type:'2br',label:'B',ring:box(30,0,20,17),fit:null,reason:'No usable windows'}]};
it('reconciles disjoint gross floor allocations and lists failed placements',()=>{
 const r=apartmentFloorArea(p,'story-1')!;
 expect(r).toMatchObject({grossSf:3200,categories:{unit:510,corridor:480,core:136,service:100},unassignedSf:1974,
   issues:[{id:'story-1:unit:2',reason:'No usable windows'}]});
});
it('exposes overlapping and outside units instead of counting allocated area twice',()=>{
 const r=apartmentFloorArea({...p,units:[...p.units,{...p.units[0]!,key:3,ring:box(-5,15,20,10)}]},'story-1')!;
 expect(r.issues.filter(i=>i.id==='story-1:unit:3').map(i=>i.reason)).toEqual(['Outside the gross floor boundary','Overlaps another unit or reserved space']);
 expect(Object.values(r.categories).reduce((a,b)=>a+b,0)+r.unassignedSf).toBeCloseTo(r.grossSf);
});

it('compares only complete area ledgers with the scheduled gross basis',()=>{
 const f=apartmentFloorArea(p,'story-1')!;
 expect(reconcileApartmentGross([f,f],6399,2)).toMatchObject({status:'within-tolerance',deltaSf:1});
 expect(reconcileApartmentGross([f,f],6600,2)).toMatchObject({status:'mismatch',deltaSf:-200});
 expect(reconcileApartmentGross([f,null],6400,2).status).toBe('unavailable');
});
