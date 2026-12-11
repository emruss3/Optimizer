import type { MassingData } from './massingData';

export function HomeModelNotice({ issues, selectedId }: {
  issues: MassingData['homeModelIssues'];
  selectedId?: string | null | undefined;
}) {
  if (!issues?.length) return null;
  const selected = issues.find(issue => issue.id === selectedId);
  const fallbackCount = issues.filter(i => i.kind !== 'study' && i.kind !== 'unassigned').length;
  const unassignedCount = issues.filter(i => i.kind === 'unassigned').length;
  const studyCount = issues.length - fallbackCount - unassignedCount;
  const overview = [
    ...(fallbackCount ? [`${fallbackCount} assigned ${fallbackCount === 1 ? 'home has' : 'homes have'} no eligible catalog model to show.`] : []),
    // Empty, as the Homes panel and the schedule say it (it read "unassigned")
    ...(unassignedCount ? [`${unassignedCount} ${unassignedCount === 1 ? 'lot is' : 'lots are'} empty and ${unassignedCount === 1 ? 'shows its' : 'show their'} building pad only.`] : []),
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
  return (
    <p role="status" className="pointer-events-none absolute bottom-16 left-2 z-10 max-w-sm rounded bg-amber-50/95 px-2 py-1 text-xs text-amber-950 shadow-sm" data-testid="schematic-home-notice">
      {selectedLabel ?? overview}
    </p>
  );
}
