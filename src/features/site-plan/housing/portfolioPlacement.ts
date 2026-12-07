import type { HomeDesign, Point, Rect } from './originalDesigns';

export type PortfolioExterior = {
  slug: string;
  sha256: string;
  heightFt: number;
  screen: Rect;
  entry: Point;
  garage: Array<{ at: Point; width: number; face?: 'front' | 'back' | 'right' }>;
  /** Width-checked turn pad and drive centre for a side-facing vehicle door. */
  court?: { apron: Rect; driveStart: Point; driveWidth: number };
  revisionNote?: string;
  detachedGarage?: true;
};
type Study = {
  name: string;
  setting: string;
  footprints: Rect[];
  access?: 'rear' | 'side';
  exterior: PortfolioExterior;
};

/** Building-only meshes reduced from the corresponding 4K render source, without changing the
 * site's coordinate datum. Footprints are slab/plinth rectangles, and thresholds are taken from
 * door panels and the outer stair treads. The roof-inclusive envelope is a conservative fit screen. */
const STUDIES: Study[] = [
  {
    name: 'Lockwood Gables', setting: 'Brentwood', access: 'side',
    footprints: [[0, 0, 20, 31], [20, 4.6, 6, 35], [26, -.9, 25.4, 37], [51.4, 2.15, 12.2, 36], [63.6, 4.1, 12.6, 24], [52, 44, 26, 26]],
    exterior: { slug: 'br01', detachedGarage: true, heightFt: 36, screen: [-.8, -6, 79.6, 76.7],
      entry: [45.83, -5.93], garage: [{ at: [78, 57], width: 16, face: 'right' }],
      court: { apron: [78, 44, 26, 26], driveStart: [97, 44], driveWidth: 13 },
      revisionNote: 'Placement version adds a detached side-load garage behind the rendered house.', sha256: '8a2f018c442b2f68e8c7720f78d192b498729c8f8d7526d235e4e7881f832b56' },
  },
  {
    name: 'Harpeth Manor', setting: 'Brentwood', access: 'side',
    footprints: [[0, 7, 13, 25], [13, 9.6, 11, 29], [18, 6.2, 14, 11], [25, 1.8, 13.5, 37], [38.5, 5, 32, 39], [70.5, 1.45, 17, 39], [87.5, 13.4, 9.5, 25], [-42, 43, 24, 28]],
    exterior: { slug: 'br02', detachedGarage: true, heightFt: 42.8, screen: [-42.7, 0, 140.6, 71.7],
      entry: [53.25, .12], garage: [{ at: [-18, 57], width: 16, face: 'right' }],
      court: { apron: [-18, 43, 27, 28], driveStart: [-9, 43], driveWidth: 15 },
      revisionNote: 'Placement version adds a detached garage that opens toward its side court.', sha256: 'fba37481720fdcc54ab4711f8e19b2d73668473903ccffaebc52b44956bb8dad' },
  },
  {
    name: 'Warwick Tudor', setting: 'Green Hills', access: 'rear',
    footprints: [[0, 0, 28, 26], [27.75, 7.6, 9.72, 17.1], [37.2, -9.6, 26, 26]],
    exterior: { slug: 'gh01', heightFt: 33.65, screen: [-.8, -11.1, 64.8, 38],
      entry: [24.23, -1.34], garage: [{ at: [50.2, 16.75], width: 16.24, face: 'back' }],
      revisionNote: 'Placement version retains the side façade and adds an alley-facing door to the garage wing.', sha256: '1cc75049412e7a8285b81d2a6cc7daff67a169b4639e03e3032cbbfa7cca5da4' },
  },
  {
    name: 'Belmont Terrace', setting: 'Green Hills',
    footprints: [[.52, 1.34, 28.16, 37]],
    exterior: { slug: 'gh02', heightFt: 28.55, screen: [-.2, -.26, 29.65, 38.85],
      entry: [2.95, .17], garage: [{ at: [14.6, 1.34], width: 18 }],
      revisionNote: 'Placement version adds a recessed pedestrian entry next to the front garage.', sha256: 'a88a3149a0ba784991b2fd688d9fd601f441ea4aba7f8fef719c1eb301dce0a7' },
  },
  {
    name: 'Conar Corner House', setting: 'Franklin', access: 'rear',
    footprints: [[0, 0, 17, 39], [17, 3, 29, 38], [25, -1.15, 19.7, 24], [17, 45, 24, 24]],
    exterior: { slug: 'fr01', detachedGarage: true, heightFt: 35.7, screen: [-.9, -11.9, 53.7, 81.6],
      entry: [29.77, -11.77], garage: [{ at: [29, 69], width: 16, face: 'back' }],
      revisionNote: 'Placement version adds a detached rear garage with alley access.', sha256: 'a885547bca42947b70aeb1ecf21b09da8afc4c43d0bb1459753f6ff19099d26b' },
  },
  {
    name: 'Hardeman Revival', setting: 'Franklin', access: 'rear',
    footprints: [[0, 0, 31, 38], [3.5, 42, 24, 24]],
    exterior: { slug: 'fr02', detachedGarage: true, heightFt: 33.4, screen: [-1, -12.25, 33.1, 79],
      entry: [6.88, -12.12], garage: [{ at: [15.5, 66], width: 16, face: 'back' }],
      revisionNote: 'Placement version adds a detached rear garage with alley access.', sha256: '3f8a0a4a5ed733e1b8f4a342bee4a5a6694b2f157a54a73dffc27993ff885ff4' },
  },
  {
    name: 'Paddock Courtyard Villa', setting: 'Gallatin', access: 'side',
    footprints: [[0, 0, 28.2, 38], [4, 42, 24, 24]],
    exterior: { slug: 'ga01', detachedGarage: true, heightFt: 27.6, screen: [-1.2, -10, 30.6, 76.7],
      entry: [14.71, -9.92], garage: [{ at: [28, 54], width: 16, face: 'right' }],
      court: { apron: [28, 42, 26, 24], driveStart: [47, 42], driveWidth: 13 },
      revisionNote: 'Placement version adds a detached side-load garage and a motor court.', sha256: 'b3dce6da0fe6ccb590a36bf697c50b407423face43975870e45970c6b485bfb4' },
  },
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
    exterior: { slug: 'mj02', heightFt: 28.7, screen: [-0.92, -5, 50.86, 47.75],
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

const ORIGINAL_PLACEMENT_DESIGNS: HomeDesign[] = STUDIES.map(({ name, setting, footprints, exterior, access }) => ({
  id: 'tn-middle-' + exterior.slug + '-v1', name, setting: 'Middle Tennessee · ' + setting,
  description: [exterior.revisionNote, 'Authored exterior study. The reference floor plans are separate and do not supply an interior or conditioned area for this model.'].filter(Boolean).join(' '),
  access: access === 'rear' ? 'Rear garage needs a mapped alley connected to the street. The entry walk is separate.'
    : access === 'side' ? 'Side garage needs a clear on-lot court and a driveway that reaches the street.'
    : 'Front garage and separate entry walk. Both approaches are checked against the drawn lot.',
  exteriorAsset: exterior,
  heights: [10.5, 9.5], levels: [{ name: 'Main', rooms: [], links: [] }, { name: 'Upper', rooms: [], links: [] }],
  volumes: footprints.map(rect => ({ rect, first: 0, count: 1, ridge: 'flat', pitch: 0, finish: 'lap' })),
  doors: [], porches: [], parking: access ?? 'front', cars: 2, palette: ['#b8b0a5', '#ddd8ce', '#554f4a'],
}));

export const HARDEMAN_GARAGE_V1 = ORIGINAL_PLACEMENT_DESIGNS.find(h => h.exteriorAsset?.slug === 'fr02')!;
const GARAGE_V2: HomeDesign = {
  ...HARDEMAN_GARAGE_V1,
  modelRevision: '2',
  cars: 3,
  description: 'Original detached three-car alley garage. The property’s floor plan is a separate reference and is not registered to this model.',
  volumes: [HARDEMAN_GARAGE_V1.volumes[0]!, { rect: [0,48,31.5,24], first:0, count:1, ridge:'flat', pitch:0, finish:'lap' }],
  exteriorAsset: {
    ...HARDEMAN_GARAGE_V1.exteriorAsset!,
    screen: [-1, -12.25, 33.3, 85],
    garage: [{ at: [9.5,72], width:16, face:'back' }, { at:[23.75,72], width:8.5, face:'back' }],
    revisionNote: 'Placement revision 2 has a detached three-car alley garage with separate double and single openings.',
    sha256: 'fe42d77ba1e7d36c43af2a76cd429bc80d734bb42b9f6047620e4456e9a06979',
  },
};
export const DOGWOOD_V1 = ORIGINAL_PLACEMENT_DESIGNS.find(h => h.exteriorAsset?.slug === 'mj01')!;
export const DOGWOOD_V2: HomeDesign = {
  ...DOGWOOD_V1,
  modelRevision: '2',
  description: 'Original four-bedroom layout study with a first-floor primary suite and widened two-bay garage. Beazer’s Landon drawings are a separate program reference.',
  volumes: DOGWOOD_V1.volumes.map((v,i) => ({ ...v, rect: [
    [0,0,16.8,43.7],[16.8,1.955,13.4,41.4],[30.2,-.08,22.2,43.688],
  ][i]! as Rect })),
  exteriorAsset: {
    ...DOGWOOD_V1.exteriorAsset!,
    screen: [-.74,-6.8,54.03,53.63],
    garage: [{ at:[35.583,-.12],width:9.405 }, { at:[46.969,-.12],width:9.453 }],
    revisionNote: 'Placement revision 2 widens both garage bays and adds the rear windows and patio door shown on the original four-bedroom layout.',
    sha256: '9556811db1539ab958d0b24f0c070fec2d4b8c6f9e9c6135bea20cfeb86fd019',
  },
};
const DOGWOOD_V3: HomeDesign = {
  ...DOGWOOD_V2,
  modelRevision: '3',
  description: 'Original four-bedroom design with the street massing and finishes informed by the selected Landon elevation. The builder’s drawings are a separate reference.',
  exteriorAsset: {
    ...DOGWOOD_V2.exteriorAsset!,
    heightFt: 31.4,
    screen: [-.82,-6.8,54.12,53.63],
    entry: [22.34,-6.78],
    garage: [{ at:[35.584,-.12],width:9.008 }, { at:[46.9725,-.12],width:9.053 }],
    revisionNote: 'Revision 3 rebuilds the layered roof, limestone arch and full left porch, with proper window and garage recesses. Two front bays share the drive.',
    sha256: '309e2a978a9be93ddf98b5101e8bb62521e88f9a8a5f36815c4b8d730c56c9a1',
  },
};
export const PORTFOLIO_PLACEMENT_DESIGNS = ORIGINAL_PLACEMENT_DESIGNS.map(h =>
  h === HARDEMAN_GARAGE_V1 ? GARAGE_V2 : h === DOGWOOD_V1 ? DOGWOOD_V3 : h);

export const portfolioPlacementId = (slug: string) =>
  PORTFOLIO_PLACEMENT_DESIGNS.find(home => home.exteriorAsset?.slug === slug)?.id;

export const portfolioPlacementRevisionNote = (slug: string) => PORTFOLIO_PLACEMENT_DESIGNS.find(home => home.exteriorAsset?.slug === slug)?.exteriorAsset?.revisionNote;

export const portfolioExteriorUrl = (slug: string, revision = '1') =>
  `${import.meta.env.BASE_URL}home-designs/middle-tennessee/placement/${slug}-v${revision}.glb`;
