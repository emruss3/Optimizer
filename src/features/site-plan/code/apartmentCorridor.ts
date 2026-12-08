/** IBC 2024 §§1005.3.2, 1005.7.1, 1020.3 and 1020.4.
 * Scope: common R-2 egress corridors. Measure to finished faces and fixed
 * obstructions. Door evidence is separate from the undisturbed clear width. */
export interface CommonCorridorEvidence {
  id: string;
  occupantsServed: number | null;
  narrowestFinishedClearIn: number | null;
  /** Confirm both qualifying sprinklers and emergency voice/alarm before using 0.15. */
  qualifiesForReducedEgressCapacity: boolean | null;
  /** Intrusion into the required egress width. Null = not measured. */
  doorSwings: readonly { fullyOpenIntrusionIn: number; leastRemainingDuringSwingIn: number }[] | null;
  /** Includes actual maneuvering/turning/passing spaces on the scoped accessible route. */
  accessibleRouteGeometry: boolean | null;
}

export function screenCommonCorridor(c: CommonCorridorEvidence) {
  const n = c.occupantsServed;
  const valid = (x: number | null) => x != null && Number.isFinite(x) && x >= 0;
  const knownLoad = n != null && Number.isSafeInteger(n) && n > 0;
  const reduced = c.qualifiesForReducedEgressCapacity === true;
  const requiredIn = knownLoad ? Math.max(n < 50 ? 36 : 44, n * (reduced ? .15 : .20)) : null;
  const failures: string[] = [], pending: string[] = [];
  if (requiredIn == null || !valid(c.narrowestFinishedClearIn)) pending.push('Measured occupant load and corridor clear width');
  else if (c.narrowestFinishedClearIn! < requiredIn) failures.push('Finished corridor clear width');
  if (c.doorSwings == null || requiredIn == null || c.doorSwings.some(d=>
    !valid(d.fullyOpenIntrusionIn) || !valid(d.leastRemainingDuringSwingIn))) pending.push('Door-swing geometry');
  else if (c.doorSwings.some(d=>d.fullyOpenIntrusionIn>7 || d.leastRemainingDuringSwingIn < requiredIn/2))
    failures.push('Door swing encroaches on required egress width');
  if (c.accessibleRouteGeometry === false) failures.push('Accessible route clearances');
  if (c.accessibleRouteGeometry == null) pending.push('Maneuvering, turns and passing spaces');
  return {id:c.id,requiredIn,failures,pending};
}
