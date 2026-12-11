import { describe, expect, it } from 'vitest';
import type { Element } from '../../../engine/types';
import { collectDrives, mfAccessSummary } from './mfAccess';
import { stallTakeoff, surfaceBayChecks } from './stallTakeoff';
import { surfaceParkingEvidence } from './surfaceParkingEvidence';
const rect = (x:number,y:number,w:number,h:number) => [[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]];
const el = (id:string,type:Element['type'],ring:number[][],properties = {}) =>
  ({ id,type,name:id,geometry:{type:'Polygon',coordinates:[ring]},properties }) as Element;
const parcel = rect(0,0,100,100);
const road = [[0,0],[100,0]];
const bay = el('bay','parking',rect(18,40,18,18),{ stalls:2 });
const aisle = el('aisle','circulation',rect(12,16,42,24));
const entrance = el('entrance','circulation',rect(12,0,24,16));
const evidence = (elements:Element[],mappedFrontage:number[][]|null = road) => {
  const old = mfAccessSummary(elements,parcel,3,mappedFrontage);
  const takeoff = stallTakeoff(surfaceBayChecks(old.bayChecks ?? [],elements),collectDrives(elements),[],parcel,1,old.tracedDriveRings);
  return surfaceParkingEvidence({takeoff,elements,parcel,mappedFrontage,ftPerUnit:1})!;
};
describe('surface-stall decision receipt', () => {
  it('traces dimensioned stalls through an independent modeled connection', () => {
    const r = evidence([bay,aisle,entrance]);
    expect(r).toMatchObject({eligible:2, geometryPass:2, frontage:'mapped-model'});
    expect(r.receipts.map(s=>s.id)).toEqual(['bay:r0:s0','bay:r0:s1']);
  });
  it('recognizes a mapped frontage line crossing the drawn approach instead of requiring matching vertices', () => {
    expect(evidence([bay,aisle,entrance],[[0,2],[100,5]]).eligible).toBe(2);
  });
  it('does not connect through an explicitly closed approach', () => {
    const closed = el('entrance','circulation',rect(12,0,24,16),{closed:true});
    expect(evidence([bay,aisle,closed])).toMatchObject({eligible:0,geometryPass:2});
  });
  it('keeps an intact aisle with a disconnected curb cut out of the count', () => {
    const gap = el('entrance','circulation',rect(12,1,24,15));
    expect(evidence([bay,aisle,gap])).toMatchObject({eligible:0, geometryPass:2});
  });
  it('does not route through pavement that only touches an aisle at one point', () => {
    const corner = el('entrance','circulation',rect(0,0,12,16));
    expect(evidence([bay,aisle,corner])).toMatchObject({eligible:0, geometryPass:2});
  });
  it('does not mistake a parcel-edge connection for public frontage', () => {
    const r = evidence([bay,aisle,entrance],null);
    expect(r).toMatchObject({eligible:null, geometryPass:2, frontage:'unknown'});
    expect(r.receipts.every(s=>s.reachesMappedFrontage===null)).toBe(true);
  });
  it('intersects reachability with full stall footprints rather than separate totals', () => {
    const partial = el('wall','building',rect(18,54,2,6));
    const duplicate = el('overlap','parking',rect(27,40,18,18),{stalls:2});
    const r = evidence([bay,aisle,entrance,partial,duplicate]);
    expect(r.eligible).toBe(1);
    expect(r.receipts.find(s=>s.id==='bay:r0:s0')).toMatchObject({
      reasons:['blocked'],geometryPass:false,reachesMappedFrontage:true,
    });
    expect(r.receipts.filter(s=>s.reasons.includes('overlapping-stall'))).toHaveLength(2);
  });
  it('reads an aisle short of 24 ft by drawing precision as 24 ft, and one short by inches as short', () => {
    const near = el('aisle','circulation',rect(12,16.06,42,23.94));
    expect(evidence([bay,near,el('entrance','circulation',rect(40,0,14,16.06))])).toMatchObject({eligible:2, geometryPass:2});
    const short = el('aisle','circulation',rect(12,16.5,42,23.5));
    expect(evidence([bay,short,el('entrance','circulation',rect(40,0,14,16.5))])).toMatchObject({eligible:0, geometryPass:0});
  });
  it('paves round an island of stalls, not over it: the island fronts on the loop drive', () => {
    // a 2-row island in a loop drive whose hole is the island
    const island = el('island','parking',rect(30,30,18,36),{stalls:4});
    const loop = { ...el('loop','circulation',rect(6,6,66,84)), geometry:{type:'Polygon',coordinates:[rect(6,6,66,84), rect(30,30,18,36)]} } as Element;
    const street = el('mouth','circulation',rect(30,0,24,6));
    const r = evidence([island,loop,street]);
    expect(r).toMatchObject({eligible:4, geometryPass:4});
    expect(mfAccessSummary([island,loop,street],parcel,3,road)).toMatchObject({served:1, stallsServed:4});
  });
  it('does not count a hole in the drive as pavement: an unpaved island in the aisle leaves no clear aisle', () => {
    // the drive drawn as one polygon from the street to the bay, with a planted island cut out of it in front of the stalls
    const withIsland = { ...el('drive','circulation',rect(12,0,42,40)), geometry:{type:'Polygon',coordinates:[rect(12,0,42,40), rect(14,22,38,16)]} } as Element;
    const r = evidence([bay,withIsland]);
    expect(r.geometryPass).toBe(0);
    expect(r.receipts.every(s => s.reasons.includes('aisle-clearance'))).toBe(true);
    // the same drive without the island: both stalls pass
    expect(evidence([bay,el('drive','circulation',rect(12,0,42,40))])).toMatchObject({eligible:2, geometryPass:2});
  });
  it('rejects drawn pavement lacking the specified clear aisle depth', () => {
    const narrow = el('aisle','circulation',rect(12,20,42,20));
    expect(evidence([bay,narrow,entrance])).toMatchObject({eligible:0, geometryPass:0});
  });
});
