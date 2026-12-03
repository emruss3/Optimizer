import { describe, expect, it } from 'vitest';
import { turfPatch, turfContact } from './turfContact';
const rect=(x0:number,y0:number,x1:number,y1:number)=>[[x0,y0],[x1,y0],[x1,y1],[x0,y1],[x0,y0]];
describe('turf to concrete contact', () => {
  it('keeps a hole for pavement and adds no vertical turf skirt', () => {
    const g=turfPatch([rect(0,0,5,5),rect(1,1,2,2)],.25)!;
    const p=g.getAttribute('position'), ix=g.getIndex()!;
    let area=0;
    for(let i=0;i<ix.count;i+=3){
      const [a,b,c]=[ix.getX(i),ix.getX(i+1),ix.getX(i+2)] as const;
      area+=Math.abs((p.getX(b)-p.getX(a))*(p.getY(c)-p.getY(a))-(p.getY(b)-p.getY(a))*(p.getX(c)-p.getX(a)))/2;
    }
    expect(area).toBeCloseTo(24);
    for(let i=0;i<p.count;i++) expect(p.getZ(i)).toBeCloseTo(.25);
  });
  it('keeps the full blade on turf and off both the sidewalk and intersecting drive', () => {
    const walks=[[rect(0,0,9,1.5)]], verge=[[rect(0,-.7,9,0)]];
    const crossing=(x:number,y:number)=>y>=0||(x>3.4&&x<5.1);
    const g=turfContact(walks,verge,.25,crossing,280)!;
    const p=g.getAttribute('position');
    expect(p.count).toBeGreaterThan(0);
    expect(p.count).toBeLessThanOrEqual(280*3);
    for(let i=0;i<p.count;i++){
      expect(crossing(p.getX(i),p.getY(i))).toBe(false);
      expect(p.getY(i)).toBeGreaterThan(-.13);
      expect(p.getZ(i)).toBeLessThanOrEqual(.295);
      expect(p.getZ(i)).toBeGreaterThanOrEqual(.25);
    }
    const again=turfContact(walks,verge,.25,crossing,280)!;
    expect(again.getAttribute('position').array).toEqual(p.array);
  });
});
