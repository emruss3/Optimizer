import { describe, expect, it } from 'vitest';
import { financialsPlan } from './planFinancials';

describe('financialsPlan retaining-wall metrics', () => {
  it('carries gradeSite wall face SF into metrics for MF sitework construction', () => {
    const plan = financialsPlan({
      kind: 'mf',
      units: 40,
      gsf: 52_000,
      stories: 3,
      stalls: 60,
      retainingWallSf: 1_850,
      retainingWallLf: 120,
    });
    expect(plan).toMatchObject({
      metrics: {
        units: 40,
        gsf: 52_000,
        retaining_wall_sf: 1_850,
        retaining_wall_lf: 120,
      },
    });
  });

  it('omits wall metrics when gradeSite reported no walls', () => {
    const plan = financialsPlan({ kind: 'sf', units: 12, streetFt: 400, retainingWallSf: 0, retainingWallLf: 0 });
    expect(plan?.metrics).not.toHaveProperty('retaining_wall_sf');
    expect(plan?.metrics).not.toHaveProperty('retaining_wall_lf');
  });
});
