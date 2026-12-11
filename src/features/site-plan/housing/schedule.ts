/**
 * The homes on the plan, by lot and by design (masterplan audit 2026-11-26: the
 * drawings, schedule and quantities must describe the same revision). Read off
 * the plan's own house elements, so it changes with every home change, undo,
 * redo, re-solve and reopened save.
 */
import type { Element } from '../../../engine/types';
import { housingDesignById } from './catalogue';
import { detachedHouses, parentLotOf } from './eligibility';
import { placedHome, resolvePlacedPortfolioMeasurement } from '../scene/homeRenderIdentity';
import { PROVISIONAL_PAD } from './starterHomes';
import { HOME_STATE_LABEL, homeStateOf, type HomeState } from './planStates';

export interface HomeRow {
  houseId: string; lot: string; design: string; kind: 'stock' | 'concept' | 'engine';
  /** Empty, Suggested, Chosen or Locked (planStates): the same word the Homes panel uses for the lot. */
  state: HomeState;
  beds: number | null; footprintSf: number | null;
  /** Conditioned area stated by the design, not gross area that includes the garage. */
  heatedSf: number | null;
}
export interface DesignTotal { design: string; kind: HomeRow['kind']; homes: number; lots: string[]; footprintSf: number; heatedSf: number | null }
export interface HomesTotals { homes: number; footprintSf: number; heatedSf: number; heatedUnknown: number }

/** The schedule as sheet rows: a summary, then one row per design with its lots, kind and area. */
export function homesScheduleRows(elements: Element[]): Array<{ label: string; value: string }> {
  const s = homesSchedule(elements);
  if (!s.rows.length) return [];
  const kindWords: Record<HomeRow['kind'], string> = {
    stock: 'publisher stock plan · listing footprint, schematic (construction drawings licensed separately)',
    concept: 'Parcel Proforma concept study · schematic',
    engine: 'engine footprint · no home plan selected',
  };
  const out = [{ label: 'Homes', value: `${s.all.homes} homes · ${s.totals.length} design${s.totals.length === 1 ? '' : 's'}${s.all.heatedSf > 0 ? ` · ${Math.round(s.all.heatedSf).toLocaleString()} heated sf stated` : ''}${s.all.heatedUnknown ? ` (${s.all.heatedUnknown} without a stated area)` : ''}` }];
  for (const t of s.totals) {
    out.push({ label: t.design, value: `${t.lots.join(', ')} · ${kindWords[t.kind]}${t.heatedSf ? ` · ${Math.round(t.heatedSf).toLocaleString()} heated sf` : ''}` });
  }
  return out;
}

export function homesSchedule(elements: Element[]): { rows: HomeRow[]; totals: DesignTotal[]; all: HomesTotals } {
  const rows: HomeRow[] = detachedHouses(elements).map(h => {
    const p = h.properties ?? {};
    const id = typeof p.housingDesignId === 'string' && p.housingPlacementStatus === 'placed' ? p.housingDesignId : null;
    // the release standing on the lot, by id and revision (placedHome): the id alone named a different house
    const home = id ? placedHome(p) : null;
    const concept = home?.design;
    const stock = id && !concept ? housingDesignById(id) : undefined;
    // a lot with no placed home is Empty, whatever design id an older drawing left on it
    const state: HomeState = home || stock ? homeStateOf(p) : 'empty';
    // the home with its state, in the four plain words (it read "(starter concept)" and "(concept)")
    const design = home ? `${home.name} · ${HOME_STATE_LABEL[state]}` : stock ? stock.planNumber : PROVISIONAL_PAD;
    const kind: HomeRow['kind'] = concept ? 'concept' : stock ? 'stock' : 'engine';
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : null);
    const measured = concept?.exteriorAsset ? resolvePlacedPortfolioMeasurement(p) : null;
    const heatedSf = concept?.exteriorAsset ? measured?.conditionedSf ?? null
      : concept ? num(p.housingHeatedSf) : stock ? num(p.housingHeatedSf) ?? stock.heatedSf : null;
    return { houseId: h.id, lot: parentLotOf(h, elements)?.name ?? h.name ?? h.id, design, kind, state, beds: kind === 'engine' ? null : measured?.beds ?? num(p.houseBeds), footprintSf: num(p.houseFootprintSf) ?? num(p.areaSqFt), heatedSf };
  });
  const order = (s: string) => Number(/(\d+)/.exec(s)?.[1] ?? 0);
  rows.sort((a, b) => order(a.lot) - order(b.lot));
  const by = new Map<string, DesignTotal>();
  for (const r of rows) {
    const t = by.get(r.design) ?? { design: r.design, kind: r.kind, homes: 0, lots: [], footprintSf: 0, heatedSf: 0 };
    t.homes += 1; t.lots.push(r.lot); t.footprintSf += r.footprintSf ?? 0;
    t.heatedSf = t.heatedSf == null || r.heatedSf == null ? null : t.heatedSf + r.heatedSf;
    by.set(r.design, t);
  }
  const all: HomesTotals = {
    homes: rows.length,
    footprintSf: rows.reduce((s, r) => s + (r.footprintSf ?? 0), 0),
    heatedSf: rows.reduce((s, r) => s + (r.heatedSf ?? 0), 0),
    heatedUnknown: rows.filter(r => r.heatedSf == null).length,
  };
  return { rows, totals: [...by.values()], all };
}
