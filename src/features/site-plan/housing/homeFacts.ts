/**
 * The facts a developer reads off a home before choosing it (owner, 12-10: "The single family UI/UX needs to be clean and
 * clear. All of the house information needs to work correctly."). The Homes panel showed one design at a time on a small
 * card, and for every portfolio home its header read "Exterior-only study" where beds, baths and area belong.
 *
 * One rule per fact, the same rule the placement writes onto the lot and the pro forma prices (placement.ts,
 * pricingTakeoff.ts), so the table, the plan and the Home Mix agree on a home before and after Apply.
 */
import type { HomeDesign } from './originalDesigns';
import { designBounds, doorAnchors, program } from './drawings';
import { portfolioMeasurement } from './portfolioMeasurement';
import { measuredHeatedSf } from './measuredArea';

export interface HomeFacts {
  /** Across the lot and front to back, ft, porches included: the outline the lot fit places (designBounds). */
  widthFt: number;
  depthFt: number;
  stories: number;
  /** Null where the design states none: shown as a dash, never as 0. */
  beds: number | null;
  baths: number | null;
  heatedSf: number | null;
  /** "2-car front", "3-car rear", "None". */
  garage: string;
}

const stated = (n: number | null | undefined): number | null => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null);

// a design is a constant of the catalogue: its facts are worked out once (its door anchors walk every wall of the plan)
const known = new WeakMap<HomeDesign, HomeFacts>();

export function homeFacts(home: HomeDesign): HomeFacts {
  const cached = known.get(home);
  if (cached) return cached;
  const facts = readFacts(home);
  known.set(home, facts);
  return facts;
}

function readFacts(home: HomeDesign): HomeFacts {
  const [, , widthFt, depthFt] = designBounds(home);
  const info = program(home);
  const measured = portfolioMeasurement(home);
  // a garage door is 8 to 9 ft a car: 16 to 19 ft is a two-car door
  const doors = doorAnchors(home).filter(a => a.kind === 'garage');
  const cars = doors.reduce((n, d) => n + Math.max(1, Math.round(d.width / 9)), 0);
  const side = home.parking === 'rear' ? 'rear' : home.parking === 'side' ? 'side' : 'front';
  return {
    widthFt,
    depthFt,
    stories: home.levels.length,
    beds: stated(home.exteriorAsset ? measured?.beds ?? home.sourceProgram?.beds : info.beds),
    baths: stated(home.exteriorAsset ? home.sourceProgram?.baths : info.baths),
    heatedSf: stated(home.exteriorAsset ? measured?.conditionedSf ?? measuredHeatedSf(home) : info.heated),
    garage: cars ? `${cars}-car ${side}` : 'None',
  };
}

/**
 * What the pro forma would sell this home for. Prefer a price the engine returned for this heated area
 * (`revenue.price_by_plan`, when `sale_price_by_product.on` is on). Otherwise the for-sale model prices every home at
 * one rate per heated sq ft times this design's heated area. Null until the plan is priced, or where the design states
 * no area.
 */
export function homePrice(
  facts: Pick<HomeFacts, 'heatedSf'>,
  pricePerHeatedSf: number | null | undefined,
  priceByHeatedSf?: ReadonlyMap<number, number> | Record<number, number> | null,
): number | null {
  if (!facts.heatedSf) return null;
  // Map gets .get; plain Record is cast so TS does not keep ReadonlyMap in the indexable branch
  const keyed = !priceByHeatedSf ? undefined
    : priceByHeatedSf instanceof Map ? priceByHeatedSf.get(facts.heatedSf)
    : (priceByHeatedSf as Record<number, number>)[facts.heatedSf];
  if (typeof keyed === 'number' && Number.isFinite(keyed) && keyed > 0) {
    return Math.round(keyed / 1000) * 1000;
  }
  if (!pricePerHeatedSf || !Number.isFinite(pricePerHeatedSf) || pricePerHeatedSf <= 0) return null;
  // to the nearest $1,000: the rate is a market figure, not a quote
  return Math.round((facts.heatedSf * pricePerHeatedSf) / 1000) * 1000;
}

const DASH = '—';
/** The facts as the table prints them: feet to one decimal, a dash where a fact is not stated. */
export function homeFactCells(facts: HomeFacts, price: number | null): { size: string; stories: string; beds: string; baths: string; heated: string; garage: string; price: string } {
  const ft1 = (n: number) => (Math.round(n * 10) / 10).toFixed(1);
  return {
    size: `${ft1(facts.widthFt)} × ${ft1(facts.depthFt)}`,
    stories: String(facts.stories),
    beds: facts.beds == null ? DASH : String(facts.beds),
    baths: facts.baths == null ? DASH : String(facts.baths),
    heated: facts.heatedSf == null ? DASH : Math.round(facts.heatedSf).toLocaleString('en-US'),
    garage: facts.garage,
    price: price == null ? DASH : `$${price.toLocaleString('en-US')}`,
  };
}
