import type { Element, SiteMetrics } from '../../../engine/types';
import { parkingFacilityFromElements, parkingSupplyTruth } from '../api/parkingFacility';
import { residentCirculationForGarage } from './residentCirculation';
import type { Pt } from '../scene/frame';
import type { DrawingScene, SceneBuilding, ScenePolygons } from '../scene/types';

export function buildStackParking(scene: DrawingScene, elements: Element[], metrics: SiteMetrics | null, parcelRing: number[][] | null, frontageLine: number[][] | null) {
  const garages = elements.filter(e => e.type === 'parking' && e.properties?.structured === true);
  return {
    supply: parkingSupplyTruth(elements, metrics),
    garages: garages.flatMap(garage => {
      const feature = scene.features.find(f => f.id === garage.id);
      if (!feature) return [];
      // Check this facility independently. A surface count, or a second garage,
      // must not become a stall count on the selected garage.
      const facility = parkingFacilityFromElements([garage, ...elements.filter(e => e.type === 'circulation')], {
        planRevision: scene.identity.planRevision,
        layout: 'connected',
        parcelRing: frontageLine ? parcelRing : null,
        frontageLines: frontageLine ? [frontageLine] : null,
      });
      const levelPolygons:Record<string,ScenePolygons>=Object.fromEntries((facility?.levels??[]).map(l=>[l.id,l.slab?[l.slab.coordinates.map(r=>r.map(scene.frame.toFeet))]:[]]));
      return facility ? [{ feature, facility, levelPolygons, residentRoutes:residentCirculationForGarage(garage.properties?.garageResidentRoutes,scene,facility) }] : [];
    }),
  };
}
export type StackParking = ReturnType<typeof buildStackParking>;
/** The level a garage review opens on: the first parking level at grade (P1), else the lowest one listed. */
export function firstParkingLevelId(parking: Pick<StackParking, 'garages'>): string | null {
  const levels = parking.garages.flatMap(g => g.facility.levels);
  const atGrade = levels.filter(l => l.index > 0).sort((a, b) => a.index - b.index)[0];
  return (atGrade ?? levels[0])?.id ?? null;
}
export type StackGarage = StackParking['garages'][number];

function contains(ring: Pt[], [x, y]: Pt) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i]!, [bx, by] = ring[j]!;
    if ((ay > y) !== (by > y) && x < (bx-ax)*(y-ay)/(by-ay)+ax) hit = !hit;
  }
  return hit;
}
export function garageOverlaidBy(building: SceneBuilding, garages: StackGarage[]) {
  if (!building.parkingLevels) return null;
  const matching = garages.filter(({feature}) => feature.polygons.some(([outer, ...holes]) =>
    outer && contains(outer, building.labelPoint) && !holes.some(h => contains(h, building.labelPoint))));
  return matching.length === 1 ? matching[0]! : null;
}

export interface StackLevel {
  id: string;
  label: string;
  kind: 'parking' | 'housing';
  baseFt: number;
  polygons: ScenePolygons;
  garage?: StackGarage;
}
export function parkingStackLevel(garage:StackGarage,level:StackGarage['facility']['levels'][number],prefix=''):StackLevel {
  const label=level.displayLabel??`${level.index<0?`B${-level.index}`:`P${level.index}`}`;
  return {id:level.id,label:prefix?prefix+label:label+' · Parking',kind:'parking',
    baseFt:level.elevationFt??0,polygons:garage.levelPolygons[level.id]??[],garage};
}
export function buildingLevels(building: SceneBuilding, garage: StackGarage | null): StackLevel[] {
  const result:StackLevel[]=garage?.facility.levels.filter(l=>l.index<0).map(l=>parkingStackLevel(garage,l))??[];
  const groups=new Map<string,StackGarage['facility']['levels']>();
  for(const l of garage?.facility.levels.filter(l=>l.index>0)??[]){
    const group=l.deckGroup??l.id;
    const bucket=groups.get(group)??[];
    bucket.push(l);groups.set(group,bucket);
  }
  const positive=[...groups.values()];
  building.height.levelsFt.forEach((_,i)=>{
    const garageLevel=i<building.parkingLevels;
    const found=garageLevel?positive[i]:undefined;
    const baseFt=i?building.height.levelsFt[i-1]!:0;
    if(found&&garage){
      for(const p of found)result.push({...parkingStackLevel(garage,p),baseFt:p.displayLabel?p.elevationFt??baseFt:baseFt});
    }else result.push({id:`${building.id}-story-${i+1}`,
      label:garageLevel?`P${i+1} · Parking`:`R${i-building.parkingLevels+1} · Apartments`,
      kind:garageLevel?'parking':'housing',baseFt,polygons:garageLevel?[]:building.polygons});
  });
  // Explicit zone geometry is still reviewable if it is not a podium story.
  for(const group of positive.slice(building.parkingLevels))if(garage)for(const l of group)result.push(parkingStackLevel(garage,l));
  return result.sort((a,b)=>a.baseFt-b.baseFt);
}
