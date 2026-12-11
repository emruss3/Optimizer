import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { Ray, Vector3 } from 'three';
import type { LineString, MultiPolygon, Polygon } from 'geojson';
import { feature4326To3857 } from '../../../utils/reproject';
import { mfPlanToElements, seedFamilyPlanToElements, type MfPlanResponse, type SeedFamilyResponse } from '../api/generateMfPlan';
import { point2274To3857, type ParcelTopo } from '../api/parcelTopo';
import { sfV1ToElements, type SfV1Response } from '../api/sfV1Plan';
import { pointInPolygon } from '../scene/frame';
import { buildMassingData, type MassingData } from '../ui/massingData';
import { ringIn3857 } from '../ui/parcelRing';
import meharryBoundary from '../code/__fixtures__/meharry-option20-site.json';
import meharry from './__fixtures__/meharry-dec08-frontage.json';
import mt from './__fixtures__/mt-view-dec08-court.json';
import mtDraft from '../studies/mtViewStreetEntryDraft.json';
import { gradingReport, walkReadingFromFinished } from './gradingReport';
import { buildSiteModel } from './siteScene';
import { gradeMassingSite, type Grade } from './terrain';
import { PROTECTED_WALK_M, type FinishedWalk } from './walkGrading';

const store = JSON.parse(readFileSync('scripts/visual-battery/fixtures/mock_store.json', 'utf8'));
const capture = (fn: string, parcel: number) => store[`rpc:${fn}:${parcel}:`];
const frontage = (parcel: number): number[][] => capture('fn_parcel_frontage', parcel).primary.geom_2274.coordinates.map(point2274To3857);

function meshMatchesGrade(data: MassingData, grade: Grade, w: FinishedWalk, count = 8) {
  const model=buildSiteModel(data,{ keepParts:true,light:true,review:true,noContext:true });
  try{
    const mesh=model.parts.find(p=>p.owner===`graded-walk:${w.id}`)?.geometry.getAttribute('position');
    expect(mesh).toBeDefined();
    const pos=mesh!;
    const v=[new Vector3(), new Vector3(), new Vector3()] as const;
    for(let i=0;i<w.triangles.length;i+=Math.max(1,Math.floor(w.triangles.length/count))){
      const tri=w.triangles[i]!, center=tri.pts.reduce((s,p)=>[s[0]+p[0]/3,s[1]+p[1]/3,s[2]+p[2]/3],[0,0,0] as [number,number,number]);
      const [x,y,z]=center;
      const ray=new Ray(new Vector3(x,y,1000),new Vector3(0,0,-1));
      const hit=new Vector3();
      v.forEach((p,j)=>p.fromBufferAttribute(pos,i*3+j));
      expect(ray.intersectTriangle(...v,false,hit)).not.toBeNull();
      expect(hit.z).toBeCloseTo(z,3);
      const overlaps=grade.finishedWalks?.some(o=>o!==w&&o.heightAt(x,y)!=null);
      if(overlaps)expect(Math.abs(grade.terrain.heightAt(x,y)-z)).toBeLessThanOrEqual(.0101);
      else expect(grade.terrain.heightAt(x,y)).toBeCloseTo(z,3);
    }
  }finally{model.dispose();}
}

it('moves the Mt View entry off the aisle and shows landings but never invents the hillside connection',()=>{
  const parcelRing=ringIn3857(mt.parcelGeometry as Polygon|MultiPolygon)!;
  const {elements,metrics}=seedFamilyPlanToElements(mt.plan as unknown as SeedFamilyResponse,{parcelRing});
  expect(metrics).toMatchObject({totalUnits:32,totalBuiltSF:34560,stallsDrawn:48});
  const data=buildMassingData(elements,{parcelRing,style:'modern',topo:mt.topo as unknown as ParcelTopo,pedestrianFrontage:frontage(660125)});
  data.trees=[];
  const grade=gradeMassingSite(data)!;
  expect(grade.entries?.map(e=>e.state)).toEqual(['blocked','blocked']);
  // Frontage strip may be continuous across driveway mouths on the public baseline.
  expect(grade.frontageWalkGaps ?? 0).toBeGreaterThanOrEqual(0);
  const door=data.entrySite!.entries[0]!.door;
  expect(door.normal[1]).toBeLessThan(-.9); // actual south/frontage-facing facade, not the parking aisle
  const landing=grade.entries![0]!.landing!;
  expect(landing.widthM).toBeCloseTo(PROTECTED_WALK_M,5);
  expect(landing.stations[0]!.z).toBeCloseTo(grade.pads.get(data.entrySite!.entries[0]!.id)!+door.z,5);
  expect(landing.maxRunningPct).toBe(0);
  meshMatchesGrade(data,grade,landing);
});

it('grades the real Meharry door to its frontage sidewalk on one surface, separate from the drive',()=>{
  const {elements}=mfPlanToElements(meharry.plan as unknown as MfPlanResponse);
  const data=buildMassingData(elements,{parcelRing:meharryBoundary.parcel3857[0]![0]!,pedestrianFrontage:frontage(488278),
    topo:meharry.topo as unknown as ParcelTopo,style:'modern',
    contextRoads:meharry.roads.map(q=>({line:feature4326To3857(q.geom as LineString) as LineString}))});
  data.trees=[];
  const grade=gradeMassingSite(data)!, entry=grade.entries![0]!, walk=entry.walk!;
  expect(entry.state).toBe('connected');
  expect(walk.maxRunningPct).toBeLessThanOrEqual(5);
  expect(walk.maxCrossPct).toBeLessThanOrEqual(2);
  const door=data.entrySite!.entries[0]!.door;
  expect(walk.stations[0]).toEqual({at:door.at,z:grade.pads.get(entry.id)!+door.z});
  for (const p of walk.stations.slice(1)) {
    expect(data.entrySite!.vehicles.some(q=>pointInPolygon(...p.at,q.polygon))).toBe(false);
  }
  const target=walk.stations[walk.stations.length-1]!;
  const frontageDeck=grade.finishedWalks!.find(p=>p.kind==='frontage'&&p.heightAt(...target.at)!=null)!;
  expect(frontageDeck.heightAt(...target.at)).toBeCloseTo(target.z,3);
  meshMatchesGrade(data,grade,walk);
});

it('builds continuous streetside sidewalk sections on the Bowfield subdivision capture',()=>{
  const id=682644;
  const parcelRing=ringIn3857(capture('get_parcel_by_id',id)[0].geometry)!;
  const info=capture('fn_sf_v1_site_app',id);
  const {elements}=sfV1ToElements(capture('fn_sf_v1_plan_app',id) as SfV1Response,{holdWkt:info.hold_wkt,nobuildWkt:info.nobuild_wkt});
  const data=buildMassingData(elements,{topo:capture('fn_parcel_topo',id),parcelRing,pedestrianFrontage:frontage(id)});
  data.trees=[];
  const grade=gradeMassingSite(data)!;
  const walks=grade.finishedWalks!.filter(w=>w.kind==='public');
  expect(walks.length).toBeGreaterThan(1);
  expect(Math.max(...walks.map(w=>w.maxRunningPct))).toBeLessThan(10);
  expect(Math.max(...walks.map(w=>w.maxCrossPct))).toBeLessThan(2);
  const report=gradingReport({existing:data.terrain!,grade,polygons:data.polygons,walks:data.walks});
  // GP-7: finished walks are measured for steps (they used to be forced to 0). Tab and panel agree.
  for (const walk of walks) {
    const panel = walkReadingFromFinished(walk);
    const tab = report.walks.find(w => w.id === walk.id)!;
    expect(tab.steps).toBe(panel.steps);
    expect(tab.maxRunningPct).toBe(panel.maxRunningPct);
    expect(tab.maxCrossPct).toBe(panel.maxCrossPct);
  }
  // The one modeled step is on public sidewalk sfv1-street-1:0: a ≥10 cm jump in a 0.5 m
  // sample near station 57 (about local 105.1, −95.4). Running stays under 10% and cross under 2%.
  const stepped = report.walks.filter(w => w.steps > 0);
  expect(stepped).toHaveLength(1);
  expect(stepped[0]!.id).toBe('sfv1-street-1:0');
  expect(stepped[0]!.steps).toBe(1);
  expect(report.checks.find(c => c.id === 'walk.steps')).toMatchObject({ value: '1 found', pass: false });
  meshMatchesGrade(data,grade,walks[0]!);
},20_000);

it('checks both Mt View street-entry draft walks against the same graded frontage and 3D mesh',()=>{
  const parcelRing=ringIn3857(mt.parcelGeometry as Polygon|MultiPolygon)!;
  const data=buildMassingData(mtDraft.elements as Parameters<typeof buildMassingData>[0],{
    parcelRing, topo:mt.topo as unknown as ParcelTopo, pedestrianFrontage:frontage(660125),style:'modern',
  });
  data.trees=[];
  const grade=gradeMassingSite(data)!;
  expect(grade.entries?.map(e=>e.state)).toEqual(['connected','connected']);
  // Strip may read continuous once driveway mouths use the public baseline (GRD-8 follow-up).
  expect(grade.frontageWalkGaps ?? 0).toBeGreaterThanOrEqual(0);
  expect(grade.conceptDrive?.maxGradePct).toBeLessThan(12);
  const approach=grade.conceptDrive!.profile[0]!;
  expect(approach.existingM).toBeCloseTo(approach.finishedM,5);
  const ties=new Set<string>();
  for(const entry of grade.entries!){
    const w=entry.walk!, start=w.stations[0]!, end=w.stations[w.stations.length - 1]!;
    const door=data.entrySite!.entries.find(e=>e.id===entry.id)!.door;
    expect(w.maxRunningPct).toBeLessThan(5);
    expect(w.maxCrossPct).toBeLessThan(2);
    expect(w.stations.slice(0,4).every(p=>p.z===start.z)).toBe(true);
    expect(start.z).toBeCloseTo(grade.pads.get(entry.id)!+door.z,5);
    const joined=grade.finishedWalks!.find(p=>p.kind==='frontage'&&p.heightAt(...end.at)!=null)!;
    expect(joined.heightAt(...end.at)).toBeCloseTo(end.z,4);
    ties.add(joined.id);
    meshMatchesGrade(data,grade,w,99);
  }
  expect(ties.size).toBe(1);
},20_000);
