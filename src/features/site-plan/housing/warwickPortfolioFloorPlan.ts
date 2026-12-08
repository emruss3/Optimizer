import type { Box, PortfolioFloorPlan, StudyOpening, StudyRoom } from './portfolioFloorPlans';

const r = (name: string, box: Box, kind: StudyRoom[2] = 'day'): StudyRoom => [name, box, kind];
const o = (kind: StudyOpening['kind'], x1: number, x2: number, y: number): StudyOpening => ({kind,x1,x2,y});
const side = (x: number, y1: number, y2: number): StudyOpening => ({kind:'window',x1:y1,x2:y2,y:x,axis:'y'});

export const WARWICK_FLOOR_PLAN: PortfolioFloorPlan = {
    revision: 6,
    note: 'Original five-bedroom study informed by the Warfield listing sheets, not their reproduction. The placed upper floor is limited to the left wing. The listing’s 5,393 SF is a reference only. A court-facing garage now occupies the right gabled mass rather than an extra street-facing wing; the driveway turns in the paved forecourt. The lower connector and glazed front alcove retain a separate pedestrian entry. The garage and unused roof space are not counted as living areas.',
    floors: [{
      label: 'Main level',
      openConnections: [['Dining bay','Garden room'],['Great room','Kitchen'],['Kitchen','Breakfast room']],
      shell: [[0,0,28,46],[28,11.3,54.6,42.7],[54.6,-16.2,80.6,38]],
      porch: [[21.5,-1.34,26.7,5.58],[19.75,46,27,49.45]],
      courts: [[28.8,-13.6,54.6,10.46]],
      openings: [
        o('window',6.1,13.6,0),o('entry',21.95,26.2,5.58),
        o('window',63.7,72.1,-16.2),o('window',37,42.4,11.3),
        {...o('garage',-8.6,9.4,54.6),axis:'y'},
        o('window',4.1,13.8,46),{...o('entry',20.2,26.5,46),rear:true},
        side(0,3.9,11.67),side(0,34.5,41.4),side(80.6,-9.87,-.11),
      ],
      rooms: [
        r('Guest bedroom',[0,0,16,15],'sleep'),r('Foyer',[16,5.58,28,15],'circulation'),
        r('Guest bath',[0,15,10,23],'service'),r('Guest hall',[10,15,16,23],'circulation'),
        r('Stair',[16,15,23,27],'stair'),r('East hall',[23,15,28,27],'circulation'),
        r('Primary bath',[0,23,10,31],'service'),r('Dressing',[10,23,16,31],'service'),
        r('Garden hall',[16,27,28,35],'circulation'),r('Primary bedroom',[0,31,16,46],'sleep'),
        r('Garden room',[16,35,28,46]),r('Entry gallery',[28,11.3,44,17],'circulation'),
        r('Center hall',[44,11.3,54.6,20],'circulation'),
        r('Pantry',[42,20,54.6,31],'service'),r('Dining bay',[28,20,42,42.7]),
        r('Rear laundry',[42,31,49.6,42.7],'service'),r('Powder room',[49.6,31,54.6,42.7],'service'),
        r('Attached two-car garage',[54.6,-16.2,80.6,11.3],'garage'),
        r('Mudroom',[54.6,11.3,67,17.5],'service'),
        r('Great room',[54.6,17.5,67,38]),
        r('Kitchen',[67,11.3,80.6,28]),r('Breakfast room',[67,28,80.6,38]),
      ],
      links: [['Foyer','Guest bedroom'],['Guest bedroom','Guest hall'],['Guest hall','Guest bath'],['Foyer','Stair'],
        ['Stair','East hall'],['East hall','Foyer'],['East hall','Garden hall'],['Garden hall','Primary bedroom'],
        ['Primary bedroom','Primary bath'],['Primary bedroom','Dressing'],['Garden hall','Garden room'],
        ['Foyer','Entry gallery'],['Entry gallery','Center hall'],['Center hall','Pantry'],['Pantry','Dining bay'],
        ['Dining bay','Garden room'],['Dining bay','Rear laundry'],['Rear laundry','Powder room'],['Center hall','Mudroom'],
        ['Mudroom','Attached two-car garage'],['Mudroom','Great room'],['Great room','Kitchen'],['Kitchen','Breakfast room']],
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
