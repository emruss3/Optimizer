// The drawing of a saved scheme, fetched without touching the workspace: a
// view-only replay from the scheme's seed and pins under the context it was
// saved with. Nothing is persisted and the plan on screen does not change.
import { planRevision } from '../scene/buildScene';
import type { Element } from '../../../engine/types';
import {
  generateMfSitePlan,
  generateMfSitePlanV2,
  generateThSitePlan,
  isSeedFamilyResponse,
  readMfCandidateArchive,
  mfPlanToElements,
  seedFamilyPlanToElements,
  type MfCandidate,
} from './generateMfPlan';

export const isTownhomeScheme = (c: MfCandidate): boolean => c.metrics.unit_w_ft != null;

export async function loadSchemeDrawing(
  ogcFid: number,
  c: MfCandidate,
  opts?: { parcelRing?: number[][] | null; frontageLines?: number[][][] | null },
): Promise<Element[] | null> {
  const genOpts = { seed: c.seed, pins: c.pins, parentId: c.parentId, persist: false };
  const resp = c.archivedOptionNumber ? await readMfCandidateArchive(ogcFid, c) : c.contextId
    ? isTownhomeScheme(c)
      ? await generateThSitePlan(ogcFid, c.contextId, genOpts)
      : await generateMfSitePlanV2(ogcFid, c.contextId, genOpts)
    : await generateMfSitePlan(ogcFid, genOpts);
  if (!resp || resp.error || !resp.buildings || resp.buildings.length === 0) return null;
  const mapped = isSeedFamilyResponse(resp)
    ? seedFamilyPlanToElements(resp, {
        house: (resp as { typology?: string }).typology === 'single_family',
        parcelRing: opts?.parcelRing ?? null,
        frontageLines: opts?.frontageLines ?? null,
      })
    : mfPlanToElements(resp);
  if(c.expectedDrawingRevision&&planRevision(mapped.elements,{
    units:mapped.metrics?.totalUnits??null,stalls:mapped.metrics?.stallsDrawn??mapped.metrics?.stallsProvided??null,
    status:mapped.metrics?.parkingStatus??null,
  })!==c.expectedDrawingRevision)return null;
  return mapped.elements.length > 0 ? mapped.elements : null;
}
