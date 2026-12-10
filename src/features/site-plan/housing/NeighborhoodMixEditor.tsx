import { useMemo, useState } from 'react';
import type { Element } from '../../../engine/types';
import { hasVerifiedPlans, isAuthoredDesignExactReady } from './catalogEvidence';
import { catalogFitRows, isStudyCatalogCandidate, isVerifiedCatalogCandidate } from './catalogFit';
import { SELECTABLE_HOME_DESIGNS, findHome } from './originalDesigns';
import { program } from './drawings';
import type { LotPlanStatus } from './schemePlanStatus';

export type MixedHomeRequest = { houseId: string; designId: string };
export type MixedHomeCommit = (requests: MixedHomeRequest[], lock: boolean, intent: 'verified' | 'study') => boolean;

interface Props {
  rows: LotPlanStatus[];
  elements: Element[];
  selectedHouseIds: string[];
  siteBoundary?: Element['geometry'] | null | undefined;
  maxHeightFt?: number | null | undefined;
  /** The height limit in stories, where the district states one: the same screen the starter applies. */
  maxStories?: number | null | undefined;
  governingRulesLoaded?: boolean | undefined;
  onCommit: MixedHomeCommit;
}

/** Stage individually screened homes against one drawing and submit one no-partial-write transaction. */
export default function NeighborhoodMixEditor({ rows, elements, selectedHouseIds, siteBoundary, maxHeightFt, maxStories, governingRulesLoaded = false, onCommit }: Props) {
  const [open, setOpen] = useState(false);
  // no plan is source-verified yet, so "Verified plans only" found nothing on any lot and the editor opened on a dead end
  // (owner, 12-10: "it feels very clunky"): it opens on the homes that fit, and offers the verified mode once one exists
  const verifiedExist = hasVerifiedPlans();
  const [intent, setIntent] = useState<'verified' | 'study'>(verifiedExist ? 'verified' : 'study');
  const [houseId, setHouseId] = useState('');
  const [designId, setDesignId] = useState('');
  const [queue, setQueue] = useState<MixedHomeRequest[]>([]);
  const [basis, setBasis] = useState<Element[] | null>(null);
  const [status, setStatus] = useState('');
  const [lock, setLock] = useState(false);
  const stale = basis !== null && basis !== elements;
  const lots = rows.filter(r => r.placement !== 'applied-locked' && (!selectedHouseIds.length || selectedHouseIds.includes(r.houseId)));
  const target = lots.some(r => r.houseId === houseId) ? elements.find(e => e.id === houseId) : undefined;
  const candidates = useMemo(() => {
    if (!open || !target) return [];
    const designs = intent === 'verified' ? SELECTABLE_HOME_DESIGNS.filter(h => isAuthoredDesignExactReady(h.id)) : SELECTABLE_HOME_DESIGNS;
    return catalogFitRows(designs, target, elements, siteBoundary, maxHeightFt, { governingRulesLoaded, maxStories })
      .filter(intent === 'verified' ? isVerifiedCatalogCandidate : isStudyCatalogCandidate).map(r => r.design);
  }, [open, target, intent, elements, siteBoundary, maxHeightFt, maxStories, governingRulesLoaded]);
  const validChoice = candidates.some(d => d.id === designId);
  const clear = () => { setQueue([]); setBasis(null); setStatus(''); };
  const totalArea = queue.reduce((sum, request) => {
    const model = findHome(request.designId);
    return sum + (model ? program(model).heated : 0);
  }, 0);

  return (
    <details open={open} onToggle={e => setOpen(e.currentTarget.open)} className="home-options" data-testid="plans-mixed-homes">
      <summary>Build a mixed home batch</summary>
      <p>Choose a compatible design for each lot, then apply the whole list as one undoable change. Locked lots stay unchanged.</p>
      <label>Placement mode <select value={intent} onChange={e => {
        clear(); setDesignId(''); setIntent(e.target.value === 'study' ? 'study' : 'verified');
      }}>{verifiedExist && <option value="verified">Verified plans only</option>}<option value="study">Concept studies · not verified</option></select></label>
      <label>Lot for mixed batch <select value={target?.id ?? ''} onChange={e => { setHouseId(e.target.value); setDesignId(''); }}>
        <option value="">Choose a lot</option>
        {lots.map(r => <option key={r.houseId} value={r.houseId}>{r.lotLabel}</option>)}
      </select></label>
      <label>Compatible design <select value={validChoice ? designId : ''} disabled={!candidates.length}
        onChange={e => setDesignId(e.target.value)}>
        <option value="">Choose a compatible design</option>
        {candidates.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
      </select></label>
      {target && !candidates.length && <p>{intent === 'verified' ? 'No verified plans are available for this lot.' : 'No concept geometry cleared this lot.'}</p>}
      <button type="button" disabled={!target || !validChoice || stale} onClick={() => {
        if (!target || !validChoice || stale) return;
        setBasis(elements);
        setQueue(old => [...old.filter(r => r.houseId !== target.id), { houseId: target.id, designId }]);
        setStatus('');
      }}>Queue design</button>
      {queue.length > 0 && <>
        <p>{queue.length} selected {queue.length === 1 ? 'lot' : 'lots'} · {Math.round(totalArea).toLocaleString()} stated heated SF in this batch</p>
        <ul>{queue.map(r => <li key={r.houseId}>
          {rows.find(row => row.houseId === r.houseId)?.lotLabel ?? r.houseId} → {findHome(r.designId)?.name ?? r.designId}
          <button type="button" className="home-link" onClick={() => {
            if (queue.length === 1) clear(); else setQueue(old => old.filter(x => x.houseId !== r.houseId));
          }}>Remove</button>
        </li>)}</ul>
        {stale && <p role="alert">The drawing changed while this batch was open. Clear the batch and check fit again.</p>}
        <label><input type="checkbox" checked={lock} onChange={e => setLock(e.target.checked)} /> Lock this batch through re-solves</label>
        <button type="button" className="home-primary" disabled={stale} onClick={() => {
          if (stale) return;
          if (onCommit(queue, lock, intent)) { clear(); setStatus('Mixed batch applied.'); }
          else setStatus('Nothing was applied. At least one lot did not clear the batch recheck.');
        }}>Apply {intent === 'study' ? 'concept ' : ''}batch to {queue.length} {queue.length === 1 ? 'lot' : 'lots'}</button>
        <button type="button" onClick={clear}>Clear batch</button>
      </>}
      {status && <p role="status">{status}</p>}
    </details>
  );
}
