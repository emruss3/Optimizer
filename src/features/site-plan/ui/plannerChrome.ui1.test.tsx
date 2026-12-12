import { describe, expect, it } from 'vitest';
import { sortPlannerStatusItems } from './PlannerStatusRail';

/**
 * UI-1 layout contract helpers — SiteWorkspace and SitePlanCanvas own the
 * wiring tests; this file keeps the severity-sort contract next to the rail.
 */
describe('planner chrome helpers (UI-1)', () => {
  it('orders red alerts ahead of amber/sky notices', () => {
    expect(sortPlannerStatusItems([
      { id: 'lanes', summary: 'Lanes', tone: 'sky', body: null },
      { id: 'err', summary: 'Failed', tone: 'red', body: null },
      { id: 'feas', summary: 'Review', tone: 'amber', body: null },
    ]).map(i => i.id)).toEqual(['err', 'feas', 'lanes']);
  });
});
