import { describe, expect, it } from 'vitest';
import type { Element } from '../../../engine/types';
import { createGroundFrame, pointInPolygon } from '../scene/frame';
import { findAuthoredHome } from '../scene/homeRenderIdentity';
import { commitConcept } from './carry';
import { PORTFOLIO_FLOOR_PLANS } from './portfolioFloorPlans';
import { portfolioPlacementId } from './portfolioPlacement';

const frame = createGroundFrame(-9679825, 4334090);

function rect(
  id: string, type: Element['type'], x: number, y: number, w: number, d: number,
  properties: Element['properties'] = {},
): Element {
  const corners = [[x,y],[x+w,y],[x+w,y+d],[x,y+d],[x,y]].map(p=>frame.fromFeet(p));
  return {
    id, name: id, type, properties, geometry: { type:'Polygon', coordinates:[corners] },
    metadata: { createdAt: '2026-12-07T00:00:00Z', updatedAt: '2026-12-07T00:00:00Z', source: 'imported' },
  };
}

describe('Station Creek and Gladeview exact placement revisions', () => {
  it('keeps real upper wall steps, the exact old garage pin, and saved revision 2 placements', () => {
    const id=portfolioPlacementId('ga02')!;
    const active=findAuthoredHome(id)!;
    const archived=findAuthoredHome(id,'2')!;
    expect(active.modelRevision).toBe('6');
    expect(findAuthoredHome(id,'4')?.exteriorAsset?.sha256).not.toBe(active.exteriorAsset?.sha256);
    expect(active.exteriorAsset?.sha256).not.toBe(archived.exteriorAsset?.sha256);
    expect(active.exteriorAsset?.garage).toEqual(archived.exteriorAsset?.garage);
    expect(active.exteriorAsset?.entry).toEqual(archived.exteriorAsset?.entry);
    expect(active.exteriorAsset?.screen).toEqual(archived.exteriorAsset?.screen);
    expect(PORTFOLIO_FLOOR_PLANS.ga02!.floors[1].openings.slice(0,3).map(o=>o.y)).toEqual([0,-2.65,-1.75]);
  });
  it.each(['ga02','mj02'])('%s keeps the archived mesh and aligns the new floor plan with its curb approach', slug => {
    const id=portfolioPlacementId(slug)!;
    const home=findAuthoredHome(id)!;
    const garage=home.exteriorAsset!.garage[0]!;
    const plan=PORTFOLIO_FLOOR_PLANS[slug]!;
    const opening=plan.floors[0].openings.find(o=>o.kind==='garage')!;
    expect(findAuthoredHome(id,'1')?.exteriorAsset?.sha256).not.toEqual(home.exteriorAsset?.sha256);
    expect(home.modelRevision).toBe(String(plan.revision));
    const v3 = findAuthoredHome(id,'3')!;
    expect(v3.modelRevision).toBe('3');
    expect(v3.exteriorAsset?.garage).toEqual(home.exteriorAsset?.garage);
    expect(v3.exteriorAsset?.entry).toEqual(home.exteriorAsset?.entry);
    expect(v3.exteriorAsset?.screen).toEqual(home.exteriorAsset?.screen);
    expect(v3.exteriorAsset?.sha256).not.toBe(home.exteriorAsset?.sha256);
    expect(plan.floors.every(f => f.openings.some(o => o.axis === 'y'))).toBe(true);
    expect(plan.floors[0].openings.find(o=>o.rear && o.kind==='entry')?.motion).toBe('slide');
    expect((opening.x1+opening.x2)/2).toBeCloseTo(garage.at[0],2);
    expect(opening.x2-opening.x1).toBeCloseTo(garage.width,2);
    expect(Math.abs(opening.y-garage.at[1])).toBeLessThan(.06);
    const lot=rect('lot','other',0,0,78,108,{homeSetbacksFt:{front:12,rear:12,side:5}});
    const house=rect('house','building',9,18,60,80,{house:true,lotId:lot.id});
    const road=rect('street','road',-8,-18,94,18);
    const result=commitConcept(id,house.id,[lot,house,road],lot.geometry,35);
    if (!result.ok) throw Error(result.reason);
    const selected=result.elements.find(e=>e.id===house.id)!;
    expect(selected.properties.housingAssetVersion).toBe(home.modelRevision);
    if (slug === 'mj02') {
      const archive = findAuthoredHome(id, '2')!;
      expect(archive.modelRevision).toBe('2');
      expect(archive.exteriorAsset?.garage).toEqual(home.exteriorAsset?.garage);
      expect(archive.exteriorAsset?.entry).toEqual(home.exteriorAsset?.entry);
      expect(archive.exteriorAsset?.sha256).not.toBe(home.exteriorAsset?.sha256);
    }
    const drives=result.elements.filter(e=>e.name==='Driveway');
    expect(drives).toHaveLength(1);
    const rings=drives[0]!.geometry.coordinates.map(r=>r.map(p=>frame.toFeet(p)));
    const start=frame.toFeet(selected.properties.homeOrigin as number[]);
    const side=frame.toFeet(selected.properties.homeAxis as number[]);
    const dx=side[0]-start[0],dy=side[1]-start[1],length=Math.hypot(dx,dy);
    for (const x of [opening.x1+.12, opening.x2-.12]) {
      const y=garage.at[1]-.6;
      expect(pointInPolygon(start[0]+(dx*x-dy*y)/length,start[1]+(dy*x+dx*y)/length,rings)).toBe(true);
    }
    expect(Math.min(...rings[0]!.map(p=>p[1]))).toBeCloseTo(0,1);
  });
});
