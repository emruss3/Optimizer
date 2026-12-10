import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { findHome } from './originalDesigns';
import type { Element } from '../../../engine/types';
import { createGroundFrame, pointInPolygon } from '../scene/frame';
import { commitConcept } from './carry';
import { buildMassingData } from '../ui/massingData';
import { financialsPlan, fetchPlanFinancials } from '../api/planFinancials';
import { housePricingTakeoff } from './pricingTakeoff';
import { homesSchedule } from './schedule';
import { portfolioMeasurement } from './portfolioMeasurement';
import { portfolioExteriorUrl } from './portfolioPlacement';
import { generatorOutputUrl, WARWICK_SOURCE } from './warwickVerifiedSource';
import { registerPortfolioSourceFrame } from '../render3d/portfolioExteriorMesh';
import OriginalHomePortfolio from './OriginalHomePortfolio';
import { PortfolioSourceReview } from './PortfolioModelReview';

afterEach(cleanup);
const id='tn-middle-gh01-v1';
const home=findHome(id)!;
const frame=createGroundFrame(-9679825,4334090);
const ft=(x:number,y:number) => frame.fromFeet([x,y]);
const setbacks={front:20,rear:12,side:5};
function rectangle(id:string,name:string,type:Element['type'],x:number,y:number,w:number,d:number,properties:Element['properties']={}):Element {
  return {id,name,type,properties,
    geometry:{type:'Polygon',coordinates:[[ft(x,y),ft(x+w,y),ft(x+w,y+d),ft(x,y+d),ft(x,y)]]},
    metadata:{createdAt:'2026-12-10T00:00:00Z',updatedAt:'2026-12-10T00:00:00Z',source:'imported'}};
}
function lotPlan(w:number,d:number) {
  const lot=rectangle('estate-lot-1','Lot 1','other',0,0,w,d,{
    homeSetbacksFt:setbacks,homeFrontage3857:[ft(0,0),ft(w,0)],
  });
  const pad=rectangle('estate-pad','Existing pad','building',5,20,w-10,d-32,{house:true,lotId:lot.id});
  const road=rectangle('front-street','Public front street','road',-10,-20,w+20,20);
  return {lot,pad,road,inputs:[lot,pad,road]};
}

describe('verified Warwick production release',()=>{
  it('uses the exact archived source for both viewer plans and the catalogue façade',()=>{
    render(<OriginalHomePortfolio query="Warwick" />);
    expect(screen.getByRole('link',{name:'View 3D render for Warwick Tudor'}).getAttribute('href')).toBe(generatorOutputUrl('gh01','facade'));
    expect(screen.getByRole('img',{name:'Verified placement render of Warwick Tudor'}).getAttribute('src')).toBe(generatorOutputUrl('gh01','facade'));
    document.querySelector('dialog')!.showModal = function () { this.setAttribute('open',''); };
    fireEvent.click(screen.getByRole('button',{name:'Floor plans for Warwick Tudor'}));
    expect(screen.getByRole('img',{name:/main level verified placement/}).getAttribute('src')).toBe(generatorOutputUrl('gh01','mainPlan'));
    expect(screen.getByRole('img',{name:/upper level verified placement/}).getAttribute('src')).toBe(generatorOutputUrl('gh01','upperPlan'));
  });

  it('renders the same verified floor plans inside the placed-model review',()=>{
    render(<PortfolioSourceReview home={home}/>);
    expect(screen.getByRole('region',{name:'Warwick verified placement floor plans'})).toBeTruthy();
    expect(screen.getByRole('link',{name:'Download the matching Warwick BIM (IFC)'}).getAttribute('href')).toBe(generatorOutputUrl('gh01','bim'));
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('keeps the verified mesh bytes, registers its exact frame and drops only the three study pavement pieces',()=>{
    const url=portfolioExteriorUrl('gh01','8');
    expect(url).toBe(generatorOutputUrl('gh01','model'));
    const glb=readFileSync('public'+url);
    expect(createHash('sha256').update(glb).digest('hex')).toBe(WARWICK_SOURCE.meshSha256);
    expect(glb.subarray(0,4).toString()).toBe('glTF');
    const raw=JSON.parse(glb.subarray(20,20+glb.readUInt32LE(12)).toString());
    const scene=new THREE.Group();
    for (const n of raw.nodes as {name:string}[]) {
      const obj=new THREE.Object3D(); obj.name=n.name;scene.add(obj);
    }
    const [front,left]=WARWICK_SOURCE.datumFt;
    const placed=registerPortfolioSourceFrame('gh01','8',scene);
    placed.updateMatrixWorld(true);
    const p=new THREE.Vector3(front*.3048,0,-left*.3048).applyMatrix4(scene.matrixWorld);
    expect(p.length()).toBeLessThan(1e-6);
    expect(scene.children).toHaveLength(raw.nodes.length-3);
    expect(scene.getObjectByName('L0:slab')).toBeTruthy();
    expect(scene.getObjectByName('L1:slab')).toBeTruthy();
    expect(WARWICK_SOURCE.omittedSiteNodes.every(name=>!scene.getObjectByName(name))).toBe(true);
    const archive=new THREE.Group();
    expect(registerPortfolioSourceFrame('gh01','7',archive)).toBe(archive);
  });

  it('joins the recorded public frontage to both jambs and the side entry without adding a second pavement model',()=>{
    const {lot,pad,inputs}=lotPlan(80,145);
    const result=commitConcept(id,pad.id,inputs,lot.geometry,35);
    if(!result.ok) throw Error(result.reason);
    const house=result.elements.find(e=>e.id===pad.id)!;
    const court=result.elements.find(e=>e.properties.homeManeuveringCourt===true)!;
    const paths=result.elements.filter(e=>e.id.startsWith(pad.id+'-home-') && e.properties.kind==='driveway');
    const walks=result.elements.filter(e=>e.id.startsWith(pad.id+'-home-') && e.properties.kind==='walk');
    expect(paths).toHaveLength(2);
    expect(walks.length).toBeGreaterThan(0);
    const drive=paths.find(e=>e!==court)!;
    expect(drive.geometry.coordinates.flat().filter(q=>Math.abs(frame.toFeet(q)[1])<.2).length).toBeGreaterThanOrEqual(2);
    const [ox,oy]=frame.toFeet(house.properties.homeOrigin as number[]);
    const [tx,ty]=frame.toFeet(house.properties.homeAxis as number[]);
    const d=Math.hypot(tx-ox,ty-oy), x=(tx-ox)/d, y=(ty-oy)/d;
    function covers(element:Element,u:number,v:number) {
      return pointInPolygon(ox+x*u-y*v,oy+y*u+x*v,element.geometry.coordinates.map(r=>r.map(q=>frame.toFeet(q))));
    }
    const {at:[gx,gy],width}=WARWICK_SOURCE.garage[0]!;
    for (const q of [gy-width/2+.2, gy, gy+width/2-.2]) expect(covers(court,gx-.2,q)).toBe(true);
    const [sx,sy]=WARWICK_SOURCE.court.driveStart;
    expect(covers(drive,sx,sy-.25)).toBe(true);
    expect(covers(court,sx,sy+.25)).toBe(true);
    const [ex,ey]=WARWICK_SOURCE.entry;
    expect(walks.some(w=>covers(w,ex-.3,ey))).toBe(true);
    expect(buildMassingData(result.elements).portfolioExteriors).toEqual([expect.objectContaining({id:pad.id,slug:'gh01',revision:'8'})]);

    const short=lotPlan(80,109);
    const narrow=lotPlan(56,145);
    expect(commitConcept(id,short.pad.id,short.inputs,short.lot.geometry,35).ok).toBe(false);
    expect(commitConcept(id,narrow.pad.id,narrow.inputs,narrow.lot.geometry,35).ok).toBe(false);
    expect(commitConcept(id,pad.id,inputs,lot.geometry,29).ok).toBe(false);
    expect(commitConcept(id,pad.id,[lot,pad],lot.geometry,35).ok).toBe(false);
  });

  it('passes the measured conditioned area into actual takeoff and financial request, not the old or listing area',async()=>{
    const {lot,pad,inputs}=lotPlan(80,145);
    const result=commitConcept(id,pad.id,inputs,lot.geometry,35);
    if(!result.ok) throw Error(result.reason);
    const m=portfolioMeasurement(home)!;
    expect(m.enclosedHouseSf).toBeCloseTo(4724.2,0);
    expect(m.attachedGarageSf).toBeCloseTo(637.47,0);
    expect(m.conditionedSf).toBeCloseTo(4086.73,0);
    expect(m.floors.map(f=>f.unregisteredOpenings.length)).toEqual([0,0]);
    expect(m.footprintDifferenceSf).toBe(0);
    expect(homesSchedule(result.elements).all.heatedSf).toBe(m.conditionedSf);
    const inventory=housePricingTakeoff(result.elements,1)!;
    expect(inventory.byDesign[0]).toMatchObject({designId:id,version:'8',basis:'revision-linked-schematic'});
    expect(inventory.assignedHeatedSf).toBe(m.conditionedSf);
    const plan=financialsPlan({kind:'sf',units:1,houseInventory:inventory})!;
    const price=await fetchPlanFinancials(675423,plan,{},async(_fid,enginePlan,options)=>{
      expect(enginePlan.home_sf).toBe(m.conditionedSf);
      expect(options.home_sf).toBe(m.conditionedSf);
      return {available:true,units:1,budget:[{line:'Vertical construction',qty:Number(options.home_sf)}]};
    });
    expect(price).toMatchObject({available:true,budget:[{qty:m.conditionedSf}]});
  });
});
