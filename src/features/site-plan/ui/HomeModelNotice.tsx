import type { MassingData } from './massingData';
import { emptyLotNoticeText, type EmptyLotNoticeInput } from './emptyLotNotice';

export type HomeLotNotice = EmptyLotNoticeInput;

export function HomeModelNotice({ issues, selectedId, lotNotice }: {
  issues: MassingData['homeModelIssues'];
  selectedId?: string | null | undefined;
  /** Empty-lot counts from the base plan (NEW-1). When set, unassigned issues are not recounted. */
  lotNotice?: HomeLotNotice | null | undefined;
}) {
  const selected = issues?.find(issue => issue.id === selectedId);
  const fallbackCount = (issues ?? []).filter(i => i.kind !== 'study' && i.kind !== 'unassigned').length;
  const studyCount = (issues ?? []).filter(i => i.kind === 'study').length;
  // Prefer the plan's own empty-lot count so Review, Illustrated and the preview strip agree.
  const emptyFromPlan = lotNotice ? emptyLotNoticeText(lotNotice) : null;
  const unassignedCount = lotNotice ? 0 : (issues ?? []).filter(i => i.kind === 'unassigned').length;
  const overview = [
    ...(fallbackCount ? [`${fallbackCount} assigned ${fallbackCount === 1 ? 'home has' : 'homes have'} no eligible catalog model to show.`] : []),
    ...(emptyFromPlan ? [emptyFromPlan] : unassignedCount ? [`${unassignedCount} ${unassignedCount === 1 ? 'lot is' : 'lots are'} empty and ${unassignedCount === 1 ? 'shows its' : 'show their'} building pad only.`] : []),
    ...(studyCount ? [`${studyCount} authored ${studyCount === 1 ? 'model is' : 'models are'} shown for study only.`] : []),
    ...(fallbackCount ? ['Choose a catalog home that fits. No substitute house is shown.'] : []),
  ].join(' ');
  const selectedLabel = selected
    ? [
        selected.kind === 'study' ? 'Selected plan model is study-only.' : selected.kind === 'unassigned' ? 'This lot is empty: no home is chosen for it.' : 'Selected home has no eligible catalog model to show.',
        selected.designId ? `Design ${selected.designId}.` : null,
        selected.reason,
        selected.kind == null ? 'Choose a catalog home that fits. No substitute house is shown.' : null,
      ].filter(Boolean).join(' ')
    : null;
  const text = selectedLabel ?? overview;
  if (!text) return null;
  return (
    <p role="status" className="pointer-events-none absolute bottom-16 left-2 z-10 max-w-sm rounded bg-amber-50/95 px-2 py-1 text-xs text-amber-950 shadow-sm" data-testid="schematic-home-notice">
      {text}
    </p>
  );
}
