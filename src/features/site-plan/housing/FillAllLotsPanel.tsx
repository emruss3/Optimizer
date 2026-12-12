import { useMemo, useState } from 'react';
import type { Element } from '../../../engine/types';
import { SELECTABLE_HOME_DESIGNS, type HomeDesign } from './originalDesigns';
import { fillAllLotsSummary, planFillAllLots, type MixTarget } from './fillAllLots';
import type { ConceptRequest } from './carry';
import { isProvisionalPad } from './starterHomes';
import { residentialHomes } from './placement';

type Props = {
  elements: Element[];
  designs: readonly HomeDesign[];
  siteBoundary?: Element['geometry'] | null | undefined;
  maxHeightFt?: number | null | undefined;
  maxStories?: number | null | undefined;
  /** Selected house pads; when scope is "selection", only these lots are filled. */
  selectedHouseIds?: readonly string[];
  onCommit: (requests: ConceptRequest[]) => boolean;
};

const DEFAULT_PICKS = 3;

/** SF-8: one action that fills lots from a target mix. */
export default function FillAllLotsPanel({
  elements, designs, siteBoundary, maxHeightFt, maxStories, selectedHouseIds = [], onCommit,
}: Props) {
  // Prefer offered catalogue homes the starter would try (selectable), not estate side-loads first.
  const offered = useMemo(() => {
    const selectable = SELECTABLE_HOME_DESIGNS.filter(d => designs.some(x => x.id === d.id));
    const list = selectable.length ? selectable : [...designs];
    return list.slice(0, Math.max(DEFAULT_PICKS, 3));
  }, [designs]);
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<'all' | 'selection'>('all');
  const [noAdjacent, setNoAdjacent] = useState(true);
  const [targets, setTargets] = useState<MixTarget[]>(() =>
    offered.slice(0, DEFAULT_PICKS).map((d, i) => ({
      designId: d.id,
      percent: i === 0 ? 40 : i === 1 ? 40 : 20,
    })));
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [lastCounts, setLastCounts] = useState<Record<string, number> | null>(null);

  const emptyCount = useMemo(() => {
    const houses = residentialHomes(elements).filter(h => !h.properties.townhome);
    const scoped = scope === 'selection' && selectedHouseIds.length
      ? houses.filter(h => selectedHouseIds.includes(h.id))
      : houses;
    return scoped.filter(h => isProvisionalPad(h) || !h.properties.housingDesignId).length;
  }, [elements, scope, selectedHouseIds]);

  const setPercent = (designId: string, percent: number) => {
    setTargets(old => {
      const next = old.filter(t => t.designId !== designId);
      if (percent > 0) next.push({ designId, percent });
      return next;
    });
    setLastCounts(null);
  };

  return (
    <details open={open} onToggle={e => setOpen(e.currentTarget.open)} className="home-options" data-testid="fill-all-lots">
      <summary>Fill all lots</summary>
      <p>Set a target mix, then place every empty lot in one undoable change. A lot the mix cannot take still gets the closest outside-mix home (by heated area) that fits. v1: first three selectable designs; selection scope is the current lot.</p>
      <label>Scope{' '}
        <select value={scope} onChange={e => setScope(e.target.value === 'selection' ? 'selection' : 'all')} data-testid="fill-all-scope">
          <option value="all">All empty lots ({emptyCount})</option>
          <option value="selection" disabled={!selectedHouseIds.length}>Current selection</option>
        </select>
      </label>
      <label className="home-fit-hint">
        <input type="checkbox" checked={noAdjacent} onChange={e => setNoAdjacent(e.target.checked)} data-testid="fill-all-no-adjacent" />
        {' '}No same home side by side
      </label>
      <fieldset data-testid="fill-all-targets">
        <legend>Target mix</legend>
        {offered.map(d => {
          const pct = targets.find(t => t.designId === d.id)?.percent ?? 0;
          const count = lastCounts?.[d.id];
          return (
            <label key={d.id} className="home-fit-hint" style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
              <span style={{ flex: 1 }}>{d.name}</span>
              <input
                type="number"
                min={0}
                max={100}
                step={5}
                value={pct}
                aria-label={`${d.name} percent`}
                data-testid={`fill-all-pct-${d.id}`}
                onChange={e => setPercent(d.id, Number(e.target.value))}
                style={{ width: '4rem' }}
              />
              <span>%</span>
              {count != null && <span data-testid={`fill-all-count-${d.id}`}>{count}</span>}
            </label>
          );
        })}
      </fieldset>
      <button
        type="button"
        className="home-primary"
        data-testid="fill-all-apply"
        disabled={busy || emptyCount === 0 || !targets.some(t => t.percent > 0)}
        onClick={() => {
          setBusy(true);
          setStatus('Screening lots…');
          // Defer so the status paints before the synchronous placeHome sweep.
          requestAnimationFrame(() => {
            try {
              const planned = planFillAllLots(elements, designs, {
                targets,
                noAdjacentRepeat: noAdjacent,
                ...(scope === 'selection' && selectedHouseIds.length ? { houseIds: selectedHouseIds } : {}),
                ...(siteBoundary != null ? { siteBoundary } : {}),
                ...(maxHeightFt != null ? { maxHeightFt } : {}),
                ...(maxStories != null ? { maxStories } : {}),
              });
              setLastCounts(planned.counts);
              if (!planned.requests.length) {
                setStatus(fillAllLotsSummary(planned));
                return;
              }
              const ok = onCommit(planned.requests);
              setStatus(ok ? fillAllLotsSummary(planned) : 'Nothing was applied.');
            } finally {
              setBusy(false);
            }
          });
        }}
      >
        {busy ? 'Filling…' : `Fill ${emptyCount} empty lot${emptyCount === 1 ? '' : 's'}`}
      </button>
      {status && <p role="status" data-testid="fill-all-status">{status}</p>}
    </details>
  );
}
