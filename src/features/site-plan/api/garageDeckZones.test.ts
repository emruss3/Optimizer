import { describe, expect, it } from 'vitest';
import type { Element } from '../../../engine/types';
import { createGroundFrame } from '../scene/frame';
import { parkingFacilityFromElements } from './parkingFacility';
import westEnd from '../render3d/__fixtures__/west-end-residential-liner-route.json';

const f=createGroundFrame(-9666000,4324000);
const trace=(pts:number[][])=>pts.map(p=>f.fromFeet([p[0]!*westEnd.feetPerPixel,-p[1]!*westEnd.feetPerPixel]));
const rect=(x:number,y:number,w:number,h:number)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]];
const local=(p:number[][])=>p.map(([x,y])=>f.fromFeet([x!,y!]));
const poly=(coordinates:number[][])=>({type:'Polygon' as const,coordinates:[coordinates]});
const z=(index:number,label:string,elevationFt:number,coords:number[][],entry=false)=>({index,label,elevationFt,slab:poly(coords),streetEntry:entry,deckGroup:'split-podium'});
function facility(zones:unknown[],ramps?:unknown[]){
  const e={id:'garage',type:'parking',geometry:poly(local(rect(0,0,280,230))),properties:{
    structured:true,operable:true,levels:1,garageDeckZones:zones,garageRamps:ramps,
  }} as Element;
  return parkingFacilityFromElements([e],{layout:'connected'})!;
}

describe('split-elevation garage decks',()=>{
  it('preserves the West End +527 and +532 ft source readings without inferring the transition',()=>{
    const west=z(1,'West podium · +527 ft',0,trace(westEnd.garageSlab));
    const east=z(2,'East podium · +532 ft',westEnd.excludedElevationFt-westEnd.sourceElevationFt,trace(rect(787,128,206,380)));
    const modeling=facility([west,east]);
    expect(modeling.levels.map(l=>[l.displayLabel,l.elevationFt])).toEqual([['West podium · +527 ft',0],['East podium · +532 ft',5]]);
    expect(modeling.levels[0]!.slab).not.toEqual(modeling.levels[1]!.slab);
    expect(modeling.ramps).toHaveLength(0);
    expect(modeling.accessPoints).toHaveLength(0);
    expect(modeling.counts.reachable).toBeNull();
    expect(modeling.counts.unknown.join()).toMatch(/inter-level access not evaluated/);
  });
  it('accepts authored ramp geometry spanning adjacent zones but rejects a gap or swapped endpoints',()=>{
    const west=z(1,'Lower',0,local(rect(0,0,90,100)),true);
    const east=z(2,'Upper',5,local(rect(90,0,90,100)));
    const base={fromIndex:1,toIndex:2,widthFt:14};
    const ramp={...base,centerline:local([[70,42],[120,42]])};
    const fit=facility([west,east],[ramp]);
    expect(fit.ramps.map(r=>[r.lowerLandingFt?.zFt,r.upperLandingFt?.zFt,r.gradePct])).toEqual([[0,5,10]]);
    expect(fit.drivingGraph.edges).toHaveLength(0); // no aisle or curb was authored/tested
    expect(facility([west,{...east,slab:poly(local(rect(100,0,80,100)))}],[ramp]).ramps).toHaveLength(0);
    expect(facility([west,east],[{...ramp,centerline:[...ramp.centerline].reverse()}]).ramps).toHaveLength(0);
  });
  it('does not flatten invalid authored zone data into a usable generic plate',()=>{
    const a=z(1,'Lower',0,local(rect(0,0,90,100)));
    const broken=facility([a,{...a,label:'Duplicate index',elevationFt:5}]);
    expect(broken.levels.every(l=>l.slab==null)).toBe(true);
    expect(broken.counts.placed).toBe(0);
    expect(broken.counts.unknown.join()).toMatch(/zones are incomplete or invalid/);
  });
});
