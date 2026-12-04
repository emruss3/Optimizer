type BuiltExample = { label: string; url: string };
type Plan = {
  id: string;
  name: string;
  publisher: string;
  source: string;
  outline: string | null;
  beds: number;
  baths: string;
  area: string;
  access: 'front' | 'rear';
  bays: number;
  built?: BuiltExample;
  note: string;
};

// Link to publisher drawings and customer photos. No external drawings or imagery are copied into
// asset storage and none of these IDs can resolve to a planner model or an assignment.
const PLANS: readonly Plan[] = [
  {
    id: '36098DK', name: 'Narrow-Lot Traditional', publisher: 'Architectural Designs',
    source: 'https://www.architecturaldesigns.com/house-plans/traditional-house-plan-for-a-narrow-lot-36098dk',
    outline: '26′ × 38′9″', beds: 3, baths: '2½', area: '1,376', access: 'front', bays: 1,
    built: { label: 'Completed home in North Carolina', url: 'https://www.architecturaldesigns.com/house-plans/traditional-house-plan-for-a-narrow-lot-36098dk/client-photo-albums/1378' },
    note: 'The listing says two cars, but the published drawing shows one 12′ × 21′6″ bay. Counted as one.',
  },
  {
    id: '69518AM', name: 'Narrow Home with Rear Garage', publisher: 'Architectural Designs',
    source: 'https://www.architecturaldesigns.com/house-plans/narrow-home-plan-with-rear-garage-1636-sq-ft-69518am',
    outline: '25′ × 62′', beds: 3, baths: '2½', area: '1,636', access: 'rear', bays: 2,
    built: { label: 'Completed home in Montana', url: 'https://www.architecturaldesigns.com/house-plans/narrow-home-plan-with-rear-garage-1636-sq-ft-69518am/client-photo-albums/3335' },
    note: 'A narrow street face with a deeper plan. Needs a separate rear vehicle approach.',
  },
  {
    id: '62759DJ', name: 'Two-Bed Shallow-Lot Plan', publisher: 'Architectural Designs',
    source: 'https://www.architecturaldesigns.com/house-plans/2-bed-house-plan-for-the-very-narrow-lot-62759dj',
    outline: '29′4″ × 28′8″', beds: 2, baths: '1½', area: '932', access: 'front', bays: 1,
    note: 'The published plan uses a basement foundation. No completed example was verified.',
  },
  {
    id: '3065D', name: 'Compact Home on a Narrow Lot', publisher: 'Architectural Designs',
    source: 'https://www.architecturaldesigns.com/house-plans/compact-home-on-a-narrow-lot-3065d',
    outline: '32′7″ × 50′2″', beds: 3, baths: '2', area: '1,262', access: 'front', bays: 2,
    note: 'Main-floor primary suite. No completed example was verified.',
  },
  {
    id: 'briley', name: 'Briley at The Paddock', publisher: 'Southeastern Building Corporation',
    source: 'https://southeasternbuilding.net/wp-content/uploads/2021/06/Briley-KF.pdf#page=2',
    outline: null, beds: 3, baths: '2½', area: '2,000', access: 'rear', bays: 2,
    built: { label: 'Completed home in Gallatin, TN', url: 'https://www.redfin.com/TN/Gallatin/1215-Kennesaw-Blvd-37066/home/194247247' },
    note: 'Area is per the Lot 187 listing. The builder drawing is for Elevation A, and the photographed lot’s exact footprint and elevation option are unverified.',
  },
];

export default function PublishedSmallLotPlans({ query, access, beds, collectionOnly }: {
  query: string; access: string; beds: string; collectionOnly: boolean;
}) {
  const tokens = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const plans = PLANS.filter(plan => {
    const haystack = [plan.id, plan.name, plan.publisher, plan.outline, plan.note, plan.built?.label,
      plan.access, 'small lot two story detached garage'].join(' ').toLowerCase();
    return tokens.every(token => haystack.includes(token)) && (access === 'all' || access === plan.access)
      && (beds === 'all' || beds === String(plan.beds));
  });
  if (!plans.length && !collectionOnly) return null;
  return (
    <section aria-labelledby="published-small-lot-heading" className="home-fit-hint">
      <h3 id="published-small-lot-heading">Published small-lot plans</h3>
      <p>Open the original drawings and completed-home photos where available. Dimensions describe the house, not the required lot. These references have no placement model.</p>
      {!plans.length && <p role="status">No published plans match these filters.</p>}
      {plans.map(plan => (
        <article key={plan.id} style={{ borderTop: '1px solid #d9dfe5', marginTop: 10, paddingTop: 7 }} data-testid={`published-plan-${plan.id}`}>
          <h4>{plan.name}{plan.id === 'briley' ? '' : ` · ${plan.id}`}</h4>
          <p><strong>{plan.built ? 'Completed example documented' : 'Publisher drawings only'}</strong>{' · '}{plan.publisher}</p>
          <p>{plan.outline ?? 'Overall footprint unverified'} · {plan.area} SF · {plan.beds} beds · {plan.baths} baths · {plan.bays}-car {plan.access} garage</p>
          <p>{plan.note}</p>
          <p>
            <a className="home-link" href={plan.source} target="_blank" rel="noopener noreferrer">Publisher floor plans</a>
            {plan.built && <> · <a className="home-link" href={plan.built.url} target="_blank" rel="noopener noreferrer">{plan.built.label}</a></>}
          </p>
        </article>
      ))}
    </section>
  );
}
