import { DOGWOOD_COORDINATED_PLAN } from './dogwoodCoordinatedFloorPlan';
import { BELMONT_THREE_STORY_PLAN } from './portfolioBelmontFloorPlan';
import { WARWICK_COORDINATED_PLAN } from './warwickCoordinatedFloorPlan';
import type { HomeDesign, Point, Rect } from './originalDesigns';

export type PortfolioExterior = {
  slug: string;
  sha256: string;
  heightFt: number;
  screen: Rect;
  entry: Point;
  garage: Array<{ at: Point; width: number; face?: 'front' | 'back' | 'right' | 'left' }>;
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
export const HARDEMAN_GARAGE_V2: HomeDesign = {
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
export const DOGWOOD_V3: HomeDesign = {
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
export const DOGWOOD_V4: HomeDesign = {
  ...DOGWOOD_V3,
  modelRevision: '4',
  exteriorAsset: {
    ...DOGWOOD_V3.exteriorAsset!,
    revisionNote: 'Revision 4 refines the upper roof and gable boards, adds physical masonry relief and varied window reflections. The original layout, footprint and garage approach are unchanged.',
    sha256: '3a00d6da2b00b3027122e5ca065457be1ddf866fdb30f7877918d7d0f22d2a3d',
  },
};
export const DOGWOOD_V5: HomeDesign = {
  ...DOGWOOD_V4,
  modelRevision: '5',
  volumes: DOGWOOD_V4.volumes.map((volume, i) => i === 0
    ? { ...volume, rect: [0,-.80,16.8,44.5] }
    : volume),
  exteriorAsset: {
    ...DOGWOOD_V4.exteriorAsset!,
    revisionNote: 'Revision 5 projects the upper study bay 2 feet, takes the stair wall over 5 feet behind it, and recesses both garage door leaves 10 inches into solid masonry openings. The drive still meets the original apron.',
    sha256: 'b3abd92dda9d065ae1a679ba6fa109666698bb3fdf22f421253efda817ec3574',
  },
};
export const DOGWOOD_V6: HomeDesign = {
  ...DOGWOOD_V5,
  modelRevision: '6',
  exteriorAsset: {
    ...DOGWOOD_V5.exteriorAsset!,
    screen: [-.99,-6.8,54.40,53.63],
    revisionNote: 'Revision 6 adds mitered open gutter channels, fascia-aligned runs, connected elbows and grade-reaching leaders, plus subtler glass reflections. Doors and entry are unchanged.',
    sha256: '016cfa96b54d7941a7a822c535d16f9e924abf9bba6b0968b6e60c3b165cf12e',
  },
};
export const STATION_CREEK_V1 = ORIGINAL_PLACEMENT_DESIGNS.find(h => h.exteriorAsset?.slug === 'ga02')!;
export const STATION_CREEK_V2: HomeDesign = {
  ...STATION_CREEK_V1,
  modelRevision: '2',
  description: 'Original four-bedroom family home with a front two-car garage, open living space, and upstairs bedrooms. The Edmon floor plan is a separate reference.',
  exteriorAsset: {
    ...STATION_CREEK_V1.exteriorAsset!,
    screen: [-.73,-6.9,35.1,54],
    revisionNote: 'Revision 2 adds the modeled back windows, dining doors and patio landing shown on the original floor study.',
    sha256: '7369df15fec8fa4eeccdeb69a83c7eebf74c4b9f042553402d680c1bc031be62',
  },
};
export const STATION_CREEK_V3: HomeDesign = {
  ...STATION_CREEK_V2,
  modelRevision: '3',
  exteriorAsset: {
    ...STATION_CREEK_V2.exteriorAsset!,
    revisionNote: 'Revision 3 steps the right rake and upper wall ahead of the left volume, projects the reading loft, deepens the glazed returns and models real porch ribs. Garage and entry pins are unchanged.',
    sha256: '40b00e65e30a3780eaef5c2f720e463b3f673180b81f1df45c4c8db36d78ed80',
  },
};
export const STATION_CREEK_V4: HomeDesign = {
  ...STATION_CREEK_V3,
  modelRevision: '4',
  exteriorAsset: {
    ...STATION_CREEK_V3.exteriorAsset!,
    revisionNote: 'Revision 4 encloses the missing west masonry wall, models room-aligned side glazing and sloped connected downpipes, and retains the previous fit screen, entry and garage.',
    sha256: '0343ac5233d4b96916b1fa526ffb5fca3f07fc0547e4f26bd1857495a3685b29',
  },
};
export const STATION_CREEK_V5: HomeDesign = {
  ...STATION_CREEK_V4,
  modelRevision:'5',
  exteriorAsset:{
    ...STATION_CREEK_V4.exteriorAsset!,
    revisionNote:'Revision 5 closes the first-floor brick wall around both front openings. Garage and entry locations and the floor outline are unchanged.',
    sha256:'6d1e8587c42b4456763b55bab1ca4c8dd567ba357cfa5ed43469306f4bc1b68f',
  },
};
export const GLADEVIEW_V1 = ORIGINAL_PLACEMENT_DESIGNS.find(h => h.exteriorAsset?.slug === 'mj02')!;
export const GLADEVIEW_V2: HomeDesign = {
  ...GLADEVIEW_V1,
  modelRevision: '2',
  description: 'Original layout with a main-level primary suite, attached front two-car garage, three upstairs bedrooms and a game room. The Calderwood brochure is a separate reference.',
  exteriorAsset: {
    ...GLADEVIEW_V1.exteriorAsset!,
    screen: [-.92,-5,50.86,53.08],
    revisionNote: 'Revision 2 adds new back windows, dining doors and patio landing to match the original schematic.',
    sha256: '860c624254e70b63e7ac801b015791b76aae7c88c8f9897c5016b1012763c139',
  },
};
export const GLADEVIEW_V3: HomeDesign = {
  ...GLADEVIEW_V2,
  modelRevision: '3',
  exteriorAsset: {
    ...GLADEVIEW_V2.exteriorAsset!,
    revisionNote: 'Revision 3 gives the front gables a clean hierarchy, adds a stepped garage portal and boxed canopy, and deepens the window reveals. Entry, garage and floor-plan geometry are unchanged.',
    sha256: '32b0e38a827873848a5ed124d6706cbc30236710d380ceb4caade2421e023414',
  },
};
export const GLADEVIEW_V4: HomeDesign = {
  ...GLADEVIEW_V3,
  modelRevision: '4',
  exteriorAsset: {
    ...GLADEVIEW_V3.exteriorAsset!,
    revisionNote: 'Revision 4 cuts real side window wells, models lapped fiber cement and masonry returns, and replaces the detached gutter fragments with connected eave drainage. Fit, entry and garage are unchanged.',
    sha256: 'f2143a556a9e54ddf2b330fa25ec07c9b9aee313352dc248b5f6b69611c9c481',
  },
};
export const BELMONT_V1 = ORIGINAL_PLACEMENT_DESIGNS.find(h => h.exteriorAsset?.slug === 'gh02')!;
export const BELMONT_V2: HomeDesign = {
  ...BELMONT_V1,
  modelRevision: '2',
  description: 'Original two-bedroom terrace home with a separate front entry, a two-car garage and rear windows serving the guest room, primary bedroom and galleries.',
  exteriorAsset: {
    ...BELMONT_V1.exteriorAsset!,
    revisionNote: 'Placement revision 2 keeps the separate front entry and two-car driveway. Four rear windows follow the original two-level layout without expanding the placement envelope.',
    sha256: 'c667c952ef5d184204fa027d4e0b1317e88a04215cbefb7227c4fd2acb0fd25c',
  },
};
export const BELMONT_V3: HomeDesign = {
  ...BELMONT_V2,
  modelRevision: '3',
  exteriorAsset: {
    ...BELMONT_V2.exteriorAsset!,
    revisionNote: 'Revision 3 exposes the recessed terrace with layered fascia, timber cheek returns, lit soffits and a deeper garage frame. The published entry, driveway and rear openings are unchanged.',
    sha256: '6d0c26dea1aa8649b9defa9623255b422cbc2c8c833807ee6a239ea631a94002',
  },
};
export const BELMONT_V4: HomeDesign = {
  ...BELMONT_V3,
  modelRevision: '4',
  exteriorAsset: {
    ...BELMONT_V3.exteriorAsset!,
    revisionNote: 'Revision 4 joins the modern parapet coping, with concealed roof drainage into a rear rain leader and a recessed terrace slot drain. A new fiber-cement wall closes the missing right upper envelope at the existing floor-plan edge.',
    sha256: '796c9e00848c458c9ac18c069f39b2b63005f53e8e756ea09a732c3984eeaba0',
  },
};
export const BELMONT_V5: HomeDesign = {
  ...BELMONT_V4,
  modelRevision: '5',
  exteriorAsset: {
    ...BELMONT_V4.exteriorAsset!,
    revisionNote: 'Revision 5 uses exposed gray concrete and longitudinal honey timber around the recessed terrace, with clear twin glazing, warm room returns and fixed downlight washes. The floor plan, thresholds, lot fit and paving are unchanged.',
    sha256: '4522e61dffccd624a6d124fa16966b939cf6d505af58f21b6cd48d5c997ca85f',
  },
};
export const BELMONT_V6: HomeDesign = {
  ...BELMONT_V5,
  modelRevision: '6',
  exteriorAsset: {
    ...BELMONT_V5.exteriorAsset!,
    revisionNote: 'Revision 6 raises both terrace apertures and their frames, and models a continuous concrete nose, recessed lintel, flush sectional door and separate fixture trims. The garage and pedestrian thresholds, floor plan and fit are unchanged.',
    sha256: 'b427c6a84d3ebb0a938690dee3354a3a17c0bf179432f42884c24edbb7b893fd',
  },
};
export const CONAR_V1 = ORIGINAL_PLACEMENT_DESIGNS.find(h => h.exteriorAsset?.slug === 'fr01')!;
export const CONAR_V2: HomeDesign = {
  ...CONAR_V1,
  modelRevision: '2',
  cars: 3,
  description: 'Original four-bedroom concept with a working porch entry, rear mudroom door, and detached three-car alley garage. This is not the Sara Ann reference plan.',
  volumes: CONAR_V1.volumes.map((v,i) => ({ ...v, rect: [
    [0,0,17,39],[17,3,8,38],[25,-1.15,21,42.15],[12,45,34,24],
  ][i]! as Rect })),
  exteriorAsset: {
    ...CONAR_V1.exteriorAsset!,
    entry: [29.775,-11.768],
    garage: [{ at:[23,69],width:16,face:'back' },{ at:[38,69],width:9,face:'back' }],
    revisionNote: 'Placement revision 2 has the oak portico entry, rear mudroom access and a double plus single garage opening that both face the alley.',
    sha256: '861b6fca04ffd34d3be603b2642d9798c6c526495e28f4370d530885dcc93513',
  },
};
export const HARPETH_V1 = ORIGINAL_PLACEMENT_DESIGNS.find(h => h.exteriorAsset?.slug === 'br02')!;
export const PADDOCK_V1 = ORIGINAL_PLACEMENT_DESIGNS.find(h => h.exteriorAsset?.slug === 'ga01')!;
export const HARPETH_V2: HomeDesign = {
  ...HARPETH_V1,
  modelRevision: '2',
  description: 'Original five-bedroom schematic with both a primary and guest suite on the main floor. The detached garage is served by a side court.',
  exteriorAsset: {
    ...HARPETH_V1.exteriorAsset!,
    revisionNote: 'Revision 2 adds garden exits, side and rear windows, and a pedestrian entry to the detached garage.',
    sha256: '982b8e8b98af71f3886e25322a37f8ba39675d670115c298fe5630f6240e75fe',
  },
};
export const HARPETH_V3: HomeDesign = {
  ...HARPETH_V2,
  modelRevision: '3',
  exteriorAsset: {
    ...HARPETH_V2.exteriorAsset!,
    revisionNote: 'Revision 3 models deep dormer cheeks under the steep roof, projecting limestone window surrounds and a supported entry portico. The original layout and side-load court are unchanged.',
    sha256: 'ad04c5bacd381cbb0a28c820fd2a2a245ce1500de827fa824fe010dd21fcb10b',
  },
};
export const PADDOCK_V2: HomeDesign = {
  ...PADDOCK_V1,
  modelRevision: '2',
  description: 'Original three-bedroom schematic with a rear garden entry. A detached two-car garage opens onto the side court.',
  volumes: [PADDOCK_V1.volumes[0]!, { ...PADDOCK_V1.volumes[1]!, rect: [4,46,24,24] }],
  exteriorAsset: {
    ...PADDOCK_V1.exteriorAsset!,
    screen: [-1.2,-10,30.6,80.7],
    garage: [{ at:[28,58],width:16,face:'right' }],
    court: { apron:[28,46,26,24],driveStart:[47,46],driveWidth:13 },
    revisionNote: 'Revision 2 sets the garage back four feet for separate pedestrian access and adds side and rear openings.',
    sha256: '4cb40a443ffdc23ebe5e2ef93dc80f8e744e37768beb94f221ff037ca2f3b80f',
  },
};
export const PADDOCK_V3: HomeDesign = {
  ...PADDOCK_V2,
  modelRevision: '3',
  exteriorAsset: {
    ...PADDOCK_V2.exteriorAsset!,
    revisionNote: 'Revision 3 builds out the front and returned porch cornices, masonry piers, deeper glazing, and a projecting eyebrow above the gable window. The floor plan and side court are unchanged.',
    sha256: '723cddae9fd53e0e75f7e7139509d4c9d06e00cb430e431a1723e62ec82b5bec',
  },
};
export const PADDOCK_V4: HomeDesign = {
  ...PADDOCK_V3,
  modelRevision: '4',
  exteriorAsset: {
    ...PADDOCK_V3.exteriorAsset!,
    revisionNote: 'Revision 4 grounds the original brick shell on a continuous lighter coursed limestone stem and joins the roof, porch and garage gutter runs to fitted conductors. The plan and side court are unchanged.',
    sha256: '8704a7851054aae7036466a6b9ea075a36176512bcb03c8284c1bb3daed16f35',
  },
};
export const LOCKWOOD_V1 = ORIGINAL_PLACEMENT_DESIGNS.find(h => h.exteriorAsset?.slug === 'br01')!;
export const LOCKWOOD_V2: HomeDesign = {
  ...LOCKWOOD_V1,
  modelRevision: '2',
  description: 'Original layout with an oak kitchen entry and rear windows that align with the room plan. A detached two-car garage retains its fitted side court.',
  exteriorAsset: {
    ...LOCKWOOD_V1.exteriorAsset!,
    revisionNote: 'Placement revision 2 aligns the rear kitchen entry and rear window positions to the original schematic. The side-load garage and its court retain their tested positions.',
    sha256: '6f43325761088dfaffa3d39ba7b0f11035201c52cf5e094b6ed96fa49f3586d6',
  },
};
export const LOCKWOOD_V3: HomeDesign = {
  ...LOCKWOOD_V2,
  modelRevision: '3',
  exteriorAsset: {
    ...LOCKWOOD_V2.exteriorAsset!,
    revisionNote: 'Revision 3 adds a projecting two-level stone bay, deep limestone window surrounds, and a supported entrance canopy without changing the original layout or side-load court.',
    sha256: '016b7d12f0bc1138a52060ed3df067cdc4040ac464452b27fd7732087b282be4',
  },
};
export const WARWICK_V1 = ORIGINAL_PLACEMENT_DESIGNS.find(h => h.exteriorAsset?.slug === 'gh01')!;
export const WARWICK_V2: HomeDesign = {
  ...WARWICK_V1,
  modelRevision: '2',
  parking: 'front',
  access: 'An attached two-car garage sits behind the front gables, reached by a straight street driveway. The original entry walk is separate.',
  description: 'Original five-bedroom Tudor with first-floor primary and guest rooms, and an attached recessed two-car garage. The original property drawings are separate references.',
  volumes: [
    [0,0,28,46], [28,7.6,9.2,35.1], [37.2,-9.6,26,41.1], [63.2,16,24,25.5],
  ].map(rect => ({ ...WARWICK_V1.volumes[0]!, rect:rect as Rect })),
  exteriorAsset: {
    ...WARWICK_V1.exteriorAsset!,
    screen: [-.83,-11.03,88.86,60.53],
    garage: [{ at:[75.2,16],width:18,face:'front' }],
    revisionNote: 'Revision 2 retains the glazed Tudor frontage and replaces the legacy side and alley openings with one recessed street-facing garage attached through the mudroom.',
    sha256: 'e110624599bf7e5212aa8a80946e12e000ddab38b5c2ebc98e04ba24ad9846cb',
  },
};
export const CONAR_V3: HomeDesign = {
  ...CONAR_V2,
  modelRevision: '3',
  exteriorAsset: {
    ...CONAR_V2.exteriorAsset!,
    revisionNote: 'Revision 3 steps the upper gable forward and adds a folded wrap-porch roof with deeper real arches. The entry and two alley thresholds are unchanged.',
    sha256: '41fd8be760c9c23a974bde237ca5409f46e9a4e51d2c1a409996e5fe921ecf2f',
  },
};
export const HARDEMAN_GARAGE_V3: HomeDesign = {
  ...HARDEMAN_GARAGE_V2,
  modelRevision: '3',
  exteriorAsset: {
    ...HARDEMAN_GARAGE_V2.exteriorAsset!,
    revisionNote: 'Revision 3 projects the upper gabled bay and models deep arched porch headers, soffits and stair nosings. The porch landing and alley garage thresholds are unchanged.',
    sha256: 'fbc4ebe0a01f2dbee4b07391ca1fea744ed8086d6637fdc16a4e0eddf50a3ac8',
  },
};
export const CONAR_V4: HomeDesign = {
  ...CONAR_V3,
  modelRevision: '4',
  exteriorAsset: {
    ...CONAR_V3.exteriorAsset!,
    revisionNote: 'Revision 4 models continuous hip and porch gutters with roof-level returns and joined rain leaders, plus clay foundations and textured lap siding. The front walk and rear alley approach are unchanged.',
    sha256: '286468014da196090534da6f80cbdb49c18d0b645fbd3d8ed4b508589d6911dd',
  },
};
export const CONAR_V5: HomeDesign = {
  ...CONAR_V4,
  modelRevision: '5',
  description: 'Original five-bedroom design with a formal dining room, two main-level suites and an independent three-car alley garage. This is a Sara Ann–informed adaptation, not the source plan.',
  exteriorAsset: {
    ...CONAR_V4.exteriorAsset!,
    revisionNote: 'Revision 5 models the rounded left-bay crown, tall paired street sash, recessed stair and forward attic windows, larger wrapped veranda pediment and deeper white casing. Entry and garage approach are unchanged.',
    sha256: '75b7777503ae481d658dd9384ef37505f82123ed26c45b8db6c953d10cbb3f69',
  },
};
export const HARDEMAN_GARAGE_V4: HomeDesign = {
  ...HARDEMAN_GARAGE_V3,
  modelRevision: '4',
  exteriorAsset: {
    ...HARDEMAN_GARAGE_V3.exteriorAsset!,
    revisionNote: 'Revision 4 joins the primary roof, porch and garage gutters to physical rain leaders and adds board, brick and shingle finish. The porch steps and alley garage approach are unchanged.',
    sha256: '672b06a01119ef40d8af117365133b34a2fefd102a6220a7a750e5fd81d7949c',
  },
};
export const WARWICK_V3: HomeDesign = {
  ...WARWICK_V2,
  modelRevision: '3',
  exteriorAsset: {
    ...WARWICK_V2.exteriorAsset!,
    revisionNote: 'Revision 3 gives both gables projected masonry oriels with deep window reveals and separate pitched hoods. The attached two-car garage keeps its tested street approach.',
    sha256: '6f2e667589ee35e6020fc1cf2108e6e5f46286e8861527efcb744737dbfe536a',
  },
};
export const LOCKWOOD_V4: HomeDesign = {
  ...LOCKWOOD_V3,
  modelRevision: '4',
  exteriorAsset: {
    ...LOCKWOOD_V3.exteriorAsset!,
    revisionNote: 'Revision 4. Adds continuous roof-edge gutters with elbow-connected downspouts, dimensional coursed stone and varied glazing. The original layout and parking court are unchanged.',
    sha256: '633d45945279c24b1c178db3edef6e9dc24f21ebc923811ea62f30369287cdd7',
  },
};
export const LOCKWOOD_V5: HomeDesign = {
  ...LOCKWOOD_V4,
  modelRevision: '5',
  exteriorAsset: {
    ...LOCKWOOD_V4.exteriorAsset!,
    revisionNote: 'Revision 5 restores the near-white facade, charcoal window frames, banded upper bay, thin Juliet guard, and glazed attic accent visible in the design reference. The original schematic floor plan and side-load garage are unchanged.',
    sha256: 'c4e1c0f2560e53d7e2d88ca98184a0fff30460fedab378b55f098e187a78d17e',
  },
};
export const HARPETH_V4: HomeDesign = {
  ...HARPETH_V3,
  modelRevision: '4',
  exteriorAsset: {
    ...HARPETH_V3.exteriorAsset!,
    revisionNote: 'Revision 4. Adds continuous roof-edge gutters, stepped dormer drainage and elbow-connected downspouts, dimensional coursed stone and varied glazing. The original layout and parking court are unchanged.',
    sha256: '25a015de60dc1ce27d1e5624e3f23de033e1644d46a6e99527adab01c22f0abd',
  },
};
export const HARPETH_V5: HomeDesign = {
  ...HARPETH_V4,
  modelRevision: '5',
  exteriorAsset: {
    ...HARPETH_V4.exteriorAsset!,
    revisionNote: 'Revision 5 restores an ivory masonry facade, charcoal roof and iron windows, and a layered projecting limestone entry cornice. The original schematic floor plan and detached garage court are unchanged.',
    sha256: '705554a689976b1d9c6f3afa95cd56b1a6e905cfaf0bf7c81005765d81f29654',
  },
};
export const HARPETH_V6: HomeDesign = {
  ...HARPETH_V5,
  modelRevision:'6',
  exteriorAsset:{
    ...HARPETH_V5.exteriorAsset!,
    revisionNote:'Revision 6 physically models the two priced floor plates. The only upper floor is in the center block, not under the one-story wings.',
    sha256:'a77d539fc0b837d5516e3fd8a11b6e6ab69f83856710f4e356c92151b4dff577',
  },
};
export const WARWICK_V4: HomeDesign = {
  ...WARWICK_V3,
  modelRevision: '4',
  exteriorAsset: {
    ...WARWICK_V3.exteriorAsset!,
    revisionNote: 'Revision 4. Adds continuous roof-edge gutters and elbow-connected bay, link and garage downspouts, dimensional coursed stone and varied glazing. Garage and entry access remain unchanged.',
    sha256: '3f3174f5a66456f1684c7854c9572f950f2fa9ff31a41608456f633e14a5c84d',
  },
};
export const WARWICK_V5: HomeDesign = {
  ...WARWICK_V4,
  modelRevision: '5',
  parking: 'side',
  access: 'The west-facing two-car garage opens inward to a width-checked turning court. A single front drive reaches the street, and the original front entry remains separate.',
  description: 'Original five-bedroom courtyard Tudor with first-floor primary and guest rooms. The inward garage is built into the right gabled mass, not an added wing. Original property drawings are separate references.',
  volumes: [
    [0,0,28,46],[28,11.3,26.6,31.4],[54.6,-16.2,26,54.2],
  ].map(rect => ({ ...WARWICK_V1.volumes[0]!, rect: rect as Rect })),
  exteriorAsset: {
    ...WARWICK_V4.exteriorAsset!,
    screen: [-.86,-18.09,82.34,72.65],
    garage: [{ at:[54.6,.4],width:18,face:'left' }],
    court: { apron:[28.8,-13.6,25.8,24.06],driveStart:[40,-13.6],driveWidth:15 },
    revisionNote: 'Revision 5 removes the extra street-facing garage wing and rebuilds the right gabled mass with an inward garage opening, a lowered rear connector and a single drive to a measured forecourt.',
    sha256: 'd34d1fa7b305947d51cdefe87f4f9591d8cb5e622477368dc54bd90c9b90b808',
  },
};
export const WARWICK_V6: HomeDesign = {
  ...WARWICK_V5,
  modelRevision: '6',
  exteriorAsset: {
    ...WARWICK_V5.exteriorAsset!,
    revisionNote: 'Revision 6 raises the right gable, dormer and eaves by up to 4.55 feet while preserving the maximum roof height, inward garage, paved court, pedestrian entry and original schematic floor plan.',
    sha256: '3890fada285c22a2122bc326e6022d269ea0f4cf6188407fcb19c004a5337af0',
  },
};
export const BELMONT_V7: HomeDesign = {
  ...BELMONT_V6,
  modelRevision: '7',
  heights: [11.7,10.8],
  exteriorAsset: {
    ...BELMONT_V6.exteriorAsset!,
    heightFt: 25.6,
    revisionNote: 'Revision 7 is built from the original two-storey floor plan: recessed independent entry and front two-car garage below, twin terrace sliders above, and two rear windows at each level.',
    sha256: 'ce1de4e6312af9b2c431ecbd9c68f21924e25c5849e8921f48ef12a61b0719ab',
  },
};
export const BELMONT_V8: HomeDesign = {
  ...BELMONT_V7,
  modelRevision: '8',
  description: 'Original three-story, five-bedroom terrace home with a private guest level, open timber-lined terrace level, upper primary suite and an independently accessed two-car garage.',
  heights: [11,10.4,10.4],
  levels: BELMONT_THREE_STORY_PLAN.floors.map(({label}) => ({name:label,rooms:[],links:[]})),
  volumes: BELMONT_THREE_STORY_PLAN.floors[0].shell.map(([x,y,X,Y]) => ({
    ...BELMONT_V7.volumes[0]!, rect:[x,y,X-x,Y-y],
  })),
  exteriorAsset: {
    ...BELMONT_V7.exteriorAsset!,
    heightFt:34.4,
    screen:[-.30,-2.5,37.6,58.6],
    entry:[4,-2.4],
    garage:[{at:[25,0],width:18}],
    revisionNote:'Revision 8 replaces the compact concept with an original three-storey, five-bedroom house. The framed main terrace and recessed third storey follow the plan, with separate pedestrian and garage thresholds.',
    sha256:'0d40658a0c19941553f66ecf7f8afdac10bfc44ebbc79ebd68dbb330f75437bc',
  },
};
export const WARWICK_V7: HomeDesign = {
  ...WARWICK_V6,
  modelRevision: '7',
  heights: [10.6,10],
  volumes: WARWICK_COORDINATED_PLAN.floors[0].shell.map(([x,y,X,Y]) => ({
    ...WARWICK_V6.volumes[0]!, rect: [x,y,X-x,Y-y],
  })),
  exteriorAsset: {
    ...WARWICK_V6.exteriorAsset!,
    screen: [-.86,-18.09,82.34,76.3],
    revisionNote: 'Revision 7 builds the larger west wing and two-storey rear connector from the floor plans. The east gable has no occupied upper floor. The inward 18-foot garage and separate entry keep their original thresholds.',
    sha256: 'de9d1b148693f0fef0df024b1c6123c8d360f1afc16fff2654da8c3972ba3b1c',
  },
};
export const WARWICK_V8: HomeDesign = {
  ...WARWICK_V7,
  modelRevision:'8',
  exteriorAsset:{
    ...WARWICK_V7.exteriorAsset!,
    revisionNote:'Revision 8 turns the garage cross-gable toward the court, adds a true shed dormer over unfinished roof space, and deepens the masonry trim. The finished floor plans, garage and entry retain their dimensions.',
    sha256:'453b979ea4cdfc0f4eb7e10de46314e9d202c1a87aa36e872199cb361daa47f6',
  },
};
export const DOGWOOD_V7: HomeDesign = {
  ...DOGWOOD_V6,
  modelRevision:'7',
  heights:[10.4,10.15],
  description:'Original four-bedroom, main-level primary Craftsman sized to the Landon reference. It retains three distinct street bays, a recessed entry and two independent garage doors.',
  volumes:DOGWOOD_COORDINATED_PLAN.floors[0].shell.map(([x,y,X,Y])=>({
    ...DOGWOOD_V6.volumes[0]!, rect:[x,y,X-x,Y-y],
  })),
  exteriorAsset:{
    ...DOGWOOD_V6.exteriorAsset!,
    screen:[-.76,-5.93,45.17,49.6],
    heightFt:30.05,
    entry:[17.3,-5.8],
    garage:[{at:[26.85,0],width:8.7},{at:[38.1,0],width:8.7}],
    revisionNote:'Revision 7 resizes the house to the Landon program. The floor plan controls the stepped bays, apertures and both driveway thresholds.',
    sha256:'63cfef3faf8e1e5f101b68e591be375766e5c74ee2714458f5965f4ab1b30b70',
  },
};
const DOGWOOD_V8: HomeDesign = {
  ...DOGWOOD_V7,
  modelRevision:'8',
  exteriorAsset:{
    ...DOGWOOD_V7.exteriorAsset!,
    revisionNote:'Revision 8 adds modeled Craftsman gable timberwork, a separate pitched entry hood and deeper divided windows. Floor outlines, glazing schedule and driveway thresholds are unchanged.',
    sha256:'d311306c14ce873b2652163cd918d7dd9e2d3fe2c6171cecd0eb61aa52913bf7',
  },
};
export const LOCKWOOD_V6: HomeDesign = {
  ...LOCKWOOD_V5,
  modelRevision:'6',
  exteriorAsset: {
    ...LOCKWOOD_V5.exteriorAsset!,
    revisionNote:'Deepens the west living-room stone surround and sets a slim bronze frame and projecting cap around the two-storey gallery glazing.',
    sha256:'51d9943dd2c3aaaf4d77ebad5ae59da037334b386dfc183bcbb5e444649bff77',
  },
};

const HARPETH_V7: HomeDesign = {
  ...HARPETH_V6,
  modelRevision:'7',
  exteriorAsset: {
    ...HARPETH_V6.exteriorAsset!,
    revisionNote:'Adds projecting limestone trim around the three dormer windows and deep stone sills on the low wings.',
    sha256:'2de1e84644638f526932a7905478774d4b2685d5b43566ccf9ed0cfec6f9f0af',
  },
};

const WARWICK_V9: HomeDesign = {
  ...WARWICK_V8,
  modelRevision:'9',
  exteriorAsset: {
    ...WARWICK_V8.exteriorAsset!,
    revisionNote:'Lowers the connector ridge while preserving its upper floor and windows. Adds a deep stone window surround and a folded eave edge.',
    sha256:'0c969788875148c32ec1940731cf037bc03092259c8d816cfbc89a8d6950381b',
  },
};

const BELMONT_V9: HomeDesign = {
  ...BELMONT_V8,
  modelRevision:'9',
  exteriorAsset: {
    ...BELMONT_V8.exteriorAsset!,
    revisionNote:'Adds a warmer mineral terrace portal with a continuous shadow joint and cedar soffit battens. Retains the three-storey layout.',
    sha256:'a4794d1ff3356ff8f964a88c127c4529d096b043f9bdbe8f1b37f16ac9065c0d',
  },
};

export const CONAR_V6: HomeDesign = {
  ...CONAR_V5,
  modelRevision:'6',
  exteriorAsset: {
    ...CONAR_V5.exteriorAsset!,
    revisionNote:'Carries profiled fascia around the corner porch, models the column bases and capitals, and deepens the street bay trim.',
    sha256:'0deffdb4741ef11d0266db23c487aa960b4bb6c6e3cf6a8f95d33e40e2544226',
  },
};
export const GLADEVIEW_V5: HomeDesign = {
  ...GLADEVIEW_V4,
  modelRevision:'5',
  exteriorAsset:{
    ...GLADEVIEW_V4.exteriorAsset!,
    revisionNote:'Clips the garage and portico roofing buried in the upper rooms and halls. Exposed roof pitches and access dimensions are retained.',
    sha256:'af7ce535addff253e36d748e3d703bd24b4ba7605e44ca11af9b76faeeca01e0',
  },
};
export const PADDOCK_V5: HomeDesign = {
  ...PADDOCK_V4,
  modelRevision:'5',
  exteriorAsset:{
    ...PADDOCK_V4.exteriorAsset!,
    revisionNote:'Removes concealed wall returns that extended into an upstairs bedroom, hall, stair and laundry. External openings and room dimensions are retained.',
    sha256:'d16a9dea842a43edc78a0230bb71970cd7c408dcbf19c58f274c0f451d0be32f',
  },
};
const LOCKWOOD_V7: HomeDesign = {
  ...LOCKWOOD_V6,
  modelRevision:'7',
  exteriorAsset:{
    ...LOCKWOOD_V6.exteriorAsset!,
    revisionNote:'Measures conditioned and garage floor area from modeled plates on every story. The previous exterior outline and lot access remain in place.',
    sha256:'af33cc09ffe5b31486416207c3eb400d12adcd25c8ce396fd4fabcbfdd16dee2',
  },
};
const CONAR_V7: HomeDesign = {
  ...CONAR_V6,
  modelRevision:'7',
  exteriorAsset:{
    ...CONAR_V6.exteriorAsset!,
    revisionNote:'Measures conditioned and garage floor area from modeled plates on every story. The previous exterior outline and lot access remain in place.',
    sha256:'fb3e984eb8ab0342f9f6403c002a91d9141ac74a39236967545f6b0b51a27a95',
  },
};
const HARDEMAN_GARAGE_V5: HomeDesign = {
  ...HARDEMAN_GARAGE_V4,
  modelRevision:'5',
  exteriorAsset:{
    ...HARDEMAN_GARAGE_V4.exteriorAsset!,
    revisionNote:'Measures conditioned and garage floor area from modeled plates on every story. The previous exterior outline and lot access remain in place.',
    sha256:'e2e13c90ffe47839bd75cb11516b99ed429b8c366566fe71b0114e5d787da8a4',
  },
};
const PADDOCK_V6: HomeDesign = {
  ...PADDOCK_V5,
  modelRevision:'6',
  exteriorAsset:{
    ...PADDOCK_V5.exteriorAsset!,
    revisionNote:'Measures conditioned and garage floor area from modeled plates on every story. The previous exterior outline and lot access remain in place.',
    sha256:'6045786b04150038faa95024ff177f87cb7c2814516a41774c768a67bce05b0d',
  },
};
const GLADEVIEW_V6: HomeDesign = {
  ...GLADEVIEW_V5,
  modelRevision:'6',
  exteriorAsset:{
    ...GLADEVIEW_V5.exteriorAsset!,
    revisionNote:'Measures conditioned and garage floor area from modeled plates on every story. The previous exterior outline and lot access remain in place.',
    sha256:'4f81986c6885b5805174c51ec8a43504142d522512edcc1f90072d8926ffc4be',
  },
};
const STATION_CREEK_V6: HomeDesign = {
  ...STATION_CREEK_V5,
  modelRevision:'6',
  exteriorAsset:{
    ...STATION_CREEK_V5.exteriorAsset!,
    revisionNote:'Measures conditioned and garage floor area from modeled plates on every story. The previous exterior outline and lot access remain in place.',
    sha256:'5afe5358b5e265e3672c2c800ecbed0747826faa60ff6b153dcec8be393c18da',
  },
};
const CURRENT_PORTFOLIO_RELEASES = new Map<HomeDesign, HomeDesign>([
  [HARDEMAN_GARAGE_V1, HARDEMAN_GARAGE_V5],
  [DOGWOOD_V1, DOGWOOD_V8],
  [STATION_CREEK_V1, STATION_CREEK_V6],
  [GLADEVIEW_V1, GLADEVIEW_V6],
  [BELMONT_V1, BELMONT_V9],
  [CONAR_V1, CONAR_V7],
  [HARPETH_V1, HARPETH_V7],
  [PADDOCK_V1, PADDOCK_V6],
  [LOCKWOOD_V1, LOCKWOOD_V7],
  [WARWICK_V1, WARWICK_V9],
]);
export const PORTFOLIO_PLACEMENT_DESIGNS = ORIGINAL_PLACEMENT_DESIGNS.map(h => CURRENT_PORTFOLIO_RELEASES.get(h) ?? h);

export const portfolioPlacementId = (slug: string) =>
  PORTFOLIO_PLACEMENT_DESIGNS.find(home => home.exteriorAsset?.slug === slug)?.id;

export const portfolioPlacementRevisionNote = (slug: string) => PORTFOLIO_PLACEMENT_DESIGNS.find(home => home.exteriorAsset?.slug === slug)?.exteriorAsset?.revisionNote;

export const portfolioExteriorUrl = (slug: string, revision = '1') =>
  `${import.meta.env.BASE_URL}home-designs/middle-tennessee/placement/${slug}-v${revision}.glb`;
