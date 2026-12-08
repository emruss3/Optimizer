import type { Box, PortfolioFloorPlan } from './portfolioFloorPlans';

const stairs: Box = [5.3,23.5,12.75,34.25];

/** Independent compact dwelling study traced to the authored model, not the listing. */
export const BELMONT_FLOOR_PLAN = {
  revision: 6,
  note: 'Original two-bedroom terrace home with an entry hall independent of the two-car garage. The main-level guest room and garden-facing gallery, upper primary suite and stair gallery use the retained rear openings. Both clear front glazing panels sit behind the original continuous timber-lined terrace. The closed right side and modeled roof and terrace drainage leave the footprint and openings unchanged. The photo is Unit B. This compact two-level adaptation is not the listed three-level, 4,683 SF home, and no Unit B plans have been verified.',
  floors: [{
    label: 'Entry / guest level',
    shell: [[.52,1.34,28.68,38.34]],
    porch: [[1.04,.17,4.87,3.52]],
    unconditioned: [[12.75,23.5,18.65,27.5]],
    stairLayout: 'return',
    openings: [
      {kind:'entry',x1:1.03,x2:4.88,y:3.52},
      {kind:'garage',x1:5.6,x2:23.6,y:1.34},
      {kind:'window',x1:6.4,x2:12.3,y:38.34},
      {kind:'window',x1:21.1,x2:26.6,y:38.34},
    ],
    rooms: [
      ['Entry foyer',[.52,3.52,5.3,9.4],'circulation'],
      ['Side hall',[.52,9.4,5.3,34.25],'circulation'],
      ['Two-car garage',[5.3,1.34,28.68,23.5],'garage'],
      ['Main stair',stairs,'stair'],
      ['Garage utility',[12.75,23.5,18.65,27.5],'service'],
      ['Guest bath',[12.75,27.5,18.65,34.25],'service'],
      ['Garden gallery',[.52,34.25,18.65,38.34],'circulation'],
      ['Guest bedroom',[18.65,23.5,28.68,38.34],'sleep'],
    ],
    links: [
      ['Entry foyer','Two-car garage'],['Entry foyer','Side hall'],['Side hall','Garden gallery'],
      ['Garden gallery','Main stair'],['Garden gallery','Guest bath'],['Garden gallery','Guest bedroom'],
      ['Two-car garage','Garage utility'],
    ],
  },{
    label: 'Terrace / primary level',
    openConnections: [['Terrace living','Kitchen and dining']],
    shell: [[0,8.48,29.2,38.34]],
    porch: [[1.66,.17,27.54,8.48]],
    stairLayout: 'return',
    openings: [
      {kind:'entry',motion:'slide',x1:6.05,x2:11.95,y:8.48},
      {kind:'entry',motion:'slide',x1:17.08,x2:22.96,y:8.48},
      {kind:'window',x1:4.4,x2:8.5,y:38.34},
      {kind:'window',x1:20.8,x2:26.2,y:38.34},
    ],
    rooms: [
      ['Terrace living',[0,8.48,15,23.5],'day'],
      ['Kitchen and dining',[15,8.48,29.2,23.5],'day'],
      ['Upper hall',[0,23.5,5.3,34.25],'circulation'],
      ['Main stair',stairs,'stair'],
      ['Primary bath',[12.75,23.5,18.65,29.3],'service'],
      ['Dressing',[12.75,29.3,18.65,34.25],'service'],
      ['Stair landing',[0,34.25,12.75,38.34],'circulation'],
      ['Bedroom hall',[12.75,34.25,18.65,38.34],'circulation'],
      ['Primary bedroom',[18.65,23.5,29.2,38.34],'sleep'],
    ],
    links: [
      ['Main stair','Stair landing'],['Stair landing','Upper hall'],['Upper hall','Terrace living'],['Terrace living','Kitchen and dining'],
      ['Stair landing','Bedroom hall'],['Bedroom hall','Primary bedroom'],['Primary bedroom','Primary bath'],
      ['Primary bedroom','Dressing'],
    ],
  }],
} satisfies PortfolioFloorPlan;

/** Same approved two-storey plan; the exterior is rebuilt from its story and aperture schedule. */
export const BELMONT_COORDINATED_PLAN: PortfolioFloorPlan = {
  ...BELMONT_FLOOR_PLAN,
  revision:7,
  note:'Original compact two-storey terrace house with a separated pedestrian entry and two-car front garage. Upper living opens to a full-width terrace through two sliders; the rear windows serve the bedrooms and landings. Unit B is a larger inspiration property and no matching original floor plans are verified.',
};

const v8Stair: Box = [17.5,26,25.5,39];
const terraceDoor = (x1:number,x2:number,y:number) => ({kind:'entry',motion:'slide',x1,x2,y} as const);
const window = (x1:number,x2:number,y:number,axis?:'y') => ({kind:'window',x1,x2,y,...(axis ? {axis} : {})} as const);

/** Original three-level, five-bedroom interpretation of the Belmont Park Terrace reference.
 * Fits a wider lot than the old compact model. The listing's own interior drawings were not available. */
export const BELMONT_THREE_STORY_PLAN = {
  revision:8,
  note:'Original three-story, five-bedroom terrace home. The entry level has independent pedestrian and two-car garage access, a guest suite and garden lounge. The main living level has an open kitchen, living and dining area opening to the timber-lined terrace. The recessed upper level has the primary suite, two bedrooms and a windowed loft. Inspired by Unit B, not a reproduction of its unpublished plan.',
  floors:[{
    label:'01 · Entry and garden',
    shell:[[0,0,37,52]], porch:[[1,0,7,3],[1.6,-2.4,6.45,0],[1,52,16,56]],
    stairLayout:'return',
    openings:[
      {kind:'entry',x1:2.05,x2:5.95,y:3},
      {kind:'garage',x1:16,x2:34,y:0},
      window(15.5,21.5,0,'y'),window(30.4,36.6,0,'y'),
      {...terraceDoor(4.2,12.8,52),rear:true},
      window(27.3,34.9,52),window(39.1,45.7,37,'y'),
    ],
    openConnections:[['Garden lounge','Reading lounge']],
    rooms:[
      ['Foyer',[0,3,13,12],'circulation'],
      ['Study',[0,12,8.5,25],'day'],['Entry hall',[8.5,12,13,25],'circulation'],
      ['Two-car garage',[13,0,37,22],'garage'],
      ['Mudroom',[13,22,26,26],'service'],['Gear and utility',[26,22,37,26],'service'],
      ['Garden hall',[13,26,17.5,39],'circulation'],['Main stair',v8Stair,'stair'],
      ['Reading lounge',[0,25,13,39],'day'],['Garden lounge',[0,39,17.5,52],'day'],
      ['Guest bath',[25.5,26,31.5,33],'service'],['Guest dressing',[31.5,26,37,33],'service'],
      ['Guest bedroom',[25.5,33,37,52],'sleep'],
      ['Stair lobby',[17.5,39,25.5,43],'circulation'],['Garden storage',[17.5,43,25.5,52],'service'],
    ],
    links:[
      ['Foyer','Entry hall'],['Entry hall','Study'],['Entry hall','Reading lounge'],['Reading lounge','Garden hall'],
      ['Reading lounge','Garden lounge'],['Garden hall','Main stair'],['Garden hall','Mudroom'],['Mudroom','Two-car garage'],
      ['Two-car garage','Gear and utility'],['Main stair','Stair lobby'],['Stair lobby','Garden lounge'],['Stair lobby','Guest bedroom'],
      ['Guest bedroom','Guest bath'],['Guest bedroom','Guest dressing'],['Stair lobby','Garden storage'],
    ],
  },{
    label:'02 · Living and terrace',
    shell:[[0,6,37,52]], porch:[[1,0,36,6]],
    stairLayout:'return',
    openings:[
      terraceDoor(4.4,15.2,6),terraceDoor(24,33.8,6),
      window(10.4,16.8,0,'y'),window(25.2,32.5,0,'y'),window(8.4,15.2,52),
      window(28,34.8,52),window(39,46,37,'y'),
    ],
    openConnections:[['Terrace living','Dining'],['Terrace living','Kitchen']],
    rooms:[
      ['Terrace living',[0,6,21,23],'day'],['Dining',[21,6,37,23],'day'],
      ['Kitchen',[0,23,17.5,37],'day'],['Front landing',[17.5,23,37,26],'circulation'],
      ['Main stair',v8Stair,'stair'],['Guest bath',[25.5,26,32,34],'service'],['Powder',[32,26,37,34],'service'],
      ['Bedroom 2',[25.5,34,37,52],'sleep'],['Rear landing',[0,37,17.5,43],'circulation'],
      ['Suite hall',[17.5,39,25.5,43],'circulation'],
      ['Scullery',[0,43,7,52],'service'],['Coffee nook',[7,43,17.5,52],'day'],['Linen',[17.5,43,25.5,52],'service'],
    ],
    links:[
      ['Terrace living','Dining'],['Terrace living','Kitchen'],['Dining','Front landing'],['Front landing','Main stair'],
      ['Front landing','Powder'],['Front landing','Guest bath'],['Main stair','Suite hall'],['Suite hall','Bedroom 2'],
      ['Suite hall','Rear landing'],['Rear landing','Kitchen'],['Rear landing','Scullery'],['Rear landing','Coffee nook'],['Suite hall','Linen'],
    ],
  },{
    label:'03 · Primary and bedrooms',
    shell:[[0,8.68,37,52]],
    stairLayout:'return',
    openings:[
      window(4.1,12.2,8.68),window(25.5,33.4,8.68),window(22.2,31.5,52),
      window(27.1,34.8,0,'y'),window(42,48,37,'y'),window(13.5,19.8,37,'y'),
    ],
    rooms:[
      ['Bedroom 3',[0,8.68,16,23],'sleep'],['Upper gallery',[16,8.68,21,23],'circulation'],['Bedroom 4',[21,8.68,37,23],'sleep'],
      ['Windowed loft',[0,23,12,38],'day'],['Loft hall',[12,23,17.5,39],'circulation'],
      ['Upper landing',[17.5,23,37,26],'circulation'],['Main stair',v8Stair,'stair'],
      ['Primary bath',[25.5,26,32,34],'service'],['Laundry',[32,26,37,34],'service'],['Dressing',[25.5,34,37,39],'service'],
      ['Shared bath',[0,38,10,45],'service'],['Storage',[0,45,10,52],'service'],
      ['Rear hall',[10,39,17.5,52],'circulation'],['Primary suite',[17.5,39,37,52],'sleep'],
    ],
    links:[
      ['Upper gallery','Bedroom 3'],['Upper gallery','Bedroom 4'],['Bedroom 4','Upper landing'],
      ['Upper gallery','Upper landing'],['Loft hall','Bedroom 3'],['Loft hall','Windowed loft'],
      ['Loft hall','Main stair'],['Upper landing','Main stair'],['Upper landing','Laundry'],
      ['Primary suite','Dressing'],['Dressing','Primary bath'],
      ['Loft hall','Rear hall'],['Rear hall','Primary suite'],['Rear hall','Shared bath'],['Rear hall','Storage'],
    ],
  }],
} satisfies PortfolioFloorPlan;
