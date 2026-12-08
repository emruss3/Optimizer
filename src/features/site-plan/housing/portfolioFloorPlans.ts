import { DOGWOOD_COORDINATED_PLAN, DOGWOOD_COORDINATED_PLAN_V7 } from './dogwoodCoordinatedFloorPlan';
import { ESTATE_PORTFOLIO_FLOOR_PLANS } from './estatePortfolioFloorPlans';
import { WARWICK_FLOOR_PLAN } from './warwickPortfolioFloorPlan';
import { WARWICK_COORDINATED_PLAN, WARWICK_ROOF_COORDINATED_PLAN } from './warwickCoordinatedFloorPlan';
import { BELMONT_COORDINATED_PLAN, BELMONT_FLOOR_PLAN, BELMONT_THREE_STORY_PLAN } from './portfolioBelmontFloorPlan';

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
  /** With axis y, x1/x2 are depth coordinates and y is the fixed side-wall x. */
  axis?: 'y';
  motion?: 'slide';
};
export type StudyFloor = {
  label: string;
  shell: readonly Box[];
  rooms: readonly StudyRoom[];
  links: readonly Link[];
  /** These connected activity zones share the full opening, with no drawn partition. */
  openConnections?: readonly Link[];
  openings: readonly StudyOpening[];
  porch?: readonly Box[];
  /** Enclosed non-garage service area that is not part of the conditioned plan. */
  unconditioned?: readonly Box[];
  stairLayout?: 'return';
  courts?: readonly Box[];
  accessory?: readonly { label: string; box: Box; openings: readonly StudyOpening[] }[];
};
export type PortfolioFloorPlan = {
  note: string;
  revision: number;
  floors: readonly [StudyFloor, StudyFloor, ...StudyFloor[]];
};
const r = (name: string, box: Box, kind: Kind = 'day'): StudyRoom => [name, box, kind];
const o = (kind: StudyOpening['kind'], x1: number, x2: number, y: number): StudyOpening => ({ kind, x1, x2, y });

const sideWindow = (y1: number, y2: number, x: number): StudyOpening => ({ ...o('window', y1, y2, x), axis: 'y' });

const lock: Box[] = [[0,0,20,31],[20,4.6,26,39.6],[26,-.9,51.4,36.1],[51.4,2.15,63.6,38.15]];
const con: Box[] = [[0,0,17,39],[17,3,25,41],[25,-1.15,46,41]];
const hard: Box[] = [[0,0,31,38]];
const dogMain: Box[] = [[0,-.80,16.8,43.7],[16.8,1.955,30.2,43.355],[30.2,-.08,52.4,43.608]];
const dogUpper: Box[] = [[0,-2.80,16.8,43.7],[16.8,2.55,30.2,43.355],[30.2,-.08,52.4,43.608]];

const DOGWOOD_LEGACY_PLAN: PortfolioFloorPlan = {
    revision: 6,
    note: 'Original Landon-inspired option with a front study, rear main-level primary, great room and morning dining, plus three bedrooms, two baths and a loft upstairs. The modeled garage doors, recessed entry and exterior wall openings are retained. Landon options shown on the source sheet are not combined.',
    floors: [{
      label: 'Main level', shell: dogMain,
      porch: [[.22,-4.2,16.8,-.80],[18.45,-5.4,26.39,1.955],[19.65,-6.78,25.03,-5.4],[19.6,43.355,27.4,46.8]],
      openings: [
        o('entry',20.22,24.6,1.955),o('garage',31.08,40.088,-.08),o('garage',42.446,51.499,-.08),o('window',4.6,12.3,-.80),
        o('window',4.3,11.3,43.7),{...o('entry',20.3,26.7,43.355),rear:true},o('window',36.3,46.3,43.608),
        sideWindow(5.2,9.3,0),sideWindow(16.8,19.2,0),sideWindow(32.2,37.5,0),sideWindow(31.1,36.5,52.4),
      ],
      openConnections: [['Kitchen','Morning dining'],['Kitchen','Great room'],['Morning dining','Great room']],
      rooms: [
        r('Study',[0,-.80,12.6,13]),r('Entry gallery',[12.6,-.80,16.8,13],'circulation'),r('Primary bath',[0,13,12.4,21],'service'),r('Dressing',[0,21,12.4,28],'service'),
        r('Primary hall',[12.4,13,16.8,28],'circulation'),r('Primary bedroom',[0,28,16.8,43.7],'sleep'),
        r('Foyer',[16.8,1.955,30.2,12],'circulation'),r('Stair',[16.8,12,23.3,24.5],'stair'),r('Center hall',[23.3,12,30.2,24.5],'circulation'),
        r('Kitchen',[16.8,24.5,30.2,34]),r('Morning dining',[16.8,34,30.2,43.355]),
        r('Two-bay garage',[30.2,-.08,52.4,22],'garage'),r('Mudroom',[30.2,22,39,28],'service'),
        r('Laundry',[39,22,46.5,28],'service'),r('Powder',[46.5,22,52.4,28],'service'),r('Great room',[30.2,28,52.4,43.608]),
      ],
      links: [['Foyer','Entry gallery'],['Entry gallery','Study'],['Foyer','Center hall'],['Entry gallery','Primary hall'],['Primary hall','Primary bedroom'],
        ['Primary bedroom','Dressing'],['Dressing','Primary bath'],['Center hall','Stair'],['Center hall','Kitchen'],
        ['Kitchen','Morning dining'],['Kitchen','Great room'],['Morning dining','Great room'],['Great room','Mudroom'],['Mudroom','Two-bay garage'],
        ['Mudroom','Laundry'],['Great room','Powder']],
    },{
      label: 'Upper level', shell: dogUpper,
      openings: [
        o('window',6.47,10.72,-2.80),o('window',20.3,27.87,2.55),o('window',36.5,45.8,-.08),
        o('window',4.6,11.6,43.7),o('window',20.3,26.7,43.355),o('window',37,45.2,43.608),
        sideWindow(5.2,9.3,0),sideWindow(30.3,34.9,0),sideWindow(5.6,10.65,52.4),sideWindow(30.4,35.5,52.4),
      ],
      rooms: [
        r('Bedroom 2',[0,-2.80,16.8,14],'sleep'),r('West hall',[0,14,16.8,20],'circulation'),
        r('Bath 3',[0,20,10,25],'service'),r('West landing',[10,20,16.8,25],'circulation'),r('Bedroom 3',[0,25,16.8,43.7],'sleep'),
        r('Reading nook',[16.8,2.55,30.2,12]),r('Stair',[16.8,12,23.3,24.5],'stair'),r('Center landing',[23.3,12,30.2,24.5],'circulation'),
        r('Upper loft',[16.8,24.5,30.2,43.355]),r('Bedroom 4',[30.2,-.08,52.4,18],'sleep'),r('Shared bath',[30.2,18,39,25],'service'),
        r('Closet',[39,18,45,25],'service'),r('Laundry',[45,18,52.4,25],'service'),r('Bonus room',[30.2,25,52.4,43.608]),
      ],
      links: [['West hall','Bedroom 2'],['West hall','Stair'],['West hall','Bath 3'],['West hall','West landing'],['West landing','Bedroom 3'],
        ['Stair','Center landing'],['Center landing','Reading nook'],['Center landing','Bedroom 4'],['Center landing','Shared bath'],
        ['Center landing','Upper loft'],['Upper loft','Bonus room'],['Bonus room','Laundry'],['Bedroom 4','Closet']],
    }],
  };

const SHARED_PORTFOLIO_FLOOR_PLANS: Partial<Record<string, PortfolioFloorPlan>> = {
  gh02: BELMONT_THREE_STORY_PLAN,
  ...ESTATE_PORTFOLIO_FLOOR_PLANS,
  br01: {
    revision: 5,
    note: 'Original photo-informed layout. No exact Witherspoon drawing is available. The doors and rear window groups match the house mesh, including the bedroom, flex room and privacy glazing. The chimney wing stays single-story. The detached two-car side-load garage and its court are shown in the access diagram.',
    floors: [{
      label: 'Main level', shell: [...lock,[63.6,4.1,76.2,28.1]],
      accessory: [{label:'Detached two-car garage',box:[52,44,78,70],openings:[{...o('garage',49,65,78),axis:'y'}]}],
      courts: [[78,44,104,70]],
      porch: [[42.43,-4.55,49.7,-.9],[42.75,-5.93,48.9,-4.55],[42.09,36.1,46.71,38.35]],
      openings: [o('entry',42.43,46.1,-.9),o('window',27.61,39.34,-.9),o('window',5.86,15.94,0),o('window',53.21,61.92,2.15),o('window',65.86,70.34,4.1),
        o('window',5.4,14.6,31),o('window',30,38.2,36.1),{...o('entry',42.6,46.2,36.1),rear:true},o('window',53.4,61.6,38.15)],
      openConnections: [['Great room','Family dining'],['Family dining','Kitchen']],
      rooms: [
        r('Living',[0,0,20,17]),r('Dining',[0,17,20,31]),r('Coats',[20,4.6,26,10],'service'),
        r('West gallery',[20,10,26,25],'circulation'),r('Pantry',[20,25,26,33],'service'),r('Utility',[20,33,26,39.6],'service'),
        r('Great room',[26,-.9,40.4,15]),r('Family dining',[26,15,40.4,25]),r('Kitchen',[26,25,51.4,36.1]),
        r('Foyer',[40.4,-.9,51.4,12],'circulation'),r('Stair',[40.4,12,46,25],'stair'),r('Cross hall',[46,12,51.4,25],'circulation'),
        r('East gallery',[51.4,2.15,63.6,16],'circulation'),r('Study',[55.9,16,63.6,28.1]),
        r('Quiet hall',[51.4,16,55.9,28.1],'circulation'),r('Flex',[51.4,28.1,63.6,38.15]),
        r('Guest room',[63.6,4.1,76.2,20],'sleep'),r('Guest bath',[63.6,20,71.6,28.1],'service'),r('Closet',[71.6,20,76.2,28.1],'service'),
      ],
      links: [['Living','Dining'],['Living','West gallery'],['Dining','West gallery'],['West gallery','Coats'],['West gallery','Great room'],
        ['Great room','Foyer'],['Great room','Family dining'],['Family dining','Kitchen'],['Kitchen','Pantry'],['Pantry','Utility'],['Foyer','Cross hall'],
        ['Cross hall','Stair'],['Cross hall','Kitchen'],['Foyer','East gallery'],['East gallery','Guest room'],['East gallery','Quiet hall'],
        ['Quiet hall','Study'],['Quiet hall','Flex'],['Guest room','Guest bath'],['Guest room','Closet']],
    },{
      label: 'Upper level', shell: lock,
      openings: [o('window',27.61,40.34,-.9),o('window',44.66,47.26,-.9),o('window',7.06,13.04,0),o('window',53.21,61.92,2.15),
        o('window',5.4,14.6,31),o('window',43,48.8,36.1),o('window',54.4,60.6,38.15)],
      rooms: [
        r('Bedroom 2',[0,0,20,16],'sleep'),r('Bedroom 3',[0,20,20,31],'sleep'),r('West hall',[0,16,20,20],'circulation'),
        r('Bridge',[20,4.6,26,25],'circulation'),r('Shared bath',[20,25,26,33],'service'),r('Storage',[20,33,26,39.6],'service'),
        r('Bedroom 4',[26,-.9,40.4,15],'sleep'),r('West landing',[26,15,40.4,25],'circulation'),r('Laundry',[26,25,34,36.1],'service'),
        r('Bath 2',[34,25,40.4,36.1],'service'),r('Upper lounge',[40.4,-.9,51.4,12]),r('Stair',[40.4,12,46,25],'stair'),
        r('Cross hall',[46,12,51.4,25],'circulation'),r('Rear landing',[40.4,25,51.4,36.1],'circulation'),
        r('Primary suite',[51.4,2.15,63.6,21],'sleep'),r('Dressing',[51.4,21,63.6,28],'service'),r('Primary bath',[51.4,28,63.6,38.15],'service'),
      ],
      links: [['West hall','Bedroom 2'],['West hall','Bedroom 3'],['West hall','Bridge'],['Bridge','West landing'],['Bridge','Shared bath'],
        ['Shared bath','Storage'],['West landing','Bedroom 4'],['West landing','Stair'],['West landing','Laundry'],['West landing','Bath 2'],
        ['Stair','Cross hall'],['Cross hall','Rear landing'],['Cross hall','Upper lounge'],['Cross hall','Primary suite'],
        ['Primary suite','Dressing'],['Dressing','Primary bath']],
    }],
  },
  fr01: {
    revision: 5,
    note: 'Original Sara Ann–informed first floor with two main-level suites, a front formal dining room, and a family kitchen opening toward the rear. The oak entry, mudroom door and 3-car alley garage follow this model. The upper floor is an original adaptation because the exact second-floor sheet was not recovered.',
    floors: [{
      label: 'Main level', shell: con,
      accessory: [{label:'Detached three-car garage',box:[12,45,46,69],openings:[
        o('garage',15,31,69),o('garage',33.5,42.5,69),
      ]}],
      porch: [[24.5,-9.7,52.3,-1.15],[46,-1.15,52.3,7.6],[26.1,-11.8,33.45,-9.7],[19.53,41,24.02,44]],
      openings: [o('entry',29.65,33.45,-1.15),o('window',35.46,41.84,-1.15),o('window',6.16,12.14,0),
        o('window',4.5,12.5,39),{...o('entry',20,23.55,41),rear:true},o('window',32,41,41)],
      openConnections: [['Kitchen','Family and dining']],
      rooms: [
        r('Guest suite',[5.5,0,17,13.5],'sleep'),r('Guest bath',[0,0,5.5,8.5],'service'),r('Guest closet',[0,8.5,5.5,13.5],'service'),
        r('Primary bath',[0,13.5,8,23],'service'),r('Primary dressing',[8,13.5,17,23],'service'),
        r('Primary bedroom',[0,23,17,39],'sleep'),r('Gallery hall',[17,3,25,33],'circulation'),r('Mudroom',[17,33,25,41],'service'),
        r('Foyer',[25,-1.15,35,11],'circulation'),r('Formal dining',[35,-1.15,46,11]),r('Stair',[25,11,31,24],'stair'),
        r('Center hall',[31,11,37,24],'circulation'),r('Butler’s pantry',[37,11,46,24],'service'),r('Kitchen',[25,24,46,32]),r('Family and dining',[25,32,46,41]),
      ],
      links: [['Foyer','Formal dining'],['Foyer','Gallery hall'],['Foyer','Center hall'],['Center hall','Stair'],
        ['Center hall','Butler’s pantry'],['Center hall','Kitchen'],['Formal dining','Butler’s pantry'],['Gallery hall','Guest suite'],
        ['Guest suite','Guest bath'],['Guest suite','Guest closet'],['Gallery hall','Primary bedroom'],
        ['Primary bedroom','Primary dressing'],['Primary dressing','Primary bath'],['Gallery hall','Mudroom'],['Mudroom','Family and dining'],['Kitchen','Family and dining']],
    },{
      label: 'Upper level', shell: con,
      openings: [o('window',6.86,13.34,0),o('window',26.90,29.20,-1.15),o('window',33.36,38.94,-1.15),o('window',21.75,24.85,3),o('window',5,12,39),o('window',32,40,41)],
      rooms: [
        r('Bedroom 3',[0,0,17,14],'sleep'),r('West hall',[0,14,17,19],'circulation'),r('Bath 3',[0,19,7,25],'service'),
        r('Linen closet',[7,19,12.5,25],'service'),r('Loft hall',[12.5,19,17,25],'circulation'),r('Bonus room',[0,25,17,39]),
        r('Gallery landing',[17,3,25,24],'circulation'),r('Laundry',[17,24,25,33],'service'),r('Storage',[17,33,25,41],'service'),
        r('Upper study',[25,-1.15,31.5,11]),r('Bedroom 5',[31.5,-1.15,46,11],'sleep'),r('Stair',[25,11,31,24],'stair'),r('Center landing',[31,11,37,24],'circulation'),
        r('Bath 4',[37,11,46,24],'service'),r('Dressing',[25,24,30,41],'service'),r('Bedroom 4',[30,24,46,41],'sleep'),
      ],
      links: [['West hall','Bedroom 3'],['West hall','Bath 3'],['West hall','Linen closet'],['West hall','Gallery landing'],['West hall','Loft hall'],['Loft hall','Bonus room'],
        ['Gallery landing','Upper study'],['Gallery landing','Stair'],['Stair','Center landing'],['Center landing','Bedroom 5'],
        ['Center landing','Bath 4'],['Center landing','Bedroom 4'],['Bedroom 4','Dressing'],['Gallery landing','Laundry'],
        ['Laundry','Storage']],
    }],
  },
  fr02: {
    revision: 4,
    note: 'Original design informed by the two Hazel listing sheets. The street-side kitchen and dining lead to the family room and rear primary suite. A second suite and two more bedrooms sit above. This model keeps its separate three-car garage, unlike the listing.',
    floors: [{
      label: 'Main level', shell: hard,
      accessory: [{label:'Detached three-car garage',box:[0,48,31.5,72],openings:[
        o('garage',1.5,17.5,72),o('garage',19.5,28,72),
      ]}],
      porch: [[-.46,-7.35,31.54,0],[2.94,-11.49,10.82,-7.35],[22.3,38,25.7,42.2]],
      openings: [o('entry',3.65,7.6,0),o('window',15.06,20.09,0),o('window',22.74,26.76,0),o('window',4.75,10.75,38),{...o('entry',22.4,25.6,38),rear:true}],
      openConnections: [['Kitchen and dining','Family room']],
      rooms: [
        r('Foyer',[0,0,10,9],'circulation'),r('Pantry',[0,9,6.5,13],'service'),
        r('Entry hall',[6.5,9,10,13],'circulation'),r('Kitchen and dining',[10,0,31,13]),
        r('Stair',[0,13,6.5,25],'stair'),r('Center hall',[6.5,13,11,25],'circulation'),
        r('Family room',[11,13,31,25]),r('Primary bedroom',[0,25,16,38],'sleep'),
        r('Primary bath',[16,25,22,32],'service'),r('Dressing',[16,32,22,38],'service'),
        r('Rear hall',[22,25,26,38],'circulation'),r('Laundry and WC',[26,25,31,38],'service'),
      ],
      links: [['Foyer','Entry hall'],['Foyer','Kitchen and dining'],
        ['Entry hall','Pantry'],['Entry hall','Center hall'],['Center hall','Stair'],['Center hall','Family room'],
        ['Kitchen and dining','Family room'],['Center hall','Primary bedroom'],['Primary bedroom','Primary bath'],
        ['Primary bedroom','Dressing'],['Family room','Rear hall'],['Rear hall','Laundry and WC']],
    },{
      label: 'Upper level', shell: hard,
      openings: [o('window',4.74,9.54,0),o('window',16.66,23.78,0),o('window',6,12,38),o('window',20.3,26.3,38)],
      rooms: [
        r('Upper family room',[0,0,14,13]),r('Upper primary',[14,0,31,13],'sleep'),
        r('Stair',[0,13,6.5,25],'stair'),r('Upper hall',[6.5,13,18,25],'circulation'),
        r('Upper primary bath',[18,13,25,20],'service'),r('Dressing',[18,20,25,25],'service'),
        r('Hall bath',[25,13,31,21],'service'),r('Bath landing',[25,21,31,29],'circulation'),r('Rear landing',[6.5,25,25,29],'circulation'),r('Bedroom 3',[0,29,16,38],'sleep'),r('Bedroom 4',[16,29,31,38],'sleep'),
      ],
      links: [['Upper family room','Stair'],['Upper family room','Upper hall'],['Stair','Upper hall'],
        ['Upper hall','Upper primary'],['Upper primary','Upper primary bath'],['Upper primary bath','Dressing'],
        ['Upper hall','Rear landing'],['Rear landing','Bedroom 3'],['Rear landing','Bedroom 4'],['Rear landing','Bath landing'],['Bath landing','Hall bath']],
    }],
  },
  gh01: WARWICK_ROOF_COORDINATED_PLAN,
  mj01: DOGWOOD_COORDINATED_PLAN,
  ga02: {
    revision: 4,
    note: 'Original Edmon-MS–informed plan with a distinct entry, front two-car garage, rear living and kitchen, and four bedrooms upstairs. The primary suite is on the quiet rear side. The upper front projections, modeled apertures and garage threshold remain in their original positions.',
    floors: [{
      label: 'Main level', shell: [[0,0,33.6,41]],
      porch: [[.5,-6.88,10.01,0],[12.8,41,21.9,46.98]],
      openings: [o('entry',3.48,7.46,0),o('garage',12.10,31.3,0),
        o('window',2.75,10.75,41),{...o('entry',14,20.7,41),rear:true,motion:'slide'},o('window',25.1,30.9,41),
        sideWindow(8.8,13.04,33.6),sideWindow(30.12,35.98,33.6),sideWindow(31.75,37.47,0)],
      openConnections: [['Great room','Dining'],['Dining','Kitchen']],
      rooms: [
        r('Foyer',[0,0,11.2,9],'circulation'),r('Entry gallery',[0,9,5.7,27],'circulation'),r('Stair',[5.7,9,11.2,23],'stair'),
        r('Two-car garage',[11.2,0,33.6,22.8],'garage'),r('Drop zone',[11.2,22.8,18.4,27],'service'),
        r('Powder',[18.4,22.8,24.4,27],'service'),r('Pantry',[24.4,22.8,33.6,27],'service'),
        r('Great room',[0,27,13.6,41]),r('Dining',[13.6,27,22.6,41]),r('Kitchen',[22.6,27,33.6,41]),
        r('Cross hall',[5.7,23,11.2,27],'circulation'),
      ],
      links: [['Foyer','Entry gallery'],['Entry gallery','Stair'],['Entry gallery','Cross hall'],['Cross hall','Great room'],
        ['Stair','Cross hall'],['Drop zone','Cross hall'],['Two-car garage','Drop zone'],['Drop zone','Dining'],
        ['Dining','Powder'],['Great room','Dining'],['Dining','Kitchen'],['Kitchen','Pantry']],
    },{
      label: 'Upper level', shell: [[0,0,33.6,41],[11.2,-2.65,19.6,9],[19.6,-1.75,33.6,14]],
      openings: [o('window',3.33,6.86,0),o('window',12.55,16.48,-2.65),o('window',25.3,28.94,-1.75),
        o('window',3.8,9.3,41),o('window',24.2,30.15,41),
        sideWindow(5.1,10.4,33.6),sideWindow(16.45,19.34,33.6),sideWindow(33.18,37.81,33.6),
        sideWindow(3.48,6.68,0),sideWindow(31.8,36.5,0)],
      rooms: [
        r('Bedroom 2',[0,0,11.2,9],'sleep'),r('Reading loft',[11.2,-2.65,19.6,9]),r('Bedroom 4',[19.6,-1.75,33.6,14],'sleep'),
        r('Window bay',[0,9,5.7,13]),r('West landing',[0,13,5.7,23],'circulation'),r('Stair',[5.7,9,11.2,23],'stair'),
        r('Upper hall',[11.2,9,19.6,23],'circulation'),
        r('Bath hall',[19.6,14,25,22],'circulation'),r('Shared bath',[25,14,33.6,22],'service'),
        r('Laundry',[19.6,22,25,27],'service'),r('Primary bath',[25,22,33.6,27],'service'),
        r('Bedroom 3',[0,27,13.7,41],'sleep'),r('Primary bedroom',[13.7,30.5,33.6,41],'sleep'),
        r('Cross landing',[0,23,19.6,27],'circulation'),r('Rear landing',[13.7,27,25,30.5],'circulation'),r('Primary dressing',[25,27,33.6,30.5],'service'),
      ],
      links: [['Bedroom 2','Window bay'],['Window bay','West landing'],['West landing','Stair'],['Stair','Upper hall'],['Upper hall','Reading loft'],
        ['Upper hall','Bedroom 4'],['Upper hall','Bath hall'],['Bath hall','Shared bath'],
        ['Primary bedroom','Primary dressing'],['Primary dressing','Primary bath'],['Upper hall','Cross landing'],['West landing','Cross landing'],
        ['Cross landing','Bedroom 3'],['Cross landing','Rear landing'],['Rear landing','Primary bedroom'],['Rear landing','Laundry']],
    }],
  },
  mj02: {
    revision: 4,
    note: 'Original layout informed by the exact Lot 33 listing sheets. A street study and quiet rear primary suite frame the main stair and owner’s entry. The upper level retains three bedrooms and a game room. The placed garage, entry, patio and facade openings are fixed.',
    floors: [{
      label: 'Main level',
      shell: [[0,-4.2,24.5,17.8],[2,17.8,24.5,42],[24.5,.08,32.7,36.3],[24.5,36.3,30,42],[32.7,-.97,49.05,38.03]],
      porch: [[24.49,-4.88,32.81,.08],[12.9,42,22.1,47.99]],
      openings: [o('garage',2.68,21.53,-4.2),o('entry',26.38,30.55,.08),o('window',37.72,44.83,-.97),
        o('window',5.4,11.5,42),{...o('entry',14.2,21,42),rear:true,motion:'slide'},o('window',36.5,45.3,38.03),
        sideWindow(5.50,9.50,49.05),sideWindow(26.05,31.44,49.05),sideWindow(20.30,24.10,2),sideWindow(30.18,34.33,2)],
      openConnections: [['Kitchen','Great room'],['Great room','Dining gallery'],['Dining gallery','Dining']],
      rooms: [
        r('Two-car garage',[0,-4.2,24.5,17.8],'garage'),r('Foyer',[24.5,.08,32.7,9.25],'circulation'),
        r('Mudroom',[24.5,9.25,28.25,17.8],'service'),r('Stair',[28.25,9.25,32.7,23.25],'stair'),
        r('Owner’s hall',[24.5,17.8,28.25,27],'circulation'),r('Center hall',[28.25,23.25,32.7,27],'circulation'),
        r('Dining gallery',[24.5,27,32.7,36.3]),r('Garden bench',[24.5,36.3,30,42],'day'),
        r('Street study',[32.7,-.97,49.05,13.7]),r('Kitchen',[32.7,13.7,49.05,22.5]),
        r('Great room',[32.7,22.5,49.05,38.03]),
        r('Primary bath',[2,17.8,10.5,27],'service'),r('Dressing',[10.5,17.8,15.5,27],'service'),
        r('Primary vestibule',[15.5,22,24.5,27],'circulation'),r('Laundry',[15.5,17.8,20,22],'service'),r('Powder',[20,17.8,24.5,22],'service'),
        r('Rear primary',[2,27,14,42],'sleep'),r('Dining',[14,27,24.5,42]),
      ],
      links: [['Two-car garage','Mudroom'],['Foyer','Mudroom'],['Foyer','Stair'],['Foyer','Street study'],
        ['Street study','Kitchen'],['Kitchen','Great room'],['Mudroom','Owner’s hall'],['Owner’s hall','Primary vestibule'],
        ['Owner’s hall','Stair'],['Owner’s hall','Center hall'],['Stair','Center hall'],['Center hall','Great room'],
        ['Center hall','Dining gallery'],['Great room','Dining gallery'],['Dining gallery','Dining'],['Dining','Garden bench'],
        ['Dining','Primary vestibule'],['Primary vestibule','Dressing'],['Dressing','Rear primary'],['Rear primary','Primary bath'],['Owner’s hall','Powder'],['Primary vestibule','Laundry']],
    },{
      label: 'Upper level',
      shell: [[2,4,30,42],[24.4,4,32.7,36.3],[26.7,2.3,32.7,9.25],[32.7,-.97,49.05,38.03]],
      openings: [o('window',5.07,9.03,4),o('window',19.47,23.43,4),o('window',29.72,32.65,2.3),
        o('window',37.72,44.83,-.97),o('window',5.2,11.7,42),o('window',19.5,25.7,42),o('window',36.9,45,38.03),
        sideWindow(6.95,11.40,49.05),sideWindow(25.5,31.18,49.05),sideWindow(9.20,13.50,2),sideWindow(31.06,35.72,2)],
      rooms: [
        r('Bedroom 2',[2,4,15.5,18.5],'sleep'),r('Reading nook',[15.5,4,24.4,13.5]),
        r('West hall',[15.5,13.5,24.4,22.5],'circulation'),r('Front landing',[26.7,2.3,32.7,9.25],'circulation'),
        r('Stair',[28.25,9.25,32.7,23.25],'stair'),r('Stair hall',[24.4,9.25,28.25,23.25],'circulation'),
        r('Game lounge',[32.7,-.97,49.05,20]),r('Game room',[32.7,20,49.05,38.03]),
        r('Hall bath',[2,18.5,10.5,27],'service'),r('Laundry',[10.5,18.5,15.5,22.5],'service'),
        r('Rear hall',[10.5,22.5,24.4,27],'circulation'),r('Linen',[24.4,23.25,32.7,27],'service'),
        r('Bedroom 3',[2,27,15.5,42],'sleep'),r('Bedroom 4',[15.5,27,30,42],'sleep'),
      ],
      links: [['Bedroom 2','West hall'],['West hall','Reading nook'],['Reading nook','Stair hall'],
        ['Front landing','Stair'],['Front landing','Game lounge'],['Game lounge','Game room'],
        ['West hall','Stair hall'],['West hall','Laundry'],['Rear hall','Hall bath'],
        ['West hall','Rear hall'],['Stair hall','Stair'],
        ['Rear hall','Linen'],['Rear hall','Bedroom 4'],['Rear hall','Bedroom 3']],
    }],
  },
};

const HARPETH_PLAN_V5 = SHARED_PORTFOLIO_FLOOR_PLANS.br02!;
const STATION_CREEK_PLAN_V4 = SHARED_PORTFOLIO_FLOOR_PLANS.ga02!;
const [stationMain, stationUpper] = STATION_CREEK_PLAN_V4.floors;
const alcoveName = (name:string) => name === 'Window bay' ? 'Landing alcove' : name;
const PRIOR_PORTFOLIO_FLOOR_PLANS: Partial<Record<string, PortfolioFloorPlan>> = {
  ...SHARED_PORTFOLIO_FLOOR_PLANS,
  br02: { ...HARPETH_PLAN_V5, revision:6,
    note: 'Original five-bedroom design with the primary and guest suites on the main level and three upstairs bedrooms in the central block. The side wings are single-story. The detached garage and porch are outside the conditioned area.',
  },
  ga02: {
    ...STATION_CREEK_PLAN_V4,
    revision:5,
    floors: [stationMain, {
      ...stationUpper,
      rooms: stationUpper.rooms.map(([name,box,kind]):StudyRoom => [
        alcoveName(name), box, name === 'Window bay' ? 'circulation' : kind,
      ]),
      links: stationUpper.links.map(([a,b]):Link => [alcoveName(a),alcoveName(b)]),
    }],
  } satisfies PortfolioFloorPlan,
};

const REFINEMENT_REVISIONS: Readonly<Record<string, number>> = {br01:6,br02:7,gh01:9,gh02:9,fr01:6,mj02:5,ga01:5};
const PLATE_REVISIONS: Readonly<Record<string, number>> = {br01:7,fr01:7,fr02:5,ga01:6,mj02:6,ga02:6};
function currentPlan(slug: string, prior: PortfolioFloorPlan | undefined): PortfolioFloorPlan | undefined {
  const revision=REFINEMENT_REVISIONS[slug];
  if (!prior || !revision) return prior;
  if (slug==='mj02') {
    const [main,...upper]=prior.floors;
    // Snap the drawn outdoor pad to the adjoining wall datums. The prior
    // diagram overlapped the garage and study by a sliver at either end.
    return {...prior,revision,floors:[{
      ...main,porch:[[24.5,-4.88,32.7,.08],[12.9,42,22.1,47.99]],
    },...upper]};
  }
  return {...prior,revision};
}
const REFINED_PORTFOLIO_FLOOR_PLANS: Partial<Record<string, PortfolioFloorPlan>> = Object.fromEntries(
  Object.entries(PRIOR_PORTFOLIO_FLOOR_PLANS).map(([slug,plan]) => [slug,currentPlan(slug,plan)] as const),
);
export const PORTFOLIO_FLOOR_PLANS: Partial<Record<string, PortfolioFloorPlan>> = Object.fromEntries(
  Object.entries(REFINED_PORTFOLIO_FLOOR_PLANS).map(([slug,plan]) => {
    const revision=PLATE_REVISIONS[slug];
    return [slug,plan && revision ? {...plan,revision} : plan] as const;
  }),
);

export function portfolioPlanForRevision(slug: string, revision: string): PortfolioFloorPlan | undefined {
  if (revision==='5' && slug==='br02') return HARPETH_PLAN_V5;
  if (revision==='4' && slug==='ga02') return STATION_CREEK_PLAN_V4;
  if (revision==='7' && slug==='gh01') return WARWICK_COORDINATED_PLAN;
  if (revision==='6' && slug==='gh01') return WARWICK_FLOOR_PLAN;
  if (revision==='6' && slug==='gh02') return BELMONT_FLOOR_PLAN;
  if (revision==='7' && slug==='gh02') return BELMONT_COORDINATED_PLAN;
  if (revision==='6' && slug==='mj01') return DOGWOOD_LEGACY_PLAN;
  if (revision==='7' && slug==='mj01') return DOGWOOD_COORDINATED_PLAN_V7;
  const plan=PORTFOLIO_FLOOR_PLANS[slug];
  if (plan && String(plan.revision)===revision) return plan;
  const refined=REFINED_PORTFOLIO_FLOOR_PLANS[slug];
  if (refined && String(refined.revision)===revision) return refined;
  const prior=PRIOR_PORTFOLIO_FLOOR_PLANS[slug];
  return prior && String(prior.revision)===revision ? prior : undefined;
}
