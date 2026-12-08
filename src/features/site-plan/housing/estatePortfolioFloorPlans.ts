import type { Box, PortfolioFloorPlan, StudyOpening, StudyRoom } from './portfolioFloorPlans';

const r = (name: string, box: Box, kind: StudyRoom[2] = 'day'): StudyRoom => [name, box, kind];
const o = (kind: StudyOpening['kind'], x1: number, x2: number, y: number, rear?: true): StudyOpening => ({kind,x1,x2,y,...(rear ? {rear} : {})});
const right = (kind: StudyOpening['kind'], x: number, y1: number, y2: number): StudyOpening => ({kind,x1:y1,x2:y2,y:x,axis:'y'});

const paddockMain: Box = [0,0,28.2,38];
const harpethMain: Box[] = [[0,7,13,32],[13,9.6,24,38.6],[18,6.2,32,17.2],[25,1.8,38.5,38.8],[38.5,5,70.5,44],[70.5,1.45,87.5,40.45],[87.5,13.4,97,38.4]];
const harpethUpper: Box = [38.5,5,70.5,44];

export const ESTATE_PORTFOLIO_FLOOR_PLANS: Record<'ga01'|'br02', PortfolioFloorPlan> = {
  ga01: {
    revision: 4,
    note: 'Original Briley-informed option with a quiet main-level primary suite, two upper bedrooms and a bonus room. The builder’s model has an attached garage. This study instead keeps its detached side-load garage and modeled court.',
    floors: [{
      label: 'Main level', shell: [paddockMain],
      porch: [[-.69,-7.8,28.865,0],[11.5,-9.92,17.9,-7.8],[20.65,38,27.1,44],[21.4,44.75,26.1,46]],
      courts: [[28,46,54,70]],
      accessory: [{label:'Detached two-car garage',box:[4,46,28,70],openings:[o('entry',22,25.5,46),right('garage',28,50,66)]}],
      openings: [
        o('window',4.26,9.99,0),o('entry',13.16,16.29,0),o('window',19.08,25.24,0),
        right('window',0,9.06,13.94),right('window',28.2,3.15,8.55),right('window',28.2,30.5,35.9),o('window',4.55,10.7,38),o('entry',21.25,26.5,38,true),
      ],
      openConnections: [['Family room','Kitchen and garden dining']],
      rooms: [
        r('Front sitting room',[0,0,11.6,16]),r('Foyer',[11.6,0,18.65,11.8],'circulation'),r('Study',[18.65,0,28.2,11.8]),
        r('Cross hall',[11.6,11.8,28.2,16],'circulation'),r('Primary bath',[0,16,6.75,23.25],'service'),r('Dressing',[0,23.25,11.6,27],'service'),
        r('Suite vestibule',[6.75,16,11.6,23.25],'circulation'),r('Stair',[11.6,16,18.6,27],'stair'),
        r('Rear hall',[18.6,16,23.1,20.5],'circulation'),r('Powder',[23.1,16,28.2,20.5],'service'),
        r('Family room',[18.6,20.5,28.2,27]),
        r('Primary bedroom',[0,27,14.75,38],'sleep'),r('Kitchen and garden dining',[14.75,27,28.2,38]),
      ],
      links: [
        ['Foyer','Front sitting room'],['Foyer','Cross hall'],['Cross hall','Study'],['Cross hall','Stair'],['Cross hall','Rear hall'],
        ['Front sitting room','Suite vestibule'],['Suite vestibule','Primary bath'],['Suite vestibule','Dressing'],
        ['Dressing','Primary bedroom'],['Rear hall','Powder'],['Rear hall','Family room'],['Family room','Kitchen and garden dining'],
      ],
    },{
      label: 'Upper level', shell: [paddockMain,[11.98,-.96,28.2,18.04]],
      openings: [o('window',4.21,10.26,0),o('window',16.66,23.59,-.96),o('window',5.1,11.35,38),o('window',19.2,25.6,38),
        right('window',28.2,3.25,8.65),right('window',28.2,29.75,35.4),right('window',0,30.6,36.2)],
      rooms: [
        r('Bedroom 2',[0,0,14.5,11.8],'sleep'),r('Bedroom 3',[14.5,-.96,28.2,11.8],'sleep'),
        r('Landing',[0,11.8,28.2,16],'circulation'),r('Shared bath',[0,16,11.6,21.5],'service'),
        r('Bonus stair hall',[0,21.5,11.6,27],'circulation'),r('Stair',[11.6,16,18.6,27],'stair'),
        r('Upper hall',[18.6,16,23.1,27],'circulation'),r('Laundry',[23.1,16,28.2,27],'service'),
        r('Bonus room',[0,27,15.5,38]),r('Bonus landing',[15.5,27,28.2,38]),
      ],
      links: [
        ['Landing','Bedroom 2'],['Landing','Bedroom 3'],['Landing','Shared bath'],['Landing','Stair'],['Landing','Upper hall'],
        ['Upper hall','Laundry'],['Upper hall','Bonus landing'],['Bonus landing','Bonus room'],['Bonus room','Bonus stair hall'],['Stair','Bonus stair hall'],
      ],
    }],
  },
  br02: {
    revision: 5,
    note: 'Original five-bedroom arrangement with a main-floor primary and guest suite, three upper bedrooms in the central block, and low single-story wings. The detached garage opens onto a separate side court. The modeled rear windows, garden exits and garage service door are unchanged in revision 3. The Rosebrooke illustration informs the exterior only. This plan is an original design.',
    floors: [{
      label: 'Main level', shell: harpethMain,
      porch: [[47.55,.12,59.15,5],[3.4,32,9.35,36.58],[48.9,44,59.25,48.63],[-36.05,41.65,-31.45,43]],
      courts: [[-18,43,9,71]],
      accessory: [{label:'Detached two-car garage',box:[-42,43,-18,71],openings:[o('entry',-35.5,-32,43),right('garage',-18,49,65)]}],
      openings: [
        o('window',4.66,8.84,7),o('window',15.46,17.94,9.6),o('window',23.06,24.7,6.2),o('window',30.16,34.14,1.8),
        o('window',41.36,46.89,5),o('entry',48.86,57.44,5),o('window',61.61,67.04,5),
        o('window',73.06,76.94,1.45),o('window',81.86,85.84,1.45),right('window',87.5,4.06,7.94),
        right('window',0,9.25,14.6),right('window',0,21.4,27.7),right('window',97,17.5,21.5),right('window',97,33.2,37.2),
        o('entry',4.1,8.6,32,true),o('window',15.75,20.45,38.6),o('window',28.35,35.15,38.8),
        o('window',41.75,47.1,44),o('entry',49.6,58.55,44,true),o('window',61.85,67.6,44),o('window',74.4,82.7,40.45),
      ],
      openConnections: [['Quiet lounge','Garden room'],['Kitchen','Breakfast room'],['Breakfast room','Great room']],
      rooms: [
        r('Quiet lounge',[0,7,13,17.2]),r('Garden room',[0,17.2,13,32]),
        r('Coat niche',[13,9.6,18,17.2],'service'),r('West gallery',[13,17.2,24,27.7],'circulation'),
        r('Scullery',[13,27.7,24,38.6],'service'),
        r('Low glazed gallery',[18,6.2,32,17.2],'circulation'),r('Reading bay',[25,1.8,38.5,6.2]),
        r('Study',[32,6.2,38.5,17.2]),r('Kitchen',[25,17.2,38.5,27.5]),r('Breakfast room',[25,27.5,38.5,38.8]),
        r('Library',[38.5,5,47.7,19.6]),r('Foyer',[47.7,5,59,19.6],'circulation'),r('Formal dining',[59,5,70.5,19.6]),
        r('West passage',[38.5,19.6,47.7,31.8],'circulation'),r('Stair',[47.7,19.6,54.4,31.8],'stair'),
        r('Central gallery',[54.4,19.6,59,31.8],'circulation'),r('East gallery',[59,19.6,70.5,31.8],'circulation'),
        r('Great room',[38.5,31.8,70.5,44]),
        r('Guest bedroom',[70.5,1.45,87.5,18.5],'sleep'),r('Suite hall',[70.5,18.5,79.5,26.5],'circulation'),
        r('Laundry',[79.5,18.5,87.5,26.5],'service'),r('Primary bedroom',[70.5,26.5,87.5,40.45],'sleep'),
        r('Guest shower',[87.5,13.4,97,25],'service'),r('Primary dressing',[87.5,25,97,32],'service'),
        r('Primary bath',[87.5,32,97,38.4],'service'),
      ],
      links: [
        ['Quiet lounge','Garden room'],['Garden room','West gallery'],['West gallery','Scullery'],['West gallery','Coat niche'],
        ['Coat niche','Low glazed gallery'],['West gallery','Low glazed gallery'],['Low glazed gallery','Study'],['Low glazed gallery','Kitchen'],
        ['Study','Reading bay'],['Study','Library'],['Kitchen','Breakfast room'],['Kitchen','West passage'],['Breakfast room','Great room'],
        ['Library','Foyer'],['Foyer','Formal dining'],['Foyer','Stair'],['Foyer','Central gallery'],['West passage','Stair'],
        ['Central gallery','Stair'],['Central gallery','East gallery'],['Formal dining','East gallery'],['Central gallery','Great room'],
        ['East gallery','Suite hall'],['Suite hall','Guest bedroom'],['Guest bedroom','Guest shower'],['Suite hall','Laundry'],
        ['Suite hall','Primary bedroom'],['Primary bedroom','Primary dressing'],['Primary dressing','Primary bath'],
      ],
    },{
      label: 'Upper level', shell: [harpethUpper],
      openings: [
        o('window',41.84,46.89,5),o('window',50.56,55.84,5),o('window',61.61,67.04,5),
        o('window',41.7,47.8,44),o('window',51.15,57.3,44),o('window',61.35,67.45,44),
      ],
      rooms: [
        r('Bedroom 3',[38.5,5,47.7,15.3],'sleep'),r('Desk loft',[47.7,5,59,15.3]),r('Bedroom 4',[59,5,70.5,15.3],'sleep'),
        r('Front landing',[38.5,15.3,70.5,19.6],'circulation'),r('Shared bath',[38.5,19.6,47.7,31.8],'service'),
        r('Stair',[47.7,19.6,54.4,31.8],'stair'),r('Upper hall',[54.4,19.6,59,31.8],'circulation'),
        r('Bath and linen',[59,19.6,70.5,31.8],'service'),r('Bedroom 5',[38.5,31.8,49.7,44],'sleep'),
        r('Rear gallery',[49.7,31.8,59,44],'circulation'),r('Bonus room',[59,31.8,70.5,44]),
      ],
      links: [
        ['Front landing','Bedroom 3'],['Front landing','Desk loft'],['Front landing','Bedroom 4'],
        ['Front landing','Shared bath'],['Front landing','Stair'],['Stair','Upper hall'],['Upper hall','Bath and linen'],
        ['Upper hall','Rear gallery'],['Rear gallery','Bedroom 5'],['Rear gallery','Bonus room'],
      ],
    }],
  },
};
