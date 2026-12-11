import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { seedFamilyPlanToElements, type SeedFamilyResponse } from '../api/generateMfPlan';
import { buildDrawingScene } from '../scene/buildScene';
import { polygonArea } from '../scene/frame';
import type { Pt } from '../scene/frame';
import { AMENITY_MAX_SF, AMENITY_MIN_SF, AMENITY_ROOM, AMENITY_SF_PER_HOME, LEASING_ROOM, LOBBY_MECHANICAL_ROOM, LOBBY_ROOM, FACADE_REACH_FT, fitStudyUnit, leasingBuildingId, makeGroundFloorStudy, makeUnitStudy, scheduledHomes } from './unitStudy';

const rect=(x:number,y:number,w:number,d:number):Pt[]=>[[x,y],[x+w,y],[x+w,y+d],[x,y+d],[x,y]];
const sample=(type:string,w:number,d:number)=>fitStudyUnit(type,rect(0,0,w,d),[[[-12,-2.79],[w+15,-2.79]]],[[rect(-12,-9,w+27,d+9)]]);
describe('unit concept templates',()=>{
  it.each([['studio',17,27,0],['1br',24,28,1],['2br',34,30,2],['3br',51.8,30.9,3]] as const)('fits %s and keeps every room and fixture within the module',(type,w,d,beds)=>{
    const result=sample(type,w,d);
    expect(result.reason).toBeNull();
    const f=result.fit!;
    expect(f.roomRects.filter(r=>r.kind==='bed')).toHaveLength(beds);
    expect(f.openings.filter(o=>o.kind==='entry')).toHaveLength(1);
    if(beds!==3)expect(f.openings.filter(o=>o.kind==='interior')).toHaveLength(beds+1);
    else {
      expect(f.roomRects.filter(r=>r.name==='Closet')).toHaveLength(2);
      expect(f.roomRects.find(r=>r.name==='Utility')).toBeTruthy();
      expect(f.windows).toHaveLength(4);
    }
    expect(f.roomRects.filter(r=>r.kind==='bath')).toHaveLength(beds===3?2:1);
    for (const room of f.roomRects.filter(r=>r.kind==='bed')) expect(room.box[1]+room.box[3]).toBeCloseTo(d);
    for (const [x,y,a,b] of [...f.roomRects,...f.furniture].map(p=>p.box)) {
      expect(x).toBeGreaterThanOrEqual(0); expect(y).toBeGreaterThanOrEqual(0);
      expect(x+a).toBeLessThanOrEqual(w+0.001); expect(y+b).toBeLessThanOrEqual(d+0.001);
    }
    for (const path of [f.path,...f.branches??[]]) for (let i=1;i<path.length;i++) for (let t=0;t<=1;t+=0.05) {
      const a=path[i-1]!, b=path[i]!;
      const x=a[0]+(b[0]-a[0])*t, y=a[1]+(b[1]-a[1])*t;
      expect(f.furniture.some(({box:[u,v,a,b]})=>x>u-0.15&&x<u+a+0.15&&y>v-0.15&&y<v+b+0.15)).toBe(false);
    }
  });

  it('keeps the three-bedroom routes clear of partitions in both the reference and minimum-size envelopes',()=>{
    const cross=(p:Pt,q:Pt,r:Pt)=>(q[0]-p[0])*(r[1]-p[1])-(q[1]-p[1])*(r[0]-p[0]);
    for(const [w,d] of [[51.8,30.9],[49.5,28.5]] as const) {
      const f=sample('3br',w,d).fit!;
      expect(f).toBeTruthy();
      for(const route of [f.path,...f.branches??[]]) {
        for(let i=1;i<route.length;i++) {
          const a=route[i-1]!, b=route[i]!;
          for(const [c,d] of f.partitions){
            expect(cross(a,b,c)*cross(a,b,d)<-1e-7 && cross(c,d,a)*cross(c,d,b)<-1e-7).toBe(false);
          }
        }
      }
    }
  });
  it('rejects rooms without a supported corridor edge, exterior side, or clear dimensions',()=>{
    expect(sample('2br',24,26).reason).toMatch(/narrow or shallow/);
    expect(sample('3br',40,32).reason).toMatch(/narrow or shallow/);
    expect(sample('4br',52,32).reason).toMatch(/No test-fit template/);
    const module=rect(0,0,24,28);
    const corridor:Array<[Pt,Pt]>=[[[-12,-2.79],[45,-2.79]]];
    expect(fitStudyUnit('1br',module,[[[-12,2.79],[45,2.79]]],[[rect(-12,-9,60,37)]]).reason).toMatch(/No corridor-facing entry/);
    expect(fitStudyUnit('1br',module,[],[[rect(-12,-9,60,37)]]).reason).toMatch(/No corridor-facing entry/);
    expect(fitStudyUnit('1br',module,corridor,[[rect(-12,-9,60,55)]]).reason).toMatch(/clear exterior/);
    // the facade stands 24 ft from the corridor edge: nearer than the least depth a one-bedroom is drawn at (25 ft)
    expect(fitStudyUnit('1br',module,corridor,[[rect(-12,-9,60,33)]]).reason).toMatch(/outside its floor plate/);
    expect(fitStudyUnit('1br',module,corridor,[[rect(-12,-9,60,37),rect(8,10,5,5)]]).reason).toMatch(/outside its floor plate/);
  });

  it('accepts a corridor and outdoor wall on a rotated or mirrored module',()=>{
    const p=([x,y]:Pt):Pt=>[135+x*0.6+y*0.8,-20+x*0.8-y*0.6];
    const got=fitStudyUnit('1br',rect(0,0,24,28).map(p),[[p([-12,-2.79]),p([45,-2.79])]],[[rect(-12,-9,60,37).map(p)]]);
    expect(got.fit?.width).toBeCloseTo(24,6);
    expect(got.fit?.depth).toBeCloseTo(28,6);
    const local:Pt=[11,19];
    const actual=got.roomToFloor?.(local);
    expect(actual?.[0]).toBeCloseTo(p(local)[0],6);
    expect(actual?.[1]).toBeCloseTo(p(local)[1],6);
  });

  it('insets a thin exterior sliver without moving the corridor entry',()=>{
    const module=rect(0,0,24,28), corridor:Array<[Pt,Pt]>=[[[-12,-2.79],[45,-2.79]]];
    const full=fitStudyUnit('1br',module,corridor,[[rect(-12,-9,60,37)]]);
    const sliver=fitStudyUnit('1br',module,corridor,[[rect(-12,-9,60,36.94)]]).fit!;
    expect(full.fit!.facadeInsetFt).toBe(0);
    // a module already on the facade is the home: no fitted ring replaces it
    expect(full.ring).toBeUndefined();
    expect(sliver.entry).toEqual(full.fit!.entry);
    expect(sliver.facadeInsetFt).toBeCloseTo(0.0625,6);
    expect(sliver.depth).toBeLessThanOrEqual(27.94);
  });

  // Site audit 12-10, MF-1: the outside wall could move 1.5 in, so a facade a degree off the module failed the home.
  it('fits the outside wall to the real facade, in as far as the template allows and out a few feet at most',()=>{
    const module=rect(0,0,24,28), corridor:Array<[Pt,Pt]>=[[[-12,-2.79],[45,-2.79]]];
    const plate=(facadeY:number):Pt[][][]=>[[rect(-12,-9,60,facadeY+9)]];
    // the facade 1 ft 6 in inside the module: the home is trimmed to it, entry and corridor edge where they were
    const trimmed=fitStudyUnit('1br',module,corridor,plate(26.5));
    expect(trimmed.reason).toBeNull();
    expect(trimmed.fit!.depth).toBeCloseTo(26.5,6);
    expect(trimmed.fit!.facadeInsetFt).toBeCloseTo(1.5,6);
    expect(trimmed.fit!.entry).toEqual(fitStudyUnit('1br',module,corridor,plate(28)).fit!.entry);
    expect(trimmed.ring).toEqual([[0,0],[24,0],[24,26.5],[0,26.5],[0,0]]);
    for (const room of trimmed.fit!.roomRects) expect(room.box[1]+room.box[3]).toBeLessThanOrEqual(26.5+1e-6);
    // the facade 2 ft beyond it: the home runs out to the wall, so no strip is left along it
    const extended=fitStudyUnit('1br',module,corridor,plate(30));
    expect(extended.fit!.depth).toBeCloseTo(30,6);
    expect(extended.fit!.facadeInsetFt).toBe(0);
    expect(extended.ring).toEqual([[0,0],[24,0],[24,30],[0,30],[0,0]]);
    // a facade that leans across the module: the wall goes to its nearest point, so nothing pokes through
    const leaning:Pt[][][]=[[[[-12,-9],[48,-9],[48,27.2],[-12,28.4],[-12,-9]]]];
    const lean=fitStudyUnit('1br',module,corridor,leaning);
    expect(lean.reason).toBeNull();
    expect(lean.fit!.depth).toBeLessThanOrEqual(27.68+1e-6);
    expect(lean.fit!.depth).toBeGreaterThan(27.6);
    // nearer than the template's least depth, or farther out than a wall can reach: no home
    expect(fitStudyUnit('1br',module,corridor,plate(24.9)).fit).toBeNull();
    expect(fitStudyUnit('1br',module,corridor,plate(28+FACADE_REACH_FT+2)).reason).toMatch(/clear exterior/);
  });

  // 2026-12-08: no unused room. Meharry 12 -> 13 and 535 Main 54 -> 56 homes, from leftover corners and strips.
  it('covers every module in the saved Meharry and 535 Main floor-plate fixtures',()=>{
    const store=JSON.parse(readFileSync(resolve(__dirname,'../../../../scripts/visual-battery/fixtures/mock_store.json'),'utf8')) as Record<string, SeedFamilyResponse|SeedFamilyResponse[]>;
    // 535 Main 56 -> 59: its corners hold homes and its three-story walk-ups no elevator (owner, 12-09)
    for (const [parcelId,expected] of [['488278',13],['469303',59]] as const) {
      const record=store['rpc:fn_generate_mf_site_plan_v2:'+parcelId+':multifamily']!;
      const resp=Array.isArray(record)?record[0]!:record;
      const {elements}=seedFamilyPlanToElements(resp);
      const scene=buildDrawingScene({parcelId,schemeId:'test',elements});
      const modules=scene?.buildings.flatMap(b=>makeUnitStudy(b)?.units??[])??[];
      expect(modules).toHaveLength(expected);
      expect(modules.filter(u=>!u.fit).map(u=>[u.key,u.reason])).toEqual([]);
      expect(modules.every(u=>(u.fit?.facadeInsetFt??Infinity)<=0.125)).toBe(true);
      if(parcelId==='488278') expect(modules.some(u=>(u.fit?.facadeInsetFt??0)>0)).toBe(true);
    }
  });
});

describe('the ground floor\'s resident spaces (owner, 12-08: one amenity on one floor, or the 1st floor + leasing office)', () => {
  it('gives an elevator building a lobby, a walk-up none, and one building the leasing office and the amenity', () => {
    const store=JSON.parse(readFileSync(resolve(__dirname,'../../../../scripts/visual-battery/fixtures/mock_store.json'),'utf8')) as Record<string, SeedFamilyResponse|SeedFamilyResponse[]>;
    const record=store['rpc:fn_generate_mf_site_plan_v2:469303:multifamily']!;
    const {elements}=seedFamilyPlanToElements(Array.isArray(record)?record[0]!:record);
    const scene=buildDrawingScene({parcelId:'469303',schemeId:'test',elements})!;
    const leasing=leasingBuildingId(scene.buildings), homes=scheduledHomes(scene.buildings);
    const apartments=scene.buildings.filter(b=>makeUnitStudy(b));
    expect(apartments.length).toBeGreaterThan(1);
    for (const b of apartments) {
      const typical=makeUnitStudy(b)!, ground=makeGroundFloorStudy(b,{leasing:b.id===leasing,siteHomes:homes})!;
      const added=ground.serviceNames.slice(typical.serviceNames.length);
      if (b.id===leasing) {
        expect(added[0]).toBe(LEASING_ROOM);
        const amenitySf=ground.services.slice(typical.services.length).filter((_,i)=>added[i]===AMENITY_ROOM).reduce((t,r)=>t+polygonArea([r]),0);
        // the amenity reaches its size (20 SF a home, 1,000 to 5,000 SF) unless half the floor would go
        const target=Math.min(AMENITY_MAX_SF,Math.max(AMENITY_MIN_SF,AMENITY_SF_PER_HOME*homes));
        const capped=added.length-1>=Math.max(0,Math.floor(typical.units.length/2)-1);
        expect(amenitySf>=target||capped).toBe(true);
        expect(added.filter(n=>n===AMENITY_ROOM).length).toBeGreaterThan(0);
      } else if (typical.coreKinds.includes('elevator-bank')) expect([LOBBY_ROOM, LOBBY_MECHANICAL_ROOM]).toContain(added[0]);
      // a three-story walk-up has no elevators to wait for: no lobby (owner, 12-09)
      else expect(added).toEqual([]);
      // no back-of-house room on the floors above the ground floor but tenant storage in a strip no home fits
      expect(typical.serviceNames.every(n => n === 'Resident storage')).toBe(true);
      // the homes given up are the ones the rooms took, and at least half the floor stays homes
      expect(ground.units.length).toBe(typical.units.length-added.length);
      expect(ground.units.length).toBeGreaterThanOrEqual(Math.floor(typical.units.length/2));
    }
  });
});

import { BELOW_GRADE_ROOM, groundFloorPlate, wallAlongBuried, type StudyPlate } from './unitStudy';
describe('ground floor along buried wall (owner 12-09: "you just can\'t have units along the underground area")', () => {
  const sq = (x0: number, y0: number, x1: number, y1: number): Pt[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
  // a single-loaded strip of four 25 ft homes along y = 0; the back wall (y = 0) is buried for x 0..55
  const plate = {
    footprint: [[sq(0, 0, 100, 40)]], corridors: [], corridorFt: 6, cores: [], coreKinds: [], services: [], serviceNames: [],
    units: [0, 1, 2, 3].map(i => ({ key: i, ring: sq(i * 25, 0, i * 25 + 25, 30), type: '1br', label: '1BR' })),
  } as unknown as StudyPlate;
  const buried: Pt[][] = [[[0, 0], [55, 0]]];

  it('measures the wall along the buried line', () => {
    expect(wallAlongBuried(sq(0, 0, 25, 30), buried)).toBeCloseTo(25, 0);
    expect(wallAlongBuried(sq(50, 0, 75, 30), buried)).toBeCloseTo(5, 0); // its party wall at x = 50 meets the line end-on: not counted
    expect(wallAlongBuried(sq(75, 0, 100, 30), buried)).toBe(0);
  });

  it('turns the homes along it into below-grade rooms before the resident rooms are chosen', () => {
    const g = groundFloorPlate(plate, { leasing: false, siteHomes: 4, buriedWallFt: buried });
    const below = g.serviceNames.filter(n => n === BELOW_GRADE_ROOM).length;
    // homes 0 and 1 run along it; home 2 has 5 ft of it (50..55), past the 4 ft bay; home 3 none
    expect(below).toBe(3);
    expect(g.units.length).toBe(1); // a walk-up (no elevators) keeps its last home: no lobby to wait in
    expect(groundFloorPlate(plate, { leasing: false, siteHomes: 4 }).serviceNames.filter(n => n === BELOW_GRADE_ROOM)).toHaveLength(0);
  });
});
