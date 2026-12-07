import { describe, expect, it } from 'vitest';
import { portfolioGradeContact } from './portfolioGradeContact';
import type { PlacedExterior } from './portfolioExteriorMesh';

const at: PlacedExterior={id:'paddock',slug:'ga01',revision:'4',origin:[10,20],axis:[10,22]};
describe('Paddock authored porch terrain contact',()=>{
  it('bridges the downhill void in the rotated porch footprint without changing the pad',()=>{
    const pad=4;
    const ground=(x:number,y:number)=>3.26+(x-10)*.22+(y-20)*.012;
    const g=portfolioGradeContact(at,pad,ground)!;
    const positions=g.getAttribute('position');
    const normals=g.getAttribute('normal');
    expect(positions.count).toBeGreaterThan(240);
    expect(normals.count).toBe(positions.count);
    g.computeBoundingBox();
    expect(g.boundingBox?.min.x).toBeGreaterThan(9.99);
    expect(g.boundingBox?.max.x).toBeCloseTo(13.0084,3);
    expect(g.boundingBox?.min.y).toBeCloseTo(19.7897,3);
    expect(g.boundingBox?.max.y).toBeCloseTo(28.7984,3);
    expect(g.boundingBox?.max.z).toBeCloseTo(4.03048,4);
    const bottom:number[]=[];
    for(let i=0;i<positions.count;i++) {
      const z=positions.getZ(i);
      if(z<4.029) bottom.push(ground(positions.getX(i),positions.getY(i))-z);
    }
    expect(bottom.length).toBeGreaterThan(0);
    expect(bottom.every(d=>d>=.0449&&d<=.0451)).toBe(true);
    g.dispose();
  });

  it('does not add a skirt on high or already-seated grade, or modify other/missing revisions',()=>{
    expect(portfolioGradeContact(at,4,()=>4.04)).toBeNull();
    expect(portfolioGradeContact(at,4,()=>4.025)).toBeNull();
    expect(portfolioGradeContact({...at,revision:'3'},4,()=>3)).toBeNull();
    expect(portfolioGradeContact({...at,slug:'gh02'},4,()=>3)).toBeNull();
    expect(portfolioGradeContact({...at,axis:at.origin},4,()=>3)).toBeNull();
    expect(portfolioGradeContact(at,4,()=>NaN)).toBeNull();
  });
});
