import { measureStraightHall } from '../code/apartmentEgressGeometry';
import { screenCommonCorridor } from '../code/apartmentCorridor';
import type { StudyPlate } from './unitStudy';

/** Read the generated geometry, never fill evidence gaps with a code default. */
export function apartmentStudyEgress(plate: StudyPlate) {
  if (plate.corridors.length!==1 || !plate.footprint[0]?.[0]) return null;
  const measured=measureStraightHall({
    footprint:plate.footprint.flat(2), hall:plate.corridors[0]!, nominalWidthFt:plate.corridorFt,
    stairReservations:plate.cores.filter((_,i)=>plate.coreKinds[i]==='stair'),
    unitDoors:plate.units.flatMap(u=>u.fit&&u.roomToFloor?[u.roomToFloor(u.fit.entry)]:[]),
  });
  if (!measured) return null;
  const clearance=screenCommonCorridor({id:'common hall',occupantsServed:null,narrowestFinishedClearIn:null,
    qualifiesForReducedEgressCapacity:null,doorSwings:null,accessibleRouteGeometry:null});
  return {...measured, clearance, pending:['Actual stair doors, stairs and landings','Exit discharge to public way',
    'Complete in-unit travel, route capacity and accessible clearances']};
}
