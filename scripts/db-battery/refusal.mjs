/** Check the refusal and its physical evidence, not the reason string alone. */
export function verdictMismatch(floor, solve) {
  const b = solve?.buildability ?? {};
  if (solve?.error !== 'planner_generation_not_allowed') {
    return `expected the refusal (buildability verdict '${floor.expectVerdict}'), got ${solve?.error ? `error '${solve.error}'` : 'a plan'}`;
  }
  if (b.verdict !== floor.expectVerdict) return `expected buildability verdict '${floor.expectVerdict}', got '${b.verdict ?? 'none'}'`;
  if (floor.expectSuggestedTypology && b.suggested_typology !== floor.expectSuggestedTypology) {
    return `expected suggested typology '${floor.expectSuggestedTypology}', got '${b.suggested_typology ?? 'none'}'`;
  }
  const depth = floor.expectDepthEvidence;
  if (depth) {
    const { max_inscribed_width_ft: width, min_width_ft: required, envelope_sqft: area } = b;
    if (![width, required, area].every(Number.isFinite)
      || width <= 0 || width > depth.maxMeasuredWidthFt
      || required < depth.minRequiredWidthFt || width >= required
      || area < depth.minEnvelopeSqft) {
      return `depth refusal lacks matching evidence (width ${width ?? 'none'} ft, required ${required ?? 'none'} ft, envelope ${area ?? 'none'} SF)`;
    }
  }
  return null;
}
