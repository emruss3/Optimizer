import { expect,it } from 'vitest';
import { buildEgressNetwork,type EgressNetwork } from './egressNetwork';
import { screenAuthoredFloorEgress,type AuthoredFloorEgress } from './apartmentEgressGeometry';

const bent:EgressNetwork={
  nodes:[{id:'room',at:[0,0,12]},{id:'bend',at:[20,0,12]},{id:'A',at:[20,30,12]},
    {id:'B',at:[20,-10,12]},{id:'grade',at:[26,30,0]},{id:'street',at:[40,30,0]}],
  links:[
    {from:'room',to:'bend',kind:'exit-access',points:[[0,0,12],[20,0,12]],accessible:true},
    {from:'bend',to:'A',kind:'exit-access',points:[[20,0,12],[20,30,12]],accessible:true},
    {from:'bend',to:'B',kind:'exit-access',points:[[20,0,12],[20,-10,12]],accessible:null},
    {from:'A',to:'grade',kind:'exit',points:[[20,30,12],[26,30,0]],accessible:false},
    {from:'grade',to:'street',kind:'discharge',points:[[26,30,0],[40,30,0]],accessible:true},
  ],
  exitDoors:['A','B'],publicWays:['street'],
};
it('walks turns, measures rises, and does not treat an unknown accessible branch as accessible',()=>{
  const net=buildEgressNetwork(bent);
  expect(net.trace('room').map(p=>[p.target,p.distanceFt])).toEqual([['B',30],['A',50]]);
  expect(net.trace('room',false,true).map(p=>p.target)).toEqual(['A']);
  expect(net.trace('A',true)[0]?.distanceFt).toBeCloseTo(27.416,3);
  expect(net.trace('A',true,true)).toEqual([]);
  expect(net.trace('B',true)).toEqual([]);
});
it('does not join crossing paths or endpoints from different stories',()=>{
  const a=buildEgressNetwork({...bent,links:bent.links.map((l,i)=>i===0?{...l,points:[[0,0,12],[20,0,0]]}:l)});
  expect(a.issues).toHaveLength(1);
  expect(a.trace('room')).toEqual([]);
});
it('uses the same graph in candidate screening and rejects an exit with no drawn discharge',()=>{
  const input:AuthoredFloorEgress={
    gradeStory:2,areaServed:[[0,-10],[30,-10],[30,30],[0,30]],
    exits:[{id:'A',door:[20,30],stairAndLandingChecked:true,dischargeChecked:true},
      {id:'B',door:[20,-10],stairAndLandingChecked:true,dischargeChecked:true}],
    units:[{id:'U',paths:[]}], unitOriginNodes:{U:'room'},network:bent,
    deadEndsFt:[],limits:{deadEndFt:20,exitTravelFt:60,separationFraction:.5},routeGeometryChecked:true,
  };
  expect(screenAuthoredFloorEgress(input,1,2)).toMatchObject({status:'reject',failures:['B drawn path to a public way']});
});
