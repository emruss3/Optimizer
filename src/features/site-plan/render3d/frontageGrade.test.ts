import { describe, expect, it } from 'vitest';
import { GROUND } from './groundLayers';
import { gradeSite, type Terrain } from './terrain';
import { gradingReport } from './gradingReport';
import { FRONTAGE_WALK_FAR_M, FRONTAGE_WALK_NEAR_M, tiePublicFrontage } from './frontageGrade';

const demo: Terrain = {
  heightAt: (x, y) => .033*x + .08 * Math.sin(x*1.9) + .14*y + .21 * Math.sin(y*1.5),
  elevationFt(x, y) { return 500 + this.heightAt(x,y)/.3048; },
  outside: () => 0, zeroFt: 500, source: 'concept terrain fixture', samples: 121, rangeFt: [490, 510],
};
const street = [{ id: 'public', path: [[-34,0],[36,0]] }];
const appr = [{ id: 'illustration:street-connection', mouth: [[4,13],[-4,13]], lengthM: 10, toward: [0,-1] }] as Parameters<typeof tiePublicFrontage>[2];
const rect = (x: number,y: number,X: number,Y: number): [number,number][] => [[x,y],[X,y],[X,Y],[x,Y],[x,y]];

describe('mapped frontage and sidewalk at a multifamily driveway mouth', () => {
  it('uses the same plane at the street, sidewalk, apron and parking tie', () => {
    const result = tiePublicFrontage(demo, street, appr, (x) => .025*x+1.05, .12);
    const design = result.frontage!, d = design.drives[0]!;
    expect(d.maxGrade).toBeLessThanOrEqual(.122);
    for (const x of [-3.4,-1.5,0,1.5,3.4]) {
      expect(d.heightAt(x,3.65)).toBeCloseTo(design.roadAt('public',x,3.65)!, 8);
      expect(d.heightAt(x,13)).toBeCloseTo(result.plane(x,13), 8);
      for (const y of [FRONTAGE_WALK_NEAR_M,5.9,FRONTAGE_WALK_FAR_M])
        expect(d.heightAt(x,y)).toBeCloseTo(design.roadSurface(x,y)!, 8);
      expect(d.heightAt(x,6.6)-d.heightAt(x,5.25)).toBeCloseTo(GROUND.streetWalkFar-GROUND.streetWalkNear, 8);
    }
    const z = [-3,-2,-1,0,1,2,3].map(x => d.heightAt(x,5.9));
    const grades = z.slice(1).map((v,i) => v-z[i]!);
    expect(Math.max(...grades)-Math.min(...grades)).toBeLessThan(1e-8);
  });
  it('does not flatten unavailable road data or conceal an impossible approach', () => {
    expect(tiePublicFrontage({...demo,outside:()=>30},street,appr,()=>0,.12).frontage).toBeUndefined();
    expect(tiePublicFrontage(demo,[],appr,()=>0,.12).frontage).toBeUndefined();
    expect(tiePublicFrontage(demo,street,appr.map(d=>({...d,toward:[0,1]})),()=>0,.12).frontage).toBeUndefined();
    const q = tiePublicFrontage(demo,street,appr,()=>9,.12);
    expect(q.frontage?.drives[0]?.maxGrade).toBeGreaterThan(.12);
    expect(q.plane(0,13)).toBeGreaterThanOrEqual(8.1);
  });
  it('publishes the shared graded entrance and distinguishes unmeasured full routes', () => {
    const pave=rect(-12,13,12,26), footprint=rect(15,16,23,24);
    const grade=gradeSite(demo,[{id:'apartments',ring:footprint}],[pave],[],undefined,undefined,0,{roads:street,aprons:appr});
    const d=grade.frontage?.drives[0];
    expect(d).toBeDefined();
    const report=gradingReport({existing:demo,grade,polygons:[{id:'lot',kind:'parking',polygon:[pave]}]});
    expect(report.drives[0]).toMatchObject({id:d!.id,basis:'mapped-frontage',maxGradePct:expect.any(Number)});
    expect(report.walks[0]!.maxCrossPct).toBeCloseTo(1.5,1);
    expect(report.checks.find(x=>x.id==='access.continuity')).toMatchObject({notEvaluated:true});
    const absent=gradingReport({existing:demo,grade:{...grade,frontage:undefined},polygons:[{id:'lot',kind:'parking',polygon:[pave]}]});
    expect(absent.checks.find(x=>x.id==='walk.cross')).toMatchObject({notEvaluated:true});
  });
});
