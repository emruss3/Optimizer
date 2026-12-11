import registration from './warwickVerifiedPlacement.json';
import reviews from './portfolioGeneratorReviews.json';
import type { Box, PortfolioFloorPlan, StudyOpening } from './portfolioFloorPlans';
import type { Face, Point, Rect } from './originalDesigns';

// The generated JSON's tuple lengths and enum values are checked by the
// registration proof. JSON imports widen them to arrays and strings.
export const WARWICK_SOURCE = registration as unknown as {
  archive: string; meshSha256: string; revision: string; datumFt: Point;
  omittedSiteNodes: string[]; screen: Rect; heightFt: number; door: Point; entry: Point;
  garage: { at: Point; width: number; face: Face }[];
  court: { apron: Rect; driveStart: Point; driveWidth: number; driveFace: Face };
  note: string;
  plan: { revision: number; note: string; beds: number; floors: {
    label: string; shell: Box[]; rooms: []; links: []; openings: StudyOpening[]; porch?: Box[]; garage?: Box[];
  }[] };
};
export const WARWICK_VERIFIED_PLAN: PortfolioFloorPlan = {
  ...WARWICK_SOURCE.plan,
  floors: [WARWICK_SOURCE.plan.floors[0]!, WARWICK_SOURCE.plan.floors[1]!],
};
export const isVerifiedWarwick = (slug: string, revision?: string) =>
  slug === 'gh01' && revision === WARWICK_SOURCE.revision;

export function generatorOutputUrl(slug: keyof typeof reviews, role: keyof typeof reviews.gh01.artifacts) {
  const r = reviews[slug];
  const artifact = (r.artifacts as typeof reviews.gh01.artifacts)[role];
  return `${import.meta.env.BASE_URL}home-designs/middle-tennessee/generator-reviews/${slug}/${r.revision}/${artifact.file}`;
}
