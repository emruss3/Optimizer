import reviews from './portfolioGeneratorReviews.json';
import { WARWICK_SOURCE } from './warwickVerifiedSource';

type Asset = { file: string; sha256: string };
type GeneratorReview = {
  revision: string;
  workflow: string;
  legacyPlacement: string;
  checkedOpenings: number;
  matchesArchived?: { model: boolean; bim: boolean; mainPlan: boolean; upperPlan: boolean };
  artifacts: Record<'bim' | 'model' | 'facade' | 'mainPlan' | 'upperPlan' | 'audit', Asset>;
};

export function portfolioGeneratorReview(slug: string): GeneratorReview | undefined {
  return (reviews as Record<string, GeneratorReview>)[slug];
}

export default function PortfolioGeneratorReview({ slug, name }: { slug: string; name: string }) {
  const review = portfolioGeneratorReview(slug);
  if (!review) return null;
  const prefix = `${import.meta.env.BASE_URL}home-designs/middle-tennessee/generator-reviews/${slug}/${review.revision}/`;
  const url = (role: keyof GeneratorReview['artifacts']) => prefix + review.artifacts[role].file;
  return <section aria-label={`Verified generator outputs for ${name}`}>
    <p className="portfolio-plan-status">
      {review.workflow === 'archived-source-run' ? 'Revalidated original-source run' : 'Verified original-source run'} · {review.checkedOpenings} openings checked.
      {slug === 'gh01' && review.revision === WARWICK_SOURCE.archive
        ? ' The planner uses this verified building and both matching floor plans for revision 8. Existing lots saved on older revisions are unchanged.'
        : ` The existing lot placement still uses ${review.legacyPlacement}. Its fit and underwriting quantities do not come from this review.`}
    </p>
    {review.workflow === 'fresh-source-run' && review.matchesArchived &&
      Object.values(review.matchesArchived).every(Boolean) &&
      <p>The BIM, 3D model and both plans exactly reproduce the prior verified output.</p>}
    <figure>
      <img src={url('facade')} alt={`${name} façade from the source generator`} loading="lazy" decoding="async" />
    </figure>
    <div className="portfolio-card-actions">
      <a href={url('bim')} download>Download BIM (IFC)</a>
      <a href={url('model')} download>Download 3D model (GLB)</a>
      <a href={prefix + 'review.json'} target="_blank" rel="noopener noreferrer">Verification receipt</a>
    </div>
    <div className="portfolio-diagrams">
      {(['mainPlan','upperPlan'] as const).map((floor,i) => <figure key={floor}>
        <figcaption>{i === 0 ? 'Main level' : 'Upper level'} · generated plan</figcaption>
        <a href={url(floor)} target="_blank" rel="noopener noreferrer">
          <img src={url(floor)} alt={`${name} ${i === 0 ? 'main' : 'upper'} floor plan from the source generator`} loading="lazy" decoding="async" />
        </a>
      </figure>)}
    </div>
  </section>;
}
