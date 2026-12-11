/**
 * The rates the Grading tab prices its own cut, fill and walls at: the pro forma's, read off its budget lines, so the
 * tab and the budget price one quantity one way.
 *
 * The earthwork rate alone is enough (site audit 12-10, GP-6 and NUM-10d: 2622 W Heiman St, 468 and 451 Ponder Pl).
 * A plan with no retaining wall has no wall line in its budget, and asking for both rates left the Earthwork cost tile
 * at "n/a" on exactly the plans whose earthwork the engine had priced. With no wall line the walls stay unpriced.
 */
import type { EngineBudgetLine } from './planFinancials';

export interface GradingRates {
  /** $ per cubic yard of excavation */
  excavationCy: number;
  /** $ per sq ft of exposed wall face; absent when the budget has no retaining-wall line */
  wallFaceSf?: number;
  /** $ per cubic yard of imported fill */
  borrowCy?: number;
  /** $ per truck load of surplus hauled off, and the cubic yards a load carries */
  haulLoad?: number;
  haulCyPerLoad?: number;
}

export function gradingRates(budget: ReadonlyArray<EngineBudgetLine> | null | undefined): GradingRates | undefined {
  const rate = (re: RegExp) => budget?.find(l => re.test(l.line))?.rate;
  const excavationCy = rate(/earthwork/i), wallFaceSf = rate(/retaining wall/i), borrowCy = rate(/borrow/i);
  if (excavationCy == null) return undefined;
  // the haul-off line carries its own truck size: "Export surplus (haul off, 7,000 CY)", 700 loads
  const haul = budget?.find(l => /export surplus/i.test(l.line));
  const haulCy = haul ? Number(/([\d,]+) CY/.exec(haul.line)?.[1]?.replace(/,/g, '')) : NaN;
  const haulCyPerLoad = haul?.qty && Number.isFinite(haulCy) ? haulCy / haul.qty : undefined;
  return {
    excavationCy,
    ...(wallFaceSf != null ? { wallFaceSf } : {}),
    ...(borrowCy != null ? { borrowCy } : {}),
    ...(haul?.rate != null && haulCyPerLoad ? { haulLoad: haul.rate, haulCyPerLoad } : {}),
  };
}
