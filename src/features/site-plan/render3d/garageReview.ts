import type { ParkingFacility, ParkingLevel, ParkingPoint } from '../api/parkingFacility';
import type { ResidentCirculation } from './residentCirculation';
import type { StackParking } from './buildingStack';

export interface GarageReviewModel extends StackParking {
  key: string;
  contextId: string | null;
  frontageLine: number[][] | null;
  frontageSource: 'mapped' | 'unavailable';
  streetBreak?: {from:number[];to:number[]} | null;
}
export interface GarageReviewLevel {
  facility: ParkingFacility;
  level: ParkingLevel;
  garageId: string;
  residentRoutes?: ResidentCirculation[];
}
export function garageReviewLevels(model: GarageReviewModel | null | undefined): GarageReviewLevel[] {
  return (model?.garages??[]).flatMap(({facility,feature,residentRoutes})=>facility.levels.map(level=>({facility,level,garageId:feature.id,residentRoutes:residentRoutes[level.id]??[]})));
}
export function garageLevelLabel(index:number) { return index<0?`B${-index}`:`P${index}`; }
export function reviewLevelData({facility,level,residentRoutes}:GarageReviewLevel) {
  const atEntry=level.streetEntry??level.index===1;
  const access=facility.accessPoints.filter(a=>a.atFt&&!a.assumed&&
    (a.connectsLevelIds.includes(level.id)||(atEntry&&a.kind==='curb')));
  const portals=access.filter(a=>a.kind==='portal');
  const curb=access.find(a=>a.kind==='curb');
  const aisles=facility.aisles.filter(a=>a.levelId===level.id);
  const ramps=facility.ramps.filter(r=>r.fromLevelId===level.id||r.toLevelId===level.id);
  const reservations=(facility.reservations??[]).filter(r=>r.floorIndex===level.index);
  const stalls=facility.stalls.filter(s=>s.levelId===level.id&&s.footprint);
  const join=(a:string,b:string)=>facility.drivingGraph.edges.some(([x,y])=>(x===a&&y===b)||(x===b&&y===a));
  const shapeLinks: Array<[ParkingPoint,ParkingPoint]>=[];
  for(const p of portals)if(p.atFt&&curb?.atFt&&join(p.id,curb.id))shapeLinks.push([curb.atFt,p.atFt]);
  const status=facility.schematic||!level.slab?'Garage layout not modeled.'
    :!atEntry&&!ramps.length?'No modeled ramp or landings. Inter-level access is unresolved.'
    :!atEntry&&!stalls.some(s=>s.reachable===true)?'Ramp shown. A continuous street-to-level connection is not established.'
    :atEntry&&!portals.length?'No modeled garage portal.'
    :atEntry&&!curb?'Mapped street connection not established.'
    :atEntry&&!portals.some(p=>curb&&join(p.id,curb.id)&&aisles.some(a=>join(p.id,a.id)))?'Street-to-aisle connection incomplete.'
    :'Modeled access links shown. Vehicle turning and clearance are not verified.';
  const residentRoute=residentRoutes?.[0]??null;
  const residentStatus=residentRoute?.status??(reservations.some(r=>r.kind==='pedestrian')
    ? 'Pedestrian space reserved. The route from the garage to an apartment is not modeled.'
    : 'Resident route unresolved. No mapped pedestrian connection from this garage floor to a residential core.');
  return {access,aisles,ramps,reservations,stalls,shapeLinks,status,residentStatus,residentRoute};
}
