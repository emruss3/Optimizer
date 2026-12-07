import type { Box, PortfolioFloorPlan, StudyOpening, StudyRoom } from './portfolioFloorPlans';

const r = (name: string, box: Box, kind: StudyRoom[2] = 'day'): StudyRoom => [name, box, kind];
const o = (kind: StudyOpening['kind'], x1: number, x2: number, y: number): StudyOpening => ({kind,x1,x2,y});
const side = (x: number, y1: number, y2: number): StudyOpening => ({kind:'window',x1:y1,x2:y2,y:x,axis:'y'});

export const WARWICK_FLOOR_PLAN: PortfolioFloorPlan = {
    revision: 4,
    note: 'Original five-bedroom layout with two main-level bedrooms. A single street-facing garage door and attached mudroom replace the previous two vehicle openings. The streetside rough openings are retained behind the new projected stone and sash assemblies. Their cantilevers do not count as room area. Rear garden windows and doors follow this layout. The garage and roof space over the right wing are not counted as living areas.',
    floors: [{
      label: 'Main level',
      shell: [[0,0,28,46],[28,7.6,37.2,42.7],[37.2,-9.6,63.2,31.5],[63.2,16,87.2,41.5]],
      porch: [[21.5,-1.34,26.7,5.58],[19.75,46,27,49.45]],
      openings: [
        o('window',6.1,13.6,0),o('entry',21.95,26.2,5.58),
        o('window',46.3,54.7,-9.6),o('window',30.7,33.3,7.6),o('garage',66.2,84.2,16),
        o('window',4.1,13.8,46),{...o('entry',20.2,26.5,46),rear:true},
        side(0,3.9,11.67),side(0,34.5,41.4),side(63.2,-4.8,2.6),side(87.2,23,27),side(87.2,31,35),
      ],
      rooms: [
        r('Guest bedroom',[0,0,16,15],'sleep'),r('Foyer',[16,5.58,28,15],'circulation'),
        r('Guest bath',[0,15,10,23],'service'),r('Guest hall',[10,15,16,23],'circulation'),
        r('Stair',[16,15,23,27],'stair'),r('East hall',[23,15,28,27],'circulation'),
        r('Primary bath',[0,23,10,31],'service'),r('Dressing',[10,23,16,31],'service'),
        r('Garden hall',[16,27,28,35],'circulation'),r('Primary bedroom',[0,31,16,46],'sleep'),
        r('Garden room',[16,35,28,46]),r('Entry gallery',[28,7.6,37.2,17],'circulation'),
        r('Center hall',[28,17,37.2,27],'circulation'),r('Pantry',[28,27,37.2,35],'service'),
        r('Dining bay',[28,35,37.2,42.7]),r('Front sitting room',[37.2,-9.6,63.2,12]),
        r('Kitchen',[37.2,12,55.2,24]),r('Breakfast room',[37.2,24,55.2,31.5]),
        r('Utility',[55.2,12,63.2,17],'service'),r('Side hall',[55.2,17,63.2,22],'circulation'),
        r('Mudroom',[55.2,22,63.2,31.5],'service'),r('Attached two-car garage',[63.2,16,87.2,41.5],'garage'),
      ],
      links: [['Foyer','Guest bedroom'],['Guest bedroom','Guest hall'],['Guest hall','Guest bath'],['Foyer','Stair'],
        ['Stair','East hall'],['East hall','Foyer'],['East hall','Garden hall'],['Garden hall','Primary bedroom'],
        ['Primary bedroom','Primary bath'],['Primary bedroom','Dressing'],['Garden hall','Garden room'],
        ['Foyer','Entry gallery'],['Entry gallery','Front sitting room'],['Front sitting room','Kitchen'],
        ['Entry gallery','Center hall'],['Center hall','East hall'],['Center hall','Kitchen'],['Center hall','Pantry'],
        ['Pantry','Breakfast room'],['Kitchen','Breakfast room'],['Pantry','Dining bay'],['Dining bay','Garden room'],
        ['Kitchen','Side hall'],['Side hall','Utility'],['Side hall','Mudroom'],
        ['Mudroom','Breakfast room'],['Mudroom','Attached two-car garage']],
    },{
      label: 'Upper level', shell: [[0,0,28,46]],
      openings: [o('window',7.05,13.1,0),o('window',3.7,11.5,46),o('window',19,25.8,46),side(0,24.71,33.93)],
      rooms: [
        r('Bedroom 3',[0,0,16,15],'sleep'),r('Shared bath',[16,0,28,9],'service'),r('Reading nook',[16,9,28,15]),
        r('West landing',[0,15,16,23],'circulation'),r('Stair',[16,15,23,27],'stair'),
        r('Upper hall',[23,15,28,27],'circulation'),r('Bedroom closet',[14,23,16,31],'service'),
        r('Rear landing',[16,27,28,31],'circulation'),r('Bedroom 4',[0,23,14,46],'sleep'),
        r('Rear bedroom hall',[14,31,28,34],'circulation'),
        r('Bedroom 5',[14,34,28,46],'sleep'),
      ],
      links: [['West landing','Bedroom 3'],['West landing','Stair'],['Stair','Upper hall'],
        ['Upper hall','Reading nook'],['Reading nook','Shared bath'],['Upper hall','Rear landing'],
        ['West landing','Bedroom 4'],['Bedroom 4','Bedroom closet'],
        ['Rear landing','Rear bedroom hall'],['Rear bedroom hall','Bedroom 5']],
    }],
  };
