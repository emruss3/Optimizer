import type { MfCandidate } from './generateMfPlan';
import { planHomesOf } from './planHomes';

type ReplayCounts = { units: number | null; gsf: number | null; stalls: number | null; buildings: number };
const number = (value: unknown): number | null =>
  (typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')) && Number.isFinite(Number(value)) ? Number(value) : null;

/** A seed replay is not a stored drawing. Don't publish drift under the archived option's name. */
export function optionReplayMismatch(candidate: MfCandidate, drawn: ReplayCounts, lineage?: { contextId?: string | null | undefined; contextHash?: string | null | undefined }): string | null {
  if ((candidate.contextId && lineage?.contextId && candidate.contextId !== lineage.contextId) ||
      (candidate.contextHash && lineage?.contextHash && candidate.contextHash !== lineage.contextHash)) {
    return 'the generator returned a different design context';
  }
  const fields = [
    ['units', planHomesOf(candidate.metrics), drawn.units],
    ['gross SF', candidate.metrics.gfa_sqft, drawn.gsf],
    ['parking stalls', candidate.metrics.stalls, drawn.stalls],
    ['buildings', candidate.metrics.bars, drawn.buildings],
  ] as const;
  const drift = fields.flatMap(([label, recorded, actual]) => {
    const expected = number(recorded);
    // Older records wrote zero as a placeholder when GSF wasn't captured.
    if (expected == null || (label === 'gross SF' && expected === 0)) return [];
    if (actual == null) return [`${label}: missing from replay`];
    return Math.round(expected) === Math.round(actual) ? [] : [`${label}: ${Math.round(expected).toLocaleString('en-US')} saved, ${Math.round(actual).toLocaleString('en-US')} returned`];
  });
  return drift.length ? drift.join('; ') : null;
}
