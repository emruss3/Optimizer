import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import type { Polygon } from 'geojson';
import type { Element } from '../../../engine/types';
import { seedFamilyPlanToElements, type SeedFamilyResponse } from '../api/generateMfPlan';
import { buildDrawingScene } from '../scene/buildScene';
import { createGroundFrame } from '../scene/frame';
import type { StackParking } from '../render3d/buildingStack';
import { buildStackParking } from '../render3d/buildingStack';
import { apartmentFitTakeoff } from '../render3d/apartmentFitTakeoff';
import { byYear, runModel } from '../finance/devModel';
import { rentalBasis, rentalHeadline } from '../finance/detailedResult';
import { caseValues, editedBasis } from '../finance/inputs';
import type { Overrides } from '../finance/FinancialsV5';
import { VANTAGE_FIN, VANTAGE_SOURCES } from '../finance/__fixtures__/vantage';
import { collectApartmentOmGeometry, guardApartmentOmExport, monthlyOmCase, type ApartmentOmPackage } from './apartmentOm';
import { buildOmDeckModel, type OmDeckInput, type OmSlide } from './deckModel';
import { omDeckArrayBuffer } from './buildOmDeck';
import westEnd from '../render3d/__fixtures__/west-end-residential-liner-route.json';

const store=JSON.parse(readFileSync(resolve(__dirname,'../../../../scripts/visual-battery/fixtures/mock_store.json'),'utf8')) as Record<string, SeedFamilyResponse|SeedFamilyResponse[]>;
const entry=store['rpc:fn_generate_mf_site_plan_v2:469303:multifamily']!;
const {elements,metrics}=seedFamilyPlanToElements(Array.isArray(entry)?entry[0]!:entry);
const wrap=buildDrawingScene({parcelId:'469303',schemeId:'mock-wrap',elements})!;
const parking=buildStackParking(wrap,elements,metrics??null,null,null);
const geometry=collectApartmentOmGeometry(wrap,parking);
const takeoff=apartmentFitTakeoff(wrap,131)!;
const resized={ ...VANTAGE_FIN, unit_program: { ...VANTAGE_FIN.unit_program!, units:131, binding:'building area cap', by_type: [
  {unit_type:'studio',units:8,net_sf:563,rent_month:1884}, {unit_type:'1br',units:75,net_sf:711,rent_month:2115},
  {unit_type:'2br',units:42,net_sf:1104,rent_month:3410}, {unit_type:'3br',units:6,net_sf:1389,rent_month:4927},
] } };
const basis=rentalBasis(resized,VANTAGE_SOURCES,{ units:131, gsf:178_000, stories:5, stalls:124 },4);
const overrides:Overrides={ Downside:{land:4_900_000,exit_cap:.063}, program:{ units:{'1br':74,'2br':43} } };
const sample:ApartmentOmPackage={
  identity:{ parcel:'469303',scheme:'mock-wrap',revision:wrap.identity.planRevision,context:'fixture-context', pricingKey:'revision-case-pricing',pricingVersion:'fin_v3',
    sourceRelease:'sources_v1',assumptionSet:'default',mediaRevision:'fixture-media',pricingOptions:{hold_years:5,use_market_stats:true} },
  caseName:'Downside',selectedBasis:'Site program',siteUnits:131,siteGsf:178_000,requested:131,accepted:131,cap:'building area cap',takeoff,
  monthly:monthlyOmCase(basis,'Downside',overrides,{accepted:131,site:131}),geometry,
};
const input:OmDeckInput={
  audience:'lp',address:'535 Main St',schemeName:'Wrap · QA fixture',revision:sample.identity.revision,zoning:null,acres:4,
  financials:VANTAGE_FIN,apartment:sample,openDiligence:['Confirm vertical connections'],
};
const strings=(s:OmSlide)=>s.prims?.flatMap(p=>p.t==='text'?p.runs.map(r=>r.text):p.t==='table'?p.rows.flatMap(r=>r.map(c=>c.text)):[])??[];

describe('revision-bound apartment OM',()=>{
  it('replays the 535 Main wrap with all buildings and only one garage record',()=>{
    expect(takeoff).toMatchObject({units:200,canPrice:false});
    expect(geometry.buildings.filter(b=>b.apartments).map(b=>b.tag)).toEqual(['A','B','C','D']);
    expect(geometry.facilities.map(g=>g.key)).toEqual(['G1']);
    expect(geometry.buildings.filter(b=>b.apartments).reduce((n,b)=>n+(b.fit??0)*b.residentialStories,0)).toBe(200);
    const deck=buildOmDeckModel(input);
    const bridge=deck.slides.find(s=>s.title==='From site program to priced units')!;
    expect(strings(bridge)).toContain('200');
    expect(strings(bridge)).toContain('Not eligible to replace the site unit basis');
    expect(deck.slides.filter(s=>s.title.includes('Typical residential plate'))).toHaveLength(4);
    expect(deck.slides.filter(s=>s.title==='Garage schedule')).toHaveLength(1);
    expect(deck.slides.filter(s=>s.title.includes('Section diagram'))).toHaveLength(4);
  });

  it('ties out the selected case, edited mix, capitalization, yearly flows and workbook model math',()=>{
    const captured=sample.monthly;
    expect(captured.ready).toBe(true);
    if(!captured.ready) return;
    const active=editedBasis(basis,overrides.program);
    const exact=runModel(active.program,caseValues(active,'Downside',overrides));
    const overview=rentalHeadline(basis,'Downside',overrides);
    const m=captured.model;
    expect(m.program.units['2br']).toBe(43);
    expect(m.program.totalUnits).toBe(131);
    expect(m.budget.total).toBe(overview.total);
    expect(m.stabilized.noi).toBe(overview.noi);
    expect(m.returns.irr).toBe(overview.irr);
    expect(m.waterfall.lp).toEqual(exact.waterfall.lp);
    expect(captured.annual).toEqual(byYear(exact));
    expect(m.budget.loanCommitment+(m.budget.total-m.budget.loanCommitment)).toBeCloseTo(m.budget.total,7);
    expect(m.stabilized.noi).not.toBe(VANTAGE_FIN.operations?.noi);
    const changed=monthlyOmCase(basis,'Base case',overrides,{accepted:131,site:131});
    expect(changed.ready && changed.values.exit_cap).not.toBe(captured.values.exit_cap);
  });

  it('keeps a lower engine count binding and does not sell an unpriced deck',()=>{
    const capped=rentalBasis(resized,VANTAGE_SOURCES,{units:140,gsf:178_000, fittedMix:{'1br':140}},4);
    expect(capped.program.units['1br']).toBe(75);
    const result=monthlyOmCase(capped,'Base case',{}, {accepted:131,site:140});
    expect(result.ready && result.model.program.totalUnits).toBe(131);
    const allowedBasis=rentalBasis(resized,VANTAGE_SOURCES,{units:131,gsf:178_000,fittedMix:{'1br':90,'2br':41}},4);
    const eligible=monthlyOmCase(allowedBasis,'Base case',{}, {accepted:131,site:140});
    expect(eligible.ready && eligible.model.program.units['1br']).toBe(90);
    const over=monthlyOmCase(basis,'Downside', {program:{units:{'1br':120}}}, {accepted:131,site:131});
    expect(over.ready).toBe(false);
    const deck=buildOmDeckModel({...input,apartment:{...sample,monthly:over}});
    expect(deck.internalDraft).toBe(true);
    expect(deck.fileStem).toMatch(/INTERNAL_DRAFT/);
    expect(deck.slides.some(s=>['returns','unit_mix','sources_uses','location','site_today','rent_comps'].includes(s.kind))).toBe(false);
    const marketDraft=buildOmDeckModel({...input,sources:VANTAGE_SOURCES,apartment:{...sample,monthly:over}});
    const market=marketDraft.slides.find(s=>s.kind==='rental_market');
    expect(market?.title).toBe('Rent benchmarks and modeled assumptions');
    expect(market?.prims?.find(p=>p.t==='table')?.rows.slice(1).every(row=>row[5]?.text==='—')).toBe(true);
    expect(strings(deck.slides[0]!).some(line=>line.includes('INTERNAL DRAFT · NOT FOR DISTRIBUTION'))).toBe(true);
    expect(()=>guardApartmentOmExport(sample,{...sample,caseName:'Base case'})).toThrow(/changed/);
    expect(()=>guardApartmentOmExport(sample,sample)).not.toThrow();
  });

  it('keeps a context-sized apartment test fit off the parking levels of a podium',()=>{
    const f=createGroundFrame(-9666000,4324000);
    const coordinates=[[0,0],[220,0],[220,136],[0,136],[0,0]].map(([x,y])=>f.fromFeet([x!,y!]));
    const polygon:Polygon={type:'Polygon',coordinates:[coordinates]};
    const metadata={createdAt:'2026-12-07',updatedAt:'2026-12-07',source:'imported' as const};
    const site:Element[]=[
      {id:'build-over',type:'building',name:'Housing Bar',metadata,geometry:polygon,
        properties:{use:'residential',stories:6,residentialLevels:4,overGarage:true,units:96,unitMix:[{type:'1br',count:96,avgSqft:680}]}},
      {id:'garage-below',type:'parking',name:'Common Garage',metadata,geometry:polygon,
        properties:{structured:true,operable:true,levels:2,parkingSpaces:100}},
    ];
    const scene=buildDrawingScene({parcelId:'podium-fixture',schemeId:'test',elements:site,
      apartmentBrief:{contextId:'fixture-context',corridorFt:5.75,coreWidthFt:12,coreLengthFt:25}})!;
    const data=collectApartmentOmGeometry(scene,buildStackParking(scene,site,null,null,null));
    const housing=data.buildings[0]!;
    expect(housing).toMatchObject({tag:'A',garage:'G1',stories:6,residentialStories:4,podium:2,usingContext:true,corridor:5.75});
    expect(housing.floorSchedule.filter(f=>f.kind==='parking')).toHaveLength(2);
    expect(housing.floorSchedule.filter(f=>f.kind==='housing')).toHaveLength(4);
    expect(data.facilities[0]?.modeledReachable).toBeNull();
    expect(housing.plan).toContain('5.75');
  });

  it('preserves split podium elevations and distinct parking counts without inventing a garage link',()=>{
    const frame=createGroundFrame(-9666000,4324000);
    const xy=(pts:number[][])=>pts.map(p=>frame.fromFeet([p[0]!*westEnd.feetPerPixel,-p[1]!*westEnd.feetPerPixel]));
    const poly=(coordinates:number[][]):Polygon=>({type:'Polygon',coordinates:[xy(coordinates)]});
    const zones=[
      {index:1,label:'West podium · +527 ft',elevationFt:0,slab:poly(westEnd.garageSlab),deckGroup:'split'},
      {index:2,label:'East podium · +532 ft',elevationFt:5,slab:poly([[787,128],[993,128],[993,508],[787,508],[787,128]]),deckGroup:'split'},
    ];
    const metadata={createdAt:'2026-12-07',updatedAt:'2026-12-07',source:'imported' as const};
    const site:Element[]=[
      {id:'west-end-garage',type:'parking',name:'West End garage',metadata,geometry:zones[0]!.slab,properties:{structured:true,operable:true,levels:1,stalls:378,garageDeckZones:zones}},
      {id:'west-end-liner',type:'building',name:'West End liner',metadata,geometry:poly(westEnd.liner),properties:{use:'residential',floors:2}},
    ];
    const scene=buildDrawingScene({parcelId:'west-end-trace',schemeId:'2018SP-070-001',elements:site})!;
    const s=buildStackParking(scene,site,null,null,null);
    const g=s.garages[0]!;
    // Give one deck a drawn footprint and a different reported facility total.
    const l=g.facility.levels[0]!;
    const drawn=Array.from({length:124},(_,i)=>({id:`bay-${i}`, levelId:l.id, class:'standard' as const, reachable:null, centroidFt:null, footprint:xy(westEnd.garageSlab)}));
    const counted:StackParking={...s,garages:[{...g,feature:{...g.feature,stalls:378},facility:{...g.facility,stalls:drawn}}]};
    const output=collectApartmentOmGeometry(scene,counted).facilities[0]!;
    expect(output.reported).toBe(378);
    expect(output.drawn).toBe(124);
    const model=buildOmDeckModel({...input,apartment:{...sample,savedUnits:120,
      geometry:{...sample.geometry,facilities:[output]}}});
    expect(strings(model.slides.find(s=>s.title==='Garage schedule')!)).toEqual(expect.arrayContaining(['Reported','Drawn','378','124']));
    expect(strings(model.slides.find(s=>s.title==='From site program to priced units')!)).toEqual(expect.arrayContaining(['Saved candidate','120']));

    expect(output.levels[0]?.drawn).toBe(124);
    expect(output.levels.map(v=>[v.label,v.elevation])).toEqual([['West podium · +527 ft',0],['East podium · +532 ft',5]]);
    expect(output.rampPairs).toHaveLength(0);
    expect(output.levels[0]?.modeledReachable).toBeNull();
  });

  it('writes LP and bank PPTX files with the same primary slide text and embedded offline SVGs',async()=>{
    for(const audience of ['lp','bank'] as const){
      const args={...input,audience};
      const {model,buffer}=await omDeckArrayBuffer(args);
      expect(model).toEqual(buildOmDeckModel(args));
      const zip=await JSZip.loadAsync(buffer);
      const slideXml=Object.keys(zip.files).filter(k=>/^ppt\/slides\/slide\d+\.xml$/.test(k));
      expect(slideXml).toHaveLength(model.slides.length);
      const joined=(await Promise.all(slideXml.map(k=>zip.file(k)!.async('string')))).join(' ');
      expect(joined).toContain('Stabilized NOI');
      expect(joined).toContain('Downside');
      expect(joined).not.toContain('164,250,985');
      expect(Object.keys(zip.files).some(k=>k.startsWith('ppt/media/')&&k.endsWith('.svg'))).toBe(true);
      expect(model.slides.some(s=>s.title==='Debt sizing and modeled exit')).toBe(true);
      if(process.env.APARTMENT_OM_EVIDENCE_DIR){
        writeFileSync(resolve(process.env.APARTMENT_OM_EVIDENCE_DIR,`535-main-wrap-${audience}-fixture.pptx`),Buffer.from(buffer));
        writeFileSync(resolve(process.env.APARTMENT_OM_EVIDENCE_DIR,`535-main-wrap-${audience}-model.json`),JSON.stringify(model));
      }
    }
  });
});
