import { describe, it, expect } from 'vitest';
import { proformaSourcesWanted } from './sources';

describe('proforma sources load with the screen that shows them (CAP-4 step 4)', () => {
  const closed = { dockOpen: false, dockTab: 'tabulation' };

  it('stays off the plan itself', () => {
    expect(proformaSourcesWanted({ projectTab: 'planner', ...closed })).toBe(false);
  });

  it('loads for Financials, Overview, Documents, and the Financials dock', () => {
    expect(proformaSourcesWanted({ projectTab: 'financials', ...closed })).toBe(true);
    expect(proformaSourcesWanted({ projectTab: 'overview', ...closed })).toBe(true);
    expect(proformaSourcesWanted({ projectTab: 'documents', ...closed })).toBe(true);
    expect(proformaSourcesWanted({ projectTab: 'planner', dockOpen: true, dockTab: 'financials' })).toBe(true);
    expect(proformaSourcesWanted({ projectTab: 'planner', dockOpen: true, dockTab: 'schemes' })).toBe(false);
  });
});
