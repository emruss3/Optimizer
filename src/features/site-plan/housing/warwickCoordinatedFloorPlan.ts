import type { PortfolioFloorPlan, StudyFloor, StudyRoom } from './portfolioFloorPlans';
import { WARWICK_FLOOR_PLAN } from './warwickPortfolioFloorPlan';

/** The revision 7 footprint and fenestration are authored here and used to build the exact placement model. */
const r=(name: StudyRoom[0], box: StudyRoom[1], kind: StudyRoom[2]='day'):StudyRoom => [name,box,kind];
const [currentMain]=WARWICK_FLOOR_PLAN.floors;

const main: StudyFloor = {
  ...currentMain,
  // Extend the rear of the living wings. Retain the courtyard and both threshold anchors.
  shell:[[0,0,28,54],[28,11.3,54.6,48],[54.6,-16.2,80.6,38]],
  porch:[[21.5,-1.34,26.7,5.58],[19.75,54,27,57.45]],
  openings:[
    ...currentMain.openings.map(o=>o.y===46 && !o.axis ? {...o,y:54} : o),
    {kind:'window',x1:31,x2:38.5,y:48},
    {kind:'window',x1:44,x2:51.4,y:48},
    {kind:'window',x1:18,x2:25,y:80.6,axis:'y'},
    {kind:'window',x1:29.2,x2:35.1,y:80.6,axis:'y'},
    {kind:'window',x1:69.5,x2:76.5,y:38},
  ],
  rooms:[
    ...currentMain.rooms.filter(([name])=>!['Primary bedroom','Garden room','Dining bay','Rear laundry','Powder room'].includes(name)),
    r('Primary bedroom',[0,31,16,54],'sleep'),
    r('Garden room',[16,35,28,54]),
    r('Dining bay',[28,20,42,48]),
    r('Utility',[42,31,48,41],'service'),
    r('Powder room',[48,31,54.6,38],'service'),
    r('Linen',[48,38,54.6,41],'service'),
    r('Rear sitting room',[42,41,54.6,48]),
  ],
  links:[...currentMain.links.filter(link=>!link.some(name=>name==='Rear laundry' || name==='Powder room')), ['Utility','Powder room'],['Rear sitting room','Linen'],['Utility','Rear sitting room'],['Rear sitting room','Dining bay']],
};

const upper: StudyFloor = {
  label:'Upper level',
  // Keep the second-storey connector behind the court. No conditioned area in the right garage roof.
  shell:[[0,0,28,54],[28,16.5,54.6,43.8]],
  rooms:[
    r('Bedroom 3',[0,0,16,15],'sleep'),r('Bath 3',[16,0,23,9],'service'),
    r('Bedroom 3 closet',[23,0,28,9],'service'),r('Suite vestibule',[16,9,28,15],'circulation'),
    r('Bedroom 4',[0,15,16,31],'sleep'),r('Stair',[16,15,23,27],'stair'),
    r('Upper hall',[23,15,28,27],'circulation'),r('Bedroom 4 landing',[16,27,23,31],'circulation'),
    r('Bath 4',[16,31,23,39],'service'),
    r('Rear hall',[23,27,28,43.8],'circulation'),r('Flex lounge',[0,31,16,54]),
    r('Flex gallery',[16,39,23,43.8],'circulation'),r('Upper laundry',[16,43.8,23,54],'service'),
    r('Rear reading nook',[23,43.8,28,54]),
    r('Rec room',[28,16.5,44,29.5]),r('Game room',[44,16.5,54.6,29.5]),
    r('Bedroom 5',[28,29.5,44,43.8],'sleep'),r('Bath 5',[44,29.5,50.4,39.5],'service'),
    r('Bedroom 5 storage',[44,39.5,54.6,43.8],'service'),r('Upper powder',[50.4,29.5,54.6,39.5],'service'),
  ],
  links:[
    ['Upper hall','Stair'],['Upper hall','Suite vestibule'],['Suite vestibule','Bedroom 3'],
    ['Suite vestibule','Bath 3'],['Suite vestibule','Bedroom 3 closet'],
    ['Upper hall','Rear hall'],['Rear hall','Bedroom 4 landing'],['Bedroom 4 landing','Bath 4'],
    ['Bedroom 4 landing','Bedroom 4'],
    ['Rear hall','Rear reading nook'],['Rear hall','Flex gallery'],['Flex gallery','Upper laundry'],['Flex gallery','Flex lounge'],
    ['Upper hall','Rec room'],['Rec room','Game room'],['Rear hall','Bedroom 5'],['Bedroom 5','Bath 5'],
    ['Bedroom 5','Bedroom 5 storage'],['Bedroom 5 storage','Upper powder'],
  ],
  openConnections:[['Rec room','Game room']],
  openings:[
    {kind:'window',x1:7.05,x2:13.1,y:0},
    {kind:'window',x1:4.9,x2:10.6,y:0,axis:'y'},
    {kind:'window',x1:19,x2:26.8,y:0,axis:'y'},
    {kind:'window',x1:39.6,x2:46,y:0,axis:'y'},
    {kind:'window',x1:4.2,x2:11.7,y:54},
    {kind:'window',x1:24,x2:27,y:54},
    {kind:'window',x1:32.3,x2:39.7,y:16.5},
    {kind:'window',x1:46.8,x2:51.9,y:16.5},
    {kind:'window',x1:32.3,x2:39.7,y:43.8},
  ],
};

export const WARWICK_COORDINATED_PLAN: PortfolioFloorPlan = {
  revision:7,
  note:'Original five-bedroom Tudor. The two-storey west wing and upper rear connector follow this plan; the right garage gable is single-storey with an unoccupied roof volume. Vehicle access opens inward to the court. The entry walk is separate. The Warfield listing is a design reference, not an as-built drawing.',
  floors:[main,upper],
};

/** Source-informed roof geometry over the garage bay, not an occupied story.
 * The listing shows an optional expandable room here, but gives no elevations.
 * These are authored roof dimensions in feet, not surveyed source dimensions. */
export const WARWICK_GARAGE_ROOF = {
  box: [54.6,-16.2,80.6,11.3],
  eave: 13.05,
  ridge: 31.55,
  dormer: { span: [58.0,77.1], front: -11.7, back: -3.15, head: 26.7, sill: 21.05 },
  courtLight: { span: [-4.7,-2.4], sill: 17.8, head: 23.05 },
  approach: { court: [28.8,-13.6,54.6,10.46], driveCenter:40, driveWidth:15 },
} as const;

export const WARWICK_ROOF_COORDINATED_PLAN: PortfolioFloorPlan = {
  ...WARWICK_COORDINATED_PLAN,
  revision: 8,
  note: 'Original five-bedroom Tudor. The garage wing has a court-facing cross-gable and a street-facing shed dormer over unfinished roof space. Neither the garage nor its roof space is counted as conditioned floor area. The finished floor plans, inward garage opening and separate entry keep their dimensions.',
};
