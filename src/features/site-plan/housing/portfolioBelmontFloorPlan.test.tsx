import { readFileSync } from 'node:fs';
import { render, fireEvent, cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Element } from '../../../engine/types';
import { createGroundFrame, pointInPolygon } from '../scene/frame';
import { buildMassingData } from '../ui/massingData';
import { commitConcept } from './carry';
import OriginalHomePortfolio from './OriginalHomePortfolio';
import { BELMONT_FLOOR_PLAN, BELMONT_THREE_STORY_PLAN } from './portfolioBelmontFloorPlan';
import { findHome } from './originalDesigns';

const id = 'tn-middle-gh02-v1';
const frame = createGroundFrame(-9679825, 4334090);
function area(id: string, type: Element['type'], x: number, y: number, w: number, d: number, properties: Element['properties'] = {}): Element {
  return {id, name:id, type, properties, metadata:{source:'imported',createdAt:'',updatedAt:''}, geometry:{type:'Polygon', coordinates:[
    [[x,y],[x+w,y],[x+w,y+d],[x,y+d],[x,y]].map(p => frame.fromFeet(p)),
  ]}};
}

afterEach(cleanup);
describe('Belmont Terrace coordinated release', () => {
  it('presents all three original plans and elevations from the same placed model', () => {
    const {container} = render(<OriginalHomePortfolio query="Belmont" />);
    const dialog=container.querySelector('dialog')!;
    dialog.showModal=vi.fn(()=>dialog.setAttribute('open',''));
    fireEvent.click(screen.getByRole('button',{name:'Review placed model for Belmont Terrace'}));
    expect(screen.getByRole('img',{name:/street front elevation/}).getAttribute('src')).toContain('gh02-v8-front.webp');
    fireEvent.click(screen.getByRole('button',{name:'Rear'}));
    expect(screen.getByRole('img',{name:/rear elevation/}).getAttribute('src')).toContain('gh02-v8-back.webp');
    expect(screen.getByText('Original Belmont Terrace layout study')).toBeTruthy();
    expect(screen.getByRole('img',{name:/Entry and garden, schematic/i, hidden:true})).toBeTruthy();
    expect(screen.getByRole('img',{name:/Living and terrace, schematic/i, hidden:true})).toBeTruthy();
    expect(screen.getByRole('img',{name:/Primary and bedrooms, schematic/i, hidden:true})).toBeTruthy();
    expect(screen.getByText('No source-matched sheets verified for this home.')).toBeTruthy();
    expect(screen.getByText(/Reference listing reports 4,683 finished SF.*within 1 SF.*does not feed the pro forma/)).toBeInTheDocument();
  });

  it('retains a window or exterior slider in each bedroom and named living space', () => {
    for (const floor of BELMONT_THREE_STORY_PLAN.floors) {
      for(const [name,[l,f,r,b],kind] of floor.rooms) {
        if(kind!=='sleep' && kind!=='day') continue;
        expect(floor.openings.some(o => (o.kind==='window' || ('motion' in o && o.motion==='slide')) &&
          (('axis' in o && o.axis==='y') ? (o.y===l || o.y===r) && o.x1>=f && o.x2<=b
            : (o.y===f || o.y===b) && o.x1>=l && o.x2<=r)),name).toBe(true);
      }
    }
  });

  it('registers the original terrace and four rear openings to the actual revision 6 mesh', () => {
    const mesh=readFileSync('public/home-designs/middle-tennessee/placement/gh02-v6.glb');
    const json=JSON.parse(mesh.toString('utf8', 20, 20+mesh.readUInt32LE(12)));
    const expected = [
      'Lower gallery garden glazing recessed glazing',
      'Lower guest bedroom window recessed glazing',
      'Stair landing rear glazing recessed glazing',
      'Primary bedroom rear window recessed glazing',
    ];
    const openings=BELMONT_FLOOR_PLAN.floors.flatMap(f => f.openings.filter(o => o.y === 38.34));
    for (const [i,name] of expected.entries()) {
      const target=json.meshes.find((m:{name:string}) => m.name === name);
      expect(target, name).toBeDefined();
      const position=json.accessors[target.primitives[0].attributes.POSITION];
      expect(position.min[0]/.3048).toBeCloseTo(openings[i]!.x1+.115, 2);
      expect(position.max[0]/.3048).toBeCloseTo(openings[i]!.x2-.115, 2);
    }
    const [main,upper] = BELMONT_FLOOR_PLAN.floors;
    expect(main.links).toContainEqual(['Side hall','Garden gallery']);
    expect(main.links).toContainEqual(['Garden gallery','Main stair']);
    expect(upper.links).toContainEqual(['Main stair','Stair landing']);
    expect(upper.openings.filter(o => o.kind === 'entry' && o.motion === 'slide')).toHaveLength(2);
  });

  it('routes the wider front garage and separate walk and continues to render saved revision 1', () => {
    const lot=area('test-lot','other',0,0,90,124,{homeSetbacksFt:{front:12,rear:12,side:3}});
    const house=area('test-pad','building',8,17,74,90,{house:true,lotId:lot.id});
    const street=area('road','road',-21,-16,132,16);
    const site=area('site','other',0,0,90,124).geometry;
    const fit=commitConcept(id,house.id,[lot,house,street],site,49);
    if (!fit.ok) throw new Error(fit.reason);
    const selected=fit.elements.find(e=>e.id===house.id)!;
    expect(selected.properties.housingAssetVersion).toBe('8');
    const origin=frame.toFeet(selected.properties.homeOrigin as number[]);
    const axis=frame.toFeet(selected.properties.homeAxis as number[]);
    const dx=axis[0]-origin[0],dy=axis[1]-origin[1],d=Math.hypot(dx,dy);
    const at=(x:number,y:number)=>[origin[0]+(dx*x-dy*y)/d,origin[1]+(dy*x+dx*y)/d] as const;
    const asset=findHome(id)!.exteriorAsset!;
    const on=(name:string,x:number,y:number)=>
      fit.elements.filter(e=>e.name===name).some(e=>pointInPolygon(...at(x,y),e.geometry.coordinates.map(r=>r.map(p=>frame.toFeet(p)))));
    const [[gx,gy],[wx,wy]]=[asset.garage[0]!.at,asset.entry];
    expect(on('Driveway',gx,gy-.6)).toBe(true);
    // the stoop under the door (12-07) begins the walk
    expect(on('Walk',wx,wy-.4) || on('Stoop',wx,wy-.4)).toBe(true);
    expect(on('Driveway',wx,wy-.4)).toBe(false);
    expect(commitConcept(id,house.id,[lot,house,street],site,30)).toMatchObject({ok:false,reason:expect.stringMatching(/height/)});
    const narrow=area(lot.id,'other',0,0,42,124,{homeSetbacksFt:{front:12,rear:12,side:3}});
    expect(commitConcept(id,house.id,[narrow,house,street],narrow.geometry,49)).toMatchObject({ok:false});
    const previous=commitConcept(id,house.id,[lot,house,street],site,49,'2');
    if (!previous.ok) throw new Error(previous.reason);
    expect(buildMassingData(previous.elements).portfolioExteriors).toEqual([
      expect.objectContaining({id:house.id,slug:'gh02',revision:'2'}),
    ]);
    const drainageRevision=commitConcept(id,house.id,[lot,house,street],site,49,'4');
    if (!drainageRevision.ok) throw new Error(drainageRevision.reason);
    expect(buildMassingData(drainageRevision.elements).portfolioExteriors).toEqual([
      expect.objectContaining({id:house.id,slug:'gh02',revision:'4'}),
    ]);
    const historic=commitConcept(id,house.id,[lot,house,street],site,49,'1');
    if (!historic.ok) throw new Error(historic.reason);
    expect(buildMassingData(historic.elements).portfolioExteriors).toEqual([
      expect.objectContaining({id:house.id,slug:'gh02',revision:'1'}),
    ]);
  });
});
