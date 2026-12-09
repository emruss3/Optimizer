import { describe, expect, it } from 'vitest';
import { PORTFOLIO_FLOOR_PLANS, type Box } from './portfolioFloorPlans';
import { findHome } from './originalDesigns';
import { sharedEdge } from './PortfolioPlanDiagram';
import { PORTFOLIO_PLACEMENT_DESIGNS } from './portfolioPlacement';

const contains = ([x,y,X,Y]: Box,[a,b,A,B]: Box) => a>=x && b>=y && A<=X && B<=Y;
const overlaps = (a: Box,b: Box) =>
  Math.min(a[2],b[2])-Math.max(a[0],b[0])>.01 && Math.min(a[3],b[3])-Math.max(a[1],b[1])>.01;

describe('exterior-linked schematic floor plans', () => {
  it('has two-level layouts for the revised Middle Tennessee exteriors', () => {
    expect(Object.keys(PORTFOLIO_FLOOR_PLANS).sort()).toEqual(['br01','br02','fr01','fr02','ga01','ga02','gh01','gh02','mj01','mj02']);
  });
  it.each(Object.entries(PORTFOLIO_FLOOR_PLANS))('%s has a contained, non-overlapping connected room layout', (id, study) => {
    if (!study) throw Error(id);
    for (const floor of study.floors) {
      const roomMap=new Map(floor.rooms.map(room => [room[0],room]));
      expect(roomMap.size).toBe(floor.rooms.length);
      for (const [i,[n,b]] of floor.rooms.entries()) {
        expect(floor.shell.some(s=>contains(s,b)), n).toBe(true);
        for (const [m,c] of floor.rooms.slice(i+1)) expect(overlaps(b,c), `${n} overlaps ${m}`).toBe(false);
      }
      for (const [a,b] of floor.links) {
        expect(roomMap.has(a) && roomMap.has(b),`${a} / ${b}`).toBe(true);
        expect(sharedEdge(roomMap.get(a)![1],roomMap.get(b)![1]),`${a} / ${b}`).not.toBeNull();
      }
      const visited=new Set([floor.rooms[0]![0]]);
      for (let i=0;i<floor.rooms.length;i++) for (const [a,b] of floor.links) {
        if (visited.has(a)||visited.has(b)) { visited.add(a); visited.add(b); }
      }
      expect(Array.from(roomMap.keys()).filter(n=>!visited.has(n))).toEqual([]);
      for (const cut of floor.openings) {
        // A modeled sidelight or a partially screened pane can be narrower than a door.
        expect(cut.x2-cut.x1).toBeGreaterThan(cut.kind==='window' ? 1 : 2);
        expect(floor.rooms.some(([,b])=>cut.axis === 'y'
          ? (cut.y===b[0] || cut.y===b[2]) && cut.x1>=b[1] && cut.x2<=b[3]
          : (cut.y===b[1] || cut.y===b[3]) && cut.x1>=b[0] && cut.x2<=b[2]), JSON.stringify(cut)).toBe(true);
      }
    }
    const [a,b]=study.floors;
    expect(a.rooms.find(r=>r[2]==='stair')?.[1]).toEqual(b.rooms.find(r=>r[2]==='stair')?.[1]);
  });
  it.each([['ga02',0],['mj02',1]])('draws %s with its intended primary level and real garage/entry', (slug, mainBedrooms) => {
    const study=PORTFOLIO_FLOOR_PLANS[slug]!;
    expect(study.floors[0].rooms.filter(r=>r[2]==='sleep')).toHaveLength(mainBedrooms);
    expect(study.floors[1].rooms.filter(r=>r[2]==='sleep')).toHaveLength(4-mainBedrooms);
    expect(study.floors[0].links.some(([a,b])=>a==='Two-car garage'||b==='Two-car garage')).toBe(true);
    expect(study.floors[0].openings.filter(o=>o.kind==='garage')).toHaveLength(1);
    expect(study.floors[0].openings.filter(o=>o.kind==='entry')).toHaveLength(2);
  });
  it.each(['br02','ga01'])('%s aligns original plan garage, overhead threshold, and side court with placed revision', slug => {
    const plan = PORTFOLIO_FLOOR_PLANS[slug]!;
    const home = PORTFOLIO_PLACEMENT_DESIGNS.find(h => h.exteriorAsset?.slug === slug)!;
    const [ax,ay,w,d] = home.exteriorAsset!.court!.apron;
    const floor = plan.floors[0];
    const garage = floor.accessory![0]!;
    const vehicle = home.exteriorAsset!.garage[0]!;
    const [x,y] = vehicle.at;
    expect(plan.revision.toString()).toBe(home.modelRevision);
    expect(floor.courts).toEqual([[ax,ay,ax+w,ay+d]]);
    const [gx,gy,gw,gd] = home.volumes[home.volumes.length - 1]!.rect;
    expect(garage.box).toEqual([gx,gy,gx+gw,gy+gd]);
    expect(garage.openings).toContainEqual({kind:'garage',axis:'y',y:x,x1:y-vehicle.width/2,x2:y+vehicle.width/2});
    expect(floor.openings.some(o => o.kind === 'entry' && o.rear)).toBe(true);
  });
  it('places both Dogwood garage doors into the garage, without suggesting parking in the other concepts', () => {
    expect(PORTFOLIO_FLOOR_PLANS.mj01!.floors[0].openings.filter(o=>o.kind==='garage')).toHaveLength(2);
    expect(PORTFOLIO_FLOOR_PLANS.mj01!.floors[0].links).toContainEqual(['Mudroom','Two-car garage']);
    expect(['br01','fr01','fr02'].flatMap(slug=>PORTFOLIO_FLOOR_PLANS[slug]!.floors[0].openings).some(o=>o.kind==='garage')).toBe(false);
  });
  it('schedules Lockwood’s rear kitchen entry and keeps six rear panes at their model positions', () => {
    const study = PORTFOLIO_FLOOR_PLANS.br01!;
    const [main, upper] = study.floors;
    expect(study.revision).toBe(6);
    expect(main.openings).toContainEqual({kind:'entry',x1:42.43,x2:48.18,y:-.9});
    expect(main.openings).toContainEqual({kind:'window',x1:1.55,x2:4,y:0});
    expect(main.openings).toContainEqual({kind:'window',x1:73.9,x2:75.94,y:4.1});
    expect(main.openings).toContainEqual({ kind: 'entry', x1: 42.6, x2: 46.2, y: 36.1, rear: true });
    for (const floor of [main, upper]) {
      expect(floor.openings.filter(o => o.kind === 'window' && o.y > 30).map(o => o.y)).toEqual([31, 36.1, 38.15]);
    }
  });
  it('draws both modeled Conar entries and two suites on the main floor', () => {
    const study = PORTFOLIO_FLOOR_PLANS.fr01!;
    const [main, upper] = study.floors;
    expect(study.revision).toBe(5);
    expect(upper.openings).toContainEqual({ kind: 'window', x1: 26.9, x2: 29.2, y: -1.15 });
    expect(main.openings.filter(o => o.kind === 'entry')).toEqual([
      { kind: 'entry', x1: 29.65, x2: 33.45, y: -1.15 },
      { kind: 'entry', x1: 20, x2: 23.55, y: 41, rear: true },
    ]);
    expect(main.rooms.filter(room => room[2] === 'sleep').map(room => room[0])).toEqual(['Guest suite', 'Primary bedroom']);
    expect(upper.rooms.filter(room => room[2] === 'sleep').map(room => room[0])).toEqual(['Bedroom 3', 'Bedroom 5', 'Bedroom 4']);
  });
  it('matches Warwick’s inward-facing garage and the measured turning court', () => {
    const home = findHome('tn-middle-gh01-v1')!;
    const layout = PORTFOLIO_FLOOR_PLANS.gh01!;
    expect(home.modelRevision).toBe(String(layout.revision));
    expect(home.parking).toBe('side');
    const openings = layout.floors[0].openings.filter(o => o.kind === 'garage');
    expect(openings).toHaveLength(1);
    const {x1,x2,y,axis} = openings[0]!;
    expect(axis).toBe('y');
    const [vehicle] = home.exteriorAsset!.garage;
    expect(vehicle!.at[0]).toBeCloseTo(y);
    expect(vehicle!.at[1]).toBeCloseTo((x1+x2)/2);
    expect(vehicle!.width).toBeCloseTo(x2-x1);
    expect(vehicle!.face).toBe('left');
    const [cx,cy,cw,cd]=home.exteriorAsset!.court!.apron;
    layout.floors[0].courts![0]!.forEach((v,i) => expect(v).toBeCloseTo([cx,cy,cx+cw,cy+cd][i]!));
    expect(layout.floors[0].links).toContainEqual(['Mudroom','Attached two-car garage']);
    expect(layout.floors.map(f => f.rooms.filter(([, , kind]) => kind === 'sleep').length)).toEqual([2,3]);
  });
  it('keeps modeled main entries on the original studies', () => {
    expect(['br01','fr02','mj01'].every(slug=>PORTFOLIO_FLOOR_PLANS[slug]!.floors[0].openings.some(o=>o.kind==='entry'))).toBe(true);
  });
});

it('draws the projecting Dogwood bay and recessed stair on their actual wall datums', () => {
  const [entry, upper] = PORTFOLIO_FLOOR_PLANS.mj01!.floors;
  const leftBay = upper.rooms.find(([label])=>label==='Bedroom 2')![1];
  const stairBay = upper.rooms.find(([label])=>label==='Front study loft')![1];
  const mainBay = entry.rooms.find(([label])=>label==='Front study')![1];
  expect(mainBay[1] - leftBay[1]).toBeCloseTo(2.7);
  expect(stairBay[1] - leftBay[1]).toBeCloseTo(4.7);
  expect(upper.openings).toEqual(expect.arrayContaining([
    expect.objectContaining({kind:'window',y:leftBay[1]}),
    expect.objectContaining({kind:'window',y:stairBay[1]}),
  ]));
});

describe('recreated reference programs', () => {
  it.each([
    ['fr01', 2, 3], ['fr02', 1, 3], ['ga01', 1, 2], ['ga02', 0, 4],
    ['gh01', 2, 3], ['mj01', 1, 3], ['mj02', 1, 3],
  ] as const)('keeps %s bedroom placement and glazing on the modeled envelope', (slug, main, upper) => {
    const plan = PORTFOLIO_FLOOR_PLANS[slug]!;
    expect(plan.floors.map(f => f.rooms.filter(([, , kind]) => kind === 'sleep').length)).toEqual([main, upper]);
    for (const floor of plan.floors) {
      for (const [name,[x,y,X,Y],kind] of floor.rooms) {
        if (kind!=='sleep') continue;
        expect(floor.openings.some(o => o.kind==='window' && (o.axis==='y'
          ? (o.y===x || o.y===X) && o.x1>=y && o.x2<=Y
          : (o.y===y || o.y===Y) && o.x1>=x && o.x2<=X)), name).toBe(true);
      }
    }
  });

  it('gives the Gladeview owner’s suite rear glazing and the study the source-inspired front bay', () => {
    const [main] = PORTFOLIO_FLOOR_PLANS.mj02!.floors;
    expect(main.rooms.find(([name])=>name==='Rear primary')?.[1]).toEqual([2,27,14,42]);
    expect(main.rooms.find(([name])=>name==='Street study')?.[1][1]).toBe(-.97);
  });
});
