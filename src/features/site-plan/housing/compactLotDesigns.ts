import type { Door, HomeDesign, Level, Room, Volume } from './originalDesigns';

// Original feasibility plans. Coordinates are feet at the exterior wall, not finished interior clear dimensions.
const room = (name: string, x: number, y: number, width: number, depth: number): Room => ({ name, rect: [x, y, width, depth], ...(name === 'Shared bath' ? { program: 'full-bath' } : {}) });
const level = (name: string, rooms: Room[], links: string): Level => ({ name, rooms, links: links.split(';') });
const door = (room: string, face: Door['face'], at: number, width: number, kind: Door['kind']): Door =>
  ({ room, face, at, width, kind });
const volume = (rect: Volume['rect'], first: number, count: number, ridge: Volume['ridge'], pitch: number, finish: Volume['finish']): Volume =>
  ({ rect, first, count, ridge, pitch, finish });

export const COMPACT_LOT_DESIGNS: HomeDesign[] = [
  {
    id: 'tn-linden-infill-v1',
    name: 'Linden Infill',
    setting: 'Small lot · two-story detached',
    description: 'A compact brick-and-lap house with a sheltered side-by-side entry and garage, a garden-facing living room, two upstairs bedrooms and two full baths.',
    access: 'One 9 ft front garage door. The recessed entry stoop has its own path.',
    parking: 'front', cars: 1, garageDoor: 'solid-sectional',
    palette: ['#87948b', '#e7dfd0', '#333538'], windowFrame: '#343532', entryDoor: '#7c5037',
    heights: [9.5, 9], roof: 'shingle',
    exteriorDetail: { porches: ['masonry'], garage: 'dark', overhangFt: [0.85, 0.85, 0.70], joinery: 'quiet' },
    volumes: [
      volume([0, 0, 12, 34], 0, 1, 'flat', 0, 'brick'),
      volume([12, 3, 10, 31], 0, 1, 'flat', 0, 'brick'),
      volume([0, 0, 22, 34], 1, 1, 'depth', 6, 'lap'),
    ],
    porches: [{ rect: [12.6, 0, 5.8, 3], finish: 'metal' }],
    doors: [
      door('Entry', 'front', 15.7, 3, 'entry'),
      door('Garage', 'front', 6, 9, 'garage'),
      door('Living', 'back', 7, 4, 'garden'),
    ],
    facadeWindows: [
      { level: 1, face: 'front', at: 6, width: 5.4, sill: 2.5, head: 7.5 },
      { level: 1, face: 'front', at: 18.4, width: 2.2, sill: 4.2, head: 7.2 },
      { level: 0, face: 'back', at: 16.7, width: 4.5, sill: 3.1, head: 7.4 },
      { level: 1, face: 'back', at: 7, width: 5.2, sill: 2.4, head: 7.5 },
    ],
    levels: [
      level('Ground', [
        room('Garage', 0, 0, 12, 21), room('Entry', 12, 3, 10, 7),
        room('Stair hall', 12, 10, 10, 11), room('Living', 0, 21, 12, 13),
        room('Passage', 12, 21, 5.5, 6), room('Powder room', 17.5, 21, 4.5, 6),
        room('Kitchen / dining', 12, 27, 10, 7),
      ], 'Entry|Garage;Entry~Stair hall;Stair hall~Passage;Passage|Powder room;Passage~Living;Passage~Kitchen / dining;Living~Kitchen / dining'),
      level('Upper', [
        room('Primary bedroom', 0, 0, 12, 13), room('Primary bath', 12, 0, 5.5, 10), room('Walk-in closet', 17.5, 0, 4.5, 10),
        room('Stair hall', 12, 10, 10, 11), room('Linen', 0, 13, 7, 3),
        room('Shared bath', 0, 16, 7, 5), room('Bedroom hall', 7, 13, 5, 8),
        room('Bedroom 2', 0, 21, 14, 13), room('Laundry', 14, 21, 8, 6), room('Closet', 14, 27, 8, 7),
      ], 'Stair hall~Bedroom hall;Bedroom hall|Shared bath;Bedroom hall|Linen;Bedroom hall|Primary bedroom;Primary bedroom|Primary bath;Primary bath|Walk-in closet;Bedroom hall|Bedroom 2;Bedroom 2|Closet;Stair hall|Laundry'),
    ],
  },
  {
    id: 'tn-briar-court-v1',
    name: 'Briar Court',
    setting: 'Small lot · two-story detached',
    description: 'Three bedrooms upstairs and an open rear kitchen and great room below. A low porch roof, a stepped entry and contrasting limewashed brick and vertical siding give the narrow street face depth.',
    access: 'One 9 ft front garage door and a separate walk to the recessed porch.',
    parking: 'front', cars: 1, garageDoor: 'solid-sectional',
    palette: ['#78827b', '#d9ccae', '#484843'], windowFrame: '#383a36', entryDoor: '#5b452f',
    heights: [10, 9], roof: 'metal',
    exteriorDetail: { porches: ['timber'], garage: 'wood', overhangFt: [1, 0.85, 0.85], joinery: 'craft' },
    volumes: [
      volume([0, 0, 13, 38], 0, 1, 'flat', 0, 'limewash'),
      volume([13, 4, 13, 34], 0, 1, 'flat', 0, 'limewash'),
      volume([0, 0, 26, 38], 1, 1, 'hip', 5, 'board'),
    ],
    porches: [{ rect: [15, 0, 8, 4], finish: 'metal' }],
    doors: [
      door('Entry', 'front', 19.4, 3, 'entry'),
      door('Garage', 'front', 6.5, 9, 'garage'),
      door('Great room', 'back', 8.5, 5, 'garden'),
    ],
    facadeWindows: [
      { level: 1, face: 'front', at: 6.8, width: 6.5, sill: 2.5, head: 7.6 },
      { level: 1, face: 'front', at: 18.8, width: 2.4, sill: 4.1, head: 7.3 },
      { level: 0, face: 'back', at: 20.4, width: 5.7, sill: 3.0, head: 7.8 },
      { level: 1, face: 'back', at: 6.5, width: 4.7, sill: 2.45, head: 7.35 },
      { level: 1, face: 'back', at: 20.0, width: 4.7, sill: 2.45, head: 7.35 },
    ],
    levels: [
      level('Ground', [
        room('Garage', 0, 0, 13, 22), room('Entry', 13, 4, 13, 6), room('Stair hall', 13, 10, 8, 12),
        room('Powder room', 21, 10, 5, 6), room('Pantry', 21, 16, 5, 6),
        room('Great room', 0, 22, 14, 16), room('Kitchen / dining', 14, 22, 12, 16),
      ], 'Entry|Garage;Entry~Stair hall;Stair hall|Powder room;Kitchen / dining|Pantry;Stair hall~Kitchen / dining;Kitchen / dining~Great room'),
      level('Upper', [
        room('Primary bedroom', 0, 0, 13, 15), room('Primary bath', 13, 0, 8, 10), room('Walk-in closet', 21, 0, 5, 10),
        room('Stair hall', 13, 10, 8, 12), room('Laundry', 21, 10, 5, 12),
        room('Shared bath', 0, 15, 7, 7), room('Bedroom hall', 7, 15, 6, 7),
        room('Bedroom 2', 0, 22, 13, 16), room('Bedroom 3', 13, 22, 13, 16),
      ], 'Stair hall~Bedroom hall;Bedroom hall|Shared bath;Bedroom hall|Primary bedroom;Primary bedroom|Primary bath;Primary bath|Walk-in closet;Bedroom hall|Bedroom 2;Stair hall|Bedroom 3;Stair hall|Laundry'),
    ],
  },
  {
    id: 'tn-elm-bend-v1',
    name: 'Elm Bend',
    setting: 'Shallow lot · two-story detached',
    description: 'A wider but shallower three-bedroom home. The split-gable front separates a two-car garage from a covered entry, and a kitchen and great room face the rear garden.',
    access: 'A 16 ft front garage door with a separate covered entry and walk.',
    parking: 'front', cars: 2, garageDoor: 'solid-sectional',
    palette: ['#a9a49a', '#ebe2d1', '#4c4740'], windowFrame: '#453e35', entryDoor: '#85573c',
    heights: [9.5, 9], roof: 'shingle',
    exteriorDetail: { porches: ['square'], garage: 'painted', overhangFt: [1.0, 1.2], joinery: 'craft' },
    volumes: [
      volume([0, 0, 21, 30], 0, 2, 'depth', 5, 'brick'),
      volume([21, 0, 16, 30], 0, 2, 'depth', 7, 'lap'),
    ],
    porches: [{ rect: [23, -4, 9, 4], finish: 'metal' }],
    doors: [
      door('Entry', 'front', 26.5, 3, 'entry'),
      door('Garage', 'front', 10.5, 16, 'garage'),
      door('Kitchen / dining', 'back', 31.8, 4, 'garden'),
    ],
    facadeWindows: [
      { level: 1, face: 'front', at: 5.8, width: 4.5, sill: 2.8, head: 7.4 },
      { level: 1, face: 'front', at: 18.8, width: 2.0, sill: 4.1, head: 7.1 },
      { level: 1, face: 'front', at: 29.4, width: 6.5, sill: 2.55, head: 7.65 },
      { level: 0, face: 'back', at: 24.8, width: 4.8, sill: 3.1, head: 7.4 },
      { level: 1, face: 'back', at: 24.4, width: 5.1, sill: 2.6, head: 7.35 },
    ],
    levels: [
      level('Ground', [
        room('Garage', 0, 0, 21, 21), room('Entry', 21, 0, 11, 9),
        room('Powder room', 32, 0, 5, 6), room('Coat closet', 32, 6, 5, 3),
        room('Great room', 21, 9, 16, 13), room('Kitchen / dining', 21, 22, 16, 8),
        room('Stair hall', 0, 21, 12, 9), room('Mud hall', 12, 21, 9, 9),
      ], 'Entry|Powder room;Entry|Coat closet;Entry|Garage;Entry~Great room;Great room~Kitchen / dining;Kitchen / dining~Mud hall;Garage|Mud hall;Mud hall~Stair hall'),
      level('Upper', [
        room('Bedroom 2', 0, 0, 12, 12), room('Bedroom 3', 0, 12, 12, 9),
        room('Stair hall', 0, 21, 12, 9), room('Bedroom hall', 12, 0, 5, 30),
        room('Primary bath', 17, 0, 7, 8), room('Walk-in closet', 17, 8, 7, 8),
        room('Primary bedroom', 24, 0, 13, 16), room('Shared bath', 17, 16, 7, 7),
        room('Suite vestibule', 24, 16, 5, 7), room('Laundry', 29, 16, 8, 7), room('Loft', 17, 23, 20, 7),
      ], 'Stair hall~Bedroom hall;Bedroom hall|Bedroom 2;Bedroom hall|Bedroom 3;Bedroom hall|Shared bath;Bedroom hall~Loft;Loft|Laundry;Primary bedroom|Primary bath;Primary bedroom|Walk-in closet;Loft~Suite vestibule;Suite vestibule|Primary bedroom'),
    ],
  },
];
