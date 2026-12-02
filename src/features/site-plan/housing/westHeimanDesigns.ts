import type { HomeDesign, Level, Rect, Room, SideWindow, Volume } from './originalDesigns';

// Schematic room zones use the Revision 14 plans A2.15/A2.45/A2.55, not permit drawings.
export const WEST_HEIMAN_IDS = [
  'tn-west-heiman-b2-study-v1', 'tn-west-heiman-e2-study-v1', 'tn-west-heiman-f2-study-v1',
] as const;
const feet = (ft: number, inches: number) => ft + inches / 12;
const width = feet(19, 9.25);
const r = (name: string, x: number, y: number, w: number, d: number): Room => ({ name, rect: [x, y, w, d] });
const level = (name: string, rooms: Room[], links: string): Level => ({ name, rooms, links: links.split(';') });
const win = (level: number, face: 'front'|'back', at: number, width: number, sill: number, head: number) =>
  ({ level, face, at, width, sill, head });
const volume = (rect: Rect, first: number, finish: Volume['finish'], ridge: Volume['ridge'] = 'flat', pitch = 0): Volume =>
  ({ rect, first, count: 1, finish, ridge, pitch });

const b2Windows: SideWindow[] = [
  { level: 0, face: 'right', at: 3.3, width: 3, sill: 2, head: 7 },
  { level: 1, face: 'right', at: 5.4, width: 3, sill: 2.5, head: 8.5 },
  { level: 1, face: 'right', at: 24.8, width: 3, sill: 2.5, head: 8.5 },
  { level: 1, face: 'left', at: 17.7, width: 2.5, sill: 3.5, head: 8.5 },
  { level: 2, face: 'right', at: 23.9, width: 3, sill: 2.5, head: 7 },
  { level: 2, face: 'left', at: 10.2, width: 3, sill: 2, head: 7 },
  { level: 2, face: 'left', at: 19.2, width: 3, sill: 2, head: 7 },
  { level: 2, face: 'left', at: 31.6, width: 2.5, sill: 3.5, head: 7 },
  { level: 2, face: 'left', at: 34.1, width: 2.5, sill: 3.5, head: 7 },
];
const e2Windows: SideWindow[] = [
  { level: 1, face: 'right', at: 8, width: 3, sill: 2.5, head: 8.5 },
  { level: 1, face: 'right', at: 22.5, width: 3, sill: 2.5, head: 8.5 },
  { level: 1, face: 'right', at: 34, width: 2.5, sill: 3.5, head: 8.5 },
  { level: 2, face: 'right', at: 14.8, width: 4, sill: 5, head: 7 },
  { level: 2, face: 'right', at: 18.8, width: 4, sill: 5, head: 7 },
  { level: 1, face: 'left', at: 18.8, width: 2.5, sill: 2.5, head: 8.5 },
  { level: 1, face: 'left', at: 34.8, width: 3, sill: 3, head: 8 },
  { level: 2, face: 'left', at: 18.8, width: 2, sill: 1.75, head: 6.25 },
  { level: 2, face: 'left', at: 34.8, width: 2, sill: 4, head: 7 },
];

function westHeiman(variant: 'B2' | 'E2' | 'F2', detailed = true, e2Revision: 2 | 3 | 4 = 4, b2Revision: 2 | 3 | 4 | 5 = 5, f2Revision: 2 | 3 | 4 | 5 = 5): HomeDesign {
  const w = width, e = variant === 'E2', f = variant === 'F2';
  const builtF = f && detailed;
  const fProportion = builtF && f2Revision >= 4;
  const detailedE2 = e && detailed;
  const corrected = detailedE2 && e2Revision >= 3;
  const bPhoto = variant === 'B2' && detailed && b2Revision >= 3;
  const bFrontDetail = bPhoto && b2Revision >= 4;
  const bStreet = bPhoto && b2Revision === 5;
  const photoFront = detailedE2 && e2Revision === 4;
  const depth = f ? feet(39, 9.25) : feet(39, 5.375);
  const middleDepth = e ? depth + 2 : depth + 5;
  const upperDepth = e || f ? feet(44, 9.25) : depth + 5;
  const middleFront = depth - middleDepth, upperFront = depth - upperDepth;
  const garageFront = depth - feet(20, 10.375);
  const stairX = w - 4.5;
  const entryRooms = [
    r('Bedroom 3', 0, 0, 10.5, 9), r('Closet 3', 0, 9, 5, 4),
    r('Bedroom hall', 5, 9, 5.5, 4), r('Bath 3', 0, 13, 10.5, garageFront - 13),
    r('Entry', 10.5, 0, stairX - 10.5, garageFront), r('Stair hall', stairX, 0, 4.5, garageFront),
    r('Garage', 0, garageFront, w, depth - garageFront),
  ];
  const entry = level('Entry and garage', e
    ? entryRooms.map(room => { const [x, y, a, d] = room.rect; return r(room.name, w - x - a, y, a, d); })
    : entryRooms,
  'Entry~Stair hall;Entry|Garage;Entry~Bedroom hall;Bedroom hall|Bedroom 3;Bedroom hall|Closet 3;Bedroom hall|Bath 3');
  const kitchenRear = depth - 17;
  const living = e ? level('Living', [
    ...(detailedE2 ? [
      r('Living room', 6, 4.35, w - 6, 14 - 4.35),
      r('Living alcove', 0, 0, 10.15, 3.4),
      r('Living front passage', 6, 3.4, 4.15, 0.95),
    ] : [
      r('Living room', 6, middleFront, w - 6, 14 - middleFront),
      r('Living alcove', 0, middleFront, 6, 3.4 - middleFront),
    ]),
    r('Stair hall', 0, 3.4, 6, 18.6), r('Dining', 6, 14, w - 6, 11),
    r('Powder', 0, 22, 6, 6), r('Furnace', 0, 28, 6, 5),
    r('Pantry', 0, 33, 6, depth - 33), r('Kitchen', 6, 25, w - 6, depth - 25),
  ], (detailedE2 ? 'Living room~Living front passage;Living front passage~Living alcove;' : 'Living room~Living alcove;') +
    'Living room~Stair hall;Living room~Dining;Dining~Kitchen;Dining|Powder;Kitchen|Furnace;Kitchen|Pantry')
  : f ? level('Living and bedroom', [
    r('Living room', 0, middleFront, w, 12 - middleFront),
    r('Kitchen', 0, 12, 12.2, 15), r('Hallway', 12.2, 12, stairX - 12.2, 9),
    r('Stair hall', stairX, 12, 4.5, 9), r('Upper landing', 12.2, 21, w - 12.2, 3.5),
    r('Mechanical chase', 15.6, 24.5, w - 15.6, 3.5), r('Landing', 12.2, 24.5, 3.4, 7),
    r('Bath 2', 15.6, 28, w - 15.6, 6.2), r('Bedroom 2', 0, 27, 12.2, depth - 27),
    r('Bedroom passage', 12.2, 31.5, 3.4, depth - 31.5), r('Closet 2', 15.6, 34.2, w - 15.6, depth - 34.2),
  ], 'Living room~Kitchen;Living room~Stair hall;Stair hall~Upper landing;Hallway~Kitchen;Hallway~Upper landing;Upper landing~Landing;Landing|Mechanical chase;Landing|Bath 2;Landing|Bedroom 2;Bedroom 2~Bedroom passage;Bedroom passage|Closet 2')
  : level('Living and bedroom', [
    r('Living room', 0, middleFront, w, 12 - middleFront),
    r('Kitchen', 0, 12, 12.1, kitchenRear - 12), r('Hallway', 12.1, 12, stairX - 12.1, kitchenRear - 12),
    r('Stair hall', stairX, 12, 4.5, kitchenRear - 12),
    r('Bath 2', 0, kitchenRear, 10.2, 6.3), r('Landing', 10.2, kitchenRear, w - 10.2, 6.3),
    r('Bedroom 2', 0, kitchenRear + 6.3, 13.2, depth - kitchenRear - 6.3),
    r('Furnace', 13.2, kitchenRear + 6.3, w - 13.2, 4.1),
    r('Closet 2', 13.2, kitchenRear + 10.4, w - 13.2, depth - kitchenRear - 10.4),
  ], 'Living room~Kitchen;Living room~Stair hall;Living room~Hallway;Stair hall~Landing;Landing~Hallway;Landing|Bath 2;Landing|Bedroom 2;Landing|Furnace;Bedroom 2|Closet 2');
  const balconyRear = 7.15, bathFront = balconyRear + 14.5;
  const upper = e ? level('Bedrooms', [
    r('Bedroom 1', 6.4, upperFront, w - 6.4, 10 - upperFront),
    r('Closet 1', 0, upperFront, 6.4, 10 - upperFront), r('Bath 1', 11.3, 10, w - 11.3, 15),
    r('Hallway', 6.4, 10, 4.9, 15), r('Stair hall', 0, 10, 6.4, 14.5),
    r('Laundry', 0, 24.5, 6.4, 5.2), r('Upper landing', 6.4, 25, w - 6.4, 4.7),
    r('Closet 2', 0, 29.7, 6.4, 3.6), r('Bath 2', 0, 33.3, 6.4, depth - 33.3),
    r('Bedroom 2', 6.4, 29.7, w - 6.4, depth - 29.7),
  ], 'Stair hall~Hallway;Hallway|Bedroom 1;Bedroom 1|Closet 1;Hallway|Bath 1;Hallway~Upper landing;Upper landing|Laundry;Upper landing|Bedroom 2;Bedroom 2|Bath 2;Bedroom 2|Closet 2')
  : f ? level('Primary and study', [
    r('Study', 0, upperFront, 11.4, 8.5 - upperFront), r('Entry to study', 11.4, upperFront, w - 11.4, 8.5 - upperFront),
    r('Furnace', 0, 8.5, 4.8, 6.3), r('Laundry', 4.8, 8.5, 6.6, 6.3),
    r('Hallway', 11.4, 8.5, stairX - 11.4, 13), r('Stair hall', stairX, 8.5, 4.5, 13),
    r('Bath 1', 0, 14.8, 11.4, 13.2), r('Upper landing', 11.4, 21.5, w - 11.4, 5),
    r('Suite passage', 11.4, 26.5, w - 11.4, 1.5),
    r('Closet 1', 0, 28, 7.4, depth - 28), r('Bedroom 1', 7.4, 28, w - 7.4, depth - 28),
  ], 'Stair hall~Upper landing;Upper landing~Hallway;Hallway|Laundry;Hallway~Entry to study;Entry to study~Study;Study|Furnace;Upper landing~Suite passage;Suite passage|Bedroom 1;Bedroom 1|Closet 1;Bedroom 1|Bath 1')
  : level('Primary suite', [
    r('Covered balcony', 0, upperFront, w, balconyRear - upperFront),
    r('Bedroom 1', 0, balconyRear, stairX, 14.5), r('Stair hall', stairX, balconyRear, 4.5, 14.5),
    r('Bath 1', 0, bathFront, 12.15, depth - bathFront),
    r('Upper landing', 12.15, bathFront, w - 12.15, 4.7),
    r('Laundry', 12.15, bathFront + 4.7, w - 12.15, 5.7),
    r('Closet 1', 12.15, bathFront + 10.4, w - 12.15, depth - bathFront - 10.4),
  ], 'Stair hall~Upper landing;Upper landing|Laundry;Upper landing|Bedroom 1;Bedroom 1|Bath 1;Bath 1|Closet 1;Bedroom 1|Covered balcony');

  const sheet = e ? 'A2.45/A2.47' : f ? 'A2.55/A2.57' : 'A2.15/A2.17';
  return {
    id: WEST_HEIMAN_IDS[e ? 1 : f ? 2 : 0], name: 'West Heiman ' + variant,
    ...(detailed && !f ? { modelRevision: e ? String(e2Revision) : String(b2Revision) } : {}),
    ...(builtF ? { modelRevision: String(f2Revision), lanesPhotoFacade: 'F' } : {}),
    ...(builtF && f2Revision >= 3 ? { fStreetPhoto: true } : {}),
    ...(fProportion ? { fProportionedFront: true } : {}),
    ...(builtF && f2Revision === 5 ? { fPhotoFinish: true } : {}),
    setting: 'Narrow detached rear-load',
    description: e ? 'Dedicated living floor with the stair on the left and both primary and secondary bedrooms upstairs.'
      : f ? (builtF
        ? 'Type F and F2 share the built street façade, with a shingled mansard, two arched dormers and a recessed living-level balcony. The F2 drawing-based plan remains schematic.'
        : 'Three bedrooms and a front upper study, with a separate roof-access bulkhead.')
        : 'Three bedrooms on three levels, with a recessed covered deck off the primary suite.',
    access: 'A 16 ft rear garage opening serves the mapped alley. The front door has a separate pedestrian approach.',
    palette: e ? ['#b4b5a9', '#ede8dc', '#6d5a49'] : builtF ? ['#d4cec1', '#ede8df', '#393c41'] : f ? ['#a5aca8', '#efebe2', '#63544a'] : ['#817e70', '#e9e3d6', '#55473a'],
    ...(builtF ? { windowFrame: '#2f3334' } : {}),
    ...(photoFront ? { e2PhotoFront: true, entryDoor: '#e4decc', windowFrame: '#262a2a' } : {}),
    ...(bPhoto ? { bPhotoFront: true } : {}),
    ...(bFrontDetail ? { bFrontDetail: true } : {}),
    ...(bStreet ? { bStreetPhoto: true } : {}),
    levels: [entry, living, upper],
    // Photo-derived vertical study; redistribute the elevation below the unchanged screening peak.
    heights: [feet(9, 8), fProportion ? feet(10, 2) : f ? feet(10, 8) : feet(11, 2),
      fProportion ? feet(10, 7) : feet(8, 1)],
    volumes: [
      volume([0, 0, w, depth], 0, detailedE2 ? 'stone' : 'brick'),
      ...(detailedE2 ? [volume([0, 0, 10.15, 4.35], 1, 'lap'), volume([0, 4.35, w, depth - 4.35], 1, 'lap')]
        : [volume([0, middleFront, w, middleDepth], 1, 'lap')]),
      { ...volume([0, upperFront, w, upperDepth], 2, 'lap', f ? 'flat' : 'depth', f ? 0 : 4), ...(e ? { rearHipRunFt: 11.1 } : {}) },
    ],
    doors: [
      { room: 'Entry', face: 'front', at: e ? 6.75 : w - 6.75, width: 3, kind: 'entry' },
      { room: 'Garage', face: 'back', at: w / 2, width: 16, kind: 'garage' },
    ],
    porches: [], parking: 'rear', cars: 2,
    // Reference intent from The Lanes street footage. The installed elevations
    // have not been crosswalked to lot numbers; do not infer dormers from this.
    frontFinishStudy: e ? 'contrasting-trim' : f ? 'quiet-trim' : 'recessed-balcony',
    rearLoadPrecedent: { source: 'The Bradley Projects · West Heiman · ' + sheet + ' · Revision 14 (2026-09-22)' },
    ...(detailedE2 ? {
      exteriorBalconies: [{ level: 1, rect: [0, -4.15, w, 8.5], sideReturns: [4.15, 8.5], posts: corrected ? [0.42, w / 2, w - 0.42] : [0.42, 8.85, 10.5, w - 0.42], ...(corrected ? { archShoulderFt: 1.05 } : {}) }],
      facadeWindows: [
        win(0, 'front', 2.05, 2.55, 2.05, 6.75), win(0, 'front', 12.65, 3, 1.95, 7), win(0, 'front', 17.15, 3, 1.95, 7),
        win(1, 'front', 4.55, 6.1, 0.15, 7.85), win(1, 'front', 13.15, 3, 2.05, 8.35), win(1, 'front', 17.1, 3, 2.05, 8.35),
        win(2, 'front', 4.05, 2.95, 1.8, 6.9), win(2, 'front', 9.15, 3, 1.6, 7.15),
        win(2, 'front', 12.65, 3, 1.6, 7.15), win(2, 'front', 16.15, 3, 1.6, 7.15),
      ],
    } : {}),
    ...(e ? {
      sideWindows: e2Windows, garageDoor: 'solid-sectional' as const, garageOpeningHeightFt: 7,
      // A2.47 rear elevation: (2) 3050 windows at Level 3, none at Level 2.
      // Their stations and sills are approximate sheet reads, not survey coordinates.
      rearWindows: [
        { level: 2, at: 3.66, width: 3, sill: 1.39, head: 6.39 },
        { level: 2, at: 10.15, width: 3, sill: 1.39, head: 6.39 },
      ],
    } : {}),
    ...(f ? { roofBulkhead: { rect: [w - 5.75, builtF && f2Revision === 5 ? 0.6 : fProportion ? 1.5 : 6, 5, 14], heightFt: fProportion ? 5 : 7 } as NonNullable<HomeDesign['roofBulkhead']> } : {}),
    ...(variant === 'B2' && detailed ? {
      facadeAwnings: [{ level: 1, rect: [0.05, middleFront - 1.45, 10.35, 1.53], headFt: 9.1, ...(bPhoto ? { riseFt: 0.85 } : {}) }],
      facadeWindows: [
        win(0, 'front', 2.95, 2.9, 1.85, 7), win(0, 'front', 8.55, 2.9, 1.85, 7),
        ...(bStreet ? [win(1, 'front', 5.88, 9.38, 2.3, 8.4), win(1, 'front', 15.725, 6.17, 2.3, 8.4)] : [
          win(1, 'front', 2.65, 2.92, 2.3, 8.4), win(1, 'front', 5.88, 2.92, 2.3, 8.4),
          win(1, 'front', 9.11, 2.92, 2.3, 8.4), win(1, 'front', 14.1, 2.92, 2.3, 8.4), win(1, 'front', 17.35, 2.92, 2.3, 8.4),
        ]),
      ],
    } : {}),
    ...(variant === 'B2' ? {
      sideWindows: b2Windows,
      balconyScreen: { level: 2, width: 11.65, openingAt: bStreet ? 5.93 : bPhoto ? 6.65 : 7.2, openingWidth: bStreet ? 9.55 : bPhoto ? 8.7 : 5 },
    } : {}),
  };
}

// Keep existing saved selections pinned to their original model, not a substitute.
export const WEST_HEIMAN_B2_REV2 = westHeiman('B2', true, 2, 2);
export const WEST_HEIMAN_B2_REV3 = westHeiman('B2', true, 2, 3);
export const WEST_HEIMAN_B2_REV4 = westHeiman('B2', true, 2, 4);
export const WEST_HEIMAN_E2_REV2 = westHeiman('E2', true, 2);
export const WEST_HEIMAN_E2_REV3 = westHeiman('E2', true, 3);

export const WEST_HEIMAN_F2_REV1 = westHeiman('F2', false);
export const WEST_HEIMAN_F2_REV2 = westHeiman('F2', true, 4, 5, 2);
export const WEST_HEIMAN_F2_REV3 = westHeiman('F2', true, 4, 5, 3);
export const WEST_HEIMAN_F2_REV4 = westHeiman('F2', true, 4, 5, 4);

export const WEST_HEIMAN_DESIGNS = [westHeiman('B2'), westHeiman('E2'), westHeiman('F2')];

// The Lanes types A, C, D, G and H (owner, 11-30: "check our architecture folder"). Source: The Bradley Projects,
// "WEST HEIMAN · Presentation Plans and Elevations", 06/17/2025 (The Lanes/Architecture/RENDERINGS), sheets 001a–002h:
// each type's floor plans (room program) and elevations with their material schedule. Every type stands on the same
// recorded envelope and shell as B2/E2/F2: 19'-9" wide, three levels, a 16 ft rear garage on the alley. What each type
// carries from its own sheets: its room program (named below) and its street face (base, siding, trim, front door,
// window frames, roof). Room positions follow the nearest catalogue plan (B2, E2 or F2) and are schematic until the
// type's own plan is digitised; the design says so.
export const WEST_HEIMAN_TYPE_IDS = {
  A: 'tn-west-heiman-a-presentation-v1', C: 'tn-west-heiman-c-presentation-v1', D: 'tn-west-heiman-d-presentation-v1',
  G: 'tn-west-heiman-g-presentation-v1', H: 'tn-west-heiman-h-presentation-v1',
} as const;
type LanesType = keyof typeof WEST_HEIMAN_TYPE_IDS;

const TYPE_SHEETS: Record<LanesType, {
  base: 'B2' | 'E2' | 'F2'; sheet: string; program: string; rename?: Record<string, string>;
  sourceProgram: NonNullable<HomeDesign['sourceProgram']>;
  palette: [string, string, string]; baseFinish: Volume['finish']; entryDoor: string; windowFrame: string; roof?: 'metal' | 'shingle';
  materials: string;
}> = {
  A: {
    base: 'E2', sheet: '001a/002a',
    sourceProgram: { beds: 3, baths: 2.5 },
    program: 'Entry and garage; living floor with living, dining, kitchen, powder, furnace room and a balcony; three bedrooms and two baths on the top floor',
    palette: ['#7e8e96', '#e6e0d4', '#5d4a3b'], baseFinish: 'stone', entryDoor: '#a99c84', windowFrame: '#1d1f21',
    materials: 'Horizon stone veneer (Sedona) base; Hardie plank Boothbay Blue; Timber Bark fascia; black front windows; front door Foothills SW7514',
  },
  C: {
    base: 'B2', sheet: '001c/002c', rename: { 'Bedroom 3': 'Flex', 'Closet 3': 'Flex storage' },
    sourceProgram: { beds: 3 },
    program: 'Entry, flex room and garage; living, dining and kitchen with bath 3 and bedroom 3; two bedrooms, laundry and furnace room on the top floor',
    palette: ['#4b3c32', '#ddd8cc', '#95978a'], baseFinish: 'stone', entryDoor: '#8f8a80', windowFrame: '#1d1f21',
    materials: 'Horizon stone veneer (Hermitage) base; front Hardie panel and batten Evergreen Fog SW9130; Hardie plank Rich Espresso; Iron Gray fascia; front door Adaptive Shade SW7053',
  },
  D: {
    base: 'F2', sheet: '001d/002d', rename: { Study: 'Bedroom 3', 'Entry to study': 'Front landing' },
    sourceProgram: { beds: 3, baths: 3 },
    program: 'Entry with a front porch, furnace room and garage; living, dining, kitchen, bedroom 3 and bath 3; two bedrooms, two baths and laundry on the top floor',
    palette: ['#a69d8a', '#ece7dc', '#6a5848'], baseFinish: 'limewash', entryDoor: '#7b8d68', windowFrame: '#1d1f21', roof: 'metal',
    materials: 'Common bond brick, Nolin River (white) base; Hardie plank Cobblestone with board and batten Timber Bark; dark gray standing-seam roof; front door Garden Oasis BM699',
  },
  G: {
    base: 'F2', sheet: '001g/002g', rename: { Study: 'Bedroom 3', 'Entry to study': 'Front landing' },
    sourceProgram: { beds: 4, baths: 3.5 },
    program: 'Entry, bedroom 4, bath 3 and garage; living, kitchen, powder, furnace room and a balcony; three bedrooms, two baths and laundry on the top floor',
    palette: ['#76776f', '#e3e1da', '#243a42'], baseFinish: 'lap', entryDoor: '#3c4c5b', windowFrame: '#1d1f21',
    materials: 'Hardie plank Aged Pewter; front vertical V-groove Dark Night SW6237; DaVinci shake (Black Oak) window awning; front door Anchors Aweigh SW9179',
  },
  H: {
    base: 'B2', sheet: '001h/002h', rename: { 'Bedroom 3': 'Bedroom 4', 'Closet 3': 'Closet 4', 'Bath 3': 'Bath 4' },
    sourceProgram: { beds: 4, baths: 4 },
    program: 'Entry, bedroom 4, bath 4 and garage; living, kitchen, bedroom 3 and bath 3 with a balcony; two bedrooms, two baths and laundry on the top floor, open to below',
    palette: ['#6a5848', '#e6e1d6', '#2e3236'], baseFinish: 'brick', entryDoor: '#8a8a5e', windowFrame: '#1d1f21',
    materials: 'Common queen brick, Pin Oak base; Hardie plank Timber Bark; DaVinci shake (Black Oak) straight mansard; Iron Gray fascia; front door Artichoke SW6179',
  },
};

function westHeimanType(t: LanesType, photoFacade = true, agStreetDetail = true): HomeDesign {
  const s = TYPE_SHEETS[t];
  const shell = westHeiman(s.base, false);
  const photo = photoFacade;
  const finish = photo && agStreetDetail && (t === 'A' || t === 'G');
  if (photo && t === 'G') delete shell.roofBulkhead;
  const rename = (name: string) => s.rename?.[name] ?? name;
  return {
    ...shell,
    id: WEST_HEIMAN_TYPE_IDS[t],
    name: `West Heiman ${t}`,
    ...(photo ? { modelRevision: finish ? '3' : '2', lanesPhotoFacade: t } : {}),
    ...(finish ? { agStreetDetail: true } : {}),
    description: `${s.program}. Street face from the type's elevation sheet: ${s.materials}. ${photo ? 'The street elevation is a visual study of the built front. ' : ''}Room positions follow the ${s.base} plan (schematic until sheet ${s.sheet.split('/')[0]} is digitised).`,
    sourceProgram: s.sourceProgram,
    palette: s.palette,
    entryDoor: s.entryDoor,
    windowFrame: s.windowFrame,
    ...(s.roof ? { roof: s.roof } : {}),
    levels: shell.levels.map(l => ({ ...l, rooms: l.rooms.map(r => ({ ...r, name: rename(r.name) })), links: l.links.map(k => k.split(/([~|])/).map(part => (part === '~' || part === '|' ? part : rename(part))).join('')) })),
    volumes: shell.volumes.map((v, i) => i === 0 ? { ...v, finish: s.baseFinish }
      : photo && t === 'G' && i === 2 ? { ...v, ridge: 'depth', pitch: 6 } : v),
    ...(photo && t === 'A' ? { roofBulkhead: { rect: [width * 0.56, 0, width * 0.44, 13], heightFt: 6.35 } } : {}),
    rearLoadPrecedent: { source: `The Bradley Projects · West Heiman · Presentation Plans and Elevations ${s.sheet} · 06/17/2025 (room positions after ${s.base})` },
  };
}

export const WEST_HEIMAN_TYPE_REV1 = (Object.keys(WEST_HEIMAN_TYPE_IDS) as LanesType[]).map(t => westHeimanType(t, false));
export const WEST_HEIMAN_AG_REV2 = (['A', 'G'] as const).map(t => westHeimanType(t, true, false));
export const WEST_HEIMAN_TYPE_DESIGNS = (Object.keys(WEST_HEIMAN_TYPE_IDS) as LanesType[]).map(t => westHeimanType(t));
