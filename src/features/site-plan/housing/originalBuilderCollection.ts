import type { HomeDesign, Level, Room } from './originalDesigns';

const room = (name: string, x: number, y: number, w: number, d: number, program?: Room['program']): Room =>
  ({ name, rect: [x, y, w, d], ...(program && { program }) });
const floor = (name: string, rooms: Room[], links: string): Level => ({ name, rooms, links: links.split(';') });

/** Original feasibility designs. The precedents inform the arrangement, scale,
 * and streetscape, not the dimensions or reproduction of any vendor plan. */
export const ORIGINAL_BUILDER_COLLECTION: HomeDesign[] = [
  {
    id: 'tn-cedar-run-cottage-v1',
    name: 'Cedar Run Cottage',
    setting: 'Original collection · porch-front cottage',
    description: 'A deep porch and three tall street-facing windows set the character of this compact one-story home. Living and kitchen share the daylight side, with three bedrooms and two baths arranged around a short central hall.',
    access: 'A separate path meets the raised front porch. Plan for one surface parking space with mapped access at the side. The kitchen has its own side garden door.',
    palette: ['#aab3a1', '#f4ead6', '#514942'],
    entryDoor: '#815743', windowFrame: '#413e36',
    parking: 'pad', cars: 1, heights: [9.5],
    volumes: [{ rect: [0, 0, 36, 36], first: 0, count: 1, ridge: 'width', pitch: 6.5, finish: 'lap' }],
    porches: [{ rect: [3, -8, 30, 8], finish: 'metal' }],
    doors: [
      { room: 'Great room', face: 'front', at: 11, width: 3.25, kind: 'entry' },
      { room: 'Kitchen', face: 'left', at: 18, width: 3, kind: 'garden' },
    ],
    facadeWindows: [
      { level: 0, face: 'front', at: 5.5, width: 2.7, sill: 2.15, head: 7.8 },
      { level: 0, face: 'front', at: 17, width: 2.9, sill: 2.15, head: 7.8 },
      { level: 0, face: 'front', at: 29.5, width: 4.3, sill: 2.15, head: 7.8 },
    ],
    levels: [floor('Main', [
      room('Great room', 0, 0, 22, 13), room('Bedroom 2', 22, 0, 14, 13),
      room('Kitchen', 0, 13, 15, 10), room('Main hall', 15, 13, 11, 10),
      room('Hall bath', 26, 13, 10, 6, 'full-bath'), room('Laundry', 26, 19, 10, 4),
      room('Bedroom 3', 0, 23, 14, 13), room('Bedroom hall', 14, 23, 8, 5),
      room('Primary bath', 14, 28, 8, 8), room('Primary bedroom', 22, 23, 14, 13),
    ], 'Great room~Kitchen;Great room~Main hall;Main hall|Bedroom 2;Main hall|Hall bath;Main hall~Bedroom hall;Bedroom hall|Bedroom 3;Bedroom hall|Primary bedroom;Primary bedroom|Primary bath;Main hall|Laundry')],
  },
  {
    id: 'tn-marrow-glen-v1',
    name: 'Marrow Glen',
    setting: 'Original collection · two-story suburban',
    description: 'An entry-centered porch and balanced upper windows face the street. The one-story, two-car garage sits eleven feet back from the living façade. A study, mudroom, and pantry make the everyday paths work without crossing the kitchen.',
    access: 'The recessed front-load garage enters through a drop zone and pantry beside the kitchen. The front porch has a separate walkway. Dining opens to a rear terrace.',
    palette: ['#a87560', '#f1e7d6', '#53554c'],
    entryDoor: '#67513f', windowFrame: '#45483e',
    parking: 'front', cars: 2, heights: [10, 9],
    volumes: [
      { rect: [0, 0, 30, 36], first: 0, count: 2, ridge: 'width', pitch: 8, finish: 'brick' },
      { rect: [0, 36, 30, 8], first: 0, count: 1, ridge: 'shed', pitch: 3, finish: 'lap' },
      { rect: [30, 11, 22, 30], first: 0, count: 1, ridge: 'hip', pitch: 5, finish: 'brick' },
    ],
    porches: [{ rect: [2, -7, 26, 7], finish: 'metal' }],
    doors: [
      { room: 'Foyer', face: 'front', at: 14.5, width: 3.5, kind: 'entry' },
      { room: 'Garage', face: 'front', at: 41, width: 16, kind: 'garage' },
      { room: 'Dining', face: 'back', at: 8.5, width: 6, kind: 'garden' },
    ],
    facadeWindows: [
      { level: 0, face: 'front', at: 5.8, width: 4, sill: 2.1, head: 8 },
      { level: 0, face: 'front', at: 23.5, width: 4, sill: 2.1, head: 8 },
      ...[5.5, 14.8, 24.3].map(at => ({ level: 1, face: 'front' as const, at, width: 3.1, sill: 2.0, head: 7.6 })),
    ],
    levels: [
      floor('Main', [
        room('Study', 0, 0, 10, 12), room('Foyer', 10, 0, 9, 12), room('Morning room', 19, 0, 11, 12),
        room('Great room', 0, 12, 15, 19), room('Stair hall', 15, 12, 6, 16), room('Kitchen', 21, 12, 9, 23),
        room('Gallery', 15, 28, 6, 7), room('Dining', 0, 31, 15, 13),
        room('Powder', 15, 35, 6, 9), room('Pantry', 21, 35, 9, 9),
        room('Garage', 30, 11, 22, 24), room('Mudroom', 30, 35, 13, 6), room('Mechanical', 43, 35, 9, 6),
      ], 'Foyer|Study;Foyer~Morning room;Foyer~Stair hall;Morning room~Kitchen;Stair hall~Great room;Stair hall~Gallery;Great room~Dining;Dining~Gallery;Gallery~Kitchen;Gallery|Powder;Kitchen|Pantry;Pantry|Mudroom;Mudroom|Garage;Mudroom|Mechanical'),
      floor('Upper', [
        room('Bedroom 2', 0, 0, 13, 12), room('Upper hall', 13, 0, 6, 12), room('Bedroom 3', 19, 0, 11, 12),
        room('Hall bath', 0, 12, 8, 11, 'full-bath'), room('Landing', 8, 12, 7, 11), room('Stair hall', 15, 12, 6, 16),
        room('Laundry', 21, 12, 9, 7), room('Primary bath', 21, 19, 9, 9), room('Dressing', 21, 28, 9, 8),
        room('Primary bedroom', 0, 23, 15, 13), room('Suite vestibule', 15, 28, 6, 8),
      ], 'Upper hall|Bedroom 2;Upper hall|Bedroom 3;Upper hall~Stair hall;Stair hall~Landing;Landing|Hall bath;Stair hall|Laundry;Stair hall~Suite vestibule;Suite vestibule|Primary bedroom;Suite vestibule|Dressing;Dressing|Primary bath'),
    ],
  },
  {
    id: 'tn-alder-mews-v1',
    name: 'Alder Mews',
    setting: 'Original collection · narrow detached, rear alley',
    description: 'A brick base, tall upper sashes and a low front porch give the narrow frontage a residential scale. The garage is off the alley. A middle stair leaves the front room and the rear upper bedroom at opposite, daylit ends.',
    access: 'A one-car rear garage opens to the stair and kitchen zone. Use only where the lot has separately mapped alley access and a street-side pedestrian entrance.',
    palette: ['#727f79', '#ede6d9', '#494a44'],
    entryDoor: '#996f46', windowFrame: '#313b3a',
    parking: 'rear', cars: 1, heights: [10, 9],
    volumes: [
      { rect: [0, 0, 22, 45], first: 0, count: 1, ridge: 'depth', pitch: 8, finish: 'brick' },
      { rect: [0, 45, 22, 7], first: 0, count: 1, ridge: 'hip', pitch: 5, finish: 'brick' },
      { rect: [0, 0, 22, 45], first: 1, count: 1, ridge: 'depth', pitch: 8, finish: 'lap' },
    ],
    porches: [{ rect: [1, -6, 18, 6], finish: 'metal' }],
    doors: [
      { room: 'Entry', face: 'front', at: 3.4, width: 3.1, kind: 'entry' },
      { room: 'Garage', face: 'back', at: 5.5, width: 9, kind: 'garage' },
    ],
    facadeWindows: [
      { level: 0, face: 'front', at: 13, width: 5.8, sill: 2.1, head: 8.2 },
      { level: 1, face: 'front', at: 5.5, width: 4.4, sill: 2.0, head: 7.75 },
      { level: 1, face: 'front', at: 16.5, width: 4.4, sill: 2.0, head: 7.75 },
    ],
    levels: [
      floor('Main', [
        room('Entry', 0, 0, 6, 11), room('Great room', 6, 0, 16, 14), room('Stair hall', 0, 11, 6, 15),
        room('Dining', 6, 14, 16, 9), room('Powder', 6, 23, 5, 7), room('Kitchen', 11, 23, 11, 15),
        room('Service hall', 0, 26, 6, 4), room('Garage', 0, 30, 11, 22),
        room('Mudroom', 11, 38, 11, 6), room('Storage', 11, 44, 11, 8),
      ], 'Entry~Great room;Entry~Stair hall;Great room~Dining;Dining~Kitchen;Stair hall|Powder;Stair hall~Service hall;Service hall|Garage;Kitchen|Mudroom;Mudroom|Garage;Mudroom|Storage'),
      floor('Upper', [
        room('Bedroom 2', 0, 0, 11, 11), room('Bedroom 3', 11, 0, 11, 11),
        room('Upper hall', 6, 11, 16, 5), room('Stair hall', 0, 11, 6, 15),
        room('Hall bath', 6, 16, 8, 10, 'full-bath'), room('Laundry', 14, 16, 8, 10),
        room('Suite vestibule', 0, 26, 8, 5), room('Primary bath', 8, 26, 8, 5),
        room('Dressing', 16, 26, 6, 5), room('Primary bedroom', 0, 31, 22, 14),
      ], 'Stair hall~Upper hall;Upper hall|Bedroom 2;Upper hall|Bedroom 3;Upper hall|Hall bath;Upper hall|Laundry;Stair hall~Suite vestibule;Suite vestibule|Primary bedroom;Primary bedroom|Primary bath;Primary bedroom|Dressing'),
    ],
  },
];
