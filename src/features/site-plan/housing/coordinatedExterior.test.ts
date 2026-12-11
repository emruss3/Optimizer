import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { coordinatedGeometry } from '../../../../scripts/housing-preview/portfolio/coordinatedGeometry';
import { readCoordinatedGlb } from '../../../../scripts/housing-preview/portfolio/readCoordinatedGlb';
import { findAuthoredHome } from '../scene/homeRenderIdentity';
import { portfolioPlanForRevision } from './portfolioFloorPlans';
import { planArea, portfolioMeasurement } from './portfolioMeasurement';
import { measuredHeatedSf } from './measuredArea';

describe('plan-coordinated placement geometry and pricing quantities',()=>{
  it.each([['gh01',5391.58,715],['gh02',4682.84,528],['mj01',2883.84,488.4]] as const)('%s has the physical story slabs and aperture schedule of the priced plan',(slug,expectedSf,expectedGarage)=>{
    const revision=slug==='gh01'?'7':'8';
    const home=findAuthoredHome(`tn-middle-${slug}-v1`,revision)!;
    expect(home.modelRevision).toBe(revision);
    const floorPlan=portfolioPlanForRevision(slug,revision)!;
    const designed=coordinatedGeometry(slug,revision);
    const mesh=readCoordinatedGlb(readFileSync(`public/home-designs/middle-tennessee/placement/${slug}-v${revision}.glb`))!;
    const takeoff=portfolioMeasurement(home)!;
    expect(mesh.meshSha256).toBe(home.exteriorAsset!.sha256);
    expect(mesh.provenance.coordinatedPlanFingerprint).toBe(designed.planFingerprint);
    expect(mesh.floors).toHaveLength(home.heights.length);
    expect(mesh.apertures).toHaveLength(floorPlan.floors.reduce((sum,f)=>sum+f.openings.length,0));
    expect(takeoff.conditionedSf).toBe(expectedSf);
    expect(measuredHeatedSf(home)).toBe(expectedSf);
    expect(takeoff.attachedGarageSf).toBe(expectedGarage);
    expect(takeoff.footprintDifferenceSf).toBe(0);
    for (const [floor,modelFloor] of mesh.floors.entries()) {
      const expected=takeoff.floors[floor]!;
      const geometry=designed.floors[floor]!;
      expect(modelFloor.conditionedSf).toBe(expected.conditionedSf);
      expect(modelFloor.garageSf).toBe(expected.garageSf);
      expect(modelFloor.serviceSf).toBe(expected.otherUnconditionedSf);
      expect(modelFloor.z).toBeCloseTo(geometry.z,4);
      expect(planArea(modelFloor.slabBoxes)).toBe(expected.enclosedSf);
      expect(planArea(modelFloor.slabBoxes, floorPlan.floors[floor]!.shell)).toBe(0);

      for (const [index,opening] of geometry.openings.entries()) {
        const axis=opening.axis==='y'?1:0;
        const panel=mesh.apertures.find(m=>m.floor===floor && m.opening===index)!;
        expect(panel,JSON.stringify(opening)).toBeDefined();
        expect(panel.openingKind).toBe(opening.kind);
        // No wall node may occlude the real hole. Verify clearance just inside
        // the scheduled vertical plane at multiple spans and heights.
        expect(panel.min[axis]).toBeCloseTo(opening.x1,1);
        expect(panel.max[axis]).toBeCloseTo(opening.x2,1);
        const normal=axis===0?1:0;
        expect(Math.abs(panel.min[normal]-opening.y)).toBeLessThan(.41);
        for(const across of [.12,.50,.88]) for(const up of [.20,.50,.80]) {
          const run=panel.min[axis]+across*(panel.max[axis]-panel.min[axis]);
          const z=panel.min[2]+up*(panel.max[2]-panel.min[2]);
          const cross=panel.min[normal]+.02;
          const point=axis===0?[run,cross,z]:[cross,run,z];
          expect(mesh.meshes.filter(m=>m.name.startsWith('Exterior wall') && point.every((v,j)=>v>m.min[j]!+.001 && v<m.max[j]!-.001)),
            `floor ${floor} opening ${index} ${opening.kind}`).toEqual([]);
        }
        if(opening.kind==='garage'){
          const center=(panel.min[axis]+panel.max[axis])/2;
          const garage=home.exteriorAsset!.garage.find(g=>Math.abs(center-g.at[axis]!)<.01)!;
          expect(garage).toBeDefined();
          expect((panel.min[axis]+panel.max[axis])/2).toBeCloseTo(garage.at[axis]!,2);
          expect(panel.max[axis]-panel.min[axis]).toBeCloseTo(garage.width,2);
          expect(floor).toBe(0);
        }
      }
    }
    expect(Math.max(...mesh.meshes.map(m=>m.max[2]))).toBeLessThan(home.exteriorAsset!.heightFt);
    if(slug==='gh01') expect(mesh.floors[1]!.slabBoxes.every(b=>b[2]<=54.601)).toBe(true);
    else if (slug==='gh02') {
      expect(mesh.floors).toHaveLength(3);
      expect(mesh.apertures.filter(o=>o.floor===1&&o.openingKind==='entry')).toHaveLength(2);
      expect(portfolioMeasurement(findAuthoredHome(home.id,'7')!)?.conditionedSf).toBe(1363.78);
      expect(Math.abs(takeoff.conditionedSf-4683)).toBeLessThan(1);
      expect(takeoff.beds).toBe(5);
    }
    if (slug==='mj01') {
      expect(mesh.apertures.filter(a=>a.openingKind==='garage')).toHaveLength(2);
      expect(takeoff.beds).toBe(4);
      expect(Math.abs(takeoff.conditionedSf-2884)).toBeLessThan(1);
    }
    expect(portfolioMeasurement(findAuthoredHome(home.id,'6')!)?.revision).toBe('6');
  });
});
