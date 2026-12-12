/**
 * One sentence for empty lots on the 3D notice, from the plan's own schedule
 * (NEW-1): both looks and the preview strip must agree on the same count.
 */
export type EmptyLotNoticeInput = {
  /** Lots with no home on the base plan (pads only). */
  emptyLots: number;
  /** Detached house pads on the base plan. */
  totalLots: number;
  /** Catalog homes drawn for preview only (not yet on the plan). */
  previewedLots?: number | null;
  /** Background starter screening still choosing homes. */
  screeningPending?: boolean;
  /** Screening was dropped because the plan changed (or similar). */
  screeningSkipped?: string | null;
};

/** Plain status text for the 3D home notice / strip. Null when there is nothing to say. */
export function emptyLotNoticeText(input: EmptyLotNoticeInput): string | null {
  const { emptyLots, totalLots, previewedLots = 0, screeningPending, screeningSkipped } = input;
  if (screeningPending && totalLots > 0) {
    return `Choosing homes for ${totalLots} lot${totalLots === 1 ? '' : 's'}…`;
  }
  if (screeningSkipped) return screeningSkipped;
  const preview = previewedLots ?? 0;
  if (preview > 0 && emptyLots > 0) {
    return `${emptyLots} of ${totalLots} lot${totalLots === 1 ? ' is' : 's are'} empty. ${preview} show catalog homes for preview only.`;
  }
  if (preview > 0 && emptyLots === 0) {
    return `${preview} of ${totalLots} lot${totalLots === 1 ? '' : 's'} show catalog homes for preview only.`;
  }
  if (emptyLots <= 0) return null;
  return emptyLots === 1
    ? '1 lot is empty and shows its building pad only.'
    : `${emptyLots} lots are empty and show their building pad only.`;
}
