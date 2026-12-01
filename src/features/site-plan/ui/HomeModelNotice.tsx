import type { MassingData } from './massingData';

export function HomeModelNotice({ issues, selectedId }: {
  issues: MassingData['homeModelIssues'];
  selectedId?: string | null | undefined;
}) {
  if (!issues?.length) return null;
  const selected = issues.find(issue => issue.id === selectedId);
  return (
    <p role="status" className="pointer-events-none absolute bottom-16 left-2 z-10 max-w-sm rounded bg-amber-50/95 px-2 py-1 text-xs text-amber-950 shadow-sm" data-testid="schematic-home-notice">
      {selected ? `Selected home shown as schematic massing. ${selected.reason}` : `${issues.length} assigned ${issues.length === 1 ? 'home is' : 'homes are'} shown as schematic massing, not the selected plan ${issues.length === 1 ? 'model' : 'models'}.`}
    </p>
  );
}
