import type { HomeDesign } from '../../../src/features/site-plan/housing/originalDesigns';
import type { PortfolioFloorPlan } from '../../../src/features/site-plan/housing/portfolioFloorPlans';

/** Vertical reference surfaces located in earlier, untagged meshes.
 * These are diagnostic datums, not modeled, dimensioned floor plates. */
const existing: Readonly<Record<string,readonly (number|null)[]>> = {
  br01:[.79,null], fr01:[1.68,null], fr02:[3.10,null],
  ga01:[1.49,null], mj02:[.61,null], ga02:[.49,11.09],
};
export function roomEnvelopeSchedule(home: HomeDesign, plan: PortfolioFloorPlan) {
  const overrides=existing[home.exteriorAsset!.slug];
  return plan.floors.map((floor,i)=>({
    label:floor.label,
    z:overrides?.[i] ?? home.heights.slice(0,i).reduce((sum,h)=>sum+h,0),
    fallbackDatum:overrides?.[i]==null?'nominal':'surface',
    rooms:floor.rooms.map(([name,box,kind])=>({name,box,kind})),
  }));
}
