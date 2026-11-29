// Who owns the plan on the sheet, and whether a held offer still applies (audit 22f25e7, P1 ownership coverage).
// Pure so the rules are tested apart from the workspace.

/** True once the user has made the plan on the sheet theirs: an explicit act (save, export, 3D image, photoreal, 4K)
 *  or an edit (the elements on the sheet are no longer the ones the engine put there). */
export function ownsPlan(committed: boolean, engineElements: unknown, sheetElements: unknown): boolean {
  return committed || (engineElements != null && sheetElements !== engineElements);
}

/** A plan a background search found while the user owned the sheet, held for them to show. */
export interface HeldOffer { parcel: string; seq: number }

/** An offer applies only to the parcel it was found for and the search request still running. A parcel change, a
 *  manual option switch or a new competition (each bumps the request sequence) makes it stale. */
export function offerIsCurrent(offer: HeldOffer | null | undefined, parcel: string, seq: number): boolean {
  return !!offer && offer.parcel === parcel && offer.seq === seq;
}
