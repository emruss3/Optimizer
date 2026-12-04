import { useState } from 'react';

type BuiltExample = { label: string; url: string };
type Plan = {
  id: string;
  name: string;
  publisher: string;
  source: string;
  outline: [widthIn: number, depthIn: number] | null;
  beds: number;
  baths: string;
  area: string;
  access: 'front' | 'rear' | null;
  bays: number;
  built?: BuiltExample;
  listing?: BuiltExample;
  note: string;
};

// Link to publisher drawings and customer photos. No external drawings or imagery are copied into
// asset storage and none of these IDs can resolve to a planner model or an assignment.
const PLANS: readonly Plan[] = [
  {
    id: '36098DK', name: 'Narrow-Lot Traditional', publisher: 'Architectural Designs',
    source: 'https://www.architecturaldesigns.com/house-plans/traditional-house-plan-for-a-narrow-lot-36098dk',
    outline: [312, 465], beds: 3, baths: '2½', area: '1,376', access: 'front', bays: 1,
    built: { label: 'Completed home in North Carolina', url: 'https://www.architecturaldesigns.com/house-plans/traditional-house-plan-for-a-narrow-lot-36098dk/client-photo-albums/1378' },
    note: 'The listing says two cars, but the published drawing shows one 12′ × 21′6″ bay. Counted as one.',
  },
  {
    id: '69518AM', name: 'Narrow Home with Rear Garage', publisher: 'Architectural Designs',
    source: 'https://www.architecturaldesigns.com/house-plans/narrow-home-plan-with-rear-garage-1636-sq-ft-69518am',
    outline: [300, 744], beds: 3, baths: '2½', area: '1,636', access: 'rear', bays: 2,
    built: { label: 'Completed home in Montana', url: 'https://www.architecturaldesigns.com/house-plans/narrow-home-plan-with-rear-garage-1636-sq-ft-69518am/client-photo-albums/3335' },
    note: 'A narrow street face with a deeper plan. Needs a separate rear vehicle approach.',
  },
  {
    id: '62759DJ', name: 'Two-Bed Shallow-Lot Plan', publisher: 'Architectural Designs',
    source: 'https://www.architecturaldesigns.com/house-plans/2-bed-house-plan-for-the-very-narrow-lot-62759dj',
    outline: [352, 344], beds: 2, baths: '1½', area: '932', access: 'front', bays: 1,
    note: 'The published plan uses a basement foundation. No completed example was verified.',
  },
  {
    id: '3065D', name: 'Compact Home on a Narrow Lot', publisher: 'Architectural Designs',
    source: 'https://www.architecturaldesigns.com/house-plans/compact-home-on-a-narrow-lot-3065d',
    outline: [391, 602], beds: 3, baths: '2', area: '1,262', access: 'front', bays: 2,
    note: 'Main-floor primary suite. No completed example was verified.',
  },
  {
    id: 'briley', name: 'Briley at The Paddock', publisher: 'Southeastern Building Corporation',
    source: 'https://southeasternbuilding.net/wp-content/uploads/2021/06/Briley-KF.pdf#page=2',
    outline: null, beds: 3, baths: '2½', area: '2,000', access: 'rear', bays: 2,
    built: { label: 'Completed home in Gallatin, TN', url: 'https://www.redfin.com/TN/Gallatin/1215-Kennesaw-Blvd-37066/home/194247247' },
    note: 'Area is per the Lot 187 listing. The builder drawing is for Elevation A, and the photographed lot’s exact footprint and elevation option are unverified.',
  },
  {
    id: 'braselton-ii', name: 'Braselton II at Winston Place', publisher: 'Smith Douglas Homes',
    source: 'https://www.smithdouglas.com/plan/the-braselton-ii',
    outline: null, beds: 3, baths: '2½', area: '1,933', access: null, bays: 2,
    listing: { label: '2026 Gallatin listing · Lot 68', url: 'https://www.redfin.com/TN/Gallatin/265-Summerlin-Dr-37066/home/194245806' },
    note: 'A recent local comparison. The listing gives a 6,970 SF lot, not a building footprint. Small-lot fit and garage orientation are unverified.',
  },
];

const ft = (inches: number) => `${Math.floor(inches / 12)}′${inches % 12 ? (inches % 12) + '″' : ''}`;
const footprint = (outline: Plan['outline']) => outline ? `${ft(outline[0])} × ${ft(outline[1])}` : 'Not verified';
// Use small tolerance only for exact decimal representation errors, never to round up an undersized box.
const allowed = (value: string) => value.trim() === '' ? Infinity : Math.max(0, Number(value)) * 12;

export default function PublishedSmallLotPlans({ query, access, beds }: {
  query: string; access: string; beds: string;
}) {
  const [width, setWidth] = useState('');
  const [depth, setDepth] = useState('');
  const [onlyBuilt, setOnlyBuilt] = useState(false);
  const screenActive = Boolean(width || depth);
  const limits = [allowed(width), allowed(depth)];
  const tokens = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const matched = PLANS.filter(plan => {
    const haystack = [plan.id, plan.name, plan.publisher, footprint(plan.outline), plan.note, plan.built?.label,
      plan.listing?.label, plan.access, 'small lot two story detached garage'].join(' ').toLowerCase();
    return tokens.every(token => haystack.includes(token)) && (access === 'all' || access === plan.access)
      && (beds === 'all' || beds === String(plan.beds)) && (!onlyBuilt || Boolean(plan.built));
  });
  const plans = !screenActive ? matched : matched.filter(p => p.outline?.every((n, i) => n <= limits[i]! + 1e-8));
  const unknown = screenActive ? matched.filter(p => !p.outline) : [];
  const tooLarge = matched.length - plans.length - unknown.length;

  function renderPlan(plan: Plan) {
    const garage = plan.access ? `${plan.bays}-car ${plan.access} garage` : `${plan.bays}-car garage · entry unverified`;
    return (
      <article key={plan.id} className="published-plan-card" data-testid={`published-plan-${plan.id}`}>
        <div className="published-plan-source">
          <span>{plan.publisher}{['briley', 'braselton-ii'].includes(plan.id) ? '' : ` · ${plan.id}`}</span>
          <span className="published-plan-badge" data-completed={Boolean(plan.built)}>
            {plan.built ? 'Completed home documented' : plan.listing ? 'Recent builder listing' : 'Drawings only'}
          </span>
        </div>
        <h4>{plan.name}</h4>
        <dl className="published-plan-metrics">
          <div><dt>House footprint</dt><dd>{footprint(plan.outline)}</dd></div>
          <div><dt>Garage access</dt><dd>{garage}</dd></div>
          <div><dt>Rooms</dt><dd>{plan.beds} beds · {plan.baths} baths</dd></div>
          <div><dt>Published area</dt><dd>{plan.area} SF</dd></div>
        </dl>
        <p className="published-plan-note">{plan.note}</p>
        <div className="published-plan-links">
          <a className="home-link" href={plan.source} target="_blank" rel="noopener noreferrer">Publisher floor plans</a>
          {plan.built && <a className="home-link" href={plan.built.url} target="_blank" rel="noopener noreferrer">{plan.built.label}</a>}
          {plan.listing && <a className="home-link" href={plan.listing.url} target="_blank" rel="noopener noreferrer">{plan.listing.label}</a>}
        </div>
      </article>
    );
  }

  return (
    <section aria-labelledby="published-small-lot-heading" className="published-plans">
      <h3 id="published-small-lot-heading">Published small-lot plans</h3>
      <p>Real builder and designer plans. Open the original drawings and documented examples. These references are not placeable in 3D.</p>
      <fieldset className="published-plan-screen">
        <legend>Compare building dimensions</legend>
        <p id="published-dimensions-help">Use the space left after setbacks, in feet. This screens width and depth only. It does not check driveways, easements, grades or code.</p>
        <div className="published-plan-fields">
          <label>Max buildable width (ft)<input aria-describedby="published-dimensions-help" type="number" min="0.01" step="any" value={width} onChange={e => setWidth(e.target.value)} placeholder="Any width" /></label>
          <label>Max buildable depth (ft)<input aria-describedby="published-dimensions-help" type="number" min="0.01" step="any" value={depth} onChange={e => setDepth(e.target.value)} placeholder="Any depth" /></label>
        </div>
        <div className="published-plan-options">
          <label><input type="checkbox" checked={onlyBuilt} onChange={e => setOnlyBuilt(e.target.checked)} /> Completed homes only</label>
          {screenActive && <button className="home-link" type="button" onClick={() => { setWidth(''); setDepth(''); }}>Clear dimensions</button>}
        </div>
      </fieldset>
      <p role="status" className="published-plan-results">{screenActive
        ? `${plans.length} within the size limits · ${tooLarge} exceed the limits · ${unknown.length} missing dimensions`
        : `${plans.length} published plan${plans.length === 1 ? '' : 's'} shown`}</p>
      {!plans.length && <p>{screenActive ? 'No plans with verified dimensions are within these limits.' : 'No published plans match these filters.'}</p>}
      {plans.map(renderPlan)}
      {!!unknown.length && (
        <details className="published-plan-unknown">
          <summary>Missing dimensions ({unknown.length})</summary>
          <p>Not counted as size matches.</p>
          {unknown.map(renderPlan)}
        </details>
      )}
    </section>
  );
}
