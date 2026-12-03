/**
 * The most homes an apartment note can reach (owner, 12-02: "We're not maxing out the units for some reason, and the
 * ai isn't trying to re-design to use the full site. it's offering suggestions without executing."). When a note asks
 * for more homes, the AI's change is not the only one tried: every listed parti with one to three buildings (at the
 * AI's depth, or 64 ft) is realized by the engine, and the plan with the most homes it can build is kept.
 */
import type { MfFeedbackRealized } from './generateMfPlan';

export interface MfChanges { pattern: string | null; params: Record<string, number | boolean> }

const key = (c: MfChanges) => JSON.stringify([c.pattern ?? null, Object.keys(c.params).sort().map(k => [k, c.params[k]])]);

/** The AI's change first, then each parti with one to three buildings; no duplicates, at most `max`. */
export function maximizeCandidates(base: MfChanges, patterns: string[], max = 13): MfChanges[] {
  const depth = typeof base.params.bar_depth_ft === 'number' ? base.params.bar_depth_ft : 64;
  const out: MfChanges[] = [base];
  for (const pattern of patterns) {
    for (const bars of [1, 2, 3]) out.push({ pattern, params: { ...base.params, bar_count: bars, bar_depth_ft: depth } });
  }
  const seen = new Set<string>();
  return out.filter(c => { const k = key(c); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, max);
}

export interface MaximizeResult { best: { changes: MfChanges; realized: MfFeedbackRealized; units: number } | null; tried: number; built: number }

/** Realize each candidate in turn (one engine call each) and keep the one with the most homes. */
export async function searchMaxUnits(
  candidates: MfChanges[],
  realize: (c: MfChanges) => Promise<MfFeedbackRealized>,
  opts: { target?: number | null; isCurrent?: () => boolean } = {},
): Promise<MaximizeResult> {
  let best: MaximizeResult['best'] = null, tried = 0, built = 0;
  for (const c of candidates) {
    if (opts.isCurrent && !opts.isCurrent()) break;
    tried++;
    const r = await realize(c);
    const units = typeof r.checks?.units === 'number' ? r.checks.units : null;
    if (!r.plan || units == null) continue;
    built++;
    if (!best || units > best.units) best = { changes: c, realized: r, units };
    if (opts.target != null && best.units >= opts.target) break;
  }
  return { best, tried, built };
}
