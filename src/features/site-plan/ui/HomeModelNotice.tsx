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
    ...(fallbackCount ? [`${fallbackCount} assigned ${fallbackCount === 1 ? 'home is' : 'homes are'} shown as schematic massing, not the selected plan ${fallbackCount === 1 ? 'model' : 'models'}.`] : []),
    ...(unassignedCount ? [`${unassignedCount} catalogue ${unassignedCount === 1 ? 'suggestion is' : 'suggestions are'} not assigned. Generic massing is shown on those lots.`] : []),
    ...(studyCount ? [`${studyCount} authored ${studyCount === 1 ? 'model is' : 'models are'} shown for study only.`] : []),
    ...(fallbackCount ? ['No silent substitution — re-select an authored model that fits this lot.'] : []),
  ].join(' ');
  const selectedLabel = selected
    ? [
        selected.kind === 'study' ? 'Selected plan model is study-only.' : selected.kind === 'unassigned' ? 'This lot has no assigned house plan.' : 'Selected home shown as schematic massing.',
        selected.designId ? `Design ${selected.designId}.` : null,
        selected.reason,
        selected.kind == null ? 'Re-select an authored model that fits — the app will not substitute quietly.' : null,
      ].filter(Boolean).join(' ')
    : null;
  return (
    <p role="status" className="pointer-events-none absolute bottom-16 left-2 z-10 max-w-sm rounded bg-amber-50/95 px-2 py-1 text-xs text-amber-950 shadow-sm" data-testid="schematic-home-notice">
      {selectedLabel ?? overview}
    </p>
  );
}
