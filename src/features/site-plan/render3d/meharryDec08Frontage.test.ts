import { expect, it } from 'vitest';
import capture from './__fixtures__/meharry-dec08-frontage.json';
import historicBoundary from '../code/__fixtures__/meharry-option20-site.json';
import { mfPlanToElements, type MfPlanResponse } from '../api/generateMfPlan';
import type { LineString } from 'geojson';
import { feature4326To3857 } from '../../../utils/reproject';
import type { ParcelTopo } from '../api/parcelTopo';
import { buildMassingData } from '../ui/massingData';
import { gradeMassingSite } from './terrain';
import { gradingReport } from './gradingReport';
import { complianceFindings } from '../api/complianceSummary';
import { planChecks } from '../api/planChecks';
import { buildSiteModel } from './siteScene';
import { FRONTAGE_EDGE_M, FRONTAGE_WALK_NEAR_M, FRONTAGE_WALK_FAR_M } from './frontageGrade';
import { Ray, Vector3 } from 'three';

it('runs the shared frontage and parking rules on the 35 home Meharry capture without amending archived Option 20', () => {
  const {elements, metrics} = mfPlanToElements(capture.plan as unknown as MfPlanResponse);
  expect(metrics).toMatchObject({totalUnits:35, totalBuiltSF:32375, stallsRequired:49});
  const data = buildMassingData(elements, { topo:capture.topo as ParcelTopo,
    contextRoads:capture.roads.map(r => ({ line: feature4326To3857(r.geom as LineString) as LineString })),
    parcelRing:historicBoundary.parcel3857[0]! });
  const grade=gradeMassingSite(data)!;
  const report=gradingReport({existing:data.terrain!, grade, polygons:data.polygons, walks:data.walks, ...(data.parcelRing ? {site:data.parcelRing} : {})});
  expect(report.checks.find(c=>c.id==='access.continuity')).toMatchObject({notEvaluated:true});
  const apron=grade.frontage?.drives[0];
  expect(apron,'a mapped public apron on the newer drawing').toBeDefined();
  expect(apron?.maxGrade).toBeLessThan(.12);
  // -5.7 ft on the survey-draped street; -5.5 ft once the mapped streets stand on a graded profile (streetGrading, 12-09)
  expect(report.pavingDatumShiftFt).toBeCloseTo(-5.5,1);
  expect(report.pads).toBeDefined();
  expect(report.earthwork.cutCy).toBeGreaterThan(report.earthwork.fillCy);
  expect(report.drives[0]?.basis).toBe('mapped-frontage');
  expect(report.walks.some(x=>x.id.includes('sidewalk')&&x.maxCrossPct<=2.1)).toBe(true);
  const model = buildSiteModel({ ...data, trees: [] }, { keepParts: true, light: true, review: true });
  try {
    const hit = new Vector3();
    const top = (x: number, y: number, select: (owner: string) => boolean) => {
      const ray = new Ray(new Vector3(x, y, 1000), new Vector3(0, 0, -1));
      const vertices = [new Vector3(), new Vector3(), new Vector3()] as const;
      let z = -Infinity;
      for (const p of model.parts.filter(p => select(p.owner))) {
        const a = p.geometry.getAttribute('position');
        for (let i = 0; i + 2 < a.count; i += 3) {
          vertices.forEach((v,j) => v.fromBufferAttribute(a,i+j));
          if (ray.intersectTriangle(...vertices,false,hit)) z = Math.max(z,hit.z);
        }
      }
      return z;
    };
    const at = (offset: number) => apron!.from.map((p,i) => p + ((apron!.to[i] ?? p) - p) * (offset - FRONTAGE_EDGE_M) / apron!.lengthM) as [number,number];
    for (const offset of [FRONTAGE_WALK_NEAR_M+.015, (FRONTAGE_WALK_NEAR_M+FRONTAGE_WALK_FAR_M)/2, FRONTAGE_WALK_FAR_M-.015]) {
      const [x,y] = at(offset);
      expect(top(x,y,owner=>owner.endsWith(':walk')&&owner.startsWith('street:'))).toBeCloseTo(apron!.heightAt(x,y), 3);
      expect(top(x,y,owner=>owner.includes(apron!.id)||owner === 'streets')).toBe(-Infinity);
    }
    for (const offset of [FRONTAGE_WALK_NEAR_M-.06, FRONTAGE_WALK_FAR_M+.06]) {
      const [x,y] = at(offset);
      expect(top(x,y,owner=>owner.includes(apron!.id))).toBeCloseTo(apron!.heightAt(x,y), 3);
    }
  } finally { model.dispose(); }
  const parking = complianceFindings({
    contextState:'idle',checks:planChecks({}),violations:[],actionableFlags:0,rejected:0,openItems:[],
    parking:{drawn:56,reachable:56,fitted:50,eligibleSurface:1,required:49} as Parameters<typeof complianceFindings>[0]['parking'],
    routeUnresolved:false,hasTopo:true,planDrawn:true,
  }).find(c=>c.key==='parking');
  expect(parking).toMatchObject({status:'unresolved',finding:'1 modeled fit and access of 49 required'});
});
