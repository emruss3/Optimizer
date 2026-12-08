import { describe, expect, it } from 'vitest';
import { PORTFOLIO_FLOOR_PLANS } from './portfolioFloorPlans';
import { PORTFOLIO_PLACEMENT_DESIGNS } from './portfolioPlacement';
import { measureStudyFloor, planArea, planWalls, portfolioMeasurement } from './portfolioMeasurement';

describe('revision-linked wall and floor-area ledger', () => {
  it('unions overlapping rooms and subtracts only open-air and unheated areas', () => {
    const floor = measureStudyFloor({
      label:'Floor',
      shell:[[0,0,20,20],[10,10,30,20]],
      porch:[[0,0,3,5],[12,20,16,26]],
      rooms:[['Garage',[10,0,20,10],'garage']],
      openings:[],links:[],
    });
    expect(floor.enclosedSf).toBe(485);
    expect(floor.conditionedSf).toBe(385);
    expect(floor.garageSf).toBe(100);
    expect(floor.outdoorSf).toBe(39);
    expect(planArea([[0,0,10,10],[0,0,10,10]])).toBe(100);
    expect(planWalls([[0,0,10,10],[10,0,20,10]])).toHaveLength(4);
    expect(planWalls([[0,0,10,10],[10,0,20,10]]).map(w=>w.lengthFt).sort()).toEqual([10,10,20,20]);
  });

  it.each(PORTFOLIO_PLACEMENT_DESIGNS)('measures $name by exact revision and reconciles all enclosed areas', home => {
    const takeoff=portfolioMeasurement(home);
    expect(takeoff?.revision).toBe(home.modelRevision);
    if (!takeoff) throw Error('missing paired plan');
    expect(takeoff.conditionedSf).toBeGreaterThan(900);
    expect(takeoff.floors).toHaveLength(home.levels.length);
    expect(takeoff.floors.every(f=>f.walls.length>=4 && !f.unregisteredOpenings.length)).toBe(true);
    expect(takeoff.footprintDifferenceSf).toBeLessThan(.5);
    expect(takeoff.enclosedHouseSf).toBeCloseTo(takeoff.conditionedSf+takeoff.attachedGarageSf+takeoff.otherUnconditionedSf);
    expect(takeoff.totalEnclosedSf).toBeCloseTo(takeoff.enclosedHouseSf+takeoff.detachedGarageSf);
    expect(portfolioMeasurement({...home,modelRevision:'99'})).toBeNull();
    if (home.exteriorAsset?.detachedGarage) {
      const garage = PORTFOLIO_FLOOR_PLANS[home.exteriorAsset.slug]!.floors[0].accessory![0]!;
      const [x,y,w,d] = home.volumes[home.volumes.length - 1]!.rect;
      expect(garage.box).toEqual([x,y,x+w,y+d]);
      expect(takeoff.detachedGarageSf).toBeCloseTo(w*d);
      for (const vehicle of home.exteriorAsset.garage) {
        const side=vehicle.face==='left' || vehicle.face==='right';
        const [fixed, center]= side ? vehicle.at : [vehicle.at[1],vehicle.at[0]];
        expect(garage.openings).toContainEqual(expect.objectContaining({
          kind:'garage', y:fixed, x1:center-vehicle.width/2, x2:center+vehicle.width/2,
        }));
      }
    }

  });
});
