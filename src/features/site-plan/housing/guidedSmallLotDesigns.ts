import type { HomeDesign, Room } from './originalDesigns';

export const OAKVIEW_ID = 'tn-oakview-mews-v1';
const r = (name: string, x: number, y: number, width: number, depth: number, program?: Room['program']): Room =>
  ({ name, rect: [x, y, width, depth], ...(program ? { program } : {}) });

// Original floor plan and elevation. Precedents inform only the design principles:
// a front-facing room/porch beside the garage, a recessed vehicle door, and stacked wet rooms.
export const GUIDED_SMALL_LOT_DESIGNS: HomeDesign[] = [{
  id: OAKVIEW_ID, name: 'Oakview Mews', setting: 'Original small-lot · two-story detached',
  description: 'A stepped brick-and-lap house that gives the front porch the closest position to the street. The garage is recessed three feet. An open living and dining zone faces the garden, with three bedrooms upstairs.',
  access: 'One 9 ft front garage door. A separate pedestrian walk leads to the covered front porch.',
  palette: ['#9ba394', '#e7daca', '#35383a'], windowFrame: '#353533', entryDoor: '#8e5e45',
  heights: [10, 9], parking: 'front', cars: 1, garageDoor: 'solid-sectional',
  exteriorDetail: { porches: ['masonry'], garage: 'dark', overhangFt: [0.8,1.05], joinery: 'craft' },
  volumes: [
    { rect:[0,3,13,35], first:0, count:2, ridge:'depth', pitch:5, finish:'brick' },
    { rect:[13,0,12,38], first:0, count:2, ridge:'depth', pitch:8, finish:'lap' },
  ],
  porches: [{ rect:[14,-4,9,4], finish:'metal' }],
  doors: [
    { room:'Entry',face:'front',at:18.2,width:3,kind:'entry' },
    { room:'Garage',face:'front',at:6.5,width:9,kind:'garage' },
    { room:'Living',face:'back',at:7.5,width:4,kind:'garden' },
  ],
  facadeWindows: [
    { level:1,face:'front',at:6.5,width:5.7,sill:2.25,head:7.5 },
    { level:1,face:'front',at:17.3,width:2.6,sill:4.2,head:7.35 },
    { level:0,face:'back',at:19.3,width:6,sill:3.0,head:7.7 },
    { level:1,face:'back',at:6.2,width:4.3,sill:2.5,head:7.4 },
    { level:1,face:'back',at:19,width:4.7,sill:2.5,head:7.4 },
  ],
  levels: [
    { name:'Ground', rooms:[
      r('Garage',0,3,13,20), r('Entry',13,0,12,8), r('Stair hall',13,8,8,12),
      r('Powder room',21,8,4,6), r('Storage',21,14,4,6), r('Mud hall',13,20,12,3),
      r('Living',0,23,13,15), r('Kitchen / dining',13,23,12,15),
    ], links:'Entry|Garage;Entry~Stair hall;Stair hall|Powder room;Stair hall|Storage;Stair hall~Mud hall;Mud hall~Kitchen / dining;Kitchen / dining~Living'.split(';') },
    { name:'Upper', rooms:[
      r('Primary bedroom',0,3,13,14), r('Primary bath',13,0,8,8), r('Walk-in closet',21,0,4,8),
      r('Stair hall',13,8,8,12), r('Laundry',21,8,4,12), r('Landing',13,20,12,3),
      r('Shared bath',0,17,7,6,'full-bath'), r('Bedroom hall',7,17,6,6),
      r('Bedroom 2',0,23,13,15), r('Bedroom 3',13,23,12,15),
    ], links:'Stair hall~Landing;Stair hall|Laundry;Landing~Bedroom hall;Bedroom hall|Shared bath;Bedroom hall|Primary bedroom;Primary bedroom|Primary bath;Primary bath|Walk-in closet;Bedroom hall|Bedroom 2;Landing|Bedroom 3'.split(';') },
  ],
}];
