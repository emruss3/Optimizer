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
const DOGWOOD_V5: HomeDesign = {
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
const STATION_CREEK_V3: HomeDesign = {
  ...STATION_CREEK_V2,
  modelRevision: '3',
  exteriorAsset: {
    ...STATION_CREEK_V2.exteriorAsset!,
    revisionNote: 'Revision 3 steps the right rake and upper wall ahead of the left volume, projects the reading loft, deepens the glazed returns and models real porch ribs. Garage and entry pins are unchanged.',
    sha256: '40b00e65e30a3780eaef5c2f720e463b3f673180b81f1df45c4c8db36d78ed80',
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
const GLADEVIEW_V3: HomeDesign = {
  ...GLADEVIEW_V2,
  modelRevision: '3',
  exteriorAsset: {
    ...GLADEVIEW_V2.exteriorAsset!,
    revisionNote: 'Revision 3 gives the front gables a clean hierarchy, adds a stepped garage portal and boxed canopy, and deepens the window reveals. Entry, garage and floor-plan geometry are unchanged.',
    sha256: '32b0e38a827873848a5ed124d6706cbc30236710d380ceb4caade2421e023414',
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
const BELMONT_V3: HomeDesign = {
  ...BELMONT_V2,
  modelRevision: '3',
  exteriorAsset: {
    ...BELMONT_V2.exteriorAsset!,
    revisionNote: 'Revision 3 exposes the recessed terrace with layered fascia, timber cheek returns, lit soffits and a deeper garage frame. The published entry, driveway and rear openings are unchanged.',
    sha256: '6d0c26dea1aa8649b9defa9623255b422cbc2c8c833807ee6a239ea631a94002',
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
const HARPETH_V3: HomeDesign = {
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
const PADDOCK_V3: HomeDesign = {
  ...PADDOCK_V2,
  modelRevision: '3',
  exteriorAsset: {
    ...PADDOCK_V2.exteriorAsset!,
    revisionNote: 'Revision 3 builds out the front and returned porch cornices, masonry piers, deeper glazing, and a projecting eyebrow above the gable window. The floor plan and side court are unchanged.',
    sha256: '723cddae9fd53e0e75f7e7139509d4c9d06e00cb430e431a1723e62ec82b5bec',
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
const LOCKWOOD_V3: HomeDesign = {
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
const CONAR_V3: HomeDesign = {
  ...CONAR_V2,
  modelRevision: '3',
  exteriorAsset: {
    ...CONAR_V2.exteriorAsset!,
    revisionNote: 'Revision 3 steps the upper gable forward and adds a folded wrap-porch roof with deeper real arches. The entry and two alley thresholds are unchanged.',
    sha256: '41fd8be760c9c23a974bde237ca5409f46e9a4e51d2c1a409996e5fe921ecf2f',
  },
};
const HARDEMAN_GARAGE_V3: HomeDesign = {
  ...HARDEMAN_GARAGE_V2,
  modelRevision: '3',
  exteriorAsset: {
    ...HARDEMAN_GARAGE_V2.exteriorAsset!,
    revisionNote: 'Revision 3 projects the upper gabled bay and models deep arched porch headers, soffits and stair nosings. The porch landing and alley garage thresholds are unchanged.',
    sha256: 'fbc4ebe0a01f2dbee4b07391ca1fea744ed8086d6637fdc16a4e0eddf50a3ac8',
  },
};
const WARWICK_V3: HomeDesign = {
  ...WARWICK_V2,
  modelRevision: '3',
  exteriorAsset: {
    ...WARWICK_V2.exteriorAsset!,
    revisionNote: 'Revision 3 gives both gables projected masonry oriels with deep window reveals and separate pitched hoods. The attached two-car garage keeps its tested street approach.',
    sha256: '6f2e667589ee35e6020fc1cf2108e6e5f46286e8861527efcb744737dbfe536a',
  },
};
const CURRENT_PORTFOLIO_RELEASES = new Map<HomeDesign, HomeDesign>([
  [HARDEMAN_GARAGE_V1, HARDEMAN_GARAGE_V3],
  [DOGWOOD_V1, DOGWOOD_V5],
  [STATION_CREEK_V1, STATION_CREEK_V3],
  [GLADEVIEW_V1, GLADEVIEW_V3],
  [BELMONT_V1, BELMONT_V3],
  [CONAR_V1, CONAR_V3],
  [HARPETH_V1, HARPETH_V3],
  [PADDOCK_V1, PADDOCK_V3],
  [LOCKWOOD_V1, LOCKWOOD_V3],
  [WARWICK_V1, WARWICK_V3],
]);
export const PORTFOLIO_PLACEMENT_DESIGNS = ORIGINAL_PLACEMENT_DESIGNS.map(h => CURRENT_PORTFOLIO_RELEASES.get(h) ?? h);

export const portfolioPlacementId = (slug: string) =>
  PORTFOLIO_PLACEMENT_DESIGNS.find(home => home.exteriorAsset?.slug === slug)?.id;

export const portfolioPlacementRevisionNote = (slug: string) => PORTFOLIO_PLACEMENT_DESIGNS.find(home => home.exteriorAsset?.slug === slug)?.exteriorAsset?.revisionNote;

export const portfolioExteriorUrl = (slug: string, revision = '1') =>
  `${import.meta.env.BASE_URL}home-designs/middle-tennessee/placement/${slug}-v${revision}.glb`;
