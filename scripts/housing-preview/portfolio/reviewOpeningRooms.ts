import { PORTFOLIO_PLACEMENT_DESIGNS } from '../../../src/features/site-plan/housing/portfolioPlacement';
import { portfolioPlanForRevision } from '../../../src/features/site-plan/housing/portfolioFloorPlans';
import { portfolioOpeningCoordination } from '../../../src/features/site-plan/housing/portfolioOpeningCoordination';
for (const home of PORTFOLIO_PLACEMENT_DESIGNS) {
  const plan = portfolioPlanForRevision(home.exteriorAsset!.slug, home.modelRevision ?? '1')!;
  console.log(home.name);
  for (const floor of plan.floors) {
    const c = portfolioOpeningCoordination(floor);
    console.log(' ', floor.label, c.assigned.length, c.assigned.filter(a=>!a.room), c.bedroomsWithoutWindow, c.occupiedZonesWithoutGlazing);
  }
}
