import type { HomeDesign, Point, Rect } from './originalDesigns';

export type PortfolioExterior = {
  slug: string;
  sha256: string;
  heightFt: number;
  screen: Rect;
  entry: Point;
  garage: Array<{ at: Point; width: number }>;
};
type Study = {
  name: string;
  setting: string;
  footprints: Rect[];
  exterior: PortfolioExterior;
};

/** Building-only meshes reduced from the corresponding 4K render source, without changing the
 * site's coordinate datum. Footprints are slab/plinth rectangles, and thresholds are taken from
 * door panels and the outer stair treads. The roof-inclusive envelope is a conservative fit screen. */
const STUDIES: Study[] = [
  {
    name: 'Dogwood Craftsman', setting: 'Mount Juliet',
    footprints: [[0, 0, 16.8, 38], [16.8, 1.7, 13.4, 36], [30.2, -0.08, 18.6, 38]],
    exterior: { slug: 'mj01', heightFt: 28.15, screen: [-0.73, -6.8, 50.27, 45.46],
      entry: [22.04, -6.78], garage: [{ at: [34.71, -0.12], width: 7.88 }, { at: [44.25, -0.12], width: 7.92 }],
      sha256: 'e1012ac1b87a063c72641ecf7a39460e83e47d93201dd9271f5e0c25b75d7bc4' },
  },
  {
    name: 'Gladeview Colonial', setting: 'Mount Juliet',
    footprints: [[2, 4, 28, 38], [26.7, 2.3, 16.7, 34], [32.7, -0.97, 16.35, 39], [0, -4.2, 24.5, 22], [24.5, 0.08, 8.2, 14]],
    exterior: { slug: 'mj02', heightFt: 28.7, screen: [-0.74, -5, 50.55, 47.75],
      entry: [28.28, -4.88], garage: [{ at: [12.105, -4.245], width: 18.85 }],
      sha256: 'c92bfa41aabd96817e23e4c65f863b3c4b18afd2d96a32340b0aeb0e1cbfc3d1' },
  },
  {
    name: 'Station Creek Family Home', setting: 'Gallatin',
    footprints: [[0, 0, 33.6, 41]],
    exterior: { slug: 'ga02', heightFt: 29.54, screen: [-0.73, -6.9, 35.1, 48.56],
      entry: [5.4, -6.88], garage: [{ at: [21.7, -0.045], width: 19.2 }],
      sha256: '61f9d3d4af9723dd576bde78cfc5a19514343811bc6b00ad62ccd368a905eb30' },
  },
];

export const PORTFOLIO_PLACEMENT_DESIGNS: HomeDesign[] = STUDIES.map(({ name, setting, footprints, exterior }) => ({
  id: 'tn-middle-' + exterior.slug + '-v1', name, setting: 'Middle Tennessee · ' + setting,
  description: 'Authored exterior study. The reference floor plans are separate and do not supply an interior or conditioned area for this model.',
  access: 'Front garage and separate entry walk. Both approaches are checked against the drawn lot.',
  exteriorAsset: exterior,
  heights: [10.5, 9.5], levels: [{ name: 'Main', rooms: [], links: [] }, { name: 'Upper', rooms: [], links: [] }],
  volumes: footprints.map(rect => ({ rect, first: 0, count: 1, ridge: 'flat', pitch: 0, finish: 'lap' })),
  doors: [], porches: [], parking: 'front', cars: 2, palette: ['#b8b0a5', '#ddd8ce', '#554f4a'],
}));

export const portfolioPlacementId = (slug: string) =>
  PORTFOLIO_PLACEMENT_DESIGNS.find(home => home.exteriorAsset?.slug === slug)?.id;

export const portfolioExteriorUrl = (slug: string) =>
  `${import.meta.env.BASE_URL}home-designs/middle-tennessee/placement/${slug}-v1.glb`;
