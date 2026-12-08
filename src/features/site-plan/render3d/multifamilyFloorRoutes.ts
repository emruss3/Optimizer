import { traceUnitExitTravel } from './unitExitTravel';
import { pointInPolygon } from '../scene/frame';
import { buildEgressNetwork, type EgressLink, type EgressNetwork, type RouteNode } from '../code/egressNetwork';
import type { Pt } from '../scene/frame';
import type { StudyPlate } from './unitStudy';

const length=(a:Pt,b:Pt)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const dot=(p:Pt,q:Pt)=>p[0]*q[0]+p[1]*q[1];
const sub=(p:Pt,q:Pt):Pt=>[p[0]-q[0],p[1]-q[1]];
const add=(p:Pt,q:Pt,k:number):Pt=>[p[0]+q[0]*k,p[1]+q[1]*k];

export interface ConceptReturnStairCriteria {
  clearWidthIn:number;
  maxRiserIn:number;
  minRiserIn:number;
  treadIn:number;
  landingDepthIn:number;
  /** Wall / guard allowances for the trial geometry, not assembly specifications. */
  outsideWallIn:number;
  dividerIn:number;
}
/** Trial uses ordinary 2024 IBC stair dimensions. It does not assert that
 * they suffice for measured capacity, accessible egress or another code edition. */
export const ordinaryIbc2024ReturnStair:ConceptReturnStairCriteria={
  clearWidthIn:44,maxRiserIn:7,minRiserIn:4,treadIn:11,landingDepthIn:44,outsideWallIn:6,dividerIn:6,
};

export function conceptReturnStair(flightRiseFt:number, c:ConceptReturnStairCriteria) {
  if(!Number.isFinite(flightRiseFt)||flightRiseFt<=0||!Object.values(c).every(x=>Number.isFinite(x)&&x>0))return null;
  const risers=Math.ceil(flightRiseFt*12/c.maxRiserIn);
  const riserIn=flightRiseFt*12/risers;
  if(risers<4||riserIn<c.minRiserIn)return null;
  const runFt=(Math.ceil(risers/2)-1)*c.treadIn/12;
  const clearWidthFt=c.clearWidthIn/12;
  const landingFt=Math.max(c.landingDepthIn,c.clearWidthIn)/12;
  return {risers,riserIn,runFt,clearWidthFt,landingFt,
    minimumBoxWidthFt:(2*c.clearWidthIn+c.dividerIn+2*c.outsideWallIn)/12,
    minimumBoxDepthFt:runFt+2*landingFt+2*c.outsideWallIn/12};
}

interface FloorDraftInput {
  floorId:string;
  levelFt:number;
  isDischargeFloor:boolean;
  controllingRiseFt:number;
  criteria:ConceptReturnStairCriteria;
}

/** Generates dimensioned horizontal door-to-stair trials from a single
 * straight double-loaded hall. Site discharge and travel inside dwellings
 * are deliberately not synthesized from a stair or unit reservation. */
export function draftMultifamilyFloorRoutes(plate:StudyPlate,input:FloorDraftInput) {
  if(plate.corridors.length!==1||!Number.isFinite(input.levelFt))return null;
  const [a,b]=plate.corridors[0]!;
  const corridorLengthFt=length(a,b), half=plate.corridorFt/2;
  if(corridorLengthFt<1||half<=0)return null;
  const v:Pt=[(b[0]-a[0])/corridorLengthFt,(b[1]-a[1])/corridorLengthFt], n:Pt=[-v[1],v[0]];
  const station=(p:Pt)=>dot(sub(p,a),v);
  const side=(p:Pt)=>dot(sub(p,a),n);
  const onFace=(p:Pt)=>Math.abs(Math.abs(side(p))-half)<.12&&station(p)>=-.01&&station(p)<=corridorLengthFt+.01;
  const dims=conceptReturnStair(input.controllingRiseFt,input.criteria);
  const issues:string[]=[];
  const stairDoors=plate.cores.flatMap((r,i)=>{
    if(plate.coreKinds[i]!=='stair')return [];
    const id=`${input.floorId}:stair:${i}`;
    if(!dims||r.length!==4){issues.push(`${id} has no dimensioned rectangular stair`);return [];}
    const faces=r.flatMap((p,j)=>{
      const q=r[(j+1)%r.length]!;
      return onFace(p)&&onFace(q)&&Math.sign(side(p))===Math.sign(side(q))&&length(p,q)>1?[{p,q}]:[];
    });
    const face=faces[0];
    if(faces.length!==1||!face){issues.push(`${id} does not connect to a hall face`);return [];}
    const width=length(face.p,face.q);
    const depth=Math.max(...r.map(p=>Math.abs(side(p))-half));
    const aligned=r.every(p=>[station(face.p),station(face.q)].some(x=>Math.abs(station(p)-x)<.12)&&
      [half,half+depth].some(y=>Math.abs(Math.abs(side(p))-y)<.12)&&Math.sign(side(p))===Math.sign(side(face.p)));
    if(!aligned||width+.01<dims.minimumBoxWidthFt||depth+.01<dims.minimumBoxDepthFt){issues.push(`${id} cannot fit the trial flights and landings`);return [];}
    const low=[face.p,face.q].sort((x,y)=>station(x)-station(y))[0]!;
    const inward=add([0,0],n,Math.sign(side(low)));
    const jamb=input.criteria.outsideWallIn/12;
    const midpoint=jamb+dims.clearWidthFt/2;
    const door=add(low,v,midpoint);
    const doorEnds:[Pt,Pt]=[add(door,v,-1.5),add(door,v,1.5)];
    const frontLanding:Pt[]=[add(low,v,jamb),add(low,v,width-jamb),
      add(add(low,v,width-jamb),inward,dims.landingFt),add(add(low,v,jamb),inward,dims.landingFt)];
    const rect=(x:number,y:number,w:number,h:number):Pt[]=>{
      const p=(a:number,b:number)=>add(add(low,v,a),inward,b);
      return [p(x,y),p(x+w,y),p(x+w,y+h),p(x,y+h)];
    };
    const flights=[rect(jamb,dims.landingFt,dims.clearWidthFt,dims.runFt),
      rect(jamb+dims.clearWidthFt+input.criteria.dividerIn/12,dims.landingFt,dims.clearWidthFt,dims.runFt)];
    const rearLanding=rect(jamb,dims.landingFt+dims.runFt,width-2*jamb,dims.landingFt);
    const inBuilding=(q:Pt)=>plate.footprint.some(poly=>pointInPolygon(q[0],q[1],poly));
    const sideDoors=(input.isDischargeFloor?[{x:0,sign:-1},{x:width,sign:1}]:[]).flatMap(({x,sign})=>{
      const door=add(add(low,v,x),inward,jamb+dims.landingFt/2);
      const outside=add(door,v,sign*3);
      return inBuilding(add(door,v,-sign*.5))&&!inBuilding(add(door,v,sign*.5))
        ? [{id,door,outside}]:[];
    });
    return [{id,door,doorEnds,frontLanding,rearLanding,flights,dimensions:dims,exterior:sideDoors[0]??null}];
  });
  const unitDoors=plate.units.flatMap(u=>{
    const opening=u.fit?.openings.filter(o=>o.kind==='entry');
    if(opening?.length!==1||!u.roomToFloor)return [];
    const id=`${input.floorId}:unit:${u.key}`;
    const a=u.roomToFloor(opening[0]!.a), b=u.roomToFloor(opening[0]!.b);
    if(!onFace(a)||!onFace(b)){issues.push(`${id} does not connect to the hall face`);return [];}
    return [{id, door:[(a[0]+b[0])/2,(a[1]+b[1])/2] as Pt, doorEnds:[a,b] as [Pt,Pt]}];
  });
  const nodes:RouteNode[]=[], links:EgressLink[]=[];
  const at=(p:Pt)=>[p[0],p[1],input.levelFt] as const;
  const stationKeys=new Map<number,string>();
  const connect=(from:RouteNode,to:RouteNode)=>{
    links.push({from:from.id,to:to.id,kind:'exit-access',points:[from.at,to.at],accessible:null});
  };
  for(const d of [...unitDoors,...stairDoors]){
    const pos=station(d.door);
    const key=Math.round(pos*1000);
    const along=stationKeys.get(key)??`${input.floorId}:hall:${key}`;
    if(!stationKeys.has(key)){
      stationKeys.set(key,along);
      nodes.push({id:along,at:at(add(a,v,key/1000))});
    }
    const node={id:d.id,at:at(d.door)};
    const center=nodes.find(n=>n.id===along)!;
    nodes.push(node);
    if(unitDoors.some(u=>u.id===d.id))connect(node,center);
    else connect(center,node);
  }
  const hallNodes=[...stationKeys].sort((x,y)=>x[0]-y[0]).map(([,id])=>nodes.find(n=>n.id===id)!);
  for(let i=1;i<hallNodes.length;i++){connect(hallNodes[i-1]!,hallNodes[i]!);connect(hallNodes[i]!,hallNodes[i-1]!);}
  const network:EgressNetwork={nodes,links,exitDoors:stairDoors.map(d=>d.id),publicWays:[]};
  const graph=buildEgressNetwork(network);
  issues.push(...graph.issues);
  const routes=unitDoors.map(u=>({unitId:u.id,paths:graph.trace(u.id)}));
  const checkUnitTravel=()=>{
    const interior=plate.units.flatMap(u=>{
      if(!u.fit||!u.roomToFloor)return [];
      const route=traceUnitExitTravel(u.fit);
      const locate=u.roomToFloor;
      return [{id:`${input.floorId}:unit:${u.key}`, route, longest:route?.longest?.points.map(locate)??[]}];
    });
    return {interior,complete:interior.filter(r=>r.route?.samples.length&&r.route.unrouted===0).length};
  };
  const hallEndBranchesFt=stairDoors.length===2?
    [Math.min(...stairDoors.map(s=>station(s.door))),corridorLengthFt-Math.max(...stairDoors.map(s=>station(s.door)))]:null;
  return {network,routes,unitDoors,stairDoors,hallEndBranchesFt,issues,checkUnitTravel,
    connectedToBoth:routes.filter(u=>u.paths.length===2).length,verified:false as const};
}
