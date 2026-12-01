/**
 * The assembly tray on the map (map-to-underwriting brief, scope 3): how many parcels are selected, their addresses,
 * the combined mapped area, and Remove / Cancel / Continue. While it is open, clicking a parcel on the map adds it, and
 * clicking it again takes it out. Continue opens the assemblage dialog on the same selection. With a project open,
 * "Add N to <project>" adds the selection to it as a separate, named step and reports what was added.
 */
import React from 'react';
import { X, Layers } from 'lucide-react';
import { useAssembly, combinedArea } from '../store/assembly';
import MultiParcelAnalysis from './MultiParcelAnalysis';
import { useActiveProject } from '../store/project';

const fmtArea = (sf: number, acres: number) => (acres >= 1 ? `${acres.toLocaleString(undefined, { maximumFractionDigits: 2 })} acres` : `${Math.round(sf).toLocaleString()} SF`);

const SelectionTray: React.FC = () => {
  const { active, parcels, reviewing, remove, cancel, review } = useAssembly();
  const { id: projectId, name: projectName } = useActiveProject();
  const [adding, setAdding] = React.useState(false);
  const [addResult, setAddResult] = React.useState<{ added: number; already: number; failed: string[] } | null>(null);
  React.useEffect(() => setAddResult(null), [parcels.length, projectId]);
  if (!active && !reviewing) return null;
  // Adding the selection to a project is its own step, naming the project and the count first (map page brief, item 1).
  // A retry skips parcels already in the project, so it never adds one twice.
  const addToProject = async () => {
    if (!projectId || adding) return;
    setAdding(true);
    const st = useActiveProject.getState();
    let added = 0, already = 0; const failed: string[] = [];
    for (const p of parcels) {
      if (useActiveProject.getState().selectedParcels.has(p.id)) { already++; continue; }
      await st.addParcel(p.id, p as never);
      if (useActiveProject.getState().selectedParcels.has(p.id)) added++; else failed.push(p.address);
    }
    setAdding(false);
    setAddResult({ added, already, failed });
  };
  const total = combinedArea(parcels);
  const areaNote = total.source === 'mapped' ? 'mapped' : total.source === 'mixed' ? 'mapped where outlined, else from the record' : total.source === 'record' ? 'from the record' : null;
  return (
    <>
      {active && !reviewing && (
        <section className="absolute bottom-3 left-1/2 z-20 w-[min(36rem,calc(100%-1.5rem))] -translate-x-1/2 rounded-lg border border-violet-200 bg-white/95 p-3 shadow-lg" aria-label="Parcels to assemble" data-testid="selection-tray">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-gray-900">
              <Layers className="h-4 w-4 text-violet-600" />
              <span data-testid="tray-count">{parcels.length} parcel{parcels.length === 1 ? '' : 's'}</span>
              {total.sqft > 0 && <span className="font-normal text-gray-600" data-testid="tray-area">· {fmtArea(total.sqft, total.acres)}{areaNote ? ` (${areaNote})` : ''}</span>}
            </div>
            <button type="button" onClick={cancel} className="rounded p-1 text-gray-500 hover:bg-gray-100 focus-ring" aria-label="Cancel assembling parcels" data-testid="tray-cancel-x">
              <X className="h-4 w-4" />
            </button>
          </div>
          <p className="mt-1 text-xs text-gray-600">Click parcels on the map to add them. They must touch and share a zoning district to plan as one site.</p>
          {parcels.length > 0 && (
            <ul className="mt-2 flex max-h-24 flex-wrap gap-1.5 overflow-y-auto" data-testid="tray-list">
              {parcels.map(p => (
                <li key={p.id} className="inline-flex items-center gap-1 rounded-full border border-violet-200 bg-violet-50 py-0.5 pl-2 pr-1 text-xs text-violet-900">
                  <span className="max-w-[14rem] truncate">{p.address}</span>
                  <button type="button" onClick={() => remove(p.id)} className="rounded-full p-0.5 hover:bg-violet-100 focus-ring" aria-label={`Remove ${p.address}`}>
                    <X className="h-3 w-3" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {addResult && (
            <p className={`mt-2 text-xs ${addResult.failed.length ? 'text-red-700' : 'text-emerald-700'}`} role="status" data-testid="tray-add-result">
              {addResult.added > 0 && `Added ${addResult.added} to “${projectName}”. `}
              {addResult.already > 0 && `${addResult.already} already in it. `}
              {addResult.failed.length > 0 && `Not added: ${addResult.failed.join(', ')}. Try again to add only those.`}
            </p>
          )}
          <div className="mt-2 flex flex-wrap justify-end gap-2">
            {projectId && (
              <button type="button" onClick={() => void addToProject()} disabled={parcels.length === 0 || adding} className="rounded border border-violet-300 px-3 py-1.5 text-sm text-violet-800 hover:bg-violet-50 disabled:opacity-50 focus-ring" data-testid="tray-add-to-project">
                {adding ? 'Adding…' : `Add ${parcels.length} to “${projectName ?? 'the open project'}”`}
              </button>
            )}
            <button type="button" onClick={cancel} className="rounded border border-gray-300 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 focus-ring" data-testid="tray-cancel">Cancel</button>
            <button type="button" onClick={() => review(true)} disabled={parcels.length === 0} className="rounded bg-violet-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-violet-700 disabled:opacity-50 focus-ring" data-testid="tray-continue">
              Continue
            </button>
          </div>
        </section>
      )}
      {/* back from the dialog, the tray is still collecting */}
      <MultiParcelAnalysis isOpen={reviewing} onClose={() => review(false)} />
    </>
  );
};

export default SelectionTray;
