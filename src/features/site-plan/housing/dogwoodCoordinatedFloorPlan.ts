import type { Box, PortfolioFloorPlan, StudyRoom } from './portfolioFloorPlans';

const r=(name:string,box:Box,kind:StudyRoom[2]='day'):StudyRoom=>[name,box,kind];
const o=(kind:'window'|'entry'|'garage',x1:number,x2:number,y:number)=>({kind,x1,x2,y} as const);
const side=(x:number,y1:number,y2:number)=>({...o('window',y1,y2,x),axis:'y'} as const);
const rear=38.64;
const stairs:Box=[13.2,12,17.35,24];
export const DOGWOOD_COORDINATED_PLAN:PortfolioFloorPlan={
  revision:7,
  note:'Original two-story, four-bedroom design resized around the Landon model’s published area. A study and quiet main-level primary suite sit beside an open kitchen, dining and family room. The stair aligns with three windowed bedrooms and two lofts upstairs. The recessed entry and two independent garage doors preserve the traditional three-bay street composition.',
  floors:[{
    label:'01 · Entry and primary',
    shell:[[0,0,13.2,rear],[13.2,2,21.4,rear],[21.4,0,43.6,rear]],
    porch:[[.25,-4.35,12.95,0],[13.2,-5.8,21.4,2],[13.8,rear,23,rear+4.8]],
    openConnections:[['Family kitchen','Dining']],
    openings:[
      o('window',3.2,9.9,0),o('entry',15.25,19.05,2),o('garage',22.5,31.2,0),o('garage',33.75,42.45,0),
      side(0,3.3,7.65),side(0,29.4,35.65),side(43.6,30,35.85),
      o('window',3.6,9.6,rear),{...o('entry',14.2,20.6,rear),rear:true,motion:'slide'},o('window',28.6,37.3,rear),
    ],
    rooms:[
      r('Front study',[0,0,13.2,11]),
      r('Primary bath',[0,11,8.95,18],'service'),r('Dressing',[0,18,8.95,24],'service'),r('Suite hall',[8.95,11,13.2,24],'circulation'),
      r('Primary suite',[0,24,13.2,rear],'sleep'),
      r('Foyer',[13.2,2,21.4,12],'circulation'),r('Stair',stairs,'stair'),r('Main hall',[17.35,12,21.4,24],'circulation'),
      r('Dining',[13.2,24,21.4,rear]),r('Two-car garage',[21.4,0,43.6,22],'garage'),
      r('Mudroom',[21.4,22,28,27],'service'),r('Powder',[28,22,34,27],'service'),r('Laundry',[34,22,43.6,27],'service'),
      r('Family kitchen',[21.4,27,43.6,rear]),
    ],
    links:[
      ['Foyer','Front study'],['Front study','Suite hall'],['Suite hall','Primary suite'],['Suite hall','Primary bath'],['Primary suite','Dressing'],
      ['Foyer','Main hall'],['Main hall','Stair'],['Main hall','Dining'],['Dining','Family kitchen'],['Family kitchen','Mudroom'],
      ['Mudroom','Two-car garage'],['Family kitchen','Powder'],['Family kitchen','Laundry'],
    ],
  },{
    label:'02 · Bedrooms and lofts',
    shell:[[0,-2.7,13.2,rear],[13.2,2,21.4,rear],[21.4,0,43.6,rear]],
    openConnections:[['Rear loft','Bonus room']],
    openings:[
      o('window',3.7,9.5,-2.7),o('window',14.4,20.2,2),o('window',25.2,33.95,0),
      side(0,2.95,8.35),side(0,27.8,33.5),side(43.6,27.6,33.75),
      o('window',3.5,9.7,rear),o('window',14.65,19.95,rear),o('window',28.45,36.7,rear),
    ],
    rooms:[
      r('Bedroom 2',[0,-2.7,13.2,12],'sleep'),r('Hall bath',[0,12,8.8,22],'service'),
      r('West landing',[8.8,12,13.2,24],'circulation'),r('Linen',[0,22,8.8,24],'service'),
      r('Bedroom 3',[0,24,13.2,rear],'sleep'),r('Front study loft',[13.2,2,21.4,12]),r('Stair',stairs,'stair'),
      r('Center landing',[17.35,12,21.4,24],'circulation'),r('Rear loft',[13.2,24,21.4,rear]),
      r('Bedroom 4',[21.4,0,36,16],'sleep'),r('Bedroom 4 closet',[36,0,43.6,8],'service'),r('Bath 3',[36,8,43.6,16],'service'),
      r('East landing',[21.4,16,31,24],'circulation'),r('Utility storage',[31,16,43.6,24],'service'),r('Bonus room',[21.4,24,43.6,rear]),
    ],
    links:[
      ['Bedroom 2','West landing'],['West landing','Hall bath'],['West landing','Bedroom 3'],['West landing','Stair'],['Bedroom 3','Linen'],
      ['Stair','Center landing'],['Center landing','Front study loft'],['Center landing','Rear loft'],
      ['Center landing','East landing'],['East landing','Bedroom 4'],['Bedroom 4','Bedroom 4 closet'],['Bedroom 4','Bath 3'],
      ['East landing','Utility storage'],['East landing','Bonus room'],['Rear loft','Bonus room'],
    ],
  }],
};

/** Photo-coordinated openings for the v8 exterior and IFC. The room layout,
 * envelope and the two garage door cuts are the existing coordinated plan. */
const referenceUpperWindows = [
  o('window',5.05,8.15,-2.7),
  o('window',15.20,19.40,2),
  o('window',29.20,35.80,0),
] as const;
export const DOGWOOD_REFERENCE_PLAN: PortfolioFloorPlan = {
  ...DOGWOOD_COORDINATED_PLAN,
  revision: 8,
  note: DOGWOOD_COORDINATED_PLAN.note+' The street-facing upstairs windows are coordinated to the reference façade.',
  floors: DOGWOOD_COORDINATED_PLAN.floors.map((floor,i)=>i!==1 ? floor : {
    ...floor,openings:[...referenceUpperWindows,...floor.openings.slice(3)],
  }),
};
