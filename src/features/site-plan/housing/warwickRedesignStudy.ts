import { measureStudyFloor } from './portfolioMeasurement';
import { WARWICK_COORDINATED_PLAN } from './warwickCoordinatedFloorPlan';
const [main,upper]=WARWICK_COORDINATED_PLAN.floors;
export const WARWICK_REDESIGN_STUDY = {
  referenceListedSf:5393, main, upper, sizes:WARWICK_COORDINATED_PLAN.floors.map(measureStudyFloor),
} as const;
