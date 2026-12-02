import type { HomeDesign, Level, Room } from './originalDesigns';

const room = (name: string, x: number, y: number, w: number, d: number, program?: Room['program']): Room =>
  ({ name, rect: [x, y, w, d], ...(program ? { program } : {}) });
const floor = (name: string, rooms: Room[], links: string): Level =>
  ({ name, rooms, links: links.split(';') });

export const SUBURBAN_DESIGN_IDS = ['tn-stonegate-two-story-v1', 'tn-willowbend-ranch-v1'] as const;

/** Original dimensioned feasibility geometry, not independently verified or construction drawings. */
export const SUBURBAN_DESIGNS: HomeDesign[] = [
  {
    id: SUBURBAN_DESIGN_IDS[0], name: 'Stonegate Two-Story', setting: 'Suburban collection · classic two-story',
    description: 'A brick garage wing sits beside a taller, lap-sided main house. A front study and a separate drop zone keep the open kitchen, dining and great room clear of daily traffic.',
    access: 'Two-car front garage opens into a mudroom. A separate covered front entry leads to the foyer, with dining opening onto a covered rear porch.',
    parking: 'front', cars: 2, palette: ['#e6ded0', '#f4eee2', '#394544'],
    entryDoor: '#594737', windowFrame: '#373531', heights: [10, 9],
    volumes: [
      { rect: [0, 0, 22, 46], first: 0, count: 1, ridge: 'depth', pitch: 6, finish: 'brick' },
      { rect: [22, 0, 24, 46], first: 0, count: 2, ridge: 'depth', pitch: 8, finish: 'lap' },
    ],
    porches: [{ rect: [22, -6, 10, 6], finish: 'metal' }, { rect: [1, 46, 28, 9], finish: 'metal' }],
    doors: [
      { room: 'Foyer', face: 'front', at: 26.5, width: 3.5, kind: 'entry' },
      { room: 'Garage', face: 'front', at: 11, width: 16, kind: 'garage' },
      { room: 'Dining', face: 'back', at: 11, width: 7, kind: 'garden' },
    ],
    facadeWindows: [
      { level: 0, face: 'front', at: 35, width: 3, sill: 2.25, head: 8 },
      { level: 0, face: 'front', at: 42, width: 3, sill: 2.25, head: 8 },
      { level: 1, face: 'front', at: 27.5, width: 5, sill: 2, head: 7.4 },
      { level: 1, face: 'front', at: 39.5, width: 5, sill: 2, head: 7.4 },
    ],
    levels: [
      floor('Main', [
        room('Garage', 0, 0, 22, 24), room('Laundry', 0, 24, 8, 10), room('Mudroom', 8, 24, 8, 10),
        room('Pantry', 16, 24, 6, 10), room('Dining', 0, 34, 22, 12),
        room('Foyer', 22, 0, 9, 12), room('Study', 31, 0, 15, 12),
        room('Entry hall', 22, 12, 9, 9), room('Powder', 31, 12, 7, 9), room('Mechanical', 38, 12, 8, 9),
        room('Stair hall', 22, 21, 7, 13), room('Great room', 29, 21, 17, 13), room('Kitchen', 22, 34, 24, 12),
      ], 'Foyer~Entry hall;Foyer|Study;Entry hall|Powder;Entry hall~Stair hall;Stair hall~Great room;Great room|Mechanical;Great room~Kitchen;Kitchen~Dining;Dining|Mudroom;Dining|Pantry;Mudroom|Garage;Mudroom|Laundry'),
      floor('Upper', [
        room('Bedroom 2', 22, 0, 12, 15), room('Bedroom 3', 34, 0, 12, 15),
        room('Upper landing', 22, 15, 17, 6), room('Hall bath', 39, 15, 7, 6, 'full-bath'),
        room('Stair hall', 22, 21, 7, 13), room('Bedroom 4', 29, 21, 17, 13),
        room('Primary bedroom', 22, 34, 15, 12), room('Primary bath', 37, 34, 9, 7), room('Dressing', 37, 41, 9, 5),
      ], 'Stair hall~Upper landing;Upper landing|Bedroom 2;Upper landing|Bedroom 3;Upper landing|Bedroom 4;Upper landing|Hall bath;Stair hall|Primary bedroom;Primary bedroom|Primary bath;Primary bedroom|Dressing'),
    ],
  },
  {
    id: SUBURBAN_DESIGN_IDS[1], name: 'Willowbend Courtyard Ranch', setting: 'Suburban collection · single-level courtyard ranch',
    description: 'A shallow entry court, masonry garage wing and long low roof give this ranch a quiet street face. The living rooms open to a rear covered porch, away from the front bedrooms.',
    access: 'The two-car garage has a separate mudroom entrance. A dedicated walk reaches the recessed front porch and the kitchen and dining open to the back garden.',
    parking: 'front', cars: 2, palette: ['#d5d2c2', '#f4eee1', '#796a53'],
    entryDoor: '#705943', windowFrame: '#423b36', heights: [10],
    volumes: [
      { rect: [0, 0, 22, 56], first: 0, count: 1, ridge: 'hip', pitch: 6, finish: 'brick' },
      { rect: [22, 4, 30, 52], first: 0, count: 1, ridge: 'depth', pitch: 5, finish: 'lap' },
    ],
    porches: [{ rect: [22, -3, 11, 7], finish: 'metal' }, { rect: [24, 56, 25, 9], finish: 'metal' }],
    doors: [
      { room: 'Foyer', face: 'front', at: 27, width: 3.5, kind: 'entry' },
      { room: 'Garage', face: 'front', at: 11, width: 16, kind: 'garage' },
      { room: 'Dining', face: 'back', at: 29, width: 7, kind: 'garden' },
    ],
    facadeWindows: [
      { level: 0, face: 'front', at: 36, width: 2.7, sill: 2.4, head: 7.9 },
      { level: 0, face: 'front', at: 42, width: 2.7, sill: 2.4, head: 7.9 },
      { level: 0, face: 'front', at: 48, width: 2.7, sill: 2.4, head: 7.9 },
    ],
    levels: [floor('Main', [
      room('Garage', 0, 0, 22, 24), room('Laundry', 0, 24, 8, 10), room('Mudroom', 8, 24, 8, 10),
      room('Mechanical', 16, 24, 6, 10), room('Primary bedroom', 0, 34, 15, 14),
      room('Suite hall', 15, 34, 7, 14), room('Dressing', 0, 48, 8, 8), room('Primary bath', 8, 48, 14, 8),
      room('Foyer', 22, 4, 10, 12), room('Bedroom 2', 32, 4, 20, 12),
      room('Bedroom hall', 22, 16, 30, 4), room('Main hall', 22, 20, 5, 12),
      room('Bedroom 3', 27, 20, 14, 12), room('Hall bath', 41, 20, 11, 12, 'full-bath'),
      room('Great room', 22, 32, 30, 12), room('Dining', 22, 44, 16, 12), room('Kitchen', 38, 44, 14, 12),
    ], 'Foyer~Bedroom hall;Bedroom hall|Bedroom 2;Bedroom hall|Bedroom 3;Bedroom hall|Hall bath;Bedroom hall~Main hall;Main hall~Great room;Great room~Dining;Dining~Kitchen;Great room|Suite hall;Suite hall|Primary bedroom;Primary bedroom|Dressing;Suite hall|Primary bath;Suite hall|Mechanical;Mechanical|Mudroom;Mudroom|Garage;Mudroom|Laundry')],
  },
];
