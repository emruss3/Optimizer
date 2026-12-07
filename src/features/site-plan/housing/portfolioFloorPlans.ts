/**
 * Original schematic layouts drawn inside the authored exterior envelopes.
 * Coordinates are model feet, with street-to-rear along +y. These are not source plans.
 * Rooms represent wall centerline regions, not net clear dimensions.
 */
export type Box = readonly [left: number, front: number, right: number, rear: number];
type Kind = 'day' | 'sleep' | 'service' | 'circulation' | 'stair' | 'garage';
export type StudyRoom = readonly [name: string, box: Box, kind: Kind];
export type Link = readonly [from: string, to: string];
export type StudyOpening = {
  kind: 'entry' | 'proposed' | 'garage' | 'window';
  x1: number;
  x2: number;
  y: number;
  rear?: true;
};
export type StudyFloor = {
  label: string;
  shell: readonly Box[];
  rooms: readonly StudyRoom[];
  links: readonly Link[];
  openings: readonly StudyOpening[];
  porch?: readonly Box[];
};
export type PortfolioFloorPlan = {
  note: string;
  revision: number;
  floors: readonly [StudyFloor, StudyFloor];
};
const r = (name: string, box: Box, kind: Kind = 'day'): StudyRoom => [name, box, kind];
const o = (kind: StudyOpening['kind'], x1: number, x2: number, y: number): StudyOpening => ({ kind, x1, x2, y });

const lock: Box[] = [[0,0,20,31],[20,4.6,26,39.6],[26,-.9,51.4,36.1],[51.4,2.15,63.6,38.15]];
const con: Box[] = [[0,0,17,39],[17,3.08,24.85,40],[24.85,-1.15,44.85,40]];
const hard: Box[] = [[0,0,31,38]];
const dog: Box[] = [[0,0,16.8,38],[16.8,1.7,30.2,37.7],[30.2,-.08,48.8,37.9]];

export const PORTFOLIO_FLOOR_PLANS: Partial<Record<string, PortfolioFloorPlan>> = {
  br01: {
    revision: 1,
    note: 'The entry lands in the rebuilt oak opening. The narrow connector links the west wing to the central rooms. The chimney wing stays single-story. Garage location is not established by the exterior model.',
    floors: [{
      label: 'Main level', shell: [...lock,[63.6,4.1,76.2,28.1]],
      porch: [[42.43,-4.55,49.7,-.9],[42.75,-5.93,48.9,-4.55]],
      openings: [o('entry',42.43,46.1,-.9),o('window',27.61,39.34,-.9),o('window',5.86,15.94,0),o('window',53.21,61.92,2.15)],
      rooms: [
        r('Living',[0,0,20,17]),r('Dining',[0,17,20,31]),r('Coats',[20,4.6,26,10],'service'),
        r('West gallery',[20,10,26,25],'circulation'),r('Pantry',[20,25,26,33],'service'),r('Utility',[20,33,26,39.6],'service'),
        r('Great room',[26,-.9,40,15]),r('Library',[26,15,40,25]),r('Kitchen',[26,25,51.4,36.1]),
        r('Foyer',[40,-.9,51.4,12],'circulation'),r('Stair',[40,12,46,25],'stair'),r('Cross hall',[46,12,51.4,25],'circulation'),
        r('East gallery',[51.4,2.15,63.6,16],'circulation'),r('Study',[51.4,16,63.6,28.1]),r('Flex',[51.4,28.1,63.6,38.15]),
        r('Guest room',[63.6,4.1,76.2,20],'sleep'),r('Guest bath',[63.6,20,71.6,28.1],'service'),r('Closet',[71.6,20,76.2,28.1],'service'),
      ],
      links: [['Living','Dining'],['Living','West gallery'],['Dining','West gallery'],['West gallery','Coats'],['West gallery','Great room'],
        ['Great room','Foyer'],['Great room','Library'],['Library','Kitchen'],['Kitchen','Pantry'],['Pantry','Utility'],['Foyer','Cross hall'],
        ['Cross hall','Stair'],['Cross hall','Kitchen'],['Foyer','East gallery'],['East gallery','Guest room'],['East gallery','Study'],
        ['Study','Flex'],['Guest room','Guest bath'],['Guest room','Closet']],
    },{
      label: 'Upper level', shell: lock,
      openings: [o('window',27.61,40,-.9),o('window',44.66,47.26,-.9),o('window',7.04,13.04,0),o('window',53.21,61.92,2.15)],
      rooms: [
        r('Bedroom 2',[0,0,20,16],'sleep'),r('Bedroom 3',[0,20,20,31],'sleep'),r('West hall',[0,16,20,20],'circulation'),
        r('Bridge',[20,4.6,26,25],'circulation'),r('Shared bath',[20,25,26,33],'service'),r('Storage',[20,33,26,39.6],'service'),
        r('Bedroom 4',[26,-.9,40,15],'sleep'),r('West landing',[26,15,40,25],'circulation'),r('Laundry',[26,25,34,36.1],'service'),
        r('Bath 2',[34,25,40,36.1],'service'),r('Upper lounge',[40,-.9,51.4,12]),r('Stair',[40,12,46,25],'stair'),
        r('Cross hall',[46,12,51.4,25],'circulation'),r('Rear landing',[40,25,51.4,36.1],'circulation'),
        r('Primary suite',[51.4,2.15,63.6,21],'sleep'),r('Dressing',[51.4,21,63.6,28],'service'),r('Primary bath',[51.4,28,63.6,38.15],'service'),
      ],
      links: [['West hall','Bedroom 2'],['West hall','Bedroom 3'],['West hall','Bridge'],['Bridge','West landing'],['Bridge','Shared bath'],
        ['Shared bath','Storage'],['West landing','Bedroom 4'],['West landing','Stair'],['West landing','Laundry'],['West landing','Bath 2'],
        ['Stair','Cross hall'],['Cross hall','Rear landing'],['Cross hall','Upper lounge'],['Cross hall','Primary suite'],
        ['Primary suite','Dressing'],['Dressing','Primary bath']],
    }],
  },
  fr01: {
    revision: 1,
    note: 'The gallery and stairs are modeled. The proposed entry uses the existing tall glazing bay behind the portico. That opening still needs to become a door in the exterior model. No integrated garage is shown.',
    floors: [{
      label: 'Main level', shell: con,
      porch: [[24.5,-9.7,52.3,-1.15],[44.85,-1.15,52.3,7.6],[26.1,-11.8,33.45,-9.7]],
      openings: [o('proposed',30,33,-1.15),o('window',35.46,41.84,-1.15),o('window',6.16,12.14,0)],
      rooms: [
        r('Living',[0,0,17,18]),r('Dining',[0,18,17,28]),r('Kitchen',[0,28,17,39]),
        r('Gallery hall',[17,3.08,24.85,25],'circulation'),r('Pantry',[17,25,24.85,32],'service'),r('Utility',[17,32,24.85,40],'service'),
        r('Foyer',[24.85,-1.15,34,12],'circulation'),r('Study',[34,-1.15,44.85,12]),r('Stair',[24.85,12,30.5,25],'stair'),
        r('Center hall',[30.5,12,36,25],'circulation'),r('Powder',[36,12,44.85,19],'service'),r('Coats',[36,19,44.85,25],'service'),
        r('Family room',[24.85,25,44.85,40]),
      ],
      links: [['Foyer','Study'],['Foyer','Gallery hall'],['Foyer','Center hall'],['Center hall','Stair'],['Center hall','Powder'],
        ['Center hall','Coats'],['Center hall','Family room'],['Gallery hall','Living'],['Gallery hall','Dining'],['Dining','Kitchen'],
        ['Gallery hall','Pantry'],['Pantry','Kitchen'],['Kitchen','Utility'],['Pantry','Family room'],['Utility','Family room']],
    },{
      label: 'Upper level', shell: con,
      openings: [o('window',6.87,13.33,0),o('window',33.36,38.94,-1.15),o('window',21.75,24.85,3.08)],
      rooms: [
        r('Bedroom 2',[0,0,17,14],'sleep'),r('West hall',[0,14,17,19],'circulation'),r('Bedroom 3',[0,19,17,33],'sleep'),
        r('Closets',[0,33,17,39],'service'),r('Gallery landing',[17,3.08,24.85,25],'circulation'),r('Shared bath',[17,25,24.85,32],'service'),
        r('Laundry',[17,32,24.85,40],'service'),r('Bedroom 4',[24.85,-1.15,44.85,12],'sleep'),r('Stair',[24.85,12,30.5,25],'stair'),
        r('Center landing',[30.5,12,36,25],'circulation'),r('Bath 2',[36,12,44.85,19],'service'),r('Linen',[36,19,44.85,25],'service'),
        r('Rear hall',[24.85,25,35,40],'circulation'),r('Bedroom 5',[35,25,44.85,40],'sleep'),
      ],
      links: [['West hall','Bedroom 2'],['West hall','Bedroom 3'],['Bedroom 3','Closets'],['West hall','Gallery landing'],
        ['Gallery landing','Bedroom 4'],['Gallery landing','Stair'],['Stair','Center landing'],['Center landing','Bedroom 4'],
        ['Center landing','Bath 2'],['Center landing','Linen'],['Center landing','Rear hall'],['Rear hall','Shared bath'],
        ['Rear hall','Laundry'],['Rear hall','Bedroom 5']],
    }],
  },
  fr02: {
    revision: 2,
    note: 'Original main-floor primary layout with three upstairs bedrooms, drawn within the placed house shell. The detached three-car garage and its driveway appear in the access diagram. The new rear windows and mud-hall door follow this layout. Side openings and internal construction are still schematic.',
    floors: [{
      label: 'Main level', shell: hard,
      porch: [[-.46,-7.35,31.54,0],[2.94,-11.49,10.82,-7.35],[22.3,38,25.7,42.2]],
      openings: [o('entry',3.65,7.6,0),o('window',15.06,20.09,0),o('window',22.74,26.76,0),o('window',4.75,10.75,38),{...o('entry',22.4,25.6,38),rear:true}],
      rooms: [
        r('Foyer',[0,0,10,13],'circulation'),r('Living room',[10,0,31,13]),
        r('Stair',[0,13,6.5,25],'stair'),r('Center hall',[6.5,13,11,25],'circulation'),
        r('Kitchen and dining',[11,13,31,25]),r('Primary bedroom',[0,25,16,38],'sleep'),
        r('Primary bath',[16,25,22,32],'service'),r('Dressing',[16,32,22,38],'service'),
        r('Rear hall',[22,25,26,38],'circulation'),r('Utility and WC',[26,25,31,38],'service'),
      ],
      links: [['Foyer','Living room'],['Foyer','Center hall'],['Center hall','Stair'],['Center hall','Kitchen and dining'],
        ['Living room','Kitchen and dining'],['Center hall','Primary bedroom'],['Primary bedroom','Primary bath'],
        ['Primary bedroom','Dressing'],['Kitchen and dining','Rear hall'],['Rear hall','Utility and WC']],
    },{
      label: 'Upper level', shell: hard,
      openings: [o('window',4.74,9.54,0),o('window',16.66,23.78,0),o('window',6,12,38),o('window',20.3,26.3,38)],
      rooms: [
        r('Bedroom 2',[0,0,14,13],'sleep'),r('Bedroom 3',[14,0,31,13],'sleep'),
        r('Stair',[0,13,6.5,25],'stair'),r('Upper hall',[6.5,13,31,18],'circulation'),
        r('Shared bath',[6.5,18,11,25],'service'),r('Landing',[11,18,31,25],'circulation'),
        r('Bedroom 4',[0,25,17,38],'sleep'),r('Flex room',[17,25,31,38]),
      ],
      links: [['Upper hall','Bedroom 2'],['Upper hall','Bedroom 3'],['Upper hall','Stair'],['Upper hall','Shared bath'],
        ['Upper hall','Landing'],['Bedroom 4','Landing'],['Landing','Flex room']],
    }],
  },
  mj01: {
    revision: 1,
    note: 'Both front garage openings line up with real bays in plan. A separate mudroom connects the garage to the house. The central portico lands at the foyer and stays independent of the driveway.',
    floors: [{
      label: 'Main level', shell: dog,
      porch: [[17.45,-5.4,26.65,1.7],[19.08,-6.78,25,-5.4]],
      openings: [o('entry',18.84,25.34,1.7),o('garage',30.7,38.72,-.08),o('garage',40.22,48.28,-.08),o('window',3.19,12.54,0)],
      rooms: [
        r('Living',[0,0,16.8,16]),r('Dining',[0,16,16.8,25]),r('Kitchen',[0,25,16.8,38]),
        r('Foyer',[16.8,1.7,30.2,12],'circulation'),r('Stair',[16.8,12,23.3,24.5],'stair'),r('Center hall',[23.3,12,30.2,24.5],'circulation'),
        r('Powder',[16.8,24.5,23.3,30],'service'),r('Rear hall',[23.3,24.5,30.2,37.7],'circulation'),r('Pantry',[16.8,30,23.3,37.7],'service'),
        r('Two-bay garage',[30.2,-.08,48.8,22],'garage'),r('Mudroom',[30.2,22,38.2,29],'service'),
        r('Storage',[38.2,22,48.8,29],'service'),r('Family room',[30.2,29,48.8,37.9]),
      ],
      links: [['Foyer','Living'],['Foyer','Center hall'],['Center hall','Stair'],['Center hall','Rear hall'],['Rear hall','Mudroom'],
        ['Mudroom','Two-bay garage'],['Mudroom','Storage'],['Mudroom','Family room'],['Family room','Rear hall'],
        ['Living','Dining'],['Dining','Kitchen'],['Kitchen','Pantry'],['Pantry','Rear hall'],['Rear hall','Powder']],
    },{
      label: 'Upper level', shell: dog,
      openings: [o('window',5.29,10.79,0),o('window',20.66,27.8,1.7),o('window',35.12,43.37,-.08)],
      rooms: [
        r('Bedroom 2',[0,0,16.8,14],'sleep'),r('West hall',[0,14,16.8,20],'circulation'),r('Bedroom 3',[0,20,16.8,33],'sleep'),
        r('Closets',[0,33,16.8,38],'service'),r('Reading loft',[16.8,1.7,30.2,12]),r('Stair',[16.8,12,23.3,24.5],'stair'),
        r('Center landing',[23.3,12,30.2,24.5],'circulation'),r('Shared bath',[16.8,24.5,23.3,32],'service'),
        r('Rear hall',[23.3,24.5,30.2,37.7],'circulation'),r('Laundry',[16.8,32,23.3,37.7],'service'),
        r('Primary suite',[30.2,-.08,48.8,19],'sleep'),r('Dressing',[30.2,19,38.2,27],'service'),r('Primary bath',[38.2,19,48.8,27],'service'),
        r('Flex room',[30.2,27,48.8,37.9]),
      ],
      links: [['West hall','Bedroom 2'],['West hall','Bedroom 3'],['Bedroom 3','Closets'],['West hall','Stair'],['Stair','Center landing'],
        ['Center landing','Reading loft'],['Center landing','Primary suite'],['Primary suite','Dressing'],['Primary suite','Primary bath'],
        ['Center landing','Rear hall'],['Rear hall','Shared bath'],['Rear hall','Laundry'],['Rear hall','Flex room']],
    }],
  },
};
