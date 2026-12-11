import type { FinancialsResult } from '../../api/planFinancials';

/**
 * The pricing engine's unit program for 1023 21st Ave N (fid 553602) as the 12-10 audit read it on the live site: the
 * plan drew 310 homes and the pro forma financed 349, mix 70 / 210 / 66 / 3 (docs/audit/2026-12-10/tieout.md, the
 * 1023 21st Ave N table and finding 1; live_fin.md, "Units priced"). The response itself was not kept, so only the
 * figures the audit quotes are here. Re-record it with the fixture's plan when NUM-1 lands.
 */
export const PRICED_553602: FinancialsResult = {
  available: true,
  units: 349,
  unit_program: {
    units: 349,
    by_type: [
      { unit_type: 'studio', units: 70 },
      { unit_type: '1br', units: 210 },
      { unit_type: '2br', units: 66 },
      { unit_type: '3br', units: 3 },
    ],
  },
};
