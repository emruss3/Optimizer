import { describe, expect, it } from 'vitest';
import { collectOmHomeMedia, designIdsFromElements, placedOmHomeRefs } from './omMedia';
import { floorPlanSvg } from './floorPlanSvg';
import { findHome } from '../housing/originalDesigns';
import { buildOmDeckModel } from './deckModel';
import { homePlanAccessClearances, planRoomFittings } from './homePlanFixtures';
import { wallsFor } from '../housing/drawings';

describe('floorPlanSvg', () => {
  it('renders a schematic SVG for a catalogue home', () => {
    const home = findHome('tn-court-cottage-v1')!;
    const svg = floorPlanSvg(home, 0);
    expect(svg).toBeTruthy();
    expect(svg!).toContain('<svg');
    expect(svg!).toContain('Court Cottage');
    expect(svg!).toContain('STREET FACE');
  });
});

describe('collectOmHomeMedia', () => {
  it('builds floor plans and elevations for photoreal catalogue ids', () => {
    const { floorPlans, elevations } = collectOmHomeMedia({
      designIds: ['tn-court-cottage-v1', 'tn-court-cottage-v1', 'unknown-id'],
    });
    expect(floorPlans.length).toBeGreaterThanOrEqual(1);
    expect(floorPlans[0]!.svg).toContain('<svg');
    expect(elevations.some(e => /elevation-front/.test(e.src))).toBe(true);
  });

  it('uses only committed placement revisions and never substitutes an unavailable one', () => {
    const id = 'tn-west-heiman-e2-study-v1';
    const refs = placedOmHomeRefs([
      { properties: { housingDesignId: id, housingAssetVersion: '2', housingPlacementStatus: 'placed' } },
      { properties: { housingDesignId: id, housingAssetVersion: '999', housingPlacementStatus: 'placed' } },
      { properties: { housingDesignId: 'tn-alley-row-v1', housingPlacementStatus: 'placed', housingNeedsRecheck: true } },
      { properties: { housingDesignId: 'tn-court-cottage-v1', housingPlacementStatus: 'placed', housingPlacementKind: 'recorded' } },
    ]);
    expect(refs.map(r => r.revision)).toEqual(['2', '999']);
    const pack = collectOmHomeMedia({ designs: refs });
    expect(pack.floorPlans).toHaveLength(3);
    expect(pack.floorPlans.every(p => p.home?.id === id + '@2')).toBe(true);
  });

  it('reads unique design ids from elements', () => {
    expect(designIdsFromElements([
      { properties: { housingDesignId: 'tn-court-cottage-v1' } },
      { properties: { housingDesignId: 'tn-court-cottage-v1' } },
      { properties: { housingDesignId: 'tn-lantern-narrow-v1' } },
      { properties: {} },
    ])).toEqual(['tn-court-cottage-v1', 'tn-lantern-narrow-v1']);
  });
});

describe('all furnished single-family floors in the OM appendix',()=>{
  it('shows E2 levels in one row, with schematic stair runs and room fittings',()=>{
    const house=findHome('tn-west-heiman-e2-study-v1')!;
    const collected=collectOmHomeMedia({designIds:[house.id]});
    expect(collected.floorPlans.map(p=>p.home?.level)).toEqual([0,1,2]);
    const [a,b,c]=collected.floorPlans.map(p=>p.svg);
    for(const [s,d] of [[a,'UP'],[b,'UP / DN'],[c,'DN']]){
      expect(s).toContain('data-fixture="stair"');
      expect(s).toContain(`>${d} · schematic stair run`);
    }
    expect(a).toContain('data-fixture="bed"');
    expect(b).toContain('data-fixture="kitchen-cabinet"');
    expect(b).toContain('data-fixture="dining-table"');
    expect(b).toContain('data-fixture="sofa"');
    expect(c).toContain('data-fixture="vanity"');
    expect(new Set(collected.floorPlans.map(p=>p.svg.match(/viewBox="([^"]+)"/)?.[1])).size).toBe(1);
  });

  it('does not clip later floors when several home types are selected',()=>{
    const designIds=['tn-west-heiman-e2-study-v1','tn-west-heiman-b2-study-v1','tn-west-heiman-f2-study-v1'];
    const media=collectOmHomeMedia({designIds});
    const deck=buildOmDeckModel({audience:'lp',address:'Homes',schemeName:'Test',revision:null,zoning:null,acres:null,financials:null,...media});
    const floors=deck.slides.filter(s=>s.kind==='floor_plans');
    expect(floors).toHaveLength(3);
    expect(floors.map(s=>s.plates?.length)).toEqual([3,3,3]);
    expect(floors.every(s=>new Set(s.prims?.filter(p=>p.t==='img').map(p=>p.y)).size===1)).toBe(true);
  });

  it('keeps the E2 living floor furnishings inside rooms and away from door approaches',()=>{
    const home=findHome('tn-west-heiman-e2-study-v1')!;
    const rooms=home.levels[1]!.rooms;
    const accesses=homePlanAccessClearances(wallsFor(home,1));
    for(const room of rooms)for(const {rect:[x,y,w,d]} of planRoomFittings(room,accesses)){
      const [rx,ry,rw,rd]=room.rect;
      expect(x).toBeGreaterThanOrEqual(rx);
      expect(y).toBeGreaterThanOrEqual(ry);
      expect(x+w).toBeLessThanOrEqual(rx+rw);
      expect(y+d).toBeLessThanOrEqual(ry+rd);
      expect(accesses.some(([ax,ay,aw,ad])=>x<ax+aw&&ax<x+w&&y<ay+ad&&ay<y+d)).toBe(false);
    }
  });
});
