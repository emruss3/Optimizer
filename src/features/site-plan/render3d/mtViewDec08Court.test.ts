import { Ray, Vector3 } from 'three';
import { expect, it } from 'vitest';
import type { MultiPolygon, Polygon } from 'geojson';
import capture from './__fixtures__/mt-view-dec08-court.json';
import type { ParcelTopo } from '../api/parcelTopo';
import { seedFamilyPlanToElements, type SeedFamilyResponse } from '../api/generateMfPlan';
import { pointInPolygon } from '../scene/frame';
import { buildMassingData } from '../ui/massingData';
import { ringIn3857 } from '../ui/parcelRing';
import { buildSiteModel } from './siteScene';
import { COURT_PAVEMENT, gradeMassingSite, latticeHeight } from './terrain';
import { gradingReport } from './gradingReport';
import { PAINT_OVER_GROUND_M } from './groundLayers';

it('seats Mt View’s drawn court on the grading plane rather than pulling it up to neighbouring lattice cells', () => {
  const parcelRing = ringIn3857(capture.parcelGeometry as Polygon | MultiPolygon);
  const { elements, metrics } = seedFamilyPlanToElements(capture.plan as unknown as SeedFamilyResponse, { parcelRing });
  expect(metrics).toMatchObject({ totalUnits: 32, totalBuiltSF: 34560, stallsDrawn: 48 });
  const data = buildMassingData(elements, { topo: capture.topo as ParcelTopo, parcelRing, contextRoads: [] });
  data.trees = [];
  const grade = gradeMassingSite(data)!;
  const finished = grade.pavementHeightAt!;
  expect(grade.grading!.graded_slope_pct).toBeLessThanOrEqual(4);
  expect(grade.frontage).toBeUndefined(); // no mapped public line in this capture
  const report = gradingReport({ existing: data.terrain!, grade, polygons: data.polygons });
  expect(report.courtSlopePct).toBe(grade.grading!.graded_slope_pct);
  expect(report.outlines.some(p=>p.id?.startsWith('illustration:street-connection'))).toBe(false);

  // Probe every authored court component. Each of the worst five old lattice
  // samples must hit the exact proposed surface in the actual 3D mesh.
  const probes: Array<{ x: number; y: number; oldGap: number }> = [];
  for (const patch of data.polygons.filter(p => !p.ramp && !p.building && COURT_PAVEMENT.has(p.kind ?? ''))) {
    const pts = patch.polygon[0]!;
    const x0 = Math.min(...pts.map(p=>p[0]!)), x1 = Math.max(...pts.map(p=>p[0]!));
    const y0 = Math.min(...pts.map(p=>p[1]!)), y1 = Math.max(...pts.map(p=>p[1]!));
    for (let x = x0 + .29; x < x1; x += 1.3) for (let y = y0 + .39; y < y1; y += 1.3) {
      if (!pointInPolygon(x, y, patch.polygon)) continue;
      expect(finished(x,y)).toBeCloseTo(grade.terrain.heightAt(x,y), 3);
      probes.push({ x, y, oldGap: Math.abs(latticeHeight(grade.terrain,x,y,6) - finished(x,y)) });
    }
  }
  expect(probes.length).toBeGreaterThan(125);
  probes.sort((a,b) => b.oldGap - a.oldGap);
  expect(probes[0]!.oldGap).toBeGreaterThan(.30);
  if (process.env.MT_COURT_EVIDENCE) console.info('Mt View grade evidence', { probes: probes.length, oldMaxErrorM: probes[0]!.oldGap, slopePct: grade.grading!.graded_slope_pct });
  // on the single ground mesh (this plan's default) and on the ground it had before
  for (const groundMesh of [undefined, false]) {
    const model = buildSiteModel(data, { keepParts: true, light: true, review: true, noContext: true, ...(groundMesh === false ? { groundMesh } : {}) });
    try {
      expect(!!model.groundMesh).toBe(groundMesh !== false);
      // the stripes ride the court: 8 mm over it, and on the mesh the paint's own 3/8 in over the drawn ground (a stall's
      // stripe runs on over the curb's gutter, which on the mesh is the grading plan's own ground at the court's edge)
      const over = model.groundMesh ? PAINT_OVER_GROUND_M : .008;
      const under = model.groundMesh ? model.groundMesh.mesh.heightAt : finished;
      expect(model.parts.filter(p=>p.owner.includes('illustration:street-connection')).map(p=>p.owner)).toEqual([]);
      expect(model.parts.some(p=>p.owner.startsWith('court-pavement:'))).toBe(true);
      const stripeParts = model.parts.filter(p=>p.owner==='stripes');
      expect(stripeParts.length).toBeGreaterThan(20);
      for (const {geometry} of stripeParts) {
        const a = geometry.getAttribute('position');
        for (let i=0;i<a.count;i++) expect(a.getZ(i) - under(a.getX(i), a.getY(i))).toBeCloseTo(over,3);
      }
      const direction = new Vector3(0,0,-1), hit = new Vector3();
      const vs = [new Vector3(), new Vector3(), new Vector3()] as const;
      for (const {x,y} of [...probes.slice(0,5), ...probes.filter((_,i)=>i%143===0)]) {
        const ray = new Ray(new Vector3(x,y,1000), direction);
        const hits = (owners: (s: string) => boolean) => model.parts.filter(p=>owners(p.owner)).flatMap(p=>{
          const out: number[] = [], a=p.geometry.getAttribute('position');
          for (let i=0;i+2<a.count;i+=3) {
            vs.forEach((v,j)=>v.fromBufferAttribute(a,i+j));
            if (ray.intersectTriangle(...vs,false,hit)) out.push(hit.z);
          }
          return out;
        });
        // (on the mesh the court is drawn in the finishes the plan gives it there: the court, a stall, a curb's gutter)
        const meshTops = new Set(model.groundMesh?.mesh.groups.filter(g => !g.face).map(g => g.owner) ?? []);
        const paving = hits(s=>model.groundMesh ? meshTops.has(s) && s !== 'ground' && s !== 'site' : s.startsWith('court-pavement:'));
        expect(paving.length).toBeGreaterThan(0);
        for (const z of paving) expect(z).toBeCloseTo(finished(x,y), 3);
        const ground = hits(s=>s==='ground'||s==='site');
        expect(ground.every(z => z <= finished(x,y) + .01), JSON.stringify({x,y,ground,paving})).toBe(true);
      }
    } finally { model.dispose(); }
  }
});
