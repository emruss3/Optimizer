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
