import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { seedFamilyPlanToElements, type SeedFamilyResponse } from '../api/generateMfPlan';
import { buildDrawingScene } from '../scene/buildScene';
import { buildStackParking } from '../render3d/buildingStack';
import { collectOmApartmentFloorView } from './apartmentFloorView';
import { buildOmDeckModel, type OmDeckInput } from './deckModel';
import { embedApartmentFloorView } from './omFloorViewExport';

const store=JSON.parse(readFileSync(resolve(__dirname,'../../../../scripts/visual-battery/fixtures/mock_store.json'),'utf8')) as Record<string, SeedFamilyResponse|SeedFamilyResponse[]>;
const entry=store['rpc:fn_generate_mf_site_plan_v2:469303:multifamily']!;
const {elements,metrics}=seedFamilyPlanToElements(Array.isArray(entry)?entry[0]!:entry);
const scene=buildDrawingScene({parcelId:'469303',schemeId:'wrap-fixture',elements})!;
const view=collectOmApartmentFloorView(scene,buildStackParking(scene,elements,metrics??null,null,null));
const input:OmDeckInput={audience:'lp',address:'Example Apartments',schemeName:'Wrap fixture',revision:scene.identity.planRevision,zoning:null,acres:null,financials:null};

describe('one apartment floor slide in the original OM',()=>{
  it('draws and identifies each physical residential floor without putting the separate garage under the tower',()=>{
    expect(view?.residential).toBe(5);
    expect(view?.svg.match(/data-floor="R[1-5] · Apartments"/g)).toHaveLength(5);
    expect(view?.svg).not.toContain('data-floor="P1');
    expect(view?.separateParking).toBeGreaterThan(0);
    expect(view?.label).toContain('Exploded floor-by-floor view');
  });

  it.each(['lp','bank','ic','mezz','pref'] as const)('adds exactly one slide and never alters the original %s deck',audience=>{
    const base=buildOmDeckModel({...input,audience});
    const added=buildOmDeckModel({...input,audience,apartmentFloorView:view});
    expect(added.slides).toHaveLength(base.slides.length+1);
    expect(added.slides[added.slides.length-2]?.title).toBe('Apartment floor views');
    expect({...added,slides:added.slides.filter(s=>s.title!=='Apartment floor views')}).toEqual(base);
  });

  it('changes image format only on the added slide for PowerPoint',async()=>{
    const deck=buildOmDeckModel({...input,apartmentFloorView:view});
    const result=await embedApartmentFloorView(deck,async p=>({...p,src:'data:image/png;base64,iVBORw0KGgo='}));
    for(const [i,s] of result.slides.entries()){
      if(s.title==='Apartment floor views'){
        expect(s.prims?.find(p=>p.t==='img')).toMatchObject({src:'data:image/png;base64,iVBORw0KGgo='});
      }else expect(s).toBe(deck.slides[i]);
    }
  });
});
