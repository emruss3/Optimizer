import { useEffect, useMemo, useState } from 'react';
import type { Element } from '../../../engine/types';
import { HOME_DESIGNS, SELECTABLE_HOME_DESIGNS, findHome, type HomeDesign } from './originalDesigns';
import { fillAllLotsSummary, planFillAllLots, type MixTarget } from './fillAllLots';
import type { ConceptRequest } from './carry';
import { isProvisionalPad, STARTER_DESIGN_ORDER } from './starterHomes';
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

/**
 * Compact / narrow detached homes kept out of the Homes browse list (owner 12-07 pack
 * preference) but still legal to place when placeHome clears them. Max-units: a preference
 * never leaves a fillable lot empty — Fill offers these as outside-mix / optional targets.
 */
export const FILL_FALLBACK_DESIGN_IDS: readonly string[] = [
  'tn-cedar-run-cottage-v1',
  'tn-court-cottage-v1',
  'tn-pocket-cottage-v1',
  'tn-lockeland-cottage-v1',
  'tn-lantern-narrow-v1',
  'tn-briar-court-v1',
  'tn-linden-infill-v1',
  'tn-oakview-mews-v1',
];

/** First N fill-mix designs: starter front-load order when those are allowed. */
export function offeredDesignsForFill(designs: readonly HomeDesign[], picks = DEFAULT_PICKS): HomeDesign[] {
  const allowed = new Set(designs.map(d => d.id));
  // Also allow Fill fallback cottages even when the Homes panel filtered them out of `designs`.
  for (const id of FILL_FALLBACK_DESIGN_IDS) allowed.add(id);
  const fromStarter = STARTER_DESIGN_ORDER
    .map(id => findHome(id) ?? SELECTABLE_HOME_DESIGNS.find(d => d.id === id) ?? designs.find(d => d.id === id))
    .filter((d): d is HomeDesign => !!d && allowed.has(d.id));
  const fromFallback = FILL_FALLBACK_DESIGN_IDS
    .map(id => findHome(id) ?? HOME_DESIGNS.find(d => d.id === id))
    .filter((d): d is HomeDesign => !!d && !fromStarter.some(x => x.id === d.id));
  // Mix UI: starter front-load first (default 40/40/20 on the first three), then compact
  // cottages Fill can place on leftover lots. Full offered pack + fallbacks stay in fillCatalogue.
  if (fromStarter.length) return [...fromStarter.slice(0, Math.max(picks, 3)), ...fromFallback];
  const selectable = SELECTABLE_HOME_DESIGNS.filter(d => allowed.has(d.id));
  if (selectable.length) return [...selectable.slice(0, Math.max(picks, 3)), ...fromFallback];
  return [...designs.slice(0, Math.max(picks, 3)), ...fromFallback];
}

/** Catalogue Fill screens against: offered pack plus fallback cottages (full HOME_DESIGNS). */
export function fillCatalogue(designs: readonly HomeDesign[]): HomeDesign[] {
  const byId = new Map<string, HomeDesign>();
  for (const d of HOME_DESIGNS) byId.set(d.id, d);
  for (const d of designs) byId.set(d.id, d);
  return [...byId.values()];
}

/** SF-8: one action that fills lots from a target mix. */
export default function FillAllLotsPanel({
  elements, designs, siteBoundary, maxHeightFt, maxStories, selectedHouseIds = [], onCommit,
}: Props) {
  // Prefer the starter's front-load order (Middle Tennessee), not SELECTABLE's West Heiman-first list —
  // Heiman's empty lots are front-load; rear-garage West Heiman studies clear none of them.
  const offered = useMemo(() => offeredDesignsForFill(designs), [designs]);
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<'empty' | 'all' | 'selection'>('empty');
  const [noAdjacent, setNoAdjacent] = useState(true);
  const [targets, setTargets] = useState<MixTarget[]>([]);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [lastCounts, setLastCounts] = useState<Record<string, number> | null>(null);
  // Seed 40/40/20 once offered designs are known (front-load starter order, not West Heiman-first).
  useEffect(() => {
    if (targets.length || !offered.length) return;
    setTargets(offered.slice(0, DEFAULT_PICKS).map((d, i) => ({
      designId: d.id,
      percent: i === 0 ? 40 : i === 1 ? 40 : 20,
    })));
  }, [offered, targets.length]);

  const houses = useMemo(
    () => residentialHomes(elements).filter(h => !h.properties.townhome),
    [elements],
  );
  const emptyCount = useMemo(
    () => houses.filter(h => isProvisionalPad(h) || !h.properties.housingDesignId).length,
    [houses],
  );
  const scopeCount = useMemo(() => {
    if (scope === 'selection') {
      if (!selectedHouseIds.length) return 0;
      const picked = new Set(selectedHouseIds);
      return houses.filter(h => picked.has(h.id)).length;
    }
    if (scope === 'all') return houses.length;
    return emptyCount;
  }, [scope, houses, selectedHouseIds, emptyCount]);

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
      <p>Set a target mix, then place lots in one undoable change. <strong>All empty lots</strong> only fills pads with no home. <strong>All lots</strong> and <strong>Current selection</strong> replace homes already on those lots (lots the mix cannot take keep their home, or take the closest outside-mix home that clears). Outside-mix includes compact cottages kept out of the Homes browse list when those are the homes that fit. Screened for setbacks, driveway, parking and height. Preference never leaves a fillable lot empty.</p>
      <label>Scope{' '}
        <select
          value={scope}
          onChange={e => {
            const v = e.target.value;
            setScope(v === 'selection' ? 'selection' : v === 'all' ? 'all' : 'empty');
          }}
          data-testid="fill-all-scope"
        >
          <option value="empty">All empty lots ({emptyCount})</option>
          <option value="all">All lots ({houses.length})</option>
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
        disabled={busy || scopeCount === 0 || !targets.some(t => t.percent > 0)}
        onClick={() => {
          setBusy(true);
          setStatus('Screening lots…');
          // Defer so the status paints before the synchronous placeHome sweep.
          requestAnimationFrame(() => {
            try {
              const planned = planFillAllLots(elements, fillCatalogue(designs), {
                targets,
                noAdjacentRepeat: noAdjacent,
                replaceExisting: scope === 'all' || scope === 'selection',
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
        {busy
          ? 'Filling…'
          : scope === 'all'
            ? `Fill all ${scopeCount} lot${scopeCount === 1 ? '' : 's'}`
            : scope === 'selection'
              ? `Fill selection (${scopeCount})`
              : `Fill ${scopeCount} empty lot${scopeCount === 1 ? '' : 's'}`}
      </button>
      {status && <p role="status" data-testid="fill-all-status">{status}</p>}
    </details>
  );
}
